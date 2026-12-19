import { softIn } from '../motion';
import { isMobile } from '../ui';
import type { App } from './context';
import { $, modeOf } from './dom';

/**
 * Engine callbacks (rig, hotspots, tour) -> UI updates and bus events. This is the one place that listens to the engine;
 * features subscribe to `app.bus` instead of taking over these single-slot callbacks.
 */
export function installBridge(app: App) {
  const { rig, stage, hotspots, tour, sheet, bus } = app;
  const { body } = app.el;

  let tourWas = tour.state;
  tour.onStep = (step) => { if (step.airflow !== undefined) void app.airflow.set(step.airflow); };
  tour.onChange = () => {
    // a tour that turned the airflow on gives it back the way the visitor had it
    if (tourWas === 'active' && tour.state === 'idle' && app.airflow.on !== app.airflow.beforeTour) void app.airflow.set(app.airflow.beforeTour);
    tourWas = tour.state;
    if (tour.state === 'active') app.modes.setMode('tour');
    else if (modeOf() === 'tour' && !app.story?.active) app.modes.setMode('free');
    app.text.renderTour();
    app.text.updateButtons();
    app.url.writeHash();
    bus.emit('tour', tour.state);
  };

  rig.onExplodeChange = (t) => { stage.explodeFrame(t); app.framing.reframe(); app.text.updateButtons(); app.url.writeHash(); bus.emit('explode', t); };
  rig.onViewModeChange = (m) => { app.airflow.layer?.setMode(m); app.framing.reframe(); app.text.updateButtons(); app.url.writeHash(); bus.emit('viewMode', m); };
  // a portrait tablet cannot hold the parts list and the card beside the engine: the list folds while a card is open (as in the tour) and comes back
  const portraitTablet = matchMedia('(min-width: 721px) and (max-width: 1100px) and (orientation: portrait)');
  let foldedByCard = false;
  // an upright tablet starts Inspect with the list folded (its header stays: one tap opens it), so the model has the width; once, then it is the visitor's choice
  let startedFolded = false;
  app.bus.on('mode', (m) => {
    if (m !== 'free' || startedFolded || !portraitTablet.matches) return;
    startedFolded = true;
    const panel = app.el.partsPanel;
    if (panel.classList.contains('collapsed')) return;
    panel.classList.add('collapsed');
    panel.querySelector('.collapse')?.setAttribute('aria-expanded', 'false');
    app.framing.updateInsets();
  });
  const foldList = (open: boolean) => {
    const panel = app.el.partsPanel;
    if (open && portraitTablet.matches && !panel.classList.contains('collapsed')) {
      panel.classList.add('collapsed');
      panel.querySelector('.collapse')?.setAttribute('aria-expanded', 'false');
      foldedByCard = true;
    } else if (!open && foldedByCard) {
      panel.classList.remove('collapsed');
      panel.querySelector('.collapse')?.setAttribute('aria-expanded', 'true');
      foldedByCard = false;
    }
    app.framing.updateInsets();
  };
  hotspots.onChange = (id) => {
    foldList(!!id);
    app.text.updateButtons();
    app.url.writeHash();
    app.airflow.emphasize(id);
    body.dataset.hotspot = id ?? '';
    const wasHidden = $('info-detail').hidden;
    $('info-detail').hidden = !id;
    if (id) softIn($('info-detail'), wasHidden ? 220 : 160);
    $('info-default').hidden = !!id;
    if (id) app.parts.expandCategory(id);
    app.parts.syncPartButtons();
    if (isMobile()) {
      if (id) sheet.show('info', sheet.open && sheet.tab === 'info' ? sheet.snap : 'peek'); // every selection peeks the card up (stepping inside an open card keeps its height)
      else if (sheet.open && sheet.tab === 'info') sheet.setOpen(false);
    }
    bus.emit('hotspot', id);
  };
}
