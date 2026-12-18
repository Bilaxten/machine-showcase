import { isMobile, wireCollapsibles } from '../ui';
import type { App, ControlsApi } from './context';
import { $, modeOf } from './dom';

/** The control bar, the intro and tour buttons, the About modal and the keyboard shortcuts. */
export function installControls(app: App): ControlsApi {
  const { rig, stage, hotspots, tour, sheet, help, about, viewModes } = app;
  const { controls, slider, btnMotion, btnView, btnAirflow, btnReset, btnTour, btnExplode } = app.el;

  /** The explode button and the E key: play the full open (or the full close) through the same animation. */
  const toggleExplode = () => {
    void rig.animateExplode(rig.explodeGoal > 0.5 ? 0 : 1);
    app.text.updateButtons();
  };
  /** One view-mode control: Full -> X-ray -> Casing off -> Full (only the modes this product has). */
  const cycleView = () => rig.setViewMode(viewModes[(viewModes.indexOf(rig.viewMode) + 1) % viewModes.length]);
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

  slider.addEventListener('input', () => { rig.cancelExplode(); rig.setExplode(Number(slider.value) / 100); });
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
  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const target = e.target as HTMLElement;
    const key = e.key;
    if (key === 'Escape') {
      if (app.share?.isOpen) app.share.close(true);
      else if (help.isOpen) help.close(true);
      else if (about.isOpen) about.close();
      else if (tour.state === 'active' || app.story.active) app.modes.endTour();
      else if (hotspots.openId) hotspots.close();
      else if (isMobile() && sheet.open) sheet.setOpen(false);
      return;
    }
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
