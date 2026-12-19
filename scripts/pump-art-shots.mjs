// Art-pass review pictures of the pump set: after shots (desktop 1440x900 and phone 390x844: intro, inspect, exploded, impeller
// card, three configurator variants), the turbofan next to the pump at desktop, and one contact sheet against the "before" shots.
//   node scripts/pump-art-shots.mjs <outDir> [--before <dir of earlier shots>] [--url http://127.0.0.1:5188/]   (no --url: serves dist)
import { chromium } from 'playwright';
import sharp from 'sharp';
import { mkdirSync, existsSync } from 'node:fs';
import { serveDist } from './serve.mjs';

const args = process.argv.slice(2);
const flag = (n, d) => { const i = args.indexOf(`--${n}`); return i < 0 ? d : args.splice(i, 2)[1]; };
const given = flag('url', '');
const beforeDir = flag('before', '').replace(/\/?$/, '/');
const out = args[0].replace(/\/?$/, '/');
mkdirSync(out, { recursive: true });
const server = given ? null : await serveDist();
const base = given || server.url;
const VIEWS = [{ n: 'desktop', w: 1440, h: 900, dpr: 1 }, { n: 'phone', w: 390, h: 844, dpr: 2, touch: true, mobile: true }];
const browser = await chromium.launch({ channel: 'chromium', headless: true, args: [(process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=metal'), '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
const report = [];
try {
  for (const v of VIEWS) {
    const ctx = await browser.newContext({ viewport: { width: v.w, height: v.h }, deviceScaleFactor: v.dpr, hasTouch: !!v.touch, isMobile: !!v.mobile, locale: 'en-US' });
    const page = await ctx.newPage();
    const errors = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(String(e)));
    const settle = async (ms = 1200) => { await page.waitForFunction(() => !window.__showcase.busy, null, { timeout: 10000 }).catch(() => {}); await page.waitForTimeout(ms); };
    const shot = (name) => page.screenshot({ path: `${out}${v.n}-${name}.png` });
    const open = async (product, hash = '') => {
      await page.goto('about:blank');
      await page.goto(`${base}${product ? `?product=${product}` : ''}#lang=en${hash ? `&${hash}` : ''}`);
      await page.waitForFunction(() => document.body.dataset.state === 'ready' && window.__showcase?.triangles > 0, null, { timeout: 40000 });
    };
    const t0 = Date.now();
    await open('pump-set');
    const loadMs = Date.now() - t0;
    await page.waitForTimeout(2400);
    await shot('01-intro');
    await page.locator('#btn-inspect').click();
    await settle(2000);
    await shot('02-inspect');
    if (v.n !== 'desktop') await page.locator('#btn-explode').click();
    await page.locator('#explode').fill('100');
    await settle(2800);
    await shot('03-exploded');
    await open('pump-set', 'hotspot=impeller');
    await settle(2600);
    await shot('04-card-impeller');
    for (const [name, cfg] of [['finish-green', 'f2'], ['finish-grey', 'f3'], ['combo', 'm3b2f2']]) {
      await open('pump-set', `cfg=${cfg}`);
      await page.waitForTimeout(1800);
      await page.locator('#btn-inspect').click().catch(() => {});
      await settle(1800);
      await shot(`05-option-${name}`);
    }
    if (v.n === 'desktop') {
      await open('', '');
      await page.waitForTimeout(2400);
      await page.locator('#btn-inspect').click().catch(() => {});
      await settle(2400);
      await shot('06-turbofan-inspect');
    }
    report.push({ view: v.n, loadMs, errors });
    await ctx.close();
  }
} finally { await browser.close(); server?.stop(); }
console.log(JSON.stringify(report));

// ---- side by side and the sheet ----------------------------------------------------------------------------------------
const label = (t, w) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="34"><rect width="${w}" height="34" fill="#15171a"/><text x="14" y="23" font-family="Arial, sans-serif" font-size="16" fill="#c9cdd2">${t}</text></svg>`);
const tile = async (file, w, h) => (existsSync(file) ? sharp(file).resize(w, h, { fit: 'cover', position: 'centre' }).toBuffer() : sharp({ create: { width: w, height: h, channels: 3, background: '#222' } }).png().toBuffer());
const crop = (file) => sharp(file).extract({ left: 320, top: 120, width: 1100, height: 640 }); // the model area of a desktop shot
{
  const tf = await crop(`${out}desktop-06-turbofan-inspect.png`).resize(720, 420).toBuffer();
  const pu = await crop(`${out}desktop-02-inspect.png`).resize(720, 420).toBuffer();
  await sharp({ create: { width: 1440, height: 454, channels: 3, background: '#15171a' } })
    .composite([{ input: label('Turbofan (main product)', 720), left: 0, top: 0 }, { input: label('Pump set (second product)', 720), left: 720, top: 0 }, { input: tf, left: 0, top: 34 }, { input: pu, left: 720, top: 34 }])
    .png().toFile(`${out}desktop-07-turbofan-vs-pump.png`);
}
{
  const W = 640, Hh = 400, PW = 220, G = 6, L = 34, TW = 2 * W + PW + 2 * G;
  const cells = [];
  const fit = async (file, w, h, fitMode) => (existsSync(file) ? sharp(file).resize(w, h, { fit: fitMode, background: '#15171a' }).toBuffer() : sharp({ create: { width: w, height: h, channels: 3, background: '#222' } }).png().toBuffer());
  const put = async (file, x, y, w, h, text, mode = 'cover') => { cells.push({ input: label(text, w), left: x, top: y }, { input: await fit(file, w, h, mode), left: x, top: y + L }); };
  let y = 0;
  for (const [name, key] of [['intro', '01-intro'], ['inspect', '02-inspect'], ['exploded', '03-exploded'], ['impeller card', '04-card-impeller']]) {
    if (beforeDir) await put(`${beforeDir}desktop-${key}.png`, 0, y, W, Hh, `before: ${name}`);
    await put(`${out}desktop-${key}.png`, W + G, y, W, Hh, `after: ${name}`);
    await put(`${out}phone-${key}.png`, 2 * (W + G), y, PW, Hh, 'phone', 'contain');
    y += Hh + L + G;
  }
  const VW = Math.floor((TW - 2 * G) / 3), VH = Math.round(VW / 1.6);
  for (const [i, k] of ['finish-green', 'finish-grey', 'combo'].entries()) await put(`${out}desktop-05-option-${k}.png`, i * (VW + G), y, VW, VH, `variant: ${k}`);
  y += VH + L + G;
  const SH = Math.round(TW * 454 / 1440);
  await put(`${out}desktop-07-turbofan-vs-pump.png`, 0, y, TW, SH - L, 'side by side at desktop', 'contain');
  await sharp({ create: { width: TW, height: y + SH, channels: 3, background: '#0d0e10' } }).composite(cells).png().toFile(`${out}sheet.png`);
}
if (report.some((r) => r.errors.length)) process.exitCode = 1;
