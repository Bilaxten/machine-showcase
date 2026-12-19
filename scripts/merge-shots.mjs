// Visual check of the merged build: desktop 1440x900, iPad 820x1180 and phone 390x844 (headless Chromium, GPU flags).
//   node scripts/merge-shots.mjs <out dir>
// Shots per device: intro, inspect, a selected part, the tour, the hangar (wing over the engine); phone: More menu; the pump set: desktop and phone inspect.
// Writes <out>/<device>-<shot>.png and a contact sheet <out>/sheet.png.
import { chromium } from 'playwright';
import { mkdirSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import sharp from 'sharp';
import { serveDist } from './serve.mjs';

const out = resolve(process.argv[2] ?? 'test-results/merge');
mkdirSync(out, { recursive: true });
const profiles = {
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
  ipad: { viewport: { width: 820, height: 1180 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true },
};
const server = await serveDist();
const browser = await chromium.launch({ channel: 'chromium', headless: true, args: [(process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=metal'), '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
const ready = (p) => p.waitForFunction(() => document.body.dataset.state === 'ready' && window.__showcase?.triangles > 0, null, { timeout: 30000 });
const settle = (p, extra = 900) => p.waitForFunction(() => !window.__showcase.busy, null, { timeout: 10000 }).then(() => p.waitForTimeout(extra));
const files = [];
try {
  for (const [name, opts] of Object.entries(profiles)) {
    const ctx = await browser.newContext({ ...opts, locale: 'en-US' });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
    const shot = async (id) => { const f = `${name}-${id}.png`; await page.screenshot({ path: `${out}/${f}` }); files.push(f); };
    const phone = name === 'phone';
    await page.goto(`${server.url}#lang=en`);
    await ready(page);
    await page.waitForTimeout(1500);
    await shot('01-intro');
    await page.locator('#btn-inspect').click();
    await settle(page, 1800);
    await shot('02-inspect');
    if (name === 'desktop') await page.evaluate(() => window.__showcase.hotspots.open('compressor'));
    else await page.evaluate(() => { const a = window.__showcase.app; const hs = a.product.hotspots.find((h) => h.id === 'compressor'); a.parts.tapPart(a.product.parts.find((q) => q.id === hs.part).id); });
    await settle(page, 1400);
    await shot('03-part');
    await page.evaluate(() => { window.__showcase.hotspots.close(); });
    await page.waitForTimeout(700);
    await page.locator('#btn-tour').click();
    await page.waitForTimeout(3500);
    for (let i = 0; i < 3; i++) { await page.locator('#tour-next').click(); await page.waitForTimeout(500); }
    await settle(page, 1500);
    await shot('04-tour');
    await page.locator('#tour-exit').click();
    await settle(page, 1200);
    // the hangar: a fresh load (assembled engine, so the wing and pylon are drawn)
    await page.goto('about:blank');
    await page.goto(`${server.url}#lang=en&env=hangar`);
    await ready(page);
    await page.locator('#btn-inspect').click();
    await settle(page, 3500);
    await shot('05-hangar');
    await page.goto('about:blank');
    await page.goto(`${server.url}#lang=en`);
    await ready(page);
    await page.locator('#btn-inspect').click();
    await settle(page, 1500);
    if (phone) {
      await page.locator('#btn-more').tap(); await page.waitForTimeout(600); await shot('06-more');
    }
    if (errs.length) console.log(name, 'ERRORS', errs.slice(0, 4));
    await ctx.close();
  }
  // the pump set with the merged UI
  for (const name of ['desktop', 'phone']) {
    const ctx = await browser.newContext({ ...profiles[name], locale: 'en-US' });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push(String(e)));
    await page.goto(`${server.url}?product=pump-set#lang=en`);
    await ready(page);
    await page.waitForTimeout(1200);
    await page.locator('#btn-inspect').click();
    await settle(page, 2000);
    const f = `pump-${name}-inspect.png`;
    await page.screenshot({ path: `${out}/${f}` }); files.push(f);
    if (errs.length) console.log('pump', name, 'ERRORS', errs.slice(0, 4));
    await ctx.close();
  }
} finally {
  await browser.close();
  server.stop();
}
// contact sheet: one row per device (desktop, ipad, phone), then the pump pair
const H = 420;
const rows = [['desktop'], ['ipad'], ['phone'], ['pump-desktop', 'pump-phone']].map((r) => r.flatMap((d) => files.filter((f) => f.startsWith(`${d}-`))));
const tiles = [];
let y = 0, W = 0;
for (const row of rows) {
  let x = 0;
  for (const f of row) {
    const buf = await sharp(`${out}/${f}`).resize({ height: H }).png().toBuffer();
    const m = await sharp(buf).metadata();
    tiles.push({ input: buf, left: x, top: y });
    x += m.width + 8;
  }
  W = Math.max(W, x);
  y += H + 8;
}
await sharp({ create: { width: W, height: y, channels: 3, background: '#111' } }).composite(tiles).png().toFile(`${out}/sheet.png`);
console.log('sheet', W, 'x', y, files.length, 'shots');
