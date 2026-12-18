import { tn } from '../i18n2';
import { Popover } from '../ui';
import { t } from '../types';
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
  readonly panel: Popover;
}

const ICON = '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>';

/**
 * Configure: a "Configure" button of the main bar opens a small panel with one segmented choice per option of the product
 * (product.json `configurator`: motor, base, finish), a one-line summary and a way back to the default. On a phone the button sits
 * in More and the panel opens as a bottom sheet (the same CSS as Share). A choice is applied live: the part swaps to the picked
 * node (Rig.swapPart keeps the explode amount, the view mode and the selection), the paint is recoloured, the hotspots, the
 * framing and the dimension lines follow, and `#cfg=` in the address is rewritten (a default choice leaves no trace).
 */
export function installConfigure(app: App): ConfigureApi | undefined {
  const { product, rig, hotspots } = app;
  const def = product.configurator;
  const state = app.config;
  if (!def || !state) return undefined;

  const el = document.createElement('div');
  el.id = 'cfg-panel'; el.className = 'popover cfg'; el.setAttribute('role', 'dialog'); el.hidden = true;
  el.dataset.sheet = 'phone';
  const title = document.createElement('h2');
  const x = document.createElement('button');
  x.type = 'button'; x.className = 'icon-btn share-x cfg-x';
  x.innerHTML = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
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
  const note = document.createElement('p');
  note.className = 'cfg-note';
  el.append(title, x, body, foot, note);
  document.body.append(el);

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
    title.textContent = tn('configureTitle', lang);
    el.setAttribute('aria-label', tn('configureLabel', lang));
    x.setAttribute('aria-label', tn('configureClose', lang));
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
    btn.setAttribute('aria-label', tn('configureLabel', lang));
  };

  // the bar button (a phone moves it into More with the other secondary tools)
  const btn = app.dock.add({ id: 'configure', icon: ICON, order: 5, label: { en: tn('configure', 'en'), tr: tn('configure', 'tr') }, onClick: () => undefined });
  btn.setAttribute('aria-haspopup', 'dialog'); btn.setAttribute('aria-expanded', 'false'); btn.setAttribute('aria-controls', 'cfg-panel');
  const pop = new Popover(el, btn);
  pop.width = 340;
  // the panel takes room from the model on a phone: the framing counts it, like the open engine row
  const open = pop.open.bind(pop), close = pop.close.bind(pop);
  const settle = () => { window.setTimeout(() => { app.framing.updateInsets(); app.framing.reframe(); }, 40); };
  pop.open = () => { open(); app.dock.setPressed('configure', true); paint(); settle(); };
  pop.close = (returnFocus = false) => { if (pop.isOpen) { close(returnFocus); app.dock.setPressed('configure', false); settle(); } };
  x.addEventListener('click', () => pop.close(true));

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
  app.bus.on('mode', (m) => { if (m === 'intro' && pop.isOpen) pop.close(); });
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && pop.isOpen && !e.defaultPrevented) pop.close(true); });
  paint();

  return { choose, reset: resetAll, summary, panel: pop };
}
