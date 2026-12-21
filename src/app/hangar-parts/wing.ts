import {
  BufferGeometry, CylinderGeometry, Float32BufferAttribute, FrontSide, Group, LatheGeometry, Matrix4, Mesh, MeshStandardMaterial, MathUtils, Quaternion, SphereGeometry, Texture, Vector2, Vector3,
} from 'three';
import { WZ0, WZ1 } from '../room-paint/hangar-paint';
import { fogify } from './fog';
import { merge, strip } from './shared';

/**
 * The aircraft the engine hangs from: a swept, tapered wing with a real tip and winglet at its far end and its root on the aircraft's body at the
 * near end, a slim pylon that grows out of the nacelle and fairs into the wing's underside, flap-track fairings, and the body on its wheels.
 * Sizes are in units of the engine's outer radius R = 1 (the turbofan: R is 1.5 m, so the chord over the engine is 6.3 m, 12 % thick) and
 * scaled by the caller. The engine sits close under the wing and ahead of its leading edge. Nothing fades out: every end is a real one.
 */

/** Where the straight wing ends and the winglet begins; the root lies inside the body. */
const ZT = -7.4, NX = 36;
/** The body: axis z, radius, and the height of its belly over the floor. */
const BODY = { z: 14.4, r: 2, belly: 1.35 };
const chordAt = (z: number) => 4.2 + 0.28 * z;
const leAt = (z: number) => 0.42 - 0.5 * z;
/** Height of the section's mean line above the engine axis: the wing rises toward its tip. */
const midAt = (z: number) => 1.5 - 0.055 * z;
/** Nose-up setting of the section. */
const SET = 0.045;
const thick = (x: number) => 5 * 0.14 * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1036 * x ** 4);
const camberAt = (x: number) => 0.025 * 4 * x * (1 - x);
/** Height of the lower skin at chord position x (0-1) of station z. */
const lowAt = (x: number, z: number) => midAt(z) + (camberAt(x) - thick(x) * 0.85 - (x - 0.3) * SET) * chordAt(z);
/** Cosine-spaced chord positions: dense at both edges. */
const cos = (i: number, n: number) => 0.5 - 0.5 * Math.cos((Math.PI * i) / n);
const { smoothstep, lerp } = MathUtils;

interface Station { z: number; y: number; le: number; chord: number; tilt: number; t: number }
/** Root to tip, then the winglet: the path bends up while the chord closes, and the last station has no thickness (a closed end). */
function stations(): Station[] {
  const out: Station[] = [];
  const n = 46;
  for (let j = 0; j <= n; j++) { const z = lerp(WZ1, ZT, j / n); out.push({ z, y: midAt(z), le: leAt(z), chord: chordAt(z), tilt: Math.atan(0.055), t: 1 }); }
  let { z, y, le } = out[n];
  const c0 = chordAt(ZT), m = 18, len = 1.75;
  for (let j = 1; j <= m; j++) {
    const k = j / m, tilt = lerp(Math.atan(0.055), 1.22, smoothstep(k, 0, 0.55)), d = len / m;
    z -= Math.cos(tilt) * d; y += Math.sin(tilt) * d; le += d * lerp(0.5, 0.95, k);
    const round = Math.sqrt(Math.max(0, 1 - Math.max(0, (k - 0.86) / 0.14) ** 2));
    out.push({ z, y, le: le + (1 - round) * 0.25, chord: lerp(c0, 0.62, smoothstep(k, 0, 1) * 0.6 + k * 0.4) * (0.45 + 0.55 * round), tilt, t: lerp(1, 0.8, k) * round });
  }
  return out;
}

function wingGeometry(): BufferGeometry {
  const pos: number[] = [], col: number[] = [], uv: number[] = [], idx: number[] = [];
  const st = stations(), per = NX * 2 + 1;
  for (const s of st) {
    const sy = Math.cos(s.tilt), sz = Math.sin(s.tilt), v = (s.z - WZ0) / (WZ1 - WZ0);
    for (let i = 0; i < per; i++) {
      const up = i <= NX, x = cos(up ? NX - i : i - NX, NX); // from the trailing edge over the top to the leading edge and back below
      const h = (camberAt(x) + (up ? 1 : -0.85) * thick(x) * s.t - (x - 0.3) * SET * sy) * s.chord;
      pos.push(s.le + x * s.chord, s.y + h * sy, s.z + h * sz);
      // contact darkening where the pylon and the body meet the underside
      const ao = up ? 1 : (1 - 0.5 * Math.exp(-((s.z / 0.6) ** 2)) * smoothstep(x, 0, 0.08) * (1 - smoothstep(x, 0.4, 0.6))) * (1 - 0.45 * smoothstep(s.z, 9.5, 12.4));
      col.push(ao, ao, ao); uv.push(x, v);
    }
  }
  for (let j = 0; j < st.length - 1; j++) for (let i = 0; i < per - 1; i++) {
    const a = j * per + i, b = a + 1, c = a + per, d = c + 1;
    idx.push(a, b, c, b, d, c);
  }
  return finish(pos, col, uv, idx);
}

function finish(pos: number[], col: number[], uv: number[], idx: number[]): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

/**
 * Pylon: lofted along the engine's axis. It starts as a thin edge on the nacelle's crown, climbs to the wing's leading edge, runs on under the wing
 * and closes to a point there; behind the nacelle's exit its lower edge leaves the engine and rises to the skin. Every cross-section is a closed
 * rounded slab, a little wider where it stands on the nacelle and where it meets the wing (fillets).
 */
function pylonGeometry(top: (xR: number) => number, xe: number): BufferGeometry {
  const X0 = -0.72, X1 = leAt(0) + chordAt(0) * 0.62, NS = 60, NR = 40;
  const pos: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [];
  const wingIn = (x: number) => { const u = MathUtils.clamp((x - leAt(0)) / chordAt(0), 0.01, 1); return midAt(0) + (camberAt(u) - (u - 0.3) * SET) * chordAt(0); };
  const lead = leAt(0) + 0.1;
  for (let j = 0; j <= NS; j++) {
    const k = j / NS, x = lerp(X0, X1, k);
    // upper edge: a long S from the crown into the leading edge, then inside the wing
    const s = smoothstep(x, X0 - 0.15, lead + 0.1), T = x < lead ? lerp(top(x) - 0.03, wingIn(lead), s * s * (1.6 - 0.6 * s)) : wingIn(x);
    // lower edge: inside the nacelle, then from its exit up to the skin
    const r = MathUtils.clamp((x - xe) / (X1 - xe), 0, 1), B = x <= xe ? top(x) - 0.1 : lerp(top(xe) - 0.1, wingIn(X1) - 0.02, r ** 0.82);
    const w = 0.125 * Math.sqrt(smoothstep(x, X0 - 0.02, 0.35)) * (1 - 0.86 * smoothstep(x, 0.9, X1)) + 0.004;
    const foot = Math.min(top(x), T), skin = x > lead ? lowAt((x - leAt(0)) / chordAt(0), 0) : 99;
    for (let i = 0; i <= NR; i++) {
      const a = (i / NR) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      const cy = (T + B) / 2, hy = Math.max((T - B) / 2, 0.01), y = cy + hy * Math.sign(sa) * Math.abs(sa) ** 0.7;
      const fil = 1 + 0.7 * (x < xe ? Math.exp(-Math.max(0, y - foot + 0.02) / 0.05) : 0) + 0.8 * Math.exp(-Math.max(0, skin - y) / 0.06);
      pos.push(x, y, w * fil * Math.sign(ca) * Math.abs(ca) ** 0.45);
      uv.push(k, (y - 0.6) / 1.1);
      const c = (0.5 + 0.5 * smoothstep(y - foot, -0.02, 0.2)) * (1 - 0.45 * smoothstep(y, skin - 0.22, skin));
      col.push(c, c, c);
    }
  }
  const per = NR + 1;
  for (let j = 0; j < NS; j++) for (let i = 0; i < NR; i++) { const a = j * per + i, b = a + 1, c = a + per, d = c + 1; idx.push(a, c, b, b, c, d); }
  return finish(pos, col, uv, idx);
}

/** Flap-track fairings: slim canoes under the trailing edge, reaching back past it. */
function canoes(): BufferGeometry {
  const list: BufferGeometry[] = [];
  for (const z of [-5.6, -2.6, 3.4, 6.2, 9.0]) {
    const chord = chordAt(z), k = (0.75 * chord) / 4.2, g = new SphereGeometry(1, 24, 14);
    g.applyMatrix4(new Matrix4().compose(new Vector3(leAt(z) + 0.9 * chord, lowAt(0.82, z) - 0.05 * k, z), new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), -0.05), new Vector3(0.95 * k, 0.12 * k, 0.1 * k)));
    const n = g.getAttribute('position').count;
    g.setAttribute('uv', new Float32BufferAttribute(new Float32Array(n * 2).fill(0.5), 2));
    g.setAttribute('color', new Float32BufferAttribute(new Float32Array(n * 3).fill(0.8), 3));
    list.push(g);
  }
  return merge(list);
}

/** The aircraft's body over the wing root: nose to tail cone, belly fairing, a row of windows, wheels on the floor. Vertex colours, lit from above. */
function bodyGeometry(floor: number, coarse: boolean): BufferGeometry {
  const list: BufferGeometry[] = [], { z, r } = BODY, ay = floor + BODY.belly + r;
  const paint = (g0: BufferGeometry, c: number, lo = 0.5) => {
    const g = strip(g0), n = g.getAttribute('normal'), a = new Float32Array(n.count * 3);
    for (let i = 0; i < n.count; i++) a.fill(c * (lo + (1 - lo) * (n.getY(i) * 0.5 + 0.5)), i * 3, i * 3 + 3);
    g.setAttribute('color', new Float32BufferAttribute(a, 3)); list.push(g);
  };
  const prof: [number, number][] = [];
  for (let i = 0; i <= 10; i++) { const t = i / 10; prof.push([-15 + 4.4 * t, r * Math.sqrt(1 - (1 - t) ** 2.1) || 0.001]); }
  for (let i = 1; i <= 12; i++) { const t = i / 12; prof.push([7 + 12 * t, r * (1 - 0.94 * t ** 1.7)]); }
  prof.splice(11, 0, [7, r]);
  const tube = new LatheGeometry(prof.map(([x, q]) => new Vector2(q, x)), coarse ? 28 : 48).rotateZ(-Math.PI / 2);
  const p = tube.getAttribute('position');
  for (let i = 0; i < p.count; i++) { const x = p.getX(i); p.setY(i, p.getY(i) + (x > 7 ? 1.25 * ((x - 7) / 12) ** 1.6 : x < -10.6 ? -0.35 * ((-10.6 - x) / 4.4) ** 2 : 0)); }
  tube.computeVertexNormals();
  paint(tube.translate(0, ay, z), 0.42);
  paint(new SphereGeometry(1, 32, 16).scale(5.6, 0.95, 2.12).translate(-2.4, ay - 1.42, z), 0.36);
  for (let x = -9.6; x < 8; x += 0.42) paint(new CylinderGeometry(0.075, 0.075, 0.02, 8).scale(1, 1, 1.45).rotateX(Math.PI / 2).translate(x, ay + 0.42, z - Math.sqrt(r * r - 0.42 ** 2) - 0.004), 0.02, 1);
  // gear: two main legs with four wheels each, a nose leg with two
  const wheel = (x: number, zz: number, q: number, w: number) => { paint(new CylinderGeometry(q, q, w, 20).rotateX(Math.PI / 2).translate(x, floor + q, zz), 0.02, 0.7); paint(new CylinderGeometry(q * 0.5, q * 0.5, w * 1.06, 14).rotateX(Math.PI / 2).translate(x, floor + q, zz), 0.22, 0.6); };
  for (const s of [-1, 1]) {
    const gx = 0.2, gz = z + s * 2.25;
    paint(new CylinderGeometry(0.12, 0.12, 1.75, 12).translate(gx, floor + 1.25, gz), 0.3);
    for (const dx of [-0.48, 0.48]) for (const dz of [-0.24, 0.24]) wheel(gx + dx, gz + dz, 0.4, 0.24);
  }
  paint(new CylinderGeometry(0.08, 0.08, 1.5, 12).translate(-10.4, floor + 1, z), 0.3);
  for (const dz of [-0.17, 0.17]) wheel(-10.4, z + dz, 0.3, 0.18);
  return merge(list);
}

export interface WingParts {
  group: Group;
  /** Materials that fade with the stand channel (explode, view modes). */
  materials: MeshStandardMaterial[];
  /** The ones that may be drawn opaque once fully faded in. */
  solid: MeshStandardMaterial[];
}

/**
 * @param R the engine's outer radius (model units)
 * @param topUnits the nacelle's upper line: radius in model units at an x relative to the engine centre; `exit` is the x of its rear edge
 * @param skin the wing's painted skin (room-paint/hangar-paint.ts paintSkin); `pylon` the pylon's
 * @param yc height of the engine axis above the floor
 */
export function buildWing(o: { R: number; yc: number; exit: number; coarse: boolean; topUnits: (x: number) => number; skin: Texture; pylon: Texture }): WingParts {
  const { R } = o;
  // the panel lines are painted into the skin colour; the same texture lifts the underside a little (emissive) so they read in the dim hall; no relief map (it doubled the cost of this big surface)
  const wingMat = fogify(new MeshStandardMaterial({ map: o.skin, emissive: 0xffffff, emissiveMap: o.skin, emissiveIntensity: 0.17, color: 0x9aa0a8, metalness: 0.04, roughness: 0.52, envMapIntensity: 0.5, transparent: true, side: FrontSide, vertexColors: true }));
  const pylonMat = fogify(new MeshStandardMaterial({ map: o.pylon, emissive: 0x0b0d10, color: 0xe2e5e8, metalness: 0.04, roughness: 0.5, envMapIntensity: 0.6, transparent: true, side: FrontSide, vertexColors: true }));
  const bodyMat = fogify(new MeshStandardMaterial({ emissive: 0x0c0e11, metalness: 0.04, roughness: 0.42, envMapIntensity: 0.6, transparent: true, side: FrontSide, vertexColors: true }));
  // the camera may be pulled back through the body: once it is past the body's axis the body is not drawn, so it never stands in front of the engine
  const before = bodyMat.onBeforeCompile;
  bodyMat.onBeforeCompile = (s, r) => {
    before.call(bodyMat, s, r);
    s.vertexShader = s.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n if (cameraPosition.z > (modelMatrix * vec4(0.0, 0.0, ' + BODY.z.toFixed(2) + ', 1.0)).z) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);');
  };
  bodyMat.customProgramCacheKey = () => 'hangar-body';
  const group = new Group();
  group.name = 'environment-wing';
  const wing = new Mesh(wingGeometry(), wingMat), fair = new Mesh(canoes(), wingMat);
  const pylon = new Mesh(pylonGeometry((xR) => o.topUnits(xR * R) / R, o.exit / R), pylonMat);
  const body = new Mesh(bodyGeometry(-o.yc / R, o.coarse), bodyMat);
  for (const m of [wing, fair, pylon, body]) { m.frustumCulled = false; m.renderOrder = -2; m.castShadow = false; group.add(m); }
  group.scale.setScalar(R);
  group.position.set(0, o.yc, 0);
  return { group, materials: [wingMat, pylonMat, bodyMat], solid: [wingMat, pylonMat, bodyMat] };
}
