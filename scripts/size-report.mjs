// Prints the size of the built bundle (raw + gzip) after `vite build`.
// "initial" = what a first visit downloads; "lazy" = only fetched when a GLB model needs it.
import { fileURLToPath } from 'node:url';
import { join, relative, sep } from 'node:path';
import { initialSet as initialFiles, size as sizeOf, walk, computeStats } from './build-stats.mjs';

const dist = join(fileURLToPath(new URL('..', import.meta.url)), 'dist');
const initialSet = initialFiles(dist).set;
const size = (f) => sizeOf(dist, f);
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
const jsGz = computeStats(dist).jsGzip; // the same figure the About dialog shows (dist/build-stats.json)
console.log(`initial JS budget: ${(jsGz / 1024).toFixed(1)} / 250 kB gzip`);
if (jsGz > 250 * 1024) { console.error('FAIL: initial JS is over the 250 kB gzip budget'); process.exit(1); }
