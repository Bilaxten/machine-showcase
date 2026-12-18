// Connected components of a GLB's triangle meshes (welded by position): count, triangle count and bounds per component.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
const doc = await new NodeIO().registerExtensions(ALL_EXTENSIONS).read(process.argv[2]);
for (const mesh of doc.getRoot().listMeshes()) for (const prim of mesh.listPrimitives()) {
  const pos = prim.getAttribute('POSITION'), idx = prim.getIndices();
  const n = pos.getCount(), key = new Map(), rep = new Int32Array(n);
  const a = [0, 0, 0];
  for (let i = 0; i < n; i++) { pos.getElement(i, a); const k = a.map((v) => Math.round(v * 1e5)).join(','); if (!key.has(k)) key.set(k, i); rep[i] = key.get(k); }
  const par = new Int32Array(n).map((_, i) => i);
  const find = (x) => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
  const ic = idx.getCount();
  const I = (j) => rep[idx.getScalar(j)];
  for (let j = 0; j < ic; j += 3) { const r0 = find(I(j)); for (const q of [1, 2]) { const r = find(I(j + q)); if (r !== r0) par[r] = r0; } }
  const comp = new Map();
  for (let j = 0; j < ic; j += 3) {
    const r = find(I(j)); let c = comp.get(r); if (!c) comp.set(r, c = { t: 0, min: [1e9, 1e9, 1e9], max: [-1e9, -1e9, -1e9] });
    c.t++; for (let q = 0; q < 3; q++) { pos.getElement(idx.getScalar(j + q), a); for (let d = 0; d < 3; d++) { c.min[d] = Math.min(c.min[d], a[d]); c.max[d] = Math.max(c.max[d], a[d]); } }
  }
  const list = [...comp.values()].sort((x, y) => y.t - x.t);
  console.log('components', list.length, 'attrs', prim.listSemantics().join(','));
  list.slice(0, 40).forEach((c, i) => console.log(i, c.t, c.min.map((v) => v.toFixed(3)).join(','), '..', c.max.map((v) => v.toFixed(3)).join(',')));
}
