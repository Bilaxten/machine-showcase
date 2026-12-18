import type { ProductListItem } from '../types';
import { base } from './dom';

/** What the build baked into index.html (vite.config.ts speedManifest): per product the model file, content hashes and the poster prefix. */
export interface SpeedManifest { def: string; ix?: string; products: Record<string, { m?: string; v?: string; l?: string; lv?: string; j: string; po?: string; pv?: string }> }
export const manifest = (): SpeedManifest | undefined => (window as unknown as { __early?: { man?: SpeedManifest } }).__early?.man ?? undefined;

const dirOf = (id: string) => `${new URL(base, document.baseURI).href}products/${id}/`;
export const dataUrl = (id: string) => { const e = manifest()?.products[id]; return e ? `${dirOf(id)}product.json?v=${e.j}` : ''; };
export const modelUrl = (id: string) => { const e = manifest()?.products[id]; return e?.m ? `${dirOf(id)}${e.m}?v=${e.v}` : ''; };
export const liteUrl = (id: string) => { const e = manifest()?.products[id]; return e?.l ? `${dirOf(id)}${e.l}?v=${e.lv}` : ''; };

/** The poster file for the current screen shape, the same pick the inline poster script in index.html makes (never an embed here). */
export function posterUrl(id: string): string {
  const e = manifest()?.products[id];
  if (!e || typeof e.po !== 'string') return '';
  const r = innerWidth / innerHeight, kind = r < 0.55 ? 'phone' : r < 1 ? 'portrait' : 'desktop';
  return `${new URL(base, document.baseURI).href}poster/${e.po}${kind}.webp?v=${e.pv}`;
}

/** Where the viewer is told not to spend bytes in the background: Data Saver, or a 2g link. */
export function saveBytes(): boolean {
  const c = (navigator as { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  return !!c && (c.saveData === true || /(^|-)2g$/.test(c.effectiveType ?? ''));
}

const done = new Set<string>();
const afterCbs: (() => void)[] = [];
let prefetchDone = false;
/** Runs once the background fetch of all other products has finished (the soft-switch peer is built then). */
export const afterPrefetch = (cb: () => void) => { if (prefetchDone) cb(); else afterCbs.push(cb); };
/** Ids whose files the background fetch has finished (tests read it through window.__showcase.prefetched). */
export const prefetched = () => [...done];

/** The poster as an object URL, once the background fetch (or the switch click) has it; the switch veil shows it without a round trip. */
const posters = new Map<string, string>();
export const cachedPoster = (id: string) => posters.get(id);
export async function loadPoster(id: string): Promise<string | undefined> {
  const hit = posters.get(id);
  if (hit) return hit;
  const u = posterUrl(id);
  if (!u) return undefined;
  try {
    const r = await fetch(u, { cache: 'force-cache' });
    if (!r.ok) return undefined;
    const url = URL.createObjectURL(await r.blob());
    posters.set(id, url);
    return url;
  } catch { return undefined; }
}

/**
 * Background fetch of the other products, once the viewer is interactive and the browser is idle: each one's product.json, model and
 * poster, fetched with the same URLs and cache mode the page's own start uses (`?v=<hash>`, 'force-cache'), so choosing it later finds
 * everything in the HTTP cache: no network on the switch, the poster is there at once. Nothing is decoded here (a glTF parse is
 * ~15 ms; the cost of a switch is booting the viewer, not the model bytes). Skipped on Data Saver and 2g, in an embed (it locks its
 * product) and in a hidden tab; low priority, one file at a time, so it never competes with what the visitor is doing.
 */
export function prefetchOthers(currentId: string, list: ProductListItem[]) {
  if (saveBytes() || document.documentElement.dataset.embed === '1') return;
  const man = manifest();
  if (!man) return;
  const ids = list.map((p) => p.id).filter((id) => id !== currentId && man.products[id]);
  if (!ids.length) return;
  const get = async (url: string) => {
    if (!url) return;
    const r = await fetch(url, { cache: 'force-cache', priority: 'low' } as RequestInit);
    if (!r.ok) throw new Error(url);
    await r.arrayBuffer(); // read to the end: only a complete body is stored in the cache
  };
  const run = async () => {
    for (const id of ids) {
      try {
        await get(posterUrl(id));
        await get(dataUrl(id));
        await get(liteUrl(id)); // a few hundred bytes of work: the peer copy starts the same way as any first open
        await get(modelUrl(id));
        done.add(id);
        void loadPoster(id);
      } catch { /* offline or blocked: the switch just loads it then */ }
    }
    performance.mark('sc:prefetch-done');
    prefetchDone = true;
    afterCbs.splice(0).forEach((cb) => cb());
  };
  const start = () => { if (document.hidden) { document.addEventListener('visibilitychange', start, { once: true }); return; } void run(); };
  const idle = (window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => void }).requestIdleCallback;
  window.setTimeout(() => (idle ? idle(start, { timeout: 4000 }) : start()), 1200);
}
