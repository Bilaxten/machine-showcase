// Before / after screenshots of the UI at desktop 1440x900, iPad 820x1180 and phone 390x844 (headless Chromium, GPU flags).
//   node scripts/ui-shots.mjs <out dir> <before|after> [--lang=tr] [--only=desktop,ipad,phone]
// DIST_DIR=<folder> serves another build (the "before" shots come from the live build's dist). Shots:
// 01-intro 02-inspect 03-part 04-tour 05-share 06-help 07-dims (+ 04a-tour-story and 08-more / 09-explode on the "after" phone).
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { serveDist } from './serve.mjs';

const out = resolve(process.argv[2] ?? 'test-results/ui');
const tag = process.argv[3] ?? 'after';
const TR = process.argv.includes('--lang=tr');
const only = process.argv.find((a) => a.startsWith('--only='))?.slice(7).split(',');
mkdirSync(out, { recursive: true });
const profiles = {
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
  ipad: { viewport: { width: 820, height: 1180 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true },
};
const server = await serveDist();
const browser = await chromium.launch({ channel: 'chromium', headless: true, args: [(process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=metal'), '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
const ready = (p) => p.waitForFunction(() => document.body.dataset.state === 'ready' && window.__showcase?.triangles > 0, null, { timeout: 30000 });
const settle = (p, extra = 900) => p.waitForFunction(() => !window.__showcase.busy, null, { timeout: 10000 }).then(() => p.waitForTimeout(extra));
try {
  for (const [name, opts] of Object.entries(profiles)) {
    if (only && !only.includes(name)) continue;
    const ctx = await browser.newContext({ ...opts, locale: TR ? 'tr-TR' : 'en-US' });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
    await page.goto(`${server.url}${TR ? '#lang=tr' : '#lang=en'}`);
    await ready(page);
    const shot = async (id) => { await page.screenshot({ path: `${out}/${tag}-${name}${TR ? '-tr' : ''}-${id}.png` }); };
    const phone = name === 'phone';
    await page.waitForTimeout(1500);
    await shot('01-intro');
    await page.locator('#btn-inspect').click();
    await settle(page, 1800);
    await shot('02-inspect');
    // a part selected: a tap on the part on touch screens, the information point on desktop
    if (name === 'desktop') await page.evaluate(() => window.__showcase.hotspots.open('compressor'));
    else await page.evaluate(() => { const a = window.__showcase.app; const hs = a.product.hotspots.find((h) => h.id === 'compressor'); a.parts.tapPart(a.product.parts.find((q) => q.id !== hs.part && a.parts.categoryOf(q.id) === 'compressor')?.id ?? hs.part); });
    await settle(page, 1400);
    await shot('03-part');
    await page.evaluate(() => { window.__showcase.hotspots.close(); });
    await page.waitForTimeout(700);
    // dimensions
    await page.evaluate(() => window.__showcase.app.dimensions.set(true));
    await settle(page, 900);
    await shot('07-dims');
    await page.evaluate(() => window.__showcase.app.dimensions.set(false));
    // share and help
    if (tag === 'after') await page.locator('#btn-viewlink').click();
    else await page.evaluate(() => window.__showcase.app.share.toggleFrom(document.querySelector('#btn-about')));
    await page.waitForTimeout(900);
    await shot('05-share');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
    await page.evaluate(() => window.__showcase.app.share?.close?.());
    await page.locator('#btn-help').click();
    await page.waitForTimeout(700);
    await shot('06-help');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
    // the tour
    if (tag === 'after') {
      await page.locator('#btn-tour').click();
      await page.waitForTimeout(3500);
      await shot('04a-tour-story');
      for (let i = 0; i < 3; i++) { await page.locator('#tour-next').click(); await page.waitForTimeout(500); }
      await settle(page, 1500);
      await shot('04-tour');
      await page.locator('#tour-exit').click();
      await settle(page, 1200);
    } else {
      await page.evaluate(() => window.__showcase.tourStart(2));
      await settle(page, 1500);
      await shot('04-tour');
      await page.evaluate(() => window.__showcase.tourStop());
    }
    if (tag === 'after' && phone) {
      await page.locator('#btn-explode').tap(); await page.waitForTimeout(500); await shot('09-explode');
      await page.locator('#btn-panel-done').tap(); await page.waitForTimeout(300);
      await page.locator('#btn-viewmenu').tap(); await page.waitForTimeout(500); await shot('10-view');
      await page.locator('#btn-panel-done').tap(); await page.waitForTimeout(300);
      await page.locator('#btn-more').tap(); await page.waitForTimeout(500); await shot('08-more');
    }
    if (errs.length) console.log(name, 'ERRORS', errs.slice(0, 4));
    await ctx.close();
  }
} finally {
  await browser.close();
  server.stop();
}
