#!/usr/bin/env node
// Counts the blades and vanes that the spec lines of product.json state (Fan blades, Outlet guide vanes, HP turbine blades),
// straight from the final model.glb: a blade is one connected piece of a blade mesh (vertices joined by triangles), and the
// pieces must sit at an even angular pitch around the engine axis (+X), otherwise the count is not trusted.
//
//   node scripts/model/count-parts.mjs [public/products/turbofan/model.glb]
//
// Left out on purpose: compressor and turbine stage counts. Their blade rows share merged meshes (rotor and stator rows are not
// separable by name or by connectivity), so a count would be a guess.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { resolve } from 'node:path';

await MeshoptDecoder.ready;
const doc = await new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder }).read(resolve(process.argv[2] ?? 'public/products/turbofan/model.glb'));

/** Connected pieces of the named mesh node: angle of the centroid around +X, vertex count, radial span. */
function pieces(nodeName) {
  const out = [];
  const stack = [...(doc.getRoot().getDefaultScene() ?? doc.getRoot().listScenes()[0]).listChildren()];
  while (stack.length) {
    const n = stack.pop(); stack.push(...n.listChildren());
    const mesh = n.getMesh();
    if (!mesh || n.getName() !== nodeName) continue;
    for (const p of mesh.listPrimitives()) {
      const pos = p.getAttribute('POSITION'), idx = p.getIndices().getArray();
      const parent = new Map();
      const find = (a) => { while (parent.get(a) !== a) { parent.set(a, parent.get(parent.get(a))); a = parent.get(a); } return a; };
      const uni = (a, b) => { if (!parent.has(a)) parent.set(a, a); if (!parent.has(b)) parent.set(b, b); parent.set(find(a), find(b)); };
      for (let i = 0; i < idx.length; i += 3) { uni(idx[i], idx[i + 1]); uni(idx[i + 1], idx[i + 2]); }
      const comp = new Map(), a = [0, 0, 0];
      for (const v of parent.keys()) {
        const r = find(v); pos.getElement(v, a);
        let c = comp.get(r); if (!c) comp.set(r, c = { n: 0, sy: 0, sz: 0, r0: 1e9, r1: 0 });
        c.n++; c.sy += a[1]; c.sz += a[2]; const rad = Math.hypot(a[1], a[2]); c.r0 = Math.min(c.r0, rad); c.r1 = Math.max(c.r1, rad);
      }
      for (const c of comp.values()) out.push({ ang: (Math.atan2(c.sz, c.sy) * 180) / Math.PI, n: c.n, span: c.r1 - c.r0 });
    }
  }
  return out;
}

/** Evenly spaced? (max deviation of the sorted angles from the mean pitch, in degrees) */
function pitchError(list) {
  const a = list.map((p) => p.ang).sort((x, y) => x - y);
  const gaps = a.map((v, i) => (i + 1 < a.length ? a[i + 1] - v : a[0] + 360 - v));
  const mean = 360 / a.length;
  return Math.max(...gaps.map((g) => Math.abs(g - mean)));
}

const rows = [
  // [spec, mesh node, keep a piece when]
  ['Fan blades', 'fan_blades', (p) => p.span > 0.5],
  ['Outlet guide vanes', 'outlet_guide_vanes', (p) => p.n > 20],
  ['HP turbine blades', 'hp_turbine_blades', (p) => p.n > 20],
];
let bad = 0;
for (const [label, node, keep] of rows) {
  const list = pieces(node).filter(keep);
  const err = pitchError(list);
  const ok = list.length > 1 && err < 1.5;
  if (!ok) bad++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}: ${list.length} (mesh ${node}, even pitch ${(360 / list.length).toFixed(2)} deg, max deviation ${err.toFixed(2)} deg)`);
}
process.exit(bad ? 1 : 0);
