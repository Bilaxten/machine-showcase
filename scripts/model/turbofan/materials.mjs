// Materials of the generated turbofan. `c` linear colour, `r` roughness, `me` metalness (default 1), `both` double sided, `coat` clear lacquer.
// `look` and `m` name the shader surface of the full model (src/look/surface.ts); `lite` is the same surface as plain numbers for the light model:
// mean colour and roughness, and `bake(p, n)` for whatever changes along the part (shade in the duct, dark blade roots, heat colours).
import { lerp, smooth } from './kit.mjs';

const R = (p) => Math.hypot(p[1], p[2]);
const mix = (a, b, t) => a.map((x, i) => lerp(x, b[i], t));
const heat = (t) => {
  let c = mix([0.56, 0.54, 0.51], [0.74, 0.60, 0.37], smooth(0, 0.3, t));
  c = mix(c, [0.56, 0.36, 0.20], smooth(0.3, 0.55, t)); c = mix(c, [0.27, 0.19, 0.27], smooth(0.55, 0.78, t));
  return mix(c, [0.115, 0.150, 0.265], smooth(0.78, 1, t));
};
const root = (a, b, lo = 0.16) => (p) => { const k = lerp(lo, 1, smooth(a, b, R(p))); return [k, k, k]; };
const grey = (k) => [k, k, k];
const caseHeat = (p) => heat(0.30 * smooth(0.3, 1.1, p[0]) + 0.18 * smooth(1.3, 1.7, p[0]) * (1 - smooth(1.95, 2.0, p[0])) + 0.28 * smooth(2.3, 2.9, p[0]));

/** The acoustic lining reads darker than its plain edges; the rub strip in front of the blade tips is grey-brown. */
const linerTint = (p) => {
  if (p[0] > -3.39 && p[0] < -3.01) return [0.098, 0.082, 0.074];
  const k = (p[0] > -4.72 && p[0] < -3.63) || (p[0] > -1.3 && p[0] < 1.6) ? 0.52 : 0.9;
  return [0.23 * k, 0.24 * k, 0.255 * k];
};

export const MATERIALS = {
  cowl: { c: [0.52, 0.512, 0.492], r: 0.26, me: 0, coat: 0.5, both: true, look: 'cowl' },
  coreCowl: { c: [0.30, 0.298, 0.29], r: 0.42, me: 0.25, both: true, cover: 1, look: 'core' }, // hidden in the cutaway and in x-ray
  lip: { c: [0.80, 0.795, 0.78], r: 0.19, both: true, look: 'lip' },
  liner: { c: [0.23, 0.24, 0.255], r: 0.62, me: 0.15, both: true, look: 'liner', lite: { c: [1, 1, 1], r: 0.85, me: 0, bake: linerTint } },
  bulk: { c: [0.13, 0.165, 0.14], r: 0.6, me: 0, both: true, look: 'bulk' },
  doorEdge: { c: [0.13, 0.165, 0.14], r: 0.6, me: 0, both: true, cover: 1, look: 'bulk' }, // closing faces of the aft doors: they lie in the plane of the full section
  bolt: { c: [0.62, 0.60, 0.57], r: 0.3 },
  bulkBolt: { c: [0.62, 0.60, 0.57], r: 0.3, me: 1, look: 'bulk', m: [1, 0, 0, 0] },
  spin: { c: [0.020, 0.021, 0.024], r: 0.28, me: 0, both: true, look: 'spin' },
  seam: { c: [0.055, 0.055, 0.06], r: 0.6, me: 0 },
  white: { c: [0.80, 0.77, 0.69], r: 0.45, me: 0 },
  fan: { c: [0.46, 0.455, 0.455], r: 0.34, both: true, look: 'fan', lite: { r: 0.52, me: 0.8, bake: root(0.48, 1.3, 0.2) } },
  fanEdge: { c: [0.80, 0.80, 0.79], r: 0.17, both: true, look: 'metal', m: [0, 0.45, 0.9, 0] },
  frame: { c: [0.17, 0.175, 0.185], r: 0.45, both: true, look: 'metal', m: [0.4, 0, 0, 0] },
  caseRing: { c: [0.36, 0.365, 0.375], r: 0.48, both: true, look: 'metal', m: [0.4, 0, 0, 0] },
  ogv: { c: [0.27, 0.285, 0.31], r: 0.4, both: true, look: 'metal', m: [0, 0.6, 1.5, 0], lite: { c: [0.2, 0.21, 0.23], r: 0.52 } },
  steel: { c: [0.55, 0.55, 0.555], r: 0.3, look: 'metal', m: [0.7, 0, 0, 0] },
  steelDark: { c: [0.27, 0.275, 0.29], r: 0.4, both: true, look: 'metal', m: [0.4, 0, 0, 0] },
  blades: { c: [0.60, 0.605, 0.62], r: 0.27, both: true, look: 'metal', m: [0, 0.40, 0.62, 0], lite: { bake: root(0.40, 0.62) } },
  bladesHp: { c: [0.66, 0.58, 0.45], r: 0.27, both: true, look: 'metal', m: [0, 0.36, 0.46, 2], lite: { bake: root(0.36, 0.46) } },
  drum: { c: [0.46, 0.47, 0.50], r: 0.3, both: true, look: 'metal', m: [1, 0, 0, 0] },
  drumDark: { c: [0.12, 0.122, 0.13], r: 0.4, both: true, look: 'metal', m: [0.5, 0, 0, 0] },
  drumIp: { c: [0.50, 0.53, 0.53], r: 0.28, both: true, look: 'metal', m: [1, 0, 0, 0] },
  drumHp: { c: [0.58, 0.50, 0.37], r: 0.28, both: true, look: 'metal', m: [1, 0, 0, 0] },
  drumLp: { c: [0.50, 0.46, 0.42], r: 0.3, both: true, look: 'metal', m: [1, 0, 0, 2] },
  shaft: { c: [0.80, 0.80, 0.80], r: 0.15, both: true, look: 'metal', m: [0.6, 0, 0, 0] },
  shaftIp: { c: [0.72, 0.77, 0.76], r: 0.17, both: true, look: 'metal', m: [0.6, 0, 0, 0] },
  shaftHp: { c: [0.80, 0.68, 0.46], r: 0.18, both: true, look: 'metal', m: [0.6, 0, 0, 0] },
  shellCase: { c: [0.56, 0.54, 0.51], r: 0.34, both: true, look: 'metal', m: [0.7, 0, 0, 1], lite: { c: [0.82, 0.82, 0.82], bake: caseHeat } },
  turbine: { c: [0.62, 0.50, 0.35], r: 0.3, both: true, look: 'metal', m: [0, 0.58, 0.72, 2], lite: { bake: root(0.58, 0.72) } },
  turbineLp: { c: [0.56, 0.52, 0.48], r: 0.3, both: true, look: 'metal', m: [0, 0.68, 0.98, 2], lite: { bake: root(0.68, 0.98) } },
  turbineDrum: { c: [0.42, 0.34, 0.26], r: 0.36, both: true, look: 'metal', m: [0.8, 0, 0, 2] },
  liner2: { c: [0.70, 0.54, 0.36], r: 0.38, both: true, look: 'comb', lite: { c: [0.50, 0.37, 0.25] } },
  copper: { c: [0.80, 0.42, 0.25], r: 0.26, look: 'metal' },
  brass: { c: [0.78, 0.56, 0.24], r: 0.3, look: 'metal' },
  pipe: { c: [0.62, 0.60, 0.56], r: 0.26, look: 'metal', m: [0, 0, 0, 2] },
  clip: { c: [0.16, 0.045, 0.025], r: 0.55, me: 0 },
  gearbox: { c: [0.40, 0.40, 0.385], r: 0.46, both: true, look: 'metal', m: [0, 0, 0, 0] },
  nozzle: { c: [0.5, 0.45, 0.4], r: 0.32, both: true, look: 'plug', m: [0, 0, 0, 0], lite: { c: [1, 1, 1], bake: (p) => mix(heat(0.40 + 0.34 * smooth(3.25, 3.86, p[0]) - 0.12 * smooth(3.1, 2.9, p[0])), [0.40, 0.375, 0.345], 0.5) } },
  plug: { c: [0.2, 0.2, 0.3], r: 0.32, both: true, look: 'plug', m: [1, 0, 0, 0], lite: { c: [1, 1, 1], bake: (p) => mix(heat(smooth(2.9, 3.55, p[0]) * 0.5 + 0.52 - 0.1 * smooth(4.6, 5.4, p[0])), [0.25, 0.24, 0.232], 0.74) } },
};
