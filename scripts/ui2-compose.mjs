// Contact sheet for UI round 2: each chosen frame as "before | after" side by side, labelled.
// Usage: node scripts/ui2-compose.mjs <beforeDir> <afterDir> <out.png>   (frames come from scripts/ui2-sheet.mjs)
import sharp from 'sharp';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const [before, after, out] = process.argv.slice(2);
// size-lang-frame, grouped so one row holds frames of the same size
const GROUPS = [
  { h: 430, per: 2, frames: ['1440-en-01-intro', '1440-en-02-inspect-turbofan', '1440-en-03b-card-details', '1440-en-04-product-menu', '1440-en-05-share', '1440-en-06-help-menu', '1440-en-10-configure', '1440-tr-03-card'] },
  { h: 430, per: 2, frames: ['1280-en-03-card', '1280-tr-10-configure', '1280-tr-04-product-menu', '1280-tr-06-help-menu'] },
  { h: 560, per: 3, frames: ['820-en-02-inspect-turbofan', '820-en-03b-card-details', '820-en-10-configure', '820-en-04-product-menu', '820-en-11-hangar', '820-en-12-factory', '820-tr-02-inspect-turbofan', '820-tr-10-configure', '820-en-08-tour-step'] },
  { h: 640, per: 4, frames: ['390-en-01-intro', '390-en-03-card', '390-en-03b-card-full', '390-en-04-product-menu', '390-en-05-share', '390-en-06-help-menu', '390-en-07-more', '390-en-08-tour-step', '390-en-10-configure', '390-en-11-hangar', '390-en-12-factory', '390-en-09-inspect-pump'] },
];
const label = (w, text) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="22"><rect width="${w}" height="22" fill="#101113"/><text x="6" y="15" font-family="Arial" font-size="12" fill="#9aa0a6">${text.replace(/&/g, '&amp;')}</text></svg>`);

const rows = [];
for (const g of GROUPS) {
  const cells = [];
  for (const f of g.frames) {
    const pair = [];
    for (const [dir, tag] of [[before, 'before'], [after, 'after']]) {
      const p = `${dir}/${f}.png`;
      if (!existsSync(p)) { pair.push(null); continue; }
      const buf = await sharp(p).resize({ height: g.h }).png().toBuffer();
      const m = await sharp(buf).metadata();
      pair.push({ buf, w: m.width, tag });
    }
    if (!pair[0] && !pair[1]) continue;
    const w0 = pair[0]?.w ?? pair[1].w, w1 = pair[1]?.w ?? w0;
    const w = w0 + w1 + 6;
    const comps = [{ input: label(w, f), left: 0, top: 0 }];
    if (pair[0]) comps.push({ input: pair[0].buf, left: 0, top: 22 });
    if (pair[1]) comps.push({ input: pair[1].buf, left: w0 + 6, top: 22 });
    comps.push({ input: label(w0, 'before'), left: 0, top: 22 + g.h - 0 });
    const cell = await sharp({ create: { width: w, height: g.h + 44, channels: 3, background: '#2a2c30' } }).composite([
      ...comps.slice(0, comps.length - 1),
      { input: label(w0, 'before'), left: 0, top: g.h + 22 },
      { input: label(w1, 'after'), left: w0 + 6, top: g.h + 22 },
    ]).png().toBuffer();
    cells.push({ buf: cell, w, h: g.h + 44 });
  }
  for (let i = 0; i < cells.length; i += g.per) rows.push(cells.slice(i, i + g.per));
}
const GAP = 14;
const widths = rows.map((r) => r.reduce((a, c) => a + c.w, 0) + GAP * (r.length - 1));
const W = Math.max(...widths);
const H = rows.reduce((a, r) => a + Math.max(...r.map((c) => c.h)) + GAP, GAP);
const comps = [];
let y = GAP;
for (const r of rows) {
  let x = GAP;
  for (const c of r) { comps.push({ input: c.buf, left: x, top: y }); x += c.w + GAP; }
  y += Math.max(...r.map((c) => c.h)) + GAP;
}
mkdirSync(dirname(out), { recursive: true });
await sharp({ create: { width: W + GAP, height: H, channels: 3, background: '#17181a' } }).composite(comps).png({ compressionLevel: 9 }).toFile(out);
console.log(`sheet ${W + GAP}x${H} -> ${out}`);
