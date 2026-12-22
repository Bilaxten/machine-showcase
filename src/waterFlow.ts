import {
  BufferAttribute, BufferGeometry, CatmullRomCurve3, Color, ConeGeometry, DoubleSide, Group, MathUtils, Mesh, MeshBasicMaterial, Quaternion, ShaderMaterial, Vector2, Vector3, Vector4,
  type Object3D, type WebGLRenderer,
} from 'three';
import type { FlowLayer, StubOverride } from './flowLayer';
import { FLOW_DASH_GLSL, weakGpu } from './flowShading';
import { reducedMotion } from './motion';
import type { Rig } from './rig';
import type { FlowDef, ViewMode } from './types';

/**
 * Water flow of a pump: thin streamlines with moving dashes (the same look as the turbofan's airflow, in a water palette) that enter the
 * suction flange along the shaft, turn into the impeller eye, spiral outward through the impeller and the volute, and leave through the
 * discharge flange (vertical, on top). An illustration along computed paths, not a simulation.
 *
 * Normal view shows the streamlines only where they are outside the casing (the pipe stubs at both flanges, fading into the flange
 * faces); X-ray and Cutaway show the whole path, and so does an open section: there the parts and their cut faces hide what lies behind them. The speed follows the Run toggle (`rig.playing`) and the configurator (`speedFactor`,
 * e.g. the motor size); explode hides the layer, as the lines would no longer match the parts.
 *
 * The geometry mirrors scripts/model/build-pump-set.mjs (metres, +X shaft, the impeller on the shaft at `X_PUMP`, the volute a spiral of
 * growing section around it, the discharge nozzle on top); only its anchor (shaft height, impeller x) and scale are measured from the
 * loaded model, so a moved pump or another base keeps the flow on the pump.
 */

// ---- the pump, relative to the impeller centre (build-pump-set.mjs) -------------------------------------------------------------
const RIN = 0.108, A0 = 0.034, A1 = 0.075, BW = 0.046, BW0 = 0.8, A1S = 0.072, RN = 0.046;
/** Impeller outer radius, its passage centre along the shaft, and the eye. */
const R_IMP = 0.1, X_PASS = 0;
/** Suction flange face (x from the impeller centre), discharge flange face (y from the shaft), pipe radii at the flanges, and the stubs drawn beyond them. */
const FACE_S = 0.205, FACE_D = 0.325;
const R_SUC = 0.04, R_DIS = 0.031;
/** Ghost pipe stubs (defaults; product.json `flow.stubs` overrides): radius of the ghost pipe, suction length, discharge rise / elbow radius / run after the elbow (metres). */
const R_PIPE = 0.052;
const STUB_DEFAULT = { suction: 0.14, rise: 0.05, bend: 0.09, run: 0.04 };
/** Where along the volute spiral (0..1) the discharge nozzle sits: the end of the spiral, at the top. */
/** The spiral runs from VOL_A0 (the tongue, rad from the top) to aT = 2 pi - VOL_TH; from there the outlet is lofted into the neck (as in the model script). */
const VOL_A0 = -0.5, VOL_TH = 1.15, VOL_MAG = 0.22;
const A_T = Math.PI * 2 - VOL_TH;
const volAngle = (s: number) => VOL_A0 + s * (A_T - VOL_A0);
const NECK_Y = RIN + 2 * A1 - 0.034;
const smooth3 = (w: number) => w * w * (3 - 2 * w);
/** Centre line, normal and section semi axes of the outlet loft at w (0 at the end of the spiral, 1 at the neck). */
function loftAt(w: number) {
  const rc = RIN + A1S, p0 = [rc * Math.cos(A_T), rc * Math.sin(A_T)], t0 = [-Math.sin(A_T), Math.cos(A_T)], p1 = [NECK_Y, 0], t1 = [1, 0];
  const h00 = 2 * w ** 3 - 3 * w ** 2 + 1, h10 = w ** 3 - 2 * w ** 2 + w, h01 = -2 * w ** 3 + 3 * w ** 2, h11 = w ** 3 - w ** 2;
  const m = VOL_MAG;
  const P = [0, 1].map((i) => h00 * p0[i] + h10 * m * t0[i] + h01 * p1[i] + h11 * m * t1[i]);
  const d = [0, 1].map((i) => (6 * w * w - 6 * w) * p0[i] + (3 * w * w - 4 * w + 1) * m * t0[i] + (-6 * w * w + 6 * w) * p1[i] + (3 * w * w - 2 * w) * m * t1[i]);
  const l = Math.hypot(d[0], d[1]), e = smooth3(w);
  return { y: P[0], z: P[1], ny: d[1] / l, nz: -d[0] / l, bx: MathUtils.lerp(BW, RN, e), bn: MathUtils.lerp(A1S, RN, e) };
}
/** Size of the reference flange in the model (diameter, metres), to measure the model's scale. */
const FLANGE_D = 0.2;

const LINES = 56;
const POINTS = 220;
/** Dash period (m, in the warped length) and travel at flow 1 (m/s). */
const PERIOD = 0.17;
const TRAVEL = 0.7;
const LINE_PX = 2.6;
const rng = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

const VERT = /* glsl */ `
uniform vec2 uRes;
uniform float uPx;
uniform vec4 uShade[3];
attribute vec3 aPrev;
attribute vec3 aNext;
attribute float aSide;
attribute float aU;
attribute float aLine;
attribute float aT;
attribute float aIn;
attribute vec3 aCol;
varying vec3 vCutPos;
varying float vU; varying float vSide; varying float vLine; varying float vT; varying vec3 vCol; varying float vAmp; varying float vIn;
vec4 clipOf(vec3 p) { return projectionMatrix * modelViewMatrix * vec4(p, 1.0); }
void main() {
  vec4 c = clipOf(position), a = clipOf(aPrev), b = clipOf(aNext);
  vU = aU; vSide = aSide; vLine = aLine; vT = aT; vCol = aCol; vIn = aIn; vCutPos = position;
  vAmp = 1.0;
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

const FRAG = /* glsl */ `
uniform float uPhase; uniform float uAlpha; uniform float uPeriod; uniform float uStreak; uniform float uInside; uniform vec4 uCut;
varying vec3 vCutPos;
varying float vU; varying float vSide; varying float vLine; varying float vT; varying vec3 vCol; varying float vAmp; varying float vIn;
${FLOW_DASH_GLSL}
void main() {
  float past = uCut.w - dot(vCutPos, uCut.xyz);
  if (past < 0.0) discard;
  vec3 dh = flowDash(vU, uPhase, uPeriod, vLine, uStreak);
  // vIn: 1 on the part of the path that lies inside the casing (shown in X-ray, Cutaway and an open section, not in the closed machine)
  float shown = 1.0 - vIn * (1.0 - uInside);
  float edge = 1.0 - smoothstep(dh.z * 0.5, dh.z, abs(vSide));
  // vT: 0 at the ends of the path, 1 from 6 cm in (computed in metres, so a short stub is not all fade)
  float ends = smoothstep(0.0, 1.0, vT);
  float a = uAlpha * vAmp * shown * (0.17 + 0.83 * dh.x) * edge * ends * smoothstep(0.0, 0.012, past); // a line that meets the section fades out just behind it
  if (a < 0.004) discard;
  // the head is lighter, the body keeps its hue (suction light cyan, discharge deep blue)
  vec3 col = mix(vCol, vec3(1.0), 0.04 + 0.4 * dh.y + 0.06 * dh.x);
  gl_FragColor = vec4(col, min(1.0, a * (1.0 + 0.5 * dh.y)));
  #include <colorspace_fragment>
}`;


const PIPE_VERT = /* glsl */ `
attribute float aAx;
varying float vAx; varying vec3 vN; varying vec3 vW;
void main() {
  vAx = aAx;
  vN = normalize(mat3(modelMatrix) * normal);
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

/** The ghost pipe: a faint glass tube, brighter at its silhouette, fading out towards its free end. */
const PIPE_FRAG = /* glsl */ `
uniform float uAlpha; uniform vec3 uColor; uniform vec4 uCut;
varying float vAx; varying vec3 vN; varying vec3 vW;
void main() {
  if (dot(vW, uCut.xyz) > uCut.w) discard;
  vec3 v = normalize(cameraPosition - vW);
  float fres = pow(1.0 - clamp(abs(dot(normalize(vN), v)), 0.0, 1.0), 1.6);
  float fade = (1.0 - smoothstep(0.55, 1.0, vAx)) * smoothstep(0.0, 0.04, vAx);
  float a = uAlpha * (0.05 + 0.5 * fres) * fade;
  if (a < 0.004) discard;
  gl_FragColor = vec4(uColor, a);
  #include <colorspace_fragment>
}`;

interface Anchor { cx: number; h: number; k: number }
interface Way { p: Vector3; cf: number; pace: number; ins: number }
/** A pipe stub: centre line from the flange face outwards (pump coordinates) with a rotation-minimising frame at every point. */
interface Stub { c: Vector3[]; n: Vector3[]; b: Vector3[]; len: number }

export class WaterFlow implements FlowLayer {
  readonly group = new Group();
  private mesh?: Mesh;
  private readonly mat: ShaderMaterial;
  private readonly pipeMat: ShaderMaterial;
  private readonly pipes = new Group();
  private readonly arrowMats: MeshBasicMaterial[] = [];
  private stubS!: Stub;
  private stubD!: Stub;
  private ghost: boolean;
  /** Pipe paths that replace the default stubs (model space, from `flow.path` or `setStubs`): the real pipes of an environment. */
  private override: { suction?: Vector3[]; discharge?: Vector3[] } = {};
  private anchor: Anchor = { cx: 0.6, h: 0.3, k: 1 };
  private vis = 0;
  private goalVis = 0;
  private phase = 0;
  /** Eased flow rate (0 while the pump stands, the speed factor while it runs). */
  flow = 0;
  /** Eased 0-1: the streamlines inside the casing are shown (X-ray, Cutaway, an open section). */
  private inside = 0;
  private mode: ViewMode = 'normal';
  /** Eased 0-1 share of the layer that remains while the model is exploded (the lines no longer match the parts). */
  private fit = 1;
  /** Eased 0-1 brightness while running; a standing pump keeps its lines, dimmed. */
  private run = 0;
  private readonly weak: boolean;
  private readonly res = new Vector2(1, 1);
  private lineCount = LINES;
  private frameMs = 16;
  private slow = 0;
  private stage = 0;
  private share = 1;
  cpuMs = 0;
  readonly shade: Vector4[] = [new Vector4(), new Vector4(), new Vector4()];
  private suction: Color;
  private discharge: Color;

  constructor(private def: FlowDef, private rig: Rig, private renderer: WebGLRenderer, private speedFactor: () => number = () => 1) {
    this.weak = weakGpu(renderer);
    this.share = this.weak ? 0.6 : 1;
    this.suction = new Color(def.colors?.suction ?? '#7fe8ff');
    this.discharge = new Color(def.colors?.discharge ?? '#2f9bff');
    this.ghost = def.stubs !== false;
    this.override = { suction: def.path?.suction?.map((q) => new Vector3(q[0], q[1], q[2])), discharge: def.path?.discharge?.map((q) => new Vector3(q[0], q[1], q[2])) };
    this.mat = new ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, depthTest: true, side: DoubleSide,
      uniforms: {
        uRes: { value: this.res }, uPx: { value: LINE_PX }, uPhase: { value: 0 }, uAlpha: { value: 0 }, uPeriod: { value: PERIOD }, uStreak: { value: 0.46 },
        uInside: { value: 0 }, uShade: { value: this.shade }, uCut: this.rig.cut,
      },
    });
    this.pipeMat = new ShaderMaterial({
      vertexShader: PIPE_VERT, fragmentShader: PIPE_FRAG, transparent: true, depthWrite: false, side: DoubleSide,
      uniforms: { uAlpha: { value: 0 }, uColor: { value: new Color('#bfe9ff') }, uCut: this.rig.cut },
    });
    this.group.add(this.pipes);
    this.group.visible = false;
    this.group.renderOrder = 20;
    this.measure();
    this.rebuild();
    this.setSize();
  }

  get visible() { return this.goalVis > 0; }
  get lines() { return Math.round(this.lineCount * this.share); }
  get info() {
    return { kind: 'water' as const, lines: this.lines, haze: false, weak: this.weak, frameMs: this.frameMs, cpuMs: this.cpuMs, share: this.share, stage: this.stage, flow: this.flow, speed: this.speedFactor(), inside: this.inside, ghostStubs: this.ghost, anchor: { ...this.anchor } };
  }

  // ---- geometry -------------------------------------------------------------------------------------------------------------

  /** Shaft height, impeller x and scale of the pump in the loaded model, from the (assembled) boxes of its flanges. */
  private measure(): boolean {
    const s = this.rig.partBox('suction_flange', 0), d = this.rig.partBox('discharge_flange', 0);
    if (s.isEmpty() || d.isEmpty()) return false;
    const k = (s.max.y - s.min.y) / FLANGE_D;
    const next = { cx: (d.min.x + d.max.x) / 2, h: (s.min.y + s.max.y) / 2, k: Number.isFinite(k) && k > 0.05 ? k : 1 };
    const moved = Math.abs(next.cx - this.anchor.cx) + Math.abs(next.h - this.anchor.h) + Math.abs(next.k - this.anchor.k) > 1e-4;
    this.anchor = next;
    return moved;
  }

  /** The pump's own coordinates (metres from the impeller centre, shaft axis +X) to the scene. */
  private world(lx: number, y: number, z: number, out = new Vector3()): Vector3 {
    const { cx, h, k } = this.anchor;
    return out.set(cx + lx * k, h + y * k, z * k);
  }
  private toLocal(q: Vector3): Vector3 {
    const { cx, h, k } = this.anchor;
    return new Vector3((q.x - cx) / k, (q.y - h) / k, q.z / k);
  }

  /** A stub's centre line (default: straight out of the suction flange; up out of the discharge flange, then a gentle elbow), resampled, with its frames. */
  private makeStub(kind: 'suction' | 'discharge'): Stub {
    const cfg = this.def.stubs === false || this.def.stubs === undefined ? {} : this.def.stubs;
    const face = kind === 'suction' ? new Vector3(FACE_S, 0, 0) : new Vector3(0, FACE_D, 0);
    const dir = kind === 'suction' ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0);
    const o = this.override[kind];
    let pts: Vector3[];
    if (o && o.length > 1) { pts = o.map((q) => this.toLocal(q)); if (kind === 'suction') pts.reverse(); } // the suction list ends at the flange face; the stub runs from the face outwards
    else if (!this.ghost) pts = [face.clone(), face.clone().addScaledVector(dir, 0.002)];
    else if (kind === 'suction') pts = [face.clone(), face.clone().addScaledVector(dir, cfg.suction ?? STUB_DEFAULT.suction)];
    else {
      const rise = cfg.rise ?? STUB_DEFAULT.rise, rb = cfg.bend ?? STUB_DEFAULT.bend, run = cfg.run ?? STUB_DEFAULT.run;
      const turn = new Vector3(...(cfg.turn ?? [1, 0, 0])).setY(0).normalize();
      const up = new Vector3(0, 1, 0), top = face.clone().addScaledVector(up, rise);
      pts = [face.clone(), top.clone()];
      for (let i = 1; i <= 8; i++) { const a = (i / 8) * Math.PI / 2; pts.push(top.clone().addScaledVector(turn, rb * (1 - Math.cos(a))).addScaledVector(up, rb * Math.sin(a))); }
      pts.push(pts[pts.length - 1].clone().addScaledVector(turn, run));
    }
    const seg: number[] = [0];
    for (let i = 1; i < pts.length; i++) seg.push(seg[i - 1] + pts[i].distanceTo(pts[i - 1]));
    const len = seg[seg.length - 1];
    let c: Vector3[] = [];
    if (o && o.length > 1) {
      // a real pipe: the author's points are used as they are (dense in the bends, sparse on the straights), only repeated points go
      c = pts.filter((q, i) => i === 0 || q.distanceToSquared(pts[i - 1]) > 1e-8);
    } else {
      // resample evenly by length
      const m0 = kind === 'suction' && pts.length === 2 ? 4 : 10;
      for (let j = 0; j < m0; j++) {
        const t = (j / (m0 - 1)) * len;
        let i = 1;
        while (i < pts.length - 1 && seg[i] < t) i++;
        const f = seg[i] > seg[i - 1] ? (t - seg[i - 1]) / (seg[i] - seg[i - 1]) : 0;
        c.push(pts[i - 1].clone().lerp(pts[i], MathUtils.clamp(f, 0, 1)));
      }
    }
    const m = c.length;
    // rotation-minimising frames, starting from the same cross-section axes the streamlines use at the flange
    const tan = (i: number) => c[Math.min(m - 1, i + 1)].clone().sub(c[Math.max(0, i - 1)]).normalize();
    const n: Vector3[] = [kind === 'suction' ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0)], b: Vector3[] = [new Vector3(0, 0, 1)];
    const q = new Quaternion();
    for (let j = 1; j < m; j++) {
      q.setFromUnitVectors(tan(j - 1), tan(j));
      n.push(n[j - 1].clone().applyQuaternion(q).normalize());
      b.push(b[j - 1].clone().applyQuaternion(q).normalize());
    }
    return { c, n, b, len };
  }

  /** Waypoints of one streamline, from the far end of the suction stub to the far end of the discharge stub (pump coordinates). */
  private waypoints(rf: number, phi: number, sE: number, ru: number, rv: number): Way[] {
    const w: Way[] = [];
    const add = (lx: number, y: number, z: number, cf: number, pace: number, ins = 1) => w.push({ p: new Vector3(lx, y, z), cf, pace, ins });
    const cyl = (lx: number, r: number, a: number, cf: number, pace: number) => add(lx, r * Math.cos(a), r * Math.sin(a), cf, pace);
    // suction stub, then the pipe into the casing: along the shaft, straight to the eye
    const r0 = rf * R_SUC, u0 = r0 * Math.cos(phi), v0 = r0 * Math.sin(phi);
    const S = this.stubS;
    for (let j = S.c.length - 1; j >= 0; j--) w.push({ p: S.c[j].clone().addScaledVector(S.n[j], u0).addScaledVector(S.b[j], v0), cf: 0, pace: 1, ins: j === 0 ? 0.45 : 0 });
    cyl(FACE_S - 0.035, r0, phi, 0, 1);
    cyl(0.1, r0, phi, 0, 1.05);
    cyl(0.055, r0, phi, 0, 1.2);
    // the turn into the impeller: axial at the eye, radial at the impeller's rim; the water picks up the shaft's rotation
    const lxo = X_PASS + (rf - 0.5) * 0.012;
    const dEntry = 0.04;
    const aExit = volAngle(sE);
    // the swirl the water gains in the impeller: the way round from `phi` to the exit angle
    let sw = (aExit - phi) % (Math.PI * 2);
    if (sw < 0) sw += Math.PI * 2;
    if (sw > Math.PI * 1.3) sw -= Math.PI * 2;
    const turns = [0, 0.3, 0.62, 0.94, 1.25, Math.PI / 2];
    for (let i = 0; i < turns.length; i++) {
      const b = turns[i], g = b / (Math.PI / 2);
      const lx = lxo + (dEntry - lxo) * (1 - Math.sin(b));
      const r = r0 + (R_IMP - r0) * (1 - Math.cos(b));
      cyl(lx, r, phi + sw * Math.pow(g, 1.25), 0.55 * g, 1.2 + 0.7 * g);
    }
    // the volute: round the spiral from the impeller's exit angle to its end, then through the loft into the neck
    const n = Math.max(2, Math.ceil((1 - sE) * 14));
    for (let i = 1; i <= n; i++) {
      const s = sE + (1 - sE) * (i / n);
      const A = MathUtils.lerp(A0, A1S, s), rc = RIN + A;
      const blend = MathUtils.smoothstep(i / n * (1 - sE), 0, 0.09);
      const a = volAngle(s);
      const rr = MathUtils.lerp(R_IMP, rc + ru * A * 0.6, blend);
      add(MathUtils.lerp(lxo, rv * BW * (BW0 + (1 - BW0) * s) * 0.6, blend), rr * Math.cos(a), rr * Math.sin(a), 0.55 + 0.45 * (i / n), 1.15 - 0.45 * (i / n));
    }
    for (const wl of [0.2, 0.4, 0.6, 0.8, 1]) {
      const q = loftAt(wl);
      add(rv * q.bx * 0.6, q.y + ru * q.bn * 0.6 * q.ny, q.z + ru * q.bn * 0.6 * q.nz, 1, 1);
    }
    // up through the nozzle (its cross-section position follows where the line left the volute, so the lines stay parallel) and out along the discharge stub
    // (the loft's normal points to -z at its upper end, so the sign of z turns here)
    const nx = rv * R_DIS * 0.72, nz = -ru * R_DIS * 0.72;
    const last = w[w.length - 1].p;
    add(MathUtils.lerp(last.x, nx, 0.5), 0.254, MathUtils.lerp(last.z, nz, 0.5), 1, 1.05);
    add(nx, FACE_D - 0.03, nz, 1, 1.15);
    const D = this.stubD;
    for (let j = 0; j < D.c.length; j++) w.push({ p: D.c[j].clone().addScaledVector(D.n[j], nx).addScaledVector(D.b[j], nz), cf: 1, pace: 1, ins: j === 0 ? 0.45 : 0 });
    return w;
  }

  /** Builds the streamlines: LINES paths, shuffled so that any prefix is an even sample (the line-count LOD). */
  private build() {
    const rand = rng(4711);
    const K = POINTS, V = K * 2, n = LINES;
    const pos = new Float32Array(n * V * 3), prev = new Float32Array(n * V * 3), next = new Float32Array(n * V * 3), col = new Float32Array(n * V * 3);
    const side = new Float32Array(n * V), u = new Float32Array(n * V), line = new Float32Array(n * V), tt = new Float32Array(n * V), inn = new Float32Array(n * V);
    const index = new Uint32Array(n * (K - 1) * 6);
    // one entry per line: stratified over where the water leaves the impeller (so the spiral is evenly filled) and over the pipe's cross-section
    const specs = Array.from({ length: n }, (_, i) => {
      const sE = (i + 0.5 + (rand() - 0.5) * 0.6) / n;
      const rf = Math.sqrt((((i * 7) % n) + 0.5 + (rand() - 0.5) * 0.5) / n) * 0.92 + 0.03;
      return { sE, rf, phi: rand() * Math.PI * 2, ru: (rand() * 2 - 1), rv: (rand() * 2 - 1), v: rand() };
    });
    for (let i = specs.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [specs[i], specs[j]] = [specs[j], specs[i]]; }
    const c0 = new Color(), c1 = new Color();
    const pts: Vector3[] = [], cfs = new Float32Array(K), pcs = new Float32Array(K), ins = new Float32Array(K), dist = new Float32Array(K);
    specs.forEach((sp, li) => {
      const way = this.waypoints(sp.rf, sp.phi, sp.sE, sp.ru, sp.rv);
      const curve = new CatmullRomCurve3(way.map((q) => this.world(q.p.x, q.p.y, q.p.z)), false, 'centripetal');
      pts.length = 0;
      let warp = 0, len = 0;
      const arc = new Float32Array(K);
      for (let k = 0; k < K; k++) {
        const t = k / (K - 1);
        const pw = curve.getPoint(t, new Vector3());
        pts.push(pw);
        // waypoint attributes by the curve's own parametrisation (one segment per pair of waypoints)
        const f = t * (way.length - 1), i0 = Math.min(way.length - 2, Math.floor(f)), fr = f - i0;
        cfs[k] = MathUtils.lerp(way[i0].cf, way[i0 + 1].cf, fr);
        pcs[k] = MathUtils.lerp(way[i0].pace, way[i0 + 1].pace, fr);
        ins[k] = MathUtils.lerp(way[i0].ins, way[i0 + 1].ins, fr);
        if (k) { const d = pw.distanceTo(pts[k - 1]); warp += d / Math.max(0.3, pcs[k]); len += d; }
        arc[k] = warp; dist[k] = len;
      }
      for (let k = 0; k < K; k++) for (let sd = 0; sd < 2; sd++) {
        const vi = li * V + k * 2 + sd, p = pts[k], pp = pts[Math.max(0, k - 1)], pn = pts[Math.min(K - 1, k + 1)];
        pos.set([p.x, p.y, p.z], vi * 3); prev.set([pp.x, pp.y, pp.z], vi * 3); next.set([pn.x, pn.y, pn.z], vi * 3);
        c0.copy(this.suction).lerp(c1.copy(this.discharge), MathUtils.smoothstep(cfs[k], 0.25, 0.9));
        col.set([c0.r, c0.g, c0.b], vi * 3);
        // end fade over the last 6 cm of the path, in metres (not a share of the length), so a short stub is not all fade
        const edge = Math.min(dist[k], len - dist[k]) / (0.06 * this.anchor.k);
        side[vi] = sd ? 1 : -1; u[vi] = arc[k]; line[vi] = sp.v; tt[vi] = Math.min(1, edge); inn[vi] = ins[k];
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
    g.setAttribute('aIn', new BufferAttribute(inn, 1));
    g.setAttribute('aCol', new BufferAttribute(col, 3));
    g.setIndex(new BufferAttribute(index, 1));
    this.lineCount = n;
    if (this.mesh) { this.group.remove(this.mesh); this.mesh.geometry.dispose(); }
    this.mesh = new Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 20;
    this.group.add(this.mesh);
  }

  /** The ghost pipes (a faint glass tube round each stub) and one flow arrow in each: in on the suction side, out on the discharge side. */
  private buildPipes() {
    for (const m of [...this.pipes.children] as Mesh[]) { this.pipes.remove(m); m.geometry?.dispose(); }
    this.arrowMats.length = 0;
    if (!this.ghost) return;
    const SEG = 28;
    for (const [stub, color] of [[this.stubS, this.suction], [this.stubD, this.discharge]] as [Stub, Color][]) {
      const pos: number[] = [], nor: number[] = [], ax: number[] = [], idx: number[] = [];
      const m = stub.c.length, tmp = new Vector3(), w = new Vector3();
      for (let j = 0; j < m; j++) for (let i = 0; i <= SEG; i++) {
        const a = (i / SEG) * Math.PI * 2;
        tmp.copy(stub.n[j]).multiplyScalar(Math.cos(a)).addScaledVector(stub.b[j], Math.sin(a));
        w.copy(stub.c[j]).addScaledVector(tmp, R_PIPE);
        const wp = this.world(w.x, w.y, w.z);
        pos.push(wp.x, wp.y, wp.z); nor.push(tmp.x, tmp.y, tmp.z); ax.push(j / (m - 1));
      }
      for (let j = 0; j < m - 1; j++) for (let i = 0; i < SEG; i++) { const a = j * (SEG + 1) + i, b = a + SEG + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
      const g = new BufferGeometry();
      g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
      g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
      g.setAttribute('aAx', new BufferAttribute(new Float32Array(ax), 1));
      g.setIndex(idx);
      const mesh = new Mesh(g, this.pipeMat);
      mesh.frustumCulled = false; mesh.renderOrder = 19;
      this.pipes.add(mesh);
      // arrow: a cone in the middle of the pipe, pointing along the flow (towards the flange on the suction side, away from it on the discharge side)
      const isS = stub === this.stubS;
      const j = Math.min(m - 1, Math.round((m - 1) * (isS ? 0.55 : 0.2)));
      const t = stub.c[Math.min(m - 1, j + 1)].clone().sub(stub.c[Math.max(0, j - 1)]).normalize();
      const dir = isS ? t.clone().negate() : t.clone();
      const at = stub.c[j];
      const mat = new MeshBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false });
      this.arrowMats.push(mat);
      const cone = new Mesh(new ConeGeometry(0.017, 0.044, 20), mat);
      cone.position.copy(this.world(at.x, at.y, at.z));
      cone.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), dir);
      cone.scale.setScalar(this.anchor.k);
      cone.renderOrder = 21;
      this.pipes.add(cone);
    }
  }

  private rebuild() {
    this.stubS = this.makeStub('suction');
    this.stubD = this.makeStub('discharge');
    this.build();
    this.buildPipes();
  }

  /** A configuration choice may have moved the pump: measure again and rebuild the streamlines when it did. */
  refit() { if (this.measure()) this.rebuild(); }

  /**
   * Hook for an environment that brings its own pipes (the Factory): `ghost: false` takes the ghost stubs and their arrows away,
   * `suction` / `discharge` are model-space point lists (metres) the streamlines then follow from / to the flange face. `null` goes back to the product.json defaults.
   */
  setStubs(s: StubOverride | null) {
    this.ghost = s ? s.ghost !== false : this.def.stubs !== false;
    const pick = (a?: number[][]) => a?.map((q) => new Vector3(q[0], q[1], q[2]));
    this.override = s ? { suction: pick(s.suction), discharge: pick(s.discharge) } : { suction: pick(this.def.path?.suction), discharge: pick(this.def.path?.discharge) };
    this.rebuild();
  }

  // ---- state from the outside ----------------------------------------------------------------------------------------------

  setSize() {
    this.renderer.getDrawingBufferSize(this.res);
    this.mat.uniforms.uPx.value = LINE_PX * this.renderer.getPixelRatio();
  }
  setVisible(on: boolean) {
    this.goalVis = on ? 1 : 0;
    if (on) this.group.visible = true;
  }
  setShade(rects: { l: number; t: number; r: number; b: number }[]) {
    const w = window.innerWidth, h = window.innerHeight;
    this.shade.forEach((v, i) => {
      const r = rects[i];
      if (r && r.r > r.l && r.b > r.t) v.set((r.l / w) * 2 - 1, 1 - (r.b / h) * 2, (r.r / w) * 2 - 1, 1 - (r.t / h) * 2);
      else v.set(0, 0, 0, 0);
    });
  }
  setEmphasis() { /* one family of streamlines: nothing to single out */ }
  setRegime() { /* a pump has no operating regimes; its speed follows the motor choice */ }
  setMode(mode: ViewMode) {
    this.mode = mode;
  }

  update(dt: number) {
    if (this.vis <= 0.001 && this.goalVis === 0) { this.group.visible = false; return; }
    const t0 = performance.now();
    const rm = reducedMotion();
    const k = rm ? 1 : 1 - Math.exp(-dt * 6);
    this.vis += (this.goalVis - this.vis) * k;
    if (Math.abs(this.goalVis - this.vis) < 0.002) this.vis = this.goalVis;
    const cut = this.rig.sectionT > 0;
    // the closed casing hides what is inside; X-ray and Cutaway draw the streamlines over the parts; in a section they run behind the cut faces
    this.mat.depthTest = this.mode === 'normal' || (cut && this.mode !== 'xray');
    const goalInside = this.mode === 'normal' && !cut ? 0 : 1;
    this.inside += (goalInside - this.inside) * k;
    if (Math.abs(this.inside - goalInside) < 0.002) this.inside = goalInside;
    this.fit += ((1 - MathUtils.smoothstep(this.rig.explodeT, 0.02, 0.2)) - this.fit) * k;
    const playing = this.rig.playing;
    const goalFlow = playing ? this.speedFactor() : 0;
    this.flow += (goalFlow - this.flow) * (rm ? 1 : 1 - Math.exp(-dt * 2.2));
    if (this.flow < 0.01 && goalFlow === 0) this.flow = 0;
    this.run += ((playing ? 1 : 0) - this.run) * k;
    if (!rm) this.phase += dt * TRAVEL * this.flow;
    const u = this.mat.uniforms;
    u.uPhase.value = this.phase;
    const a = this.vis * this.fit * (0.4 + 0.6 * this.run);
    u.uAlpha.value = 0.95 * a;
    u.uInside.value = this.inside;
    this.pipeMat.uniforms.uAlpha.value = 0.9 * this.vis * this.fit;
    const pulse = rm ? 1 : 0.72 + 0.28 * Math.sin(this.phase * 9);
    for (const m of this.arrowMats) m.opacity = 0.85 * a * pulse;
    // a faster pump draws longer streaks
    u.uStreak.value = 0.3 + 0.24 * MathUtils.smoothstep(this.flow, 0.4, 1.6);
    if (this.mesh) this.mesh.geometry.setDrawRange(0, Math.round(this.lineCount * this.share) * (POINTS - 1) * 6);
    // frame-time guard (a ratchet, it never comes back): slow frames while the layer is on take lines away
    if (this.vis > 0.5) {
      this.frameMs += (dt * 1000 - this.frameMs) * 0.05;
      if (this.frameMs > 26) this.slow++; else this.slow = Math.max(0, this.slow - 2);
      const stage = this.slow > 220 ? 3 : this.slow > 140 ? 2 : this.slow > 70 ? 1 : 0;
      if (stage > this.stage) this.stage = stage;
      this.share = Math.min(this.weak ? 0.6 : 1, this.stage >= 3 ? 0.34 : this.stage >= 2 ? 0.5 : 1);
    }
    this.cpuMs += (performance.now() - t0 - this.cpuMs) * 0.05;
    if (this.vis === 0 && this.goalVis === 0) this.group.visible = false;
  }

  dispose() {
    this.group.traverse((o: Object3D) => {
      const m = o as Mesh;
      if (m.isMesh) m.geometry.dispose();
    });
    this.mat.dispose();
    this.pipeMat.dispose();
    for (const m of this.arrowMats) m.dispose();
  }
}
