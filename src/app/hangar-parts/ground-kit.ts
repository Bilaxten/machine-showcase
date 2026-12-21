import {
  BoxGeometry, BufferGeometry, Color, ConeGeometry, CylinderGeometry, Euler, ExtrudeGeometry, Float32BufferAttribute, LatheGeometry, Matrix4, Quaternion, Shape,
  SphereGeometry, TorusGeometry, Vector2, Vector3,
} from 'three';
import { beam, merge } from './shared';

/**
 * Tiny low-poly kit for the hangar's ground equipment: every piece is built in metres in its own frame (x forward, y up, floor at y = 0,
 * z to the side), curved pieces smooth and flat ones flat, with a baked sky-over-ground tint and a darkening toward the floor, and merges into one geometry with
 * position, normal and colour only (one draw call however many parts).
 */
export type RGB = [number, number, number];
/** sRGB hex to the linear working colour the vertex attribute carries. */
export const rgb = (hex: number): RGB => { const c = new Color(hex); return [c.r, c.g, c.b]; };

export interface Xf { rx?: number; ry?: number; rz?: number }
const eu = new Euler(), qt = new Quaternion(), one = new Vector3(1, 1, 1);
export function T(g: BufferGeometry, x: number, y: number, z: number, o: Xf = {}): BufferGeometry {
  eu.set(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0, 'YXZ');
  return g.applyMatrix4(new Matrix4().compose(new Vector3(x, y, z), qt.setFromEuler(eu), one));
}
const smooth = (t: number) => { const k = Math.min(1, Math.max(0, t)); return k * k * (3 - 2 * k); };

export class Part {
  readonly list: BufferGeometry[] = [];
  /** Baked colour: lit from above (`lo` underneath, `hi` on top) and darkened toward the floor (`ao`, 0-1, within the lowest 1.3 m). */
  add(g: BufferGeometry, col: RGB, lo = 0.5, hi = 1, ao = 0.4): this {
    const n = g.index ? g.toNonIndexed() : g;
    n.deleteAttribute('uv'); if (!n.getAttribute('normal')) n.computeVertexNormals();
    const p = n.getAttribute('position'), nn = n.getAttribute('normal'), c = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const k = (lo + (hi - lo) * (nn.getY(i) * 0.5 + 0.5)) * (1 - ao + ao * smooth(p.getY(i) / 1.3));
      c[i * 3] = col[0] * k; c[i * 3 + 1] = col[1] * k; c[i * 3 + 2] = col[2] * k;
    }
    n.setAttribute('color', new Float32BufferAttribute(c, 3));
    this.list.push(n);
    return this;
  }
  box(cx: number, cy: number, cz: number, w: number, h: number, d: number, col: RGB, o?: Xf): this {
    return this.add(T(new BoxGeometry(w, h, d), cx, cy, cz, o), col);
  }
  /** A side-profile polygon (x, y) extruded across z0..z1: bodies, cabs, wedges, stair flights. */
  prism(pts: [number, number][], z0: number, z1: number, col: RGB, round = 0): this {
    const g = new ExtrudeGeometry(new Shape(pts.map(([x, y]) => new Vector2(x, y))), { depth: z1 - z0 - 2 * round, bevelEnabled: round > 0, bevelSize: round, bevelThickness: round, bevelOffset: -round, bevelSegments: 3, curveSegments: 1 });
    return this.add(g.translate(0, 0, z0 + round), col);
  }
  /** A cylinder along `axis` (top radius r2 at its + end). */
  cyl(cx: number, cy: number, cz: number, r: number, len: number, axis: 'x' | 'y' | 'z', col: RGB, seg = 10, r2 = r): this {
    const g = new CylinderGeometry(r2, r, len, seg, 1);
    if (axis === 'x') g.rotateZ(-Math.PI / 2); else if (axis === 'z') g.rotateX(Math.PI / 2);
    return this.add(g.translate(cx, cy, cz), col);
  }
  /** Tyre and a lighter hub, axle along z. */
  wheel(cx: number, cy: number, cz: number, r: number, w: number, hub: RGB, seg = 12): this {
    this.cyl(cx, cy, cz, r, w, 'z', rgb(0x0e0f11), seg, r);
    return this.cyl(cx, cy, cz + Math.sign(cz || 1) * w * 0.04, r * 0.55, w * 1.02, 'z', hub, seg);
  }
  cone(cx: number, cy: number, cz: number, r: number, h: number, col: RGB, seg = 8): this {
    return this.add(new ConeGeometry(r, h, seg).translate(cx, cy, cz), col);
  }
  ball(cx: number, cy: number, cz: number, rx: number, ry: number, rz: number, col: RGB, ws = 8, hs = 6): this {
    return this.add(new SphereGeometry(1, ws, hs).scale(rx, ry, rz).translate(cx, cy, cz), col);
  }
  /** Torus (ring in the xy plane unless rotated); `arc` for a partial ring. */
  ring(cx: number, cy: number, cz: number, r: number, tube: number, col: RGB, o?: Xf, arc = Math.PI * 2, seg = 10): this {
    return this.add(T(new TorusGeometry(r, tube, 8, seg, arc), cx, cy, cz, o), col);
  }
  /** A square-section bar a to b. */
  bar(a: [number, number, number], b: [number, number, number], w: number, col: RGB, h = w): this {
    return this.add(beam(new Vector3(...a), new Vector3(...b), w, h), col);
  }
  /** A hexahedron lofted between two quads (corners in order around each ring): wings, fins, tail planes. */
  loft(a: Vector3[], b: Vector3[], col: RGB): this {
    const mid = new Vector3(); [...a, ...b].forEach((v) => mid.add(v)); mid.multiplyScalar(1 / 8);
    const pos: number[] = [];
    const tri = (p: Vector3, q: Vector3, r: Vector3) => {
      const n = q.clone().sub(p).cross(r.clone().sub(p));
      const out = p.clone().add(q).add(r).multiplyScalar(1 / 3).sub(mid).dot(n) >= 0;
      for (const v of out ? [p, q, r] : [p, r, q]) pos.push(v.x, v.y, v.z);
    };
    for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; tri(a[i], a[j], b[j]); tri(a[i], b[j], b[i]); }
    tri(a[0], a[1], a[2]); tri(a[0], a[2], a[3]); tri(b[0], b[1], b[2]); tri(b[0], b[2], b[3]);
    const g = new BufferGeometry(); g.setAttribute('position', new Float32BufferAttribute(pos, 3));
    return this.add(g, col);
  }
  /** A body of revolution round the x axis: profile = [x, radius][], optional y lift per x (an upswept tail). */
  lathe(profile: [number, number][], col: RGB, seg = 12, lift?: (x: number) => number): this {
    const g = new LatheGeometry(profile.map(([x, r]) => new Vector2(r, x)), seg).rotateZ(-Math.PI / 2);
    if (lift) { const p = g.getAttribute('position'); for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) + lift(p.getX(i))); g.computeVertexNormals(); }
    return this.add(g, col, 0.42, 1, 0);
  }
  done(): BufferGeometry { return merge(this.list); }
}

export const tris = (g: BufferGeometry) => (g.index ? g.index.count : g.getAttribute('position').count) / 3;
