import { tu } from '../i18n';
import { reducedMotion } from '../motion';
import { tn } from '../i18n2';
import type { ViewMode } from '../types';
import { productLabel } from './labels';
import type { App } from './context';
import { modeOf } from './dom';

const PULSE_KEY = 'showroom.inside.pulsed';
const LABEL = { normal: 'viewFull', xray: 'viewXray', casingoff: 'viewCasingoff' } as const;

/**
 * The view mode as an explicit 3-way segmented control (Normal / X-ray / Cutaway; only the modes the product has) in place of the
 * old cycling button. The separate "See inside" button is gone: X-ray is the way to see through the casing and carries its tip, and
 * it pulses once for a first-time visitor (reduced motion: a still accent ring). On phones the bar has a View button that swaps the
 * dock for the same three segments (src/app/dock.ts).
 */
export function installViewMode(app: App) {
  const { rig, bus, viewModes } = app;
  const group = app.el.btnView;
  const seg = group.querySelector<HTMLElement>('.view-seg')!;
  const buttons = [...seg.querySelectorAll<HTMLButtonElement>('button')];
  const canInside = viewModes.includes('xray');

  for (const b of buttons) {
    const mode = b.dataset.view as ViewMode;
    b.hidden = !viewModes.includes(mode);
    b.addEventListener('click', () => { rig.setViewMode(mode); app.hotspots.forget(); if (app.tour.state === 'idle' && !app.story.active) app.stage.refitWhole(); });
  }
  group.hidden = viewModes.length < 2;

  const unpulse = () => {
    try { localStorage.setItem(PULSE_KEY, '1'); } catch { /* private mode */ }
    group.classList.remove('pulse');
  };
  buttons.forEach((b) => b.addEventListener('click', unpulse));

  const paint = () => {
    const lang = app.lang;
    for (const b of buttons) {
      const mode = b.dataset.view as ViewMode;
      const text = tu(LABEL[mode], lang);
      b.querySelector('.lbl')!.textContent = text;
      b.setAttribute('aria-pressed', String(rig.viewMode === mode));
      // X-ray is the see-through view: its tip says so (a product words it itself, e.g. a pump: "the casing turns see-through")
      const tip = mode === 'xray' ? productLabel(app.product, 'seeInsideTip', lang, tn('seeInsideTip', lang)) : '';
      b.title = `${tu('viewLabel', lang)}: ${text} (V)${tip ? `. ${tip}` : ''}`;
    }
    seg.setAttribute('aria-label', tu('viewLabel', lang));
    group.dataset.view = rig.viewMode;
    const menu = document.getElementById('btn-viewmenu');
    if (menu) menu.setAttribute('aria-label', `${tu('viewLabel', lang)}: ${tu(LABEL[rig.viewMode], lang)}`);
  };
  paint();
  bus.on('viewMode', paint);
  bus.on('lang', paint);

  // one-time pulse on the way in: the first Inspect of a visitor who has never used a view segment (desktop and tablet; a phone has the labelled View button)
  const seen = () => { try { return localStorage.getItem(PULSE_KEY) === '1'; } catch { return false; } };
  const offer = () => {
    if (seen() || !canInside || rig.viewMode !== 'normal') return;
    group.classList.add('pulse');
    // two beats, then it rests; the flag is only set once it was used (or shown to the end)
    window.setTimeout(() => { group.classList.remove('pulse'); try { localStorage.setItem(PULSE_KEY, '1'); } catch { /* ok */ } }, reducedMotion() ? 4000 : 3600);
  };
  bus.on('mode', (m) => { if (m === 'free') window.setTimeout(offer, 900); });
  if (modeOf() === 'free') offer();
}
