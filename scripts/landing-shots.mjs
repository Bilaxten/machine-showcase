// Product shots for the landing page (overview/index.html), taken from the real build in dist/ (run `npm run build` first): node scripts/landing-shots.mjs
// ONE script for every interface picture of the page, EN and TR; rerun it after a merge so the pictures always show the current build.
// Writes public/overview/img/<name>-<lang>.webp for en and tr. Desktop shots are 1440x900 resized to 1200 wide; the AR shot is an
// Android phone viewport with navigator.xr.isSessionSupported answered "yes" (headless Chromium has no AR), so the real AR chooser shows.
import './deadline.mjs';
import { chromium } from 'playwright';
import sharp from 'sharp';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { serveDist } from './serve.mjs';

const out = fileURLToPath(new URL('../public/overview/img/', import.meta.url));
mkdirSync(out, { recursive: true });
const ready = (p) => p.waitForFunction(() => document.body.dataset.state === 'ready' && window.__showcase?.triangles > 0, null, { timeout: 40000 });
const settle = (p, ms = 900) => p.waitForFunction(() => !window.__showcase.busy, null, { timeout: 10000 }).catch(() => {}).then(() => p.waitForTimeout(ms));
const save = async (page, name, lang, w, q = 80) => {
  const buf = await page.screenshot();
  await sharp(buf).resize({ width: w }).webp({ quality: q }).toFile(`${out}${name}-${lang}.webp`);
};

const SITE = process.env.SITE ?? 'https://bilaxten.art/showroomv2/';
const server = await serveDist();
const browser = await chromium.launch({ channel: 'chromium', headless: true, args: [(process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=metal'), '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
const log = [];
try {
  for (const lang of ['en', 'tr']) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, locale: lang === 'tr' ? 'tr-TR' : 'en-US' });
    // the page is opened under its public address (the QR code in the share picture carries it); every file still comes from dist/
    await ctx.route(/^https:/, async (route) => {
      const url = route.request().url();
      if (!url.startsWith(SITE)) return route.abort();
      const f = await fetch(server.url + url.slice(SITE.length));
      return route.fulfill({ status: f.status, headers: { 'content-type': f.headers.get('content-type') ?? '' }, body: Buffer.from(await f.arrayBuffer()) });
    });
    const page = await ctx.newPage();
    await page.goto(`${SITE}#lang=${lang}`);
    await ready(page); await page.waitForTimeout(1200);
    await page.evaluate(() => document.getElementById('btn-inspect').click()); await settle(page, 2200);
    // "see inside, follow the air": the viewer opens in Normal, so both are asked for, and the picture waits until the fade is over
    // and the streamlines are really drawn and running (the layer is a lazy chunk)
    await page.evaluate(() => { window.__showcase.rig.setViewMode('xray'); void window.__showcase.app.airflow.set(true); });
    await page.waitForFunction(() => { const s = window.__showcase, a = s.airflow; return s.viewMode === 'xray' && s.ghost < 0.5 && a.on && a.loaded && a.lines > 0; }, null, { timeout: 20000 });
    await settle(page, 2200);
    await save(page, 'xray', lang, 1200);
    await page.evaluate(() => window.__showcase.rig.setViewMode('normal')); await settle(page);
    await page.evaluate(() => window.__showcase.hotspots.open('turbine')); await settle(page, 1800);
    await save(page, 'card', lang, 1200);
    await page.evaluate(() => { window.__showcase.hotspots.close(); window.__showcase.stage.resetView?.(true); window.__showcase.rig.setExplode(0.8); });
    await settle(page, 2500);
    await save(page, 'explode', lang, 1200);
    await page.evaluate(() => { window.__showcase.rig.setExplode(0); window.__showcase.stage.resetView?.(true); }); await settle(page, 1500);
    await page.evaluate(() => window.__showcase.hotspots.open('fan')); await settle(page, 1500);
    await page.locator('#btn-viewlink').first().click(); await page.waitForTimeout(1200);
    await save(page, 'share', lang, 1200);
    await ctx.close();

    // the second machine, its configurator and the two rooms
    const c2 = await browser.newContext({ viewport: { width: 1200, height: 750 }, deviceScaleFactor: 1, locale: lang === 'tr' ? 'tr-TR' : 'en-US' });
    for (const [name, query, hash] of [['pump', '?product=pump-set', '&view=normal&airflow=1'], ['configure', '?product=pump-set', '&view=normal&airflow=0'], ['hangar', '', '&view=normal&env=hangar'], ['factory', '?product=pump-set', '&view=normal&env=factory&airflow=0']]) {
      const p = await c2.newPage();
      await p.goto(`${server.url}${query}#lang=${lang}${hash}`);
      await ready(p); await settle(p, 3500);
      if (name === 'configure') { await p.locator('[role=tab]:visible', { hasText: lang === 'tr' ? 'Yapılandır' : 'Configure' }).first().click(); await p.locator('#cfg-panel button:visible', { hasText: /11 kW/ }).first().click(); await p.locator('#cfg-panel button:visible', { hasText: lang === 'tr' ? 'Yeşil' : 'Green' }).first().click(); await settle(p, 2000); }
      await save(p, name, lang, 1200);
      await p.close();
    }
    await c2.close();

    const m = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, locale: lang === 'tr' ? 'tr-TR' : 'en-US',
      userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36' });
    await m.addInitScript(() => { Object.defineProperty(navigator, 'xr', { value: { isSessionSupported: async () => true, requestSession: async () => { throw new Error('no AR here'); } }, configurable: true }); });
    const ph = await m.newPage();
    await ph.goto(`${server.url}#lang=${lang}`);
    await ready(ph); await ph.waitForTimeout(1200);
    await ph.evaluate(() => document.getElementById('btn-inspect').click()); await settle(ph, 2200);
    // the phone dock keeps rare tools behind More: open it, then AR (the AR chooser opens as a sheet)
    try { if (!(await ph.locator('#btn-ar').isVisible())) { await ph.locator('#btn-more').tap({ timeout: 4000 }); await ph.waitForTimeout(500); } await ph.locator('#btn-ar').tap({ timeout: 4000 }); await ph.waitForTimeout(1200); } catch (e) { log.push(`ar ${lang}: ${String(e).split('\n')[0]}`); }
    await save(ph, 'ar', lang, 560, 82);
    await m.close();
  }
} finally { await browser.close(); server.stop(); }
console.log(log.length ? log.join('\n') : 'all shots ok');
