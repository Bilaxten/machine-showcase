import { tv } from '../i18n';
import { tn } from '../i18n2';
import type { App, DimensionsApi } from './context';
import { modeOf, readHash } from './dom';

const ICON = '<path d="M4 6v12M20 6v12M4 12h16M7 9l-3 3 3 3M17 9l3 3-3 3"/>';

/** The Dimensions button, its key (M) and the request for the lines; the lines themselves (dimensionLines.ts) are fetched once the full model is in, or at the first request. */
export function installDimensions(app: App): DimensionsApi {
  const has = !!app.product.dimensions?.items.length;
  let want = false, lines: ReturnType<typeof import('./dimensionLines').createLines> | undefined, loading: Promise<void> | undefined;
  const load = () => (loading ??= import('./dimensionLines').then((m) => { lines = m.createLines(app, btn, label); if (want) lines.set(true); }, () => { loading = undefined; }));
  const set = (on: boolean) => { if (lines) lines.set(on); else if (has) { want = on; if (on) void load(); } };
  const press = () => { if (lines) lines.press(); else void load().then(() => { if (!lines?.on) lines?.press(); }); };
  const api: DimensionsApi = { has, get on() { return lines ? lines.on : want; }, set, toggle: press, refresh() { lines?.refresh(); } };
  if (!has) return api;

  // the toggle is a button of the main bar (on a phone it moves into the More group with the other secondary tools)
  const btn = app.dock.add({ id: 'dims', key: 'M', order: 38, icon: ICON, label: { en: tv('dimsBtn', 'en'), tr: tv('dimsBtn', 'tr') }, onClick: press });
  btn.setAttribute('aria-pressed', 'false');
  const label = () => {
    btn.querySelector('.lbl')!.textContent = matchMedia('(max-width: 720px)').matches ? tn('dimsShort', app.lang) : tv('dimsBtn', app.lang);
    btn.title = `${tv(btn.getAttribute('aria-pressed') === 'true' ? 'dimsOn' : 'dimsOff', app.lang)} (M)`;
    btn.setAttribute('aria-label', tv('dimsBtn', app.lang));
  };
  label();
  app.bus.on('lang', label);
  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.key.toLowerCase() !== 'm') return;
    if ((e.target as HTMLElement).closest('textarea, input:not([type="range"])') || modeOf() === 'intro' || document.body.dataset.story === 'on') return;
    if (!document.getElementById('about')?.hidden) return;
    e.preventDefault();
    press();
  });
  if (readHash().get('dims') === '1') set(true);
  return Object.assign(api, { load });
}
