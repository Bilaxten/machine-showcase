import { tn } from '../i18n2';
import { isMobile } from '../ui';
import type { App } from './context';

/**
 * One "Help & about" menu: the header's Help button opens the help popover (a bottom sheet on a phone), and About is its first item
 * (it used to be a header button of its own). The button's text follows the language; the X closes the sheet; opening About closes the menu.
 */
export function installHelpMenu(app: App) {
  const btn = app.el.btnHelp;
  const label = btn.querySelector<HTMLElement>('.lbl')!;
  // the long word ("Help & about") on a wide window, the short one ("Help") where the header is tight (src/ui4.css)
  label.innerHTML = '<span class="l-long"></span><span class="l-short"></span>';
  const x = document.getElementById('help-x') as HTMLButtonElement | null;
  const about = document.getElementById('btn-about') as HTMLButtonElement | null;
  const paint = () => {
    const s = tn('helpAbout', app.lang);
    label.querySelector('.l-long')!.textContent = s;
    label.querySelector('.l-short')!.textContent = tn('helpShort', app.lang);
    btn.setAttribute('aria-label', s);
    btn.title = `${s} (?)`;
  };
  x?.addEventListener('click', () => app.help.close(true));
  // the About modal returns focus to whoever opened it: that is the Help & about button, not the item inside the closed menu
  about?.addEventListener('click', () => { btn.focus({ preventScroll: true }); app.help.close(); }, true);
  app.bus.on('lang', paint);
  paint();

  // the keyboard: the 3D view can hold the focus; what it then does, and the list of shortcuts in Help, load on first need
  const view = app.stage.renderer.domElement;
  view.tabIndex = 0;
  const name = () => view.setAttribute('aria-label', app.lang === 'tr' ? '3B görünüm' : '3D view');
  app.bus.on('lang', name);
  name();
  let keys: Promise<void> | undefined;
  const load = () => { keys ??= import('./keys').then((m) => m.installKeys(app), () => { keys = undefined; }); };
  view.addEventListener('focus', load);
  const open = app.help.open.bind(app.help);
  // a phone: the whole width, or a strip of the header's green button looks out beside it
  app.help.open = () => { load(); app.help.width = isMobile() ? 720 : 340; open(); };
}
