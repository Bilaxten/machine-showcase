// Review shots of the product switcher and the configurator UI, desktop 1440x900 and phone 390x844, plus a contact sheet.
//   node scripts/switcher-shots.mjs <outDir> [--url http://127.0.0.1:5188/]   (without --url it serves dist)
// Per viewport: the intro with the two sample products, the switcher closed and open, the pump after the switch (inspect view),
// the configure panel (desktop) or sheet (phone) with a non-default configuration (11 kW, skid, green), and the turbofan after
// switching back. It prints the console errors of every page and the number of navigations a live config change caused.
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import sharp from 'sharp';
import { serveDist } from './serve.mjs';

const args = process.argv.slice(2);
const flag = (n, d) => { const i = args.indexOf(`--${n}`); return i < 0 ? d : args.splice(i, 2)[1]; };
const given = flag('url', '');
const out = args[0].replace(/\/?$/, '/');
mkdirSync(out, { recursive: true });
const server = given ? null : await serveDist();
const base = given || server.url;
const VIEWS = [{ n: 'desktop', w: 1440, h: 900, dpr: 1 }, { n: 'phone', w: 390, h: 844, dpr: 2, touch: true, mobile: true }];
const browser = await chromium.launch({ channel: 'chromium', headless: true, args: [(process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=metal'), '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
const shots = [];
let bad = 0;
try {
  for (const v of VIEWS) {
    const ctx = await browser.newContext({ viewport: { width: v.w, height: v.h }, deviceScaleFactor: v.dpr, hasTouch: !!v.touch, isMobile: !!v.mobile, locale: 'en-US' });
    const page = await ctx.newPage();
    const errors = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(String(e)));
    let navs = 0;
    page.on('framenavigated', (f) => { if (f === page.mainFrame()) navs++; });
    const ready = () => page.waitForFunction(() => document.body.dataset.state === 'ready' && window.__showcase?.triangles > 0, null, { timeout: 40000 });
    const settle = async (ms = 1500) => { await page.waitForFunction(() => !window.__showcase.busy, null, { timeout: 10000 }).catch(() => {}); await page.waitForTimeout(ms); };
    const shot = async (name, label) => { const file = `${v.n}-${name}.png`; await page.screenshot({ path: `${out}${file}` }); shots.push({ file, view: v.n, label }); };
    const tap = (sel) => page.locator(sel).first().click();

    await page.goto(`${base}#lang=en`);
    await ready();
    await page.waitForTimeout(2200);
    await shot('01-intro', 'Intro: two sample products');
    await tap('#btn-inspect');
    await settle(2200);
    await shot('02-switcher-closed', 'Switcher closed (turbofan)');
    if (v.n === 'desktop') { await tap('#btn-product'); await page.waitForTimeout(500); await shot('03-switcher-open', 'Switcher open'); }
    else { await tap('#btn-more'); await page.waitForTimeout(500); await shot('03-switcher-open', 'More: Product row'); }
    // to the pump: a fast reload that keeps the language and the view
    await Promise.all([page.waitForNavigation(), tap(v.n === 'desktop' ? '#product-menu [data-product="pump-set"]' : '.more-product [data-product="pump-set"]')]);
    await ready();
    await settle(2200);
    await shot('04-pump-inspect', 'Pump set after the switch');
    // configure, live, without a reload
    navs = 0;
    if (v.n === 'desktop') await tap('#btn-configure');
    else { await tap('#btn-more'); await page.waitForTimeout(300); await tap('#btn-configure'); }
    await page.waitForTimeout(500);
    for (const [opt, choice] of [['motor', 'm3'], ['base', 'b2'], ['finish', 'green']]) await tap(`#cfg-panel [data-option="${opt}"] [data-choice="${choice}"]`);
    await settle(1800);
    await shot('05-configure', 'Configure: 11 kW, skid, green');
    console.log(`${v.n}: navigations during the live config change: ${navs}, hash ${await page.evaluate(() => location.hash)}, summary "${await page.locator('#cfg-summary').textContent()}"`);
    // back to the turbofan
    if (v.n === 'desktop') { await page.keyboard.press('Escape'); await tap('#btn-product'); await page.waitForTimeout(400); }
    else { await tap('#cfg-panel .cfg-x'); await page.waitForTimeout(500); await tap('#btn-more'); await page.waitForTimeout(400); }
    await Promise.all([page.waitForNavigation(), tap(v.n === 'desktop' ? '#product-menu [data-product="turbofan"]' : '.more-product [data-product="turbofan"]')]);
    await ready();
    await settle(2200);
    await shot('06-turbofan-back', 'Turbofan after switching back');
    console.log(`${v.n}: console errors: ${errors.length}${errors.length ? ` ${errors.join(' | ').slice(0, 400)}` : ''}`);
    bad += errors.length;
    await ctx.close();
  }
} finally {
  await browser.close();
  server?.stop();
}

// contact sheet: desktop row, phone row, labelled
const rows = ['desktop', 'phone'].map((n) => shots.filter((s) => s.view === n));
const cellW = (n) => (n === 'desktop' ? 480 : 220), cellH = (n) => (n === 'desktop' ? 300 : 476);
const comps = [];
let y = 0, sheetW = 0;
for (const row of rows) {
  const n = row[0].view, w = cellW(n), h = cellH(n);
  let x = 0;
  for (const s of row) {
    const img = await sharp(`${out}${s.file}`).resize(w, h, { fit: 'fill' }).toBuffer();
    comps.push({ input: img, left: x, top: y + 22 });
    comps.push({ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="22"><text x="4" y="16" font-family="sans-serif" font-size="13" fill="#d8dce0">${s.label.replace(/&/g, '&amp;')}</text></svg>`), left: x, top: y });
    x += w + 8;
  }
  sheetW = Math.max(sheetW, x);
  y += h + 22 + 10;
}
await sharp({ create: { width: sheetW, height: y, channels: 3, background: '#15161a' } }).composite(comps).png().toFile(`${out}sheet.png`);
console.log(`contact sheet: ${out}sheet.png (${sheetW}x${y}), ${shots.length} shots, ${bad} console errors`);
process.exit(bad ? 1 : 0);
