import {
  Box3, BoxGeometry, BufferGeometry, CanvasTexture, CylinderGeometry, DoubleSide, ExtrudeGeometry, Group, HemisphereLight, Material, Matrix4, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, Object3D, PlaneGeometry, Quaternion, RepeatWrapping, Shape, SphereGeometry, SRGBColorSpace, Texture, Vector2, Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { dressingSteps } from './factory-parts/dressing';
import { fogify } from './factory-parts/fog';
import { ClearView } from './hangar-parts/clear';
import { glossFloor } from './hangar-parts/gloss';
import { Fence, between, inside } from './hangar-parts/range';
import { buildPipework, HY } from './factory-parts/pipework';
import { signTexture, signs } from './factory-parts/signs';
import { loadStandby } from './factory-parts/standby';
import { bootShadow, clothShade, figureGeometry, loadFigure } from './hangar-parts/figure';
import { loadProps, type PropGeos } from './hangar-parts/props';
import { beam, canvas, merge, shade, strip } from './hangar-parts/shared';
import type { RoomPaint } from './room-paint/client';
import { LAMPS, lineFeet, paintConcrete, PH, X0, X1, Z0, Z1, WALL_H } from './room-paint/factory-paint';
import { paintJob, type Job } from './room-paint/run';
import type { FactoryDef } from '../types';

export { loadFigure, loadProps, loadStandby };

/**
 * Factory environment (lazy chunk, built in the background like the hangar; nothing of it is downloaded or kept before that): a quiet
 * pump room. The pump set is grouted onto a concrete plinth on a coated floor with a painted keep-clear line. Its suction line comes out of
 * the floor through a valve, a straight run and a reducer; its discharge line (gauge, non-return valve, gate valve) runs back on two supports
 * into the common header along the back wall, which the standby pump in the next bay shares. A stop station stands beside the motor, a drain
 * channel runs in front. Walls of block and steel cladding, a high band of dusk windows, roof steel, strip lamps. A 1.8 m worker in a hard
 * hat stands back by the wall for scale. The pump is the brightest thing.
 *
 * Everything is procedural (canvas textures, merged primitives, ~12 draw calls) except the four props of hangar-props.glb (Poly Haven,
 * CC0, already fetched for the hangar's file). Model units are metres; local y = 0 is the underside of the pump's base (the top of the grout).
 */
export interface FactoryOptions {
  /** The assembled pump's box (world space). */
  box: Box3;
  def: FactoryDef;
  coarse: boolean;
  anisotropy: number;
  envMap: Texture | null;
  figure?: BufferGeometry | null;
  props?: PropGeos | null;
  /** The standby pump of the second bay (the light model as one geometry). */
  standby?: BufferGeometry | null;
  /** The room's sky-over-floor fill light (kept in the scene from the start, so building the room never changes the light count). */
  fill: HemisphereLight;
  /** The picked configuration (option id -> choice id). */
  choices: Record<string, string>;
  /** The worker that paints the room's big textures (src/app/room-paint); the caller ends it when the build is done. */
  paint: RoomPaint;
}

export interface Factory {
  group: Group;
  /** World height of the surface the pump stands on (the plinth top): the contact shadow lands here. */
  floorY: number;
  /** room: floor, walls, plinth, props, the mannequin (0-1). stand: the pipework and its shade on the floor (0-1). */
  setOpacity(room: number, stand: number): void;
  showFigure(on: boolean): void;
  /** The configurator picked another choice (motor frame, baseplate). */
  setConfig(choices: Record<string, string>): void;
  /** Centre lines of the suction and discharge pipes in world (model) space, metres: the water flow runs along them. */
  flowPaths: { suction: number[][]; discharge: number[][] };
  /** 0-1: how much of the water flow is showing. The pipes then turn see-through (Normal) or stay as faint ghosts (X-ray, Cutaway) so the water reads inside them. */
  setFlow(v: number): void;
  /** Fades what comes between the camera and the pump in pieces. */
  clear: ClearView;
  /** The views the closed pump is seen from without anything in the way. */
  fence: Fence;
  triangles: number;
  dispose(): void;
}


const tex = (c: HTMLCanvasElement, aniso: number, repeat = false) => {
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = aniso;
  if (repeat) t.wrapS = t.wrapT = RepeatWrapping;
  return t;
};
const place = (g: BufferGeometry, x: number, y: number, z: number, ry = 0, s = 1): BufferGeometry => {
  const o = strip(g.clone());
  o.applyMatrix4(new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), ry), new Vector3(s, s, s)));
  return o;
};
/** Small textures stay on the main thread: a plain canvas element, software raster. */
const mkSmall = (w: number, h: number) => { const c = canvas(w, h); return { c, g: c.getContext('2d', { willReadFrequently: true })! }; };
const tri = (g: BufferGeometry) => (g.index ? g.index.count : g.getAttribute('position').count) / 3;

/** A vertical process tank for the far background: dished head, short legs, a ladder rail. Vertex-coloured, dark. */
function tank(x: number, z: number, floor: number): BufferGeometry[] {
  const R = 0.55, H = 1.7, y0 = floor + 0.35;
  const body = new CylinderGeometry(R, R, H, 24, 1, true).translate(x, y0 + H / 2, z);
  const dome = new SphereGeometry(R, 24, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.32, 1).translate(x, y0 + H, z);
  const bottom = new SphereGeometry(R, 24, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).scale(1, 0.25, 1).translate(x, y0, z);
  const out = [body, dome, bottom].map((g) => shade(strip(g), [0.045, 0.05, 0.058], 0.4, 1));
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.6;
    out.push(shade(strip(new BoxGeometry(0.07, 0.4, 0.07).translate(x + Math.cos(a) * R * 0.78, floor + 0.2, z + Math.sin(a) * R * 0.78)), [0.07, 0.08, 0.08], 0.4, 1));
  }
  for (const k of [0.5, 1.0, 1.45]) out.push(shade(strip(new CylinderGeometry(R + 0.012, R + 0.012, 0.05, 24, 1, true).translate(x, y0 + k, z)), [0.07, 0.08, 0.09], 0.4, 1));
  out.push(shade(beam(new Vector3(x + R + 0.01, y0 + 0.3, z), new Vector3(x + R + 0.01, y0 + H - 0.1, z), 0.05), [0.07, 0.08, 0.09], 0.4, 1));
  return out;
}

/**
 * Built in steps: `pause` is awaited between the heavy ones (each large canvas, each merged group), so the caller can give every step its
 * own frame. In one piece the build held a frame for about 100 ms while the intro's model was turning (Firefox, Safari).
 */
export async function buildFactory(o: FactoryOptions, pause: () => Promise<void>): Promise<Factory> {
  const { box, def, coarse } = o;
  const group = new Group();
  group.name = 'environment-factory';
  group.position.set(0, box.min.y, 0);
  const fl = -PH; // the plant floor, group-local
  const fill = o.fill;
  fill.color.set(0xc6cacd); fill.groundColor.set(0x3c3e41);

  const room: (MeshStandardMaterial | MeshBasicMaterial)[] = [];
  const stand: (MeshStandardMaterial | MeshBasicMaterial)[] = [];
  const standObjs: Object3D[] = [];
  const solid = new Set<MeshStandardMaterial | MeshBasicMaterial>();
  const mk = (geo: BufferGeometry, mat: MeshStandardMaterial | MeshBasicMaterial, order: number) => {
    const m = new Mesh(geo, mat); m.renderOrder = order; m.frustumCulled = false; group.add(m); return m;
  };
  let tris = 0;
  const count = (g: BufferGeometry) => { tris += tri(g); return g; };

  // ---- floor ----
  // every big texture is painted off the main thread (or, without a worker, here one per step), in the order the steps below ask for them
  const { paint } = o;
  paint.request([
    { key: 'floor', kind: 'f-floor', w: coarse ? 1024 : 2048 },
    { key: 'rough', kind: 'f-rough' },
    { key: 'wall-back', kind: 'f-wall', w: coarse ? 1536 : 2560, windows: true }, { key: 'wall-plain', kind: 'f-wall', w: coarse ? 1024 : 1536, windows: false },
    { key: 'concrete', kind: 'f-concrete', n: 256, light: 118 },
  ] satisfies Job[], paintJob);
  const floorMap = await paint.texture('floor', { srgb: true, aniso: o.anisotropy });
  await pause();
  const rough = await paint.texture('rough');
  const floorMat = fogify(new MeshStandardMaterial({ map: floorMap, roughnessMap: rough, color: 0xc4c6c7, roughness: 0.62, metalness: 0, transparent: true, depthWrite: false }));
  if (o.envMap) { floorMat.envMap = o.envMap; floorMat.envMapIntensity = 0.25; }
  const figX = -3.35, figZ = -2.05, manOn = { value: 0 };
  const lampY = box.min.y + fl + LAMPS.y;
  glossFloor(floorMat, { y: lampY, half: [0.62, 0.05], x0: LAMPS.xs[0], dx: LAMPS.xs[1] - LAMPS.xs[0], nx: LAMPS.xs.length, rows: LAMPS.rows, colour: [8, 7.7, 7.1], fade: 9, sheen: [0.24, 0.26, 0.28], man: { at: new Vector2(figX, figZ), unit: 1 }, manOn });
  room.push(floorMat); solid.add(floorMat);
  const floorM = mk(count(new PlaneGeometry(X1 - X0, Z1 - Z0)), floorMat, -4);
  floorM.rotation.x = -Math.PI / 2; floorM.position.set((X0 + X1) / 2, fl, (Z0 + Z1) / 2);

  await pause();
  // ---- walls and ceiling ----
  const wallBack = await paint.texture('wall-back', { srgb: true, aniso: o.anisotropy });
  await pause();
  const wallPlain = await paint.texture('wall-plain', { srgb: true, aniso: o.anisotropy });
  await pause();
  // the cladding's ribs live between the block wall and the eaves; the block courses and the glass stay flat
  const ribsOf = (windows: boolean): Texture | null => {
    if (coarse) return null;
    const H = 128, nc = canvas(32, H), ng = nc.getContext('2d', { willReadFrequently: true })!;
    ng.fillStyle = 'rgb(128,128,255)'; ng.fillRect(0, 0, 32, H);
    for (let x = 0; x < 32; x++) {
      const a = -Math.cos((x / 32) * Math.PI * 2) * 0.5, l = Math.hypot(a, 1);
      ng.fillStyle = `rgb(${Math.round((a / l * 0.5 + 0.5) * 255)},128,${Math.round((1 / l * 0.5 + 0.5) * 255)})`;
      for (const [y0, y1] of windows ? [[1.18, 1.74], [2.56, WALL_H]] : [[1.18, WALL_H]]) ng.fillRect(x, H - (y1 / WALL_H) * H, 1, ((y1 - y0) / WALL_H) * H);
    }
    const t = new CanvasTexture(nc); t.wrapS = RepeatWrapping; t.repeat.set((X1 - X0) / 0.2, 1); t.anisotropy = o.anisotropy;
    return t;
  };
  const wallMat = (map: Texture, ribs: Texture | null) => {
    const m = fogify(ribs
      ? new MeshStandardMaterial({ map, normalMap: ribs, normalScale: new Vector2(0.28, 0.28), roughness: 0.75, metalness: 0.15, color: 0x3a3f46, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 1.5, envMapIntensity: 0.12, transparent: true, depthWrite: false, side: DoubleSide })
      : new MeshBasicMaterial({ map, transparent: true, depthWrite: false, side: DoubleSide }));
    room.push(m); solid.add(m); return m;
  };
  const mB = wallMat(wallBack, ribsOf(true)), mP = wallMat(wallPlain, ribsOf(false));
  const back = mk(count(new PlaneGeometry(X1 - X0, WALL_H)), mB, -6);
  back.position.set((X0 + X1) / 2, fl + WALL_H / 2, Z0);
  const mkWall = (w: number, x: number, z: number, ry: number) => { const m = mk(count(new PlaneGeometry(w, WALL_H)), mP, -6); m.position.set(x, fl + WALL_H / 2, z); m.rotation.y = ry; };
  mkWall(Z1 - Z0, X0, (Z0 + Z1) / 2, Math.PI / 2);
  mkWall(Z1 - Z0, X1, (Z0 + Z1) / 2, -Math.PI / 2);
  mkWall(X1 - X0, (X0 + X1) / 2, Z1, Math.PI);
  const roofMat = fogify(new MeshBasicMaterial({ color: 0x2a3037, transparent: true, depthWrite: false, side: DoubleSide }));
  room.push(roofMat); solid.add(roofMat);
  const roof = mk(count(new PlaneGeometry(X1 - X0, Z1 - Z0)), roofMat, -6);
  roof.rotation.x = Math.PI / 2; roof.position.set((X0 + X1) / 2, fl + WALL_H, (Z0 + Z1) / 2);
  await pause();
  // ---- lamps: sealed strip lights on short drops, one row along the back wall, one over the aisle ----
  const lampMat = new MeshBasicMaterial({ color: 0xfff2dc, transparent: true }); lampMat.color.multiplyScalar(5);
  const lampBody = fogify(new MeshStandardMaterial({ color: 0x565c63, roughness: 0.55, metalness: 0.3, transparent: true }));
  room.push(lampMat, lampBody); solid.add(lampMat); solid.add(lampBody);
  const tubes: BufferGeometry[] = [], cases: BufferGeometry[] = [], ly = fl + LAMPS.y;
  for (const x of LAMPS.xs) for (const z of LAMPS.rows) {
    tubes.push(strip(new BoxGeometry(1.24, 0.045, 0.1).translate(x, ly, z)));
    cases.push(strip(new BoxGeometry(1.32, 0.05, 0.15).translate(x, ly + 0.045, z)), beam(new Vector3(x - 0.45, ly + 0.06, z), new Vector3(x - 0.45, fl + WALL_H, z), 0.012), beam(new Vector3(x + 0.45, ly + 0.06, z), new Vector3(x + 0.45, fl + WALL_H, z), 0.012));
  }
  const lamps = [mk(count(merge(tubes)), lampMat, -5), mk(count(merge(cases)), lampBody, -5)];
  await pause();
  // ---- the plinth: cast concrete with a chamfered edge, and the grouted bed under the base ----
  const concrete = await paint.texture('concrete', { srgb: true, aniso: o.anisotropy, repeat: true });
  const pw = 2.0, pd = 0.78, bevel = 0.016, px = -0.05, BED = 0.026; // BED: the grout under the base, on the plinth
  const shape = new Shape(); shape.moveTo(-pw / 2, -pd / 2); shape.lineTo(pw / 2, -pd / 2); shape.lineTo(pw / 2, pd / 2); shape.lineTo(-pw / 2, pd / 2); shape.closePath();
  const plinthGeo = new ExtrudeGeometry(shape, { depth: PH - BED - 2 * bevel, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 1, steps: 1 });
  plinthGeo.rotateX(-Math.PI / 2).translate(px, -PH + bevel, 0);
  const plinthMat = fogify(new MeshStandardMaterial({ map: concrete, color: 0xb4b7b9, roughness: 0.9, metalness: 0, transparent: true, envMapIntensity: 0.5 }));
  room.push(plinthMat); solid.add(plinthMat);
  mk(count(plinthGeo), plinthMat, -3);
  const groutC = paintConcrete(mkSmall, 128, 172) as HTMLCanvasElement;
  const groutTex = tex(groutC, o.anisotropy, true); groutTex.repeat.set(2, 2);
  const groutMat = fogify(new MeshStandardMaterial({ map: groutTex, color: 0xb9bab6, roughness: 0.92, metalness: 0, transparent: true, envMapIntensity: 0.45 }));
  room.push(groutMat); solid.add(groutMat);
  /** The grout bed: poured round the base with a sloped edge; as long and wide as the picked base (x from, x to, half width). */
  const bedOf = (x0: number, x1: number, hz: number): BufferGeometry => {
    const e = 0.03, sh = new Shape(); sh.moveTo(x0 - e, -hz - e); sh.lineTo(x1 + e, -hz - e); sh.lineTo(x1 + e, hz + e); sh.lineTo(x0 - e, hz + e); sh.closePath();
    return new ExtrudeGeometry(sh, { depth: 0.002, bevelEnabled: true, bevelThickness: BED - 0.002, bevelSize: 0.02, bevelOffset: -0.02, bevelSegments: 2, steps: 1 }).rotateX(-Math.PI / 2).translate(0, -BED - (BED - 0.002) + 0.0004 + (BED - 0.002), 0);
  };
  const beds: Record<string, Mesh> = { b1: mk(count(bedOf(-0.9, 0.72, 0.203)), groutMat, -2.5), b2: mk(count(bedOf(-0.9, 0.76, 0.27)), groutMat, -2.5) };
  let base = o.choices.base === 'b2' ? 'b2' : 'b1';
  // the base's contact: dark right at its edge, gone a hand's width out
  const cc = canvas(512, 224), cg = cc.getContext('2d', { willReadFrequently: true })!, cs = 512 / 2.0;
  for (const [b, a] of [[0.012, 0.8], [0.05, 0.6], [0.12, 0.45]]) { cg.shadowColor = `rgba(0,0,0,${a * 0.75})`; cg.shadowBlur = b * 2 * cs; cg.shadowOffsetX = 3000; cg.fillStyle = '#000'; cg.fillRect(256 + (def.anchors.x[0] + 0.05 - 0.05) * cs - 3000, 112 - 0.2 * cs, (def.anchors.x[3] - def.anchors.x[0] + 0.1) * cs, 0.4 * cs); }
  const contactMat = new MeshBasicMaterial({ map: new CanvasTexture(cc), transparent: true, depthWrite: false });
  room.push(contactMat);
  const contact = mk(count(new PlaneGeometry(2.0, 0.875)), contactMat, -1.5);
  contact.rotation.x = -Math.PI / 2; contact.position.set(-0.05, 0.0016, 0);

  await pause();
  // ---- the background: tank, props, one dark mass each, merged into one draw ----
  const bg: BufferGeometry[] = [...tank(7.2, Z0 + 0.8, fl)];
  const geo = o.props, put = (name: string, x: number, y: number, z: number, yaw: number, k = 1) => {
    const g = geo?.[name]; if (!g) return;
    const c = place(g, x, y, z, yaw, k);
    if (!c.getAttribute('normal')) c.computeVertexNormals();
    bg.push(c.getAttribute('color') ? c : shade(c, [0.4, 0.4, 0.4]));
  };
  put('storagecart', -7.3, fl, 0.6, Math.PI / 2);
  const bgMat = fogify(new MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.15, color: 0xb0b8c0, envMapIntensity: 0.4, transparent: true }));
  room.push(bgMat); solid.add(bgMat);
  const bgMerged = merge(bg.map((g) => strip(g)));
  const things = [mk(count(bgMerged), bgMat, -5)];

  // ---- the dressing: standby bay, headers, switchgear, workbench and tools; one dark matte material, one draw per step ----
  const dressMat = fogify(new MeshStandardMaterial({ vertexColors: true, color: 0xf0f2f4, roughness: 0.75, metalness: 0.1, envMapIntensity: 0.4, transparent: true }));
  room.push(dressMat); solid.add(dressMat);
  for (const step of dressingSteps({ floor: fl, wallZ: Z0, headerY: HY, coarse })) {
    await pause();
    things.push(mk(count(merge(step())), dressMat, -5));
  }

  await pause();
  // ---- signs on the wall: pictograms only (wear ear protection, wear eye protection, rotating parts, electricity) ----
  const signMat = fogify(new MeshStandardMaterial({ map: signTexture(o.anisotropy), roughness: 0.6, metalness: 0, transparent: true, envMapIntensity: 0.4 }));
  room.push(signMat); solid.add(signMat);
  mk(count(signs([[-2.52, 0.82, Z0 + 0.012, 0.3, 0], [-2.12, 0.82, Z0 + 0.012, 0.3, 1], [-1.72, 0.82, Z0 + 0.012, 0.3, 2], [5.73, 1.72, Z0 + 0.575, 0.17, 3], [3.0, 0.82, Z0 + 0.012, 0.3, 2]])), signMat, -4.5);
  await pause();
  // ---- the scale figure: a plant worker in a hard hat (env/factory-worker.glb, built by scripts/bake-worker.mjs), 1.8 m ----
  const figMat = fogify(new MeshStandardMaterial({ vertexColors: true, color: 0xc2c8cf, roughness: 0.95, metalness: 0, transparent: true, envMapIntensity: 0.62 }));
  clothShade(figMat);
  room.push(figMat); solid.add(figMat);
  const bodyGeo = figureGeometry(o.figure, 1.8);
  const fig = mk(count(bodyGeo), figMat, -2);
  fig.name = 'factory-figure';
  fig.position.set(figX, fl, figZ);
  fig.rotation.y = 0.8; // turned toward the pump and the camera
  // his shadow: tight and dark at the two boots, a faint wide one round them
  const blobMat = new MeshBasicMaterial({ map: bootShadow(), transparent: true, depthWrite: false });
  room.push(blobMat);
  const blob = mk(count(new PlaneGeometry(1.2, 1.2)), blobMat, -3);
  blob.rotation.set(-Math.PI / 2, 0, fig.rotation.y); blob.position.set(figX, fl + 0.003, figZ);

  await pause();
  // ---- the pipework: meets the pump's own flanges ----
  const pipes = buildPipework({
    suction: def.ports.suction, discharge: def.ports.discharge, terminals: def.terminals, anchors: def.anchors, floorY: fl, wallZ: Z0, coarse,
  });
  // the shade under its supports and at the suction pipe's collar goes with the pipes
  const feetC = mkSmall(64, 64), feetG = feetC.g.createRadialGradient(32, 32, 0, 32, 32, 32);
  feetG.addColorStop(0, 'rgba(0,0,0,0.5)'); feetG.addColorStop(0.55, 'rgba(0,0,0,0.25)'); feetG.addColorStop(1, 'rgba(0,0,0,0)'); feetC.g.fillStyle = feetG; feetC.g.fillRect(0, 0, 64, 64);
  const feetMat = new MeshBasicMaterial({ map: new CanvasTexture(feetC.c), transparent: true, depthWrite: false });
  stand.push(feetMat);
  const feet = mk(count(mergeGeometries(lineFeet(def.ports.suction.at[0]).map((f) => new PlaneGeometry(2 * f.rx, 2 * f.rz).rotateX(-Math.PI / 2).translate(f.x, fl + 0.003, f.z)))), feetMat, -3.5);
  standObjs.push(feet);
  // ---- the standby set in the second bay: the same pump, the same lines, on its own plinth ----
  const BAY = 3.3;
  let second: Mesh | undefined;
  if (o.standby) {
    const lines = buildPipework({ suction: def.ports.suction, discharge: def.ports.discharge, terminals: def.terminals, anchors: def.anchors, floorY: fl, wallZ: Z0, coarse: true, plain: true });
    const st = [strip(o.standby.clone()).translate(BAY, 0, 0), ...lines.copy(BAY)];
    lines.dispose();
    mk(count(plinthGeo.clone().translate(BAY, 0, 0)), plinthMat, -3);
    mk(count(bedOf(-0.9 + BAY, 0.72 + BAY, 0.203)), groutMat, -2.5);
    await pause();
    const sbMat = fogify(new MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.1, envMapIntensity: 0.6, transparent: true }));
    room.push(sbMat); solid.add(sbMat);
    second = mk(count(merge(st)), sbMat, -5);
  }
  await pause();
  const pipeGroup = new Group(); pipeGroup.name = 'factory-pipework';
  for (const ob of pipes.objects) pipeGroup.add(ob);
  group.add(pipeGroup);
  standObjs.push(pipeGroup);
  stand.push(...pipes.materials);
  for (const m of pipes.materials) solid.add(m);
  tris += pipes.triangles;
  pipes.setConfig(o.choices);
  await pause();
  const clear = new ClearView(new Box3(new Vector3(X0, fl, Z0), new Vector3(X1, fl + WALL_H, Z1)).translate(group.position), 0.08);
  // the camera (metres, scripts/room-range.mjs): between the stop station at the motor's end and the suction pipe, under the lamps, short of the second bay
  const RAD = Math.PI / 180, y0 = group.position.y;
  const fence = new Fence({
    yaw: [-80 * RAD, 50 * RAD],
    far: (yaw, t) => inside(yaw, t, -5.8, 4, -3, 7.6),
    tilt: (_, d, t) => { const [low, high] = between(y0 + fl + 0.45, y0 + 2.35, d, t); return [low, Math.min(high, 46 * RAD)]; },
  });
  clear.add([fig], true);
  if (second) clear.add([second], true);
  clear.add(lamps); clear.add(things);
  clear.shade(blob, fig);

  // ---- fading: the room (r) with the mannequin stays in every view; the stand (pipework) gives way only while the pump comes apart ----
  const standSet = new Set<Object3D>(standObjs);
  const fade = (m: MeshStandardMaterial | MeshBasicMaterial, v: number) => {
    m.opacity = v;
    if (!solid.has(m)) return;
    const t = v < 0.999;
    if (m.transparent !== t) { m.transparent = t; m.needsUpdate = true; }
    // a faded pipe never hides the water lines drawn after it (they test against the depth buffer in Normal)
    if (pipeMats.has(m)) m.depthWrite = !t;
  };
  const pipeMats = new Set<Material>(pipes.materials);
  /** Water flow showing (0-1): the pipes give way to it. */
  let flowK = 0;
  /** Opacity of the pipework: its share of the stand, thinned while the water runs inside it (Normal), and never fully gone while it does (X-ray, Cutaway). */
  const pipeOp = (r: number, s: number) => Math.max(s * (1 - 0.62 * flowK), 0.2 * flowK * r) * (r > 0 ? 1 : 0);
  let lastR = 0, lastS = 0, figOn = true;
  // the plinth and its grout bed go a little darker while the pump comes apart (a bright slab would draw the eye from the parts)
  const plinthBase = plinthMat.color.clone(), groutBase = groutMat.color.clone();
  const setOpacity = (r: number, s: number) => {
    lastR = r; lastS = s;
    plinthMat.color.copy(plinthBase).multiplyScalar(0.8 + 0.2 * s); groutMat.color.copy(groutBase).multiplyScalar(0.8 + 0.2 * s);
    for (const m of room) fade(m, r);
    const pOp = pipeOp(r, s);
    for (const m of stand) fade(m, pipeMats.has(m) ? pOp : s);
    for (const ch of group.children) ch.visible = ch === pipeGroup ? pOp > 0.004 : standSet.has(ch) ? s > 0.004 : ch === fig || ch === blob ? figOn && r > 0.004 : r > 0.004;
    for (const [id, m] of Object.entries(beds)) if (id !== base) m.visible = false;
    fill.intensity = 2.1 * r; manOn.value = figOn ? r * clear.amount(fig) : 0;
  };
  setOpacity(0, 0);

  return {
    group, floorY: box.min.y, clear, fence, setOpacity, triangles: tris,
    showFigure(on) { if (on !== figOn) { figOn = on; setOpacity(lastR, lastS); } },
    setConfig(choices) { pipes.setConfig(choices); base = choices.base === 'b2' ? 'b2' : 'b1'; setOpacity(lastR, lastS); },
    flowPaths: {
      suction: pipes.flowPaths.suction.map(([x, y, z]) => [x, y + box.min.y, z]),
      discharge: pipes.flowPaths.discharge.map(([x, y, z]) => [x, y + box.min.y, z]),
    },
    setFlow(v) { if (Math.abs(v - flowK) > 0.002) { flowK = v; setOpacity(lastR, lastS); } },
    dispose() {
      group.traverse((ob) => { const m = ob as Mesh; if (m.isMesh) m.geometry.dispose(); });
      pipes.dispose(); clear.dispose();
      for (const m of [...room, ...stand]) { (m as MeshStandardMaterial).map?.dispose(); (m as MeshStandardMaterial).roughnessMap?.dispose(); m.dispose(); }
    },
  };
}
