import { tv } from '../i18n';
import { isMobile } from '../ui';
import { T } from '../motion';
import { t, type StoryStep, type ViewMode } from '../types';
import type { App } from './context';
import { modeOf, pad2 } from './dom';

export interface Player {
  readonly active: boolean;
  start(): void;
  stop(opts?: { camera?: boolean }): void;
  /** Pixels at the bottom of the screen the story card covers (0 when it is not shown). */
  insetBottom(): number;
}

/** What a scene package exposes (all optional: the story runs on its own without it). */
const ICON = {
  prev: '<path d="M15 6l-6 6 6 6"/>',
  next: '<path d="M9 6l6 6-6 6"/>',
  pause: '<path d="M9 6v12M15 6v12"/>',
  play: '<path d="M8 5.5l10.5 6.5L8 18.5z"/>',
  replay: '<path d="M4.5 12a7.5 7.5 0 1 0 2.4-5.5M4.5 4.5v4h4"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
};
const icon = (name: keyof typeof ICON) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${ICON[name]}</svg>`;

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

  // ---- card ---------------------------------------------------------------------------------
  const card = document.createElement('section');
  card.id = 'story';
  card.hidden = true;
  card.setAttribute('role', 'region');
  card.innerHTML = `
    <div class="story-top">
      <span class="story-count tabular"></span>
      <span class="story-name"></span>
      <span class="story-regime"></span>
      <span class="story-btns">
        <button type="button" class="icon-btn" data-act="prev">${icon('prev')}</button>
        <button type="button" class="icon-btn" data-act="play">${icon('pause')}</button>
        <button type="button" class="icon-btn" data-act="next">${icon('next')}</button>
        <span class="sep" aria-hidden="true"></span>
        <button type="button" class="icon-btn" data-act="close">${icon('close')}</button>
      </span>
    </div>
    <p class="story-caption" aria-live="polite"></p>
    <div class="story-bar">${steps.map(() => '<i><b></b></i>').join('')}</div>`;
  document.body.append(card);
  const q = <T extends HTMLElement>(sel: string) => card.querySelector<T>(sel)!;
  const btn = (act: string) => q<HTMLButtonElement>(`[data-act="${act}"]`);
  const fills = [...card.querySelectorAll<HTMLElement>('.story-bar b')];

  // ---- state --------------------------------------------------------------------------------
  let active = false, paused = false, done = false;
  let index = 0, elapsed = 0, fired = 0;
  let beats: Beat[] = [];
  let saved: { explode: number; view: ViewMode; section: number; regime: string | null; airflow: boolean; playing: boolean; overlay: boolean; env?: string } | undefined;
  let switchedEnv = false;
  const env = () => app.environment;

  const render = () => {
    const step = steps[index];
    const def = step.hotspot ? hotspots.defOf(step.hotspot) : undefined;
    const lang = app.lang;
    card.setAttribute('aria-label', `${tv('storyLabel', lang)}: ${tv('storyTitle', lang)}`);
    q('.story-count').textContent = `${pad2(index + 1)} / ${pad2(steps.length)}`;
    q('.story-name').textContent = def ? t(def.title, lang) : '';
    const reg = regimes.current ? product.regimes?.find((r) => r.id === regimes.current) : undefined;
    q('.story-regime').textContent = reg ? t(reg.label, lang) : '';
    q('.story-caption').textContent = t(step.caption, lang);
    const set = (act: string, label: string, ic: keyof typeof ICON | null, disabled = false) => {
      const b = btn(act);
      b.setAttribute('aria-label', label); b.title = label; b.disabled = disabled;
      if (ic) b.innerHTML = icon(ic);
    };
    set('prev', tv('storyPrev', lang), null, index === 0);
    set('next', tv('storyNext', lang), null, index === last);
    set('play', done ? tv('storyReplay', lang) : paused ? tv('storyPlay', lang) : tv('storyPause', lang), done ? 'replay' : paused ? 'play' : 'pause');
    set('close', tv('storyClose', lang), null);
    card.dataset.paused = String(paused);
    fills.forEach((f, i) => f.style.setProperty('--f', String(i < index || (done && i === index) ? 1 : i === index ? Math.min(1, elapsed / step.duration) : 0)));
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
    elapsed = 0; fired = 0; done = false;
    if (index > 0) leaveWing();
    beats = beatsOf(index);
    applyState(steps[index]);
    render();
  };

  const advance = () => {
    if (index < last) goto(index + 1);
    else { done = true; render(); }
  };

  bus.on('frame', ({ dt }) => {
    if (!active || paused || done || app.about.isOpen || app.help.isOpen) return;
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
  const start = () => {
    if (active) { goto(0); return; }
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
    card.hidden = false;
    requestAnimationFrame(() => card.classList.add('on'));
    app.help.close();
    bus.emit('story', true);
    goto(0);
  };

  const stop = (opts: { camera?: boolean } = {}) => {
    if (!active) return;
    active = false; paused = false; done = false;
    beats = [];
    card.classList.remove('on');
    window.setTimeout(() => { if (!active) card.hidden = true; }, 300);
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
    if (modeOf() === 'tour' && tour.state === 'idle') app.modes.setMode('free');
    if (opts.camera ?? true) { stage.homeActive = true; void stage.resetView(); }
    bus.emit('story', false);
  };

  // ---- controls -----------------------------------------------------------------------------
  const togglePause = () => {
    if (done) { goto(0); return; }
    paused = !paused;
    render();
  };
  btn('prev').addEventListener('click', () => goto(index - 1));
  btn('next').addEventListener('click', () => goto(index + 1));
  btn('play').addEventListener('click', togglePause);
  btn('close').addEventListener('click', () => stop());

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
    else if (e.key === 'ArrowRight') goto(index + 1);
    else if (e.key === 'ArrowLeft') goto(index - 1);
    else if (e.key === ' ' && !onButton) { e.preventDefault(); togglePause(); }
  }, true);

  return {
    get active() { return active; },
    start,
    stop,
    insetBottom: () => (active ? Math.max(0, innerHeight - card.offsetTop + 8) : 0),
  };
}
