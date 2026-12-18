import {
  Box3, BoxGeometry, BufferGeometry, CanvasTexture, CylinderGeometry, DoubleSide, ExtrudeGeometry, Float32BufferAttribute, Group, HemisphereLight, Material, Matrix4, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, Object3D, PlaneGeometry, Quaternion, RepeatWrapping, Shape, SphereGeometry, SRGBColorSpace, Texture, Vector2, Vector3,
} from 'three';
import { fogify } from './factory-parts/fog';
import { buildPipework } from './factory-parts/pipework';
import { loadProps, type PropGeos } from './hangar-parts/props';
import { beam, canvas, merge, rng, shade, strip } from './hangar-parts/shared';
import type { FactoryDef } from '../types';

export { loadProps };

/**
 * Factory environment (lazy chunk, built in the background like the hangar; nothing of it is downloaded or kept before that): a quiet
 * pump room. The pump set stands on a grouted concrete plinth on a polished epoxy floor with a painted keep-clear line; its suction
 * line leaves through a long bend into the floor, its discharge line (flanged gate valve with handwheel, pressure gauge, one pipe
 * support) runs back to a block-and-steel-cladding wall under a high band of dim windows; a flexible conduit drops from the motor's
 * terminal box to a floor box. Far back, falling into the fog: a vertical tank, a storage cart, a drum, a fire extinguisher. A 1.8 m
 * mannequin (the hangar's) stands beside the pump for scale. Restraint above all: few objects, dark, the pump is the brightest thing.
 *
 * Everything is procedural (canvas textures, merged primitives, ~12 draw calls) except the four props of hangar-props.glb (Poly Haven,
 * CC0, already fetched for the hangar's file). Model units are metres; local y = 0 is the underside of the pump's rubber feet.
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
  /** The room's sky-over-floor fill light (kept in the scene from the start, so building the room never changes the light count). */
  fill: HemisphereLight;
  /** The picked configuration (option id -> choice id). */
  choices: Record<string, string>;
}

export interface Factory {
  group: Group;
  /** World height of the surface the pump stands on (the plinth top): the contact shadow lands here. */
  floorY: number;
  /** World height of the plant floor (the camera never goes below it). */
  roomFloorY: number;
  /** room: floor, walls, plinth, props (0-1). stand: pipework and the mannequin (0-1). */
  setOpacity(room: number, stand: number, aux?: number): void;
  showFigure(on: boolean): void;
  /** The configurator picked another choice (motor frame, baseplate). */
  setConfig(choices: Record<string, string>): void;
  /** Centre lines of the suction and discharge pipes in world (model) space, metres: the water flow runs along them. */
  flowPaths: { suction: number[][]; discharge: number[][] };
  /** 0-1: how much of the water flow is showing. The pipes then turn see-through (Normal) or stay as faint ghosts (X-ray, Cutaway) so the water reads inside them. */
  setFlow(v: number): void;
  /** The room's walls, as the camera may move inside them. */
  bounds: { x0: number; x1: number; z0: number; z1: number; ceil: number };
  triangles: number;
  dispose(): void;
}

/** Height of the concrete plinth the base stands on. */
const PH = 0.12;
const X0 = -8, X1 = 8, Z0 = -3.2, Z1 = 9, CEIL = 3.6;
const WALL_H = CEIL + PH;

/** Loads the scale figure (a quantised, meshopt-packed, vertex-coloured worker: one mesh, floats out) with its own lazy file. */
export async function loadFigure(url: string): Promise<BufferGeometry | null> {
  try {
    const [{ GLTFLoader }, { MeshoptDecoder }] = await Promise.all([import('three/examples/jsm/loaders/GLTFLoader.js'), import('three/examples/jsm/libs/meshopt_decoder.module.js')]);
    const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(url);
    gltf.scene.updateMatrixWorld(true);
    let geo: BufferGeometry | null = null;
    gltf.scene.traverse((ob) => {
      const m = ob as Mesh; if (geo || !m.isMesh) return;
      // the quantised attributes are normalised integers with the scale in the node: bake the node in and hand out plain floats
      const src = m.geometry, g = new BufferGeometry();
      for (const name of ['position', 'normal', 'color']) {
        const a = src.getAttribute(name); if (!a) continue;
        const f = new Float32Array(a.count * 3);
        for (let i = 0; i < a.count; i++) { f[i * 3] = a.getX(i); f[i * 3 + 1] = a.getY(i); f[i * 3 + 2] = a.getZ(i); }
        g.setAttribute(name, new Float32BufferAttribute(f, 3));
      }
      if (src.index) g.setIndex(src.index.clone());
      g.applyMatrix4(m.matrixWorld);
      geo = g;
    });
    return geo;
  } catch (err) {
    console.warn('factory figure not available, using a box silhouette', err);
    return null;
  }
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
const tri = (g: BufferGeometry) => (g.index ? g.index.count : g.getAttribute('position').count) / 3;

/** Wall: concrete block to 1.15 m, steel cladding above, and (back wall) a high band of dim windows. Painted in metres from the floor. */
function paintWall(w: number, windows: boolean): HTMLCanvasElement {
  const h = Math.round((w * WALL_H) / (X1 - X0));
  const c = canvas(w, h), g = c.getContext('2d')!;
  const s = w / (X1 - X0);
  const X = (x: number) => (x - X0) * s, Y = (m: number) => h - m * s;
  const base = g.createLinearGradient(0, Y(0), 0, Y(WALL_H));
  base.addColorStop(0, '#2d3238'); base.addColorStop(0.3, '#20252b'); base.addColorStop(0.7, '#15191d'); base.addColorStop(1, '#090b0d');
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  // block course: mortar joints, a faint highlight above each
  const bh = 1.15;
  g.fillStyle = 'rgba(52,58,66,0.5)'; g.fillRect(0, Y(bh), w, Y(0) - Y(bh));
  for (let m = 0.2, r = 0; m <= bh; m += 0.2, r++) {
    g.fillStyle = 'rgba(0,0,0,0.38)'; g.fillRect(0, Y(m), w, Math.max(1, s * 0.012));
    g.fillStyle = 'rgba(255,255,255,0.03)'; g.fillRect(0, Y(m) - Math.max(1, s * 0.008), w, Math.max(1, s * 0.008));
    for (let x = X0 + (r % 2) * 0.2; x < X1; x += 0.4) { g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(X(x), Y(m + 0.2), Math.max(1, s * 0.01), Y(m) - Y(m + 0.2)); }
  }
  g.fillStyle = 'rgba(190,198,208,0.12)'; g.fillRect(0, Y(bh) - Math.max(1, s * 0.03), w, Math.max(1, s * 0.03));
  g.fillStyle = 'rgba(0,0,0,0.4)'; g.fillRect(0, Y(bh), w, Math.max(1, s * 0.025));
  // profiled steel cladding: fine vertical ribs
  for (let x = X0; x < X1; x += 0.2) {
    g.fillStyle = 'rgba(255,255,255,0.06)'; g.fillRect(X(x), 0, Math.max(1, s * 0.02), Y(bh));
    g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(X(x) + s * 0.09, 0, Math.max(1, s * 0.03), Y(bh));
  }
  // columns: a steel stanchion every 4 m, the wall's structure
  for (let x = -6; x <= 6; x += 4) {
    g.fillStyle = 'rgba(0,0,0,0.42)'; g.fillRect(X(x) - s * 0.14, 0, s * 0.28, h);
    g.fillStyle = 'rgba(190,198,208,0.07)'; g.fillRect(X(x) - s * 0.14, 0, Math.max(1, s * 0.012), h);
  }
  // a dado stripe at the foot
  g.fillStyle = 'rgba(150,114,28,0.3)'; g.fillRect(0, Y(0.16), w, Y(0.1) - Y(0.16));
  if (windows) {
    // a high ribbon of windows (dim dusk daylight): glass, thin mullions, a sill and a faint spill down the wall
    const m0 = 1.8, m1 = 2.5, bay = 1.5;
    const spill = g.createLinearGradient(0, Y(m0), 0, Y(m0 - 1.1));
    spill.addColorStop(0, 'rgba(120,146,176,0.06)'); spill.addColorStop(1, 'rgba(120,146,176,0)');
    g.fillStyle = spill; g.fillRect(X(-7.5), Y(m0), X(7.5) - X(-7.5), Y(m0 - 1.1) - Y(m0));
    g.fillStyle = '#0d0f12'; g.fillRect(X(-7.6), Y(m1 + 0.06), X(7.6) - X(-7.6), Y(m0 - 0.06) - Y(m1 + 0.06));
    const glass = g.createLinearGradient(0, Y(m1), 0, Y(m0));
    glass.addColorStop(0, '#3f5066'); glass.addColorStop(1, '#68798c');
    for (let x = -7.5; x < 7.5 - 0.01; x += bay) {
      g.fillStyle = glass; g.fillRect(X(x) + s * 0.04, Y(m1), s * (bay - 0.08), Y(m0) - Y(m1));
      g.fillStyle = 'rgba(255,255,255,0.10)'; g.fillRect(X(x) + s * 0.04, Y(m1), s * (bay - 0.08), Math.max(1, s * 0.03));
    }
    g.fillStyle = '#0d0f12'; g.fillRect(X(-7.6), Y((m0 + m1) / 2) - s * 0.02, X(7.6) - X(-7.6), s * 0.04); // transom
    g.fillStyle = 'rgba(190,198,208,0.16)'; g.fillRect(X(-7.6), Y(m0 - 0.06), X(7.6) - X(-7.6), Math.max(1, s * 0.02));
  }
  // grain
  const r = rng(7);
  for (let i = 0; i < w * h * 0.004; i++) { g.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.05)'; g.fillRect(r() * w, r() * h, 1.5, 1.5); }
  // darkness above, and towards both ends of the wall
  const top = g.createLinearGradient(0, Y(WALL_H), 0, Y(2.7));
  top.addColorStop(0, 'rgba(4,5,6,0.96)'); top.addColorStop(1, 'rgba(4,5,6,0)');
  g.fillStyle = top; g.fillRect(0, 0, w, Y(2.7));
  const side = g.createLinearGradient(0, 0, w, 0);
  side.addColorStop(0, 'rgba(4,5,6,0.92)'); side.addColorStop(0.2, 'rgba(4,5,6,0.25)'); side.addColorStop(0.5, 'rgba(4,5,6,0)'); side.addColorStop(0.8, 'rgba(4,5,6,0.25)'); side.addColorStop(1, 'rgba(4,5,6,0.92)');
  g.fillStyle = side; g.fillRect(0, 0, w, h);
  return c;
}

/** Epoxy floor: mottled base, saw-cut joints, the keep-clear line and walkway lines, contact darkening, pools of light, falloff. */
function paintFloor(w: number, def: FactoryDef, choices: Record<string, string>): HTMLCanvasElement {
  const h = Math.round((w * (Z1 - Z0)) / (X1 - X0));
  const c = canvas(w, h), g = c.getContext('2d')!;
  const s = w / (X1 - X0);
  const X = (x: number) => (x - X0) * s, Z = (z: number) => (z - Z0) * s;
  g.fillStyle = '#191d22'; g.fillRect(0, 0, w, h);
  const r = rng(11);
  for (let i = 0; i < 90; i++) { // slow mottling: worn and freshly coated patches
    const cx = r() * w, cy = r() * h, rad = (0.8 + r() * 2.6) * s, v = r() < 0.5 ? 255 : 0, a = 0.015 + r() * 0.025;
    const gr = g.createRadialGradient(cx, cy, 0, cx, cy, rad);
    gr.addColorStop(0, `rgba(${v},${v},${v},${a})`); gr.addColorStop(1, `rgba(${v},${v},${v},0)`);
    g.fillStyle = gr; g.fillRect(cx - rad, cy - rad, 2 * rad, 2 * rad);
  }
  for (let i = 0; i < w * h * 0.01; i++) { g.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.06)'; g.fillRect(r() * w, r() * h, 1.2, 1.2); }
  // saw-cut joints every 3 m
  g.fillStyle = 'rgba(3,4,6,0.6)';
  for (let x = X0 + 1; x < X1; x += 3) g.fillRect(X(x), 0, Math.max(1, s * 0.012), h);
  for (let z = Z0 + 0.6; z < Z1; z += 3) g.fillRect(0, Z(z), w, Math.max(1, s * 0.012));
  g.fillStyle = 'rgba(255,255,255,0.03)';
  for (let x = X0 + 1; x < X1; x += 3) g.fillRect(X(x) + Math.max(1, s * 0.012), 0, 1, h);
  // contact darkening: round the plinth, the floor box and the pipe collars and post (soft, wider than the object)
  const soft = (x: number, z: number, rx: number, rz: number, a: number) => {
    const gr = g.createRadialGradient(X(x), Z(z), 0, X(x), Z(z), rx * s);
    gr.addColorStop(0, `rgba(0,0,0,${a})`); gr.addColorStop(0.55, `rgba(0,0,0,${a * 0.5})`); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.save(); g.translate(X(x), Z(z)); g.scale(1, rz / rx); g.translate(-X(x), -Z(z)); g.fillStyle = gr; g.fillRect(X(x) - rx * s, Z(z) - rx * s, 2 * rx * s, 2 * rx * s); g.restore();
  };
  soft(-0.15, 0, 1.75, 0.95, 0.5);
  soft(def.ports.suction.at[0] + 0.29, 0, 0.3, 0.3, 0.55);
  soft(def.ports.discharge.at[0], Z0 * 0.52, 0.28, 0.28, 0.5);
  for (const t of Object.values(def.terminals)) soft(t[0], t[2] - 0.7, 0.24, 0.24, 0.3);
  void choices;
  // the keep-clear line round the pump, in worn yellow, and two walkway lines in front of it
  g.strokeStyle = 'rgba(176,134,30,0.52)'; g.lineWidth = Math.max(2, 0.07 * s);
  g.strokeRect(X(-1.75), Z(-1.2), 3.5 * s, 2.35 * s);
  g.strokeStyle = 'rgba(190,198,208,0.2)'; g.lineWidth = Math.max(2, 0.08 * s);
  for (const z of [3.1, 4.1]) { g.beginPath(); g.moveTo(X(-6.5), Z(z)); g.lineTo(X(6.5), Z(z)); g.stroke(); }
  g.setLineDash([0.5 * s, 0.4 * s]); g.lineWidth = Math.max(1.5, 0.05 * s); g.strokeStyle = 'rgba(190,198,208,0.12)';
  g.beginPath(); g.moveTo(X(-6.5), Z(3.6)); g.lineTo(X(6.5), Z(3.6)); g.stroke(); g.setLineDash([]);
  // a floor drain far left: a dark frame with slats
  g.fillStyle = 'rgba(4,5,7,0.8)'; g.fillRect(X(-4.1), Z(2.0), 0.7 * s, 0.4 * s);
  g.fillStyle = 'rgba(150,160,172,0.12)';
  for (let i = 0; i < 9; i++) g.fillRect(X(-4.1) + (0.05 + i * 0.075) * s, Z(2.0) + 0.04 * s, 0.03 * s, 0.32 * s);
  // pools of light (additive): one broad soft key over the pump, a cold spill under the windows
  g.globalCompositeOperation = 'lighter';
  const pool = (x: number, z: number, rx: number, rz: number, a: number, col = '196,210,230') => {
    const gr = g.createRadialGradient(X(x), Z(z), 0, X(x), Z(z), rx * s);
    gr.addColorStop(0, `rgba(${col},${a})`); gr.addColorStop(0.5, `rgba(${col},${a * 0.38})`); gr.addColorStop(1, `rgba(${col},0)`);
    g.save(); g.translate(X(x), Z(z)); g.scale(1, rz / rx); g.translate(-X(x), -Z(z)); g.fillStyle = gr; g.fillRect(X(x) - rx * s, Z(z) - rx * s, 2 * rx * s, 2 * rx * s); g.restore();
  };
  pool(-0.1, 0, 3.6, 2.4, 0.2);
  pool(-4.6, 0.5, 2.6, 1.6, 0.05);
  pool(4.4, 0.5, 2.6, 1.6, 0.05);
  const spill = g.createLinearGradient(0, Z(Z0), 0, Z(Z0 + 2.4));
  spill.addColorStop(0, 'rgba(120,146,176,0.16)'); spill.addColorStop(1, 'rgba(120,146,176,0)');
  g.fillStyle = spill; g.fillRect(X(-7.4), Z(Z0), 14.8 * s, 2.4 * s);
  g.globalCompositeOperation = 'source-over';
  // the room falls off into darkness with distance from the pump
  const cx = X(0), cz = Z(0), rr = 8.6 * s;
  const fall = g.createRadialGradient(cx, cz, 2.2 * s, cx, cz, rr);
  fall.addColorStop(0, 'rgba(5,6,8,0)'); fall.addColorStop(1, 'rgba(5,6,8,0.92)');
  g.save(); g.fillStyle = fall; g.fillRect(0, 0, w, h); g.restore();
  return c;
}

/** Tileable concrete (plinth): fine speckle and a few soft blotches that wrap round the edges. */
function paintConcrete(n: number, light: number): HTMLCanvasElement {
  const c = canvas(n, n), g = c.getContext('2d')!;
  g.fillStyle = `rgb(${light},${light + 1},${light + 3})`; g.fillRect(0, 0, n, n);
  const r = rng(31);
  for (let i = 0; i < 26; i++) {
    const cx = r() * n, cy = r() * n, rad = (0.1 + r() * 0.2) * n, v = r() < 0.5 ? 255 : 0, a = 0.04 + r() * 0.05;
    for (const ox of [-n, 0, n]) for (const oy of [-n, 0, n]) {
      const gr = g.createRadialGradient(cx + ox, cy + oy, 0, cx + ox, cy + oy, rad);
      gr.addColorStop(0, `rgba(${v},${v},${v},${a})`); gr.addColorStop(1, `rgba(${v},${v},${v},0)`);
      g.fillStyle = gr; g.fillRect(cx + ox - rad, cy + oy - rad, 2 * rad, 2 * rad);
    }
  }
  for (let i = 0; i < n * n * 0.06; i++) { g.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.1)'; g.fillRect(r() * n, r() * n, 1.4, 1.4); }
  return c;
}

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

export function buildFactory(o: FactoryOptions): Factory {
  const { box, def, coarse } = o;
  const floorY = box.min.y - PH;
  const group = new Group();
  group.name = 'environment-factory';
  group.position.set(0, box.min.y, 0);
  const fl = -PH; // the plant floor, group-local
  const fill = o.fill;
  fill.color.set(0xa8b6c6); fill.groundColor.set(0x23272c);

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
  const floorMap = tex(paintFloor(coarse ? 1024 : 2048, def, o.choices), o.anisotropy);
  const rc = canvas(256, Math.round((256 * (Z1 - Z0)) / (X1 - X0))), rg = rc.getContext('2d')!;
  rg.fillStyle = 'rgb(150,150,150)'; rg.fillRect(0, 0, rc.width, rc.height);
  const rr = rng(23);
  for (let i = 0; i < 140; i++) {
    const v = 120 + Math.round(rr() * 50), cx = rr() * rc.width, cy = rr() * rc.height, rad = 8 + rr() * 30;
    const gr = rg.createRadialGradient(cx, cy, 0, cx, cy, rad);
    gr.addColorStop(0, `rgba(${v},${v},${v},0.55)`); gr.addColorStop(1, `rgba(${v},${v},${v},0)`);
    rg.fillStyle = gr; rg.fillRect(cx - rad, cy - rad, 2 * rad, 2 * rad);
  }
  const floorMat = fogify(new MeshStandardMaterial({ map: floorMap, roughnessMap: new CanvasTexture(rc), color: 0x80868d, roughness: 1, metalness: 0, transparent: true, depthWrite: false }));
  if (o.envMap) { floorMat.envMap = o.envMap; floorMat.envMapIntensity = 0.05; }
  room.push(floorMat); solid.add(floorMat);
  const floorM = mk(count(new PlaneGeometry(X1 - X0, Z1 - Z0)), floorMat, -4);
  floorM.rotation.x = -Math.PI / 2; floorM.position.set((X0 + X1) / 2, fl, (Z0 + Z1) / 2);

  // ---- walls and ceiling ----
  const wallBack = tex(paintWall(coarse ? 1536 : 2560, true), o.anisotropy);
  const wallPlain = tex(paintWall(coarse ? 1024 : 1536, false), o.anisotropy);
  let ribs: Texture | null = null;
  if (!coarse) {
    const nc = canvas(32, 4), ng = nc.getContext('2d')!;
    for (let x = 0; x < 32; x++) {
      const a = -Math.cos((x / 32) * Math.PI * 2) * 0.5, l = Math.hypot(a, 1);
      ng.fillStyle = `rgb(${Math.round((a / l * 0.5 + 0.5) * 255)},128,${Math.round((1 / l * 0.5 + 0.5) * 255)})`; ng.fillRect(x, 0, 1, 4);
    }
    ribs = new CanvasTexture(nc); ribs.wrapS = ribs.wrapT = RepeatWrapping; ribs.repeat.set((X1 - X0) / 0.2, 1); ribs.anisotropy = o.anisotropy;
  }
  const wallMat = (map: Texture) => {
    const m = fogify(ribs
      ? new MeshStandardMaterial({ map, normalMap: ribs, normalScale: new Vector2(0.28, 0.28), roughness: 0.75, metalness: 0.15, color: 0x16181c, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.26, envMapIntensity: 0.04, transparent: true, depthWrite: false, side: DoubleSide })
      : new MeshBasicMaterial({ map, transparent: true, depthWrite: false, side: DoubleSide }));
    room.push(m); solid.add(m); return m;
  };
  const mB = wallMat(wallBack), mP = wallMat(wallPlain);
  const back = mk(count(new PlaneGeometry(X1 - X0, WALL_H)), mB, -6);
  back.position.set((X0 + X1) / 2, fl + WALL_H / 2, Z0);
  const mkWall = (w: number, x: number, z: number, ry: number) => { const m = mk(count(new PlaneGeometry(w, WALL_H)), mP, -6); m.position.set(x, fl + WALL_H / 2, z); m.rotation.y = ry; };
  mkWall(Z1 - Z0, X0, (Z0 + Z1) / 2, Math.PI / 2);
  mkWall(Z1 - Z0, X1, (Z0 + Z1) / 2, -Math.PI / 2);
  mkWall(X1 - X0, (X0 + X1) / 2, Z1, Math.PI);
  const roofMat = new MeshBasicMaterial({ color: 0x06070a, transparent: true, depthWrite: false, side: DoubleSide });
  room.push(roofMat); solid.add(roofMat);
  const roof = mk(count(new PlaneGeometry(X1 - X0, Z1 - Z0)), roofMat, -6);
  roof.rotation.x = Math.PI / 2; roof.position.set((X0 + X1) / 2, fl + WALL_H, (Z0 + Z1) / 2);
  // ---- the plinth: cast concrete with a chamfered edge, and the grouted bed under the base ----
  const concrete = tex(paintConcrete(256, 118), o.anisotropy, true);
  const pw = 1.95, pd = 0.74, bevel = 0.014, px = -0.05;
  const shape = new Shape(); shape.moveTo(-pw / 2, -pd / 2); shape.lineTo(pw / 2, -pd / 2); shape.lineTo(pw / 2, pd / 2); shape.lineTo(-pw / 2, pd / 2); shape.closePath();
  const plinthGeo = new ExtrudeGeometry(shape, { depth: PH - 2 * bevel, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 1, steps: 1 });
  plinthGeo.rotateX(-Math.PI / 2).translate(px, -PH + bevel, 0);
  const plinthMat = fogify(new MeshStandardMaterial({ map: concrete, color: 0x3d4247, roughness: 0.92, metalness: 0, transparent: true, envMapIntensity: 0.15 }));
  room.push(plinthMat); solid.add(plinthMat);
  mk(count(plinthGeo), plinthMat, -3);
  const groutC = paintConcrete(128, 150);
  { const g = groutC.getContext('2d')!; g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 6; g.strokeRect(0, 0, 128, 128); }
  const groutTex = tex(groutC, o.anisotropy, true); groutTex.repeat.set(3, 1);
  const groutMat = fogify(new MeshStandardMaterial({ map: groutTex, color: 0x61676d, roughness: 0.88, metalness: 0, transparent: true, envMapIntensity: 0.2 }));
  room.push(groutMat); solid.add(groutMat);
  const grout = mk(count(new PlaneGeometry(1.8, 0.62)), groutMat, -2);
  grout.rotation.x = -Math.PI / 2; grout.position.set(-0.05, 0.0006, 0);

  // ---- the background: tank, props, one dark mass each, merged into one draw ----
  const bg: BufferGeometry[] = [...tank(-5.6, Z0 + 0.8, fl)];
  const geo = o.props, put = (name: string, x: number, y: number, z: number, yaw: number, k = 1) => {
    const g = geo?.[name]; if (!g) return;
    const c = place(g, x, y, z, yaw, k);
    if (!c.getAttribute('normal')) c.computeVertexNormals();
    bg.push(c.getAttribute('color') ? c : shade(c, [0.4, 0.4, 0.4]));
  };
  put('storagecart', -4.7, fl, Z0 + 0.7, 0.12);
  put('barrel1', 2.45, fl, Z0 + 0.45, 0);
  put('barrel3', 3.05, fl, Z0 + 0.6, 0.5);
  const bgMat = fogify(new MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.15, color: 0x66707a, envMapIntensity: 0.18, transparent: true }));
  room.push(bgMat); solid.add(bgMat);
  const bgMerged = merge(bg.map((g) => strip(g)));
  mk(count(bgMerged), bgMat, -5);

  // ---- the scale figure: a plant worker in a hard hat (env/factory-worker.glb, built by scripts/bake-worker.mjs), 1.8 m ----
  const figMat = fogify(new MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, transparent: true, envMapIntensity: 0.45 }));
  stand.push(figMat); solid.add(figMat);
  const bodyGeo = o.figure ? o.figure.clone() : (() => { const g = new BoxGeometry(0.4, 1.8, 0.22).translate(0, 0.9, 0); const n = g.getAttribute('position').count; g.setAttribute('color', new Float32BufferAttribute(new Float32Array(n * 3).fill(0.12), 3)); return g; })();
  // exactly 1.8 m, feet on y = 0 (from the geometry's own bounding box)
  bodyGeo.computeBoundingBox();
  { const bb = bodyGeo.boundingBox!, k = 1.8 / (bb.max.y - bb.min.y); bodyGeo.scale(k, k, k); bodyGeo.translate(0, -bb.min.y * k, 0); bodyGeo.computeBoundingBox(); }
  const figX = -2.8, figZ = -1.6;
  const fig = mk(count(bodyGeo), figMat, -2);
  fig.name = 'factory-figure';
  standObjs.push(fig);
  fig.position.set(figX, fl, figZ);
  fig.rotation.y = 0.95; // turned toward the pump and the camera
  const blobC = canvas(64, 64), bg2 = blobC.getContext('2d')!;
  const bgr = bg2.createRadialGradient(32, 32, 0, 32, 32, 32);
  bgr.addColorStop(0, 'rgba(0,0,0,0.9)'); bgr.addColorStop(0.55, 'rgba(0,0,0,0.45)'); bgr.addColorStop(1, 'rgba(0,0,0,0)');
  bg2.fillStyle = bgr; bg2.fillRect(0, 0, 64, 64);
  const blobMat = new MeshBasicMaterial({ map: new CanvasTexture(blobC), transparent: true, depthWrite: false });
  stand.push(blobMat);
  const blob = mk(count(new PlaneGeometry(1.2, 1.2)), blobMat, -3);
  blob.rotation.x = -Math.PI / 2; blob.position.set(figX, fl + 0.003, figZ);
  standObjs.push(blob);

  // ---- the pipework: meets the pump's own flanges ----
  const pipes = buildPipework({
    suction: def.ports.suction, discharge: def.ports.discharge, terminals: def.terminals, anchors: def.anchors, floorY: fl, wallZ: Z0, coarse,
  });
  const pipeGroup = new Group(); pipeGroup.name = 'factory-pipework';
  for (const ob of pipes.objects) pipeGroup.add(ob);
  group.add(pipeGroup);
  standObjs.push(pipeGroup);
  stand.push(...pipes.materials);
  for (const m of pipes.materials) solid.add(m);
  tris += pipes.triangles;
  pipes.setConfig(o.choices);

  // ---- fading: the room (r) stays in every view mode; the stand (pipework, mannequin) gives way to explode, x-ray and cutaway ----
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
  // the plinth and its grout bed go darker while the pump comes apart (a bright slab would draw the eye from the parts)
  const plinthBase = plinthMat.color.clone(), groutBase = groutMat.color.clone();
  const setOpacity = (r: number, s: number) => {
    lastR = r; lastS = s;
    plinthMat.color.copy(plinthBase).multiplyScalar(0.3 + 0.7 * s); groutMat.color.copy(groutBase).multiplyScalar(0.3 + 0.7 * s);
    for (const m of room) fade(m, r);
    fade(plinthMat, r * (0.3 + 0.7 * s)); fade(groutMat, r * (0.3 + 0.7 * s));
    const pOp = pipeOp(r, s);
    for (const m of stand) fade(m, pipeMats.has(m) ? pOp : s);
    for (const ch of group.children) ch.visible = ch === pipeGroup ? pOp > 0.004 : standSet.has(ch) ? s > 0.004 && (ch !== fig && ch !== blob || figOn) : r > 0.004;
    fill.intensity = 0.42 * r;
  };
  setOpacity(0, 0);

  return {
    group, floorY: box.min.y, roomFloorY: floorY, setOpacity, triangles: tris,
    showFigure(on) { if (on !== figOn) { figOn = on; setOpacity(lastR, lastS); } },
    setConfig(choices) { pipes.setConfig(choices); },
    flowPaths: {
      suction: pipes.flowPaths.suction.map(([x, y, z]) => [x, y + box.min.y, z]),
      discharge: pipes.flowPaths.discharge.map(([x, y, z]) => [x, y + box.min.y, z]),
    },
    setFlow(v) { if (Math.abs(v - flowK) > 0.002) { flowK = v; setOpacity(lastR, lastS); } },
    bounds: { x0: X0, x1: X1, z0: Z0, z1: Z1, ceil: floorY + WALL_H },
    dispose() {
      group.traverse((ob) => { const m = ob as Mesh; if (m.isMesh) m.geometry.dispose(); });
      pipes.dispose();
      for (const m of [...room, ...stand]) { (m as MeshStandardMaterial).map?.dispose(); (m as MeshStandardMaterial).roughnessMap?.dispose(); m.dispose(); }
    },
  };
}
