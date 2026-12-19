// Settled-view screenshots (after Inspect) at 1440x900 and iPhone 13, for before/after comparisons. node scripts/load-shots.mjs <outDir> <tag>
import { chromium, devices } from 'playwright';
import { serveDist } from './serve.mjs';

const [dir, tag] = process.argv.slice(2);
const server = await serveDist();
const browser = await chromium.launch({ args: [(process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=metal'), '--enable-gpu', '--ignore-gpu-blocklist'] }); // gpu-ok: same flags as every other browser script here
try {
  for (const [name, opts] of [['desktop1440', { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 }], ['iphone13', { ...devices['iPhone 13'] }]]) {
    const ctx = await browser.newContext(opts);
    try {
      const page = await ctx.newPage();
      await page.goto(server.url, { waitUntil: 'load' });
      await page.waitForFunction(() => document.body.dataset.state === 'ready' && window.__showcase?.triangles > 0, null, { timeout: 30000 });
      await page.click('#btn-inspect');
      await page.waitForFunction(() => document.body.dataset.mode === 'free' && !window.__showcase.busy);
      await page.waitForTimeout(2500);
      await page.screenshot({ path: `${dir}/${tag}-${name}.png` });
    } finally { await ctx.close(); }
  }
} finally { await browser.close(); server.stop(); }
