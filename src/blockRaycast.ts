import { MathUtils, Mesh, type BufferAttribute, type BufferGeometry, type InterleavedBufferAttribute, type Intersection, type Ray, type Raycaster } from 'three';

/**
 * Ray tests against the dense model without walking every triangle. three.js tests each triangle of every mesh whose bounding box the ray
 * meets; on the engine (244 000 triangles) one ray took up to 180 ms on an iPad Air 4, and the viewer casts one every 120 ms for the
 * hotspot dots. Here the triangles are taken in runs of BLOCK, in the order they are stored (neighbours in the file are neighbours on the
 * model), each run with its bounding box, and only the runs the ray meets go to three.js's own triangle test. The hits, their order and
 * their face indices are the ones three.js returns. The boxes are built on a mesh's first ray.
 */
const BLOCK = 32;

type Attr = BufferAttribute | InterleavedBufferAttribute;
type Test = (raycaster: Raycaster, hits: Intersection[], ray: Ray) => void;
const boxes = new WeakMap<BufferGeometry, Float32Array>();
const plain = (Mesh.prototype as unknown as { _computeIntersections: Test })._computeIntersections;

/** Bounding boxes (min xyz, max xyz) of the runs, in the mesh's own space. Read from the raw array: the quantised values are only scaled once per box. */
function build(g: BufferGeometry, pos: Attr): Float32Array {
  const inter = (pos as InterleavedBufferAttribute).isInterleavedBufferAttribute ? (pos as InterleavedBufferAttribute) : undefined;
  const src = (inter ? inter.data.array : (pos as BufferAttribute).array) as Float32Array;
  const stride = inter ? inter.data.stride : pos.itemSize, off = inter ? inter.offset : 0;
  const index = g.index?.array, n = index ? index.length : pos.count, run = BLOCK * 3;
  const out = new Float32Array(Math.ceil(n / run) * 6);
  for (let b = 0, s = 0; s < n; s += run, b += 6) {
    const e = Math.min(n, s + run);
    for (let k = 0; k < 3; k++) {
      let lo = Infinity, hi = -Infinity;
      for (let i = s; i < e; i++) { const v = src[(index ? index[i] : i) * stride + off + k]; if (v < lo) lo = v; if (v > hi) hi = v; }
      if (pos.normalized) { lo = MathUtils.denormalize(lo, src); hi = MathUtils.denormalize(hi, src); }
      const pad = (Math.abs(lo) + Math.abs(hi)) * 1e-6 + 1e-7; // the rounding to 32 bits, and a flat run (no thickness) keeps some
      out[b + k] = lo - pad; out[b + k + 3] = hi + pad;
    }
  }
  return out;
}

const blockTest = function (this: Mesh, raycaster: Raycaster, hits: Intersection[], ray: Ray) {
  const g = this.geometry, pos = g.getAttribute('position') as Attr | undefined, range = g.drawRange;
  if (!pos || range.start !== 0 || range.count !== Infinity || g.morphAttributes.position) { plain.call(this, raycaster, hits, ray); return; }
  let bx = boxes.get(g);
  if (!bx) { bx = build(g, pos); boxes.set(g, bx); }
  const { x: ox, y: oy, z: oz } = ray.origin, ix = 1 / ray.direction.x, iy = 1 / ray.direction.y, iz = 1 / ray.direction.z;
  const run = BLOCK * 3, n = bx.length / 6;
  let from = -1; // first run of the current stretch of runs the ray meets
  for (let i = 0; i <= n; i++) {
    let hit = false;
    if (i < n) {
      const b = i * 6;
      const x0 = (bx[b] - ox) * ix, x1 = (bx[b + 3] - ox) * ix, y0 = (bx[b + 1] - oy) * iy, y1 = (bx[b + 4] - oy) * iy, z0 = (bx[b + 2] - oz) * iz, z1 = (bx[b + 5] - oz) * iz;
      const near = Math.max(Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1)), far = Math.min(Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1));
      hit = !(near > far || far < 0); // written so that a NaN counts as met
    }
    if (hit) { if (from < 0) from = i; } else if (from >= 0) {
      range.start = from * run; range.count = (i - from) * run;
      plain.call(this, raycaster, hits, ray);
      from = -1;
    }
  }
  range.start = 0; range.count = Infinity;
};

/** Makes ray tests of this mesh use the runs. */
export function fastRaycast(mesh: Mesh) { (mesh as unknown as { _computeIntersections: Test })._computeIntersections = blockTest; }
