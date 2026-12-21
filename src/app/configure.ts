import { tn } from '../i18n2';
import { t } from '../types';
import { isMobile } from '../ui';
import { configSummary, parseConfig, setChoice } from './configurator';
import type { App } from './context';
import { readHash } from './dom';

export interface ConfigureApi {
  /** Picks one choice live (no reload): the part swaps, the paint changes, the `cfg` code in the hash follows. */
  choose(optionId: string, choiceId: string): boolean;
  /** Back to the default configuration. */
  reset(): void;
  /** "7.5 kW · skid · green" in the current language. */
  summary(): string;
  /** Shows the Configure view (desktop: the left panel's Configure tab; phone: the sheet's Configure tab) or goes back to the parts. */
  show(on: boolean): void;
  readonly shown: boolean;
}

/**
 * Configure: a "Parts | Configure" tab pair in the left panel on desktop and tablet, a Configure tab of the bottom sheet on a phone
 * (only for a product with a `configurator`). The view has one segmented choice per option (product.json `configurator`: motor, base,
 * finish), the picked choice's detail line (the IEC frame note), a one-line summary with Reset, and "Request a quote for this setup".
 * A choice is applied live: the part swaps to the picked node (Rig.swapPart keeps the explode amount, the view mode and the selection),
 * the paint is recoloured, the hotspots, the framing and the dimension lines follow, and `#cfg=` in the address is rewritten (a
 * default choice leaves no trace). On a phone the pins step aside while the view is open (body[data-cfg='on'], src/ui3.css).
 */
export function installConfigure(app: App): ConfigureApi | undefined {
  const { product, rig, hotspots } = app;
  const def = product.configurator;
  const state = app.config;
  if (!def || !state) return undefined;

  const partsPanel = app.el.partsPanel;

  // the view: a panel like the parts panel (left on desktop and tablet), a tab panel of the sheet on a phone
  const el = document.createElement('aside');
  el.id = 'cfg-panel'; el.className = 'panel cfg-pane'; el.setAttribute('role', 'tabpanel'); el.setAttribute('aria-labelledby', 'tab-configure');
  const panelHead = document.createElement('div');
  panelHead.className = 'panel-head';
  const collapse = document.createElement('button');
  collapse.type = 'button'; collapse.className = 'collapse'; collapse.setAttribute('aria-expanded', 'true'); collapse.setAttribute('aria-controls', 'cfg-wrap');
  collapse.innerHTML = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
  const wrap = document.createElement('div');
  wrap.className = 'panel-wrap'; wrap.id = 'cfg-wrap';
  const inner = document.createElement('div');
  inner.className = 'panel-inner cfg-inner';
  wrap.append(inner);
  const body = document.createElement('div');
  body.className = 'cfg-body';
  const foot = document.createElement('div');
  foot.className = 'cfg-foot';
  const sumLabel = document.createElement('span');
  sumLabel.className = 'cfg-sum-label';
  const sum = document.createElement('p');
  sum.className = 'cfg-summary'; sum.id = 'cfg-summary'; sum.setAttribute('aria-live', 'polite');
  const reset = document.createElement('button');
  reset.type = 'button'; reset.className = 'cfg-reset';
  foot.append(sumLabel, sum, reset);
  const quoteBtn = document.createElement('button');
  quoteBtn.type = 'button'; quoteBtn.id = 'btn-quote-setup'; quoteBtn.className = 'btn cta fill cfg-quote';
  quoteBtn.dataset.popoverFor = 'quote'; quoteBtn.setAttribute('aria-haspopup', 'dialog');
  quoteBtn.addEventListener('click', () => app.quote?.activate(quoteBtn));
  const note = document.createElement('p');
  note.className = 'cfg-note';
  inner.append(body, foot, quoteBtn, note);

  // desktop and tablet: "Parts | Configure" tabs in the head of both panels (the sheet's own tabs do this on a phone)
  const tabSets: { parts: HTMLButtonElement; cfg: HTMLButtonElement }[] = [];
  const mkTabs = (): HTMLElement => {
    const list = document.createElement('div');
    list.className = 'ptabs'; list.setAttribute('role', 'tablist');
    const mk = (id: string, panel: string) => {
      const b = document.createElement('button');
      b.type = 'button'; b.setAttribute('role', 'tab'); b.id = id; b.setAttribute('aria-controls', panel);
      return b;
    };
    const set = { parts: mk(`ptab-parts-${tabSets.length}`, 'parts-panel'), cfg: mk(`ptab-cfg-${tabSets.length}`, 'cfg-panel') };
    // two equal tabs; Configure carries an icon (sliders) so it reads as the second thing to do, not as a grey label
    set.parts.innerHTML = '<span class="lbl"></span>';
    set.cfg.innerHTML = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/></svg><span class="lbl"></span>';
    set.parts.addEventListener('click', () => show(false));
    set.cfg.addEventListener('click', () => show(true));
    for (const b of [set.parts, set.cfg]) {
      b.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        const to = b === set.parts ? set.cfg : set.parts;
        to.focus(); to.click();
      });
    }
    list.append(set.parts, set.cfg);
    tabSets.push(set);
    return list;
  };
  const partsTabs = mkTabs(), cfgTabs = mkTabs();
  partsPanel.querySelector('.panel-head h2')?.replaceWith(partsTabs);
  panelHead.append(cfgTabs, collapse);
  el.append(panelHead, wrap);
  document.querySelector('.sheet-body')?.append(el);
  // one collapsed state for the left panel, whichever tab shows: the parts panel's own button does the work, the Configure panel mirrors it
  collapse.addEventListener('click', () => partsPanel.querySelector<HTMLButtonElement>('.collapse')?.click());
  const mirror = () => {
    const c = partsPanel.classList.contains('collapsed');
    el.classList.toggle('collapsed', c);
    collapse.setAttribute('aria-expanded', String(!c));
  };
  new MutationObserver(mirror).observe(partsPanel, { attributes: true, attributeFilter: ['class'] });

  // the first visit to a configurable product: one quiet line above the parts list says where the options are (once per browser)
  const HINT_KEY = 'showroom.cfghint.done';
  const hintEl = document.createElement('p');
  hintEl.className = 'cfg-hint'; hintEl.hidden = true;
  partsPanel.querySelector('.panel-inner')?.prepend(hintEl);
  const hintSeen = () => { try { return localStorage.getItem(HINT_KEY) === '1'; } catch { return false; } };
  const hintDone = () => { hintEl.hidden = true; try { localStorage.setItem(HINT_KEY, '1'); } catch { /* private mode: it shows again next time */ } };
  const hintShow = () => { if (hintSeen() || app.film || document.documentElement.dataset.embed === '1') return; hintEl.hidden = false; try { localStorage.setItem(HINT_KEY, '1'); } catch { /* ignore */ } };

  // the sheet's Configure tab (phone): shown only for a product that has options; it opens with all of its content showing
  const sheetTab = document.getElementById('tab-configure') as HTMLButtonElement;
  sheetTab.hidden = false;
  app.sheet.tabSnap.cfg = 'full';

  // one row per option: a label, the segmented choices, the picked choice's detail line
  interface Row { opt: (typeof def.options)[number]; label: HTMLElement; detail: HTMLElement; buttons: Map<string, HTMLButtonElement> }
  const rows: Row[] = def.options.map((opt) => {
    const wrap = document.createElement('div');
    wrap.className = 'cfg-opt';
    const label = document.createElement('div');
    label.className = 'cfg-label'; label.id = `cfg-label-${opt.id}`;
    const seg = document.createElement('div');
    seg.className = 'seg cfg-seg'; seg.setAttribute('role', 'radiogroup'); seg.setAttribute('aria-labelledby', label.id);
    seg.dataset.option = opt.id;
    const detail = document.createElement('p');
    detail.className = 'cfg-detail';
    const buttons = new Map<string, HTMLButtonElement>();
    for (const c of opt.choices) {
      const b = document.createElement('button');
      b.type = 'button'; b.setAttribute('role', 'radio'); b.dataset.choice = c.id;
      if (c.color) { const dot = document.createElement('i'); dot.className = 'cfg-dot'; dot.style.background = c.color; dot.setAttribute('aria-hidden', 'true'); b.append(dot); }
      const lbl = document.createElement('span'); lbl.className = 'lbl'; b.append(lbl);
      b.addEventListener('click', () => choose(opt.id, c.id));
      seg.append(b);
      buttons.set(c.id, b);
    }
    wrap.append(label, seg, detail);
    body.append(wrap);
    return { opt, label, detail, buttons };
  });

  const summary = () => configSummary(def, state.choices, app.lang);
  const isDefault = () => def.options.every((o) => state.choices[o.id] === o.default);

  const paint = () => {
    const lang = app.lang;
    el.setAttribute('aria-label', tn('configureLabel', lang));
    sheetTab.textContent = tn('tabConfigure', lang);
    for (const set of tabSets) { set.parts.querySelector('.lbl')!.textContent = tn('tabParts', lang); set.cfg.querySelector('.lbl')!.textContent = tn('tabConfigure', lang); }
    hintEl.textContent = tn('cfgHint', lang);
    quoteBtn.textContent = tn('quoteSetup', lang);
    sumLabel.textContent = tn('configureYours', lang);
    sum.textContent = summary();
    reset.textContent = tn('configureReset', lang);
    reset.disabled = isDefault();
    note.textContent = def.note ? t(def.note, lang) : '';
    note.hidden = !def.note;
    for (const r of rows) {
      r.label.textContent = t(r.opt.label, lang);
      for (const c of r.opt.choices) {
        const b = r.buttons.get(c.id)!;
        const on = state.choices[r.opt.id] === c.id;
        b.querySelector('.lbl')!.textContent = t(c.label, lang);
        b.setAttribute('aria-checked', String(on));
        b.setAttribute('aria-pressed', String(on)); // the segmented-control look keys off aria-pressed
        b.title = c.detail ? `${t(c.label, lang)}: ${t(c.detail, lang)}` : t(c.label, lang);
      }
      const picked = r.opt.choices.find((c) => c.id === state.choices[r.opt.id]);
      r.detail.textContent = picked?.detail ? t(picked.detail, lang) : '';
      r.detail.hidden = !picked?.detail;
    }
  };

  // ---- which view shows -----------------------------------------------------------------------------------------------------
  let desktopOn = false;
  const active = () => (isMobile() ? app.sheet.open && app.sheet.tab === 'cfg' : desktopOn);
  let last = false;
  const sync = () => {
    const on = active();
    if (on) document.body.dataset.cfg = 'on'; else delete document.body.dataset.cfg;
    for (const set of tabSets) {
      for (const [b, sel] of [[set.parts, !on], [set.cfg, on]] as const) { b.setAttribute('aria-selected', String(sel)); b.tabIndex = sel ? 0 : -1; }
    }
    if (on !== last) { last = on; window.setTimeout(() => { app.framing.updateInsets(); app.framing.reframe(); }, 40); }
  };
  const show = (on: boolean) => {
    if (on) hintDone();
    if (isMobile()) { if (on) app.sheet.show('cfg'); else if (app.sheet.tab === 'cfg') app.sheet.show('parts'); }
    else {
      desktopOn = on;
      // asking for Configure while the panel is folded (an upright tablet starts that way) opens it
      if (on && partsPanel.classList.contains('collapsed')) partsPanel.querySelector<HTMLButtonElement>('.collapse')?.click();
    }
    sync();
  };
  const prevChange = app.sheet.onChange;
  app.sheet.onChange = () => { prevChange?.(); sync(); };
  window.addEventListener('resize', sync);
  if (isMobile()) partsPanel.setAttribute('role', 'tabpanel'); // a tab panel on phones only (main.ts syncRoles keeps it so on every resize)

  const choose = (optionId: string, choiceId: string) => {
    if (!setChoice(state, product, rig, optionId, choiceId)) return false;
    hotspots.rebind();
    app.framing.invalidate();
    app.dimensions.refresh();
    app.url.writeHash();
    paint();
    app.bus.emit('config', state.code);
    return true;
  };
  const resetAll = () => { for (const o of def.options) choose(o.id, o.default); };
  reset.addEventListener('click', resetAll);

  // a pasted or edited link in the same tab (#cfg=m3b2f2) re-picks what differs
  window.addEventListener('hashchange', () => {
    const want = parseConfig(def, readHash().get('cfg'));
    for (const o of def.options) if (want[o.id] !== state.choices[o.id]) choose(o.id, want[o.id]);
  });

  app.bus.on('lang', paint);
  app.bus.on('mode', (m) => { if (m === 'intro') show(false); else if (m === 'free') hintShow(); });
  if (document.body.dataset.mode === 'free') hintShow();
  paint();
  sync();

  return { choose, reset: resetAll, summary, show, get shown() { return active(); } };
}
