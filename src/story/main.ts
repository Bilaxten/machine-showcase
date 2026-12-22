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
          // the answer makes the panel taller: the machine gives it room, and the page stays where it is (overflow-anchor, story.css)
          b.addEventListener('click', () => { note.textContent = qo.note; remeasure(); });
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
  const presence: number[] = beats.map(() => 0);
  fade = () => {
    const vh = innerHeight, rm = reducedMotion();
    // the phone box is the same for every panel in this pass: worked out once here, not once per panel
    const phoneBox = root.dataset.layout === 'bottom' && scene ? scene.box() : undefined;
    panels.forEach((sec, i) => {
      const panel = sec.firstElementChild as HTMLElement;
      let g: number;
      if (hosted) g = Math.abs(progress - positions[i]) * Math.max(1, beats.length - 1);
      else { const r = sec.getBoundingClientRect(); g = Math.abs(r.top + r.height / 2 - vh / 2) / Math.max(1, r.height); }
      // reduced motion: no fading with the scroll, every panel is plain text (the scene steps per panel)
      let o = rm && !hosted ? 1 : 1 - smooth(0.2, 0.5, g);
      // a panel is gone before it reaches the header (logo, language) or the credit line: text never overlaps them
      if (!hosted && !rm) {
        const r = panel.getBoundingClientRect();
        // where the panel rests when its own chapter is on screen: nothing fades a panel that is at (or near) that place, so every chapter reads in full at rest on any screen
        const rest = root.dataset.layout === 'bottom' ? vh - 96 - vh * 0.05 - r.height : (vh - r.height) / 2;
        const top = Math.min(132, rest - 8), low = Math.max(vh - 62, rest + r.height + 8);
        o *= smooth(top - 70, top, r.top) * smooth(low + 36, low, r.bottom);
        // phone: the text sits under the machine, so it is gone before its top reaches the machine's free area
        if (phoneBox && phoneBox.b > 0 && phoneBox.b < vh) { const b = Math.min(phoneBox.b + 28, rest - 8); o *= smooth(b - 32, b, r.top); }
      }
      presence[i] = o;
      panel.style.opacity = o.toFixed(3);
      if (hosted) { sec.style.visibility = o < 0.01 ? 'hidden' : 'visible'; sec.style.pointerEvents = o > 0.5 ? 'auto' : 'none'; }
    });
    drawMarks();
  };

  // ---- the named parts tied to the model: a thin leader from each name to its part (wide screens), numbered dots on the parts (phone) ----
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.id = 'marks';
  svg.setAttribute('aria-hidden', 'true');
  $('stage').append(svg);
  const mk = (tag: string, attrs: Record<string, string> = {}, parent: Element = svg) => { const n = document.createElementNS(NS, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); parent.append(n); return n; };
  const litAt = beats.findIndex((bt) => bt.lit.length > 0);
  const litIds = litAt >= 0 ? beats[litAt].lit : [];
  const marks = litIds.map((_, k) => {
    const g = mk('g'), line = mk('line', { class: 'ld' }, g), dot = mk('circle', { class: 'dt', r: '3.5' }, g), label = mk('text', { class: 'lb', 'dominant-baseline': 'middle' }, g), badge = mk('g', { class: 'bd' }, g);
    mk('circle', { r: '11' }, badge);
    const txt = mk('text', { 'text-anchor': 'middle', 'dominant-baseline': 'central' }, badge);
    txt.textContent = String(k + 1);
    return { g, line, dot, label, badge };
  });
  const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
  /** A row (0 = top) for each label: the fewest rows in which no two labels touch and no leader (it runs down from its label's row) passes through a label. */
  function rowsOf(ids: number[], touch: (a: number, b: number) => boolean, under: (a: number, b: number) => boolean): number[] {
    const n = ids.length, rows = ids.map(() => 0);
    const fits = (i: number) => {
      for (let j = 0; j < i; j++) {
        const a = ids[i], b = ids[j];
        if (rows[i] === rows[j] ? touch(a, b) : rows[i] > rows[j] ? under(a, b) : under(b, a)) return false;
      }
      return true;
    };
    const place = (i: number, max: number): boolean => {
      if (i === n) return true;
      for (rows[i] = 0; rows[i] <= max; rows[i]++) if (fits(i) && place(i + 1, max)) return true;
      return false;
    };
    for (let max = 0; max < n; max++) if (place(0, max)) return rows;
    return ids.map((_, i) => i);
  }
  function drawMarks() {
    if (!marks.length) return;
    const st = scene?.state();
    const bottom = root.dataset.layout === 'bottom';
    // one after the other as the scroll advances; with reduced motion all at once, on the panel's own step
    const w = !st ? 0 : reducedMotion() ? (st.near === litAt ? 1 : 0) : smooth(0.08, 0.35, presence[litAt]) * smooth(0.4, 0.8, st.explode);
    const lis = panels[litAt]?.querySelectorAll<HTMLElement>('.parts li');
    const rs = marks.map((_, k) => clamp01((w - k * 0.16) / 0.34)); // one by one, all drawn once the panel is a third in
    const pts = marks.map((_, k) => (rs[k] > 0 ? scene?.anchor(litIds[k]) ?? null : null));
    const ok = pts.map((pt) => !!pt && pt.x >= 8 && pt.x <= innerWidth - 8 && pt.y >= 8 && pt.y <= innerHeight - 8);
    // wide screens: a label row above the machine, a straight leader down from each label to its part. Labels run left to right; a label
    // that would sit on the previous one drops one row lower (closer to the machine), so no leader ever crosses a label or another leader.
    // A label without room on its right goes to the left of its leader, over the leaders before it: then it sits above those instead.
    const rowOf: number[] = [], flip: boolean[] = [];
    let rowsUsed = 0;
    if (!bottom) {
      const span: [number, number][] = [];
      const shown = marks.map((_, k) => k).filter((k) => ok[k]);
      for (const k of shown) {
        const name = lis?.[k]?.textContent ?? '';
        const lb = marks[k].label as SVGTextElement;
        if (lb.textContent !== name) lb.textContent = name;
        const w = lb.getComputedTextLength() || name.length * 7.5, x = pts[k]!.x;
        flip[k] = x + 8 + w > innerWidth - 16;
        span[k] = flip[k] ? [x - 8 - w, x - 8] : [x + 8, x + 8 + w];
      }
      rowsOf(shown, (p, q) => span[p][0] < span[q][1] + 12 && span[q][0] < span[p][1] + 12, (p, q) => pts[q]!.x > span[p][0] - 6 && pts[q]!.x < span[p][1] + 6)
        .forEach((row, i) => { rowOf[shown[i]] = row; rowsUsed = Math.max(rowsUsed, row + 1); });
    }
    // the machine's box is only measured while a label is drawn: it walks every surface point, and this runs in each frame and each scroll event
    const rowGap = 26, rowTop = !rowsUsed ? 84 : Math.max(84, (scene?.box().t ?? 200) - 34 - rowGap * Math.max(0, rowsUsed - 1));
    marks.forEach((m, k) => {
      const r = rs[k], pt = pts[k];
      if (!pt || !ok[k]) { m.g.setAttribute('display', 'none'); return; }
      m.g.removeAttribute('display');
      const bd = m.badge as SVGGElement, line = m.line as SVGLineElement, dot = m.dot as SVGCircleElement, lb = m.label as SVGTextElement;
      bd.setAttribute('display', bottom ? 'inline' : 'none');
      for (const n of [line, dot, lb]) n.setAttribute('display', bottom ? 'none' : 'inline');
      if (bottom) { bd.setAttribute('transform', `translate(${pt.x.toFixed(1)} ${pt.y.toFixed(1)}) scale(${(0.6 + 0.4 * r).toFixed(3)})`); bd.style.opacity = r.toFixed(3); return; }
      const y1 = rowTop + rowGap * (rowOf[k] ?? 0), len = Math.max(1, pt.y - y1);
      line.setAttribute('x1', pt.x.toFixed(1)); line.setAttribute('x2', pt.x.toFixed(1)); line.setAttribute('y1', y1.toFixed(1)); line.setAttribute('y2', pt.y.toFixed(1));
      line.style.strokeDasharray = `${(len * r).toFixed(1)} ${len.toFixed(1)}`;
      lb.setAttribute('x', (pt.x + (flip[k] ? -8 : 8)).toFixed(1)); lb.setAttribute('y', y1.toFixed(1)); lb.setAttribute('text-anchor', flip[k] ? 'end' : 'start');
      lb.style.opacity = smooth(0, 0.5, r).toFixed(3);
      dot.setAttribute('cx', pt.x.toFixed(1)); dot.setAttribute('cy', pt.y.toFixed(1));
      dot.style.opacity = smooth(0.8, 1, r).toFixed(3);
    });
  }

  // ---- layout: where each beat's text sits and what is left for the machine -------------------------------------------------
  const bottomQuery = matchMedia('(max-width: 760px), (max-width: 1000px) and (orientation: portrait)');
  const measure = () => {
    const w = innerWidth, vh = innerHeight, bottom = bottomQuery.matches;
    root.dataset.layout = bottom ? 'bottom' : 'side';
    const top = embed ? 12 : 60;
    const free: Insets[] = beats.map((beat, i) => {
      const r = (panels[i].firstElementChild as HTMLElement).getBoundingClientRect();
      if (bottom) return { top, left: 0, right: 0, bottom: Math.min(vh * 0.66, r.height + (i === 0 || i === beats.length - 1 || beat.id === 'apart' ? 96 : 96 + vh * 0.05) + 44) };
      const gut = parseFloat(getComputedStyle(panels[i]).paddingLeft) || 0;
      const span = Math.max(w * 0.34, Math.min(w * 0.46, r.width + gut + 8)); // the machine may use up to about two thirds of the width, no more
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
  remeasure = measure;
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
    pick: (x, y) => scene?.pick(x, y) ?? null,
  };

  // ---- the 3D scene: after the text, so a page without WebGL (or a model that does not come) is a finished page ----------
  try {
    const early = (window as unknown as { __early?: Early }).__early;
    const { createScene } = await import('./scene');
    scene = await createScene($('gl'), product, site, early && early.base === site ? early : undefined, beats, () => { document.body.dataset.state = 'ready'; }, drawMarks);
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
let remeasure: () => void = () => undefined;

declare global { interface Window { __story?: { info(): Record<string, unknown>; resetStats(): void; pick(x: number, y: number): string | null } } }

boot().catch((err) => { console.error(err); document.body.dataset.gl = 'off'; });
