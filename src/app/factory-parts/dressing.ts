import {
  BoxGeometry, BufferGeometry, Curve, CylinderGeometry, ExtrudeGeometry, Matrix4, Quaternion, Shape, SphereGeometry, TorusGeometry, TubeGeometry, Vector3,
} from 'three';
import { shade, strip } from '../hangar-parts/shared';

/**
 * The dressing of the pump room: what stands round a duty pump in a process or water-treatment plant. A standby pump set on its own plinth
 * (duty / standby bays), a common discharge header along the back wall with flanges, supports, gate / butterfly valves, a Y-strainer and
 * gauges, a motor control centre with a cable tray, a workbench with a wheeled tool cabinet and a wall board of hanging tools, a floor
 * trench into a guarded sump, a fire extinguisher, a hose reel, drums and a chain hoist on a monorail over the second bay.
 *
 * Art direction: dark, matte, desaturated silhouettes (vertex colours only, one material, no text); the pump stays the brightest thing.
 * Static: no animation. Low poly: merged primitives, a few thousand triangles per step. Model units (metres), group-local: y = 0 is the
 * plinth top, the plant floor is `floor` (negative), the back wall is z = `wallZ`.
 */
export interface DressingOptions {
  /** Plant floor height (group-local, negative). */
  floor: number;
  /** z of the back wall. */
  wallZ: number;
  /** Phones: leave out the smallest items (bolt heads, small tools, the hand tool box, chain links). */
  coarse: boolean;
}
/** Soft contact shadow painted into the floor texture: centre, radii (m) and strength. */
export interface Foot { x: number; z: number; rx: number; rz: number; a: number }

type C = [number, number, number];
const V = (x: number, y: number, z: number) => new Vector3(x, y, z);
const Y = V(0, 1, 0), Z = V(0, 0, 1);

// ---- palette: linear, dark, desaturated (the room's light is dim; the pump's own materials stay the brightest and most saturated) ----
const P = {
  pump: [0.02, 0.028, 0.041] as C,
  motor: [0.023, 0.031, 0.045] as C,
  guard: [0.07, 0.058, 0.022] as C,
  steel: [0.062, 0.067, 0.072] as C,
  dark: [0.022, 0.025, 0.029] as C,
  base: [0.014, 0.016, 0.019] as C,
  pipe: [0.036, 0.046, 0.052] as C,
  flange: [0.05, 0.057, 0.063] as C,
  valve: [0.026, 0.042, 0.054] as C,
  wheel: [0.095, 0.03, 0.026] as C,
  concrete: [0.07, 0.076, 0.082] as C,
  cab: [0.07, 0.076, 0.082] as C,
  cabDoor: [0.085, 0.092, 0.1] as C,
  glass: [0.01, 0.014, 0.02] as C,
  lampG: [0.03, 0.09, 0.05] as C,
  lampR: [0.1, 0.03, 0.025] as C,
  ochre: [0.12, 0.09, 0.02] as C,
  wood: [0.045, 0.033, 0.026] as C,
  board: [0.026, 0.028, 0.032] as C,
  tool: [0.16, 0.17, 0.18] as C,
  toolDark: [0.09, 0.095, 0.1] as C,
  red: [0.085, 0.024, 0.022] as C,
  redDrawer: [0.1, 0.028, 0.026] as C,
  drumBlue: [0.02, 0.04, 0.07] as C,
  drumOchre: [0.1, 0.07, 0.025] as C,
  dial: [0.2, 0.19, 0.17] as C,
  rubber: [0.012, 0.012, 0.014] as C,
  tray: [0.075, 0.08, 0.085] as C,
};

/** Footprints of everything standing on the floor (the floor texture paints a soft dark pool under each, so nothing floats). */
export const dressingFeet: Foot[] = [
  { x: 3.3, z: 0, rx: 1.6, rz: 0.85, a: 0.5 }, // standby plinth
  { x: 4.45, z: 0, rx: 0.3, rz: 0.3, a: 0.5 }, // its suction collar
  { x: 3.9, z: -1.6, rx: 0.28, rz: 0.28, a: 0.4 }, // its pipe support
  { x: 5.7, z: -2.85, rx: 1.15, rz: 0.7, a: 0.5 }, // motor control centre
  { x: 7.2, z: -2.4, rx: 0.9, rz: 0.9, a: 0.5 }, // tank
  { x: 6.95, z: 1.5, rx: 1.3, rz: 1.1, a: 0.35 }, // sump and its rail
  { x: -6.75, z: -2.85, rx: 1.15, rz: 0.7, a: 0.5 }, // workbench
  { x: -5.5, z: -2.5, rx: 0.62, rz: 0.5, a: 0.5 }, // tool cabinet
  { x: -7.3, z: 0.6, rx: 0.55, rz: 0.95, a: 0.4 }, // cart
  { x: -6.6, z: -1.95, rx: 0.4, rz: 0.25, a: 0.45 }, // hand tool box
  { x: -7.3, z: -1.3, rx: 0.65, rz: 0.55, a: 0.5 }, // drums
  { x: -5.6, z: -2.95, rx: 0.22, rz: 0.22, a: 0.4 }, // header drop
  { x: 7.55, z: -0.8, rx: 0.5, rz: 0.7, a: 0.3 }, // extinguisher and hose reel
];

/** A circular arc of a pipe: from p0 heading d0, turning towards d1 (perpendicular) with centre-line radius rb. */
class Arc3 extends Curve<Vector3> {
  constructor(private p0: Vector3, private d0: Vector3, private d1: Vector3, private rb: number) { super(); }
  getPoint(t: number, target = new Vector3()) {
    const th = (t * Math.PI) / 2;
    return target.copy(this.p0).addScaledVector(this.d1, this.rb).addScaledVector(this.d1, -this.rb * Math.cos(th)).addScaledVector(this.d0, this.rb * Math.sin(th));
  }
}

/** Collects shaded, non-indexed geometry; a handful of primitives with a colour each. */
class Kit {
  list: BufferGeometry[] = [];
  constructor(readonly coarse: boolean) {}
  get seg() { return this.coarse ? 8 : 12; }
  push(g: BufferGeometry, c: C, lo = 0.5, hi = 1) { this.list.push(shade(strip(g), c, lo, hi)); }
  /** Box standing on y0, centred on x, z. */
  box(x: number, y0: number, z: number, w: number, h: number, d: number, c: C, lo = 0.5, hi = 1) {
    this.push(new BoxGeometry(w, h, d).translate(x, y0 + h / 2, z), c, lo, hi);
  }
  /** Cylinder from a to b. */
  cyl(a: Vector3, b: Vector3, r: number, c: C, seg = this.seg, open = false, r1 = r, lo = 0.45, hi = 1) {
    const len = a.distanceTo(b);
    const g = new CylinderGeometry(r1, r, len, seg, 1, open);
    g.applyMatrix4(new Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), new Quaternion().setFromUnitVectors(Y, b.clone().sub(a).normalize()), V(1, 1, 1)));
    this.push(g, c, lo, hi);
  }
  cylY(x: number, y0: number, z: number, r: number, h: number, c: C, seg = this.seg) { this.cyl(V(x, y0, z), V(x, y0 + h, z), r, c, seg); }
  /** Disc (flange, plate) of thickness t starting at p and running along dir. */
  disc(p: Vector3, dir: Vector3, r: number, t: number, c: C, seg = this.seg) { this.cyl(p, p.clone().addScaledVector(dir, t), r, c, seg); }
  torus(at: Vector3, axis: Vector3, R: number, tube: number, c: C, arc = Math.PI * 2, segR = 6, segT = this.coarse ? 12 : 18) {
    const g = new TorusGeometry(R, tube, segR, segT, arc);
    g.applyMatrix4(new Matrix4().compose(at, new Quaternion().setFromUnitVectors(Z, axis.clone().normalize()), V(1, 1, 1)));
    this.push(g, c);
  }
  /** Quarter bend of a pipe. Returns the end point. */
  bend(p0: Vector3, d0: Vector3, d1: Vector3, rb: number, r: number, c: C) {
    this.push(new TubeGeometry(new Arc3(p0, d0, d1, rb), this.coarse ? 5 : 8, r, this.coarse ? 8 : 12, false), c);
    return p0.clone().addScaledVector(d0, rb).addScaledVector(d1, rb);
  }
  /** A handwheel: rim, four spokes, hub; the wheel's axis along `axis`. */
  wheel(hub: Vector3, axis: Vector3, R: number, c: C) {
    this.torus(hub, axis, R, R * 0.09, c, Math.PI * 2, 5, this.coarse ? 12 : 18);
    const a = axis.clone().normalize(), u = new Vector3().crossVectors(a, Math.abs(a.y) > 0.9 ? V(1, 0, 0) : Y).normalize(), w = new Vector3().crossVectors(a, u).normalize();
    for (let i = 0; i < 4; i++) {
      const t = (i / 4) * Math.PI * 2 + 0.4;
      this.cyl(hub, hub.clone().addScaledVector(u, Math.cos(t) * R).addScaledVector(w, Math.sin(t) * R), R * 0.045, c, 5);
    }
    this.cyl(hub.clone().addScaledVector(a, -R * 0.12), hub.clone().addScaledVector(a, R * 0.16), R * 0.15, c, 6);
  }
  /** Bolt heads on a bolt circle (skipped on phones). */
  bolts(c0: Vector3, dir: Vector3, rc: number, n: number, r: number, c: C) {
    if (this.coarse) return;
    const d = dir.clone().normalize(), u = new Vector3().crossVectors(d, Math.abs(d.y) > 0.9 ? V(1, 0, 0) : Y).normalize(), w = new Vector3().crossVectors(d, u).normalize();
    for (let i = 0; i < n; i++) {
      const t = (i / n) * Math.PI * 2 + 0.3, p = c0.clone().addScaledVector(u, Math.cos(t) * rc).addScaledVector(w, Math.sin(t) * rc);
      this.cyl(p, p.clone().addScaledVector(d, r * 1.1), r, c, 6);
    }
  }
  /** A flanged joint (two discs, bolts) across a pipe running along dir. */
  flange(p: Vector3, dir: Vector3, R: number, t: number, c = P.flange) {
    this.disc(p, dir, R, t, c);
    this.bolts(p.clone().addScaledVector(dir, t), dir, R * 0.78, 8, R * 0.07, P.steel);
  }
  /** Extruded outline (tools): shape in x/y, thickness along +z, its top-left at (x, y, z). */
  outline(pts: [number, number][], x: number, y: number, z: number, t: number, c: C, rot = 0) {
    const s = new Shape(); pts.forEach(([px, py], i) => (i ? s.lineTo(px, py) : s.moveTo(px, py))); s.closePath();
    const g = new ExtrudeGeometry(s, { depth: t, bevelEnabled: false });
    g.applyMatrix4(new Matrix4().compose(V(x, y, z), new Quaternion().setFromAxisAngle(Z, rot), V(1, 1, 1)));
    this.push(g, c, 0.8, 1);
  }
}

/** Shifts a whole list in x (the standby bay is the duty pump's layout, one bay along). */
const dx = (k: Kit, from: number, x: number) => { for (let i = from; i < k.list.length; i++) k.list[i].translate(x, 0, 0); };

// ============================================================================================================================
// The standby pump set: a simplified dark copy of the duty set (the shaft along x, suction to +x and into the floor, discharge up and back)
// ============================================================================================================================
function standbySet(k: Kit, fl: number, wallZ: number, hz: number, hy: number) {
  const from = k.list.length;
  // plinth: cast concrete, top at y = 0 (the duty's: 1.95 x 0.74, 0.12 high); a darker grout bed
  k.box(-0.05, fl, 0, 1.95, -fl, 0.74, P.concrete, 0.6, 1);
  k.box(-0.05, -0.004, 0, 1.8, 0.004, 0.62, P.steel, 1, 1);
  // baseplate: a fabricated steel frame, with anchor nuts on the plinth
  k.box(0, 0, 0, 1.72, 0.12, 0.46, P.base, 0.7, 1);
  k.box(0, 0.12, 0.2, 1.72, 0.02, 0.06, P.dark); k.box(0, 0.12, -0.2, 1.72, 0.02, 0.06, P.dark);
  if (!k.coarse) for (const x of [-0.8, -0.16, 0.3, 0.68]) for (const s of [-1, 1]) k.cylY(x, 0.12, s * 0.235, 0.02, 0.028, P.steel, 6);
  // motor: finned barrel with a fan cowl, feet, terminal box
  const my = 0.31;
  k.cyl(V(-0.78, my, 0), V(-0.22, my, 0), 0.165, P.motor);
  for (let i = 0; i < 7; i++) k.cyl(V(-0.74 + i * 0.075, my, 0), V(-0.725 + i * 0.075, my, 0), 0.176, P.motor, k.seg);
  k.cyl(V(-0.9, my, 0), V(-0.78, my, 0), 0.15, P.dark);
  k.cyl(V(-0.92, my, 0), V(-0.9, my, 0), 0.125, P.steel, k.seg);
  k.box(-0.5, 0.12, 0, 0.44, 0.055, 0.34, P.motor); k.box(-0.3, 0.12, 0, 0.1, 0.055, 0.34, P.motor);
  k.box(-0.27, 0.46, 0, 0.14, 0.085, 0.12, P.steel); k.box(-0.27, 0.545, 0, 0.12, 0.018, 0.1, P.dark);
  k.cyl(V(-0.22, my, 0), V(-0.2, my, 0), 0.07, P.steel, k.seg);
  // coupling guard (ochre, dark) and the bearing housing
  k.cyl(V(-0.2, my, 0), V(0.07, my, 0), 0.115, P.guard, k.seg);
  k.box(-0.065, 0.12, 0, 0.27, 0.07, 0.22, P.guard);
  k.cyl(V(0.07, my, 0), V(0.3, my, 0), 0.088, P.pump);
  k.cyl(V(0.2, my, 0), V(0.205, my, 0), 0.1, P.pump, k.seg);
  k.box(0.17, 0.12, 0, 0.14, 0.09, 0.2, P.pump);
  // casing: the volute, its cover and the nozzles
  k.cyl(V(0.3, my, 0), V(0.58, my, 0), 0.215, P.pump, 14);
  k.cyl(V(0.58, my, 0), V(0.6, my, 0), 0.1, P.steel, k.seg);
  k.box(0.46, 0.12, 0, 0.18, 0.06, 0.2, P.pump);
  k.cyl(V(0.58, my, 0), V(0.83, my, 0), 0.07, P.pump);
  k.flange(V(0.806, my, 0), V(1, 0, 0), 0.1, 0.024);
  k.cyl(V(0.6, 0.5, 0), V(0.6, 0.64, 0), 0.052, P.pump);
  k.flange(V(0.6, 0.626, 0), Y, 0.082, 0.022);
  // suction line: out of the flange, a bend, into the floor collar
  const sp = V(0.83 + 0.15, my, 0);
  k.cyl(V(0.83, my, 0), sp, 0.05, P.pipe);
  const se = k.bend(sp, V(1, 0, 0), V(0, -1, 0), 0.12, 0.05, P.pipe);
  k.cyl(se, V(se.x, fl + 0.012, 0), 0.05, P.pipe);
  k.disc(V(se.x, fl, 0), Y, 0.085, 0.012, P.steel);
  k.cyl(V(se.x, fl + 0.012, 0), V(se.x, fl + 0.05, 0), 0.066, P.pipe, k.seg);
  // discharge line: spool, check valve, flanged gate valve with a handwheel, riser, bend, run to the header
  const rd = 0.04;
  let y = 0.648;
  k.cyl(V(0.6, y, 0), V(0.6, y + 0.04, 0), rd, P.pipe); y += 0.04;
  k.flange(V(0.6, y, 0), Y, 0.082, 0.022); y += 0.024;
  k.cyl(V(0.6, y, 0), V(0.6, y + 0.13, 0), 0.052, P.valve); k.cyl(V(0.6, y + 0.02, 0), V(0.6, y + 0.11, 0), 0.062, P.valve, k.seg); y += 0.13; // check valve
  k.flange(V(0.6, y, 0), Y, 0.082, 0.022); y += 0.026;
  k.flange(V(0.6, y, 0), Y, 0.082, 0.022); y += 0.022;
  const vm = V(0.6, y + 0.07, 0);
  k.cyl(V(0.6, y, 0), V(0.6, y + 0.14, 0), 0.052, P.valve); k.cylY(0.6, y + 0.03, 0, 0.068, 0.08, P.valve); y += 0.14; // gate valve body
  k.flange(V(0.6, y, 0), Y, 0.082, 0.022); y += 0.022;
  const sd = V(Math.cos(0.7), 0, Math.sin(0.7)).normalize();
  const n1 = vm.clone().addScaledVector(sd, 0.15);
  k.cyl(vm.clone().addScaledVector(sd, 0.05), n1, 0.034, P.valve); k.disc(n1, sd, 0.05, 0.014, P.valve);
  const hub = vm.clone().addScaledVector(sd, 0.285);
  k.cyl(n1, hub, 0.008, P.steel, 6);
  k.wheel(hub, sd, 0.078, P.wheel);
  const yTop = hy - 0.12;
  k.cyl(V(0.6, y, 0), V(0.6, yTop, 0), rd, P.pipe);
  const be = k.bend(V(0.6, yTop, 0), Y, V(0, 0, -1), 0.12, rd, P.pipe);
  k.cyl(be, V(0.6, hy, hz), rd, P.pipe);
  // one pipe support: post, plate and a U-clamp, as the duty's
  const zs = wallZ * 0.52;
  k.cyl(V(0.6, fl, zs), V(0.6, hy - rd - 0.03, zs), 0.026, P.steel, 4);
  k.box(0.6, fl, zs, 0.2, 0.012, 0.2, P.steel); k.box(0.6, hy - rd - 0.03, zs, 0.15, 0.012, 0.08, P.steel);
  k.torus(V(0.6, hy, zs), Z, rd + 0.008, 0.0045, P.steel, Math.PI * 2, 4, 10);
  dx(k, from, 3.3 - 0.0);
}

// ============================================================================================================================
// Pipework on the back wall: common headers, supports, flanges, valves, a Y-strainer, gauges
// ============================================================================================================================
const HY = 1.18, HZ = -2.95, HR = 0.075;

function gateValve(k: Kit, x: number, hy: number, hz: number, up = 0.3) {
  // flanged body with a belly, a bonnet, yoke posts and a handwheel on a rising stem
  k.cyl(V(x - 0.15, hy, hz), V(x + 0.15, hy, hz), 0.078, P.valve);
  k.flange(V(x - 0.17, hy, hz), V(1, 0, 0), 0.125, 0.022); k.flange(V(x + 0.148, hy, hz), V(1, 0, 0), 0.125, 0.022);
  k.cyl(V(x, hy - 0.12, hz), V(x, hy + 0.12, hz), 0.1, P.valve, k.seg);
  k.cyl(V(x, hy + 0.1, hz), V(x, hy + 0.1 + up * 0.5, hz), 0.05, P.valve);
  k.disc(V(x, hy + 0.1 + up * 0.5, hz), Y, 0.075, 0.02, P.valve);
  for (const s of [-1, 1]) k.cyl(V(x + s * 0.05, hy + 0.12 + up * 0.5, hz), V(x + s * 0.05, hy + 0.1 + up * 1.1, hz), 0.01, P.steel, 6);
  k.cyl(V(x - 0.065, hy + 0.1 + up * 1.1, hz), V(x + 0.065, hy + 0.1 + up * 1.1, hz), 0.013, P.steel, 6);
  k.cyl(V(x, hy + 0.1 + up * 0.5, hz), V(x, hy + 0.1 + up * 1.35, hz), 0.009, P.steel, 6);
  k.wheel(V(x, hy + 0.1 + up * 1.35, hz), Y, 0.15, P.wheel);
}
function butterflyValve(k: Kit, x: number, hy: number, hz: number) {
  // wafer body between flanges, a neck, a gear box and a long lever
  k.cyl(V(x - 0.05, hy, hz), V(x + 0.05, hy, hz), 0.125, P.valve, 14);
  k.flange(V(x - 0.085, hy, hz), V(1, 0, 0), 0.14, 0.03); k.flange(V(x + 0.055, hy, hz), V(1, 0, 0), 0.14, 0.03);
  k.cyl(V(x, hy + 0.1, hz), V(x, hy + 0.24, hz), 0.04, P.valve);
  k.box(x, hy + 0.23, hz, 0.12, 0.05, 0.1, P.valve);
  k.box(x + 0.15, hy + 0.255, hz, 0.34, 0.016, 0.03, P.wheel);
  k.cyl(V(x + 0.31, hy + 0.25, hz), V(x + 0.31, hy + 0.3, hz), 0.016, P.wheel, 6);
  k.box(x - 0.01, hy + 0.205, hz - 0.01, 0.2, 0.012, 0.075, P.steel); // position plate
}
function yStrainer(k: Kit, x: number, hy: number, hz: number) {
  k.cyl(V(x - 0.2, hy, hz), V(x + 0.2, hy, hz), 0.11, P.valve, 14);
  k.flange(V(x - 0.22, hy, hz), V(1, 0, 0), 0.14, 0.022); k.flange(V(x + 0.198, hy, hz), V(1, 0, 0), 0.14, 0.022);
  const d = V(0.62, -0.74, 0.26).normalize(), base = V(x - 0.02, hy, hz);
  k.cyl(base, base.clone().addScaledVector(d, 0.3), 0.065, P.valve, 10);
  k.disc(base.clone().addScaledVector(d, 0.28), d, 0.085, 0.024, P.flange, 10);
  k.cyl(base.clone().addScaledVector(d, 0.304), base.clone().addScaledVector(d, 0.345), 0.02, P.steel, 6);
}
function gauge(k: Kit, x: number, hy: number, hz: number) {
  k.cyl(V(x, hy + HR - 0.01, hz), V(x, hy + HR + 0.1, hz), 0.014, P.steel, 6);
  k.cyl(V(x, hy + HR + 0.1, hz), V(x, hy + HR + 0.16, hz), 0.022, P.steel, 6);
  const c = V(x, hy + HR + 0.2, hz), c1 = c.clone().addScaledVector(Z, 0.034);
  k.cyl(c, c1, 0.055, P.steel, 14);
  k.torus(c1, Z, 0.055, 0.006, P.steel, Math.PI * 2, 5, 14);
  k.cyl(c1, c1.clone().addScaledVector(Z, 0.002), 0.048, P.dial, 14, false, 0.048, 1, 1);
  k.box(x + 0.012, hy + HR + 0.2, hz + 0.037, 0.003, 0.038, 0.002, P.dark, 1, 1); // needle
}
function bracket(k: Kit, x: number, hy: number, hz: number, wallZ: number) {
  // wall bracket under a pipe with a U-clamp
  k.box(x, hy - 0.26, wallZ + 0.012, 0.06, 0.2, 0.01, P.dark);
  k.box(x, hy - HR - 0.025, (hz + wallZ) / 2, 0.04, 0.02, hz - wallZ - 0.02, P.dark);
  k.torus(V(x, hy, hz), Z.clone().cross(Y), HR + 0.012, 0.007, P.steel, Math.PI * 2, 4, 12);
}

function headers(k: Kit, fl: number, wallZ: number, hy: number) {
  const hz = HZ;
  // ---- left header: x -5.0 .. -1.6, a riser from the floor through an elbow, a butterfly valve, a Y-strainer, a gate valve with a
  // handwheel, three gauges, flanged joints and a blind end ----
  const rx = -5.6;
  k.cyl(V(rx, fl + 0.05, hz), V(rx, hy - 0.16, hz), HR, P.pipe);
  k.disc(V(rx, fl, hz), Y, 0.14, 0.014, P.steel);
  k.bolts(V(rx, fl + 0.014, hz), Y, 0.11, 6, 0.008, P.steel);
  k.bend(V(rx, hy - 0.16, hz), Y, V(1, 0, 0), 0.16, HR, P.pipe);
  k.cyl(V(rx + 0.16, hy, hz), V(-1.62, hy, hz), HR, P.pipe);
  butterflyValve(k, -4.4, hy, hz);
  yStrainer(k, -3.35, hy, hz);
  gateValve(k, -2.3, hy, hz);
  k.disc(V(-1.62, hy, hz), V(1, 0, 0), 0.125, 0.03, P.flange); // blind flange at the end
  k.bolts(V(-1.59, hy, hz), V(1, 0, 0), 0.098, 8, 0.009, P.steel);
  for (const x of [-3.95, -2.7, -1.95]) k.flange(V(x, hy, hz), V(1, 0, 0), 0.125, 0.022);
  gauge(k, -3.8, hy, hz); gauge(k, -2.9, hy, hz); gauge(k, -1.8, hy, hz);
  for (const x of [-5.2, -4.7, -2.95, -1.75]) bracket(k, x, hy, hz, wallZ);
  // ---- right header: x 1.7 .. 4.6, the standby pump's discharge tees into it; a flanged end, a bracket each side ----
  k.cyl(V(1.75, hy, hz), V(4.62, hy, hz), HR, P.pipe);
  k.disc(V(1.72, hy, hz), V(1, 0, 0), 0.125, 0.03, P.flange);
  k.bolts(V(1.75, hy, hz), V(1, 0, 0), 0.098, 8, 0.009, P.steel);
  k.disc(V(4.62, hy, hz), V(1, 0, 0), 0.125, 0.03, P.flange);
  k.flange(V(2.7, hy, hz), V(1, 0, 0), 0.125, 0.022);
  k.flange(V(4.15, hy, hz), V(1, 0, 0), 0.125, 0.022);
  gauge(k, 2.2, hy, hz);
  for (const x of [2.3, 4.3]) bracket(k, x, hy, hz, wallZ);
  // the tee where the standby's discharge arrives (a short collar round the joint)
  k.cyl(V(3.9, hy - 0.1, hz + 0.01), V(3.9, hy + 0.1, hz + 0.01), HR + 0.02, P.flange, k.seg);
  // the duty set's discharge enters the wall at x 0.6: a pair of pipe markers, the headers' service bands (a muted green)
  for (const x of [-5.8, -2.9, 2.0, 4.4]) k.cyl(V(x, hy, hz), V(x + 0.05, hy, hz), HR + 0.004, [0.02, 0.06, 0.04], k.seg);
}

// ============================================================================================================================
// Electrical: motor control centre, cable tray, conduit drops, a local isolator
// ============================================================================================================================
function electrical(k: Kit, fl: number, wallZ: number) {
  const zc = wallZ + 0.3, x0 = 4.95, secW = 0.52, n = 3, h = 2.0;
  k.box(x0 + (n * secW) / 2, fl, zc, n * secW + 0.04, 0.1, 0.52, P.base, 1, 1);        // plinth
  k.box(x0 + (n * secW) / 2, fl + 0.1, zc, n * secW, h, 0.5, P.cab, 0.6, 1);             // carcass
  k.box(x0 + (n * secW) / 2, fl + 0.1 + h, zc, n * secW + 0.02, 0.03, 0.52, P.dark);     // top cap
  for (let i = 0; i < n; i++) {
    const cx = x0 + secW * (i + 0.5), zf = zc + 0.25;
    k.box(cx, fl + 0.14, zf + 0.007, secW - 0.035, h - 0.08, 0.014, P.cabDoor, 0.7, 1); // door, a gap between neighbours
    k.box(cx - secW * 0.34, fl + 1.0, zf + 0.02, 0.016, 0.26, 0.016, P.dark);          // handle
    for (let j = 0; j < 5; j++) k.box(cx, fl + 0.36 + j * 0.016, zf + 0.016, secW - 0.14, 0.006, 0.004, P.dark, 1, 1); // louvre slots
    if (i !== 1) {
      k.box(cx, fl + 1.62, zf + 0.015, 0.15, 0.1, 0.006, P.glass, 1, 1);                // small dark window
      for (let j = 0; j < 3; j++) k.cyl(V(cx - 0.12 + j * 0.12, fl + 1.38, zf + 0.014), V(cx - 0.12 + j * 0.12, fl + 1.38, zf + 0.035), 0.018, j === 0 ? P.lampG : j === 1 ? P.steel : P.lampR, 8);
      k.cyl(V(cx + 0.14, fl + 1.2, zf + 0.014), V(cx + 0.14, fl + 1.2, zf + 0.04), 0.02, P.dark, 8);
    } else {
      // a meter section: a larger window and a row of toggles
      k.box(cx, fl + 1.55, zf + 0.015, 0.34, 0.2, 0.006, P.glass, 1, 1);
      for (let j = 0; j < 4; j++) { k.cyl(V(cx - 0.15 + j * 0.1, fl + 1.28, zf + 0.014), V(cx - 0.15 + j * 0.1, fl + 1.28, zf + 0.04), 0.008, P.steel, 6); }
    }
    // gland plate and cable entries on the roof
    k.box(cx, fl + 0.1 + h + 0.03, zc, 0.2, 0.01, 0.2, P.steel);
  }
  // ---- cable tray: a ladder along the wall at y 2.55, from above the cabinet to x -0.4, with rungs, brackets and two conduit drops ----
  const ty = 2.55, tz = wallZ + 0.14, xa = -0.4, xb = x0 + n * secW + 0.1;
  const len = xb - xa;
  k.box((xa + xb) / 2, ty, tz - 0.12, len, 0.07, 0.014, P.tray); k.box((xa + xb) / 2, ty, tz + 0.12, len, 0.07, 0.014, P.tray);
  const rungs = Math.round(len / 0.3);
  for (let i = 0; i <= rungs; i++) k.box(xa + (len * i) / rungs, ty + 0.03, tz, 0.02, 0.014, 0.25, P.tray);
  for (const x of [0.6, 2.6, 4.6]) { k.box(x, ty - 0.1, wallZ + 0.03, 0.04, 0.16, 0.05, P.steel); k.box(x, ty - 0.02, tz, 0.04, 0.012, 0.3, P.steel); }
  // a bundle of cables on the tray
  k.cyl(V(xa, ty + 0.05, tz - 0.05), V(xb, ty + 0.05, tz - 0.05), 0.03, P.rubber, 6);
  k.cyl(V(xa, ty + 0.05, tz + 0.05), V(xb, ty + 0.05, tz + 0.05), 0.024, P.dark, 6);
  // the tray turns down into the cabinet roof, and a conduit drops to the standby's local isolator
  k.cyl(V(x0 + 0.26, ty + 0.03, tz), V(x0 + 0.26, fl + 0.1 + h + 0.04, zc), 0.05, P.dark, 8);
  const ix = 2.55, iy = 0.95;
  k.cyl(V(ix, ty, tz), V(ix, iy + 0.3, wallZ + 0.1), 0.017, P.dark, 6);
  k.box(ix, iy, wallZ + 0.08, 0.22, 0.3, 0.11, P.cabDoor);
  k.box(ix, iy + 0.02, wallZ + 0.14, 0.18, 0.26, 0.01, P.cab);
  k.cyl(V(ix, iy + 0.18, wallZ + 0.145), V(ix, iy + 0.18, wallZ + 0.19), 0.025, P.lampR, 8);
  k.cyl(V(ix, iy + 0.18, wallZ + 0.19), V(ix + 0.05, iy + 0.18, wallZ + 0.215), 0.009, P.lampR, 5);
}

// ============================================================================================================================
// Hoist: a monorail over the second bay, with a trolley and a chain hoist; a sump with its trench
// ============================================================================================================================
function hoist(k: Kit, ceil: number) {
  const by = ceil - 0.32, z = 0.05, xa = 1.4, xb = 5.2, xm = 3.5;
  // I-beam, end stops and two hanger rods to the roof
  k.box((xa + xb) / 2, by, z, xb - xa, 0.025, 0.15, P.steel); k.box((xa + xb) / 2, by + 0.025, z, xb - xa, 0.2 - 0.05, 0.016, P.steel); k.box((xa + xb) / 2, by + 0.175, z, xb - xa, 0.025, 0.15, P.steel);
  for (const x of [xa, xb]) k.box(x, by - 0.02, z, 0.03, 0.26, 0.17, P.dark);
  for (const x of [xa + 0.3, xb - 0.3, (xa + xb) / 2]) { k.cyl(V(x, by + 0.2, z), V(x, ceil, z), 0.015, P.steel, 5); k.box(x, by + 0.2, z, 0.06, 0.02, 0.2, P.steel); }
  // trolley (two side plates and wheels) and the hoist body
  k.box(xm, by - 0.05, z - 0.09, 0.26, 0.06, 0.012, P.dark); k.box(xm, by - 0.05, z + 0.09, 0.26, 0.06, 0.012, P.dark);
  for (const s of [-1, 1]) k.cyl(V(xm + s * 0.07, by + 0.01, z - 0.1), V(xm + s * 0.07, by + 0.01, z + 0.1), 0.03, P.steel, 8);
  k.box(xm, by - 0.4, z, 0.2, 0.34, 0.24, P.ochre.map((v) => v * 0.55) as C, 0.6, 1);
  k.cyl(V(xm, by - 0.3, z + 0.14), V(xm, by - 0.3, z + 0.16), 0.05, P.dark, 10);
  k.box(xm + 0.12, by - 0.4, z, 0.14, 0.22, 0.2, P.dark);
  // the load chain hanging to a hook, with a few links
  const hy = by - 0.4 - 0.7;
  k.cyl(V(xm, by - 0.57, z), V(xm, hy, z), 0.007, P.steel, 4);
  if (!k.coarse) for (let i = 0; i < 6; i++) k.torus(V(xm, by - 0.62 - i * 0.1, z), i % 2 ? Z : V(1, 0, 0), 0.016, 0.004, P.steel, Math.PI * 2, 4, 8);
  k.box(xm, hy - 0.06, z, 0.06, 0.08, 0.05, P.dark);
  k.torus(V(xm, hy - 0.13, z), Z, 0.04, 0.009, P.steel, Math.PI * 1.5, 5, 10);
  // a pendant control on a cable
  k.cyl(V(xm + 0.14, by - 0.4, z), V(xm + 0.2, hy + 0.1, z + 0.05), 0.005, P.rubber, 4);
  k.box(xm + 0.2, hy - 0.05, z + 0.05, 0.05, 0.14, 0.04, P.ochre.map((v) => v * 0.5) as C);
}

function sump(k: Kit, fl: number) {
  const x0 = 6.2, x1 = 7.75, z0 = 0.75, z1 = 2.3, y = fl + 0.004;
  // the trench from the standby bay to the sump: a dark channel with a slatted grating
  const tz = 1.32, tx0 = 1.9, tx1 = x0;
  k.box((tx0 + tx1) / 2, fl, tz, tx1 - tx0, 0.003, 0.3, P.base, 1, 1);
  k.box((tx0 + tx1) / 2, fl + 0.003, tz - 0.16, tx1 - tx0, 0.016, 0.03, P.steel); k.box((tx0 + tx1) / 2, fl + 0.003, tz + 0.16, tx1 - tx0, 0.016, 0.03, P.steel);
  const n = Math.round((tx1 - tx0) / 0.075);
  for (let i = 0; i <= n; i++) k.box(tx0 + ((tx1 - tx0) * i) / n, fl + 0.006, tz, 0.03, 0.012, 0.3, P.dark.map((v) => v * 1.1) as C, 0.8, 1);
  // the sump: a frame with a grating
  k.box((x0 + x1) / 2, fl, (z0 + z1) / 2, x1 - x0, 0.003, z1 - z0, P.base, 1, 1);
  k.box((x0 + x1) / 2, y, z0, x1 - x0, 0.016, 0.04, P.steel); k.box((x0 + x1) / 2, y, z1, x1 - x0, 0.016, 0.04, P.steel);
  k.box(x0, y, (z0 + z1) / 2, 0.04, 0.016, z1 - z0, P.steel); k.box(x1, y, (z0 + z1) / 2, 0.04, 0.016, z1 - z0, P.steel);
  const m = Math.round((x1 - x0) / 0.1);
  for (let i = 1; i < m; i++) k.box(x0 + ((x1 - x0) * i) / m, y + 0.004, (z0 + z1) / 2, 0.03, 0.012, z1 - z0, P.dark.map((v) => v * 1.1) as C, 0.8, 1);
  // a yellow guard rail on the three open sides (a muted ochre): posts, top rail, mid rail, toe plate
  const rail = (ax: number, az: number, bx: number, bz: number) => {
    const L = Math.hypot(bx - ax, bz - az), cnt = Math.max(1, Math.round(L / 1.2));
    for (let i = 0; i <= cnt; i++) { const t = i / cnt; k.box(ax + (bx - ax) * t, fl, az + (bz - az) * t, 0.05, 1.05, 0.05, P.ochre, 0.7, 1); }
    for (const hh of [1.03, 0.55]) k.cyl(V(ax, fl + hh, az), V(bx, fl + hh, bz), 0.022, P.ochre, 6);
    k.cyl(V(ax, fl + 0.05, az), V(bx, fl + 0.05, bz), 0.04, P.ochre, 4);
  };
  const g = 0.18;
  rail(x0 - g, z0 - g, x0 - g, z1 + g); rail(x0 - g, z1 + g, x1 + 0.0, z1 + g); rail(x0 - g, z0 - g, x1, z0 - g);
}

// ============================================================================================================================
// Tools: workbench with a vice, a wheeled tool cabinet, a wall board of hanging tools, a hand tool box
// ============================================================================================================================
const jaw = (cx: number, cy: number, r: number, notch: number, depth: number, down: boolean): [number, number][] => {
  const d = Math.asin(notch / r), out: [number, number][] = [], N = 8, s = down ? -1 : 1;
  for (let i = 0; i <= N; i++) { const t = Math.PI / 2 + d + (i / N) * (Math.PI * 2 - 2 * d); out.push([cx + r * Math.cos(t), cy + s * r * Math.sin(t)]); }
  out.push([cx + notch, cy + s * (r * Math.cos(d) - depth)], [cx - notch, cy + s * (r * Math.cos(d) - depth)]);
  return out;
};
/** A spanner hung head-up: outline of the handle and one open head (tools are drawn from their top, y downwards). */
const spanner = (len: number, w: number, r: number): [number, number][][] => [
  [[-w / 2, -r * 0.5], [w / 2, -r * 0.5], [w / 2, -len + r * 0.5], [-w / 2, -len + r * 0.5]],
  jaw(0, -r, r, r * 0.42, r * 0.9, false),
  jaw(0, -len + r, r * 0.8, r * 0.34, r * 0.7, true),
];
const pliers = (): [number, number][][] => [[[-0.034, -0.22], [-0.016, -0.22], [-0.004, -0.11], [0.004, -0.11], [0.016, -0.22], [0.034, -0.22], [0.018, -0.1], [0.026, -0.04], [0.006, 0.0], [-0.006, 0.0], [-0.026, -0.04], [-0.018, -0.1]]];
const hammer = (): [number, number][][] => [
  [[-0.011, -0.34], [0.011, -0.34], [0.011, -0.05], [-0.011, -0.05]],
  [[-0.05, -0.05], [0.04, -0.05], [0.05, -0.02], [0.05, 0.0], [-0.02, 0.0], [-0.04, 0.012], [-0.08, 0.02], [-0.06, -0.01]],
];
const driver = (len: number): [number, number][][] => [
  [[-0.016, -len * 0.42], [0.016, -len * 0.42], [0.018, -len * 0.12], [0.012, 0], [-0.012, 0], [-0.018, -len * 0.12]],
  [[-0.0035, -len * 0.42], [0.0035, -len * 0.42], [0.0035, -len + 0.012], [0, -len], [-0.0035, -len + 0.012]],
];
const adjustable = (): [number, number][][] => [
  [[-0.013, -0.28], [0.013, -0.28], [0.014, -0.09], [-0.014, -0.09]],
  [[-0.03, -0.09], [0.034, -0.09], [0.04, -0.03], [0.036, 0.0], [0.0, 0.0], [0.0, -0.04], [-0.03, -0.04]],
];
const hacksaw = (): [number, number][][] => [[[0, 0], [0.22, 0], [0.22, -0.012], [0.03, -0.012], [0.03, -0.1], [0.0, -0.1]], [[0.03, -0.012], [0.22, -0.012], [0.22, -0.026], [0.03, -0.026]]];

function tools(k: Kit, fl: number, wallZ: number) {
  const bx = -6.75, bz = wallZ + 0.36;
  // ---- the bench: a thick top, a lower shelf, a back stop, a vice on the left, a few things on it ----
  k.box(bx, 0.86, bz, 1.7, 0.05, 0.62, P.wood, 0.6, 1);
  k.box(bx, 0.81, bz, 1.66, 0.05, 0.58, P.dark);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(bx + sx * 0.78, fl, bz + sz * 0.25, 0.06, 0.86 - fl, 0.06, P.dark);
  k.box(bx, fl + 0.2, bz, 1.66, 0.03, 0.56, P.wood);
  k.box(bx, 0.91, wallZ + 0.07, 1.7, 0.12, 0.02, P.dark);
  // vice
  const vx = bx - 0.6;
  k.box(vx, 0.91, bz + 0.3, 0.16, 0.11, 0.1, P.steel); k.box(vx, 0.91, bz + 0.36, 0.14, 0.09, 0.03, P.dark);
  k.cyl(V(vx, 0.95, bz + 0.38), V(vx, 0.95, bz + 0.52), 0.012, P.steel, 6);
  k.cyl(V(vx - 0.08, 0.95, bz + 0.52), V(vx + 0.08, 0.95, bz + 0.52), 0.007, P.steel, 5);
  // things on the bench: a lamp stand, a bucket, a rag roll (silhouettes)
  k.cyl(V(bx + 0.55, 0.91, bz - 0.12), V(bx + 0.55, 1.3, bz - 0.12), 0.012, P.steel, 5);
  k.cyl(V(bx + 0.55, 1.3, bz - 0.12), V(bx + 0.42, 1.34, bz - 0.04), 0.01, P.steel, 5);
  k.cyl(V(bx + 0.42, 1.34, bz - 0.04), V(bx + 0.38, 1.26, bz - 0.0), 0.05, P.dark, 8, false, 0.02);
  k.cyl(V(bx + 0.1, 0.91, bz + 0.0), V(bx + 0.1, 1.13, bz + 0.0), 0.085, P.drumOchre.map((v) => v * 0.7) as C, k.seg, false, 0.1);
  // ---- the wheeled tool cabinet: body, drawer fronts, handles, a top, four casters ----
  const cx = -5.5, cz = wallZ + 0.7;
  k.box(cx, 0.13, cz, 0.72, 0.8, 0.46, P.red, 0.6, 1);
  k.box(cx, 0.93, cz, 0.76, 0.035, 0.5, P.dark);
  for (let i = 0; i < 5; i++) {
    const dy = 0.17 + i * 0.152;
    k.box(cx, dy, cz + 0.235, 0.66, 0.14, 0.014, i % 2 ? P.red : P.redDrawer, 0.7, 1);
    k.box(cx, dy + 0.095, cz + 0.249, 0.34, 0.016, 0.016, P.steel);
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    k.box(cx + sx * 0.3, 0.045, cz + sz * 0.17, 0.02, 0.09, 0.05, P.steel);
    k.cyl(V(cx + sx * 0.3 - 0.015, 0.05, cz + sz * 0.17), V(cx + sx * 0.3 + 0.015, 0.05, cz + sz * 0.17), 0.05, P.rubber, 10);
  }
  k.box(cx + 0.38, 0.25, cz, 0.02, 0.6, 0.02, P.steel); // push handle
  // ---- the wall board: a dark panel with a frame, and the tools hung on it as silhouettes ----
  const wx = bx, wy = 1.18, W = 1.75, H = 0.92, wz = wallZ + 0.035;
  k.box(wx, wy, wz, W + 0.06, H + 0.06, 0.02, P.dark, 1, 1);
  k.box(wx, wy + 0.03, wz + 0.012, W, H, 0.012, P.board, 1, 1);
  const z0 = wz + 0.02, T = 0.012;
  const hang = (parts: [number, number][][], x: number, y: number, c: C = P.tool, rot = 0) => { for (const p of parts) k.outline(p, x, y, z0, T, c, rot); };
  const top = wy + H - 0.02;
  // a row of spanners, longest to shortest
  const sp = [0.34, 0.31, 0.28, 0.255, 0.23, 0.205, 0.18];
  sp.forEach((l, i) => hang(spanner(l, 0.02 + i * 0.0006, 0.026 - i * 0.0012), wx - 0.72 + i * 0.075, top));
  // pliers (three kinds), an adjustable wrench, a hacksaw
  hang(pliers(), wx - 0.12, top - 0.02); hang(pliers(), wx - 0.0, top - 0.02, P.toolDark); hang(adjustable(), wx + 0.14, top - 0.01);
  if (!k.coarse) { hang(hacksaw(), wx + 0.3, top - 0.01); hang(hacksaw(), wx + 0.3, top - 0.16, P.toolDark); }
  // second row: hammers, screwdrivers
  const r2 = top - 0.41;
  hang(hammer(), wx - 0.69, r2 + 0.0); hang(hammer(), wx - 0.53, r2 + 0.0, P.toolDark);
  [0.2, 0.24, 0.28, 0.17, 0.22].forEach((l, i) => hang(driver(l), wx - 0.36 + i * 0.062, r2 + 0.01));
  if (!k.coarse) { hang(spanner(0.2, 0.018, 0.022), wx + 0.0, r2 + 0.0); hang(spanner(0.17, 0.018, 0.02), wx + 0.06, r2 + 0.0, P.toolDark); }
  hang(pliers(), wx + 0.16, r2 + 0.0); hang(adjustable(), wx + 0.27, r2 + 0.0);
  // a third row of larger spanners and a mallet
  const r3 = top - 0.7;
  [0.26, 0.23, 0.2, 0.18].forEach((l, i) => hang(spanner(l, 0.022, 0.03 - i * 0.002), wx - 0.72 + i * 0.09, r3));
  hang(hammer(), wx - 0.3, r3 + 0.0);
  hang(adjustable(), wx - 0.1, r3 + 0.0, P.toolDark);
  // ---- the hand tool box on the floor: a body, a lid line, a bar handle and two latches ----
  if (!k.coarse) {
    const hx = -6.6, hz = -1.95;
    k.box(hx, fl, hz, 0.5, 0.14, 0.2, P.red, 0.6, 1);
    k.box(hx, fl + 0.14, hz, 0.52, 0.06, 0.22, P.redDrawer, 0.6, 1);
    k.torus(V(hx, fl + 0.2, hz), Z, 0.07, 0.008, P.steel, Math.PI, 5, 10);
    for (const s of [-1, 1]) k.box(hx + s * 0.17, fl + 0.09, hz + 0.105, 0.04, 0.07, 0.01, P.steel);
  }
}

// ============================================================================================================================
// Odds and ends: extinguisher, hose reel (on the right wall), drums
// ============================================================================================================================
function services(k: Kit, fl: number, x1: number) {
  const wx = x1 - 0.04;
  // ---- extinguisher on a wall bracket (muted red), a strap, a valve head, a hose and a handle ----
  const ez = -1.05, ey = 0.3;
  k.cyl(V(wx - 0.09, ey, ez), V(wx - 0.09, ey + 0.46, ez), 0.075, P.red, 10);
  k.push(new SphereGeometry(0.075, 10, 4, 0, Math.PI * 2, 0, Math.PI / 2).translate(wx - 0.09, ey + 0.46, ez), P.red);
  k.cyl(V(wx - 0.09, ey + 0.5, ez), V(wx - 0.09, ey + 0.56, ez), 0.025, P.steel, 6);
  k.box(wx - 0.09, ey + 0.56, ez, 0.09, 0.03, 0.04, P.dark);
  k.cyl(V(wx - 0.09, ey + 0.56, ez + 0.02), V(wx - 0.16, ey + 0.38, ez + 0.06), 0.011, P.rubber, 5);
  k.box(wx - 0.045, ey + 0.34, ez, 0.04, 0.05, 0.19, P.steel); // strap bracket
  k.box(wx - 0.03, ey + 0.1, ez, 0.02, 0.4, 0.04, P.dark);
  // ---- hose reel: a drum between two flanges with hose wound on it, a stand, a nozzle ----
  const rz = -0.35, ry = 0.88, ax = V(-1, 0, 0), c = V(wx - 0.02, ry, rz);
  k.box(wx - 0.02, ry - 0.3, rz, 0.04, 0.62, 0.26, P.dark);
  k.disc(c.clone().addScaledVector(ax, 0.02), ax, 0.3, 0.012, P.red, 18);
  k.disc(c.clone().addScaledVector(ax, 0.17), ax, 0.3, 0.012, P.red, 18);
  k.disc(c.clone().addScaledVector(ax, 0.032), ax, 0.2, 0.138, P.rubber, 16);
  k.cyl(c, c.clone().addScaledVector(ax, 0.2), 0.05, P.steel, 8);
  for (let i = 0; i < 3; i++) { const t = (i / 3) * Math.PI * 2; k.cyl(c.clone().addScaledVector(ax, 0.184), c.clone().addScaledVector(ax, 0.184).add(V(0, Math.cos(t) * 0.29, Math.sin(t) * 0.29)), 0.012, P.red, 5); }
  k.cyl(V(wx - 0.19, ry - 0.3, rz + 0.3), V(wx - 0.19, ry - 0.55, rz + 0.33), 0.014, P.rubber, 5); k.cyl(V(wx - 0.19, ry - 0.55, rz + 0.33), V(wx - 0.19, ry - 0.62, rz + 0.33), 0.022, P.steel, 6);
  // ---- two drums at the left wall: ribbed, a lid ring and a bung ----
  const drum = (x: number, z: number, c: C) => {
    k.cylY(x, fl, z, 0.29, 0.88, c, 14);
    for (const yy of [0.2, 0.44, 0.68]) k.cylY(x, fl + yy, z, 0.298, 0.03, c.map((v) => v * 1.25) as C, 14);
    k.cylY(x, fl + 0.88, z, 0.275, 0.022, P.steel, 14);
    k.cylY(x + 0.1, fl + 0.9, z + 0.06, 0.03, 0.02, P.dark, 8);
  };
  drum(-7.28, -1.45, P.drumBlue); drum(-7.22, -0.78, P.drumOchre.map((v) => v * 0.55) as C);
}

/** The dressing in steps (three draw calls, one per step): the caller awaits a pause between them so none holds a frame. */
export function dressingSteps(o: DressingOptions): (() => BufferGeometry[])[] {
  const fl = o.floor, wz = o.wallZ;
  const ceil = 3.6;
  return [
    () => { const k = new Kit(o.coarse); standbySet(k, fl, wz, HZ, HY); hoist(k, ceil); sump(k, fl); return k.list; },
    () => { const k = new Kit(o.coarse); headers(k, fl, wz, HY); electrical(k, fl, wz); services(k, fl, 8); return k.list; },
    () => { const k = new Kit(o.coarse); tools(k, fl, wz); return k.list; },
  ];
}
