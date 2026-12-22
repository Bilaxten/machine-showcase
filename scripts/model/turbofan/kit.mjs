// Geometry tools for the generated turbofan (engine.mjs): turned walls, discs, blade rows, pipes, bolts. Plain arrays, no scene graph.
//
// Axis +x, inlet at -x. An angle is measured from the top (+y) towards the viewer's side (+z): y = r cos a, z = r sin a, so a positive
// spin about +x turns with growing angle (counter-clockwise seen from the exhaust).
//
// A geometry is { p, n, i, ring }: positions, normals, triangle indices, and how many copies stand round the axis. The file stores one copy
// (src/rings.ts writes the others when the model is loaded), so a row of 90 blades costs as much as one blade.
import { CatmullRomCurve3, TubeGeometry, Vector3 } from 'three';

export const RAD = Math.PI / 180;
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const geo = () => ({ p: [], n: [], i: [], ring: 1 });

/** Smooth line through points: cubic spline (curvature continuous, so a mirror finish shows no kinks), `n` steps between two points. */
export function spline(pts, n = 6) {
  const m = pts.length, t = [0];
  for (let i = 1; i < m; i++) t.push(t[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const solve = (k) => { // second derivatives, natural ends
    const M = new Array(m).fill(0), c = new Array(m).fill(0), d = new Array(m).fill(0);
    for (let i = 1; i < m - 1; i++) {
      const h0 = t[i] - t[i - 1], h1 = t[i + 1] - t[i], r = 6 * ((pts[i + 1][k] - pts[i][k]) / h1 - (pts[i][k] - pts[i - 1][k]) / h0), w = 2 * (h0 + h1) - h0 * c[i - 1];
      c[i] = h1 / w; d[i] = (r - h0 * d[i - 1]) / w;
    }
    for (let i = m - 2; i > 0; i--) M[i] = d[i] - c[i] * M[i + 1];
    return M;
  };
  const MX = solve(0), MR = solve(1), out = [];
  const at = (k, M, i, s) => { const h = t[i + 1] - t[i], a = 1 - s, b = s; return a * pts[i][k] + b * pts[i + 1][k] + ((a * a * a - a) * M[i] + (b * b * b - b) * M[i + 1]) * h * h / 6; };
  for (let i = 0; i < m - 1; i++) for (let s = 0; s < n; s++) out.push([at(0, MX, i, s / n), Math.max(0, at(1, MR, i, s / n))]);
  out.push([...pts[m - 1]]);
  return out;
}
/** Cubic Bezier as a line of n steps. */
export const bezier = (a, b, c, d, n) => Array.from({ length: n + 1 }, (_, k) => { const t = k / n, u = 1 - t; return [0, 1].map((q) => u * u * u * a[q] + 3 * u * u * t * b[q] + 3 * u * t * t * c[q] + t * t * t * d[q]); });
/** Radius of a line at x (the line must run along x). */
export function rAt(line, x) {
  for (let i = 1; i < line.length; i++) { const a = line[i - 1], b = line[i]; if ((x - a[0]) * (x - b[0]) <= 0 && a[0] !== b[0]) return a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0]); }
  return x < line[0][0] ? line[0][1] : line[line.length - 1][1];
}
/** The part of a line between two x values, with exact ends. */
export const between = (line, x0, x1) => [[x0, rAt(line, x0)], ...line.filter((p) => p[0] > x0 + 1e-4 && p[0] < x1 - 1e-4), [x1, rAt(line, x1)]];
/** The same line moved `t` towards the axis (across the line, not straight down). */
export const inset = (line, t) => line.map(([x, r], i) => {
  const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return [x + ((b[1] - a[1]) / l) * t, Math.max(0, r - ((b[0] - a[0]) / l) * t)];
});

/** Turns profiles round the axis. Going along +x a surface faces outward, going along -x it faces the axis. Corners over ~35 degrees stay hard. */
export function lathe(profiles, seg, warp, [from, to] = [0, 2 * Math.PI]) {
  const g = geo(), { p: P, n: N, i: I } = g;
  const ring = (x, r, nx, nr) => {
    const at = P.length / 3;
    for (let s = 0; s <= seg; s++) {
      const a = s === seg && to - from > 6.28 ? from : lerp(from, to, s / seg), c = Math.cos(a), d = Math.sin(a), v = [x, r * c, r * d];
      if (warp) warp(v);
      P.push(...v); N.push(nx, nr * c, nr * d);
    }
    return at;
  };
  for (const raw of profiles) {
    const pts = raw.filter((p, i) => !i || Math.hypot(p[0] - raw[i - 1][0], p[1] - raw[i - 1][1]) > 1e-5);
    const nor = pts.slice(1).map((b, i) => { const a = pts[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [-(b[1] - a[1]) / l, (b[0] - a[0]) / l]; });
    const len = pts.slice(1).map((b, i) => Math.hypot(b[0] - pts[i][0], b[1] - pts[i][1]));
    const blend = (i, j) => {
      const a = nor[i], b = nor[j] ?? a;
      if (a[0] * b[0] + a[1] * b[1] < 0.82) return a;
      const wa = 1 / len[i], wb = 1 / (len[j] ?? len[i]), x = a[0] * wa + b[0] * wb, r = a[1] * wa + b[1] * wb, l = Math.hypot(x, r); return [x / l, r / l];
    };
    let last = -1, lastN = [9, 9];
    for (let i = 0; i < nor.length; i++) {
      const n0 = blend(i, i - 1), n1 = blend(i, i + 1);
      const a = last >= 0 && Math.abs(lastN[0] - n0[0]) + Math.abs(lastN[1] - n0[1]) < 1e-4 ? last : ring(pts[i][0], pts[i][1], ...n0), b = ring(pts[i + 1][0], pts[i + 1][1], ...n1);
      for (let s = 0; s < seg; s++) { if (pts[i][1] > 1e-6) I.push(a + s, a + s + 1, b + s); if (pts[i + 1][1] > 1e-6) I.push(a + s + 1, b + s + 1, b + s); }
      last = b; lastN = n1;
    }
  }
  return g;
}

/** Smooth normals of an indexed geometry (area weighted). */
export function normals(g) {
  const { p, i } = g, n = new Array(p.length).fill(0);
  for (let k = 0; k < i.length; k += 3) {
    const [a, b, c] = [i[k] * 3, i[k + 1] * 3, i[k + 2] * 3], u = [0, 1, 2].map((q) => p[b + q] - p[a + q]), v = [0, 1, 2].map((q) => p[c + q] - p[a + q]);
    const w = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    for (const o of [a, b, c]) for (let q = 0; q < 3; q++) n[o + q] += w[q];
  }
  for (let k = 0; k < n.length; k += 3) { const l = Math.hypot(n[k], n[k + 1], n[k + 2]) || 1; n[k] /= l; n[k + 1] /= l; n[k + 2] /= l; }
  g.n = n;
  return g;
}

/**
 * One blade as a closed thin airfoil through span stations (hub first). A station: { x, cx } axial start and length, { r0, r1 } radius at the
 * leading and trailing edge, { a1, a2 } metal angles in degrees (positive = the blade runs towards growing angle going aft), { t } largest
 * thickness, { th } angular offset in degrees. `nc` steps along each side; `edge` > 0 splits that many steps off as the leading-edge sheath,
 * `sheath` of the chord wide.
 * Returns [blade] or [blade, sheath].
 */
export function blade(stations, { n = 1, nc = 3, edge = 0, sheath = 0, cap = true, phase = 0 } = {}) {
  const U = Array.from({ length: nc + 1 }, (_, k) => (edge && k <= edge ? sheath * (k / edge) ** 2 : edge ? sheath + (1 - sheath) * (0.5 - 0.5 * Math.cos(Math.PI * (0.12 + 0.88 * (k - edge) / (nc - edge))) - 0.0351) / 0.9649 : 0.5 - 0.5 * Math.cos((Math.PI * k) / nc))), grid = [];
  for (const s of stations) {
    const y = [0]; // mean line across the flow, from its angle
    const ang = (u) => lerp(s.a1, s.a2, u * u * (3 - 2 * u) * 0.5 + u * 0.5) * RAD, sub = 6;
    for (let k = 0; k < nc; k++) { let a = 0; for (let q = 0; q < sub; q++) a += Math.tan(ang(lerp(U[k], U[k + 1], (q + 0.5) / sub))); y.push(y[k] + (a / sub) * (U[k + 1] - U[k]) * s.cx); }
    const mid = rAt(U.map((u, k) => [u, y[k]]), 0.5), row = [];
    const pt = (k, side) => {
      const u = U[k], a = ang(u), h = side * 5 * s.t * (0.2969 * Math.sqrt(u) - 0.126 * u - 0.3516 * u * u + 0.2843 * u ** 3 - 0.1036 * u ** 4);
      const x = s.x + s.cx * u - Math.sin(a) * h, c = y[k] - mid + Math.cos(a) * h, r = lerp(s.r0, s.r1, u), th = (s.th ?? 0) * RAD + c / r + phase;
      return [x, r * Math.cos(th), r * Math.sin(th)];
    };
    for (let k = nc; k > 0; k--) row.push(pt(k, 1));
    for (let k = 0; k <= nc; k++) row.push(pt(k, -1));
    grid.push(row);
  }
  const w = 2 * nc + 1, all = geo();
  for (const row of grid) for (const v of row) all.p.push(...v);
  const quad = [];
  for (let j = 0; j + 1 < grid.length; j++) for (let k = 0; k < w - 1; k++) { const a = j * w + k; quad.push([k, [a, a + 1, a + w, a + 1, a + w + 1, a + w]]); }
  all.i = quad.flatMap((q) => q[1]);
  normals(all);
  const pick = (test) => { // the part of the surface whose steps pass the test, with the normals of the whole
    const g = geo(), map = new Map();
    for (const [k, ids] of quad) if (test(k)) for (const v of ids) { if (!map.has(v)) { map.set(v, g.p.length / 3); g.p.push(...all.p.slice(v * 3, v * 3 + 3)); g.n.push(...all.n.slice(v * 3, v * 3 + 3)); } g.i.push(map.get(v)); }
    g.ring = n;
    return g;
  };
  const inEdge = (k) => k >= nc - edge && k < nc + edge, main = pick((k) => !inEdge(k));
  if (cap) { // the tip face
    const at = main.p.length / 3, top = grid[grid.length - 1], m = top[nc], l = Math.hypot(m[1], m[2]);
    for (const v of top) { main.p.push(...v); main.n.push(0, m[1] / l, m[2] / l); }
    for (let k = 0; k < nc; k++) { const a = at + k, b = at + w - 1 - k; if (k + 1 < nc) main.i.push(a, a + 1, b - 1); if (k > 0) main.i.push(a, b - 1, b); }
  }
  return edge ? [main, pick(inEdge)] : [main];
}

/** A straight row between a hub and a tip line: x from x0 to x1, angles and relative thickness given as [hub, tip]. */
export const row = ({ n, x0, x1, hub, tip, a1, a2, t = [0.09, 0.05], ns = 2, nc = 3, lean = 0, gap = 0, cap = true, sweep = 0, phase = 0 }) => blade(Array.from({ length: ns + 1 }, (_, k) => {
  const s = k / ns, h = [hub(x0) - 0.006, hub(x1) - 0.006], e = [tip(x0 + sweep) - gap, tip(x1 + sweep) - gap], A1 = lerp(a1[0], a1[1], s), A2 = lerp(a2[0], a2[1], s), c = (x1 - x0) / Math.cos(((A1 + A2) / 2) * RAD);
  return { x: x0 + sweep * s, cx: x1 - x0, r0: lerp(h[0], e[0], s), r1: lerp(h[1], e[1], s), a1: A1, a2: A2, t: lerp(t[0], t[1], s) * c, th: lean * (s - 0.5) };
}), { n, nc, cap, phase });

/** A pipe through points [x, r, angle in degrees]. */
export function pipe(pts, rad, steps, sides = 8) {
  const t = new TubeGeometry(new CatmullRomCurve3(pts.map(([x, r, d]) => new Vector3(x, r * Math.cos(d * RAD), r * Math.sin(d * RAD))), false, 'catmullrom', 0.22), steps, rad, sides, false);
  return { p: [...t.attributes.position.array], n: [...t.attributes.normal.array], i: [...t.index.array], ring: 1 };
}
/** Points of a pipe's centre line, for clamps and sleeves: [position, tangent] at `u` 0-1. */
export const pipeAt = (pts, u) => { const c = new CatmullRomCurve3(pts.map(([x, r, d]) => new Vector3(x, r * Math.cos(d * RAD), r * Math.sin(d * RAD))), false, 'catmullrom', 0.22); return [c.getPointAt(u), c.getTangentAt(u)]; };

/** A turned body on its own axis: profile [along, radius] standing at `at` (Vector3) along `dir`. */
export function turned(profile, at, dir, seg = 12) {
  const g = lathe([profile], seg), d = dir.clone().normalize(), u = Math.abs(d.x) > 0.9 ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0), a = new Vector3().crossVectors(d, u).normalize(), b = new Vector3().crossVectors(d, a);
  const tr = (arr, o) => { for (let k = 0; k < arr.length; k += 3) { const v = d.clone().multiplyScalar(arr[k]).addScaledVector(a, arr[k + 1]).addScaledVector(b, arr[k + 2]); if (o) v.add(o); arr[k] = v.x; arr[k + 1] = v.y; arr[k + 2] = v.z; } };
  tr(g.p, at); tr(g.n);
  return g;
}
export const polar = (x, r, deg) => new Vector3(x, r * Math.cos(deg * RAD), r * Math.sin(deg * RAD));

/** A ring of hexagon bolts, heads along `dir` (1 = aft, -1 = forward), starting at x. */
export function bolts(x, r, n, size, len, dir = 1, phase = 0) {
  const g = turned([[0, size], [len, size], [len, 0]], polar(x, r, (phase * 360) / n), new Vector3(dir, 0, 0), 6);
  g.ring = n;
  return flat(g);
}
/** A ring of small studs standing out from the axis. */
export function studs(x, r, n, size, len, sides = 6, phase = 0) {
  const at = polar(x, r, (phase * 360) / n), g = turned([[0, size], [len, size], [len, 0]], at, new Vector3(0, at.y, at.z), sides);
  g.ring = n;
  return sides < 8 ? flat(g) : g;
}
/** Hard edges: every triangle gets its own normal. */
export function flat(g) {
  const o = geo(); o.ring = g.ring;
  for (let k = 0; k < g.i.length; k++) o.p.push(...g.p.slice(g.i[k] * 3, g.i[k] * 3 + 3)), o.i.push(k);
  return normals(o);
}
/** A box bent round the axis: x0-x1, r0-r1, angle a0-a1 in degrees, `seg` steps along the arc. */
export function arcBox(x0, x1, r0, r1, a0, a1, seg = 1) {
  const g = geo(), c = [[x0, r1], [x1, r1], [x1, r0], [x0, r0]], P = (q, k) => { const v = polar(c[q][0], c[q][1], lerp(a0, a1, k / seg)); return [v.x, v.y, v.z]; };
  const mid = polar((x0 + x1) / 2, (r0 + r1) / 2, (a0 + a1) / 2);
  const face = (a, b, d, e, c = mid) => { // corners in any order; the face is turned to look away from the middle of its step
    const u = b.map((v, q) => v - a[q]), v = d.map((w, q) => w - a[q]), n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const out = [c.x, c.y, c.z].reduce((s, w, q) => s + ((a[q] + d[q]) / 2 - w) * n[q], 0) >= 0, at = g.p.length / 3;
    g.p.push(...a, ...b, ...d, ...e); g.i.push(...(out ? [at, at + 1, at + 2, at, at + 2, at + 3] : [at, at + 2, at + 1, at, at + 3, at + 2]));
  };
  for (let k = 0; k < seg; k++) for (let q = 0; q < 4; q++) face(P(q, k), P(q, k + 1), P((q + 1) % 4, k + 1), P((q + 1) % 4, k), polar((x0 + x1) / 2, (r0 + r1) / 2, lerp(a0, a1, (k + 0.5) / seg)));
  face(P(3, 0), P(0, 0), P(1, 0), P(2, 0)); face(P(0, seg), P(3, seg), P(2, seg), P(1, seg));
  return normals(g);
}
export const ringOf = (g, n) => { g.ring = n; return g; };
/** Repeats a geometry's triangle order check: true when the faces look the way the normals do. */
export const wound = (g) => { let s = 0; for (let k = 0; k < g.i.length; k += 3) { const [a, b, c] = [0, 1, 2].map((q) => g.p.slice(g.i[k + q] * 3, g.i[k + q] * 3 + 3)), u = b.map((v, q) => v - a[q]), v = c.map((w, q) => w - a[q]), n = g.n.slice(g.i[k] * 3, g.i[k] * 3 + 3); s += (u[1] * v[2] - u[2] * v[1]) * n[0] + (u[2] * v[0] - u[0] * v[2]) * n[1] + (u[0] * v[1] - u[1] * v[0]) * n[2]; } return s >= 0; };
export const flip = (g) => { for (let k = 0; k < g.i.length; k += 3) [g.i[k + 1], g.i[k + 2]] = [g.i[k + 2], g.i[k + 1]]; return g; };

/** A flat band between two rows of points, facing `n`. */
export function strip(a, b, n) {
  const g = geo();
  a.forEach((v, k) => { g.p.push(...v, ...b[k]); g.n.push(...n, ...n); if (k) { const q = k * 2; g.i.push(q - 2, q - 1, q, q - 1, q + 1, q); } });
  return g;
}
