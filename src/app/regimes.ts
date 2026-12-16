import { tv } from '../i18n';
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

  const dock = document.createElement('div');
  dock.id = 'engine-dock';
  dock.setAttribute('role', 'group');
  document.body.append(dock);
  // sits under the header, whatever height the header has on this screen
  const place = () => { dock.style.top = `${Math.round(app.el.header.getBoundingClientRect().bottom + 10)}px`; };
  new ResizeObserver(place).observe(app.el.header);
  addEventListener('resize', place);
  place();

  let current: string | null = null;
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
    if (def) app.airflow.layer?.setRegime(def.airflowSpeed, densityOf(def.airflowSpeed), true);
  };

  const set = (id: string, instant = false) => {
    const def = list.find((r) => r.id === id);
    if (!def) return;
    const changed = current !== id;
    current = id;
    rig.setRegime(def.fanRpm, def.hotGlow, instant);
    app.airflow.layer?.setRegime(def.airflowSpeed, densityOf(def.airflowSpeed), instant);
    for (const [k, b] of buttons) b.setAttribute('aria-pressed', String(k === id));
    if (changed) bus.emit('regime', id);
  };

  const setText = () => {
    dock.setAttribute('aria-label', tv('engineControls', app.lang));
    label.textContent = tv('regimeLabel', app.lang);
    for (const def of list) buttons.get(def.id)!.textContent = t(def.label, app.lang);
  };
  setText();
  bus.on('lang', setText);
  // the airflow layer loads on its first switch-on: hand it the regime the moment it exists
  bus.on('airflow', () => syncAirflow());
  // the regime a product opens in: the one that leaves the part animations as authored (factor 1), else the first
  const home = list.find((r) => r.fanRpm === 1) ?? list[0];
  if (home) set(home.id, true);
  const reset = (instant = false) => { if (home) set(home.id, instant); };

  return {
    has: list.length > 0,
    get current() { return current; },
    set,
    reset,
    syncAirflow,
    dock,
  };
}
