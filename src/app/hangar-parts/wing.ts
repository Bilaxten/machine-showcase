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

const Z0 = -7.2, Z1 = 8.8, NZ = 64, NX = 40;
const chordAt = (z: number) => 3.85 - 0.17 * z;
const leAt = (z: number) => -0.31 + 0.577 * z;
/** Height of the section's mean line above the engine axis: dihedral of about 3 degrees. */
const midAt = (z: number) => 1.92 + 0.06 * z;
const thick = (x: number) => 5 * 0.12 * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1036 * x ** 4);
const camberAt = (x: number) => 0.025 * 4 * x * (1 - x);
const fadeAt = (z: number) => MathUtils.smoothstep(z, Z0, Z0 + 3.2) * (1 - MathUtils.smoothstep(z, Z1 - 2.6, Z1));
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
      col.push(1, 1, 1, a);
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
  const jA = Math.ceil(((3.2 / (Z1 - Z0)) * NZ)), jB = Math.floor(((Z1 - Z0 - 2.6) / (Z1 - Z0)) * NZ), n = per * 6;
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
  const Y0 = 0.9, Y1 = 1.86;
  const lePts: [number, number][] = [], tePts: [number, number][] = [];
  for (let i = 0; i <= 48; i++) {
    lePts.push(bez([-1.02, Y0], [-0.78, 1.2], [-0.6, 1.5], [-0.36, Y1], i / 48));
    tePts.push(bez([1.5, Y0], [1.62, 1.0], [2.0, 1.4], [1.8, 1.84], i / 48));
  }
  const xAt = (pts: [number, number][], y: number) => {
    for (let i = 1; i < pts.length; i++) if (pts[i][1] >= y) { const [x0, y0] = pts[i - 1], [x1, y1] = pts[i]; return x0 + ((x1 - x0) * (y - y0)) / Math.max(1e-6, y1 - y0); }
    return pts[pts.length - 1][0];
  };
  const NY = 18, NXp = 28;
  const half = (x: number) => 5 * 0.07 * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1015 * x ** 4);
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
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
      uv.push(x * 0.7, k * 0.5);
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
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Flap-track fairings: long, slim canoes under the trailing edge, reaching back past it. */
function canoes(): BufferGeometry {
  const list: BufferGeometry[] = [];
  for (const z of [-5.6, -3.5, 2.7, 4.8, 6.8]) {
    const chord = chordAt(z), le = leAt(z), mid = midAt(z);
    const xc = 0.8, low = mid + (camberAt(xc) - thick(xc) * 0.8) * chord;
    const g = new SphereGeometry(1, 20, 12);
    g.applyMatrix4(new Matrix4().compose(new Vector3(le + 0.88 * chord, low - 0.03, z), new Quaternion(), new Vector3(0.62, 0.085, 0.085)));
    g.deleteAttribute('uv');
    const n = g.getAttribute('position').count;
    g.setAttribute('uv', new Float32BufferAttribute(new Float32Array(n * 2).fill(0.5), 2));
    g.setAttribute('color', new Float32BufferAttribute(new Float32Array(n * 4).fill(1), 4));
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
  u(0.095, 3, 0.8, true); u(0.17, 1.4, 0.5); u(0.36, 1.2, 0.4); u(0.58, 1.2, 0.4); u(0.69, 3, 0.8, true); u(0.93, 1.6, 0.55);
  // spanwise seams: slat segments forward of the break, skin panels over the box, flap segments aft
  const sl = [-6.6, -5.2, -3.9, -2.6, -1.2, 0.2, 1.5, 2.9, 4.2, 5.6, 6.9, 8.1];
  for (const z of sl) line(U(0), V(z), U(0.095), V(z), 2.4, 0.8, false);
  for (let z = -6.8; z < 8.8; z += 0.82) line(U(0.095), V(z), U(0.69), V(z), 1.1, 0.34, false);
  for (const z of [-5.6, -3.5, 2.7, 4.8, 6.8, 8.2]) { line(U(0.69), V(z - 0.5), U(0.93), V(z - 0.5), 2.2, 0.7, false); line(U(0.69), V(z + 0.5), U(0.93), V(z + 0.5), 2.2, 0.7, false); }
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
  const base = { map, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.22, transparent: true, side: DoubleSide } as const;
  const wingColour = { color: 0x8a929c, metalness: 0.1, roughness: 0.62, envMapIntensity: 0.3 };
  const wingMat = fogify(new MeshStandardMaterial({ ...base, ...wingColour }));
  const endMat = fogify(new MeshStandardMaterial({ ...base, ...wingColour, vertexColors: true }));
  const pylonMat = fogify(new MeshStandardMaterial({ ...base, color: 0x727a84, metalness: 0.15, roughness: 0.58, envMapIntensity: 0.3 }));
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
