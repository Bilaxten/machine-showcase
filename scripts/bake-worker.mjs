#!/usr/bin/env node
// Bakes the Factory's scale figure from the source scan (assets-src/worker/construction_worker.glb, "Construction Worker" by katelaruine,
// CC BY 4.0): one animation frame is skinned on the CPU into a static pose, all parts are joined into one vertex-coloured mesh (the source has
// no textures, only white clay), and the result is quantised + meshopt-compressed into public/env/factory-worker.glb.
//
//   node scripts/bake-worker.mjs [animation] [time] [--probe]
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { meshopt, quantize, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { Matrix4, Quaternion, Vector3 } from 'three';
import { statSync } from 'node:fs';

const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const probe = process.argv.includes('--probe');
const animName = args[0] ?? 'Armature|Sad_Idle', animTime = Number(args[1] ?? 0);
await MeshoptEncoder.ready; await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
const src = await io.read('assets-src/worker/construction_worker.glb');
const root = src.getRoot();

// --- pose: sample one animation at `animTime` (linear between keys) ---
const anim = root.listAnimations().find((a) => a.getName() === animName) ?? root.listAnimations()[0];
const sample = (sampler, t) => {
  const times = sampler.getInput().getArray(), vals = sampler.getOutput(), n = vals.getElementSize(), out = new Array(n).fill(0);
  let i = 0; while (i < times.length - 1 && times[i + 1] <= t) i++;
  const j = Math.min(i + 1, times.length - 1), f = j === i ? 0 : (t - times[i]) / (times[j] - times[i]);
  const a = vals.getElement(i, []), b = vals.getElement(j, []);
  if (n === 4) { const q = new Quaternion(...a).slerp(new Quaternion(...b), f); return [q.x, q.y, q.z, q.w]; }
  return a.map((x, k) => x + (b[k] - x) * f);
};
for (const ch of anim.listChannels()) {
  const node = ch.getTargetNode(), v = sample(ch.getSampler(), animTime), p = ch.getTargetPath();
  if (p === 'translation') node.setTranslation(v); else if (p === 'rotation') node.setRotation(v); else if (p === 'scale') node.setScale(v);
}
const world = (n) => { const m = new Matrix4().fromArray(n.getMatrix()); const p = n.getParentNode(); return p ? world(p).multiply(m) : m; };

// --- per-mesh colours (linear): the source is untextured, so each part gets a plain work-wear colour ---
const colourOf = (name) => {
  if (/^Hats/.test(name)) return [0.85, 0.5, 0.02];       // safety yellow
  if (/^Tops/.test(name)) return [0.11, 0.14, 0.17];      // slate work jacket
  if (/^Bottoms/.test(name)) return [0.045, 0.06, 0.085]; // navy trousers
  if (/^Shoes/.test(name)) return [0.03, 0.03, 0.035];    // dark boots
  if (/^Eyelashes|^default/.test(name)) return [0.02, 0.018, 0.018];
  return [0.3, 0.2, 0.15];                                // skin (Body)
};

const pos = [], nor = [], col = [];
const skin = root.listSkins()[0], joints = skin.listJoints();
const jointM = joints.map((j) => world(j)), ibm = skin.getInverseBindMatrices();
const skinM = joints.map((_, i) => jointM[i].clone().multiply(new Matrix4().fromArray(ibm.getElement(i, []))));
for (const node of root.listNodes()) {
  const mesh = node.getMesh(); if (!mesh) continue;
  const c = colourOf(mesh.getName());
  for (const prim of mesh.listPrimitives()) {
    const P = prim.getAttribute('POSITION'), N = prim.getAttribute('NORMAL'), J = prim.getAttribute('JOINTS_0'), W = prim.getAttribute('WEIGHTS_0'), idx = prim.getIndices();
    const vp = [], vn = [];
    for (let i = 0; i < P.getCount(); i++) {
      const p = new Vector3(...P.getElement(i, [])), nn = new Vector3(...N.getElement(i, [])), j = J.getElement(i, []), w = W.getElement(i, []);
      const m = new Matrix4().set(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
      for (let k = 0; k < 4; k++) if (w[k] > 0) { const e = skinM[j[k]].elements; for (let q = 0; q < 16; q++) m.elements[q] += e[q] * w[k]; }
      vp.push(p.applyMatrix4(m)); vn.push(nn.transformDirection(m));
    }
    for (let i = 0; i < idx.getCount(); i++) { const k = idx.getScalar(i); pos.push(...vp[k].toArray()); nor.push(...vn[k].toArray()); col.push(...c); }
  }
}
// --- units: whatever the source uses, the figure is 1.8 m with the feet on y = 0, centred on x / z ---
let minY = Infinity, maxY = -Infinity, minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
for (let i = 0; i < pos.length; i += 3) { minX = Math.min(minX, pos[i]); maxX = Math.max(maxX, pos[i]); minY = Math.min(minY, pos[i + 1]); maxY = Math.max(maxY, pos[i + 1]); minZ = Math.min(minZ, pos[i + 2]); maxZ = Math.max(maxZ, pos[i + 2]); }
const k = 1.8 / (maxY - minY), cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2;
console.log(`pose ${anim.getName()} t=${animTime}: height ${(maxY - minY).toFixed(1)} src units, width ${(maxX - minX).toFixed(1)}, depth ${(maxZ - minZ).toFixed(1)}, tris ${pos.length / 9}`);
if (probe) process.exit(0);
for (let i = 0; i < pos.length; i += 3) { pos[i] = (pos[i] - cx) * k; pos[i + 1] = (pos[i + 1] - minY) * k; pos[i + 2] = (pos[i + 2] - cz) * k; }

const out = new Document(); const buf = out.createBuffer(); const sc = out.createScene('figure');
const acc = (type, arr, a) => out.createAccessor().setType(type).setArray(a).setBuffer(buf);
const prim = out.createPrimitive()
  .setAttribute('POSITION', acc('VEC3', 0, new Float32Array(pos)))
  .setAttribute('NORMAL', acc('VEC3', 0, new Float32Array(nor)))
  .setAttribute('COLOR_0', acc('VEC3', 0, new Float32Array(col)))
  .setMaterial(out.createMaterial('worker').setRoughnessFactor(0.9).setMetallicFactor(0));
sc.addChild(out.createNode('worker').setMesh(out.createMesh('worker').addPrimitive(prim)));
await out.transform(weld({ tolerance: 1e-5 }), quantize({ quantizePosition: 14, quantizeNormal: 10, quantizeColor: 8 }), meshopt({ encoder: MeshoptEncoder, level: 'high' }));
const file = 'public/env/factory-worker.glb';
await io.write(file, out);
console.log(`wrote ${file}: ${statSync(file).size} bytes`);
