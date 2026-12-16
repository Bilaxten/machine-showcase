import { tv } from '../i18n';
import { ease, tween, type Tween } from '../motion';
import type { App, SectionApi } from './context';
import { readHash } from './dom';

/**
 * Live section cut: a slider moves a longitudinal plane (parallel to the engine axis) through the model. A cut along the
 * axis is the readable one for an engine: it shows the bypass duct around the core, the spool stack and the combustor
 * liner in one view, where a cross-cut would show only one ring at a time. It works with every view mode, the explode
 * amount and the airflow layer (their shaders use the same plane), and is kept in the URL (`#section=55`).
 */
export function installSection(app: App): SectionApi {
  const { rig, bus } = app;

  const row = document.createElement('div');
  row.className = 'dock-row';
  const label = document.createElement('label');
  label.className = 'dock-label';
  label.htmlFor = 'section';
  const input = document.createElement('input');
  input.type = 'range'; input.id = 'section'; input.min = '0'; input.max = '100'; input.step = '1'; input.value = '0';
  const out = document.createElement('output');
  out.className = 'tabular dock-out';
  out.htmlFor = 'section';
  row.append(label, input, out);
  app.regimes.dock.append(row);

  let value = 0;
  let move: Tween | undefined;

  const apply = (v: number, emit = true) => {
    value = v;
    rig.setSection(v);
    const pct = Math.round(v * 100);
    input.value = String(pct);
    input.style.setProperty('--p', `${pct}%`);
    out.textContent = pct === 0 ? tv('sectionOff', app.lang) : app.lang === 'tr' ? `%${pct}` : `${pct}%`;
    if (emit) { bus.emit('section', v); app.url.writeHash(); }
  };

  const set = async (to: number, instant = false) => {
    move?.cancel();
    to = Math.min(1, Math.max(0, to));
    if (instant || to === value) { apply(to); return; }
    const from = value;
    const tw = (move = tween(0.9, (e) => apply(from + (to - from) * e, false), ease.inOutCubic));
    await tw.done;
    if (move === tw) apply(to);
  };

  input.addEventListener('input', () => { move?.cancel(); apply(Number(input.value) / 100); });
  const setText = () => { label.textContent = tv('sectionLabel', app.lang); apply(value, false); };
  setText();
  bus.on('lang', setText);

  // a deep link carries the cut (#section=55)
  const fromHash = Number(readHash().get('section'));
  if (readHash().has('section') && Number.isFinite(fromHash)) apply(Math.min(1, Math.max(0, fromHash / 100)), false);

  return { get value() { return value; }, set };
}
