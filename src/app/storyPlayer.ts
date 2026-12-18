import { isMobile } from '../ui';
import { T } from '../motion';
import { t, type StoryStep, type ViewMode } from '../types';
import type { App } from './context';
import { modeOf } from './dom';

export interface Player {
  readonly active: boolean;
  readonly index: number;
  start(opts?: { atEnd?: boolean }): void;
  stop(opts?: { camera?: boolean; handoff?: boolean }): void;
  next(): void;
  prev(): void;
}

/** Seconds a flight into a story step takes (slower than a click-to-focus: the story is watched, not driven). */
const FLY = 2.2;

interface Beat { at: number; run: () => void }

/**
 * The story: a timeline over `product.story.steps`. Each step sets the viewer state (explode, view mode, section, airflow,
 * regime), flies the camera to its authored pose and shows a caption; the step advances on its own after `duration`
 * seconds (frame-driven, so pause really pauses). Esc, the close button or touching the model ends it at once, and the
 * viewer returns to the state it was in before.
 */
export function createPlayer(app: App): Player {
  const { product, rig, stage, hotspots, tour, bus, regimes } = app;
  const steps: StoryStep[] = product.story!.steps;
  const last = steps.length - 1;

  // ---- caption: the story is the first chapter of the guided tour, so it speaks through the one tour bar (src/app/text.ts renders its counter) ----
  const bar = document.getElementById('tour')!;
  const caption = document.getElementById('tour-caption')!;
  const segs = document.querySelector<HTMLElement>('#tour .tour-segs')!;
  segs.replaceChildren(...steps.map(() => { const i = document.createElement('i'); i.append(document.createElement('b')); return i; }));
  const fills = [...segs.querySelectorAll<HTMLElement>('b')];

  // ---- state --------------------------------------------------------------------------------
  let active = false, paused = false;
  let index = 0, elapsed = 0, fired = 0;
  let beats: Beat[] = [];
  let saved: { explode: number; view: ViewMode; section: number; regime: string | null; airflow: boolean; playing: boolean; overlay: boolean; env?: string } | undefined;
  let switchedEnv = false;
  const env = () => app.environment;

  const render = () => {
    const step = steps[index];
    caption.textContent = t(step.caption, app.lang);
    fills.forEach((f, i) => f.style.setProperty('--f', String(i < index ? 1 : i === index ? Math.min(1, elapsed / step.duration) : 0)));
    app.text.renderTour();
  };

  /** Camera pose of a step: its own `view`, else its hotspot's; moved with the part when the explode amount differs from the authored one. */
  const flyTo = (step: StoryStep, seconds = FLY) => {
    const hs = step.hotspot ? hotspots.defOf(step.hotspot) : undefined;
    const pose = (isMobile() && step.phoneView) || step.view || hs?.view;
    if (!pose) return;
    const part = hs?.part ?? step.highlight?.[0];
    const goal = (step.state?.explode ?? rig.explodeGoal * 100) / 100;
    void stage.focusView(() => (part ? hotspots.poseAt(pose, part, goal) : pose), false, seconds);
  };

  const applyState = (step: StoryStep) => {
    const st = step.state ?? {};
    const hs = step.hotspot ? hotspots.defOf(step.hotspot) : undefined;
    rig.highlight(new Set(step.highlight ?? (hs ? [hs.part] : [])), { ease: true });
    app.airflow.emphasize(step.hotspot);
    if (st.viewMode !== undefined && app.viewModes.includes(st.viewMode) && st.viewMode !== rig.viewMode) rig.setViewMode(st.viewMode, false, T.tourFade);
    if (st.explode !== undefined) void rig.animateExplode(st.explode / 100);
    if (st.airflow !== undefined) void app.airflow.set(st.airflow);
    if (st.play !== undefined && rig.hasAnimations) rig.playing = st.play;
    if (st.section !== undefined) void app.section.set(st.section);
    if (st.spool !== undefined) rig.setOverlay(st.spool);
    if (step.regime) regimes.set(step.regime);
  };

  /** Back to the studio when the story left the visitor's environment (a no-op once there). */
  const leaveWing = () => {
    const e = env();
    if (switchedEnv && e.current === 'wing' && saved?.env !== 'wing') void e.set('studio', { camera: false });
  };

  /**
   * Timed moments inside one step. The first step opens under the wing (when the product has one and the visitor is in the
   * studio): the home pose swaps without the camera (the story flies itself), the camera starts at the wide wing shot,
   * flies in to the engine, and the scene returns to the studio as the engine fills the frame.
   */
  const beatsOf = (i: number): Beat[] => {
    const step = steps[i];
    const e = env();
    const wide = i === 0 && e.hasWing && (saved?.env ?? 'studio') === 'studio' ? e.pose('wingWide') : undefined; // a visitor in the hangar or on the wing keeps their environment
    if (wide) {
      return [
        { at: 0, run: () => { switchedEnv = true; void e.set('wing', { camera: false }); void stage.focusView(wide, false, 1.4); } },
        { at: 2.6, run: () => flyTo(step, 2.8) },
        { at: 3.8, run: () => leaveWing() },
      ];
    }
    return [{ at: 0, run: () => flyTo(step, i === 0 ? 2.6 : FLY) }];
  };

  const goto = (i: number) => {
    index = Math.min(last, Math.max(0, i));
    elapsed = 0; fired = 0;
    if (index > 0) leaveWing();
    beats = beatsOf(index);
    applyState(steps[index]);
    render();
  };

  /** The last beat is over (or Next was pressed on it): the guided tour goes on with its first part. */
  const handoff = () => { stop({ camera: false, handoff: true }); app.modes.startTour(0); };
  const advance = () => { if (index < last) goto(index + 1); else handoff(); };

  bus.on('frame', ({ dt }) => {
    if (!active || paused || app.about.isOpen || app.help.isOpen) return;
    elapsed += dt;
    while (fired < beats.length && elapsed >= beats[fired].at) beats[fired++].run();
    const f = fills[index];
    const p = Math.min(1, elapsed / steps[index].duration);
    if (f) f.style.setProperty('--f', p.toFixed(3));
    if (elapsed >= steps[index].duration) advance();
  });
  bus.on('lang', () => { if (active) render(); });
  bus.on('regime', () => { if (active) render(); });

  // ---- start / stop -------------------------------------------------------------------------
  const start = (opts: { atEnd?: boolean } = {}) => {
    if (active) { goto(opts.atEnd ? last : 0); return; }
    if (tour.state !== 'idle') tour.stop();
    if (modeOf() === 'intro') { app.url.applyStart(true); }
    saved = {
      explode: rig.explodeGoal, view: rig.viewMode, section: app.section.value, regime: regimes.current, airflow: app.airflow.on,
      playing: rig.playing, overlay: rig.overlay, env: env()?.current,
    };
    switchedEnv = false;
    active = true; paused = false;
    hotspots.close();
    app.modes.hideHint();
    if (app.sheet.open) app.sheet.setOpen(false);
    app.modes.setMode('tour');
    stage.autoRotate = false;
    document.body.dataset.story = 'on';
    bar.dataset.chapter = 'story';
    caption.hidden = false; segs.hidden = false;
    app.help.close();
    bus.emit('story', true);
    goto(opts.atEnd ? last : 0);
  };

  const stop = (opts: { camera?: boolean; handoff?: boolean } = {}) => {
    if (!active) return;
    active = false; paused = false;
    beats = [];
    caption.hidden = true; segs.hidden = true;
    delete bar.dataset.chapter;
    delete document.body.dataset.story;
    rig.highlight(new Set());
    app.airflow.emphasize(null);
    const s = saved!;
    if (s.view !== rig.viewMode) rig.setViewMode(s.view);
    void rig.animateExplode(s.explode);
    void app.section.set(s.section);
    rig.setOverlay(s.overlay);
    rig.playing = s.playing;
    if (s.regime) regimes.set(s.regime);
    if (app.airflow.on !== s.airflow) void app.airflow.set(s.airflow);
    const e = env();
    if (switchedEnv && s.env && e.has && e.current !== s.env) void e.set(s.env as 'studio' | 'hangar' | 'wing', { camera: false });
    if (!opts.handoff && modeOf() === 'tour' && tour.state === 'idle') app.modes.setMode('free');
    if (opts.camera ?? true) { stage.homeActive = true; void stage.resetView(); }
    bus.emit('story', false);
    app.text.renderTour();
  };

  // ---- controls: the tour bar's arrows (src/app/controls.ts) call these ----
  const togglePause = () => { paused = !paused; render(); };
  const next = () => { if (index < last) goto(index + 1); else handoff(); };
  const prev = () => goto(index - 1);

  // touching the model (drag, wheel, touch) ends the story where the viewer is: the camera is the visitor's now
  stage.controls.addEventListener('start', () => stop({ camera: false }));
  for (const ev of ['pointerdown', 'wheel', 'touchstart'] as const) stage.renderer.domElement.addEventListener(ev, () => stop({ camera: false }), { capture: true, passive: true });
  document.getElementById('sheet')?.addEventListener('pointerdown', () => stop({ camera: false }), { capture: true });
  bus.on('tour', (s) => { if (s === 'active' && active) stop({ camera: false }); });

  // the keyboard belongs to the story while it plays: Esc closes, arrows step, Space pauses, everything else is held back
  window.addEventListener('keydown', (e) => {
    if (!active || e.ctrlKey || e.metaKey || e.altKey || e.key === 'Tab') return;
    if (app.about.isOpen || app.help.isOpen) return;
    const onButton = (e.target as HTMLElement).closest('button');
    e.stopImmediatePropagation();
    if (e.key === 'Escape') stop();
    else if (e.key === 'ArrowRight') next();
    else if (e.key === 'ArrowLeft') prev();
    else if (e.key === ' ' && !onButton) { e.preventDefault(); togglePause(); }
  }, true);

  return {
    get active() { return active; },
    get index() { return index; },
    start,
    stop,
    next,
    prev,
  };
}
