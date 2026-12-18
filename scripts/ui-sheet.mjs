// Contact sheet of the UI shots, before above after, one block per device, Turkish labels.
//   node scripts/ui-sheet.mjs <dir with {before,after}-{desktop,ipad,phone}-NN-name.png>  ->  <dir>/sheet.png
import sharp from 'sharp';
import { join } from 'node:path';
const dir = process.argv[2];
const devices = [['desktop', 'Masaüstü 1440x900', 330], ['ipad', 'iPad 820x1180', 420], ['phone', 'Telefon 390x844', 420]];
const shots = [['01-intro', 'Açılış'], ['02-inspect', 'İnceleme'], ['03-part', 'Parça seçili'], ['04-tour', 'Rehberli tur'], ['05-share', 'Paylaş'], ['06-help', 'Yardım'], ['07-dims', 'Ölçüler']];
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const label = (text, w, h, size, fill = '#e8eaed', anchor = 'start') =>
  Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><text x="${anchor === 'start' ? 6 : w - 6}" y="${h - 8}" text-anchor="${anchor}" font-family="Segoe UI, Arial" font-size="${size}" font-weight="600" fill="${fill}">${esc(text)}</text></svg>`);
const G = 8, LBL = 34, SIDE = 70;
const blocks = [];
for (const [dev, title, H] of devices) {
  const cells = [];
  for (const tag of ['before', 'after']) {
    const row = [];
    for (const [id] of shots) row.push(await sharp(join(dir, `${tag}-${dev}-${id}.png`)).resize({ height: H }).png().toBuffer());
    cells.push(row);
  }
  const widths = await Promise.all(cells[0].map(async (b) => (await sharp(b).metadata()).width));
  const wAfter = await Promise.all(cells[1].map(async (b) => (await sharp(b).metadata()).width));
  const colW = widths.map((w, i) => Math.max(w, wAfter[i]));
  const W = SIDE + colW.reduce((a, b) => a + b + G, 0);
  blocks.push({ dev, title, H, cells, colW, W });
}
const totalW = Math.max(...blocks.map((b) => b.W));
let y = 0; const comps = [];
for (const b of blocks) {
  comps.push({ input: label(b.title, totalW, 44, 22, '#ffffff'), left: 0, top: y }); y += 44;
  let x = SIDE;
  shots.forEach(([, name], i) => { comps.push({ input: label(name, b.colW[i], LBL, 15, '#a3a9b1'), left: x, top: y }); x += b.colW[i] + G; });
  y += LBL;
  ['Önce', 'Sonra'].forEach((tag, r) => {
    comps.push({ input: label(tag, SIDE, 40, 16, r ? '#4fbf8a' : '#a3a9b1'), left: 0, top: y + 6 });
    let cx = SIDE;
    b.cells[r].forEach((buf, i) => { comps.push({ input: buf, left: cx, top: y }); cx += b.colW[i] + G; });
    y += b.H + G;
  });
  y += 18;
}
await sharp({ create: { width: totalW, height: y, channels: 3, background: '#17181a' } }).composite(comps).png().toFile(join(dir, 'sheet.png'));
console.log('sheet', totalW, y);
