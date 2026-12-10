import {
  ACESFilmicToneMapping, Box3, CanvasTexture, Sphere, DirectionalLight, MathUtils, Mesh, MeshBasicMaterial, PerspectiveCamera,
  PlaneGeometry, PMREMGenerator, Scene, SRGBColorSpace, Vector3, WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { T, ease, reducedMotion, tween, type Tween } from './motion';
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
  tweening = false;
  insets: Insets = { top: 0, right: 0, bottom: 0, left: 0 };
  /** True while the camera follows the auto-framed home view (nothing has been moved by hand). */
  homeActive = true;
  /** Parts the camera must keep its distance from, so none ever fills the screen. */
  obstacles: Ball[] = [];

  private camTween?: Tween;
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
    // DPR cap: 2 on desktop, 1.5 on touch devices (fill-rate is the first thing to break on phones).
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isCoarse() ? 1.5 : 2));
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
    this.controls.autoRotateSpeed = 0.7;
    // One finger orbits, two fingers pinch-zoom and pan. Right/middle mouse pans.
    this.controls.addEventListener('start', () => { this.dragging = true; this.homeActive = false; this.autoRotate = false; this.cancelCamera(); });
    this.controls.addEventListener('end', () => { this.dragging = false; });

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
    if (sameInsets(this.insets, next)) return;
    this.insets = next;
    this.applyOffset();
    this.resizeLimits();
  }

  /** Distance from the sphere's centre at which a sphere of `radius` fills `occ` of the free area. */
  fitDistance(radius: number, occ = 0.86): number {
    const w = window.innerWidth, h = window.innerHeight;
    const { top, right, bottom, left } = this.insets;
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
    const { top, right, bottom, left } = this.insets;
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
    this.controls.maxDistance = Math.max(this.controls.minDistance * 2, this.fitBoxDistance(this.box, this.homeDir) * 2.4);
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
      this.applyView(this.homeView(), true);
      this.homeActive = true;
      return;
    }
    const dir = this.camera.position.clone().sub(this.controls.target).normalize();
    const overview = this.camera.position.distanceTo(this.controls.target) > this.fitBoxDistance(this.box, dir) * 0.8;
    if (keepInView && !this.tweening && !this.homeActive && !this.dragging) {
      // zoomed in on a part (hotspot or by hand) while the model is taken apart: zoom out until the whole stack is in view again
      const c = box.getCenter(new Vector3());
      const need = this.fitBoxDistance(box, dir, 0.92, c);
      const cur = this.camera.position.distanceTo(this.controls.target);
      if (cur < need) { this.goalF = need / cur; this.goalShift.copy(c).sub(this.controls.target); }
    } else if (!this.tweening && !this.homeActive && overview) {
      this.goalF *= this.fitBoxDistance(box, dir) / this.fitBoxDistance(this.box, dir);
      this.goalShift.add(next.c.clone().sub(this.ball.c));
    }
    this.box = box.clone();
    this.ball = next;
    this.resizeLimits();
  }

  homeView(): View {
    const target = this.box.getCenter(new Vector3());
    return { position: target.clone().addScaledVector(this.homeDir, this.fitBoxDistance(this.box, this.homeDir)).toArray(), target: target.toArray() };
  }

  applyView(view: View, instant = false): Promise<void> {
    this.cancelCamera();
    this.goalF = 1;
    this.goalShift.set(0, 0, 0);
    const position = new Vector3().fromArray(view.position);
    const target = new Vector3().fromArray(view.target);
    if (instant || reducedMotion()) {
      this.camera.position.copy(position);
      this.controls.target.copy(target);
      this.controls.update();
      return Promise.resolve();
    }
    const p0 = this.camera.position.clone();
    const t0 = this.controls.target.clone();
    this.tweening = true;
    this.camTween = tween(T.camera, (e) => {
      this.camera.position.lerpVectors(p0, position, e);
      this.controls.target.lerpVectors(t0, target, e);
    }, ease.inOutCubic);
    return this.camTween.done.then(() => { this.tweening = false; });
  }

  resetView() {
    this.homeActive = true;
    return this.applyView(this.homeView());
  }

  /** Fly to look at a sphere from the current viewing direction. */
  focus(center: Vector3, radius: number): Promise<void> {
    this.homeActive = false;
    const dir = this.camera.position.clone().sub(this.controls.target).normalize();
    const dist = Math.max(this.controls.minDistance * 1.2, this.fitDistance(radius, 0.55));
    return this.applyView({ position: center.clone().addScaledVector(dir, dist).toArray(), target: center.toArray() });
  }

  private cancelCamera() {
    this.camTween?.cancel();
    this.tweening = false;
  }

  // ---- contact shadow ----------------------------------------------------------------------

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

  private step(dt: number) {
    const f = reducedMotion() ? 1 : 1 - Math.exp(-dt * 8);
    const cam = this.camera.position, tgt = this.controls.target;
    if (this.homeActive && !this.dragging) {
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
    // keep every part at a distance where it cannot fill the screen
    for (const o of this.obstacles) {
      const d = cam.distanceTo(o.c);
      const min = o.r * 2.2;
      if (d < min && d > 1e-4) {
        const want = o.c.clone().addScaledVector(cam.clone().sub(o.c).normalize(), min);
        cam.lerp(want, f);
      }
    }
  }

  render(dt: number) {
    if (!this.tweening) this.step(dt);
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }
}
