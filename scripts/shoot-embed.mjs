// Screenshots of the embed mode (600x400, 375x600, a transparent one) and the configurator, for a visual review.
//   node scripts/shoot-embed.mjs [outDir]      (serves dist: run `npm run build` first)
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { serveDist } from './serve.mjs';

const out = process.argv[2] ?? 'test-results/embed';
mkdirSync(out, { recursive: true });
const GPU = [(process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=metal'), '--enable-gpu', '--ignore-gpu-blocklist'];
const server = await serveDist();
const browser = await chromium.launch({ args: GPU });
const ready = (page) => page.waitForFunction(() => document.body.dataset.state === 'ready' && window.__showcase?.triangles > 0, null, { timeout: 30000 });
try {
  const shots = [
    ['embed-600x400', 600, 400, '?embed=1', 'desktop'],
    ['embed-600x400-tr-accent', 600, 400, '?embed=1&lang=tr&accent=d4572a&tools=explode,play,view,airflow,env,reset,tour,story,png,lang', 'desktop'],
    ['embed-375x600', 375, 600, '?embed=1', 'phone'],
    ['embed-375x600-wing-clear', 375, 600, '?embed=1&env=wing&bg=transparent&airflow=0', 'phone'],
    ['embed-900x500', 900, 500, '?embed=1&tools=explode,view,airflow,reset,tour,png,about,help', 'desktop'],
  ];
  for (const [name, w, h, q, kind] of shots) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: kind === 'phone' ? 2 : 1, hasTouch: kind === 'phone', isMobile: kind === 'phone' });
    const page = await ctx.newPage();
    await page.goto(server.url + q);
    await ready(page);
    await page.waitForTimeout(2600);
    const m = await page.evaluate(() => { const c = document.getElementById('controls').getBoundingClientRect(); return { sw: document.documentElement.scrollWidth, iw: innerWidth, sh: document.documentElement.scrollHeight, ih: innerHeight, bar: [c.left, c.top, c.right, c.bottom].map(Math.round) }; });
    console.log(name, JSON.stringify(m));
    await page.screenshot({ path: `${out}/${name}.png` });
    await ctx.close();
  }
  // configurator on the normal page
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  await page.goto(server.url);
  await ready(page);
  await page.click('#btn-inspect');
  await page.waitForTimeout(1500);
  await page.click('#btn-embed');
  await page.waitForTimeout(4500);
  await page.screenshot({ path: `${out}/configurator-desktop.png` });
  await ctx.close();
  const pctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  const pp = await pctx.newPage();
  await pp.goto(server.url);
  await ready(pp);
  await pp.tap('#btn-inspect');
  await pp.waitForTimeout(1500);
  await pp.screenshot({ path: `${out}/normal-phone-header.png` });
  await pp.tap('#btn-embed');
  await pp.waitForTimeout(4500);
  await pp.screenshot({ path: `${out}/configurator-phone.png` });
  await pctx.close();
} finally {
  await browser.close();
  server.stop();
}
