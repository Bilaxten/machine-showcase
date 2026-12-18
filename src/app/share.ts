import { tc, tx } from '../i18n';
import { Popover } from '../ui';
import type { App } from './context';
import { $ } from './dom';

const SHARE_ICON = '<circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="6" r="2.5"/><circle cx="18" cy="18" r="2.5"/><path d="M8.2 10.8l7.6-3.6M8.2 13.2l7.6 3.6"/>';
const LINK_ICON = '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>';
const PNG_ICON = '<rect x="3" y="6" width="18" height="13" rx="1"/><circle cx="12" cy="12.5" r="3.4"/><path d="M8.5 6l1.2-2.5h4.6L15.5 6"/>';
const QR_PX = 136;

/**
 * One Share action. Copy link, Save PNG and a QR code of the view link (for a trade-fair stand) sit in one small popover that opens
 * from the header (desktop, tablet), the sheet's Info tab and the engine row (phone) and the information card. On a touch device
 * with `navigator.share` the system share sheet is the first entry. The QR code is made by src/app/qr.ts, loaded on the first open.
 * An embed keeps its own bar tools and has no Share.
 */
export function installShare(app: App) {
  if (document.documentElement.dataset.embed === '1') return;
  const svg = (inner: string) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${inner}</svg>`;
  const mk = (id: string, icon: string, cls = 'share-item') => {
    const b = document.createElement('button');
    b.type = 'button'; b.id = id; b.className = cls;
    b.innerHTML = `${svg(icon)}<span class="lbl"></span>`;
    return b;
  };

  // the popover
  const el = document.createElement('div');
  el.id = 'share'; el.className = 'popover share'; el.setAttribute('role', 'dialog'); el.hidden = true;
  const title = document.createElement('h2');
  const list = document.createElement('div');
  list.className = 'share-list';
  const native = mk('share-native', SHARE_ICON), copy = mk('share-copy', LINK_ICON), png = mk('share-png', PNG_ICON);
  const touchShare = typeof navigator.share === 'function' && matchMedia('(pointer: coarse)').matches;
  native.hidden = !touchShare;
  list.append(native, copy, png);
  const qrBox = document.createElement('div');
  qrBox.className = 'share-qr';
  const qr = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  qr.id = 'share-qr'; qr.setAttribute('role', 'img');
  qr.setAttribute('width', String(QR_PX)); qr.setAttribute('height', String(QR_PX));
  qrBox.append(qr);
  el.append(title, list, qrBox);
  document.body.append(el);

  // the triggers: header (desktop, tablet), engine row and Info tab (phone), card
  const header = mk('btn-share', SHARE_ICON, 'btn tool');
  header.setAttribute('aria-haspopup', 'dialog'); header.setAttribute('aria-expanded', 'false'); header.setAttribute('aria-controls', 'share');
  document.querySelector('.top-actions')?.insertBefore(header, document.getElementById('btn-embed'));
  const pop = new Popover(el, header);
  pop.width = 264;
  const row = Object.assign(document.createElement('div'), { id: 'dock-tools', className: 'dock-row dock-tools' });
  const dockBtn = mk('btn-share-dock', SHARE_ICON, 'dock-toggle');
  row.append(dockBtn);
  app.regimes.dock.append(row);
  const sheetBtn = mk('btn-share-sheet', SHARE_ICON, 'btn');
  $('info-default').append(sheetBtn);
  for (const b of [dockBtn, sheetBtn]) { b.dataset.popoverFor = 'share'; b.setAttribute('aria-haspopup', 'dialog'); b.addEventListener('click', () => pop.toggleFrom(b)); }

  const paint = () => {
    const l = app.lang, label = tx('shareLabel', l);
    title.textContent = tx('shareTitle', l);
    el.setAttribute('aria-label', tx('shareTitle', l));
    for (const b of [header, dockBtn, sheetBtn]) { b.querySelector('.lbl')!.textContent = label; b.setAttribute('aria-label', label); b.title = label; }
    native.querySelector('.lbl')!.textContent = tx('shareVia', l);
    copy.querySelector('.lbl')!.textContent = tc('copyLink', l);
    png.querySelector('.lbl')!.textContent = tx('snapLabel', l);
    png.title = `${tx('snapLabel', l)} (P)`;
    qr.setAttribute('aria-label', tx('shareQr', l));
  };
  paint();
  app.bus.on('lang', paint);

  // the link of the view on screen: the hash is written 150 ms after a change, so wait for it
  const viewLink = async () => { app.url.writeHash(); await new Promise((r) => setTimeout(r, 190)); return location.href; };
  let drawn = '';
  const drawCode = async () => {
    const url = await viewLink();
    if (url === drawn || !pop.isOpen) return;
    try {
      const { qrSvg } = await import('./qr');
      const [inner, total] = qrSvg(url).split('|');
      qr.setAttribute('viewBox', `0 0 ${total} ${total}`);
      qr.innerHTML = inner;
      drawn = url;
      qrBox.dataset.on = '1';
    } catch { qrBox.dataset.on = '0'; } // a link too long for the code: the other two entries still work
  };
  const open = pop.open.bind(pop);
  pop.open = () => { qrBox.dataset.on = drawn ? '1' : '0'; open(); void drawCode(); };

  copy.addEventListener('click', () => { pop.close(); void app.cards.copyLink(); });
  png.addEventListener('click', () => { pop.close(); void app.snapshot.save(); });
  native.addEventListener('click', async () => {
    const url = await viewLink();
    pop.close();
    try { await navigator.share({ title: document.title, url }); } catch { /* cancelled */ }
  });

  app.share = pop;
  return pop;
}
