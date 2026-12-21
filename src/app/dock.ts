import { tc } from '../i18n';
import { tn } from '../i18n2';
import { t, type L } from '../types';
import type { App } from './context';
import { PHONE_DOCK } from '../ui';
import { installTechWords } from './techWords';

/** One button of the control dock (the tool row of the control bar). */
export interface DockButtonDef {
  /** Becomes the element id: `btn-<id>`. */
  id: string;
  /** Inner SVG markup of a 24x24 stroke icon (paths, circles); stroke and size come from the `.ic` class. */
  icon: string;
  /** Tooltip, screen-reader name and (on desktop) the visible label. Both languages. */
  label: L;
  /** Shortcut shown in the tooltip; the module binds the key itself. */
  key?: string;
  /** Position in the row. Built-in buttons: Play 10, View 20, Airflow 30, Reset 40, Tour 50. Default 100 = after them. */
  order?: number;
  onClick: (ev: MouseEvent) => void;
}

export interface DockApi {
  /** The row that holds the tool buttons (`#controls .buttons`). */
  readonly el: HTMLElement;
  /** Adds a button. Labels follow the language switch; on phones the dock shows icons only (the label is the tooltip / aria name). */
  add(def: DockButtonDef): HTMLButtonElement;
  /** Pressed state (accent rule under the icon). */
  setPressed(id: string, on: boolean): void;
  /** Hides or shows a button of the dock (any `btn-<id>`, built-in or added). */
  setHidden(id: string, hidden: boolean): void;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * The control dock. Desktop: one bar (explode slider, tool buttons, language). Phone: one compact row of 44 px icon buttons;
 * the explode button expands the slider above the row; the airflow legend rides inside the bar (so the framing leaves room
 * for it) and gives way while an information card or the tour is open.
 */
export function installDock(app: App): DockApi {
  const { controls, btnExplode } = app.el;
  const row = controls.querySelector<HTMLElement>('.buttons')!;
  const legend = document.getElementById('airflow-legend')!;
  const added = new Map<string, { btn: HTMLButtonElement; def: DockButtonDef; lbl: HTMLElement }>();

  const labelOf = (def: DockButtonDef) => t(def.label, app.lang);
  const paint = (e: { btn: HTMLButtonElement; def: DockButtonDef; lbl: HTMLElement }) => {
    const text = labelOf(e.def);
    e.lbl.textContent = text;
    e.btn.title = e.def.key ? `${text} (${e.def.key})` : text;
    e.btn.setAttribute('aria-label', text);
  };

  const api: DockApi = {
    el: row,
    add(def) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = `btn-${def.id}`;
      btn.className = 'btn tool';
      if (def.key) btn.dataset.key = def.key;
      btn.style.order = String(def.order ?? 100);
      const svg = document.createElementNS(SVG_NS, 'svg');
      svg.setAttribute('class', 'ic');
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('aria-hidden', 'true');
      svg.innerHTML = def.icon;
      const lbl = document.createElement('span');
      lbl.className = 'lbl';
      btn.append(svg, lbl);
      btn.addEventListener('click', def.onClick);
      row.appendChild(btn);
      const entry = { btn, def, lbl };
      added.set(def.id, entry);
      paint(entry);
      return btn;
    },
    setPressed(id, on) { document.getElementById(`btn-${id}`)?.setAttribute('aria-pressed', String(on)); },
    setHidden(id, hidden) { const b = document.getElementById(`btn-${id}`); if (b) b.hidden = hidden; },
  };
  app.bus.on('lang', () => { for (const e of added.values()) paint(e); controls.setAttribute('aria-label', tc('dockLabel', app.lang)); });
  controls.setAttribute('role', 'group');
  controls.setAttribute('aria-label', tc('dockLabel', app.lang));

  // ---- phone: five labelled buttons (Explode, View, Tour, Dimensions, More); Explode and View swap the dock in place for a scrub / segments + Done.
  // ---- desktop: one calm bar (slider, view, flow, dimensions, tour) and a More button that holds the rare tools, each with its word ----
  const mq = window.matchMedia(PHONE_DOCK);
  const narrow = window.matchMedia('(max-width: 720px)');
  const isEmbed = document.documentElement.dataset.embed === '1';
  const root = document.documentElement;
  type Panel = '' | 'explode' | 'view' | 'more';
  const svg = (inner: string) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${inner}</svg>`;
  const mkBtn = (id: string, icon: string, cls = 'btn tool') => {
    const b = document.createElement('button');
    b.type = 'button'; b.id = id; b.className = cls;
    b.innerHTML = `${svg(icon)}<span class="lbl"></span>`;
    return b;
  };
  const rowEl = controls.querySelector<HTMLElement>('.row')!;
  const langEl = controls.querySelector<HTMLElement>('.lang')!;
  const topActions = document.querySelector<HTMLElement>('#top .top-actions');
  const btnViewMenu = mkBtn('btn-viewmenu', '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5L12 12l8-4.5M12 12v9" stroke-dasharray="2 2.4"/>');
  btnViewMenu.style.order = '20';
  btnViewMenu.setAttribute('aria-controls', 'view-seg');
  btnViewMenu.hidden = app.viewModes.length < 2;
  const btnMore = mkBtn('btn-more', '<circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/>');
  btnMore.style.order = '999';
  btnMore.setAttribute('aria-controls', 'more-panel');
  btnMore.setAttribute('aria-haspopup', 'true');
  const btnDone = document.createElement('button');
  btnDone.type = 'button'; btnDone.id = 'btn-panel-done'; btnDone.className = 'btn tool done';
  const morePanel = document.createElement('div');
  morePanel.id = 'more-panel'; morePanel.setAttribute('role', 'group'); morePanel.hidden = true;
  row.append(btnViewMenu, btnMore);
  rowEl.append(btnDone);
  controls.append(morePanel);

  /** What stays in the bar. The rest (the secondary tools and the language switch on a phone) lives in the More group. */
  const PRIMARY_PHONE = new Set(['btn-viewmenu', 'btn-tour', 'btn-dims', 'btn-more']);
  const PRIMARY_DESK = new Set(['btn-airflow', 'btn-tour', 'btn-dims', 'btn-more']);
  // About and Help are one menu (the header's Help button on desktop); on a phone it is an item of More that opens the same menu as a sheet
  const helpMore = mkBtn('btn-help-more', '<circle cx="12" cy="12" r="9"/><path d="M9.6 9.4a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1.1.9-1.1 1.7M12 17h.01"/>');
  helpMore.setAttribute('aria-haspopup', 'dialog'); helpMore.dataset.popoverFor = 'help';
  helpMore.style.order = '1000';
  helpMore.hidden = isEmbed || !document.getElementById('help');
  morePanel.append(helpMore);
  const syncMore = () => {
    const phone = mq.matches;
    root.dataset.dock = phone ? 'phone' : 'desk';
    // an embed keeps its own bar on a wide window: nothing moves there
    const group = phone || !isEmbed;
    const primary = phone ? PRIMARY_PHONE : PRIMARY_DESK;
    for (const el of [...row.children, ...morePanel.children] as HTMLElement[]) {
      if (!(el instanceof HTMLButtonElement) || el === helpMore || el.id === 'btn-more' || primary.has(el.id)) continue;
      const to = group ? morePanel : row;
      if (el.parentElement !== to) to.append(el);
    }
    // primary buttons that a phone moved away come back to the bar
    for (const el of [...morePanel.children] as HTMLElement[]) if (el instanceof HTMLButtonElement && primary.has(el.id) && el.id !== 'btn-more') row.append(el);
    // the language switch: a phone keeps it in More, the desktop header holds it left of Share, an embed keeps it in its bar
    const langTo = phone ? morePanel : isEmbed || !topActions ? rowEl : topActions;
    if (langEl.parentElement !== langTo) { if (langTo === topActions) topActions!.prepend(langEl); else langTo.append(langEl); }
    btnMore.hidden = !group;
  };
  new MutationObserver(syncMore).observe(row, { childList: true });
  helpMore.addEventListener('click', () => { setPanel(''); app.help.toggleFrom(helpMore); });

  const setPanel = (p: Panel) => {
    if (!mq.matches && (p === 'explode' || p === 'view' || (p === 'more' && isEmbed))) p = '';
    if (p) controls.dataset.panel = p; else delete controls.dataset.panel;
    btnExplode.setAttribute('aria-expanded', String(p === 'explode'));
    btnViewMenu.setAttribute('aria-expanded', String(p === 'view'));
    btnMore.setAttribute('aria-expanded', String(p === 'more'));
    btnMore.setAttribute('aria-pressed', String(p === 'more'));
    morePanel.hidden = p !== 'more';
  };
  const panelOf = () => (controls.dataset.panel ?? '') as Panel;
  btnExplode.setAttribute('aria-controls', 'explode');
  btnExplode.addEventListener('click', (e) => {
    if (!mq.matches) return;
    e.stopImmediatePropagation();
    setPanel(panelOf() === 'explode' ? '' : 'explode');
  }, true);
  btnViewMenu.addEventListener('click', () => setPanel(panelOf() === 'view' ? '' : 'view'));
  btnMore.addEventListener('click', () => setPanel(panelOf() === 'more' ? '' : 'more'));
  btnDone.addEventListener('click', () => setPanel(''));
  // a pick in the More group closes it (the language switch stays open: the labels change under the finger)
  morePanel.addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest('button'); if (b && !b.closest('.lang') && (b.id !== 'btn-engine' || !mq.matches)) window.setTimeout(() => setPanel(''), 120); });
  document.addEventListener('pointerdown', (e) => {
    if (panelOf() !== 'more') return;
    const t = e.target as HTMLElement | null;
    if (!morePanel.contains(t) && !btnMore.contains(t)) setPanel('');
  });
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && panelOf() && !e.defaultPrevented) setPanel(''); });
  const paintPhone = () => {
    const lang = app.lang;
    btnViewMenu.querySelector('.lbl')!.textContent = tn('viewShort', lang);
    btnMore.querySelector('.lbl')!.textContent = tn('more', lang);
    btnMore.title = tn('moreLabel', lang);
    btnMore.setAttribute('aria-label', tn('moreLabel', lang));
    btnDone.textContent = tn('done', lang);
    morePanel.setAttribute('aria-label', tn('moreLabel', lang));
    { const s = tn('helpAbout', lang); helpMore.querySelector('.lbl')!.textContent = s; helpMore.setAttribute('aria-label', s); }
  };
  paintPhone();
  app.bus.on('lang', paintPhone);
  // a tour or a selection takes the dock's attention: panels fold
  app.bus.on('mode', (m) => { if (m === 'tour') setPanel(''); place(); });

  // phone: the airflow legend lives in the bar (framing counts it); desktop: back to a floating label under the header
  const place = () => {
    // a phone's tour hides the bar, so the legend steps out of it and rides above the tour bar (src/ui3.css)
    if (narrow.matches && document.body.dataset.mode !== 'tour') controls.prepend(legend);
    else document.body.insertBefore(legend, controls);
    syncMore();
    setPanel(panelOf());
  };
  mq.addEventListener('change', place);
  narrow.addEventListener('change', place);
  place();
  installTechWords(document.getElementById('about-body'));

  return api;
}
