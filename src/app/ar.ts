import { tx } from '../i18n';
import { t } from '../types';
import { Popover } from '../ui';
import type { App } from './context';
import { base } from './dom';

const ICON = '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M12 12l8-4.5M12 12v9M12 12L4 7.5"/>';
const SMALL = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">${ICON}</svg>`)}`;

/**
 * "See it in your space": only on a phone or tablet that can do it. iOS: AR Quick Look, a link `rel="ar"` to the USDZ with an image
 * child (the documented pattern; the link itself is what is tapped). Android with Chrome: a Scene Viewer intent link to the GLB.
 * Nothing is fetched until the visitor taps: the files belong to the OS viewer, the page only builds two addresses.
 * The button opens a small choice of sizes (product.json `ar.sizes`); both viewers let the visitor pinch-scale on top of it.
 */
export function installAr(app: App): void {
  const sizes = app.product.ar?.sizes;
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  if (!sizes?.length || (ios ? !document.createElement('a').relList?.supports?.('ar') : !(/Android/.test(ua) && /Chrome\//.test(ua) && !/; wv\)/.test(ua)))) return;
  const file = (p: string) => new URL(`${base}products/${app.product.id}/${p}`, document.baseURI).href;
  const e = encodeURIComponent;

  const btn = app.dock.add({ id: 'ar', order: 75, icon: ICON, label: { en: tx('arBtn', 'en'), tr: tx('arBtn', 'tr') }, onClick: () => undefined });
  const pop = document.createElement('div');
  pop.id = 'ar-pop'; pop.className = 'popover'; pop.hidden = true; pop.setAttribute('role', 'group');
  pop.innerHTML = `<h2></h2>${sizes.map(() => `<a class="ar-opt"${ios ? ' rel="ar"' : ''}><img src="${SMALL}" alt=""><span></span></a>`).join('')}`;
  document.body.append(pop);
  btn.setAttribute('aria-haspopup', 'true'); btn.setAttribute('aria-controls', 'ar-pop'); btn.setAttribute('aria-expanded', 'false');
  const popover = new Popover(pop, btn);

  // the address of each option: the USDZ (no `allowsContentScaling=0`: pinch stays on), or the Scene Viewer intent
  // (resizable=true, the default: pinch stays on; ar_preferred: straight into AR; link and fallback lead back to this page)
  const paint = () => {
    const lang = app.lang, page = location.href.split('#')[0];
    pop.setAttribute('aria-label', tx('arTitle', lang));
    pop.querySelector('h2')!.textContent = tx('arTitle', lang);
    pop.querySelectorAll<HTMLAnchorElement>('.ar-opt').forEach((a, i) => {
      const s = sizes[i];
      a.querySelector('span')!.textContent = t(s.label, lang);
      a.href = ios ? file(s.usdz)
        : `intent://arvr.google.com/scene-viewer/1.0?file=${e(file(s.glb))}&mode=ar_preferred&resizable=true&title=${e(`${t(app.product.title, lang)} · ${t(s.label, lang)}`)}&link=${e(page)}#Intent;scheme=https;package=com.google.android.googlequicksearchbox;action=android.intent.action.VIEW;S.browser_fallback_url=${e(page)};end;`;
    });
  };
  paint();
  app.bus.on('lang', paint);
  btn.addEventListener('click', (ev) => { if (ev.detail === 0) pop.querySelector('a')?.focus(); }); // opened from the keyboard: the first option takes focus (the choice sits at the end of the page)
  pop.addEventListener('click', (ev) => { if ((ev.target as HTMLElement).closest('a')) popover.close(); });
  window.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Escape' || !popover.isOpen) return;
    ev.stopImmediatePropagation();
    popover.close(true);
  }, true);

  // like Save PNG: in the header outside an embed (an icon on phones and tablets), in the bar of an embed, where `tools` can switch it off
  if (document.documentElement.dataset.embed !== '1') document.querySelector('.top-actions')?.insertBefore(btn, document.getElementById('btn-png'));
}
