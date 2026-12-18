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

// The site may live under a sub-path (e.g. /showcase/). Set BASE_PATH at build time.
export default defineConfig({
  base: process.env.BASE_PATH ?? './',
  plugins: [buildStats()],
  // two pages: the viewer (index.html) and the sales page (overview/index.html, served at <base>overview/)
  build: { target: 'es2022', chunkSizeWarningLimit: 700, rollupOptions: { input: { index: resolve(__dirname, 'index.html'), overview: resolve(__dirname, 'overview/index.html') } } },
  server: { host: '127.0.0.1' },
  preview: { host: '127.0.0.1' },
});
