// Screenshots of the scene for visual review: node scripts/shoot-scene.mjs <outDir> <label> [url]
// Studio and wing (when the build has the environment toggle), desktop 1440x900 and iPhone 13, GPU on, DPR 1.
import { chromium, devices } from 'playwright';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { serveDist } from './serve.mjs';

const [out, label = 'shot', given] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const server = given ? { url: given, stop() {} } : await serveDist();
const browser = await chromium.launch({ args: [(process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=metal'), '--enable-gpu', '--ignore-gpu-blocklist'] });
try {
  for (const [name, ctxOpts] of [
    ['desktop', { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 }],
    ['phone', { ...devices['iPhone 13'], deviceScaleFactor: 1 }],
  ]) {
    const ctx = await browser.newContext(ctxOpts);
    const page = await ctx.newPage();
    page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) console.log(`[${name}] ${m.type()}: ${m.text()}`); });
    await page.goto(server.url, { waitUntil: 'load' });
    await page.waitForFunction(() => document.body.dataset.state === 'ready' && window.__showcase?.triangles > 0, null, { timeout: 20000 });
    await page.waitForTimeout(1200);
    await page.click('#btn-inspect');
    await page.waitForFunction(() => document.body.dataset.mode === 'free');
    await page.waitForFunction(() => !window.__showcase.busy);
    await page.waitForTimeout(1500);
    await page.screenshot({ path: join(out, `${label}-${name}-studio.png`) });
    await page.evaluate(() => window.__showcase.rig.setViewMode('normal', true));
    await page.waitForTimeout(900);
    await page.screenshot({ path: join(out, `${label}-${name}-studio-normal.png`) });
    const hasEnv = await page.evaluate(() => !!window.__showcase.environment);
    if (hasEnv) {
      for (const view of ['normal', 'casingoff']) {
        await page.evaluate(([v]) => window.__showcase.rig.setViewMode(v, true), [view]);
        await page.evaluate(() => window.__showcase.environment.set('wing'));
        await page.waitForTimeout(1800);
        await page.screenshot({ path: join(out, `${label}-${name}-wing${view === 'normal' ? '' : '-' + view}.png`) });
        await page.evaluate(() => window.__showcase.environment.set('studio'));
        await page.waitForTimeout(1200);
      }
      await page.evaluate(() => window.__showcase.rig.setViewMode('normal', true));
    }
    await ctx.close();
  }
} finally {
  await browser.close();
  server.stop();
}
