#!/usr/bin/env node
// Assembles the raw downloaded engine scene into ONE grouped, re-materialed engine (unoptimized GLB).
//
//   node scripts/model/build-turbofan.mjs <raw-dir> [--out file.glb] [--inspect]
//
// <raw-dir> holds scene.gltf + scene.bin (kept outside the repo). What it does:
//   1. The scene is three copies of the engine at different Z offsets (nacelle layer, fan + core
//      layer, inner rotor layer). Layer "A" (z < -6) holds every unique mesh; the other two are exact
//      copies. Every mesh of B and C is matched to an A twin by its full vertex hash and dropped.
//   2. Layer A is moved so the engine axis runs along +X through the origin (inlet at -X): the Z offset
//      of the layer and the model's Y height are removed, X is centred on the nacelle + exhaust.
//   3. World transforms are baked into the vertices, meshes are grouped under part nodes (turbofan-map.mjs),
//      every group node sits at the origin = on the axis, and neutral PBR materials replace the originals.
//   4. Geometry facts the airflow layer needs are NOT written here: scripts/model/geometry-facts.mjs reads them from the final model.glb
//      (after simplify), so they describe what the viewer really shows.
import { Document, NodeIO } from '@gltf-transform/core';
import { transformMesh, prune } from '@gltf-transform/functions';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FALLBACK, GROUPS, MATERIALS, PROCEDURAL, RULES } from './turbofan-map.mjs';

const args = process.argv.slice(2);
const flag = (n, d) => { const i = args.indexOf(`--${n}`); if (i < 0) return d; return args.splice(i, 2)[1]; };
const bool = (n) => { const i = args.indexOf(`--${n}`); if (i < 0) return false; args.splice(i, 1); return true; };
const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const out = resolve(flag('out', join(root, '.model-cache/turbofan-assembled.glb')));
const inspect = bool('inspect');
const [rawDir] = args;
if (!rawDir) { console.error('usage: node scripts/model/build-turbofan.mjs <raw-dir> [--out file.glb] [--inspect]'); process.exit(2); }

// Engine axis in the raw scene (metres, after the glTF root rotation): height 4.1427, Z of layer A -10.7006.
const AXIS_Y = 4.1427;
const LAYER_Z = { A: -10.7006, B: 0.0388, C: 8.7891 };
const X_CENTRE = 0.16; // middle of inlet lip (-5.23) and exhaust cone tip (5.56)

const io = new NodeIO();
const src = await io.read(join(resolve(rawDir), 'scene.gltf'));
const layerOf = (z) => (z < -6 ? 'A' : z > 6 ? 'C' : 'B');

// ---- 1. collect meshes with world matrices, find twins -------------------------------------------
const items = [];
for (const node of src.getRoot().listNodes()) {
  const mesh = node.getMesh();
  if (!mesh) continue;
  const wm = node.getWorldMatrix();
  const layer = layerOf(wm[14]);
  const h = createHash('md5');
  let tris = 0;
  for (const p of mesh.listPrimitives()) {
    h.update(Buffer.from(p.getAttribute('POSITION').getArray().buffer.slice(0)));
    tris += p.getIndices().getCount() / 3;
  }
  items.push({ node, mesh, wm, layer, tris, hash: h.digest('hex'), name: node.getName() });
}
const byLayer = { A: [], B: [], C: [] };
for (const it of items) byLayer[it.layer].push(it);
const twin = (it) => byLayer.A.find((a) => a.hash === it.hash
  && Math.abs(a.wm[12] - it.wm[12]) < 0.02 && Math.abs(a.wm[13] - it.wm[13]) < 0.02
  && Math.abs((a.wm[14] - LAYER_Z.A) - (it.wm[14] - LAYER_Z[it.layer])) < 0.02);
let droppedTris = 0, orphans = 0;
for (const it of [...byLayer.B, ...byLayer.C]) {
  if (twin(it)) droppedTris += it.tris;
  else { orphans++; console.warn(`  no twin in layer A for ${it.layer}: ${it.name}`); }
}
console.log(`layers: A ${byLayer.A.length} meshes / ${sum(byLayer.A)} tris (kept), B ${byLayer.B.length} / ${sum(byLayer.B)}, C ${byLayer.C.length} / ${sum(byLayer.C)}; duplicates dropped: ${droppedTris} tris, without twin: ${orphans}`);
function sum(l) { return l.reduce((n, i) => n + i.tris, 0); }
if (orphans) { console.error('B/C layers contain geometry that is not in A: assembly rule needs a review'); process.exit(1); }

// ---- 2./3. build the grouped document -------------------------------------------------------------
const doc = new Document();
doc.getRoot().getAsset().generator = 'machine-showcase model pipeline';
const buffer = doc.createBuffer();
const scene = doc.createScene('turbofan');
const lin = (c) => { const v = parseInt(c.slice(1), 16); return [(v >> 16) & 255, (v >> 8) & 255, v & 255].map((x) => { const s = x / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }); };
const mats = {};
for (const [name, m] of Object.entries(MATERIALS)) {
  mats[name] = doc.createMaterial(name).setBaseColorFactor([...lin(m.color), 1]).setMetallicFactor(m.metallic).setRoughnessFactor(m.roughness).setDoubleSided(!!m.doubleSided);
}
const groupNodes = new Map();
const groupNode = (name) => {
  if (!groupNodes.has(name)) { const n = doc.createNode(name); scene.addChild(n); groupNodes.set(name, n); }
  return groupNodes.get(name);
};
if (!inspect) for (const g of GROUPS) groupNode(g);

const ruleOf = (it) => RULES.find((r) => r.src === it.name && (r.tris === undefined || r.tris === it.tris));
const mapping = [];
const seenNames = new Map();
const rebase = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -X_CENTRE, -AXIS_Y, -LAYER_Z.A, 1];
for (const it of byLayer.A) {
  const rule = ruleOf(it);
  if (rule?.drop) { mapping.push({ from: it.name, tris: it.tris, to: '(dropped)' }); continue; }
  const safe = it.name.replace(/[^A-Za-z0-9]+/g, '_');
  const group = inspect ? `src_${safe}_${it.tris}` : (rule?.group ?? FALLBACK.group);
  const name = rule?.name ?? safe.toLowerCase();
  const matName = rule?.material ?? FALLBACK.material;
  const n = (seenNames.get(name) ?? 0) + 1; seenNames.set(name, n);
  const outName = n > 1 ? `${name}_${n}` : name;

  // copy the mesh into the new document, bake: node world matrix, then re-centre on the axis
  const mesh = doc.createMesh(outName);
  for (const sp of it.mesh.listPrimitives()) {
    const p = doc.createPrimitive();
    const pos = doc.createAccessor().setType('VEC3').setArray(new Float32Array(sp.getAttribute('POSITION').getArray())).setBuffer(buffer);
    const nor = sp.getAttribute('NORMAL');
    p.setAttribute('POSITION', pos);
    if (nor) p.setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(nor.getArray())).setBuffer(buffer));
    p.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(sp.getIndices().getArray())).setBuffer(buffer));
    p.setMaterial(mats[matName] ?? mats[FALLBACK.material]);
    mesh.addPrimitive(p);
  }
  transformMesh(mesh, it.wm);
  transformMesh(mesh, rebase);
  const node = doc.createNode(outName).setMesh(mesh);
  groupNode(group).addChild(node);
  if (rule?.smooth) for (const p of mesh.listPrimitives()) smoothPrimitive(p, rule.smooth);
  if (rule?.splits && !inspect) {
    // move the triangles whose centroid x (or radius r, `by: 'r'`) lies in each range into a mesh of their own, in another group
    for (const to of rule.splits) {
      const part = doc.createMesh(to.name);
      for (const p of mesh.listPrimitives()) {
        const moved = splitBy(p, to.by ?? 'x', to.range, doc, buffer);
        if (!moved) continue;
        moved.setMaterial(mats[to.material]);
        if (to.lathe) latheNormals(moved, to.lathe);
        part.addPrimitive(moved);
      }
      groupNode(to.group).addChild(doc.createNode(to.name).setMesh(part));
      mapping.push({ from: `${it.name} (part ${to.name})`, tris: 0, to: `${to.group}/${to.name}`, material: to.material });
    }
  }
  if (rule?.lathe && !inspect) for (const p of mesh.listPrimitives()) latheNormals(p, rule.lathe);
  mapping.push({ from: it.name, tris: it.tris, to: `${group}/${outName}`, material: matName });
}

// procedural parts (no source mesh): see PROCEDURAL in turbofan-map.mjs
if (!inspect) for (const pr of PROCEDURAL) {
  const mesh = doc.createMesh(pr.name);
  const p = pr.kind === 'lathe' ? lathePrimitive(pr, doc, buffer) : null;
  p.setMaterial(mats[pr.material]);
  mesh.addPrimitive(p);
  groupNode(pr.group).addChild(doc.createNode(pr.name).setMesh(mesh));
  mapping.push({ from: `(procedural ${pr.name})`, tris: p.getIndices().getCount() / 3, to: `${pr.group}/${pr.name}`, material: pr.material });
}
// Flat-shaded meshes (blades, vanes, drums: every vertex normal equals its face normal) do not need
// stored normals: glTF viewers shade a mesh without NORMAL flat, and welding by position alone halves the vertices.
const smoothNames = new Set([...PROCEDURAL, ...RULES.filter((r) => r.smooth || r.lathe), ...RULES.flatMap((r) => (r.splits ?? []).filter((x) => x.lathe))].map((r) => r.name));
let flatMeshes = 0; const flatNames = [];
for (const mesh of doc.getRoot().listMeshes()) {
  for (const p of mesh.listPrimitives()) {
    const nor = p.getAttribute('NORMAL');
    if (!nor || smoothNames.has(mesh.getName()) || faceNormalShare(p) < 0.97) continue;
    p.setAttribute('NORMAL', null); nor.dispose(); flatMeshes++; flatNames.push(mesh.getName());
  }
}
console.log(`flat-shaded primitives without stored normals: ${flatMeshes} (${flatNames.join(', ')})`);
function faceNormalShare(p) {
  const pos = p.getAttribute('POSITION'), nor = p.getAttribute('NORMAL'), idx = p.getIndices().getArray();
  const a = [0, 0, 0], b = [0, 0, 0], c = [0, 0, 0], n = [0, 0, 0];
  let ok = 0, total = 0;
  for (let i = 0; i < idx.length; i += 3) {
    pos.getElement(idx[i], a); pos.getElement(idx[i + 1], b); pos.getElement(idx[i + 2], c);
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const f = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const len = Math.hypot(...f); if (len < 1e-12) continue;
    total++;
    let good = true;
    for (const k of [0, 1, 2]) { nor.getElement(idx[i + k], n); if (Math.abs((n[0] * f[0] + n[1] * f[1] + n[2] * f[2]) / len) < 0.995 * Math.hypot(...n)) good = false; }
    if (good) ok++;
  }
  return total ? ok / total : 0;
}
/** Cuts the triangles with centroid x (or radius r) in [lo, hi) out of `p` into a new primitive (vertices are copied); `p` keeps the rest. */
function splitBy(p, metric, [lo, hi], doc, buffer) {
  const pos = p.getAttribute('POSITION'), nor = p.getAttribute('NORMAL'), idx = p.getIndices().getArray();
  const a = [0, 0, 0];
  const take = [], keep = [];
  for (let t = 0; t < idx.length; t += 3) {
    let x = 0;
    for (let k = 0; k < 3; k++) { pos.getElement(idx[t + k], a); x += (metric === 'r' ? Math.hypot(a[1], a[2]) : a[0]) / 3; }
    (x >= lo && x < hi ? take : keep).push(idx[t], idx[t + 1], idx[t + 2]);
  }
  if (!take.length) return null;
  const remap = new Map(), P = [], N = [];
  const v = [0, 0, 0];
  const newIdx = take.map((i) => {
    if (!remap.has(i)) {
      remap.set(i, remap.size);
      pos.getElement(i, v); P.push(...v);
      if (nor) { nor.getElement(i, v); N.push(...v); }
    }
    return remap.get(i);
  });
  const q = doc.createPrimitive();
  q.setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(P)).setBuffer(buffer));
  if (nor) q.setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(N)).setBuffer(buffer));
  q.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(newIdx)).setBuffer(buffer));
  p.getIndices().setArray(new Uint32Array(keep));
  return q;
}
await doc.transform(prune());
mkdirSync(dirname(out), { recursive: true });
await io.write(out, doc);
console.log(`written ${out}`);
const unmapped = mapping.filter((m) => !RULES.some((r) => r.src === m.from || m.from.includes(' (part ') || m.from.startsWith('(procedural ')));
if (unmapped.length && !inspect) console.log(`unmapped (fallback ${FALLBACK.group}): ${unmapped.map((m) => m.from).join(', ')}`);
console.log(mapping.map((m) => `${m.from.padEnd(46)} ${String(m.tris).padStart(6)} -> ${m.to}`).join('\n'));

/**
 * Smooth normals with a crease angle (degrees): a face corner averages the faces around its position that
 * lie within the angle of its own face, then vertices are welded again. Used before simplification so that
 * smooth skins (pylon, cones) stay smooth when the triangle count drops.
 */
function smoothPrimitive(p, creaseDeg) {
  const pos = p.getAttribute('POSITION'), idx = p.getIndices().getArray();
  const key = (i) => { const a = [0, 0, 0]; pos.getElement(i, a); return a.map((v) => Math.round(v * 1e5)).join(','); };
  const tris = idx.length / 3;
  const fn = new Float64Array(tris * 3), fu = new Float64Array(tris * 3);
  const byPos = new Map();
  const a = [0, 0, 0], b = [0, 0, 0], c = [0, 0, 0];
  for (let t = 0; t < tris; t++) {
    pos.getElement(idx[t * 3], a); pos.getElement(idx[t * 3 + 1], b); pos.getElement(idx[t * 3 + 2], c);
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const f = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const len = Math.hypot(...f) || 1;
    for (let k = 0; k < 3; k++) { fn[t * 3 + k] = f[k]; fu[t * 3 + k] = f[k] / len; }
    for (let k = 0; k < 3; k++) { const kk = key(idx[t * 3 + k]); (byPos.get(kk) ?? byPos.set(kk, []).get(kk)).push(t); }
  }
  const cos = Math.cos((creaseDeg * Math.PI) / 180);
  const outPos = [], outNor = [], outIdx = new Uint32Array(idx.length), merged = new Map();
  for (let t = 0; t < tris; t++) {
    for (let k = 0; k < 3; k++) {
      const vi = idx[t * 3 + k];
      pos.getElement(vi, a);
      const sum = [0, 0, 0];
      for (const f of byPos.get(key(vi))) {
        if (fu[f * 3] * fu[t * 3] + fu[f * 3 + 1] * fu[t * 3 + 1] + fu[f * 3 + 2] * fu[t * 3 + 2] >= cos) { sum[0] += fn[f * 3]; sum[1] += fn[f * 3 + 1]; sum[2] += fn[f * 3 + 2]; }
      }
      const l = Math.hypot(...sum) || 1;
      const n = sum.map((x) => x / l);
      const mk = `${key(vi)}|${n.map((x) => Math.round(x * 500)).join(',')}`;
      let o = merged.get(mk);
      if (o === undefined) { o = outPos.length / 3; merged.set(mk, o); outPos.push(a[0], a[1], a[2]); outNor.push(n[0], n[1], n[2]); }
      outIdx[t * 3 + k] = o;
    }
  }
  p.getAttribute('POSITION').setArray(new Float32Array(outPos));
  const nAcc = p.getAttribute('NORMAL') ?? p.getAttribute('POSITION').clone().setType('VEC3');
  nAcc.setArray(new Float32Array(outNor));
  p.setAttribute('NORMAL', nAcc);
  p.getIndices().setArray(outIdx);
}

/**
 * Normals of a surface of revolution. The source casings are coarse, unevenly triangulated lofts: their stored
 * smooth normals are lumpy. Here every face contributes only its meridian part (x and radial component, the
 * part that depends on the profile), averaged over the faces around a position that lie within the crease angle
 * of it; the vertex normal is that profile normal turned to the vertex's own angle around the axis.
 */
function latheNormals(p, creaseDeg = 50) {
  const pos = p.getAttribute('POSITION'), idx = p.getIndices().getArray();
  const key = (i) => { const a = [0, 0, 0]; pos.getElement(i, a); return a.map((v) => Math.round(v * 1e4)).join(','); };
  const tris = idx.length / 3;
  const m = new Float64Array(tris * 2), mu = new Float64Array(tris * 2); // meridian part (nx, nr), area weighted and unit
  const full = new Float64Array(tris * 3);
  const byPos = new Map();
  const a = [0, 0, 0], b = [0, 0, 0], c = [0, 0, 0];
  for (let t = 0; t < tris; t++) {
    pos.getElement(idx[t * 3], a); pos.getElement(idx[t * 3 + 1], b); pos.getElement(idx[t * 3 + 2], c);
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const f = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const cy = (a[1] + b[1] + c[1]) / 3, cz = (a[2] + b[2] + c[2]) / 3, cr = Math.hypot(cy, cz) || 1;
    const nr = (f[1] * cy + f[2] * cz) / cr;
    m[t * 2] = f[0]; m[t * 2 + 1] = nr;
    const l = Math.hypot(f[0], nr) || 1; mu[t * 2] = f[0] / l; mu[t * 2 + 1] = nr / l;
    for (let k = 0; k < 3; k++) full[t * 3 + k] = f[k];
    for (let k = 0; k < 3; k++) { const kk = key(idx[t * 3 + k]); (byPos.get(kk) ?? byPos.set(kk, []).get(kk)).push(t); }
  }
  const cos = Math.cos((creaseDeg * Math.PI) / 180);
  const outPos = [], outNor = [], outIdx = new Uint32Array(idx.length), merged = new Map();
  for (let t = 0; t < tris; t++) {
    for (let k = 0; k < 3; k++) {
      const vi = idx[t * 3 + k];
      pos.getElement(vi, a);
      const r = Math.hypot(a[1], a[2]) || 1;
      let sx = 0, sr = 0, total = 0, tx = 0, ty = 0, tz = 0;
      for (const f of byPos.get(key(vi))) {
        if (mu[f * 2] * mu[t * 2] + mu[f * 2 + 1] * mu[t * 2 + 1] >= cos) { sx += m[f * 2]; sr += m[f * 2 + 1]; total += Math.hypot(full[f * 3], full[f * 3 + 1], full[f * 3 + 2]); tx += full[f * 3]; ty += full[f * 3 + 1]; tz += full[f * 3 + 2]; }
      }
      let n;
      const l = Math.hypot(sx, sr);
      if (l > 0.2 * total) n = [sx / l, (sr / l) * a[1] / r, (sr / l) * a[2] / r];   // lugs and flat rims keep their own face normal
      else { const q = Math.hypot(tx, ty, tz) || 1; n = [tx / q, ty / q, tz / q]; }
      const mk = `${key(vi)}|${n.map((x) => Math.round(x * 500)).join(',')}`;
      let o = merged.get(mk);
      if (o === undefined) { o = outPos.length / 3; merged.set(mk, o); outPos.push(a[0], a[1], a[2]); outNor.push(n[0], n[1], n[2]); }
      outIdx[t * 3 + k] = o;
    }
  }
  p.getAttribute('POSITION').setArray(new Float32Array(outPos));
  const nAcc = p.getAttribute('NORMAL') ?? p.getAttribute('POSITION').clone().setType('VEC3');
  nAcc.setArray(new Float32Array(outNor));
  p.setAttribute('NORMAL', nAcc);
  p.getIndices().setArray(outIdx);
}

/** A tube from (x0, r0) to (x1, r1) around the engine axis, `segments` around, normals pointing inward (a duct wall seen from the gas path). */
function lathePrimitive({ x, r, segments }, doc, buffer) {
  const P = [], N = [], I = [];
  const slope = (r[1] - r[0]) / (x[1] - x[0]), nl = Math.hypot(1, slope);
  for (let end = 0; end < 2; end++) {
    for (let s = 0; s < segments; s++) {
      const th = (s / segments) * Math.PI * 2, cy = Math.cos(th), cz = Math.sin(th);
      P.push(x[end], r[end] * cy, r[end] * cz);
      N.push(slope / nl, -cy / nl, -cz / nl);
    }
  }
  for (let s = 0; s < segments; s++) {
    const s2 = (s + 1) % segments;
    // wound so that the face normal points inward (towards the axis)
    I.push(s, segments + s, s2, s2, segments + s, segments + s2);
  }
  const q = doc.createPrimitive();
  q.setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(P)).setBuffer(buffer));
  q.setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(N)).setBuffer(buffer));
  q.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(I)).setBuffer(buffer));
  return q;
}
