import {
  ACESFilmicToneMapping, Box3, CanvasTexture, Sphere, DirectionalLight, MathUtils, Mesh, MeshBasicMaterial, PerspectiveCamera,
  PlaneGeometry, Quaternion, PMREMGenerator, Scene, Spherical, SRGBColorSpace, Vector3, WebGLRenderer,
} from 'three';
import { MOUSE, TOUCH } from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { T, ease, reducedMotion, tween, type Tween } from './motion';

/** Longest frame (s) a camera move counts as one step of progress (same rule as motion.ts tweens). */
const MAX_STEP = 0.08;
/** After the user lets go, OrbitControls damping keeps turning the camera this long; it stays theirs meanwhile. */
const USER_TAIL_MS = 1200;

/**
 * A programmatic camera move (hotspot, parts list, tour step, double-click, reset). Its final pose is planned
 * ONCE, on the first frame of the move (after that frame's layout pass, so the insets are final), from the
 * model as it will be when running animations end. Until it ends nothing else moves the camera.
 */
interface Move {
  plan: () => View;
  /** Never end further from the target than this (a focus never backs off past where it started). */
  maxDist?: number;
  /** Keep-out spheres to plan against (default: the obstacles at the final explode). */
  obstacles?: Ball[];
  k: number;
  from?: { target: Vector3; off: Vector3 };
  to?: { position: Vector3; target: Vector3 };
  turn?: Quaternion;
  resolve: () => void;
}
import type { Product, View } from './types';

export const isCoarse = () => window.matchMedia('(pointer: coarse)').matches;

/** Pixels of the viewport that UI covers; the model is framed and centred in what is left. */
export interface Insets { top: number; right: number; bottom: number; left: number }
export interface Ball { c: Vector3; r: number }

const sameInsets = (a: Insets, b: Insets) =>
  Math.abs(a.top - b.top) < 1 && Math.abs(a.right - b.right) < 1 && Math.abs(a.bottom - b.bottom) < 1 && Math.abs(a.left - b.left) < 1;

export class Stage {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly camera: PerspectiveCamera;
  readonly controls: OrbitControls;
  /**
   * The model's bounds and obstacle spheres once the animations that are running now have ended (the explode
   * target). Moves plan against these, so the camera lands where it can stay when the parts stop moving.
   */
  finalBounds?: () => Box3;
  finalObstacles?: () => Ball[];
  /** True while parts are still moving: a move keeps the camera until they stop, so nothing re-frames it after landing. */
  settling?: () => boolean;
  /** Insets the framing uses right now: they glide to `insetsGoal` so a panel opening or closing never snaps the model. */
  insets: Insets = { top: 0, right: 0, bottom: 0, left: 0 };
  insetsGoal: Insets = { top: 0, right: 0, bottom: 0, left: 0 };
  private insetsInit = false;
  /** True while the camera follows the auto-framed home view (nothing has been moved by hand). */
  homeActive = true;
  /** Parts the camera must keep its distance from, so none ever fills the screen. */
  obstacles: Ball[] = [];

  /** The one camera owner at a time: a move, else the user (dragging or damping out), else the auto-framing. */
  private move?: Move;
  private userUntil = 0;
  /** The box a reset planned against; the home follow adopts it when the move ends, so the two agree exactly. */
  private homeBox?: Box3;
  private insetTween?: Tween;
  private insetsMoving = false;
  private homeDir = new Vector3();
  private box = new Box3(new Vector3(-1, -1, -1), new Vector3(1, 1, 1));
  private ball: Ball = { c: new Vector3(), r: 1 };
  private fitted = false;
  private goalF = 1;
  private goalShift = new Vector3();
  private dragging = false;
  private shadow?: Mesh;

  constructor(container: HTMLElement, product: Product) {
    const renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    // DPR cap: 2 on desktop, 1.25 on touch devices and weak machines (4 cores or fewer, little memory):
    // fill-rate is the first thing to break there, and the extra pixels are barely visible on a small screen.
    const weak = isCoarse() || (navigator.hardwareConcurrency || 8) <= 4 || ((navigator as { deviceMemory?: number }).deviceMemory ?? 8) <= 4;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, weak ? 1.25 : 2));
    renderer.outputColorSpace = SRGBColorSpace;
    renderer.toneMapping = ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1;
    container.appendChild(renderer.domElement);
    this.renderer = renderer;

    // Neutral studio: image-based light from a plain room, one soft key, no coloured lights.
    const pmrem = new PMREMGenerator(renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.95;
    pmrem.dispose();
    const key = new DirectionalLight(0xffffff, 1.0);
    key.position.set(4, 7, 5);
    this.scene.add(key);

    const cam = product.camera;
    this.camera = new PerspectiveCamera(cam.fov ?? 35, 1, 0.05, 200);
    this.camera.position.fromArray(cam.position);
    this.homeDir.fromArray(cam.position).sub(new Vector3().fromArray(cam.target)).normalize();

    this.controls = new OrbitControls(this.camera, renderer.domElement);
    this.controls.target.fromArray(cam.target);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.rotateSpeed = 0.7;
    this.controls.zoomSpeed = 0.8;
    this.controls.minDistance = cam.minDistance ?? 2;
    this.controls.maxDistance = cam.maxDistance ?? 30;
    this.controls.maxPolarAngle = Math.PI * 0.92;
    this.controls.screenSpacePanning = true;
    this.controls.enablePan = true;
    this.controls.panSpeed = 0.9;
    // left drag orbits, right drag (or shift + left drag) pans, wheel and pinch zoom; two fingers pinch and pan together.
    // The trackpad two-finger scroll stays zoom: making it pan would fight the wheel.
    this.controls.mouseButtons = { LEFT: MOUSE.ROTATE, MIDDLE: MOUSE.DOLLY, RIGHT: MOUSE.PAN };
    this.controls.touches = { ONE: TOUCH.ROTATE, TWO: TOUCH.DOLLY_PAN };
    this.controls.autoRotateSpeed = 0.7;
    // One finger orbits, two fingers pinch-zoom and pan. Right/middle mouse pans.
    this.controls.addEventListener('start', () => { this.dragging = true; this.homeActive = false; this.autoRotate = false; this.cancelCamera(); this.goalF = 1; this.goalShift.set(0, 0, 0); });
    // the release of a double-click's second click arrives AFTER the page started the focus move: it must not hand the
    // camera back to the user (their damping tail would then run the keep-out push right after the move lands)
    this.controls.addEventListener('end', () => { this.dragging = false; if (!this.move) this.userUntil = performance.now() + USER_TAIL_MS; });

    this.resize();
    this.controls.update();
    window.addEventListener('resize', () => this.resize());
  }

  get autoRotate() { return this.controls.autoRotate; }
  set autoRotate(on: boolean) { this.controls.autoRotate = on && !reducedMotion(); }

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
    // shift the whole image so the model sits in the middle of the free area
    this.camera.setViewOffset(w, h, -(left - right) / 2, (bottom - top) / 2, w, h);
    this.camera.updateProjectionMatrix();
  }

  setInsets(next: Insets) {
    if (sameInsets(this.insetsGoal, next)) return;
    const jump = (['top', 'right', 'bottom', 'left'] as (keyof Insets)[]).some((k) => Math.abs(this.insetsGoal[k] - next[k]) > 6);
    this.insetsGoal = next;
    this.resizeLimits();
    if (!this.insetsInit || reducedMotion()) { this.insetTween?.cancel(); this.insetsInit = true; this.setInsetsNow(next); return; }
    // small drift of the goal (a bar sliding, a panel mid-fold) just retargets the running glide
    if (!jump && this.insetTween && this.insetsMoving) return;
    // the free area changed (a panel opened or closed, the layout switched): glide to the new framing over the camera token, retargeting from where it is now
    this.insetTween?.cancel();
    const from = { ...this.insets };
    this.insetsMoving = true;
    const tw = tween(T.camera, (e) => {
      const g = this.insetsGoal;
      const m = (k: keyof Insets) => from[k] + (g[k] - from[k]) * e;
      this.setInsetsNow({ top: m('top'), right: m('right'), bottom: m('bottom'), left: m('left') });
    }, ease.inOutQuad); // gentler peak speed than cubic: the whole model slides sideways with the panel, and 3x the mean speed read as a lurch
    this.insetTween = tw;
    void tw.done.then(() => { if (this.insetTween === tw) { this.insetsMoving = false; this.setInsetsNow(this.insetsGoal); } });
  }

  private setInsetsNow(next: Insets) {
    if (sameInsets(this.insets, next)) return;
    this.insets = next;
    this.applyOffset(); // the glide only shifts the image; distances are planned for the goal layout (insetsGoal)
  }

  /** Distance from the sphere's centre at which a sphere of `radius` fills `occ` of the free area. */
  fitDistance(radius: number, occ = 0.86): number {
    const w = window.innerWidth, h = window.innerHeight;
    const { top, right, bottom, left } = this.insetsGoal;
    const tv = Math.tan(MathUtils.degToRad(this.camera.fov / 2));
    const fh = Math.max(160, h - top - bottom), fw = Math.max(160, w - left - right);
    const t = Math.min(tv * (fh / h), tv * (w / h) * (fw / w)) * occ;
    return radius * Math.sqrt(1 + 1 / (t * t));
  }

  /**
   * Distance along `dir` from `center` at which the box (all eight corners) fits `occ` of the free
   * area. Exact for the box, unlike a sphere, which wastes space on elongated models.
   */
  fitBoxDistance(box: Box3, dir: Vector3, occ = 0.9, center = box.getCenter(new Vector3())): number {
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
    const p = new Vector3();
    let need = 0;
    for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
      p.set(x, y, z).sub(center);
      const along = p.dot(d);
      need = Math.max(need, along + Math.abs(p.dot(r)) / limH, along + Math.abs(p.dot(u)) / limV);
    }
    return need;
  }

  private resizeLimits() {
    this.controls.maxDistance = this.maxDistanceFor(this.box);
  }

  private maxDistanceFor(box: Box3) {
    return Math.max(this.controls.minDistance * 2, this.fitBoxDistance(box, this.homeDir) * 2.4);
  }

  // ---- framing -----------------------------------------------------------------------------

  /** The model's bounds changed (first load, explode). Refits the view without a jump. */
  setBounds(box: Box3, first = false, keepInView = false) {
    const sphere = box.getBoundingSphere(new Sphere());
    const next: Ball = { c: sphere.center.clone(), r: sphere.radius };
    if (first || !this.fitted) {
      this.fitted = true;
      this.box = box.clone();
      this.ball = next;
      this.resizeLimits();
      this.applyView(this.homeView(), true, { obstacles: [] });
      this.homeActive = true;
      return;
    }
    const dir = this.camera.position.clone().sub(this.controls.target).normalize();
    const overview = this.camera.position.distanceTo(this.controls.target) > this.fitBoxDistance(this.box, dir) * 0.8;
    if (keepInView && this.autoOwns() && !this.homeActive) {
      // zoomed in on a part (hotspot or by hand) while the model is taken apart: zoom out until the whole stack is in view again
      const c = box.getCenter(new Vector3());
      const need = this.fitBoxDistance(box, dir, 0.92, c);
      const cur = this.camera.position.distanceTo(this.controls.target);
      if (cur < need) { this.goalF = need / cur; this.goalShift.copy(c).sub(this.controls.target); }
    } else if (this.autoOwns() && !this.homeActive && overview) {
      this.goalF *= this.fitBoxDistance(box, dir) / this.fitBoxDistance(this.box, dir);
      this.goalShift.add(next.c.clone().sub(this.ball.c));
    }
    this.box = box.clone();
    this.ball = next;
    this.resizeLimits();
  }

  /** The auto-framed overview of `box` (default: the model as it will be when the running animations end). */
  homeView(box = this.planBox()): View {
    const target = box.getCenter(new Vector3());
    return { position: target.clone().addScaledVector(this.homeDir, this.fitBoxDistance(box, this.homeDir)).toArray(), target: target.toArray() };
  }

  get tweening() { return !!this.move; }

  /**
   * The bounds a move plans against: while parts are moving, the model as it will be when they stop; otherwise the
   * very box the auto-framing follows (a fresh measure would differ by the spinning parts and nudge the camera).
   */
  private planBox(): Box3 { return this.settling?.() ? (this.finalBounds?.() ?? this.box) : this.box; }

  /** True when the auto-framing may move the camera: no move runs and the user is not holding or damping it. */
  private autoOwns() { return !this.move && !this.dragging && performance.now() >= this.userUntil; }

  /**
   * Settles a view before flying to it, so the camera never has to be corrected after landing: the viewing
   * direction is kept inside the orbit limits (polar angle), the distance inside the zoom range of the model as it
   * will be, and if the camera would sit inside an obstacle's keep-out sphere it backs off ALONG ITS OWN VIEW RAY
   * (the direction is the author's or the user's choice; pushing sideways out of a sphere swings the view and, for a
   * part behind a big one, threw the camera far out). `maxDist` caps that back-off (a focus never ends further out
   * than it started).
   */
  reachable(view: View, obstacles: Ball[] = this.finalObstacles?.() ?? this.obstacles, maxDist = Infinity): { position: Vector3; target: Vector3 } {
    const target = new Vector3().fromArray(view.target);
    const off = new Vector3().fromArray(view.position).sub(target);
    if (off.lengthSq() < 1e-12) off.set(0, 0, 1);
    const sph = new Spherical().setFromVector3(off);
    sph.phi = MathUtils.clamp(sph.phi, 1e-3, this.controls.maxPolarAngle);
    off.setFromSpherical(sph).normalize();
    const box = this.planBox();
    const lo = this.controls.minDistance, hi = Math.max(lo, this.maxDistanceFor(box));
    let d = MathUtils.clamp(sph.radius, lo, hi);
    const cap = Math.max(d, Math.min(hi, maxDist));
    // smallest distance >= d at which the point target + off * dist is outside every keep-out sphere (each sphere
    // blocks one interval of the ray; walk past the ones that cover d, at most a few rounds)
    for (let pass = 0; pass < 4; pass++) {
      let next = d;
      for (const o of obstacles) {
        const rr = o.r * 2.2;
        const rel = target.clone().sub(o.c);
        const b = rel.dot(off), c = rel.lengthSq() - rr * rr;
        const disc = b * b - c;
        if (disc <= 0) continue;
        const t1 = -b - Math.sqrt(disc), t2 = -b + Math.sqrt(disc);
        if (d > t1 && d < t2) next = Math.max(next, t2 + 1e-3);
      }
      if (next === d) break;
      d = next;
    }
    d = Math.min(d, cap);
    return { position: target.clone().addScaledVector(off, d), target };
  }

  /**
   * One smooth move to a view: the target slides, the viewing direction turns along the shortest arc and the
   * distance changes monotonically. Position and target are not lerped separately, because the straight line
   * between two viewing directions dips closer to the target in the middle (a zoom in, then out).
   * `view` may be a function: it is then evaluated on the move's first frame, after that frame's layout pass.
   */
  applyView(view: View | (() => View), instant = false, opts: { maxDist?: number; obstacles?: Ball[] } = {}): Promise<void> {
    this.cancelCamera();
    this.goalF = 1;
    this.goalShift.set(0, 0, 0);
    this.userUntil = 0; // a move asked for after a click or tap takes over from the damping tail of that click
    const plan = typeof view === 'function' ? view : () => view;
    if (instant || reducedMotion()) {
      const { position, target } = this.reachable(plan(), opts.obstacles, opts.maxDist);
      this.setPose(position, target);
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => { this.move = { plan, maxDist: opts.maxDist, obstacles: opts.obstacles, k: 0, resolve }; });
  }

  /** Back to the auto-framed overview. It is planned exactly as the home follow frames, with no keep-out back-off, so the follow has nothing to correct after landing. */
  resetView() {
    this.homeActive = true;
    return this.applyView(() => { this.homeBox = this.planBox().clone(); return this.homeView(this.homeBox); }, false, { obstacles: [] });
  }

  /** Fly to look at a sphere from the current viewing direction (never ending further out than now). */
  focus(center: Vector3, radius: number): Promise<void> {
    this.homeActive = false;
    const c = center.clone();
    const start = this.camera.position.distanceTo(this.controls.target);
    return this.applyView(() => {
      const dir = this.camera.position.clone().sub(this.controls.target).normalize();
      const dist = Math.max(this.controls.minDistance * 1.2, this.fitDistance(radius, 0.55));
      return { position: c.clone().addScaledVector(dir, dist).toArray(), target: c.toArray() };
    }, false, { maxDist: Math.max(start, this.fitDistance(radius, 0.55)) });
  }

  private cancelCamera() {
    this.move = undefined; // a cancelled move does not resolve (same rule as tweens)
    this.homeBox = undefined;
  }

  /** Puts the camera at a pose and clears anything OrbitControls still had queued (damping, wheel zoom), so nothing drifts on. */
  private setPose(position: Vector3, target: Vector3) {
    this.camera.position.copy(position);
    this.controls.target.copy(target);
    const c = this.controls as unknown as { _sphericalDelta?: Spherical; _panOffset?: Vector3; _scale?: number };
    c._sphericalDelta?.set(0, 0, 0);
    c._panOffset?.set(0, 0, 0);
    if (c._scale !== undefined) c._scale = 1;
    this.camera.lookAt(target);
  }

  /** Advances the move by one frame. The pose is planned on the first call and never changed afterwards. */
  private stepMove(m: Move, dt: number) {
    if (!m.to) {
      const to = this.reachable(m.plan(), m.obstacles, m.maxDist);
      const t0 = this.controls.target.clone();
      const off = this.camera.position.clone().sub(t0);
      m.from = { target: t0, off };
      m.to = to;
      m.turn = new Quaternion().setFromUnitVectors(off.clone().normalize(), to.position.clone().sub(to.target).normalize());
      this.setPose(this.camera.position, t0); // drop queued damping once, at the start
    }
    m.k = Math.min(1, m.k + Math.min(MAX_STEP, dt) / T.camera);
    const e = ease.inOutCubic(m.k);
    const { from, to, turn } = m as Required<Move>;
    const d0 = from.off.length(), d1 = to.position.distanceTo(to.target);
    const tgt = from.target.clone().lerp(to.target, e);
    const dir = from.off.clone().normalize().applyQuaternion(new Quaternion().slerp(turn, e));
    this.setPose(tgt.clone().addScaledVector(dir, d0 + (d1 - d0) * e), tgt);
    // the move owns the camera until it has landed AND the parts it planned for have stopped moving
    if (m.k >= 1 && !this.settling?.()) {
      this.setPose(to.position, to.target);
      this.move = undefined;
      if (this.homeActive && this.homeBox) this.box = this.homeBox;
      this.homeBox = undefined;
      m.resolve();
    }
  }

  // ---- contact shadow ----------------------------------------------------------------------

  /** Compiles every shader of the scene (in parallel where the browser can) so the first frame and the first fade never stall. */
  precompile(): Promise<unknown> {
    return this.renderer.compileAsync(this.scene, this.camera).catch(() => this.renderer.compile(this.scene, this.camera));
  }

  /** Soft contact shadow below the model: a baked radial gradient on a plane, no shadow maps. */
  addGroundShadow() {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
    g.addColorStop(0, 'rgba(0,0,0,0.62)');
    g.addColorStop(0.35, 'rgba(0,0,0,0.34)');
    g.addColorStop(0.7, 'rgba(0,0,0,0.1)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
    const plane = new Mesh(new PlaneGeometry(1, 1), new MeshBasicMaterial({ map: new CanvasTexture(c), transparent: true, depthWrite: false }));
    plane.rotation.x = -Math.PI / 2;
    plane.renderOrder = -1;
    this.scene.add(plane);
    this.shadow = plane;
  }

  /** Keeps the shadow under the model's footprint as parts move. */
  updateShadow(box: Box3) {
    if (!this.shadow) return;
    const size = box.getSize(new Vector3());
    const c = box.getCenter(new Vector3());
    this.shadow.position.set(c.x, box.min.y - 0.01, c.z);
    this.shadow.scale.set(Math.max(size.x, size.y * 0.4) * 1.45, Math.max(size.z, size.y * 0.4) * 1.45, 1);
  }

  // ---- frame -------------------------------------------------------------------------------

  /** Auto-framing, only when nothing else owns the camera: follow the home view, or keep an exploding model in view. */
  private autoStep(dt: number) {
    const f = reducedMotion() ? 1 : 1 - Math.exp(-dt * 8);
    const cam = this.camera.position, tgt = this.controls.target;
    if (this.homeActive) {
      // follow the auto-framed home view (explode, resize, panels opening)
      const off = cam.clone().sub(tgt);
      const dist = off.length();
      off.normalize();
      const goal = this.fitBoxDistance(this.box, this.homeDir);
      tgt.lerp(this.box.getCenter(new Vector3()), f);
      cam.copy(tgt).addScaledVector(off, dist + (goal - dist) * f);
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
    for (const o of this.obstacles) {
      const d = cam.distanceTo(o.c);
      const min = o.r * 2.2;
      if (d < min && d > 1e-4) cam.lerp(o.c.clone().addScaledVector(cam.clone().sub(o.c).normalize(), min), f);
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
    this.controls.minDistance = d;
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
      const user = !this.autoOwns();
      if (!user) this.autoStep(dt);
      this.controls.update();
      if (user) { this.keepOut(dt); this.clampTarget(); }
    }
    this.renderer.render(this.scene, this.camera);
  }
}
