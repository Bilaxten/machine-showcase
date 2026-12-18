import type { L, Lang, Product } from '../types';
import { kindOf, type Beat } from './arc';

/** A localized product string (the same rule as types.ts t(), kept here so this page's entry shares no code with the viewer's). */
export const t = (v: L, lang: Lang): string => (typeof v === 'string' ? v : (lang === 'tr' ? v.tr : undefined) ?? v.en);

/**
 * The words of the story. Every fact (titles, part names, descriptions, captions, regime names, the call to action) is read from the
 * product's own data in product.json; only the short connecting lines below are new. One idea per panel.
 */
export interface Copy {
  /** Small mono line above the heading. */
  kicker?: string;
  h: string;
  p: string[];
  /** Part names that are outlined in the 3D view while this panel is on. */
  parts?: string[];
  hint?: string;
  /** The closing panel: shows the two actions. */
  end?: boolean;
}

type Two = { en: string; tr: string };
const N = {
  scroll: { en: 'Scroll to take it apart', tr: 'Parçalarına ayırmak için kaydırın' },
  scrollPump: { en: 'Scroll to open it', tr: 'Açmak için kaydırın' },
  // turbofan
  casing: { en: 'See through the casing', tr: 'Gövdenin içini görün' },
  apart: { en: 'Taken apart along its axis', tr: 'Eksen boyunca parçalarına ayrıldı' },
  apartLine: { en: 'Each part slides along the engine axis, so you can see where it sits.', tr: 'Her parça motor ekseni boyunca kayar; nerede durduğu görünür.' },
  together: { en: 'And back together', tr: 'Sonra yeniden bir arada' },
  togetherLine: { en: 'The same engine, one piece again.', tr: 'Aynı motor, yine tek parça.' },
  air: { en: 'Follow the air', tr: 'Havayı izleyin' },
  // pump
  cut: { en: 'Open the casing', tr: 'Gövdeyi açın' },
  pumpApart: { en: 'Taken apart', tr: 'Parçalarına ayrıldı' },
  water: { en: 'Follow the water', tr: 'Suyun yolunu izleyin' },
  // closing
  end: { en: 'See it for yourself', tr: 'Kendiniz görün' },
  endLine: { en: 'Turn it, take it apart and open any part.', tr: 'Döndürün, parçalarına ayırın, istediğiniz parçayı açın.' },
  // generic
  genApart: { en: 'Taken apart', tr: 'Parçalarına ayrıldı' },
} satisfies Record<string, Two>;
const n = (k: keyof typeof N, lang: Lang) => N[k][lang];

const UI = {
  en: {
    open: 'Open the interactive showroom', brand: 'Showroom', skip: 'Skip to the actions', lang: 'Language', model: 'Model',
    title: '{p}: the story', stage: '3D view of {p}', quoteSubject: 'Quote request: {p}', quoteBody: 'Hello, I would like a quote for {p}.',
    credit: 'Model credit', quoteDefault: 'Request a quote', quoteDemo: 'In your own product this button opens your sales form or an e-mail to your team.',
  },
  tr: {
    open: 'Etkileşimli vitrini aç', brand: 'Showroom', skip: 'Eylemlere geç', lang: 'Dil', model: 'Model',
    title: '{p}: hikâyesi', stage: '{p} 3B görünümü', quoteSubject: 'Teklif isteği: {p}', quoteBody: 'Merhaba, {p} için teklif almak istiyorum.',
    credit: 'Model atfı', quoteDefault: 'Teklif iste', quoteDemo: 'Kendi ürününüzde bu düğme satış formunuzu ya da ekibinize e-posta penceresini açar.',
  },
} as const;
export type UiKey = keyof (typeof UI)['en'];
export const ui = (key: UiKey, lang: Lang, p = ''): string => UI[lang][key].replace('{p}', p);

/** First sentence of a description (the cards are longer than a panel wants). */
export const first = (s: string): string => s.split(/(?<=[.!?])\s+/)[0] ?? s;

/** The copy of beat `beat` of this product. */
export function copyOf(product: Product, beat: Beat, lang: Lang): Copy {
  const title = t(product.title, lang);
  const hot = (id: string) => { const h = product.hotspots.find((x) => x.id === id); return h ? { h: t(h.title, lang), body: first(t(h.body, lang)) } : undefined; };
  const cap = (id: string) => { const s = product.story?.steps.find((x) => x.id === id); return s ? t(s.caption, lang) : undefined; };
  const part = (id: string) => { const d = product.parts.find((x) => x.id === id); return d ? t(d.name, lang) : undefined; };
  const some = <T,>(...xs: (T | undefined)[]) => xs.filter((x): x is T => x !== undefined);
  const kind = kindOf(product);
  const regime = beat.regime ? product.regimes?.find((r) => r.id === beat.regime) : undefined;

  if (beat.id === 'whole') return { h: title, p: some(t(product.tagline, lang)), hint: n(kind === 'pump' ? 'scrollPump' : 'scroll', lang) };
  if (beat.id === 'end') {
    return { h: n('end', lang), p: [n('endLine', lang)], end: true };
  }
  if (kind === 'turbofan') {
    if (beat.id === 'casing') return { h: n('casing', lang), p: some(hot('bypass')?.body) };
    if (beat.id === 'apart') return { h: n('apart', lang), p: [n('apartLine', lang)], parts: beat.lit.map(part).filter((x): x is string => !!x) };
    if (beat.id === 'together') return { h: n('together', lang), p: [n('togetherLine', lang)] };
    if (beat.id === 'air') return { kicker: regime ? t(regime.label, lang) : undefined, h: n('air', lang), p: some(cap('bypass')) };
  }
  if (kind === 'pump') {
    if (beat.id === 'cut') return { h: n('cut', lang), p: some(hot('volute')?.body) };
    if (beat.id === 'apart') return { h: n('pumpApart', lang), p: some(cap('apart') && first(cap('apart')!), hot('impeller')?.body), parts: beat.lit.map(part).filter((x): x is string => !!x) };
    if (beat.id === 'water') return { h: n('water', lang), p: some(cap('volute')) };
  }
  return { h: n('genApart', lang), p: [] };
}

/** The quote button's label and address (product.json `cta`); the demo target `#...` has no address of its own. */
export function quoteOf(product: Product, lang: Lang): { label: string; href: string; demo: boolean; note: string } {
  const href = product.cta?.href ?? '#request-info';
  return { label: product.cta ? t(product.cta.label, lang) : ui('quoteDefault', lang), href, demo: href.startsWith('#'), note: ui('quoteDemo', lang) };
}

/** mailto: or web form address of the quote request, filled in the way the viewer fills it (product name; the view link is the story's own address). */
export function quoteHref(product: Product, lang: Lang, link: string): string {
  const q = quoteOf(product, lang);
  const name = t(product.title, lang);
  if (/^mailto:/i.test(q.href)) return `${q.href}${q.href.includes('?') ? '&' : '?'}subject=${encodeURIComponent(ui('quoteSubject', lang, name))}&body=${encodeURIComponent(`${ui('quoteBody', lang, name)}\n${link}`)}`;
  if (/^https?:/i.test(q.href)) { const u = new URL(q.href); u.searchParams.set('product', name); u.searchParams.set('view', link); return u.href; }
  return q.href;
}
