import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import { writeBuildStats } from './scripts/build-stats.mjs';

/** Writes dist/build-stats.json (sizes the About dialog shows) after every production build, including the publish script's. */
const buildStats = (): Plugin => {
  let outDir = 'dist';
  return {
    name: 'build-stats',
    apply: 'build',
    configResolved(c) { outDir = resolve(c.root, c.build.outDir); },
    closeBundle: { order: 'post', handler() { try { writeBuildStats(outDir); } catch (e) { console.warn('build-stats:', (e as Error).message); } } },
  };
};


/**
 * Speed manifest: a few hundred bytes of JSON baked into index.html (%SC_MANIFEST%) so the inline script can start the product's data
 * and model download at the very first parse, without waiting for products/index.json -> product.json. Each file carries a short content
 * hash; the page fetches `file?v=<hash>` with cache 'force-cache', so a warm visit never revalidates (the host sends max-age=0 for
 * these un-hashed names) and a changed model gets a new URL. `po` is the poster name prefix when the product has posters.
 */
const speedManifest = (): Plugin => ({
  name: 'speed-manifest',
  transformIndexHtml(html) {
    if (!html.includes('%SC_MANIFEST%')) return html;
    const pub = resolve(__dirname, 'public');
    const hash = (f: string) => createHash('sha1').update(readFileSync(f)).digest('hex').slice(0, 8);
    const idx = JSON.parse(readFileSync(resolve(pub, 'products/index.json'), 'utf8')) as { default: string; products?: { id: string }[] };
    const products: Record<string, { m?: string; v?: string; l?: string; lv?: string; d?: string; dv?: string; j: string; po?: string; pv?: string }> = {};
    for (const id of new Set([idx.default, ...(idx.products ?? []).map((p) => p.id)])) {
      const pj = resolve(pub, 'products', id, 'product.json');
      if (!existsSync(pj)) continue;
      const data = JSON.parse(readFileSync(pj, 'utf8')) as { model?: { src?: string } };
      const e: { m?: string; v?: string; l?: string; lv?: string; d?: string; dv?: string; j: string; po?: string; pv?: string } = { j: hash(pj) };
      const src = data.model?.src;
      if (src && existsSync(resolve(pub, 'products', id, src))) { e.m = src; e.v = hash(resolve(pub, 'products', id, src)); }
      // the lite proxy (scripts/make-lite.mjs): `model-lite.glb` next to the model, same nodes at about a tenth of the triangles
      const lite = src?.replace(/\.glb$/i, '-lite.glb');
      if (lite && lite !== src && existsSync(resolve(pub, 'products', id, lite))) { e.l = lite; e.lv = hash(resolve(pub, 'products', id, lite)); }
      // the middle model of the light tier, where the light one is too coarse to stay (scripts/make-lite.mjs)
      const mid = src?.replace(/\.glb$/i, '-mid.glb');
      if (mid && mid !== src && existsSync(resolve(pub, 'products', id, mid))) { e.d = mid; e.dv = hash(resolve(pub, 'products', id, mid)); }
      const po = id === idx.default ? '' : `${id}-`; // the default product keeps the original poster names
      const posters = ['desktop', 'portrait', 'phone', 'embed'].map((k) => resolve(pub, 'poster', `${po}${k}.webp`)).filter(existsSync);
      if (existsSync(resolve(pub, 'poster', `${po}desktop.webp`))) {
        e.po = po;
        e.pv = createHash('sha1').update(Buffer.concat(posters.map((f) => readFileSync(f)))).digest('hex').slice(0, 8);
      }
      // the scroll story's own posters (scripts/story-posters.mjs): the story's opening frame per aspect
      const sp = ['desktop', 'portrait', 'phone'].map((k) => resolve(pub, 'poster', `story-${po}${k}.webp`)).filter(existsSync);
      if (sp.length === 3) e.sp = createHash('sha1').update(Buffer.concat(sp.map((x) => readFileSync(x)))).digest('hex').slice(0, 8);
      products[id] = e;
    }
    return html.replace('%SC_MANIFEST%', JSON.stringify({ def: idx.default, ix: hash(resolve(pub, 'products/index.json')), products }));
  },
});

/**
 * The chunks the boot imports dynamically (the glTF loader and its decoder, the environment module) are discovered only
 * when the main script runs: on a slow link that is one more round trip each. Modulepreload links in index.html fetch them in parallel
 * with the main script.
 */
const bootPreload = (): Plugin => {
  let base = './';
  return {
    name: 'boot-preload',
    apply: 'build',
    configResolved(c) { base = c.base; },
    transformIndexHtml: {
      order: 'post',
      handler(_html, ctx) {
        if (!ctx.bundle || ctx.path !== '/index.html') return;
        const join = (f: string) => (base.endsWith('/') ? base : `${base}/`) + f;
        const tags = Object.values(ctx.bundle)
          .filter((c) => c.type === 'chunk' && /^assets\/(GLTFLoader|meshopt_decoder|environment)[.-]/.test(c.fileName))
          .map((c) => ({ tag: 'link' as const, attrs: { rel: 'modulepreload', crossorigin: '', href: join(c.fileName) }, injectTo: 'head' as const }));
        return tags;
      },
    },
  };
};

// The site may live under a sub-path (e.g. /showcase/). Set BASE_PATH at build time.
export default defineConfig({
  base: process.env.BASE_PATH ?? './',
  plugins: [buildStats(), speedManifest(), bootPreload()],
  // pages: the viewer (index.html), the sales page (overview/index.html, served at <base>overview/), the scroll story (story/index.html) and its host demo
  // the room's texture painter (src/app/room-paint/worker.ts) is a module worker, loaded from the same origin
  worker: { format: 'es' },
  // target es2022 browsers all have native modulepreload or load the chunks through the import graph: the polyfill (0.4 kB gzip of first-visit JS) is not needed
  build: { target: 'es2022', modulePreload: { polyfill: false }, chunkSizeWarningLimit: 700, rollupOptions: { input: { index: resolve(__dirname, 'index.html'), overview: resolve(__dirname, 'overview/index.html'), story: resolve(__dirname, 'story/index.html'), storyDemo: resolve(__dirname, 'story/embed-demo.html') } } },
  server: { host: '127.0.0.1' },
  preview: { host: '127.0.0.1' },
});
