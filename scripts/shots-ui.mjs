// Screenshots + layout numbers of the UI on desktop and two phones, from the built site (`npm run build` first).
//   node scripts/shots-ui.mjs <output folder> [--only=name]
// Writes PNGs (dpr 1) and prints, per shot, the model's share of the window height and how much of it the UI covers.
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { serveDist } from './serve.mjs';

const out = resolve(process.argv[2] ?? 'test-results/ui');
mkdirSync(out, { recursive: true });
const server = await serveDist();
const browser = await chromium.launch({ channel: 'chromium', headless: true, args: [(process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=metal'), '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
const profiles = {
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
  iphone13: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true },
  android360: { viewport: { width: 360, height: 740 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true },
};
const ready = (p) => p.waitForFunction(() => document.body.dataset.state === 'ready' && window.__showcase?.triangles > 0, null, { timeout: 20000 });
const settle = (p, extra = 900) => p.waitForFunction(() => !window.__showcase.busy, null, { timeout: 8000 }).then(() => p.waitForTimeout(extra));
const metrics = (p) => p.evaluate(() => {
  const s = window.__showcase, m = s.modelRect(), H = innerHeight;
  const vis = (q) => { const e = document.querySelector(q); if (!e || e.hidden) return null; const r = e.getBoundingClientRect(); return r.height ? { t: Math.round(r.top), b: Math.round(r.bottom), l: Math.round(r.left), r: Math.round(r.right) } : null; };
  return { model: { t: Math.round(m.t), b: Math.round(m.b), l: Math.round(m.l), r: Math.round(m.r), hShare: +(((Math.min(m.b, H) - Math.max(m.t, 0)) / H)).toFixed(2) }, insets: s.insets, card: vis('#hs-panel.open'), sheet: vis('#sheet'), dock: vis('#controls'), tour: vis('#tour') };
});
const only = process.argv.find((a) => a.startsWith('--only='))?.slice(7);

try {
  for (const [name, opts] of Object.entries(profiles)) {
    if (only && !name.startsWith(only)) continue;
    const ctx = await browser.newContext(opts);
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
    await page.goto(server.url);
    await ready(page);
    const shot = async (tag) => {
      await page.screenshot({ path: `${out}/${name}-${tag}.png` });
      console.log(name, tag, JSON.stringify(await metrics(page)));
    };
    await page.waitForTimeout(600);
    await shot('a-intro');
    await page.locator('#btn-inspect').click();
    await settle(page, 1500);
    await shot('b-free');
    if (name !== 'desktop') {
      await page.locator('#btn-explode').tap();
      await page.waitForTimeout(500);
      await shot('b2-slider-open');
      await page.locator('#btn-explode').tap();
    }
    for (const id of ['fan', 'turbine']) {
      await page.evaluate((i) => window.__showcase.hotspots.open(i), id);
      await settle(page, 1200);
      await shot(`c-card-${id}`);
    }
    // CTA note + TR
    await page.locator(name === 'desktop' ? '#hs-panel .card-cta' : '#info-detail .card-cta').click();
    await page.waitForTimeout(400);
    await shot('d-cta-note');
    await page.evaluate(() => window.__showcase.hotspots.open('compressor'));
    await settle(page, 1000);
    await page.locator('.lang button[data-lang="tr"]:visible').first().click();
    await page.waitForTimeout(1200);
    await shot('e-card-tr');
    await page.evaluate(() => window.__showcase.hotspots.close());
    await page.waitForTimeout(500);
    await page.locator('.lang button[data-lang="en"]:visible').first().click();
    await page.waitForTimeout(1000);
    await page.evaluate(() => window.__showcase.tourStart(2));
    await settle(page, 1500);
    await shot('f-tour');
    await page.locator('.lang button[data-lang="tr"]:visible').first().click().catch(() => {});
    await page.evaluate(() => window.__showcase.tourStop());
    if (errs.length) console.log(name, 'ERRORS', errs.slice(0, 3));
    await ctx.close();
  }
} finally {
  await browser.close();
  server.stop();
}
