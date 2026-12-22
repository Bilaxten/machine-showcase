import {
  BoxGeometry, BufferGeometry, Curve, CylinderGeometry, ExtrudeGeometry, Matrix4, Quaternion, Shape, SphereGeometry, TorusGeometry, TubeGeometry, Vector3,
} from 'three';
import { HR, HZ, STOP } from './pipework';
import { shade, strip } from '../hangar-parts/shared';

/**
 * The dressing of the pump room: what stands round a duty pump in a process or water-treatment plant. The common discharge header along the
 * back wall (the duty and the standby pump tee into it) with flanges, supports, valves, a strainer and gauges, a local stop station, roof steel, a motor control centre with a cable tray, a workbench with a wheeled tool cabinet and a wall board of hanging tools, a floor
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
  /** Height of the common discharge header (group-local). */
  headerY: number;
  /** Phones: leave out the smallest items (bolt heads, small tools, the hand tool box, chain links). */
  coarse: boolean;
}
/** Soft contact shadow painted into the floor texture: centre, radii (m) and strength. */

type C = [number, number, number];
const V = (x: number, y: number, z: number) => new Vector3(x, y, z);
const Y = V(0, 1, 0), Z = V(0, 0, 1);

// ---- palette: linear, dark, desaturated (the room's light is dim; the pump's own materials stay the brightest and most saturated) ----
const P = {
  steel: [0.13, 0.138, 0.145] as C,
  dark: [0.022, 0.025, 0.029] as C,
  base: [0.014, 0.016, 0.019] as C,
  pipe: [0.13, 0.145, 0.155] as C,
  flange: [0.15, 0.165, 0.175] as C,
  valve: [0.022, 0.05, 0.08] as C,
  wheel: [0.22, 0.03, 0.022] as C,
  cab: [0.12, 0.13, 0.135] as C,
  cabDoor: [0.16, 0.172, 0.18] as C,
  glass: [0.01, 0.014, 0.02] as C,
  lampG: [0.04, 0.36, 0.14] as C,
  lampR: [0.1, 0.03, 0.025] as C,
  ochre: [0.12, 0.09, 0.02] as C,
  wood: [0.11, 0.075, 0.048] as C,
  board: [0.026, 0.028, 0.032] as C,
  tool: [0.16, 0.17, 0.18] as C,
  toolDark: [0.09, 0.095, 0.1] as C,
  red: [0.16, 0.022, 0.018] as C,
  redDrawer: [0.2, 0.03, 0.024] as C,
  drumBlue: [0.02, 0.04, 0.07] as C,
  drumOchre: [0.1, 0.07, 0.025] as C,
  dial: [0.42, 0.41, 0.38] as C,
  rubber: [0.012, 0.012, 0.014] as C,
  tray: [0.12, 0.125, 0.13] as C,
  band: [0.03, 0.17, 0.09] as C,
  yellow: [0.46, 0.27, 0.015] as C,
  stop: [0.42, 0.02, 0.015] as C,
  roof: [0.05, 0.055, 0.062] as C,
};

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
  /** A grating bar along z: its top and its two long sides, the rest is never seen. */
  slat(x: number, y0: number, z: number, w: number, h: number, d: number, c: C, lo = 0.5, hi = 1) {
    const g = new BoxGeometry(w, h, d).translate(x, y0 + h / 2, z);
    g.setIndex(Array.from(g.index!.array).slice(0, 18)); // +x, -x, +y
    this.push(g, c, lo, hi);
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
    for (let i = 0; i < n; i++) { // open at the foot: that end sits on the flange
      const t = (i / n) * Math.PI * 2 + 0.3, p = c0.clone().addScaledVector(u, Math.cos(t) * rc).addScaledVector(w, Math.sin(t) * rc);
      const g = new CylinderGeometry(r, r, r * 1.1, 6, 1); g.setIndex(Array.from(g.index!.array).slice(0, 54));
      this.push(g.applyMatrix4(new Matrix4().compose(p.addScaledVector(d, r * 0.55), new Quaternion().setFromUnitVectors(Y, d), V(1, 1, 1))), c, 0.45, 1);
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

// ============================================================================================================================
// Pipework on the back wall: common headers, supports, flanges, valves, a Y-strainer, gauges
// ============================================================================================================================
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
  const hz = HZ, X = V(1, 0, 0);
  // ---- the common discharge header: one line along the back wall. Both pumps tee into it (duty at x 0.6, standby at 3.9), it runs left through
  // a butterfly valve, a strainer and a gate valve and goes down into the floor; the right end is blanked off for a third pump ----
  const rx = -5.6;
  k.cyl(V(rx, fl + 0.05, hz), V(rx, hy - 0.16, hz), HR, P.pipe);
  k.disc(V(rx, fl, hz), Y, 0.14, 0.014, P.steel);
  k.bolts(V(rx, fl + 0.014, hz), Y, 0.11, 6, 0.008, P.steel);
  k.bend(V(rx, hy - 0.16, hz), Y, X, 0.16, HR, P.pipe);
  k.cyl(V(rx + 0.16, hy, hz), V(4.62, hy, hz), HR, P.pipe);
  butterflyValve(k, -4.4, hy, hz);
  yStrainer(k, -3.35, hy, hz);
  gateValve(k, -2.3, hy, hz);
  k.disc(V(4.62, hy, hz), X, 0.125, 0.03, P.flange); k.disc(V(4.59, hy, hz), X, 0.125, 0.028, P.flange); // blind flange at the end
  k.bolts(V(4.65, hy, hz), X, 0.098, 8, 0.011, P.steel);
  for (const x of [-3.95, -2.7, -0.7, 1.5, 2.7]) { k.flange(V(x, hy, hz), X, 0.125, 0.022); k.disc(V(x - 0.024, hy, hz), X, 0.125, 0.022, P.flange); }
  for (const x of [0.6, 3.9]) for (const s of [-1, 1]) k.torus(V(x + s * 0.16, hy, hz), X, HR + 0.002, 0.005, P.pipe, Math.PI * 2, 4); // weld beads of the tees
  gauge(k, -3.8, hy, hz); gauge(k, -1.4, hy, hz); gauge(k, 2.2, hy, hz);
  for (const x of [-5.2, -4.7, -2.95, -1.75, -0.35, 1.2, 2.45, 4.3]) bracket(k, x, hy, hz, wallZ);
  // the service bands (green: water)
  for (const x of [-4.9, -1.15, -0.05, 1.75, 4.45]) k.cyl(V(x, hy, hz), V(x + 0.05, hy, hz), HR + 0.002, P.band, k.seg);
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
// At the pump: a local stop station on a post, its conduit into the floor; the roof's steel; the hoist; a sump with its trench
// ============================================================================================================================
function stopStation(k: Kit, x: number, z: number, fl: number) {
  const top = 0.86;
  k.box(x, fl, z, 0.16, 0.012, 0.16, P.steel); k.box(x, fl + 0.012, z, 0.05, top - fl, 0.05, P.dark, 0.7, 1);
  k.box(x, top - 0.09, z + 0.035, 0.2, 0.27, 0.014, P.steel, 0.8, 1);
  k.box(x, top - 0.06, z + 0.075, 0.13, 0.13, 0.07, P.yellow, 0.7, 1);
  k.cyl(V(x, top + 0.005, z + 0.11), V(x, top + 0.005, z + 0.126), 0.024, P.dark, 14); k.cyl(V(x, top + 0.005, z + 0.126), V(x, top + 0.005, z + 0.142), 0.033, P.stop, 18, false, 0.029);
  k.box(x, top + 0.09, z + 0.066, 0.12, 0.07, 0.05, P.cabDoor); k.box(x, top + 0.115, z + 0.095, 0.02, 0.045, 0.012, P.dark); // isolator
  k.cyl(V(x + 0.045, fl, z + 0.03), V(x + 0.045, top - 0.06, z + 0.05), 0.0095, P.rubber, 8);
}
function roofSteel(k: Kit, ceil: number, wallZ: number) {
  for (const x of [-6, -2, 2, 6]) { k.box(x, ceil - 0.2, (wallZ + 9) / 2, 0.014, 0.2, 9 - wallZ, P.roof, 0.7, 1); for (const y of [ceil - 0.2, ceil - 0.02]) k.box(x, y, (wallZ + 9) / 2, 0.14, 0.018, 9 - wallZ, P.roof, 0.7, 1); }
  for (let z = wallZ + 0.7; z < 8.8; z += 1.3) k.box(0, ceil - 0.02, z, 15.9, 0.07, 0.06, P.roof, 0.7, 1);
}
function hoist(k: Kit, ceil: number) {
  const by = ceil - 0.42, z = 0.05, xa = 2.1, xb = 5.4, xm = 3.7, beam = P.yellow.map((v) => v * 0.55) as C;
  k.box((xa + xb) / 2, by, z, xb - xa, 0.02, 0.13, beam, 0.6, 1); k.box((xa + xb) / 2, by + 0.02, z, xb - xa, 0.15, 0.014, beam, 0.6, 1); k.box((xa + xb) / 2, by + 0.17, z, xb - xa, 0.02, 0.13, beam, 0.6, 1);
  for (const x of [xa, xb]) k.box(x, by - 0.02, z, 0.02, 0.23, 0.14, P.dark);
  for (const x of [xa + 0.3, xb - 0.3, (xa + xb) / 2]) for (const s of [-1, 1]) k.cyl(V(x, by + 0.19, z + s * 0.05), V(x, ceil, z + s * 0.05), 0.01, P.steel, 6);
  // trolley and electric chain hoist
  for (const s of [-1, 1]) { k.box(xm, by - 0.06, z + s * 0.085, 0.22, 0.13, 0.01, P.dark); for (const a of [-1, 1]) k.cyl(V(xm + a * 0.06, by + 0.035, z + s * 0.03), V(xm + a * 0.06, by + 0.035, z + s * 0.08), 0.028, P.steel, 12); }
  k.cyl(V(xm - 0.17, by - 0.17, z), V(xm + 0.17, by - 0.17, z), 0.085, P.yellow.map((v) => v * 0.8) as C, 16); for (const a of [-1, 1]) k.cyl(V(xm + a * 0.17, by - 0.17, z), V(xm + a * 0.2, by - 0.17, z), 0.07, P.dark, 16);
  k.cyl(V(xm + 0.1, by - 0.36, z), V(xm + 0.1, by - 0.22, z), 0.045, P.dark, 10, false, 0.06); // chain bag
  const hy = by - 0.95;
  k.cyl(V(xm, by - 0.24, z), V(xm, hy, z), 0.006, P.steel, 6);
  k.cyl(V(xm, hy - 0.07, z), V(xm, hy, z), 0.026, P.yellow, 10, false, 0.018);
  k.torus(V(xm, hy - 0.115, z), Z, 0.032, 0.008, P.steel, Math.PI * 1.5, 6, 12);
  k.cyl(V(xm - 0.16, by - 0.2, z + 0.06), V(xm - 0.2, 0.95, z + 0.1), 0.005, P.rubber, 6); k.box(xm - 0.2, 0.8, z + 0.1, 0.05, 0.16, 0.035, P.yellow, 0.8, 1); // pendant
}

function sump(k: Kit, fl: number) {
  const x0 = 6.2, x1 = 7.75, z0 = 0.75, z1 = 2.3, y = fl + 0.004;
  // the trench from the standby bay to the sump: a dark channel with a slatted grating
  const tz = 1.42, tx0 = -2.3, tx1 = x0;
  k.box((tx0 + tx1) / 2, fl, tz, tx1 - tx0, 0.003, 0.3, P.base, 1, 1);
  k.box((tx0 + tx1) / 2, fl + 0.003, tz - 0.16, tx1 - tx0, 0.016, 0.03, P.steel); k.box((tx0 + tx1) / 2, fl + 0.003, tz + 0.16, tx1 - tx0, 0.016, 0.03, P.steel);
  const n = Math.round((tx1 - tx0) / (k.coarse ? 0.15 : 0.075));
  for (let i = 0; i <= n; i++) k.slat(tx0 + ((tx1 - tx0) * i) / n, fl + 0.006, tz, 0.03, 0.012, 0.3, P.dark.map((v) => v * 1.1) as C, 0.8, 1);
  // the sump: a frame with a grating
  k.box((x0 + x1) / 2, fl, (z0 + z1) / 2, x1 - x0, 0.003, z1 - z0, P.base, 1, 1);
  k.box((x0 + x1) / 2, y, z0, x1 - x0, 0.016, 0.04, P.steel); k.box((x0 + x1) / 2, y, z1, x1 - x0, 0.016, 0.04, P.steel);
  k.box(x0, y, (z0 + z1) / 2, 0.04, 0.016, z1 - z0, P.steel); k.box(x1, y, (z0 + z1) / 2, 0.04, 0.016, z1 - z0, P.steel);
  const m = Math.round((x1 - x0) / 0.1);
  for (let i = 1; i < m; i++) k.slat(x0 + ((x1 - x0) * i) / m, y + 0.004, (z0 + z1) / 2, 0.03, 0.012, z1 - z0, P.dark.map((v) => v * 1.1) as C, 0.8, 1);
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
    () => { const k = new Kit(o.coarse); stopStation(k, STOP.x, STOP.z, fl); roofSteel(k, ceil, wz); hoist(k, ceil); sump(k, fl); return k.list; },
    () => { const k = new Kit(o.coarse); headers(k, fl, wz, o.headerY); electrical(k, fl, wz); services(k, fl, 8); return k.list; },
    () => { const k = new Kit(o.coarse); tools(k, fl, wz); return k.list; },
  ];
}
