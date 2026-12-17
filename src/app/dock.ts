import { tc } from '../i18n';
import { t, type L } from '../types';
import { isMobile } from '../ui';
import type { App } from './context';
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

  // phone: the explode button opens or closes the slider row instead of running the full explode (the slider does the work)
  btnExplode.setAttribute('aria-controls', 'explode');
  btnExplode.addEventListener('click', (e) => {
    if (!isMobile()) return;
    e.stopImmediatePropagation();
    const open = controls.dataset.ex !== 'open';
    controls.dataset.ex = open ? 'open' : 'closed';
    btnExplode.setAttribute('aria-expanded', String(open));
  }, true);
  const syncExplode = () => {
    if (!isMobile()) { delete controls.dataset.ex; btnExplode.removeAttribute('aria-expanded'); }
    else if (!controls.dataset.ex) { controls.dataset.ex = 'closed'; btnExplode.setAttribute('aria-expanded', 'false'); }
  };

  // phone: the airflow legend lives in the bar (framing counts it); desktop: back to a floating label under the header
  const mq = window.matchMedia('(max-width: 720px)');
  const place = () => {
    if (mq.matches) controls.prepend(legend);
    else document.body.insertBefore(legend, controls);
    syncExplode();
  };
  mq.addEventListener('change', place);
  place();
  installTechWords(document.getElementById('about-body'));

  return api;
}
