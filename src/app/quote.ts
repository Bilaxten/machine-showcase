import { tc } from '../i18n';
import { tn } from '../i18n2';
import { t } from '../types';
import { Popover } from '../ui';
import { configSummary } from './configurator';
import type { App } from './context';
import { $ } from './dom';

/** What one quote request carries. */
export interface QuoteRequest {
  product: string;
  /** Name of the selected part (open information point, else the pinned part); null = the whole product. */
  part: string | null;
  partId: string | null;
  /** Picked configuration of a configurable product: the one-line summary ("7.5 kW · skid · green") and the `cfg` code ('' = the default configuration); null for a product without options. */
  config: { summary: string; code: string } | null;
  /** The current view as a link (the URL hash state). */
  link: string;
  subject: string;
  body: string;
  /** Where the request goes: product.json `cta.href`, filled in (mailto subject and body, or query parameters on a web form); the demo target `#...` stays as it is. */
  href: string;
}

export interface QuoteApi {
  /** The request as it stands now (waits a moment so the link carries the state on screen). */
  request(): Promise<QuoteRequest>;
  /** A request button was pressed: opens the channel (mail, form) or, for the demo target, the preview of what would be sent. */
  activate(from: HTMLElement): void;
  readonly label: string;
}

/**
 * "Request a quote": one filled button in the header (desktop, tablet and phone: the short word there), in the configurator and in the information card, all with the same
 * label and flow. The channel is the one product.json `cta.href` names (a mailto: address, a web form, or the `#` demo target);
 * the request is only pre-filled with the view link, the selected part and the product name. There is no backend: a mailto: opens
 * the visitor's mail program, a web form gets the three values as query parameters, and the demo target shows what would be sent.
 */
export function installQuote(app: App): QuoteApi {
  const { product, hotspots } = app;
  const cta = product.cta;
  const href = cta?.href ?? '#request-info';
  const label = () => (cta ? t(cta.label, app.lang) : '') || tc('ctaDefault', app.lang);

  const selected = (): { id: string | null; name: string | null } => {
    const hs = hotspots.openId ? product.hotspots.find((h) => h.id === hotspots.openId) : undefined;
    if (hs) return { id: hs.part, name: t(hs.title, app.lang) };
    const pin = app.pinned ? product.parts.find((p) => p.id === app.pinned) : undefined;
    return pin ? { id: pin.id, name: t(pin.name, app.lang) } : { id: null, name: null };
  };

  const request = async (): Promise<QuoteRequest> => {
    const lang = app.lang;
    const link = await app.cards.viewLink();
    const name = t(product.title, lang);
    const sel = selected();
    const subject = tn('quoteSubject', lang, { product: name });
    const cfgDef = product.configurator;
    const config = cfgDef && app.config ? { summary: configSummary(cfgDef, app.config.choices, lang), code: app.config.code } : null;
    const body = [
      tn('quoteBodyHead', lang, { product: name }),
      config ? tn('quoteConfigLine', lang, { summary: config.summary, code: config.code || tn('quoteConfigDefault', lang) }) : '',
      sel.name ? tn('quotePartLine', lang, { part: sel.name }) : '',
      tn('quoteLinkLine', lang, { link }),
    ].filter(Boolean).join('\n');
    let out = href;
    if (/^mailto:/i.test(href)) out = `${href}${href.includes('?') ? '&' : '?'}subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    else if (/^https?:/i.test(href)) {
      const u = new URL(href);
      u.searchParams.set('product', name);
      if (sel.name) u.searchParams.set('part', sel.name);
      if (config) { u.searchParams.set('config', config.summary); if (config.code) u.searchParams.set('cfg', config.code); }
      u.searchParams.set('view', link);
      out = u.href;
    }
    return { product: name, part: sel.name, partId: sel.id, config, link, subject, body, href: out };
  };

  // ---- the demo preview (target "#..."): what the request would carry ----------------------------------------------------
  const el = document.createElement('div');
  el.id = 'quote'; el.className = 'popover quote'; el.setAttribute('role', 'dialog'); el.hidden = true;
  const title = document.createElement('h2');
  const note = document.createElement('p');
  note.className = 'quote-note';
  const dl = document.createElement('dl');
  dl.className = 'kv quote-kv';
  const x = document.createElement('button');
  x.type = 'button'; x.className = 'icon-btn share-x';
  x.innerHTML = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  el.dataset.sheet = 'phone';
  el.append(title, x, note, dl);
  document.body.append(el);

  // the header button (desktop, tablet)
  const head = document.createElement('button');
  head.type = 'button'; head.id = 'btn-quote'; head.className = 'btn cta fill quote-btn';
  head.setAttribute('aria-haspopup', 'dialog'); head.setAttribute('aria-expanded', 'false'); head.setAttribute('aria-controls', 'quote');
  head.innerHTML = '<span class="lbl"><span class="l-long"></span><span class="l-short"></span></span>'; // a phone shows the short word ("Quote")
  document.querySelector('.top-actions')?.append(head);
  const pop = new Popover(el, head);
  pop.width = 340;
  pop.toggle = () => undefined; // the buttons open it through activate(), which fills in the request first

  // the sheet's own button (phone: Info tab, no card open)
  const sheetBtn = document.createElement('button');
  sheetBtn.type = 'button'; sheetBtn.id = 'btn-quote-sheet'; sheetBtn.className = 'btn cta fill';
  sheetBtn.innerHTML = '<span class="lbl"></span>';
  $('info-default').append(sheetBtn);
  sheetBtn.dataset.popoverFor = 'quote';
  head.dataset.popoverFor = 'quote';

  const fillPreview = async () => {
    const r = await request();
    title.textContent = label();
    note.textContent = tn('quoteDemo', app.lang);
    dl.replaceChildren();
    const rowsOf: (readonly [string, string])[] = [[tn('quoteProduct', app.lang), r.product], ...(r.config ? [[tn('quoteConfig', app.lang), r.config.summary] as const] : []), [tn('quotePart', app.lang), r.part ?? tn('quoteWhole', app.lang)], [tn('quoteLink', app.lang), r.link]];
    for (const [k, v] of rowsOf) {
      const row = document.createElement('div');
      const dt = document.createElement('dt'), dd = document.createElement('dd');
      dt.textContent = k; dd.textContent = v;
      if (k === tn('quoteLink', app.lang)) dd.className = 'quote-link';
      row.append(dt, dd);
      dl.append(row);
    }
    el.dataset.part = r.partId ?? '';
  };

  let lastClick = 0;
  const activate = (from: HTMLElement) => {
    if (href.startsWith('#')) {
      if (performance.now() - lastClick < 500) return; // the second click of a double-click: the first one is opening it
      lastClick = performance.now();
      void fillPreview().then(() => pop.toggleFrom(from));
      return;
    }
    void request().then((r) => {
      if (/^mailto:/i.test(href)) location.href = r.href;
      else window.open(r.href, '_blank', 'noopener,noreferrer');
    });
  };
  head.addEventListener('click', () => activate(head));
  sheetBtn.addEventListener('click', () => activate(sheetBtn));

  x.addEventListener('click', () => pop.close(true));
  const paint = () => {
    x.setAttribute('aria-label', tn('shareClose', app.lang));
    const text = label();
    head.querySelector('.l-long')!.textContent = text;
    head.querySelector('.l-short')!.textContent = text === tc('ctaDefault', app.lang) ? tn('quoteShort', app.lang) : text;
    head.setAttribute('aria-label', text);
    sheetBtn.querySelector('.lbl')!.textContent = text; sheetBtn.setAttribute('aria-label', text);
    el.setAttribute('aria-label', text);
    if (el.classList.contains('open')) void fillPreview();
  };
  paint();
  app.bus.on('lang', paint);
  app.bus.on('hotspot', () => { if (el.classList.contains('open')) void fillPreview(); });
  app.bus.on('config', () => { if (el.classList.contains('open')) void fillPreview(); });

  return { request, activate, get label() { return label(); } };
}
