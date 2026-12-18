import '../../overview/fonts.css';
import './story.css';
import type { Early } from '../loader';
import type { Lang, Product } from '../types';
import { arcOf, type Beat } from './arc';
import { parseScrollMessage, READY_TYPE } from './messages';
import type { Insets, SceneApi } from './scene';
import { copyOf, quoteHref, quoteOf, t, ui, type Copy } from './text';

/**
 * The scroll story page (`/story/`, `?product=turbofan|pump-set`, `?lang=tr`). A tall page with one sticky canvas: the page scrolls
 * natively, the scene reads the scroll position and eases towards it. Embedded (`?embed=1&mode=scroll`) the host page owns the scroll
 * and posts the progress instead (messages.ts). Without WebGL the poster stays and the panels read on their own.
 */
const root = document.documentElement;
const q = new URLSearchParams(location.search), h = new URLSearchParams(location.hash.replace(/^#/, ''));
const get = (k: string) => h.get(k) ?? q.get(k);
const embed = get('embed') === '1';
const hosted = embed && get('mode') === 'scroll';
root.dataset.embed = embed ? '1' : '0';
root.dataset.mode = hosted ? 'scroll' : 'page';

/** Site root: the build base when it is absolute, else one level above /story/. */
const site = new URL(import.meta.env.BASE_URL.startsWith('.') ? '../' : import.meta.env.BASE_URL, document.baseURI).href;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const defaultLang = (): Lang => ((navigator.languages?.[0] ?? navigator.language ?? '').toLowerCase().startsWith('tr') ? 'tr' : 'en');
const smooth = (a: number, b: number, x: number) => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };

let progress = 0; // 0-1: the page's scroll, or the host's message
let scene: SceneApi | undefined;
let accepted = 0, rejected = 0;

// ---- the host's scroll message: listening starts at once, before anything is loaded ------------------------------------------
if (hosted) {
  window.addEventListener('message', (ev) => {
    const p = parseScrollMessage(ev.data, ev.source, window.parent);
    if (p === null) { rejected++; return; }
    accepted++;
    progress = p;
    scene?.setProgress(p);
    fade();
  });
  try { window.parent.postMessage({ type: READY_TYPE }, '*'); } catch { /* no parent to tell */ }
}

async function loadProduct(): Promise<Product> {
  const e = (window as unknown as { __early?: Early }).__early;
  const own = e && e.base === site ? e : undefined;
  let id = own?.id;
  let product = (await own?.product?.catch(() => undefined)) as Product | undefined;
  if (!product || !id) {
    id = q.get('product') ?? (await (await fetch(`${site}products/index.json`)).json() as { default: string }).default;
    product = (await (await fetch(`${site}products/${id}/product.json`)).json()) as Product;
  }
  product.id = id;
  return product;
}

const langOf = (): Lang => { const l = get('lang'); return l === 'tr' || l === 'en' ? l : defaultLang(); };

async function boot() {
  const product = await loadProduct();
  const beats = arcOf(product);
  let lang = langOf();
  const panels: HTMLElement[] = [];

  const el = (tag: string, cls?: string, text?: string) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };
  const openHref = () => `${site}${product.id === 'turbofan' ? '' : `?product=${product.id}`}#lang=${lang}`;

  // ---- text panels: real HTML, in reading order ------------------------------------------------------------------------------
  const build = () => {
    const host = $('beats');
    host.replaceChildren();
    panels.length = 0;
    beats.forEach((beat, i) => {
      const c: Copy = copyOf(product, beat, lang);
      const sec = el('section', 'beat');
      sec.dataset.side = beat.side < 0 ? 'left' : 'right';
      sec.dataset.beat = beat.id;
      const panel = el('div', 'panel');
      if (c.kicker) panel.append(el('p', 'kick', c.kicker));
      const head = el(i === 0 ? 'h1' : 'h2', undefined, c.h);
      head.id = `h-${i}`;
      sec.setAttribute('aria-labelledby', head.id);
      panel.append(head);
      for (const line of c.p) panel.append(el('p', undefined, line));
      if (c.parts?.length) { const ul = el('ul', 'parts'); for (const n of c.parts) ul.append(el('li', undefined, n)); panel.append(ul); }
      if (c.hint) panel.append(el('p', 'hint', c.hint));
      if (c.end) {
        sec.id = 'end';
        const acts = el('div', 'acts');
        const open = el('a', 'btn primary', ui('open', lang)) as HTMLAnchorElement;
        open.href = openHref();
        if (embed) { open.target = '_blank'; open.rel = 'noopener'; }
        acts.append(open);
        const qo = quoteOf(product, lang);
        const note = el('p', 'note');
        note.setAttribute('role', 'status');
        if (qo.demo) {
          const b = el('button', 'btn', qo.label) as HTMLButtonElement;
          b.type = 'button';
          b.addEventListener('click', () => { note.textContent = qo.note; });
          acts.append(b);
        } else {
          const a = el('a', 'btn', qo.label) as HTMLAnchorElement;
          a.href = quoteHref(product, lang, openHref());
          if (/^https?:/i.test(a.href)) { a.target = '_blank'; a.rel = 'noopener noreferrer'; }
          acts.append(a);
        }
        panel.append(acts, note);
      }
      sec.append(panel);
      host.append(sec);
      panels.push(sec);
    });
    // page chrome that speaks
    const title = t(product.title, lang);
    document.title = ui('title', lang, title);
    root.lang = lang;
    $('skip').textContent = ui('skip', lang);
    $('stage').setAttribute('aria-label', ui('stage', lang, title));
    for (const b of document.querySelectorAll<HTMLButtonElement>('.lang button')) b.setAttribute('aria-pressed', String(b.dataset.lang === lang));
    document.querySelector('.lang')?.setAttribute('aria-label', ui('lang', lang));
    const cr = $('credit');
    cr.replaceChildren();
    if (product.credit) {
      const a = el('a', undefined, t(product.credit.text, lang)) as HTMLAnchorElement;
      if (product.credit.url) { a.href = product.credit.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; }
      cr.append(a);
    }
    fade();
  };

  // ---- which panel shows how strongly -------------------------------------------------------------------------------------------
  let positions: number[] = beats.map((_, i) => i / Math.max(1, beats.length - 1));
  fade = () => {
    const vh = innerHeight, rm = reducedMotion();
    panels.forEach((sec, i) => {
      const panel = sec.firstElementChild as HTMLElement;
      let g: number;
      if (hosted) g = Math.abs(progress - positions[i]) * Math.max(1, beats.length - 1);
      else { const r = sec.getBoundingClientRect(); g = Math.abs(r.top + r.height / 2 - vh / 2) / Math.max(1, r.height); }
      // reduced motion: no fading with the scroll, every panel is plain text (the scene steps per panel)
      const o = rm && !hosted ? 1 : 1 - smooth(0.2, 0.5, g);
      panel.style.opacity = o.toFixed(3);
      if (hosted) { sec.style.visibility = o < 0.01 ? 'hidden' : 'visible'; sec.style.pointerEvents = o > 0.5 ? 'auto' : 'none'; }
    });
  };

  // ---- layout: where each beat's text sits and what is left for the machine -------------------------------------------------
  const bottomQuery = matchMedia('(max-width: 760px), (max-width: 1000px) and (orientation: portrait)');
  const measure = () => {
    const w = innerWidth, vh = innerHeight, bottom = bottomQuery.matches;
    root.dataset.layout = bottom ? 'bottom' : 'side';
    const top = embed ? 12 : 60;
    const free: Insets[] = beats.map((beat, i) => {
      const r = (panels[i].firstElementChild as HTMLElement).getBoundingClientRect();
      if (bottom) return { top, left: 0, right: 0, bottom: Math.min(vh * 0.6, r.height + 88) };
      const span = Math.min(w * 0.46, r.width + (parseFloat(getComputedStyle(panels[i]).paddingLeft) || 0) * 2 + 8);
      return { top, bottom: 0, left: beat.side < 0 ? span : 0, right: beat.side > 0 ? span : 0 };
    });
    if (hosted) positions = beats.map((_, i) => i / Math.max(1, beats.length - 1));
    else {
      const max = Math.max(1, document.documentElement.scrollHeight - vh);
      positions = panels.map((sec) => Math.min(1, Math.max(0, (sec.getBoundingClientRect().top + scrollY + sec.offsetHeight / 2 - vh / 2) / max)));
    }
    scene?.layout(positions, free, bottom || w / vh < 0.9);
    onScroll();
  };

  function onScroll() {
    if (!hosted) {
      const max = document.documentElement.scrollHeight - innerHeight;
      progress = max > 0 ? Math.min(1, Math.max(0, scrollY / max)) : 0;
      if (scrollY > 8) root.dataset.scrolled = '1';
      scene?.setProgress(progress);
    }
    fade();
  }

  build();
  if (!hosted) addEventListener('scroll', onScroll, { passive: true });
  addEventListener('resize', () => requestAnimationFrame(measure));
  matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', () => { scene?.setProgress(progress, true); fade(); });
  for (const b of document.querySelectorAll<HTMLButtonElement>('.lang button')) {
    b.addEventListener('click', () => {
      lang = b.dataset.lang === 'tr' ? 'tr' : 'en';
      const u = new URL(location.href); u.searchParams.set('lang', lang); u.hash = '';
      history.replaceState(null, '', u);
      build(); measure();
    });
  }
  if (document.fonts) void document.fonts.ready.then(measure); // the panels change height when the fonts arrive
  measure();

  window.__story = {
    info: () => ({ ...(scene?.info() ?? {}), progress, hosted, accepted, rejected, beats: beats.map((b: Beat) => b.id), positions, layout: root.dataset.layout, gl: document.body.dataset.gl ?? 'on' }),
    resetStats: () => scene?.resetStats(),
  };

  // ---- the 3D scene: after the text, so a page without WebGL (or a model that does not come) is a finished page ----------
  try {
    const early = (window as unknown as { __early?: Early }).__early;
    const { createScene } = await import('./scene');
    scene = await createScene($('gl'), product, site, early && early.base === site ? early : undefined, beats, () => { document.body.dataset.state = 'ready'; });
    scene.setProgress(progress, true);
    measure();
    const stageEl = $('stage');
    let onScreen = true;
    const sync = () => scene?.setActive(onScreen && !document.hidden);
    new IntersectionObserver((es) => { onScreen = es[es.length - 1].isIntersecting; sync(); }).observe(stageEl);
    document.addEventListener('visibilitychange', sync);
  } catch (err) {
    console.warn('story: 3D view not available, the poster stays', err);
    document.body.dataset.gl = 'off';
  }
}

let fade: () => void = () => undefined;

declare global { interface Window { __story?: { info(): Record<string, unknown>; resetStats(): void } } }

boot().catch((err) => { console.error(err); document.body.dataset.gl = 'off'; });
