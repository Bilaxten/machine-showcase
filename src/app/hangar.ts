import {
  HemisphereLight,
  Box3, BoxGeometry, BufferGeometry, CanvasTexture, DoubleSide, Group, MathUtils, Matrix4, Mesh,
  MeshBasicMaterial, MeshStandardMaterial, Object3D, PlaneGeometry, PointsMaterial, Quaternion, RepeatWrapping, SRGBColorSpace, Texture, Vector2, Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ClearView } from './hangar-parts/clear';
import { fogify } from './hangar-parts/fog';
import { Fence, between, inside } from './hangar-parts/range';
import { glossFloor } from './hangar-parts/gloss';
import { buildOutside } from './hangar-parts/outside';
import { buildGround } from './hangar-parts/ground';
import { bootShadow, clothShade, figureGeometry, loadFigure } from './hangar-parts/figure';
import { buildProps, loadProps, type PropGeos } from './hangar-parts/props';
import { buildWing, wingOver } from './hangar-parts/wing';
import { buildCradle, type PostDef } from './hangar-parts/cradle';
import type { RoomPaint } from './room-paint/client';
import { paintJob, type Job } from './room-paint/run';
import { AX, AZ, CEIL, DOOR, LAMP_Y, LAMPS_X, LAMPS_Z, X0, X1, Z0, Z1, aoX, aoZ } from './room-paint/hangar-paint';

export { loadFigure, loadProps };

/**
 * Hangar environment (lazy chunk: the code, its textures and its geometry are built when the visitor first picks Hangar; nothing of
 * it is downloaded or kept before that). One engine hanging under an aircraft wing (pylon, flap-track fairings) in a corner of a maintenance hangar: a polished
 * epoxy floor with painted bay lines and soft pools of light, a back wall with a large door opening onto dim daylight (and, very
 * faint, a parked aircraft nose), roof trusses and luminaires falling off into darkness, and a worker in a hard hat (1.8 m) standing
 * by the engine. Everything is procedural: canvas textures and merged primitives; only the worker and the background props are small files.
 *
 * All sizes are model units (the turbofan: fan case diameter 5.2 units = 3 m, so 1 unit is about 0.58 m).
 */
export interface HangarOptions {
  /** The assembled engine's box (world space). */
  box: Box3;
  /** Height of the floor below the engine's lowest point (the ground clearance of the hanging engine), model units. */
  standH: number;
  /** Samples of the nacelle's outer radius along the axis (world x and radius); the pylon's foot follows the line they make. */
  mounts: { x: number; radius: number }[];
  /** What carries the opened engine (hangar-parts/cradle.ts). */
  posts?: PostDef[];
  hangers?: { x: number; radius: number }[];
  /** Real metres per model unit (the figure is 1.8 m tall). */
  metresPerUnit: number;
  /** Phones and tablets: smaller textures. */
  coarse: boolean;
  anisotropy: number;
  /** The scene's environment map (the floor mirrors it a little). */
  envMap: Texture | null;
  /** The worker (metres, feet on the floor), from loadFigure; without it a plain box stands in. */
  figure?: BufferGeometry | null;
  /** The background props (loadProps); without them the room keeps its crane, tarped engine and light cones but no carts, barrels or lamps. */
  props?: PropGeos | null;
  /** The room's sky-over-floor fill light, when the caller keeps it in the scene from the start (so building the hangar never changes the scene's light count and no other material recompiles). Without it the group carries its own. */
  fill?: HemisphereLight;
  /** The worker that paints the room's big textures (src/app/room-paint); the caller ends it when the build is done. */
  paint: RoomPaint;
}

export interface Hangar {
  /** Add to the scene; positioned under the engine's centre. */
  group: Group;
  /** World height of the floor. */
  floorY: number;
  /** room: floor, walls, roof, figure, the engine's contact shadow (0-1). stand: the wing and the pylon with their shadow (0-1). */
  setOpacity(room: number, stand: number): void;
  /** Fades what comes between the camera and the engine in pieces. */
  clear: ClearView;
  /** The views the closed engine is seen from without anything in the way. */
  fence: Fence;
  /** The opened engine: bare 0-1 (without its cowls: the pylon's mounts show), apart 0-1 (exploded: the floor stand), at: how far a part has moved along x (undefined: hidden). */
  setOpened(bare: number, apart: number, at: (part: string) => number | undefined): void;
  /** The scale figure shows (on) or stays away (a narrow screen would cut it in half). */
  showFigure(on: boolean): void;
  dispose(): void;
}


const Zax = new Vector3(0, 0, 1);

/** Positions and normals only, non-indexed, so any primitives can be merged into one draw call. */
const strip = (g: BufferGeometry): BufferGeometry => {
  const n = g.index ? g.toNonIndexed() : g;
  n.deleteAttribute('uv');
  return n;
};
function place(g: BufferGeometry, p: [number, number, number], rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1): BufferGeometry {
  const o = strip(g.clone());
  const q = new Quaternion();
  // intrinsic XYZ euler without importing Euler: compose three axis rotations
  q.setFromAxisAngle(new Vector3(0, 1, 0), ry).multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), rx)).multiply(new Quaternion().setFromAxisAngle(Zax, rz));
  o.applyMatrix4(new Matrix4().compose(new Vector3(...p), q, new Vector3(sx, sy, sz)));
  return o;
}

/** A square-section bar from a to b. */
function beam(a: Vector3, b: Vector3, w: number, h = w): BufferGeometry {
  const g = new BoxGeometry(w, h, a.distanceTo(b));
  const q = new Quaternion().setFromUnitVectors(Zax, b.clone().sub(a).normalize());
  g.applyMatrix4(new Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, new Vector3(1, 1, 1)));
  return strip(g);
}

const merge = (list: BufferGeometry[]): BufferGeometry => mergeGeometries(list, false);

// ---- canvases ---------------------------------------------------------------------------------------------------------

const canvas = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const tex = (c: HTMLCanvasElement, aniso: number, repeat = false) => {
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = aniso;
  if (repeat) t.wrapS = t.wrapT = RepeatWrapping;
  return t;
};
// ---- the build -----------------------------------------------------------------------------------------------------------

/**
 * Built in steps: `pause` is awaited between the heavy ones (each large canvas, each merged group), so the caller can give every step its
 * own frame. In one piece the build held a frame for about 100 ms while the intro's model was turning (Firefox, Safari).
 */
export async function buildHangar(o: HangarOptions, pause: () => Promise<void>): Promise<Hangar> {
  const { box, standH, mounts, metresPerUnit, coarse } = o;
  const centre = box.getCenter(new Vector3());
  const floorY = box.min.y - standH;
  const yc = centre.y - floorY; // the engine axis, above the floor
  const group = new Group();
  // a soft sky-over-floor fill: the room and the engine read a little lighter without a hotter key (always in the scene once built, so a fade never changes the light count)
  const fill = o.fill ?? new HemisphereLight(0x9fb2cc, 0x20252c, 0);
  if (!o.fill) group.add(fill);
  group.name = 'environment-hangar';
  group.position.set(centre.x, floorY, centre.z);

  const room: (MeshStandardMaterial | MeshBasicMaterial)[] = [];
  /** What the engine hangs from: the wing, the pylon and their shadow. It gives way when the engine comes apart; everything else stays. */
  const stand: (MeshStandardMaterial | MeshBasicMaterial)[] = [];
  const standObjs: Object3D[] = [];
  const std = (color: number, rough: number, metal: number, list: (MeshStandardMaterial | MeshBasicMaterial)[]) => {
    const m = new MeshStandardMaterial({ color, roughness: rough, metalness: metal, transparent: true, side: DoubleSide });
    list.push(m); return m;
  };
  const mk = (geo: BufferGeometry, mat: MeshStandardMaterial | MeshBasicMaterial, order: number, cast = false) => {
    const m = new Mesh(geo, mat); m.renderOrder = order; m.castShadow = cast; m.frustumCulled = false; group.add(m); return m;
  };

  const R = Math.max(box.max.y, box.max.z, 0.5);
  const mx = mounts.map((m) => ({ x: m.x - centre.x, r: m.radius })).sort((p, q) => p.x - q.x);
  const xa = mx[0].x, xb = mx[mx.length - 1].x;
  /** The nacelle's upper line: the samples' slope carried forward and aft, the lip rounding off in front and the cowl closing in behind its exit. */
  const topUnits = (x: number) => {
    const m0 = mx[0], m1 = mx[mx.length - 1];
    const slope = m1.x > m0.x ? (m1.r - m0.r) / (m1.x - m0.x) : 0;
    if (x <= m0.x) return Math.min(m0.r * 1.02, m0.r - Math.max(0, m0.x - x - 2.2) * 0.12);
    if (x <= m1.x) return m0.r + slope * (x - m0.x);
    const d = x - m1.x;
    return Math.max(0.5 * R, m1.r - 0.3 * d - 0.06 * d * d);
  };
  // every big texture is painted off the main thread (or, without a worker, here one per step), in the order the steps below ask for them
  const { paint } = o;
  const gap = async () => { if (paint.local) await pause(); };
  const fw = coarse ? 1024 : 2048, ww = coarse ? 1536 : 2560, wp = coarse ? 1024 : 1536;
  const jobs: Job[] = [
    { key: 'ao', kind: 'h-ao', R, xa, xb, of: 'engine' }, { key: 'ao-wing', kind: 'h-ao', R, xa, xb, of: 'wing' }, { key: 'floor', kind: 'h-floor', w: fw }, { key: 'rough', kind: 'h-rough' },
    { key: 'wall-back', kind: 'h-wall', w: ww, door: true }, { key: 'wall-plain', kind: 'h-wall', w: wp, door: false },
    { key: 'skin', kind: 'h-skin', size: coarse ? 1024 : 2048 }, { key: 'pylon', kind: 'h-pylon' },
    { key: 'sky', kind: 'h-sky', coarse }, { key: 'apron', kind: 'h-apron', coarse },
  ];
  paint.request(jobs, paintJob);

  await pause();
  // ---- the scale figure: a worker in a hard hat, 1.8 m (hangar-parts/figure.ts) ----
  const h = 1.8 / metresPerUnit;
  // the hangar's key is hotter than the factory's: the tint keeps the worker quieter than the engine
  const figMat = new MeshStandardMaterial({ color: 0xf0f0f0, vertexColors: true, roughness: 0.9, metalness: 0, transparent: true, envMapIntensity: 0.45 });
  clothShade(figMat, metresPerUnit);
  room.push(figMat);
  const bodyGeo = figureGeometry(o.figure, h);
  const figX = 14.5, figZ = -6.5; // behind the exhaust on the far side: off every line of sight to the engine, clear of its parts when it comes apart, never close to a camera
  const fig = mk(bodyGeo, figMat, -2, false);
  fig.name = 'hangar-figure';
  fig.position.set(figX, 0, figZ);
  fig.rotation.y = Math.atan2(-figX, -figZ) + 0.35;

  await pause();
  // ---- contact shadows: the engine's own (a tight oval under the nacelle, drawn out when it comes apart), the wing's wide, faint one (goes with the wing) and the figure's ----
  const aoMap = await paint.texture('ao');
  const aoMat = new MeshBasicMaterial({ map: aoMap, transparent: true, depthWrite: false });
  const ao = mk(new PlaneGeometry(AX, AZ), aoMat, -3);
  ao.rotation.x = -Math.PI / 2; ao.position.set(aoX, 0.03, aoZ);
  const wingAoMat = new MeshBasicMaterial({ map: await paint.texture('ao-wing'), transparent: true, depthWrite: false });
  stand.push(wingAoMat);
  const wingAo = mk(new PlaneGeometry(AX, AZ), wingAoMat, -3.5);
  wingAo.rotation.x = -Math.PI / 2; wingAo.position.set(aoX, 0.025, aoZ);
  standObjs.push(wingAo);
  const blobMat = new MeshBasicMaterial({ map: bootShadow(), transparent: true, depthWrite: false });
  room.push(blobMat);
  const blob = mk(new PlaneGeometry(1.2 / metresPerUnit, 1.2 / metresPerUnit), blobMat, -3);
  blob.rotation.set(-Math.PI / 2, 0, fig.rotation.y); blob.position.set(figX, 0.03, figZ);

  await pause();
  // ---- floor ----
  const lampsX = LAMPS_X, lampsZ = LAMPS_Z;
  const floorMap = await paint.texture('floor', { srgb: true, aniso: o.anisotropy });
  await pause();
  // roughness varies a little across the slab (0.28-0.42): worn and freshly coated patches
  const rough = await paint.texture('rough');
  const floorMat = new MeshStandardMaterial({ map: floorMap, roughnessMap: rough, color: 0xdfe3e8, roughness: 0.8, metalness: 0, transparent: true, depthWrite: false });
  fogify(floorMat);
  const mirrored = { value: 0 }, manOn = { value: 0 }, MIR = new Vector2((box.max.x - box.min.x) * 0.4, R * 0.98), mirror = MIR.clone();
  glossFloor(floorMat, {
    y: floorY + LAMP_Y, half: [3.6, 0.42], x0: LAMPS_X[0] + centre.x, dx: LAMPS_X[1] - LAMPS_X[0], nx: LAMPS_X.length, rows: LAMPS_Z.slice(0, 2).map((z) => z + centre.z), colour: [7, 6.6, 6], fade: 60,
    body: { at: centre.clone().setX(centre.x - (box.max.x - box.min.x) * 0.09), half: (box.max.x - box.min.x) * 0.4, radius: R * 0.98, size: mirror, shade: [1.15, 1.13, 1.08] }, man: { at: new Vector2(figX + centre.x, figZ + centre.z), unit: 1 / metresPerUnit }, sheen: [0.10, 0.115, 0.14], bodyOn: mirrored, manOn,
  });
  if (o.envMap) { floorMat.envMap = o.envMap; floorMat.envMapIntensity = 0.3; }
  room.push(floorMat);
  const floor = mk(new PlaneGeometry(X1 - X0, Z1 - Z0), floorMat, -4);
  floor.rotation.x = -Math.PI / 2; floor.position.set((X0 + X1) / 2, 0, (Z0 + Z1) / 2);

  await pause();
  // ---- walls and roof ----
  const wallBack = await paint.texture('wall-back', { srgb: true, aniso: o.anisotropy });
  await pause();
  const wallPlain = await paint.texture('wall-plain', { srgb: true, aniso: o.anisotropy });
  await pause();
  // Corrugated cladding: a tiling normal map (desktop; lit by the scene's light and environment). Phones keep the unlit painted wall.
  let ribs: Texture | null = null;
  if (!coarse) {
    const nc = canvas(32, 4), ng = nc.getContext('2d', { willReadFrequently: true })!;
    for (let x = 0; x < 32; x++) {
      const a = -Math.cos((x / 32) * Math.PI * 2) * 0.55, l = Math.hypot(a, 1);
      ng.fillStyle = `rgb(${Math.round((a / l * 0.5 + 0.5) * 255)},128,${Math.round((1 / l * 0.5 + 0.5) * 255)})`; ng.fillRect(x, 0, 1, 4);
    }
    ribs = new CanvasTexture(nc); ribs.wrapS = ribs.wrapT = RepeatWrapping; ribs.repeat.set((X1 - X0) / 0.9, 1); ribs.anisotropy = o.anisotropy;
  }
  const wallMat = (map: Texture) => {
    const m = fogify(ribs
      ? new MeshStandardMaterial({ map, normalMap: ribs, normalScale: new Vector2(0.45, 0.45), roughness: 0.75, metalness: 0.15, color: 0x3a3f46, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 1.1, envMapIntensity: 0.12, transparent: true, depthWrite: false, side: DoubleSide })
      : new MeshBasicMaterial({ map, transparent: true, depthWrite: false, side: DoubleSide }));
    room.push(m); return m;
  };
  const mB = wallMat(wallBack), mP = wallMat(wallPlain);
  const back = mk(new PlaneGeometry(X1 - X0, CEIL), mB, -6);
  back.position.set((X0 + X1) / 2, CEIL / 2, Z0);
  // the bay sign: a small muted plate on the back wall right of the door; fogged, so it reads as a surface. Wide screens only (cropped text never shows).
  const sc = canvas(512, 256), sg = sc.getContext('2d', { willReadFrequently: true })!;
  sg.fillStyle = 'rgba(20,26,30,0.9)'; sg.fillRect(0, 0, 512, 256);
  sg.strokeStyle = 'rgba(120,100,50,0.5)'; sg.lineWidth = 6; sg.strokeRect(12, 12, 488, 232);
  sg.fillStyle = 'rgba(176,160,120,0.62)'; sg.textAlign = 'center'; sg.textBaseline = 'middle';
  sg.font = '700 124px "Barlow Condensed", "Arial Narrow", Arial, sans-serif'; sg.fillText('BAY 3', 256, 108);
  sg.font = '600 24px "JetBrains Mono", "Courier New", monospace'; sg.fillStyle = 'rgba(150,160,170,0.5)'; sg.fillText('ENGINE MAINTENANCE', 256, 204);
  const signMat = fogify(new MeshBasicMaterial({ map: tex(sc, o.anisotropy), transparent: true, depthWrite: false, opacity: 0 }));
  room.push(signMat);
  const sign = mk(new PlaneGeometry(5.6, 2.8), signMat, -5.5);
  sign.position.set(37.5, 8.1, Z0 + 0.05); // under the lamps, over the tool board
  const mkWall = (w: number, x: number, z: number, ry: number) => { const m = mk(new PlaneGeometry(w, CEIL), mP, -6); m.position.set(x, CEIL / 2, z); m.rotation.y = ry; };
  mkWall(Z1 - Z0, X0, (Z0 + Z1) / 2, Math.PI / 2);
  mkWall(Z1 - Z0, X1, (Z0 + Z1) / 2, -Math.PI / 2);
  mkWall(X1 - X0, (X0 + X1) / 2, Z1, Math.PI);
  const roofMat = fogify(new MeshBasicMaterial({ color: 0x2b323a, transparent: true, depthWrite: false, side: DoubleSide }));
  room.push(roofMat);
  const roof = mk(new PlaneGeometry(X1 - X0, Z1 - Z0), roofMat, -6);
  roof.rotation.x = Math.PI / 2; roof.position.set((X0 + X1) / 2, CEIL, (Z0 + Z1) / 2);

  await pause();
  // trusses spanning the hall every 13 units, with purlins across them
  const steelDark = fogify(std(0x58626e, 0.75, 0.3, []));
  room.push(steelDark);
  const T: BufferGeometry[] = [];
  const nP = 24, yT = CEIL - 0.2, yB = CEIL - 3.2;
  for (let z = Z0 + 6; z < Z1; z += 13) {
    T.push(beam(new Vector3(X0, yT, z), new Vector3(X1, yT, z), 0.5), beam(new Vector3(X0, yB, z), new Vector3(X1, yB, z), 0.4));
    for (let i = 0; i <= nP; i++) {
      const x = X0 + ((X1 - X0) * i) / nP, x1 = X0 + ((X1 - X0) * (i + 1)) / nP;
      T.push(beam(new Vector3(x, yB, z), new Vector3(x, yT, z), 0.22));
      if (i < nP) T.push(beam(new Vector3(x, i % 2 ? yT : yB, z), new Vector3(x1, i % 2 ? yB : yT, z), 0.2));
    }
  }
  for (let x = X0; x <= X1; x += (X1 - X0) / nP) T.push(beam(new Vector3(x, yT + 0.3, Z0), new Vector3(x, yT + 0.3, Z1), 0.3));
  mk(merge(T), steelDark, -5);
  // luminaires: long, low, hung from the trusses
  const lampMat = new MeshBasicMaterial({ color: 0xfff4e2, transparent: true, toneMapped: true });
  lampMat.color.multiplyScalar(5);
  const lampBody = fogify(std(0x4a5058, 0.6, 0.4, []));
  room.push(lampBody);
  room.push(lampMat);
  const L: BufferGeometry[] = [], LB: BufferGeometry[] = [];
  for (const x of lampsX) for (const z of lampsZ) {
    L.push(place(new BoxGeometry(7.2, 0.1, 0.84), [x, LAMP_Y, z]));
    LB.push(place(new BoxGeometry(7.5, 0.34, 1.05), [x, LAMP_Y + 0.23, z]));
    LB.push(beam(new Vector3(x - 2.6, CEIL - 3.2, z), new Vector3(x - 2.6, LAMP_Y + 0.3, z), 0.06), beam(new Vector3(x + 2.6, CEIL - 3.2, z), new Vector3(x + 2.6, LAMP_Y + 0.3, z), 0.06));
  }
  // high-bay lamps under the trusses, over the parts of the hall the strip lamps leave out
  for (const x of [-48, -28, -8, 12, 32, 52]) for (const z of [-14, 12, 38]) { L.push(place(new BoxGeometry(1.7, 0.08, 1.7), [x, CEIL - 3.75, z])); LB.push(place(new BoxGeometry(2, 0.4, 2), [x, CEIL - 3.5, z])); }
  const lamps = [mk(merge(L), lampMat, -5), mk(merge(LB), lampBody, -5)];

  await pause();
  // the wing and its pylon: the engine hangs from them
  const skinMap = await paint.texture('skin', { srgb: true, aniso: o.anisotropy });
  await gap();
  const pylonMap = await paint.texture('pylon', { srgb: true });
  await gap();
  const wing = buildWing({ R, yc, coarse, exit: xb, topUnits, skin: skinMap, pylon: pylonMap });
  group.add(wing.group);
  standObjs.push(wing.group);
  stand.push(...wing.materials);
  const posts = o.posts ?? [], cradle = buildCradle({ cx: centre.x, yc, posts, hangers: o.hangers ?? [], foot: topUnits, rail: [box.min.x - 5.2, box.max.x + 5.6] });
  group.add(cradle.group);
  await pause();
  // beyond the door, the gantry crane, furniture and light cones
  const skyMap = await paint.texture('sky', { srgb: true });
  await gap();
  const apronMap = await paint.texture('apron', { srgb: true, aniso: 4 });
  await gap();
  const outside = buildOutside({ coarse, doorX: DOOR.x, z0: Z0, sky: skyMap, apron: apronMap });
  await pause();
  const props = buildProps({
    geos: o.props ?? null, mpu: metresPerUnit, coarse, hall: { x0: X0, x1: X1, z0: Z0, z1: Z1, ceil: CEIL }, yc,
    cones: [[-30, -14], [30, -14], [0, -18]],
  });
  for (const ob of [...outside.objects, ...props.objects]) group.add(ob);
  room.push(...(outside.materials as MeshBasicMaterial[]), ...(props.materials as MeshStandardMaterial[]));
  const lightsMats = [...outside.lights, ...props.lights];
  // static airport ground equipment (hangar-parts/ground.ts): outside on the apron and inside in four clusters, four steps
  await pause();
  const gb = buildGround({ mpu: metresPerUnit, coarse, doorX: DOOR.x, doorW: DOOR.w, doorH: DOOR.h, z0: Z0 });
  gb.outside();
  await pause();
  gb.inside();
  await pause();
  gb.insideLeft();
  await pause();
  gb.inside2();
  const ground = gb.finish();
  for (const ob of ground.objects) group.add(ob);
  room.push(...ground.solid, ...ground.shadows);

  await pause();
  // the hall from floor to roof
  const inHall = (x: number, y0: number, y1: number, z0: number, z1: number) => new Box3(new Vector3(X0 + x, y0, Z0 + z0), new Vector3(X1 - x, y1, Z1 - z1)).translate(group.position);
  const clear = new ClearView(inHall(0, 0, CEIL, 0, 0), 0.5), { degToRad, lerp, smoothstep } = MathUtils;
  // The camera (world units, scripts/room-range.mjs). Ahead of the wing it may rise; from the wing's leading edge on it passes well under the skin, which
  // comes down towards the body, and stops short of the body. With the engine apart wing and body are gone and the hall is the limit.
  const fence = new Fence({
    yaw: [degToRad(-130), degToRad(80)],
    far: (yaw, t, open) => inside(yaw, t, lerp(lerp(-34, -42, smoothstep(yaw, -1.7, -1.4)), -48, open), lerp(27, 32, open), -21, lerp(26, 45, open)),
    tilt: (yaw, d, t, open) => {
      const x = t.x + d * Math.sin(yaw), z = t.z + d * Math.cos(yaw), wing = wingOver(x / R, z / R), skin = group.position.y + yc + wing.low * R - 1.5 - 0.07 * Math.max(0, z);
      const roof = lerp(lerp(skin, Math.max(skin, 1.9 - 0.09 * z), smoothstep(wing.behind * R, 2, 7)), 20, Math.max(open, smoothstep(wing.ahead * R, 4, 11)));
      const [low, high] = between(floorY + 0.9, roof, d, t);
      return [low, Math.min(high, degToRad(lerp(lerp(30, 12, smoothstep(t.x, 1, 5)), 30, open)))]; // aimed at the exhaust: lower, the pylon runs over it
    },
  });
  clear.add([fig], true);
  await pause();
  clear.add(ground.inside);
  clear.add(lamps);
  for (const m of ground.shade) clear.shade(m);
  clear.shade(blob, fig);

  const standSet = new Set<Object3D>(standObjs);
  // Lit surfaces with no alpha in their maps are drawn opaque once fully faded in: blending the full-screen floor and the
  // stand every frame cost the hangar ~10 % of the frame rate against the studio. They turn transparent again for a fade.
  const solid = new Set<MeshStandardMaterial | MeshBasicMaterial>([figMat, floorMat, ...wing.solid, ...cradle.materials, ...(outside.materials as MeshBasicMaterial[]), ...(props.materials as MeshStandardMaterial[]), ...ground.solid]);
  const fade = (m: MeshStandardMaterial | MeshBasicMaterial, v: number) => {
    m.opacity = v;
    if (!solid.has(m)) return;
    const t = v < 0.999;
    if (m.transparent !== t) { m.transparent = t; m.needsUpdate = true; }
  };
  let lastR = 0, lastS = 0, bareK = 0, apartK = 0;
  const setOpacity = (r: number, s: number) => {
    lastR = r; lastS = s;
    for (const m of room) fade(m, r);
    lampMat.opacity = r; manOn.value = figOn ? r * clear.amount(fig) : 0;
    // the engine in the coat: the closed nacelle, the slimmer bare engine, nothing once it is in pieces
    mirrored.value = r * (1 - MathUtils.smoothstep(apartK, 0, 0.2)) * (1 - 0.45 * bareK); mirror.set(MIR.x * (1 - 0.12 * bareK), MIR.y * (1 - 0.42 * bareK));
    aoMat.opacity = r * (1 - 0.12 * bareK) * (1 - 0.3 * apartK); ao.scale.x = 1 + 0.75 * apartK;
    outside.apply(r, performance.now() / 1000); props.apply(r);
    // on its way out the wing leaves no mark in the depth buffer: it would cut pieces out of an engine drawn after it (x-ray, cutaway)
    for (const m of stand) { fade(m, s); if (solid.has(m)) m.depthWrite = !m.transparent; }
    for (const ch of group.children) ch.visible = ch === fill ? true : standSet.has(ch) ? s > 0.004 : ch === sign || ch === fig || ch === blob ? figOn && r > 0.004 : r > 0.004;
    fill.intensity = 2.3 * r; fill.color.set(0xc4c8cc); fill.groundColor.set(0x5a5c5f);
  };
  let figOn = true;
  setOpacity(0, 0);

  return {
    group, floorY, setOpacity, clear, fence,
    setOpened(bare, apart, at) {
      const moved = Math.abs(bare - bareK) + Math.abs(apart - apartK) > 1e-4;
      bareK = bare; apartK = apart;
      if (moved) setOpacity(lastR, lastS);
      cradle.set(fade, bareK * lastS, lastR * MathUtils.smoothstep(apartK, 0.01, 0.085), at); // complete when the wing is gone (18 % explode)
    },
    showFigure(on) { if (on !== figOn) { figOn = on; setOpacity(lastR, lastS); } },
    dispose() {
      group.traverse((ob) => { const m = ob as Mesh; if (m.isMesh) m.geometry.dispose(); });
      clear.dispose(); cradle.dispose(); aoMap.dispose(); aoMat.dispose();
      for (const m of lightsMats) { (m as PointsMaterial).map?.dispose(); m.dispose(); }
      for (const m of [...room, ...stand]) { (m as MeshStandardMaterial).map?.dispose(); (m as MeshStandardMaterial).roughnessMap?.dispose(); m.dispose(); }
    },
  };
}
