import type { App, ModesApi } from './context';
import type { ViewMode } from '../types';
import { modeOf, type Mode } from './dom';

/** Intro / free / tour modes, the usage hint, and the entry points Inspect and the tour. */
export function installModes(app: App): ModesApi {
  const { rig, stage, hotspots, tour, bus } = app;
  const { body, partsPanel } = app.el;

  let hintTimer = 0;
  const hideHint = () => { clearTimeout(hintTimer); body.dataset.hint = 'off'; };
  // the usage line has done its job once the visitor has dragged or zoomed: it fades, and stays away on later visits (localStorage)
  const HINT_KEY = 'showroom.hint.done';
  const hintDone = () => { try { return localStorage.getItem(HINT_KEY) === '1'; } catch { return false; } };
  const learned = () => { try { localStorage.setItem(HINT_KEY, '1'); } catch { /* private mode: the 3 s timer still applies */ } hideHint(); };
  const showHint = () => { if (hintDone()) { hideHint(); return; } body.dataset.hint = 'on'; clearTimeout(hintTimer); hintTimer = window.setTimeout(hideHint, 3000); };
  {
    const cv = stage.renderer.domElement;
    let from: { x: number; y: number } | null = null;
    cv.addEventListener('pointerdown', (e) => { from = { x: e.clientX, y: e.clientY }; });
    cv.addEventListener('pointermove', (e) => { if (from && Math.hypot(e.clientX - from.x, e.clientY - from.y) > 8 && modeOf() !== 'intro') { from = null; learned(); } });
    for (const ev of ['pointerup', 'pointercancel'] as const) window.addEventListener(ev, () => { from = null; });
    cv.addEventListener('wheel', () => { if (modeOf() !== 'intro') learned(); }, { passive: true });
  }

  // an open information card is what the visitor is reading: the usage line has done its job
  bus.on('hotspot', (id) => { if (id) hideHint(); });

  const setMode = (mode: Mode) => {
    if (modeOf() === mode) return;
    body.dataset.mode = mode;
    hotspots.visible = mode !== 'intro';
    app.el.header.inert = mode === 'intro';
    stage.autoRotate = mode === 'intro';
    bus.emit('mode', mode);
    if (mode === 'intro') return;
    app.airflow.openDefault();
    if (mode === 'tour') { hideHint(); partsPanel.dataset.hidden = 'true'; }
    else { delete partsPanel.dataset.hidden; }
    app.framing.updateInsets();
  };

  /** Inspect: open the viewer and glide from wherever the intro's turntable is to the authored default pose (one move). */
  const startExplore = () => {
    app.url.applyStart();
    setMode('free');
    // the button that was pressed is gone with the intro: the keyboard goes on from the model
    // (the ring shows only for somebody who came here by keyboard; a link or a script gets none until the next Tab)
    const canvas = stage.renderer.domElement;
    canvas.classList.toggle('quiet', !document.activeElement?.matches('button:focus-visible'));
    canvas.addEventListener('blur', () => canvas.classList.remove('quiet'), { once: true });
    canvas.focus({ preventScroll: true });
    void stage.resetView();
    showHint();
  };

  /** The viewer as the visitor had it when the guided tour began (story chapter and parts together): End puts it back. */
  let before: { view: ViewMode; explode: number; section: number } | undefined;

  const startTour = (from?: number, instant = false, handoff = false) => {
    if (tour.state === 'idle' && !app.story.active && !handoff) before = { view: hotspots.ownView, explode: rig.explodeGoal, section: app.section.value };
    // no index: a paused tour resumes; otherwise the guided tour opens with its story chapter (when the product has one)
    if (from === undefined && tour.state !== 'paused' && app.story.has) { app.story.start(); return; }
    if (app.story.active) app.story.stop({ camera: false, handoff: true });
    if (modeOf() === 'intro') setMode('tour');
    if (tour.state === 'idle') app.airflow.beforeTour = app.airflow.on;
    stage.autoRotate = false;
    tour.start(from, instant);
  };

  /** Prev: back through the story beats; from the first part back to the story chapter. */
  const guidedPrev = () => {
    if (app.story.active) { app.story.prev(); return; }
    if (tour.state === 'active' && tour.index === 0 && app.story.has) { tour.stop(); app.story.start({ atEnd: true }); return; }
    tour.prev();
  };
  /** Next: through the story beats, then the parts, then the end. */
  const guidedNext = () => {
    if (app.story.active) app.story.next();
    // Next on the last part ends the tour the way End does, whatever the product: card closed, the machine as it was
    else if (tour.state === 'active' && tour.index >= tour.length - 1) endTour();
    else tour.next();
  };

  /** Leave the tour and put the model back together. */
  function endTour() {
    if (app.story.active || app.story.starting) { app.story.stop(); return; }
    tour.stop();
    hotspots.close();
    hotspots.forget();
    const was = before;
    before = undefined;
    rig.setViewMode(was?.view ?? 'normal');
    rig.setOverlay(false);
    rig.timeScale = 1;
    void rig.animateExplode(was?.explode ?? 0);
    if (was && app.section.value !== was.section) void app.section.set(was.section);
    stage.homeActive = true;
    void stage.resetView();
  }

  return { setMode, hideHint, showHint, startExplore, startTour, endTour, guidedPrev, guidedNext };
}
