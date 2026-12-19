// Before/after shots for the QA pass: node scripts/qa2-shots.mjs <outDir> <suffix>   (DIST_DIR=<built folder> to shoot another build)
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { serveDist } from './serve.mjs';
const [out, suf = ''] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const server = await serveDist();
const browser = await chromium.launch({ args: [(process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=metal'), '--enable-gpu', '--ignore-gpu-blocklist'] });
const idle = (p, x = 1200) => p.waitForFunction(() => !window.__showcase.busy, null, { timeout: 9000 }).then(() => p.waitForTimeout(x));
try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('pageerror', e));
  await page.goto(server.url);
  await page.waitForFunction(() => document.body.dataset.state === 'ready' && window.__showcase?.triangles > 0, null, { timeout: 20000 });
  await page.waitForTimeout(800);
  await page.click('#btn-inspect');
  await page.waitForFunction(() => document.body.dataset.mode === 'free');
  await idle(page, 1800);
  // 2: badges on the assembled engine (studio), cropped around the engine
  await page.evaluate(() => { window.__showcase.rig.setViewMode('normal', true); return window.__showcase.app.airflow.set(false); });
  await idle(page, 900);
  await page.screenshot({ path: join(out, `a2-badges-studio${suf}.png`), clip: { x: 300, y: 150, width: 1000, height: 600 } });
  await page.evaluate(() => window.__showcase.environment.set('hangar')); await idle(page, 1600);
  await page.screenshot({ path: join(out, `a2-badges-hangar${suf}.png`), clip: { x: 300, y: 150, width: 1000, height: 600 } });
  await page.evaluate(() => window.__showcase.environment.set('studio')); await idle(page, 1600);
  // 3: the card
  await page.evaluate(() => window.__showcase.hotspots.open('compressor')); await idle(page, 1800);
  await page.screenshot({ path: join(out, `a3-card${suf}.png`), clip: { x: 1040, y: 80, width: 400, height: 500 } });
  await page.evaluate(() => window.__showcase.hotspots.close?.());
  // 4: x-ray + airflow
  await page.keyboard.press('Escape'); await idle(page, 600);
  await page.evaluate(() => { window.__showcase.rig.setViewMode('xray', true); return window.__showcase.app.airflow.set(true); });
  await idle(page, 2500);
  await page.screenshot({ path: join(out, `a4-xray-airflow-studio${suf}.png`) });
  await page.evaluate(() => window.__showcase.rig.setViewMode('normal', true)); await idle(page, 2000);
  await page.screenshot({ path: join(out, `a4-normal-airflow-studio${suf}.png`) });
  await ctx.close();
} finally { await browser.close(); server.stop(); }
