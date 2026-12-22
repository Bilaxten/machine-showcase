#!/usr/bin/env node
// Builds public/products/<id>/model-lite.glb ("lite proxy") from each product's model.glb: the first-open model the viewer shows while the
// full one is still downloading (src/loader.ts, src/main.ts, README "Lite proxy"). Same node names, hierarchy and transforms as the full
// model (explode groups, variant nodes, animation nodes, part nodes), meshes simplified to about 12 % of the triangles with meshopt, tiny
// meshes left alone, textures (if any) cut to 384 px WebP, unused attributes dropped, meshopt-compressed.
//
//   node scripts/make-lite.mjs              all products; a product is rebuilt only when its model.glb (or this script's settings) changed
//   node scripts/make-lite.mjs --force      rebuild all
//   node scripts/make-lite.mjs turbofan     one product
//
// A product can give its light model the colours of its look: scripts/model/lite-<id>.mjs exports `default (kit, doc)` and paints and bakes with
// scripts/model/lite-kit.mjs (plain materials + vertex colours, no JavaScript in the page). It runs on the simplified meshes.
// A generated product exports `source()` (its own light document) and `key()` (what that depends on) instead: nothing is simplified then.
//
// A product whose light model is too coarse to stay on screen exports `mid` (settings): the same recipe then also writes model-mid.glb, the model
// weak phones keep (README "Light tier"). `data()` returns further files that tier needs, by path.
//
// The source hash lives in the lite GLB itself (top-level `extras.liteOf`), so there is no sidecar file to forget. Runs in `prebuild`.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { compactPrimitive, createTransform, dedup, meshopt, prune, quantize, reorder, textureCompress, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { liteKit } from './model/lite-kit.mjs';
import { ringTriangles } from './model/rings.mjs';

/** Bump when the settings below change: it is part of the hash, so every lite model is rebuilt once. */
const SETTINGS = { v: 6, ratio: 0.096, error: 0.04, keepBelow: 120, floorTris: 64, quantize: 12, texture: 384 };

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const productsDir = join(root, 'public/products');
const args = process.argv.slice(2);
const force = args.includes('--force');
const only = args.filter((a) => !a.startsWith('--'));
const kb = (n) => `${(n / 1024).toFixed(1)} kB`;

const lookFile = (id) => join(root, `scripts/model/lite-${id}.mjs`);
const look = async (id) => (existsSync(lookFile(id)) ? import(pathToFileURL(lookFile(id)).href) : null);
const sourceHash = async (file, id) => {
  const h = createHash('sha1').update(readFileSync(file)).update(JSON.stringify(SETTINGS));
  if (existsSync(lookFile(id))) h.update(readFileSync(lookFile(id))).update(readFileSync(join(root, 'scripts/model/lite-kit.mjs'))).update((await look(id)).key?.() ?? '');
  return h.digest('hex').slice(0, 16);
};
function liteOf(file) {
  try {
    const buf = readFileSync(file);
    return JSON.parse(buf.toString('utf8', 20, 20 + buf.readUInt32LE(12))).extras?.liteOf ?? '';
  } catch { return ''; }
}

/** meshopt simplification of one primitive; 'Permissive' lets edges collapse across normal/UV seams, 'Prune' drops tiny loose parts (sheet-metal models are full of both). */
function simplifyPrim(d, prim, ratio, error) {
  const pos = prim.getAttribute('POSITION'), idx = prim.getIndices();
  const pa = new Float32Array(pos.getCount() * 3), v = [0, 0, 0];
  for (let i = 0; i < pos.getCount(); i++) { pos.getElement(i, v); pa.set(v, i * 3); }
  const target = Math.floor((ratio * idx.getCount()) / 3) * 3;
  const [dst] = MeshoptSimplifier.simplify(new Uint32Array(idx.getArray()), pa, 3, target, error, ['Permissive', 'Prune']);
  prim.setIndices(d.createAccessor().setType('SCALAR').setArray(dst).setBuffer(idx.getBuffer()));
  compactPrimitive(prim);
}

/** One pool of points for all meshes of a generated model: every accessor costs a quarter kilobyte of file header, more than many small parts
 *  weigh. Runs on quantised data that shares one volume, right before the file is compressed; src/rings.ts takes the pool apart again. */
function pool(d) {
  const root = d.getRoot(), buffer = root.listBuffers()[0], prims = [], out = { POSITION: [], NORMAL: [], COLOR_0: [], _RING: [] };
  let base = 0;
  const type = {};
  for (const node of root.listNodes()) for (const p of node.getMesh()?.listPrimitives() ?? []) {
    const n = p.getAttribute('POSITION').getCount();
    for (const [k, list] of Object.entries(out)) {
      const a = p.getAttribute(k);
      if (a) { type[k] ??= a; for (const x of a.getArray()) list.push(x); } else if (k === 'COLOR_0') for (let i = 0; i < n * 3; i++) list.push(255); else for (let i = 0; i < n; i++) list.push(node.getExtras().rings ?? 1);
    }
    p.setIndices(d.createAccessor().setType('SCALAR').setArray(Uint16Array.from(p.getIndices().getArray(), (i) => i + base)).setBuffer(buffer));
    base += n; prims.push(p);
  }
  if (base > 65535) throw new Error('make-lite: the point pool needs 32-bit indices');
  for (const [k, list] of Object.entries(out)) {
    const like = type[k], a = d.createAccessor().setType(like?.getType() ?? 'SCALAR').setArray(new (like?.getArray().constructor ?? Uint8Array)(list)).setNormalized(like?.getNormalized() ?? false).setBuffer(buffer);
    for (const p of prims) p.setAttribute(k, a);
  }
}

const ids = readdirSync(productsDir).filter((d) => existsSync(join(productsDir, d, 'model.glb')) && (!only.length || only.includes(d)));
let io;
for (const id of ids) {
  const own = await look(id);
  await build(id, own, 'lite', SETTINGS);
  if (own?.mid) await build(id, own, 'mid', { ...SETTINGS, ...own.mid });
  for (const [file, value] of Object.entries((await own?.data?.(root)) ?? {})) {
    const text = `${JSON.stringify(value)}\n`, path = join(root, file);
    if (!existsSync(path) || readFileSync(path, 'utf8') !== text) { writeFileSync(path, text); console.log(`lite ${id}: ${file} ${kb(text.length)}`); }
  }
}

async function build(id, own, level, set) {
  const src = join(productsDir, id, 'model.glb'), out = join(productsDir, id, `model-${level}.glb`);
  const hash = await sourceHash(src, id);
  if (!force && existsSync(out) && liteOf(out) === hash) { console.log(`${level} ${id}: up to date (${kb(statSync(out).size)})`); return; }
  if (!io) {
    await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
    io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
  }
  const doc = own?.source ? own.source() : await io.read(src);
  const tris = () => doc.getRoot().listNodes().reduce((n, x) => n + ringTriangles(x), 0);
  const before = tris();
  const lite = createTransform('lite', (d) => {
    for (const mesh of d.getRoot().listMeshes()) {
      for (const prim of mesh.listPrimitives()) {
        const n = (prim.getIndices()?.getCount() ?? 0) / 3;
        if (n > set.keepBelow) {
          const ratio = Math.min(1, Math.max(set.ratio, set.floorTris / n));
          simplifyPrim(d, prim, ratio, set.error);
        }
        // lit and coloured like the full model (same attributes, so the same shader programs): positions, normals, UVs, colours; nothing else
        for (const sem of prim.listSemantics()) if (!['POSITION', 'NORMAL', 'TEXCOORD_0', 'COLOR_0'].includes(sem)) prim.setAttribute(sem, null);
      }
    }
    d.getRoot().setExtras({ liteOf: hash });
  });
  if (own?.source) { await doc.transform(weld()); doc.getRoot().setExtras({ liteOf: hash }); }
  else await doc.transform(dedup(), weld(), lite);
  if (own?.default) {
    const kit = liteKit(doc);
    await own.default(kit, doc, level);
    kit.finish();
  }
  await doc.transform(
    prune({ keepExtras: true }),
    textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [SETTINGS.texture, SETTINGS.texture], quality: 70 }),
    reorder({ encoder: MeshoptEncoder, target: 'size' }),
    ...(own?.source
      ? [quantize({ quantizePosition: 14, quantizeNormal: 8, quantizationVolume: 'scene', pattern: /^[A-Z]/ }), pool, prune({ keepExtras: true }),
        (d) => { d.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER }); }]
      : [meshopt({ encoder: MeshoptEncoder, level: 'high', quantizePosition: set.quantize, quantizeNormal: 8, quantizeTexcoord: 10 })]),
  );
  await io.write(out, doc);
  console.log(`${level} ${id}: ${kb(statSync(src).size)} ${Math.round(before)} tris -> ${kb(statSync(out).size)} ${Math.round(tris())} tris (${out})`);
}
