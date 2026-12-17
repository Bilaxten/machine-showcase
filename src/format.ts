import type { Lang, Quantity, ValueDef } from './types';
import { t } from './types';

const locale = (lang: Lang) => (lang === 'tr' ? 'tr-TR' : 'en-US');
const cache = new Map<string, Intl.NumberFormat>();

/** A number in the reader's own separators (4,483 in Turkish, 4.483 in English); `dp` fixes the decimals shown. */
export function fmtNumber(n: number, lang: Lang, dp?: number): string {
  const key = `${lang}:${dp ?? 'auto'}`;
  let f = cache.get(key);
  if (!f) {
    f = new Intl.NumberFormat(locale(lang), dp === undefined ? { maximumFractionDigits: 3 } : { minimumFractionDigits: dp, maximumFractionDigits: dp });
    cache.set(key, f);
  }
  return f.format(n);
}

const isQuantity = (v: unknown): v is Quantity => typeof v === 'object' && v !== null && ('n' in v || 'ratio' in v);

/**
 * A figure of product.json for display. A plain string passes through, a number gets the locale's separators, a `{ en, tr }` text
 * is picked by language, and a quantity (`{ n, dp, unit, alt }` or `{ ratio: [a, b] }`) is formatted from its numbers:
 * "374.5 kN (84,200 lbf)" in English, "374,5 kN (84.200 lbf)" in Turkish. `style` joins the alternate unit: in brackets or after a dot.
 */
export function fmtValue(v: ValueDef, lang: Lang, style: 'paren' | 'dot' = 'paren'): string {
  if (typeof v === 'number') return fmtNumber(v, lang);
  if (typeof v === 'string') return v;
  if (!isQuantity(v)) return t(v, lang);
  const main = v.ratio ? `${fmtNumber(v.ratio[0], lang, v.dp)}:${fmtNumber(v.ratio[1], lang)}` : fmtNumber(v.n!, lang, v.dp);
  const own = v.unit ? `${main} ${t(v.unit, lang)}` : main;
  if (!v.alt) return own;
  const alt = fmtValue(v.alt, lang, style);
  return style === 'dot' ? `${own} · ${alt}` : `${own} (${alt})`;
}

/** Sizes in kB / MB (1024-based, as the build report and the README count) with the locale's separators ("193,3 kB", "1,16 MB"). */
export function fmtBytes(bytes: number, lang: Lang): string {
  return bytes >= 1024 * 1024 ? `${fmtNumber(bytes / (1024 * 1024), lang, 2)} MB` : `${fmtNumber(bytes / 1024, lang, 1)} kB`;
}
