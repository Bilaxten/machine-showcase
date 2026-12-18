import { BoxGeometry, BufferGeometry, Float32BufferAttribute, Matrix4, Quaternion, Vector3 } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export const Zax = new Vector3(0, 0, 1);
/** Non-indexed position + normal geometry (any primitives merge into one draw call). */
export const strip = (g: BufferGeometry): BufferGeometry => {
  const n = g.index ? g.toNonIndexed() : g;
  n.deleteAttribute('uv');
  return n;
};
export function beam(a: Vector3, b: Vector3, w: number, h = w): BufferGeometry {
  const g = new BoxGeometry(w, h, a.distanceTo(b));
  const q = new Quaternion().setFromUnitVectors(Zax, b.clone().sub(a).normalize());
  g.applyMatrix4(new Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, new Vector3(1, 1, 1)));
  return strip(g);
}
export const merge = (list: BufferGeometry[]): BufferGeometry => mergeGeometries(list, false);
export const canvas = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
export function rng(seed: number) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
/** Adds a per-vertex colour attribute: base colour shaded by the normal (sky-lit from above, dark underneath), flat per call. */
export function shade(g: BufferGeometry, rgb: [number, number, number], lo = 0.55, hi = 1.0): BufferGeometry {
  const n = g.getAttribute('normal');
  const c = new Float32Array(n.count * 3);
  for (let i = 0; i < n.count; i++) {
    const k = lo + (hi - lo) * (n.getY(i) * 0.5 + 0.5);
    c[i * 3] = rgb[0] * k; c[i * 3 + 1] = rgb[1] * k; c[i * 3 + 2] = rgb[2] * k;
  }
  g.setAttribute('color', new Float32BufferAttribute(c, 3));
  return g;
}
