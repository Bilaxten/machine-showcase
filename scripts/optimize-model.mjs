#!/usr/bin/env node
// Turns a raw GLB into public/products/<id>/model.glb with gltf-transform and prints size before/after.
//
//   node scripts/optimize-model.mjs <raw.glb> <product-id> [options]
//
//   --simplify <0..1>        keep this fraction of triangles (default: off), e.g. 0.5
//   --simplify-error <n>     max simplification error, relative to mesh size (default 0.001)
//   --simplify-map <file>    per-mesh simplification: JSON array of { "match": "<regex on mesh name>", "ratio": 0..1, "error": n }.
//                            First matching rule wins, meshes that match no rule are left untouched (blades, cones).
//   --compress <mode>        meshopt (default) | draco | none
//   --texture-size <px>      resize textures to fit this size (default 2048)
//   --texture-format <fmt>   webp (default) | ktx2 (CLI step, needs `toktx` on PATH) | none
//   --out <file>             write somewhere else instead of public/products/<id>/model.glb
//
// The node hierarchy is kept as it is (no flatten/join): product.json refers to nodes by name.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { createTransform, dedup, draco, meshopt, prune, reorder, simplify, simplifyPrimitive, textureCompress, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import draco3d from 'draco3dgltf';
import sharp from 'sharp';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  if (i < 0) return fallback;
  const [v] = args.splice(i, 2).slice(1);
  return v;
};
const simplifyRatio = Number(flag('simplify', 0));
const simplifyError = Number(flag('simplify-error', 0.001));
const compress = flag('compress', 'meshopt');
const texSize = Number(flag('texture-size', 2048));
const texFormat = flag('texture-format', 'webp');
const outOverride = flag('out', null);
const simplifyMapFile = flag('simplify-map', null);
const [input, productId] = args;

if (!input || (!productId && !outOverride)) {
  console.error('usage: node scripts/optimize-model.mjs <raw.glb> <product-id> [--simplify 0.5] [--compress meshopt|draco|none] [--texture-size 2048] [--texture-format webp|ktx2|none] [--simplify-map rules.json] [--out file]');
  process.exit(2);
}
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = outOverride ? resolve(outOverride) : join(root, 'public/products', productId, 'model.glb');
mkdirSync(dirname(out), { recursive: true });

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'meshopt.decoder': MeshoptDecoder,
  'meshopt.encoder': MeshoptEncoder,
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'draco3d.encoder': await draco3d.createEncoderModule(),
});

const kb = (n) => `${(n / 1024).toFixed(1)} kB`;
const doc = await io.read(resolve(input));
const triangles = () => doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives()).reduce((n, p) => n + (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3, 0);
const before = { bytes: statSync(resolve(input)).size, tris: triangles() };

const steps = [dedup(), weld(), prune()];
if (simplifyRatio > 0 && simplifyRatio < 1) steps.push(simplify({ simplifier: MeshoptSimplifier, ratio: simplifyRatio, error: simplifyError }));
if (simplifyMapFile) {
  const rules = JSON.parse(readFileSync(resolve(simplifyMapFile), 'utf8')).map((r) => ({ ...r, re: new RegExp(r.match) }));
  steps.push(createTransform('simplify-map', (d) => {
    for (const mesh of d.getRoot().listMeshes()) {
      const rule = rules.find((r) => r.re.test(mesh.getName()));
      if (!rule || rule.ratio >= 1) continue;
      for (const prim of mesh.listPrimitives()) simplifyPrimitive(prim, { simplifier: MeshoptSimplifier, ratio: rule.ratio, error: rule.error ?? simplifyError, lockBorder: !!rule.lockBorder });
    }
  }));
}
if (texFormat === 'webp') steps.push(textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [texSize, texSize], quality: 82 }));
else if (texFormat === 'ktx2') steps.push(textureCompress({ encoder: sharp, resize: [texSize, texSize] })); // resize now, KTX2 encode after writing
if (compress === 'meshopt') steps.push(reorder({ encoder: MeshoptEncoder, target: 'size' }), meshopt({ encoder: MeshoptEncoder, level: 'high' }));
else if (compress === 'draco') steps.push(draco());
await doc.transform(...steps);

await io.write(out, doc);
if (texFormat === 'ktx2') {
  // KTX2 encoding is done by the gltf-transform CLI, which calls the `toktx` binary (KTX-Software).
  try {
    execFileSync('npx', ['--yes', '@gltf-transform/cli', 'etc1s', out, out], { stdio: 'inherit' });
  } catch {
    console.error('KTX2 step failed: install KTX-Software (https://github.com/KhronosGroup/KTX-Software) so `toktx` is on PATH, or use --texture-format webp.');
    process.exit(1);
  }
}
const after = statSync(out).size;
console.log(`input   ${kb(before.bytes).padStart(12)}  ${Math.round(before.tris)} triangles`);
console.log(`output  ${kb(after).padStart(12)}  ${Math.round(triangles())} triangles  (${((1 - after / before.bytes) * 100).toFixed(0)}% smaller)`);
console.log(`written ${out}`);
const names = doc.getRoot().listNodes().map((n) => n.getName()).filter(Boolean);
console.log(`nodes (use these as "node" in product.json): ${names.join(', ')}`);
