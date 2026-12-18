import { fmtValue } from '../format';
import { tc, tx } from '../i18n';
import { t, type SpecDef } from '../types';
import type { App } from './context';
import { installDock, type DockApi } from './dock';
import { $, modeOf } from './dom';

export interface CardsApi {
  /** Step to the next (1) or previous (-1) information point; during the tour it steps the tour. */
  step(dir: 1 | -1): void;
  /** Copies the address of the current view (the URL hash state) and shows the "Copied" toast. */
  copyLink(): Promise<void>;
  /** Small confirmation near the top of the screen. */
  toast(message: string): void;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const icon = (d: string) => {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'ic');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  if (d.startsWith('<')) { svg.innerHTML = d; return svg; }
  const p = document.createElementNS(SVG_NS, 'path');
  p.setAttribute('d', d);
  svg.appendChild(p);
  return svg;
};

interface Card { extra: HTMLElement; prev: HTMLButtonElement; next: HTMLButtonElement; note: HTMLElement | null }

/**
 * The information card, on desktop docked beside the model (src/hotspots.ts places it) and on phones inside the bottom
 * sheet's Info tab. This module adds to both: previous / next arrows (and the arrow keys), the model facts of the
 * hotspot with their source, the call to action (product.json `cta`) and "copy link to this view".
 * It also installs the control dock (src/app/dock.ts) and puts it in `app.dock`.
 */
export function installCards(app: App): CardsApi {
  const { product, hotspots, tour } = app;
  app.dock = installDock(app) as DockApi;

  const step = (dir: 1 | -1) => {
    if (tour.state === 'active') { if (dir > 0) tour.next(); else tour.prev(); return; }
    const ids = hotspots.ids();
    const at = ids.indexOf(hotspots.openId ?? '');
    if (at < 0 || ids.length < 2) return;
    void hotspots.open(ids[(at + dir + ids.length) % ids.length]);
  };

  // ---- toast and copy -------------------------------------------------------------------------------
  const toastEl = $('toast');
  let toastTimer = 0;
  const toast = (message: string) => {
    toastEl.textContent = message;
    toastEl.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toastEl.classList.remove('on'), 1900);
  };
  const legacyCopy = (text: string) => {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove();
    return ok;
  };
  const copyLink = async () => {
    app.url.writeHash();
    // the hash is written 150 ms after a change: wait for it so the link carries the state on screen
    await new Promise((r) => setTimeout(r, 190));
    const url = location.href;
    let ok = false;
    try { await navigator.clipboard.writeText(url); ok = true; } catch { ok = legacyCopy(url); }
    toast(tc(ok ? 'copied' : 'copyFailed', app.lang));
  };

  // ---- the two card bodies (desktop panel, phone sheet) ------------------------------------------------
  const cards: Card[] = [];
  const mount = (root: HTMLElement): Card => {
    const nav = root.querySelector<HTMLElement>('.card-nav')!;
    const prev = document.createElement('button');
    const next = document.createElement('button');
    for (const [b, d, dir] of [[prev, 'M15 6l-6 6 6 6', -1], [next, 'M9 6l6 6-6 6', 1]] as const) {
      b.type = 'button';
      b.className = 'icon-btn card-step';
      b.appendChild(icon(d));
      b.addEventListener('click', () => step(dir));
    }
    prev.dataset.dir = 'prev';
    next.dataset.dir = 'next';
    nav.prepend(prev, next);
    const card = { extra: root.querySelector<HTMLElement>('.card-extra')!, prev, next, note: null } as Card;
    cards.push(card);
    return card;
  };
  mount($('hs-panel'));
  mount($('info-detail'));

  const specsOf = (id: string): SpecDef[] => (product.specs ?? []).filter((s) => !s.hotspot || s.hotspot === id);

  const buildSpecBlock = (specs: SpecDef[], real: boolean) => {
    const lang = app.lang;
    const box = document.createElement('div');
    box.className = real ? 'card-specs card-specs-real' : 'card-specs';
    const h = document.createElement('h4');
    // two unbreakable pieces ("REAL ENGINE ·" and the model name): in a narrow card the line breaks between them, never inside the title
    const lead = document.createElement('span');
    lead.className = 'lead';
    lead.textContent = `${tc(real ? 'realTitle' : 'specsTitle', lang)} ·`;
    const hint = document.createElement('span');
    hint.textContent = real ? tc('realName', lang) : tc('specsHint', lang);
    h.append(lead, ' ', hint);
    const dl = document.createElement('dl');
    dl.className = 'kv';
    for (const s of specs) {
      const row = document.createElement('div');
      const dt = document.createElement('dt'), dd = document.createElement('dd');
      dt.textContent = t(s.key, lang);
      dd.textContent = `${fmtValue(s.value, lang)}${s.unit ? ` ${s.unit}` : ''}`;
      dd.className = 'tabular';
      row.append(dt, dd);
      if (s.note) { const n = document.createElement('small'); n.className = 'kv-note'; n.textContent = t(s.note, lang); row.append(n); }
      dl.appendChild(row);
    }
    box.append(h, dl);
    // one source link per distinct source
    const seen = new Set<string>();
    for (const s of specs) {
      if (seen.has(s.source)) continue;
      seen.add(s.source);
      const a = document.createElement('a');
      a.className = 'card-src';
      a.href = s.source;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = s.sourceLabel ? t(s.sourceLabel, lang) : tc('specSource', lang);
      box.appendChild(a);
    }
    return box;
  };

  /** Model facts (counted in the 3D model) and, separately, figures of the real engine. */
  const buildSpecs = (specs: SpecDef[]): HTMLElement[] => {
    const model = specs.filter((s) => s.group !== 'real');
    const real = specs.filter((s) => s.group === 'real');
    return [...(model.length ? [buildSpecBlock(model, false)] : []), ...(real.length ? [buildSpecBlock(real, true)] : [])];
  };

  const buildActions = (card: Card) => {
    const lang = app.lang;
    const wrap = document.createElement('div');
    wrap.className = 'card-actions';
    const cta = product.cta;
    let note: HTMLElement | null = null; // a div, not a p: the card's own text is the only paragraph
    if (cta) {
      const a = document.createElement('a');
      a.className = 'btn cta sm card-cta';
      a.href = cta.href;
      a.textContent = t(cta.label, lang) || tc('ctaDefault', lang);
      if (cta.href.startsWith('#')) {
        // demo target: an honest inline note instead of a form that goes nowhere
        a.setAttribute('role', 'button');
        a.setAttribute('aria-expanded', 'false');
        note = document.createElement('div');
        note.className = 'card-note';
        note.hidden = true;
        note.textContent = tc('ctaDemo', lang);
        a.addEventListener('click', (e) => {
          e.preventDefault();
          note!.hidden = !note!.hidden;
          a.setAttribute('aria-expanded', String(!note!.hidden));
        });
      } else if (/^https?:/i.test(cta.href)) { a.target = '_blank'; a.rel = 'noopener noreferrer'; }
      wrap.appendChild(a);
    }
    const copy = document.createElement('button');
    copy.type = 'button';
    if (document.documentElement.dataset.embed === '1') {
      // an embed has no Share popover: the card keeps its plain Copy link
      copy.className = 'btn sm card-copy';
      copy.append(icon('M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1'), tc('copyLink', lang));
      copy.addEventListener('click', () => { void copyLink(); });
    } else {
      // one Share action: the card's button opens the same popover as the header (link, PNG, QR code)
      copy.className = 'btn sm card-share';
      copy.dataset.popoverFor = 'share';
      copy.setAttribute('aria-haspopup', 'dialog');
      copy.append(icon('<circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="6" r="2.5"/><circle cx="18" cy="18" r="2.5"/><path d="M8.2 10.8l7.6-3.6M8.2 13.2l7.6 3.6"/>'), tx('shareLabel', lang));
      copy.addEventListener('click', () => app.share?.toggleFrom(copy));
    }
    wrap.appendChild(copy);
    card.note = note;
    return { wrap, note };
  };

  const render = () => {
    const id = hotspots.openId;
    const lang = app.lang;
    for (const card of cards) {
      card.prev.setAttribute('aria-label', tc('cardPrev', lang));
      card.next.setAttribute('aria-label', tc('cardNext', lang));
      card.prev.title = `${tc('cardPrev', lang)} (←)`;
      card.next.title = `${tc('cardNext', lang)} (→)`;
      if (!id) { card.extra.replaceChildren(); continue; }
      const specs = specsOf(id);
      const { wrap, note } = buildActions(card);
      card.extra.replaceChildren(...buildSpecs(specs), wrap, ...(note ? [note] : []));
    }
  };
  // ---- focus: a step re-targets the card (it fades, its text swaps, the tour bar changes state); the pressed key keeps the keyboard ----
  // The pressed button (or, when it just became disabled at the end of the tour, its neighbour) takes the focus back as soon as it can hold it.
  const keepFocus = (btn: HTMLElement) => {
    const t0 = performance.now();
    const group = btn.parentElement;
    const tick = () => {
      const a = document.activeElement;
      const lost = !a || a === document.body || a === document.documentElement;
      if (!lost && !(group && group.contains(a))) return; // the focus is somewhere else on purpose (Tab, another control)
      if (lost) {
        const cands = [btn, ...(group ? [...group.querySelectorAll<HTMLButtonElement>('button')] : [])];
        for (const c of cands) { c.focus({ preventScroll: true }); if (document.activeElement === c) break; }
      }
      if (performance.now() - t0 < 2200) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  };
  document.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('.card-step, #tour-prev, #tour-next');
    if (b) keepFocus(b);
  });
  app.bus.on('hotspot', render);
  app.bus.on('lang', render);
  render();

  // ---- keyboard: left / right step through the information points (the tour has its own handler) ----------------
  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    if (!hotspots.openId || modeOf() !== 'free' || app.about.isOpen) return;
    if ((e.target as HTMLElement).closest('input, textarea, select, [role="tab"]')) return;
    e.preventDefault();
    step(e.key === 'ArrowRight' ? 1 : -1);
  });

  return { step, copyLink, toast };
}
