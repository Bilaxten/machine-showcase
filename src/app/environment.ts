import {
  BufferGeometry, DoubleSide, Float32BufferAttribute, Group, HemisphereLight, MathUtils, Mesh, MeshStandardMaterial, Texture, Vector3,
} from 'three';
import type { Hangar } from './hangar';
import { te, type EnvKey } from '../i18n';
import { isMobile } from '../ui';
import { reducedMotion } from '../motion';
import { t, type View } from '../types';
import type { App } from './context';
import { $, readHash } from './dom';

export type EnvId = 'studio' | 'hangar' | 'wing';

export interface EnvOptions {
  /** Skip the fade and the camera flight. */
  instant?: boolean;
  /** The caller (the address) named the airflow state: the hangar does not park the engine (airflow off, rotor still). */
  keepMotion?: boolean;
  /** Fly the camera to the environment's home pose (default true; the story mode passes false and flies itself). */
  camera?: boolean;
}

export interface EnvironmentApi {
  /** The product offers at least one environment besides the studio (its product.json lists a wing or a hangar; the engine axis must be +X, inlet at -X). */
  readonly has: boolean;
  /** product.json lists the on-the-wing environment. */
  readonly hasWing: boolean;
  /** product.json lists the hangar (its code and textures are fetched in the background once the first frame is up, or at the first choice when the connection is metered). */
  readonly hasHangar: boolean;
  /** The hangar is fetched, built and its shaders compiled: choosing it switches without waiting. */
  readonly hangarReady: boolean;
  /** Starts the background load of the hangar (idempotent; skipped on a metered connection, in an embed without the environment tool, and for a product without a hangar). Resolves when it is ready. Main calls it once the first frame has faded in. */
  preload(): Promise<void>;
  /** 0-1: how much of the hangar room is drawn right now (the transport stand fades on its own rules: explode, view modes). */
  readonly hangarVisibility: number;
  /** 0-1: how much of the hangar's transport stand is drawn (it gives way to explode, casing off and, partly, x-ray). */
  readonly standVisibility: number;
  /** The environment the viewer shows now (the target while a fade runs). */
  readonly current: EnvId;
  /** 0-1: how much of the wing is drawn right now (after the fade, the explode and view-mode rules). */
  readonly wingVisibility: number;
  /** Switches the environment. Resolves when the fade (and the camera flight, if any) has finished. No-op for an environment the product does not list. */
  set(id: EnvId, opts?: EnvOptions): Promise<void>;
  /** Studio <-> wing (the W key). */
  toggle(): void;
  /** Studio <-> hangar (the H key). */
  toggleHangar(): void;
  /** A named camera pose of an environment (`wingWide`, `hangarWide`), from product.json or the built-in default. */
  pose(name: string): View | undefined;
}

/**
 * Wide 3/4 shot of the engine under the wing: low, ahead of the inlet and to the side, looking slightly up at the
 * pylon. Distances are authored for the free area `camera.frame` describes, like every other pose. Turbofan default;
 * product.json `environments[wing].poses.wingWide` overrides it.
 */
export const wingWide: View = { position: [-17.5, 0.2, 20], target: [0.6, 2.6, 0] };
/** Wide 3/4 shot in the hangar: low and ahead of the inlet, so the floor, the stand, the scale figure and the door read behind the engine. */
export const hangarWide: View = { position: [-17.5, 1.4, 19.5], target: [0.8, -0.1, 0] };

/** Fade length of a switch: the wing eases in over ~0.45 s (95% at 0.43 s, done by 0.65 s), never more than 0.8 s. */
const FADE_RATE = 7;
/** The hangar room eases in faster (95% at 0.25 s, 97% at 0.29 s at 60 fps; a long frame moves it by no more than 30%): once it is ready the switch must feel immediate. */
const HANGAR_FADE_RATE = 12;
/** Wing opacity seen from above its plane: it never hides the engine from a camera that looks down on it. */
const ABOVE_OPACITY = 0.16;

// ---- wing and pylon geometry (units of the engine's outer radius R = 1; the group is scaled to the model) -----------------

/** Wing section: root chord 3.85, taper, 30 deg leading-edge sweep, 5 deg dihedral, 12% thick; the ends dissolve (vertex alpha). */
function wingGeometry(): BufferGeometry {
  const Z0 = -2.7, Z1 = 2.9, NZ = 28, NX = 40;
  const pos: number[] = [], col: number[] = [], idx: number[] = [];
  const thick = (x: number) => 5 * 0.12 * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1036 * x ** 4);
  const fade = (z: number) => MathUtils.smoothstep(z, Z0, Z0 + 1.0) * (1 - MathUtils.smoothstep(z, Z1 - 1.1, Z1));
  for (let j = 0; j <= NZ; j++) {
    const z = Z0 + ((Z1 - Z0) * j) / NZ;
    const chord = 3.85 - 0.17 * z, le = -0.31 + 0.577 * z, mid = 1.92 + 0.087 * z;
    const a = fade(z);
    // upper surface from the leading edge to the trailing edge, then the lower surface back (cosine spacing: dense at both edges)
    const ring: [number, number][] = [];
    for (let i = 0; i <= NX; i++) { const x = 0.5 - 0.5 * Math.cos((Math.PI * i) / NX); ring.push([x, 1]); }
    for (let i = NX - 1; i >= 1; i--) { const x = 0.5 - 0.5 * Math.cos((Math.PI * i) / NX); ring.push([x, -1]); }
    for (const [x, s] of ring) {
      const camber = 0.025 * 4 * x * (1 - x);
      const y = camber + s * thick(x) * (s > 0 ? 1 : 0.8);
      pos.push(le + x * chord, mid + y * chord, z);
      col.push(1, 1, 1, a);
    }
  }
  const per = NX * 2;
  for (let j = 0; j < NZ; j++) for (let i = 0; i < per; i++) {
    const a = j * per + i, b = j * per + ((i + 1) % per), c = (j + 1) * per + i, d = (j + 1) * per + ((i + 1) % per);
    idx.push(a, c, b, b, c, d);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new Float32BufferAttribute(col, 4));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/**
 * Pylon: a swept fairing between the nacelle top and the wing's lower surface. Side profile (leading edge swept back going up,
 * trailing edge raked) in X-Y; every horizontal slice is a symmetric 7%-thick aerofoil section (rounded nose, sharp trailing
 * edge), thicker at the foot where it blends into the nacelle, so it reads as a streamlined strut, not a flat slab.
 */
function pylonGeometry(): BufferGeometry {
  const bez = (p0: [number, number], p1: [number, number], p2: [number, number], p3: [number, number], t: number): [number, number] => {
    const u = 1 - t;
    return [u ** 3 * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t ** 3 * p3[0], u ** 3 * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t ** 3 * p3[1]];
  };
  const Y0 = 0.86, Y1 = 1.84;
  const lePts: [number, number][] = [], tePts: [number, number][] = [];
  for (let i = 0; i <= 48; i++) {
    lePts.push(bez([-1.02, 0.86], [-0.78, 1.2], [-0.6, 1.5], [-0.36, 1.84], i / 48));
    tePts.push(bez([1.9, 0.86], [2.05, 1.0], [2.5, 1.45], [2.2, 1.82], i / 48));
  }
  /** x of a profile curve at height y (the curves rise monotonically in y). */
  const xAt = (pts: [number, number][], y: number) => {
    for (let i = 1; i < pts.length; i++) if (pts[i][1] >= y) { const [x0, y0] = pts[i - 1], [x1, y1] = pts[i]; return x0 + ((x1 - x0) * (y - y0)) / Math.max(1e-6, y1 - y0); }
    return pts[pts.length - 1][0];
  };
  const NY = 18, NX = 28;
  const half = (x: number) => 5 * 0.07 * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1015 * x ** 4);
  const pos: number[] = [], idx: number[] = [];
  for (let j = 0; j <= NY; j++) {
    const k = j / NY, y = Y0 + (Y1 - Y0) * k;
    const x0 = xAt(lePts, y), chord = xAt(tePts, y) - x0;
    const foot = 1 + 0.45 * (1 - k) ** 3; // swells towards the nacelle (a fillet), straight above
    const ring: [number, number][] = [];
    for (let i = 0; i <= NX; i++) ring.push([0.5 - 0.5 * Math.cos((Math.PI * i) / NX), 1]);
    for (let i = NX - 1; i >= 1; i--) ring.push([0.5 - 0.5 * Math.cos((Math.PI * i) / NX), -1]);
    for (const [x, sd] of ring) pos.push(x0 + x * chord, y, sd * half(x) * chord * foot);
  }
  const per = NX * 2;
  for (let j = 0; j < NY; j++) for (let i = 0; i < per; i++) {
    const a = j * per + i, b = j * per + ((i + 1) % per), c = (j + 1) * per + i, d = (j + 1) * per + ((i + 1) % per);
    idx.push(a, b, c, b, d, c);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Studio / hangar / on-the-wing environments: a toggle control, the hash, the bus event. The wing is a lightweight procedural section and pylon; the hangar is a lazy chunk built on first use. */
export function installEnvironment(app: App): EnvironmentApi {
  const { product, stage, rig, bus } = app;
  const defs = product.environments ?? [];
  const wingDef = defs.find((e) => e.id === 'wing');
  const hangarDef = defs.find((e) => e.id === 'hangar');
  // listing a wing or a hangar in product.json is the author's statement that the engine axis is +X with the inlet at -X (the turbofan)
  const hasWing = !!wingDef, hasHangar = !!hangarDef;
  const has = hasWing || hasHangar;
  /** Header order (the phone button steps through it). */
  const order: EnvId[] = ['studio', ...(hasHangar ? ['hangar' as const] : []), ...(hasWing ? ['wing' as const] : [])];

  let current: EnvId = 'studio';
  let vis = 0; // wing
  let target = 0;
  let hVis = 0; // hangar room
  let hTarget = 0;
  let sVis = 0; // hangar transport stand
  const waiting: (() => void)[] = [];

  const poseOf = (name: string): View | undefined => {
    const v = poseBase(name);
    // an upright tablet or a phone: the wing and the pylon must read beside the engine, so the wide shot stands further out
    if (v && name === 'wingWide' && window.innerWidth / window.innerHeight < 1.15) return { ...v, position: v.position.map((p, i) => v.target[i] + (p - v.target[i]) * 1.5) as View['position'] };
    return v;
  };
  const poseBase = (name: string): View | undefined => {
    const own = wingDef?.poses?.[name] ?? hangarDef?.poses?.[name];
    if (own) return own;
    if (name === 'wingWide') return wingWide;
    if (name === 'hangarWide') return hangarWide;
    // a tablet held upright is narrow: the hangar shot moves in so the engine fills the width (the figure stays beside it)
    if (name === 'hangarWidePortrait') {
      const w = hangarDef?.poses?.hangarWide ?? hangarWide;
      return { target: w.target, position: w.position.map((p, i) => w.target[i] + (p - w.target[i]) * 0.46) as View['position'] };
    }
    return undefined;
  };
  const api: EnvironmentApi = {
    get has() { return has; },
    get hasWing() { return hasWing; },
    get hasHangar() { return hasHangar; },
    get hangarReady() { return !!hangar; },
    preload: () => preload(),
    get current() { return current; },
    get wingVisibility() { return vis; },
    get hangarVisibility() { return hVis; },
    get standVisibility() { return sVis; },
    set: (id, opts) => setEnv(id, opts),
    toggle: () => { void setEnv(current === 'wing' ? 'studio' : 'wing'); },
    toggleHangar: () => { void setEnv(current === 'hangar' ? 'studio' : 'hangar'); },
    pose: poseOf,
  };
  if (!has) return api;

  // everything is scaled to the model: R = outer radius of the assembled engine, centred on its box
  const box0 = rig.bounds();
  const R = Math.max(box0.max.y, box0.max.z, 0.5);
  const center = box0.getCenter(new Vector3());

  let group: Group | undefined;
  let wingMat: MeshStandardMaterial | undefined, pylonMat: MeshStandardMaterial | undefined;
  // the world height of the wing's lower surface at the pylon: a camera above it looks down onto the wing
  const wingLow = 1.72 * R, wingSpan = 1.4 * R;
  if (hasWing) {
    wingMat = new MeshStandardMaterial({ color: 0x9aa1ab, metalness: 0.25, roughness: 0.56, vertexColors: true, transparent: true, side: DoubleSide });
    pylonMat = new MeshStandardMaterial({ color: 0x80878f, metalness: 0.55, roughness: 0.46, transparent: true, side: DoubleSide });
    const wing = new Mesh(wingGeometry(), wingMat);
    const pylon = new Mesh(pylonGeometry(), pylonMat);
    group = new Group();
    group.add(wing, pylon);
    group.scale.setScalar(R);
    group.position.set(center.x, 0, center.z);
    group.visible = false;
    group.name = 'environment-wing';
    wingMat.opacity = pylonMat.opacity = 0;
    stage.scene.add(group);

    // compile the wing's shaders once, against the real scene's lights, while the group stays hidden (compile walks every material, shown or not),
    // so neither the first fade nor the frames before it wait for a program
    void stage.renderer.compileAsync(group, stage.camera, stage.scene).catch(() => undefined);
  }

  // ---- the hangar: fetched, built and compiled in the background after the first frame (or at the first choice), then kept ------
  // The fill light is part of the scene from the start (intensity 0 until the hangar is up): adding a light later changes the light count and
  // every lit material of the engine would recompile at that frame.
  const fill = new HemisphereLight(0x9fb2cc, 0x20252c, 0);
  fill.name = 'environment-hangar-fill';
  if (hasHangar) stage.scene.add(fill);
  let hangar: Hangar | undefined;
  let hangarLoad: Promise<void> | undefined;
  /** A visitor is waiting for the hangar: the remaining steps run back to back instead of waiting for idle time. */
  let urgent = false;
  /** A finger or button is down on the page (orbit, pan, pinch): the background work waits for the gesture to end. */
  let pressed = 0;
  window.addEventListener('pointerdown', () => { pressed++; }, { capture: true, passive: true });
  const released = () => { pressed = Math.max(0, pressed - 1); };
  window.addEventListener('pointerup', released, { capture: true, passive: true });
  window.addEventListener('pointercancel', released, { capture: true, passive: true });
  /** One small step per idle slot, so the main thread never holds a frame for long; with a visitor waiting there is no pause. */
  const breathe = (): Promise<void> => new Promise((res) => {
    const go = () => {
      if (urgent) { res(); return; }
      if (pressed > 0 || document.hidden) { window.setTimeout(go, 250); return; }
      const ric = (window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
      if (ric) ric(() => res(), { timeout: 500 }); else window.setTimeout(res, 80);
    };
    go();
  });
  const texturesOf = (g: Group): Texture[] => {
    const out = new Set<Texture>();
    g.traverse((ob) => {
      const mats = (ob as Mesh).material;
      for (const m of Array.isArray(mats) ? mats : mats ? [mats] : []) for (const v of Object.values(m as unknown as Record<string, unknown>)) if (v && (v as Texture).isTexture && v !== stage.scene.environment) out.add(v as Texture);
    });
    return [...out];
  };
  const buildHangarNow = (): Promise<void> => (async () => {
    const m = await import('./hangar');
    performance.mark('hangar:fetched');
    const sz = box0.getSize(new Vector3());
    const mounts = hangarDef?.stand?.mounts ?? [
      { x: center.x - 0.12 * sz.x, radius: 0.97 * R }, { x: center.x + 0.2 * sz.x, radius: 0.85 * R },
    ];
    const base = `${import.meta.env.BASE_URL.replace(/\/?$/, '/')}env/`;
    const [figure, props] = await Promise.all([m.loadFigure(`${base}hangar-figure.glb`), m.loadProps(`${base}hangar-props.glb`)]);
    performance.mark('hangar:data');
    await breathe();
    const h = m.buildHangar({
      box: box0, standH: 0.4 * R, mounts, metresPerUnit: hangarDef?.metresPerUnit ?? 1.5 / R,
      coarse: isMobile() || window.matchMedia('(pointer: coarse)').matches,
      anisotropy: Math.min(8, stage.renderer.capabilities.getMaxAnisotropy()),
      envMap: stage.scene.environment, figure, props, fill,
    });
    performance.mark('hangar:built');
    // in the scene but hidden: its programs are compiled against the real lights without a single frame drawing it
    h.group.visible = false;
    stage.scene.add(h.group);
    await breathe();
    performance.mark('hangar:compile');
    // textures first (one per idle slot), then the programs part by part: a driver that compiles everything in one burst holds frames for
    // hundreds of milliseconds; one part per slot keeps each hold to a program or two
    for (const tex of texturesOf(h.group)) { await breathe(); try { stage.renderer.initTexture(tex); } catch { /* uploaded at first use instead */ } }
    for (const part of [...h.group.children]) {
      await breathe();
      await stage.renderer.compileAsync(part, stage.camera, stage.scene).catch(() => undefined);
    }
    performance.mark('hangar:compiled');
    hangar = h;
  })();
  const ensureHangar = (): Promise<void> => (hangarLoad ??= buildHangarNow().catch((err) => { hangarLoad = undefined; throw err; }));
  /** Metered connections and visitors who asked to save data get the hangar on demand only. */
  const meteredLink = (): boolean => {
    const c = (navigator as unknown as { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
    return !!c && (c.saveData === true || c.effectiveType === 'slow-2g' || c.effectiveType === '2g');
  };
  /** An embed without the environment tool (and not opened in a hangar) never offers the switch: nothing to warm up. */
  const embedWithoutSwitch = (): boolean => document.documentElement.dataset.embed === '1' && !!document.getElementById('btn-env')?.hasAttribute('data-embed-off') && current !== 'hangar';
  const preload = (): Promise<void> => {
    if (!hasHangar || hangar) return Promise.resolve();
    if (!hangarLoad && (meteredLink() || embedWithoutSwitch())) return Promise.resolve();
    return ensureHangar().catch(() => undefined);
  };

  const resolveWaiting = () => { while (waiting.length) waiting.pop()!(); };
  const step = (dt: number) => {
    const k = reducedMotion() ? 1 : 1 - Math.exp(-dt * FADE_RATE);
    let goal = target;
    if (rig.viewMode === 'casingoff') goal = 0; // the nacelle the pylon stands on is gone
    goal *= 1 - MathUtils.smoothstep(rig.explodeT, 0.02, 0.18); // taken apart: the wing makes room
    vis += (goal - vis) * k;
    if (Math.abs(goal - vis) < 0.004) vis = goal;
    if (group && wingMat && pylonMat) {
      const above = MathUtils.smoothstep(stage.camera.position.y, wingLow - 0.25 * R, wingLow + wingSpan);
      const seen = vis * (1 - (1 - ABOVE_OPACITY) * above);
      wingMat.opacity = pylonMat.opacity = seen;
      group.visible = seen > 0.004;
      group.position.y = (1 - vis) * 0.22 * R; // settles down into place while it fades in
    }

    // hangar: the room stays in every view mode and when exploded; the transport stand (which cradles the assembled casing) gives way like the wing
    const hGoal = hangar ? hTarget : 0;
    const sGoal = hGoal * (rig.viewMode === 'casingoff' ? 0 : rig.viewMode === 'xray' ? 0.3 : 1) * (1 - MathUtils.smoothstep(rig.explodeT, 0.02, 0.18));
    const before = hVis;
    const kh = reducedMotion() ? 1 : Math.min(0.3, 1 - Math.exp(-dt * HANGAR_FADE_RATE));
    hVis += (hGoal - hVis) * kh;
    if (Math.abs(hGoal - hVis) < 0.004) hVis = hGoal;
    sVis += (sGoal - sVis) * kh;
    if (Math.abs(sGoal - sVis) < 0.004) sVis = sGoal;
    // one lighting for the engine and the room: a little less light on the metal while the hangar is up (the inlet wall blows out otherwise)
    stage.renderer.toneMappingExposure = 1 - 0.08 * hVis;
    stage.scene.environmentIntensity = 1 - 0.15 * hVis;
    if (hangar) {
      hangar.group.visible = hVis > 0.004 || hGoal > 0;
      hangar.showFigure(window.innerWidth / window.innerHeight >= 1.15); // upright tablet or phone: the figure would stand half out of the frame
      hangar.setOpacity(hVis, sVis);
      if (hVis !== before) { stage.setGround(hangar.floorY, hVis); stage.updateShadow(rig.bounds()); }
      // the floor is a floor: an orbiting camera slides along it instead of passing through
      if (hVis > 0.5 && stage.camera.position.y < hangar.floorY + 0.9) stage.camera.position.y = hangar.floorY + 0.9;
    }
    // the hangar's contact shadow is a wide, very soft one (the tight occlusion is painted under the stand and fades with it); it also fades as the engine comes apart
    stage.setGroundStrength((1 - vis) * (1 - 0.65 * hVis) * (1 - 0.5 * hVis * MathUtils.smoothstep(rig.explodeT, 0, 0.5)));
    if (vis === goal && hVis === hGoal && sVis === sGoal) resolveWaiting(); // settled (the explode / cowls-off rules may hold a part at 0: the switch is still done)
  };
  bus.on('frame', ({ dt }) => step(dt));

  // ---- the control: a labelled segmented control in the header (desktop, tablet); the dock button is the phone entry ----------
  const btn = app.dock.add({
    id: 'env', key: 'W', order: 35,
    icon: '<path d="M2.5 6.2c5.6-2.2 13.4-2.2 19 0-5.2 1.9-13.8 1.9-19 0z"/><path d="M11 8.6V12M14.5 8.4V12"/><rect x="5.5" y="12" width="13" height="6.4" rx="3.2"/>',
    label: { en: te('envStudio', 'en'), tr: te('envStudio', 'tr') },
    onClick: () => { void setEnv(order[(order.indexOf(current) + 1) % order.length]); },
  });
  btn.setAttribute('aria-pressed', 'false');
  const SHORT: Record<EnvId, EnvKey> = { studio: 'envStudio', hangar: 'envHangar', wing: 'envWingShort' };
  const TO: Record<EnvId, EnvKey> = { studio: 'envToStudio', hangar: 'envToHangar', wing: 'envToWing' };
  const FULL: Record<EnvId, EnvKey> = { studio: 'envStudio', hangar: 'envHangar', wing: 'envWing' };
  const labelOf = (id: EnvId) => { if (isMobile()) return te(SHORT[id], app.lang); const d = defs.find((e) => e.id === id); return d ? t(d.label, app.lang) : te(FULL[id], app.lang); };
  const seg = document.createElement('div');
  seg.id = 'env-seg'; seg.className = 'seg'; seg.setAttribute('role', 'group');
  const segBtns = order.map((id) => {
    const b = document.createElement('button');
    b.type = 'button'; b.dataset.env = id;
    b.addEventListener('click', () => { if (id !== current) void setEnv(id); });
    seg.append(b);
    return b;
  });
  seg.dataset.count = String(order.length);
  document.querySelector('.top-actions')?.prepend(seg);
  const refreshButton = () => {
    seg.setAttribute('aria-label', te('envLabel', app.lang));
    for (const b of segBtns) {
      const id = b.dataset.env as EnvId;
      b.textContent = te(SHORT[id], app.lang);
      b.setAttribute('aria-pressed', String(current === id));
      b.title = te(TO[id], app.lang) + (id === 'hangar' ? ' (H)' : id === 'wing' ? ' (W)' : '');
    }
    const next = order[(order.indexOf(current) + 1) % order.length];
    btn.querySelector('.lbl')!.textContent = labelOf(current);
    btn.setAttribute('aria-pressed', String(current !== 'studio'));
    btn.title = `${te(TO[next], app.lang)} (W)`;
    btn.setAttribute('aria-label', `${te('envLabel', app.lang)}: ${labelOf(current)}`);
  };

  // An engine on a transport stand is not running: entering the hangar switches the airflow off and stills the rotor; leaving restores
  // what the visitor had. The address (airflow=0|1 in the hash or the embed) wins over this.
  let parked: { airflow: boolean; playing: boolean } | undefined;
  const park = () => {
    if (parked) return;
    parked = { airflow: document.body.dataset.mode === 'intro' ? app.airflow.defaultOn : app.airflow.on, playing: rig.playing || document.body.dataset.mode === 'intro' };
    if (app.airflow.on) void app.airflow.set(false);
    rig.playing = false;
    app.text.updateButtons();
  };
  const unpark = () => {
    if (!parked) return;
    const p = parked; parked = undefined;
    if (app.airflow.on !== p.airflow) void app.airflow.set(p.airflow);
    rig.playing = p.playing;
    app.text.updateButtons();
  };
  const holdsParked = () => current === 'hangar' && !!parked && !readHash().has('airflow');
  {
    const od = app.airflow.openDefault, as = app.url.applyStart;
    app.airflow.openDefault = () => { if (holdsParked()) return; od(); };
    app.url.applyStart = (instant) => { as(instant); if (holdsParked()) { rig.playing = false; app.text.updateButtons(); } };
  }

  const hasHome = () => stage.homeActive && !stage.focused;
  async function setEnv(id: EnvId, opts: EnvOptions = {}): Promise<void> {
    if (!order.includes(id)) return;
    const instant = !!opts.instant || reducedMotion();
    const changed = id !== current;
    const was = current;
    current = id;
    refreshButton();
    if (id === 'hangar' && !hangar) {
      // not preloaded (metered link, or chosen before the background load finished): join the load in flight, never start a second one, and
      // have it finish without idle pauses; nothing moves before it is done (a hitch while the camera flies would show)
      urgent = true;
      seg.setAttribute('aria-busy', 'true'); btn.setAttribute('aria-busy', 'true');
      try { await ensureHangar(); } catch (err) {
        console.warn('hangar environment not available', err);
        if (current === id) { current = was; refreshButton(); }
        return;
      } finally { seg.removeAttribute('aria-busy'); btn.removeAttribute('aria-busy'); }
      if (current !== id) return; // chosen otherwise while it was loading
    }
    if (id === 'hangar' && was !== 'hangar' && !opts.keepMotion) park();
    else if (was === 'hangar' && id !== 'hangar') unpark();
    target = id === 'wing' ? 1 : 0;
    hTarget = id === 'hangar' ? 1 : 0;
    // Reset and the home framing follow the environment; the camera flies there unless the caller (story mode) flies itself
    const pose = id === 'wing' ? poseOf('wingWide') ?? null : id === 'hangar' ? poseOf(window.innerWidth / window.innerHeight < 1.15 && !isMobile() ? 'hangarWidePortrait' : 'hangarWide') ?? null : null;
    const flies = opts.camera !== false && hasHome() && changed;
    stage.homeWiden = id === 'wing' && window.innerWidth / window.innerHeight < 1.15 ? 1.6 : 1;
    stage.setHomePose(pose);
    const flight = flies ? stage.resetView(instant) : Promise.resolve();
    if (changed) bus.emit('env', id);
    if (instant) {
      vis = rig.viewMode === 'casingoff' ? 0 : target;
      hVis = hTarget; sVis = hTarget;
      step(0);
    }
    app.url.writeHash();
    await Promise.all([flight, new Promise<void>((res) => { if (instant) res(); else waiting.push(res); })]);
  }

  window.addEventListener('keydown', (e) => {
    const key = e.key.toLowerCase();
    if (e.ctrlKey || e.metaKey || e.altKey || (key !== 'w' && key !== 'h')) return;
    if ((e.target as HTMLElement).closest('input, textarea') || document.body.dataset.mode === 'intro') return;
    if ($('about').hidden === false) return;
    e.preventDefault();
    if (key === 'w' && hasWing) api.toggle();
    else if (key === 'h' && hasHangar) api.toggleHangar();
  });
  bus.on('lang', refreshButton);
  refreshButton();

  // ---- URL: #env=hangar | #env=wing (the studio is the default and leaves no trace) ---------------------------------------
  const writeOrig = app.url.writeHash;
  let hashTimer = 0;
  app.url.writeHash = () => {
    writeOrig();
    clearTimeout(hashTimer);
    hashTimer = window.setTimeout(() => {
      const p = new URLSearchParams(location.hash.replace(/^#/, ''));
      if (current !== 'studio' && document.body.dataset.mode !== 'intro') p.set('env', current); else p.delete('env');
      const h = p.toString();
      history.replaceState(null, '', `${location.pathname}${location.search}${h ? `#${h}` : ''}`);
    }, 170);
  };
  const applyOrig = app.url.applyHash;
  app.url.applyHash = (instant) => {
    const asked = readHash().get('env');
    const want: EnvId = (order as string[]).includes(asked ?? '') ? (asked as EnvId) : 'studio';
    if (want !== current) void setEnv(want, { instant, keepMotion: readHash().has('airflow') });
    return applyOrig(instant);
  };

  // the debug handle is created after this module: attach to it as soon as it exists
  const attach = bus.on('frame', () => {
    const dbg = (window as unknown as { __showcase?: Record<string, unknown> }).__showcase;
    if (dbg) { dbg.environment = api; attach(); }
  });
  return api;
}
