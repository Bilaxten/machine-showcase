import { BufferGeometry, Vector3 } from 'three';
import { Part, rgb } from './ground-kit';

/** Ground support equipment and aircraft, built in metres (x forward, y up, z to the side, floor at 0). Muted dusk palette, no livery. */
const WHITE = rgb(0x9a9ea4), GREY = rgb(0x575c63), GRAPH = rgb(0x2a2e34), DARK = rgb(0x181b1f), STEEL = rgb(0x44596d), YEL = rgb(0x8c7a30), ORG = rgb(0x8a4f2a), GLASS = rgb(0x0a1017), RED = rgb(0x6e2c2a);
export const COL = { WHITE, GREY, GRAPH, DARK, STEEL, YEL, ORG, GLASS, RED };

/** Passenger stairs truck: cab in front, platform over it, a long flight with rails running down to the rear. */
export function stairsTruck(cab = true, body = YEL): BufferGeometry {
  const p = new Part();
  p.box(0, 0.85, 0, 7.4, 0.5, 2.1, GRAPH);
  if (cab) {
    p.prism([[1.9, 1.1], [1.9, 2.55], [3.05, 2.55], [3.72, 1.95], [3.72, 1.1]], -1.1, 1.1, body);
    p.box(3.33, 2.22, 0, 0.05, 0.85, 1.9, GLASS, { rz: -0.84 });
    for (const s of [-1, 1]) p.box(2.55, 2.0, s * 1.11, 1.2, 0.62, 0.04, GLASS);
  }
  for (const s of [-1, 1]) for (const x of [1.4, 3.4]) p.box(x, 2.45, s * 1.0, 0.2, 2.3, 0.2, GREY);
  p.box(2.45, 3.62, 0, 3.0, 0.16, 2.6, GREY);
  p.box(4.05, 3.3, 0, 0.3, 0.5, 1.9, DARK);
  // the flight: a sawtooth profile, 17 treads from the rear foot up to the platform
  const n = 17, run = 0.3, rise = 0.2, x0 = 1.3 - n * run, pts: [number, number][] = [[x0, 0.28]];
  for (let i = 0; i < n; i++) { const x = x0 + i * run, y = 0.28 + (i + 1) * rise; pts.push([x, y], [x + run, y]); }
  pts.push([1.3, 3.55], [x0 + 0.4, 0.28]);
  p.prism(pts, -0.58, 0.58, GREY);
  for (const s of [-1, 1]) {
    p.prism([[x0, 0.28], [1.3, 3.55], [1.3, 3.2], [x0 + 0.3, 0.1]], s > 0 ? 0.58 : -0.66, s > 0 ? 0.66 : -0.58, body);
    p.bar([x0 + 0.1, 1.2, s * 0.7], [1.3, 4.55, s * 0.7], 0.08, YEL);
    p.bar([x0 + 0.1, 0.8, s * 0.7], [1.3, 4.15, s * 0.7], 0.05, YEL);
    for (let i = 0; i <= 4; i++) { const t = i / 4, x = x0 + 0.1 + (1.2 - x0 - 0.1) * t; p.bar([x, 0.5 + 3.3 * t, s * 0.7], [x, 1.3 + 3.3 * t, s * 0.7], 0.06, YEL); }
    p.bar([1.3, 3.7, s * 1.28], [3.9, 3.7, s * 1.28], 0.06, YEL); p.bar([1.3, 4.2, s * 1.28], [3.9, 4.2, s * 1.28], 0.06, YEL);
    for (const x of [1.3, 3.9]) p.bar([x, 3.7, s * 1.28], [x, 4.7, s * 1.28], 0.06, YEL);
  }
  p.bar([3.9, 4.2, -1.28], [3.9, 4.2, 1.28], 0.06, YEL);
  p.box(x0 + 0.1, 0.18, 0, 0.5, 0.18, 1.3, DARK);
  for (const x of [2.5, -2.7]) for (const s of [-1, 1]) p.wheel(x, 0.55, s * 1.12, 0.55, 0.36, GREY);
  return p.done();
}

/** Pushback tug: low, wide, a small cab at the back. */
export function tug(): BufferGeometry {
  const p = new Part();
  p.prism([[-2.3, 0.38], [-2.35, 0.92], [-2.1, 1.06], [1.9, 1.02], [2.35, 0.84], [2.35, 0.38]], -1.15, 1.15, YEL, 0.07);
  p.prism([[-1.75, 1.0], [-1.62, 1.92], [-1.45, 2.05], [0.05, 2.05], [0.2, 1.92], [0.52, 1.0]], -0.92, 0.92, WHITE, 0.09);
  p.box(-2.36, 0.62, 0, 0.06, 0.34, 1.9, GRAPH); p.box(1.3, 1.06, 0, 1.1, 0.05, 1.5, GRAPH);
  p.box(0.37, 1.52, 0, 0.04, 0.62, 1.5, GLASS, { rz: 0.33 }); p.box(-1.69, 1.52, 0, 0.04, 0.6, 1.5, GLASS, { rz: -0.14 });
  for (const s of [-1, 1]) p.box(-0.72, 1.55, s * 0.925, 1.45, 0.58, 0.03, GLASS);
  p.cyl(-0.7, 2.14, 0, 0.09, 0.14, 'y', ORG, 12);
  p.box(2.42, 0.55, 0, 0.16, 0.3, 0.9, GRAPH);
  for (const x of [1.35, -1.35]) for (const s of [-1, 1]) p.wheel(x, 0.5, s * 1.1, 0.5, 0.42, GREY);
  return p.done();
}

/** Fuel bowser: cylindrical tank on a truck chassis. */
export function fuelTruck(): BufferGeometry {
  const p = new Part();
  p.box(-0.5, 0.85, 0, 8.0, 0.4, 2.0, GRAPH);
  p.prism([[2.6, 1.05], [2.6, 2.55], [3.7, 2.55], [4.3, 1.9], [4.3, 1.05]], -1.05, 1.05, STEEL);
  p.box(3.95, 2.2, 0, 0.05, 0.85, 1.8, GLASS, { rz: -0.8 });
  for (const s of [-1, 1]) p.box(3.2, 2.0, s * 1.06, 1.0, 0.62, 0.04, GLASS);
  p.cyl(-1.0, 2.2, 0, 1.2, 5.6, 'x', WHITE, 24);
  p.cyl(1.9, 2.2, 0, 1.2, 0.3, 'x', GREY, 24, 0.9);
  p.box(-1.0, 3.45, 0, 0.9, 0.2, 0.9, GREY);
  p.box(-3.5, 1.7, 0, 1.0, 1.2, 2.0, GREY);
  p.box(-1.0, 1.05, 0, 5.0, 0.3, 2.3, DARK);
  for (const s of [-1, 1]) p.bar([-3.0, 3.0, s * 0.9], [1.0, 3.0, s * 0.9], 0.06, GRAPH);
  for (const x of [3.3, -1.6, -3.1]) for (const s of [-1, 1]) p.wheel(x, 0.6, s * 1.1, 0.6, 0.4, GREY);
  return p.done();
}

/** Belt loader: a chassis with an inclined conveyor. */
export function beltLoader(): BufferGeometry {
  const p = new Part();
  p.box(0, 0.8, 0, 4.2, 0.5, 1.9, GRAPH);
  p.prism([[-2.3, 0.95], [1.9, 2.75], [1.9, 3.15], [-2.3, 1.4]], -0.55, 0.55, DARK);
  p.prism([[-2.3, 1.4], [1.9, 3.15], [1.9, 3.3], [-2.3, 1.55]], -0.5, 0.5, GRAPH);
  for (const s of [-1, 1]) p.prism([[-2.3, 0.95], [1.9, 2.75], [1.9, 3.45], [-2.3, 1.7]], s * 0.62 - (s > 0 ? 0 : 0.06), s * 0.62 + (s > 0 ? 0.06 : 0), YEL);
  p.box(1.3, 1.6, -0.95, 1.2, 1.5, 0.9, YEL);
  p.box(1.3, 2.5, -0.95, 1.3, 0.1, 1.0, GREY);
  p.box(1.3, 2.05, -1.42, 0.8, 0.5, 0.04, GLASS);
  p.bar([-1.5, 1.2, 0.8], [-1.5, 0.5, 0.8], 0.1, GREY);
  for (const x of [1.35, -1.35]) for (const s of [-1, 1]) p.wheel(x, 0.45, s * 1.0, 0.45, 0.3, GREY);
  return p.done();
}

/** Baggage tractor: short body, an open cab under a roof, towing hitch at the back. */
export function tractor(): BufferGeometry {
  const p = new Part();
  p.prism([[-1.4, 0.35], [-1.4, 0.95], [0.1, 0.95], [0.1, 1.15], [1.0, 1.15], [1.35, 0.85], [1.35, 0.35]], -0.72, 0.72, STEEL);
  p.box(-0.4, 1.05, 0, 0.6, 0.12, 1.1, DARK);
  p.box(0.0, 1.7, 0, 0.1, 1.0, 1.3, GLASS, { rz: 0.15 });
  for (const s of [-1, 1]) for (const x of [-0.9, 0.2]) p.bar([x, 1.0, s * 0.7], [x, 2.15, s * 0.7], 0.07, GRAPH);
  p.box(-0.35, 2.2, 0, 1.55, 0.09, 1.6, GRAPH);
  p.box(-1.55, 0.5, 0, 0.25, 0.25, 0.5, DARK);
  for (const x of [0.85, -0.85]) for (const s of [-1, 1]) p.wheel(x, 0.4, s * 0.72, 0.4, 0.3, GREY);
  return p.done();
}

/** Baggage dolly: a low deck with rails, a drawbar eye in front. */
export function dolly(): BufferGeometry {
  const p = new Part();
  p.box(0, 0.5, 0, 3.0, 0.12, 1.8, GRAPH);
  p.box(0, 0.32, 0, 2.6, 0.12, 1.4, DARK);
  for (const s of [-1, 1]) { p.bar([-1.5, 0.95, s * 0.9], [1.5, 0.95, s * 0.9], 0.06, STEEL); for (const x of [-1.5, 0, 1.5]) p.bar([x, 0.5, s * 0.9], [x, 0.95, s * 0.9], 0.06, STEEL); }
  p.bar([-1.5, 0.95, -0.9], [-1.5, 0.95, 0.9], 0.06, STEEL); p.bar([1.5, 0.95, -0.9], [1.5, 0.95, 0.9], 0.06, STEEL);
  p.bar([1.5, 0.4, -0.7], [2.55, 0.4, 0], 0.08, DARK); p.bar([1.5, 0.4, 0.7], [2.55, 0.4, 0], 0.08, DARK);
  p.ring(2.6, 0.4, 0, 0.1, 0.035, GREY, { rx: Math.PI / 2 });
  for (const x of [1.0, -1.0]) for (const s of [-1, 1]) p.wheel(x, 0.28, s * 0.85, 0.28, 0.2, GREY, 10);
  return p.done();
}

/** Ground power unit: a boxy generator set on a small trailer, with a coiled cable. */
export function gpu(): BufferGeometry {
  const p = new Part();
  p.prism([[-1.1, 0.3], [-1.1, 1.6], [1.1, 1.6], [1.1, 0.3]], -0.6, 0.6, WHITE);
  p.box(0, 1.65, 0, 2.3, 0.1, 1.3, GREY);
  for (const s of [-1, 1]) for (let i = 0; i < 4; i++) p.box(-0.6 + i * 0.4, 1.0, s * 0.605, 0.22, 0.6, 0.03, DARK);
  p.box(1.12, 1.1, 0, 0.04, 0.5, 0.8, GRAPH);
  p.bar([1.1, 0.55, 0], [2.3, 0.6, 0], 0.07, GRAPH); p.bar([2.3, 0.5, -0.25], [2.3, 0.7, 0.25], 0.07, GRAPH);
  p.ring(-0.2, 1.9, 0, 0.3, 0.09, ORG, { rx: Math.PI / 2 }, Math.PI * 2, 10);
  p.bar([-1.1, 0.3, -0.5], [-1.1, 0.25, 0.5], 0.1, DARK);
  for (const s of [-1, 1]) p.wheel(-0.1, 0.3, s * 0.68, 0.3, 0.22, GREY, 10);
  return p.done();
}

/** Aircraft tow bar: an A-frame with an eye and two small wheels. */
export function towBar(): BufferGeometry {
  const p = new Part();
  p.bar([0, 0.28, 0], [3.4, 0.28, 0.65], 0.11, YEL); p.bar([0, 0.28, 0], [3.4, 0.28, -0.65], 0.11, YEL);
  p.bar([2.3, 0.28, 0.45], [2.3, 0.28, -0.45], 0.08, YEL);
  p.ring(-0.1, 0.28, 0, 0.14, 0.05, GREY, { rx: Math.PI / 2 });
  p.bar([3.4, 0.28, 0.75], [3.4, 0.28, -0.75], 0.12, GRAPH);
  for (const s of [-1, 1]) p.wheel(3.4, 0.18, s * 0.82, 0.18, 0.1, GREY, 8);
  return p.done();
}

/** Engine transport stand: base frame on castors with two saddle arches (empty). */
export function engineStand(): BufferGeometry {
  const p = new Part();
  for (const s of [-1, 1]) p.bar([-2.8, 0.45, s * 0.85], [2.8, 0.45, s * 0.85], 0.16, STEEL, 0.22);
  for (const x of [-2.6, 0, 2.6]) p.bar([x, 0.45, -0.85], [x, 0.45, 0.85], 0.14, STEEL, 0.2);
  for (const x of [-1.6, 1.6]) {
    p.ring(x, 2.0, 0, 1.55, 0.09, STEEL, { rz: Math.PI, ry: Math.PI / 2 }, Math.PI, 14);
    for (const s of [-1, 1]) p.bar([x, 0.5, s * 0.8], [x, 1.6, s * 1.0], 0.11, STEEL);
    p.box(x, 0.55 + 0.01, 0, 0.1, 0.1, 1.9, GRAPH);
  }
  p.bar([-1.6, 0.9, 0], [1.6, 0.9, 0], 0.08, GRAPH);
  for (const x of [-2.6, 2.6]) for (const s of [-1, 1]) { p.cyl(x, 0.3, s * 0.85, 0.07, 0.3, 'y', GRAPH, 6); p.wheel(x, 0.14, s * 0.85, 0.14, 0.09, GREY, 8); }
  return p.done();
}

/** Maintenance docking platform: a work deck on a braced frame with rails, a short stair and castors. */
export function dockStand(): BufferGeometry {
  const p = new Part();
  const W = 2.2, L = 4.2, H = 2.5;
  for (const x of [-L / 2 + 0.15, L / 2 - 0.15]) for (const s of [-1, 1]) p.bar([x, 0.25, s * (W / 2 - 0.15)], [x, H, s * (W / 2 - 0.15)], 0.14, STEEL);
  for (const s of [-1, 1]) { p.bar([-L / 2 + 0.15, 0.4, s * (W / 2 - 0.15)], [L / 2 - 0.15, 1.9, s * (W / 2 - 0.15)], 0.07, GREY); p.bar([-L / 2 + 0.15, 1.9, s * (W / 2 - 0.15)], [L / 2 - 0.15, 0.4, s * (W / 2 - 0.15)], 0.07, GREY); }
  p.box(0, H, 0, L, 0.12, W, GREY);
  for (const s of [-1, 1]) { p.bar([-L / 2, H + 1.0, s * W / 2], [L / 2, H + 1.0, s * W / 2], 0.06, YEL); p.bar([-L / 2, H + 0.5, s * W / 2], [L / 2, H + 0.5, s * W / 2], 0.05, YEL); }
  p.bar([-L / 2, H + 1.0, -W / 2], [-L / 2, H + 1.0, W / 2], 0.06, YEL);
  for (const x of [-L / 2, 0, L / 2]) for (const s of [-1, 1]) p.bar([x, H, s * W / 2], [x, H + 1.0, s * W / 2], 0.06, YEL);
  // the access stair at one end
  const n = 12, run = 0.28;
  const st: [number, number][] = [[L / 2 + n * run, 0.2]];
  for (let i = 0; i < n; i++) { const x = L / 2 + (n - 1 - i) * run, y = 0.2 + (i + 1) * (H - 0.2) / n; st.push([x + run, y], [x, y]); }
  st.push([L / 2, 0.2]);
  p.prism(st, -0.45, 0.45, GREY);
  for (const s of [-1, 1]) { p.bar([L / 2 + n * run, 1.0, s * 0.55], [L / 2, H + 1.0, s * 0.55], 0.06, YEL); }
  for (const x of [-L / 2 + 0.15, L / 2 - 0.15]) for (const s of [-1, 1]) p.wheel(x, 0.2, s * (W / 2 - 0.15), 0.2, 0.14, GRAPH, 8);
  return p.done();
}

export function chock(): BufferGeometry {
  return new Part().prism([[0, 0], [0.42, 0], [0.42, 0.04], [0.02, 0.22], [0, 0.22]], -0.11, 0.11, YEL).done();
}
export function trafficCone(): BufferGeometry {
  const p = new Part();
  p.box(0, 0.02, 0, 0.4, 0.04, 0.4, DARK);
  p.cone(0, 0.38, 0, 0.14, 0.72, ORG, 8);
  p.cyl(0, 0.42, 0, 0.075, 0.1, 'y', WHITE, 8, 0.09);
  return p.done();
}

// ---- aircraft ----------------------------------------------------------------------------------------------------------

export interface AirlinerSpec {
  length: number; radius: number; span: number; rootChord: number; sweep: number; engR: number; engY: number; windows: boolean; engineX: number; fin: number; widebody?: boolean;
}
export const NARROW: AirlinerSpec = { length: 37, radius: 2.0, span: 34, rootChord: 6.2, sweep: 0.46, engR: 1.0, engY: 1.1, windows: true, engineX: 14, fin: 6.4 };
export const WIDE: AirlinerSpec = { length: 58, radius: 3.0, span: 55, rootChord: 9.5, sweep: 0.58, engR: 1.55, engY: 1.6, windows: true, engineX: 22, fin: 9.6, widebody: true };

/** A parked twin-engine airliner, nose toward +x: tapered fuselage with an upswept tail, swept low wings with engines, fin, tail planes, gear. */
export function airliner(s: AirlinerSpec, seg = 12): BufferGeometry {
  const p = new Part(), L = s.length, R = s.radius, cy = R + 1.3 + (s.widebody ? 0.5 : 0);
  const hull = rgb(0x888d94), engC = rgb(0x30343a), fin = rgb(0x7a8089);
  // nose at x = +L/2: profile from tail (x = -L/2) forward
  const prof: [number, number][] = [[-L / 2, 0.15], [-L / 2 + 1.5, 0.55], [-L / 2 + 5, 1.35 * R / 2], [-L / 2 + 10, R * 0.88], [-L / 2 + 15, R],
    [L / 2 - 8, R], [L / 2 - 5.6, R * 0.985], [L / 2 - 4, R * 0.93], [L / 2 - 2.6, R * 0.81], [L / 2 - 1.5, R * 0.63], [L / 2 - 0.7, R * 0.42], [L / 2 - 0.2, R * 0.21], [L / 2, 0.02]];
  const tailX = -L / 2 + 15;
  p.lathe(prof, hull, seg, (x) => (x < tailX ? Math.pow((tailX - x) / 15, 2) * 2.4 : 0) + cy);
  const wy = cy - R * 0.45, x0 = s.engineX - s.rootChord * 0.5 + (s.widebody ? 0 : 1);
  for (const sd of [-1, 1]) {
    const zr = sd * R * 0.8, zt = sd * (s.span / 2), le = (z: number) => x0 - Math.abs(z - zr) * Math.tan(s.sweep) * 0.9 + 0;
    const rt = s.rootChord, tc = rt * 0.26, th = R * 0.2, tt = th * 0.35, up = Math.abs(zt - zr) * 0.07;
    const A = [new Vector3(x0 + rt * 0.1, wy - th * 0.5, zr), new Vector3(x0 - rt * 0.9, wy - th * 0.5, zr), new Vector3(x0 - rt * 0.9, wy + th * 0.5, zr), new Vector3(x0 + rt * 0.1, wy + th * 0.5, zr)];
    const lt = le(zt) - Math.abs(zt - zr) * 0.0;
    const B = [new Vector3(lt + 0.2, wy + up - tt * 0.5, zt), new Vector3(lt - tc, wy + up - tt * 0.5, zt), new Vector3(lt - tc, wy + up + tt * 0.5, zt), new Vector3(lt + 0.2, wy + up + tt * 0.5, zt)];
    for (const v of B) v.x -= Math.abs(zt - zr) * Math.tan(s.sweep);
    p.loft(sd > 0 ? A : A.slice().reverse(), sd > 0 ? B : B.slice().reverse(), hull);
    // engine under the wing, on a pylon
    const ez = sd * (s.span * 0.17 + R * 0.8), ex = x0 - rt * 0.4 - Math.abs(ez - zr) * Math.tan(s.sweep) + 1.5, ey = wy - s.engY - 0.1 + (up * Math.abs(ez - zr)) / Math.abs(zt - zr);
    p.cyl(ex, ey, ez, s.engR * 1.02, s.engR * 3.4, 'x', engC, 18, s.engR * 0.88);
    p.cyl(ex + s.engR * 1.7, ey, ez, s.engR * 0.7, 0.2, 'x', DARK, 18, s.engR * 0.7);
    p.cyl(ex - s.engR * 1.9, ey, ez, s.engR * 0.45, s.engR * 0.8, 'x', rgb(0x1c1f24), 8, s.engR * 0.1);
    p.box(ex + 0.2, ey + s.engR * 0.9, ez, s.engR * 2.2, s.engR * 0.5, 0.3, engC);
    // tail plane
    const tx = -L / 2 + 3.4, ty = cy + 2.0 + (s.widebody ? 0.9 : 0.7) + R * 0.1, tw = s.span * 0.17, tcr = s.rootChord * 0.55;
    const tA = [new Vector3(tx + tcr * 0.2, ty - 0.12, sd * 0.4), new Vector3(tx - tcr * 0.8, ty - 0.12, sd * 0.4), new Vector3(tx - tcr * 0.8, ty + 0.14, sd * 0.4), new Vector3(tx + tcr * 0.2, ty + 0.14, sd * 0.4)];
    const sw = tw * Math.tan(0.6), tB = [new Vector3(tx - sw + tcr * 0.2, ty + 0.2 + tw * 0.05, sd * tw), new Vector3(tx - sw - tcr * 0.35, ty + 0.2 + tw * 0.05, sd * tw), new Vector3(tx - sw - tcr * 0.35, ty + 0.3 + tw * 0.05, sd * tw), new Vector3(tx - sw + tcr * 0.2, ty + 0.3 + tw * 0.05, sd * tw)];
    p.loft(sd > 0 ? tA : tA.slice().reverse(), sd > 0 ? tB : tB.slice().reverse(), fin);
  }
  // vertical fin
  const fx = -L / 2 + 6.5, fy = cy + R * 0.6, fh = s.fin, fc = s.rootChord * 0.9, fs = fh * Math.tan(0.62);
  p.loft([new Vector3(fx + fc * 0.3, fy, -0.18), new Vector3(fx - fc * 0.7, fy, -0.18), new Vector3(fx - fc * 0.7, fy, 0.18), new Vector3(fx + fc * 0.3, fy, 0.18)],
    [new Vector3(fx - fs + fc * 0.15, fy + fh, -0.1), new Vector3(fx - fs - fc * 0.3, fy + fh, -0.1), new Vector3(fx - fs - fc * 0.3, fy + fh, 0.1), new Vector3(fx - fs + fc * 0.15, fy + fh, 0.1)], fin);
  // cockpit and cabin windows (dark panels)
  const nz = L / 2 - 2.4;
  for (const sd of [-1, 1]) {
    p.box(nz, cy + R * 0.3, sd * R * 0.72, 1.1, R * 0.2, 0.05, GLASS, { ry: sd * -0.5 });
    if (s.windows) p.box(-0.5, cy + R * 0.28, sd * R * 0.955, L - 17, R * 0.12, 0.04, GLASS);
  }
  // landing gear
  const gx = x0 - s.rootChord * 0.3;
  for (const sd of [-1, 1]) { p.bar([gx, cy - R * 0.7, sd * R * 0.8], [gx, 0.9, sd * R * 0.9], 0.18, GRAPH); for (const dx of [-0.5, 0.5]) p.wheel(gx + dx, 0.55, sd * (R * 0.9 + 0.18), 0.55, 0.3, GREY, 16); }
  p.bar([L / 2 - 6.5, cy - R * 0.8, 0], [L / 2 - 6.5, 0.8, 0], 0.16, GRAPH);
  for (const sd of [-1, 1]) p.wheel(L / 2 - 6.5, 0.45, sd * 0.3, 0.45, 0.25, GREY, 10);
  return p.done();
}
