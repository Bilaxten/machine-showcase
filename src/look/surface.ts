import { Matrix4, ShaderChunk, Vector4, type Material, type Mesh } from 'three';

/**
 * Surface shaders of the look: everything is computed from the position in the part's own space (no UVs, no textures), so it costs a few kB
 * of code and works on the rounded shells. A material names its surface in `userData.look`; `userData.m` holds four numbers for it.
 *
 * On top of the pattern, two things every metal needs here: brushed highlights (the reflection vector is bent along the tool marks) and
 * enclosure (a reflection ray that would hit the nacelle's own wall sees that wall, not the studio), which is what kept the inlet white.
 */
export const uniforms = {
  /** x: how closed the nacelle is (0-1), y: section cut on (0-1), z: how much of the pump's corner darkening shows, w: room light share. */
  uEnv: { value: new Vector4(1, 0, 1, 0) },
  uLE: { value: new Array<number>(24).fill(-3.5) },
};

const COMMON = /* glsl */`
varying vec3 vP; uniform vec4 uM; uniform vec4 uEnv; uniform float uLE[24];
vec3 lkBr; float lkAn; float lkAo; vec3 lkW; vec3 lkN;
float lkHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float lkNoise(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(lkHash(i), lkHash(i + vec3(1,0,0)), f.x), mix(lkHash(i + vec3(0,1,0)), lkHash(i + vec3(1,1,0)), f.x), f.y),
    mix(mix(lkHash(i + vec3(0,0,1)), lkHash(i + vec3(1,0,1)), f.x), mix(lkHash(i + vec3(0,1,1)), lkHash(i + vec3(1,1,1)), f.x), f.y), f.z); }
// a line of half width w at distance d, px = size of a pixel there: thin lines fade instead of flickering
float lkLine(float d, float w, float px) { return (1.0 - smoothstep(w, w + px, abs(d))) * min(1.0, 2.0 * w / px); }
float lkBox(vec2 q, vec2 h, float r) { vec2 d = abs(q) - h + r; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - r; }
// heat colours of steel and titanium: grey, straw, bronze, violet, blue
vec3 lkHeat(float t) {
  vec3 c = mix(vec3(0.56, 0.54, 0.51), vec3(0.74, 0.60, 0.37), smoothstep(0.0, 0.3, t));
  c = mix(c, vec3(0.56, 0.36, 0.20), smoothstep(0.3, 0.55, t));
  c = mix(c, vec3(0.27, 0.19, 0.27), smoothstep(0.55, 0.78, t));
  return mix(c, vec3(0.115, 0.150, 0.265), smoothstep(0.78, 1.0, t)); }
float lkWall = 0.3; // light on the wall a blocked reflection ends on
float lkVis(vec3 D, float ro) { // share of the reflection that leaves the duct
  if (uEnv.x < 0.01) return 1.0;
  float r2 = dot(lkW.yz, lkW.yz), rb = 2.0, s = 0.10 + 2.2 * ro;
  if (lkW.x < -5.28 || lkW.x > 2.55 || r2 > 4.5) return 1.0;
  float a = max(dot(D.yz, D.yz), 1e-4), b = dot(lkW.yz, D.yz), t = (-b + sqrt(max(b * b - a * (r2 - rb * rb), 0.0))) / a, xh = lkW.x + t * D.x;
  float front = lkW.x < -2.85 ? smoothstep(s, -s, xh + 5.15) : 0.0, rear = lkW.x > -2.75 ? smoothstep(-s, s, xh - 2.5) : 0.0;
  float v = max(front, (0.05 + 0.4 * smoothstep(-1.5, 1.8, lkW.x)) * rear), dm = min(xh + 5.3, 2.7 - xh);
  lkWall = (0.12 + 1.5 * smoothstep(1.2, -1.9, lkW.y + t * D.y)) * (0.25 + 1.1 / (1.0 + 0.45 * dm * dm));
  v = max(v, uEnv.y * smoothstep(-0.25, 0.35, D.z));
  return mix(1.0, v, uEnv.x); }
float lkOpen(vec3 N) { // the same for the diffuse light
  if (uEnv.x < 0.01) return 1.0;
  float r2 = dot(lkW.yz, lkW.yz);
  if (lkW.x < -5.28 || lkW.x > 2.55 || r2 > 4.5) return 1.0;
  float d = lkW.x < -2.85 ? lkW.x + 5.28 : 2.55 - lkW.x, f = lkW.x < -2.85 ? -N.x : N.x;
  float v = mix(1.0 - d / sqrt(d * d + 13.0), 4.0 / (4.0 + d * d), clamp(f, 0.0, 1.0));
  v = max(v, uEnv.y * (0.45 + 0.4 * N.z));
  return mix(1.0, 0.07 + 0.93 * v, uEnv.x); }
`;

/** Each surface edits: c colour, ro roughness, me metalness, h height (model units), lkBr/lkAn brush direction and strength, lkAo occlusion. */
const KINDS: Record<string, string> = {
  cowl: /* glsl */`
    float xr = P.x + 0.045 * P.y * (1.0 - smoothstep(-4.8, -3.02, P.x));
    if (!lkFr) { c = vec3(0.115, 0.150, 0.125) * (0.8 + 0.4 * lkNoise(P * 3.0)); ro = 0.65; me = 0.0; float rib = lkLine(mod(P.x + 0.2, 0.42) - 0.21, 0.02, px); c *= 1.0 + 1.2 * rib; }
    else {
      float side = P.z >= 0.0 ? 1.0 : -1.0, A = atan(abs(P.z), P.y), v = R * A; // 0 at the top, pi at the keel, both sides alike
      float keel = R * 3.14159 - v, j = 0.0, fine = 0.0;
      j = max(j, lkLine(xr + 4.80, 0.007, px)); j = max(j, lkLine(P.x + 3.02, 0.0075, px)); j = max(j, lkLine(P.x + 1.42, 0.0085, px));
      float doors = smoothstep(-3.03, -3.02, P.x);
      j = max(j, lkLine(keel, 0.0065, px) * doors); j = max(j, lkLine(v - 0.34, 0.0055, px) * doors);
      // latches along the keel, access panels, flush fasteners along the joints
      vec2 q = vec2(mod(P.x + 2.86, 0.52) - 0.26, keel - 0.0);
      float la = lkBox(q, vec2(0.095, 0.052), 0.02); fine = max(fine, lkLine(la, 0.0035, px) * doors);
      float p1 = lkBox(vec2(P.x + 2.18, v - R * 1.95), vec2(0.20, 0.135), 0.05), p2 = lkBox(vec2(P.x + 0.52, v - R * 2.12), vec2(0.14, 0.14), 0.14);
      float p3 = lkBox(vec2(P.x + 3.78, v - R * 1.72), vec2(0.115, 0.085), 0.03), p4 = lkBox(vec2(P.x - 0.62, v - R * 1.9), vec2(0.26, 0.10), 0.04);
      if (side < 0.0) { p1 = lkBox(vec2(P.x + 1.05, v - R * 2.0), vec2(0.15, 0.15), 0.15); p3 = 1.0; }
      float pd = min(min(p1, p2), min(p3, p4)); fine = max(fine, lkLine(pd, 0.0045, px));
      float f1 = length(vec2(abs(P.x + 3.02) - 0.045, mod(v, 0.085) - 0.0425)), f2 = length(vec2(abs(P.x + 1.42) - 0.05, mod(v, 0.085) - 0.0425));
      float f3 = length(vec2(xr + 4.755, mod(v, 0.07) - 0.035));
      float dots = lkLine(min(min(f1, f2), f3), 0.0065, px);
      // small stencils: a red hoist line and grey text blocks
      float red = lkLine(P.x + 2.42, 0.0085, px) * step(1.42, A) * step(A, 1.80) * step(0.35, fract(v * 9.0));
      red = max(red, lkLine(P.x + 2.42 + 0.05 * sign(A - 1.6), 0.02, px) * lkLine(abs(v - R * 1.61) - 0.19 * R, 0.006, px));
      vec2 tq = vec2(P.x + 2.14, v - R * 1.80); float txt = step(abs(tq.x), 0.10) * lkLine(mod(tq.y, 0.036) - 0.018, 0.0065, px) * step(abs(tq.y), 0.055) * step(0.3, lkHash(vec3(floor(tq.x * 85.0), floor(tq.y / 0.036), 3.0)));
      float streak = lkNoise(vec3(P.x * 0.7, v * 9.0, side)) * lkNoise(vec3(P.x * 2.0, v * 2.0, 4.0));
      c *= 1.0 - 0.09 * streak - 0.05 * smoothstep(1.2, 2.5, P.x);
      c = mix(c, vec3(0.42, 0.035, 0.03), red * 0.85); c = mix(c, vec3(0.10, 0.11, 0.12), txt * 0.7);
      c *= 1.0 - 0.80 * j - 0.55 * fine * (1.0 - j) - 0.30 * dots;
      ro = mix(0.23 + 0.10 * streak, 0.6, j);
      float edge = smoothstep(2.47, 2.475, P.x); me = edge; c = mix(c, vec3(0.62, 0.62, 0.62), edge); ro = mix(ro, 0.3, edge); // bare trailing edge
    }`,
  lip: /* glsl */`
    float d1 = abs(abs(P.y) - abs(P.z)) * 0.7071; float j = lkLine(d1, 0.004, px) * 0.8;
    float s = lkNoise(vec3(atan(P.z, P.y) * 90.0, P.x * 5.0, R * 5.0));
    ro = 0.085 + 0.05 * lkNoise(P * 2.3) + 0.03 * s; c *= 1.0 - 0.65 * j; lkBr = vec3(0.0, -lkW.z, lkW.y) / R; lkAn = 0.10;`,
  liner: /* glsl */`
    float A = atan(P.z, P.y), v = A * 2.0;
    float strip = smoothstep(-3.66, -3.655, P.x) * (1.0 - smoothstep(-3.14, -3.135, P.x)), fwd = 1.0 - smoothstep(-3.80, -3.79, P.x);
    float perf = max(fwd, smoothstep(-2.55, -2.54, P.x) * (1.0 - smoothstep(1.5, 1.6, P.x)));
    vec2 g = vec2(P.x, v) / 0.034; g.x += 0.5 * mod(floor(g.y), 2.0);
    float dots = lkLine(length(fract(g) - 0.5) * 0.034, 0.0085, px);
    c *= 1.0 - perf * (0.42 * dots * smoothstep(0.022, 0.006, px) + 0.08);
    float A3 = abs(sin(A * 1.5 + 0.7)) * 1.3; float j = max(lkLine(A3, 0.004, px) * fwd, max(lkLine(P.x + 3.80, 0.006, px), max(lkLine(P.x + 2.55, 0.006, px), lkLine(P.x + 1.42, 0.008, px))));
    c *= 1.0 - 0.6 * j;
    c = mix(c, vec3(0.235, 0.165, 0.115) * (0.85 + 0.3 * lkNoise(vec3(P.x * 60.0, A * 3.0, 0.0))), strip); ro = mix(ro, 0.75, strip);
    float ring = max(lkLine(P.x + 3.685, 0.022, px), lkLine(P.x + 3.11, 0.022, px)); c = mix(c, vec3(0.62), ring); me = ring; ro = mix(ro, 0.28, ring);`,
  spin: /* glsl */`
    float A = atan(P.z, P.y), w = 0.0;
    for (int i = 0; i < 2; i++) { float th = A + 3.14159 + 6.28318 * float(i), rr = 0.055 + 0.047 * th, hw = 0.010 + 0.0036 * th * smoothstep(7.9, 6.9, th); if (th < 7.9) w = max(w, (1.0 - smoothstep(hw, hw + px, abs(R - rr))) * smoothstep(7.9, 7.8, th)); }
    w = max(w, 1.0 - smoothstep(0.062, 0.062 + px, R));
    float bn = 20.0, ba = (fract(A / 6.28318 * bn) - 0.5) * 6.28318 / bn * R; float bo = length(vec2(ba, (R - 0.455) * 1.7));
    float ho = lkLine(bo, 0.013, px), rim = lkLine(bo - 0.016, 0.003, px); 
    c = mix(c, vec3(0.80, 0.77, 0.69), w * step(P.x, -3.62)); ro = mix(0.27, 0.5, w);
    c = mix(c, vec3(0.22), ho * step(P.x, -3.62)); me = 0.7 * ho; c *= 1.0 - 0.6 * rim; c *= 1.0 - 0.7 * lkLine(P.x + 3.64, 0.006, px);`,
  fan: /* glsl */`
    float k = clamp((R - 0.5) / 1.47, 0.0, 1.0) * 23.0; int i0 = int(floor(k)); float le = mix(uLE[i0], uLE[min(i0 + 1, 23)], fract(k)), d = P.x - le;
    float band = 1.0 - smoothstep(0.030, 0.034 + px, d), seam = lkLine(d - 0.034, 0.002, px);
    float s = lkNoise(vec3(P.x * 130.0, R * 2.0, atan(P.z, P.y) * 11.0)) * smoothstep(0.02, 0.003, px);
    c *= mix(0.86 + 0.16 * s, 1.0, 0.3); c = mix(c, vec3(0.80, 0.80, 0.79), band); c *= 1.0 - 0.45 * seam;
    ro = mix(0.33 + 0.10 * s, 0.17, band); lkBr = vec3(0.0, lkW.yz / R); lkAn = 0.55 * (1.0 - band);
    lkAo = mix(0.30, 1.0, smoothstep(0.48, 1.15, R)) * mix(0.72, 1.0, smoothstep(0.30, 0.0, d));`,
  plug: /* glsl */`
    float n = lkNoise(vec3(P.x * 5.0, atan(P.z, P.y) * 1.2, 1.0)) - 0.5, m = lkNoise(vec3(P.x * 70.0, 0.0, R)) * smoothstep(0.02, 0.004, px);
    float t = uM.x > 0.5 ? smoothstep(2.9, 3.55, P.x) * 0.50 + 0.52 - 0.10 * smoothstep(4.6, 5.4, P.x) : 0.40 + 0.34 * smoothstep(3.25, 3.86, P.x) - 0.12 * smoothstep(3.1, 2.9, P.x);
    c = lkHeat(clamp(t + 0.16 * n, 0.0, 1.0)); ro = 0.30 + 0.07 * m + 0.08 * n; if (!lkFr) { c = vec3(0.16, 0.15, 0.14); ro = 0.55; } lkBr = vec3(0.0, -lkW.z, lkW.y) / max(R, 0.02); lkAn = 0.45;
    float j = uM.x > 0.5 ? max(lkLine(P.x - 3.62, 0.004, px), lkLine(P.x - 4.62, 0.004, px)) : max(lkLine(P.x - 3.12, 0.004, px), lkLine(P.x - 3.78, 0.003, px));
    c *= 1.0 - 0.6 * j;`,
  // uM: x turning marks, y/z radii between which a blade row goes from dark root to lit tip, w heat colours (1 casing by x, 2 light straw)
  metal: /* glsl */`
    float m = lkNoise(vec3(P.x * 95.0, R * 40.0, 0.0)) * smoothstep(0.018, 0.003, px), n = lkNoise(P * 4.0);
    if (uM.x > 0.0) { ro += uM.x * 0.16 * (m - 0.4); c *= 1.0 - uM.x * 0.16 * m; lkBr = vec3(0.0, -lkW.z, lkW.y) / max(R, 0.02); lkAn = 0.6 * uM.x; if (!lkFr) { c *= 0.55; ro = 0.5; } }
    if (uM.w > 1.5) c *= mix(vec3(1.0), vec3(1.06, 0.93, 0.70), 0.35 + 0.5 * n);
    else if (uM.w > 0.5 && lkFr) { float t = 0.30 * smoothstep(0.3, 1.1, P.x) + 0.18 * smoothstep(1.3, 1.7, P.x) * (1.0 - smoothstep(1.95, 2.0, P.x)) + 0.28 * smoothstep(2.3, 2.9, P.x) + 0.18 * (n - 0.5) + 0.08 * (lkNoise(vec3(P.x * 14.0, 0.0, 2.0)) - 0.5); c *= lkHeat(clamp(t, 0.0, 1.0)) / 0.56; ro += 0.10 * (n - 0.5); }
    if (uM.z > 0.0) lkAo = mix(0.16, 1.0, smoothstep(uM.y, uM.z, R));`,
  comb: /* glsl */`
    float A = atan(P.z, P.y), a1 = (fract(A / 6.28318 * 40.0) - 0.5) * 6.28318 / 40.0 * R, a2 = (fract(A / 6.28318 * 80.0 + 0.5 * mod(floor(P.x / 0.036), 2.0)) - 0.5) * 6.28318 / 80.0 * R;
    float big = lkLine(length(vec2(a1, P.x - 0.665)), 0.016, px), small = lkLine(length(vec2(a2, mod(P.x, 0.036) - 0.018)), 0.0045, px);
    float n = lkNoise(P * 7.0); c *= mix(vec3(1.0), vec3(0.75, 0.62, 0.66), smoothstep(0.62, 0.86, P.x) * 0.8 + 0.3 * (n - 0.5)); c *= 1.0 - 0.92 * big - 0.6 * small; ro += 0.2 * (n - 0.4) + 0.3 * big;`,
};

export function addSurface(name: string, glsl: string) { KINDS[name] = glsl; }

const nav = new Matrix4();
/** Adds a surface to a program that the rig has already extended (see `lookHook` in src/rig.ts). */
export function patchSurface(sh: Parameters<Material['onBeforeCompile']>[0], kind: string, mesh: Mesh) {
  const body = KINDS[kind];
  if (!body) return;
  const mat = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).find((x) => x.userData.look === kind);
  mesh.updateMatrix();
  // the part node sits at the engine's origin: the mesh's own matrix (it undoes the file's quantising) leads to part space
  sh.uniforms.uPart = { value: (mesh.parent && mesh.userData.nested !== false ? mesh.matrix : nav.identity()).clone() };
  sh.uniforms.uM = { value: new Vector4(...((mat?.userData.m as number[] | undefined) ?? [0, 0, 0, 0]) as [number, number, number, number]) };
  Object.assign(sh.uniforms, uniforms);
  sh.vertexShader = sh.vertexShader.replace('void main() {', 'varying vec3 vP; uniform mat4 uPart;\nvoid main() {').replace('#include <project_vertex>', '#include <project_vertex>\n vP = (uPart * vec4(transformed, 1.0)).xyz;');
  const maps = ShaderChunk.lights_fragment_maps
    .replace('getIBLRadiance( geometryViewDir, geometryNormal, material.roughness )', 'getIBLRadiance( geometryViewDir, lkBend, material.roughness )');
  sh.fragmentShader = sh.fragmentShader
    .replace('void main() {', `${EXTRA[kind] ?? ''}\n${COMMON}\nvoid main() {`)
    .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
    lkW = vCutPos; lkAo = 1.0; lkAn = 0.0; lkBr = vec3(1.0, 0.0, 0.0); lkN = inverseTransformDirection(normal, viewMatrix);
    
    #ifdef FLIP_SIDED
      bool lkFr = false;
    #else
      bool lkFr = gl_FrontFacing;
    #endif
    { vec3 P = vP; float R = max(length(P.yz), 1e-4), px = max(length(dFdx(P)), length(dFdy(P))) * 0.8,  ro = roughnessFactor, me = metalnessFactor; vec3 c = diffuseColor.rgb;
      ${body}
      diffuseColor.rgb = c; roughnessFactor = clamp(ro, 0.05, 1.0); metalnessFactor = clamp(me, 0.0, 1.0); }`)
    .replace('#include <lights_fragment_maps>', `
    vec3 lkBv = normalize((viewMatrix * vec4(lkBr, 0.0)).xyz), lkBend = geometryNormal;
    if (lkAn > 0.0) { vec3 an = cross(cross(lkBv, geometryViewDir), lkBv); lkBend = normalize(mix(geometryNormal, normalize(an + geometryNormal * 0.001), lkAn * 0.55 * (1.0 - material.roughness * 0.5))); }
    ${maps}
    { vec3 D = inverseTransformDirection(reflect(-geometryViewDir, geometryNormal), viewMatrix);
      float vs = lkVis(D, material.roughness), vd = lkOpen(lkN);
      radiance = radiance * vs + (1.0 - vs) * vec3(0.115, 0.120, 0.130) * mix(lkWall, 0.8, 0.5 * uEnv.y);
      iblIrradiance *= vd; }`)
    .replace('#include <aomap_fragment>', `#include <aomap_fragment>
    reflectedLight.indirectDiffuse *= lkAo; reflectedLight.indirectSpecular *= mix(lkAo, 1.0, 0.15); reflectedLight.directSpecular *= lkAo * mix(1.0, lkOpen(lkN), 0.9); reflectedLight.directDiffuse *= lkAo * mix(1.0, lkOpen(lkN), 0.9);`);
}
/** Extra declarations a surface needs in front of main (uniforms, textures). */
export const EXTRA: Record<string, string> = {};
