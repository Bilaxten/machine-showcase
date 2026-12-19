// The solid -> ghost / cutaway changes, 12 scroll positions across each, both products, 1440x900 and 390x844.
// node scripts/story-transitions.mjs <outDir> [product] [size]   (needs `npm run build`); writes <outDir>/transitions.png and frames/tr-*.png
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';
import sharp from 'sharp';
import { serveDist } from './serve.mjs';

const out = process.argv[2] ?? 'test-results/story-transitions';
const only = process.argv[3], onlySize = process.argv[4];
mkdirSync(`${out}/frames`, { recursive: true });
// [product, from beat, to beat]: every change between a solid and a see-through (or cutaway) view
const CHANGES = { turbofan: [['whole', 'casing'], ['together', 'air']], 'pump-set': [['whole', 'cut'], ['apart', 'water']] };
const SIZES = [['1440', { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 }], ['390', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true }]];
const server = await serveDist();
const browser = await chromium.launch({ channel: 'chromium', headless: true, args: [(process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=metal'), '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
const errors = [];
const strips = [];
try {
  for (const product of Object.keys(CHANGES)) {
    if (only && only !== product) continue;
    for (const [size, opts] of SIZES) {
      if (onlySize && onlySize !== size) continue;
      const ctx = await browser.newContext(opts);
      const page = await ctx.newPage();
      page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
      await page.goto(`${server.url}story/?product=${product}`);
      await page.waitForFunction(() => document.body.dataset.state === 'ready', null, { timeout: 30000 });
      await page.waitForTimeout(1800);
      const { positions, beats } = await page.evaluate(() => window.__story.info());
      for (const [a, b] of CHANGES[product]) {
        const i = beats.indexOf(a), j = beats.indexOf(b);
        const files = [];
        for (let k = 0; k < 12; k++) {
          // the scene moves in the middle 64 % of the segment (it rests 18 % at each end): sample from the rest to the rest
          const e = 0.14 + (0.72 * k) / 11;
          const p = positions[i] + (positions[j] - positions[i]) * e;
          await page.evaluate((q) => window.scrollTo({ top: q * (document.documentElement.scrollHeight - innerHeight), behavior: 'instant' }), p);
          await page.waitForFunction(() => { const s = window.__story.info(); return Math.abs(s.pe - s.target) < 1e-3; }, null, { timeout: 10000 });
          await page.waitForTimeout(500);
          const f = `${out}/frames/tr-${product}-${size}-${a}-${b}-${String(k).padStart(2, '0')}.png`;
          await page.screenshot({ path: f });
          files.push(f);
        }
        strips.push({ label: `${product} ${size} ${a} > ${b}`, files, size });
      }
      await ctx.close();
    }
  }
  // sheet: one strip per change, 12 frames in two rows of six
  const rowsOut = [];
  for (const s of strips) {
    const land = s.size === '1440', W = land ? 400 : 190;
    const bufs = await Promise.all(s.files.map((f) => sharp(f).resize({ width: W }).png().toBuffer({ resolveWithObject: true })));
    const w = bufs[0].info.width, h = bufs[0].info.height, G = 4;
    const comp = bufs.map((b, i) => ({ input: b.data, left: (i % 6) * (w + G), top: Math.floor(i / 6) * (h + G) }));
    rowsOut.push({ buf: await sharp({ create: { width: 6 * (w + G), height: 2 * (h + G), channels: 3, background: '#111' } }).composite(comp).png().toBuffer(), w: 6 * (w + G), h: 2 * (h + G) });
  }
  const W = Math.max(...rowsOut.map((r) => r.w)), H = rowsOut.reduce((n, r) => n + r.h + 10, 0);
  let y = 0;
  await sharp({ create: { width: W, height: H, channels: 3, background: '#000' } }).composite(rowsOut.map((r) => { const c = { input: r.buf, left: 0, top: y }; y += r.h + 10; return c; })).png().toFile(`${out}/transitions.png`);
  console.log(`transitions: ${out}/transitions.png (${strips.length} strips)`);
  console.log(errors.length ? `console errors:\n${errors.join('\n')}` : 'no console errors');
} finally { await browser.close(); server.stop(); }
