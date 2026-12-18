import {
  HemisphereLight,
  Box3, BoxGeometry, BufferGeometry, CanvasTexture, CatmullRomCurve3, CylinderGeometry, DoubleSide, ExtrudeGeometry, Float32BufferAttribute, Group, Matrix4, Mesh,
  MeshBasicMaterial, MeshStandardMaterial, Object3D, PlaneGeometry, PointsMaterial, Quaternion, RepeatWrapping, Shape, SRGBColorSpace, Texture, TorusGeometry, Vector2, Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { fogify } from './hangar-parts/fog';
import { buildOutside } from './hangar-parts/outside';
import { buildProps, loadProps, type PropGeos } from './hangar-parts/props';

export { loadProps };

/**
 * Hangar environment (lazy chunk: the code, its textures and its geometry are built when the visitor first picks Hangar; nothing of
 * it is downloaded or kept before that). One engine on its yellow transport stand in a corner of a maintenance hangar: a polished
 * epoxy floor with painted bay lines and soft pools of light, a back wall with a large door opening onto dim daylight (and, very
 * faint, a parked aircraft nose), roof trusses and luminaires falling off into darkness, and a grey scale figure (1.8 m) standing
 * by the stand. Everything is procedural: canvas textures and merged primitives, 9 draw calls, no download.
 *
 * All sizes are model units (the turbofan: fan case diameter 5.2 units = 3 m, so 1 unit is about 0.58 m).
 */
export interface HangarOptions {
  /** The assembled engine's box (world space). */
  box: Box3;
  /** Height of the floor below the engine's lowest point (the stand's height), model units. */
  standH: number;
  /** Where the stand cradles the engine: axis position (world x) and the casing's outer radius there. */
  mounts: { x: number; radius: number }[];
  /** Real metres per model unit (the figure is 1.8 m tall). */
  metresPerUnit: number;
  /** Phones and tablets: smaller textures. */
  coarse: boolean;
  anisotropy: number;
  /** The scene's environment map (the floor mirrors it a little). */
  envMap: Texture | null;
  /** The mannequin (metres, feet on the floor), from loadFigure; without it a flat silhouette stands in. */
  figure?: BufferGeometry | null;
  /** The background props (loadProps); without them the room keeps its crane, tarped engine and light cones but no carts, barrels or lamps. */
  props?: PropGeos | null;
  /** The room's sky-over-floor fill light, when the caller keeps it in the scene from the start (so building the hangar never changes the scene's light count and no other material recompiles). Without it the group carries its own. */
  fill?: HemisphereLight;
}

export interface Hangar {
  /** Add to the scene; positioned under the engine's centre. */
  group: Group;
  /** World height of the floor. */
  floorY: number;
  /** room: floor, walls, roof, figure (0-1). stand: the transport stand (0-1). */
  setOpacity(room: number, stand: number): void;
  /** The scale figure shows (on) or stays away (a narrow screen would cut it in half). */
  showFigure(on: boolean): void;
  dispose(): void;
}

const CEIL = 56;
const X0 = -64, X1 = 64, Z0 = -26, Z1 = 64;
/** The back wall's door opening (centre x, width, height). */
const DOOR = { x: -6, w: 46, h: 24 };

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

/** A band of a ring about the X axis (cx, cy): radii r0-r1, width w along X, angles ta-tb measured from straight down. Flat-shaded. */
function arcBand(cx: number, cy: number, r0: number, r1: number, w: number, ta: number, tb: number, n: number): BufferGeometry {
  const pos: number[] = [];
  const ring = (t: number): number[][] => {
    const s = Math.sin(t), c = Math.cos(t);
    const P = (x: number, r: number) => [cx + x, cy - r * c, r * s];
    return [P(-w / 2, r0), P(-w / 2, r1), P(w / 2, r1), P(w / 2, r0)];
  };
  const quad = (a: number[], b: number[], c: number[], d: number[]) => { pos.push(...a, ...b, ...c, ...a, ...c, ...d); };
  let prev = ring(ta);
  quad(prev[0], prev[1], prev[2], prev[3]);
  for (let i = 1; i <= n; i++) {
    const cur = ring(ta + ((tb - ta) * i) / n);
    for (let k = 0; k < 4; k++) quad(prev[k], prev[(k + 1) % 4], cur[(k + 1) % 4], cur[k]);
    prev = cur;
  }
  quad(prev[3], prev[2], prev[1], prev[0]);
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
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
/** Deterministic noise (the textures must look the same on every visit). */
function rng(seed: number) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

/** The wall: cladding, pilasters, a dado band, and (back wall) the door opening onto dim daylight with a faint aircraft nose in it. */
function paintWall(w: number, h: number, withDoor: boolean): HTMLCanvasElement {
  const c = canvas(w, h), g = c.getContext('2d')!;
  const s = w / (X1 - X0); // px per unit
  const X = (x: number) => (x - X0) * s, Y = (y: number) => h - (y / CEIL) * h;
  const base = g.createLinearGradient(0, Y(0), 0, Y(CEIL));
  base.addColorStop(0, '#2c323a'); base.addColorStop(6 / CEIL, '#232830'); base.addColorStop(20 / CEIL, '#171b20'); base.addColorStop(1, '#08090b');
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  // profiled cladding: fine vertical ribs
  for (let x = X0; x < X1; x += 0.9) {
    g.fillStyle = 'rgba(255,255,255,0.075)'; g.fillRect(X(x), 0, Math.max(1, s * 0.12), h);
    g.fillStyle = 'rgba(0,0,0,0.16)'; g.fillRect(X(x) + s * 0.4, 0, Math.max(1, s * 0.16), h);
  }
  // pilasters
  for (let x = -58; x <= 58; x += 21) {
    const px = X(x), pw = s * 1.5;
    g.fillStyle = 'rgba(0,0,0,0.38)'; g.fillRect(px - pw / 2, 0, pw, h);
    g.fillStyle = 'rgba(255,255,255,0.05)'; g.fillRect(px - pw / 2, 0, Math.max(1, s * 0.1), h);
  }
  // dado band and a painted safety rail
  g.fillStyle = 'rgba(38,43,51,0.92)'; g.fillRect(0, Y(3.2), w, Y(0) - Y(3.2));
  g.fillStyle = 'rgba(190,198,208,0.12)'; g.fillRect(0, Y(3.2), w, Math.max(1, s * 0.12));
  {
    // yellow-black hazard band along the foot of the wall, dim like everything on the walls
    const y0 = Y(1.15), y1 = Y(0), st = (y1 - y0) * 1.1;
    g.save(); g.beginPath(); g.rect(0, y0, w, y1 - y0); g.clip();
    g.fillStyle = 'rgba(120,92,24,0.22)'; g.fillRect(0, y0, w, y1 - y0);
    g.fillStyle = 'rgba(10,11,13,0.3)';
    for (let x = -st; x < w + st; x += st * 1.6) { g.beginPath(); g.moveTo(x, y1); g.lineTo(x + st * 0.8, y1); g.lineTo(x + st * 0.8 + (y1 - y0), y0); g.lineTo(x + (y1 - y0), y0); g.closePath(); g.fill(); }
    g.restore();
    g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(0, y0 - Math.max(1, s * 0.1), w, Math.max(1, s * 0.1));
  }
  // a grazing fill on the upper wall so the corrugation reads faintly before the darkness takes it
  const graze = g.createLinearGradient(0, Y(3.2), 0, Y(26));
  graze.addColorStop(0, 'rgba(120,136,158,0.13)'); graze.addColorStop(1, 'rgba(120,136,158,0)');
  g.fillStyle = graze; g.fillRect(0, Y(26), w, Y(3.2) - Y(26));
  if (withDoor) {
    const dx0 = DOOR.x - DOOR.w / 2, dx1 = DOOR.x + DOOR.w / 2;
    const L = X(dx0), R = X(dx1), T = Y(DOOR.h), B = Y(0);
    // the opening is cut out of the wall (alpha 0): the dusk sky card, the apron and the parked aircraft are real geometry behind it
    g.clearRect(L, T, R - L, B - T);
    // door frame and the stacked door leaves at both sides
    g.fillStyle = '#0e1013';
    g.fillRect(L - s * 1.6, T - s * 2, s * 1.6, B - T + s * 2); g.fillRect(R, T - s * 2, s * 1.6, B - T + s * 2); g.fillRect(L - s * 1.6, T - s * 2.2, R - L + s * 3.2, s * 2.2);
    g.fillStyle = 'rgba(190,204,222,0.22)'; g.fillRect(L - s * 1.6, T - s * 2.2, R - L + s * 3.2, Math.max(1, s * 0.14));
    g.fillRect(L - s * 1.6, T - s * 2, Math.max(1, s * 0.12), B - T + s * 2); g.fillRect(R + s * 1.5, T - s * 2, Math.max(1, s * 0.12), B - T + s * 2);
    // the door's overhead track: a beam over the opening with hanger brackets, and a pair of guide rails down each jamb
    {
      const bt = T - s * 5.2, bh = s * 1.7, bl = L - s * 14, br = R + s * 14;
      g.fillStyle = '#1c2128'; g.fillRect(bl, bt, br - bl, bh);
      g.fillStyle = 'rgba(190,204,222,0.16)'; g.fillRect(bl, bt, br - bl, Math.max(1, s * 0.1));
      g.fillStyle = 'rgba(0,0,0,0.4)'; g.fillRect(bl, bt + bh * 0.62, br - bl, Math.max(1, s * 0.12));
      g.fillStyle = '#14181d';
      for (let x = bl + s * 2; x < br; x += s * 4.5) g.fillRect(x, bt + bh, s * 0.35, s * 1.9);
    }
  }
  // darkness above and a touch of grain, so the cladding never reads as a flat ramp
  const r = rng(7);
  for (let i = 0; i < w * h * 0.004; i++) { g.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.05)'; g.fillRect(r() * w, r() * h, 1.5, 1.5); }
  const top = g.createLinearGradient(0, Y(CEIL), 0, Y(34));
  top.addColorStop(0, 'rgba(4,5,6,0.95)'); top.addColorStop(1, 'rgba(4,5,6,0)');
  g.fillStyle = top; g.fillRect(0, 0, w, Y(34));
  const hi = g.createLinearGradient(0, Y(30), 0, Y(14)); hi.addColorStop(0, 'rgba(3,4,5,0.8)'); hi.addColorStop(1, 'rgba(3,4,5,0)');
  g.fillStyle = hi; g.fillRect(0, Y(30), w, Y(14) - Y(30));
  return c;
}

/** The epoxy floor: base, slab joints, grain, bay lines, hatch strips, ambient occlusion of the stand, light pools, falloff into darkness. */
function paintFloor(w: number, h: number, pools: [number, number, number][]): HTMLCanvasElement {
  const c = canvas(w, h), g = c.getContext('2d')!;
  const sx = w / (X1 - X0), sz = h / (Z1 - Z0);
  const X = (x: number) => (x - X0) * sx, Z = (z: number) => (z - Z0) * sz;
  const base = g.createLinearGradient(0, 0, 0, h);
  base.addColorStop(0, '#171b20'); base.addColorStop(1, '#12161a');
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  const r = rng(11);
  for (let i = 0; i < w * h * 0.012; i++) { g.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.07)'; g.fillRect(r() * w, r() * h, 1.2, 1.2); }
  // saw-cut slab joints every 12 units
  g.fillStyle = 'rgba(4,5,7,0.55)';
  for (let x = X0 + 4; x < X1; x += 12) g.fillRect(X(x), 0, Math.max(1, sx * 0.07), h);
  for (let z = Z0 + 2; z < Z1; z += 12) g.fillRect(0, Z(z), w, Math.max(1, sz * 0.07));
  g.fillStyle = 'rgba(255,255,255,0.035)';
  for (let x = X0 + 4; x < X1; x += 12) g.fillRect(X(x) + Math.max(1, sx * 0.07), 0, 1, h);
  // painted lines
  const line = (x0: number, z0: number, x1: number, z1: number, wd: number, col: string) => {
    g.strokeStyle = col; g.lineWidth = Math.max(1.5, wd * sx); g.beginPath(); g.moveTo(X(x0), Z(z0)); g.lineTo(X(x1), Z(z1)); g.stroke();
  };
  const bx0 = -9.5, bx1 = 9.5, bz0 = -7, bz1 = 7, arm = 3.6;
  const Y = 'rgba(200,146,22,0.66)';
  for (const [cx, cz, dx, dz] of [[bx0, bz0, 1, 1], [bx1, bz0, -1, 1], [bx0, bz1, 1, -1], [bx1, bz1, -1, -1]] as const) {
    line(cx, cz, cx + dx * arm, cz, 0.28, Y); line(cx, cz, cx, cz + dz * arm, 0.28, Y);
  }
  // the walkway lines and the door sill
  const W = 'rgba(190,198,208,0.28)', YL = 'rgba(196,142,22,0.38)';
  // the engine bay: a full rectangle under the corner brackets, a pedestrian aisle in yellow on each side, a keep-clear line along the back wall
  g.strokeStyle = 'rgba(200,146,22,0.22)'; g.lineWidth = Math.max(1.5, 0.16 * sx); g.strokeRect(X(bx0), Z(bz0), (bx1 - bx0) * sx, (bz1 - bz0) * sz);
  line(-34, 12.5, 34, 12.5, 0.2, YL); line(-34, -12.5, 34, -12.5, 0.2, YL); line(-34, -12.5, -34, 12.5, 0.2, YL); line(34, -12.5, 34, 12.5, 0.2, YL);
  line(-60, Z0 + 5.5, 60, Z0 + 5.5, 0.22, 'rgba(196,142,22,0.3)');
  line(-30, 10.5, 30, 10.5, 0.16, W); line(-30, -10.5, 30, -10.5, 0.16, W);
  for (let x = -30; x < 30; x += 3) line(x, 0.0, x + 1.4, 0.0, 0.1, 'rgba(200,206,214,0.08)');
  // the sliding door's floor rails and their ties
  for (const zr of [Z0 + 0.55, Z0 + 1.55]) line(DOOR.x - DOOR.w / 2 - 6, zr, DOOR.x + DOOR.w / 2 + 6, zr, 0.14, 'rgba(176,188,204,0.34)');
  for (let x = DOOR.x - DOOR.w / 2 - 5; x < DOOR.x + DOOR.w / 2 + 6; x += 2.6) line(x, Z0 + 0.55, x, Z0 + 1.55, 0.08, 'rgba(10,12,14,0.5)');
  // hazard hatching: along the door sill and in the bay's far edge
  const hatch = (x0: number, z0: number, x1: number, z1: number) => {
    g.save(); g.beginPath(); g.rect(X(x0), Z(z0), (x1 - x0) * sx, (z1 - z0) * sz); g.clip();
    g.fillStyle = 'rgba(190,140,22,0.6)'; g.fillRect(X(x0), Z(z0), (x1 - x0) * sx, (z1 - z0) * sz);
    g.strokeStyle = 'rgba(18,20,23,0.92)'; g.lineWidth = 0.55 * sx;
    for (let k = x0 - (z1 - z0); k < x1; k += 1.3) { g.beginPath(); g.moveTo(X(k), Z(z1)); g.lineTo(X(k + (z1 - z0)), Z(z0)); g.stroke(); }
    g.restore();
  };
  hatch(DOOR.x - DOOR.w / 2, Z0 + 0.3, DOOR.x + DOOR.w / 2, Z0 + 1.2);
  hatch(bx0 + arm + 0.8, bz0 - 0.45, bx1 - arm - 0.8, bz0 + 0.1);
  // pools of light under the luminaires (and the cold daylight spill from the door)
  g.globalCompositeOperation = 'lighter';
  for (const [x, z, k] of pools) {
    const rr = 15 * sx;
    const gr = g.createRadialGradient(X(x), Z(z), 0, X(x), Z(z), rr);
    gr.addColorStop(0, `rgba(190,204,224,${0.11 * k})`); gr.addColorStop(0.55, `rgba(160,176,200,${0.04 * k})`); gr.addColorStop(1, 'rgba(140,156,180,0)');
    g.save(); g.translate(X(x), Z(z)); g.scale(1, sz / sx * 0.95); g.translate(-X(x), -Z(z));
    g.fillStyle = gr; g.fillRect(X(x) - rr, Z(z) - rr, 2 * rr, 2 * rr); g.restore();
  }
  {
    // one broad soft overhead key over the bay: the engine and the room share it
    const rx = 19 * sx, cx0 = X(0), cz0 = Z(0);
    const gr = g.createRadialGradient(cx0, cz0, 0, cx0, cz0, rx);
    gr.addColorStop(0, 'rgba(206,220,240,0.42)'); gr.addColorStop(0.45, 'rgba(180,196,220,0.17)'); gr.addColorStop(1, 'rgba(160,176,200,0)');
    g.save(); g.translate(cx0, cz0); g.scale(1, (0.72 * sz) / sx); g.translate(-cx0, -cz0);
    g.fillStyle = gr; g.fillRect(cx0 - rx, cz0 - rx, 2 * rx, 2 * rx); g.restore();
  }
  const spill = g.createLinearGradient(0, Z(Z0), 0, Z(Z0 + 22));
  spill.addColorStop(0, 'rgba(140,160,184,0.26)'); spill.addColorStop(1, 'rgba(140,160,184,0)');
  g.fillStyle = spill; g.fillRect(X(DOOR.x - DOOR.w / 2), Z(Z0), DOOR.w * sx, 22 * sz);
  g.globalCompositeOperation = 'source-over';
  const seam = g.createLinearGradient(0, Z(Z0), 0, Z(Z0 + 14)); seam.addColorStop(0, 'rgba(3,4,6,0.85)'); seam.addColorStop(1, 'rgba(3,4,6,0)'); g.fillStyle = seam; g.fillRect(0, Z(Z0), w, 14 * sz);
  // falloff: darker with distance from the engine bay (the room falls off into darkness)
  const cx = X(0), cz = Z(0), rr = 52 * sx;
  const fall = g.createRadialGradient(cx, cz, 14 * sx, cx, cz, rr);
  fall.addColorStop(0, 'rgba(6,7,9,0)'); fall.addColorStop(1, 'rgba(6,7,9,0.88)');
  g.save(); g.translate(cx, cz); g.scale(1, sz / sx); g.translate(-cx, -cz); g.fillStyle = fall; g.fillRect(cx - rr * 1.6, cz - rr * 1.6 * (sx / sz), rr * 3.2, rr * 3.2 * (sx / sz)); g.restore();
  return c;
}

// ---- the build -----------------------------------------------------------------------------------------------------------

/** Fetches the mannequin GLB (a lazy file of the hangar: ~100 kB) and returns its geometry in metres, or null when it cannot be had. */
export async function loadFigure(url: string): Promise<BufferGeometry | null> {
  try {
    const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
    const gltf = await new GLTFLoader().loadAsync(url);
    let geo: BufferGeometry | null = null;
    gltf.scene.traverse((ob) => { const m = ob as Mesh; if (!geo && m.isMesh) geo = m.geometry; });
    return geo;
  } catch (err) {
    console.warn('hangar figure not available, using a flat silhouette', err);
    return null;
  }
}

export function buildHangar(o: HangarOptions): Hangar {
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
  const stand: (MeshStandardMaterial | MeshBasicMaterial)[] = [];
  const standObjs: Object3D[] = [];
  const std = (color: number, rough: number, metal: number, list: (MeshStandardMaterial | MeshBasicMaterial)[]) => {
    const m = new MeshStandardMaterial({ color, roughness: rough, metalness: metal, transparent: true, side: DoubleSide });
    list.push(m); return m;
  };
  const yellow = std(0x8a7338, 0.55, 0.25, stand), rubber = std(0x15161a, 0.92, 0, stand), steel = std(0x6f767e, 0.45, 0.7, stand); // industrial ochre, not signal yellow
  const mk = (geo: BufferGeometry, mat: MeshStandardMaterial | MeshBasicMaterial, order: number, cast = false) => {
    const m = new Mesh(geo, mat); m.renderOrder = order; m.castShadow = cast; m.frustumCulled = false; group.add(m); return m;
  };

  // ---- the stand ----
  const mx = mounts.map((m) => ({ x: m.x - centre.x, r: m.radius }));
  const xa = Math.min(...mx.map((m) => m.x)), xb = Math.max(...mx.map((m) => m.x));
  const railZ = 1.3, railTop = 0.82, railMid = 0.64, railX0 = xa - 1.05, railX1 = xb + 1.05;
  const Y: BufferGeometry[] = [], D: BufferGeometry[] = [], S: BufferGeometry[] = [];
  for (const sz of [-1, 1]) Y.push(beam(new Vector3(railX0, railMid, sz * railZ), new Vector3(railX1, railMid, sz * railZ), 0.38, 0.36));
  const wheels: [number, number][] = [];
  for (const x of [railX0 + 0.1, railX1 - 0.1]) for (const sz of [-1, 1]) {
    wheels.push([x, sz * railZ]);
    D.push(place(new CylinderGeometry(0.24, 0.24, 0.17, 18), [x, 0.24, sz * railZ], Math.PI / 2));
    S.push(place(new CylinderGeometry(0.07, 0.07, 0.5, 8), [x, 0.24, sz * railZ], Math.PI / 2));
    Y.push(beam(new Vector3(x, 0.47, sz * (railZ - 0.15)), new Vector3(x, 0.47, sz * (railZ + 0.15)), 0.4, 0.06));
    for (const e of [-1, 1]) D.push(beam(new Vector3(x, 0.26, sz * railZ + e * 0.13), new Vector3(x, 0.5, sz * railZ + e * 0.13), 0.36, 0.035));
  }
  for (const m of mx) {
    const r = m.r, tA = 0.84; // saddle half-angle 48 deg
    const cyl = yc;
    D.push(arcBand(m.x, cyl, r - 0.02, r + 0.13, 0.78, -tA, tA, 28)); // rubber pad
    Y.push(arcBand(m.x, cyl, r + 0.13, r + 0.34, 0.66, -tA - 0.03, tA + 0.03, 28)); // steel band, painted
    const bottom = cyl - r - 0.34;
    Y.push(beam(new Vector3(m.x, railTop - 0.1, -railZ - 0.15), new Vector3(m.x, railTop - 0.1, railZ + 0.15), 0.5, 0.3)); // cross member on the rails
    Y.push(place(new BoxGeometry(0.62, Math.max(0.1, bottom - (railTop - 0.1)), 0.7), [m.x, (bottom + railTop - 0.1) / 2, 0]));
    for (const sz of [-1, 1]) {
      const ex = sz * (r + 0.24) * Math.sin(tA), ey = cyl - (r + 0.24) * Math.cos(tA);
      Y.push(beam(new Vector3(m.x, railTop - 0.1, sz * (railZ + 0.1)), new Vector3(m.x, ey - 0.06, ex), 0.3, 0.3)); // raked leg
      S.push(place(new CylinderGeometry(0.09, 0.09, 0.9, 10), [m.x, ey + 0.08, ex], 0, 0, Math.PI / 2)); // mounting pin, along the axis
      Y.push(beam(new Vector3(m.x - 0.28, ey - 0.02, ex), new Vector3(m.x + 0.28, ey - 0.02, ex), 0.4, 0.3)); // pin boss
    }
  }
  // tow bar: an A-frame lying ahead of the stand, with a ring
  const tipX = railX0 - 3.4;
  for (const sz of [-1, 1]) Y.push(beam(new Vector3(railX0 + 0.1, 0.4, sz * railZ), new Vector3(tipX, 0.3, sz * 0.14), 0.18, 0.16));
  D.push(place(new TorusGeometry(0.34, 0.06, 8, 20), [tipX - 0.28, 0.12, 0], Math.PI / 2));
  standObjs.push(mk(merge(Y), yellow, -2, true), mk(merge(D), rubber, -2, true), mk(merge(S), steel, -2, true));

  // ---- the scale figure: one smooth human silhouette, 1.8 m, dark graphite, relaxed stance ----
  const h = 1.8 / metresPerUnit;
  const figMat = new MeshStandardMaterial({ color: 0x1d2126, roughness: 0.9, metalness: 0, transparent: true });
  stand.push(figMat);
  let bodyGeo: BufferGeometry;
  if (o.figure) {
    bodyGeo = strip(o.figure.clone());
    bodyGeo.scale(1 / metresPerUnit, 1 / metresPerUnit, 1 / metresPerUnit);
  } else {
    // fallback (the GLB could not be fetched): a flat smooth silhouette
    const half: [number, number][] = [
      [0.0, 1.0], [0.046, 0.988], [0.063, 0.948], [0.055, 0.905], [0.032, 0.884], [0.034, 0.862], [0.1, 0.846], [0.17, 0.815],
      [0.19, 0.74], [0.192, 0.66], [0.2, 0.58], [0.205, 0.5], [0.192, 0.462], [0.172, 0.475], [0.152, 0.56], [0.14, 0.65],
      [0.118, 0.7], [0.108, 0.62], [0.118, 0.535], [0.124, 0.46], [0.122, 0.36], [0.112, 0.25], [0.098, 0.14], [0.09, 0.07], [0.115, 0.016],
      [0.062, 0.014], [0.052, 0.07], [0.05, 0.2], [0.046, 0.33], [0.0, 0.43],
    ];
    const pts = [...half.map(([x, y]) => new Vector3(x, y, 0)), ...half.slice(1, -1).reverse().map(([x, y]) => new Vector3(-x, y, 0))];
    const outline = new CatmullRomCurve3(pts, true, 'centripetal').getPoints(260).map((q) => new Vector2(q.x, q.y));
    const body = new ExtrudeGeometry(new Shape(outline), { depth: 0.07, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.014, bevelSegments: 6, curveSegments: 1 });
    body.translate(0, 0, -0.035);
    body.scale(h, h, h);
    bodyGeo = strip(body);
  }
  const figX = xb + 2.6, figZ = 3.5;
  const fig = mk(bodyGeo, figMat, -2, false);
  standObjs.push(fig);
  fig.position.set(figX, 0, figZ);
  fig.rotation.y = Math.atan2(-figX, -figZ) + 0.35;

  // ---- contact shadow of the stand and the figure: tight ambient occlusion under the chassis, wheels and feet (fades with the stand) ----
  const aoW = railX1 - railX0 + 3, aoD = 2 * railZ + 3;
  const aoC = canvas(512, Math.round((512 * aoD) / aoW)), ag = aoC.getContext('2d')!;
  const kx = aoC.width / aoW, kz = aoC.height / aoD;
  const px = (x: number) => (x - railX0 + 1.5) * kx, pz = (z: number) => (z + railZ + 1.5) * kz;
  for (let k = 8; k >= 1; k--) {
    ag.fillStyle = 'rgba(0,0,0,0.13)';
    const e = k * 0.16;
    ag.fillRect(px(railX0 - e), pz(-railZ - 0.5 - e), (railX1 - railX0 + 2 * e) * kx, (2 * railZ + 1 + 2 * e) * kz);
  }
  for (const [wx, wz] of wheels) {
    const cx = px(wx), cz = pz(wz);
    const gr = ag.createRadialGradient(cx, cz, 0, cx, cz, 0.95 * kx);
    gr.addColorStop(0, 'rgba(0,0,0,0.95)'); gr.addColorStop(0.45, 'rgba(0,0,0,0.5)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    ag.fillStyle = gr; ag.fillRect(cx - 1.2 * kx, cz - 1.2 * kx, 2.4 * kx, 2.4 * kx);
  }
  const aoMat = new MeshBasicMaterial({ map: new CanvasTexture(aoC), transparent: true, depthWrite: false });
  stand.push(aoMat);
  const ao = mk(new PlaneGeometry(aoW, aoD), aoMat, -3);
  ao.rotation.x = -Math.PI / 2; ao.position.set((railX0 + railX1) / 2, 0.03, 0);
  standObjs.push(ao);
  const blobC = canvas(64, 64), bg = blobC.getContext('2d')!;
  const bgr = bg.createRadialGradient(32, 32, 0, 32, 32, 32);
  bgr.addColorStop(0, 'rgba(0,0,0,0.95)'); bgr.addColorStop(0.55, 'rgba(0,0,0,0.5)'); bgr.addColorStop(1, 'rgba(0,0,0,0)');
  bg.fillStyle = bgr; bg.fillRect(0, 0, 64, 64);
  const blobMat = new MeshBasicMaterial({ map: new CanvasTexture(blobC), transparent: true, depthWrite: false });
  stand.push(blobMat);
  const blob = mk(new PlaneGeometry(0.75 * h, 0.75 * h), blobMat, -3);
  blob.rotation.x = -Math.PI / 2; blob.position.set(figX, 0.03, figZ);
  standObjs.push(blob);

  // ---- floor ----
  const fw = coarse ? 1024 : 2048, fh = Math.round((fw * (Z1 - Z0)) / (X1 - X0));
  const pools: [number, number, number][] = [];
  const lampsX = [-30, -10, 10, 30], lampsZ = [-14, 4, 22, 40];
  for (const x of lampsX) for (const z of lampsZ) pools.push([x, z, Math.max(0.35, 1.25 - Math.hypot(x, z) / 34)]);
  const floorMap = tex(paintFloor(fw, fh, pools), o.anisotropy);
  // roughness varies a little across the slab (0.28-0.42): worn and freshly coated patches
  const rc = canvas(256, Math.round((256 * (Z1 - Z0)) / (X1 - X0))), rg = rc.getContext('2d')!;
  rg.fillStyle = 'rgb(89,89,89)'; rg.fillRect(0, 0, rc.width, rc.height);
  const rr = rng(23);
  for (let i = 0; i < 160; i++) {
    const v = 71 + Math.round(rr() * 36), cx = rr() * rc.width, cy = rr() * rc.height, rad = 8 + rr() * 30;
    const gr = rg.createRadialGradient(cx, cy, 0, cx, cy, rad);
    gr.addColorStop(0, `rgba(${v},${v},${v},0.55)`); gr.addColorStop(1, `rgba(${v},${v},${v},0)`);
    rg.fillStyle = gr; rg.fillRect(cx - rad, cy - rad, 2 * rad, 2 * rad);
  }
  const rough = new CanvasTexture(rc);
  const floorMat = new MeshStandardMaterial({ map: floorMap, roughnessMap: rough, color: 0x9aa0a8, roughness: 1, metalness: 0.05, transparent: true, depthWrite: false });
  fogify(floorMat);
  if (o.envMap) { floorMat.envMap = o.envMap; floorMat.envMapIntensity = 0.1; }
  room.push(floorMat);
  const floor = mk(new PlaneGeometry(X1 - X0, Z1 - Z0), floorMat, -4);
  floor.rotation.x = -Math.PI / 2; floor.position.set((X0 + X1) / 2, 0, (Z0 + Z1) / 2);

  // ---- walls and roof ----
  const wallBack = tex(paintWall(coarse ? 1536 : 2560, Math.round((coarse ? 1536 : 2560) * CEIL / (X1 - X0)), true), o.anisotropy);
  const wallPlain = tex(paintWall(coarse ? 1024 : 1536, Math.round((coarse ? 1024 : 1536) * CEIL / (X1 - X0)), false), o.anisotropy);
  // Corrugated cladding: a tiling normal map (desktop; lit by the scene's light and environment). Phones keep the unlit painted wall.
  let ribs: Texture | null = null;
  if (!coarse) {
    const nc = canvas(32, 4), ng = nc.getContext('2d')!;
    for (let x = 0; x < 32; x++) {
      const a = -Math.cos((x / 32) * Math.PI * 2) * 0.55, l = Math.hypot(a, 1);
      ng.fillStyle = `rgb(${Math.round((a / l * 0.5 + 0.5) * 255)},128,${Math.round((1 / l * 0.5 + 0.5) * 255)})`; ng.fillRect(x, 0, 1, 4);
    }
    ribs = new CanvasTexture(nc); ribs.wrapS = ribs.wrapT = RepeatWrapping; ribs.repeat.set((X1 - X0) / 0.9, 1); ribs.anisotropy = o.anisotropy;
  }
  const wallMat = (map: Texture) => {
    const m = fogify(ribs
      ? new MeshStandardMaterial({ map, normalMap: ribs, normalScale: new Vector2(0.45, 0.45), roughness: 0.75, metalness: 0.15, color: 0x16181c, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.3, envMapIntensity: 0.04, transparent: true, depthWrite: false, side: DoubleSide })
      : new MeshBasicMaterial({ map, transparent: true, depthWrite: false, side: DoubleSide }));
    room.push(m); return m;
  };
  const mB = wallMat(wallBack), mP = wallMat(wallPlain);
  const back = mk(new PlaneGeometry(X1 - X0, CEIL), mB, -6);
  back.position.set((X0 + X1) / 2, CEIL / 2, Z0);
  // the bay sign: a small muted plate on the back wall right of the door; fogged, so it reads as a surface. Wide screens only (cropped text never shows).
  const sc = canvas(512, 256), sg = sc.getContext('2d')!;
  sg.fillStyle = 'rgba(20,26,30,0.9)'; sg.fillRect(0, 0, 512, 256);
  sg.strokeStyle = 'rgba(120,100,50,0.5)'; sg.lineWidth = 6; sg.strokeRect(12, 12, 488, 232);
  sg.fillStyle = 'rgba(176,160,120,0.62)'; sg.textAlign = 'center'; sg.textBaseline = 'middle';
  sg.font = '700 124px "Barlow Condensed", "Arial Narrow", Arial, sans-serif'; sg.fillText('BAY 3', 256, 108);
  sg.font = '600 24px "JetBrains Mono", "Courier New", monospace'; sg.fillStyle = 'rgba(150,160,170,0.5)'; sg.fillText('ENGINE MAINTENANCE', 256, 204);
  const signMat = fogify(new MeshBasicMaterial({ map: tex(sc, o.anisotropy), transparent: true, depthWrite: false, opacity: 0 }));
  room.push(signMat);
  const sign = mk(new PlaneGeometry(6.3, 3.15), signMat, -5.5);
  sign.position.set(40, 15.5, Z0 + 0.05);
  const mkWall = (w: number, x: number, z: number, ry: number) => { const m = mk(new PlaneGeometry(w, CEIL), mP, -6); m.position.set(x, CEIL / 2, z); m.rotation.y = ry; };
  mkWall(Z1 - Z0, X0, (Z0 + Z1) / 2, Math.PI / 2);
  mkWall(Z1 - Z0, X1, (Z0 + Z1) / 2, -Math.PI / 2);
  mkWall(X1 - X0, (X0 + X1) / 2, Z1, Math.PI);
  const roofMat = new MeshBasicMaterial({ color: 0x07080a, transparent: true, depthWrite: false, side: DoubleSide });
  room.push(roofMat);
  const roof = mk(new PlaneGeometry(X1 - X0, Z1 - Z0), roofMat, -6);
  roof.rotation.x = Math.PI / 2; roof.position.set((X0 + X1) / 2, CEIL, (Z0 + Z1) / 2);

  // trusses spanning the hall every 13 units, with purlins across them
  const steelDark = fogify(std(0x161a20, 0.75, 0.3, []));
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
  const lampMat = new MeshBasicMaterial({ color: 0xdfe6f0, transparent: true, toneMapped: true });
  room.push(lampMat);
  const L: BufferGeometry[] = [];
  for (const x of lampsX) for (const z of lampsZ) {
    L.push(place(new BoxGeometry(7, 0.22, 0.7), [x, CEIL - 4.6, z]));
    L.push(beam(new Vector3(x - 2.6, CEIL - 3.2, z), new Vector3(x - 2.6, CEIL - 4.5, z), 0.06), beam(new Vector3(x + 2.6, CEIL - 3.2, z), new Vector3(x + 2.6, CEIL - 4.5, z), 0.06));
  }
  mk(merge(L), lampMat, -5);

  // beyond the door, the gantry crane, furniture and light cones
  const outside = buildOutside({ coarse, doorX: DOOR.x, z0: Z0 });
  const props = buildProps({
    geos: o.props ?? null, mpu: metresPerUnit, coarse, hall: { x0: X0, x1: X1, z0: Z0, z1: Z1, ceil: CEIL }, yc,
    cones: [[-30, -14], [30, -14], [0, -18]],
  });
  for (const ob of [...outside.objects, ...props.objects]) group.add(ob);
  room.push(...(outside.materials as MeshBasicMaterial[]), ...(props.materials as MeshStandardMaterial[]));
  const lightsMats = [...outside.lights, ...props.lights];

  const standSet = new Set<Object3D>(standObjs);
  // Lit surfaces with no alpha in their maps are drawn opaque once fully faded in: blending the full-screen floor and the
  // stand every frame cost the hangar ~10 % of the frame rate against the studio. They turn transparent again for a fade.
  const solid = new Set<MeshStandardMaterial | MeshBasicMaterial>([yellow, rubber, steel, figMat, floorMat, ...(outside.materials as MeshBasicMaterial[]), ...(props.materials as MeshStandardMaterial[])]);
  const fade = (m: MeshStandardMaterial | MeshBasicMaterial, v: number) => {
    m.opacity = v;
    if (!solid.has(m)) return;
    const t = v < 0.999;
    if (m.transparent !== t) { m.transparent = t; m.needsUpdate = true; }
  };
  let lastR = 0, lastS = 0;
  const setOpacity = (r: number, s: number) => {
    lastR = r; lastS = s;
    for (const m of room) fade(m, r);
    lampMat.opacity = r * 0.45;
    outside.apply(r, performance.now() / 1000); props.apply(r);
    for (const m of stand) fade(m, s);
    for (const ch of group.children) ch.visible = ch === fill ? true : standSet.has(ch) ? s > 0.004 && (ch !== fig || figOn) : ch === sign ? figOn && r > 0.004 : r > 0.004;
    fill.intensity = 0.5 * r;
  };
  let figOn = true;
  setOpacity(0, 0);

  return {
    group, floorY, setOpacity,
    showFigure(on) { if (on !== figOn) { figOn = on; setOpacity(lastR, lastS); } },
    dispose() {
      group.traverse((ob) => { const m = ob as Mesh; if (m.isMesh) m.geometry.dispose(); });
      for (const m of lightsMats) { (m as PointsMaterial).map?.dispose(); m.dispose(); }
      for (const m of [...room, ...stand]) { (m as MeshStandardMaterial).map?.dispose(); (m as MeshStandardMaterial).roughnessMap?.dispose(); m.dispose(); }
    },
  };
}
