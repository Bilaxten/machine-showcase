// Prints the size of the built bundle (raw + gzip) after `vite build`.
// "initial" = what a first visit downloads; "lazy" = only fetched when a GLB model needs it.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join, relative, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = join(fileURLToPath(new URL('..', import.meta.url)), 'dist');
const walk = (d) => readdirSync(d).flatMap((f) => {
  const p = join(d, f);
  return statSync(p).isDirectory() ? walk(p) : [p];
});
const html = readFileSync(join(dist, 'index.html'), 'utf8');
const linked = [...html.matchAll(/(?:src|href)="\.?\/?(assets\/[^"]+)"/g)].map((m) => m[1]);
const css = linked.filter((f) => f.endsWith('.css')).map((f) => readFileSync(join(dist, f), 'utf8')).join('\n');
const fonts = [...css.matchAll(/url\(\.?\/?(?:\.\.\/)?(?:assets\/)?([^)]+\.woff2)\)/g)].map((m) => `assets/${m[1]}`);
const defaultProduct = JSON.parse(readFileSync(join(dist, 'products/index.json'), 'utf8')).default;
const initialSet = new Set(['index.html', 'products/index.json', `products/${defaultProduct}/product.json`, ...linked, ...fonts.filter((f) => f.includes('latin-wght'))]);

const size = (f) => {
  const buf = readFileSync(join(dist, f));
  const g = ['.js', '.css', '.html', '.json', '.svg'].includes(extname(f)) ? gzipSync(buf).length : buf.length;
  return { raw: buf.length, gz: g };
};
const files = walk(dist).map((p) => relative(dist, p).split(sep).join('/')).filter((f) => !f.startsWith('vendor/')).sort();
const line = (f, s) => `  ${f.padEnd(52)} ${(s.raw / 1024).toFixed(1).padStart(8)} kB  gzip ${(s.gz / 1024).toFixed(1).padStart(8)} kB`;
let iRaw = 0, iGz = 0, lRaw = 0;
console.log('\nbuild output, initial load:');
for (const f of files.filter((x) => initialSet.has(x))) { const s = size(f); iRaw += s.raw; iGz += s.gz; console.log(line(f, s)); }
console.log(`  ${'INITIAL TOTAL'.padEnd(52)} ${(iRaw / 1024).toFixed(1).padStart(8)} kB  gzip ${(iGz / 1024).toFixed(1).padStart(8)} kB`);
console.log('lazy (fetched on demand: Turkish glyphs, GLB decoders):');
for (const f of files.filter((x) => !initialSet.has(x))) { const s = size(f); lRaw += s.raw; console.log(line(f, s)); }
console.log(`  ${'LAZY TOTAL'.padEnd(52)} ${(lRaw / 1024).toFixed(1).padStart(8)} kB\n`);

// Budget: the JavaScript of a first visit stays under 250 kB gzip.
const jsGz = files.filter((f) => initialSet.has(f) && f.endsWith('.js')).reduce((a, f) => a + size(f).gz, 0);
console.log(`initial JS budget: ${(jsGz / 1024).toFixed(1)} / 250 kB gzip`);
if (jsGz > 250 * 1024) { console.error('FAIL: initial JS is over the 250 kB gzip budget'); process.exit(1); }
