// Hangar before/after shots: node scripts/shoot-hangar2.mjs <outDir> <tag> [url]   (tag: before | after; serves dist unless a url is given)
// Per viewport (desktop 1440x900, iPad 820x1180, phone 390x844): the intro with #env=hangar, and the inspect view in the hangar. GPU on.
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { serveDist } from './serve.mjs';

const [out, tag, given] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const server = given ? { url: given, stop() {} } : await serveDist();
const browser = await chromium.launch({ args: [(process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=metal'), '--enable-gpu', '--ignore-gpu-blocklist'] });
const ready = (page) => page.waitForFunction(() => document.body.dataset.state === 'ready' && window.__showcase?.triangles > 0, null, { timeout: 30000 });
const idle = (page, extra = 900) => page.waitForFunction(() => !window.__showcase.busy, null, { timeout: 20000 }).then(() => page.waitForTimeout(extra));
const VP = [['desktop', { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 }], ['ipad', { viewport: { width: 820, height: 1180 }, deviceScaleFactor: 1, hasTouch: true }], ['phone', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true }]];
try {
  for (const [name, opts] of VP) {
    const ctx = await browser.newContext(opts);
    const page = await ctx.newPage();
    page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) console.log(`[${name}] console ${m.type()}: ${m.text()}`); });
    page.on('pageerror', (e) => console.log(`[${name}] pageerror ${e}`));
    await page.goto(server.url + '#env=hangar');
    await ready(page);
    await page.waitForFunction(() => window.__showcase.environment.hangarVisibility > 0.97, null, { timeout: 40000 }).catch(() => console.log(`[${name}] hangar did not fade in`));
    await page.waitForTimeout(1500);
    await page.screenshot({ path: join(out, `${name}-intro-${tag}.png`) });
    await page.click('#btn-inspect');
    await page.waitForFunction(() => document.body.dataset.mode === 'free');
    await idle(page, 1800);
    await page.evaluate(() => window.__showcase.rig.setViewMode('normal', true));
    await page.waitForTimeout(1200);
    await page.screenshot({ path: join(out, `${name}-inspect-${tag}.png`) });
    await ctx.close();
  }
} finally { await browser.close(); server.stop(); }
