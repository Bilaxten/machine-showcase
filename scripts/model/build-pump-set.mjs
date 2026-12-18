#!/usr/bin/env node
// Builds the "pump set" showcase model (an end-suction centrifugal pump driven by an electric motor on a baseplate) from
// code, so the whole model is original work with no third-party geometry, and writes a raw GLB for scripts/optimize-model.mjs.
//
//   node scripts/model/build-pump-set.mjs <raw-out.glb>
//   node scripts/optimize-model.mjs <raw-out.glb> pump-set
//
// Units are metres, +Y is up, the shaft runs along +X at height SHAFT_H (suction end at +X, motor at -X), the floor is y = 0.
// Every product.json part is its own node. Node origin = pivot: rotating parts (impeller, shaft, coupling) sit on the shaft
// axis, all other nodes sit at the origin. Configurator variants are separate nodes named `<part>__<choice>` (motor frame size,
// baseplate type); the paint finish is KHR_materials_variants (paint_blue / paint_green / paint_grey).
import { ColorUtils, Document, NodeIO } from '@gltf-transform/core';
import { KHRMaterialsVariants, ALL_EXTENSIONS } from '@gltf-transform/extensions';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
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
const BW = 0.062;                      // volute section semi-axis (axial)
const BASE_X0 = -0.86, BASE_X1 = 0.52; // baseplate length
// motor frames: 4-pole IEC frames 132S / 132M / 160M (shaft height is kept by pads under the feet)
export const MOTORS = {
  m1: { kw: 5.5, R: 0.126, L: 0.36, fan: 0.11 },
  m2: { kw: 7.5, R: 0.126, L: 0.43, fan: 0.11 },
  m3: { kw: 11, R: 0.158, L: 0.53, fan: 0.135 },
};
const MOTOR_DE = -0.085;               // drive-end face of the motor body

// ---- materials -----------------------------------------------------------------------------------------
const MATS = {
  paint_blue: { c: '#17498a', m: 0.15, r: 0.42 },
  paint_green: { c: '#15613c', m: 0.15, r: 0.42 },
  paint_grey: { c: '#80888f', m: 0.15, r: 0.42 },
  steel_machined: { c: '#b4bac2', m: 1, r: 0.34 },
  cast_iron: { c: '#4b4f56', m: 0.65, r: 0.5 },
  steel_zinc: { c: '#8e959d', m: 0.9, r: 0.46 },
  bronze: { c: '#b58b45', m: 1, r: 0.38 },
  rubber: { c: '#1c1e21', m: 0, r: 0.8 },
  fastener: { c: '#6f757c', m: 1, r: 0.4 },
  plastic_black: { c: '#202226', m: 0, r: 0.55 },
  guard_yellow: { c: '#d9a000', m: 0.1, r: 0.5, double: true },
};

// ---- geometry helpers ----------------------------------------------------------------------------------
const rot = (g, f) => { f(g); return g; };
/** Cylinder or cone along X from x0 (radius r0) to x1 (radius r1), axis at (y, z). */
const cylX = (x0, x1, r0, r1 = r0, { y = H, z = 0, seg = 40, open = false } = {}) =>
  rot(new THREE.CylinderGeometry(r1, r0, x1 - x0, seg, 1, open), (g) => { g.rotateZ(-Math.PI / 2); g.translate((x0 + x1) / 2, y, z); });
/** Cylinder along Y from y0 to y1, axis at (x, z). */
const cylY = (y0, y1, r0, r1 = r0, { x = 0, z = 0, seg = 32 } = {}) =>
  rot(new THREE.CylinderGeometry(r1, r0, y1 - y0, seg), (g) => g.translate(x, (y0 + y1) / 2, z));
/** Surface of revolution about the shaft axis from [x, r] points. */
const latheX = (pts, { y = H, z = 0, seg = 48 } = {}) =>
  rot(new THREE.LatheGeometry(pts.map(([x, r]) => new THREE.Vector2(r, x)), seg), (g) => { g.rotateZ(-Math.PI / 2); g.translate(0, y, z); });
const box = (x0, x1, y0, y1, z0, z1, round = 0) =>
  rot(round ? new RoundedBoxGeometry(x1 - x0, y1 - y0, z1 - z0, 2, round) : new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), (g) => g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2));
/** Rotates a geometry about the shaft axis. */
const around = (g, a, y = H) => { g.translate(0, -y, 0); g.rotateX(a); g.translate(0, y, 0); return g; };
const ringOf = (n, make, a0 = 0) => Array.from({ length: n }, (_, i) => make(a0 + (i / n) * Math.PI * 2, i));
/** Hex bolt head along X pointing toward `dir` (+1 / -1), at radius rr and angle a around the shaft axis. */
const boltX = (x, dir, rr, a, { r = 0.009, len = 0.014, y = H } = {}) => around(cylX(x, x + dir * len, r, r, { y: y + rr, z: 0, seg: 6 }), a, y);

// ---- model assembly ------------------------------------------------------------------------------------
const doc = new Document();
doc.getRoot().getAsset().generator = 'machine-showcase build-pump-set.mjs';
doc.getRoot().getAsset().copyright = 'Original model, MIT licence (machine-showcase)';
const buffer = doc.createBuffer();
const scene = doc.createScene('pump-set');
const variantsExt = doc.createExtension(KHRMaterialsVariants);
const mats = {};
for (const [name, d] of Object.entries(MATS)) {
  mats[name] = doc.createMaterial(name).setBaseColorFactor(ColorUtils.hexToFactor(parseInt(d.c.slice(1), 16), [0, 0, 0, 1])).setMetallicFactor(d.m).setRoughnessFactor(d.r).setDoubleSided(!!d.double);
}
const PAINTS = ['paint_blue', 'paint_green', 'paint_grey'];
const variants = Object.fromEntries(['finish-blue', 'finish-green', 'finish-grey'].map((n) => [n, variantsExt.createVariant(n)]));

const parts = []; // { name, pivot, items: [{ geo, mat }], node }
function part(name, pivot = [0, 0, 0]) { const p = { name, pivot, items: [] }; parts.push(p); return p; }
const add = (p, geo, mat) => { p.items.push({ geo: Array.isArray(geo) ? mergeGeometries(geo.map(clean), false) : clean(geo), mat }); return p; };
/** Position + normal only, non-indexed, so every piece merges (the optimize step welds it again). */
function clean(g) {
  const o = g.index ? g.toNonIndexed() : g.clone();
  for (const k of Object.keys(o.attributes)) if (k !== 'position' && k !== 'normal') o.deleteAttribute(k);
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

// ---------------------------------------------------------------------------------------------------------
// pump end
// ---------------------------------------------------------------------------------------------------------
const volute = part('volute_casing');
{
  const nS = 72, nT = 28;
  const sec = (s, t) => {
    const A = A0 + (A1 - A0) * s;
    const a = Math.PI / 2 + s * Math.PI * 2;            // the spiral ends (and starts) at the top, at the discharge
    const rc = RIN + A + (s > 0.97 ? 0 : 0);
    const ox = BW * Math.cos(t), oy = A * Math.sin(t);
    const rr = rc + oy;
    return [X_PUMP + ox, H + rr * Math.cos(a), rr * Math.sin(a)];
  };
  add(volute, grid(nS, nT, (u, v) => sec(u, v * Math.PI * 2), { flip: true }), 'paint_blue');
  // end caps of the spiral (tongue and discharge section) so the open ends are closed
  for (const s of [0, 1]) {
    const a = Math.PI / 2 + s * Math.PI * 2, A = A0 + (A1 - A0) * s, rc = RIN + A;
    const c = [X_PUMP, H + rc * Math.cos(a), rc * Math.sin(a)];
    const pos = [...c], idx = [];
    for (let j = 0; j < nT; j++) { pos.push(...sec(s, (j / nT) * Math.PI * 2)); idx.push(0, 1 + j, 1 + ((j + 1) % nT)); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    add(volute, g, 'paint_blue');
  }
  // front wall (around the suction eye) and the suction nozzle
  add(volute, latheX([[X_PUMP + BW + 0.002, 0.052], [X_PUMP + BW + 0.002, RIN + 0.012], [X_PUMP + BW - 0.012, RIN + 0.034]]), 'paint_blue');
  add(volute, cylX(X_PUMP + BW - 0.004, 0.80, 0.066, 0.056, { seg: 40 }), 'paint_blue');
  // discharge nozzle (vertical, DN50 class) and its collar
  const yTop = H + RIN + 2 * A1;
  add(volute, cylY(yTop - 0.04, 0.585, 0.047, 0.040, { x: X_PUMP, seg: 36 }), 'paint_blue');
  add(volute, cylY(yTop - 0.012, yTop + 0.012, 0.062, 0.062, { x: X_PUMP, seg: 36 }), 'paint_blue');
  // rim ring where the cover bolts on
  add(volute, cylX(X_PUMP - BW - 0.004, X_PUMP - BW + 0.012, RIN + 0.07, RIN + 0.07, { seg: 56 }), 'paint_blue');
  // drain boss at the bottom
  add(volute, cylY(H - RIN - 2 * A1 + 0.005, H - RIN - 2 * A1 - 0.018, 0.016, 0.016, { x: X_PUMP, seg: 16 }), 'cast_iron');
}

const suctionFlange = part('suction_flange');
{
  const x0 = 0.80, t = 0.022;
  add(suctionFlange, cylX(x0 - t, x0, 0.100, 0.100, { seg: 56 }), 'cast_iron');
  add(suctionFlange, cylX(x0, x0 + 0.004, 0.066, 0.066, { seg: 40 }), 'steel_machined');
  add(suctionFlange, ringOf(8, (a) => boltX(x0 - t, -1, 0.080, a)).concat(ringOf(8, (a) => boltX(x0, 1, 0.080, a, { len: 0.012 }))), 'fastener');
}
const dischargeFlange = part('discharge_flange');
{
  const yt = H + RIN + 2 * A1 + 0.035 + 0.003; // flange sits at the top of the nozzle
  const y1 = 0.62;
  void yt;
  add(dischargeFlange, cylY(y1 - 0.022, y1, 0.082, 0.082, { x: X_PUMP, seg: 48 }), 'cast_iron');
  add(dischargeFlange, cylY(y1, y1 + 0.004, 0.047, 0.047, { x: X_PUMP, seg: 36 }), 'steel_machined');
  const bolt = (a, dy) => rot(cylY(0, 0.014, 0.008, 0.008, { seg: 6 }), (g) => g.translate(X_PUMP + 0.063 * Math.cos(a), dy, 0.063 * Math.sin(a)));
  add(dischargeFlange, ringOf(4, (a) => bolt(a, y1 - 0.022 - 0.014), Math.PI / 4).concat(ringOf(4, (a) => bolt(a, y1 + 0.004), Math.PI / 4)), 'fastener');
}

const impeller = part('impeller', [X_PUMP - 0.012, H, 0]);
{
  const xb = X_PUMP - 0.056, xf = X_PUMP + 0.012, t = 0.006;
  add(impeller, latheX([[xb, 0.030], [xb, 0.100], [xb + t, 0.100], [xb + t, 0.030]]), 'bronze');                       // back shroud
  add(impeller, latheX([[xf, 0.062], [xf, 0.100], [xf + t, 0.100], [xf + t, 0.058], [xf + 0.036, 0.047], [xf + 0.036, 0.040], [xf + t - 0.004, 0.050]]), 'bronze'); // front shroud with the eye
  add(impeller, cylX(xb - 0.018, xb + 0.04, 0.030, 0.032, { seg: 32 }), 'bronze');                                      // hub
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
  add(cover, latheX([[x1 - 0.030, 0.062], [x1 - 0.030, 0.088], [x1 - 0.012, 0.100], [x1 - 0.010, RIN + 0.07 + 0.012], [x1 + 0.016, RIN + 0.07 + 0.012], [x1 + 0.016, 0.100]], { seg: 56 }), 'cast_iron');
  add(cover, cylX(x1 - 0.072, x1 - 0.030, 0.052, 0.058, { seg: 36 }), 'cast_iron');                   // stuffing box / seal housing
  add(cover, ringOf(8, (a) => boltX(x1 - 0.010 + 0.0, -1, RIN + 0.07 - 0.0, a, { r: 0.011, len: 0.016 })), 'fastener');
}

// ---------------------------------------------------------------------------------------------------------
// power end: bearing bracket, shaft, coupling, guard
// ---------------------------------------------------------------------------------------------------------
const bracket = part('bearing_bracket');
{
  const xc = X_PUMP - BW - 0.004 - 0.072;      // where the seal housing ends (0.466)
  add(bracket, latheX([[xc, 0.100], [0.40, 0.092], [0.31, 0.080], [0.31, 0.074]], { seg: 40 }), 'paint_blue');   // lantern
  add(bracket, cylX(0.20, 0.31, 0.082, 0.082, { seg: 36 }), 'paint_blue');                                      // bearing housing
  add(bracket, cylX(0.195, 0.205, 0.088, 0.088, { seg: 36 }), 'cast_iron');                                     // end cap
  add(bracket, box(0.225, 0.28, H + 0.075, H + 0.092, -0.02, 0.02, 0.004), 'cast_iron');                          // grease nipple pad
  // support foot under the bracket
  add(bracket, box(0.30, 0.44, RAIL_TOP, H - 0.05, -0.07, 0.07, 0.006), 'paint_blue');
  add(bracket, box(0.285, 0.455, RAIL_TOP, RAIL_TOP + 0.014, -0.10, 0.10, 0.004), 'paint_blue');
  // ribs from the foot to the lantern
  add(bracket, [box(0.34, 0.40, H - 0.08, H - 0.02, -0.075, -0.063), box(0.34, 0.40, H - 0.08, H - 0.02, 0.063, 0.075)], 'paint_blue');
}

const shaft = part('shaft', [0.36, H, 0]);
add(shaft, latheX([[0.105, 0.018], [0.105, 0.020], [0.20, 0.020], [0.20, 0.026], [0.50, 0.026], [0.50, 0.030], [X_PUMP - 0.045, 0.030], [X_PUMP - 0.045, 0.022], [X_PUMP - 0.03, 0.022]], { seg: 28 }), 'steel_machined');

const coupling = part('coupling', [0.07, H, 0]);
{
  add(coupling, cylX(-0.03, 0.045, 0.048, 0.048, { seg: 40 }), 'steel_machined');
  add(coupling, cylX(0.045, 0.07, 0.056, 0.056, { seg: 40 }), 'rubber');                                         // elastomer element
  add(coupling, ringOf(6, (a) => around(box(0.045, 0.07, H + 0.055, H + 0.066, -0.012, 0.012), a)), 'rubber');
  add(coupling, cylX(0.07, 0.145, 0.048, 0.048, { seg: 40 }), 'steel_machined');
  add(coupling, ringOf(4, (a) => around(cylY(0, 0.012, 0.006, 0.006, { x: -0.005, seg: 8 }).translate(0, H + 0.048, 0), a)).concat(ringOf(4, (a) => around(cylY(0, 0.012, 0.006, 0.006, { x: 0.115, seg: 8 }).translate(0, H + 0.048, 0), a))), 'fastener'); // set screws
}

const guard = part('coupling_guard');
{
  const x0 = -0.065, x1 = 0.205, R = 0.098;
  // sheet-metal cover over the coupling: half tube plus two end plates and two side skirts down to the baseplate
  const top = new THREE.CylinderGeometry(R, R, x1 - x0, 40, 1, true, -0.9 * Math.PI, 0.8 * Math.PI);
  top.rotateZ(-Math.PI / 2); top.translate((x0 + x1) / 2, H, 0);
  const zs = R * Math.sin(0.4 * Math.PI), ys = H + R * Math.cos(0.4 * Math.PI);
  add(guard, top, 'guard_yellow');
  for (const s of [-1, 1]) add(guard, box(x0, x1, RAIL_TOP + 0.01, ys, s * zs - 0.0015, s * zs + 0.0015), 'guard_yellow');
  for (const x of [x0, x1 - 0.002]) add(guard, box(x, x + 0.002, H + 0.03, H + R - 0.002, -zs * 0.7, zs * 0.7), 'guard_yellow');
  add(guard, box(x0 - 0.01, x1 + 0.01, RAIL_TOP, RAIL_TOP + 0.012, -zs - 0.03, zs + 0.03, 0.003), 'steel_zinc');   // mounting flange
}

// ---------------------------------------------------------------------------------------------------------
// drive end variants: motor frame, fan cover, terminal box
// ---------------------------------------------------------------------------------------------------------
for (const [id, m] of Object.entries(MOTORS)) {
  const { R, L, fan } = m;
  const x1 = MOTOR_DE - L;                         // non-drive end of the stator frame
  const motor = part(`motor__${id}`);
  add(motor, cylX(x1, MOTOR_DE, R, R, { seg: 56 }), 'paint_blue');
  // cooling fins
  add(motor, ringOf(28, (a) => around(box(x1 + 0.02, MOTOR_DE - 0.02, H + R - 0.004, H + R + 0.014, -0.0055, 0.0055), a)), 'paint_blue');
  // drive-end shield with the bearing boss and the shaft stub
  add(motor, cylX(MOTOR_DE, MOTOR_DE + 0.045, R * 0.96, R * 0.9, { seg: 56 }), 'paint_blue');
  add(motor, cylX(MOTOR_DE + 0.045, MOTOR_DE + 0.06, 0.056, 0.05, { seg: 36 }), 'cast_iron');
  add(motor, cylX(MOTOR_DE + 0.06, 0.03, 0.019, 0.019, { seg: 24 }), 'steel_machined');
  // non-drive end shield
  add(motor, cylX(x1 - 0.03, x1, R * 0.9, R * 0.96, { seg: 56 }), 'paint_blue');
  // feet: two rails each side on shim pads down to the baseplate rails
  for (const s of [-1, 1]) {
    add(motor, box(x1 + 0.04, MOTOR_DE - 0.02, RAIL_TOP + 0.014, H - R * 0.55, s * (R * 0.86) - 0.04, s * (R * 0.86) + 0.04, 0.004), 'paint_blue');
    add(motor, box(x1 + 0.02, MOTOR_DE, RAIL_TOP, RAIL_TOP + 0.014, s * (R * 0.86) - 0.06, s * (R * 0.86) + 0.06, 0.003), 'steel_zinc');
  }
  // lifting eye
  add(motor, rot(new THREE.TorusGeometry(0.018, 0.005, 8, 18), (g) => { g.rotateY(Math.PI / 2); g.translate(x1 + L * 0.35, H + R + 0.026, 0); }), 'steel_zinc');
  const fc = part(`fan_cover__${id}`);
  {
    const xe = x1 - 0.03;
    add(fc, latheX([[xe, R * 0.88], [xe - fan * 0.55, R * 0.92], [xe - fan * 0.9, R * 0.82], [xe - fan, R * 0.5], [xe - fan, 0.0]], { seg: 56 }), 'paint_blue');
    // vent slots as raised ribs around the cowl
    add(fc, ringOf(16, (a) => around(box(xe - fan * 0.86, xe - fan * 0.1, H + R * 0.86, H + R * 0.9 + 0.006, -0.008, 0.008), a)), 'paint_blue');
    add(fc, cylX(xe - fan - 0.012, xe - fan, 0.03, 0.03, { seg: 24 }), 'cast_iron');
  }
  const tb = part(`terminal_box__${id}`);
  {
    const xc = x1 + L * 0.55, yb = H + R - 0.01;
    add(tb, box(xc - 0.085, xc + 0.085, yb, yb + 0.11, -0.065, 0.065, 0.008), 'paint_blue');
    add(tb, box(xc - 0.075, xc + 0.075, yb + 0.11, yb + 0.122, -0.055, 0.055, 0.004), 'plastic_black');          // lid
    add(tb, [cylZ(xc - 0.035, yb + 0.05, 0.065, 0.085), cylZ(xc + 0.035, yb + 0.05, 0.065, 0.085)], 'rubber');  // cable glands
    add(tb, ringOf(4, (a, i) => rot(cylY(0, 0.008, 0.006, 0.006, { seg: 6 }), (g) => g.translate(xc + (i % 2 ? 1 : -1) * 0.065, yb + 0.122, (i < 2 ? 1 : -1) * 0.045))), 'fastener');
  }
}
function cylZ(x, y, z0, z1) { return rot(new THREE.CylinderGeometry(0.014, 0.014, z1 - z0, 14), (g) => { g.rotateX(Math.PI / 2); g.translate(x, y, (z0 + z1) / 2); }); }

// ---------------------------------------------------------------------------------------------------------
// baseplate variants
// ---------------------------------------------------------------------------------------------------------
const railAt = (p, z, y0 = 0.02) => add(p, box(BASE_X0, BASE_X1, y0, RAIL_TOP, z - 0.04, z + 0.04, 0.006), 'paint_blue');
{
  const plate = part('base_frame__b1');
  for (const z of [-0.15, 0.15]) railAt(plate, z, 0);
  for (const x of [-0.78, -0.45, -0.1, 0.25, 0.46]) add(plate, box(x - 0.025, x + 0.025, 0.0, RAIL_TOP - 0.01, -0.15, 0.15, 0.004), 'paint_blue');
  // motor pad
  add(plate, [box(-0.70, -0.04, RAIL_TOP - 0.004, RAIL_TOP + 0.002, -0.19, 0.19)], 'steel_zinc');
  // anchor-bolt ears
  for (const x of [-0.80, 0.44]) for (const z of [-0.19, 0.19]) add(plate, cylY(0, 0.012, 0.022, 0.022, { x, z, seg: 18 }), 'steel_zinc');

  const skid = part('base_frame__b2');
  // the skid: a drip tray under the rails with a drain, and lifting lugs
  add(skid, box(BASE_X0 - 0.04, BASE_X1 + 0.04, 0.0, 0.03, -0.27, 0.27, 0.004), 'paint_blue');
  add(skid, [box(BASE_X0 - 0.04, BASE_X1 + 0.04, 0.03, 0.075, -0.27, -0.255), box(BASE_X0 - 0.04, BASE_X1 + 0.04, 0.03, 0.075, 0.255, 0.27), box(BASE_X0 - 0.04, BASE_X0 - 0.025, 0.03, 0.075, -0.27, 0.27), box(BASE_X1 + 0.025, BASE_X1 + 0.04, 0.03, 0.075, -0.27, 0.27)], 'paint_blue');
  for (const z of [-0.15, 0.15]) railAt(skid, z, 0.03);
  for (const x of [-0.78, -0.45, -0.1, 0.25, 0.46]) add(skid, box(x - 0.025, x + 0.025, 0.03, RAIL_TOP - 0.01, -0.15, 0.15, 0.004), 'paint_blue');
  add(skid, [box(-0.70, -0.04, RAIL_TOP - 0.004, RAIL_TOP + 0.002, -0.19, 0.19)], 'steel_zinc');
  add(skid, cylX(BASE_X1 + 0.04, BASE_X1 + 0.085, 0.02, 0.02, { y: 0.045, z: 0.0, seg: 18 }), 'cast_iron'); // drain
  for (const x of [BASE_X0 + 0.1, BASE_X1 - 0.1]) for (const z of [-0.255, 0.255]) add(skid, rot(new THREE.TorusGeometry(0.03, 0.008, 8, 20), (g) => { g.translate(x, 0.085, z); }), 'steel_zinc'); // lifting lugs
  add(skid, ringOf(4, (a, i) => cylY(0.0, 0.012, 0.02, 0.02, { x: i < 2 ? BASE_X0 - 0.02 : BASE_X1 + 0.02, z: i % 2 ? 0.25 : -0.25, seg: 14 })), 'steel_zinc');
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
  for (const it of p.items) { const l = byMat.get(it.mat) ?? []; l.push(it.geo); byMat.set(it.mat, l); }
  for (const [matName, geos] of byMat) {
    const g = geos.length > 1 ? mergeGeometries(geos, false) : geos[0];
    g.translate(-p.pivot[0], -p.pivot[1], -p.pivot[2]);
    const prim = doc.createPrimitive()
      .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(f32(g.attributes.position.array)).setBuffer(buffer))
      .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(f32(g.attributes.normal.array)).setBuffer(buffer))
      .setMaterial(mats[matName]);
    triCount.all += g.attributes.position.count / 3;
    if (matName === 'paint_blue') {
      const list = variantsExt.createMappingList();
      PAINTS.forEach((pm, i) => list.addMapping(variantsExt.createMapping().setMaterial(mats[pm]).addVariant(variants[['finish-blue', 'finish-green', 'finish-grey'][i]])));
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
