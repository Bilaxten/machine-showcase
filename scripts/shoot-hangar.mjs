// Screenshots of the hangar environment: node scripts/shoot-hangar.mjs <outDir> [only,names] [url]
// Desktop 1440x900 (assembled, exploded, x-ray + airflow, hotspot card, EN / TR header), iPad 768x1024, phone 390x844. GPU on, DPR 1.
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { serveDist } from './serve.mjs';

const [out, onlyArg, given] = process.argv.slice(2);
const only = onlyArg ? new Set(onlyArg.split(',')) : null;
mkdirSync(out, { recursive: true });
const server = given ? { url: given, stop() {} } : await serveDist();
const browser = await chromium.launch({ args: [(process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=metal'), '--enable-gpu', '--ignore-gpu-blocklist'] });
const SUF = process.env.SUFFIX ?? '';
const want = (n) => !only || only.has(n);
const ready = (page) => page.waitForFunction(() => document.body.dataset.state === 'ready' && window.__showcase?.triangles > 0, null, { timeout: 20000 });
const idle = (page, extra = 900) => page.waitForFunction(() => !window.__showcase.busy, null, { timeout: 8000 }).then(() => page.waitForTimeout(extra));
async function open(ctxOpts, q = '') {
  const ctx = await browser.newContext(ctxOpts);
  const page = await ctx.newPage();
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) console.log(`[console] ${m.type()}: ${m.text()}`); });
  page.on('pageerror', (e) => console.log(`[pageerror] ${e}`));
  await page.goto(server.url + q);
  await ready(page);
  await page.waitForTimeout(800);
  await page.click('#btn-inspect');
  await page.waitForFunction(() => document.body.dataset.mode === 'free');
  await idle(page);
  return { ctx, page };
}
const toHangar = async (page) => { await page.evaluate(() => window.__showcase.environment.set('hangar')); await idle(page, 1400); };
try {
  const D = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 };
  if (['01-assembled', '02-exploded', '03-xray-airflow', '04-hotspot', '08-header-en', '09-header-tr'].some(want)) {
    const { ctx, page } = await open(D);
    await toHangar(page);
    if (want('01-assembled')) { await page.evaluate(() => window.__showcase.rig.setViewMode('normal', true)); await page.waitForTimeout(700); await page.screenshot({ path: join(out, `01-desktop-hangar-assembled${SUF}.png`) }); }
    if (want('08-header-en')) await page.screenshot({ path: join(out, `08-header-en${SUF}.png`), clip: { x: 700, y: 0, width: 740, height: 90 } });
    if (want('09-header-tr')) { await page.click('.lang:not(.intro-lang) button[data-lang="tr"]'); await page.waitForTimeout(900); await page.screenshot({ path: join(out, `09-header-tr${SUF}.png`), clip: { x: 700, y: 0, width: 740, height: 90 } }); await page.click('.lang:not(.intro-lang) button[data-lang="en"]'); await page.waitForTimeout(700); }
    if (want('02-exploded')) { await page.evaluate(() => window.__showcase.rig.animateExplode(1)); await page.waitForTimeout(500); await idle(page, 1500); await page.screenshot({ path: join(out, `02-desktop-hangar-exploded${SUF}.png`) }); await page.evaluate(() => window.__showcase.rig.animateExplode(0)); await idle(page, 1500); }
    if (want('03-xray-airflow')) {
      await page.evaluate(() => { window.__showcase.rig.setViewMode('xray', true); return window.__showcase.app.airflow.set(true); });
      await idle(page, 1800); await page.screenshot({ path: join(out, `03-desktop-hangar-xray-airflow${SUF}.png`) });
    }
    if (want('04-hotspot')) {
      await page.evaluate(() => window.__showcase.rig.setViewMode('normal', true));
      await page.evaluate(() => window.__showcase.hotspots.open('compressor'));
      await idle(page, 1800); await page.screenshot({ path: join(out, `04-desktop-hangar-hotspot${SUF}.png`) });
    }
    await ctx.close();
  }
  if (want('05-ipad')) {
    const { ctx, page } = await open({ viewport: { width: 768, height: 1024 }, deviceScaleFactor: 1, hasTouch: true });
    await toHangar(page);
    await page.screenshot({ path: join(out, `05-ipad-768x1024-hangar${SUF}.png`) });
    await ctx.close();
  }
  if (want('06-phone')) {
    const { ctx, page } = await open({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
    await toHangar(page);
    await page.screenshot({ path: join(out, `06-phone-390x844-hangar${SUF}.png`) });
    await ctx.close();
  }
  if (want('07-wide')) {
    const { ctx, page } = await open(D);
    await toHangar(page);
    await page.evaluate(() => { const s = window.__showcase.stage; s.controls.target.set(0, 0, 0); s.camera.position.set(-30, 6, 36); });
    await page.waitForTimeout(900); await page.screenshot({ path: join(out, `07-desktop-hangar-orbit-wide${SUF}.png`) });
    await ctx.close();
  }
} finally {
  await browser.close();
  server.stop();
}
