import { addLayer, isMobile, wireCollapsibles } from '../ui';
import type { App, ControlsApi } from './context';
import { $, modeOf } from './dom';

/** The control bar, the intro and tour buttons, the About modal and the keyboard shortcuts. */
export function installControls(app: App): ControlsApi {
  const { rig, stage, hotspots, tour, sheet, help, about, viewModes } = app;
  const { controls, slider, btnMotion, btnView, btnAirflow, btnReset, btnTour, btnExplode } = app.el;

  /**
   * One rule for every card: taking the machine apart (or putting it back) is about the whole of it, so an open card closes and
   * the whole machine comes into the frame. `refit`: nothing else is about to move the camera (the slider).
   */
  const closeForExplode = (refit: boolean) => {
    if (!hotspots.openId || tour.state === 'active') return;
    app.pinned = null;
    hotspots.close();
    hotspots.giveBack(false);
    if (refit) stage.refitWhole();
    app.parts.syncPartButtons();
    app.parts.restoreHighlight();
    if (isMobile() && sheet.open && sheet.tab === 'info') sheet.setOpen(false);
  };

  /** The explode button and the E key: play the full open (or the full close) through the same animation. */
  const toggleExplode = () => {
    closeForExplode(false);
    stage.prepareExplode();
    void rig.animateExplode(rig.explodeGoal > 0.5 ? 0 : 1);
    app.text.updateButtons();
  };
  /** One view-mode control: Full -> X-ray -> Casing off -> Full (only the modes this product has). */
  const cycleView = () => { rig.setViewMode(viewModes[(viewModes.indexOf(rig.viewMode) + 1) % viewModes.length]); hotspots.forget(); if (tour.state === 'idle' && !app.story.active) stage.refitWhole(); };
  const toggleMotion = () => { rig.playing = !rig.playing; app.text.updateButtons(); };
  /** One tour control: starts the tour; while a tour is open (running or paused) it restarts it at step 1. The popup's End tour closes it. */
  const toggleTour = () => { if (tour.state === 'idle' && !app.story.active) app.modes.startTour(); else app.modes.endTour(); };
  /** Reset: back to exactly the state Inspect opens in (view mode, airflow, explode 0, motion, default pose, nothing open, no tour). */
  const resetView = () => {
    app.pinned = null;
    hotspots.close();
    app.url.applyStart();
    if (app.airflow.has) void app.airflow.set(app.airflow.defaultOn);
    app.parts.syncPartButtons();
    app.parts.restoreHighlight();
    void stage.resetView();
  };

  // the value is read first: closing a card writes the slider back to the old amount
  slider.addEventListener('input', () => { const t = Number(slider.value) / 100; closeForExplode(true); rig.cancelExplode(); rig.setExplode(t); });
  // a close-up holds while the slider is dragged (the hand is on the slider); on release the camera eases back to the whole machine
  slider.addEventListener('change', () => stage.refitWhole());
  btnExplode.addEventListener('click', toggleExplode);
  btnMotion.addEventListener('click', toggleMotion);
  btnAirflow.addEventListener('click', () => app.airflow.toggle());
  btnReset.addEventListener('click', resetView);
  btnTour.addEventListener('click', toggleTour);
  btnMotion.hidden = !rig.hasAnimations;
  btnView.hidden = viewModes.length < 2;
  btnTour.hidden = tour.length === 0;
  controls.querySelector<HTMLElement>('.explode-group')!.hidden = !rig.hasExplode;

  $('btn-inspect').addEventListener('click', () => app.modes.startExplore());
  $('tour-prev').addEventListener('click', () => app.modes.guidedPrev());
  $('tour-next').addEventListener('click', () => app.modes.guidedNext());
  $('tour-exit').addEventListener('click', () => app.modes.endTour());
  $('tour-resume').addEventListener('click', () => app.modes.startTour());
  $('tour-dismiss').addEventListener('click', () => tour.stop());
  $('btn-about').addEventListener('click', () => { app.text.buildAbout(true); about.open(); });
  $('btn-about-sheet').addEventListener('click', () => { app.text.buildAbout(true); about.open(); });
  wireCollapsibles(() => app.framing.updateInsets());

  // ---- keyboard -----------------------------------------------------------------------------
  // Escape: the tour or story, an open card and the phone sheet are layers of the stack (src/ui.ts); popovers, dialogs and the bar's panels join it themselves
  addLayer(2, () => tour.state === 'active' || app.story.active || app.story.starting, () => app.modes.endTour());
  addLayer(1, () => !!hotspots.openId, () => hotspots.close(true));
  addLayer(0, () => isMobile() && sheet.open, () => sheet.setOpen(false));

  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const target = e.target as HTMLElement;
    const key = e.key;
    if (key === 'Escape') return; // one stack of layers (src/ui.ts) closes the top one
    if (about.isOpen || modeOf() === 'intro') return;
    const onControl = !!target.closest('button, input, a, [role="tab"]');
    if (key === ' ') { if (!onControl) { e.preventDefault(); toggleMotion(); } return; }
    if (key === 'ArrowRight' || key === 'ArrowLeft') {
      if (tour.state !== 'active' || target.closest('input, [role="tab"]')) return;
      e.preventDefault();
      if (key === 'ArrowRight') app.modes.guidedNext(); else app.modes.guidedPrev();
      return;
    }
    switch (key.toLowerCase()) {
      case 'e': if (rig.hasExplode) toggleExplode(); break;
      case 'v': if (viewModes.length > 1) cycleView(); break;
      case 'a': if (app.airflow.has) app.airflow.toggle(); break;
      case 'r': resetView(); break;
      case 't': if (tour.length) toggleTour(); break;
      case '?': help.toggle(); break;
    }
  });

  return { toggleExplode, cycleView, toggleMotion, toggleTour, resetView };
}
