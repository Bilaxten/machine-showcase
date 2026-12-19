// Review shots of the second product (default `pump-set`): intro, inspect, exploded, a part card, and every configurator option.
// Desktop 1440x900 and phone 390x844. It also prints console errors, the model download size, the triangle count and the load time.
//   node scripts/product2-shots.mjs <outDir> [--product pump-set] [--url http://127.0.0.1:5188/]   (without --url it serves dist)
import { chromium } from 'playwright';
import { mkdirSync, statSync } from 'node:fs';
import { serveDist } from './serve.mjs';

const args = process.argv.slice(2);
const flag = (n, d) => { const i = args.indexOf(`--${n}`); return i < 0 ? d : args.splice(i, 2)[1]; };
const product = flag('product', 'pump-set');
const given = flag('url', '');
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
    const open = async (query, hash = '') => {
      await page.goto('about:blank'); // a hash-only change would not reload the page
      await page.goto(`${base}?product=${product}${query}#lang=en${hash ? `&${hash}` : ''}`);
      await page.waitForFunction(() => document.body.dataset.state === 'ready' && window.__showcase?.triangles > 0, null, { timeout: 40000 });
    };
    const t0 = Date.now();
    await open('');
    const loadMs = Date.now() - t0;
    await page.waitForTimeout(2200);
    await shot('01-intro');
    await page.locator('#btn-inspect').click();
    await settle(2000);
    await shot('02-inspect');
    const info = await page.evaluate(() => ({ tris: window.__showcase.triangles, parts: document.querySelectorAll('#parts-panel li, #parts-panel button').length }));
    // exploded
    if (v.n !== 'desktop') await page.locator('#btn-explode').click();
    await page.locator('#explode').fill('100');
    await settle(2600);
    await shot('03-exploded');
    const explodeT = await page.evaluate(() => window.__showcase.explode);
    await page.keyboard.press('r').catch(() => {});
    // a part card
    await open('', 'hotspot=impeller');
    await settle(2400);
    await shot('04-card-impeller');
    for (const [name, cfg] of [['motor-5k5', 'm1'], ['motor-11k', 'm3'], ['base-skid', 'b2'], ['finish-green', 'f2'], ['finish-grey', 'f3'], ['combo', 'm3b2f2']]) {
      await open('', `cfg=${cfg}`);
      await page.waitForTimeout(1800);
      await page.locator('#btn-inspect').click().catch(() => {});
      await settle(1800);
      await shot(`05-option-${name}`);
    }
    report.push({ view: v.n, loadMs, tris: info.tris, explodeT, errors });
    await ctx.close();
  }
} finally {
  await browser.close();
  server?.stop();
}
console.log(JSON.stringify(report, null, 1));
try { console.log('model bytes', statSync(`public/products/${product}/model.glb`).size); } catch { /* none */ }
if (report.some((r) => r.errors.length)) process.exitCode = 1;
