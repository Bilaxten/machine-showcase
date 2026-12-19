import {
  BufferGeometry, CanvasTexture, DoubleSide, Float32BufferAttribute, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, Object3D, Quaternion, SRGBColorSpace, Vector3,
} from 'three';
import { fogify } from './fog';
import { canvas, merge } from './shared';
import { rgb, tris } from './ground-kit';
import { COL, NARROW, WIDE, airliner, beltLoader, chock, dockStand, dolly, engineStand, fuelTruck, gpu, stairsTruck, towBar, tractor, trafficCone, tug } from './ground-vehicles';
import { rollerCabinet, toolBox, toolWall, workbench } from './ground-tools';

/**
 * Static, low-poly airport ground equipment for the hangar: parked airliners, a stairs truck, a fuel bowser, a tug and a belt loader on the
 * apron beyond the door; stairs unit, docking stand, a baggage train, a power unit, an engine stand, roller cabinets, tool boxes, a pegboard
 * tool wall and cones inside, in four clusters well away from the engine. Original procedural geometry (merged primitives, vertex colours,
 * no textures but one soft contact-shadow blob). Four draw calls in all: outside solids, outside contact shadows, inside solids, inside
 * contact shadows (the outside ones must draw before the back wall, which is see-through only at the door). Nothing animates.
 */
export interface Ground {
  objects: Object3D[];
  /** Lit vertex-coloured material (opaque once the room has faded in) and the shadow material (always blended). */
  solid: MeshStandardMaterial[];
  shadows: MeshBasicMaterial[];
  triangles: number;
}
export interface GroundOptions { mpu: number; coarse: boolean; doorX: number; z0: number }

const quat = new Quaternion(), up = new Vector3(0, 1, 0);

class Layout {
  readonly solid: BufferGeometry[] = [];
  readonly shade: BufferGeometry[] = [];
  private sp: number[] = []; private su: number[] = []; private sc: number[] = []; private si: number[] = [];
  constructor(private S: number, private baseY: number, private dim = 1) {}
  /** Places a metres-built geometry at (x, z) model units, turned `yaw` about the vertical (forward +x turns toward -z), lifted `lift` metres. */
  put(geo: BufferGeometry, x: number, z: number, yaw: number, foot?: [l: number, w: number, a?: number, ox?: number, oz?: number], lift = 0): this {
    const g = geo.clone();
    if (this.dim !== 1) { const c = g.getAttribute('color'); for (let i = 0; i < c.count * 3; i++) (c.array as Float32Array)[i] *= this.dim; }
    g.applyMatrix4(new Matrix4().compose(new Vector3(x, this.baseY + lift * this.S, z), quat.setFromAxisAngle(up, yaw), new Vector3(this.S, this.S, this.S)));
    this.solid.push(g);
    if (foot) this.blob(x, z, yaw, foot[0], foot[1], foot[2] ?? 0.55, foot[3] ?? 0, foot[4] ?? 0);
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
  const c = canvas(128, 128), g = c.getContext('2d')!, off = 1000;
  g.shadowColor = '#000'; g.shadowBlur = 20; g.shadowOffsetX = off; g.fillStyle = '#000';
  g.beginPath(); g.roundRect(28 - off, 28, 72, 72, 14); g.fill();
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; return t;
}

export interface GroundBuild { outside: () => void; inside: () => void; finish: () => Ground }

/** Built in two steps (`outside`, then `inside`) so the caller can pause between them. */
export function buildGround(o: GroundOptions): GroundBuild {
  const { mpu, coarse } = o, S = 1 / mpu;
  const out = new Layout(S, -0.05, 0.38), inn = new Layout(S, 0);
  const objects: Object3D[] = [];
  const solid = fogify(new MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0.02, color: 0x62676f, envMapIntensity: 0.1, transparent: true, side: DoubleSide }));
  const shadow = fogify(new MeshBasicMaterial({ map: blobTexture(), vertexColors: true, transparent: true, depthWrite: false }));
  const mesh = (g: BufferGeometry | null, m: MeshStandardMaterial | MeshBasicMaterial, order: number) => {
    if (!g) return; const me = new Mesh(g, m); me.renderOrder = order; me.frustumCulled = false; objects.push(me);
  };
  const X = o.doorX, Z0 = o.z0;

  const outside = () => {
    // beyond the door (the apron is 80 units deep): the wedge the default camera sees through the opening gets the far aircraft
    const spec = (s: typeof NARROW) => airliner(s, coarse ? 10 : 12);
    const narrow = spec(NARROW);
    const plane = (g: BufferGeometry, x: number, z: number, yaw: number, l: number, sp: number) => { out.put(g, x, z, yaw, [l * 0.9, 5.6, 0.5]); out.blob(x, z, yaw, 8, sp * 0.8, 0.2, 4, 0); };
    plane(narrow, X + 72, Z0 - 70, Math.PI, 37, 34);
    plane(spec(WIDE), X - 78, Z0 - 72, 0.5, 58, 55);
    if (!coarse) plane(narrow, X - 18, Z0 - 46, -2.3, 37, 34);
    // ground vehicles in a loose group left of the door's centre, out of the default camera's wedge
    out.put(stairsTruck(true, COL.YEL), X - 8, Z0 - 12, 1.75, [8, 2.8]);
    out.put(fuelTruck(), X - 2, Z0 - 24, 0.12, [8.8, 2.6]);
    out.put(tug(), X - 22, Z0 - 9, 0.5, [4.4, 2.3]);
    if (!coarse) out.put(beltLoader(), X - 18, Z0 - 24, 2.7, [4.6, 2.6]);
  };

  const inside = () => {
    // A, back wall to the right of the door: stairs unit, power unit, chocks, cones
    inn.put(stairsTruck(true, rgb(0x838890)), 50, -21, 0, [8, 2.8]);
    inn.put(gpu(), 20, -21.5, 0.22, [3.2, 1.5]);
    // B, right wall: workbench, pegboard tool wall, roller cabinet, tool box on the bench, docking stand
    inn.put(workbench(), 63.15, -14, Math.PI, [1.0, 3.0, 0.5]);
    inn.put(toolWall(), 63.92, -14, Math.PI, undefined, 1.25);
    inn.put(rollerCabinet(COL.RED), 63.0, -9.4, Math.PI, [0.7, 1.0, 0.5]);
    inn.put(toolBox(true, COL.RED), 63.0, -15.4, Math.PI + 0.2, undefined, 0.95);
    inn.put(dockStand(), 58, 34, Math.PI / 2, [4.4, 2.4]);
    inn.put(toolBox(false, COL.YEL), 53.5, 42.5, 0.6, [0.5, 0.6, 0.4]);
    // C, left wall: a baggage tractor with two dollies in a row, a tow bar
    inn.put(tractor(), -56, 34, -Math.PI / 2, [3.2, 1.7]);
    inn.put(dolly(), -56, 26.5, -Math.PI / 2 + 0.03, [3.0, 2.0]);
    if (!coarse) inn.put(dolly(), -56, 19.4, -Math.PI / 2 - 0.05, [3.0, 2.0]);
    if (!coarse) inn.put(towBar(), -47, 44, 0.4, [3.6, 1.6, 0.4, 1.7]);
    // D, back wall to the left of the door: engine stand, a second tool wall with bench and roller cabinet, a tool box
    inn.put(engineStand(), -47, -17, 0.06, [6, 2.0]);
    inn.put(workbench(), -57.5, -25.3, -Math.PI / 2, [1.0, 3.0, 0.5]);
    if (!coarse) inn.put(toolWall(), -57.5, -25.97, -Math.PI / 2, undefined, 1.25);
    inn.put(rollerCabinet(rgb(0x3a3e44), 6), -52.0, -24.9, -Math.PI / 2, [0.7, 1.0, 0.5]);
    inn.put(toolBox(true, rgb(0x3a3e44)), -41.2, -13.4, 0.5, undefined, 0);
    inn.blob(-41.2, -13.4, 0.5, 0.9, 0.7, 0.5);
    if (!coarse) {
      const chocks: [number, number, number][] = [[56.3, -18.9, 0.1], [56.3, -23.1, -0.1]];
      for (const [x, z, y] of chocks) inn.put(chock(), x, z, y, [0.5, 0.3, 0.45]);
      for (const [x, z] of [[27, -13.5], [58, -14.5], [47.8, 24.5], [47.8, 44.5], [-45.5, 33], [-45.5, 12]] as const) inn.put(trafficCone(), x, z, 0, [0.4, 0.4, 0.45]);
    }
  };

  return {
    outside, inside,
    finish() {
      mesh(out.solidGeo(), solid, -7); mesh(out.shadeGeo(), shadow, -7.2);
      mesh(inn.solidGeo(), solid, -5); mesh(inn.shadeGeo(), shadow, -3.5);
      const t = objects.reduce((n, ob) => n + ((ob as Mesh).material === solid ? tris((ob as Mesh).geometry) : 0), 0);
      return { objects, solid: [solid], shadows: [shadow], triangles: t };
    },
  };
}
