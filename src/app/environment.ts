import { Group, HemisphereLight, MathUtils, Mesh, Texture, Vector3 } from 'three';
import type { Hangar } from './hangar';
import type { Factory } from './factory';
import { te, type EnvKey } from '../i18n';
import { tn } from '../i18n2';
import { lightRoom } from '../studioEnv';
import { isMobile } from '../ui';
import { reducedMotion } from '../motion';
import { t, type View } from '../types';
import type { App } from './context';
import { $, readHash } from './dom';
import { baseSearch, idle, mirrorUrl } from './peer';
import type { RoomPaint } from './room-paint/client';

export type EnvId = 'studio' | 'hangar' | 'factory';
/** The one non-studio room a product lists: the turbofan's hangar, the pump set's factory. */
export type RoomId = 'hangar' | 'factory';
type Room = Hangar | Factory;

export interface EnvOptions {
  /** Skip the fade and the camera flight. */
  instant?: boolean;
  /** The caller (the address) named the airflow state: the hangar does not park the engine (airflow off, rotor still). */
  keepMotion?: boolean;
  /** Fly the camera to the environment's home pose (default true; the story mode passes false and flies itself). */
  camera?: boolean;
}

export interface EnvironmentApi {
  /** The product offers an environment besides the studio (its product.json lists a hangar; the engine axis must be +X, inlet at -X). */
  readonly has: boolean;
  /** product.json lists the hangar (its code and textures are fetched in the background once the first frame is up, or at the first choice when the connection is metered). */
  readonly hasHangar: boolean;
  /** The hangar is fetched, built and its shaders compiled: choosing it switches without waiting. */
  readonly hangarReady: boolean;
  /** product.json lists a factory (the pump set's plant room; same lazy chunk and idle preload rules as the hangar). */
  readonly hasFactory: boolean;
  readonly factoryReady: boolean;
  /** The room this product offers besides the studio (hangar or factory), if any. */
  readonly room: RoomId | undefined;
  /** The room is fetched, built and compiled. */
  readonly roomReady: boolean;
  /** 0-1: how much of the room is drawn right now (hangarVisibility is the same number). */
  readonly roomVisibility: number;
  /** Starts the background load of the hangar (idempotent; skipped on a metered connection, in an embed without the environment tool, and for a product without a hangar). Resolves when it is ready. Main calls it once the first frame has faded in. */
  preload(): Promise<void>;
  /** 0-1: how much of the hangar room is drawn right now (the transport stand fades on its own rules: explode, view modes). */
  readonly hangarVisibility: number;
  /** 0-1: how much of the hangar's transport stand is drawn (it gives way to explode, casing off and, partly, x-ray). */
  readonly standVisibility: number;
  /** The environment the viewer shows now (the target while a fade runs). */
  readonly current: EnvId;
  /** This product lists the environment (the studio always; the hangar or factory only when product.json does). */
  offers(id: EnvId): boolean;
  /** Switches the environment. Resolves when the fade (and the camera flight, if any) has finished. No-op for an environment the product does not list. */
  set(id: EnvId, opts?: EnvOptions): Promise<void>;
  /** Studio <-> hangar (the H key). */
  toggleHangar(): void;
  /** Studio <-> the product's room (H for the hangar, F for the factory). */
  toggleRoom(): void;
  /** A named camera pose of an environment (`hangarWide`), from product.json or the built-in default. */
  pose(name: string): View | undefined;
}

/** Wide 3/4 shot in the hangar: low and ahead of the inlet, so the floor, the stand, the scale figure and the door read behind the engine. */
export const hangarWide: View = { position: [-17.5, 1.4, 19.5], target: [0.8, -0.1, 0] };

/** Per room: how far the exposure and the image-based light give way (negative: they rise), and how strongly the contact shadow stays (the factory's pump stands on a plinth: its shadow is the main grounding). */
const LOOK: Record<RoomId, { exposure: number; env: number; ground: number; explodedGround: number }> = {
  hangar: { exposure: 0, env: 0.06, ground: 0.86, explodedGround: 0.5 },
  factory: { exposure: -0.08, env: -0.32, ground: 0.12, explodedGround: 0.25 },
};
/** Upright screens (the fitted home view): how much further out the factory's camera stands, so the discharge riser is not cut by the top edge. */
const FACTORY_WIDEN = 1.0;
/** The wide shot of the factory when product.json authors none (metres: the pump set's own framing, a little further back and lower). */
export const factoryWide: View = { position: [1.36, 0.78, 2.3], target: [0.0, 0.5, -0.1] };

/** The hangar room eases in faster (95% at 0.25 s, 97% at 0.29 s at 60 fps; a long frame moves it by no more than 30%): once it is ready the switch must feel immediate. */
const HANGAR_FADE_RATE = 12;
/** Wing opacity seen from above its plane: it never hides the engine from a camera that looks down on it. */
const ABOVE_OPACITY = 0.1;

/** Studio / room environments: a toggle control, the hash, the bus event. The room (the turbofan's hangar, the pump set's factory) is a lazy chunk, preloaded in the background. */
export function installEnvironment(app: App): EnvironmentApi {
  const { product, stage, rig, bus } = app;
  const defs = product.environments ?? [];
  const hangarDef = defs.find((e) => e.id === 'hangar');
  const factoryDef = defs.find((e) => e.id === 'factory' && !!e.factory);
  // listing a hangar in product.json is the author's statement that the engine axis is +X with the inlet at -X (the turbofan);
  // listing a factory (with its `factory` ports) that the model stands in metres with the pump's shaft along x (the pump set)
  const hasHangar = !!hangarDef;
  const hasFactory = !hasHangar && !!factoryDef;
  const roomId: RoomId | undefined = hasHangar ? 'hangar' : hasFactory ? 'factory' : undefined;
  const roomDef = hasHangar ? hangarDef : factoryDef;
  const has = !!roomId;
  const look = LOOK[roomId ?? 'hangar'];
  /** Header order (the phone button steps through it). */
  const order: EnvId[] = ['studio', ...(roomId ? [roomId] : [])];

  let current: EnvId = 'studio';
  let hVis = 0; // hangar room
  let hTarget = 0;
  let sVis = 0; // hangar wing, mannequin and contact shadows (they give way to explode and the view modes)
  const waiting: (() => void)[] = [];

  // an upright screen (tablet, phone): the wide shot stands about 10 % further out, so the wing does not jam against the top edge
  const poseOf = (name: string): View | undefined => {
    const v = poseBase(name);
    if (v && window.innerWidth / window.innerHeight < 1.15) return { ...v, position: v.position.map((p, i) => v.target[i] + (p - v.target[i]) * 1.1) as View['position'] };
    return v;
  };
  const poseBase = (name: string): View | undefined => {
    const own = roomDef?.poses?.[name];
    if (own) return own;
    if (name === 'hangarWide') return hangarWide;
    if (name === 'factoryWide') return factoryWide;
    if (name === 'factoryWidePortrait') return roomDef?.poses?.factoryWide ?? factoryWide;
    // a tablet held upright is narrow: the hangar shot moves in so the engine fills the width (the figure stays beside it)
    if (name === 'hangarWidePortrait') {
      const w = hangarDef?.poses?.hangarWide ?? hangarWide;
      return { target: w.target, position: w.position.map((p, i) => w.target[i] + (p - w.target[i]) * 0.46) as View['position'] };
    }
    return undefined;
  };
  const api: EnvironmentApi = {
    get has() { return has; },
    get hasHangar() { return hasHangar; },
    get hangarReady() { return hasHangar && !!hangar; },
    get hasFactory() { return hasFactory; },
    get factoryReady() { return hasFactory && !!hangar; },
    get room() { return roomId; },
    get roomReady() { return !!hangar; },
    get roomVisibility() { return hVis; },
    preload: () => preload(),
    get current() { return current; },
    offers: (id) => id === 'studio' || id === roomId,
    get hangarVisibility() { return hVis; },
    get standVisibility() { return sVis; },
    set: (id, opts) => setEnv(id, opts),
    toggleHangar: () => { if (hasHangar) void setEnv(current === 'hangar' ? 'studio' : 'hangar'); },
    toggleRoom: () => { if (roomId) void setEnv(current === roomId ? 'studio' : roomId); },
    pose: poseOf,
  };
  if (!has) { api.preload = () => Promise.resolve(); return api; } // a product without environments: nothing to preload

  // everything is scaled to the model: R = outer radius of the assembled engine, centred on its box
  const box0 = rig.bounds();
  const R = Math.max(box0.max.y, box0.max.z, 0.5);
  const center = box0.getCenter(new Vector3());

  // ---- the hangar: fetched, built and compiled in the background after the first frame (or at the first choice), then kept ------
  // The fill light is part of the scene from the start (intensity 0 until the hangar is up): adding a light later changes the light count and
  // every lit material of the engine would recompile at that frame.
  const fill = new HemisphereLight(0x9fb2cc, 0x20252c, 0);
  fill.name = 'environment-hangar-fill';
  if (roomId) stage.scene.add(fill);
  let hangar: Room | undefined;
  let hangarLoad: Promise<void> | undefined;
  /** A visitor is waiting for the hangar: the remaining steps run back to back instead of waiting for idle time. */
  let urgent = false;
  /** A finger or button is down on the page (orbit, pan, pinch): the background work waits for the gesture to end. */
  let pressed = 0;
  window.addEventListener('pointerdown', () => { pressed++; }, { capture: true, passive: true });
  const released = () => { pressed = Math.max(0, pressed - 1); };
  window.addEventListener('pointerup', released, { capture: true, passive: true });
  window.addEventListener('pointercancel', released, { capture: true, passive: true });
  /** The texts are fading to the other language (here, or on the page this hidden copy waits behind): a long build step would make them jump. */
  const langFading = (): boolean => {
    const on = (d: Document) => d.body.classList.contains('lang-swap');
    try { return on(document) || on(window.parent.document); } catch { return false; } // an embed on another site cannot read its host
  };
  /** One small step per idle slot, so the main thread never holds a frame for long; with a visitor waiting there is no pause. */
  const breathe = (): Promise<void> => new Promise((res) => {
    const go = () => {
      if (urgent) { res(); return; }
      if (pressed > 0 || document.hidden || langFading()) { window.setTimeout(go, 250); return; }
      const ric = (window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
      // a frame first, then its idle time: two steps never land in the same frame
      requestAnimationFrame(() => { if (ric) ric(() => res(), { timeout: 500 }); else window.setTimeout(res, 24); });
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
  /** The painter of the room's big textures (a Web Worker, off the main thread): its small module is fetched together with the room's code, and its worker starts while that code loads. */
  const startPaint = async (): Promise<RoomPaint> => {
    void import(hasFactory ? './factory' : './hangar').catch(() => undefined);
    return new (await import('./room-paint/client')).RoomPaint();
  };
  const buildFactoryNow = async (): Promise<void> => {
    const paint = await startPaint();
    try { await buildFactoryWith(paint); } finally { paint.dispose(); }
  };
  const buildFactoryWith = async (paint: RoomPaint): Promise<void> => {
    const m = await import('./factory');
    performance.mark('hangar:fetched');
    const base = `${import.meta.env.BASE_URL.replace(/\/?$/, '/')}env/`;
    const [figure, props, standby] = await Promise.all([m.loadFigure(`${base}factory-worker.glb`), m.loadProps(`${base}hangar-props.glb`), m.loadStandby(`${base.slice(0, -4)}products/${product.id}/model-lite.glb`)]);
    performance.mark('hangar:data');
    await breathe();
    const h = await m.buildFactory({
      box: box0, def: factoryDef!.factory!, coarse: isMobile() || window.matchMedia('(pointer: coarse)').matches,
      anisotropy: Math.min(8, stage.renderer.capabilities.getMaxAnisotropy()), envMap: roomEnv(), figure, props, standby, fill,
      choices: { ...(app.config?.choices ?? {}) }, paint,
    }, breathe);
    paint.dispose(); // the textures are here: the worker is not needed any more
    performance.mark('hangar:built');
    h.group.visible = false;
    stage.scene.add(h.group);
    await warm(h);
    hangar = h;
  };
  /** Textures first (one per idle slot), then the programs part by part: a driver that compiles everything in one burst holds frames for hundreds of milliseconds. */
  const warm = async (h: Room): Promise<void> => {
    await breathe();
    performance.mark('hangar:compile');
    for (const tex of texturesOf(h.group)) { await breathe(); try { stage.renderer.initTexture(tex); } catch { /* uploaded at first use instead */ } }
    for (const part of [...h.group.children]) {
      await breathe();
      await stage.renderer.compileAsync(part, stage.camera, stage.scene).catch(() => undefined);
    }
    performance.mark('hangar:compiled');
  };
  const buildHangarNow = (): Promise<void> => (async () => {
    await breathe();
    if (hasFactory) return buildFactoryNow();
    const paint = await startPaint();
    try { await buildHangarWith(paint); } finally { paint.dispose(); }
  })();
  const buildHangarWith = async (paint: RoomPaint): Promise<void> => {
    const m = await import('./hangar');
    performance.mark('hangar:fetched');
    const sz = box0.getSize(new Vector3());
    const mounts = hangarDef?.stand?.mounts ?? [
      { x: center.x - 0.12 * sz.x, radius: 0.97 * R }, { x: center.x + 0.2 * sz.x, radius: 0.85 * R },
    ];
    const base = `${import.meta.env.BASE_URL.replace(/\/?$/, '/')}env/`;
    const [figure, props] = await Promise.all([m.loadFigure(`${base}factory-worker.glb`), m.loadProps(`${base}hangar-props.glb`)]);
    performance.mark('hangar:data');
    await breathe();
    const h = await m.buildHangar({
      box: box0, standH: 0.65 / (hangarDef?.metresPerUnit ?? 1.5 / R), mounts, metresPerUnit: hangarDef?.metresPerUnit ?? 1.5 / R,
      coarse: isMobile() || window.matchMedia('(pointer: coarse)').matches,
      anisotropy: Math.min(8, stage.renderer.capabilities.getMaxAnisotropy()),
      envMap: roomEnv(), figure, props, fill, paint,
    }, breathe);
    paint.dispose(); // the textures are here: the worker is not needed any more
    performance.mark('hangar:built');
    // in the scene but hidden: its programs are compiled against the real lights without a single frame drawing it
    h.group.visible = false;
    stage.scene.add(h.group);
    await warm(h);
    hangar = h;
  };
  const ensureHangar = (): Promise<void> => (hangarLoad ??= buildHangarNow().catch((err) => { hangarLoad = undefined; throw err; }));
  /** Metered connections and visitors who asked to save data get the hangar on demand only. */
  const meteredLink = (): boolean => {
    const c = (navigator as unknown as { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
    return !!c && (c.saveData === true || c.effectiveType === 'slow-2g' || c.effectiveType === '2g');
  };
  /** An embed without the environment tool (and not opened in a hangar) never offers the switch: nothing to warm up. */
  const embedWithoutSwitch = (): boolean => document.documentElement.dataset.embed === '1' && !!document.getElementById('btn-env')?.hasAttribute('data-embed-off') && current === 'studio';
  const preload = (): Promise<void> => {
    if (!roomId || hangar) return Promise.resolve();
    if (!hangarLoad && (meteredLink() || embedWithoutSwitch())) return Promise.resolve();
    return ensureHangar().catch(() => undefined);
  };

  // ---- the pump's water flow in the factory: the streamlines run along the real pipes (the ghost stubs are the studio's pipes) ----------
  let realPipes = false;
  let flowK = 0;
  const syncFlow = (f: Factory, goal: number, k: number) => {
    const layer = app.airflow.layer;
    if (!layer?.setStubs) return;
    const want = goal > 0;
    if (realPipes !== want) {
      realPipes = want;
      layer.setStubs(want ? { ghost: false, suction: f.flowPaths.suction, discharge: f.flowPaths.discharge } : null);
    }
    // the pipes give way to the water while it shows (and while the room is up); explode hides the water and brings the pipes back to their own rules
    const flowGoal = want && app.airflow.on ? 1 - MathUtils.smoothstep(rig.explodeT, 0.02, 0.2) : 0;
    flowK += (flowGoal - flowK) * k;
    if (Math.abs(flowGoal - flowK) < 0.004) flowK = flowGoal;
    f.setFlow(flowK);
  };

  const resolveWaiting = () => { while (waiting.length) waiting.pop()!(); };
  /** What the metal mirrors in the room: its own lamps instead of the studio's soft boxes (src/studioEnv.ts). */
  let roomTarget: ReturnType<typeof lightRoom> | null = null;
  let roomLight: Texture | null = null;
  const roomEnv = (): Texture => { roomTarget ??= lightRoom(stage.renderer, roomId ?? 'hangar'); return (roomLight = roomTarget.texture); };
  // a lost graphics context takes the picture inside the light map with it: draw it again into the same target, every material keeps its texture
  stage.renderer.domElement.addEventListener('webglcontextrestored', () => { if (roomTarget) roomTarget = lightRoom(stage.renderer, roomId ?? 'hangar', roomTarget); });
  const studioLight = stage.scene.environment;
  const step = (dt: number) => {
    // the room stays in every view mode and when exploded; what hangs on the product (the hangar's wing and pylon, the factory's pipework), the figure and the contact shadows give way
    const hGoal = hangar ? hTarget : 0;
    const sGoal = hGoal * (rig.viewMode === 'casingoff' ? 0 : rig.viewMode === 'xray' ? 0.3 : 1) * (1 - MathUtils.smoothstep(rig.explodeT, 0.02, 0.18)) * (1 - MathUtils.smoothstep(app.section?.value ?? 0, 0.02, 0.12));
    const before = hVis;
    const kh = reducedMotion() ? 1 : Math.min(0.3, 1 - Math.exp(-dt * HANGAR_FADE_RATE));
    hVis += (hGoal - hVis) * kh;
    if (Math.abs(hGoal - hVis) < 0.004) hVis = hGoal;
    sVis += (sGoal - sVis) * kh;
    // a camera above the wing's plane sees it as a ghost: it never hides the engine from an orbit that goes over the top
    const above = MathUtils.smoothstep(stage.camera.position.y - center.y, 1.2 * R, 1.75 * R);
    if (Math.abs(sGoal - sVis) < 0.004) sVis = sGoal;
    // one lighting for the product and the room: a little less light on the metal while the room is up (the hangar's inlet wall blows out otherwise; the factory stays calm and dark)
    if (roomLight) stage.scene.environment = hVis > 0.5 ? roomLight : studioLight; // both maps have one size: no material recompiles
    stage.renderer.toneMappingExposure = 1 - look.exposure * hVis;
    stage.scene.environmentIntensity = 1 - look.env * hVis;
    if (hangar && hasFactory) syncFlow(hangar as Factory, hGoal, kh);
    if (hangar) {
      hangar.group.visible = hVis > 0.004 || hGoal > 0;
      hangar.showFigure(window.innerWidth / window.innerHeight >= 1.15); // upright tablet or phone: the figure would stand half out of the frame
      hangar.setOpacity(hVis, sVis, 1 - (1 - ABOVE_OPACITY) * above);
      if (hVis !== before) { stage.setGround(hangar.floorY, hVis); stage.updateShadow(rig.bounds()); }
      // the floor is a floor: an orbiting camera slides along it instead of passing through
      if (hVis > 0.5) {
        const f = hangar as Partial<Factory> & Room;
        const cam = stage.camera.position;
        if (f.roomFloorY !== undefined && f.bounds) { // the factory is a closed room: the camera stays inside its walls
          const b = f.bounds;
          cam.set(MathUtils.clamp(cam.x, b.x0 + 0.5, b.x1 - 0.5), MathUtils.clamp(cam.y, f.roomFloorY + 0.25, b.ceil - 0.4), MathUtils.clamp(cam.z, b.z0 + 0.45, b.z1 - 0.5));
        } else if (cam.y < hangar.floorY + 0.9) cam.y = hangar.floorY + 0.9;
      }
    }
    // the hangar's contact shadow is a wide, very soft one (the tight occlusion is painted under the engine and fades with the wing); it also fades as the engine comes apart
    stage.setGroundStrength((1 - look.ground * hVis) * (1 - look.explodedGround * hVis * MathUtils.smoothstep(rig.explodeT, 0, 0.5)));
    if (hVis === hGoal && sVis === sGoal) resolveWaiting(); // settled (the explode / cowls-off rules may hold a part at 0: the switch is still done)
  };
  bus.on('frame', ({ dt }) => step(dt));

  // ---- the control: a labelled segmented control in the header (desktop, tablet); the dock button is the phone entry ----------
  const btn = app.dock.add({
    id: 'env', key: roomId === 'factory' ? 'F' : 'H', order: 35,
    icon: '<path d="M2.5 6.2c5.6-2.2 13.4-2.2 19 0-5.2 1.9-13.8 1.9-19 0z"/><path d="M11 8.6V12M14.5 8.4V12"/><rect x="5.5" y="12" width="13" height="6.4" rx="3.2"/>',
    label: { en: te('envStudio', 'en'), tr: te('envStudio', 'tr') },
    onClick: () => { void setEnv(order[(order.indexOf(current) + 1) % order.length]); },
  });
  btn.setAttribute('aria-pressed', 'false');
  const SHORT: Record<EnvId, EnvKey> = { studio: 'envStudio', hangar: 'envHangar', factory: 'envFactory' };
  const TO: Record<EnvId, EnvKey> = { studio: 'envToStudio', hangar: 'envToHangar', factory: 'envToFactory' };
  const FULL: Record<EnvId, EnvKey> = { studio: 'envStudio', hangar: 'envHangar', factory: 'envFactory' };
  const KEYCAP = roomId === 'factory' ? 'F' : 'H';
  const labelOf = (id: EnvId) => { const d = defs.find((e) => e.id === id); const name = isMobile() ? te(SHORT[id], app.lang) : d ? t(d.label, app.lang) : te(FULL[id], app.lang); return `${tn('scene', app.lang)}: ${name}`; }; // the dock button names what it switches: "Scene: Studio"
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
  // a child of the header between the title block and the actions: the header grid centres it on the viewport (src/ui3.css)
  const top = document.getElementById('top'), actions = top?.querySelector('.top-actions');
  if (top && actions) top.insertBefore(seg, actions); else document.querySelector('.top-actions')?.prepend(seg);
  const refreshButton = () => {
    seg.setAttribute('aria-label', te('envLabel', app.lang));
    for (const b of segBtns) {
      const id = b.dataset.env as EnvId;
      b.textContent = te(SHORT[id], app.lang);
      b.setAttribute('aria-pressed', String(current === id));
      b.title = te(TO[id], app.lang) + (id === roomId ? ` (${KEYCAP})` : '');
    }
    const next = order[(order.indexOf(current) + 1) % order.length];
    btn.querySelector('.lbl')!.textContent = labelOf(current);
    btn.setAttribute('aria-pressed', String(current !== 'studio'));
    btn.title = `${te(TO[next], app.lang)} (${KEYCAP})`;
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
    if (id !== 'studio' && !hangar) {
      // not preloaded (metered link, or chosen before the background load finished): join the load in flight, never start a second one, and
      // have it finish without idle pauses; nothing moves before it is done (a hitch while the camera flies would show)
      urgent = true;
      seg.setAttribute('aria-busy', 'true'); btn.setAttribute('aria-busy', 'true');
      try { await ensureHangar(); } catch (err) {
        console.warn(`${id} environment not available`, err);
        if (current === id) { current = was; refreshButton(); }
        return;
      } finally { seg.removeAttribute('aria-busy'); btn.removeAttribute('aria-busy'); }
      if (current !== id) return; // chosen otherwise while it was loading
    }
    if (id === 'hangar' && was !== 'hangar' && !opts.keepMotion) park();
    else if (was === 'hangar' && id !== 'hangar') unpark();
    hTarget = id === 'studio' ? 0 : 1;
    // Reset and the home framing follow the environment; the camera flies there unless the caller (story mode) flies itself
    const upright = window.innerWidth / window.innerHeight < 1.15 && !isMobile();
    const pose = id === 'hangar' ? poseOf(upright ? 'hangarWidePortrait' : 'hangarWide') ?? null : id === 'factory' ? poseOf(upright ? 'factoryWidePortrait' : 'factoryWide') ?? null : null;
    const flies = opts.camera !== false && hasHome() && changed;
    stage.homeWiden = id === 'factory' ? FACTORY_WIDEN : 1; // upright screens: the riser and the wall entry stay in frame
    stage.setHomePose(pose);
    const flight = flies ? stage.resetView(instant) : Promise.resolve();
    if (changed) bus.emit('env', id);
    if (instant) {
      hVis = hTarget; sVis = hTarget;
      step(0);
    }
    app.url.writeHash();
    await Promise.all([flight, new Promise<void>((res) => { if (instant) res(); else waiting.push(res); })]);
  }

  window.addEventListener('keydown', (e) => {
    const key = e.key.toLowerCase();
    if (e.ctrlKey || e.metaKey || e.altKey || !roomId || key !== KEYCAP.toLowerCase()) return;
    if ((e.target as HTMLElement).closest('input, textarea') || document.body.dataset.mode === 'intro') return;
    if ($('about').hidden === false) return;
    e.preventDefault();
    api.toggleRoom();
  });
  bus.on('lang', refreshButton);
  // a configuration choice (motor frame, baseplate type) moves the pipework's variant parts
  bus.on('config', () => { const h = hangar as Partial<Factory> | undefined; if (h?.setConfig && app.config) h.setConfig({ ...app.config.choices }); });
  refreshButton();

  // ---- URL: #env=hangar|factory (an old #env=wing link opens the hangar, where the engine hangs under its wing; the studio is the default and leaves no trace) ---------------------------------------
  const writeOrig = app.url.writeHash;
  let hashTimer = 0;
  app.url.writeHash = () => {
    writeOrig();
    clearTimeout(hashTimer);
    hashTimer = window.setTimeout(() => {
      if (idle()) return; // a copy paused behind the other product never touches the address (it is the top page's)
      // the hash the url module just wrote: in a peer that is the iframe's own, the top page gets the mirrored one
      const p = new URLSearchParams(location.hash.replace(/^#/, ''));
      if (current !== 'studio' && document.body.dataset.mode !== 'intro') p.set('env', current); else p.delete('env');
      const h = p.toString();
      history.replaceState(null, '', `${location.pathname}${baseSearch}${h ? `#${h}` : ''}`);
      mirrorUrl(h ? `#${h}` : '');
    }, 170);
  };
  const applyOrig = app.url.applyHash;
  app.url.applyHash = (instant) => {
    const asked = readHash().get('env') === 'wing' ? 'hangar' : readHash().get('env');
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
