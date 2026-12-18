import { tx } from '../i18n';
import { t } from '../types';
import { Popover } from '../ui';
import type { App } from './context';
import { base } from './dom';

const ICON = '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M12 12l8-4.5M12 12v9M12 12L4 7.5"/>';
const SMALL = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">${ICON}</svg>`)}`;

/**
 * "See it in your space": only on a phone or tablet that can do it. iOS: AR Quick Look, a link `rel="ar"` to the USDZ with an image
 * child (the documented pattern; the link itself is what is tapped). Android (Chrome, not a WebView): in-page WebXR (src/app/xr.ts, a lazy
 * chunk), and only once `navigator.xr.isSessionSupported('immersive-ar')` has said yes; until then the button is hidden, and removed on a no.
 * Nothing is fetched until the visitor taps. The button opens a small choice of sizes (product.json `ar.sizes`).
 */
export function installAr(app: App): void {
  const sizes = app.product.ar?.sizes;
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  if (!sizes?.length || (ios ? !document.createElement('a').relList?.supports?.('ar') : !(/Android/.test(ua) && !/; wv\)/.test(ua) && typeof navigator.xr?.isSessionSupported === 'function'))) return;
  const file = (p: string) => new URL(`${base}products/${app.product.id}/${p}`, document.baseURI).href;

  const btn = app.dock.add({ id: 'ar', order: 75, icon: ICON, label: { en: tx('arBtn', 'en'), tr: tx('arBtn', 'tr') }, onClick: () => undefined });
  const pop = document.createElement('div');
  pop.id = 'ar-pop'; pop.className = 'popover'; pop.hidden = true; pop.setAttribute('role', 'group');
  pop.innerHTML = `<h2></h2>${sizes.map(() => (ios ? `<a class="ar-opt" rel="ar">` : `<button type="button" class="ar-opt">`) + `<img src="${SMALL}" alt=""><span></span>` + (ios ? '</a>' : '</button>')).join('')}`;
  document.body.append(pop);
  btn.setAttribute('aria-haspopup', 'true'); btn.setAttribute('aria-controls', 'ar-pop'); btn.setAttribute('aria-expanded', 'false');
  const popover = new Popover(pop, btn);

  // iOS: the address of each option is the USDZ (no `allowsContentScaling=0`: pinch stays on). Android: no address, a tap starts the WebXR session.
  const paint = () => {
    const lang = app.lang;
    pop.setAttribute('aria-label', tx('arTitle', lang));
    pop.querySelector('h2')!.textContent = tx('arTitle', lang);
    pop.querySelectorAll<HTMLElement>('.ar-opt').forEach((a, i) => {
      const s = sizes[i];
      a.querySelector('span')!.textContent = t(s.label, lang);
      if (ios) (a as HTMLAnchorElement).href = file(s.usdz);
    });
  };
  paint();
  app.bus.on('lang', paint);
  btn.addEventListener('click', (ev) => { if (!ios) void load(); if (ev.detail === 0) pop.querySelector<HTMLElement>('.ar-opt')?.focus(); }); // opened from the keyboard: the first option takes focus (the choice sits at the end of the page)
  let chunk: Promise<typeof import('./xr')> | undefined;
  const load = () => (chunk ??= import('./xr'));
  let busy = false;
  const start = async (i: number) => {
    if (busy) return;
    busy = true;
    try {
      const m = await load();
      await m.startXr(app, file(sizes[i].glb));
    } catch (err) {
      // a refusal or a failed start: a short message in the toast, the page as it was (the button stays)
      app.cards.toast(tx((err as { kind?: string })?.kind === 'denied' ? 'arDenied' : 'arFailed', app.lang));
    } finally { busy = false; }
  };
  pop.addEventListener('click', (ev) => {
    const opt = (ev.target as HTMLElement).closest<HTMLElement>('.ar-opt');
    if (!opt) return;
    popover.close();
    if (!ios) void start([...pop.querySelectorAll('.ar-opt')].indexOf(opt));
  });
  if (!ios) btn.addEventListener('pointerenter', () => void load(), { once: true });
  window.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Escape' || !popover.isOpen) return;
    ev.stopImmediatePropagation();
    popover.close(true);
  }, true);

  // like Save PNG: in the header outside an embed (an icon on phones and tablets), in the bar of an embed, where `tools` can switch it off
  if (document.documentElement.dataset.embed !== '1') document.querySelector('.top-actions')?.insertBefore(btn, document.getElementById('btn-png'));

  // Android: the button exists (so the embed tool list can still switch it off) but stays hidden until the browser confirms immersive AR
  if (!ios) {
    btn.hidden = true;
    const gone = () => { popover.close(); btn.remove(); pop.remove(); };
    navigator.xr!.isSessionSupported('immersive-ar').then((ok) => { if (ok) btn.hidden = false; else gone(); }, gone);
  }
}
