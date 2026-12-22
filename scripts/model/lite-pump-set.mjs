import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pumpShade } from './pump-shade.mjs';

// The light pump set in the colours of the finished one (src/look/pump.ts). The paint materials keep their names, the configurator recolours
// them; every material is final here: the viewer draws the numbers as they are.
const SET = {
  paint_base: { m: 0, r: 0.6, k: 0.9 },
  cast_iron: { c: [0.20, 0.205, 0.21], m: 0.6, r: 0.5 },
  steel_machined: { c: [0.60, 0.60, 0.605], m: 1, r: 0.34 },
  rotor_steel: { c: [0.60, 0.60, 0.605], m: 1, r: 0.34 },
  fastener: { c: [0.60, 0.595, 0.565], m: 1, r: 0.34 },
  bronze: { c: [0.72, 0.44, 0.18], m: 1, r: 0.34 },
  rubber: { c: [0.016, 0.016, 0.017], m: 0, r: 0.7 },
  guard_yellow: { c: [0.56, 0.235, 0.006], m: 0, r: 0.36 },
  guard_mesh: { c: [0.56, 0.235, 0.006], m: 0, r: 0.36 },
};
/** The light tier stays on its model, and the light pump is too coarse for that: a middle one, near half the triangles of the full set. */
export const mid = { ratio: 0.5, error: 0.004, keepBelow: 300, quantize: 13 };
export default (kit, doc, level) => {
  for (const m of doc.getRoot().listMaterials()) {
    const n = m.getName(), s = SET[n], cast = n.endsWith('_cast'), coat = m.getExtension('KHR_materials_clearcoat');
    if (s?.c) m.setBaseColorFactor([...s.c, 1]);
    if (s?.k) m.setBaseColorFactor(m.getBaseColorFactor().map((x, i) => (i < 3 ? x * s.k : x)));
    if (s) m.setMetallicFactor(s.m).setRoughnessFactor(s.r);
    if (/^paint_(blue|green|grey)/.test(n)) m.setRoughnessFactor(cast ? 0.4 : 0.36);
    if (coat) coat.setClearcoatFactor(n === 'paint_base' ? 0.04 : cast ? 0.32 : 0.2).setClearcoatRoughnessFactor(0.21);
    m.setExtras({ final: true });
  }
  // corner shade, measured the way the finished surfaces do it: the assembled set in a coarse grid, blurred at two radii
  const CELL = 0.012, lo = [-1.05, -0.09, -0.40], N = [170, 70, 68], nx = N[0], nxy = N[0] * N[1], n = nxy * N[2];
  let g = new Float32Array(n), t = new Float32Array(n);
  for (const node of kit.list(/./)) {
    if (/__(m1|m3|b2)$/.test(node.getName())) continue;
    const w = node.getWorldMatrix(), v = [0, 0, 0];
    for (const p of node.getMesh().listPrimitives()) {
      const P = p.getAttribute('POSITION'), I = p.getIndices().getArray();
      const at = (i) => { P.getElement(i, v); return [0, 1, 2].map((k) => (w[k] * v[0] + w[k + 4] * v[1] + w[k + 8] * v[2] + w[k + 12] - lo[k]) / CELL); };
      for (let i = 0; i < I.length; i += 3) {
        const [a, b, c] = [at(I[i]), at(I[i + 1]), at(I[i + 2])], d = (x, y) => Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]), s = Math.max(1, Math.ceil(Math.max(d(a, b), d(b, c), d(a, c)) / 0.7));
        for (let e = 0; e <= s; e++) for (let f = 0; f <= s - e; f++) { const q = [0, 1, 2].map((k) => Math.floor(a[k] + ((b[k] - a[k]) * e + (c[k] - a[k]) * f) / s)); if (q.every((x, k) => x >= 0 && x < N[k])) g[q[0] + nx * q[1] + nxy * q[2]] = 1; }
      }
    }
  }
  const blur = (step, len, r) => { for (let i = 0; i < n; i++) if (Math.floor(i / step) % len === 0) for (let k = 0; k < len; k++) { let s = 0; for (let j = Math.max(0, k - r); j <= Math.min(len - 1, k + r); j++) s += g[i + j * step]; t[i + k * step] = s / (2 * r + 1); } [g, t] = [t, g]; };
  const pass = (r) => { blur(1, nx, r); blur(nx, N[1], r); blur(nxy, N[2], r); };
  pass(1); pass(1); const near = g.map((x) => Math.min(1, x * 400 / 255)); pass(3); pass(2); const far = g.map((x) => Math.min(1, x * 700 / 255));
  const read = (V, p, nor, o) => { const q = p.map((x, k) => (x + nor[k] * o - lo[k]) / CELL - 0.5), b = q.map(Math.floor), f = q.map((x, k) => x - b[k]); let s = 0; for (let c = 0; c < 8; c++) { const i = [c & 1, (c >> 1) & 1, c >> 2], m = b.map((x, k) => Math.min(N[k] - 1, Math.max(0, x + i[k]))); s += V[m[0] + nx * m[1] + nxy * m[2]] * i.reduce((w, x, k) => w * (x ? f[k] : 1 - f[k]), 1); } return s; };
  const ss = (a, b, x) => { const u = Math.min(1, Math.max(0, (x - a) / (b - a))); return u * u * (3 - 2 * u); };
  // only the parts of the first picture: the other motors and the skid appear on a click, long after the full model
  kit.bake(level === 'mid' ? /./ : /^(volute|bearing|motor__m2|base_frame__b1)/, (p, nor) => {
    if (!nor) return [1, 1, 1];
    const corner = ss(0.34, 0.95, read(near, p, nor, 0.02)), room = ss(0.12, 0.66, read(far, p, nor, 0.055));
    const k = (1 - 0.5 * corner) * (1 - 0.3 * room) * (1 - 0.3 * corner);
    const q = Math.round(k * 14) / 14; // few steps: packs smaller, interpolated on the surface anyway
    return [q, q, q];
  });
};

/** The full surfaces' corner shade (pump-shade.mjs), measured again only when the model or the measuring changes. */
export async function data(root) {
  const model = readFileSync(join(root, 'public/products/pump-set/model.glb')), file = 'src/look/pump-shade.json';
  const of = createHash('sha1').update(model).update(readFileSync(join(root, 'scripts/model/pump-shade.mjs'))).digest('hex').slice(0, 16);
  const old = existsSync(join(root, file)) ? JSON.parse(readFileSync(join(root, file), 'utf8')) : null;
  if (old?.of === of) return { [file]: old };
  await MeshoptDecoder.ready;
  const doc = await new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder }).readBinary(new Uint8Array(model));
  return { [file]: { of, grid: pumpShade(doc).toString('base64') } };
}
