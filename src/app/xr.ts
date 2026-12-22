import {
  Box3, Color, DirectionalLight, Group, HemisphereLight, Mesh, MeshBasicMaterial, Object3D, PerspectiveCamera, PlaneGeometry, PMREMGenerator,
  RingGeometry, Scene, CanvasTexture, SRGBColorSpace, Vector3, type Texture,
} from 'three';
import { wholeCubes } from '../studioEnv';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { XREstimatedLight } from 'three/examples/jsm/webxr/XREstimatedLight.js';
import { tx } from '../i18n';
import type { App } from './context';
import { arLive } from './arState';

/** A failed start, with the reason the page shows the visitor. */
export class XrError extends Error {
  constructor(readonly kind: 'denied' | 'failed', message: string) { super(message); }
}

/** Hit-test frames in a row (a few misses are forgiven: a dim room gives sparse hits) before the model is placed. */
const STABLE_FRAMES = 3;
const FORGIVE_MISSES = 10;
/** Only floors and tables: the hit's up axis (the plane normal) must point up. */
const MIN_UP = 0.7;
/** The engine's long axis is turned this far (radians) off the line to the camera, so the first view is a three-quarter view, not end-on. */
const FACE_OFFSET = Math.PI * 0.2;

let overlay: HTMLElement | undefined;
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent: HTMLElement) => { const e = document.createElement(tag); e.className = cls; parent.append(e); return e; };

function makeOverlay(onClose: () => void): { root: HTMLElement; hint: HTMLElement; close: HTMLButtonElement } {
  overlay?.remove();
  const root = overlay = document.createElement('div');
  root.id = 'xr-overlay';
  const close = el('button', 'xr-close', root);
  close.type = 'button';
  close.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  close.addEventListener('beforexrselect', (e) => e.preventDefault()); // a tap on the button is not a placement
  close.addEventListener('click', onClose);
  const hint = el('div', 'xr-hint', root);
  hint.setAttribute('role', 'status');
  document.body.append(root);
  return { root, hint, close };
}

function shadowTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(64, 64, 4, 64, 64, 62);
  grad.addColorStop(0, 'rgba(0,0,0,0.55)'); grad.addColorStop(0.55, 'rgba(0,0,0,0.28)'); grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

/**
 * Starts the immersive-ar session for one size: hit-test reticle, the model placed on the first stable floor hit (true scale, bottom on the floor,
 * turned toward the camera), a tap moves it. Resolves once the session is running; the page is restored when it ends. The main viewer's
 * renderer is borrowed for the session (its own scene is not drawn meanwhile, see arLive in the render loop).
 */
export async function startXr(app: App, glbUrl: string): Promise<void> {
  const xr = navigator.xr;
  if (!xr) throw new XrError('failed', 'WebXR is not available');
  const { renderer } = app.stage;
  const lang = app.lang;
  const saved = { ratio: renderer.getPixelRatio(), clear: renderer.getClearColor(new Color()).clone(), alpha: renderer.getClearAlpha() };
  let session: XRSession | undefined;
  const ui = makeOverlay(() => { void session?.end(); });
  ui.close.setAttribute('aria-label', tx('arClose', lang));
  ui.hint.textContent = tx('arHint', lang);

  // the session must start inside the tap's user activation: nothing slow (the model, the lights) comes before it
  try {
    session = await xr.requestSession('immersive-ar', { requiredFeatures: ['hit-test'], optionalFeatures: ['dom-overlay', 'light-estimation'], domOverlay: { root: ui.root } } as XRSessionInit);
  } catch (err) {
    ui.root.remove(); overlay = undefined;
    const name = (err as DOMException)?.name;
    throw new XrError(name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : 'failed', String((err as Error)?.message ?? err));
  }
  const live = session;
  arLive.active = true;

  const scene = new Scene();
  const cam = new PerspectiveCamera();
  const disposables: { dispose(): void }[] = [];
  let pmrem: PMREMGenerator | undefined, env: Texture | undefined;
  let ended = false;
  let loopOn = false;

  const cleanup = () => {
    if (ended) return;
    ended = true;
    renderer.setAnimationLoop(null);
    loopOn = false;
    renderer.xr.enabled = false;
    for (const d of disposables) d.dispose();
    scene.traverse((o) => { const m = o as Mesh; if (m.isMesh) { m.geometry?.dispose(); [m.material].flat().forEach((mt) => { for (const v of Object.values(mt as unknown as Record<string, unknown>)) (v as Texture)?.isTexture && (v as Texture).dispose(); mt.dispose(); }); } });
    env?.dispose(); pmrem?.dispose();
    ui.root.remove(); overlay = undefined;
    renderer.setPixelRatio(saved.ratio);
    renderer.setClearColor(saved.clear, saved.alpha);
    app.stage.resize();           // canvas size from the window again (the XR layer had its own)
    app.framing.updateInsets();
    arLive.active = false;        // the main loop draws again; the camera and the focus were never touched (the XR scene has its own camera)
  };
  live.addEventListener('end', cleanup);

  try {
    renderer.xr.enabled = true;
    renderer.xr.setReferenceSpaceType('local'); // three asks for local-floor by default; many phones refuse it
    renderer.setClearColor(0x000000, 0);
    await renderer.xr.setSession(live);

    // ---- lights: a studio environment for the metal, a hemisphere and a sun; the estimate of the room replaces them when the device gives one
    pmrem = new PMREMGenerator(renderer);
    env = wholeCubes(renderer, () => pmrem!.fromScene(new RoomEnvironment(), 0.04)).texture;
    scene.environment = env; scene.environmentIntensity = 0.55;
    const hemi = new HemisphereLight(0xffffff, 0x555560, 0.9);
    const sun = new DirectionalLight(0xffffff, 1.4);
    sun.position.set(1.5, 4, 2);
    scene.add(hemi, sun);
    try {
      const est = new XREstimatedLight(renderer, false);
      est.addEventListener('estimationstart', () => { scene.add(est); hemi.visible = sun.visible = false; });
      est.addEventListener('estimationend', () => { scene.remove(est); hemi.visible = sun.visible = true; });
      disposables.push({ dispose: () => est.dispose() });
    } catch { /* no light estimation: the fixed lights stay */ }

    // ---- reticle and model ----------------------------------------------------------------------------------------------
    const reticle = new Mesh(new RingGeometry(0.07, 0.09, 40).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthTest: false }));
    reticle.renderOrder = 10; reticle.matrixAutoUpdate = false; reticle.visible = false;
    scene.add(reticle);

    const holder = new Group(); // the placement: position and yaw; the model inside stands on y = 0
    holder.visible = false;
    scene.add(holder);
    const gltf = await new GLTFLoader().loadAsync(glbUrl);
    if (ended) return;
    const model: Object3D = gltf.scene;
    const box = new Box3().setFromObject(model);
    const centre = box.getCenter(new Vector3());
    model.position.set(-centre.x, -box.min.y, -centre.z); // true scale (1 unit = 1 m); the bottom of its box on the floor
    holder.add(model);
    const size = box.getSize(new Vector3());
    const shadow = new Mesh(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false }));
    shadow.scale.set(size.x * 1.3, 1, size.z * 1.7); shadow.position.y = 0.002;
    holder.add(shadow);

    // ---- hit test -----------------------------------------------------------------------------------------------------------
    const viewer = await live.requestReferenceSpace('viewer');
    const source = (await live.requestHitTestSource!({ space: viewer }))!;
    if (ended) { source.cancel(); return; }
    disposables.push({ dispose: () => source.cancel() });
    const hit = new Vector3(), camPos = new Vector3();
    let have = false, run = 0, misses = 0, placed = false;
    const place = () => {
      holder.position.copy(hit);
      renderer.xr.getCamera().getWorldPosition(camPos);
      // the long axis (local +x) points at the camera, turned a little
      holder.rotation.y = Math.atan2(-(camPos.z - hit.z), camPos.x - hit.x) + FACE_OFFSET;
      holder.visible = true;
      if (!placed) { placed = true; ui.hint.textContent = tx('arMove', lang); }
    };
    live.addEventListener('select', () => { if (have) place(); });

    renderer.setAnimationLoop((_t, frame) => {
      if (frame) {
        const ref = renderer.xr.getReferenceSpace();
        const res = ref ? frame.getHitTestResults(source) : [];
        const pose = res.length ? res[0].getPose(ref!) : undefined;
        const m = pose?.transform.matrix;
        if (m && m[5] > MIN_UP) {
          reticle.matrix.fromArray(m); reticle.visible = true;
          hit.set(m[12], m[13], m[14]); have = true; misses = 0;
          if (!placed && ++run >= STABLE_FRAMES) place();
        } else if (++misses > FORGIVE_MISSES) {
          reticle.visible = false; have = false; run = 0;
        }
      }
      renderer.render(scene, cam);
    });
    loopOn = true;
  } catch (err) {
    void live.end().catch(() => undefined);
    cleanup();
    if (loopOn) renderer.setAnimationLoop(null);
    throw new XrError('failed', String((err as Error)?.message ?? err));
  }
}
