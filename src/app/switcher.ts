import { tn } from '../i18n2';
import { t, type ProductListItem } from '../types';
import { Popover } from '../ui';
import type { App } from './context';
import { $, base, modeOf } from './dom';
import { installPeer, isPeer as isPeerWindow, navigate, softSwitch } from './peer';
import { loadPoster, manifest, prefetchOthers } from './prefetch';

/** The products the viewer can switch to: products/index.json `products` (the file is a few hundred bytes). */
export async function fetchProductList(): Promise<ProductListItem[]> {
  try {
    const ix = manifest()?.ix; // content hash from the build: the list comes from the cache on a warm visit
    const r = await fetch(`${base}products/index.json${ix ? `?v=${ix}` : ''}`, ix ? { cache: 'force-cache' } : undefined);
    if (!r.ok) return [];
    const j = (await r.json()) as { products?: ProductListItem[] };
    return Array.isArray(j.products) ? j.products : [];
  } catch { return []; }
}

const CHEVRON = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';

/**
 * Product switcher. One control in two places, all fed by the same list:
 *  - viewer header: the title is plain text (the page heading) and a row of the intro's chips sits under it (up to 3 products, the
 *    current one marked). From 4 products on, and on a phone held sideways (no height for the row), a bordered "Change product" button
 *    beside the title opens a short menu instead; while it is open the Parts panel steps down so the menu never covers it;
 *  - intro: a line under the sample product's name that says there are two, with the same chip per product.
 * The address carries the product (`?product=<id>`, the default product leaves it out, so old links keep working). A switch is a
 * fast reload of the page: the language and the view mode go along in the hash, the configuration, the open card and the explode
 * amount belong to the product that is left and do not.
 */
export function installSwitcher(app: App, list: ProductListItem[]) {
  const here = list.findIndex((p) => p.id === app.product.id);
  if (list.length < 2 || here < 0 || document.documentElement.dataset.embed === '1') return;
  const defaultId = list[0].id; // products/index.json `default` is listed first

  let leaving = false;
  const go = (id: string) => {
    if (id === app.product.id || leaving) return;
    if (softSwitch(app, id)) { pop.close(); return; } // the other copy of the viewer is ready: shown in place, no reload
    leaving = true;
    const u = new URL(location.href);
    if (id === defaultId) u.searchParams.delete('product'); else u.searchParams.set('product', id);
    const h = new URLSearchParams();
    h.set('lang', app.lang);
    // inside the viewer the next product opens in the viewer too (a view key skips the intro); a mode the product lacks is ignored there
    if (modeOf() !== 'intro') {
      h.set('view', app.rig.viewMode); h.set('sw', '1');
      // the room goes along; a product that does not list it (the pump has no hangar) opens in its own default, the studio
      if (app.environment.current !== 'studio') h.set('env', app.environment.current);
    }
    const dest = `${u.pathname}${u.search}#${h}`;
    // The new product's poster fades in over this page at once and the navigation starts in the same moment: the new page opens on the
    // very same still (its loader), so the switch never shows a blank, and the data and the model come from the cache (prefetchOthers).
    void (async () => {
      const src = await Promise.race([loadPoster(id), new Promise<undefined>((r) => window.setTimeout(r, 120))]);
      if (src) {
        const veil = document.createElement('div');
        veil.className = 'switch-veil';
        const img = new Image();
        img.alt = ''; img.decoding = 'sync'; img.src = src;
        veil.append(img);
        document.body.append(veil);
        void veil.offsetWidth;
        veil.classList.add('on');
      }
      navigate(dest);
      window.setTimeout(() => { leaving = false; }, 4000); // a cancelled navigation does not lock the switcher
    })();
  };

  const itemEls: { id: string; el: HTMLButtonElement; item: ProductListItem }[] = [];
  const mkItem = (item: ProductListItem, cls: string, role?: string) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = cls; b.dataset.product = item.id;
    if (role) b.setAttribute('role', role);
    b.addEventListener('click', () => go(item.id));
    return b;
  };

  // ---- header: the title stays plain text, the chips sit under it; the bordered "Change product" button (the menu's trigger) is
  // ---- shown instead from 4 products on and on a short landscape phone (src/ui3.css decides by data-switch and the viewport height)
  const title = $('title');
  if (!title.querySelector('.t-name')) { const n = document.createElement('span'); n.className = 't-name'; n.textContent = title.textContent; title.replaceChildren(n); }
  const brand = title.parentElement!;
  const titleRow = document.createElement('div');
  titleRow.className = 'title-row';
  title.before(titleRow);
  titleRow.append(title);
  const btn = document.createElement('button');
  btn.type = 'button'; btn.id = 'btn-product'; btn.className = 'product-trigger';
  btn.setAttribute('aria-haspopup', 'menu'); btn.setAttribute('aria-expanded', 'false'); btn.setAttribute('aria-controls', 'product-menu');
  btn.innerHTML = `<span class="pt-label"></span>${CHEVRON}`;
  titleRow.append(btn);
  const hdrChips = document.createElement('div');
  hdrChips.className = 'brand-chips intro-chips'; hdrChips.setAttribute('role', 'group');
  brand.append(hdrChips);
  brand.closest('#top')?.setAttribute('data-switch', list.length > 3 ? 'menu' : 'chips');

  const menu = document.createElement('div');
  menu.id = 'product-menu'; menu.className = 'popover pmenu'; menu.setAttribute('role', 'menu'); menu.hidden = true;
  const menuTitle = document.createElement('h2');
  menuTitle.setAttribute('aria-hidden', 'true');
  menu.append(menuTitle);
  list.forEach((item, i) => {
    const b = mkItem(item, 'pmenu-item', 'menuitemradio');
    b.innerHTML = '<span class="pm-n tabular"></span><span class="pm-name"></span><svg class="ic pm-check" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
    b.querySelector('.pm-n')!.textContent = String(i + 1).padStart(2, '0');
    menu.append(b);
    itemEls.push({ id: item.id, el: b, item });
  });
  document.body.append(menu);
  const pop = new Popover(menu, btn);
  pop.width = 300;
  btn.dataset.popoverFor = 'product-menu';
  // the Parts panel (left, under the title) steps down by what the menu covers; the focus goes to the product on show, arrows move it
  const popOpen = pop.open.bind(pop), popClose = pop.close.bind(pop);
  pop.open = () => {
    popOpen();
    const panel = document.querySelector<HTMLElement>('#parts-panel');
    const cover = btn.getBoundingClientRect().bottom + 10 + menu.offsetHeight - (panel?.offsetTop ?? 0) + 8;
    document.documentElement.style.setProperty('--pmenu-shift', `${Math.max(0, Math.round(cover))}px`);
    document.body.dataset.pmenu = 'open';
    requestAnimationFrame(() => (itemEls.find((e) => e.id === app.product.id)?.el ?? itemEls[0].el).focus({ preventScroll: true }));
  };
  pop.close = (returnFocus = false) => { if (pop.isOpen) { popClose(returnFocus); delete document.body.dataset.pmenu; } };
  menu.addEventListener('keydown', (e) => {
    const keys = itemEls.map((x) => x.el);
    const at = keys.indexOf(document.activeElement as HTMLButtonElement);
    const to = e.key === 'ArrowDown' ? keys[(at + 1) % keys.length] : e.key === 'ArrowUp' ? keys[(at + keys.length - 1) % keys.length] : e.key === 'Home' ? keys[0] : e.key === 'End' ? keys[keys.length - 1] : null;
    if (to) { e.preventDefault(); to.focus(); }
  });
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && pop.isOpen && !e.defaultPrevented) pop.close(true); });

  // ---- intro: "2 sample products" and a chip each ------------------------------------------------------------------------------
  // the row is in index.html (it holds its height from the first frame); an embed or an older page without it gets one here
  const intro = document.getElementById('intro-products') ?? document.createElement('div');
  intro.className = 'intro-products'; intro.setAttribute('role', 'group');
  const introLabel = document.createElement('span');
  introLabel.className = 'intro-products-label';
  const chips = document.createElement('div');
  chips.className = 'intro-chips';
  // one chip per product, the same component in the intro and under the viewer title
  const mkChip = (item: ProductListItem, into: HTMLElement) => { const b = mkItem(item, 'intro-chip'); b.setAttribute('aria-pressed', 'false'); into.append(b); return b; };
  const introBtns = list.map((item) => mkChip(item, chips));
  const hdrBtns = list.map((item) => mkChip(item, hdrChips));
  intro.append(introLabel, chips);
  if (!intro.isConnected) document.querySelector('.intro-line')?.after(intro);

  const paint = () => {
    const lang = app.lang;
    const label = tn('switchProduct', lang);
    (title.querySelector('.t-name') ?? title).textContent = t(list[here].title, lang);
    btn.querySelector('.pt-label')!.textContent = label;
    btn.setAttribute('aria-label', `${label}: ${t(list[here].title, lang)}`);
    hdrChips.setAttribute('aria-label', label);
    menuTitle.textContent = label;
    menu.setAttribute('aria-label', label);
    for (const { el, item, id } of itemEls) {
      el.querySelector('.pm-name')!.textContent = t(item.title, lang);
      el.setAttribute('aria-checked', String(id === app.product.id));
    }
    introLabel.textContent = tn('sampleProducts', lang, { n: list.length });
    intro.setAttribute('aria-label', label);
    list.forEach((item, i) => {
      const on = item.id === app.product.id;
      for (const b of [introBtns[i], hdrBtns[i]]) { b.textContent = t(item.short, lang); b.setAttribute('aria-pressed', String(on)); if (on) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current'); b.title = t(item.title, lang); }
    });
  };
  paint();
  app.bus.on('lang', paint);
  // once the viewer is interactive and idle, the other products' files are fetched in the background (src/app/prefetch.ts)
  if (!isPeerWindow) prefetchOthers(app.product.id, list);
  installPeer(app, list);
}
