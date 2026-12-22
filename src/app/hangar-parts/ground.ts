import {
  BufferGeometry, CanvasTexture, DoubleSide, Float32BufferAttribute, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, Object3D, Quaternion, SRGBColorSpace, Vector3,
} from 'three';
import { fogify } from './fog';
import { canvas, merge } from './shared';
import { Part, rgb, tris, type RGB } from './ground-kit';
import { COL, NARROW, WIDE, airliner, beltLoader, chock, dockStand, dolly, engineStand, fuelTruck, gpu, stairsTruck, towBar, tractor, trafficCone, tug } from './ground-vehicles';
import { doorLeaf, doorTrack, extinguisher, hoseCoil, tube } from './fittings';
import { partition, rollerCabinet, toolBox, toolCart, toolWall, workbench } from './ground-tools';

/**
 * Static, low-poly airport ground equipment for the hangar: parked airliners, a stairs truck, a fuel bowser, a tug and a belt loader on the
 * apron beyond the door; stairs unit, docking stand, a baggage train, a power unit, an engine stand, roller cabinets, tool boxes, a pegboard
 * tool wall and cones inside, in four clusters well away from the engine. Original procedural geometry (merged primitives, vertex colours,
 * no textures but one soft contact-shadow blob). Four draw calls in all: outside solids, outside contact shadows, inside solids, inside
 * contact shadows (the outside ones must draw before the back wall, which is see-through only at the door). Nothing animates.
 */
export interface Ground {
  objects: Object3D[];
  /** What stands inside the hall, merged (clear.ts tells its things apart). */
  inside: Mesh[];
  /** Lit vertex-coloured material (opaque once the room has faded in) and the shadow material (always blended). */
  solid: MeshStandardMaterial[];
  shadows: MeshBasicMaterial[];
  /** The shadows inside the hall. */
  shade: Mesh[];
  triangles: number;
}
export interface GroundOptions { mpu: number; coarse: boolean; doorX: number; doorW: number; doorH: number; z0: number }

const quat = new Quaternion(), up = new Vector3(0, 1, 0);

class Layout {
  readonly solid: BufferGeometry[] = [];
  readonly shade: BufferGeometry[] = [];
  private sp: number[] = []; private su: number[] = []; private sc: number[] = []; private si: number[] = [];
  constructor(private S: number, private baseY: number, private dim = 1) {}
  /** Places a metres-built geometry at (x, z) model units, turned `yaw` about the vertical (forward +x turns toward -z), lifted `lift` metres. */
  put(geo: BufferGeometry, x: number, z: number, yaw: number, foot?: [l: number, w: number, a?: number, ox?: number, oz?: number], lift = 0, k = 1, gain = 1): this {
    const g = geo.clone(), f = this.dim * gain, sc = this.S * k;
    if (f !== 1) { const c = g.getAttribute('color'); for (let i = 0; i < c.count * 3; i++) (c.array as Float32Array)[i] *= f; }
    g.applyMatrix4(new Matrix4().compose(new Vector3(x, this.baseY + lift * sc, z), quat.setFromAxisAngle(up, yaw), new Vector3(sc, sc, sc)));
    this.solid.push(g);
    if (foot) this.blob(x, z, yaw, foot[0] * k, foot[1] * k, foot[2] ?? 0.55, (foot[3] ?? 0) * k, (foot[4] ?? 0) * k);
    return this;
  }
  blob(x: number, z: number, yaw: number, l: number, w: number, a: number, ox = 0, oz = 0) {
    const c = Math.cos(yaw), s = Math.sin(yaw), S = this.S, k = 1 / 0.5625;
    const base = this.sp.length / 3, y = this.baseY + 0.025;
    for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]] as const) {
      const lx = (u - 0.5) * l * k + ox, lz = (v - 0.5) * w * k + oz;
      this.sp.push(x + (lx * c + lz * s) * S, y, z + (-lx * s + lz * c) * S); this.su.push(u, 1 - v); this.sc.push(1, 1, 1, a);
    }
    this.si.push(base, base + 2, base + 1, base, base + 3, base + 2);
  }
  solidGeo(): BufferGeometry | null { return this.solid.length ? merge(this.solid) : null; }
  shadeGeo(): BufferGeometry | null {
    if (!this.si.length) return null;
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.sp, 3)); g.setAttribute('uv', new Float32BufferAttribute(this.su, 2)); g.setAttribute('color', new Float32BufferAttribute(this.sc, 4));
    g.setIndex(this.si);
    return g;
  }
}

/** A soft rounded rectangle (black, alpha only): the footprint is the inner 56 %, the rest is the blur. */
function blobTexture(): CanvasTexture {
  const c = canvas(128, 128), g = c.getContext('2d', { willReadFrequently: true })!, off = 1000;
  g.shadowColor = '#000'; g.shadowBlur = 20; g.shadowOffsetX = off; g.fillStyle = '#000';
  g.beginPath(); g.roundRect(28 - off, 28, 72, 72, 14); g.fill();
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; return t;
}

export interface GroundBuild { outside: () => void; inside: () => void; insideLeft: () => void; inside2: () => void; finish: () => Ground }

/** Built in four steps (`outside`, `inside`, `insideLeft`, `inside2`) so the caller can pause between them. */
export function buildGround(o: GroundOptions): GroundBuild {
  const { mpu, coarse } = o, S = 1 / mpu;
  const out = new Layout(S, -0.05, 0.38), inn = new Layout(S, 0);
  const objects: Object3D[] = [];
  const solid = fogify(new MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0.02, color: 0xc4c8cc, envMapIntensity: 0.5, transparent: true, side: DoubleSide }));
  const shadow = fogify(new MeshBasicMaterial({ map: blobTexture(), vertexColors: true, transparent: true, depthWrite: false }));
  const mesh = (g: BufferGeometry | null, m: MeshStandardMaterial | MeshBasicMaterial, order: number) => {
    if (!g) return; const me = new Mesh(g, m); me.renderOrder = order; me.frustumCulled = false; objects.push(me);
  };
  const X = o.doorX, Z0 = o.z0;

  const outside = () => {
    // beyond the door (the apron is 80 units deep): the wedge the default camera sees through the opening gets the far aircraft
    const spec = (s: typeof NARROW) => airliner(s, coarse ? 16 : 32);
    const narrow = spec(NARROW);
    const plane = (g: BufferGeometry, x: number, z: number, yaw: number, l: number, sp: number) => { out.put(g, x, z, yaw, [l * 0.9, 5.6, 0.5]); out.blob(x, z, yaw, 8, sp * 0.8, 0.2, 4, 0); };
    plane(narrow, X + 72, Z0 - 70, Math.PI, 37, 34);
    plane(spec(WIDE), X - 78, Z0 - 72, 0.5, 58, 55);
    if (!coarse) plane(narrow, X - 18, Z0 - 46, -2.3, 37, 34);
    // ground vehicles in a loose group left of the door's centre, out of the default camera's wedge
    out.put(stairsTruck(true, COL.YEL), X - 8, Z0 - 12, 1.75, [8, 2.8]);
    out.put(fuelTruck(), X - 2, Z0 - 24, 0.12, [8.8, 2.6]);
    out.put(tug(), X - 27, Z0 - 27, 0.5, [4.8, 2.5]);
    if (!coarse) out.put(beltLoader(), X - 18, Z0 - 24, 2.7, [4.6, 2.6]);
  };

  /** A tool corner (local frame: front faces +x, metres, scaled by k): partition and pegboard, workbench, roller cabinet, tool boxes. */
  const corner = (cx: number, cz: number, yaw: number, k: number, gain: number, skin: RGB) => {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const put = (g: BufferGeometry, lx: number, lz: number, foot?: [number, number, number?], lift = 0, rot = 0) =>
      inn.put(g, cx + (lx * c + lz * s) * S * k, cz + (-lx * s + lz * c) * S * k, yaw + rot, foot, lift, k, gain);
    put(partition(), 0, 0);
    put(toolWall(), 0.02, 0, undefined, 1.05);
    put(workbench(), 0.5, 0, [1.0, 3.0, 0.5]);
    put(rollerCabinet(skin), 0.5, -2.5, [0.7, 1.0, 0.5]);
    put(toolBox(true, skin), 0.45, -0.5, undefined, 0.95, 0.35);
    put(toolBox(false, rgb(0x8c7a30)), 1.6, 1.9, [0.5, 0.6, 0.4], 0, 0.5);
  };

  const inside = () => {
    // A, back wall right of the door: power unit; the stairs unit stands along the right wall
    inn.put(stairsTruck(true, rgb(0x838890)), 57, 10, Math.PI / 2, [8, 2.8]);
    inn.put(gpu(), 20, -17.5, 0.22, [3.2, 1.5]);
    // the sliding door: leaves pushed to both sides on three tracks, a step of each one standing in the opening
    const dw = o.doorW * mpu, dh = o.doorH * mpu, leaf = doorLeaf(6.6, dh);
    inn.put(doorTrack(dw, dh), X, Z0, 0);
    for (const s of [-1, 1]) for (let k = 0; k < 3; k++) inn.put(leaf, X + s * (o.doorW / 2 + (6.6 / 2 - 0.5 - k * 0.75) * S), Z0 + (0.12 + k * 0.32) * S, 0);
    // ground power: a black cable from the unit along the floor to the engine bay; a work platform, an air hose and an extinguisher beside the bay
    inn.put(tube(new Part(), [[18.2, 0.5, -17.1], [17.2, 0.06, -16.6], [14.5, 0.05, -15.2], [12.2, 0.05, -12.4], [13.4, 0.05, -9.2], [11.2, 0.05, -6.6], [7.6, 0.05, -6.9], [5.2, 0.05, -5.2]].map(([x, y, z]) => [x * mpu, y * mpu, z * mpu]), 0.032, rgb(0x0e0f11), 120).done(), 0, 0, 0);
    inn.put(dockStand(), 19.5, -11.5, -0.35, [4.4, 2.4], 0, 1, 1.2);
    inn.put(hoseCoil(rgb(0x9a5a18)), 11.2, -4.2, 0.6, [1.4, 1.4, 0.3]);
    inn.put(extinguisher(), 25.5, -5.5, -0.9, [0.6, 0.7, 0.6]);
    inn.put(engineStand(), -3, -15.5, 0.3, [6, 2.0], 0, 0.9, 1.1);
    // the default view's tool corner, right of the worker: a freestanding pegboard wall turned to the camera
    corner(33.5, -11, -2.5, 1.4, 1.5, rgb(0x7a3430));
  };
  const insideLeft = () => {
    // C, left wall: a baggage tractor with two dollies in a row, a tow bar
    inn.put(tractor(), -56, 34, -Math.PI / 2, [3.2, 1.7]);
    inn.put(dolly(), -56, 26.5, -Math.PI / 2 + 0.03, [3.0, 2.0]);
    if (!coarse) inn.put(dolly(), -56, 19.4, -Math.PI / 2 - 0.05, [3.0, 2.0]);
    if (!coarse) inn.put(towBar(), -47, 44, 0.4, [3.6, 1.6, 0.4, 1.7]);
    // D, back wall left of the door: engine stand, a bench with pegboard and a roller cabinet, a tool box
    inn.put(workbench(), -57.5, -25.3, -Math.PI / 2, [1.0, 3.0, 0.5]);
    if (!coarse) inn.put(toolWall(), -57.5, -25.97, -Math.PI / 2, undefined, 1.25);
    inn.put(rollerCabinet(rgb(0x3a3e44), 6), -52.0, -24.9, -Math.PI / 2, [0.7, 1.0, 0.5]);
    inn.put(toolBox(true, rgb(0x3a3e44)), -41.2, -13.4, 0.5, [0.9, 0.7, 0.5]);
  };
  const inside2 = () => {
    // seen from the engine's front: a second tool corner to the left-front, a docking stand with cabinet and trolley to the right, off the visitor's round (hangar.ts, fence)
    corner(-59, 4, 0, 1.25, 1.3, rgb(0x7a3430));
    inn.put(dockStand(), 38, 22, 0.4, [4.4, 2.4], 0, 1.15, 1.15);
    inn.put(rollerCabinet(rgb(0x3a3e44), 6), 30.5, 24.5, 0.4 + Math.PI, [0.7, 1.0, 0.5], 0, 1.2, 1.2);
    inn.put(toolCart(rgb(0x7a3430)), 32.5, 15.5, 0.9, [0.6, 1.0, 0.5], 0, 1.2, 1.2);
    inn.put(toolBox(false, rgb(0x8c7a30)), 34.5, 19.5, 0.2, [0.5, 0.6, 0.4], 0, 1.2, 1.2);
    if (!coarse) {
      for (const [x, z, y] of [[54.7, 3.6, 1.6], [59.3, 3.6, 1.5]] as const) inn.put(chock(), x, z, y, [0.5, 0.3, 0.45]);
      for (const [x, z] of [[24, -3], [41, -5], [43, 17], [31, 31], [-45.5, 33], [-45.5, 12]] as const) inn.put(trafficCone(), x, z, 0, [0.4, 0.4, 0.45]);
    }
  };

  return {
    outside, inside, insideLeft, inside2,
    finish() {
      mesh(out.solidGeo(), solid, -7); mesh(out.shadeGeo(), shadow, -7.2);
      mesh(inn.solidGeo(), solid, -5); mesh(inn.shadeGeo(), shadow, -3.5);
      const t = objects.reduce((n, ob) => n + ((ob as Mesh).material === solid ? tris((ob as Mesh).geometry) : 0), 0);
      return { objects, inside: objects.filter((ob) => (ob as Mesh).material === solid && ob.renderOrder === -5) as Mesh[], solid: [solid], shadows: [shadow], shade: objects.filter((ob) => (ob as Mesh).material === shadow && ob.renderOrder === -3.5) as Mesh[], triangles: t };
    },
  };
}
