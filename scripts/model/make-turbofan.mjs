#!/usr/bin/env node
// Reproduces public/products/turbofan/model.glb and engine-geometry.json from the raw download.
//
//   node scripts/model/make-turbofan.mjs <raw-dir>        raw-dir: folder with scene.gltf + scene.bin (kept outside the repo)
//
//   1. build-turbofan.mjs   dedupe layers, assemble, group, rename, PBR materials -> .model-cache/turbofan-assembled.glb
//   2. optimize-model.mjs   weld, per-mesh simplify (turbofan-simplify.json), meshopt -> public/products/turbofan/model.glb
//   3. geometry-facts.mjs   x range / radii / triangle count per part group, read from the FINAL model.glb -> engine-geometry.json
import { execFileSync } from 'node:child_process';
import { statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const rawDir = process.argv[2];
if (!rawDir) { console.error('usage: node scripts/model/make-turbofan.mjs <raw-dir>'); process.exit(2); }
const run = (script, ...a) => execFileSync(process.execPath, [join(root, script), ...a], { stdio: 'inherit', cwd: root });

const assembled = join(root, '.model-cache/turbofan-assembled.glb');
run('scripts/model/build-turbofan.mjs', resolve(rawDir), '--out', assembled);
run('scripts/optimize-model.mjs', assembled, 'turbofan', '--simplify-map', join(root, 'scripts/model/turbofan-simplify.json'), '--texture-format', 'none');
const out = join(root, 'public/products/turbofan/model.glb');
run('scripts/model/geometry-facts.mjs', out, join(root, 'public/products/turbofan/engine-geometry.json'));
console.log(`model.glb ${(statSync(out).size / 1024).toFixed(1)} kB raw, ${(gzipSync(readFileSync(out)).length / 1024).toFixed(1)} kB gzip`);
