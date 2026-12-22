// Writes the engine definition into a glTF document: one node per part group, one node per mesh. A piece that stands n times
// round the axis is stored once, with n in the node's extras or the vertex attribute `_RING` (src/rings.ts and scripts/model/rings.mjs make the copies).
import { Document } from '@gltf-transform/core';
import { KHRMaterialsClearcoat } from '@gltf-transform/extensions';
import { buildEngine } from './engine.mjs';
import { MATERIALS } from './materials.mjs';

const clamp8 = (x) => Math.max(0, Math.min(255, Math.round(x * 255)));
const r3 = (line) => line.flatMap(([x, r]) => [+x.toFixed(4), +r.toFixed(4)]);

/** The light model needs one mesh per material and part; every mesh costs about half a kilobyte of file header. */
function merged(meshes) {
  const by = new Map();
  for (const [name, m] of meshes) { const o = by.get(m.material); if (o) o[1].geos.push(...m.geos); else by.set(m.material, [name, { material: m.material, geos: [...m.geos] }]); }
  return [...by.values()];
}

/** Section faces for the light tier (src/look/light.ts), drawn along the light model's own lines: part node -> strips, as in `extras.cuts`. */
export function engineCuts() {
  const out = {}, r = (line) => line.flatMap(([x, y]) => [+x.toFixed(3), +y.toFixed(3)]);
  const walk = (g) => { if (g.cuts.length) out[g.name] = g.cuts.map((c) => ({ c: c.c, k: c.k, a: r(c.a), b: r(c.b) })); for (const d of g.doors ?? []) walk(d); };
  for (const g of buildEngine('lite')) walk(g);
  return out;
}

export function engineDocument(quality = 'full') {
  const lite = quality === 'lite', doc = new Document(), buffer = doc.createBuffer(), scene = doc.createScene('turbofan'), made = new Map();
  doc.getRoot().setDefaultScene(scene);
  const coat = doc.createExtension(KHRMaterialsClearcoat);
  const material = (name) => {
    let m = made.get(name);
    if (m) return m;
    const d = { ...MATERIALS[name], ...(lite ? MATERIALS[name].lite : null) };
    if (!MATERIALS[name]) throw new Error(`no material ${name}`);
    m = doc.createMaterial(name).setBaseColorFactor([...d.c, 1]).setRoughnessFactor(d.r).setMetallicFactor(d.me ?? 1).setDoubleSided(!!d.both || lite);
    m.setExtras({ final: true, ...(!lite && d.look ? { look: d.look, m: d.m ?? [0, 0, 0, 0] } : {}) }); // `final`: src/materials.ts leaves the numbers alone
    if (d.coat && !lite) m.setExtension('KHR_materials_clearcoat', coat.createClearcoat().setClearcoatFactor(d.coat).setClearcoatRoughnessFactor(0.14));
    made.set(name, m);
    return m;
  };
  const write = (g, parent) => {
    const node = doc.createNode(g.name);
    if (g.door) node.setExtras({ door: g.door }); // src/rig.ts swings it open
    if (g.cuts.length && !lite) node.setExtras({ cuts: g.cuts.map((c) => ({ c: c.c, k: c.k, a: r3(c.a), b: r3(c.b) })) });
    parent.addChild(node);
    for (const x of g.doors ?? []) write(x, node);
    const meshes = lite ? merged(g.meshes) : [...g.meshes];
    for (const [name, { material: mat, geos }] of meshes) {
      const mesh = doc.createMesh(name), bake = lite ? MATERIALS[mat].lite?.bake : null;
      const all = { p: [], n: [], i: [], ring: [] };
      for (const o of geos) {
        const base = all.ring.length;
        for (const v of o.p) all.p.push(v); for (const v of o.n) all.n.push(v); for (const v of o.i) all.i.push(base + v);
        for (let k = 0; k < o.p.length / 3; k++) all.ring.push(o.ring);
      }
      const at = (type, arr, norm) => doc.createAccessor().setType(type).setArray(arr).setNormalized(!!norm).setBuffer(buffer);
      const prim = doc.createPrimitive().setMaterial(material(mat)).setAttribute('POSITION', at('VEC3', new Float32Array(all.p))).setAttribute('NORMAL', at('VEC3', new Float32Array(all.n))).setIndices(at('SCALAR', new Uint32Array(all.i)));
      const same = all.ring.every((n) => n === all.ring[0]);
      if (!same) prim.setAttribute('_RING', at('SCALAR', new Uint8Array(all.ring)));
      if (bake) { // meshes without a bake get white from src/rings.ts, so the whole light model is one shader program
        const col = new Uint8Array(all.p.length);
        for (let k = 0; k < all.p.length; k += 3) bake(all.p.slice(k, k + 3), all.n.slice(k, k + 3)).forEach((x, q) => { col[k + q] = clamp8(x); });
        prim.setAttribute('COLOR_0', at('VEC3', col, true));
      }
      mesh.addPrimitive(prim);
      node.addChild(doc.createNode(name).setMesh(mesh).setExtras({ rings: same ? all.ring[0] : 1, ...(MATERIALS[mat].cover ? { cover: 1 } : {}) }));
    }
  };
  for (const g of buildEngine(quality)) write(g, scene);
  return doc;
}
