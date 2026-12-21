import { BufferGeometry, Color, CylinderGeometry, DoubleSide, FrontSide, Matrix4, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, Vector3, type Object3D } from 'three';
import { addCut, CUT, wall } from './cut';
import { bar, bolts, curve, cyl, join, lathe, pipe, type P2 } from './lathe';
import { uniforms } from './surface';

/** Turned profiles of the shells (x along the axis with the inlet at -x, r from the axis), read off the model and smoothed. */
const LIP = curve([[-4.86, 2.0], [-5.0, 1.957], [-5.15, 1.932], [-5.28, 1.945], [-5.355, 1.99], [-5.392, 2.06], [-5.375, 2.13], [-5.31, 2.203], [-5.17, 2.283], [-4.99, 2.348], [-4.8, 2.402]], 6);
const OUTER: P2[] = curve([[-4.8, 2.402], [-4.53, 2.467], [-4.0, 2.555], [-3.39, 2.618], [-2.62, 2.648], [-2.01, 2.648], [-1.42, 2.62], [-0.31, 2.51], [0.38, 2.41], [1.08, 2.305], [1.74, 2.195], [2.2, 2.11], [2.55, 2.04]], 4);
const BARREL = curve([[-1.42, 2.02], [-2.0, 2.012], [-2.6, 2.0], [-3.1, 2.0], [-3.7, 2.0], [-4.3, 1.99], [-4.86, 2.0]], 3);
const DUCT = curve([[2.55, 2.022], [2.2, 2.055], [1.5, 2.09], [0.5, 2.085], [-0.6, 2.045], [-1.42, 2.02]], 3);
const SPIN = curve([[-4.5, 0], [-4.475, 0.045], [-4.36, 0.13], [-4.2, 0.225], [-4.0, 0.33], [-3.8, 0.424], [-3.64, 0.487], [-3.5, 0.52], [-3.1, 0.535], [-2.94, 0.53]], 4);
const TUBE: P2[] = [...curve([[-2.94, 0.655], [-2.8, 0.66], [-2.66, 0.6], [-2.5, 0.505], [-2.36, 0.466]], 4), [-1.2, 0.462], [0.29, 0.458]];
const COMB: P2[] = [...curve([[0.29, 0.458], [0.36, 0.5], [0.45, 0.78], [0.56, 0.94]], 5), [0.56, 1.035], [0.615, 1.035], [0.615, 0.975], ...curve([[0.62, 0.978], [0.75, 1.045], [0.98, 1.135], [1.155, 1.195]], 3), [1.155, 1.3], [1.215, 1.3]];
const TURB: P2[] = [[1.22, 1.3], [1.275, 1.3], [1.275, 1.215], ...curve([[1.28, 1.213], [1.45, 1.168], [1.7, 1.17], [1.97, 1.205]], 4), [1.97, 1.295], [2.035, 1.295], [2.035, 1.215], ...curve([[2.04, 1.215], [2.3, 1.25], [2.61, 1.275]], 3), [2.61, 1.345], [2.67, 1.345]];
const NOZZLE: P2[] = [[2.675, 1.345], [2.73, 1.345], [2.73, 1.285], ...curve([[2.74, 1.285], [2.95, 1.262], [3.3, 1.172], [3.86, 0.985]], 5)];
const NOZZLE_IN = curve([[3.86, 0.967], [3.4, 1.09], [2.95, 1.17], [2.7, 1.19]], 4);
const PLUG = curve([[2.72, 0.84], [3.0, 0.862], [3.3, 0.845], [3.7, 0.745], [4.15, 0.572], [4.65, 0.362], [5.05, 0.2], [5.33, 0.1], [5.4, 0.055], [5.415, 0]], 5);
const LINER_OUT = curve([[0.43, 0.68], [0.47, 0.79], [0.56, 0.855], [0.75, 0.88], [0.95, 0.855], [1.18, 0.76]], 4);
const LINER_IN = curve([[1.18, 0.5], [0.95, 0.445], [0.75, 0.425], [0.56, 0.44], [0.47, 0.49], [0.43, 0.58]], 4);

const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** The inlet leans: its top reaches further forward than its keel. surface.ts undoes the same lean for the joint lines. */
const rake = (v: Vector3) => { v.x -= 0.045 * v.y * (1 - smooth(-4.8, -3.02, v.x)); };
const rAt = (p: P2[], x: number) => { for (let i = 1; i < p.length; i++) { const a = p[i - 1], b = p[i]; if ((x - a[0]) * (x - b[0]) <= 0 && a[0] !== b[0]) return a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0]); } return p[0][1]; };

interface Look { c: [number, number, number]; r: number; me?: number; kind?: string; m?: [number, number, number, number]; both?: boolean; coat?: number }
const S = {
  cowl: { c: [0.52, 0.512, 0.492], r: 0.26, me: 0, kind: 'cowl', both: true, coat: 0.55 },
  lip: { c: [0.90, 0.895, 0.88], r: 0.1, kind: 'lip', both: true },
  liner: { c: [0.23, 0.24, 0.255], r: 0.62, me: 0.15, kind: 'liner', both: true },
  spin: { c: [0.020, 0.021, 0.024], r: 0.28, me: 0, kind: 'spin', both: true },
  fan: { c: [0.60, 0.61, 0.64], r: 0.34, kind: 'fan', both: true },
  ogv: { c: [0.27, 0.285, 0.31], r: 0.4, kind: 'metal', m: [0, 0.6, 1.5, 0], both: true },
  steel: { c: [0.52, 0.525, 0.54], r: 0.32, kind: 'metal', m: [0.8, 0, 0, 0] },
  steelDark: { c: [0.27, 0.275, 0.29], r: 0.4, kind: 'metal', m: [0.4, 0, 0, 0] },
  blades: { c: [0.60, 0.605, 0.62], r: 0.27, kind: 'metal', m: [0, 0.26, 0.44, 0], both: true },
  bladesHp: { c: [0.62, 0.56, 0.45], r: 0.27, kind: 'metal', m: [0, 0.17, 0.3, 2], both: true },
  drum: { c: [0.46, 0.47, 0.50], r: 0.3, kind: 'metal', m: [1, 0, 0, 0], both: true },
  shaft: { c: [0.80, 0.80, 0.80], r: 0.16, kind: 'metal', m: [0.7, 0, 0, 0], both: true },
  shell: { c: [0.56, 0.54, 0.51], r: 0.34, kind: 'metal', m: [0.7, 0, 0, 1], both: true },
  turbine: { c: [0.60, 0.50, 0.37], r: 0.32, kind: 'metal', m: [0, 0.35, 0.8, 2], both: true },
  turbineDrum: { c: [0.52, 0.42, 0.31], r: 0.34, kind: 'metal', m: [0.8, 0, 0, 2], both: true },
  liner2: { c: [0.70, 0.54, 0.36], r: 0.38, kind: 'comb', both: true },
  copper: { c: [0.80, 0.42, 0.25], r: 0.26, kind: 'metal', m: [0, 0, 0, 0] },
  brass: { c: [0.78, 0.56, 0.24], r: 0.3, kind: 'metal', m: [0, 0, 0, 0] },
  pipe: { c: [0.62, 0.60, 0.56], r: 0.26, kind: 'metal', m: [0, 0, 0, 2] },
  bulk: { c: [0.13, 0.165, 0.14], r: 0.6, me: 0, both: true },
  bolt: { c: [0.62, 0.60, 0.57], r: 0.3 },
  nozzle: { c: [0.5, 0.45, 0.4], r: 0.32, kind: 'plug', m: [0, 0, 0, 0], both: true },
  plug: { c: [0.2, 0.2, 0.3], r: 0.32, kind: 'plug', m: [1, 0, 0, 0], both: true },
} satisfies Record<string, Look>;

const made = new Map<Look, MeshStandardMaterial>();
function material(l: Look): MeshStandardMaterial {
  let m = made.get(l);
  if (!m) {
    m = l.coat ? new MeshPhysicalMaterial({ clearcoat: l.coat, clearcoatRoughness: 0.07 }) : new MeshStandardMaterial();
    m.color = new Color(...l.c); m.roughness = l.r; m.metalness = l.me ?? 1; m.side = l.both ? DoubleSide : FrontSide; m.forceSinglePass = true;
    if (l.kind) m.userData = { look: l.kind, m: l.m };
    made.set(l, m);
  }
  return m;
}

/** Which surface each mesh of the file gets. */
const MESHES: Record<string, Look> = {
  spinner_backplate: S.steelDark, fan_hub_balls: S.steel, fan_blades: S.fan, outlet_guide_vanes: S.ogv,
  casing_rings: S.steel, flange_bolt_rings: S.bolt, bleed_port_panels: S.steelDark,
  ip_front_cap: S.drum, ip_drum: S.drum, ip_blades: S.blades, lp_blades_rear: S.blades,
  hp_shaft_outer: S.turbineDrum, hp_shaft_inner: S.shaft, hp_blades: S.bladesHp, hp_blades_rear: S.bladesHp,
  fuel_manifold_rings: S.copper, lp_spacer_rings: S.turbineDrum, lp_shaft_aft_drum: S.turbineDrum, lp_turbine_drum: S.turbine,
  ip_shaft_outer: S.drum, ip_shaft_inner: S.shaft, lp_shaft: S.shaft, mid_shaft_collar: S.steel,
  pipes: S.pipe, fittings: S.brass, clip: S.steelDark, bracket: S.steelDark,
};
const REMOVE = ['inlet_top_panel', 'inlet_stripe', 'cowl_band_left', 'cowl_band_right', 'casing_tabs', 'fitting_ring', 'fan_case_liner'];

export function engineLook(root: Object3D): void {
  const by = new Map<string, Object3D>();
  root.traverse((o) => { if (o.name) by.set(o.name, o); });
  const node = (n: string) => by.get(n);
  const put = (parent: string, name: string, g: BufferGeometry, l: Look) => {
    const old = by.get(name) as Mesh | undefined;
    const m = old?.isMesh ? old : new Mesh();
    m.name = name; m.geometry = g; m.material = material(l);
    m.position.set(0, 0, 0); m.quaternion.identity(); m.scale.set(1, 1, 1); m.updateMatrix();
    if (!old?.isMesh) node(parent)?.add(m);
  };
  for (const n of REMOVE) node(n)?.removeFromParent();
  for (const [n, l] of Object.entries(MESHES)) node(n)?.traverse((o) => { const m = o as Mesh; if (m.isMesh) m.material = material(l); });
  node('turbine_hp')?.traverse((o) => { const m = o as Mesh; if (m.isMesh) m.material = material(S.turbine); });
  node('bearings')?.traverse((o) => { const m = o as Mesh; if (m.isMesh) m.material = material(S.steel); });

  // nacelle: polished lip, painted cowl, lined duct
  const cut = OUTER.findIndex((p) => p[0] >= -1.4201), front = OUTER.slice(0, cut + 1), aft = OUTER.slice(cut);
  put('nacelle_inlet', 'inlet_lip', lathe([LIP], 192, rake), S.lip);
  put('nacelle_inlet', 'inlet_skin', lathe([front], 192, rake), S.cowl);
  put('nacelle_inlet', 'inlet_inner_barrel', lathe([BARREL], 192, rake), S.liner);
  put('nacelle_aft', 'fan_cowl', lathe([aft, [[2.55, 2.04], [2.55, 2.022]]], 192), S.cowl);
  put('nacelle_aft', 'fan_duct', lathe([DUCT], 160), S.liner);
  put('nacelle_inlet', 'bulkhead_front', lathe([[[-1.42, 2.62], [-1.42, 2.02]]], 128), S.bulk);
  put('nacelle_aft', 'bulkhead_aft', lathe([[[-1.42, 2.02], [-1.42, 2.62]]], 128), S.bulk);
  put('nacelle_inlet', 'joint_bolts', join([...bolts(-1.415, 2.565, 80, 0.018, 0.03), ...bolts(-1.415, 2.085, 64, 0.018, 0.03)]), S.bolt);
  put('nacelle_aft', 'joint_bolts_aft', join([...bolts(-1.425, 2.565, 80, 0.018, 0.03), ...bolts(-1.425, 2.085, 64, 0.018, 0.03)]), S.bolt);
  const rib = (x: number, t = 0.035) => bar(x, x + t, rAt(BARREL, x) + 0.03, rAt(OUTER, x) - 0.03), ribA = (x: number) => bar(x, x + 0.035, rAt(DUCT, x) + 0.03, rAt(OUTER, x) - 0.03);
  addCut(node('nacelle_inlet'), [wall(LIP, 0.034), wall(front, 0.034), wall(BARREL, 0.05), rib(-4.83, 0.05), rib(-3.86), rib(-3.02), rib(-2.3), rib(-1.46, 0.04)], CUT.shell);
  addCut(node('nacelle_aft'), [wall(aft, 0.034), wall(DUCT, 0.04), ribA(-1.42), ribA(-0.55), ribA(0.4), ribA(1.3)], CUT.shell);

  // spinner, vanes
  put('spinner', 'spinner_cone', lathe([SPIN], 96), S.spin);
  addCut(node('spinner'), [wall(SPIN, 0.022)], CUT.lp);
  const v = node('outlet_guide_vanes');
  if (v) { const s = 1.135; v.position.y *= s; v.position.z *= s; v.scale.y *= s; v.scale.z *= s; v.updateMatrix(); } // the vanes ended 20 cm short of the duct wall
  const blades = node('fan_blades') as Mesh | undefined;
  if (blades?.isMesh) {
    blades.updateMatrix();
    // leading edge by radius: the foremost point where the mesh crosses each of 24 radii
    const g = blades.geometry, at = g.attributes.position, ix = g.index!, N = 24, le = new Array<number>(N).fill(9), p = new Vector3(), X = new Float32Array(at.count), K = new Float32Array(at.count);
    for (let i = 0; i < at.count; i++) { p.fromBufferAttribute(at, i).applyMatrix4(blades.matrix); X[i] = p.x; K[i] = ((Math.hypot(p.y, p.z) - 0.5) / 1.47) * (N - 1); }
    for (let i = 0; i < ix.count; i++) {
      const a = ix.getX(i), b = ix.getX(i % 3 === 2 ? i - 2 : i + 1), lo = Math.min(K[a], K[b]), hi = Math.max(K[a], K[b]);
      for (let k = Math.max(0, Math.ceil(lo)); k <= Math.min(N - 1, hi); k++) le[k] = Math.min(le[k], hi > lo ? X[a] + ((X[b] - X[a]) * (k - K[a])) / (K[b] - K[a]) : X[a]);
    }
    for (let i = 1; i < N; i++) if (le[i] > 8) le[i] = le[i - 1];
    for (let i = N - 2; i >= 0; i--) if (le[i] > 8) le[i] = le[i + 1];
    uniforms.uLE.value = le;
  }

  // core casings with real flanges, bolts and wall thickness
  put('core_case_front', 'compressor_casing_tube', lathe([TUBE], 96), S.shell);
  addCut(node('core_case_front'), [wall(TUBE, 0.022)], CUT.core);
  put('combustor_case', 'combustor_outer_casing', lathe([COMB], 128), S.shell);
  put('combustor_case', 'case_bolts', join([...bolts(0.548, 1.005, 44, 0.013, 0.03), ...bolts(1.147, 1.262, 60, 0.014, 0.034)]), S.bolt);
  addCut(node('combustor_case'), [wall(COMB, 0.026)], CUT.core);
  put('turbine_case', 'turbine_casing', lathe([TURB], 128), S.shell);
  put('turbine_case', 'case_bolts_aft', join([...bolts(1.283, 1.262, 60, 0.014, 0.034), ...bolts(1.962, 1.257, 56, 0.014, 0.03), ...bolts(2.602, 1.313, 64, 0.013, 0.03)]), S.bolt);
  addCut(node('turbine_case'), [wall(TURB, 0.026)], CUT.core);

  // combustor: perforated liner, 20 fuel nozzles with their feed pipes
  put('combustor', 'liner', lathe([LINER_OUT, LINER_IN, [[0.43, 0.58], [0.43, 0.68]]], 160), S.liner2);
  const noz: BufferGeometry[] = [], feed: BufferGeometry[] = [];
  const cone = new CylinderGeometry(0.045, 0.028, 0.09, 14).rotateZ(Math.PI / 2);
  for (let i = 0; i < 20; i++) {
    const a = i * 18 + 9, p = cyl(0.42, 0.63, a);
    noz.push(cone.clone().applyMatrix4(new Matrix4().makeTranslation(p.x, p.y, p.z)));
    feed.push(pipe([[0.4, 0.63, a], [0.39, 0.72, a], [0.45, 0.9, a], [0.5, 1.02, a], [0.54, 1.06, a]], 0.013, 14));
  }
  put('combustor', 'fuel_nozzles', join(noz), S.brass);
  put('combustor', 'fuel_feeds', join(feed), S.copper);
  addCut(node('combustor'), [wall(LINER_OUT, 0.018), wall(LINER_IN, 0.018)], CUT.hp);

  // exhaust: brown nozzle, dark annulus, blue-violet plug
  put('exhaust_cone', 'exhaust_plug', lathe([PLUG], 128), S.plug);
  put('exhaust_cone', 'core_nozzle', lathe([NOZZLE, [[3.86, 0.985], [3.86, 0.967]], NOZZLE_IN], 128), S.nozzle);
  put('exhaust_cone', 'nozzle_bolts', join(bolts(2.738, 1.313, 64, 0.013, 0.03)), S.bolt);
  addCut(node('exhaust_cone'), [wall(PLUG, 0.026), wall(NOZZLE, 0.022)], CUT.core);

  // pipes over the core, in bundles
  const lines: [BufferGeometry[], BufferGeometry[], BufferGeometry[]] = [[], [], []], brackets: BufferGeometry[] = [];
  const bundle = [24, 31, 37, 74, 80, 118, 125, 131, 152, 205, 214, 246, 252, 300, 307, 338];
  bundle.forEach((a, i) => {
    const r = 0.545 + 0.012 * (i % 3), rad = [0.021, 0.013, 0.016][i % 3], x0 = [-2.32, -1.95, -2.1, -1.5][i % 4], bend = i % 2 ? 9 : -8;
    lines[i % 5 === 1 ? 1 : i % 4 === 3 ? 2 : 0].push(pipe([[x0, 0.47, a], [x0 + 0.06, r, a], [x0 + 0.5, r, a], [-1.0, r, a + (i % 3 ? 0 : bend)], [-0.35, r, a + (i % 3 ? bend * 0.6 : bend)], [0.12, r, a + bend], [0.2, 0.47, a + bend]], rad, 60));
  });
  for (const [x, r] of [[-1.72, 0.57], [-0.62, 0.57]] as P2[]) brackets.push(lathe([[[x - 0.018, r - 0.055], [x - 0.018, r - 0.03], [x + 0.018, r - 0.03], [x + 0.018, r - 0.055]]], 96));
  put('accessories', 'pipe_runs', join(lines[0]), S.pipe);
  put('accessories', 'pipe_copper', join(lines[1]), S.copper);
  put('accessories', 'pipe_dark', join(lines[2]), S.steelDark);
  put('accessories', 'pipe_bands', join(brackets), S.steel);
  const hot: BufferGeometry[] = [];
  for (let i = 0; i < 12; i++) { const a = i * 30 + 12, r = 1.33; hot.push(pipe([[0.72, 1.03, a], [0.76, r - 0.07, a], [1.0, r, a + 2], [1.15, r + 0.02, a + 4]], 0.017, 26)); }
  put('combustor_case', 'bleed_pipes', join(hot), S.pipe);
  const act: BufferGeometry[] = [];
  for (const [x, r] of [[1.42, 1.225], [1.52, 1.215], [1.62, 1.215], [1.72, 1.22], [1.82, 1.235], [2.14, 1.27], [2.26, 1.285], [2.38, 1.3], [2.5, 1.31]] as P2[]) act.push(pipe(Array.from({ length: 25 }, (_, k): [number, number, number] => [x, r, k * 14.4]), 0.016, 120));
  put('turbine_case', 'cooling_rings', join(act), S.pipe); // clearance-control air rings
}

/** Colour of the flat faces the rig paints on solid cut parts; null = thin shell, its section is a strip of its own. */
export const engineCap = (m: Mesh, part: string, spool?: string): string | null => {
  if (/^nacelle|_case$|core_case_front|exhaust|accessories|spinner/.test(part) || /liner|fuel|cut_face/.test(m.name)) return null;
  return part === 'compressor_ip' ? CUT.ip : spool === 'lp' ? CUT.lp : spool === 'hp' ? CUT.hp : CUT.fixed;
};
