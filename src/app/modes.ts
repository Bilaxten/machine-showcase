import type { App, ModesApi } from './context';
import { modeOf, type Mode } from './dom';

/** Intro / free / tour modes, the usage hint, and the entry points Inspect and the tour. */
export function installModes(app: App): ModesApi {
  const { rig, stage, hotspots, tour, bus } = app;
  const { body, partsPanel } = app.el;

  let hintTimer = 0;
  const hideHint = () => { clearTimeout(hintTimer); body.dataset.hint = 'off'; };
  const showHint = () => { body.dataset.hint = 'on'; clearTimeout(hintTimer); hintTimer = window.setTimeout(hideHint, 7000); };

  // an open information card is what the visitor is reading: the usage line has done its job
  bus.on('hotspot', (id) => { if (id) hideHint(); });

  const setMode = (mode: Mode) => {
    if (modeOf() === mode) return;
    body.dataset.mode = mode;
    hotspots.visible = mode !== 'intro';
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
    void stage.resetView();
    showHint();
  };

  const startTour = (from?: number, instant = false) => {
    if (modeOf() === 'intro') setMode('tour');
    if (tour.state === 'idle') app.airflow.beforeTour = app.airflow.on;
    stage.autoRotate = false;
    tour.start(from, instant);
  };

  /** Leave the tour and put the model back together. */
  const endTour = () => {
    tour.stop();
    hotspots.close();
    rig.setViewMode('normal');
    rig.setOverlay(false);
    rig.timeScale = 1;
    void rig.animateExplode(0);
    stage.homeActive = true;
    void stage.resetView();
  };

  return { setMode, hideHint, showHint, startExplore, startTour, endTour };
}
