// Fix-round-2 shots: node scripts/shoot-fix2.mjs <outDir>
//  cards with the real-engine block, cruise cone, docked-card leader, and phone story step 5 (desktop 1440 + iPhone 13)
import { chromium, devices } from 'playwright';
import { mkdirSync } from 'node:fs';
import { serveDist } from './serve.mjs';

const [out] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const server = await serveDist();
const browser = await chromium.launch({ args: [(process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=metal'), '--enable-gpu', '--ignore-gpu-blocklist'] });
const ready = async (page, lang = 'en') => {
  await page.goto(`${server.url}#lang=${lang}`, { waitUntil: 'load' });
  await page.waitForFunction(() => document.body.dataset.state === 'ready' && window.__showcase?.triangles > 0, null, { timeout: 30000 });
  await page.waitForTimeout(800);
  await page.click('#btn-inspect');
  await page.waitForFunction(() => document.body.dataset.mode === 'free' && !window.__showcase.busy);
};
try {
  // desktop
  let page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })).newPage();
  await ready(page);
  await page.evaluate(() => { const a = window.__showcase.app; a.rig.setViewMode('casingoff', true); void a.rig.animateExplode(0.7); void a.airflow.set(true); a.regimes.set('cruise', true); });
  await page.waitForTimeout(2500);
  await page.evaluate(() => window.__showcase.app.hotspots.open('turbine'));
  await page.waitForTimeout(2600);
  await page.screenshot({ path: `${out}/fix2-desktop-card-turbine.png` });
  await page.evaluate(() => window.__showcase.app.hotspots.open('fan'));
  await page.waitForTimeout(1800);
  await page.screenshot({ path: `${out}/fix2-desktop-card-fan.png` });
  await page.evaluate(() => { const a = window.__showcase.app; a.hotspots.close(); a.rig.setViewMode('normal', true); void a.rig.animateExplode(0); a.regimes.set('cruise', true); });
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${out}/fix2-desktop-cruise.png` });
  await page.evaluate(() => window.__showcase.app.regimes.set('takeoff', true));
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${out}/fix2-desktop-takeoff.png` });
  await page.evaluate(() => { const a = window.__showcase.app; a.regimes.set('cruise', true); a.hotspots.open('exhaust'); });
  await page.waitForTimeout(2600);
  await page.screenshot({ path: `${out}/fix2-desktop-card-exhaust.png` });
  await page.evaluate(() => { const a = window.__showcase.app; a.hotspots.close(); a.hotspots.open('compressor'); });
  await page.waitForTimeout(2200);
  await page.screenshot({ path: `${out}/fix2-desktop-card-compressor.png` });
  await page.evaluate(() => { document.querySelector('#btn-about')?.click(); });
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${out}/fix2-desktop-about.png` });
  await page.context().close();

  // phone
  page = await (await browser.newContext({ ...devices['iPhone 13'], deviceScaleFactor: 1 })).newPage();
  await ready(page);
  await page.evaluate(() => { const a = window.__showcase.app; void a.airflow.set(true); a.regimes.set('cruise', true); });
  await page.waitForTimeout(2000);
  await page.screenshot({ path: `${out}/fix2-phone-cruise.png` });
  await page.evaluate(() => window.__showcase.app.story.start?.());
  await page.waitForTimeout(800);
  for (let i = 1; i < 5; i++) { await page.waitForTimeout(900); await page.click('#story [data-act="next"]'); }
  await page.waitForTimeout(6500);
  await page.screenshot({ path: `${out}/fix2-phone-story-05.png` });
  await page.context().close();
} finally { await browser.close(); server.stop?.(); }
