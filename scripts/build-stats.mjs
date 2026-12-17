// Figures about the production build that the About dialog shows (JavaScript size, model size, what a first visit downloads).
// They are measured from the files in dist/ every build and written to dist/build-stats.json, so they cannot drift from the code:
// the vite plugin in vite.config.ts calls writeBuildStats() after every build (also the publish script's), size-report.mjs prints the same numbers.
import { readdirSync, readFileSync, statSync, writeFileSync, existsSync } from 'node:fs';
import { brotliCompressSync, gzipSync } from 'node:zlib';
import { join, relative, extname, sep } from 'node:path';

/** Code and data a first visit fetches before the model is usable, besides the files the HTML links (dynamic imports on the boot path). */
const BOOT_CHUNKS = /^assets\/(GLTFLoader|meshopt_decoder|environment|HDRLoader)[-.]/;

export const walk = (d) => readdirSync(d).flatMap((f) => {
  const p = join(d, f);
  return statSync(p).isDirectory() ? walk(p) : [p];
});

/** Files of the first load: the HTML, the data, what the HTML links and the Latin fonts the CSS names. */
export function initialSet(dist) {
  const html = readFileSync(join(dist, 'index.html'), 'utf8');
  const linked = [...html.matchAll(/(?:src|href)="(?:\.\/|\/[^"/]*\/|\/)?(assets\/[^"]+)"/g)].map((m) => m[1]);
  const css = linked.filter((f) => f.endsWith('.css')).map((f) => readFileSync(join(dist, f), 'utf8')).join('\n');
  const fonts = [...css.matchAll(/url\(\.?\/?(?:\.\.\/)?(?:assets\/)?([^)]+\.woff2)\)/g)].map((m) => `assets/${m[1]}`);
  const defaultProduct = JSON.parse(readFileSync(join(dist, 'products/index.json'), 'utf8')).default;
  return { linked, defaultProduct, set: new Set(['index.html', 'products/index.json', `products/${defaultProduct}/product.json`, ...linked, ...fonts.filter((f) => f.includes('latin-wght'))]) };
}

/** Transfer size of a file as a host would serve it: gzip for text, as is for the rest. */
export const size = (dist, f) => {
  const buf = readFileSync(join(dist, f));
  const text = ['.js', '.css', '.html', '.json', '.svg'].includes(extname(f));
  return { raw: buf.length, gz: text ? gzipSync(buf).length : buf.length };
};

export function computeStats(dist) {
  const { set, defaultProduct } = initialSet(dist);
  const files = walk(dist).map((p) => relative(dist, p).split(sep).join('/')).filter((f) => !f.startsWith('vendor/'));
  const jsGzip = files.filter((f) => set.has(f) && f.endsWith('.js')).reduce((a, f) => a + size(dist, f).gz, 0);
  const model = JSON.parse(readFileSync(join(dist, `products/${defaultProduct}/product.json`), 'utf8')).model?.src;
  const glb = model ? readFileSync(join(dist, `products/${defaultProduct}/${model}`)) : Buffer.alloc(0);
  const modelBrotli = glb.length ? brotliCompressSync(glb).length : 0;
  const boot = files.filter((f) => BOOT_CHUNKS.test(f) && !set.has(f)).concat(existsSync(join(dist, 'env/studio.hdr')) ? ['env/studio.hdr'] : []);
  const firstVisitBytes = [...set].filter((f) => existsSync(join(dist, f))).concat(boot).reduce((a, f) => a + size(dist, f).gz, 0) + glb.length; // the model as stored: hosts do not always compress .glb
  return { jsGzip, modelBytes: glb.length, modelBrotli, firstVisitBytes };
}

export function writeBuildStats(dist) {
  const stats = computeStats(dist);
  writeFileSync(join(dist, 'build-stats.json'), `${JSON.stringify(stats)}\n`);
  return stats;
}
