#!/usr/bin/env node
// Builds the "pump set" showcase model (an end-suction centrifugal pump driven by an electric motor on a baseplate) from
// code, so the whole model is original work with no third-party geometry, and writes a raw GLB for scripts/optimize-model.mjs.
//
//   node scripts/model/build-pump-set.mjs <raw-out.glb>
//   node scripts/optimize-model.mjs <raw-out.glb> pump-set          (welds, meshopt, webp textures)
//
// Units are metres, +Y is up, the shaft runs along +X at height H (suction end at +X, motor at -X), the floor is y = 0.
// Every product.json part is its own node. Node origin = pivot: rotating parts (impeller, shaft, coupling) sit on the shaft
// axis, all other nodes sit at the origin. Configurator variants are separate nodes named `<part>__<choice>` (motor frame size,
// baseplate type); the paint finish is KHR_materials_variants (paint_blue / paint_green / paint_grey).
//
// Look: PBR materials (clear-coated semi-gloss paint, cast iron, machined steel, bronze, rubber), chamfered edges everywhere
// (cbox / revolve profiles keep crisp normals so highlights catch), three small generated textures (a tileable bump map for paint
// and cast iron, an alpha-tested perforation for the coupling guard, a generic nameplate), no image files on disk.
import { ColorUtils, Document, NodeIO } from '@gltf-transform/core';
import { KHRMaterialsVariants, KHRMaterialsClearcoat, KHRMaterialsSpecular, ALL_EXTENSIONS } from '@gltf-transform/extensions';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import sharp from 'sharp';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const out = process.argv[2];
if (!out) { console.error('usage: node scripts/model/build-pump-set.mjs <raw-out.glb>'); process.exit(2); }

// ---- dimensions (metres) -------------------------------------------------------------------------------
export const H = 0.30;                 // shaft centre height above the floor
const RAIL_TOP = 0.14;                 // top of the baseplate rails / motor pads
const FOOT = 0.018;                    // rubber feet under the baseplate
const X_PUMP = 0.60;                   // impeller / volute centre
const RIN = 0.108;                     // volute inner radius (impeller 0.100 + gap)
const A0 = 0.034, A1 = 0.075;          // volute section semi-axis (radial) at the tongue and at the discharge
const BW = 0.062, BW0 = 0.8, A1S = 0.072, RN = 0.046;
const VOL_A0 = -0.5, VOL_TH = 1.15, VOL_MAG = 0.22;   // spiral start angle (rad from the top, buried in the outlet tube), where the outlet loft begins (rad before the top) and its Hermite tangent length
const BASE_X0 = -0.86, BASE_X1 = 0.50; // baseplate frame length
const BASE_END = 0.72;                 // end of the pump pad extension under the casing foot
// motor frames: 4-pole IEC frames 132S / 132M / 160M (shaft height is kept by pads under the feet)
export const MOTORS = {
  m1: { kw: 5.5, R: 0.126, L: 0.36, fan: 0.11 },
  m2: { kw: 7.5, R: 0.126, L: 0.43, fan: 0.11 },
  m3: { kw: 11, R: 0.158, L: 0.53, fan: 0.135 },
};
const MOTOR_DE = -0.085;               // drive-end face of the motor body

// ---- generated textures --------------------------------------------------------------------------------
const rng = (seed) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const png = (buf, w, h, ch) => sharp(buf, { raw: { width: w, height: h, channels: ch } }).png({ compressionLevel: 9 }).toBuffer();

/**
 * Tileable surface maps from one height field (value-noise octaves plus fine grain): a tangent-space normal map (orange peel on
 * paint, a fine sand-cast skin on cast iron) and a metallic-roughness map whose green channel varies the roughness a little.
 */
async function surfaceMaps(N = 256) {
  const r = rng(11);
  const oct = [[16, 0.22], [32, 0.4], [64, 0.45], [128, 0.3]].map(([p, w]) => ({ p, w, g: Float32Array.from({ length: p * p }, r) }));
  const sm = (t) => t * t * (3 - 2 * t);
  const sample = (o, x, y) => {
    const fx = (x / N) * o.p, fy = (y / N) * o.p, ix = Math.floor(fx), iy = Math.floor(fy), tx = sm(fx - ix), ty = sm(fy - iy), p = o.p;
    const g = (a, b) => o.g[(((b % p) + p) % p) * p + (((a % p) + p) % p)];
    return (g(ix, iy) * (1 - tx) + g(ix + 1, iy) * tx) * (1 - ty) + (g(ix, iy + 1) * (1 - tx) + g(ix + 1, iy + 1) * tx) * ty;
  };
  const h = new Float32Array(N * N);
  let lo = 1e9, hi = -1e9;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { let v = 0; for (const o of oct) v += o.w * sample(o, x, y); v += r() * 0.1; h[y * N + x] = v; lo = Math.min(lo, v); hi = Math.max(hi, v); }
  const at = (x, y) => h[((y + N) % N) * N + ((x + N) % N)];
  const nb = Buffer.alloc(N * N * 3), mb = Buffer.alloc(N * N * 3);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const dx = (at(x + 1, y) - at(x - 1, y)) * 2.2, dy = (at(x, y + 1) - at(x, y - 1)) * 2.2;
    const l = Math.hypot(dx, dy, 1), i = (y * N + x) * 3;
    nb[i] = Math.round((-dx / l * 0.5 + 0.5) * 255); nb[i + 1] = Math.round((dy / l * 0.5 + 0.5) * 255); nb[i + 2] = Math.round((1 / l * 0.5 + 0.5) * 255);
    mb[i] = 255; mb[i + 1] = Math.round(222 + ((h[y * N + x] - lo) / (hi - lo)) * 33); mb[i + 2] = 255;   // roughness x 0.87..1.0
  }
  return { normal: await png(nb, N, N, 3), mr: await png(mb, N, N, 3) };
}

/** Alpha mask of a 60-degree staggered perforation (one pitch wide, sqrt(3) pitches tall, tiles). About 40 % open. */
async function perforation(P = 128) {
  const W = P, Hh = Math.round(P * Math.sqrt(3)), rad = 0.332 * P;
  const centres = [[0, 0], [P, 0], [0, Hh], [P, Hh], [P / 2, Hh / 2]];
  const buf = Buffer.alloc(W * Hh * 4);
  for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) {
    let solid = 0;
    for (let sy = 0; sy < 4; sy++) for (let sx = 0; sx < 4; sx++) {
      const px = x + (sx + 0.5) / 4, py = y + (sy + 0.5) / 4;
      if (!centres.some(([cx, cy]) => Math.hypot(px - cx, py - cy) < rad)) solid++;
    }
    const i = (y * W + x) * 4; buf[i] = buf[i + 1] = buf[i + 2] = 255; buf[i + 3] = Math.round((solid / 16) * 255);
  }
  return png(buf, W, Hh, 4);
}

/** A generic motor nameplate: brushed steel, an engraved frame and rows of etched marks. No text, no brand. */
async function nameplate(W = 256, Hh = 160) {
  const r = rng(5), buf = Buffer.alloc(W * Hh * 3);
  const streak = Float32Array.from({ length: Hh }, () => r());
  for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) { const v = 196 + streak[y] * 24 + r() * 8; const i = (y * W + x) * 3; buf[i] = v; buf[i + 1] = v + 2; buf[i + 2] = v + 5; }
  const ink = (x0, y0, x1, y1, v = 58) => { for (let y = Math.max(0, y0); y < Math.min(Hh, y1); y++) for (let x = Math.max(0, x0); x < Math.min(W, x1); x++) { const i = (y * W + x) * 3; buf[i] = buf[i + 1] = buf[i + 2] = v; } };
  ink(8, 8, W - 8, 11); ink(8, Hh - 11, W - 8, Hh - 8); ink(8, 8, 11, Hh - 8); ink(W - 11, 8, W - 8, Hh - 8);   // frame
  ink(22, 22, 110, 34); ink(122, 22, 168, 30);                                                                  // heading marks
  for (let row = 0; row < 6; row++) {
    const y = 48 + row * 17; let x = 22;
    for (let k = 0; k < 7; k++) { const w = 8 + Math.floor(r() * 24); ink(x, y, x + w, y + 7, 66); x += w + 6; }
    ink(150, y, 150 + 30 + Math.floor(r() * 50), y + 7, 66); ink(14, y + 12, W - 14, y + 13, 150);              // a faint rule under each row
  }
  for (const cx of [22, W - 30]) for (let y = Hh - 34; y < Hh - 20; y++) for (let x = cx; x < cx + 14; x++) if (Math.hypot(x - cx - 7, y - (Hh - 27)) < 6.5) { const i = (y * W + x) * 3; buf[i] = buf[i + 1] = buf[i + 2] = 80; }
  return png(buf, W, Hh, 3);
}

// ---- materials -----------------------------------------------------------------------------------------
// k: bump = tileable bump map (scale), cc = clear coat, uv = box-projected UVs are generated for this material
const MATS = {
  // paint: the motor is satin, the cast parts (volute, bracket) a little duller; the finish option recolours both (names share the prefix)
  paint_blue: { c: '#143a5e', m: 0, r: 0.4, cc: 0.2, bump: 0.05, uv: true },
  paint_blue_cast: { c: '#143a5e', m: 0, r: 0.52, cc: 0.1, bump: 0.09, uv: true },
  paint_green: { c: '#1f4a3a', m: 0, r: 0.4, cc: 0.2, bump: 0.05, uv: true },
  paint_green_cast: { c: '#1f4a3a', m: 0, r: 0.52, cc: 0.1, bump: 0.09, uv: true },
  paint_grey: { c: '#232930', m: 0.05, r: 0.42, cc: 0.2, bump: 0.05, uv: true },
  paint_grey_cast: { c: '#232930', m: 0.05, r: 0.5, cc: 0.1, bump: 0.09, uv: true },
  paint_base: { c: '#121619', m: 0, r: 0.9, spec: 0.15, bump: 0.08, uv: true },          // baseplate: fixed anthracite epoxy in every finish
  steel_machined: { c: '#9ea6ae', m: 0.9, r: 0.38 },
  cast_iron: { c: '#3c4046', m: 0.2, r: 0.62, bump: 0.18, uv: true },
  steel_zinc: { c: '#858c94', m: 0.7, r: 0.55 },
  bronze: { c: '#b9873b', m: 1, r: 0.32 },
  rubber: { c: '#17181a', m: 0, r: 0.85 },
  fastener: { c: '#a0a8b0', m: 0.9, r: 0.35 },
  plastic_black: { c: '#1d1f22', m: 0, r: 0.5 },
  guard_yellow: { c: '#90560a', m: 0, r: 0.7, spec: 0, double: true },
  guard_mesh: { c: '#90560a', m: 0, r: 0.7, spec: 0, double: true, perf: true },
  guard_inner: { c: '#0f1113', m: 0, r: 0.7, double: true, perf: true },
  nameplate: { c: '#ffffff', m: 0.85, r: 0.38, plate: true },
};

// ---- geometry helpers ----------------------------------------------------------------------------------
const rot = (g, f) => { f(g); return g; };
/** Cylinder or cone along X from x0 (radius r0) to x1 (radius r1), axis at (y, z). */
const cylX = (x0, x1, r0, r1 = r0, { y = H, z = 0, seg = 40, open = false } = {}) =>
  rot(new THREE.CylinderGeometry(r1, r0, x1 - x0, seg, 1, open), (g) => { g.rotateZ(-Math.PI / 2); g.translate((x0 + x1) / 2, y, z); });
/** Cylinder along Y from y0 to y1, axis at (x, z). */
const cylY = (y0, y1, r0, r1 = r0, { x = 0, z = 0, seg = 32 } = {}) =>
  rot(new THREE.CylinderGeometry(r1, r0, y1 - y0, seg), (g) => g.translate(x, (y0 + y1) / 2, z));
/**
 * Surface of revolution from [axial, radius] points, with crisp edges: every profile segment keeps its own normal (a
 * chamfer or a flange face stays a flat band), a point marked `'s'` as a third entry is shaded smooth across its two segments.
 * Walk the outline with the material on the right (low axial, up, high axial, down) so the normals point out; the winding is
 * fixed from the normals anyway. axis 'x' (centre cy, cz), 'y' (cx, cz) or 'z' (cx, cy).
 */
function rev(pts, { axis = 'x', cx = 0, cy = H, cz = 0, seg = 48, flat = false } = {}) {
  const P = [], Nn = [];
  const sn = pts.slice(0, -1).map((p, i) => { const q = pts[i + 1], dx = q[0] - p[0], dr = q[1] - p[1], l = Math.hypot(dx, dr) || 1; return [-dr / l, dx / l, l]; });
  const norm = (i, k) => {
    if (pts[i][2] === 's' && sn[i - 1] && sn[i]) { const a = sn[i - 1], b = sn[i], x = a[0] + b[0], y = a[1] + b[1], l = Math.hypot(x, y) || 1; return [x / l, y / l]; }
    return sn[k];
  };
  const map = (ax, u, v) => (axis === 'x' ? [ax, cy + u, cz + v] : axis === 'y' ? [cx + u, ax, cz + v] : [cx + u, cy + v, ax]);
  const nmap = (na, nu, nv) => (axis === 'x' ? [na, nu, nv] : axis === 'y' ? [nu, na, nv] : [nu, nv, na]);
  for (let k = 0; k < sn.length; k++) {
    if (sn[k][2] < 1e-7) continue;
    const a = pts[k], b = pts[k + 1], na = norm(k, k), nb = norm(k + 1, k);
    for (let j = 0; j < seg; j++) {
      const t0 = (j / seg) * Math.PI * 2, t1 = ((j + 1) / seg) * Math.PI * 2;
      const c0 = Math.cos(t0), s0 = Math.sin(t0), c1 = Math.cos(t1), s1 = Math.sin(t1);
      const V = [[a, na, c0, s0], [b, nb, c0, s0], [a, na, c1, s1], [b, nb, c1, s1]].map(([p, n, c, s]) => ({ p: map(p[0], p[1] * c, p[1] * s), n: nmap(n[0], n[1] * c, n[1] * s) }));
      for (const tri of [[0, 1, 2], [2, 1, 3]]) {
        const [A, B, C] = tri.map((i) => V[i]);
        const e1 = [B.p[0] - A.p[0], B.p[1] - A.p[1], B.p[2] - A.p[2]], e2 = [C.p[0] - A.p[0], C.p[1] - A.p[1], C.p[2] - A.p[2]];
        const cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
        if (Math.hypot(...cr) < 1e-12) continue;
        const nn = [A.n[0] + B.n[0] + C.n[0], A.n[1] + B.n[1] + C.n[1], A.n[2] + B.n[2] + C.n[2]];
        const ord = cr[0] * nn[0] + cr[1] * nn[1] + cr[2] * nn[2] >= 0 ? [A, B, C] : [A, C, B];
        for (const v of ord) { P.push(...v.p); Nn.push(...v.n); }
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(Nn, 3));
  if (flat) g.computeVertexNormals();
  return g;
}
/** Chamfered disc along an axis: a solid disc, or a ring when `hole` > 0. */
const disc = (a0, a1, r, { ch = 0.003, hole = 0, ...o } = {}) => {
  ch = Math.min(ch, (r - hole) * 0.45, (a1 - a0) * 0.45);
  const pts = hole > 0
    ? [[a0, hole], [a0, r - ch], [a0 + ch, r], [a1 - ch, r], [a1, r - ch], [a1, hole], [a0, hole]]
    : [[a0, 0], [a0, r - ch], [a0 + ch, r], [a1 - ch, r], [a1, r - ch], [a1, 0]];
  return rev(pts, o);
};
/** Hex head / nut along an axis (flat normals). */
const hex = (a0, a1, r, o = {}) => rev([[Math.min(a0, a1), 0], [Math.min(a0, a1), r], [Math.max(a0, a1), r], [Math.max(a0, a1), 0]], { seg: 6, flat: true, ...o });

/**
 * Box with every edge chamfered by c (an octagon extruded with a 45-degree bevel): the highlight catches on all twelve edges.
 */
function cbox(x0, x1, y0, y1, z0, z1, c = 0.003) {
  const w = x1 - x0, h = y1 - y0, d = z1 - z0;
  c = Math.min(c, 0.45 * Math.min(w, h, d));
  if (c < 0.0003) { const g = new THREE.BoxGeometry(w, h, d); g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); return g; }
  const hw = w / 2, hh = h / 2;
  const s = new THREE.Shape([[-hw + c, -hh], [hw - c, -hh], [hw, -hh + c], [hw, hh - c], [hw - c, hh], [-hw + c, hh], [-hw, hh - c], [-hw, -hh + c]].map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(s, { depth: d - 2 * c, bevelEnabled: true, bevelThickness: c, bevelSize: c, bevelOffset: -c, bevelSegments: 1, steps: 1 });
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, z0 + c);
  return g;
}
/** Rotates a geometry about the shaft axis. */
const around = (g, a, y = H) => { g.translate(0, -y, 0); g.rotateX(a); g.translate(0, y, 0); return g; };
const ringOf = (n, make, a0 = 0) => Array.from({ length: n }, (_, i) => make(a0 + (i / n) * Math.PI * 2, i));
/** Position at radius rr and angle a around the shaft axis (a = 0 is up, pi/2 is +z). */
const polar = (rr, a) => [H + rr * Math.cos(a), rr * Math.sin(a)];
/** Hex bolt head (with a washer) along X on a circle of radius rr around the shaft axis, pointing toward `dir`. */
const boltX = (x, dir, rr, a, { r = 0.009, len = 0.014 } = {}) => {
  const [y, z] = polar(rr, a);
  return [hex(x + dir * 0.002, x + dir * len, r, { cy: y, cz: z }), disc(Math.min(x, x + dir * 0.002), Math.max(x, x + dir * 0.002), r * 1.45, { ch: 0.0006, seg: 14, cy: y, cz: z })];
};
/** Hex bolt on a vertical axis: head up from y0, washer below. */
const boltY = (x, y0, z, { r = 0.008, len = 0.012, dir = 1 } = {}) => [
  hex(y0 + dir * 0.002, y0 + dir * len, r, { axis: 'y', cx: x, cz: z }),
  disc(Math.min(y0, y0 + dir * 0.002), Math.max(y0, y0 + dir * 0.002), r * 1.5, { ch: 0.0005, axis: 'y', cx: x, cz: z, seg: 14 }),
];
const flatList = (l) => l.flat();

// ---- model assembly ------------------------------------------------------------------------------------
const doc = new Document();
doc.getRoot().getAsset().generator = 'machine-showcase build-pump-set.mjs';
doc.getRoot().getAsset().copyright = 'Original model, MIT licence (machine-showcase)';
const buffer = doc.createBuffer();
const scene = doc.createScene('pump-set');
const variantsExt = doc.createExtension(KHRMaterialsVariants);
const clearcoatExt = doc.createExtension(KHRMaterialsClearcoat);
const specularExt = doc.createExtension(KHRMaterialsSpecular);
const hexColor = (c) => ColorUtils.hexToFactor(parseInt(c.slice(1), 16), [0, 0, 0, 1]);
const maps = await surfaceMaps();
const tex = {
  bump: doc.createTexture('bump').setImage(maps.normal).setMimeType('image/png'),
  mr: doc.createTexture('roughness').setImage(maps.mr).setMimeType('image/png'),
  perf: doc.createTexture('perforation').setImage(await perforation()).setMimeType('image/png'),
  plate: doc.createTexture('nameplate').setImage(await nameplate()).setMimeType('image/png'),
};
const mats = {};
for (const [name, d] of Object.entries(MATS)) {
  const m = doc.createMaterial(name).setBaseColorFactor(hexColor(d.c)).setMetallicFactor(d.m).setRoughnessFactor(d.r).setDoubleSided(!!d.double);
  if (d.cc) m.setExtension('KHR_materials_clearcoat', clearcoatExt.createClearcoat().setClearcoatFactor(d.cc).setClearcoatRoughnessFactor(0.22));
  if (d.spec !== undefined) m.setExtension('KHR_materials_specular', specularExt.createSpecular().setSpecularFactor(d.spec));
  if (d.bump) { m.setNormalTexture(tex.bump).setNormalScale(d.bump).setMetallicRoughnessTexture(tex.mr); }
  if (d.perf) { m.setBaseColorTexture(tex.perf).setAlphaMode('MASK').setAlphaCutoff(0.35); }
  if (d.plate) m.setBaseColorTexture(tex.plate);
  mats[name] = m;
}
const PAINTS = [['paint_blue', 'paint_green', 'paint_grey'], ['paint_blue_cast', 'paint_green_cast', 'paint_grey_cast']];
const CAST_PARTS = new Set(['volute_casing', 'bearing_bracket']);
const BASE_PARTS = /^base_frame/;
const variants = Object.fromEntries(['finish-blue', 'finish-green', 'finish-grey'].map((n) => [n, variantsExt.createVariant(n)]));

const parts = []; // { name, pivot, items: [{ geo, mat }], node }
function part(name, pivot = [0, 0, 0]) { const p = { name, pivot, items: [] }; parts.push(p); return p; }
/** Adds geometry (one or a list) to a part in a material. `keepUv` keeps the geometry's own UVs (the guard, the nameplate). */
const add = (p, geo, mat, keepUv = false) => { p.items.push({ geo: Array.isArray(geo) ? mergeGeometries(geo.map((g) => clean(g, keepUv)), false) : clean(geo, keepUv), mat }); return p; };
/** Position + normal (+ uv when kept) only, non-indexed, so every piece merges (the optimize step welds it again). */
function clean(g, keepUv = false) {
  const o = g.index ? g.toNonIndexed() : g.clone();
  for (const k of Object.keys(o.attributes)) if (k !== 'position' && k !== 'normal' && !(keepUv && k === 'uv')) o.deleteAttribute(k);
  if (!o.attributes.normal) o.computeVertexNormals();
  return o;
}
/** Box-projected UVs (the dominant axis of each triangle), 0.2 m per texture repeat: the bump map tiles without a visible seam. */
function boxUv(g, tile = 0.2) {
  const p = g.attributes.position, uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i += 3) {
    const a = new THREE.Vector3().fromBufferAttribute(p, i), b = new THREE.Vector3().fromBufferAttribute(p, i + 1), c = new THREE.Vector3().fromBufferAttribute(p, i + 2);
    const n = b.clone().sub(a).cross(c.clone().sub(a));
    const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
    for (let k = 0; k < 3; k++) {
      const v = [a, b, c][k];
      const [u, w] = ax >= ay && ax >= az ? [v.z, v.y] : ay >= az ? [v.x, v.z] : [v.x, v.y];
      uv[(i + k) * 2] = u / tile; uv[(i + k) * 2 + 1] = w / tile;
    }
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

/** Indexed grid surface from f(u, v) -> [x, y, z]; v wraps around when `wrap` (so the normals stay smooth). */
function grid(nu, nv, f, { wrap = true, flip = false } = {}) {
  const pos = [], idx = [];
  const rv = wrap ? nv : nv + 1;
  for (let i = 0; i <= nu; i++) for (let j = 0; j < rv; j++) pos.push(...f(i / nu, j / nv));
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
    const j1 = wrap ? (j + 1) % nv : j + 1;
    const a = i * rv + j, b = i * rv + j1, c = (i + 1) * rv + j, d = (i + 1) * rv + j1;
    if (flip) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** A C-channel (steel section) along X: web on the outside, flanges toward the centre. sign = +1 for the +z rail, -1 for -z. */
function channel(x0, x1, zWeb, sign, y0, y1, { depth = 0.07, tw = 0.007, tf = 0.009 } = {}) {
  const h = y1 - y0;
  const s = new THREE.Shape([[0, 0], [depth, 0], [depth, tf], [tw, tf], [tw, h - tf], [depth, h - tf], [depth, h], [0, h]].map(([x, y]) => new THREE.Vector2(x, y)));
  const b = 0.003;
  const g = new THREE.ExtrudeGeometry(s, { depth: x1 - x0 - 2 * b, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 1 });
  g.rotateY(Math.PI / 2);                                   // shape x -> -z, extrusion -> +x
  g.translate(x0 + b, y0, Math.abs(zWeb));
  if (sign < 0) { g.scale(1, 1, -1); const p = g.attributes.position, n = g.attributes.normal; for (let i = 0; i < p.count; i += 3) for (const a of [p, n]) { const t = [a.getX(i + 1), a.getY(i + 1), a.getZ(i + 1)]; a.setXYZ(i + 1, a.getX(i + 2), a.getY(i + 2), a.getZ(i + 2)); a.setXYZ(i + 2, ...t); } }
  g.computeVertexNormals();
  return g;
}
/** A flat plate in plan (x, z) with round holes: extruded upward from y0 by t. */
function deck(x0, x1, z0, z1, y0, t, holes = [], hr = 0.02) {
  const s = new THREE.Shape([[x0, -z1], [x1, -z1], [x1, -z0], [x0, -z0]].map(([x, y]) => new THREE.Vector2(x, y)));
  for (const [hx, hz] of holes) { const p = new THREE.Path(); p.absarc(hx, -hz, hr, 0, Math.PI * 2, true); s.holes.push(p); }
  const b = 0.0014;
  const g = new THREE.ExtrudeGeometry(s, { depth: t - 2 * b, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 1, curveSegments: 14 });
  g.rotateX(-Math.PI / 2); g.translate(0, y0 + b, 0);
  return g;
}

// ---------------------------------------------------------------------------------------------------------
// pump end
// ---------------------------------------------------------------------------------------------------------
const volute = part('volute_casing');
{
  const nS = 64, nL = 16, nT = 28;
  const yTop = H + RIN + 2 * A1;
  // The spiral: from the tongue (a = VOL_A0, a small section that is buried in the side of the outlet tube) round the impeller to
  // a = 2 pi - VOL_TH, its section growing A0 -> A1S and its width BW0 -> BW. From there the same tube is lofted into the neck: the centre
  // line leaves the circle tangentially and turns up into the vertical centre-line neck (a cubic Hermite), the section changes smoothly
  // from the volute's ellipse to the neck's circle (radius RN at the casting band). One surface, one grid, so the normals stay smooth.
  const aT = Math.PI * 2 - VOL_TH, rcT = RIN + A1S;
  const P0 = [rcT * Math.cos(aT), rcT * Math.sin(aT)], T0 = [-Math.sin(aT), Math.cos(aT)];
  const P1 = [yTop - 0.034 - H, 0];
  const mg = VOL_MAG;
  const sm = (w) => w * w * (3 - 2 * w);
  const lerp = (p, q, w) => p + (q - p) * w;
  const loft = (w) => {                                      // centre line, tangent and section semi axes at w in 0..1
    const h00 = 2 * w ** 3 - 3 * w ** 2 + 1, h10 = w ** 3 - 2 * w ** 2 + w, h01 = -2 * w ** 3 + 3 * w ** 2, h11 = w ** 3 - w ** 2;
    const P = [0, 1].map((i) => h00 * P0[i] + h10 * mg * T0[i] + h01 * P1[i] + h11 * mg * [1, 0][i]);
    const d = [0, 1].map((i) => (6 * w * w - 6 * w) * P0[i] + (3 * w * w - 4 * w + 1) * mg * T0[i] + (-6 * w * w + 6 * w) * P1[i] + (3 * w * w - 2 * w) * mg * [1, 0][i]);
    const l = Math.hypot(...d);
    const T = [d[0] / l, d[1] / l], e = sm(w);
    return { P, N: [T[1], -T[0]], bx: lerp(BW, RN, e), bn: lerp(A1S, RN, e) };
  };
  const ring = (c, N, bx, bn, t) => [X_PUMP + bx * Math.cos(t), H + c[0] + bn * Math.sin(t) * N[0], c[1] + bn * Math.sin(t) * N[1]];
  const secS = (s, t) => {
    const A = lerp(A0, A1S, s), a = lerp(VOL_A0, aT, s), rc = RIN + A;
    return ring([rc * Math.cos(a), rc * Math.sin(a)], [Math.cos(a), Math.sin(a)], BW * (BW0 + (1 - BW0) * s), A, t);
  };
  const sec = (u, t) => (u <= nS ? secS(u / nS, t) : (() => { const q = loft((u - nS) / nL); return ring(q.P, q.N, q.bx, q.bn, t); })());
  add(volute, grid(nS + nL, nT, (u, v) => sec(Math.round(u * (nS + nL)), v * Math.PI * 2), { flip: true }), 'paint_blue');
  // cap of the tongue end, hidden inside the outlet tube (cutwater)
  {
    const a = VOL_A0, rc = RIN + A0;
    const pos = [X_PUMP, H + rc * Math.cos(a), rc * Math.sin(a)], idx = [];
    for (let j = 0; j < nT; j++) { pos.push(...secS(0, (j / nT) * Math.PI * 2)); idx.push(0, 1 + j, 1 + ((j + 1) % nT)); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    add(volute, g, 'paint_blue');
  }
  if (process.env.VOL_CHECK) {                                // how far the tongue's start ring lies outside the outlet tube (metres, <= 0 = buried)
    let worst = -1;
    for (let j = 0; j < nT; j++) {
      const p = secS(0, (j / nT) * Math.PI * 2); let best = 9;
      for (let k = 0; k <= 400; k++) { const q = loft(k / 400); const dy = p[1] - H - q.P[0], dz = p[2] - q.P[1], dx = p[0] - X_PUMP; const tn = [-q.N[1], q.N[0]];
        const along = dy * tn[0] + dz * tn[1], nn = dy * q.N[0] + dz * q.N[1]; if (Math.abs(along) > 0.01) continue; best = Math.min(best, Math.hypot(dx / q.bx, nn / q.bn) - 1); }
      worst = Math.max(worst, best);
    }
    console.log('tongue ring outside tube by (ellipse units, <0 buried):', worst.toFixed(3));
    for (const w of [0, 0.25, 0.5, 0.75, 1]) { const q = loft(w); console.log('loft', w, q.P.map((x) => x.toFixed(3)), q.bx.toFixed(3), q.bn.toFixed(3)); }
  }
  // front wall around the suction eye (faces +x) and the suction nozzle: a thick-walled tube with a real bore
  const xw = X_PUMP + BW + 0.002;
  add(volute, rev([[xw - 0.030, RIN + 0.068, 's'], [xw - 0.014, RIN + 0.044, 's'], [xw - 0.004, RIN + 0.02, 's'], [xw, 0.095, 's'], [xw, 0.046]], { seg: 64 }), 'paint_blue');   // cast cove where the spiral meets the wall
  add(volute, rev([[xw - 0.006, 0.044], [xw - 0.006, 0.066], [0.738, 0.058], [0.80, 0.056], [0.80, 0.044], [xw - 0.006, 0.044]], { seg: 44 }), 'paint_blue');
  add(volute, rev([[0.730, 0.055], [0.730, 0.064], [0.734, 0.068], [0.752, 0.068], [0.756, 0.064], [0.756, 0.054]], { seg: 44 }), 'paint_blue');      // casting band on the nozzle
  // discharge nozzle (vertical, DN50 class), its collar and the bore
  add(volute, rev([[yTop - 0.04, 0.034], [yTop - 0.04, 0.047], [0.598, 0.040], [0.598, 0.034], [yTop - 0.04, 0.034]], { axis: 'y', cx: X_PUMP, cy: 0, seg: 40 }), 'paint_blue');
  add(volute, rev([[yTop - 0.014, 0.047], [yTop - 0.014, 0.058], [yTop - 0.010, 0.062], [yTop + 0.010, 0.062], [yTop + 0.014, 0.058], [yTop + 0.014, 0.046]], { axis: 'y', cx: X_PUMP, seg: 40 }), 'paint_blue');
  // rim ring where the cover bolts on
  const xr = X_PUMP - BW - 0.004;
  add(volute, rev([[xr, RIN + 0.04], [xr, RIN + 0.066], [xr + 0.004, RIN + 0.07], [xr + 0.014, RIN + 0.07], [xr + 0.018, RIN + 0.066], [xr + 0.018, RIN + 0.04]], { seg: 64 }), 'paint_blue');
  // drain boss with a hex drain plug at the bottom
  const yb = H - RIN - 2 * A1 + 0.006;
  add(volute, rev([[yb - 0.022, 0.0], [yb - 0.022, 0.017], [yb, 0.02], [yb + 0.01, 0.0]], { axis: 'y', cx: X_PUMP, cy: 0, seg: 24 }), 'paint_blue');
  add(volute, hex(yb - 0.034, yb - 0.022, 0.011, { axis: 'y', cx: X_PUMP }), 'steel_zinc');
  // foot: a cast pedestal under the spiral, bolted to a machined pad on the baseplate extension (pad top y = 0.046)
  add(volute, [cbox(0.552, 0.648, 0.062, 0.1, -0.07, 0.07, 0.006), cbox(0.52, 0.68, 0.046, 0.062, -0.14, 0.14, 0.004)], 'paint_blue');
  add(volute, flatList(ringOf(4, (a, i) => boltY(0.545 + (i % 2) * 0.11, 0.062, (i < 2 ? -1 : 1) * 0.11, { r: 0.009, len: 0.014 }), Math.PI / 4)), 'fastener');
  // gauge tapping on the discharge nozzle
  add(volute, [rev([[0.04, 0.0], [0.04, 0.0125], [0.05, 0.0125], [0.05, 0.0]], { axis: 'z', cx: X_PUMP, cy: 0.525, seg: 16 })], 'paint_blue');
  add(volute, [hex(0.05, 0.059, 0.0095, { axis: 'z', cx: X_PUMP, cy: 0.525 }), disc(0.059, 0.062, 0.006, { axis: 'z', cx: X_PUMP, cy: 0.525, ch: 0.001, seg: 10 })], 'fastener');
}

const suctionFlange = part('suction_flange');
{
  const x0 = 0.80, t = 0.024;
  add(suctionFlange, disc(x0 - t - 0.003, x0 - t, 0.093, { ch: 0.0004, hole: 0.067, seg: 56 }), 'rubber');                       // gasket behind the flange
  add(suctionFlange, disc(x0 - t, x0, 0.100, { ch: 0.004, hole: 0.044, seg: 64 }), 'cast_iron');
  add(suctionFlange, disc(x0, x0 + 0.004, 0.083, { ch: 0.0008, hole: 0.044, seg: 64 }), 'steel_machined');            // machined raised face
  add(suctionFlange, rev([[x0 + 0.0041, 0.062], [x0 + 0.0041, 0.064], [x0 + 0.0046, 0.064], [x0 + 0.0046, 0.062]], { seg: 64 }), 'steel_zinc');   // gasket groove
  const studs = ringOf(8, (a) => { const [y, z] = polar(0.080, a); return cylX(x0 - t - 0.012, x0 + 0.014, 0.0065, 0.0065, { y, z, seg: 10 }); });
  add(suctionFlange, studs, 'fastener');
  add(suctionFlange, flatList(ringOf(8, (a) => boltX(x0 - t, -1, 0.080, a, { len: 0.012, r: 0.0095 }))).concat(flatList(ringOf(8, (a) => boltX(x0 + 0.004, 1, 0.080, a, { len: 0.012, r: 0.0095 })))), 'fastener');
}
const dischargeFlange = part('discharge_flange');
{
  const y1 = 0.62, t = 0.022;
  add(dischargeFlange, disc(y1 - t - 0.003, y1 - t, 0.075, { ch: 0.0004, hole: 0.05, axis: 'y', cx: X_PUMP, seg: 48 }), 'rubber');
  add(dischargeFlange, disc(y1 - t, y1, 0.082, { ch: 0.004, hole: 0.034, axis: 'y', cx: X_PUMP, seg: 56 }), 'cast_iron');
  add(dischargeFlange, disc(y1, y1 + 0.004, 0.066, { ch: 0.0008, hole: 0.034, axis: 'y', cx: X_PUMP, seg: 48 }), 'steel_machined');
  const ang = (a) => [X_PUMP + 0.063 * Math.cos(a), 0.063 * Math.sin(a)];
  add(dischargeFlange, ringOf(4, (a) => { const [x, z] = ang(a); return cylY(y1 - t - 0.012, y1 + 0.016, 0.0062, 0.0062, { x, z, seg: 10 }); }, Math.PI / 4), 'fastener');
  add(dischargeFlange, flatList(ringOf(4, (a) => { const [x, z] = ang(a); return boltY(x, y1 + 0.004, z, { r: 0.0085, len: 0.014 }); }, Math.PI / 4)).concat(flatList(ringOf(4, (a) => { const [x, z] = ang(a); return boltY(x, y1 - t, z, { r: 0.0085, len: 0.012, dir: -1 }); }, Math.PI / 4))), 'fastener');
}

const impeller = part('impeller', [X_PUMP - 0.012, H, 0]);
{
  const xb = X_PUMP - 0.056, xf = X_PUMP + 0.012, t = 0.006;
  add(impeller, rev([[xb, 0.030], [xb, 0.098], [xb + 0.002, 0.100], [xb + t, 0.100], [xb + t, 0.030], [xb, 0.030]], { seg: 56 }), 'bronze');                // back shroud
  add(impeller, rev([[xf, 0.062], [xf, 0.098], [xf + 0.002, 0.100], [xf + t, 0.100], [xf + t, 0.058], [xf + 0.036, 0.047], [xf + 0.036, 0.040], [xf + t - 0.004, 0.050], [xf, 0.062]], { seg: 56 }), 'bronze'); // front shroud with the eye
  add(impeller, rev([[xb - 0.018, 0], [xb - 0.018, 0.028], [xb - 0.015, 0.031], [xb + 0.04, 0.032], [xb + 0.04, 0]], { seg: 32 }), 'bronze');            // hub
  add(impeller, [hex(xb + 0.04, xb + 0.062, 0.019), disc(xb + 0.062, xb + 0.07, 0.014, { ch: 0.004 })], 'steel_machined');                           // impeller nut and cap
  // six backward-curved vanes between the shrouds
  const vane = () => {
    const pts = [];
    for (let k = 0; k <= 14; k++) { const r = 0.034 + (0.099 - 0.034) * (k / 14); pts.push([r, -2.15 * (r - 0.034) / 0.065 * 0.65 * 1.0]); }
    const left = [], right = [];
    const th = 0.0035;
    for (let k = 0; k < pts.length; k++) {
      const [r, phi] = pts[k];
      const [r2, phi2] = pts[Math.min(k + 1, pts.length - 1)], [r1, phi1] = pts[Math.max(k - 1, 0)];
      const p = [r * Math.cos(phi), r * Math.sin(phi)], q = [r2 * Math.cos(phi2) - r1 * Math.cos(phi1), r2 * Math.sin(phi2) - r1 * Math.sin(phi1)];
      const l = Math.hypot(q[0], q[1]) || 1, n = [-q[1] / l, q[0] / l];
      left.push([p[0] + n[0] * th, p[1] + n[1] * th]); right.push([p[0] - n[0] * th, p[1] - n[1] * th]);
    }
    const shape = new THREE.Shape([...left, ...right.reverse()].map(([x, y]) => new THREE.Vector2(x, y)));
    const g = new THREE.ExtrudeGeometry(shape, { depth: xf - (xb + t), bevelEnabled: false, steps: 1 });
    g.rotateY(Math.PI / 2);                 // extrusion axis Z -> X
    g.translate(xb + t, H, 0);
    return g;
  };
  const base = vane();
  add(impeller, ringOf(6, (a) => around(base.clone(), a)), 'bronze');
}

const cover = part('casing_cover');
{
  const x1 = X_PUMP - BW - 0.004;
  const rr = RIN + 0.07 + 0.012;
  // a thin flange plate with a raised hub (stuffing box side), the machined seal seat and the bolt-hole ring face the casing
  add(cover, rev([[x1 - 0.030, 0.062], [x1 - 0.030, 0.086], [x1 - 0.014, 0.100, 's'], [x1 - 0.008, rr - 0.004], [x1 - 0.005, rr], [x1 + 0.007, rr], [x1 + 0.010, rr - 0.004], [x1 + 0.010, 0.100], [x1 - 0.030, 0.062]], { seg: 64 }), 'cast_iron');
  add(cover, rev([[x1 - 0.074, 0.050], [x1 - 0.074, 0.056], [x1 - 0.070, 0.060], [x1 - 0.034, 0.060], [x1 - 0.030, 0.056], [x1 - 0.030, 0.050], [x1 - 0.074, 0.050]], { seg: 36 }), 'cast_iron');   // seal housing
  add(cover, disc(x1 - 0.090, x1 - 0.074, 0.062, { ch: 0.003, hole: 0.034, seg: 40 }), 'steel_machined');                                      // gland plate
  add(cover, flatList([0.4, 0.4 + Math.PI].map((a) => boltX(x1 - 0.090, -1, 0.050, a, { r: 0.0075, len: 0.012 }))), 'fastener');             // gland nuts
  add(cover, flatList(ringOf(12, (a) => boltX(x1 - 0.008, -1, rr - 0.014, a, { r: 0.0105, len: 0.015 }))), 'fastener');                         // cover bolt circle
  add(cover, disc(x1 + 0.010, x1 + 0.013, 0.104, { ch: 0.0006, hole: 0.07, seg: 56 }), 'steel_machined');                                      // seal seat
  add(cover, ringOf(12, (a) => { const [y, z] = polar(rr - 0.014, a); return disc(x1 + 0.010, x1 + 0.0112, 0.0075, { cy: y, cz: z, ch: 0.0004, seg: 12 }); }), 'plastic_black');   // bolt holes
  add(cover, disc(x1 + 0.0098, x1 + 0.0104, rr - 0.001, { ch: 0.0002, hole: rr - 0.006, seg: 64 }), 'plastic_black');                          // joint line
}

// ---------------------------------------------------------------------------------------------------------
// power end: bearing bracket, shaft, coupling, guard
// ---------------------------------------------------------------------------------------------------------
const bracket = part('bearing_bracket');
{
  const xc = X_PUMP - BW - 0.004 - 0.072;      // where the seal housing ends (0.466)
  add(bracket, rev([[0.31, 0.074], [0.31, 0.080, 's'], [0.40, 0.092, 's'], [xc, 0.100], [xc, 0.074], [0.31, 0.074]], { seg: 44 }), 'paint_blue');   // lantern
  add(bracket, rev([[0.20, 0.0], [0.20, 0.078], [0.204, 0.082], [0.306, 0.082], [0.31, 0.078], [0.31, 0.0]], { seg: 40 }), 'paint_blue');              // bearing housing
  add(bracket, rev([[0.19, 0.0], [0.19, 0.080], [0.194, 0.084], [0.206, 0.084], [0.206, 0.0]], { seg: 40 }), 'cast_iron');                              // end cap
  add(bracket, flatList(ringOf(4, (a) => boltX(0.19, -1, 0.07, a + Math.PI / 4, { r: 0.0065, len: 0.008 }))), 'fastener');
  add(bracket, flatList(ringOf(6, (a) => boltX(xc, 1, 0.088, a, { r: 0.0085, len: 0.012 }), 0.2)), 'fastener');                                      // lantern flange bolts
  // grease nipple on a pad, and an oil level sight glass
  add(bracket, cbox(0.20, 0.275, H + 0.078, H + 0.092, -0.022, 0.022, 0.003), 'cast_iron');
  add(bracket, [hex(H + 0.092, H + 0.100, 0.0055, { axis: 'y', cx: 0.255 }), rev([[H + 0.100, 0.0], [H + 0.100, 0.0035], [H + 0.108, 0.0035], [H + 0.108, 0.0]], { axis: 'y', cx: 0.255, seg: 10 })], 'steel_machined');
  add(bracket, [disc(0.079, 0.085, 0.0185, { axis: 'z', cx: 0.26, cy: H - 0.012, ch: 0.002, seg: 24, hole: 0.0125 })], 'steel_machined');
  add(bracket, [disc(0.080, 0.086, 0.0125, { axis: 'z', cx: 0.26, cy: H - 0.012, ch: 0.002, seg: 24 })], 'plastic_black');          // oil sight glass
  add(bracket, [rev([[H + 0.092, 0.0], [H + 0.092, 0.011], [H + 0.104, 0.011], [H + 0.104, 0.0]], { axis: 'y', cx: 0.215, seg: 14 }), disc(H + 0.104, H + 0.112, 0.0085, { axis: 'y', cx: 0.215, ch: 0.003, seg: 14 })], 'plastic_black');   // breather
  // support foot under the bracket, bolted to the baseplate
  add(bracket, [cbox(0.30, 0.44, RAIL_TOP, H - 0.05, -0.07, 0.07, 0.005), cbox(0.285, 0.455, RAIL_TOP, RAIL_TOP + 0.014, -0.10, 0.10, 0.004)], 'paint_blue');
  add(bracket, flatList([[0.30, -0.085], [0.44, -0.085], [0.30, 0.085], [0.44, 0.085]].map(([x, z]) => boltY(x < 0.4 ? 0.298 : 0.442, RAIL_TOP + 0.014, z, { r: 0.0085, len: 0.012 }))), 'fastener');
  // ribs from the foot to the lantern
  add(bracket, [cbox(0.34, 0.40, H - 0.08, H - 0.02, -0.075, -0.063, 0.003), cbox(0.34, 0.40, H - 0.08, H - 0.02, 0.063, 0.075, 0.003)], 'paint_blue');
}

const shaft = part('shaft', [0.36, H, 0]);
{
  add(shaft, rev([[0.105, 0], [0.105, 0.017], [0.108, 0.020], [0.20, 0.020], [0.20, 0.026], [0.50, 0.026], [0.50, 0.030], [0.555, 0.030], [0.555, 0.022], [0.57, 0.022], [0.57, 0]], { seg: 32 }), 'steel_machined');
  add(shaft, cbox(0.115, 0.175, H + 0.0185, H + 0.0235, -0.0035, 0.0035, 0.0008), 'steel_machined');     // key
  add(shaft, rev([[0.50, 0.0305], [0.50, 0.0345], [0.535, 0.0345], [0.535, 0.0305]], { seg: 32 }), 'bronze');   // shaft sleeve at the seal
}

const coupling = part('coupling', [0.0075, H, 0]);                  // motor-side hub
{
  add(coupling, rev([[-0.03, 0], [-0.03, 0.044], [-0.026, 0.048], [0.041, 0.048], [0.045, 0.044], [0.045, 0]], { seg: 44 }), 'steel_machined');
  add(coupling, ringOf(3, (a) => around(cbox(0.030, 0.045, H + 0.044, H + 0.056, -0.011, 0.011, 0.002), a)), 'steel_machined');    // claws
  add(coupling, [hex(H + 0.044, H + 0.054, 0.0058, { axis: 'y', cx: -0.008 }), hex(0.044, 0.054, 0.0058, { axis: 'z', cx: -0.008, cy: H })], 'fastener');
}
const spider = part('coupling_spider', [0.0575, H, 0]);            // black elastomer element
{
  add(spider, rev([[0.045, 0.0], [0.045, 0.036], [0.049, 0.040], [0.066, 0.040], [0.07, 0.036], [0.07, 0.0]], { seg: 40 }), 'rubber');
  add(spider, ringOf(6, (a) => around(cbox(0.046, 0.069, H + 0.036, H + 0.058, -0.0085, 0.0085, 0.002), a, H)), 'rubber');
}
const couplingP = part('coupling_hub_pump', [0.1075, H, 0]);       // pump-side hub
{
  add(couplingP, rev([[0.07, 0], [0.07, 0.044], [0.074, 0.048], [0.141, 0.048], [0.145, 0.044], [0.145, 0]], { seg: 44 }), 'steel_machined');
  add(couplingP, ringOf(3, (a) => around(cbox(0.07, 0.085, H + 0.044, H + 0.056, -0.011, 0.011, 0.002), a, H), Math.PI / 3), 'steel_machined');
  add(couplingP, [hex(H + 0.044, H + 0.054, 0.0058, { axis: 'y', cx: 0.108 }), hex(0.044, 0.054, 0.0058, { axis: 'z', cx: 0.108, cy: H })], 'fastener');
}

const guard = part('coupling_guard');
{
  // punched sheet hood: a half tube (perforated, alpha-tested) over a dark inner skin so the holes read as depth, two legs,
  // folded solid frames on every edge, angle feet bolted down
  const x0 = -0.038, x1 = 0.19, R = 0.1, yb = RAIL_TOP + 0.012, p = 0.011;
  const legs = H - yb, arc = Math.PI * R, total = 2 * legs + arc;
  const at = (s, off = 0) => {
    if (s <= legs) return { y: yb + s, z: -(R + off), ny: 0, nz: -1 };
    if (s >= legs + arc) return { y: H - (s - legs - arc), z: R + off, ny: 0, nz: 1 };
    const a = (s - legs) / R, ang = Math.PI - a;
    return { y: H + (R + off) * Math.sin(ang), z: (R + off) * Math.cos(ang), ny: Math.sin(ang), nz: Math.cos(ang) };
  };
  const strip = (xa, xb, off, withUv) => {
    const ss = [0, ...Array.from({ length: 25 }, (_, k) => legs + (k / 24) * arc), total], n = ss.length - 1, pos = [], nor = [], uv = [], idx = [];
    for (let i = 0; i <= n; i++) {
      const s = ss[i], q = at(s, off);
      for (const x of [xa, xb]) { pos.push(x, q.y, q.z); nor.push(0, q.ny, q.nz); uv.push(s / p, x / (p * Math.sqrt(3))); }
    }
    for (let i = 0; i < n; i++) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    if (withUv) g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    return g;
  };
  const fw = 0.014;                                                    // folded frame width
  add(guard, strip(x0 + fw, x1 - fw, 0, true), 'guard_mesh', true);
  add(guard, strip(x0 + fw, x1 - fw, -0.004, true), 'guard_inner', true);
  // folded frames: arch bands at both ends and the middle, each with a thin inward return; a rail along the foot of each leg
  add(guard, [[x0, x0 + fw], [(x0 + x1) / 2 - 0.007, (x0 + x1) / 2 + 0.007], [x1 - fw, x1]].map(([a, b]) => strip(a, b, 0.0014, false)), 'guard_yellow');
  for (const s of [-1, 1]) {
    const za = s * R;
    add(guard, cbox(x0, x1, yb, yb + fw, Math.min(za - 0.0025, za + 0.0025), Math.max(za - 0.0025, za + 0.0025) + 0.0, 0.0012), 'guard_yellow');
    add(guard, cbox(x0, x1, RAIL_TOP, RAIL_TOP + 0.012, s > 0 ? R - 0.004 : -R - 0.034, s > 0 ? R + 0.034 : -R + 0.004, 0.003), 'guard_yellow');
  }
  add(guard, cbox(x0, x1, H + R, H + R + 0.004, -0.007, 0.007, 0.0015), 'guard_yellow');
  add(guard, flatList([[x0 + 0.03, -1], [(x0 + x1) / 2, -1], [x1 - 0.03, -1], [x0 + 0.03, 1], [(x0 + x1) / 2, 1], [x1 - 0.03, 1]].map(([x, s]) => boltY(x, RAIL_TOP + 0.012, s * (R + 0.02), { r: 0.0065, len: 0.008 }))), 'fastener');
}

// ---------------------------------------------------------------------------------------------------------
// drive end variants: motor frame, fan cover, terminal box
// ---------------------------------------------------------------------------------------------------------
for (const [id, m] of Object.entries(MOTORS)) {
  const { R, L, fan } = m;
  const x1 = MOTOR_DE - L;                         // non-drive end of the stator frame
  const motor = part(`motor__${id}`);
  const ch = 0.004;
  add(motor, rev([[x1, 0], [x1, R - ch], [x1 + ch, R], [MOTOR_DE - ch, R], [MOTOR_DE, R - ch], [MOTOR_DE, 0]], { seg: 64 }), 'paint_blue');
  // cooling fins (none where the nameplate sits)
  add(motor, ringOf(28, (a) => around(cbox(x1 + 0.02, MOTOR_DE - 0.02, H + R - 0.004, H + R + 0.014, -0.0055, 0.0055, 0.0018), a)).filter((_, i) => Math.abs(((i / 28) * Math.PI * 2) - Math.PI / 2) > 0.33), 'paint_blue');
  // end bands where the fins stop
  add(motor, [x1 + 0.006, MOTOR_DE - 0.026].map((x) => rev([[x, R - 0.002], [x, R + 0.006], [x + 0.014, R + 0.006], [x + 0.014, R - 0.002]], { seg: 64 })), 'paint_blue');
  // drive-end shield with the bearing boss and the shaft stub
  add(motor, rev([[MOTOR_DE, 0], [MOTOR_DE, R * 0.97], [MOTOR_DE + 0.022, R * 0.94, 's'], [MOTOR_DE + 0.045, R * 0.9], [MOTOR_DE + 0.045, 0]], { seg: 64 }), 'paint_blue');
  add(motor, rev([[MOTOR_DE + 0.045, 0], [MOTOR_DE + 0.045, 0.058], [MOTOR_DE + 0.049, 0.059], [MOTOR_DE + 0.058, 0.054], [MOTOR_DE + 0.06, 0.05], [MOTOR_DE + 0.06, 0]], { seg: 40 }), 'cast_iron');
  add(motor, rev([[MOTOR_DE + 0.06, 0], [MOTOR_DE + 0.06, 0.019], [0.027, 0.019], [0.03, 0.016], [0.03, 0]], { seg: 28 }), 'steel_machined');
  add(motor, flatList(ringOf(6, (a) => boltX(MOTOR_DE + 0.045, 1, R * 0.72, a, { r: 0.0085, len: 0.012 }), 0.3)), 'fastener');
  // non-drive end shield
  add(motor, rev([[x1 - 0.03, 0], [x1 - 0.03, R * 0.9], [x1 - 0.012, R * 0.94, 's'], [x1, R * 0.97], [x1, 0]], { seg: 64 }), 'paint_blue');
  // feet: a web and a flange each side, on shim pads, bolted down
  for (const s of [-1, 1]) {
    add(motor, cbox(x1 + 0.04, MOTOR_DE - 0.02, RAIL_TOP + 0.034, H - R * 0.45, s * (R * 0.86) - 0.03, s * (R * 0.86) + 0.03, 0.004), 'paint_blue');
    const zo = s * (R + 0.045), zi = s * (R * 0.86 - 0.03);
    add(motor, cbox(x1 + 0.02, MOTOR_DE, RAIL_TOP + 0.014, RAIL_TOP + 0.034, Math.min(zo, zi), Math.max(zo, zi), 0.004), 'paint_blue');
    add(motor, cbox(x1 + 0.02, MOTOR_DE, RAIL_TOP, RAIL_TOP + 0.014, Math.min(zo, zi) - 0.012, Math.max(zo, zi) + 0.004, 0.003), 'steel_machined');
    add(motor, flatList([x1 + 0.06, MOTOR_DE - 0.04].map((x) => boltY(x, RAIL_TOP + 0.034, s * (R + 0.028), { r: 0.0095, len: 0.012 }))), 'fastener');
  }
  // lifting eye on a boss
  add(motor, [cbox(x1 + 0.065, x1 + 0.1, H + R + 0.004, H + R + 0.02, -0.018, 0.018, 0.004)], 'paint_blue');
  add(motor, rot(new THREE.TorusGeometry(0.02, 0.0055, 8, 22), (g) => { g.translate(x1 + 0.0825, H + R + 0.04, 0); }), 'steel_zinc');
  add(motor, disc(H + R + 0.02, H + R + 0.032, 0.0095, { axis: 'y', cx: x1 + 0.0825, ch: 0.002 }), 'steel_zinc');
  // nameplate on a pad at the +z side (facing the default camera)
  const xn = x1 + L * 0.5, zr = Math.sqrt(R * R - 0.036 * 0.036);
  add(motor, cbox(xn - 0.056, xn + 0.056, H - 0.038, H + 0.038, zr - 0.006, R + 0.002, 0.002), 'paint_blue');
  add(motor, cbox(xn - 0.05, xn + 0.05, H - 0.032, H + 0.032, R + 0.001, R + 0.0045, 0.0008), 'steel_zinc');
  add(motor, rot(new THREE.PlaneGeometry(0.1 - 0.008, 0.064 - 0.008), (g) => g.translate(xn, H, R + 0.0046)), 'nameplate', true);
  const fc = part(`fan_cover__${id}`);
  {
    const xe = x1 - 0.03;
    add(fc, rev([[xe - fan, 0], [xe - fan, R * 0.5, 's'], [xe - fan * 0.9, R * 0.82, 's'], [xe - fan * 0.55, R * 0.92, 's'], [xe, R * 0.88]], { seg: 64 }), 'paint_blue');
    // vent slots: dark inset plates around the cowl, and raised stiffener ribs on the end face
    add(fc, ringOf(24, (a) => around(cbox(xe - fan * 0.6, xe - fan * 0.25, H + R * 0.895, H + R * 0.925, -0.0075, 0.0075, 0.0018), a)), 'plastic_black');
    add(fc, ringOf(8, (a) => around(cbox(xe - fan - 0.006, xe - fan, H + 0.02, H + R * 0.46, -0.006, 0.006, 0.002), a)), 'paint_blue');
    add(fc, [disc(xe - fan - 0.016, xe - fan, 0.032, { ch: 0.003 })], 'cast_iron');
  }
  const tb = part(`terminal_box__${id}`);
  {
    const xc = x1 + L * 0.58, yb = H + R - 0.01;
    add(tb, cbox(xc - 0.09, xc + 0.09, yb, yb + 0.018, -0.07, 0.07, 0.004), 'paint_blue');                              // adapter plate
    add(tb, cbox(xc - 0.08, xc + 0.08, yb + 0.018, yb + 0.108, -0.06, 0.06, 0.007), 'paint_blue');                      // box
    add(tb, cbox(xc - 0.074, xc + 0.074, yb + 0.108, yb + 0.114, -0.054, 0.054, 0.002), 'rubber');                       // gasket
    add(tb, cbox(xc - 0.078, xc + 0.078, yb + 0.114, yb + 0.126, -0.058, 0.058, 0.004), 'paint_blue');                   // lid
    // two cable entries on the +z side: a gland with a cable, and a blind plug
    const y = yb + 0.062, z0 = 0.06, ax = (x) => ({ axis: 'z', cx: x, cy: y });
    const gland = (x) => [hex(z0, z0 + 0.008, 0.0175, ax(x)), rev([[z0 + 0.008, 0], [z0 + 0.008, 0.0135], [z0 + 0.028, 0.0135], [z0 + 0.028, 0]], { ...ax(x), seg: 20 }), hex(z0 + 0.028, z0 + 0.04, 0.0155, ax(x))];
    const plug = (x) => [hex(z0, z0 + 0.008, 0.0175, ax(x)), hex(z0 + 0.008, z0 + 0.02, 0.0135, ax(x))];
    add(tb, [...gland(xc - 0.035), ...plug(xc + 0.035)], 'steel_zinc');
    add(tb, [rev([[z0 + 0.04, 0], [z0 + 0.04, 0.0075], [z0 + 0.075, 0.0075], [z0 + 0.075, 0]], { ...ax(xc - 0.035), seg: 12 })], 'rubber');
    add(tb, flatList(ringOf(4, (a, i) => boltY(xc + (i % 2 ? 1 : -1) * 0.062, yb + 0.126, (i < 2 ? 1 : -1) * 0.04, { r: 0.0065, len: 0.007 }))), 'fastener');
  }
}

// ---------------------------------------------------------------------------------------------------------
// baseplate variants: a fabricated channel-steel frame with decks, grout holes, anchor lugs and rubber feet
// ---------------------------------------------------------------------------------------------------------
function baseFrame(p, { tray }) {
  const y0 = tray ? 0.024 : FOOT;
  const zw = 0.19;                                   // outer face of the channel webs
  const C = 0.004;                                   // edge chamfer of the base
  for (const s of [-1, 1]) {
    add(p, channel(BASE_X0, BASE_X1, s * zw, s, y0, RAIL_TOP), 'paint_blue');
    add(p, cbox(BASE_X0, BASE_X1, y0, y0 + 0.008, s > 0 ? zw : -zw - 0.022, s > 0 ? zw + 0.022 : -zw, 0.003), 'paint_blue');       // continuous skirt lip along the foot
  }
  add(p, [cbox(BASE_X0, BASE_X0 + 0.008, y0, RAIL_TOP - 0.001, -zw, zw, 0.002), cbox(BASE_X1 - 0.008, BASE_X1, y0, RAIL_TOP - 0.001, -zw, zw, 0.002)], 'paint_blue');   // end plates
  // pump pad extension: a fabricated plate box under the casing foot with a machined pad on top
  add(p, cbox(BASE_X1 - 0.004, BASE_END, y0, 0.04, -zw - 0.022, zw + 0.022, C), 'paint_blue');
  add(p, cbox(0.54, 0.66, 0.04, 0.046, -0.11, 0.11, 0.0015), 'steel_machined');
  // decks under the motor and under the pump bracket, with grout holes; two ties across the open middle
  const holes1 = [[-0.822, -0.07], [-0.822, 0.07]], holes2 = [[0.478, -0.075], [0.478, 0.075]];
  add(p, [deck(BASE_X0 + 0.008, -0.02, -0.127, 0.127, RAIL_TOP - 0.013, 0.012, holes1), deck(0.27, BASE_X1 - 0.008, -0.127, 0.127, RAIL_TOP - 0.013, 0.012, holes2)], 'paint_blue');
  for (const x of [0.06, 0.17]) add(p, cbox(x - 0.025, x + 0.025, RAIL_TOP - 0.05, RAIL_TOP - 0.004, -0.125, 0.125, 0.003), 'paint_blue');
  for (const [hx, hz] of [...holes1, ...holes2]) {
    add(p, rev([[RAIL_TOP - 0.001, 0.0185], [RAIL_TOP - 0.001, 0.0235], [RAIL_TOP + 0.002, 0.0235], [RAIL_TOP + 0.002, 0.0185], [RAIL_TOP - 0.001, 0.0185]], { axis: 'y', cx: hx, cz: hz, seg: 20 }), 'steel_machined');   // hole collar
    add(p, disc(RAIL_TOP - 0.026, RAIL_TOP - 0.024, 0.0185, { axis: 'y', cx: hx, cz: hz, ch: 0.0005, seg: 20 }), 'plastic_black');
  }
  // anchor lugs: a chamfered plate on the skirt with a weld gusset, a short bolt, a thick washer and a nut
  for (const x of [-0.80, -0.16, 0.30, 0.68]) for (const s of [-1, 1]) {
    const za = s * 0.235, yl = y0 + 0.014;
    add(p, cbox(x - 0.04, x + 0.04, y0, yl, Math.min(s * 0.19, s * 0.262), Math.max(s * 0.19, s * 0.262), 0.003), 'paint_blue');
    add(p, cbox(x - 0.004, x + 0.004, yl, yl + 0.035, Math.min(s * 0.19, s * 0.235), Math.max(s * 0.19, s * 0.235), 0.0015), 'paint_blue');   // gusset
    add(p, [cylY(yl, yl + 0.032, 0.0075, 0.0075, { x, z: za, seg: 12 }), disc(yl, yl + 0.006, 0.0215, { axis: 'y', cx: x, cz: za, ch: 0.001, seg: 18 }), hex(yl + 0.006, yl + 0.019, 0.0125, { axis: 'y', cx: x, cz: za })], 'fastener');
  }
  if (!tray) {
    // black rubber feet under the channels and the pump pad
    const feet = [];
    for (const x of [-0.78, -0.2, 0.2, 0.46]) for (const s of [-1, 1]) feet.push(disc(0.0, FOOT, 0.03, { axis: 'y', cx: x, cz: s * 0.155, ch: 0.004, seg: 18 }));
    for (const s of [-1, 1]) feet.push(disc(0.0, FOOT, 0.03, { axis: 'y', cx: 0.64, cz: s * 0.15, ch: 0.004, seg: 18 }));
    add(p, feet, 'rubber');
  }
}
{
  const plate = part('base_frame__b1');
  baseFrame(plate, { tray: false });

  const skid = part('base_frame__b2');
  // the skid: a drip tray under the frame with a drain, lifting lugs (plates with a hole and a weld plate) and rubber feet under the tray
  const tx0 = BASE_X0 - 0.04, tx1 = BASE_END + 0.04;
  add(skid, cbox(tx0, tx1, FOOT, 0.024, -0.27, 0.27, 0.004), 'paint_blue');
  add(skid, [cbox(tx0, tx1, 0.024, 0.075, -0.27, -0.256, 0.003), cbox(tx0, tx1, 0.024, 0.075, 0.256, 0.27, 0.003), cbox(tx0, tx0 + 0.014, 0.024, 0.075, -0.27, 0.27, 0.003), cbox(tx1 - 0.014, tx1, 0.024, 0.075, -0.27, 0.27, 0.003)], 'paint_blue');
  baseFrame(skid, { tray: true });
  add(skid, [rev([[tx1, 0.0], [tx1, 0.02], [tx1 + 0.03, 0.02], [tx1 + 0.03, 0.0]], { axis: 'x', cy: 0.04, cz: 0.0, seg: 18 }), hex(tx1 + 0.03, tx1 + 0.046, 0.0185, { cy: 0.04 })], 'cast_iron'); // drain
  for (const x of [tx0 + 0.12, tx1 - 0.12]) for (const sz of [-1, 1]) {
    const sh = new THREE.Shape([[-0.032, -0.03], [0.032, -0.03], [0.032, 0.03], [-0.032, 0.03]].map(([a, b]) => new THREE.Vector2(a, b)));
    sh.holes.push(new THREE.Path().absarc(0, 0.004, 0.013, 0, Math.PI * 2, true));
    const g = new THREE.ExtrudeGeometry(sh, { depth: 0.008, bevelEnabled: true, bevelThickness: 0.002, bevelSize: 0.002, bevelOffset: -0.002, bevelSegments: 1, curveSegments: 14 });
    g.translate(x, 0.105, sz > 0 ? 0.27 : -0.27 - 0.012);
    add(skid, [g, cbox(x - 0.015, x + 0.015, 0.06, 0.12, sz > 0 ? 0.256 : -0.27, sz > 0 ? 0.272 : -0.256, 0.002)], 'paint_blue');   // lug plate and the weld plate behind it
  }
  const feet = [];
  for (const x of [tx0 + 0.07, tx1 - 0.07]) for (const z of [-0.2, 0.2]) feet.push(disc(0.0, FOOT, 0.032, { axis: 'y', cx: x, cz: z, ch: 0.004, seg: 18 }));
  add(skid, feet, 'rubber');
}

// ---------------------------------------------------------------------------------------------------------
// write the document
// ---------------------------------------------------------------------------------------------------------
const f32 = (a) => new Float32Array(a);
const triCount = { all: 0 };
for (const p of parts) {
  const node = doc.createNode(p.name).setTranslation(p.pivot);
  const mesh = doc.createMesh(p.name);
  const byMat = new Map();
  for (const it of p.items) {
    const mn = it.mat === 'paint_blue' ? (BASE_PARTS.test(p.name) ? 'paint_base' : CAST_PARTS.has(p.name) ? 'paint_blue_cast' : 'paint_blue') : it.mat;
    const l = byMat.get(mn) ?? []; l.push(it.geo); byMat.set(mn, l);
  }
  for (const [matName, geos] of byMat) {
    const g = geos.length > 1 ? mergeGeometries(geos, false) : geos[0];
    if (!g) throw new Error(`cannot merge ${p.name}/${matName}`);
    g.translate(-p.pivot[0], -p.pivot[1], -p.pivot[2]);
    if (MATS[matName].uv) boxUv(g);
    const prim = doc.createPrimitive()
      .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(f32(g.attributes.position.array)).setBuffer(buffer))
      .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(f32(g.attributes.normal.array)).setBuffer(buffer))
      .setMaterial(mats[matName]);
    if (g.attributes.uv) prim.setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(f32(g.attributes.uv.array)).setBuffer(buffer));
    triCount.all += g.attributes.position.count / 3;
    const set = PAINTS.find((l) => l[0] === matName);
    if (set) {
      const list = variantsExt.createMappingList();
      set.forEach((pm, i) => list.addMapping(variantsExt.createMapping().setMaterial(mats[pm]).addVariant(variants[['finish-blue', 'finish-green', 'finish-grey'][i]])));
      prim.setExtension('KHR_materials_variants', list);
    }
    mesh.addPrimitive(prim);
  }
  node.setMesh(mesh);
  scene.addChild(node);
  p.node = node;
}
// the variants extension only lists materials that exist in the file: make sure the green and grey ones are kept
doc.getRoot().listMaterials().forEach((m) => m.setExtras({}));
mkdirSync(dirname(resolve(out)), { recursive: true });
await new NodeIO().registerExtensions(ALL_EXTENSIONS).write(resolve(out), doc);
console.log(`raw model written: ${resolve(out)}  (${parts.length} nodes, ${Math.round(triCount.all)} triangles before welding)`);
console.log(parts.map((p) => p.name).join(', '));
