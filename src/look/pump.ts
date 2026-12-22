import { Color, Data3DTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, Matrix4, Mesh, MeshStandardMaterial, RGBAFormat, RGFormat, RepeatWrapping, UnsignedByteType, Vector3, type MeshPhysicalMaterial, type Object3D, type Vector4 } from 'three';
import { lookHook } from '../rig';
import { CUT } from './cut';
import { addToSection, setCutUniform, stepSection } from './section';
import { addSurface, EXTRA, uniforms } from './surface';

/**
 * Pump surfaces. Where dirt gathers and where paint wears is not painted by hand: the assembled set is dropped into a small grid once, blurred
 * at two radii, and the shader reads how much metal stands in front of each point (corner) while the bend of the surface marks its edges.
 */
const CELL = 0.012;
const vol = { uVol: { value: null as Data3DTexture | null }, uV0: { value: new Vector3() }, uV1: { value: new Vector3(1, 1, 1) } };

function occupancy(meshes: Mesh[]) {
  const lo = new Vector3(1e9, 1e9, 1e9), hi = new Vector3(-1e9, -1e9, -1e9), a = new Vector3(), b = new Vector3(), c = new Vector3(), p = new Vector3();
  const pos: Float32Array[] = meshes.map((m) => { const at = m.geometry.attributes.position, out = new Float32Array(at.count * 3); for (let i = 0; i < at.count; i++) { p.fromBufferAttribute(at, i).applyMatrix4(m.matrixWorld); lo.min(p); hi.max(p); p.toArray(out, i * 3); } return out; });
  lo.subScalar(CELL * 7); hi.addScalar(CELL * 7);
  const nx = Math.ceil((hi.x - lo.x) / CELL), ny = Math.ceil((hi.y - lo.y) / CELL), nz = Math.ceil((hi.z - lo.z) / CELL), n = nx * ny * nz;
  let g = new Float32Array(n), t = new Float32Array(n);
  meshes.forEach((m, k) => {
    const P = pos[k], ix = m.geometry.index, cnt = ix ? ix.count : P.length / 3;
    for (let i = 0; i < cnt; i += 3) {
      a.fromArray(P, (ix ? ix.getX(i) : i) * 3); b.fromArray(P, (ix ? ix.getX(i + 1) : i + 1) * 3); c.fromArray(P, (ix ? ix.getX(i + 2) : i + 2) * 3);
      b.sub(a); c.sub(a);
      const s = Math.max(1, Math.ceil(Math.max(b.length(), c.length(), p.copy(b).sub(c).length()) / (CELL * 0.7)));
      for (let u = 0; u <= s; u++) for (let v = 0; v <= s - u; v++) {
        p.copy(a).addScaledVector(b, u / s).addScaledVector(c, v / s).sub(lo).divideScalar(CELL);
        g[(p.x | 0) + nx * ((p.y | 0) + ny * (p.z | 0))] = 1;
      }
    }
  });
  const blur = (step: number, len: number, rad: number) => { // running box along one axis
    const w = 1 / (2 * rad + 1);
    for (let i = 0; i < n; i++) if (Math.floor(i / step) % len === 0) {
      let sum = 0;
      for (let k = 0; k <= rad; k++) sum += g[i + k * step];
      for (let k = 0; k < len; k++) { t[i + k * step] = sum * w; if (k + rad + 1 < len) sum += g[i + (k + rad + 1) * step]; if (k - rad >= 0) sum -= g[i + (k - rad) * step]; }
    }
    [g, t] = [t, g];
  };
  const pass = (r: number) => { blur(1, nx, r); blur(nx, ny, r); blur(nx * ny, nz, r); };
  const out = new Uint8Array(n * 2);
  pass(1); pass(1);
  for (let i = 0; i < n; i++) out[i * 2] = Math.min(255, g[i] * 400);
  pass(3); pass(2);
  for (let i = 0; i < n; i++) out[i * 2 + 1] = Math.min(255, g[i] * 700);
  const tex = new Data3DTexture(out, nx, ny, nz);
  tex.format = RGFormat; tex.type = UnsignedByteType; tex.minFilter = tex.magFilter = LinearFilter; tex.unpackAlignment = 1; tex.needsUpdate = true;
  vol.uVol.value = tex; vol.uV0.value.copy(lo); vol.uV1.value.set(nx, ny, nz).multiplyScalar(CELL);
}

/** Fine grain (paint skin, sand-cast skin): a small tiling normal map made here, laid on along the main axis of the surface. */
function grain(N = 128): DataTexture {
  const h = new Float32Array(N * N);
  let seed = 11;
  const r = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  for (const [p, w] of [[16, 0.3], [32, 0.4], [64, 0.35]]) {
    const g = Float32Array.from({ length: p * p }, r), sm = (t: number) => t * t * (3 - 2 * t);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const fx = (x / N) * p, fy = (y / N) * p, ix = Math.floor(fx), iy = Math.floor(fy), tx = sm(fx - ix), ty = sm(fy - iy), at = (a: number, b: number) => g[(b % p) * p + (a % p)];
      h[y * N + x] += w * ((at(ix, iy) * (1 - tx) + at(ix + 1, iy) * tx) * (1 - ty) + (at(ix, iy + 1) * (1 - tx) + at(ix + 1, iy + 1) * tx) * ty);
    }
  }
  const out = new Uint8Array(N * N * 4), v = (x: number, y: number) => h[((y + N) % N) * N + ((x + N) % N)];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const k = (y * N + x) * 4;
    out[k] = 127.5 + 420 * (v(x - 1, y) - v(x + 1, y)); out[k + 1] = 127.5 + 420 * (v(x, y - 1) - v(x, y + 1)); out[k + 2] = 255 * v(x, y); out[k + 3] = 255;
  }
  const t = new DataTexture(out, N, N, RGBAFormat);
  t.wrapS = t.wrapT = RepeatWrapping; t.minFilter = LinearMipmapLinearFilter; t.magFilter = LinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}

const HEAD = `uniform highp sampler3D uVol; uniform vec3 uV0; uniform vec3 uV1; uniform sampler2D uGrain;
vec3 pgr(vec3 P, vec3 N, float s, float k, out float h) { vec3 a = abs(N); vec2 q = a.x > a.y && a.x > a.z ? P.yz : a.y > a.z ? P.xz : P.xy; vec4 t = texture2D(uGrain, q * s); h = t.b;
  vec2 d = (t.rg - 0.5) * k; return a.x > a.y && a.x > a.z ? vec3(0.0, d) : a.y > a.z ? vec3(d.x, 0.0, d.y) : vec3(d, 0.0); }`;
const CORNER = /* glsl */`
    vec2 oc = texture(uVol, (P + lkN * 0.020 - uV0) / uV1).rg, od = texture(uVol, (P + lkN * 0.055 - uV0) / uV1).rg;
    float corner = smoothstep(0.34, 0.95, oc.r) * uEnv.z, room = smoothstep(0.12, 0.66, od.g) * uEnv.z;
    float n1 = lkNoise(P * 38.0);
    lkAo = (1.0 - 0.50 * corner) * (1.0 - 0.30 * room);`;
/** Bends the shading normal by the grain: s repeats per metre, k strength. */
const GRAIN = (s: number, k: number) => /* glsl */`
    float gh; { vec3 gv = pgr(P, lkN, ${s.toFixed(1)}, ${k.toFixed(3)}, gh); normal = normalize(normal + (viewMatrix * vec4(gv, 0.0)).xyz); }`;
/** Paint: a full colour with a clear sheen, a little lighter where the film thins over an edge, dust only deep in the corners. */
const paint = (s: number, k: number, ro: number) => /* glsl */`${CORNER}${GRAIN(s, k)}
    float bend = length(fwidth(lkN)) / max(px, 1e-6);
    float edge = smoothstep(20.0, 420.0, bend) * (1.0 - corner) * smoothstep(0.003, 0.0008, px);
    c *= 0.95 + 0.10 * n1; c = mix(c, c * 1.35 + 0.012, 0.3 * edge);
    ro = ${ro.toFixed(2)} + 0.05 * (gh - 0.5);
    float dust = corner * (0.35 + 0.65 * n1) * uEnv.w; c = mix(c, c * 0.45 + vec3(0.010, 0.009, 0.007), 0.55 * dust); ro = mix(ro, 0.6, 0.7 * dust);`;

/** uM: x,y = axis position (y,z) of the shaft for turning rings on faces along x; z,w = axis (x,z) for faces that look up. */
const SURF: Record<string, string> = {
  pcast: paint(13.0, 0.055, 0.38), psheet: paint(5.0, 0.012, 0.33), pbase: paint(6.0, 0.05, 0.56),
  piron: `${CORNER}${GRAIN(10, 0.22)} c *= 0.85 + 0.3 * gh; ro += 0.1 * (gh - 0.5);`,
  pmach: /* glsl */`${CORNER}
    vec3 an = abs(lkN); vec2 q = an.y > 0.8 ? P.xz - uM.zw : P.yz - uM.xy; float rr = length(q);
    float face = max(smoothstep(0.90, 0.97, an.x), smoothstep(0.90, 0.97, an.y));
    float ring = lkNoise(vec3((face > 0.5 ? rr : P.x) * 1500.0, 2.0, 5.0)) * smoothstep(0.0016, 0.0004, px), wide = lkNoise(vec3((face > 0.5 ? rr : P.x) * 260.0, 7.0, 1.0)) * smoothstep(0.006, 0.0015, px);
    c *= 0.96 + 0.05 * ring + 0.03 * wide; ro += 0.025 * (ring - 0.5) + 0.05 * (n1 - 0.5);
    vec2 tq = vec2(-q.y, q.x) / max(rr, 1e-4); lkBr = an.y > 0.8 ? vec3(tq.x, 0.0, tq.y) : vec3(0.0, tq); lkAn = 0.75;
    c *= 1.0 - 0.35 * corner * n1; lkAo = mix(lkAo, 1.0, 0.3);`,
  pbolt: `${CORNER} c *= 0.92 + 0.16 * n1; lkAo = mix(lkAo, 1.0, 0.5); ro += 0.12 * (n1 - 0.5);`,
  pplain: `${CORNER}`,
};

const SET: Record<string, { k: string; c?: [number, number, number]; r?: number; me?: number }> = {
  paint_base: { k: 'pbase' },
  cast_iron: { k: 'piron', c: [0.20, 0.205, 0.21], r: 0.5, me: 0.6 },
  steel_machined: { k: 'pmach', c: [0.68, 0.685, 0.69], r: 0.24, me: 1 },
  rotor_steel: { k: 'pmach', c: [0.68, 0.685, 0.69], r: 0.24, me: 1 },
  fastener: { k: 'pbolt', c: [0.66, 0.655, 0.62], r: 0.28, me: 1 },
  bronze: { k: 'pmach', c: [0.80, 0.49, 0.20], r: 0.26, me: 1 },
  rubber: { k: 'pplain', c: [0.016, 0.016, 0.017], r: 0.7 },
  plastic_black: { k: 'pplain' },
  mark: { k: 'pplain' },
  guard_yellow: { k: 'psheet', c: [0.56, 0.235, 0.006] },
  guard_mesh: { k: 'psheet', c: [0.56, 0.235, 0.006] },
};

/** Cut faces: castings and frames brick red, the turning group blue, bronze stays bronze, bolts and bearings grey (the engine's colours). */
const TURNS = /^(shaft|impeller|coupling|coupling_hub_pump)$/;
function tone(mat: string, part: string): [string, string, number] | null {
  if (mat === 'plastic_black' && /^(shaft|casing_cover)$/.test(part)) return ['seal', CUT.ip, 6]; // the two rings of the shaft seal
  if (/^(guard_|nameplate|mark)/.test(mat)) return null;
  if (mat === 'bronze') return ['bronze', CUT.hp, 2];
  if (mat === 'rubber' || mat === 'plastic_black') return ['soft', '#2f3238', 4];
  if (mat === 'fastener') return ['bolt', CUT.fixed, 5];
  if (mat === 'rotor_steel' || TURNS.test(part)) return ['turn', CUT.lp, 3];
  if (mat === 'cast_iron' && part === 'motor') return ['core', CUT.core, 1];
  return ['cast', CUT.shell, 0];
}

export function pumpLook(root: Object3D): void {
  root.updateMatrixWorld(true);
  for (const [k, g] of Object.entries(SURF)) { addSurface(k, g); EXTRA[k] = HEAD; }
  Object.assign(uniforms, vol, { uGrain: { value: grain() } });
  const meshes: Mesh[] = [], mats = new Set<MeshStandardMaterial>();
  root.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh) return;
    m.userData.space = new Matrix4().copy(m.matrixWorld);
    let top: Object3D = m; while (top.parent && top.parent !== root) top = top.parent;
    if (!/__(m1|m3|b2)$/.test(`${top.name}`)) meshes.push(m); // the parts of the default configuration
    mats.add(m.material as MeshStandardMaterial);
  });
  occupancy(meshes);
  const mid = (n: string) => { const o = root.getObjectByName(n), p = new Vector3(), lo = new Vector3(1e9, 1e9, 1e9), hi = new Vector3(-1e9, -1e9, -1e9); o?.traverse((x) => { const m = x as Mesh; if (!m.isMesh) return; m.geometry.computeBoundingBox(); const b = m.geometry.boundingBox!; for (const v of [b.min, b.max]) { p.copy(v).applyMatrix4(m.matrixWorld); lo.min(p); hi.max(p); } }); return lo.add(hi).multiplyScalar(0.5); };
  const s = mid('shaft'), d = mid('discharge_flange');
  for (const mat of mats) {
    const cast = /^paint_.*_cast$/.test(mat.name), sheet = !cast && /^paint_(blue|green|grey)$/.test(mat.name);
    const set = SET[mat.name], kind = set?.k ?? (cast ? 'pcast' : sheet ? 'psheet' : '');
    if (!kind) continue;
    if (set?.c) mat.color = new Color(...set.c);
    if (set?.r) mat.roughness = set.r;
    if (set?.me !== undefined) mat.metalness = set.me;
    const coat = mat as MeshPhysicalMaterial;
    if (coat.isMeshPhysicalMaterial && /^paint/.test(mat.name)) { const base = mat.name === 'paint_base'; coat.clearcoat = base ? 0 : cast ? 0.32 : 0.2; coat.clearcoatRoughness = cast ? 0.2 : 0.22; coat.specularIntensity = base ? 0.45 : cast ? 0.8 : 0.6; }
    mat.userData = { ...mat.userData, look: kind, m: [s.y, s.z, d.x, d.z] };
  }
  // cut faces: own hook instead of the rig's back-face caps, because the pump's castings overlap
  const patch = lookHook.patch, tick = lookHook.tick;
  lookHook.patch = (sh, kind, m) => { setCutUniform(sh.uniforms.uCut as { value: Vector4 }); patch?.(sh, kind, m); };
  lookHook.cap = (m, part) => { const x = tone((m.material as MeshStandardMaterial).name, part); if (x) addToSection(m, x[0], x[1], x[2]); return null; };
  lookHook.tick = (explode, section, shell) => { tick?.(explode, section, shell); uniforms.uEnv.value.z *= 1 - 0.4 * section; stepSection(section); };
}
