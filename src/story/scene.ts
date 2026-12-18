import { MathUtils, Vector3 } from 'three';
import { applyConfiguration } from '../app/configurator';
import type { App } from '../app/context';
import { createLod, swapToFull } from '../app/lod';
import type { FlowLayer } from '../flowLayer';
import { loadModel, type Early } from '../loader';
import { reducedMotion } from '../motion';
import { Rig } from '../rig';
import { Stage } from '../stage';
import type { Product, ViewMode } from '../types';
import type { Beat } from './arc';

/**
 * The 3D side of the story: the app's own Stage, Rig, loader (lite proxy first, full model swapped in), flow layers and shaders, driven
 * by one number (scroll progress) instead of by the viewer's controls. Nothing here moves the page: it only reads the progress it is
 * given, eases towards it (frame-rate independent) and draws when something has changed.
 */
export interface Insets { top: number; right: number; bottom: number; left: number }

export interface SceneApi {
  /** Progress 0-1 the scene is heading for. */
  setProgress(p: number, instant?: boolean): void;
  /** Progress value of each beat, the free screen area of each beat (px) and whether the screen is a portrait one. Call again after a resize. */
  layout(at: number[], free: Insets[], portrait: boolean): void;
  /** The canvas is on screen and the tab is visible. */
  setActive(on: boolean): void;
  /** A snapshot of the state for the QA scripts. */
  info(): Record<string, unknown>;
  /** Forgets the frame-time samples (the QA scripts start a measurement with it). */
  resetStats(): void;
}

// ---- where progress sits between the beats ------------------------------------------------------------------------------------------

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
/** Smootherstep: soft at both ends. */
const soft = (x: number) => x * x * x * (x * (x * 6 - 15) + 10);
/** The share of a segment between two beats in which the scene actually moves: it rests for the first and last 18 %, so a panel is read on a still scene. */
const move = (f: number) => soft(clamp01((f - 0.18) / 0.64));

interface At {
  /** Index of the beat the scene is nearest to (discrete things switch there). */
  near: number;
  /** Lower beat of the segment and the eased share towards the next one. */
  i: number;
  e: number;
}

/** Where progress `p` (0-1) sits among beats whose own progress values are `at` (rising). Reduced motion: always exactly on a beat. */
function locate(p: number, at: number[]): At {
  const n = at.length;
  if (n < 2 || p <= at[0]) return { near: 0, i: 0, e: 0 };
  if (p >= at[n - 1]) return { near: n - 1, i: n - 2, e: 1 };
  let i = 0;
  while (i < n - 2 && p >= at[i + 1]) i++;
  const f = (p - at[i]) / Math.max(1e-6, at[i + 1] - at[i]);
  if (reducedMotion()) return f < 0.5 ? { near: i, i, e: 0 } : { near: i + 1, i, e: 1 };
  const e = move(f);
  return { near: e < 0.5 ? i : i + 1, i, e };
}

const DAMP = 6.5; // per second: the scene covers 95 % of a jump in about half a second
const YAW_MAX = 26; // degrees a horizontal drag may turn the machine
const dirOf = (az: number, el: number) => {
  const a = MathUtils.degToRad(az), e = MathUtils.degToRad(el);
  return new Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e));
};
interface Pose { target: Vector3; az: number; el: number; dist: number }

export async function createScene(host: HTMLElement, product: Product, base: string, early: Early | undefined, beats: Beat[], onFirstFrame: () => void): Promise<SceneApi> {
  Stage.envBase = base;
  const stage = new Stage(host, product); // throws when WebGL is not there: the page then stays with its poster and text
  stage.controls.dispose(); // the page owns the wheel and the touch: the viewer's orbit, zoom and pan are not wanted here
  const canvas = stage.renderer.domElement;
  canvas.style.touchAction = 'pan-y';
  const { camera, renderer, scene } = stage;

  const loaded = await loadModel(product, base, renderer, () => undefined, early);
  const lod = createLod(loaded.lite);
  const config = applyConfiguration(loaded.root, product, null);
  scene.add(loaded.root);
  const rig = new Rig(loaded.root, product);
  rig.cameraAt = () => camera.position.clone();
  stage.addGroundShadow();
  await stage.precompile();

  // ---- state ---------------------------------------------------------------------------------------------------------------
  let at: number[] = beats.map((_, i) => i / Math.max(1, beats.length - 1));
  let free: Insets[] = beats.map(() => ({ top: 0, right: 0, bottom: 0, left: 0 }));
  let poses: Pose[] = [];
  let portrait = false;
  let target = 0, pe = 0, last = 0, raf = 0, busyUntil = 0, active = true, firstDone = false;
  let yaw = 0, drag: { id: number; x: number } | null = null;
  let lastShadowAt = -1, shadowDirty = true, renders = 0, frameNo = 0;
  const frameMs: number[] = [];
  let flowOn = false, flowWanted = false, litKey = '', near = 0, lastAt: At = { near: 0, i: 0, e: 0 };
  let layer: FlowLayer | undefined, layerLoad: Promise<void> | undefined;
  const water = product.flow?.kind === 'water';
  const hasFlow = water || !!product.airflow;
  const regimes = new Map((product.regimes ?? []).map((r) => [r.id, r]));
  const regimeOf = (b: Beat) => (b.regime ? regimes.get(b.regime) : undefined);
  const densityOf = (speed: number) => Math.min(1, 0.45 + 0.55 * speed);

  // ---- flow layer: built after the first frame, compiled hidden, so the beat that needs it does not stall -----------------
  const ensureLayer = () => (layerLoad ??= (water
    ? import('../waterFlow').then(({ WaterFlow }) => new WaterFlow(product.flow!, rig, renderer, () => 1) as FlowLayer)
    : import('../airflow').then(({ Airflow }) => new Airflow(product.airflow!, rig, renderer) as FlowLayer)
  ).then((made) => {
    layer = made;
    scene.add(layer.group);
    layer.setMode(rig.viewMode);
    layer.setVisible(true);
    try { renderer.compile(scene, camera); } catch { /* compiled on first use then */ }
    layer.setVisible(flowOn);
    applyRegime(lastAt, true);
    request();
  }));

  const applyRegime = (a: At, instant = false) => {
    const A = beats[a.i], B = beats[Math.min(beats.length - 1, a.i + 1)];
    const ra = regimeOf(A), rb = regimeOf(B);
    const fan = MathUtils.lerp(ra?.fanRpm ?? 1, rb?.fanRpm ?? 1, a.e), heat = MathUtils.lerp(ra?.hotGlow ?? 0, rb?.hotGlow ?? 0, a.e);
    rig.setRegime(fan, heat, true);
    const speed = MathUtils.lerp(ra?.airflowSpeed ?? 1, rb?.airflowSpeed ?? 1, a.e);
    layer?.setRegime(speed, densityOf(speed), instant || reducedMotion());
  };

  // ---- the scene at a place between two beats --------------------------------------------------------------------------------
  const apply = (a: At, now: number) => {
    lastAt = a;
    const A = beats[a.i], B = beats[Math.min(beats.length - 1, a.i + 1)];
    const x = MathUtils.lerp(A.explode, B.explode, a.e);
    if (Math.abs(x - rig.explodeT) > 1e-4) {
      rig.setExplode(x);
      shadowDirty = true;
      if (Math.abs(x - lastShadowAt) > 0.01 || x === 0 || x === 1) { lastShadowAt = x; stage.updateShadow(rig.boxAt(x)); }
    }
    applyRegime(a);
    const nb = beats[a.near];
    near = a.near;
    if (nb.view !== rig.viewMode) {
      rig.setViewMode(nb.view, reducedMotion(), 0.55);
      layer?.setMode(nb.view);
      busyUntil = now + 1000;
    }
    const lit = nb.lit.join(',');
    if (lit !== litKey) { litKey = lit; rig.highlight(new Set(nb.lit), { ease: true }); busyUntil = now + 700; }
    flowWanted = nb.flow && hasFlow;
    if (flowWanted && !layer) void ensureLayer();
    if (flowWanted !== flowOn) {
      flowOn = flowWanted;
      layer?.setVisible(flowOn);
      busyUntil = now + 1200;
    }
    // the fan (or impeller) turns only while the flow runs, and never with reduced motion
    const spin = flowOn && !reducedMotion();
    if (rig.playing !== spin) rig.playing = spin;
  };

  const setView = (a: At) => {
    const A = poses[a.i], B = poses[Math.min(poses.length - 1, a.i + 1)];
    if (!A || !B) return;
    const e = a.e;
    const tg = A.target.clone().lerp(B.target, e);
    const dir = dirOf(MathUtils.lerp(A.az, B.az, e) + yaw, MathUtils.lerp(A.el, B.el, e));
    camera.position.copy(tg).addScaledVector(dir, MathUtils.lerp(A.dist, B.dist, e));
    camera.lookAt(tg);
    const f = free[a.i], g = free[Math.min(free.length - 1, a.i + 1)];
    const m = (k: keyof Insets) => MathUtils.lerp(f[k], g[k], e);
    const w = innerWidth, h = innerHeight;
    camera.setViewOffset(w, h, -(m('left') - m('right')) / 2, (m('bottom') - m('top')) / 2, w, h);
    camera.updateMatrixWorld();
  };

  // ---- the frame ---------------------------------------------------------------------------------------------------------------
  const frame = (now: number) => {
    raf = 0;
    if (!active) { last = 0; return; }
    const dt = last ? Math.min(0.1, (now - last) / 1000) : 1 / 60;
    if (last && dt < 0.09) { frameMs.push(dt * 1000); if (frameMs.length > 900) frameMs.shift(); }
    last = now;
    const rm = reducedMotion();
    if (rm) pe = target;
    else { pe += (target - pe) * (1 - Math.exp(-dt * DAMP)); if (Math.abs(target - pe) < 2e-5) pe = target; }
    if (!drag && yaw !== 0) { yaw = rm ? 0 : Math.abs(yaw) < 0.02 ? 0 : yaw * Math.exp(-dt * 2.4); }
    const a = locate(pe, at);
    apply(a, now);
    setView(a);
    rig.update(dt);
    layer?.update(dt);
    if (shadowDirty || (rig.playing && frameNo % 3 === 0)) { renderer.shadowMap.needsUpdate = true; shadowDirty = false; }
    renderer.render(scene, camera);
    renders++; frameNo++;
    if (!firstDone) { firstDone = true; onFirstFrame(); }
    const flowing = !rm && ((layer && (flowOn || (layer as unknown as { vis?: number }).vis! > 0.002)) || rig.playing);
    if (pe !== target || flowing || drag || yaw !== 0 || now < busyUntil || rig.regimeSettling) request(); else last = 0;
  };
  const request = () => { if (!raf && active && !document.hidden) raf = requestAnimationFrame(frame); };

  // ---- the camera poses: fitted to the machine's silhouette at each beat's explode amount, in each beat's free area ---------
  const layout = (positions: number[], insets: Insets[], port: boolean) => {
    at = positions; free = insets; portrait = port;
    const saved = stage.insetsGoal;
    poses = beats.map((bt, i) => {
      const dir = dirOf(port ? bt.azP : bt.az, bt.el);
      const pts = rig.surfaceAt(bt.explode);
      const c = rig.boxAt(bt.explode).getCenter(new Vector3());
      c.add(stage.silhouetteShift(pts, dir, c));
      stage.insetsGoal = insets[i];
      return { target: c, az: port ? bt.azP : bt.az, el: bt.el, dist: stage.fitPointsDistance(pts, dir, port ? bt.fillP : bt.fill, c) };
    });
    stage.insetsGoal = saved;
    stage.insets = insets[near] ?? saved; // keeps Stage.resize on the same offset
    rig.setOutline(innerWidth * renderer.getPixelRatio(), innerHeight * renderer.getPixelRatio(), 2 * renderer.getPixelRatio());
    layer?.setSize();
    last = 0;
    request();
  };

  // ---- a little horizontal drag (touch scrolls vertically: touch-action pan-y) -------------------------------------------
  host.addEventListener('pointerdown', (e) => { if (e.button === 0 && e.isPrimary) drag = { id: e.pointerId, x: e.clientX }; });
  host.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    yaw = MathUtils.clamp(yaw + (e.clientX - drag.x) * 0.16, -YAW_MAX, YAW_MAX);
    drag.x = e.clientX;
    request();
  });
  const release = (e: PointerEvent) => { if (drag && e.pointerId === drag.id) { drag = null; if (reducedMotion()) yaw = 0; request(); } };
  host.addEventListener('pointerup', release);
  host.addEventListener('pointercancel', release);

  // ---- full model swap and first frame ---------------------------------------------------------------------------------------
  const stub = { lod, rig, product, stage, config, hotspots: { rebind() { /* no hotspots here */ } } } as unknown as App;
  if (loaded.full) void swapToFull(stub, loaded.full).then(() => { shadowDirty = true; busyUntil = performance.now() + 300; request(); });
  if (hasFlow) window.setTimeout(() => void ensureLayer(), 700);

  layout(at, free, portrait);
  const instantFirst = () => { pe = target; };
  instantFirst();
  request();

  return {
    setProgress(p, instant) { target = MathUtils.clamp(p, 0, 1); if (instant) pe = target; request(); },
    layout,
    setActive(on) { active = on; if (on) { last = 0; request(); } },
    info: () => ({
      pe, target, near, i: lastAt.i, e: lastAt.e, explode: rig.explodeT, view: rig.viewMode as ViewMode, flow: flowOn, lit: litKey, playing: rig.playing,
      regime: rig.regimeFan, heat: rig.regimeHeat, renders, active, lod: lod.state, yaw,
      camera: camera.position.toArray().map((v) => +v.toFixed(3)), layer: !!layer, programs: renderer.info.programs?.length ?? 0, triangles: renderer.info.render.triangles,
      fpsFrames: frameMs.length, avgMs: frameMs.length ? +(frameMs.reduce((s, v) => s + v, 0) / frameMs.length).toFixed(2) : 0,
      p95Ms: frameMs.length ? +[...frameMs].sort((x, y) => x - y)[Math.floor(frameMs.length * 0.95)].toFixed(2) : 0,
    }),
    resetStats() { frameMs.length = 0; },
  };
}
