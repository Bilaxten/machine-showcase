import { tx } from '../i18n';
import { t, type Lang } from '../types';
import { Modal } from '../ui';
import type { App } from './context';
import { DEFAULT_TOOLS, EMBED_TOOLS, type EmbedTool } from './embed';
import { baseSearch } from './peer';

/** What the dialog lets the visitor choose; the address and the snippet are built from it. */
interface Options {
  lang: Lang;
  accent?: string;
  env: 'studio' | 'hangar' | 'factory';
  airflow: boolean;
  tools: Set<EmbedTool>;
  story: boolean;
  transparent: boolean;
  w: number;
  h: number;
}

const SIZE = { w: [280, 1600], h: [200, 1200] } as const;
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const clamp = (v: number, [lo, hi]: readonly [number, number]) => Math.min(hi, Math.max(lo, Math.round(v) || lo));

/** The address of the embedded viewer: only the options that differ from the defaults. */
export function embedUrl(app: App, o: Options): string {
  const p = new URLSearchParams({ embed: '1' });
  // the product of this page, and the setup chosen on it (the configurator's code, read from the hash like any link's)
  const product = new URLSearchParams(baseSearch).get('product');
  if (product) p.set('product', app.product.id);
  const cfg = app.config?.code ? `#cfg=${app.config.code}` : '';
  if (o.lang !== 'en') p.set('lang', o.lang);
  if (o.accent) p.set('accent', o.accent.slice(1));
  if (o.env !== 'studio') p.set('env', o.env);
  if (app.airflow.has && o.airflow !== app.airflow.defaultOn) p.set('airflow', o.airflow ? '1' : '0');
  const tools = EMBED_TOOLS.filter((x) => o.tools.has(x));
  if (tools.join() !== DEFAULT_TOOLS.filter((x) => offered(app).includes(x)).join()) p.set('tools', tools.join(','));
  if (o.story) p.set('story', '1');
  if (o.transparent) p.set('bg', 'transparent');
  return `${location.origin}${location.pathname}?${p.toString().replace(/%2C/g, ',')}${cfg}`;
}

/** The copy-ready snippet. */
export function embedSnippet(app: App, o: Options): string {
  const title = `${tx('eFrameTitle', o.lang)}: ${t(app.product.title, o.lang)}`;
  return `<iframe src="${esc(embedUrl(app, o))}" width="${o.w}" height="${o.h}" style="border:0;max-width:100%" loading="lazy" allow="xr-spatial-tracking; fullscreen" title="${esc(title)}"></iframe>`;
}

/** The tools this product can show at all (no Tour button for a product without a tour, and so on). */
function offered(app: App): EmbedTool[] {
  const { rig, tour, viewModes } = app;
  const off: Partial<Record<EmbedTool, boolean>> = {
    explode: !rig.hasExplode, play: !rig.hasAnimations, view: viewModes.length < 2, airflow: !app.airflow.has, tour: !tour.length,
    env: !app.environment.has, engine: !app.regimes.has, story: !app.story.has, dims: !app.dimensions.has, ar: !app.product.ar,
  };
  return EMBED_TOOLS.filter((x) => !off[x]);
}

let dialog: { modal: Modal; open(): void } | undefined;

export function openConfigurator(app: App): void {
  dialog ??= build(app);
  dialog.open();
}

function build(app: App) {
  const lang = () => app.lang;
  const o: Options = {
    lang: app.lang, env: 'studio', airflow: app.airflow.defaultOn, tools: new Set(DEFAULT_TOOLS.filter((x) => offered(app).includes(x))),
    story: false, transparent: false, w: 600, h: 400,
  };

  const el = document.createElement('div');
  el.id = 'embed-config'; el.className = 'modal'; el.hidden = true;
  el.innerHTML = `
    <div class="modal-scrim" data-close></div>
    <div class="modal-card ecfg-card" role="dialog" aria-modal="true" aria-labelledby="ecfg-title" tabindex="-1">
      <div class="modal-head">
        <h2 id="ecfg-title"></h2>
        <button type="button" class="icon-btn" data-close><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
      </div>
      <div class="ecfg-body">
        <div class="ecfg-view">
          <h3 class="ecfg-h" data-r="ePreview"></h3>
          <div class="ecfg-stage"><div class="ecfg-scaler"><iframe class="ecfg-frame" title="" tabindex="-1" referrerpolicy="same-origin"></iframe></div></div>
          <h3 class="ecfg-h" data-r="eCode"></h3>
          <textarea class="ecfg-code" readonly rows="5" spellcheck="false"></textarea>
          <div class="ecfg-row"><button type="button" class="btn cta sm ecfg-copy"></button><p class="ecfg-note"><span data-r="eCredit"></span> <span data-r="eAllow"></span></p></div>
        </div>
        <div class="ecfg-opts">
          <h3 class="ecfg-h" data-r="eOptions"></h3>
          <div class="ecfg-field" data-f="lang"><span class="ecfg-label" data-r="eLang"></span><div class="seg" role="group"></div></div>
          <div class="ecfg-field" data-f="accent"><span class="ecfg-label" data-r="eAccent"></span><span class="ecfg-inline"><input type="color" class="ecfg-color" value="#2a8c5a" /><button type="button" class="btn cta sm ecfg-reset"></button></span></div>
          <div class="ecfg-field" data-f="env"><span class="ecfg-label" data-r="eEnv"></span><div class="seg" role="group"></div></div>
          <div class="ecfg-field" data-f="bg"><span class="ecfg-label" data-r="eBg"></span><div class="seg" role="group"></div></div>
          <label class="ecfg-check" data-f="airflow"><input type="checkbox" /><span data-r="eAirflow"></span></label>
          <label class="ecfg-check" data-f="story"><input type="checkbox" /><span data-r="eStory"></span></label>
          <fieldset class="ecfg-tools"><legend class="ecfg-label" data-r="eTools"></legend><div class="ecfg-toollist"></div></fieldset>
          <div class="ecfg-field" data-f="size"><span class="ecfg-label" data-r="eSize"></span>
            <span class="ecfg-inline"><label><span data-r="eWidth"></span><input type="number" class="ecfg-w" min="${SIZE.w[0]}" max="${SIZE.w[1]}" step="10" /></label><label><span data-r="eHeight"></span><input type="number" class="ecfg-h-in" min="${SIZE.h[0]}" max="${SIZE.h[1]}" step="10" /></label></span>
          </div>
        </div>
      </div>
    </div>`;
  document.body.append(el);
  const modal = new Modal(el);
  const $$ = <T extends HTMLElement>(s: string) => el.querySelector<T>(s)!;
  const frame = $$<HTMLIFrameElement>('.ecfg-frame'), scaler = $$('.ecfg-scaler'), stage = $$('.ecfg-stage');
  const code = $$<HTMLTextAreaElement>('.ecfg-code'), copy = $$<HTMLButtonElement>('.ecfg-copy');

  const segment = (host: HTMLElement, items: { id: string; label: () => string }[], get: () => string, set: (id: string) => void) => {
    for (const it of items) {
      const b = document.createElement('button');
      b.type = 'button'; b.dataset.v = it.id;
      b.addEventListener('click', () => { set(it.id); refresh(); });
      host.append(b);
    }
    return () => host.querySelectorAll('button').forEach((b, i) => { b.textContent = items[i].label(); b.setAttribute('aria-pressed', String(b.dataset.v === get())); });
  };
  const repaint: (() => void)[] = [];
  repaint.push(segment($$('[data-f=lang] .seg'), [{ id: 'en', label: () => 'EN' }, { id: 'tr', label: () => 'TR' }], () => o.lang, (v) => { o.lang = v as Lang; }));
  repaint.push(segment($$('[data-f=env] .seg'), [{ id: 'studio', label: () => tx('eStudio', lang()) }, ...(app.environment.room ? [{ id: app.environment.room, label: () => tx(app.environment.room === 'factory' ? 'eFactory' : 'eHangar', lang()) }] : [])], () => o.env, (v) => { o.env = v as Options['env']; }));
  repaint.push(segment($$('[data-f=bg] .seg'), [{ id: 'solid', label: () => tx('eBgSolid', lang()) }, { id: 'clear', label: () => tx('eBgClear', lang()) }], () => (o.transparent ? 'clear' : 'solid'), (v) => { o.transparent = v === 'clear'; }));
  $$('[data-f=env]').hidden = !app.environment.has;
  $$('[data-f=airflow]').hidden = !app.airflow.has;
  $$('[data-f=story]').hidden = !app.story.has;

  const color = $$<HTMLInputElement>('.ecfg-color');
  color.addEventListener('input', () => { o.accent = color.value.toLowerCase(); refresh(); });
  $$('.ecfg-reset').addEventListener('click', () => { o.accent = undefined; color.value = '#2a8c5a'; refresh(); });
  const air = $$<HTMLInputElement>('[data-f=airflow] input'), story = $$<HTMLInputElement>('[data-f=story] input');
  air.checked = o.airflow; air.addEventListener('change', () => { o.airflow = air.checked; refresh(); });
  story.addEventListener('change', () => { o.story = story.checked; refresh(); });

  const toolBoxes = new Map<EmbedTool, HTMLInputElement>();
  for (const id of offered(app)) {
    const l = document.createElement('label'); l.className = 'ecfg-check';
    const c = document.createElement('input'); c.type = 'checkbox'; c.value = id; c.checked = o.tools.has(id);
    c.addEventListener('change', () => { if (c.checked) o.tools.add(id); else o.tools.delete(id); refresh(); });
    const s = document.createElement('span');
    l.append(c, s); $$('.ecfg-toollist').append(l);
    toolBoxes.set(id, c);
    repaint.push(() => { s.textContent = tx(`tool_${id}` as const, lang()); });
  }

  const w = $$<HTMLInputElement>('.ecfg-w'), h = $$<HTMLInputElement>('.ecfg-h-in');
  w.value = String(o.w); h.value = String(o.h);
  const size = () => { o.w = clamp(Number(w.value), SIZE.w); o.h = clamp(Number(h.value), SIZE.h); refresh(false); };
  w.addEventListener('input', size); h.addEventListener('input', size);
  w.addEventListener('change', () => { w.value = String(o.w); }); h.addEventListener('change', () => { h.value = String(o.h); });

  /** Fits the preview to the free width while it keeps the real size the snippet gives (the embed lays itself out for that size). */
  const fit = () => {
    const k = Math.min(1, ((stage.clientWidth || o.w + 18) - 18) / o.w, (innerWidth <= 720 ? 220 : 300) / o.h);
    scaler.style.width = `${Math.round(o.w * k)}px`; scaler.style.height = `${Math.round(o.h * k)}px`;
    frame.style.width = `${o.w}px`; frame.style.height = `${o.h}px`; frame.style.transform = `scale(${k})`;
  };
  let timer = 0, shown = '';
  const refresh = (reload = true) => {
    const url = embedUrl(app, o);
    code.value = embedSnippet(app, o);
    fit();
    if (!reload || el.hidden) return;
    clearTimeout(timer);
    timer = window.setTimeout(() => { if (url !== shown) { shown = url; frame.src = url; } }, 350);
  };
  const paint = () => {
    $$('#ecfg-title').textContent = tx('embedTitle', lang());
    el.querySelectorAll<HTMLElement>('[data-r]').forEach((n) => { n.textContent = tx(n.dataset.r as Parameters<typeof tx>[0], lang()); });
    copy.textContent = tx('eCopy', lang());
    $$('.ecfg-reset').textContent = tx('eAccentReset', lang());
    frame.title = tx('ePreview', lang());
    for (const r of repaint) r();
    $$('.modal-head .icon-btn').setAttribute('aria-label', tx('embedBtn', lang()));
  };
  app.bus.on('lang', () => { paint(); refresh(false); });

  let copyTimer = 0;
  copy.addEventListener('click', async () => {
    let ok = false;
    try { await navigator.clipboard.writeText(code.value); ok = true; } catch {
      code.select();
      try { ok = document.execCommand('copy'); } catch { ok = false; }
    }
    copy.textContent = tx(ok ? 'eCopied' : 'eCopyFailed', lang());
    copy.dataset.state = ok ? 'copied' : 'failed';
    clearTimeout(copyTimer);
    copyTimer = window.setTimeout(() => { copy.textContent = tx('eCopy', lang()); delete copy.dataset.state; }, 2000);
  });
  code.addEventListener('focus', () => code.select());

  // keys typed in the dialog never reach the viewer's shortcuts
  el.addEventListener('keydown', (e) => e.stopPropagation());
  // closed by its buttons or by Escape (src/ui.ts): the preview unloads
  modal.onClose = () => { clearTimeout(timer); shown = ''; frame.removeAttribute('src'); };
  window.addEventListener('resize', fit);

  paint();
  return {
    modal,
    open() {
      o.lang = app.lang;
      paint();
      modal.open();
      const url = embedUrl(app, o);
      code.value = embedSnippet(app, o);
      fit();
      shown = url; frame.src = url;
    },
  };
}
