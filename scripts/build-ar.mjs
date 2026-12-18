#!/usr/bin/env node
// Builds the AR assets of a product, offline (they are never part of the first visit; the phone's OS fetches them on a tap).
//
//   node scripts/build-ar.mjs [product-id] [--no-usdz] [--keep-tmp]
//
// Reads  public/products/<id>/model.glb and the `ar` block of product.json, writes into public/products/<id>/<ar dir>/
//   engine-ar.glb / engine-ar-50cm.glb   (one pair per entry of product.json ar.sizes: real size, then the 50 cm tabletop model)
//   engine-ar.glb   plain glTF 2.0 for Android WebXR (loaded by three's GLTFLoader; it also stays Scene-Viewer-safe): no EXT_meshopt_compression, no KHR_mesh_quantization, no Draco (Google's
//                   Scene Viewer page lists only KHR_materials_unlit and KHR_texture_transform, and says nothing about compression),
//                   <= 10 materials, one mesh per material, <= ~100k triangles, +Y up, 1 unit = 1 m.
//   engine.usdz     for iOS AR Quick Look, made from that GLB by Blender (scripts/model/ar-usdz.py, headless): Y up, metersPerUnit 1.
//
// What it does to the model: bakes the node transforms, merges the meshes per material (13 -> 8 materials, the metal look of the
// viewer: src/materials.ts finishes), simplifies to the triangle budget, scales to the real overall length (ar.lengthM, EASA TCDS E.111:
// 4.483 m), centres it on x/z and puts the product on a light two-cradle transport stand whose floor plane is y = 0.
// The CC BY credit travels in glTF asset.copyright (and, via a custom property, in the USDZ).
//
// Blender: $BLENDER, else C:\Users\ugury\Tools\blender-5.3.1\blender.exe (needed only for the USDZ step).
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dequantize, getBounds, prune, simplifyPrimitive, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptSimplifier } from 'meshoptimizer';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith('--')));
const id = args.find((a) => !a.startsWith('--')) ?? 'turbofan';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dir = join(root, 'public/products', id);
const product = JSON.parse(readFileSync(join(dir, 'product.json'), 'utf8'));
if (!product.ar?.sizes?.length) { console.error(`build-ar: ${id}/product.json has no "ar.sizes"`); process.exit(2); }
const REAL = product.ar.sizes[0].lengthM; // the first size is the real one: the stand's parts are authored in metres for it and scaled for the others

/** Source materials folded into one, so the file stays at or under 10 materials (name -> name it becomes). */
const MERGE = {
  pipe_steel: 'steel_brushed', shaft_steel: 'steel_brushed', compressor_alloy: 'steel_brushed',
  spinner_dark: 'dark_metal', exhaust_matte: 'dark_metal', turbine_drum: 'turbine_blue',
};
/** The viewer's metal finish (src/materials.ts): same numbers, so the AR object reads like the page. */
const FINISH = {
  nacelle_alu: { roughness: 0.42, metalness: 1 }, panel_grey: { roughness: 0.56 }, steel_brushed: { roughness: 0.5 },
  titanium: { roughness: 0.36 }, compressor_alloy: { roughness: 0.4 }, pipe_steel: { roughness: 0.46 },
};
const ROUGHNESS_FLOOR = 0.3;
const srgbToLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

await Promise.all([MeshoptDecoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
async function buildSize(ar) {
  const TRI_BUDGET = ar.triangles ?? 100000;
  const k = ar.lengthM / REAL; // stand dimensions scale with the engine
  const outGlb = resolve(dir, ar.glb), outUsdz = resolve(dir, ar.usdz);
  mkdirSync(dirname(outGlb), { recursive: true });
  const doc = await io.read(join(dir, product.model.src));
  const R = doc.getRoot();
  await doc.transform(dequantize());
  const scene = R.getDefaultScene() ?? R.listScenes()[0];

  // ---- 1. bake world transforms and merge per (merged) material ---------------------------------------------------------------
  const groups = new Map(); // material -> { pos: number[], nor: number[], idx: number[] }
  const materialOf = (name) => R.listMaterials().find((m) => m.getName() === (MERGE[name] ?? name));
  for (const node of R.listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const m = node.getWorldMatrix();
    const sx = Math.hypot(m[0], m[1], m[2]), sy = Math.hypot(m[4], m[5], m[6]), sz = Math.hypot(m[8], m[9], m[10]);
    if (Math.abs(sx - sy) > 1e-3 * sx || Math.abs(sx - sz) > 1e-3 * sx) throw new Error(`non-uniform scale on node ${node.getName()}`);
    const det = m[0] * (m[5] * m[10] - m[6] * m[9]) - m[4] * (m[1] * m[10] - m[2] * m[9]) + m[8] * (m[1] * m[6] - m[2] * m[5]);
    for (const prim of mesh.listPrimitives()) {
      const mat = materialOf(prim.getMaterial()?.getName());
      if (!mat) throw new Error(`no material for ${mesh.getName()}`);
      const g = groups.get(mat) ?? { pos: [], nor: [], idx: [] };
      groups.set(mat, g);
      const P = prim.getAttribute('POSITION'), N = prim.getAttribute('NORMAL');
      const base = g.pos.length / 3;
      const p = [0, 0, 0], n = [0, 0, 0];
      for (let i = 0; i < P.getCount(); i++) {
        P.getElement(i, p);
        g.pos.push(m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]);
        if (N) {
          N.getElement(i, n);
          const x = m[0] * n[0] + m[4] * n[1] + m[8] * n[2], y = m[1] * n[0] + m[5] * n[1] + m[9] * n[2], z = m[2] * n[0] + m[6] * n[1] + m[10] * n[2];
          const l = Math.hypot(x, y, z) || 1;
          g.nor.push(x / l, y / l, z / l);
        } else g.nor.push(0, 1, 0);
      }
      const I = prim.getIndices();
      const count = I ? I.getCount() : P.getCount();
      for (let i = 0; i < count; i += 3) {
        const a = I ? I.getScalar(i) : i, b = I ? I.getScalar(i + 1) : i + 1, c = I ? I.getScalar(i + 2) : i + 2;
        if (det < 0) g.idx.push(base + a, base + c, base + b); else g.idx.push(base + a, base + b, base + c);
      }
    }
  }

  // bounds of the baked engine (model units) -> real scale, centring and floor
  let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const g of groups.values()) for (let i = 0; i < g.pos.length; i += 3) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], g.pos[i + k]); hi[k] = Math.max(hi[k], g.pos[i + k]); }
  const S = ar.lengthM / (hi[0] - lo[0]); // metres per model unit: the engine's overall length (x) becomes the real one
  const cx = (lo[0] + hi[0]) / 2;

  // ---- 2. the stand: two cradles under the casing (mount x and casing radius from the hangar environment of product.json) -------
  const hangar = (product.environments ?? []).find((e) => e.id === 'hangar');
  const mounts = (hangar?.stand?.mounts ?? [{ x: -1.3, radius: 2.56 }, { x: 1.9, radius: 2.2 }]).map((q) => ({ x: (q.x - cx) * S, r: q.radius * S }));
  const CLEAR = 0.04 * k, LIFT = 0.14 * k; // LIFT: post height between the foot beam and the cradle, so the stand reads as a stand // gap between casing and cradle pad
  const PAD = 0.03 * k, WIDTH = 0.34 * k, FOOT = 0.9 * k, BASE = 0.09 * k;
  const axisY = Math.max(...mounts.map((q) => q.r)) + CLEAR + PAD + BASE + LIFT; // engine axis height above the floor
  const stand = { pos: [], nor: [], idx: [] };
  const quad = (g, a, b, c, d) => { // a,b,c,d: counter-clockwise seen from outside
    const nx = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]), ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]), nz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const l = Math.hypot(nx, ny, nz) || 1, i = g.pos.length / 3;
    for (const v of [a, b, c, d]) { g.pos.push(...v); g.nor.push(nx / l, ny / l, nz / l); }
    g.idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
  };
  const box = (g, x0, x1, y0, y1, z0, z1) => {
    quad(g, [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]); quad(g, [x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]);
    quad(g, [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]); quad(g, [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]);
    quad(g, [x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]); quad(g, [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]);
  };
  for (const q of mounts) {
    const x0 = q.x - WIDTH / 2, x1 = q.x + WIDTH / 2;
    box(stand, x0, x1, 0, BASE, -FOOT / 2, FOOT / 2); // foot beam across the engine
    // cradle: a curved pad hugging the lower arc of the casing (closed solid: outer, inner, two ends, two sides)
    const rIn = q.r + CLEAR, rOut = rIn + PAD, SEG = 18; // lower arc, +-46 degrees about straight down
    const ang = (k) => -Math.PI / 2 - 0.8 + (1.6 * k) / SEG;
    const pt = (k, r, x) => [x, axisY + r * Math.sin(ang(k)), r * Math.cos(ang(k))];
    for (let k = 0; k < SEG; k++) {
      quad(stand, pt(k, rOut, x0), pt(k, rOut, x1), pt(k + 1, rOut, x1), pt(k + 1, rOut, x0)); // outer (faces down/out)
      quad(stand, pt(k, rIn, x1), pt(k, rIn, x0), pt(k + 1, rIn, x0), pt(k + 1, rIn, x1)); // inner (faces the engine)
      quad(stand, pt(k, rIn, x0), pt(k, rOut, x0), pt(k + 1, rOut, x0), pt(k + 1, rIn, x0)); // side -x
      quad(stand, pt(k, rOut, x1), pt(k, rIn, x1), pt(k + 1, rIn, x1), pt(k + 1, rOut, x1)); // side +x
    }
    quad(stand, pt(0, rOut, x0), pt(0, rIn, x0), pt(0, rIn, x1), pt(0, rOut, x1));
    quad(stand, pt(SEG, rIn, x0), pt(SEG, rOut, x0), pt(SEG, rOut, x1), pt(SEG, rIn, x1));
    // post from the foot up to the pad's lowest point
    box(stand, x0 + 0.05 * k, x1 - 0.05 * k, BASE, axisY - rOut + 0.01 * k, -0.09 * k, 0.09 * k);
  }

  // ---- 3. new document content: one mesh per material, in metres, floor at y = 0 ---------------------------------------------
  for (const n of R.listNodes()) n.dispose();
  for (const m of R.listMeshes()) m.dispose();
  scene.listChildren().forEach((c) => scene.removeChild(c));
  const buffer = R.listBuffers()[0] ?? doc.createBuffer();
  const rootNode = doc.createNode('engine').setTranslation([0, 0, 0]);
  scene.addChild(rootNode);
  const prim = (g, mat, name, scaleToMetres) => {
    const pos = new Float32Array(g.pos.length), nor = new Float32Array(g.nor);
    for (let i = 0; i < pos.length; i += 3) {
      if (scaleToMetres) { pos[i] = (g.pos[i] - cx) * S; pos[i + 1] = g.pos[i + 1] * S + axisY; pos[i + 2] = g.pos[i + 2] * S; } else { pos[i] = g.pos[i]; pos[i + 1] = g.pos[i + 1]; pos[i + 2] = g.pos[i + 2]; }
    }
    const P = doc.createPrimitive().setMaterial(mat)
      .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(pos).setBuffer(buffer))
      .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(nor).setBuffer(buffer))
      .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(g.idx)).setBuffer(buffer));
    rootNode.addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(P)));
    return P;
  };
  const finish = (mat) => {
    const f = FINISH[mat.getName()];
    if (mat.getMetallicFactor() >= 0.5) {
      mat.setRoughnessFactor(Math.max(f?.roughness ?? mat.getRoughnessFactor(), ROUGHNESS_FLOOR));
      if (f?.metalness !== undefined) mat.setMetallicFactor(f.metalness);
      const c = mat.getBaseColorFactor(), mx = Math.max(c[0], c[1], c[2]), mn = Math.min(c[0], c[1], c[2]);
      if ((mx + mn) / 2 < 0.2) { // very dark metals never go fully black (as in the viewer): lerp 35 % toward #3a3d44
        const t = [0x3a, 0x3d, 0x44].map((v) => srgbToLinear(v / 255));
        mat.setBaseColorFactor([c[0] + (t[0] - c[0]) * 0.35, c[1] + (t[1] - c[1]) * 0.35, c[2] + (t[2] - c[2]) * 0.35, 1]);
      }
    }
  };
  const used = new Set(groups.keys());
  for (const m of R.listMaterials()) if (!used.has(m)) m.dispose();
  for (const [mat, g] of groups) { finish(mat); prim(g, mat, mat.getName(), true); }
  const standMat = doc.createMaterial('stand_paint').setBaseColorFactor([0.045, 0.05, 0.055, 1]).setMetallicFactor(0.2).setRoughnessFactor(0.6);
  prim(stand, standMat, 'transport_stand', false);

  // ---- 4. weld + simplify the engine meshes to the triangle budget -----------------------------------------------------------
  const triOf = (p) => p.getIndices().getCount() / 3;
  const enginePrims = R.listMeshes().filter((m) => m.getName() !== 'transport_stand').flatMap((m) => m.listPrimitives());
  await doc.transform(weld({ tolerance: 1e-6 }));
  const before = enginePrims.reduce((n, p) => n + triOf(p), 0);
  const ratio = Math.min(1, TRI_BUDGET / before);
  if (ratio < 1) for (const p of enginePrims) simplifyPrimitive(p, { simplifier: MeshoptSimplifier, ratio, error: ar.simplifyError ?? 0.002, lockBorder: false });
  await doc.transform(prune());

  // ---- 5. metadata ------------------------------------------------------------------------------------------------------------
  const c = product.credit;
  const copyright = `"${c.title}" by ${c.author}, ${c.license.name} (${c.license.url}). ${c.modified.en} ${ar.lengthM === REAL ? `Scaled to the real overall length (${REAL} m, EASA TCDS E.111)` : `Tabletop model: scaled to an overall length of ${ar.lengthM} m (the real engine is ${REAL} m, EASA TCDS E.111)`}; the model is generic and not built to real scale.`;
  const asset = R.getAsset();
  asset.generator = 'machine-showcase scripts/build-ar.mjs';
  asset.copyright = copyright;
  R.listExtensionsUsed().forEach((e) => e.dispose());
  rootNode.setExtras({ title: c.title, author: c.author, license: c.license.name, source: c.url, lengthM: ar.lengthM });

  await io.write(outGlb, doc);

  // ---- report -------------------------------------------------------------------------------------------------------------------
  const after = R.listMeshes().flatMap((m) => m.listPrimitives()).reduce((n, p) => n + triOf(p), 0);
  const b = getBounds(scene);
  const fx = (v) => v.map((n) => n.toFixed(3)).join(', ');
  console.log(`[${ar.id}] glb   ${outGlb}  ${(statSync(outGlb).size / 1048576).toFixed(2)} MB, ${R.listMaterials().length} materials, ${R.listMeshes().length} meshes, ${before} -> ${after} triangles (engine ${Math.round(ratio * 100)} % kept)`);
  console.log(`      bounds min [${fx(b.min)}] max [${fx(b.max)}] size [${fx(b.max.map((v, i) => v - b.min[i]))}] m, axis height ${axisY.toFixed(3)} m`);

  // ---- 6. USDZ through headless Blender -----------------------------------------------------------------------------------------
  if (!flags.has('--no-usdz')) {
    const blender = process.env.BLENDER ?? 'C:\\Users\\ugury\\Tools\\blender-5.3.1\\blender.exe';
    if (!existsSync(blender)) { console.error(`build-ar: Blender not found at ${blender} (set BLENDER, or use --no-usdz)`); process.exit(1); }
    mkdirSync(dirname(outUsdz), { recursive: true });
    if (existsSync(outUsdz)) rmSync(outUsdz);
    execFileSync(blender, ['-b', '--factory-startup', '--python', join(root, 'scripts/model/ar-usdz.py'), '--', outGlb, outUsdz, copyright], { stdio: 'inherit' });
    console.log(`usdz  ${outUsdz}  ${(statSync(outUsdz).size / 1048576).toFixed(2)} MB`);
  }

}
for (const size of product.ar.sizes) await buildSize(size);
