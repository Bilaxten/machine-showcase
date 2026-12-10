// Browser smoke test for the built site (run `npm run build` first; `./t fast` does both).
// Opens dist in Chromium with the GPU, checks the canvas renders, opens a hotspot, drags the
// explode slider, switches to TR, and writes two screenshots into test-results/.
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import sharp from 'sharp';
import { serveDist } from './serve.mjs';

const out = new URL('../test-results/', import.meta.url).pathname;
mkdirSync(out, { recursive: true });

const checks = [];
const check = (name, ok, detail = '') => {
  checks.push({ name, ok });
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`);
};

/** Standard deviation of luminance over the canvas region: ~0 means a blank canvas. */
async function spread(buf) {
  const { data, info } = await sharp(buf).greyscale().raw().toBuffer({ resolveWithObject: true });
  let sum = 0, sum2 = 0;
  for (const v of data) { sum += v; sum2 += v * v; }
  const n = info.width * info.height;
  const mean = sum / n;
  return Math.sqrt(sum2 / n - mean * mean);
}

async function ready(page) {
  await page.waitForFunction(() => document.body.dataset.state === 'ready' && window.__showcase?.triangles > 0, null, { timeout: 15000 });
}

const server = await serveDist();
let browser;
try {
  browser = await chromium.launch({
    channel: 'chromium',
    headless: true,
    args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'],
  });
  const errors = [];

  // ---- desktop 1440x900 ----
  const desktop = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const page = await desktop.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const t0 = Date.now();
  await page.goto(server.url);
  await ready(page);
  check('page ready', true, `${Date.now() - t0} ms`);

  const tris = await page.evaluate(() => window.__showcase.triangles);
  check('canvas draws triangles', tris > 1000, `${tris} triangles`);
  check('canvas is not blank', (await spread(await page.locator('canvas').screenshot())) > 8);

  const hotspotCount = await page.evaluate(() => window.__showcase.hotspotCount);
  check('at least 3 hotspots', hotspotCount >= 3, String(hotspotCount));

  // open the housing hotspot (visible from the start view)
  await page.locator('.hs-dot[data-id="housing"]').click();
  await page.waitForFunction(() => document.getElementById('hs-panel').classList.contains('open'), null, { timeout: 5000 });
  await page.waitForTimeout(1000);
  check('hotspot opens', (await page.evaluate(() => window.__showcase.openHotspot)) === 'housing');
  check('hotspot title shown', (await page.locator('#hs-panel h3').innerText()).length > 0);
  check('hash holds hotspot', await page.waitForFunction(() => location.hash.includes('hotspot=housing'), null, { timeout: 2000 }).then(() => true, () => false));

  // exploded view slider
  await page.locator('#explode').fill('60');
  await page.waitForTimeout(200);
  const ex = await page.evaluate(() => window.__showcase.explode);
  check('explode slider moves parts', Math.abs(ex - 0.6) < 0.01, `t=${ex}`);

  // TR
  await page.locator('.lang button[data-lang="tr"]').click();
  await page.waitForTimeout(200);
  check('TR switches language', (await page.evaluate(() => document.documentElement.lang)) === 'tr' && (await page.locator('#title').innerText()).includes('dişli'));
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${out}desktop-1440x900.png` });
  check('desktop screenshot', true, 'test-results/desktop-1440x900.png');

  // Escape closes
  await page.keyboard.press('Escape');
  await page.waitForTimeout(100);
  check('Esc closes hotspot', (await page.evaluate(() => window.__showcase.openHotspot)) === null);

  // deep link in a fresh page
  const deep = await desktop.newPage();
  await deep.goto(`${server.url}#hotspot=cover&explode=40&lang=tr`);
  await ready(deep);
  await deep.waitForTimeout(500);
  const d = await deep.evaluate(() => ({ h: window.__showcase.openHotspot, e: window.__showcase.explode, l: window.__showcase.lang }));
  check('deep link restores state', d.h === 'cover' && Math.abs(d.e - 0.4) < 0.01 && d.l === 'tr', JSON.stringify(d));
  await deep.close();
  await desktop.close();

  // ---- mobile 390x844 ----
  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const mp = await mobile.newPage();
  mp.on('pageerror', (e) => errors.push(String(e)));
  await mp.goto(server.url);
  await ready(mp);
  check('mobile canvas not blank', (await spread(await mp.locator('canvas').screenshot())) > 8);
  await mp.locator('.hs-dot[data-id="cover"]').tap();
  await mp.waitForFunction(() => document.getElementById('hs-panel').classList.contains('open'), null, { timeout: 5000 });
  await mp.waitForTimeout(1000);
  const box = await mp.locator('#hs-panel').boundingBox();
  check('mobile hotspot is a bottom sheet', box && box.width > 330 && box.y > 400, JSON.stringify(box));
  const overflow = await mp.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  check('mobile has no horizontal overflow', !overflow);
  await mp.screenshot({ path: `${out}mobile-390x844.png` });
  check('mobile screenshot', true, 'test-results/mobile-390x844.png');
  await mobile.close();

  check('no console errors', errors.length === 0, errors.slice(0, 3).join(' | '));
} catch (err) {
  console.error(err);
  checks.push({ name: 'smoke crashed', ok: false });
} finally {
  await browser?.close();
  server.stop();
}

const failed = checks.filter((c) => !c.ok);
console.log(`\nsmoke: ${checks.length - failed.length}/${checks.length} checks passed`);
process.exit(failed.length ? 1 : 0);
