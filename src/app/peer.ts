import type { ProductListItem } from '../types';
import type { App } from './context';
import type { EnvId } from './environment';
import { modeOf } from './dom';
import { afterPrefetch, manifest, saveBytes } from './prefetch';

/**
 * Soft product switch. The page keeps a second, fully booted copy of the viewer for the other product in a hidden same-origin
 * iframe (the "peer"): its model, hotspots, parts list, cards and configurator are all built, its shaders compiled, its frame loop
 * paused. Choosing that product shows the peer (a short crossfade) and pauses this copy: no network, no decode, no rebuild, so the
 * switch is one frame plus the fade. Going back shows this copy again. The renderer, scene and UI of each product stay what they
 * are; only the language and the intro/viewer state travel across. The peer is built after the other product's files have been
 * prefetched and the viewer has been idle for a moment, never on Data Saver / 2g, on low-memory devices or in an embed. When the
 * peer is not there yet (or this is a third product), the switcher falls back to the page reload.
 */
export interface PeerState { lang: string; mode: string; view: string; env: string }
interface Host { id: string; enter(s: PeerState): void; setIdle(on: boolean): void; ready(s?: PeerState): boolean }
type W = Window & { __scHome?: Host & { takeover(s: PeerState): void }; __scPeerApp?: Host; __scSoftTo?: (id: string) => boolean };

const NAME = 'sc-peer';
export const isPeer = window.name === NAME;
/** This copy's own query string, read once at load: while the other copy is showing it rewrites the top page's address, so `location.search` can no longer be trusted. */
export const baseSearch = location.search;
const FADE = 180;

/** Where a reload-style switch must navigate: the top page (a peer is an iframe of it). */
export const navigate = (dest: string) => { (isPeer && window.top ? window.top.location : location).assign(dest); };

/** True while this copy is paused behind the other one (the loop draws nothing, the URL is not written). */
export const idle = () => document.documentElement.dataset.peerIdle === '1';

/** Keeps the address bar of the top page on the product that is showing. */
/** The page that shows (the top one) carries the title and language of the copy that is on screen: bookmarks and screen readers read the top page. */
export function mirrorHead() {
  if (!isPeer || idle()) return;
  try { window.top!.document.title = document.title; window.top!.document.documentElement.lang = document.documentElement.lang; } catch { /* cross-origin host */ }
}

export function mirrorUrl(hash: string) {
  if (!isPeer || idle()) return;
  try { window.top!.history.replaceState(null, '', `${window.top!.location.pathname}${baseSearch}${hash}`); } catch { /* cross-origin host: the bar stays */ }
}

export function installPeer(app: App, list: ProductListItem[]) {
  const w = window as W;
  /** The environment this product shows for the visitor's: the same one when it offers it (hangar to hangar), otherwise its own default, the studio. */
  const envFor = (s?: PeerState): EnvId => (s?.env && app.environment.offers(s.env as EnvId) ? (s.env as EnvId) : 'studio');
  const host: Host = {
    id: app.product.id,
    // a copy still on the lite proxy is not shown; nor one whose room for the visitor's environment is not built yet (it would pop in)
    ready: (s) => document.body.dataset.state === 'ready' && document.documentElement.dataset.lod !== 'lite' && (envFor(s) === 'studio' || app.environment.roomReady),
    setIdle(on) { document.documentElement.dataset.peerIdle = on ? '1' : '0'; if (!on) window.dispatchEvent(new Event('resize')); },
    enter(s) {
      // the visitor's language and where they are (intro or viewer, and the view mode) carry over
      if (s.lang !== app.lang) document.querySelector<HTMLButtonElement>(`.lang button[data-lang="${s.lang}"]`)?.click();
      if (s.mode !== 'intro' && modeOf() === 'intro') app.modes.startExplore();
      if (s.mode !== 'intro' && app.viewModes.includes(s.view as never)) app.rig.setViewMode(s.view as never, true);
      // the environment is set before the copy is shown (instant, in the same task as the show), so its first visible frame is already the right room
      if (app.environment.current !== envFor(s)) void app.environment.set(envFor(s), { instant: true });
      app.url.writeHash();
      host.setIdle(false);
      // the peer wrote its title and language into this top page while it showed: the top copy takes its own back
      if (isPeer) mirrorHead(); else { app.text.setText(); document.documentElement.lang = app.lang; }
    },
  };
  if (isPeer) {
    // the peer starts paused as soon as its first frame is drawn; the page shows it by calling enter()
    host.setIdle(true);
    w.__scPeerApp = host;
    app.bus.on('lang', mirrorHead);
    return;
  }
  w.__scHome = { ...host, takeover: () => undefined };
  if (document.documentElement.dataset.embed === '1' || saveBytes() || ((navigator as { deviceMemory?: number }).deviceMemory ?? 8) < 4) return;
  const other = list.find((p) => p.id !== app.product.id && manifest()?.products[p.id]);
  if (!other) return;

  let frame: HTMLIFrameElement | undefined;
  const state = (): PeerState => ({ lang: app.lang, mode: modeOf(), view: app.rig.viewMode, env: app.environment.current });
  const peerApp = () => (frame?.contentWindow as W | null | undefined)?.__scPeerApp;
  const show = (on: boolean) => {
    if (!frame) return;
    // the copy on screen is the one assistive technology and the Tab key see; the page underneath is inert meanwhile
    for (const el of document.body.children) if (el !== frame) el.toggleAttribute('inert', on);
    frame.setAttribute('aria-hidden', String(!on));
    if (on) frame.removeAttribute('tabindex'); else frame.tabIndex = -1;
    if (on) { frame.style.visibility = 'visible'; frame.style.pointerEvents = 'auto'; void frame.offsetWidth; frame.style.opacity = '1'; } else {
      frame.style.opacity = '0'; frame.style.pointerEvents = 'none';
      window.setTimeout(() => { if (frame && frame.style.opacity === '0') frame.style.visibility = 'hidden'; }, FADE + 40);
    }
  };

  // env(safe-area-inset-*) is 0 inside an iframe, so the peer copy gets this page's measured insets as root properties (--safe-t/b/l in style.css)
  const pushInsets = () => {
    const root = frame?.contentDocument?.documentElement;
    if (!frame || !root) return;
    const probe = document.createElement('div');
    probe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top,0px) 0 env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)';
    document.body.append(probe);
    const cs = getComputedStyle(probe);
    const v = { '--safe-t': cs.paddingTop, '--safe-b': cs.paddingBottom, '--safe-l': cs.paddingLeft };
    probe.remove();
    let changed = false;
    for (const [k, val] of Object.entries(v)) if (root.style.getPropertyValue(k) !== val) { root.style.setProperty(k, val); changed = true; }
    // the sheet measures itself on resize
    if (changed) frame.contentWindow?.dispatchEvent(new Event('resize'));
  };
  window.addEventListener('resize', pushInsets);
  window.addEventListener('orientationchange', pushInsets);

  // the other copy takes over (called from this page's switcher)
  w.__scSoftTo = (id: string) => {
    const p = peerApp();
    const st = state();
    if (id !== other.id || !p || !p.ready(st) || !frame) return false;
    p.enter(st);
    host.setIdle(true);
    show(true);
    frame.contentWindow?.focus();
    return true;
  };
  // and back (called from the peer's switcher)
  w.__scHome.takeover = (s: PeerState) => {
    host.enter(s);
    show(false);
    window.focus();
  };

  afterPrefetch(() => {
    const go = () => {
      if (frame || document.hidden) return;
      const u = new URL(location.href);
      if (other.id === list[0].id) u.searchParams.delete('product'); else u.searchParams.set('product', other.id);
      frame = document.createElement('iframe');
      frame.name = NAME; frame.title = ''; frame.setAttribute('aria-hidden', 'true'); frame.tabIndex = -1;
      frame.style.cssText = `position:fixed;inset:0;width:100%;height:100%;border:0;z-index:55;background:#1b1c1f;visibility:hidden;opacity:0;pointer-events:none;transition:opacity ${FADE}ms cubic-bezier(0.645,0.045,0.355,1)`;
      frame.src = `${u.pathname}${u.search}#lang=${app.lang}`;
      frame.addEventListener('load', pushInsets);
      document.body.append(frame);
    };
    const ric = (window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => void }).requestIdleCallback;
    window.setTimeout(() => (ric ? ric(go, { timeout: 6000 }) : go()), 2500);
  });
}

/** The switcher asks first: true when the switch was done in place. */
export function softSwitch(app: App, id: string): boolean {
  const w = window as W;
  if (isPeer) {
    const home = (window.parent as W).__scHome;
    const st: PeerState = { lang: app.lang, mode: modeOf(), view: app.rig.viewMode, env: app.environment.current };
    if (!home || id !== home.id || !home.ready(st)) return false;
    home.takeover(st);
    document.documentElement.dataset.peerIdle = '1';
    return true;
  }
  return !!w.__scSoftTo?.(id);
}
