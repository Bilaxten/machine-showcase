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
// (cbox / revolve profiles keep crisp normals so highlights catch). Every piece is a closed solid with its real wall thickness, so a
// section shows castings as walls (the viewer counts surfaces through the cut plane: src/look/section.ts). Two small generated textures (an alpha-tested perforation for the coupling guard, a generic nameplate), no image files on disk.
import { ColorUtils, Document, NodeIO } from '@gltf-transform/core';
import { KHRMaterialsVariants, KHRMaterialsClearcoat, KHRMaterialsSpecular, ALL_EXTENSIONS } from '@gltf-transform/extensions';
import * as THREE from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import sharp from 'sharp';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const out = process.argv[2];
if (!out) { console.error('usage: node scripts/model/build-pump-set.mjs <raw-out.glb>'); process.exit(2); }

// ---- dimensions (metres) -------------------------------------------------------------------------------
export const H = 0.30;                 // shaft centre height above the floor
const RAIL_TOP = 0.14;                 // top of the baseplate rails / motor pads
const X_PUMP = 0.60;                   // impeller / volute centre
const RIN = 0.108;                     // volute inner radius (impeller 0.100 + gap)
const A0 = 0.034, A1 = 0.075;          // volute section semi-axis (radial) at the tongue and at the discharge
const BW = 0.046, BW0 = 0.8, A1S = 0.072, RN = 0.046;
const VOL_A0 = -0.5, VOL_TH = 1.15, VOL_MAG = 0.22;   // spiral start angle (rad from the top, buried in the outlet tube), where the outlet loft begins (rad before the top) and its Hermite tangent length
const BASE_X0 = -0.86, BASE_X1 = 0.50; // baseplate frame length
const BASE_END = 0.72;                 // end of the pump pad extension under the casing foot
// motor frames: 4-pole IEC frames 132S / 132M / 160M (h = the frame's shaft height; the 132 frames stand on packing blocks, the 160 on the deck)
export const MOTORS = {
  m1: { kw: 5.5, R: 0.114, L: 0.36, fan: 0.105, h: 0.132 },
  m2: { kw: 7.5, R: 0.114, L: 0.43, fan: 0.105, h: 0.132 },
  m3: { kw: 11, R: 0.142, L: 0.53, fan: 0.13, h: 0.160 },
};
const MOTOR_DE = -0.085;               // drive-end face of the motor body

// ---- generated textures --------------------------------------------------------------------------------
const rng = (seed) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const png = (buf, w, h, ch) => sharp(buf, { raw: { width: w, height: h, channels: ch } }).png({ compressionLevel: 9 }).toBuffer();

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

/** A generic rating plate: brushed metal, a dark header, field names with blank values, four rivets. No maker, no figures. */
async function nameplate(W = 384, Hh = 240) {
  const r = rng(5), rows = [['TYPE', ''], ['No.', 'YEAR'], ['kW', 'min-1'], ['V', 'Hz'], ['IP', 'kg']];
  const cell = (x, y, w, t) => `<text x="${x}" y="${y + 21}" font-size="17">${t}</text><rect x="${x + 58}" y="${y}" width="${w - 58}" height="28" fill="none" stroke="#2a2f36" stroke-width="1.6"/>` + (t ? Array.from({ length: 3 }, (_, k) => `<rect x="${x + 66 + k * 24}" y="${y + 9}" width="${10 + Math.floor(r() * 11)}" height="10" fill="#3a4048"/>`).slice(0, w > 200 ? 3 : 2).join('') : '');
  const lines = Array.from({ length: Hh }, (_, y) => `<rect y="${y}" width="${W}" height="1" fill="#fff" opacity="${(r() * 0.16).toFixed(3)}"/>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${Hh}" font-family="Arial, Helvetica, sans-serif" font-weight="700" fill="#1c2026"><rect width="${W}" height="${Hh}" fill="#c9ccce"/>${lines}
    <rect x="7" y="7" width="${W - 14}" height="${Hh - 14}" rx="9" fill="none" stroke="#2a2f36" stroke-width="3"/><rect x="30" y="16" width="${W - 60}" height="26" fill="#17375e"/>
    ${rows.map(([a, b], i) => (b ? cell(30, 52 + i * 35, 158, a) + cell(200, 52 + i * 35, 154, b) : cell(30, 52 + i * 35, 324, a))).join('')}
    ${[[17, 17], [W - 17, 17], [17, Hh - 17], [W - 17, Hh - 17]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="6.5" fill="#8d9194" stroke="#33383f" stroke-width="1.6"/>`).join('')}</svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

// ---- materials -----------------------------------------------------------------------------------------
// cc = clear coat. The fine grain of paint and castings is added by the viewer (src/look/pump.ts), so the file carries no UVs for it.
const MATS = {
  // paint: the motor is satin, the cast parts (volute, bracket) a little duller; the finish option recolours both (names share the prefix)
  paint_blue: { c: '#13487f', m: 0, r: 0.4, cc: 0.2 },
  paint_blue_cast: { c: '#13487f', m: 0, r: 0.52, cc: 0.1 },
  paint_green: { c: '#1c6b4b', m: 0, r: 0.4, cc: 0.2 },
  paint_green_cast: { c: '#1c6b4b', m: 0, r: 0.52, cc: 0.1 },
  paint_grey: { c: '#78828a', m: 0.05, r: 0.42, cc: 0.2 },
  paint_grey_cast: { c: '#78828a', m: 0.05, r: 0.5, cc: 0.1 },
  paint_base: { c: '#474d53', m: 0, r: 0.5, cc: 0.1 },          // baseplate: fixed anthracite epoxy in every finish
  steel_machined: { c: '#c4c7ca', m: 0.95, r: 0.3 },
  rotor_steel: { c: '#c3c6c9', m: 0.95, r: 0.31 },                                         // the turning steel inside the motor (blue in the section)
  cast_iron: { c: '#5c6066', m: 0.2, r: 0.62 },
  bronze: { c: '#cf9a55', m: 1, r: 0.32 },
  rubber: { c: '#17181a', m: 0, r: 0.85 },
  fastener: { c: '#c0c0ba', m: 0.95, r: 0.34 },                                             // everything zinc-plated: bolts, keys, glands, plates (one draw per part)
  plastic_black: { c: '#1d1f22', m: 0, r: 0.5 },
  guard_yellow: { c: '#c98a10', m: 0, r: 0.5, double: true },
  guard_mesh: { c: '#c98a10', m: 0, r: 0.5, double: true, perf: true },
  guard_inner: { c: '#0f1113', m: 0, r: 0.7, double: true, perf: true },
  mark: { c: '#e4e2da', m: 0, r: 0.5 },                                                    // raised arrow, painted white
  nameplate: { c: '#ffffff', m: 0.35, r: 0.42, plate: true },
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
 * fixed from the normals anyway. `arc` = [a0, a1] turns only that part (0 = up, for axis 'x') and closes both ends. axis 'x' (centre cy, cz), 'y' (cx, cz) or 'z' (cx, cy).
 */
function rev(pts, { axis = 'x', cx = 0, cy = H, cz = 0, seg = 48, flat = false, arc = null } = {}) {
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
      const [ta, tb] = arc ?? [0, Math.PI * 2], t0 = ta + (j / seg) * (tb - ta), t1 = ta + ((j + 1) / seg) * (tb - ta);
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
  if (arc) {
    const poly = pts.slice(0, -1).map((q) => new THREE.Vector2(q[0], q[1]));
    for (const [t, d] of [[arc[0], -1], [arc[1], 1]]) {
      const n = nmap(0, -Math.sin(t) * d, Math.cos(t) * d);
      for (const f of THREE.ShapeUtils.triangulateShape(poly, [])) {
        const v = f.map((i) => map(poly[i].x, poly[i].y * Math.cos(t), poly[i].y * Math.sin(t)));
        const [a, b, c] = v, e = [0, 1, 2].map((k) => b[k] - a[k]), h = [0, 1, 2].map((k) => c[k] - a[k]);
        const dot = (e[1] * h[2] - e[2] * h[1]) * n[0] + (e[2] * h[0] - e[0] * h[2]) * n[1] + (e[0] * h[1] - e[1] * h[0]) * n[2];
        for (const q of dot >= 0 ? v : [a, c, b]) { P.push(...q); Nn.push(...n); }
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
/** Plate from a polygon in the (z, y) plane, extruded along X from x0 to x1; `side` the same in the (x, y) plane, extruded along Z. */
const prismX = (poly, x0, x1, c = 0.002, k = 1) => { const g = side(poly.map(([z, y]) => [-z, y]), 0, x1 - x0, c, k); g.rotateY(Math.PI / 2); g.translate(x0, 0, 0); return g; };
function side(poly, z0, z1, c = 0.002, k = 1) {
  const g = new THREE.ExtrudeGeometry(new THREE.Shape(poly.map(([x, y]) => new THREE.Vector2(x, y))), { depth: z1 - z0 - 2 * c, bevelEnabled: true, bevelThickness: c, bevelSize: c, bevelOffset: -c, bevelSegments: k });
  g.translate(0, 0, z0 + c);
  return g;
}
/**
 * Pipe flange with real bolt holes: a chamfered disc from a0 to a1 along 'x' or 'y', bore and rim shaded round.
 * The holes straddle the centre lines (first hole half a pitch from the top), as pipe flanges are drilled.
 */
function flange(a0, a1, R, bore, n, circle, hr, { axis = 'x', cx = X_PUMP } = {}) {
  const c = 0.002, ringPts = (r, k, x = 0, y = 0) => Array.from({ length: k }, (_, i) => new THREE.Vector2(x + r * Math.cos((i / k) * Math.PI * 2), y + r * Math.sin((i / k) * Math.PI * 2)));
  const s = new THREE.Shape(ringPts(R, 72));
  const holes = [[0, 0, bore, 48], ...Array.from({ length: n }, (_, i) => { const a = ((i + 0.5) / n) * Math.PI * 2; return [circle * Math.cos(a), circle * Math.sin(a), hr, 14]; })];
  for (const [x, y, r, k] of holes) s.holes.push(new THREE.Path(ringPts(r, k, x, y).reverse()));
  const g = new THREE.ExtrudeGeometry(s, { depth: a1 - a0 - 2 * c, bevelEnabled: true, bevelThickness: c, bevelSize: c, bevelOffset: -c, bevelSegments: 1 });
  const p = g.attributes.position, q = g.attributes.normal;
  for (let i = 0; i < p.count; i++) if (Math.abs(q.getZ(i)) < 0.9) {        // round shading on the rim, the bore and the holes
    const x = p.getX(i), y = p.getY(i), nz = q.getZ(i);
    let best = [0, 0, R], d = Math.abs(Math.hypot(x, y) - R);
    for (const h of holes) { const e = Math.abs(Math.hypot(x - h[0], y - h[1]) - h[2]); if (e < d) { d = e; best = h; } }
    const u = x - best[0], v = y - best[1], l = Math.hypot(u, v) || 1, sg = Math.sign(u * q.getX(i) + v * q.getY(i)) || 1, k = Math.sqrt(1 - nz * nz) * sg;
    q.setXYZ(i, (u / l) * k, (v / l) * k, nz);
  }
  g.translate(0, 0, c);
  if (axis === 'x') { g.rotateY(Math.PI / 2); g.translate(a0, H, 0); } else { g.rotateX(-Math.PI / 2); g.translate(cx, a0, 0); }
  return g;
}
/** Weld bead between two points: a rippled quarter-round, sunk into the corner. */
function bead(a, b, r = 0.0042) {
  const A = new THREE.Vector3(...a), D = new THREE.Vector3(...b).sub(A), L = D.length(), n = Math.max(3, Math.round(L / 0.011));
  D.normalize();
  const U = Math.abs(D.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0), V = D.clone().cross(U).normalize();
  const g = grid(n, 6, (u, v) => { const k = Math.round(u * n), rr = k === 0 || k === n ? 0 : r * (k % 2 ? 1.1 : 0.86), t = v * Math.PI * 2; return A.clone().addScaledVector(D, u * L).addScaledVector(U, rr * Math.cos(t)).addScaledVector(V, rr * Math.sin(t)).toArray(); }, { flip: true });
  return g;
}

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
const tex = {
  perf: doc.createTexture('perforation').setImage(await perforation()).setMimeType('image/png'),
  plate: doc.createTexture('nameplate').setImage(await nameplate()).setMimeType('image/png'),
};
const mats = {};
for (const [name, d] of Object.entries(MATS)) {
  const m = doc.createMaterial(name).setBaseColorFactor(hexColor(d.c)).setMetallicFactor(d.m).setRoughnessFactor(d.r).setDoubleSided(!!d.double);
  if (d.cc) m.setExtension('KHR_materials_clearcoat', clearcoatExt.createClearcoat().setClearcoatFactor(d.cc).setClearcoatRoughnessFactor(0.22));
  if (d.spec !== undefined) m.setExtension('KHR_materials_specular', specularExt.createSpecular().setSpecularFactor(d.spec));
  if (d.perf) { m.setBaseColorTexture(tex.perf).setAlphaMode('MASK').setAlphaCutoff(0.35); }
  if (d.plate) m.setBaseColorTexture(tex.plate);
  mats[name] = m;
}
const PAINTS = [['paint_blue', 'paint_green', 'paint_grey'], ['paint_blue_cast', 'paint_green_cast', 'paint_grey_cast']];
const CAST_PARTS = new Set(['volute_casing', 'bearing_bracket', 'suction_flange', 'discharge_flange', 'casing_cover']);
const BASE_PARTS = /^base_frame/;
const variants = Object.fromEntries(['finish-blue', 'finish-green', 'finish-grey'].map((n) => [n, variantsExt.createVariant(n)]));

const parts = []; // { name, pivot, items: [{ geo, mat }], node, like: the name of an earlier part of the same shape, whose mesh is used again }
function part(name, pivot = [0, 0, 0], like = null) { const p = { name, pivot, items: [], like }; parts.push(p); return p; }
/** The plate's face: glTF counts v from the picture's top. */
const plateFace = (w, h) => { const g = new THREE.PlaneGeometry(w, h), uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i)); return g; };
/** Adds geometry (one or a list) to a part in a material. `keepUv` keeps the geometry's own UVs (the guard, the nameplate). */
const add = (p, geo, mat, keepUv = false) => { p.items.push({ geo: Array.isArray(geo) ? mergeGeometries(geo.map((g) => clean(g, keepUv)), false) : clean(geo, keepUv), mat }); return p; };
/** Position + normal (+ uv when kept) only, non-indexed, so every piece merges (the optimize step welds it again). */
function clean(g, keepUv = false) {
  const o = g.index ? g.toNonIndexed() : g.clone();
  for (const k of Object.keys(o.attributes)) if (k !== 'position' && k !== 'normal' && !(keepUv && k === 'uv')) o.deleteAttribute(k);
  if (!o.attributes.normal) o.computeVertexNormals();
  return o;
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

/** The two flat sides (±z) of a cast rib shaded slightly crowned: a dead flat painted face mirrors a studio lamp as one white field. */
function crowned(g, k = 0.3) {
  const o = clean(g), p = o.attributes.position, n = o.attributes.normal; o.computeBoundingBox();
  const c = o.boundingBox.getCenter(new THREE.Vector3()), s = o.boundingBox.getSize(new THREE.Vector3()), v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) if (Math.abs(n.getZ(i)) > 0.95) { v.set((k * 2 * (p.getX(i) - c.x)) / s.x, (k * 2 * (p.getY(i) - c.y)) / s.y, Math.sign(n.getZ(i))).normalize(); n.setXYZ(i, v.x, v.y, v.z); }
  return o;
}

// ---------------------------------------------------------------------------------------------------------
// pump end
// ---------------------------------------------------------------------------------------------------------
const volute = part('volute_casing');
{
  const nS = 56, nL = 14, nT = 28;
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
  // The casting is a wall of WALL thickness: outer skin and water passage, open towards the impeller along the spiral. The slot spans the
  // impeller's outlet (x 0.55 to 0.62) and closes where the outlet leaves the circle. Four skins and two ends make one closed solid.
  const WALL = 0.008, Q = Math.PI / 180, n = nS + nL;
  const slot = (i) => { const k = i <= nS ? 1 : Math.max(0, 1 - (i - nS) / 5); return [(270 - 65 * k) * Q, (270 + 19 * k) * Q]; };
  const secI = (u, t) => {                                       // the same section, WALL further in
    const c = sec(u, 0), d = sec(u, Math.PI / 2), m = [0, 1, 2].map((k) => (sec(u, Math.PI)[k] + c[k]) / 2), o = sec(u, t);
    const bx = Math.abs(c[0] - m[0]), bn = Math.hypot(d[1] - m[1], d[2] - m[2]), kx = (bx - WALL) / bx, kn = (bn - WALL) / bn;
    return [m[0] + (o[0] - m[0]) * kx, m[1] + (o[1] - m[1]) * kn, m[2] + (o[2] - m[2]) * kn];
  };
  // Where the beginning of the spiral meets the outlet, its skins are laid into the outlet's wall (depth k of the wall): that wall is the
  // casing's tongue, and nothing of the spiral stands in the outlet's bore.
  const LW = Array.from({ length: 241 }, (_, i) => loft(i / 240));
  const tongue = (p, k) => {
    let q = LW[0], best = 9;
    for (const l of LW) { const d = Math.hypot(p[1] - H - l.P[0], p[2] - l.P[1]); if (d < best) { best = d; q = l; } }
    const dy = p[1] - H - q.P[0], dz = p[2] - q.P[1], nn = dy * q.N[0] + dz * q.N[1], bx = q.bx - WALL * k, bn = q.bn - WALL * k;
    const dx = Math.max(-0.985 * bx, Math.min(0.985 * bx, p[0] - X_PUMP)), at = -bn * Math.sqrt(1 - (dx / bx) ** 2);
    if (nn <= at || (Math.abs(p[0] - X_PUMP) > bx && nn < 0)) return p;
    return [X_PUMP + dx, p[1] + (at - nn) * q.N[0], p[2] + (at - nn) * q.N[1]];
  };
  const early = (i) => i <= nS && lerp(VOL_A0, aT, i / nS) < 0.9;
  const skinO = (i, t) => (early(i) ? tongue(sec(i, t), 0.7) : sec(i, t)), skinI = (i, t) => (early(i) ? tongue(secI(i, t), 0.3) : secI(i, t));
  const tOf = (i, v) => { const [a, b] = slot(i); return b + v * (a + Math.PI * 2 - b); };
  add(volute, [
    grid(n, nT, (u, v) => { const i = Math.round(u * n); return skinO(i, tOf(i, v)); }, { flip: true, wrap: false }),
    grid(n, nT, (u, v) => { const i = Math.round(u * n); return skinI(i, tOf(i, v)); }, { wrap: false }),
    ...[0, 1].map((e) => grid(n, 1, (u, v) => { const i = Math.round(u * n); return (v < 0.5 ? skinO : skinI)(i, tOf(i, e)); }, { wrap: false, flip: e === 1 })),
    ...[0, n].map((i) => grid(1, nT, (u, v) => (u < 0.5 ? skinO : skinI)(i, tOf(i, v)), { wrap: false, flip: i !== 0 })),
  ], 'paint_blue');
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
  // front wall round the suction eye with the seat of the wear ring, and the suction nozzle (DN80), a thick-walled tube with a real bore
  add(volute, rev([[0.6505, 0.050], [0.6505, 0.0575], [0.632, 0.0575], [0.6312, 0.062, 's'], [0.624, 0.0765, 's'], [0.6195, 0.090, 's'], [0.6180, 0.112], [0.623, 0.130], [0.632, 0.146], [0.636, 0.148], [0.6375, 0.128, 's'], [0.6390, 0.094, 's'], [0.646, 0.078, 's'], [0.664, 0.066], [0.664, 0.050], [0.6505, 0.050]], { seg: 60 }), 'paint_blue');
  add(volute, rev([[0.6505, 0.043], [0.6505, 0.060], [0.660, 0.0665], [0.668, 0.0655, 's'], [0.690, 0.060, 's'], [0.738, 0.0555, 's'], [0.7785, 0.055], [0.7785, 0.043], [0.6505, 0.043]], { seg: 56 }), 'paint_blue');
  add(volute, rev([[0.632, 0.0482], [0.632, 0.0574], [0.650, 0.0574], [0.650, 0.0482], [0.632, 0.0482]], { seg: 48 }), 'bronze');                       // replaceable wear ring
  // discharge nozzle (DN50, vertical)
  add(volute, rev([[yTop - 0.042, 0.0375], [yTop - 0.042, 0.0450], [yTop - 0.006, 0.0453], [yTop + 0.004, 0.0459, 's'], [0.560, 0.0459, 's'], [0.5985, 0.0455], [0.5985, 0.034], [yTop - 0.042, 0.0375]], { axis: 'y', cx: X_PUMP, seg: 48 }), 'paint_blue');
  // rim where the bracket bolts on (the cover sits clamped between the two)
  add(volute, rev([[0.534, 0.1275], [0.534, 0.180], [0.536, 0.182], [0.555, 0.182], [0.560, 0.179], [0.564, 0.172], [0.564, 0.1275], [0.534, 0.1275]], { seg: 72 }), 'paint_blue');
  // drain plug at the lowest point of the spiral, on the open side
  const yd = H - 0.168;
  add(volute, rev([[0.630, 0], [0.630, 0.019], [0.651, 0.017], [0.654, 0.014], [0.654, 0]], { cy: yd, seg: 24 }), 'paint_blue');
  add(volute, [hex(0.654, 0.666, 0.011, { cy: yd }), disc(0.654, 0.6555, 0.0135, { cy: yd, ch: 0.0004, seg: 18 })], 'fastener');
  // two cast feet: a web that follows the spiral (its top lies inside the wall), stiffened, on two soles
  const outerR = (a) => { const s = (a - VOL_A0) / (aT - VOL_A0); return RIN + 2 * lerp(A0, A1S, s) - 0.003; };
  const under = (a0, a1, k = 14) => Array.from({ length: k + 1 }, (_, i) => { const a = Math.PI + a0 + (i / k) * (a1 - a0), r = outerR(a); return [r * Math.sin(a), H + r * Math.cos(a)]; });
  for (const s of [-1, 1]) {
    const top = under(-s * 0.16, -s * 0.72);
    add(volute, prismX([[s * 0.128, 0.052], [s * 0.052, 0.052], ...top], 0.588, 0.612, 0.0025), 'paint_blue');
    add(volute, cbox(0.535, 0.665, 0.046, 0.060, Math.min(s * 0.046, s * 0.14), Math.max(s * 0.046, s * 0.14), 0.004), 'paint_blue');
    const ar = Math.PI - s * 0.43, yr = H - Math.sqrt((outerR(ar) - 0.004) ** 2 - 0.088 ** 2);
    add(volute, side([[0.552, 0.056], [0.648, 0.056], [0.626, yr], [0.574, yr]], s * 0.088 - 0.006, s * 0.088 + 0.006, 0.002), 'paint_blue');
    add(volute, flatList([0.553, 0.647].map((x) => boltY(x, 0.060, s * 0.116, { r: 0.0105, len: 0.013 }))), 'fastener');
  }
  // the crotch between the beginning of the spiral and the outlet is filled with metal: a thick web with a hollow, rounded edge, so the
  // outlet grows out of the casing instead of standing behind it
  {
    const P0c = [0.040, 0.574], P1c = [0.160, 0.402], C = [0.055, 0.468], back = [[0.0395, 0.573], [0.040, 0.510], [0.046, 0.474], [0.080, 0.440], [0.120, 0.414], [0.157, 0.4]];
    const N = 28, M = 14, half = 0.030, ring = [], lerp = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
    for (let i = 0; i <= N; i++) {
      const t = i / N, u = 1 - t, E = [0, 1].map((k) => u * u * P0c[k] + 2 * u * t * C[k] + t * t * P1c[k]), q = t * (back.length - 1), b = Math.min(back.length - 2, Math.floor(q)), B = lerp(back[b], back[b + 1], q - b), deep = 0.62, w = half * (1 - 0.35 * t * t) * (0.36 + 0.64 * Math.min(1, t / 0.3) ** 1.5);
      const loop = Array.from({ length: M + 1 }, (_, k) => { const f = (k / M - 0.5) * Math.PI, [z, y] = lerp(E, B, deep * (1 - Math.cos(f))); return [X_PUMP + w * Math.sin(f), y, z]; });
      loop.push([X_PUMP + w, B[1], B[0]], [X_PUMP - w, B[1], B[0]]);
      ring.push(loop);
    }
    const L = M + 3, pos = [], tri = (...v) => v.forEach((x) => pos.push(...x));
    for (let i = 0; i < N; i++) for (let k = 0; k < L; k++) { const a = ring[i][k], b = ring[i][(k + 1) % L], c = ring[i + 1][(k + 1) % L], d = ring[i + 1][k]; tri(a, c, b); tri(a, d, c); }
    for (let k = 1; k < L - 1; k++) { tri(ring[0][0], ring[0][k], ring[0][k + 1]); tri(ring[N][0], ring[N][k + 1], ring[N][k]); }
    const web = new THREE.BufferGeometry(); web.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); web.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pos.length), 3));
    add(volute, toCreasedNormals(web, 0.7), 'paint_blue');
  }
  // gauge tapping on the discharge nozzle
  add(volute, [rev([[0.036, 0.0], [0.036, 0.0135], [0.053, 0.0125], [0.055, 0.011], [0.055, 0.0]], { axis: 'z', cx: X_PUMP, cy: 0.546, seg: 20 })], 'paint_blue');
  add(volute, [hex(0.055, 0.065, 0.0098, { axis: 'z', cx: X_PUMP, cy: 0.546 })], 'fastener');
  // rotation arrow, raised on the front wall and painted white: the shaft turns this way (+x rotation, from the top towards +z)
  {
    const pts = [], a0 = 0.12, a1 = 1.18, rI = 0.1005, rO = 0.1095, rm = (rI + rO) / 2, k = 16;
    const P = (r, a) => [r * Math.sin(a), H + r * Math.cos(a)];
    for (let i = 0; i <= k; i++) pts.push(P(rO, a0 + (i / k) * (a1 - a0)));
    pts.push(P(rm + 0.0115, a1), P(rm, a1 + 0.22), P(rm - 0.0115, a1));
    for (let i = k; i >= 0; i--) pts.push(P(rI, a0 + (i / k) * (a1 - a0)));
    add(volute, prismX(pts, 0.6355, 0.6412, 0.0006), 'mark');
  }
}

// The flanges are cast on: they move with the casing. Raised faces and bolt circles of DN80 and DN50, PN16. The bolt
// holes are empty: bolts come with the pipe they hold (the pump room brings its own: src/app/factory-parts/pipework.ts).
const suctionFlange = part('suction_flange');
{
  const x0 = 0.801, t = 0.0225;
  add(suctionFlange, rev([[0.748, 0.0553], [0.748, 0.0560], [0.764, 0.0590, 's'], [0.774, 0.066, 's'], [0.779, 0.074], [0.782, 0.074], [0.782, 0.0553], [0.748, 0.0553]], { seg: 48 }), 'paint_blue');
  add(suctionFlange, flange(x0 - t, x0, 0.100, 0.043, 8, 0.080, 0.0092), 'paint_blue');
  add(suctionFlange, disc(x0 - 0.0005, x0 + 0.003, 0.069, { ch: 0.0006, hole: 0.0432, seg: 48 }), 'steel_machined');            // machined raised face
}
const dischargeFlange = part('discharge_flange');
{
  const y1 = 0.6205, t = 0.0215, ax = { axis: 'y', cx: X_PUMP };
  add(dischargeFlange, rev([[0.548, 0.0440], [0.548, 0.0457], [0.566, 0.0462, 's'], [0.578, 0.0474, 's'], [0.588, 0.0508, 's'], [0.5955, 0.0565, 's'], [0.5995, 0.063], [0.602, 0.063], [0.602, 0.0440], [0.548, 0.0440]], { ...ax, seg: 48 }), 'paint_blue');
  add(dischargeFlange, flange(y1 - t, y1, 0.0825, 0.034, 4, 0.0625, 0.0092, { axis: 'y' }), 'paint_blue');
  add(dischargeFlange, disc(y1 - 0.0005, y1 + 0.0035, 0.051, { ch: 0.0006, hole: 0.0342, ...ax, seg: 52 }), 'steel_machined');
}

const impeller = part('impeller', [X_PUMP - 0.012, H, 0]);
{
  // a closed radial wheel of 200 mm: the passage leaves it B2 wide (8 % of the diameter) and turns from the axial eye along both shrouds
  const B2 = 0.016, xo = X_PUMP - B2 / 2, xe = X_PUMP + B2 / 2, xb = xo - 0.0055, xf = xe + 0.0055;
  const inner = [[xo, 0.100], [xo, 0.084], [xo + 0.0032, 0.068], [xo + 0.0095, 0.053], [xo + 0.019, 0.041], [0.621, 0.034]];      // hub side of the passage, from the rim to the nose
  const outer = [[xe, 0.100], [xe + 0.0004, 0.088], [xe + 0.0040, 0.073], [xe + 0.0125, 0.058], [xe + 0.0255, 0.0445], [0.648, 0.0418]];   // eye side
  const smooth = (l) => l.map((q, i) => (i && i < l.length - 1 ? [...q, 's'] : q));
  add(impeller, rev([[0.526, 0.0222], [0.526, 0.0285], [0.529, 0.031], [0.568, 0.031, 's'], [0.580, 0.0355, 's'], [xb, 0.046], [xb, 0.0985], [xb + 0.0015, 0.100], ...smooth(inner), [0.621, 0.0222], [0.526, 0.0222]], { seg: 52 }), 'bronze');   // hub and back shroud, bored for the shaft
  add(impeller, rev([...smooth(outer).reverse(), [xf - 0.0015, 0.100], [xf, 0.0985], [xf, 0.089, 's'], [xf + 0.0040, 0.0745, 's'], [0.6262, 0.0590, 's'], [0.6335, 0.0472], [0.648, 0.0472], [0.648, 0.0418]], { seg: 52 }), 'bronze');   // front shroud with the eye, running in the wear ring
  // the impeller nut on the shaft's thread, on its washer
  add(impeller, [disc(0.621, 0.6236, 0.0245, { hole: 0.0118, ch: 0.0006, seg: 28 }), rev([[0.6236, 0.0118], [0.6236, 0.0212], [0.6385, 0.0212], [0.6385, 0.0118], [0.6236, 0.0118]], { seg: 6, flat: true })], 'fastener');
  // six backward-curved vanes, a logarithmic spiral of 27 degrees; both ends rounded, their long edges sunk into the shrouds
  const at = (l, r) => { for (let i = 0; i < l.length - 1; i++) if (r <= l[i][1] && r >= l[i + 1][1]) return l[i][0] + (l[i + 1][0] - l[i][0]) * ((l[i][1] - r) / (l[i][1] - l[i + 1][1])); return r > l[0][1] ? l[0][0] : l[l.length - 1][0]; };
  const N = 18, cot = 1 / Math.tan(27 * Math.PI / 180), th = 0.0021;
  const vane = () => {
    const P = (k, sd, v) => {                                 // k along the vane, sd -1..1 across it, v 0 back shroud .. 1 front shroud
      const u = k / N, r0 = 0.040 + 0.010 * v, r = r0 + (0.0988 - r0) * u, phi = -cot * Math.log(r / 0.040);
      const e = Math.min(1, Math.sqrt(Math.min(u / 0.05, (1 - u) / 0.03) + 0.04)), x0 = at(inner, r) - 0.0014, x1 = at(outer, Math.max(r, 0.0446)) + 0.0014;
      const w = sd * th * e, c = Math.cos(phi), s = Math.sin(phi), bt = 27 * Math.PI / 180;      // direction along the vane: outwards by sin(bt), against the turn by cos(bt)
      const nx = c * Math.cos(bt) - s * Math.sin(bt), ny = s * Math.cos(bt) + c * Math.sin(bt);
      return [x0 + (x1 - x0) * v, H + r * c + nx * w, r * s + ny * w];
    };
    return [
      grid(N, 3, (u, v) => P(Math.round(u * N), 1, v), { wrap: false, flip: true }), grid(N, 3, (u, v) => P(Math.round(u * N), -1, v), { wrap: false }),
      grid(N, 1, (u, v) => P(Math.round(u * N), v * 2 - 1, 0), { wrap: false, flip: true }), grid(N, 1, (u, v) => P(Math.round(u * N), v * 2 - 1, 1), { wrap: false }),
      grid(1, 3, (u, v) => P(0, u * 2 - 1, v), { wrap: false, flip: true }), grid(1, 3, (u, v) => P(N, u * 2 - 1, v), { wrap: false }),
    ];
  };
  for (let k = 0; k < 6; k++) add(impeller, vane().map((g) => around(g, (k / 6) * Math.PI * 2)), 'bronze');
}

const cover = part('casing_cover');
{
  // a dished cover, held between the casing rim and the bracket: flange, spigot reaching into the casing up to the impeller, the seal's
  // chamber and its gland
  add(cover, rev([[0.470, 0.050], [0.470, 0.0625], [0.473, 0.0645], [0.550, 0.0645, 's'], [0.5615, 0.068, 's'], [0.5685, 0.079], [0.5685, 0.107], [0.561, 0.114], [0.516, 0.114], [0.516, 0.150], [0.5335, 0.150], [0.5335, 0.1268], [0.576, 0.1262], [0.5805, 0.122], [0.5805, 0.038], [0.571, 0.038], [0.571, 0.050], [0.470, 0.050]], { seg: 52 }), 'paint_blue');
  add(cover, ringOf(4, (a) => around(crowned(side([[0.482, H + 0.062], [0.567, H + 0.062], [0.567, H + 0.1155], [0.518, H + 0.1155]], -0.004, 0.004, 0.0015)), a), Math.PI / 4), 'paint_blue');   // ribs behind it
  add(cover, disc(0.5800, 0.5815, 0.118, { ch: 0.0005, hole: 0.0385, seg: 48 }), 'steel_machined');                       // turned face behind the impeller
  add(cover, disc(0.5336, 0.5341, 0.1495, { ch: 0.0002, hole: 0.1275, seg: 36 }), 'rubber');                               // gasket
  add(cover, rev([[0.457, 0.0365], [0.457, 0.0625], [0.460, 0.0655], [0.4695, 0.0655], [0.4695, 0.0462], [0.4632, 0.0462], [0.4632, 0.0365], [0.457, 0.0365]], { seg: 44 }), 'steel_machined');   // gland
  add(cover, rev([[0.4634, 0.0362], [0.4634, 0.0460], [0.4745, 0.0460], [0.4745, 0.0362], [0.4634, 0.0362]], { seg: 36 }), 'plastic_black');              // the seal's standing ring, held by the gland
  add(cover, flatList(ringOf(4, (a) => { const [y, z] = polar(0.0560, a); return [...boltX(0.457, -1, 0.0560, a, { r: 0.0078, len: 0.009 }), cylX(0.440, 0.452, 0.0042, 0.0042, { y, z, seg: 10 })]; })), 'fastener');
}

// ---------------------------------------------------------------------------------------------------------
// power end: bearing bracket, shaft, coupling, guard
// ---------------------------------------------------------------------------------------------------------
const bracket = part('bearing_bracket');
{
  // the lantern: a bolting flange on the casing, two arms (above and below) and a collar on the bearing housing; the two side windows show
  // the gland and the turning shaft
  add(bracket, rev([[0.508, 0.136], [0.508, 0.178], [0.512, 0.182], [0.5325, 0.182], [0.5325, 0.1505], [0.5155, 0.1505], [0.5155, 0.136], [0.508, 0.136]], { seg: 72 }), 'paint_blue');
  const arm = [[0.312, 0.070], [0.312, 0.083], [0.345, 0.089, 's'], [0.400, 0.106, 's'], [0.455, 0.128, 's'], [0.511, 0.151], [0.511, 0.138], [0.455, 0.115, 's'], [0.400, 0.093, 's'], [0.345, 0.077, 's'], [0.312, 0.070]];
  for (const c of [0, Math.PI]) {
    add(bracket, rev(arm, { seg: 18, arc: [c - 0.66, c + 0.66] }), 'paint_blue');
    for (const e of [-0.66, 0.66]) add(bracket, rev(arm.map(([x, r, k]) => [x, r + (r > 0.0 && [0.083, 0.089, 0.106, 0.128, 0.151].includes(r) ? 0.0025 : -0.0015), k]), { seg: 2, arc: [c + e - 0.035, c + e + 0.035] }), 'paint_blue');   // thickened window edges
  }
  add(bracket, flatList(ringOf(8, (a) => boltX(0.508, -1, 0.1665, a, { r: 0.0112, len: 0.0105 }), Math.PI / 8)), 'fastener');          // casing bolts, seated on the flange
  add(bracket, ringOf(8, (a) => { const [y, z] = polar(0.1665, a); return disc(0.530, 0.553, 0.006, { cy: y, cz: z, ch: 0.001, seg: 10 }); }, Math.PI / 8), 'fastener');   // their shanks end in the casing's rim, short of the water
  // bearing housing with raised bands over both bearings, bearing covers, two bearings
  add(bracket, rev([[0.204, 0.062], [0.204, 0.083], [0.207, 0.086], [0.230, 0.086], [0.237, 0.081, 's'], [0.285, 0.081, 's'], [0.292, 0.086], [0.316, 0.086], [0.320, 0.084], [0.320, 0.062], [0.204, 0.062]], { seg: 56 }), 'paint_blue');
  add(bracket, rev([[0.184, 0.0275], [0.184, 0.058], [0.188, 0.062], [0.195, 0.064], [0.195, 0.082], [0.197, 0.084], [0.2035, 0.084], [0.2035, 0.0275], [0.184, 0.0275]], { seg: 52 }), 'paint_blue');
  add(bracket, rev([[0.3165, 0.0275], [0.3165, 0.080], [0.330, 0.080], [0.334, 0.076], [0.334, 0.034], [0.340, 0.032], [0.340, 0.0275], [0.3165, 0.0275]], { seg: 48 }), 'paint_blue');
  add(bracket, flatList(ringOf(4, (a) => boltX(0.195, -1, 0.0735, a, { r: 0.0068, len: 0.008 }), Math.PI / 4)), 'fastener');
  add(bracket, [0.209, 0.290].map((x) => rev([[x, 0.053], [x, 0.0618], [x + 0.022, 0.0618], [x + 0.022, 0.053], [x + 0.016, 0.0505], [x + 0.006, 0.0505], [x, 0.053]], { seg: 40 })), 'steel_machined');   // outer races
  // grease nipples, one for each bearing (the only lubrication system)
  for (const x of [0.2185, 0.304]) {
    add(bracket, cylY(H + 0.080, H + 0.091, 0.0095, 0.0085, { x, seg: 18 }), 'paint_blue');
    add(bracket, [hex(H + 0.091, H + 0.097, 0.0062, { axis: 'y', cx: x }), rev([[H + 0.097, 0], [H + 0.097, 0.0034], [H + 0.102, 0.0026], [H + 0.105, 0.0036], [H + 0.108, 0.0026], [H + 0.108, 0]], { axis: 'y', cx: x, seg: 12 })], 'fastener');
  }
  // name plate on a cast pad (etched marks, no maker's name)
  add(bracket, cbox(0.216, 0.307, H - 0.0275, H + 0.0275, 0.068, 0.0885, 0.003), 'paint_blue');
  add(bracket, cbox(0.2205, 0.3025, H - 0.0235, H + 0.0235, 0.088, 0.0895, 0.0004), 'fastener');
  add(bracket, rot(plateFace(0.080, 0.045), (g) => g.translate(0.2615, H, 0.0897)), 'nameplate', true);
  // support foot at the drive end: a plate that meets the housing, a gusset and a sole on the baseplate
  const arcTop = Array.from({ length: 13 }, (_, i) => { const a = Math.PI - 0.95 + (i / 12) * 1.9; return [0.072 * Math.sin(a), H + 0.072 * Math.cos(a)]; });
  add(bracket, prismX([[-0.078, RAIL_TOP + 0.006], [-0.066, 0.215], ...arcTop.reverse(), [0.066, 0.215], [0.078, RAIL_TOP + 0.006]], 0.250, 0.264, 0.003), 'paint_blue');
  add(bracket, side([[0.262, RAIL_TOP + 0.006], [0.298, RAIL_TOP + 0.006], [0.272, 0.226], [0.262, 0.226]], -0.005, 0.005, 0.002), 'paint_blue');
  add(bracket, cbox(0.228, 0.304, RAIL_TOP, RAIL_TOP + 0.012, -0.098, 0.098, 0.003), 'paint_blue');
  add(bracket, flatList([-1, 1].map((z) => boltY(0.284, RAIL_TOP + 0.012, z * 0.062, { r: 0.0105, len: 0.012 }))), 'fastener');
}

const shaft = part('shaft', [0.36, H, 0]);
{
  add(shaft, rev([[0.105, 0], [0.105, 0.017], [0.108, 0.020], [0.180, 0.020], [0.180, 0.0262], [0.342, 0.0262], [0.342, 0.024], [0.452, 0.024], [0.452, 0.030], [0.526, 0.030], [0.526, 0.022], [0.621, 0.022], [0.621, 0.0115], [0.6405, 0.0115], [0.6415, 0.0105], [0.6415, 0]], { seg: 36 }), 'steel_machined');
  add(shaft, [cbox(0.112, 0.143, H + 0.0150, H + 0.0232, -0.0060, 0.0060, 0.0008), cbox(0.545, 0.612, H + 0.0175, H + 0.0252, -0.0040, 0.0040, 0.0008)], 'fastener');     // keys: coupling hub, impeller
  add(shaft, rev([[0.444, 0.0302], [0.444, 0.0332], [0.4455, 0.0345], [0.5255, 0.0345], [0.5255, 0.0302], [0.444, 0.0302]], { seg: 36 }), 'bronze');   // sleeve under the seal
  add(shaft, rev([[0.352, 0.0242], [0.352, 0.044], [0.355, 0.046], [0.3575, 0.044], [0.361, 0.032], [0.366, 0.031], [0.366, 0.0242], [0.352, 0.0242]], { seg: 36 }), 'rubber');   // water deflector
  // mechanical seal: the turning ring presses on the standing ring (casing_cover), pushed by a spring between its holder and a collar
  add(shaft, rev([[0.4748, 0.0347], [0.4748, 0.0432], [0.4835, 0.0432], [0.4835, 0.0347], [0.4748, 0.0347]], { seg: 36 }), 'plastic_black');
  add(shaft, [rev([[0.4835, 0.0347], [0.4835, 0.0458], [0.4885, 0.0458], [0.4885, 0.0347], [0.4835, 0.0347]], { seg: 32 }), rev([[0.5075, 0.0347], [0.5075, 0.0458], [0.5150, 0.0458], [0.5150, 0.0347], [0.5075, 0.0347]], { seg: 32 })], 'steel_machined');
  add(shaft, grid(56, 5, (u, v) => { const a = u * 3.5 * Math.PI * 2, q = u === 0 || u === 1 ? 0 : 0.0021, w = v * Math.PI * 2, r = 0.0408 + q * Math.cos(w); return [0.4902 + u * 0.0156 + q * Math.sin(w), H + r * Math.cos(a), r * Math.sin(a)]; }), 'fastener');
  for (const x of [0.209, 0.290]) {                                                                    // inner race and balls
    add(shaft, rev([[x, 0.0264], [x, 0.0345], [x + 0.006, 0.037], [x + 0.016, 0.037], [x + 0.022, 0.0345], [x + 0.022, 0.0264], [x, 0.0264]], { seg: 32 }), 'steel_machined');
    add(shaft, ringOf(10, (a) => { const [y, z] = polar(0.0438, a), n = 8; return rev(Array.from({ length: n + 1 }, (_, k) => { const t = (k / n) * Math.PI; return [x + 0.011 - 0.0073 * Math.cos(t), k === 0 || k === n ? 0 : 0.0073 * Math.sin(t), 's']; }), { cy: y, cz: z, seg: 16 }); }), 'fastener');
  }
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
    add(guard, cbox(x0, x1, yb, yb + fw, za - 0.0025, za + 0.0025, 0.0012), 'guard_yellow');
    add(guard, cbox(x0, x1, RAIL_TOP, RAIL_TOP + 0.012, s > 0 ? R - 0.004 : -R - 0.034, s > 0 ? R + 0.034 : -R + 0.004, 0.003), 'guard_yellow');
  }
  add(guard, cbox(x0, x1, H + R, H + R + 0.004, -0.007, 0.007, 0.0015), 'guard_yellow');
  add(guard, flatList([[x0 + 0.03, -1], [(x0 + x1) / 2, -1], [x1 - 0.03, -1], [x0 + 0.03, 1], [(x0 + x1) / 2, 1], [x1 - 0.03, 1]].map(([x, s]) => boltY(x, RAIL_TOP + 0.012, s * (R + 0.02), { r: 0.0065, len: 0.008 }))), 'fastener');
}

// ---------------------------------------------------------------------------------------------------------
// drive end variants: motor frame, fan cover, terminal box
// ---------------------------------------------------------------------------------------------------------
for (const [id, m] of Object.entries(MOTORS)) {
  const { R, L, fan } = m, FY = H - m.h;          // FY = underside of the feet
  const x1 = MOTOR_DE - L;                         // non-drive end of the stator frame
  const motor = part(`motor__${id}`);
  const ch = 0.004, D = MOTOR_DE, V = id === 'm3' ? 40 : 34;
  add(motor, rev([[x1, R - 0.011], [x1, R - ch], [x1 + ch, R], [D - ch, R], [D, R - ch], [D, R - 0.011], [x1, R - 0.011]], { seg: 64 }), 'paint_blue');
  // cooling fins (none where the nameplate sits)
  add(motor, ringOf(44, (a) => around(cbox(x1 + 0.02, MOTOR_DE - 0.02, H + R - 0.004, H + R + 0.015, -0.0032, 0.0032, 0.0012), a)).filter((_, i) => Math.abs(((i / 44) * Math.PI * 2) - Math.PI / 2) > 0.33), 'paint_blue');
  for (let i = 0; i < 44; i++) { const a = (i / 44) * Math.PI * 2; if (Math.abs(a - Math.PI / 2) <= 0.33) for (const [xa, xb] of [[x1 + 0.02, x1 + L * 0.5 - 0.063], [x1 + L * 0.5 + 0.063, MOTOR_DE - 0.02]]) add(motor, around(cbox(xa, xb, H + R - 0.004, H + R + 0.015, -0.0032, 0.0032, 0.0012), a), 'paint_blue'); }
  // end bands where the fins stop
  add(motor, [x1 + 0.006, MOTOR_DE - 0.026].map((x) => rev([[x, R - 0.002], [x, R + 0.006], [x + 0.014, R + 0.006], [x + 0.014, R - 0.002], [x, R - 0.002]], { seg: 64 })), 'paint_blue');
  // end shields with their bearing seats
  add(motor, rev([[D - 0.002, R * 0.85], [D - 0.002, R * 0.97], [D + 0.022, R * 0.94, 's'], [D + 0.045, R * 0.9], [D + 0.045, 0.0225], [D + 0.040, 0.0225], [D + 0.040, 0.044], [D + 0.012, 0.044], [D + 0.012, 0.056], [D + 0.034, 0.056], [D + 0.034, R * 0.8], [D - 0.002, R * 0.85]], { seg: 64 }), 'paint_blue');
  add(motor, rev([[D + 0.0452, 0.0225], [D + 0.0452, 0.058], [D + 0.049, 0.059], [D + 0.058, 0.054], [D + 0.06, 0.05], [D + 0.06, 0.0225], [D + 0.0452, 0.0225]], { seg: 40 }), 'cast_iron');
  add(motor, flatList(ringOf(6, (a) => boltX(D + 0.045, 1, R * 0.72, a, { r: 0.0085, len: 0.012 }), 0.3)), 'fastener');
  add(motor, rev([[x1 - 0.030, 0.0225], [x1 - 0.030, R * 0.88], [x1 - 0.012, R * 0.94, 's'], [x1 + 0.002, R * 0.97], [x1 + 0.002, R * 0.85], [x1 - 0.018, R * 0.8], [x1 - 0.018, 0.056], [x1 + 0.004, 0.056], [x1 + 0.004, 0.040], [x1 - 0.026, 0.040], [x1 - 0.026, 0.0225], [x1 - 0.030, 0.0225]], { seg: 48 }), 'paint_blue');
  // inside, for the section: laminated core, winding heads, rotor on its shaft, bearings, and the fan behind the cover
  const c0 = x1 + 0.066, c1 = D - 0.058, ro = R * 0.6;
  add(motor, rev([[c0, ro], [c0, R - 0.0115], [c1, R - 0.0115], [c1, ro], [c0, ro]], { seg: V }), 'cast_iron');
  add(motor, [[c0 - 0.034, c0 - 0.0005], [c1 + 0.0005, c1 + 0.034]].map(([a, b]) => rev([[a, ro + 0.010], [a, R * 0.80], [a + 0.006, R * 0.84], [b - 0.006, R * 0.84], [b, R * 0.80], [b, ro + 0.010], [a, ro + 0.010]], { seg: V })), 'bronze');
  add(motor, rev([[c0 - 0.006, 0.0225], [c0 - 0.006, ro - 0.003], [c1 + 0.006, ro - 0.003], [c1 + 0.006, 0.0225], [c0 - 0.006, 0.0225]], { seg: V }), 'rotor_steel');
  add(motor, rev([[x1 - 0.030 - fan * 0.55, 0], [x1 - 0.030 - fan * 0.55, 0.014], [x1 - 0.026, 0.014], [x1 - 0.026, 0.022], [D + 0.0445, 0.022], [D + 0.0445, 0.019], [0.027, 0.019], [0.030, 0.016], [0.030, 0]], { seg: 28 }), 'rotor_steel');
  add(motor, cbox(-0.022, 0.024, H + 0.0150, H + 0.0222, -0.0050, 0.0050, 0.0008), 'fastener');     // key in the coupling hub
  add(motor, [[x1 - 0.0225, 0.0398], [D + 0.0135, 0.0438]].map(([x, r]) => rev([[x, 0.0222], [x, r], [x + 0.022, r], [x + 0.022, 0.0222], [x, 0.0222]], { seg: 32 })), 'fastener');
  {
    const xf = x1 - 0.034 - fan * 0.5, rf = R * 0.76;
    add(motor, rev([[xf, 0.0142], [xf, 0.030], [xf + 0.020, 0.032], [xf + 0.026, rf * 0.96], [xf + 0.029, rf * 0.96], [xf + 0.029, 0.0142], [xf, 0.0142]], { seg: 36 }), 'plastic_black');
    add(motor, ringOf(9, (a) => around(cbox(xf - 0.002, xf + 0.024, H + 0.029, H + rf, -0.0014, 0.0014, 0.0005), a)), 'plastic_black');
  }
  // four cast feet: a sole on a shim plate, two ribs up to the frame
  for (const s of [-1, 1]) for (const xc of [x1 + 0.058, D - 0.052]) {
    const zi = s * (R * 0.70), zo = s * (R + 0.045), zb = s * (R + 0.022), box = (a, b) => [Math.min(a, b), Math.max(a, b)];
    add(motor, cbox(xc - 0.038, xc + 0.038, FY, FY + 0.018, ...box(zi, zo), 0.004), 'paint_blue');
    const yf = (z) => H - Math.sqrt(Math.max(0, (R - 0.004) ** 2 - z * z));
    const rib = [[s * R * 0.72, FY + 0.014], [s * (R + 0.036), FY + 0.014], [s * (R - 0.004), FY + 0.066], [s * R * 0.955, yf(R * 0.955)], [s * R * 0.72, yf(R * 0.72)]];
    for (const o of [-0.030, 0.022]) add(motor, prismX(rib, xc + o, xc + o + 0.008, 0.0015), 'paint_blue');
    if (FY > RAIL_TOP + 0.002) { add(motor, cbox(xc - 0.043, xc + 0.043, RAIL_TOP, FY - 0.003, ...box(zi - s * 0.005, zo + s * 0.004), 0.002), 'paint_base'); add(motor, cbox(xc - 0.040, xc + 0.040, FY - 0.0032, FY + 0.0002, ...box(zi - s * 0.002, zo + s * 0.002), 0.0008), 'cast_iron'); }
    add(motor, boltY(xc, FY + 0.018, zb, { r: 0.0105, len: 0.012 }), 'fastener');
  }
  // earth terminal on the foot side of the frame: a cast boss, a bronze screw and washer
  {
    const y = FY + 0.018, z = R + 0.020, x = x1 + 0.058 + 0.066;
    add(motor, cbox(x - 0.030, x + 0.014, FY + 0.002, y, R * 0.72, R + 0.034, 0.003), 'paint_blue');
    add(motor, [...boltY(x - 0.006, y, z, { r: 0.0072, len: 0.0085 }), disc(y, y + 0.0014, 0.0135, { axis: 'y', cx: x - 0.006, cz: z, ch: 0.0004, seg: 18 })], 'bronze');
  }
  // lifting eye on a boss
  add(motor, [cbox(x1 + 0.065, x1 + 0.1, H + R - 0.006, H + R + 0.02, -0.018, 0.018, 0.004)], 'paint_blue');
  add(motor, rot(new THREE.TorusGeometry(0.02, 0.0055, 8, 22), (g) => { g.translate(x1 + 0.0825, H + R + 0.04, 0); }), 'fastener');
  add(motor, disc(H + R + 0.02, H + R + 0.032, 0.0095, { axis: 'y', cx: x1 + 0.0825, ch: 0.002 }), 'fastener');
  // nameplate on a pad at the +z side (facing the default camera)
  const xn = x1 + L * 0.5, zr = Math.sqrt(R * R - 0.036 * 0.036);
  add(motor, cbox(xn - 0.056, xn + 0.056, H - 0.038, H + 0.038, zr - 0.006, R + 0.002, 0.002), 'paint_blue');
  add(motor, cbox(xn - 0.05, xn + 0.05, H - 0.032, H + 0.032, R + 0.001, R + 0.0045, 0.0008), 'fastener');
  add(motor, rot(plateFace(0.1 - 0.008, 0.064 - 0.008), (g) => g.translate(xn, H, R + 0.0046)), 'nameplate', true);
  const fc = part(`fan_cover__${id}`, [x1, 0, 0], id === 'm2' ? 'fan_cover__m1' : null);     // the two 132 frames differ in length only: one cowl and one box, moved
  {
    // a pressed sheet cowl over the end shield, open at the back behind a round guard grille
    const xe = x1 - 0.03 - fan, t = 0.0028;
    add(fc, rev([[xe, R * 0.80], [xe, R * 0.91, 's'], [xe + 0.004, R * 0.965, 's'], [xe + 0.016, R * 1.0, 's'], [x1 - 0.004, R * 1.02], [x1 - 0.004, R * 1.02 - t], [xe + 0.017, R * 1.0 - t, 's'], [xe + 0.007, R * 0.945, 's'], [xe + t, R * 0.90, 's'], [xe + t, R * 0.80], [xe, R * 0.80]], { seg: 64 }), 'paint_blue');
    add(fc, [0.20, 0.32, 0.44, 0.56, 0.68].map((k) => rev([[xe, R * k], [xe, R * k + 0.0045], [xe + 0.0035, R * k + 0.0045], [xe + 0.0035, R * k], [xe, R * k]], { seg: 32 })), 'paint_blue');
    add(fc, ringOf(8, (a) => around(cbox(xe + 0.0008, xe + 0.0046, H + R * 0.08, H + R * 0.83, -0.0028, 0.0028, 0.0006), a)), 'paint_blue');
    add(fc, disc(xe - 0.0006, xe + 0.004, R * 0.115, { ch: 0.001, seg: 28 }), 'paint_blue');
    add(fc, flatList(ringOf(4, (a) => { const [y, z] = polar(R * 1.018, a); const g = hex(0, 0.0055, 0.0055, { axis: 'y', cx: 0, cz: 0, cy: 0 }); g.rotateX(a); g.translate(x1 - 0.016, y, z); return [g]; }, Math.PI / 4)), 'fastener');
  }
  const tb = part(`terminal_box__${id}`, [x1 + L * 0.58, 0, 0], id === 'm2' ? 'terminal_box__m1' : null);
  {
    const xc = x1 + L * 0.58, yb = H + R - 0.01;
    add(tb, cbox(xc - 0.09, xc + 0.09, yb, yb + 0.022, -0.07, 0.07, 0.004), 'paint_blue');                              // adapter plate
    {
      const ring = (w, d, c) => [[-w + c, -d], [w - c, -d], [w, -d + c], [w, d - c], [w - c, d], [-w + c, d], [-w, d - c], [-w, -d + c]].map(([a, b]) => new THREE.Vector2(a, b));
      const sh = new THREE.Shape(ring(0.08, 0.06, 0.007)); sh.holes.push(new THREE.Path(ring(0.074, 0.054, 0.004).reverse()));
      const g = new THREE.ExtrudeGeometry(sh, { depth: 0.087, bevelEnabled: true, bevelThickness: 0.0012, bevelSize: 0.0012, bevelOffset: -0.0012, bevelSegments: 1 });
      g.rotateX(-Math.PI / 2); g.translate(xc, yb + 0.020, 0);
      add(tb, g, 'paint_blue');                                                                                          // box walls
      add(tb, cbox(xc - 0.045, xc + 0.045, yb + 0.021, yb + 0.044, -0.024, 0.024, 0.002), 'plastic_black');              // terminal block
      add(tb, [-0.03, 0, 0.03].flatMap((o) => [-0.011, 0.011].map((z) => cylY(yb + 0.043, yb + 0.060, 0.0032, 0.0032, { x: xc + o, z, seg: 10 }))), 'bronze');
    }
    add(tb, cbox(xc - 0.074, xc + 0.074, yb + 0.108, yb + 0.114, -0.054, 0.054, 0.002), 'rubber');                       // gasket
    add(tb, cbox(xc - 0.078, xc + 0.078, yb + 0.114, yb + 0.126, -0.058, 0.058, 0.004), 'paint_blue');                   // lid
    // cable entries: two complete glands on the +z side (one closed with a plug, one with a blind nut), the power cable's gland at the back
    const y = yb + 0.062, z0 = 0.06, ax = (x) => ({ axis: 'z', cx: x, cy: y });
    const gland = (x) => [disc(z0, z0 + 0.0022, 0.0195, { ...ax(x), ch: 0.0006, seg: 16 }), hex(z0 + 0.0022, z0 + 0.0105, 0.0178, ax(x)), rev([[z0 + 0.0105, 0], [z0 + 0.0105, 0.0138], [z0 + 0.017, 0.0138], [z0 + 0.017, 0]], { ...ax(x), seg: 16 }), hex(z0 + 0.017, z0 + 0.027, 0.0165, ax(x)), rev([[z0 + 0.027, 0], [z0 + 0.027, 0.0142], [z0 + 0.034, 0.0118, 's'], [z0 + 0.0365, 0.0090], [z0 + 0.0365, 0]], { ...ax(x), seg: 16 })];
    const front = [...gland(xc - 0.035), ...gland(xc + 0.035)];
    const back = gland(xc).map((g) => { g.translate(-xc, 0, 0); g.rotateY(Math.PI); g.translate(xc, 0, 0); return g; });
    add(tb, [...front, ...back], 'fastener');
    add(tb, [-0.035, 0.035].map((o) => disc(z0 + 0.036, z0 + 0.0385, 0.0084, { ...ax(xc + o), ch: 0.0012, seg: 18 })), 'plastic_black');
    add(tb, flatList(ringOf(4, (a, i) => boltY(xc + (i % 2 ? 1 : -1) * 0.062, yb + 0.126, (i < 2 ? 1 : -1) * 0.04, { r: 0.0065, len: 0.007 }))), 'fastener');
  }
}

// ---------------------------------------------------------------------------------------------------------
// baseplate variants: a welded frame of two steel channels (open side out) that stands on its foundation, decks with grout holes, anchor
// bolts through the lower flanges, and a low extension under the casing feet
// ---------------------------------------------------------------------------------------------------------
const Z_WEB = 0.118, Z_OUT = 0.203, Z_ANCHOR = 0.172;
/** A channel along X with its web at |z| = Z_WEB and both flanges outwards (tapered like a rolled section). */
function rail(x0, x1, s, y0, y1, { tw = 0.0075, tf = 0.0095 } = {}) {
  const w = Z_OUT - Z_WEB, h = y1 - y0;
  const pts = [[0, 0], [w, 0], [w, tf - 0.002], [tw + 0.006, tf + 0.002], [tw, tf + 0.008], [tw, h - tf - 0.008], [tw + 0.006, h - tf - 0.002], [w, h - tf + 0.002], [w, h], [0, h]];
  return prismX(pts.map(([u, v]) => [s * (Z_WEB + u), y0 + v]), x0, x1, 0.0012);
}
function baseFrame(p, y0) {
  const welds = [];
  for (const s of [-1, 1]) add(p, rail(BASE_X0, BASE_X1, s, y0, RAIL_TOP), 'paint_blue');
  // cross members between the webs: end plates, ties under the guard, decks under the motor and under the bracket foot
  const zi = Z_WEB + 0.002;
  for (const [a, b] of [[BASE_X0 + 0.004, BASE_X0 + 0.012], [BASE_X1 - 0.012, BASE_X1 - 0.004]]) add(p, cbox(a, b, y0 + 0.004, RAIL_TOP - 0.004, -zi, zi, 0.0015), 'paint_blue');
  const holes1 = [[-0.815, -0.06], [-0.815, 0.06]], holes2 = [[0.44, -0.062], [0.44, 0.062]];
  add(p, [deck(BASE_X0 + 0.010, -0.05, -zi, zi, RAIL_TOP - 0.013, 0.012, holes1), deck(0.215, BASE_X1 - 0.010, -zi, zi, RAIL_TOP - 0.013, 0.012, holes2)], 'paint_blue');
  for (const x of [-0.008, 0.170]) add(p, cbox(x - 0.026, x + 0.026, RAIL_TOP - 0.012, RAIL_TOP - 0.0002, -zi, zi, 0.002), 'paint_blue');
  for (const [hx, hz] of [...holes1, ...holes2]) {
    add(p, rev([[RAIL_TOP - 0.004, 0.0185], [RAIL_TOP - 0.004, 0.0225], [RAIL_TOP + 0.0015, 0.0225], [RAIL_TOP + 0.0015, 0.0185], [RAIL_TOP - 0.004, 0.0185]], { axis: 'y', cx: hx, cz: hz, seg: 22 }), 'paint_blue');
    add(p, disc(RAIL_TOP - 0.024, RAIL_TOP - 0.022, 0.0215, { axis: 'y', cx: hx, cz: hz, ch: 0.0005, seg: 18 }), 'rubber');                    // the hole's plug below the deck
  }
  for (const s of [-1, 1]) for (const [x, d] of [[BASE_X0 + 0.0125, 1], [BASE_X1 - 0.0125, -1]]) welds.push(bead([x, y0 + 0.008, s * (Z_WEB - 0.0005)], [x, RAIL_TOP - 0.014, s * (Z_WEB - 0.0005)]));
  // extension under the casing: a plate box with a machined pad; gussets carry the step up to the rails
  add(p, [cbox(BASE_X1 - 0.004, BASE_END, 0.030, 0.040, -Z_OUT, Z_OUT, 0.002), cbox(BASE_END - 0.010, BASE_END - 0.0005, y0, 0.034, -Z_OUT + 0.0005, Z_OUT - 0.0005, 0.0015), ...[-1, 1].map((s) => cbox(BASE_X1 - 0.004, BASE_END - 0.002, y0, 0.034, Math.min(s * (Z_OUT - 0.010), s * (Z_OUT - 0.0005)), Math.max(s * (Z_OUT - 0.010), s * (Z_OUT - 0.0005)), 0.0015))], 'paint_blue');
  add(p, [-1, 1].map((s) => cbox(0.528, 0.672, 0.0395, 0.046, Math.min(s * 0.040, s * 0.147), Math.max(s * 0.040, s * 0.147), 0.0012)), 'cast_iron');
  for (const s of [-1, 1]) {
    add(p, side([[BASE_X1 - 0.002, 0.038], [BASE_X1 + 0.085, 0.038], [BASE_X1 + 0.085, 0.046], [BASE_X1 + 0.012, RAIL_TOP - 0.006], [BASE_X1 - 0.002, RAIL_TOP - 0.006]], s * 0.189 - 0.004, s * 0.189 + 0.004, 0.0012), 'paint_blue');
    for (const o of [-0.0045, 0.0045]) welds.push(bead([BASE_X1 + 0.006, 0.0405, s * 0.189 + o], [BASE_X1 + 0.083, 0.0405, s * 0.189 + o], 0.0034));
    welds.push(bead([BASE_X1 + 0.0002, 0.0405, s * (Z_WEB + 0.012)], [BASE_X1 + 0.0002, 0.0405, s * 0.180]));
  }
  welds.push(bead([BASE_X1 - 0.002, 0.0405, -Z_WEB + 0.004], [BASE_X1 - 0.002, 0.0405, Z_WEB - 0.004]));
  // stiffeners between the channel flanges, welded
  for (const x of [-0.62, -0.34, -0.03, 0.40]) for (const s of [-1, 1]) {
    add(p, cbox(x - 0.004, x + 0.004, y0 + 0.007, RAIL_TOP - 0.007, Math.min(s * (Z_WEB + 0.005), s * (Z_OUT - 0.010)), Math.max(s * (Z_WEB + 0.005), s * (Z_OUT - 0.010)), 0.001), 'paint_blue');
    for (const o of [-0.0045, 0.0045]) welds.push(bead([x + o, y0 + 0.014, s * (Z_WEB + 0.0078)], [x + o, RAIL_TOP - 0.014, s * (Z_WEB + 0.0078)], 0.0034));
  }
  add(p, welds, 'paint_blue');
  // anchor bolts through the lower flanges and through the extension: a square bevel washer, a washer, a nut, the thread's end
  for (const x of [-0.80, -0.16, 0.30, 0.695]) for (const s of [-1, 1]) {
    const z = s * Z_ANCHOR, yl = x > 0.5 ? 0.040 : y0 + 0.0105;
    add(p, cbox(x - 0.019, x + 0.019, yl - 0.003, yl + 0.004, z - 0.019, z + 0.019, 0.001), 'fastener');
    add(p, [cylY(yl, yl + 0.030, 0.0078, 0.0070, { x, z, seg: 14 }), disc(yl + 0.004, yl + 0.007, 0.0165, { axis: 'y', cx: x, cz: z, ch: 0.0008, seg: 20 }), hex(yl + 0.007, yl + 0.020, 0.0138, { axis: 'y', cx: x, cz: z })], 'fastener');
  }
}
{
  baseFrame(part('base_frame__b1'), 0);

  const skid = part('base_frame__b2');
  // the skid: the same frame in a drip tray with a drain and four lifting lugs
  const tx0 = BASE_X0 - 0.04, tx1 = BASE_END + 0.04, zt = 0.27, yr = 0.057;
  add(skid, cbox(tx0, tx1, 0, 0.006, -zt, zt, 0.0015), 'paint_blue');
  add(skid, [cbox(tx0, tx1, 0.004, yr, -zt, -zt + 0.006, 0.0015), cbox(tx0, tx1, 0.004, yr, zt - 0.006, zt, 0.0015), cbox(tx0, tx0 + 0.006, 0.004, yr, -zt + 0.002, zt - 0.002, 0.0015), cbox(tx1 - 0.006, tx1, 0.004, yr, -zt + 0.002, zt - 0.002, 0.0015)], 'paint_blue');
  add(skid, [cbox(tx0 - 0.0, tx1, yr - 0.006, yr, -zt - 0.012, -zt + 0.004, 0.0015), cbox(tx0, tx1, yr - 0.006, yr, zt - 0.004, zt + 0.012, 0.0015)], 'paint_blue');   // rolled rim
  baseFrame(skid, 0.006);
  add(skid, [rev([[tx1 - 0.002, 0.0], [tx1 - 0.002, 0.0145], [tx1 + 0.018, 0.0145], [tx1 + 0.018, 0.0]], { axis: 'x', cy: 0.024, cz: 0.0, seg: 18 }), hex(tx1 + 0.018, tx1 + 0.030, 0.0135, { cy: 0.024 })], 'fastener'); // drain
  for (const x of [tx0 + 0.12, tx1 - 0.12]) for (const sz of [-1, 1]) {
    const sh = new THREE.Shape([[-0.034, -0.048], [0.034, -0.048], [0.026, 0.030], [-0.026, 0.030]].map(([a, b]) => new THREE.Vector2(a, b)));
    sh.holes.push(new THREE.Path().absarc(0, 0.008, 0.013, 0, Math.PI * 2, true));
    const g = new THREE.ExtrudeGeometry(sh, { depth: 0.006, bevelEnabled: true, bevelThickness: 0.002, bevelSize: 0.002, bevelOffset: -0.002, bevelSegments: 1, curveSegments: 14 });
    g.translate(x, 0.094, sz > 0 ? zt - 0.008 : -zt - 0.000);
    add(skid, g, 'paint_blue');
  }
}

// ---------------------------------------------------------------------------------------------------------
// write the document
// ---------------------------------------------------------------------------------------------------------
if (process.env.CHECK) {                                       // open or inside-out pieces (they would leak in the section view)
  for (const p of parts) p.items.forEach((it, k) => {
    if (/^guard_(mesh|inner|yellow)|nameplate/.test(it.mat)) return;
    const a = it.geo.attributes.position, key = (i) => [a.getX(i), a.getY(i), a.getZ(i)].map((v) => Math.round(v * 2e5)).join(), edges = new Map();
    let vol = 0;
    const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3();
    for (let i = 0; i < a.count; i += 3) {
      A.fromBufferAttribute(a, i); B.fromBufferAttribute(a, i + 1); C.fromBufferAttribute(a, i + 2); vol += A.dot(B.cross(C)) / 6;
      const v = [key(i), key(i + 1), key(i + 2)];
      for (let e = 0; e < 3; e++) { const p0 = v[e], p1 = v[(e + 1) % 3]; if (p0 === p1) continue; const f = p0 < p1, id = f ? `${p0}|${p1}` : `${p1}|${p0}`; edges.set(id, (edges.get(id) ?? 0) + (f ? 1 : -1)); }
    }
    const open = [...edges.values()].filter((n) => n !== 0).length;
    if (open || vol <= 0) console.log(`CHECK ${p.name} item ${k} ${it.mat}: ${open} open edges, volume ${(vol * 1e6).toFixed(1)} cm3`);
  });
}
const f32 = (a) => new Float32Array(a);
const triCount = { all: 0 };
for (const p of parts) {
  const node = doc.createNode(p.name).setTranslation(p.pivot);
  const twin = p.like && parts.find((q) => q.name === p.like);
  if (twin) { node.setMesh(twin.node.getMesh()); scene.addChild(node); p.node = node; continue; }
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
