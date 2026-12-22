// Review shots of the merged build (served from dist) and the live build (read only): node scripts/shoot-review.mjs <outDir> [liveUrl]
// Writes <tag>-<view>-<name>.png (tag: after = this build, before = live). Views: desktop 1440x900, ipad 820x1180, phone 390x844.
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { serveDist } from './serve.mjs';

const out = process.argv[2].replace(/\/?$/, '/');
const live = process.argv[3];
mkdirSync(out, { recursive: true });
const VIEWS = [{ n: 'desktop', w: 1440, h: 900, dpr: 1 }, { n: 'ipad', w: 820, h: 1180, dpr: 1, touch: true }, { n: 'phone', w: 390, h: 844, dpr: 2, touch: true, mobile: true }];
const ready = (p) => p.waitForFunction(() => document.body.dataset.state === 'ready' && window.__showcase?.triangles > 0, null, { timeout: 40000 });
const settle = (p, ms = 900) => p.waitForFunction(() => !window.__showcase.busy, null, { timeout: 10000 }).catch(() => {}).then(() => p.waitForTimeout(ms));

const after = await serveDist();
const browser = await chromium.launch({ channel: 'chromium', headless: true, args: [(process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=metal'), '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
const log = [];
try {
  for (const [tag, url] of [['before', live], ['after', after.url]]) {
    if (!url) continue;
    for (const v of VIEWS) {
      const ctx = await browser.newContext({ viewport: { width: v.w, height: v.h }, deviceScaleFactor: v.dpr, hasTouch: !!v.touch, isMobile: !!v.mobile, locale: 'en-US' });
      const page = await ctx.newPage();
      const shot = async (name) => { await page.screenshot({ path: `${out}${tag}-${v.n}-${name}.png` }); };
      const step = async (name, fn) => { try { await fn(); } catch (e) { log.push(`${tag} ${v.n} ${name}: ${String(e).split('\n')[0]}`); } };
      // loading: the model held back so the first screen (the poster on the merged build, the plain loader live) is on show
      await page.route('**/model.glb', async (r) => { await new Promise((x) => setTimeout(x, 3500)); await r.continue(); });
      await page.goto(`${url}#lang=en`);
      await page.waitForTimeout(1500);
      await shot('01-loading');
      await ready(page); await page.waitForTimeout(2200);
      await shot('02-intro');
      // hangar intro: the intro framing, the environment switched to the hangar
      await step('hangar-intro', async () => {
        await page.evaluate(() => window.__showcase.app.environment.set('hangar'));
        await page.waitForFunction(() => window.__showcase.app.environment.hangarVisibility > 0.97, null, { timeout: 20000 });
        await settle(page, 1500);
        await shot('03-hangar-intro');
      });
      await page.evaluate(() => document.getElementById('btn-inspect').click()); await settle(page, 2200);
      await step('hangar-inspect', async () => { await shot('04-hangar-inspect'); });
      await step('studio', async () => { await page.evaluate(() => window.__showcase.app.environment.set('studio')); await settle(page, 1800); });
      // a part selected: isolation and its card
      await step('select', async () => { await page.evaluate(() => window.__showcase.hotspots.open('turbine')); await settle(page, 1800); await shot('05-select'); });
      // the share popover (merged build only)
      if (tag === 'after') {
        await step('share', async () => {
          if (v.mobile) { await page.evaluate(() => window.__showcase.hotspots.close()); await page.waitForTimeout(900); }
          const info = page.locator('#tab-info').first();
          if (v.mobile && await info.isVisible().catch(() => false)) { await info.click(); await page.waitForTimeout(500); }
          for (const sel of ['#btn-viewlink', '#btn-viewlink-sheet', '#btn-viewlink-dock']) {
            const l = page.locator(sel).first();
            if (await l.isVisible().catch(() => false)) { await l.click(); await page.waitForTimeout(700); break; }
          }
          await page.waitForTimeout(500);
          await shot('06-share');
          await page.keyboard.press('Escape'); await page.waitForTimeout(300);
        });
      }
      await step('exploded', async () => {
        await page.evaluate(() => { window.__showcase.hotspots.close(); window.__showcase.stage.resetView?.(true); window.__showcase.rig.setExplode(0.8); });
        await settle(page, 2500);
        await shot('07-exploded');
      });
      await ctx.close();
    }
  }
} finally { await browser.close(); after.stop(); }
console.log(log.length ? log.join('\n') : 'all shots ok');
