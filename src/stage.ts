import {
  ACESFilmicToneMapping, Box3, CanvasTexture, Color, DirectionalLight, MathUtils, Matrix4, Mesh, MeshBasicMaterial,
  VSMShadowMap, PerspectiveCamera, PlaneGeometry, Quaternion, Scene, ShadowMaterial, Sphere, Spherical, SRGBColorSpace, Vector3, WebGLRenderer,
} from 'three';
import { MOUSE, TOUCH } from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { T, ease, reducedMotion, tween, type Tween } from './motion';
import { lightRoom, relight } from './studioEnv';
import type { Fence } from './app/hangar-parts/range';

/** Studio lighting: the soft boxes of src/studioEnv.ts, plus a plain directional key (its shadow) and rim. */
const ENV_INTENSITY = 1.0;
const KEY_INTENSITY = 1.05;
const RIM_COLOR = 0xe6ecf8;
const RIM_INTENSITY = 0.55;
const SHADOW_OPACITY = 0.42;
const KEY_DIR = new Vector3(1.6, 7, 2.4).normalize();

/** The eight corners of a box. */
export const boxCorners = (b: Box3): Vector3[] => [b.min.x, b.max.x].flatMap((x) => [b.min.y, b.max.y].flatMap((y) => [b.min.z, b.max.z].map((z) => new Vector3(x, y, z))));

const viewProj = new Matrix4();
/** Screen rectangle (px) of a set of world points: `Vector3.project` for each of them, with the two matrices multiplied once and no call per point. */
export function screenRect(points: Vector3[], camera: PerspectiveCamera, w: number, h: number): { l: number; t: number; r: number; b: number } {
  const e = viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).elements;
  const e0 = e[0], e1 = e[1], e3 = e[3], e4 = e[4], e5 = e[5], e7 = e[7], e8 = e[8], e9 = e[9], e11 = e[11], e12 = e[12], e13 = e[13], e15 = e[15];
  let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
  for (let i = 0; i < points.length; i++) {
    const { x, y, z } = points[i], d = e3 * x + e7 * y + e11 * z + e15;
    const sx = ((e0 * x + e4 * y + e8 * z + e12) / d * 0.5 + 0.5) * w, sy = (-(e1 * x + e5 * y + e9 * z + e13) / d * 0.5 + 0.5) * h;
    if (sx < l) l = sx;
    if (sx > r) r = sx;
    if (sy < t) t = sy;
    if (sy > b) b = sy;
  }
  return { l, t, r, b };
}

/** Longest frame (s) a camera move counts as one step of progress (same rule as motion.ts tweens). */
const MAX_STEP = 0.08;
/** Px of give around the line a flight keeps the model above: the hold fades in over it, so it never snaps on. */
const KEEP_SLACK = 12;
/** The lowest orbit (radians from straight above); the floor limit (floorPolar) is tighter whenever the ground is in reach. */
const MAX_POLAR = Math.PI * 0.92;
/** After the user lets go, OrbitControls damping keeps turning the camera this long; it stays theirs meanwhile. */
const USER_TAIL_MS = 1200;
/** OrbitControls damping per frame at 60 fps (a fraction of the remaining spin that carries on); the inertia after a drag. */
const DAMPING_60 = 0.07;
/** Speed of the intro's slow turn (OrbitControls units: 1 = one turn in 60 s). */
const AUTO_TURN = 0.7;

/**
 * A focus (hotspot, parts list, tour step, double-click, reset): ONE tween from the current pose to an authored pose.
 * The pose is read once, on the move's first frame (after that frame's layout pass, so the insets are final). While it
 * runs OrbitControls are disabled and nothing else moves the camera; any user input cancels it.
 */
interface Move {
  plan: () => View;
  k: number;
  from?: { target: Vector3; off: Vector3; insets: Insets };
  /** Lowest the model's projected box may sit during the flight (px from the top of the screen; at the start and at the end); undefined: not held. */
  keep?: { fits: boolean; from: number; to: number };
  to?: { position: Vector3; target: Vector3 };
  turn?: Quaternion;
  /** Asked-for length: a number (a caller's own pacing), 'tour' (the tour's slow dolly) or none (the table, scaled by distance). Resolved on the first frame. */
  flight?: Flight;
  seconds: number;
  /** Wall-clock start (ms), for the table check. */
  t0?: number;
  reach?: number;
  resolve: () => void;
}
/** How long a camera move takes: a number of seconds, or by the table (`'tour'` picks its slower end). */
export type Flight = number | 'tour' | undefined;
import type { Product, View } from './types';

export const isCoarse = () => window.matchMedia('(pointer: coarse)').matches;

/** Pixels of the viewport that UI covers; the model is framed and centred in what is left. */
export interface Insets { top: number; right: number; bottom: number; left: number }
export interface Ball { c: Vector3; r: number }
interface Pose { position: Vector3; target: Vector3 }
/** Easing of the explode framing over the explode amount (the parts ease each on their own stretch of it). */
const exEase = ease.camera;
/** Pose between two poses: target slides, direction turns on the shortest arc, distance changes linearly. */
function mixPose(a: Pose, b: Pose, k: number): Pose {
  const oa = a.position.clone().sub(a.target), ob = b.position.clone().sub(b.target);
  const da = oa.length(), db = ob.length();
  const turn = new Quaternion().setFromUnitVectors(oa.clone().normalize(), ob.clone().normalize());
  const dir = oa.normalize().applyQuaternion(new Quaternion().slerp(turn, k));
  const target = a.target.clone().lerp(b.target, k);
  return { target, position: target.clone().addScaledVector(dir, da + (db - da) * k) };
}

/** Share of the free width (portrait phone) the assembled engine's bounding box fills at home. */
const DESKTOP_EXPLODE_FILL = 0.86;
const PHONE_FILL = 0.88;
/** Phone landscape: share of the free area the engine's real silhouette (surface points, not its box) fills at home. */
const LANDSCAPE_FILL = 0.97;
/** The screens whose home pose is fitted to the free area: phones, short screens, portrait tablets. */
const SMALL_FIT = '(max-width: 720px) and (orientation: portrait), (max-height: 500px) and (orientation: landscape), (min-width: 721px) and (max-width: 1100px) and (orientation: portrait)';
/** Share of the free area a turned machine may take before the camera eases out. */
const EASE_FILL = 0.97;
/** Phone portrait: share of the free area the silhouette fills at home (the box fit left it at ~23% of the screen height). */
const PORTRAIT_FILL = 0.9;

const sameInsets = (a: Insets, b: Insets) =>
  Math.abs(a.top - b.top) < 1 && Math.abs(a.right - b.right) < 1 && Math.abs(a.bottom - b.bottom) < 1 && Math.abs(a.left - b.left) < 1;

/** The start of a move as reachOf wants it. */
const from0 = (m: Move) => m.from as { target: Vector3; off: Vector3 };

export class Stage {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly camera: PerspectiveCamera;
  readonly controls: OrbitControls;
  /** The model's bounds once the explode that is running now has ended: reset and the home follow frame these. */
  finalBounds?: () => Box3;
  /**
   * True from a focus until the user takes the camera or the view is reset: the camera holds the authored pose, and
   * explode changes do not refit it (the pose was authored for that explode).
   */
  focused = false;
  /** The pose the last move planned (read by the camera check). */
  lastGoal?: { position: Vector3; target: Vector3 };
  /** Insets the framing uses right now: they glide to `insetsGoal` so a panel opening or closing never snaps the model. */
  insets: Insets = { top: 0, right: 0, bottom: 0, left: 0 };
  insetsGoal: Insets = { top: 0, right: 0, bottom: 0, left: 0 };
  private insetsInit = false;
  /** Extra upward shift (px) of the image while a flight keeps the model's box above the bottom bar; 0 everywhere else. */
  private lift = 0;
  /** True while the camera follows the auto-framed home view (nothing has been moved by hand). */
  homeActive = true;
  /** Points beside the model (dimension lines) that the home framing holds too. */
  include: Vector3[] = [];
  /** Parts the camera must keep its distance from, so none ever fills the screen. */
  obstacles: Box3[] = [];
  /** The model's box at an explode amount (main.ts, cached per amount): the explode framing plans with it. */
  boxAt?: (t: number) => Box3;
  /** Surface points of the model at explode amount `t` (phone landscape fits the silhouette with them). */
  surfaceAt?: (t: number) => Vector3[];
  /** The explode amount the model is heading for (`finalBounds` is its box). */
  finalAmount?: () => number;
  /** Top edge (px) of the bottom bar as drawn now, with its gap (the page supplies it). */
  barLine?: () => number;
  /** The explode amount the model is at right now. */
  currentAmount?: () => number;
  /**
   * Explode framing: while the model is taken apart or put together the camera is a pure function of the explode
   * amount, between anchors taken once from the pose the camera had when the explode started (`p` at amount `s0`),
   * the assembled fit `a` and the exploded fit `b`. Assembling after exploding returns exactly to `p`. Cleared when
   * anything else moves the camera (user, focus, reset, a new free area).
   */
  private ex?: { u0: number; p: Pose; a: Pose; b: Pose };
  private exS = 0;
  /** The last explode step came while the camera was busy (a flight, or the tail of a drag or zoom), so it was not framed: the slider's release makes up for it. */
  private exMissed = false;
  /** Until this time (ms) the next explode framing also fits the whole machine at the assembled end (Assemble after a hand-moved camera). */
  private fitAllUntil = 0;

  /** The one camera owner at a time: a move, else the user (dragging or damping out), else the auto-framing. */
  private move?: Move;
  /** The last finished move: planned seconds (from the table), wall-clock milliseconds, and how far it went (0-1 of the table range). */
  lastMove?: { seconds: number; ms: number; reach: number };
  private userUntil = 0;
  /** Authored default pose (product.camera) and the free area its distances were fitted for. */
  private homePose: { position: Vector3; target: Vector3 };
  private baseHome: View;
  private frameRef: { v: number; h: number };
  /** Model box the default pose was authored for (explode 0); the home pose follows the model relative to it. */
  private homeRefBox?: Box3;
  private baseMinDistance = 2;
  /** Distance of the pose a focus landed on: the zoom limits keep it inside. */
  private heldDist = 0;
  private insetTween?: Tween;
  private insetsMoving = false;
  private homeDir = new Vector3();
  /** Phone portrait: yaw (degrees from the engine axis) of the home view direction, from product.camera.phoneYaw; 0 = keep the authored direction. */
  private phoneYaw = 0;
  private homeIsBase = true;
  /** Home distance factor on narrow screens (an environment that needs a wider shot), and the lift of its target. */
  homeWiden = 1;
  private box = new Box3(new Vector3(-1, -1, -1), new Vector3(1, 1, 1));
  private ball: Ball = { c: new Vector3(), r: 1 };
  private fitted = false;
  private goalF = 1;
  private goalShift = new Vector3();
  private dragging = false;
  private shadow?: Mesh;
  /** Fixed floor height of an environment with its own floor (the hangar) and how far the ground planes have moved onto it (0 = under the model). */
  private groundFixed = 0;
  private groundBlend = 0;
  /** Floor that receives the key light's shadow map (transparent, shows nothing but the shadow). */
  private floor?: Mesh;
  readonly key: DirectionalLight;
  /** The faint cool rim light from behind; the lighting module (src/app/lighting.ts) eases its strength per mode. */
  readonly rim: DirectionalLight;
  private shadowEvery = 2;
  private shadowTick = 0;
  /** False while nothing that throws the shadow changes: the shadow map is then left as it is (it costs as much as a third of a frame). */
  shadowStirs?: () => boolean;
  /** Resolves when the studio environment map is in place (the first frame must not show unlit metal). */
  readonly envReady: Promise<void>;
  /** Kept so that a rebuild fills the same texture: the room floors hold on to it too. */

  constructor(container: HTMLElement, product: Product) {
    const renderer = new WebGLRenderer({ antialias: true, alpha: true, stencil: true, powerPreference: 'high-performance' });
    // DPR cap: 2 on desktop, 1.25 on touch devices and weak machines (4 cores or fewer, little memory):
    // fill-rate is the first thing to break there, and the extra pixels are barely visible on a small screen.
    const weak = isCoarse() || (navigator.hardwareConcurrency || 8) <= 4 || ((navigator as { deviceMemory?: number }).deviceMemory ?? 8) <= 4;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, weak ? 1.25 : 2));
    renderer.outputColorSpace = SRGBColorSpace;
    renderer.toneMapping = ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.9; // 1.0 clipped the nacelle and fan face to flat white in the studio
    container.appendChild(renderer.domElement);
    this.renderer = renderer;

    // Studio: image-based light drawn in code (src/studioEnv.ts), one soft key that casts the floor shadow, a faint cool rim from behind. No coloured lights.
    this.scene.environmentIntensity = ENV_INTENSITY;
    this.envReady = this.loadEnvironment(renderer);
    // A browser may drop the GPU memory of a tab in the background. three uploads models and images again, but the environment map was
    // drawn on the GPU and comes back empty (black metal), so it is made again.
    renderer.domElement.addEventListener('webglcontextrestored', () => relight(renderer));
    const key = new DirectionalLight(0xffffff, KEY_INTENSITY);
    key.position.copy(KEY_DIR).multiplyScalar(10);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024); // only the floor receives it, and a wide soft edge needs no more
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.03;
    key.shadow.radius = 18;
    key.shadow.blurSamples = weak ? 12 : 20;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = VSMShadowMap;
    renderer.shadowMap.autoUpdate = false; // refreshed on a schedule (render): the spinning fan does not need 60 shadow passes a second
    this.shadowEvery = weak ? 3 : 2;
    this.key = key;
    this.scene.add(key, key.target);
    const rim = new DirectionalLight(RIM_COLOR, RIM_INTENSITY);
    rim.position.set(-6, 3.5, -7);
    this.scene.add(rim);
    this.rim = rim;

    const cam = product.camera;
    this.camera = new PerspectiveCamera(cam.fov ?? 35, 1, 0.05, 200);
    this.camera.position.fromArray(cam.position);
    this.homeDir.fromArray(cam.position).sub(new Vector3().fromArray(cam.target)).normalize();
    this.phoneYaw = cam.phoneYaw ?? 0;
    this.homePose = { position: new Vector3().fromArray(cam.position), target: new Vector3().fromArray(cam.target) };
    this.baseHome = { position: [...cam.position], target: [...cam.target] };
    const tv0 = Math.tan(MathUtils.degToRad((cam.fov ?? 35) / 2));
    this.frameRef = cam.frame ?? { v: tv0, h: tv0 * 1.6 };

    this.controls = new OrbitControls(this.camera, renderer.domElement);
    this.controls.target.fromArray(cam.target);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = DAMPING_60; // render() rescales it to the frame time, so the glide after a drag lasts the same on a 29 fps phone as at 60
    this.controls.rotateSpeed = 0.7;
    this.controls.zoomSpeed = 1;
    this.controls.zoomToCursor = true; // the wheel and the pinch go to what is under them; clampTarget keeps the pivot on the machine
    this.controls.minDistance = this.baseMinDistance = cam.minDistance ?? 2;
    this.controls.maxDistance = cam.maxDistance ?? 30;
    this.controls.maxPolarAngle = MAX_POLAR;
    this.controls.screenSpacePanning = true;
    this.controls.enablePan = true;
    this.controls.panSpeed = 0.9;
    // left drag orbits, right drag (or shift + left drag) pans, wheel and pinch zoom; two fingers pinch and pan together.
    // The trackpad two-finger scroll stays zoom: making it pan would fight the wheel.
    this.controls.mouseButtons = { LEFT: MOUSE.ROTATE, MIDDLE: MOUSE.DOLLY, RIGHT: MOUSE.PAN };
    this.controls.touches = { ONE: TOUCH.ROTATE, TWO: TOUCH.DOLLY_PAN };
    this.controls.autoRotateSpeed = 0;
    // One finger orbits, two fingers pinch-zoom and pan. Right/middle mouse pans.
    // a press or wheel tick that moved nothing (a click on the canvas to close a card) is not the visitor's own camera: the flags come back on release
    let hand: { pos: Vector3; tgt: Vector3; focused: boolean; home: boolean } | undefined;
    this.controls.addEventListener('start', () => {
      hand = { pos: this.camera.position.clone(), tgt: this.controls.target.clone(), focused: this.focused, home: this.homeActive };
      this.dragging = true; this.homeActive = false; this.focused = false; this.autoRotate = false; this.cancelCamera(); this.goalF = 1; this.goalShift.set(0, 0, 0);
      // two fingers down, wherever they came down: a number marker hands its press on as a pointer only, and the canvas never sees the touch
      if (((this.controls as unknown as { _pointers?: number[] })._pointers?.length ?? 0) > 1) this.zoomed = true;
    });
    this.controls.addEventListener('end', () => {
      this.dragging = false;
      const still = !!hand && hand.pos.distanceTo(this.camera.position) + hand.tgt.distanceTo(this.controls.target) < 1e-3;
      if (hand && still && !this.move) { this.focused = hand.focused; this.homeActive = hand.home; }
      else { if (!still) this.handMoves++; if (!this.move) this.userUntil = performance.now() + USER_TAIL_MS; }
      hand = undefined;
    });
    // OrbitControls are disabled during a move, so they report no input: any press, wheel or touch on the canvas ends
    // the move where it is and hands the camera to the user (a double-click starts its move on the release, after this)
    const takeOver = () => { if (!this.move) return; this.cancelCamera(); this.homeActive = false; this.focused = false; };
    for (const ev of ['pointerdown', 'wheel', 'touchstart'] as const) renderer.domElement.addEventListener(ev, takeOver, { capture: true, passive: true });
    renderer.domElement.addEventListener('wheel', () => { this.zoomed = true; }, { passive: true });
    renderer.domElement.addEventListener('touchstart', (e) => { if (e.touches.length > 1) this.zoomed = true; }, { passive: true });
    renderer.domElement.addEventListener('pointerdown', (e) => { if (e.button === 1) this.zoomed = true; });

    this.resize();
    this.controls.update();
    window.addEventListener('resize', () => this.resize());
  }

  /** How many times the visitor has moved the camera by hand (drag, wheel, keys). */
  handMoves = 0;

  // ---- small screens: the home pose is as large as the free width allows; a turn to the long side eases out, and back ----
  /** The home distance and the point it was measured at. */
  private easeHome?: { dist: number; center: Vector3 };
  /** The visitor has set a distance by hand (wheel, pinch, +/-): it is theirs until the next home framing. */
  private zoomed = false;
  private needCache?: { key: string; need: number };
  private easing = () => window.matchMedia(SMALL_FIT).matches;

  /** `dist`, or further out when the model seen along `dir` from `center` would leave the frame. */
  private easedDistance(dist: number, dir: Vector3, center: Vector3): number {
    if (this.zoomed || !this.easing()) return dist;
    const t = Math.round((this.currentAmount?.() ?? 0) * 50) / 50, i = this.insetsGoal;
    const d = dir.clone().normalize();
    const key = `${d.x.toFixed(2)},${d.y.toFixed(2)},${d.z.toFixed(2)},${t},${i.top},${i.bottom},${i.left},${i.right},${window.innerWidth},${window.innerHeight},${center.x.toFixed(2)},${center.z.toFixed(2)}`;
    if (this.needCache?.key !== key) {
      const pts = this.surfaceAt?.(t);
      this.needCache = { key, need: pts ? this.fitPointsDistance(pts, d, EASE_FILL, center) : 0 };
    }
    return Math.max(dist, this.needCache.need);
  }

  /** While the visitor holds or has turned the camera: ease the distance out for the side on screen, and back to home's. */
  private easeStep(dt: number) {
    const h = this.easeHome;
    if (!h || this.focused || this.zoomed || !this.easing()) return;
    const tgt = this.controls.target, off = this.camera.position.clone().sub(tgt), d = off.length();
    const want = this.easedDistance(h.dist, off, h.center);
    if (Math.abs(want - d) < 1e-3) return;
    const f = reducedMotion() ? 1 : 1 - Math.exp(-dt * 8);
    this.camera.position.copy(tgt).addScaledVector(off, (d + (want - d) * f) / d);
  }

  /** The camera is put somewhere by hand (a shared link, a key press): held like a drag's, until the next framing. */
  hold(position: Vector3, target: Vector3, distanceSet = true, step = false) {
    this.cancelCamera();
    this.homeActive = this.focused = this.autoRotate = false;
    this.zoomed ||= distanceSet;
    this.handMoves++;
    this.userUntil = performance.now() + USER_TAIL_MS;
    this.heldDist = position.distanceTo(target);
    this.resizeLimits();
    if (!step) this.fence?.limit(position, target, this.finalAmount?.() ?? 0);
    this.setPose(position, target, step);
  }

  /** The views a room allows (src/app/hangar-parts/range.ts); none in the studio. */
  fence?: Fence;
  /** Entering a room: a camera that stands outside its range glides in, and a flight under way is planned again. */
  setFence(fence: Fence | undefined, instant = false) {
    this.fence = fence;
    fence?.place();
    if (!fence) return;
    if (this.move) { this.move.to = undefined; this.move.k = 0; }
    else if (fence.outside(this) > 1e-3) {
      const t = this.controls.target.clone(), off = this.camera.position.clone().sub(t).divideScalar(this.frameScale());
      void this.applyView({ position: off.add(t).toArray(), target: t.toArray() }, instant);
    }
  }

  /** The visitor's orbit stops at floor level: the lowest the camera may look up from is the ground plane under the model. */
  private floorPolar() {
    const floor = this.shadow?.position.y ?? this.box.min.y;
    const d = this.camera.position.distanceTo(this.controls.target) || 1;
    return Math.min(MAX_POLAR, Math.acos(MathUtils.clamp((floor + d * 0.02 - this.controls.target.y) / d, -1, 1)));
  }

  get autoRotate() { return this.controls.autoRotate; }
  set autoRotate(on: boolean) {
    const go = on && !reducedMotion();
    if (go && !this.controls.autoRotate) this.turnT = 0;
    this.controls.autoRotate = go;
  }
  /** Seconds since the slow turn of the intro began: it starts from rest (the still poster is fading out over it). */
  private turnT = 0;
  /** The frame time the slow turn uses, smoothed. */
  private turnDt = 1 / 60;

  // ---- size and insets ---------------------------------------------------------------------

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.applyOffset();
  }

  private applyOffset() {
    const w = window.innerWidth, h = window.innerHeight;
    const { top, right, bottom, left } = this.insets;
    // shift the whole image so the model sits in the middle of the free area (`lift`: a flight holding the model above the bottom bar)
    this.camera.setViewOffset(w, h, -(left - right) / 2, (bottom - top) / 2 + this.lift, w, h);
    this.camera.updateProjectionMatrix();
  }

  setInsets(next: Insets) {
    if (sameInsets(this.insetsGoal, next)) return;
    const jump = (['top', 'right', 'bottom', 'left'] as (keyof Insets)[]).some((k) => Math.abs(this.insetsGoal[k] - next[k]) > 6);
    this.insetsGoal = next;
    this.ex = undefined; // a new free area: the home view (or the user's pose) is the start of the next explode framing
    this.resizeLimits();
    if (this.move) return; // the running move slides the insets with its own easing
    if (!this.insetsInit || reducedMotion()) { this.insetTween?.cancel(); this.insetsInit = true; this.setInsetsNow(next); return; }
    // small drift of the goal (a bar sliding, a panel mid-fold) just retargets the running glide
    if (!jump && this.insetTween && this.insetsMoving) return;
    // the free area changed (a panel opened or closed, the layout switched): glide to the new framing over the camera token, retargeting from where it is now
    this.insetTween?.cancel();
    const from = { ...this.insets };
    this.insetsMoving = true;
    const tw = tween(T.camShort, (e) => {
      const g = this.insetsGoal;
      const m = (k: keyof Insets) => from[k] + (g[k] - from[k]) * e;
      this.setInsetsNow({ top: m('top'), right: m('right'), bottom: m('bottom'), left: m('left') });
    }, ease.camera); // the one camera curve: soft at both ends, 1.9x the mean at the peak (cubic's 3x read as a lurch when the whole model slides with a panel)
    this.insetTween = tw;
    void tw.done.then(() => { if (this.insetTween === tw) { this.insetsMoving = false; this.setInsetsNow(this.insetsGoal); } });
  }

  private setInsetsNow(next: Insets) {
    if (sameInsets(this.insets, next)) return;
    this.insets = next;
    this.applyOffset(); // the glide only shifts the image; distances are planned for the goal layout (insetsGoal)
  }

  /**
   * Distance along `dir` from `center` at which the box (all eight corners) fits `occ` of the free
   * area. Exact for the box, unlike a sphere, which wastes space on elongated models.
   */
  fitBoxDistance(box: Box3, dir: Vector3, occ = 0.9, center = box.getCenter(new Vector3())): number {
    return this.fitPointsDistance(boxCorners(box), dir, occ, center);
  }

  /** Offset (in the image plane) from `from` to the middle of the points' silhouette seen along `dir`; with `eye`, as a camera that far from `from` sees it (near parts look larger). */
  silhouetteShift(points: Vector3[], dir: Vector3, from: Vector3, eye = Infinity): Vector3 {
    const d = dir.clone().normalize();
    const r = new Vector3().crossVectors(new Vector3(0, 1, 0), d);
    if (r.lengthSq() < 1e-6) r.set(1, 0, 0);
    r.normalize();
    const u = new Vector3().crossVectors(d, r).normalize();
    let r0 = Infinity, r1 = -Infinity, u0 = Infinity, u1 = -Infinity;
    // plain numbers, no calls per point: the story runs this over some 15 000 points every frame (5 to 8 ms on an iPad with vector calls)
    const rx = r.x, ry = r.y, rz = r.z, ux = u.x, uy = u.y, uz = u.z, fr = from.dot(r), fu = from.dot(u);
    for (let i = 0; i < points.length; i++) {
      const { x, y, z } = points[i];
      let a = x * rx + y * ry + z * rz - fr, b = x * ux + y * uy + z * uz - fu;
      if (eye !== Infinity) { const s = eye / (eye - ((x - from.x) * d.x + (y - from.y) * d.y + (z - from.z) * d.z)); a *= s; b *= s; }
      if (a < r0) r0 = a;
      if (a > r1) r1 = a;
      if (b < u0) u0 = b;
      if (b > u1) u1 = b;
    }
    return r.multiplyScalar((r0 + r1) / 2).add(u.multiplyScalar((u0 + u1) / 2));
  }

  /** The same fit for any point set (the box corners, or the model's surface points). */
  fitPointsDistance(points: Vector3[], dir: Vector3, occ: number, center: Vector3): number {
    const w = window.innerWidth, h = window.innerHeight;
    const { top, right, bottom, left } = this.insetsGoal;
    const tv = Math.tan(MathUtils.degToRad(this.camera.fov / 2));
    const limV = tv * (Math.max(160, h - top - bottom) / h) * occ;
    const limH = tv * (w / h) * (Math.max(160, w - left - right) / w) * occ;
    const d = dir.clone().normalize();
    const r = new Vector3().crossVectors(new Vector3(0, 1, 0), d);
    if (r.lengthSq() < 1e-6) r.set(1, 0, 0);
    r.normalize();
    const u = new Vector3().crossVectors(d, r).normalize();
    const dx = d.x, dy = d.y, dz = d.z, rx = r.x, ry = r.y, rz = r.z, ux = u.x, uy = u.y, uz = u.z, cx = center.x, cy = center.y, cz = center.z;
    let need = 0;
    for (let i = 0; i < points.length; i++) { // plain numbers, as in silhouetteShift
      const q = points[i], x = q.x - cx, y = q.y - cy, z = q.z - cz, along = x * dx + y * dy + z * dz;
      const a = along + Math.abs(x * rx + y * ry + z * rz) / limH, b = along + Math.abs(x * ux + y * uy + z * uz) / limV;
      if (a > need) need = a;
      if (b > need) need = b;
    }
    return need;
  }

  private resizeLimits() {
    // a held authored pose is always inside the limits, so OrbitControls never clamps it when it takes over
    this.controls.maxDistance = Math.max(this.maxDistanceFor(this.box), this.heldDist * 1.02);
    this.controls.minDistance = this.heldDist ? Math.min(this.baseMinDistance, this.heldDist * 0.98) : this.baseMinDistance;
  }

  private maxDistanceFor(box: Box3) {
    return Math.max(this.controls.minDistance * 2, this.fitBoxDistance(box, this.homeDir) * 2.4);
  }

  // ---- framing -----------------------------------------------------------------------------

  /** The model's bounds changed (first load, explode). Refits only the home view or a camera the user moved; never a focus. */
  setBounds(box: Box3, first = false) {
    const sphere = box.getBoundingSphere(new Sphere());
    const next: Ball = { c: sphere.center.clone(), r: sphere.radius };
    if (first || !this.fitted) {
      this.fitted = true;
      this.box = box.clone();
      this.ball = next;
      this.homeRefBox = (this.finalBounds?.() ?? box).clone();
      this.resizeLimits();
      this.applyView(this.homeView(), true);
      this.homeActive = true;
      return;
    }
    // the camera itself follows an explode through explodeFrame (a pure function of the amount), never from here
    this.box = box.clone();
    this.ball = next;
    this.resizeLimits();
  }

  /**
   * Ratio by which authored distances grow on this screen: the poses were fitted for the free area `camera.frame`
   * describes; a narrower or shorter free area (a phone, an open panel) needs the camera further out by this much.
   */
  frameScale(): number {
    const w = window.innerWidth, h = window.innerHeight;
    const { top, right, bottom, left } = this.insetsGoal;
    const tv = Math.tan(MathUtils.degToRad(this.camera.fov / 2));
    const v = tv * (Math.max(160, h - top - bottom) / h), hz = tv * (w / h) * (Math.max(160, w - left - right) / w);
    return Math.max(this.frameRef.v / v, this.frameRef.h / hz);
  }

  /**
   * The authored default pose (product.camera), for the model as `box` shows it: at explode 0 exactly the authored
   * pose; taken apart, the same view direction, centred on the stack and further out by the ratio of the box fits.
   */
  homeView(box = this.finalBounds?.() ?? this.box, t = this.finalAmount?.()): View {
    const ref = this.homeRefBox ?? box;
    const off = this.homePose.position.clone().sub(this.homePose.target);
    const grow = this.fitBoxDistance(box, this.homeDir) / this.fitBoxDistance(ref, this.homeDir);
    const target = this.homePose.target.clone().add(box.getCenter(new Vector3()).sub(ref.getCenter(new Vector3())));
    if (this.include.length && !t) {
      const c = box.getCenter(new Vector3()), dir = this.homeIsBase && this.easing() && window.matchMedia('(orientation: portrait)').matches ? this.phoneDir() : this.homeDir;
      const pts = [...(this.surfaceAt?.(0) ?? boxCorners(box)), ...this.include];
      let d = this.fitPointsDistance(pts, dir, 0.94, c);
      for (let k = 0; k < 3; k++) { c.add(this.silhouetteShift(pts, dir, c, d)); d = this.fitPointsDistance(pts, dir, 0.94, c); }
      return { position: c.clone().addScaledVector(dir, d / this.frameScale()).toArray(), target: c.toArray() };
    }
    // a portrait tablet (iPad 768 wide: the open parts panel leaves a narrow free area) gets the same fit: the authored pose left the engine at about 40 % of the width
    if (this.easing()) {
      // phone (portrait, or landscape: a short screen): the free area is the limit and the authored distance (fitted for the desktop free area) leaves the
      // model at about two thirds of it, off-centre. Fit the box to PHONE_FILL of the real free area (insets = header,
      // legend, bar) around its own centre instead (poseOf multiplies by frameScale again, so the distance is divided by it).
      const c = box.getCenter(new Vector3());
      const landscape = window.matchMedia('(orientation: landscape)').matches;
      const pts = t !== undefined ? this.surfaceAt?.(t) : undefined;
      // portrait: a front-quarter direction (the fan end towards the viewer) so the engine's long axis foreshortens and the
      // width limit leaves a taller silhouette; the authored side-on direction stays for landscape and for other home poses
      const dir = !landscape && this.homeIsBase ? this.phoneDir() : this.homeDir;
      // aim at the middle of the silhouette (not of the box), then fit it
      if (pts) c.add(this.silhouetteShift(pts, dir, c));
      const fill = landscape ? LANDSCAPE_FILL : PORTRAIT_FILL;
      let raw = pts ? this.fitPointsDistance(pts, dir, fill, c) : this.fitBoxDistance(box, dir, PHONE_FILL, c);
      // centre it as the lens sees it, then fit again: the flat-picture centre left a deep machine a tenth narrower than asked
      for (let k = 0; pts && k < 2; k++) { c.add(this.silhouetteShift(pts, dir, c, raw)); raw = this.fitPointsDistance(pts, dir, fill, c); }
      let dist = raw / this.frameScale();
      const w = this.homeWiden;
      c.y += (w - 1) * 1.6;
      return { position: c.clone().addScaledVector(dir, dist * w).toArray(), target: c.toArray() };
    }
    // taken apart, the authored distance (fitted for the assembled engine, wide in the hangar) leaves the stack small: bring
    // it in until the exploded silhouette fills DESKTOP_EXPLODE_FILL of the free area, never further out than the authored distance
    const pts = t !== undefined && t > 0 ? this.surfaceAt?.(t) : undefined;
    if (pts) {
      const k = MathUtils.clamp(t! / 0.5, 0, 1), cur = off.length() * grow;
      const c = target.clone().add(this.silhouetteShift(pts, this.homeDir, target));
      const fit = this.fitPointsDistance(pts, this.homeDir, DESKTOP_EXPLODE_FILL, c) / this.frameScale();
      if (fit < cur) {
        const dist = cur + (fit - cur) * k;
        const to = target.clone().lerp(c, k);
        return { position: to.clone().addScaledVector(this.homeDir, dist).toArray(), target: to.toArray() };
      }
    }
    return { position: target.clone().addScaledVector(off, grow).toArray(), target: target.toArray() };
  }

  /** The authored home direction turned about the vertical axis so it sits `phoneYaw` degrees off the engine axis (X), same side and elevation. */
  private phoneDir(): Vector3 {
    if (!this.phoneYaw) return this.homeDir;
    const d = this.homeDir, hz = Math.hypot(d.x, d.z) || 1;
    const yaw = MathUtils.degToRad(this.phoneYaw), sx = d.x < 0 ? -1 : 1, sz = d.z < 0 ? -1 : 1;
    return new Vector3(sx * Math.cos(yaw) * hz, d.y, sz * Math.sin(yaw) * hz).normalize();
  }

  get tweening() { return !!this.move; }

  /** Where the camera is going: the planned end of a running move, else where it is. */
  goalPosition(): Vector3 { return (this.move?.to?.position ?? this.camera.position).clone(); }

  /** True when the auto-framing may move the camera: no move runs and the user is not holding or damping it. */
  private autoOwns() { return !this.move && !this.dragging && performance.now() >= this.userUntil; }

  /** An authored pose as it sits on this screen: same target and direction, distance scaled by `frameScale`. */
  private poseOf(view: View): { position: Vector3; target: Vector3 } {
    const target = new Vector3().fromArray(view.target);
    const position = new Vector3().fromArray(view.position).sub(target).multiplyScalar(this.frameScale()).add(target);
    this.fence?.limit(position, target, this.finalAmount?.() ?? 0);
    return { position, target };
  }

  /**
   * One move to an authored pose: the target slides, the viewing direction turns along the shortest arc and the
   * distance changes monotonically, all on one eased clock (T.camera). `view` may be a function: it is then read on the
   * move's first frame, after that frame's layout pass.
   */
  applyView(view: View | (() => View), instant = false, flight?: Flight): Promise<void> {
    this.cancelCamera();
    this.goalF = 1;
    this.goalShift.set(0, 0, 0);
    this.userUntil = 0; // a move asked for after a click or tap takes over from the damping tail of that click
    const plan = typeof view === 'function' ? view : () => view;
    if (instant || reducedMotion()) {
      const to = this.poseOf(plan());
      this.lastGoal = to;
      this.setPose(to.position, to.target);
      this.land(to);
      return Promise.resolve();
    }
    this.controls.enabled = false;
    return new Promise<void>((resolve) => { this.move = { plan, k: 0, flight, seconds: T.focus, resolve }; });
  }

  /** Fly to an authored focus pose and hold it there. */
  focusView(view: View | (() => View), instant = false, flight?: Flight): Promise<void> {
    this.homeActive = false;
    this.focused = true;
    return this.applyView(view, instant, flight);
  }

  /**
   * Swaps the authored default pose (the hangar's wide shot, or back to product.camera with null). Reset and the
   * home auto-framing follow it from the next frame on; the camera itself is not moved here (resetView does that).
   */
  setHomePose(view: View | null) {
    const p = view ?? this.baseHome;
    this.homePose = { position: new Vector3().fromArray(p.position), target: new Vector3().fromArray(p.target) };
    this.homeDir.copy(this.homePose.position).sub(this.homePose.target).normalize();
    this.homeIsBase = view === null;
    this.ex = undefined;
    this.resizeLimits();
  }

  /** Back to the authored default pose (for the model as it will be when a running explode ends). */
  resetView(instant = false) {
    this.zoomed = false;
    this.homeActive = true;
    this.focused = false;
    return this.applyView(() => this.homeView(), instant);
  }

  /**
   * The camera still holds an authored close-up (nobody has orbited, zoomed or panned since): ease back to the home framing,
   * which shows the whole machine as it is (or is about to be) inside the free area. Returns false when the hand has the camera.
   */
  refitWhole(): boolean {
    if (!this.focused) {
      if (!this.exMissed || this.dragging || !this.boxAt) return false;
      this.exMissed = false;
      if (this.homeActive) { void this.resetView(); return true; }
      const box = this.boxAt(this.exS), target = box.getCenter(new Vector3()), off = this.camera.position.clone().sub(this.controls.target), dir = off.clone().normalize();
      const dist = Math.max(off.length(), this.fitBoxDistance(box, dir, 0.92, target)) / this.frameScale();
      void this.applyView({ position: target.clone().addScaledVector(dir, dist).toArray(), target: target.toArray() });
      return true;
    }
    void this.resetView();
    return true;
  }

  /**
   * Explode all / Assemble is about to run. A close-up is let go (the explode framing then carries the camera from it to the home
   * framing on the explode's own clock); a camera the visitor has moved keeps its direction but ends with the whole machine in the frame.
   */
  prepareExplode() {
    if (this.focused) {
      this.focused = false;
      this.homeActive = true;
      this.heldDist = 0;
      this.resizeLimits();
      this.ex = undefined;
    } else if (!this.homeActive) this.fitAllUntil = performance.now() + 400;
  }

  private cancelCamera() {
    this.move = undefined; // a cancelled move does not resolve (same rule as tweens)
    this.ex = undefined;
    this.controls.enabled = true;
  }

  /** The move ended on `to`: hand the camera back to OrbitControls with limits that already contain the pose. */
  private land(to: { position: Vector3; target: Vector3 }) {
    this.heldDist = this.focused ? to.position.distanceTo(to.target) : 0;
    if (!this.focused && this.homeActive) this.easeHome = { dist: to.position.distanceTo(to.target), center: to.target.clone() };
    this.resizeLimits();
    this.controls.enabled = true;
  }

  /** Puts the camera at a pose and clears anything OrbitControls still had queued (damping, wheel zoom), so nothing drifts on. */
  private setPose(position: Vector3, target: Vector3, step = false) {
    if (!step) this.fence?.place();
    this.camera.position.copy(position);
    this.controls.target.copy(target);
    const c = this.controls as unknown as { _sphericalDelta?: Spherical; _panOffset?: Vector3; _scale?: number };
    c._sphericalDelta?.set(0, 0, 0);
    c._panOffset?.set(0, 0, 0);
    if (c._scale !== undefined) c._scale = 1;
    this.camera.lookAt(target);
  }

  /** Screen rows (px from the top) of the lowest and highest point of the model's silhouette at explode amount `t`, seen by `cam`. */
  private silRows(t: number, cam: PerspectiveCamera): { lo: number; hi: number } {
    const h = window.innerHeight, v = new Vector3();
    const rows = (at: number) => {
      let lo = -Infinity, hi = Infinity;
      const pts = this.surfaceAt?.(at);
      if (pts) { const s = screenRect(pts, cam, 1, h); lo = s.b; hi = s.t; }
      else {
        const box = this.boxAt?.(at) ?? this.box;
        for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) { const sy = (-v.set(x, y, z).project(cam).y * 0.5 + 0.5) * h; lo = Math.max(lo, sy); hi = Math.min(hi, sy); }
      }
      return { lo, hi };
    };
    // between the tenths the surface sets are cached for: blend the two neighbours, so the rows move smoothly with an explode
    const q = Math.min(1, Math.max(0, t)) * 10, i = Math.min(9, Math.floor(q)), f = q - i;
    const a = rows(i / 10), b = f > 1e-3 ? rows((i + 1) / 10) : a;
    return { lo: a.lo + (b.lo - a.lo) * f, hi: a.hi + (b.hi - a.hi) * f };
  }

  /**
   * What a flight to `to` must keep the model's silhouette above: the bar's top edge as it is on screen right now (the bar
   * slides on its own short clock, the insets glide on the flight's). When the silhouette starts below the bar (a close-up) the
   * line eases from there to the final bar instead, so the first frame never jumps. Undefined when the silhouette does not fit
   * above the bar at the end (a close-up): nothing to hold then.
   */
  private keepLine(to: { position: Vector3; target: Vector3 }): { fits: boolean; from: number; to: number } | undefined {
    const h = window.innerHeight, w = window.innerWidth;
    this.lift = 0; this.applyOffset();
    const now = this.silRows(this.currentAmount?.() ?? 0, this.camera).lo;
    const cam = this.camera.clone();
    cam.position.copy(to.position);
    cam.lookAt(to.target);
    const g = this.insetsGoal;
    cam.setViewOffset(w, h, -(g.left - g.right) / 2, (g.bottom - g.top) / 2, w, h);
    cam.updateMatrixWorld();
    const end = this.silRows(this.finalAmount?.() ?? 0, cam).lo;
    const barEnd = h - g.bottom;
    if (end > barEnd) return undefined;
    return { fits: now <= this.barNow(), from: now, to: barEnd };
  }

  /** Top edge (px) of the bottom bar where it is drawn right now (it slides in a few frames, the insets glide for the whole flight). */
  private barNow() { return this.barLine?.() ?? window.innerHeight - this.insets.bottom; }

  /** Lifts the image (view offset) just enough that the silhouette stays above the line at flight progress `e`; eases in with the overshoot, never jumps. */
  private holdAbove(keep: { fits: boolean; from: number; to: number }, e: number) {
    this.lift = 0; this.applyOffset();
    const { lo, hi } = this.silRows(this.currentAmount?.() ?? 0, this.camera);
    const x = lo - ((keep.fits ? this.barNow() : keep.from + (keep.to - keep.from) * e) + KEEP_SLACK);
    // soft knee over KEEP_SLACK: 0 below -KEEP_SLACK, the full overshoot above +KEEP_SLACK
    const need = x <= -KEEP_SLACK ? 0 : x >= KEEP_SLACK ? x : ((x + KEEP_SLACK) * (x + KEEP_SLACK)) / (4 * KEEP_SLACK);
    this.lift = Math.max(0, Math.min(need, hi - this.insets.top * 0.5));
    this.applyOffset();
  }

  /**
   * How far a move goes, 0 (a hop) to 1 (across the whole model, turned and zoomed): the target's travel in model radii, the change
   * of distance (a ratio, in logs) and the turn of the viewing direction. The move's length is read from the table by it.
   */
  private reachOf(from: { target: Vector3; off: Vector3 }, to: { position: Vector3; target: Vector3 }): number {
    const offTo = to.position.clone().sub(to.target);
    const travel = from.target.distanceTo(to.target) / Math.max(0.5, this.ball.r);
    const zoom = Math.abs(Math.log(Math.max(1e-3, offTo.length()) / Math.max(1e-3, from.off.length())));
    const turn = from.off.angleTo(offTo);
    return MathUtils.clamp((travel * 0.9 + zoom * 0.8 + turn * 0.6) / 1.3, 0, 1);
  }

  /** Advances the move by one frame. The pose is read on the first call and never changed afterwards. */
  private stepMove(m: Move, dt: number) {
    if (!m.to) {
      const to = this.poseOf(m.plan());
      const t0 = this.controls.target.clone();
      const off = this.camera.position.clone().sub(t0);
      m.from = { target: t0, off, insets: { ...this.insets } };
      m.to = to;
      this.lastGoal = to;
      m.turn = new Quaternion().setFromUnitVectors(off.clone().normalize(), to.position.clone().sub(to.target).normalize());
      this.insetTween?.cancel();
      this.insetsMoving = false;
      m.keep = this.keepLine(to);
      const reach = this.reachOf(from0(m), to);
      m.seconds = typeof m.flight === 'number' ? m.flight : T.camShort + (T.camLong - T.camShort) * reach;
      if (m.flight === 'tour') m.seconds = T.tourShort + (T.tourLong - T.tourShort) * reach;
      m.t0 = performance.now();
      m.reach = reach;
    }
    m.k = Math.min(1, m.k + Math.min(MAX_STEP, dt) / m.seconds);
    const e = ease.camera(m.k); // one curve for every move; peak speed 1.9x the mean, so a flight starts and ends softly and never whips
    const { from, to, turn } = m as Required<Move>;
    if (this.fence) { const p = this.fence.fly(from, to, e, this.currentAmount?.() ?? 0); this.setPose(p.position, p.target); }
    else {
      const d0 = from.off.length(), d1 = to.position.distanceTo(to.target);
      const tgt = from.target.clone().lerp(to.target, e);
      const dir = from.off.clone().normalize().applyQuaternion(new Quaternion().slerp(turn, e));
      this.setPose(tgt.clone().addScaledVector(dir, d0 + (d1 - d0) * e), tgt);
    }
    // the free area (a panel opening with the move) slides on the same clock
    const g = this.insetsGoal, fi = from.insets;
    const mix = (k: keyof Insets) => fi[k] + (g[k] - fi[k]) * e;
    this.setInsetsNow({ top: mix('top'), right: mix('right'), bottom: mix('bottom'), left: mix('left') });
    if (m.keep !== undefined && m.k < 1) this.holdAbove(m.keep, e);
    if (m.k >= 1) {
      this.lift = 0;
      this.setPose(to.position, to.target);
      this.setInsetsNow(this.insetsGoal);
      this.move = undefined;
      this.lastMove = { seconds: m.seconds, ms: performance.now() - (m.t0 ?? performance.now()), reach: m.reach ?? 0 };
      this.land(to);
      m.resolve();
    }
  }

  /**
   * The explode amount changed to `s` (slider or the explode-all animation, every frame of it). Unless a focus holds an
   * authored pose or the user has the camera, the camera goes to the pose for `s`: from the anchor pose `p` (the amount
   * the camera was at when this explode began) towards the exploded fit `b` or the assembled fit `a`, on the explode's
   * own clock. Nothing chases or settles afterwards: when the parts stop, the camera has stopped.
   */
  explodeFrame(s: number) {
    const prev = this.exS;
    this.exS = s;
    if (this.focused || this.move || !this.autoOwns() || !this.boxAt) { this.ex = undefined; this.exMissed = !this.focused && !this.dragging; return; }
    this.exMissed = false;
    this.ex ??= this.explodeAnchors(prev);
    const { u0, p, a, b } = this.ex;
    const u = exEase(s);
    const pose = u >= u0 ? mixPose(p, b, u0 >= 1 ? 1 : (u - u0) / (1 - u0)) : mixPose(p, a, u0 <= 0 ? 1 : (u0 - u) / u0);
    // the user's own (closer) view: while the parts come apart the camera never stands nearer than the whole stack needs, so no part
    // swells past the screen on the way out; the floor grows in with the explode and is off at the assembled end
    if (!this.homeActive && s > 0.0005) {
      const dir = pose.position.clone().sub(pose.target), d = dir.length();
      dir.normalize();
      const need = this.fitBoxDistance(this.boxAt!(s), dir, 0.92, pose.target) * MathUtils.clamp(u / 0.45, 0, 1);
      if (d < need) pose.position.copy(pose.target).addScaledVector(dir, need);
    }
    // at home: between the two fits a part can swing wider than either end (the cowl doors), so the camera keeps at
    // least the distance the silhouette needs there (blended between the tenths, whose surface points are cached)
    if (this.homeActive && this.surfaceAt && s > 0.0005) {
      const q = Math.min(1, Math.max(0, s)) * 10, i = Math.min(9, Math.floor(q)), f = q - i;
      const dir = pose.position.clone().sub(pose.target), d = dir.length();
      dir.normalize();
      const needAt = (k: number) => this.fitPointsDistance(this.surfaceAt!(k / 10), dir, 0.99, pose.target);
      const need = MathUtils.lerp(needAt(i), needAt(i + 1), f) * (this.easing() ? 1 : MathUtils.clamp(u / 0.1, 0, 1));
      if (d < need) pose.position.copy(pose.target).addScaledVector(dir, need);
    }
    this.fence?.limit(pose.position, pose.target, s);
    this.setPose(pose.position, pose.target);
  }

  private explodeAnchors(s0: number): { u0: number; p: Pose; a: Pose; b: Pose } {
    const p = { position: this.camera.position.clone(), target: this.controls.target.clone() };
    const box0 = this.boxAt!(0), box1 = this.boxAt!(1), boxS = this.boxAt!(s0);
    let a: Pose, b: Pose;
    if (this.homeActive) {
      // at home: the authored default pose for the assembled and for the exploded model
      a = this.poseOf(this.homeView(box0, 0));
      b = this.poseOf(this.homeView(box1, 1));
    } else {
      // the user's own view: same direction, the framing carried over by the ratio of the box fits; taken apart, the
      // whole stack always ends in view
      const off = p.position.clone().sub(p.target), dir = off.clone().normalize(), d = off.length();
      const cS = boxS.getCenter(new Vector3());
      const at = (box: Box3, fitAll: boolean): Pose => {
        const target = p.target.clone().add(box.getCenter(new Vector3()).sub(cS));
        let dist = d * this.fitBoxDistance(box, dir) / this.fitBoxDistance(boxS, dir);
        if (fitAll) dist = Math.max(dist, this.fitBoxDistance(box, dir, 0.92, target));
        return { target, position: target.clone().addScaledVector(dir, dist) };
      };
      a = at(box0, performance.now() < this.fitAllUntil);
      this.fitAllUntil = 0;
      b = at(box1, true);
    }
    if (s0 <= 0.0005) a = p;
    if (s0 >= 0.9995) b = p;
    return { u0: exEase(s0), p, a, b };
  }

  // ---- contact shadow ----------------------------------------------------------------------

  /** Draws the studio light (src/studioEnv.ts) and prefilters it once; after a lost context `relight` refills the same texture. */
  private async loadEnvironment(renderer: WebGLRenderer): Promise<void> {
    performance.mark('sc:env-start');
    this.scene.environment = lightRoom(renderer, 'studio').texture;
    performance.mark('sc:env-end');
  }

  /** Resolves when the image-based lighting is set on the scene; the shaders compile against it. */
  environmentReady(): Promise<unknown> { return this.envReady; }

  /** Compiles every shader of the scene (in parallel where the browser can), after any module has added its lights and materials, so the first frame and the first fade never stall. Waits for the environment too. */
  async precompile(): Promise<unknown> {
    await this.envReady;
    return this.renderer.compileAsync(this.scene, this.camera).catch(() => this.renderer.compile(this.scene, this.camera));
  }

  /**
   * Ground under the model: a baked radial gradient (the soft contact darkening) plus a floor that receives the key
   * light's real shadow map. Everything in the scene so far (the model) casts; the model does not receive (no self-shadow acne).
   */
  addGroundShadow() {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
    g.addColorStop(0, 'rgba(0,0,0,0.5)');
    g.addColorStop(0.35, 'rgba(0,0,0,0.26)');
    g.addColorStop(0.7, 'rgba(0,0,0,0.08)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
    const plane = new Mesh(new PlaneGeometry(1, 1), new MeshBasicMaterial({ map: new CanvasTexture(c), transparent: true, depthWrite: false }));
    plane.rotation.x = -Math.PI / 2;
    plane.renderOrder = -1;
    this.scene.add(plane);
    this.shadow = plane;
    const floor = new Mesh(new PlaneGeometry(1, 1), new ShadowMaterial({ color: new Color(0x000000), opacity: SHADOW_OPACITY, transparent: true, depthWrite: false }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    floor.renderOrder = -1;
    this.scene.add(floor);
    this.floor = floor;
    this.scene.traverse((o) => { const m = o as Mesh; if (m.isMesh && m !== plane && m !== floor) m.castShadow = true; });
  }

  /** Light tier: a quarter of the shadow map, a shorter blur, fewer refreshes. Blurring the large map costs a small phone GPU more than drawing the machine. */
  lightShadow() {
    const s = this.key.shadow;
    s.dispose(); s.map = s.mapPass = null;
    s.mapSize.set(512, 512); s.radius = 9; s.blurSamples = 8;
    this.shadowEvery = 4; this.shadowTick = 0;
  }

  /** Strength of the floor shadows (0-1); the hangar lowers it a little. Eases are the caller's job. */
  setGroundStrength(k: number) {
    if (this.shadow) (this.shadow.material as MeshBasicMaterial).opacity = k;
    if (this.floor) (this.floor.material as ShadowMaterial).opacity = SHADOW_OPACITY * k;
  }

  /** Moves the contact-shadow planes from under the model (blend 0) to a fixed floor height (blend 1); call updateShadow after. */
  setGround(y: number, blend: number) { this.groundFixed = y; this.groundBlend = blend; }

  /** Lets the key light and its shadow camera follow the model's footprint, and the ground planes sit under it as parts move. */
  updateShadow(box: Box3) {
    if (!this.shadow) return;
    const size = box.getSize(new Vector3());
    const c = box.getCenter(new Vector3());
    const floorY = MathUtils.lerp(box.min.y - 0.01, this.groundFixed, this.groundBlend);
    this.shadow.position.set(c.x, floorY, c.z);
    this.shadow.scale.set(Math.max(size.x, size.y * 0.4) * 1.45, Math.max(size.z, size.y * 0.4) * 1.45, 1);
    if (this.floor) {
      const span = Math.max(size.x, size.y, size.z) * 3.2;
      this.floor.position.set(c.x, floorY + 0.004, c.z);
      this.floor.scale.set(span, span, 1);
    }
    // tight frustum: the light looks at the middle of the model from a fixed direction; the box is a sphere in light space
    const r = Math.max(0.5, box.getBoundingSphere(new Sphere()).radius) * 1.04;
    this.key.target.position.copy(c);
    this.key.position.copy(c).addScaledVector(KEY_DIR, r * 3);
    const cam = this.key.shadow.camera;
    cam.left = -r; cam.right = r; cam.top = r; cam.bottom = -r;
    cam.near = r * 1.8; cam.far = r * 4.2;
    cam.updateProjectionMatrix();
    this.shadowTick = 0; // refresh at once
  }

  // ---- frame -------------------------------------------------------------------------------

  /** Auto-framing, only when nothing else owns the camera: follow the home view, or keep an exploding model in view. */
  private autoStep(dt: number) {
    const f = reducedMotion() ? 1 : 1 - Math.exp(-dt * 8);
    const cam = this.camera.position, tgt = this.controls.target;
    if (this.homeActive && !this.ex) {
      // follow the authored home pose for the model as it will be (explode, resize, panels opening), smoothly
      // the model as it is now (not where a starting explode is heading: explodeFrame takes the camera from its first frame)
      const goal = this.poseOf(this.homeView(this.boxAt?.(this.exS), this.boxAt ? this.exS : undefined));
      const off = cam.clone().sub(tgt);
      const dist = off.length();
      off.normalize();
      this.easeHome = { dist: goal.position.distanceTo(goal.target), center: goal.target };
      const gd = this.easedDistance(this.easeHome.dist, off, goal.target);
      tgt.lerp(goal.target, f);
      cam.copy(tgt).addScaledVector(off, dist + (gd - dist) * f);
    } else if (this.goalF !== 1 || this.goalShift.lengthSq() > 0) {
      const stepF = Math.pow(this.goalF, f);
      this.goalF /= stepF;
      const shift = this.goalShift.clone().multiplyScalar(f);
      this.goalShift.sub(shift);
      const off = cam.clone().sub(tgt).multiplyScalar(stepF);
      tgt.add(shift);
      cam.copy(tgt).add(off);
      if (Math.abs(this.goalF - 1) < 1e-4 && this.goalShift.lengthSq() < 1e-8) { this.goalF = 1; this.goalShift.set(0, 0, 0); }
    }
  }

  /** While the user zooms or pans: keep every part at a distance where it cannot fill the screen. */
  private keepOut(dt: number) {
    const f = reducedMotion() ? 1 : 1 - Math.exp(-dt * 8);
    const cam = this.camera.position;
    const min = this.ball.r * 0.1;
    for (const o of this.obstacles) {
      const p = o.clampPoint(cam, new Vector3()), d = cam.distanceTo(p);
      if (d < 1e-4) o.getCenter(p); // inside the part: straight out, away from its middle
      if (d < min) cam.addScaledVector(p.sub(cam).normalize(), (d - min) * f);
    }
  }

  /** The orbit target never leaves the model's bounds (grown by the explode amount): the model cannot be panned out of sight. */
  clampTarget() {
    const tgt = this.controls.target;
    const lim = this.box.clone().expandByScalar(this.ball.r * 0.04);
    const to = lim.clampPoint(tgt, new Vector3());
    if (to.distanceToSquared(tgt) > 1e-10) {
      this.camera.position.add(to.clone().sub(tgt));
      tgt.copy(to);
    }
  }

  /** Smallest distance the camera may come to the target; lowered for products with small parts. */
  setMinDistance(d: number) {
    this.baseMinDistance = d;
    this.resizeLimits();
  }

  /**
   * One owner per frame: a running move alone sets the camera; otherwise the user's input (OrbitControls, with the
   * keep-out spheres and the pan clamp) or, when the user is not touching it, the auto-framing.
   */
  render(dt: number) {
    if (this.move) {
      this.stepMove(this.move, dt);
    } else {
      if (this.lift) { this.lift = this.lift < 0.5 ? 0 : this.lift * Math.pow(0.001, Math.min(dt, 0.1)); this.applyOffset(); } // a flight that was cut short lets go of its hold softly
      const user = !this.autoOwns();
      if (!user) this.autoStep(dt);
      // damping per frame, rescaled to the frame time: the inertia after a drag lasts the same at 29 fps as at 60
      this.controls.dampingFactor = 1 - Math.pow(1 - DAMPING_60, Math.min(0.1, Math.max(0.004, dt)) * 60);
      // the slow turn runs on time, not on frames (a 120 Hz screen turned twice as fast); the frame time is smoothed, so one late frame is
      // made up over the next ones instead of in a leap, and a steadily slow device still turns at the right speed
      this.turnDt += (dt - this.turnDt) * 0.12;
      const turn = this.turnDt;
      if (this.controls.autoRotate) { this.turnT += turn; const k = Math.min(1, this.turnT / 1.4); this.controls.autoRotateSpeed = AUTO_TURN * k * k * (3 - 2 * k) * (this.fence?.swing(turn) ?? 1); }
      this.controls.maxPolarAngle = this.floorPolar();
      this.controls.update(turn);
      if (user || !this.homeActive) this.easeStep(dt);
      if (user) { this.keepOut(dt); this.clampTarget(); }
      // the damping of a pan can outlast the user tail, also into a home or explode framing that starts meanwhile: every
      // camera but a part focus stays clamped (those framings aim inside the bounds, so for them the clamp is a no-op)
      else if (!this.focused) this.clampTarget();
      this.fence?.step(this, dt, this.zoomed);
    }
    if (this.shadowTick === 0 || this.shadowStirs?.() !== false) { if (this.shadowTick++ % this.shadowEvery === 0) this.renderer.shadowMap.needsUpdate = true; }
    this.renderer.render(this.scene, this.camera);
  }
}
