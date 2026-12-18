// Before/after contact sheet: node scripts/hangar-sheet.mjs <dir with {desktop,ipad,phone}-{intro,inspect}-{before,after}.png>
import sharp from 'sharp';
import { join } from 'node:path';
const dir = process.argv[2], H = 560;
const cols = [];
for (const v of ['desktop', 'ipad', 'phone']) for (const m of ['intro', 'inspect']) {
  const pair = [];
  for (const t of ['before', 'after']) pair.push(await sharp(join(dir, `${v}-${m}-${t}.png`)).resize({ height: H }).png().toBuffer());
  cols.push(pair);
}
const metas = await Promise.all(cols.flat().map((b) => sharp(b).metadata()));
const rowW = (i) => metas[i * 2].width + metas[i * 2 + 1].width + 10;
const W = Math.max(...cols.map((_, i) => rowW(i)));
const comps = []; let y = 0;
cols.forEach((pair, i) => { comps.push({ input: pair[0], left: 0, top: y }, { input: pair[1], left: metas[i * 2].width + 10, top: y }); y += H + 10; });
await sharp({ create: { width: W, height: y, channels: 3, background: '#000' } }).composite(comps).png().toFile(join(dir, 'hangar-contact-before-after.png'));
