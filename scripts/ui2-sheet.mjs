// UI round 2 self-check sheet: frames at 1440x900, 1280x720, 820x1180 (touch), 390x844 (touch), EN plus some TR.
// Usage: node scripts/ui2-sheet.mjs <outDir> [url]   (DIST_DIR=<dir> serves another build, e.g. the "before" copy; ONLY=1440,390 limits the sizes)
// Writes <outDir>/<size>-<lang>-<frame>.png and prints the console problems per size. The frames work on the build before and after UI round 2
// (every control is looked up from a list of candidates).
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { serveDist } from './serve.mjs';

const [out, given] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const server = given ? { url: given, stop() {} } : await serveDist();
const SIZES = [
  { id: '1440', w: 1440, h: 900, touch: false },
  { id: '1280', w: 1280, h: 720, touch: false },
  { id: '820', w: 820, h: 1180, touch: true },
  { id: '390', w: 390, h: 844, touch: true },
].filter((s) => !process.env.ONLY || process.env.ONLY.split(',').includes(s.id));
const LANGS = (process.env.LANGS ?? 'en,tr').split(',');
const ready = (p) => p.waitForFunction(() => document.body.dataset.state === 'ready' && window.__showcase?.triangles > 0, null, { timeout: 60000 });
const free = (p) => p.waitForFunction(() => document.body.dataset.mode === 'free' && !window.__showcase.busy, null, { timeout: 30000 });
const A = (p, fn, arg) => p.evaluate(fn, arg);
/** Clicks the first visible element of a list of selectors; false when none shows. */
const clickAny = async (p, sels) => {
  for (const s of sels) {
    const loc = p.locator(s).first();
    if (await loc.count() && await loc.isVisible().catch(() => false)) { await loc.click({ timeout: 4000 }).catch(() => {}); return s; }
  }
  return false;
};
const problems = [];
let browser;
try {
  browser = await chromium.launch({ channel: 'chromium', headless: true, args: [(process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=metal'), '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
  for (const sz of SIZES) {
    for (const lang of LANGS) {
      const full = lang === 'en';
      const ctx = await browser.newContext({ viewport: { width: sz.w, height: sz.h }, deviceScaleFactor: 1, isMobile: sz.touch, hasTouch: sz.touch, locale: lang === 'tr' ? 'tr-TR' : 'en-US' });
      const open = async (q = '', hash = '') => {
        const page = await ctx.newPage();
        page.on('console', (m) => { if (m.type() === 'error') problems.push(`${sz.id}/${lang}: ${m.text()}`); });
        page.on('pageerror', (e) => problems.push(`${sz.id}/${lang}: ${e}`));
        await page.goto(`${server.url}${q}#lang=${lang}${hash ? `&${hash}` : ''}`, { waitUntil: 'domcontentloaded', timeout: 90000 });
        await ready(page);
        return page;
      };
      const shot = (p, tag) => p.screenshot({ path: `${out}/${sz.id}-${lang}-${tag}.png` });
      const inspect = async (p) => { await p.click('#btn-inspect'); await free(p); await p.waitForTimeout(2600); };

      // 1 intro
      let page = await open();
      await page.waitForTimeout(2200);
      await shot(page, '01-intro');
      // 2 inspect, turbofan (the first-open hint is on screen in the first seconds: shot early and late)
      await page.click('#btn-inspect');
      await free(page);
      await page.waitForTimeout(700);
      if (full) await shot(page, '02a-inspect-hint');
      await page.waitForTimeout(3000);
      await shot(page, '02-inspect-turbofan');
      // 3 part card
      await A(page, () => window.__showcase.app.hotspots.open('compressor'));
      await page.waitForTimeout(2800);
      await shot(page, '03-card');
      if (sz.touch && sz.w < 720) { // the sheet's Info tab, expanded
        await A(page, () => window.__showcase.app.sheet.setOpen(true, 'full'));
        await page.waitForTimeout(700);
        await shot(page, '03b-card-full');
        await A(page, () => window.__showcase.app.sheet.setOpen(true, 'peek'));
      } else {
        await clickAny(page, ['#hs-panel .tech-toggle', '.tech-toggle']);
        await page.waitForTimeout(500);
        if (full) await shot(page, '03b-card-details');
      }
      await A(page, () => window.__showcase.app.hotspots.close());
      await page.waitForTimeout(600);
      // 4 product dropdown open
      if (await clickAny(page, sz.w < 720 ? ['#btn-product', '#btn-product-phone', '#btn-more'] : ['#btn-product'])) {
        await page.waitForTimeout(600);
        await shot(page, '04-product-menu');
        await page.keyboard.press('Escape');
        await page.waitForTimeout(400);
      }
      // 5 Share popover (with Embed)
      if (await clickAny(page, ['#btn-viewlink'])) {
        await page.waitForTimeout(700);
        await shot(page, '05-share');
        await page.keyboard.press('Escape');
        await page.waitForTimeout(400);
      }
      // 6 About / Help menu
      if (!(await page.locator('#btn-help').isVisible().catch(() => false)) && sz.w < 720 && await clickAny(page, ['#btn-more'])) { await page.waitForTimeout(400); await clickAny(page, ['#btn-help-more']); await page.waitForTimeout(600); await shot(page, '06-help-menu'); if (full && await clickAny(page, ['#btn-about'])) { await page.waitForTimeout(700); await shot(page, '06b-about'); } await page.keyboard.press('Escape'); await page.waitForTimeout(400); await clickAny(page, ['#btn-panel-done']); }
      else if (await clickAny(page, ['#btn-help'])) {
        await page.waitForTimeout(600);
        await shot(page, '06-help-menu');
        await page.keyboard.press('Escape');
        await page.waitForTimeout(400);
      }
      if (full && await clickAny(page, ['#btn-about'])) {
        await page.waitForTimeout(700);
        await shot(page, '06b-about');
        await page.keyboard.press('Escape');
        await page.waitForTimeout(400);
      }
      // 7 More menu on a phone
      if (sz.w < 720 && full && await clickAny(page, ['#btn-more'])) {
        await page.waitForTimeout(600);
        await shot(page, '07-more');
        await page.keyboard.press('Escape');
        await clickAny(page, ['#btn-panel-done']);
        await page.waitForTimeout(300);
      }
      // 8 phone / tablet tour step
      if (sz.touch && full) {
        await page.close();
        page = await open();
        await inspect(page);
        await A(page, () => window.__showcase.tourStart(3));
        await page.waitForTimeout(4500);
        await shot(page, '08-tour-step');
      }
      await page.close();

      // 9 pump: inspect and configurator
      page = await open('?product=pump-set');
      await inspect(page);
      await shot(page, '09-inspect-pump');
      const cfg = await clickAny(page, sz.w < 720 ? ['#tab-configure', '#btn-configure', '#btn-more'] : ['#tab-configure', '#ptab-cfg-0', '#btn-configure']);
      if (cfg === '#btn-more') await clickAny(page, ['#btn-configure']);
      await page.waitForTimeout(900);
      await shot(page, '10-configure');
      if (full) {
        await page.keyboard.press('Escape');
        await clickAny(page, ['#btn-panel-done']);
        await page.waitForTimeout(400);
        if (await clickAny(page, ['#btn-product'])) { await page.waitForTimeout(500); await shot(page, '10b-pump-product-menu'); await page.keyboard.press('Escape'); }
      }
      await page.close();

      // 10 Factory and Hangar (phone, iPad; EN)
      if (sz.touch && full) {
        for (const [q, env, tag] of [['', 'hangar', '11-hangar'], ['?product=pump-set', 'factory', '12-factory']]) {
          page = await open(q);
          await inspect(page);
          await A(page, (e) => { void window.__showcase.app.environment.set(e); }, env);
          await page.waitForFunction(() => window.__showcase.app.environment.roomVisibility > 0.99, null, { timeout: 40000 }).catch(() => {});
          await page.waitForTimeout(3800);
          await shot(page, tag);
          await page.close();
        }
      }
      await ctx.close();
    }
    console.log(sz.id, 'done');
  }
  console.log('console problems:', problems.length, problems.slice(0, 5));
} finally {
  await browser?.close();
  server.stop();
}
