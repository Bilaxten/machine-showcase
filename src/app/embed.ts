import { tx } from '../i18n';
import { isViewMode, type Lang, type ViewMode } from '../types';
import type { App } from './context';

/**
 * Embed mode: `?embed=1` (or `#embed=1`) turns the page into a chrome-light viewer for an iframe. The options are read from the
 * query and the hash (the hash wins), checked against fixed lists and turned into plain values: no parameter text ever reaches
 * the DOM or a style sheet. Unknown or invalid values are ignored.
 *
 *   embed=1            switch on (anything else leaves the normal page)
 *   lang=en|tr         language
 *   accent=<hex>       accent colour, 3 or 6 hex digits, with or without `#`
 *   env=studio|hangar         environment the viewer opens in (wing, from older links, opens the hangar)
 *   airflow=0|1        airflow layer off / on (product default without it)
 *   view=normal|xray|casingoff
 *   tools=a,b,c        which tools the bar shows (DEFAULT_TOOLS without it)
 *   story=1            start the story automatically
 *   bg=transparent     no page background behind the canvas
 */
export const EMBED_TOOLS = ['explode', 'play', 'view', 'airflow', 'reset', 'tour', 'env', 'engine', 'story', 'dims', 'png', 'ar', 'lang', 'about', 'help'] as const;
export type EmbedTool = (typeof EMBED_TOOLS)[number];
/** The bar of an embed without a `tools` parameter. */
export const DEFAULT_TOOLS: readonly EmbedTool[] = ['explode', 'view', 'airflow', 'reset', 'tour', 'png'];

export interface EmbedConfig {
  lang?: Lang;
  /** `#rrggbb`, lower case. */
  accent?: string;
  env?: 'studio' | 'hangar';
  airflow?: boolean;
  view?: ViewMode;
  tools: ReadonlySet<EmbedTool>;
  story: boolean;
  transparent: boolean;
}

const HEX = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;

/** `#rrggbb` for a valid 3 or 6 digit hex colour, undefined otherwise. */
export function parseHex(v: string | null | undefined): string | undefined {
  const m = v && HEX.exec(v.trim());
  if (!m) return undefined;
  const d = m[1].toLowerCase();
  return `#${d.length === 3 ? [...d].map((c) => c + c).join('') : d}`;
}

/** The options of the page address, or null when it is not an embed. Pure: reads only the two strings it is given. */
export function parseEmbed(search: string, hash: string): EmbedConfig | null {
  const q = new URLSearchParams(search), h = new URLSearchParams(hash.replace(/^#/, ''));
  const get = (k: string) => h.get(k) ?? q.get(k);
  if (get('embed') !== '1') return null;
  const lang = get('lang');
  const env = get('env');
  const airflow = get('airflow');
  const view = get('view');
  const asked = (get('tools') ?? '').toLowerCase().split(',').map((s) => s.trim()).filter((s): s is EmbedTool => (EMBED_TOOLS as readonly string[]).includes(s));
  return {
    lang: lang === 'tr' || lang === 'en' ? lang : undefined,
    accent: parseHex(get('accent')),
    env: env === 'hangar' || env === 'wing' ? 'hangar' : env === 'studio' ? 'studio' : undefined,
    airflow: airflow === '1' ? true : airflow === '0' ? false : undefined,
    view: isViewMode(view) ? view : undefined,
    tools: new Set(asked.length ? asked : DEFAULT_TOOLS),
    story: get('story') === '1',
    transparent: get('bg') === 'transparent',
  };
}

/**
 * Before anything reads the address: marks the page as an embed (CSS hooks), sets the accent colour from the parsed numbers and
 * puts the state options (language, environment, airflow, view) into the hash, where the deep-link code already reads them.
 */
export function prepareEmbed(cfg: EmbedConfig): void {
  const root = document.documentElement;
  root.dataset.embed = '1';
  if (cfg.transparent) root.dataset.embedBg = 'transparent';
  if (cfg.accent) {
    const n = parseInt(cfg.accent.slice(1), 16);
    const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    root.style.setProperty('--accent', `rgb(${r} ${g} ${b})`);
    root.style.setProperty('--accent-fill', `rgb(${Math.round(r * 0.58)} ${Math.round(g * 0.58)} ${Math.round(b * 0.58)})`);
  }
  const p = new URLSearchParams(location.hash.replace(/^#/, ''));
  p.delete('embed');
  if (cfg.lang === 'tr') p.set('lang', 'tr');
  if (cfg.env === 'hangar') p.set('env', 'hangar');
  if (cfg.airflow !== undefined) p.set('airflow', cfg.airflow ? '1' : '0');
  if (cfg.view) p.set('view', cfg.view);
  const h = p.toString();
  history.replaceState(null, '', `${location.pathname}${location.search}${h ? `#${h}` : ''}`);
}

/** Dock and header elements of each tool (the ids the modules gave them). */
const ELEMENTS: Record<EmbedTool, string[]> = {
  explode: ['btn-explode', '.explode-group .slider'], play: ['btn-motion'], view: ['btn-view'], airflow: ['btn-airflow'], reset: ['btn-reset'],
  tour: ['btn-tour'], env: ['btn-env'], engine: ['btn-engine'], story: ['btn-story'], dims: ['btn-dims', '#dims', '#dims-caption'], png: ['btn-png'], ar: ['btn-ar'], lang: ['#controls .lang'],
  about: ['btn-about'], help: ['btn-help'],
};
/** Shortcut key of each tool: a disabled tool's key does nothing. */
const KEYS: Record<string, EmbedTool> = { e: 'explode', v: 'view', a: 'airflow', r: 'reset', t: 'tour', w: 'env', h: 'env', g: 'engine', m: 'dims', p: 'png', ' ': 'play', '?': 'help' };

/** After the modules are installed: hides the tools the address did not ask for (the story autostart is in main.ts, after the first frame). */
export function installEmbed(cfg: EmbedConfig): void {
  for (const tool of EMBED_TOOLS) {
    if (cfg.tools.has(tool)) continue;
    for (const sel of ELEMENTS[tool]) document.querySelector(sel.startsWith('#') || sel.startsWith('.') ? sel : `#${sel}`)?.setAttribute('data-embed-off', '');
  }
  // the Dimensions toggle sits in the engine row: without the engine tool its panel stays open with that one row (regimes and section hidden)
  if (cfg.tools.has('dims') && !cfg.tools.has('engine') && document.getElementById('btn-dims')) {
    for (const r of document.querySelectorAll('#engine-dock > .dock-row:not(#dock-tools)')) r.setAttribute('data-embed-off', '');
    document.getElementById('controls')?.setAttribute('data-eng', 'open');
  }
  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const tool = KEYS[e.key.length === 1 ? e.key.toLowerCase() : ''];
    if (tool && !cfg.tools.has(tool)) e.stopImmediatePropagation();
  }, true);
}

/** The header entry of the configurator ("Embed" / "Göm"): the dialog itself is a lazy chunk. */
export function installEmbedEntry(app: App): void {
  const btn = document.createElement('button');
  btn.type = 'button'; btn.id = 'btn-embed'; btn.className = 'btn tool';
  btn.setAttribute('aria-haspopup', 'dialog');
  btn.innerHTML = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 7l-5 5 5 5M16 7l5 5-5 5M14 5l-4 14"/></svg><span class="lbl"></span>';
  const paint = () => { const s = tx('embedBtn', app.lang); btn.querySelector('.lbl')!.textContent = s; btn.title = s; btn.setAttribute('aria-label', s); };
  paint();
  app.bus.on('lang', paint);
  let cfg: Promise<typeof import('./embedConfig')> | undefined;
  btn.addEventListener('click', () => { void (cfg ??= import('./embedConfig')).then((m) => m.openConfigurator(app, btn)); });
  document.querySelector('.top-actions')?.insertBefore(btn, document.getElementById('btn-about'));
}
