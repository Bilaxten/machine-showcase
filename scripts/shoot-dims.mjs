// Screenshots of the dimension lines: desktop 1440 (3/4, side, front, TR), iPhone 13. Usage: node scripts/shoot-dims.mjs [outDir]
import { chromium, devices } from 'playwright';
import { mkdirSync } from 'node:fs';
import { serveDist } from './serve.mjs';

const out = process.argv[2] ?? 'test-results/dims';
mkdirSync(out, { recursive: true });
const server = await serveDist();
let browser;
const pose = (page, pos, tgt) => page.evaluate(([p, t]) => { const { stage } = window.__showcase; stage.camera.position.set(...p); stage.controls.target.set(...t); stage.controls.update(); }, [pos, tgt]);
const open = async (ctx, hash) => {
  const page = await ctx.newPage();
  await page.goto(`${server.url}#dims=1${hash}`);
  await page.waitForFunction(() => document.body.dataset.state === 'ready' && window.__showcase?.triangles > 0, null, { timeout: 20000 });
  await page.waitForFunction(() => !window.__showcase.busy, null, { timeout: 8000 });
  await page.waitForTimeout(1500);
  return page;
};
try {
  browser = await chromium.launch({ channel: 'chromium', headless: true, args: [(process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=metal'), '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
  const desk = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const page = await open(desk, '');
  await page.screenshot({ path: `${out}/desktop-34.png` });
  await pose(page, [0, 0.5, 24], [0, -0.3, 0]); await page.waitForTimeout(700);
  await page.screenshot({ path: `${out}/desktop-side.png` });
  await pose(page, [-24, 1.2, 4], [0, 0, 0]); await page.waitForTimeout(700);
  await page.screenshot({ path: `${out}/desktop-front.png` });
  const tr = await open(desk, '&lang=tr');
  await tr.screenshot({ path: `${out}/desktop-tr.png` });
  const phone = await browser.newContext({ ...devices['iPhone 13'] });
  const pp = await open(phone, '');
  await pp.screenshot({ path: `${out}/iphone13.png` });
  const pt = await open(phone, '&lang=tr');
  await pt.screenshot({ path: `${out}/iphone13-tr.png` });
  console.log('done', out);
} finally { await browser?.close(); server.stop(); }
