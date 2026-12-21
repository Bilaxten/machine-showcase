import { BufferAttribute, BufferGeometry, CatmullRomCurve3, CylinderGeometry, Matrix4, TubeGeometry, Vector3 } from 'three';

/** A point of a turned profile: along the engine axis (x) and out from it (r). */
export type P2 = [number, number];

/** Smooths a hand-written profile (Catmull-Rom through its points, `n` steps between two of them). */
export function curve(pts: P2[], n = 4): P2[] {
  const c = new CatmullRomCurve3(pts.map(([x, r]) => new Vector3(x, r, 0)), false, 'centripetal');
  return c.getPoints((pts.length - 1) * n).map((v): P2 => [v.x, Math.max(0, v.y)]);
}

/** The same line `t` further in (towards the axis), written backwards: together with the line itself it closes a wall of that thickness. */
export const inner = (pts: P2[], t: number): P2[] => pts.map(([x, r], i): P2 => {
  const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return [x + ((b[1] - a[1]) / l) * t, r - ((b[0] - a[0]) / l) * t];
}).reverse();

/**
 * Turns profiles round the x axis. Going along +x the surface faces outward, going along -x it faces the axis. Corners sharper than about
 * 35 degrees stay hard, everything else is smooth. `warp` moves finished points (the raked inlet).
 */
export function lathe(profiles: P2[][], seg = 96, warp?: (v: Vector3) => void): BufferGeometry {
  const P: number[] = [], N: number[] = [], I: number[] = [], v = new Vector3();
  const ring = (x: number, r: number, nx: number, nr: number) => {
    const at = P.length / 3;
    for (let s = 0; s <= seg; s++) {
      const a = (s / seg) * Math.PI * 2, c = Math.cos(a), d = Math.sin(a);
      v.set(x, r * c, r * d); warp?.(v);
      P.push(v.x, v.y, v.z); N.push(nx, nr * c, nr * d);
    }
    return at;
  };
  for (const pts of profiles) {
    const nor = pts.slice(1).map((b, i): P2 => { const a = pts[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [-(b[1] - a[1]) / l, (b[0] - a[0]) / l]; });
    const blend = (i: number, j: number): P2 => {
      const a = nor[i], b = nor[j] ?? a;
      if (a[0] * b[0] + a[1] * b[1] < 0.82) return a;
      const x = a[0] + b[0], r = a[1] + b[1], l = Math.hypot(x, r); return [x / l, r / l];
    };
    let last = -1, lastN: P2 = [9, 9];
    for (let i = 0; i < nor.length; i++) {
      const n0 = blend(i, i - 1), n1 = blend(i, i + 1);
      const a = last >= 0 && Math.abs(lastN[0] - n0[0]) + Math.abs(lastN[1] - n0[1]) < 1e-4 ? last : ring(pts[i][0], pts[i][1], n0[0], n0[1]);
      const b = ring(pts[i + 1][0], pts[i + 1][1], n1[0], n1[1]);
      for (let s = 0; s < seg; s++) I.push(a + s, a + s + 1, b + s, a + s + 1, b + s + 1, b + s);
      last = b; lastN = n1;
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(N), 3));
  g.setIndex(I);
  return g;
}

/** Joins geometries into one (position + normal only). */
export function join(list: BufferGeometry[]): BufferGeometry {
  let nv = 0, ni = 0;
  for (const g of list) { nv += g.attributes.position.count; ni += g.index ? g.index.count : g.attributes.position.count; }
  const P = new Float32Array(nv * 3), N = new Float32Array(nv * 3), I = new Uint32Array(ni);
  let v = 0, i = 0;
  for (const g of list) {
    P.set(g.attributes.position.array, v * 3); N.set(g.attributes.normal.array, v * 3);
    const n = g.index ? g.index.count : g.attributes.position.count;
    for (let k = 0; k < n; k++) I[i + k] = v + (g.index ? g.index.getX(k) : k);
    v += g.attributes.position.count; i += n;
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(P, 3)); g.setAttribute('normal', new BufferAttribute(N, 3)); g.setIndex(new BufferAttribute(I, 1));
  return g;
}

/** Position in cylinder coordinates: x along the axis, r out, `deg` round it (0 = up, 90 = the viewer's side). */
export const cyl = (x: number, r: number, deg: number) => { const a = (deg * Math.PI) / 180; return new Vector3(x, r * Math.cos(a), r * Math.sin(a)); };

/** A ring of hexagon bolts with their heads along x. */
export function bolts(x: number, r: number, n: number, size: number, len = size * 1.2, phase = 0): BufferGeometry[] {
  const b = new CylinderGeometry(size, size, len, 6).rotateZ(Math.PI / 2), out: BufferGeometry[] = [];
  for (let i = 0; i < n; i++) { const p = cyl(x, r, ((i + phase) / n) * 360); out.push(b.clone().applyMatrix4(new Matrix4().makeTranslation(p.x, p.y, p.z))); }
  return out;
}

/** A pipe through points given in cylinder coordinates. */
export const pipe = (pts: [number, number, number][], rad: number, steps = 40): BufferGeometry =>
  new TubeGeometry(new CatmullRomCurve3(pts.map(([x, r, d]) => cyl(x, r, d)), false, 'catmullrom', 0.25), steps, rad, 8, false);

/** Flat cut face of closed profiles: x and r in the plane, mirrored below the axis (cut.ts bends it to the slider's plane). */
export function faceOf(strips: [P2[], P2[]][]): BufferGeometry {
  const P: number[] = [], I: number[] = [];
  for (const [a, b] of strips) for (const m of [1, -1]) {
    const at = P.length / 3, n = Math.min(a.length, b.length);
    for (let i = 0; i < n; i++) P.push(a[i][0], a[i][1] * m, 0, b[i][0], b[i][1] * m, 0);
    for (let i = 0; i < n - 1; i++) { const k = at + i * 2; I.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3)); g.setIndex(I);
  return g;
}
/** A rectangular ring section. */
export const bar = (x0: number, x1: number, r0: number, r1: number): [P2[], P2[]] => [[[x0, r1], [x1, r1]], [[x0, r0], [x1, r0]]];
