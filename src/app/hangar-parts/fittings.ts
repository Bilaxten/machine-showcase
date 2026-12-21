import { BufferGeometry, CatmullRomCurve3, TubeGeometry, Vector3 } from 'three';
import { Part, rgb, type RGB } from './ground-kit';
import { COL } from './ground-vehicles';

/** The hangar's own fittings, in metres: sliding door leaves with their track, ground power cable, air hose, wheeled extinguisher. */

/** A tube along floor or air points (a smooth curve through them). */
export function tube(p: Part, pts: [number, number, number][], r: number, col: RGB, seg = 48): Part {
  return p.add(new TubeGeometry(new CatmullRomCurve3(pts.map((q) => new Vector3(...q)), false, 'centripetal'), seg, r, 8), col, 0.55, 1, 0);
}

/** One sliding leaf: steel frame, profiled sheet, a row of glazing at eye level and one higher up, a hazard board at the foot, wheels on the rail. */
export function doorLeaf(w: number, h: number): BufferGeometry {
  const p = new Part(), sheet = rgb(0x6a727b), frame = rgb(0x4a525b);
  p.box(0, h / 2, 0, w, h, 0.1, sheet);
  for (let x = -w / 2 + 0.3; x < w / 2 - 0.2; x += 0.3) p.box(x, h / 2, 0.07, 0.09, h - 0.4, 0.05, sheet);
  for (const s of [-1, 1]) p.box(s * (w / 2 - 0.1), h / 2, 0.06, 0.2, h, 0.2, frame);
  for (const y of [0.55, h * 0.42, h * 0.7, h - 0.12]) p.box(0, y, 0.1, w, 0.2, 0.16, frame);
  for (const y of [2.1, h * 0.55]) { p.box(0, y, 0.09, w - 0.9, 1.15, 0.1, frame); for (let k = 0; k < 4; k++) p.box(-w / 2 + 0.45 + (k + 0.5) * ((w - 0.9) / 4), y, 0.15, (w - 0.9) / 4 - 0.12, 0.95, 0.03, rgb(0x1a2636)); }
  const n = Math.round(w / 0.4);
  for (let k = 0; k < n; k++) p.box(-w / 2 + (k + 0.5) * (w / n), 0.24, 0.13, w / n, 0.34, 0.04, k % 2 ? rgb(0x14161a) : rgb(0x9a7c1e));
  return p.done();
}

/** Floor rails and the overhead track the leaves run in; the opening is centred on x = 0. */
export function doorTrack(w: number, h: number): BufferGeometry {
  const p = new Part(), steel = rgb(0x59616a);
  p.box(0, h + 0.25, 0.35, w + 13, 0.5, 1.2, rgb(0x3b424a)); p.box(0, h - 0.04, 0.95, w + 13, 0.12, 0.1, steel);
  for (let x = -w / 2 - 6; x <= w / 2 + 6; x += 2.4) p.box(x, h + 0.75, 0.3, 0.16, 0.6, 0.7, steel);
  for (const z of [0.08, 0.4, 0.72]) p.box(0, 0.012, z, w + 13, 0.03, 0.07, rgb(0x8d959e));
  return p.done();
}

/** A 50 kg extinguisher on two wheels: red bottle, handle, coiled hose, horn. */
export function extinguisher(): BufferGeometry {
  const p = new Part(), red = rgb(0xb02018), black = rgb(0x121316);
  p.cyl(0, 0.62, 0, 0.17, 0.78, 'y', red, 24); p.ball(0, 1.01, 0, 0.17, 0.13, 0.17, red, 24, 12); p.ball(0, 0.23, 0, 0.17, 0.08, 0.17, red, 24, 10);
  p.cyl(0, 1.16, 0, 0.035, 0.1, 'y', rgb(0x9a7c2e), 12); p.box(0, 1.22, 0, 0.16, 0.03, 0.05, black);
  p.cyl(0, 0.66, 0, 0.173, 0.2, 'y', rgb(0xc9ccce), 24);
  for (const s of [-1, 1]) { p.wheel(-0.16, 0.17, s * 0.23, 0.17, 0.06, COL.GREY, 20); p.bar([-0.18, 0.2, s * 0.13], [-0.24, 1.32, s * 0.13], 0.03, black); }
  p.bar([-0.24, 1.32, -0.14], [-0.24, 1.32, 0.14], 0.03, black);
  for (let k = 0; k < 3; k++) p.ring(0.02, 0.86 - k * 0.035, 0.2, 0.15, 0.014, black, undefined, Math.PI * 2, 24);
  p.cyl(0.19, 0.74, 0.1, 0.022, 0.42, 'y', black, 12, 0.045);
  return p.done();
}

/** An air hose dropped in a loose coil, metres, on the floor. */
export function hoseCoil(col: RGB): BufferGeometry {
  const p = new Part(), pts: [number, number, number][] = [];
  for (let i = 0; i <= 90; i++) { const a = (i / 90) * Math.PI * 2 * 4.6, q = 0.42 + 0.05 * Math.sin(a * 0.37) + 0.02 * Math.sin(a * 1.7); pts.push([Math.cos(a) * q, 0.02 + 0.028 * (i / 90) * 3, Math.sin(a) * q * 0.94]); }
  pts.push([0.9, 0.02, 0.5], [1.7, 0.02, 0.2], [2.6, 0.02, 0.5]);
  return tube(p, pts, 0.016, col, 260).done();
}
