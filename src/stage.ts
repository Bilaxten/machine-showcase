import {
  ACESFilmicToneMapping, CanvasTexture, DirectionalLight, Mesh, MeshBasicMaterial, Object3D, PerspectiveCamera,
  PlaneGeometry, PMREMGenerator, Scene, SRGBColorSpace, Vector3, WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { T, ease, tween, type Tween } from './motion';
import type { Product, View } from './types';

export const isCoarse = () => window.matchMedia('(pointer: coarse)').matches;

export class Stage {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly camera: PerspectiveCamera;
  readonly controls: OrbitControls;
  private camTween?: Tween;
  private home: View;
  tweening = false;

  constructor(container: HTMLElement, product: Product) {
    const renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    // DPR cap: 2 on desktop, 1.5 on touch devices (fill-rate is the first thing to break on phones).
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isCoarse() ? 1.5 : 2));
    renderer.outputColorSpace = SRGBColorSpace;
    renderer.toneMapping = ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    container.appendChild(renderer.domElement);
    this.renderer = renderer;

    const pmrem = new PMREMGenerator(renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    const key = new DirectionalLight(0xffffff, 1.1);
    key.position.set(4, 7, 5);
    this.scene.add(key);

    const cam = product.camera;
    this.camera = new PerspectiveCamera(cam.fov ?? 35, 1, 0.05, 200);
    this.home = { position: cam.position, target: cam.target };

    this.controls = new OrbitControls(this.camera, renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.rotateSpeed = 0.7;
    this.controls.zoomSpeed = 0.8;
    this.controls.minDistance = cam.minDistance ?? 2;
    this.controls.maxDistance = cam.maxDistance ?? 30;
    this.controls.maxPolarAngle = Math.PI * 0.92;
    this.controls.screenSpacePanning = true;
    // One finger orbits, two fingers pinch-zoom and pan. Right/middle mouse pans.
    this.controls.addEventListener('start', () => this.cancelCamera());

    this.resize();
    this.applyView(this.home, true);
    window.addEventListener('resize', () => this.resize());
  }

  /** Wider framing on narrow (portrait) screens so the whole machine fits. */
  private fit(): number {
    const aspect = this.camera.aspect;
    return Math.min(2, Math.max(1, 0.85 / aspect));
  }

  /** Pixels at the bottom covered by the controls; on phones the model is centred above them. */
  bottomInset = 0;

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    if (w <= 720 && this.bottomInset > 0) this.camera.setViewOffset(w, h, 0, this.bottomInset / 2, w, h);
    else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
  }

  private fitted(view: View): { position: Vector3; target: Vector3 } {
    const target = new Vector3().fromArray(view.target);
    const position = new Vector3().fromArray(view.position);
    position.sub(target).multiplyScalar(this.fit()).add(target);
    return { position, target };
  }

  applyView(view: View, instant = false): Promise<void> {
    this.cancelCamera();
    const { position, target } = this.fitted(view);
    if (instant) {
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

  resetView() { return this.applyView(this.home); }

  /** Fly to look at an object from the current viewing direction. */
  focus(center: Vector3, radius: number): Promise<void> {
    const dir = this.camera.position.clone().sub(this.controls.target).normalize();
    const dist = Math.max(this.controls.minDistance * 1.2, (radius / Math.tan((this.camera.fov * Math.PI) / 360)) * 1.5);
    return this.applyView({ position: center.clone().addScaledVector(dir, dist).toArray(), target: center.toArray() });
  }

  private cancelCamera() {
    this.camTween?.cancel();
    this.tweening = false;
  }

  /** Soft contact shadow below the model (a baked radial gradient, no shadow maps). */
  addGroundShadow(model: Object3D, y: number, radius: number) {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(0,0,0,0.55)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    const tex = new CanvasTexture(c);
    const plane = new Mesh(new PlaneGeometry(radius * 2.4, radius * 2.4),
      new MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
    plane.rotation.x = -Math.PI / 2;
    plane.position.y = y - 0.01;
    plane.renderOrder = -1;
    this.scene.add(plane);
    void model;
  }

  render() {
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }
}
