import { Color, Data3DTexture, LinearFilter, Matrix4, Mesh, MeshStandardMaterial, RGFormat, RepeatWrapping, UnsignedByteType, Vector3, type Object3D, type Texture } from 'three';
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

const HEAD = 'uniform highp sampler3D uVol; uniform vec3 uV0; uniform vec3 uV1;';
const CORNER = /* glsl */`
    vec2 oc = texture(uVol, (P + lkN * 0.020 - uV0) / uV1).rg, od = texture(uVol, (P + lkN * 0.055 - uV0) / uV1).rg;
    float corner = smoothstep(0.30, 0.95, oc.r) * uEnv.z, room = smoothstep(0.10, 0.62, od.g) * uEnv.z;
    float n1 = lkNoise(P * 38.0), bend = length(fwidth(lkN)) / max(px, 1e-6);
    lkAo = (1.0 - 0.60 * corner) * (1.0 - 0.32 * room);`;
const DIRT = /* glsl */`
    float up = smoothstep(0.3, 1.0, lkN.y);
    float dirt = clamp(corner * (0.55 + 0.9 * n1) + 0.10 * up * n1, 0.0, 1.0);`;
const paint = (chip: number) => /* glsl */`${CORNER}${DIRT}
    float wear = smoothstep(90.0, 260.0, bend) * smoothstep(0.42, 0.72, n1 * 0.6 + 0.4 * lkHash(floor(P * 420.0))) * (1.0 - corner) * ${chip.toFixed(2)} * smoothstep(0.004, 0.0012, px);
    c *= (0.90 + 0.20 * n1) * ${chip > 0.8 ? '1.75' : '1.6'};
    c = mix(c, vec3(0.030, 0.026, 0.020), dirt * 0.62); ro = mix(ro, 0.75, dirt * 0.8) + 0.10 * (n1 - 0.5);
    c = mix(c, vec3(0.34, 0.35, 0.36), wear * 0.75); me = mix(me, 0.8, wear);`;

/** uM: x,y = axis position (y,z) of the shaft for turning rings on faces along x; z,w = axis (x,z) for faces that look up. */
const SURF: Record<string, string> = {
  pcast: paint(0.9), psheet: paint(0.6),
  piron: `${CORNER}${DIRT} c *= 0.75 + 0.5 * lkNoise(P * 240.0) * smoothstep(0.004, 0.0015, px); c = mix(c, vec3(0.028, 0.024, 0.019), dirt * 0.6);
    float wear = smoothstep(90.0, 260.0, bend) * n1 * (1.0 - corner); c = mix(c, vec3(0.42), wear * 0.5); me = mix(me, 0.9, wear * 0.6); ro -= 0.15 * wear;`,
  pmach: /* glsl */`${CORNER}
    vec3 an = abs(lkN); vec2 q = an.y > 0.8 ? P.xz - uM.zw : P.yz - uM.xy; float rr = length(q);
    float face = max(smoothstep(0.90, 0.97, an.x), smoothstep(0.90, 0.97, an.y));
    float ring = lkNoise(vec3((face > 0.5 ? rr : P.x) * 1500.0, 2.0, 5.0)) * smoothstep(0.0016, 0.0004, px), wide = lkNoise(vec3((face > 0.5 ? rr : P.x) * 260.0, 7.0, 1.0)) * smoothstep(0.006, 0.0015, px);
    c *= 0.80 + 0.22 * ring + 0.16 * wide; ro += 0.16 * (ring - 0.5) + 0.08 * (n1 - 0.5);
    vec2 tq = vec2(-q.y, q.x) / max(rr, 1e-4); lkBr = an.y > 0.8 ? vec3(tq.x, 0.0, tq.y) : vec3(0.0, tq); lkAn = 0.75;
    c = mix(c, vec3(0.05, 0.042, 0.033), corner * (0.35 + 0.5 * n1)); ro = mix(ro, 0.6, corner * 0.6);`,
  pbolt: `${CORNER} c *= 0.92 + 0.2 * n1; lkAo = mix(lkAo, 1.0, 0.45); c = mix(c, vec3(0.10, 0.085, 0.065), corner * 0.35); ro += 0.12 * (n1 - 0.5);`,
  pplain: `${CORNER}${DIRT} c = mix(c, c * 0.35 + vec3(0.008, 0.007, 0.006), dirt * 0.7);`,
};

const SET: Record<string, { k: string; c?: [number, number, number]; r?: number; me?: number; rep?: number; ns?: number }> = {
  paint_base: { k: 'pcast', c: [0.036, 0.039, 0.044], r: 0.46, rep: 5, ns: 0.05 },
  cast_iron: { k: 'piron', c: [0.16, 0.163, 0.168], r: 0.52, me: 0.55, rep: 5, ns: 0.16 },
  steel_machined: { k: 'pmach', c: [0.62, 0.625, 0.63], r: 0.27, me: 1 },
  steel_zinc: { k: 'pbolt', c: [0.46, 0.47, 0.46], r: 0.4, me: 0.95 },
  fastener: { k: 'pbolt', c: [0.55, 0.545, 0.51], r: 0.3, me: 1 },
  bronze: { k: 'pmach', c: [0.72, 0.42, 0.17], r: 0.28, me: 1 },
  rubber: { k: 'pplain', c: [0.014, 0.014, 0.015], r: 0.75 },
  plastic_black: { k: 'pplain' },
  guard_yellow: { k: 'psheet', c: [0.40, 0.155, 0.006], r: 0.42 },
  guard_mesh: { k: 'psheet', c: [0.40, 0.155, 0.006], r: 0.42 },
};

export function pumpLook(root: Object3D): void {
  root.updateMatrixWorld(true);
  for (const [k, g] of Object.entries(SURF)) { addSurface(k, g); EXTRA[k] = HEAD; }
  Object.assign(uniforms, vol);
  const meshes: Mesh[] = [], mats = new Map<MeshStandardMaterial, string>();
  root.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh) return;
    m.userData.space = new Matrix4().copy(m.matrixWorld);
    let top: Object3D = m; while (top.parent && top.parent !== root) top = top.parent;
    if (!/__(m1|m3|b2)$/.test(`${top.name}`)) meshes.push(m); // the parts of the default configuration
    mats.set(m.material as MeshStandardMaterial, top.name);
  });
  occupancy(meshes);
  const mid = (n: string) => { const o = root.getObjectByName(n), p = new Vector3(), lo = new Vector3(1e9, 1e9, 1e9), hi = new Vector3(-1e9, -1e9, -1e9); o?.traverse((x) => { const m = x as Mesh; if (!m.isMesh) return; m.geometry.computeBoundingBox(); const b = m.geometry.boundingBox!; for (const v of [b.min, b.max]) { p.copy(v).applyMatrix4(m.matrixWorld); lo.min(p); hi.max(p); } }); return lo.add(hi).multiplyScalar(0.5); };
  const s = mid('shaft'), d = mid('discharge_flange'), reps = new Map<string, Texture>();
  const bump = (t: Texture, rep: number) => { const k = `${t.uuid}${rep}`; let x = reps.get(k); if (!x) { x = t.clone(); x.wrapS = x.wrapT = RepeatWrapping; x.repeat.copy(t.repeat).multiplyScalar(rep); x.needsUpdate = true; reps.set(k, x); } return x; };
  for (const mat of mats.keys()) {
    const set = SET[mat.name], cast = /^paint_.*_cast$/.test(mat.name), sheet = !cast && /^paint_(blue|green|grey)$/.test(mat.name);
    const kind = set?.k ?? (cast ? 'pcast' : sheet ? 'psheet' : '');
    if (!kind) continue;
    if (set?.c) mat.color = new Color(...set.c);
    if (set?.r) mat.roughness = set.r;
    if (set?.me !== undefined) mat.metalness = set.me;
    if (cast) mat.roughness = 0.42;
    if (sheet) mat.roughness = 0.34;
    const rep = set?.rep ?? (cast ? 4 : 1), ns = set?.ns ?? (cast ? 0.075 : sheet ? 0.008 : 0);
    if (mat.normalMap && ns) { mat.normalMap = bump(mat.normalMap, rep); mat.normalScale.set(ns, ns); }
    if (mat.roughnessMap && rep > 1) mat.roughnessMap = bump(mat.roughnessMap, rep);
    mat.userData = { ...mat.userData, look: kind, m: [s.y, s.z, d.x, d.z] };
  }
}
