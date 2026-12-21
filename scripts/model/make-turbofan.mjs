#!/usr/bin/env node
// Generates public/products/turbofan/model.glb and engine-geometry.json from the definition in scripts/model/turbofan/.
//
//   node scripts/model/make-turbofan.mjs
//
//   turbofan/engine.mjs      lines, discs, blade rows, pipes (one definition for the full and the light model)
//   turbofan/materials.mjs   colours and surfaces, with the plain numbers of the light model
//   turbofan/document.mjs    writes a glTF document; repeated pieces are stored once with a count (`_RING`)
// The light model (model-lite.glb) comes from the same definition through scripts/make-lite.mjs, which runs before every build.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { meshopt, prune, reorder, weld } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';
import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync } from 'node:zlib';
import { engineDocument } from './turbofan/document.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..'), out = join(root, 'public/products/turbofan/model.glb');
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const doc = engineDocument('full');
await doc.transform(weld(), prune({ keepExtras: true }), reorder({ encoder: MeshoptEncoder, target: 'size' }), meshopt({ encoder: MeshoptEncoder, level: 'high', quantizePosition: 14, quantizeNormal: 10 }));
await io.write(out, doc);
execFileSync(process.execPath, [join(root, 'scripts/model/geometry-facts.mjs'), out, join(root, 'public/products/turbofan/engine-geometry.json')], { stdio: 'inherit' });
console.log(`model.glb ${(statSync(out).size / 1024).toFixed(1)} kB, ${(brotliCompressSync(readFileSync(out)).length / 1024).toFixed(1)} kB brotli`);
