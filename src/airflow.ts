import {
  BufferAttribute, BufferGeometry, Color, DoubleSide, FramebufferTexture, Group, LinearFilter, MathUtils, Mesh, ShaderMaterial, Vector2, Vector3, Vector4,
  type Camera, type Object3D, type Texture, type WebGLRenderer,
} from 'three';
import { FLOW_DASH_GLSL, weakGpu } from './flowShading';
import { reducedMotion } from './motion';
import type { Rig } from './rig';
import type { AirflowDef, AirflowStream, ViewMode } from './types';

/**
 * Airflow layer: thin flow lines with light travelling along them, a soft hot exhaust jet and a
 * faint heat haze behind the nozzle. Everything comes from `product.airflow` (stations, colour
 * ramps, plume profile, per-step emphasis); it is an illustration along computed paths, not a
 * simulation. No particles, no bloom, no afterburner.
 *
 * Cost: two draw calls for the lines, one for the jet, one for the haze (which copies a small part
 * of the frame). The line count and the haze drop automatically on weak GPUs or when frames are slow.
 */

const MAX_FOLLOW = 10;
const LINE_POINTS = 96;
/** Light period along a line (model units) and travel speed (units per second at full speed). */
const PERIOD = 3.2;
const TRAVEL = 2.6;
/** Line width in CSS pixels: the head of a dash is drawn at full width, its tail tapers to about a third. */
const LINE_PX = 2.5;
/** Plume noise scrolls with the flow, but compressed: at takeoff the jet must not flicker faster than the eye follows. */
const plumeRate = (flow: number) => Math.pow(Math.max(flow, 0), 0.6);
const rng = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

/** Monotone cubic interpolation through (xs, ys): no overshoot between the stations. */
function pchip(xs: number[], ys: number[]): (x: number) => number {
  const n = xs.length;
  const h: number[] = [], d: number[] = [];
  for (let i = 0; i < n - 1; i++) { h.push(xs[i + 1] - xs[i]); d.push((ys[i + 1] - ys[i]) / h[i]); }
  const m: number[] = new Array(n).fill(0);
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i]);
  return (x) => {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let i = 0;
    while (x > xs[i + 1]) i++;
    const t = (x - xs[i]) / h[i], t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h[i] * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h[i] * m[i + 1];
  };
}

// ---- line ribbons ----------------------------------------------------------------------------------

const LINE_VERT = /* glsl */ `
uniform vec2 uRes;
uniform float uPx;
uniform float uOffX[${MAX_FOLLOW}];
uniform float uOffV[${MAX_FOLLOW}];
uniform int uN;
uniform float uEmph;
uniform vec2 uFocus;
uniform float uFocusAmt;
uniform vec4 uShade[3];
varying vec3 vCutPos;
attribute vec3 aPrev;
attribute vec3 aNext;
attribute float aSide;
attribute float aU;
attribute float aLine;
attribute float aT;
attribute vec3 aCol;
varying float vU; varying float vSide; varying float vLine; varying float vT; varying vec3 vCol; varying float vAmp; varying float vX;

float offsetAt(float x) {
  if (uN < 1) return 0.0;
  if (x <= uOffX[0]) return uOffV[0];
  for (int i = 1; i < ${MAX_FOLLOW}; i++) {
    if (i >= uN) break;
    if (x <= uOffX[i]) { float k = (x - uOffX[i - 1]) / max(1e-4, uOffX[i] - uOffX[i - 1]); return mix(uOffV[i - 1], uOffV[i], k); }
  }
  return uOffV[uN - 1];
}
vec4 clipOf(vec3 p) { p.x += offsetAt(p.x); return projectionMatrix * modelViewMatrix * vec4(p, 1.0); }

void main() {
  vec4 c = clipOf(position), a = clipOf(aPrev), b = clipOf(aNext);
  vU = aU; vSide = aSide; vLine = aLine; vT = aT; vCol = aCol; vX = position.x;
  vCutPos = vec3(position.x + offsetAt(position.x), position.yz);
  float x = position.x;
  float inRange = smoothstep(uFocus.x - 0.4, uFocus.x + 0.1, x) * (1.0 - smoothstep(uFocus.y - 0.1, uFocus.y + 0.4, x));
  vAmp = uEmph * mix(1.0, mix(0.28, 1.0, inRange), uFocusAmt);
  // lines that cross an open panel (the card, the parts list, the sheet) thin out to a third, so text keeps its quiet ground
  vec2 ndc = c.xy / max(c.w, 0.05);
  for (int i = 0; i < 3; i++) {
    vec4 r = uShade[i];
    if (r.z > r.x) { vec2 e = smoothstep(r.xy - 0.04, r.xy + 0.04, ndc) * (1.0 - smoothstep(r.zw - 0.04, r.zw + 0.04, ndc)); vAmp *= 1.0 - 0.68 * e.x * e.y; }
  }
  if (c.w < 0.05) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec2 sc = c.xy / c.w * uRes * 0.5;
  vec2 sa = a.w > 0.05 ? a.xy / a.w * uRes * 0.5 : sc;
  vec2 sb = b.w > 0.05 ? b.xy / b.w * uRes * 0.5 : sc;
  vec2 d = sb - sa;
  d = length(d) > 1e-3 ? normalize(d) : vec2(1.0, 0.0);
  vec2 n = vec2(-d.y, d.x) * aSide * uPx * 0.5;
  gl_Position = c + vec4(n / (uRes * 0.5) * c.w, 0.0, 0.0);
}`;

const LINE_FRAG = /* glsl */ `
uniform float uPhase;
uniform float uAlpha;
uniform float uPeriod;
uniform float uStreak;
uniform vec4 uCut;
uniform float uHeat; uniform float uConeX;
uniform float uXray; uniform float uXrayFade;
varying vec3 vCutPos;
varying float vU; varying float vSide; varying float vLine; varying float vT; varying vec3 vCol; varying float vAmp; varying float vX;
${FLOW_DASH_GLSL}
void main() {
  if (dot(vCutPos, uCut.xyz) > uCut.w) discard;
  // moving dashes: a bright head with a fading tail behind it (the tail grows with the flow speed, like a streak), a faint line in between
  vec3 dh = flowDash(vU, uPhase, uPeriod, vLine, uStreak);
  float p = dh.x;
  float edge = 1.0 - smoothstep(dh.z * 0.5, dh.z, abs(vSide));
  float ends = smoothstep(0.0, 0.09, vT) * (1.0 - smoothstep(0.93, 1.0, vT));
  float a = uAlpha * vAmp * (0.15 + 0.85 * p) * edge * ends;
  if (a < 0.004) discard;
  vec3 base = vCol;
  // past the nozzle the lines lie over the dark exhaust cone: a warm line there reads as rust (as the jet's film did), so below the
  // hottest regime warm colours fade to a pale neutral there and dim a little
  float warm = clamp((base.r - base.b) * 2.5, 0.0, 1.0);
  float overCone = smoothstep(uConeX - 0.25, uConeX + 0.35, vX) * warm * (1.0 - uHeat);
  base = mix(base, vec3(dot(base, vec3(0.299, 0.587, 0.114))) * 1.08, overCone * 0.85);
  a *= 1.0 - overCone * 0.35;
  // x-ray: the cool air in front of the combustor (fan, compressor) is drawn lighter so the parts it overlaps stay readable; the hot core is not touched
  a *= mix(1.0, uXrayFade, uXray * (1.0 - smoothstep(0.55, 1.1, vX)));
  vec3 col = mix(base, vec3(1.0), 0.12 + 0.5 * dh.y + 0.18 * p);
  gl_FragColor = vec4(col, min(1.0, a * (1.0 + 0.5 * dh.y)));
  #include <colorspace_fragment>
}`;

/** X-ray: how much of the cool lines stays (`fade` alpha, `density` line share) per stream, so fan and compressor show through. */
const XRAY_COOL: Record<string, { fade: number; density: number }> = { core: { fade: 0.5, density: 0.65 }, bypass: { fade: 0.6, density: 0.5 } };

interface StreamLayer {
  def: AirflowStream;
  mesh: Mesh;
  mat: ShaderMaterial;
  lines: number;
  /** Eased emphasis and its target. */
  emph: number;
  goal: number;
  /** Eased 0-1 share of the x-ray look (lighter, thinner cool air). */
  xr: number;
  /** Part displacements (x) the line follows when the model explodes. */
  follow: { x: number; part: string }[];
}

// ---- jet and haze ----------------------------------------------------------------------------------

const NOISE = /* glsl */ `
float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vnoise(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float fbm(vec3 p) { return 0.6 * vnoise(p) + 0.3 * vnoise(p * 2.1 + 7.0) + 0.1 * vnoise(p * 4.3 + 3.0); }`;

const TUBE_VERT = /* glsl */ `
attribute float aAx;
varying float vAx; varying vec3 vN; varying vec3 vW;
void main() {
  vAx = aAx;
  vN = normalize(mat3(modelMatrix) * normal);
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const PLUME_FRAG = /* glsl */ `
uniform float uPhase; uniform float uAlpha; uniform float uHeat; uniform vec3 uHot; uniform vec3 uCool; uniform vec4 uCut;
varying float vAx; varying vec3 vN; varying vec3 vW;
${NOISE}
void main() {
  if (dot(vW, uCut.xyz) > uCut.w) discard;
  vec3 v = normalize(cameraPosition - vW);
  float body = pow(clamp(abs(dot(normalize(vN), v)), 0.0, 1.0), 1.6);
  float t = vAx;
  // the first part of the jet lies over the dark exhaust cone: an orange film there reads as rust, so only the hottest regime shows it
  float overCone = 1.0 - smoothstep(0.0, 0.32, t);
  body *= 1.0 - overCone * (1.0 - uHeat) * 0.95;
  float n = fbm(vec3(vW.x * 1.3 - uPhase * 1.6, vW.y * 2.4, vW.z * 2.4));
  float breakup = mix(0.55 + 0.9 * n, n * 1.8, smoothstep(0.1, 0.7, t));
  float fall = pow(1.0 - t, 1.7) * smoothstep(0.0, 0.14, t);
  float a = uAlpha * body * fall * clamp(breakup, 0.0, 1.4);
  if (a < 0.004) discard;
  vec3 col = mix(uHot, uCool, smoothstep(0.0, 0.55, t));
  gl_FragColor = vec4(col, a);
  #include <colorspace_fragment>
}`;

const HAZE_FRAG = /* glsl */ `
uniform sampler2D uScene; uniform vec2 uOrigin; uniform vec2 uSize; uniform float uPhase; uniform float uAmp; uniform float uPx; uniform vec4 uCut;
varying float vAx; varying vec3 vN; varying vec3 vW;
${NOISE}
void main() {
  if (dot(vW, uCut.xyz) > uCut.w) discard;
  vec3 v = normalize(cameraPosition - vW);
  float body = pow(clamp(abs(dot(normalize(vN), v)), 0.0, 1.0), 1.1);
  float fall = smoothstep(0.0, 0.12, vAx) * (1.0 - smoothstep(0.3, 1.0, vAx));
  float m = body * fall;
  if (m < 0.01) discard;
  float t = uPhase * 0.9;
  vec2 q = vec2(fbm(vec3(vW.x * 2.2 - t, vW.y * 3.1, vW.z * 3.1)), fbm(vec3(vW.x * 2.2 - t + 11.0, vW.y * 3.1 + 5.0, vW.z * 3.1 + 2.0))) - 0.5;
  vec2 uv = (gl_FragCoord.xy + q * 2.0 * uAmp * uPx * m - uOrigin) / uSize;
  uv = clamp(uv, vec2(0.002), vec2(0.998));
  // the canvas is transparent where no part is drawn (the studio backdrop is CSS), so only pixels the frame holds are redrawn
  vec4 s = texture2D(uScene, uv);
  gl_FragColor = vec4(s.rgb / max(s.a, 0.004), clamp(m * 2.5, 0.0, 1.0) * s.a);
}`;

/** Tube around +X with radius per x (profile), axial coordinate 0..1 as `aAx`. */
function tubeGeometry(profile: [number, number][], radiusScale = 1, rings = 64, steps = 36): BufferGeometry {
  const f = pchip(profile.map((p) => p[0]), profile.map((p) => p[1]));
  const x0 = profile[0][0], x1 = profile[profile.length - 1][0];
  const pos: number[] = [], nor: number[] = [], ax: number[] = [], idx: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps, x = x0 + (x1 - x0) * t;
    const r = f(x) * radiusScale, dr = (f(x + 0.02) - f(x - 0.02)) / 0.04 * radiusScale;
    for (let j = 0; j <= rings; j++) {
      const a = (j / rings) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      pos.push(x, r * c, r * s);
      const n = new Vector3(-dr, c, s).normalize();
      nor.push(n.x, n.y, n.z);
      ax.push(t);
    }
  }
  for (let i = 0; i < steps; i++) for (let j = 0; j < rings; j++) {
    const a = i * (rings + 1) + j, b = a + rings + 1;
    idx.push(a, a + 1, b, b, a + 1, b + 1);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
  g.setAttribute('aAx', new BufferAttribute(new Float32Array(ax), 1));
  g.setIndex(idx);
  return g;
}

export { weakGpu };

export class Airflow {
  readonly group = new Group();
  private layers: StreamLayer[] = [];
  private plume?: { mesh: Mesh; mat: ShaderMaterial; follow?: string; goal: number; emph: number };
  private haze?: { mesh: Mesh; mat: ShaderMaterial; tex?: FramebufferTexture; size: Vector2; origin: Vector2; box: Vector3[] };
  private vis = 0;
  private goalVis = 0;
  private phase = 0;
  private flow = 0;
  private mode: ViewMode = 'normal';
  private readonly weak: boolean;
  private readonly res = new Vector2(1, 1);
  private pixelRatio = 1;
  /** Averaged frame time (ms) while visible, and what the guard has taken away. */
  private frameMs = 16;
  private slow = 0;
  private lineShare = 1;
  private baseShare = 1;
  private stage = 0;
  hazeOn = false;
  /** CPU time of update() plus the haze copy (ms, smoothed): what the layer costs on the main thread. */
  cpuMs = 0;
  /** Operating regime: flow speed factor and line density factor, eased toward their goals. */
  private regime = { speed: 1, density: 1, goalSpeed: 1, goalDensity: 1 };
  private regimeSet = false;
  private streak = 0.4;
  private plumePhase = 0;
  private focus = new Vector2(0, 1);
  private focusAmt = 0;
  private focusGoal = 0;
  private emphasisGoal: Record<string, number> = {};
  private colors = new Map<string, Color>();
  private tmp = new Vector3();

  constructor(private def: AirflowDef, private rig: Rig, private renderer: WebGLRenderer) {
    for (const [k, v] of Object.entries(def.colors)) this.colors.set(k, new Color(v));
    this.weak = weakGpu(renderer);
    this.baseShare = this.lineShare = this.weak ? 0.5 : 1;
    for (const s of def.streams) this.layers.push(this.buildStream(s));
    if (def.plume) this.buildPlume(def.plume);
    this.group.visible = false;
    this.group.renderOrder = 20;
    this.setSize();
  }

  get visible() { return this.goalVis > 0; }
  get lines() { return this.layers.reduce((n, l) => n + Math.round(l.lines * this.lineShare * this.regime.density), 0); }
  get info() { return { lines: this.lines, haze: this.hazeOn, weak: this.weak, frameMs: this.frameMs, cpuMs: this.cpuMs, share: this.lineShare, stage: this.stage }; }

  private color(key: string): Color { return this.colors.get(key) ?? new Color('#888'); }

  private rampAt(ramp: [number, string][], x: number, out: Color): Color {
    if (x <= ramp[0][0]) return out.copy(this.color(ramp[0][1]));
    for (let i = 1; i < ramp.length; i++) {
      if (x <= ramp[i][0]) {
        const k = (x - ramp[i - 1][0]) / Math.max(1e-6, ramp[i][0] - ramp[i - 1][0]);
        return out.copy(this.color(ramp[i - 1][1])).lerp(this.color(ramp[i][1]), k);
      }
    }
    return out.copy(this.color(ramp[ramp.length - 1][1]));
  }

  // ---- build ---------------------------------------------------------------------------------

  private buildStream(def: AirflowStream): StreamLayer {
    const xs = def.stations.map((s) => s[0]);
    const rIn = pchip(xs, def.stations.map((s) => s[1]));
    const rOut = pchip(xs, def.stations.map((s) => s[2]));
    const swirl = pchip(xs, def.stations.map((s) => s[3] ?? 0));
    const pace = def.pace?.length ? pchip(def.pace.map((p) => p[0]), def.pace.map((p) => p[1])) : () => 1;
    const x0 = xs[0], x1 = xs[xs.length - 1];
    const rand = rng(def.id.length * 977 + def.rings * 31 + def.perRing);

    // one entry per line, then shuffled so that any prefix of the list is an even sample (line count LOD)
    const specs: { s: number; a: number; v: number }[] = [];
    for (let i = 0; i < def.rings; i++) for (let j = 0; j < def.perRing; j++) {
      specs.push({ s: Math.min(0.96, Math.max(0.04, (i + 0.5 + (rand() - 0.5) * 0.5) / def.rings)), a: ((j + (i % 2) * 0.5 + (rand() - 0.5) * 0.35) / def.perRing) * Math.PI * 2, v: rand() });
    }
    for (let i = specs.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [specs[i], specs[j]] = [specs[j], specs[i]]; }

    const K = LINE_POINTS, V = K * 2;
    const n = specs.length;
    const pos = new Float32Array(n * V * 3), prev = new Float32Array(n * V * 3), next = new Float32Array(n * V * 3);
    const side = new Float32Array(n * V), u = new Float32Array(n * V), line = new Float32Array(n * V), tt = new Float32Array(n * V), col = new Float32Array(n * V * 3);
    const index = new Uint32Array(n * (K - 1) * 6);
    const c = new Color();
    const pts = new Float32Array(K * 3), arc = new Float32Array(K), cols = new Float32Array(K * 3);
    specs.forEach((sp, li) => {
      let len = 0, warp = 0;
      for (let k = 0; k < K; k++) {
        const x = x0 + (x1 - x0) * (k / (K - 1));
        const r = rIn(x) + (rOut(x) - rIn(x)) * sp.s;
        const a = sp.a + swirl(x);
        pts[k * 3] = x; pts[k * 3 + 1] = r * Math.cos(a); pts[k * 3 + 2] = r * Math.sin(a);
        if (k) {
          const du = Math.hypot(pts[k * 3] - pts[k * 3 - 3], pts[k * 3 + 1] - pts[k * 3 - 2], pts[k * 3 + 2] - pts[k * 3 - 1]);
          len += du;
          // dashes are laid out in a warped length (u / pace): where the flow is quicker (the nozzle) they travel faster and stretch
          warp += du / Math.max(0.2, pace(x));
        }
        arc[k] = warp;
        this.rampAt(def.ramp, x, c);
        cols[k * 3] = c.r; cols[k * 3 + 1] = c.g; cols[k * 3 + 2] = c.b;
      }
      for (let k = 0; k < K; k++) for (let sd = 0; sd < 2; sd++) {
        const vi = li * V + k * 2 + sd;
        const pk = Math.max(0, k - 1), nk = Math.min(K - 1, k + 1);
        for (let d = 0; d < 3; d++) { pos[vi * 3 + d] = pts[k * 3 + d]; prev[vi * 3 + d] = pts[pk * 3 + d]; next[vi * 3 + d] = pts[nk * 3 + d]; col[vi * 3 + d] = cols[k * 3 + d]; }
        side[vi] = sd ? 1 : -1; u[vi] = arc[k]; line[vi] = sp.v; tt[vi] = k / (K - 1);
      }
      for (let k = 0; k < K - 1; k++) {
        const b = li * V + k * 2, o = (li * (K - 1) + k) * 6;
        index.set([b, b + 1, b + 2, b + 1, b + 3, b + 2], o);
      }
    });
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(pos, 3));
    g.setAttribute('aPrev', new BufferAttribute(prev, 3));
    g.setAttribute('aNext', new BufferAttribute(next, 3));
    g.setAttribute('aSide', new BufferAttribute(side, 1));
    g.setAttribute('aU', new BufferAttribute(u, 1));
    g.setAttribute('aLine', new BufferAttribute(line, 1));
    g.setAttribute('aT', new BufferAttribute(tt, 1));
    g.setAttribute('aCol', new BufferAttribute(col, 3));
    g.setIndex(new BufferAttribute(index, 1));

    const follow = (def.follow ?? []).filter(([, id]) => this.rig.parts.has(id)).slice(0, MAX_FOLLOW).map(([x, part]) => ({ x, part }));
    const mat = new ShaderMaterial({
      vertexShader: LINE_VERT, fragmentShader: LINE_FRAG, transparent: true, depthWrite: false, depthTest: true, side: DoubleSide,
      uniforms: {
        uRes: { value: this.res }, uPx: { value: LINE_PX }, uPhase: { value: 0 }, uAlpha: { value: 0 }, uPeriod: { value: PERIOD }, uStreak: { value: 0.4 },
        uOffX: { value: new Array(MAX_FOLLOW).fill(0) }, uOffV: { value: new Array(MAX_FOLLOW).fill(0) }, uN: { value: follow.length },
        uEmph: { value: 1 }, uFocus: { value: this.focus }, uFocusAmt: { value: 0 }, uShade: { value: this.shade }, uCut: this.rig.cut,
        uHeat: { value: 0 }, uConeX: { value: this.def.plume?.profile[0][0] ?? 1e6 }, uXray: { value: 0 }, uXrayFade: { value: XRAY_COOL[def.id]?.fade ?? 0.5 },
      },
    });
    follow.forEach((f, i) => { mat.uniforms.uOffX.value[i] = f.x; });
    const mesh = new Mesh(g, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 20;
    this.group.add(mesh);
    return { def, mesh, mat, lines: n, emph: 1, goal: 1, xr: 0, follow };
  }

  private buildPlume(p: NonNullable<AirflowDef['plume']>) {
    const mat = new ShaderMaterial({
      vertexShader: TUBE_VERT, fragmentShader: PLUME_FRAG, transparent: true, depthWrite: false,
      uniforms: { uPhase: { value: 0 }, uAlpha: { value: 0 }, uHeat: { value: 0 }, uHot: { value: this.color(p.hot) }, uCool: { value: this.color(p.cool) }, uCut: this.rig.cut },
    });
    const mesh = new Mesh(tubeGeometry(p.profile), mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 21;
    this.group.add(mesh);
    this.plume = { mesh, mat, follow: p.follow, goal: 1, emph: 1 };
    this.plume.mat.uniforms.uAlpha.value = 0;

    if (p.haze) {
      const hazeMat = new ShaderMaterial({
        vertexShader: TUBE_VERT, fragmentShader: HAZE_FRAG, transparent: true, depthWrite: false,
        uniforms: { uScene: { value: null as Texture | null }, uOrigin: { value: new Vector2() }, uSize: { value: new Vector2(1, 1) }, uPhase: { value: 0 }, uAmp: { value: 5 * p.haze.strength }, uPx: { value: 1 }, uCut: this.rig.cut },
      });
      const hmesh = new Mesh(tubeGeometry(p.profile.map(([x, r]) => [x + 0.2, r * p.haze!.radius / p.profile[0][1] * 0.95 + 0.25] as [number, number])), hazeMat);
      hmesh.frustumCulled = false;
      hmesh.renderOrder = 22;
      hmesh.visible = false;
      hmesh.onBeforeRender = (r, _s, camera) => this.copyForHaze(r, camera);
      this.group.add(hmesh);
      const bb = hmesh.geometry.boundingBox ?? (hmesh.geometry.computeBoundingBox(), hmesh.geometry.boundingBox!);
      const box: Vector3[] = [];
      for (const x of [bb.min.x, bb.max.x]) for (const y of [bb.min.y, bb.max.y]) for (const z of [bb.min.z, bb.max.z]) box.push(new Vector3(x, y, z));
      this.haze = { mesh: hmesh, mat: hazeMat, size: new Vector2(), origin: new Vector2(), box };
    }
  }

  // ---- state from the outside ----------------------------------------------------------------

  setSize() {
    this.pixelRatio = this.renderer.getPixelRatio();
    this.renderer.getDrawingBufferSize(this.res);
    for (const l of this.layers) l.mat.uniforms.uPx.value = LINE_PX * this.pixelRatio;
  }

  setVisible(on: boolean) {
    this.goalVis = on ? 1 : 0;
    if (on) this.group.visible = true;
  }

  /** Screen rectangles (clip space: left, bottom, right, top) the lines fade over; at most three. */
  readonly shade: Vector4[] = [new Vector4(), new Vector4(), new Vector4()];
  /** The panels that are open now, as CSS-pixel rectangles (left, top, right, bottom). */
  setShade(rects: { l: number; t: number; r: number; b: number }[]) {
    const w = window.innerWidth, h = window.innerHeight;
    this.shade.forEach((v, i) => {
      const r = rects[i];
      if (r && r.r > r.l && r.b > r.t) v.set((r.l / w) * 2 - 1, 1 - (r.b / h) * 2, (r.r / w) * 2 - 1, 1 - (r.t / h) * 2);
      else v.set(0, 0, 0, 0);
    });
  }

  /** Per-step emphasis (0-1 per stream id and `plume`) and an x range that stays bright; omitted: all lines full. */
  setEmphasis(emphasis?: Record<string, number>, focus?: [number, number]) {
    this.emphasisGoal = emphasis ?? {};
    if (focus) { this.focus.set(focus[0], focus[1]); this.focusGoal = 1; } else this.focusGoal = 0;
  }

  setMode(mode: ViewMode) {
    this.mode = mode;
    for (const l of this.layers) l.mat.depthTest = !(l.def.overlay && mode !== 'normal');
  }

  /**
   * Operating regime: `speed` scales how fast the light travels along the lines (1 = as authored), `density` (0-1) the share of
   * lines drawn (an idle engine moves less air). Both ease, so a regime change reads as the engine spooling up or down.
   */
  setRegime(speed: number, density: number, instant = false) {
    this.regime.goalSpeed = speed; this.regime.goalDensity = density;
    // the first regime a freshly built layer hears is its starting state; every later one eases
    if (instant || reducedMotion() || !this.regimeSet) { this.regime.speed = speed; this.regime.density = density; }
    this.regimeSet = true;
  }

  /** Flow rate that follows the fan spin (0 while the motion is paused) and the regime's speed factor. */
  private target(): number { return this.rig.playing ? Math.min(1, 0.35 + 0.65 * this.rig.timeScale) * this.regime.speed : 0; }

  update(dt: number) {
    if (this.vis <= 0.001 && this.goalVis === 0) { this.group.visible = false; return; }
    const t0 = performance.now();
    const k = reducedMotion() ? 1 : 1 - Math.exp(-dt * 6);
    this.vis += (this.goalVis - this.vis) * k;
    if (Math.abs(this.goalVis - this.vis) < 0.002) this.vis = this.goalVis;
    this.regime.speed += (this.regime.goalSpeed - this.regime.speed) * k * 0.5;
    this.regime.density += (this.regime.goalDensity - this.regime.density) * k * 0.5;
    this.flow += (this.target() - this.flow) * (reducedMotion() ? 0 : 1 - Math.exp(-dt * 2.5));
    if (this.flow < 0.01 && this.target() === 0) this.flow = 0;
    if (!reducedMotion()) { this.phase += dt * TRAVEL * this.flow; this.plumePhase += dt * TRAVEL * plumeRate(this.flow) * 1.2; }
    this.focusAmt += (this.focusGoal - this.focusAmt) * k;
    // the faster the flow, the longer the streaks (idle: short dashes, takeoff: long streaks)
    // tail = share of the dash period: idle 0.15 (about 0.5 units), cruise about 0.33, takeoff 0.9 (about 2.9 units, ~3x the old takeoff tail), so at takeoff a tail
    // spans many frames of the head's travel and reads as motion blur. The period itself stays fixed (changing it would slide the pattern during a regime change).
    this.streak = 0.15 + 0.75 * MathUtils.smoothstep(this.regime.speed, 0.3, 4.0);

    // the model's own explode stretches the lines with the parts they pass
    const exploded = this.rig.explodeT > 0.0005 || this.rig.exploding;
    const modeBoost = this.mode === 'normal' ? 1 : 1.12;
    for (const l of this.layers) {
      l.goal = this.emphasisGoal[l.def.id] ?? 1;
      l.emph += (l.goal - l.emph) * k;
      const u = l.mat.uniforms;
      u.uPhase.value = this.phase * (l.def.speed ?? 1);
      u.uAlpha.value = 0.95 * this.vis * modeBoost;
      u.uStreak.value = this.streak;
      u.uEmph.value = l.emph;
      const xg = this.mode === 'xray' ? 1 : 0;
      l.xr += (xg - l.xr) * k;
      if (Math.abs(l.xr - xg) < 0.002) l.xr = xg;
      u.uXray.value = l.xr;
      u.uFocusAmt.value = this.focusAmt;
      u.uHeat.value = MathUtils.smoothstep(this.rig.regimeHeat, 0.45, 1);
      if (l.follow.length) {
        for (let i = 0; i < l.follow.length; i++) u.uOffV.value[i] = exploded ? this.rig.displacementAt(l.follow[i].part, this.rig.explodeT).x : 0;
      }
      l.mesh.geometry.setDrawRange(0, Math.round(l.lines * this.lineShare * this.regime.density * (1 - l.xr * (1 - (XRAY_COOL[l.def.id]?.density ?? 0.6)))) * (LINE_POINTS - 1) * 6);
    }
    if (this.plume) {
      const pl = this.plume;
      pl.goal = this.emphasisGoal.plume ?? 1;
      pl.emph += (pl.goal - pl.emph) * k;
      pl.mat.uniforms.uPhase.value = this.plumePhase;
      pl.mat.uniforms.uHeat.value = MathUtils.smoothstep(this.rig.regimeHeat, 0.45, 1);
      pl.mat.uniforms.uAlpha.value = (this.def.plume?.alpha ?? 0.5) * this.vis * pl.emph;
      const dx = exploded && pl.follow ? this.rig.displacementAt(pl.follow, this.rig.explodeT).x : 0;
      pl.mesh.position.x = dx;
      if (this.haze) {
        this.haze.mesh.position.x = dx;
        this.haze.mat.uniforms.uPhase.value = this.plumePhase;
        this.haze.mat.uniforms.uPx.value = this.pixelRatio;
        this.hazeOn = !this.weak && !reducedMotion() && this.vis > 0.5 && this.stage < 1;
        this.haze.mesh.visible = this.hazeOn;
      }
    }
    // frame-time guard (a ratchet, it never comes back): slow frames while the layer is on first take the haze away, then lines
    if (this.vis > 0.5) {
      this.frameMs += (dt * 1000 - this.frameMs) * 0.05;
      if (this.frameMs > 26) this.slow++; else this.slow = Math.max(0, this.slow - 2);
      const stage = this.slow > 220 ? 3 : this.slow > 140 ? 2 : this.slow > 70 ? 1 : 0;
      if (stage > this.stage) this.stage = stage;
      this.lineShare = Math.min(this.baseShare, this.stage >= 3 ? 0.34 : this.stage >= 2 ? 0.5 : 1);
    }
    this.cpuMs += (performance.now() - t0 - this.cpuMs) * 0.05;
    if (this.vis === 0 && this.goalVis === 0) this.group.visible = false;
  }

  // ---- heat haze: a small copy of the frame behind the nozzle, drawn back distorted ----------------

  private copyForHaze(r: WebGLRenderer, camera: Camera) {
    const h = this.haze;
    if (!h) return;
    const t0 = performance.now();
    const w = this.res.x, hgt = this.res.y;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const c of h.box) {
      this.tmp.copy(c).add(h.mesh.position).project(camera);
      if (!Number.isFinite(this.tmp.x)) return;
      const px = (this.tmp.x * 0.5 + 0.5) * w, py = (this.tmp.y * 0.5 + 0.5) * hgt;
      minX = Math.min(minX, px); maxX = Math.max(maxX, px); minY = Math.min(minY, py); maxY = Math.max(maxY, py);
    }
    // the bounding box of a tube that reaches past the camera projects wildly: skip then, and when it is off screen
    const bw = Math.ceil((Math.min(w, maxX) - Math.max(0, minX)) / 64) * 64, bh = Math.ceil((Math.min(hgt, maxY) - Math.max(0, minY)) / 64) * 64;
    if (!(bw > 32 && bh > 32) || bw * bh > 4.2e6) { h.mat.uniforms.uScene.value = null; h.mesh.visible = false; return; }
    const tw = Math.min(w, bw), th = Math.min(hgt, bh);
    if (!h.tex || h.tex.image.width !== tw || h.tex.image.height !== th) {
      h.tex?.dispose();
      h.tex = new FramebufferTexture(tw, th);
      h.tex.minFilter = h.tex.magFilter = LinearFilter;
    }
    const ox = Math.max(0, Math.min(w - tw, Math.floor(minX))), oy = Math.max(0, Math.min(hgt - th, Math.floor(minY)));
    h.origin.set(ox, oy);
    r.copyFramebufferToTexture(h.tex, h.origin);
    const u = h.mat.uniforms;
    u.uScene.value = h.tex;
    u.uOrigin.value.set(ox, oy);
    u.uSize.value.set(tw, th);
    this.cpuMs += (performance.now() - t0) * 0.05;
  }

  dispose() {
    this.group.traverse((o: Object3D) => {
      const m = o as Mesh;
      if (m.isMesh) { m.geometry.dispose(); (m.material as ShaderMaterial).dispose(); }
    });
    this.haze?.tex?.dispose();
  }
}
