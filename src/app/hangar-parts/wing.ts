import {
  BufferGeometry, CanvasTexture, DoubleSide, Float32BufferAttribute, Group, Matrix4, Mesh, MeshStandardMaterial, MathUtils, Quaternion, SphereGeometry, SRGBColorSpace, Texture, Vector3,
} from 'three';
import { fogify } from './fog';
import { canvas, merge, rng } from './shared';

/**
 * The aircraft wing the engine hangs from: a swept, tapered wing section (leading-edge slats and flap panel lines painted into its skin, a faint
 * relief on top of that), the pylon that carries the engine (its foot follows the nacelle's upper line, so nothing clips), and the flap-track
 * fairings under the trailing edge. Sizes are authored in units of the engine's outer radius R = 1 (the turbofan: R is 1.5 m, so the section
 * is a 5.8 m chord at the pylon, 12 % thick, like the inner wing of a large twin) and scaled by the caller. The ends of the wing dissolve (vertex alpha)
 * into the room's dusk.
 */

/** Span stations (R units) and the lengths over which each end dissolves: the inboard end melts into the hangar's dark close to the pylon, before it can reach the headline or the parts list. */
const Z0 = -4.4, Z1 = 8.8, NZ = 64, NX = 40, FADE_IN = 3.0, FADE_OUT = 2.6;
const chordAt = (z: number) => 5.0 - 0.3 * z;
const leAt = (z: number) => -0.31 + 0.577 * z;
/** Height of the section's mean line above the engine axis: dihedral of about 3 degrees. */
const midAt = (z: number) => 2.3 + 0.06 * z;
const thick = (x: number) => 5 * 0.16 * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1036 * x ** 4);
const camberAt = (x: number) => 0.025 * 4 * x * (1 - x);
const fadeAt = (z: number) => MathUtils.smoothstep(z, Z0, Z0 + FADE_IN) * (1 - MathUtils.smoothstep(z, Z1 - FADE_OUT, Z1));
/** Cosine-spaced chord positions: dense at both edges. */
const cos = (i: number, n: number) => 0.5 - 0.5 * Math.cos((Math.PI * i) / n);

function wingGeometry(): BufferGeometry {
  const pos: number[] = [], col: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let j = 0; j <= NZ; j++) {
    const z = Z0 + ((Z1 - Z0) * j) / NZ, v = j / NZ;
    const chord = chordAt(z), le = leAt(z), mid = midAt(z), a = fadeAt(z);
    const ring: [number, number][] = [];
    for (let i = 0; i <= NX; i++) ring.push([cos(i, NX), 1]);
    for (let i = NX - 1; i >= 1; i--) ring.push([cos(i, NX), -1]);
    for (const [x, s] of ring) {
      const y = camberAt(x) + s * thick(x) * (s > 0 ? 1 : 0.8);
      pos.push(le + x * chord, mid + y * chord, z);
      // contact darkening where the pylon meets the underside (a soft pool round the pylon's footprint)
      const ao = s < 0 ? 1 - 0.55 * Math.exp(-((z / 1.1) ** 2)) * MathUtils.smoothstep(x, 0.0, 0.12) * (1 - MathUtils.smoothstep(x, 0.38, 0.55)) : 1;
      col.push(ao, ao, ao, a);
      uv.push(x, v);
    }
  }
  const per = NX * 2;
  for (let j = 0; j < NZ; j++) for (let i = 0; i < per; i++) {
    const a = j * per + i, b = j * per + ((i + 1) % per), c = (j + 1) * per + i, d = (j + 1) * per + ((i + 1) % per);
    idx.push(a, c, b, b, c, d);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new Float32BufferAttribute(col, 4));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  // three bands: the dissolving inboard end, the section that is always whole (drawn opaque once the wing is fully in: no blending over the screen),
  // the dissolving outboard end
  const jA = Math.ceil(((FADE_IN / (Z1 - Z0)) * NZ)), jB = Math.floor(((Z1 - Z0 - FADE_OUT) / (Z1 - Z0)) * NZ), n = per * 6;
  g.addGroup(0, jA * n, 1); g.addGroup(jA * n, (jB - jA) * n, 0); g.addGroup(jB * n, (NZ - jB) * n, 1);
  return g;
}

/**
 * Pylon: a swept fairing between the nacelle's upper line and the wing's lower surface. Side profile (leading edge swept back going up, trailing
 * edge raked) in X-Y; every slice is a symmetric 7 % aerofoil section, thicker at the foot (a fillet). The foot of every slice sits on the
 * nacelle: y = the upper line of the nacelle at that x and z (`top` is its radius in R units), a hair inside it, so no daylight and no slab through the skin.
 */
function pylonGeometry(top: (xR: number) => number): BufferGeometry {
  const bez = (p0: [number, number], p1: [number, number], p2: [number, number], p3: [number, number], t: number): [number, number] => {
    const u = 1 - t;
    return [u ** 3 * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t ** 3 * p3[0], u ** 3 * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t ** 3 * p3[1]];
  };
  const Y0 = 0.9, Y1 = 1.95;
  const lePts: [number, number][] = [], tePts: [number, number][] = [];
  for (let i = 0; i <= 48; i++) {
    lePts.push(bez([-1.02, Y0], [-0.78, 1.25], [-0.6, 1.6], [-0.36, Y1], i / 48));
    tePts.push(bez([1.45, Y0], [1.55, 1.0], [1.85, 1.4], [1.65, 1.9], i / 48));
  }
  const xAt = (pts: [number, number][], y: number) => {
    for (let i = 1; i < pts.length; i++) if (pts[i][1] >= y) { const [x0, y0] = pts[i - 1], [x1, y1] = pts[i]; return x0 + ((x1 - x0) * (y - y0)) / Math.max(1e-6, y1 - y0); }
    return pts[pts.length - 1][0];
  };
  const NY = 18, NXp = 28;
  const half = (x: number) => 5 * 0.06 * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1015 * x ** 4);
  const pos: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [];
  for (let j = 0; j <= NY; j++) {
    const k = j / NY, yNom = Y0 + (Y1 - Y0) * k;
    const x0 = xAt(lePts, yNom), chord = xAt(tePts, yNom) - x0;
    const foot = 1 + 0.45 * (1 - k) ** 3;
    const ring: [number, number][] = [];
    for (let i = 0; i <= NXp; i++) ring.push([cos(i, NXp), 1]);
    for (let i = NXp - 1; i >= 1; i--) ring.push([cos(i, NXp), -1]);
    for (const [x, sd] of ring) {
      const wx = x0 + x * chord, wz = sd * half(x) * chord * foot;
      const r = top(wx);
      const yFoot = Math.sqrt(Math.max(r * r - wz * wz, 0.04)) - 0.02;
      pos.push(wx, yFoot + (Y1 - yFoot) * k, wz);
      uv.push(x, k);
      // contact darkening: where it sits on the nacelle and where it runs into the wing
      const c = 0.42 + 0.58 * MathUtils.smoothstep(k, 0.0, 0.32) - 0.3 * MathUtils.smoothstep(k, 0.82, 1.0);
      col.push(c, c, c);
    }
  }
  const per = NXp * 2;
  for (let j = 0; j < NY; j++) for (let i = 0; i < per; i++) {
    const a = j * per + i, b = j * per + ((i + 1) % per), c = (j + 1) * per + i, d = (j + 1) * per + ((i + 1) % per);
    idx.push(a, b, c, b, d, c);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Flap-track fairings: slim canoes at the trailing edge, reaching back past it, dark like the underside they sit in. */
function canoes(): BufferGeometry {
  const list: BufferGeometry[] = [];
  for (const z of [-3.6, 2.8, 4.9, 6.9]) {
    const chord = chordAt(z), le = leAt(z), mid = midAt(z);
    const xc = 0.86, low = mid + (camberAt(xc) - thick(xc) * 0.8) * chord;
    const g = new SphereGeometry(1, 20, 12);
    g.applyMatrix4(new Matrix4().compose(new Vector3(le + 1.0 * chord, low - 0.02, z), new Quaternion(), new Vector3(0.5, 0.07, 0.07)));
    g.deleteAttribute('uv');
    const n = g.getAttribute('position').count;
    g.setAttribute('uv', new Float32BufferAttribute(new Float32Array(n * 2).fill(0.5), 2));
    g.setAttribute('color', new Float32BufferAttribute(new Float32Array(n * 4).fill(0.42), 4));
    list.push(g);
  }
  return merge(list);
}

/** Skin texture (panel lines, rivet rows, slat and flap breaks, light streaking). u runs along the chord, v along the span. */
function skin(aniso: number, size: number): { map: Texture } {
  const W = size, H = size;
  const c = canvas(W, H), g = c.getContext('2d')!;
  g.fillStyle = '#6a717a'; g.fillRect(0, 0, W, H);
  const r = rng(11);
  // faint streaks along the chord (airflow and weather), a little lighter towards the leading edge
  for (let i = 0; i < 260; i++) {
    const y = r() * H, x = r() * W * 0.7, w = W * (0.12 + r() * 0.3);
    g.fillStyle = `rgba(${r() < 0.5 ? '20,24,30' : '170,178,188'},${0.03 + r() * 0.05})`; g.fillRect(x, y, w, 1 + r() * 2);
  }
  const gl = g.createLinearGradient(0, 0, W, 0);
  gl.addColorStop(0, 'rgba(255,255,255,0.07)'); gl.addColorStop(0.55, 'rgba(0,0,0,0)'); gl.addColorStop(1, 'rgba(0,0,0,0.1)');
  g.fillStyle = gl; g.fillRect(0, 0, W, H);
  const U = (u: number) => u * W, V = (z: number) => ((z - Z0) / (Z1 - Z0)) * H;
  const line = (x0: number, y0: number, x1: number, y1: number, w: number, dark: number, rivets: boolean) => {
    g.strokeStyle = `rgba(6,8,11,${Math.min(1, dark * 1.5)})`; g.lineWidth = w + 0.6; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
    g.strokeStyle = `rgba(200,208,218,${dark * 0.25})`; g.lineWidth = Math.max(1, w * 0.5); g.beginPath(); g.moveTo(x0 + 1, y0 + 1); g.lineTo(x1 + 1, y1 + 1); g.stroke();
    if (rivets) {
      const len = Math.hypot(x1 - x0, y1 - y0), n = Math.round(len / 7);
      for (let i = 0; i <= n; i++) { const t = i / n; g.fillStyle = 'rgba(12,15,20,0.55)'; g.fillRect(x0 + (x1 - x0) * t - 1, y0 + (y1 - y0) * t + 4, 2, 2); }
    }
  };
  // chordwise breaks: slat / front spar / box / flap hinge / flap trailing edge
  const u = (v: number, w: number, dark: number, rivets = false) => line(U(v), 0, U(v), H, w, dark, rivets);
  u(0.095, 2, 0.28, false); u(0.17, 1.4, 0.5); u(0.36, 1.2, 0.4); u(0.58, 1.2, 0.4); u(0.69, 3, 0.8, true); u(0.93, 1.6, 0.55);
  // spanwise seams: slat segments forward of the break, skin panels over the box, flap segments aft
  const sl = [-4.6, -2.2, 0.2, 2.9, 5.6, 8.1];
  for (const z of sl) line(U(0), V(z), U(0.095), V(z), 1.6, 0.26, false);
  for (let z = -5.0; z < 8.8; z += 0.82) line(U(0.095), V(z), U(0.69), V(z), 1.1, 0.34, false);
  for (const z of [-3.6, 2.8, 4.9, 6.9]) { line(U(0.69), V(z - 0.5), U(0.93), V(z - 0.5), 2.2, 0.7, false); line(U(0.69), V(z + 0.5), U(0.93), V(z + 0.5), 2.2, 0.7, false); }
  // access panels: small rectangles on the box
  for (let i = 0; i < 70; i++) {
    const x = U(0.2 + r() * 0.36), y = V(Z0 + r() * (Z1 - Z0)), w = 14 + r() * 26, h = 9 + r() * 12;
    g.strokeStyle = 'rgba(14,17,22,0.38)'; g.lineWidth = 1; g.strokeRect(x, y, w, h);
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace; t.anisotropy = aniso;
  return { map: t };
}

export interface WingParts {
  group: Group;
  /** Materials that fade with the stand channel (explode, view modes). */
  materials: MeshStandardMaterial[];
  /** The ones that may be drawn opaque once fully faded in (no vertex alpha on them). */
  solid: MeshStandardMaterial[];
}

/**
 * @param R the engine's outer radius (model units)
 * @param topUnits the nacelle's upper line: radius in model units at an x relative to the engine centre
 * @param yc height of the engine axis above the floor
 */
export function buildWing(o: { R: number; yc: number; topUnits: (x: number) => number; coarse: boolean; anisotropy: number }): WingParts {
  const { R } = o;
  const { map } = skin(o.anisotropy, o.coarse ? 1024 : 2048);
  // the panel lines are painted into the skin colour; the same texture lifts the underside a little (emissive) so they read in the dim hall; no relief map (it doubled the cost of this big surface)
  // dark slate paint, matte: the engine is the bright thing in the room
  const base = { map, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.14, transparent: true, side: DoubleSide, vertexColors: true } as const;
  const wingColour = { color: 0x474d55, metalness: 0.04, roughness: 0.8, envMapIntensity: 0.12 };
  const wingMat = fogify(new MeshStandardMaterial({ ...base, ...wingColour }));
  const endMat = fogify(new MeshStandardMaterial({ ...base, ...wingColour }));
  // the pylon: plainer and darker, a few faint seams only
  const pc = canvas(256, 256), pg = pc.getContext('2d')!;
  pg.fillStyle = '#5a6068'; pg.fillRect(0, 0, 256, 256);
  pg.strokeStyle = 'rgba(8,10,13,0.22)'; pg.lineWidth = 2;
  for (const x of [0.3, 0.62]) { pg.beginPath(); pg.moveTo(x * 256, 0); pg.lineTo(x * 256, 256); pg.stroke(); }
  pg.beginPath(); pg.moveTo(0, 0.55 * 256); pg.lineTo(256, 0.55 * 256); pg.stroke();
  const pmap = new CanvasTexture(pc); pmap.colorSpace = SRGBColorSpace;
  const pylonMat = fogify(new MeshStandardMaterial({ map: pmap, emissive: 0x0b0d10, color: 0x3a4048, metalness: 0.04, roughness: 0.85, envMapIntensity: 0.1, transparent: true, side: DoubleSide, vertexColors: true }));
  const group = new Group();
  group.name = 'environment-wing';
  const wing = new Mesh(wingGeometry(), [wingMat, endMat]);
  const fair = new Mesh(canoes(), wingMat);
  const pylon = new Mesh(pylonGeometry((xR) => o.topUnits(xR * R) / R), pylonMat);
  for (const m of [wing, fair, pylon]) { m.frustumCulled = false; m.renderOrder = -2; m.castShadow = false; group.add(m); }
  group.scale.setScalar(R);
  group.position.set(0, o.yc, 0);
  return { group, materials: [wingMat, endMat, pylonMat], solid: [wingMat, pylonMat] };
}
