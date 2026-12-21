import {
  BufferGeometry, DoubleSide, Float32BufferAttribute, Group, Matrix4, Mesh, MeshStandardMaterial, MathUtils, Quaternion, SphereGeometry, Texture, Vector3,
} from 'three';
import { fogify } from './fog';
import { merge } from './shared';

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
 * @param skin the wing's painted skin (room-paint/hangar-paint.ts paintSkin); `pylon` the pylon's
 * @param yc height of the engine axis above the floor
 */
export function buildWing(o: { R: number; yc: number; topUnits: (x: number) => number; skin: Texture; pylon: Texture }): WingParts {
  const { R } = o;
  const map = o.skin;
  // the panel lines are painted into the skin colour; the same texture lifts the underside a little (emissive) so they read in the dim hall; no relief map (it doubled the cost of this big surface)
  // dark slate paint, matte: the engine is the bright thing in the room
  const base = { map, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.14, transparent: true, side: DoubleSide, vertexColors: true } as const;
  const wingColour = { color: 0x474d55, metalness: 0.04, roughness: 0.8, envMapIntensity: 0.12 };
  const wingMat = fogify(new MeshStandardMaterial({ ...base, ...wingColour }));
  const endMat = fogify(new MeshStandardMaterial({ ...base, ...wingColour }));
  // the pylon: plainer and darker, a few faint seams only
  const pmap = o.pylon;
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
