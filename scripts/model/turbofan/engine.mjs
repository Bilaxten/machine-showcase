// The turbofan, defined once: every wall is an outer line and a thickness, every rotor a disc with blades, every pipe a path. From this one
// definition come the full model, the light model (fewer steps, same lines, so both have the same outline) and the coloured faces of the cutaway.
//
// Layout after the Rolls-Royce Trent XWB-84: fan 22 blades; three shafts (fan + 6 turbine stages, 8 compressor + 2 turbine stages, 6 + 1);
// 20 fuel nozzles. 1 unit = 0.761 m (fan 3.00 m). Radii and stage positions are read off published cutaway pictures, not Rolls-Royce data.
import { Vector3 } from 'three';
import { RAD, arcBox, between, bezier, blade, bolts, flat, flip, inset, lathe, lerp, normals, pipe, pipeAt, polar, rAt, ringOf, row, smooth, spline, strip, studs, turned, wound } from './kit.mjs';

/** The inlet leans: its top reaches further forward than its keel. src/look/surface.ts and cut.ts undo and repeat the same lean. */
export const rake = (v) => { v[0] -= 0.045 * v[1] * (1 - smooth(-4.8, -3.7, v[0])); };

export function buildEngine(quality = 'full') {
  const full = quality === 'full';
  const seg = (n) => (full ? n : n >= 160 ? 96 : n >= 128 ? 64 : n >= 96 ? 36 : n >= 50 ? 24 : Math.max(8, Math.round(n / 2)));
  const st = (n, lite = 1) => (full ? n : lite); // steps between two points of a line
  const groups = new Map();
  let cur;
  const part = (name) => { cur = { name, meshes: new Map(), cuts: [], doors: [] }; groups.set(name, cur); };
  /** Adds geometry to a mesh of the current part. One mesh has one material. */
  const put = (mesh, material, ...list) => {
    const m = cur.meshes.get(mesh) ?? { material, geos: [] };
    for (const g of list.flat()) if (g.i.length) m.geos.push(wound(g) ? g : flip(g));
    cur.meshes.set(mesh, m);
  };
  /** A coloured section face between two lines of equal length. */
  const cut = (color, a, b, raked = 0) => cur.cuts.push({ c: color, a, b, k: raked });
  const wallCut = (color, line, t, raked) => cut(color, line, inset(line, t), raked);
  /** A turned wall: outside, inside and both ends, plus its section face. */
  const shell = (mesh, material, line, t, n, color, warp, face = t) => { // `face`: how thick the wall is drawn in the section (a thin sheet would be a hairline)
    const inn = inset(line, t).reverse();
    put(mesh, material, lathe([full ? [...line, ...inn, line[0]] : line], seg(n), warp)); // light model: one skin, drawn from both sides
    if (color) wallCut(color, line, face, warp ? 1 : 0);
  };
  /** A turned solid given by stations [r, half width] from the rim to the bore, centred on x. */
  const disc = (mesh, material, x, s, n, color) => {
    const left = s.map(([r, h]) => [x - h, r]), right = s.map(([r, h]) => [x + h, r]);
    put(mesh, material, full ? lathe([[...left].reverse().concat(right, [left[left.length - 1]])], seg(n)) : lathe([[[x, s[s.length - 1][0]], [x, s[0][0]]]], 24));
    if (color) cut(color, left, right);
  };
  const rotorDisc = (rim, half, bore, web, cob) => [[rim, half], [rim - 0.022, half], [rim - 0.04, web], [bore + 0.055, web * 1.2], [bore + 0.03, cob], [bore, cob]];
  /** Two rings bolted together at x, standing `h` out of a wall of radius r. */
  const flange = (mesh, x, r, h, n, bolt = 0.011, w = 0.026) => {
    if (!full) { put(mesh, 'steel', lathe([[[x - w, r], [x - w, r + h], [x + w, r + h], [x + w, r]]], 36)); return; }
    put(mesh, 'steel', lathe([[[x - w, r - 0.004], [x - w, r + h], [x - 0.0015, r + h], [x - 0.0015, r + h - 0.006], [x + 0.0015, r + h - 0.006], [x + 0.0015, r + h], [x + w, r + h], [x + w, r - 0.004]]], seg(96)));
    put(`${mesh}_bolts`, 'bolt', bolts(x + w, r + h * 0.55, n, bolt, 0.013, 1), bolts(x - w, r + h * 0.55, n, bolt * 0.8, 0.016, -1));
  };

  // ---- nacelle ------------------------------------------------------------------------------------------------------------------------
  const XH = -5.392, RH = 2.075; // the foremost ring of the lip; inside and outside meet there with the same curvature (15 = b / a²)
  const LIP_OUT = bezier([XH, RH], [XH, RH + 0.15], [XH + 0.3375, 2.402 - 0.245 * (0.592 - 0.3375)], [-4.8, 2.402], st(22, 8));
  const LIP_IN = bezier([-4.98, 1.922], [XH + 0.135, 1.922], [XH, RH - 0.095], [XH, RH], st(16, 6));
  const LIP = [...LIP_IN, ...LIP_OUT.slice(1)];
  const OUTER = spline([[-4.8, 2.402], [-4.5, 2.471], [-4.0, 2.557], [-3.4, 2.622], [-2.7, 2.65], [-2.0, 2.647], [-1.42, 2.618], [-0.5, 2.533], [0.4, 2.413], [1.3, 2.267], [2.0, 2.143], [2.55, 2.04]], st(5, 2));
  const BARREL = spline([[-4.98, 1.922], [-4.7, 1.936], [-4.3, 1.96], [-3.9, 1.98], [-3.5, 1.986], [-2.9, 1.988], [-2.4, 2.0], [-1.9, 2.01], [-1.42, 2.02]], st(3, 1));
  const DUCT = spline([[-1.42, 2.02], [-0.6, 2.045], [0.5, 2.085], [1.5, 2.09], [2.2, 2.055], [2.55, 2.018]], st(4, 2));
  const rev = (l) => [...l].reverse(), SPLIT = -1.42, FAN_CASE = -3.62;
  const front = between(OUTER, -4.8, SPLIT), aft = between(OUTER, SPLIT, 2.55), acoustic = between(BARREL, -4.98, FAN_CASE), fanCase = between(BARREL, FAN_CASE, SPLIT);
  const rib = (x, inner, t = 0.04) => cut('shell', [[x, rAt(OUTER, x) - 0.044], [x + t, rAt(OUTER, x + t) - 0.044]], [[x, rAt(inner, x) + 0.044], [x + t, rAt(inner, x + t) + 0.044]], x < -3.7 ? 1 : 0);

  part('nacelle_inlet');
  put('inlet_lip', 'lip', lathe([LIP], seg(192), rake));
  put('inlet_skin', 'cowl', lathe([front], seg(192), rake));
  // the light model has no shader to draw joints and bands with: thin strips and extra rings of points stand in for them
  const on = (line, xs) => xs.map((x) => [x, rAt(line, x)]);
  const seam = (x) => { if (!full) put('seams', 'seam', lathe([on(OUTER, [x - 0.0075, x + 0.0075]).map(([q, r]) => [q, r + 0.003])], seg(192), rake)); };
  put('inlet_inner_barrel', 'liner', lathe([rev(full ? acoustic : on(BARREL, [-4.98, -4.73, -4.71, -4.3, -3.64, FAN_CASE]))], seg(192), rake));
  put('fan_case_liner', 'liner', lathe([rev(full ? fanCase : on(BARREL, [FAN_CASE, -3.4, -3.385, -3.015, -3, -2.3, SPLIT]))], seg(192)));
  seam(-3.02);
  put('bulkhead_front', 'bulk', lathe([[[SPLIT, 2.612], [SPLIT, 2.024]]], seg(96)));
  if (full) put('joint_bolts', 'bulkBolt', bolts(SPLIT, 2.565, 96, 0.016, 0.02, 1), bolts(SPLIT, 2.075, 80, 0.016, 0.02, 1));
  wallCut('shell', LIP, 0.046, 1); wallCut('shell', front, 0.046, 1); wallCut('shell', rev(acoustic), 0.054, 1); wallCut('shell', rev(fanCase), 0.054);
  rib(-4.83, BARREL, 0.05); rib(-3.9, BARREL); rib(-3.06, BARREL); rib(-2.3, BARREL); rib(-1.45, BARREL);

  part('nacelle_aft');
  // Two doors that swing up and out, one to each side, about hinges over the pylon's edge. Each carries half of the core cowl, the smooth inner wall
  // of the bypass duct, on the walls that close the duct at the top and at the keel.
  const aftPart = cur, COWL = spline([[-1.77, 0.99], [-1.5, 1.075], [-0.9, 1.17], [0, 1.225], [1, 1.29], [1.9, 1.372], [2.4, 1.385], [2.66, 1.362]], st(4, 2));
  for (const [side, tag] of [[1, ''], [-1, '_far']]) {
    cur = { name: `aft_door${tag || '_near'}`, meshes: new Map(), cuts: [], door: [side * -84, 3.35, side * 0.35] };
    aftPart.doors.push(cur);
    const half = side > 0 ? [0, Math.PI] : [Math.PI, 2 * Math.PI], turn = (line, n) => lathe([line], seg(n) / 2, null, half);
    put(`fan_cowl${tag}`, 'cowl', turn([...aft, [2.55, 2.018]], 192));
    if (!full) put(`seams${tag}`, 'seam', turn(on(OUTER, [SPLIT + 0.0005, SPLIT + 0.0155]).map(([q, r]) => [q, r + 0.003]), 192));
    put(`fan_duct${tag}`, 'liner', turn(rev(full ? DUCT : on(DUCT, [SPLIT, -1.31, -1.29, 0, 1.59, 1.61, 2.2, 2.55])), 160));
    put(`bulkhead_aft${tag}`, 'bulk', turn([[SPLIT, 2.024], [SPLIT, 2.612]], 96));
    put(`core_cowl${tag}`, 'coreCowl', turn(COWL, 128));
    // the bifurcation, one half on each door: a fairing from the core cowl to the duct wall, round in front, thin and swept at its trailing edge
    const BN = st(18, 6), U = Array.from({ length: BN + 1 }, (_, k) => (k / BN) ** 1.35), half2 = (u) => 0.0035 + 0.0665 * Math.sqrt(smooth(-0.004, 0.17, u)) * (1 - smooth(0.62, 1.04, u));
    const wall = (up) => {
      const g = { p: [], n: [], i: [], ring: 1 }, rows = [0, 0.12, 0.88, 1];
      rows.forEach((s, j) => U.forEach((u) => {
        const x = lerp(-1.72, lerp(2.62, 2.3, s), u), a = rAt(COWL, x) - 0.012, b = rAt(DUCT, Math.min(x, 2.55)) + 0.012, w = half2(u) * (j === 0 || j === 3 ? 1.9 : 1); // the feet flare into both walls
        g.p.push(x, up * lerp(a, b, s === 0.12 ? 0.07 : s === 0.88 ? 0.93 : s), side * w);
      }));
      for (let j = 0; j < 3; j++) for (let k = 0; k < BN; k++) { const q = j * (BN + 1) + k, r = q + BN + 1; g.i.push(...(up * side > 0 ? [q, q + 1, r, q + 1, r + 1, r] : [q, r, q + 1, q + 1, r, r + 1])); }
      return normals(g);
    };
    for (const up of [1, -1]) {
      put(`door_edge${tag}`, 'doorEdge', strip(aft.map(([x, r]) => [x, up * r, 0]), aft.map(([x]) => [x, up * rAt(DUCT, Math.min(x, 2.55)), 0]), [0, 0, -side]));
      put(`core_cowl${tag}`, 'coreCowl', wall(up));
    }
  }
  cur = aftPart;
  wallCut('shell', aft, 0.046); wallCut('shell', rev(DUCT), 0.046);
  rib(-1.42, DUCT); rib(-0.6, DUCT); rib(0.35, DUCT); rib(1.25, DUCT);

  // ---- annulus of the core ------------------------------------------------------------------------------------------------------------
  const HUB = spline([[-2.7, 0.652], [-2.5, 0.618], [-2.35, 0.53], [-2.2, 0.468], [-2.05, 0.47], [-1.6, 0.5], [-1.1, 0.517], [-0.84, 0.512], [-0.68, 0.472], [-0.55, 0.412], [-0.44, 0.386], [-0.2, 0.392], [0.1, 0.405], [0.36, 0.415]], 6);
  const TIP = spline([[-2.7, 0.955], [-2.5, 0.918], [-2.35, 0.848], [-2.2, 0.8], [-2.05, 0.772], [-1.6, 0.7], [-1.1, 0.625], [-0.84, 0.6], [-0.68, 0.575], [-0.55, 0.527], [-0.44, 0.5], [-0.2, 0.487], [0.1, 0.47], [0.36, 0.458]], 6);
  const THUB = spline([[1.02, 0.605], [1.16, 0.615], [1.36, 0.64], [1.56, 0.662], [1.72, 0.685], [2.1, 0.742], [2.6, 0.8]], 6);
  const TTIP = spline([[1.02, 0.735], [1.16, 0.748], [1.3, 0.776], [1.42, 0.82], [1.58, 0.885], [1.74, 0.955], [2.1, 1.1], [2.35, 1.175], [2.6, 1.222]], 6);
  const hub = (x) => rAt(HUB, x), tip = (x) => rAt(TIP, x), thub = (x) => rAt(THUB, x), ttip = (x) => rAt(TTIP, x);
  const few = (line, x0, x1, n) => Array.from({ length: n + 1 }, (_, k) => { const x = lerp(x0, x1, k / n); return [x, rAt(line, x)]; });

  // ---- spinner and fan ----------------------------------------------------------------------------------------------------------------
  part('spinner');
  const SPIN = [...bezier([-4.5, 0], [-4.5, 0.055], [-4.42, 0.105], [-4.3, 0.165], st(6, 3)), ...bezier([-4.3, 0.165], [-4.02, 0.305], [-3.78, 0.5], [-3.5, 0.516], st(12, 6)).slice(1)];
  shell('spinner_cone', 'spin', SPIN, 0.016, 96, 'lp');
  { // the painted spiral: a hook at the tip that swells, winds outward and closes on itself as an even ring near the rim
    const g = { p: [], n: [], i: [], ring: 1 }, N = st(150, 72), TURNS = 1.82, xOf = (r) => { for (let i = 1; i < SPIN.length; i++) if (SPIN[i][1] >= r) { const a = SPIN[i - 1], b = SPIN[i], t = (r - a[1]) / (b[1] - a[1] || 1); return [lerp(a[0], b[0], t), -(b[1] - a[1]), b[0] - a[0]]; } return [SPIN[SPIN.length - 1][0], 0, 1]; };
    for (let k = 0; k <= N; k++) {
      const s = k / N, a = (s * TURNS * 360 + 150) * RAD, r = 0.052 + 0.383 * Math.pow(smooth(-0.12, 1.02, s), 1.18), w = 0.0035 + 0.0235 * smooth(0, 0.42, s) * (1 - 0.38 * smooth(0.45, 0.8, s)) * (1 - 0.85 * smooth(0.95, 1, s));
      for (const o of [-w, w]) { const [x, nx, nr] = xOf(r + o * 0.62), l = Math.hypot(nx, nr), R = r + o * 0.62 + (nr / l) * 0.0035; g.p.push(x + (nx / l) * 0.0035, R * Math.cos(a), R * Math.sin(a)); g.n.push(nx / l, (nr / l) * Math.cos(a), (nr / l) * Math.sin(a)); }
      if (k < N) g.i.push(k * 2, k * 2 + 1, k * 2 + 2, k * 2 + 1, k * 2 + 3, k * 2 + 2);
    }
    put('spinner_spiral', 'white', g);
  }
  shell('spinner_ring', 'steelDark', [[-3.5, 0.512], [-3.485, 0.512]], 0.09, 48, null);
  if (full) { const [x, r] = [-3.565, rAt(SPIN, -3.565)]; put('spinner_screws', 'steelDark', studs(x, r - 0.001, 22, 0.0105, 0.0035, 12)); }

  part('fan');
  const FAN_TIP = 1.973, fanS = (s) => {
    const xi = 17 + 46 * Math.pow(s, 0.92), camber = lerp(46, 7, Math.pow(s, 0.7)), c = 0.40 + 0.29 * smooth(-0.1, 0.78, s) - 0.035 * smooth(0.7, 1, s); // stagger, turning, chord
    const cx = c * Math.cos(xi * RAD), mid = -3.235 - 0.055 * Math.sin(Math.PI * Math.min(1, s * 1.05)) + 0.05 * s * s * s, x = mid - cx / 2, r = (q) => lerp(rAt(PLAT, q) - 0.012, FAN_TIP, s);
    return { x, cx, r0: r(x), r1: r(x + cx), a1: -(xi + camber / 2), a2: -(xi - camber / 2), t: c * lerp(0.085, 0.026, Math.pow(s, 0.75)), th: 2.6 * Math.sin(Math.PI * s) - 1.2 * s };
  };
  const PLAT = [[-3.5, 0.516], [-3.2, 0.556], [-2.94, 0.612], [-2.72, 0.646]];
  const [fb, fe] = blade(Array.from({ length: st(20, 8) + 1 }, (_, k) => fanS(k / st(20, 8))), { n: 22, nc: st(12, 6), edge: st(2, 1), sheath: 0.03 });
  put('fan_blades', 'fan', fb); put('fan_edges', 'fanEdge', fe);
  shell('fan_hub', 'drumDark', PLAT.slice(0, 3), 0.018, 96, 'lp');
  disc('fan_disc', 'drum', -3.24, [[0.52, 0.16], [0.478, 0.165], [0.44, 0.1], [0.38, 0.045], [0.3, 0.05], [0.262, 0.1], [0.2, 0.1]], 72, 'lp');
  shell('fan_disc', 'drum', spline([[-3.2, 0.385], [-3.05, 0.36], [-2.86, 0.235], [-2.74, 0.168], [-2.62, 0.15], [-2.44, 0.15]], st(4, 1)), 0.022, 64, 'lp');
  if (full) put('fan_hub_balls', 'shaft', ringOf(turned([[-0.028, 0], [-0.028, 0.015], [0.028, 0.015], [0.028, 0]], polar(-2.56, 0.166, 0), new Vector3(1, 0, 0), 10), 20));
  else put('fan_hub_balls', 'shaft', ringOf(turned([[-0.028, 0.013], [0.028, 0.013]], polar(-2.56, 0.166, 0), new Vector3(1, 0, 0), 4), 20));

  // ---- fan frame: splitter, core inlet, outlet guide vanes ----------------------------------------------------------------------------
  part('ogv');
  // One frame carries everything in front: the splitter and its skirt round the core, broad struts across the duct behind the vanes to the ring
  // that the fan case is bolted to, and thick struts across the core inlet down to the front bearing.
  const SPL_OUT = spline([[-2.66, 1.0], [-2.5, 1.038], [-2.25, 1.055], [-2.0, 1.045], [-1.86, 1.015], [-1.78, 0.985], [-1.68, 0.972], [-1.55, 0.972]], st(3, 1));
  const SPL_IN = few(TIP, -2.66, -2.24, st(7, 5)), NOSE = bezier([-2.66, SPL_IN[0][1]], [-2.735, SPL_IN[0][1] + 0.012], [-2.735, 0.982], [-2.66, 1.0], st(8, 3));
  const SKIRT = [...rev(SPL_IN), ...NOSE.slice(1), ...SPL_OUT.slice(1), [-1.55, 0.945], [-1.72, 0.94], [-1.75, 0.9], [-1.745, 0.79]];
  put('fan_frame', 'frame', lathe([SKIRT], seg(96)));
  wallCut('shell', SKIRT, 0.022);
  put('fan_frame', 'frame', lathe([[[-2.925, 0.59], [-2.925, 0.606], [-2.82, 0.63], [-2.7, 0.65]]], seg(72))); wallCut('shell', [[-2.925, 0.606], [-2.82, 0.63], [-2.7, 0.65]], 0.02); // the seal ring that closes the gap to the turning fan hub
  put('fan_struts', 'caseRing', blade([0, 1].map((s) => ({ x: lerp(-1.795, -1.785, s), cx: 0.225, r0: s ? 2.004 : 0.96, r1: s ? 2.006 : 0.95, a1: 0, a2: 0, t: 0.056, th: 0 })), { n: 8, nc: st(5, 3), cap: false, phase: 22.5 * RAD }));
  put('fan_struts', 'caseRing', row({ n: 8, x0: -2.66, x1: -2.53, hub, tip: (x) => tip(x) + 0.004, a1: [0, 0], a2: [0, 0], t: [0.2, 0.2], ns: 1, nc: st(4, 2), cap: false, phase: 22.5 * RAD }));
  shell('fan_frame', 'frame', few(HUB, -2.7, -2.24, st(8, 5)), 0.016, 72, 'shell', undefined, 0.022);
  shell('fan_case_ring', 'caseRing', [[-2.24, 2.004], [-2.238, 2.004], [-1.78, 2.012], [-1.462, 2.017], [-1.46, 2.017]], 0.014, 160, 'shell', undefined, 0.024);
  put('outlet_guide_vanes', 'ogv', blade(Array.from({ length: st(6, 3) + 1 }, (_, k) => { const s = k / st(6, 3); const x = lerp(-2.45, -2.2, s) - 0.03 * Math.sin(Math.PI * s), cx = lerp(0.36, 0.38, s); return { x, cx, r0: lerp(rAt(SPL_OUT, x) - 0.012, 1.994, s), r1: lerp(rAt(SPL_OUT, x + cx) - 0.012, 2.0, s), a1: lerp(42, 32, s), a2: lerp(-4, -2, s), t: 0.034, th: 0 }; }), { n: 36, nc: st(6, 3), cap: false, phase: 5 * RAD }));
  put('inlet_vanes', 'blades', row({ n: 46, x0: -2.52, x1: -2.4, hub, tip, a1: [26, 20], a2: [2, 2], ns: st(3, 1), nc: st(4, 2), cap: false }));

  part('bearings');
  shell('front_bearing', 'steelDark', spline([[-2.6, 0.6], [-2.52, 0.5], [-2.46, 0.34], [-2.44, 0.24]], st(2, 1)), 0.018, 64, 'fixed');
  shell('front_bearing', 'steelDark', [[-2.63, 0.224], [-2.42, 0.224]], 0.038, 64, 'fixed');
  if (full) { put('front_bearing', 'steelDark', bolts(-2.47, 0.262, 24, 0.012, 0.016, -1)); }

  // ---- blade rows -----------------------------------------------------------------------------------------------------------------------
  const NC = st(3, 2), NS = st(2, 1);
  // compressor rotor on a shaft that turns with `d` (+1 or -1); its stator turns the air back
  const rotorC = (mesh, mat, d, n, x0, x1, gap = 0.006) => put(mesh, mat, row({ n, x0, x1, hub, tip, a1: [-50 * d, -66 * d], a2: [-22 * d, -52 * d], gap, ns: NS, nc: NC, t: [0.1, 0.045] }));
  const statorC = (mesh, d, n, x0, x1) => put(mesh, 'blades', row({ n, x0, x1, hub: (x) => hub(x) + 0.008, tip: (x) => tip(x) + 0.008, a1: [46 * d, 42 * d], a2: [8 * d, 10 * d], ns: 1, nc: NC, t: [0.08, 0.08], cap: false, phase: 0.03 }));
  // turbine: guide vanes throw the gas forward, the rotor (turning with d) throws it back
  const vaneT = (mesh, mat, d, n, x0, x1, from = -15) => put(mesh, mat, row({ n, x0, x1, hub: thub, tip: (x) => ttip(x) + 0.008, a1: [from * d, from * d], a2: [68 * d, 64 * d], ns: st(2, 1), nc: st(4, 2), t: [0.14, 0.14], cap: false, phase: 0.02 }));
  const rotorT = (mesh, mat, d, n, x0, x1, gap = 0.012) => put(mesh, mat, row({ n, x0, x1, hub: thub, tip: ttip, a1: [46 * d, 8 * d], a2: [-60 * d, -64 * d], gap, ns: st(3, 1), nc: st(3, 2), t: [0.17, 0.1] }));

  // ---- intermediate-pressure compressor: 8 stages, turns with the fan's sense on its own shaft --------------------------------------------
  part('compressor_ip');
  const IP = Array.from({ length: 8 }, (_, k) => { const x = -2.185 + 0.1675 * k, w = 0.09 - 0.0045 * k; return { x, x1: x + w, s0: x + w + 0.014, s1: x + 0.1675 - 0.014, n: [34, 40, 46, 52, 58, 62, 66, 70][k] }; });
  IP.forEach((s, k) => {
    rotorC('ip_blades', 'blades', 1, s.n, s.x, s.x1);
    disc('ip_drum', 'drumIp', (s.x + s.x1) / 2, rotorDisc(hub(s.x) - 0.008, 0.042, [0.245, 0.245, 0.245, 0.245, 0.245, 0.3, 0.345, 0.33][k], 0.008, 0.024), 40, 'ip');
  });
  shell('ip_drum', 'drumIp', few(HUB, -2.19, -0.862, st(8, 6)).map(([x, r]) => [x, r - 0.006]), 0.013, 72, 'ip');
  shell('ip_drum', 'drumIp', spline([[-1.312, 0.42], [-1.22, 0.325], [-1.1, 0.215], [-0.97, 0.18]], st(3, 1)), 0.014, 64, 'ip');
  shell('ip_shaft', 'shaftIp', [[-1.04, 0.182], [-0.98, 0.182], [-0.978, 0.172], [1.3, 0.172], [1.302, 0.182], [1.4, 0.182]], 0.02, 64, 'ip');

  // ---- high-pressure compressor: 6 stages, turns the other way ----------------------------------------------------------------------------
  part('compressor_hp');
  const HP = Array.from({ length: 6 }, (_, k) => { const x = -0.425 + 0.124 * k, w = 0.064 - 0.002 * k; return { x, x1: x + w, s0: x + w + 0.011, s1: x + 0.124 - 0.011, n: [56, 62, 68, 74, 80, 86][k] }; });
  HP.forEach((s) => {
    rotorC('hp_blades', 'bladesHp', -1, s.n, s.x, s.x1, 0.004);
    disc('hp_drum', 'drumHp', (s.x + s.x1) / 2, rotorDisc(hub(s.x) - 0.008, 0.03, 0.262, 0.008, 0.022), 40, 'hp');
  });
  shell('hp_drum', 'drumHp', few(HUB, -0.43, 0.325, st(6, 4)).map(([x, r]) => [x, r - 0.006]), 0.012, 72, 'hp');
  shell('hp_shaft', 'shaftHp', spline([[-0.72, 0.232], [-0.58, 0.234], [-0.5, 0.262], [-0.44, 0.34]], st(2, 1)), 0.014, 48, 'hp');
  shell('hp_shaft', 'shaftHp', [...spline([[0.32, 0.408], [0.4, 0.372], [0.5, 0.318], [0.62, 0.3], [0.8, 0.298]], st(3, 1)), [1.05, 0.298], [1.052, 0.32], [1.09, 0.32]], 0.018, 56, 'hp');

  // ---- compressor casings, vanes, rings ---------------------------------------------------------------------------------------------------
  const CASE = few(TIP, -2.24, 0.335, st(26, 16)).map(([x, r]) => [x, r + 0.034 + 0.03 * smooth(-0.95, -0.8, x) * (1 - smooth(-0.62, -0.5, x))]), caseR = (x) => rAt(CASE, x);
  part('core_case_front');
  shell('compressor_casing_tube', 'shellCase', CASE, 0.024, 96, 'core', undefined, 0.032);
  shell('intermediate_wall', 'frame', few(HUB, -0.855, -0.438, st(7, 5)), 0.012, 48, 'core');
  part('compressor_case');
  IP.slice(0, 7).forEach((s, k) => statorC('stator_vanes', 1, s.n + 14, s.s0, s.s1));
  HP.slice(0, 5).forEach((s) => statorC('stator_vanes', -1, s.n + 12, s.s0, s.s1));
  statorC('stator_vanes', -1, 80, 0.325, 0.355);
  put('intermediate_vanes', 'frame', row({ n: 20, x0: -0.835, x1: -0.47, hub, tip: (x) => tip(x) + 0.008, a1: [8, 8], a2: [-6, -6], ns: st(3, 2), nc: st(4, 3), t: [0.09, 0.09], cap: false }));
  put('stator_vanes', 'blades', row({ n: 48, x0: -2.3, x1: -2.215, hub: (x) => hub(x) + 0.006, tip, a1: [2, 2], a2: [18, 14], ns: st(2, 1), nc: NC, cap: false }));
  for (const [x, h, n] of [[-1.71, 0.05, 72], [-0.9, 0.045, 60], [-0.53, 0.05, 48]]) flange('casing_rings', x, caseR(x), h, n, 0.0095, 0.02);
  for (const x of full ? [-1.56, -1.4, -1.24, -1.08, -0.3, -0.16, -0.02, 0.12, 0.24] : []) { const r = caseR(x); put('casing_rings', 'steel', lathe([[[x - 0.012, r - 0.003], [x - 0.009, r + 0.02], [x + 0.009, r + 0.02], [x + 0.012, r - 0.003]]], seg(72))); }
  // variable vanes: a turning ring per row, a short lever to every spindle
  for (const [x, n] of [[-1.64, 44], [-1.48, 50], [-1.32, 56]]) {
    const r = caseR(x);
    if (!full) { put('vane_rings', 'steelDark', lathe([[[x + 0.03, r + 0.06], [x + 0.052, r + 0.06]]], 36)); continue; }
    put('vane_rings', 'steelDark', lathe([[[x + 0.03, r + 0.046], [x + 0.03, r + 0.064], [x + 0.052, r + 0.064], [x + 0.052, r + 0.046], [x + 0.03, r + 0.046]]], seg(96)));
    if (full) put('vane_rings', 'steelDark', ringOf(arcBox(x - 0.016, x + 0.05, r + 0.05, r + 0.058, -0.55, 0.55), n), studs(x - 0.008, r - 0.004, n, 0.012, 0.068, 6));
  }

  // ---- combustor ----------------------------------------------------------------------------------------------------------------------------
  part('combustor');
  const LOUT = spline([[0.462, 0.7], [0.485, 0.752], [0.56, 0.797], [0.72, 0.806], [0.88, 0.784], [1.015, 0.738]], st(3, 2)), LIN = spline([[0.462, 0.585], [0.485, 0.537], [0.56, 0.503], [0.72, 0.508], [0.88, 0.555], [1.015, 0.603]], st(3, 2));
  shell('liner', 'liner2', LOUT, 0.012, 112, 'hp');
  { const o = LIN.map(([x, r]) => [x, r]); put('liner', 'liner2', lathe([full ? [...o, ...rev(inset(o, 0.012)), o[0]] : o], seg(96))); wallCut('hp', o, 0.012); }
  put('liner', 'liner2', lathe([[[0.462, 0.585], [0.462, 0.7]]], seg(96)), lathe([[[0.474, 0.7], [0.474, 0.585]]], seg(96)));
  cut('hp', [[0.462, 0.7], [0.462, 0.585]], [[0.474, 0.7], [0.474, 0.585]]);
  put('fuel_nozzles', 'brass', ringOf(turned([[-0.05, 0], [-0.05, 0.02], [-0.022, 0.03], [-0.022, 0.044], [0.012, 0.044], [0.03, 0.03], [0.03, 0.018], [0.004, 0]], polar(0.468, 0.642, 9), new Vector3(1, 0, 0), st(10, 6)), 20));
  put('fuel_nozzles', 'brass', ringOf(pipe([[0.42, 0.642, 9], [0.39, 0.66, 9], [0.385, 0.71, 9], [0.45, 0.8, 9], [0.515, 0.87, 9]], 0.014, st(8, 4), st(6, 4)), 20));
  shell('inner_casing', 'shellCase', spline([[0.36, 0.415], [0.44, 0.44], [0.54, 0.425], [0.7, 0.395], [0.88, 0.42], [1.02, 0.56]], st(2, 1)), 0.014, 64, 'core');

  part('combustor_case');
  const COMB = spline([[0.352, 0.495], [0.4, 0.55], [0.452, 0.72], [0.52, 0.862], [0.64, 0.922], [0.85, 0.936], [1.045, 0.93]], st(4, 3));
  shell('combustor_outer_casing', 'shellCase', COMB, 0.022, 112, 'core', undefined, 0.034);
  flange('case_flanges', 0.352, 0.49, 0.055, 44, 0.0105); flange('case_flanges', 1.045, 0.925, 0.06, 72, 0.012);
  { // two manifolds feed 20 injectors through short pigtails
    const circle = (x, r, rad) => put('fuel_manifold_rings', 'copper', lathe([Array.from({ length: st(8, 6) }, (_, k) => { const a = (-k / (st(8, 6) - 1)) * 2 * Math.PI; return [x + rad * Math.cos(a), r + rad * Math.sin(a)]; })], seg(120)));
    circle(0.415, 0.845, 0.0145); circle(0.455, 0.905, 0.011);
    put('fuel_manifold_rings', 'copper', ringOf(pipe([[0.415, 0.845, 9], [0.43, 0.9, 10], [0.5, 0.955, 10], [0.555, 0.965, 9], [0.565, 0.935, 9]], 0.009, st(9, 4), st(6, 4)), 20));
    if (full) put('injector_bosses', 'brass', studs(0.565, 0.893, 20, 0.032, 0.03, 12, 0.5), studs(0.565, 0.92, 20, 0.017, 0.026, 6, 0.5));
    if (full) put('case_flanges', 'steel', ringOf(arcBox(0.62, 1.0, 0.925, 0.945, -0.5, 0.5), 16), studs(0.8, 0.93, 8, 0.03, 0.03, 12, 0.25));
    // bleed ducts with bellows, from the combustor case aft over the turbine
    for (const a of [38, 61, 128, 151, 218, 241, 308, 331]) {
      const P = [[0.7, 0.9, a], [0.715, 0.99, a], [0.77, 1.03, a], [0.86, 1.035, a], [0.93, 1.0, a], [0.945, 0.9, a]];
      put('bleed_pipes', 'pipe', pipe(P, 0.027, st(16, 6), st(10, 5)));
    }
  }

  // ---- turbines -----------------------------------------------------------------------------------------------------------------------------
  part('turbine_hp');
  rotorT('hp_blades_turbine', 'turbine', -1, 36, 1.122, 1.196, 0.01);
  disc('hp_turbine_disc', 'drumHp', 1.158, [[0.606, 0.04], [0.575, 0.04], [0.55, 0.017], [0.4, 0.024], [0.345, 0.062], [0.265, 0.062]], 72, 'hp');
  shell('hp_turbine_disc', 'drumHp', [[1.088, 0.38], [1.11, 0.38]], 0.05, 72, 'hp');

  part('turbine_ip');
  for (const [x0, x1, n] of [[1.334, 1.405, 60], [1.522, 1.594, 64]]) { rotorT('ip_turbine_blades', 'turbine', 1, n, x0, x1, 0.02); const m = (x0 + x1) / 2; disc('ip_turbine_disc', 'drumIp', m, [[thub(m) - 0.004, 0.037], [thub(m) - 0.03, 0.037], [thub(m) - 0.05, 0.013], [0.33, 0.016], [0.29, 0.034], [0.215, 0.034]], 56, 'ip'); put('ip_turbine_disc', 'drumIp', lathe([full ? shroud(x0, x1) : shroudCut(x0, x1)[0]], seg(96))); cut('ip', shroudCut(x0, x1)[0], shroudCut(x0, x1)[1]); }
  function shroudCut(x0, x1) { return [[[x0 + 0.004, ttip(x0) - 0.012], [x1 - 0.004, ttip(x1) - 0.012]], [[x0 + 0.004, ttip(x0) - 0.021], [x1 - 0.004, ttip(x1) - 0.021]]]; }
  function shroud(x0, x1) { const [a, b] = shroudCut(x0, x1); return [a[0], a[1], b[1], b[0], a[0]]; }
  shell('ip_turbine_disc', 'drumIp', [[1.405, 0.49], [1.522, 0.5]], 0.014, 72, 'ip');
  shell('ip_turbine_disc', 'drumIp', spline([[1.3, 0.2], [1.41, 0.203], [1.45, 0.25], [1.462, 0.35], [1.464, 0.488]], st(2, 1)), 0.014, 64, 'ip');

  part('turbine_lp');
  const LP = Array.from({ length: 6 }, (_, k) => { const x = 1.79 + 0.14 * k; return { x, x1: x + 0.062, n: [78, 80, 82, 84, 82, 78][k] }; });
  LP.forEach((s, k) => {
    const m = (s.x + s.x1) / 2, h = thub(m);
    rotorT('lp_turbine_blades', 'turbineLp', 1, s.n, s.x, s.x1, 0.02);
    disc('lp_turbine_drum', 'drumLp', m, rotorDisc(h - 0.004, 0.031, [0.4, 0.36, 0.33, 0.3, 0.33, 0.36][k], 0.008, 0.02), 44, 'lp');
    put('lp_turbine_drum', 'drumLp', lathe([full ? shroud(s.x, s.x1) : shroudCut(s.x, s.x1)[0]], seg(64))); cut('lp', ...shroudCut(s.x, s.x1));
    if (k < 5) shell('lp_turbine_drum', 'drumLp', [[s.x1 - 0.004, h - 0.055], [s.x + 0.144, thub(s.x + 0.14) - 0.06]], 0.011, 56, 'lp');
  });
  shell('lp_turbine_drum', 'drumLp', spline([[2.245, 0.68], [2.215, 0.5], [2.14, 0.33], [2.02, 0.19], [1.9, 0.148], [1.7, 0.146]], st(2, 1)).reverse(), 0.018, 56, 'lp');

  part('turbine_case');
  const TURB = spline([[1.045, 0.93], [1.25, 0.935], [1.42, 0.955], [1.6, 0.995], [1.8, 1.058], [2.1, 1.165], [2.35, 1.236], [2.64, 1.283]], st(3, 2)), turbR = (x) => rAt(TURB, x);
  shell('turbine_casing', 'shellCase', TURB, 0.022, 112, 'core', undefined, 0.036);
  vaneT('turbine_vanes', 'turbine', -1, 40, 1.03, 1.105, 0); vaneT('turbine_vanes', 'turbine', 1, 30, 1.216, 1.318); vaneT('turbine_vanes', 'turbine', 1, 52, 1.422, 1.506);
  vaneT('turbine_vanes', 'turbine', 1, 48, 1.62, 1.765);
  LP.slice(0, 5).forEach((s) => vaneT('turbine_vanes', 'turbine', 1, s.n - 8, s.x1 + 0.012, s.x + 0.128));
  shell('turbine_shrouds', 'turbineDrum', few(TTIP, 1.02, 1.62, st(6, 5)).map(([x, r]) => [x, r + 0.02]), 0.014, 80, 'core');
  flange('turbine_flanges', 1.62, turbR(1.62), 0.055, 84, 0.0105, 0.02); flange('turbine_flanges', 2.64, turbR(2.64), 0.06, 80, 0.012, 0.02);
  for (const x of full ? [1.74, 1.84, 1.94, 2.04, 2.14, 2.24, 2.34, 2.44, 2.54] : [1.74, 1.94, 2.14, 2.34, 2.54]) { // clearance-control air rings and the ribs between them
    const r = turbR(x) + 0.022, rad = 0.0145;
    put('cooling_rings', 'pipe', lathe([Array.from({ length: st(6, 4) }, (_, k) => { const a = (-k / (st(6, 4) - 1)) * 2 * Math.PI; return [x + rad * Math.cos(a), r + rad * Math.sin(a)]; })], seg(72)));
  }
  for (const a of [48, 138, 228, 318]) put('cooling_rings', 'pipe', pipe([[1.2, 0.91, a - 6], [1.2, 0.99, a - 6], [1.3, 1.04, a - 4], [1.5, 1.07, a], [1.75, 1.115, a], [2.1, 1.215, a], [2.4, 1.3, a], [2.54, 1.31, a]], 0.02, st(20, 7), st(8, 5)));
  if (full) put('turbine_flanges', 'steel', studs(1.34, 0.93, 12, 0.028, 0.045, 12, 0.3), studs(1.5, 0.96, 12, 0.02, 0.045, 12, 0.6), ringOf(arcBox(1.12, 1.3, 0.925, 0.956, -0.9, 0.9), 10));

  // ---- low-pressure shaft, exhaust --------------------------------------------------------------------------------------------------------------
  part('shafts');
  shell('lp_shaft', 'shaft', [[-2.5, 0.126], [-2.36, 0.126], [-2.358, 0.112], [1.7, 0.112], [1.702, 0.126], [1.98, 0.126]], 0.03, 64, 'lp');
  if (full) for (const x of [-2.2, -0.9, 0.4, 1.2]) put('lp_shaft', 'shaft', lathe([[[x - 0.03, 0.111], [x - 0.026, 0.119], [x + 0.026, 0.119], [x + 0.03, 0.111]]], seg(64)));

  part('exhaust_cone');
  const NOZ = spline([[2.735, 1.284], [2.95, 1.262], [3.3, 1.172], [3.6, 1.072], [3.86, 0.985]], st(5, 2)), NOZ_IN = spline([[2.66, 1.205], [2.95, 1.17], [3.4, 1.085], [3.86, 0.971]], st(4, 2));
  const PLUG = [...spline([[2.66, 0.8], [2.85, 0.848], [3.05, 0.862], [3.35, 0.84], [3.7, 0.752], [4.15, 0.585], [4.65, 0.375], [5.1, 0.198]], st(4, 2)), ...bezier([5.1, 0.198], [5.24, 0.146], [5.4, 0.1], [5.405, 0], st(7, 3)).slice(1)];
  put('core_nozzle', 'nozzle', lathe([[[2.662, 1.343], [2.7, 1.343], [2.7, 1.29], ...NOZ, ...rev(NOZ_IN)]], seg(128)));
  put('exhaust_plug', 'plug', lathe([PLUG], seg(128)));
  wallCut('core', NOZ, 0.032); wallCut('core', rev(NOZ_IN), 0.026); wallCut('core', PLUG, 0.034); cut('core', [[2.662, 1.343], [2.7, 1.343]], [[2.662, 1.21], [2.7, 1.205]]);
  put('exhaust_vanes', 'turbineDrum', row({ n: 14, x0: 2.69, x1: 2.95, hub: (x) => rAt(PLUG, x), tip: (x) => rAt(NOZ_IN, x) + 0.01, a1: [16, 12], a2: [0, 0], ns: st(3, 1), nc: st(6, 3), t: [0.13, 0.13], cap: false, phase: 0.1 }));
  shell('tail_bearing', 'steelDark', spline([[2.68, 0.78], [2.62, 0.55], [2.52, 0.33], [2.44, 0.26]], st(2, 1)).reverse(), 0.018, 48, 'fixed');
  if (full) put('nozzle_bolts', 'bolt', bolts(2.7, 1.317, 80, 0.012, 0.014, 1));

  // ---- pipes, clamps, gearbox on the compressor casing -----------------------------------------------------------------------------------------------
  part('accessories');
  let q = 7; const rnd = () => ((q = (q * 16807) % 2147483647) / 2147483647);
  const over = (x) => Math.max(caseR(x), rAt([[-1.7, 0.86], [-1.6, 0.8], [-1.28, 0.75], [-1.15, 0.7], [-0.95, 0.69], [-0.5, 0.63], [-0.4, 0.57], [0.3, 0.53]], x)) + 0.012;
  const clips = [], tube = (mesh, mat, pts, rad, steps, clamps = []) => {
    put(mesh, mat, pipe(pts, rad, st(steps, Math.round(steps / 5)), st(rad > 0.014 ? 8 : 6, 4)));
    for (const u of full ? clamps : []) { const [at, d] = pipeAt(pts, u), w = rad * 1.55; clips.push(turned([[-0.013, rad * 0.9], [-0.013, w], [0.013, w], [0.013, rad * 0.9]], at, d, 6)); }
    if (full) for (const u of [0.02, 0.98]) { const [at, d] = pipeAt(pts, u); put('fittings', 'brass', turned([[-0.02, rad * 0.9], [-0.02, rad * 1.75], [0.02, rad * 1.75], [0.02, rad * 0.9]], at, d, 6)); }
  };
  const BUNDLES = [[12, 4], [34, 3], [58, 5], [92, 3], [122, 4], [152, 3], [176, 3], [262, 3], [292, 5], [322, 3], [345, 3]];
  for (const [a0, n] of BUNDLES) {
    const jog = (rnd() - 0.5) * 16, xs = lerp(-1.72, -1.6, rnd()), xe = lerp(0.12, 0.27, rnd()), xj = lerp(-1.05, -0.7, rnd()), mat = rnd();
    for (let k = 0; k < n; k++) {
      const rad = [0.0135, 0.0095, 0.017, 0.0115, 0.0085][(k + Math.floor(a0)) % 5], a = a0 + (k - n / 2) * 3.7, h = 0.016 + 0.012 * (k % 2), xo = 0.03 * k, end = a + jog + (k - n / 2) * 0.6;
      const pts = [[xs + xo * 0.6, caseR(xs) + 0.012, a], [xs + 0.05 + xo * 0.6, over(xs) + h, a], [-1.35, over(-1.35) + h, a], [xj - 0.14 + xo, over(xj - 0.14) + h, a], [xj + 0.08 + xo, over(xj + 0.08) + h, end], [-0.3, over(-0.3) + h, end], [xe - 0.06 - xo * 0.6, over(xe - 0.06) + h, end], [xe - xo * 0.6, caseR(xe) + 0.008, end]];
      tube(mat > 0.72 && k % 2 ? 'pipe_copper' : 'pipe_runs', mat > 0.72 && k % 2 ? 'copper' : 'pipe', pts, rad, 34, [0.18, 0.5, 0.82]);
    }
  }
  for (const [x0, a0, a1, rad] of [[-0.98, 20, 112, 0.012], [-0.94, 250, 340, 0.0135], [-0.22, 40, 150, 0.0105], [-0.12, 215, 330, 0.0105]]) // lines that run round the casing
    tube('pipe_runs', 'pipe', Array.from({ length: 9 }, (_, k) => [x0 + 0.02 * Math.sin(k), over(x0) + 0.05, lerp(a0, a1, k / 8)]), rad, 32, [0.2, 0.5, 0.8]);
  // gearbox under the casing: a curved case, units on both faces, the drive from the intermediate casing
  const GX0 = -1.5, GX1 = -1.3, GA = 226; // on the far side of the section plane, so the cutaway never slices it
  put('gearbox', 'gearbox', arcBox(GX0, GX1, 0.905, 1.06, GA - 38, GA + 38, st(20, 8)), arcBox(GX0 - 0.014, GX0 + 0.014, 0.892, 1.074, GA - 39.5, GA + 39.5, st(20, 8)), arcBox(GX1 - 0.014, GX1 + 0.014, 0.892, 1.074, GA - 39.5, GA + 39.5, st(20, 8)));
  const unit = (a, r, d, prof, mat = 'gearbox') => put(mat === 'gearbox' ? 'gearbox' : 'gearbox_units', mat, turned(prof, polar(d > 0 ? GX1 + 0.012 : GX0 - 0.012, r, a + GA - 180), new Vector3(d, 0, 0), st(20, 9)));
  unit(152, 0.99, 1, [[0, 0.085], [0.03, 0.085], [0.03, 0.07], [0.2, 0.07], [0.2, 0.076], [0.225, 0.076], [0.25, 0.05], [0.25, 0]], 'steel');
  unit(169, 0.99, 1, [[0, 0.07], [0.025, 0.07], [0.025, 0.05], [0.13, 0.05], [0.15, 0.035], [0.2, 0.035], [0.2, 0]], 'gearbox');
  unit(187, 0.99, 1, [[0, 0.095], [0.035, 0.095], [0.035, 0.082], [0.12, 0.082], [0.125, 0.088], [0.14, 0.088], [0.145, 0.082], [0.27, 0.082], [0.3, 0.055], [0.3, 0]], 'steel');
  unit(207, 0.99, 1, [[0, 0.075], [0.03, 0.075], [0.03, 0.058], [0.17, 0.058], [0.19, 0.03], [0.19, 0]], 'brass');
  unit(158, 0.99, -1, [[0, 0.06], [0.02, 0.06], [0.02, 0.045], [0.1, 0.045], [0.12, 0.02], [0.12, 0]], 'steel');
  unit(180, 0.985, -1, [[0, 0.055], [0.06, 0.055], [0.06, 0.04], [0.09, 0.04], [0.09, 0]], 'gearbox');
  unit(203, 0.99, -1, [[0, 0.07], [0.02, 0.07], [0.02, 0.055], [0.12, 0.055], [0.15, 0.03], [0.15, 0]], 'steel');
  { const a = polar(-0.7, 0.6, GA - 30), b = polar(-1.32, 0.97, GA - 30), d = b.clone().sub(a), l = d.length(); put('gearbox', 'gearbox', turned([[0, 0.05], [0.03, 0.05], [0.04, 0.026], [l - 0.04, 0.026], [l, 0.04]], a, d, st(16, 8))); }
  if (full) put('gearbox', 'gearbox', [193, 209, 224, 242, 259].flatMap((a) => [GX0 + 0.05, GX1 - 0.05].map((x) => turned([[0, 0.02], [0.02, 0.02], [0.02, 0.012], [0.035, 0.012], [0.035, 0]], polar(x, 1.055, a), polar(0, 1, a), 10))));
  for (const [a, x1, r1, rad, m] of [[196, -0.86, 0.66, 0.012, 'pipe'], [204, -0.5, 0.62, 0.015, 'pipe'], [214, -0.2, 0.56, 0.0105, 'copper'], [231, -0.32, 0.57, 0.015, 'pipe'], [240, -0.8, 0.65, 0.011, 'copper'], [252, 0.05, 0.54, 0.012, 'pipe']])
    tube(m === 'pipe' ? 'pipe_runs' : 'pipe_copper', m, [[-1.33, 0.9, a], [-1.24, 0.87, a], [-1.1, 0.8, a + 2], [x1 - 0.16, r1 + 0.07, a - 3], [x1 - 0.04, r1 + 0.03, a - 4], [x1, caseR(x1) + 0.01, a - 4]], rad, 26, [0.3, 0.75]);
  // boxes: actuators and an electronic unit, on brackets
  for (const [x0, x1, a0, a1] of [[-1.14, -0.98, 72, 86], [-1.2, -1.02, 272, 283]]) put('gearbox', 'gearbox', arcBox(x0, x1, over(x0) + 0.02, over(x0) + 0.085, a0, a1, 2));
  if (clips.length) put('clips', 'clip', clips);
  return [...groups.values()];
}
