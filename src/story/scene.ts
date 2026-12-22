import { DirectionalLight, DoubleSide, MathUtils, Mesh, MeshBasicMaterial, type Object3D, Raycaster, Vector2, Vector3 } from 'three';
import { applyConfiguration } from '../app/configurator';
import type { App } from '../app/context';
import { createLod, swapToFull } from '../app/lod';
import type { FlowLayer } from '../flowLayer';
import { loadModel, type Early } from '../loader';
import { reducedMotion } from '../motion';
import { Rig } from '../rig';
import { screenRect, Stage } from '../stage';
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
  /** Where a named part is on screen now (CSS px): a point on a surface of that part that is visible from the camera (found by ray once the scene holds still), or null. */
  anchor(partId: string): { x: number; y: number } | null;
  /** The part (id) a ray through the screen point (CSS px) hits first, solid parts only; null when nothing. */
  pick(x: number, y: number): string | null;
  /** The machine's silhouette on screen now (CSS px), from the camera as it is this frame. */
  box(): { l: number; r: number; t: number; b: number };
  /** Explode amount now, and the beat the scene is nearest to. */
  state(): { explode: number; near: number };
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

/** The solid -> see-through change takes the middle of the move between two beats (a smooth ramp, so the ends rest on the solid and the ghost). */
const dissolve = (e: number) => e;
const DAMP = 6.5; // per second: the scene covers 95 % of a jump in about half a second
const YAW_MAX = 26; // degrees a horizontal drag may turn the machine
const dirOf = (az: number, el: number) => {
  const a = MathUtils.degToRad(az), e = MathUtils.degToRad(el);
  return new Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e));
};

export async function createScene(host: HTMLElement, product: Product, base: string, early: Early | undefined, beats: Beat[], onFirstFrame: () => void, onFrame?: () => void): Promise<SceneApi> {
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
  // a cool rim light from behind: it only comes on while the machine is taken apart, so the separated parts read against the dark (its intensity is 0 otherwise)
  // ---- one even dissolve of the casing ---------------------------------------------------------------------------------------
  // The casing is several overlapping shells. While they fade (opacity under 0.98) they do not write depth, so three.js blends
  // them in the order of their centres: the wrong shell lands on top and the nacelle breaks into slabs. A depth-only twin of each
  // shell (no colour, drawn just before the shells) leaves the depth of the frontmost casing surface, so every pixel blends exactly
  // one casing layer, at the same opacity as every other pixel: an even dissolve, in any order. Twins only exist while a shell fades.
  const twinMat = new MeshBasicMaterial({ transparent: true, colorWrite: false, depthWrite: true, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
  const twins: { shell: Mesh; twin: Mesh }[] = [];
  const inScene = (o: Object3D) => { let p: Object3D | null = o; while (p?.parent) p = p.parent; return p === scene; };
  const makeTwins = () => {
    for (const t of twins) t.twin.removeFromParent();
    twins.length = 0;
    for (const m of rig.allMeshes) {
      if (m.renderOrder !== Rig.ORDER_SHELL || !inScene(m)) continue;
      const twin = new Mesh(m.geometry, twinMat);
      twin.renderOrder = Rig.ORDER_SHELL - 0.5;
      twin.raycast = () => undefined;
      twin.visible = false;
      m.add(twin);
      twins.push({ shell: m, twin });
    }
  };
  const syncTwins = () => {
    for (const t of twins) {
      const mat = (Array.isArray(t.shell.material) ? t.shell.material[0] : t.shell.material);
      t.twin.visible = t.shell.visible && mat.opacity < 0.98;
    }
  };
  makeTwins();
  const envBase = scene.environmentIntensity;
  const rim = new DirectionalLight(0xdce8ff, 0);
  const fill = new DirectionalLight(0xfff4e8, 0); // and a soft key from the camera's upper left, so the sides facing us are not lost either
  scene.add(rim, rim.target, fill, fill.target);
  await stage.precompile();

  // ---- state ---------------------------------------------------------------------------------------------------------------
  let at: number[] = beats.map((_, i) => i / Math.max(1, beats.length - 1));
  let free: Insets[] = beats.map(() => ({ top: 0, right: 0, bottom: 0, left: 0 }));
  // the camera is fitted live: the silhouette of the machine as it is right now, inside the free area between the two beats
  const ray = new Raycaster();
  const anchorAt = new Map<string, number>();
  const anchors = new Map<string, { obj: Object3D; local: Vector3; key: string }>();
  let firstBox: { l: number; r: number; t: number; b: number } | null = null;
  let fitX = NaN, fitPts: Vector3[] = [], fitC = new Vector3();
  let portrait = false;
  let target = 0, pe = 0, last = 0, raf = 0, busyUntil = 0, active = true, firstDone = false;
  let yaw = 0, drag: { id: number; x: number } | null = null;
  let lastShadowAt = -1, shadowDirty = true, renders = 0, frameNo = 0;
  const frameMs: number[] = [];
  let viewKey = '', modeSeen: ViewMode | '' = '';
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
    // the flow is drawn under the casing shells (and their depth twins), so the lines inside the nacelle are not hidden by the depth the twins leave
    layer.group.traverse((o) => { if (o.renderOrder >= 19) o.renderOrder = 2.1 + (o.renderOrder - 19) * 0.1; });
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
    // the view mode is not a timed fade: it is a mix of the two beats' views that follows the scroll, so every held state is one even dissolve
    const k = A.view === B.view ? 1 : dissolve(a.e);
    const vkey = `${A.view}>${B.view}@${k.toFixed(3)}`;
    if (vkey !== viewKey) {
      viewKey = vkey;
      rig.setViewBlend(A.view, B.view, k);
      syncTwins();
      shadowDirty = true;
    }
    if (nb.view !== modeSeen) { modeSeen = nb.view; layer?.setMode(nb.view); }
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
    const e = a.e;
    const A = beats[a.i], B = beats[Math.min(beats.length - 1, a.i + 1)];
    const x = rig.explodeT;
    if (!(Math.abs(x - fitX) <= 1e-5) || !fitPts.length) { // written this way round: `fitX` is NaN after a layout, and that must measure again
      fitPts = rig.surfaceAt(x);
      if (!fitPts.length) return; // the model is being swapped: keep the last view, try again next frame
      fitX = x; fitC = rig.boxAt(x).getCenter(new Vector3());
    }
    const dir = dirOf(MathUtils.lerp(portrait ? A.azP : A.az, portrait ? B.azP : B.az, e), MathUtils.lerp(A.el, B.el, e));
    const fr = free[a.i], g = free[Math.min(free.length - 1, a.i + 1)];
    const m = (key: keyof Insets) => MathUtils.lerp(fr[key], g[key], e);
    const tg = fitC.clone();
    tg.add(stage.silhouetteShift(fitPts, dir, tg));
    const saved = stage.insetsGoal;
    stage.insetsGoal = { top: m('top'), right: m('right'), bottom: m('bottom'), left: m('left') };
    const dist = stage.fitPointsDistance(fitPts, dir, MathUtils.lerp(portrait ? A.fillP : A.fill, portrait ? B.fillP : B.fill, e), tg);
    stage.insetsGoal = saved;
    if (!Number.isFinite(dist) || dist <= 0) return;
    dir.copy(dirOf(MathUtils.lerp(portrait ? A.azP : A.az, portrait ? B.azP : B.az, e) + yaw, MathUtils.lerp(A.el, B.el, e)));
    camera.position.copy(tg).addScaledVector(dir, dist);
    camera.lookAt(tg);
    const w = innerWidth, h = innerHeight;
    camera.setViewOffset(w, h, -(m('left') - m('right')) / 2, (m('bottom') - m('top')) / 2, w, h);
    camera.updateMatrixWorld();
    // the rim light sits behind the machine, above and to the right of the line of sight
    const k = camera.matrixWorld.elements;
    rim.position.copy(tg).addScaledVector(dir, -9).addScaledVector(new Vector3(k[4], k[5], k[6]), 5).addScaledVector(new Vector3(k[0], k[1], k[2]), 5);
    rim.target.position.copy(tg);
    rim.target.updateMatrixWorld();
    const open = MathUtils.smoothstep(rig.explodeT, 0.05, 0.9);
    rim.intensity = 6 * open;
    scene.environmentIntensity = envBase * (1 + 0.9 * open); // the studio light itself comes up a little, the dark metal of the separated parts reads
    fill.position.copy(tg).addScaledVector(dir, 8).addScaledVector(new Vector3(k[4], k[5], k[6]), 6).addScaledVector(new Vector3(k[0], k[1], k[2]), -5);
    fill.target.position.copy(tg);
    fill.target.updateMatrixWorld();
    fill.intensity = 1.8 * open;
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
    onFrame?.();
    rig.update(dt);
    layer?.update(dt);
    if (shadowDirty || (rig.playing && frameNo % 3 === 0)) { renderer.shadowMap.needsUpdate = true; shadowDirty = false; }
    renderer.render(scene, camera);
    renders++; frameNo++;
    if (!firstDone) { firstDone = true; firstBox = api.box(); onFirstFrame(); }
    const flowing = !rm && ((layer && (flowOn || (layer as unknown as { vis?: number }).vis! > 0.002)) || rig.playing);
    if (pe !== target || flowing || drag || yaw !== 0 || now < busyUntil || rig.regimeSettling) request(); else last = 0;
  };
  const request = () => { if (!raf && active && !document.hidden) raf = requestAnimationFrame(frame); };

  // ---- the camera poses: fitted to the machine's silhouette at each beat's explode amount, in each beat's free area ---------
  const layout = (positions: number[], insets: Insets[], port: boolean) => {
    at = positions; free = insets; portrait = port;
    fitX = NaN;
    stage.insets = insets[near] ?? stage.insets; // keeps Stage.resize on the same offset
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
  // the outlines of the named parts take 0.3 s to build on a tablet: one at a time after the model is in, not all in the frame that first shows them
  const outlined = beats.flatMap((b) => b.lit);
  const warm = () => { if (rig.warmOutline(outlined)) window.setTimeout(warm, 60); };
  if (loaded.full) void swapToFull(stub, loaded.full()).then(() => { makeTwins(); anchors.clear(); viewKey = ''; layout(at, free, portrait); shadowDirty = true; busyUntil = performance.now() + 300; request(); }).then(warm);
  else window.setTimeout(warm, 600);
  if (hasFlow) window.setTimeout(() => void ensureLayer(), 700);

  layout(at, free, portrait);
  const instantFirst = () => { pe = target; };
  instantFirst();
  request();

  const api: SceneApi = {
    setProgress(p, instant) { target = MathUtils.clamp(p, 0, 1); if (instant) pe = target; request(); },
    layout,
    setActive(on) { active = on; if (on) { last = 0; request(); } },
    info: () => ({
      shell: (() => { const o = twins.map((t) => (Array.isArray(t.shell.material) ? t.shell.material[0] : t.shell.material).opacity); return { alpha: o.length ? +(o.reduce((n, v) => n + v, 0) / o.length).toFixed(3) : 1, twins: twins.filter((t) => t.twin.visible).length, shells: o.length }; })(),
      pe, target, near, i: lastAt.i, e: lastAt.e, explode: rig.explodeT, view: rig.viewMode as ViewMode, flow: flowOn, lit: litKey, playing: rig.playing,
      regime: rig.regimeFan, heat: rig.regimeHeat, renders, active, lod: lod.state, yaw,
      first: firstBox,
      shot: (() => { let l = 1e9, t = 1e9, r = -1e9, b = -1e9; for (const p of rig.surfaceAt(rig.explodeT)) { const v = p.project(camera); const px = (v.x * 0.5 + 0.5) * innerWidth, py = (-v.y * 0.5 + 0.5) * innerHeight; l = Math.min(l, px); r = Math.max(r, px); t = Math.min(t, py); b = Math.max(b, py); } return { l: Math.round(l), r: Math.round(r), t: Math.round(t), b: Math.round(b), widthPct: +(100 * (r - l) / innerWidth).toFixed(1) }; })(),
      camera: camera.position.toArray().map((v) => +v.toFixed(3)), layer: !!layer, programs: renderer.info.programs?.length ?? 0, triangles: renderer.info.render.triangles,
      fpsFrames: frameMs.length, avgMs: frameMs.length ? +(frameMs.reduce((s, v) => s + v, 0) / frameMs.length).toFixed(2) : 0,
      p95Ms: frameMs.length ? +[...frameMs].sort((x, y) => x - y)[Math.floor(frameMs.length * 0.95)].toFixed(2) : 0,
    }),
    anchor(partId) {
      if (!rig.parts.has(partId)) return null;
      let ent = anchors.get(partId);
      const key = `${camera.position.x.toFixed(2)},${camera.position.y.toFixed(2)},${camera.position.z.toFixed(2)}|${rig.explodeT.toFixed(2)}|${rig.viewMode}`;
      const nowMs = performance.now();
      // found while the scene moves too (a visitor scrolls: the names must be there then); at most every 150 ms
      let stale = !ent || ent.key !== key;
      if (ent && !stale && rig.explodeT > 0.5 && nowMs - (anchorAt.get(partId) ?? 0) > 400) {
        // the part moved, was swapped or got covered: a ray at the dot must still hit the part itself
        const v0 = ent.obj.localToWorld(ent.local.clone()).project(camera);
        ray.setFromCamera(new Vector2(v0.x, v0.y), camera);
        const h0 = ray.intersectObjects(rig.pickables(), false)[0];
        stale = !h0 || rig.partOf(h0.object)?.def.id !== partId;
        if (!stale) anchorAt.set(partId, nowMs);
      }
      if (stale && rig.explodeT > 0.5 && nowMs - (anchorAt.get(partId) ?? 0) > 150) {
        anchorAt.set(partId, nowMs);
        // hold still: find a point of the part itself that the camera sees: the middle first, then a grid over its screen box
        const box = rig.partBox(partId), c = box.getCenter(new Vector3());
        let x0 = 1, x1 = -1, y0 = 1, y1 = -1;
        const v = new Vector3();
        for (let i = 0; i < 8; i++) {
          v.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).project(camera);
          x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y);
        }
        const mid = c.clone().project(camera);
        const pts: [number, number][] = [[mid.x, mid.y]];
        for (let gy = 0; gy < 7; gy++) for (let gx = 0; gx < 7; gx++) pts.push([x0 + ((x1 - x0) * (gx + 0.5)) / 7, y0 + ((y1 - y0) * (gy + 0.5)) / 7]);
        pts.sort((p, q) => Math.hypot(p[0] - mid.x, p[1] - mid.y) - Math.hypot(q[0] - mid.x, q[1] - mid.y));
        let best: { obj: Object3D; local: Vector3 } | null = null;
        for (const [px, py] of pts) {
          ray.setFromCamera(new Vector2(px, py), camera);
          const hit = ray.intersectObjects(rig.pickables(), false)[0];
          if (hit && rig.partOf(hit.object)?.def.id === partId) { best = { obj: hit.object, local: hit.object.worldToLocal(hit.point.clone()) }; break; }
        }
        if (best) { ent = { ...best, key }; anchors.set(partId, ent); }
      }
      if (!ent) return null;
      const v = ent.obj.localToWorld(ent.local.clone()).project(camera);
      return { x: (v.x * 0.5 + 0.5) * innerWidth, y: (-v.y * 0.5 + 0.5) * innerHeight };
    },
    pick(x, y) {
      ray.setFromCamera(new Vector2((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1), camera);
      const hit = ray.intersectObjects(rig.pickables(), false)[0];
      return hit ? rig.partOf(hit.object)?.def.id ?? null : null;
    },
    box() {
      // the window size is read once: a read per point can flush the layout every time (a phone spent about 400 ms a frame here)
      return fitPts.length ? screenRect(fitPts, camera, innerWidth, innerHeight) : { l: 1e9, r: -1e9, t: 1e9, b: -1e9 };
    },
    state: () => ({ explode: rig.explodeT, near }),
    resetStats() { frameMs.length = 0; },
  };
  return api;
}
