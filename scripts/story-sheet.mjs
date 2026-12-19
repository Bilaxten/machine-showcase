// Contact sheet of the scroll story: 8 scroll positions, both products, 1440x900, 820x1180 and 390x844, plus two TR frames.
// node scripts/story-sheet.mjs <outDir>   (needs `npm run build`; writes sheet.png, rows/*.png and frames/*.png)
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';
import sharp from 'sharp';
import { serveDist } from './serve.mjs';

const out = process.argv[2] ?? 'test-results/story-sheet';
mkdirSync(`${out}/frames`, { recursive: true }); mkdirSync(`${out}/rows`, { recursive: true });
const STOPS = [0, 0.14, 0.28, 0.43, 0.57, 0.71, 0.86, 1];
const SIZES = [['1440', { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 }], ['820', { viewport: { width: 820, height: 1180 }, deviceScaleFactor: 1, hasTouch: true }], ['1280', { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 }], ['1920', { viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 }], ['390', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true }]];
const server = await serveDist();
const browser = await chromium.launch({ channel: 'chromium', headless: true, args: [(process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=metal'), '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
const errors = [];
const frames = []; // { row, file }
try {
  const shoot = async (product, lang, [size, opts], stops, tag) => {
    const ctx = await browser.newContext({ ...opts, locale: lang === 'tr' ? 'tr-TR' : 'en-US' });
    const page = await ctx.newPage();
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`${product} ${size}: ${m.text()}`); });
    page.on('pageerror', (e) => errors.push(`${product} ${size}: ${e}`));
    await page.goto(`${server.url}story/?product=${product}&lang=${lang}`);
    await page.waitForFunction(() => document.body.dataset.state === 'ready', null, { timeout: 30000 });
    await page.waitForTimeout(1500); // the lite -> full swap and the flow layer's warm-up
    const files = [];
    if (!stops) { const at = await page.evaluate(() => window.__story.info().positions); const n = at.length; const mids = n > 5 ? [1.5, 3.5] : [0.5, 2.5, 3.5].slice(0, 8 - n); stops = [...at, ...mids.map((m) => at[Math.floor(m)] + (at[Math.ceil(m)] - at[Math.floor(m)]) / 2)].sort((a, b) => a - b).slice(0, 8); }
    for (const p of stops) {
      await page.evaluate((q) => window.scrollTo({ top: q * (document.documentElement.scrollHeight - innerHeight), behavior: 'instant' }), p);
      await page.waitForFunction((q) => { const s = window.__story?.info(); return s && Math.abs(s.pe - s.target) < 1e-3 && Math.abs(s.target - q) < 0.02; }, p, { timeout: 8000 }).catch(() => undefined);
      await page.waitForTimeout(product === 'turbofan' && p > 0.6 ? 1600 : 900); // fades, the flow lines
      const f = `${out}/frames/${tag}-${product}-${size}-${String(Math.round(p * 100)).padStart(3, '0')}.png`;
      await page.screenshot({ path: f });
      files.push(f);
    }
    await ctx.close();
    return files;
  };
  const rows = [];
  for (const product of ['turbofan', 'pump-set']) for (const sz of SIZES) rows.push({ name: `${product}-${sz[0]}`, size: sz[0], land: sz[1].viewport.width > sz[1].viewport.height, files: await shoot(product, 'en', sz, null, 'en') });
  const tr = [...await shoot('turbofan', 'tr', SIZES[0], [0.28, 0.71], 'tr'), ...await shoot('pump-set', 'tr', SIZES[4], [0.43, 1], 'tr')];
  rows.push({ name: 'tr', size: 'mixed', files: tr });

  // sheet: one row per product and size, thumbnails 220 px tall; plus one readable image per row (4 x 2)
  const H = 220, GAP = 6;
  const sheetRows = [];
  for (const r of rows) {
    const thumbs = await Promise.all(r.files.map((f) => sharp(f).resize({ height: H }).png().toBuffer({ resolveWithObject: true })));
    const w = thumbs.reduce((n, t) => n + t.info.width + GAP, 0);
    let x = 0;
    const comp = thumbs.map((t) => { const c = { input: t.data, left: x, top: 0 }; x += t.info.width + GAP; return c; });
    sheetRows.push({ buf: await sharp({ create: { width: w, height: H, channels: 3, background: '#111' } }).composite(comp).png().toBuffer(), w });
    // readable: two rows of up to four, each at most 720 wide
    const per = 4, big = [];
    for (const f of r.files) big.push(await sharp(f).resize({ width: r.land ? 720 : undefined, height: r.land ? undefined : 640 }).png().toBuffer({ resolveWithObject: true }));
    const cw = Math.max(...big.map((b) => b.info.width)), ch = Math.max(...big.map((b) => b.info.height));
    const cols = Math.min(per, big.length), rws = Math.ceil(big.length / per);
    await sharp({ create: { width: cols * (cw + GAP), height: rws * (ch + GAP), channels: 3, background: '#111' } })
      .composite(big.map((b, i) => ({ input: b.data, left: (i % per) * (cw + GAP), top: Math.floor(i / per) * (ch + GAP) }))).png().toFile(`${out}/rows/${r.name}.png`);
  }
  const W = Math.max(...sheetRows.map((r) => r.w));
  let y = 0;
  await sharp({ create: { width: W, height: sheetRows.length * (H + GAP), channels: 3, background: '#111' } })
    .composite(sheetRows.map((r) => { const c = { input: r.buf, left: 0, top: y }; y += H + GAP; return c; })).png().toFile(`${out}/sheet.png`);
  console.log(`sheet: ${out}/sheet.png (${rows.length} rows)`);
  console.log(errors.length ? `console errors:\n${errors.join('\n')}` : 'no console errors');
} finally { await browser.close(); server.stop(); }
