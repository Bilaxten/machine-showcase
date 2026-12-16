import {
  BufferGeometry, DoubleSide, Float32BufferAttribute, Group, MathUtils, Mesh, MeshStandardMaterial, Vector3,
} from 'three';
import { te } from '../i18n';
import { isMobile } from '../ui';
import { reducedMotion } from '../motion';
import { t, type View } from '../types';
import type { App } from './context';
import { $, readHash } from './dom';

export type EnvId = 'studio' | 'wing';

export interface EnvOptions {
  /** Skip the fade and the camera flight. */
  instant?: boolean;
  /** Fly the camera to the environment's home pose (default true; the story mode passes false and flies itself). */
  camera?: boolean;
}

export interface EnvironmentApi {
  /** The product offers a wing environment (its product.json lists one; the engine axis must be +X, inlet at -X). */
  readonly has: boolean;
  /** The environment the viewer shows now (the target while a fade runs). */
  readonly current: EnvId;
  /** 0-1: how much of the wing is drawn right now (after the fade, the explode and view-mode rules). */
  readonly wingVisibility: number;
  /** Switches the environment. Resolves when the fade (and the camera flight, if any) has finished. No-op without a wing. */
  set(id: EnvId, opts?: EnvOptions): Promise<void>;
  toggle(): void;
  /** A named camera pose of the wing environment (`wingWide`), from product.json or the built-in default. */
  pose(name: string): View | undefined;
}

/**
 * Wide 3/4 shot of the engine under the wing: low, ahead of the inlet and to the side, looking slightly up at the
 * pylon. Distances are authored for the free area `camera.frame` describes, like every other pose. Turbofan default;
 * product.json `environments[wing].poses.wingWide` overrides it.
 */
export const wingWide: View = { position: [-17.5, 0.2, 20], target: [0.6, 2.6, 0] };

/** Fade length of a switch: the wing eases in over ~0.45 s (95% at 0.43 s, done by 0.65 s), never more than 0.8 s. */
const FADE_RATE = 7;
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

/** Studio / on-the-wing environment: a lightweight procedural wing section and pylon over the engine, a toggle button, the hash, the bus event. */
export function installEnvironment(app: App): EnvironmentApi {
  const { product, stage, rig, bus } = app;
  const defs = product.environments ?? [];
  const wingDef = defs.find((e) => e.id === 'wing');
  // listing a wing in product.json is the author's statement that the engine axis is +X with the inlet at -X (the turbofan)
  const has = !!wingDef;

  let current: EnvId = 'studio';
  let vis = 0;
  let target = 0;
  const waiting: (() => void)[] = [];

  const poseOf = (name: string): View | undefined => (wingDef?.poses?.[name] ?? (name === 'wingWide' ? wingWide : undefined));
  const api: EnvironmentApi = {
    get has() { return has; },
    get current() { return current; },
    get wingVisibility() { return vis; },
    set: (id, opts) => setEnv(id, opts),
    toggle: () => { void setEnv(current === 'wing' ? 'studio' : 'wing'); },
    pose: poseOf,
  };
  if (!has) return api;

  // the wing is scaled to the model: R = outer radius of the assembled engine, centred on its box
  const box0 = rig.bounds();
  const R = Math.max(box0.max.y, box0.max.z, 0.5);
  const center = box0.getCenter(new Vector3());

  const wingMat = new MeshStandardMaterial({ color: 0x9aa1ab, metalness: 0.25, roughness: 0.56, vertexColors: true, transparent: true, side: DoubleSide });
  const pylonMat = new MeshStandardMaterial({ color: 0x80878f, metalness: 0.55, roughness: 0.46, transparent: true, side: DoubleSide });
  const wing = new Mesh(wingGeometry(), wingMat);
  const pylon = new Mesh(pylonGeometry(), pylonMat);
  const group = new Group();
  group.add(wing, pylon);
  group.scale.setScalar(R);
  group.position.set(center.x, 0, center.z);
  group.visible = false;
  group.name = 'environment-wing';
  wingMat.opacity = pylonMat.opacity = 0;
  stage.scene.add(group);

  // compile the wing's shaders once, hidden behind opacity 0, so the first fade never stalls a frame
  group.visible = true;
  void stage.renderer.compileAsync(group, stage.camera).catch(() => undefined).finally(() => { group.visible = vis > 0.004; });

  // the world height of the wing's lower surface at the pylon: a camera above it looks down onto the wing
  const wingLow = 1.72 * R, wingSpan = 1.4 * R;

  const resolveWaiting = () => { while (waiting.length) waiting.pop()!(); };
  const step = (dt: number) => {
    let goal = target;
    if (rig.viewMode === 'casingoff') goal = 0; // the nacelle the pylon stands on is gone
    goal *= 1 - MathUtils.smoothstep(rig.explodeT, 0.02, 0.18); // taken apart: the wing makes room
    const k = reducedMotion() ? 1 : 1 - Math.exp(-dt * FADE_RATE);
    vis += (goal - vis) * k;
    if (Math.abs(goal - vis) < 0.004) vis = goal;
    const above = MathUtils.smoothstep(stage.camera.position.y, wingLow - 0.25 * R, wingLow + wingSpan);
    const seen = vis * (1 - (1 - ABOVE_OPACITY) * above);
    wingMat.opacity = pylonMat.opacity = seen;
    group.visible = seen > 0.004;
    group.position.y = (1 - vis) * 0.22 * R; // settles down into place while it fades in
    stage.setGroundStrength(1 - 0.3 * vis);
    if (vis === goal) resolveWaiting(); // settled (the explode / cowls-off rules may hold the wing at 0: the switch is still done)
  };
  bus.on('frame', ({ dt }) => step(dt));

  // ---- the button: next to Airflow in the control bar, same look ---------------------------------------------------------
  const btn = app.dock.add({
    id: 'env', key: 'W', order: 35,
    icon: '<path d="M2.5 6.2c5.6-2.2 13.4-2.2 19 0-5.2 1.9-13.8 1.9-19 0z"/><path d="M11 8.6V12M14.5 8.4V12"/><rect x="5.5" y="12" width="13" height="6.4" rx="3.2"/>',
    label: { en: te('envStudio', 'en'), tr: te('envStudio', 'tr') },
    onClick: () => api.toggle(),
  });
  btn.setAttribute('aria-pressed', 'false');
  const labelOf = (id: EnvId) => { if (isMobile()) return te(id === 'wing' ? 'envWingShort' : 'envStudio', app.lang); const d = defs.find((e) => e.id === id); return d ? t(d.label, app.lang) : te(id === 'wing' ? 'envWing' : 'envStudio', app.lang); };
  // desktop: a small labelled segmented control in the header (the dock button above is the phone entry)
  const seg = document.createElement('div');
  seg.id = 'env-seg'; seg.className = 'seg'; seg.setAttribute('role', 'group');
  const segBtns = (['studio', 'wing'] as EnvId[]).map((id) => {
    const b = document.createElement('button');
    b.type = 'button'; b.dataset.env = id;
    b.addEventListener('click', () => { if (id !== current) void setEnv(id); });
    seg.append(b);
    return b;
  });
  document.querySelector('.top-actions')?.prepend(seg);
  const refreshButton = () => {
    seg.setAttribute('aria-label', te('envLabel', app.lang));
    for (const b of segBtns) {
      const id = b.dataset.env as EnvId;
      b.textContent = te(id === 'wing' ? 'envWingShort' : 'envStudio', app.lang);
      b.setAttribute('aria-pressed', String(current === id));
    }
    btn.querySelector('.lbl')!.textContent = labelOf(current);
    btn.setAttribute('aria-pressed', String(current === 'wing'));
    btn.title = `${te(current === 'wing' ? 'envToStudio' : 'envToWing', app.lang)} (W)`;
    btn.setAttribute('aria-label', `${te('envLabel', app.lang)}: ${labelOf(current)}`);
  };

  const hasHome = () => stage.homeActive && !stage.focused;
  async function setEnv(id: EnvId, opts: EnvOptions = {}): Promise<void> {
    if (id !== 'studio' && id !== 'wing') return;
    const instant = !!opts.instant || reducedMotion();
    const changed = id !== current;
    current = id;
    target = id === 'wing' ? 1 : 0;
    refreshButton();
    // Reset and the home framing follow the environment; the camera flies there unless the caller (story mode) flies itself
    const pose = id === 'wing' ? poseOf('wingWide') ?? null : null;
    const flies = opts.camera !== false && hasHome() && changed;
    stage.setHomePose(pose);
    const flight = flies ? stage.resetView(instant) : Promise.resolve();
    if (changed) bus.emit('env', id);
    if (instant) { vis = rig.viewMode === 'casingoff' ? 0 : target; step(0); }
    app.url.writeHash();
    await Promise.all([flight, new Promise<void>((res) => { if (instant) res(); else waiting.push(res); })]);
  }

  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.key.toLowerCase() !== 'w') return;
    if ((e.target as HTMLElement).closest('input, textarea') || document.body.dataset.mode === 'intro') return;
    if ($('about').hidden === false) return;
    e.preventDefault();
    api.toggle();
  });
  bus.on('lang', refreshButton);
  refreshButton();

  // ---- URL: #env=wing (the studio is the default and leaves no trace) ---------------------------------------------------
  const writeOrig = app.url.writeHash;
  let hashTimer = 0;
  app.url.writeHash = () => {
    writeOrig();
    clearTimeout(hashTimer);
    hashTimer = window.setTimeout(() => {
      const p = new URLSearchParams(location.hash.replace(/^#/, ''));
      if (current === 'wing' && document.body.dataset.mode !== 'intro') p.set('env', 'wing'); else p.delete('env');
      const h = p.toString();
      history.replaceState(null, '', `${location.pathname}${location.search}${h ? `#${h}` : ''}`);
    }, 170);
  };
  const applyOrig = app.url.applyHash;
  app.url.applyHash = (instant) => {
    const want: EnvId = readHash().get('env') === 'wing' ? 'wing' : 'studio';
    if (want !== current) void setEnv(want, { instant });
    return applyOrig(instant);
  };

  // the debug handle is created after this module: attach to it as soon as it exists
  const attach = bus.on('frame', () => {
    const dbg = (window as unknown as { __showcase?: Record<string, unknown> }).__showcase;
    if (dbg) { dbg.environment = api; attach(); }
  });
  return api;
}
