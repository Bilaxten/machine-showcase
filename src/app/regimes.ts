import { tv } from '../i18n';
import { addLayer } from '../ui';
import { productLabel } from './labels';
import { t } from '../types';
import type { App, RegimesApi } from './context';

/** Share of the airflow lines that stay drawn at a regime's airflow speed (an idle engine moves less air). */
const densityOf = (airflowSpeed: number) => Math.min(1, 0.45 + 0.55 * airflowSpeed);

/**
 * Operating regimes (Idle / Cruise / Takeoff): a compact switch that scales the fan and spool rotation, the airflow speed and
 * density, and tints the hot section. Factors only: the model is a generic turbofan, so no rpm or thrust figures exist to show.
 * Also builds the "engine dock" the section slider joins.
 */
export function installRegimes(app: App): RegimesApi {
  const { product, rig, bus } = app;
  const list = product.regimes ?? [];

  // the engine panel: an expandable row of the control dock (above the bar, like the explode slider on phones); the dock
  // button below opens it. Regimes and the section slider live in it.
  const dock = document.createElement('div');
  dock.id = 'engine-dock';
  dock.setAttribute('role', 'group');
  app.el.controls.prepend(dock);
  const openPanel = (open: boolean) => {
    app.el.controls.dataset.eng = open ? 'open' : 'closed';
    app.dock.setPressed('engine', open);
    document.getElementById('btn-engine')?.setAttribute('aria-expanded', String(open));
    app.framing.updateInsets();
    app.framing.reframe();
  };
  app.dock.add({
    id: 'engine', key: 'G', order: 60,
    icon: '<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1"/>',
    label: { en: productLabel(product, 'engineBtn', 'en', tv('engineBtn', 'en')), tr: productLabel(product, 'engineBtn', 'tr', tv('engineBtn', 'tr')) },
    onClick: () => openPanel(app.el.controls.dataset.eng !== 'open'),
  });
  document.getElementById('btn-engine')?.setAttribute('aria-controls', 'engine-dock');
  openPanel(false);
  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.key.toLowerCase() !== 'g') return;
    if ((e.target as HTMLElement).closest('input, textarea') || document.body.dataset.mode === 'intro' || document.body.dataset.story === 'on') return;
    if (!document.getElementById('about')?.hidden) return;
    e.preventDefault();
    openPanel(app.el.controls.dataset.eng !== 'open');
  });

  // Escape closes this panel as it does the bar's others (src/ui.ts)
  addLayer(3, () => app.el.controls.dataset.eng === 'open', () => openPanel(false));

  let current: string | null = null;
  // the regime a product opens in: the one that leaves the part animations as authored (factor 1), else the first
  const home = list.find((r) => r.fanRpm === 1) ?? list[0];
  const buttons = new Map<string, HTMLButtonElement>();

  const row = document.createElement('div');
  row.className = 'dock-row';
  const label = document.createElement('span');
  label.className = 'dock-label';
  const seg = document.createElement('div');
  seg.className = 'seg';
  seg.setAttribute('role', 'group');
  row.append(label, seg);
  for (const def of list) {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.regime = def.id;
    b.setAttribute('aria-pressed', 'false');
    b.addEventListener('click', () => set(def.id));
    seg.append(b);
    buttons.set(def.id, b);
  }
  if (list.length) dock.append(row);

  const syncAirflow = () => {
    const def = list.find((r) => r.id === current);
    // the layer snaps to the regime it hears first and eases to every later one, so a switch that arrives with the layer (a story step) does not jump
    if (def) app.airflow.layer?.setRegime(def.airflowSpeed, densityOf(def.airflowSpeed));
  };

  const set = (id: string, instant = false) => {
    const def = list.find((r) => r.id === id);
    if (!def) return;
    const changed = current !== id;
    current = id;
    rig.setRegime(def.fanRpm, def.hotGlow, instant);
    app.airflow.layer?.setRegime(def.airflowSpeed, densityOf(def.airflowSpeed), instant);
    for (const [k, b] of buttons) b.setAttribute('aria-pressed', String(k === id));
    if (changed) { bus.emit('regime', id); app.url.writeHash(); }
  };

  const setText = () => {
    dock.setAttribute('aria-label', productLabel(product, 'engineControls', app.lang, tv('engineControls', app.lang)));
    label.textContent = tv('regimeLabel', app.lang);
    for (const def of list) buttons.get(def.id)!.textContent = t(def.label, app.lang);
  };
  setText();
  bus.on('lang', setText);
  // the airflow layer loads on its first switch-on: hand it the regime the moment it exists
  bus.on('airflow', () => syncAirflow());
  if (home) set(home.id, true);
  const reset = (instant = false) => { if (home) set(home.id, instant); };

  return {
    has: list.length > 0,
    get current() { return current; },
    /** Another regime than the one the product opens in: the link says which. */
    get changed() { return !!home && current !== home.id; },
    set,
    reset,
    syncAirflow,
    dock,
  };
}
