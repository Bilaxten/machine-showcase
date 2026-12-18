import { tn } from '../i18n2';
import { tu } from '../i18n';
import { reducedMotion } from '../motion';
import type { ViewMode } from '../types';
import { productLabel } from './labels';
import type { App } from './context';
import { modeOf } from './dom';

const PULSE_KEY = 'showroom.inside.pulsed';
const LABEL = { normal: 'viewFull', xray: 'viewXray', casingoff: 'viewCasingoff' } as const;

/**
 * The view mode as an explicit 3-way segmented control (Normal / X-ray / Cutaway; only the modes the product has) in place of the
 * old cycling button, plus one "See inside" button next to it: X-ray with the airflow on. It shows only while the model is in
 * Normal, and pulses once for a first-time visitor (reduced motion: a still accent ring instead). On phones the bar has a View
 * button that swaps the dock for the same three segments (src/app/dock.ts).
 */
export function installViewMode(app: App) {
  const { rig, bus, viewModes } = app;
  const group = app.el.btnView;
  const seg = group.querySelector<HTMLElement>('.view-seg')!;
  const inside = document.getElementById('btn-inside') as HTMLButtonElement;
  const buttons = [...seg.querySelectorAll<HTMLButtonElement>('button')];
  const canInside = viewModes.includes('xray');

  for (const b of buttons) {
    const mode = b.dataset.view as ViewMode;
    b.hidden = !viewModes.includes(mode);
    b.addEventListener('click', () => rig.setViewMode(mode));
  }
  group.hidden = viewModes.length < 2;
  inside.hidden = !canInside;
  inside.addEventListener('click', () => {
    rig.setViewMode('xray');
    void app.airflow.set(true);
    unpulse();
  });

  const unpulse = () => {
    try { localStorage.setItem(PULSE_KEY, '1'); } catch { /* private mode */ }
    group.classList.remove('pulse');
    document.getElementById('btn-viewmenu')?.classList.remove('pulse');
  };
  buttons.forEach((b) => b.addEventListener('click', unpulse));

  const paint = () => {
    const lang = app.lang;
    for (const b of buttons) {
      const mode = b.dataset.view as ViewMode;
      const text = tu(LABEL[mode], lang);
      b.querySelector('.lbl')!.textContent = text;
      b.setAttribute('aria-pressed', String(rig.viewMode === mode));
      b.title = `${tu('viewLabel', lang)}: ${text} (V)`;
    }
    seg.setAttribute('aria-label', tu('viewLabel', lang));
    group.dataset.view = rig.viewMode;
    inside.querySelector('.lbl')!.textContent = tn('seeInside', lang);
    const tip = productLabel(app.product, 'seeInsideTip', lang, tn('seeInsideTip', lang));
    inside.title = tip;
    inside.setAttribute('aria-label', `${tn('seeInside', lang)}: ${tip}`);
    inside.hidden = !canInside || rig.viewMode !== 'normal';
    const menu = document.getElementById('btn-viewmenu');
    if (menu) menu.setAttribute('aria-label', `${tu('viewLabel', lang)}: ${tu(LABEL[rig.viewMode], lang)}`);
  };
  paint();
  bus.on('viewMode', paint);
  bus.on('lang', paint);

  // one-time pulse on the way in: the first Inspect of a visitor who has never used a view segment or See inside
  const seen = () => { try { return localStorage.getItem(PULSE_KEY) === '1'; } catch { return false; } };
  const offer = () => {
    if (seen() || !canInside || rig.viewMode !== 'normal') return;
    group.classList.add('pulse');
    document.getElementById('btn-viewmenu')?.classList.add('pulse');
    // two beats, then it rests; the flag is only set once it was used (or shown to the end)
    window.setTimeout(() => { group.classList.remove('pulse'); document.getElementById('btn-viewmenu')?.classList.remove('pulse'); try { localStorage.setItem(PULSE_KEY, '1'); } catch { /* ok */ } }, reducedMotion() ? 4000 : 3600);
  };
  bus.on('mode', (m) => { if (m === 'free') window.setTimeout(offer, 900); });
  if (modeOf() === 'free') offer();
}
