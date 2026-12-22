// Review shots for the "ideas" round: before (the v2-polish build) and after (this build) at three viewports, plus frame strips of a camera move
// and of the part isolation, and a review sheet. Usage: node scripts/ideas-shots.mjs <out-dir> <before-dist>
import { chromium } from 'playwright';
import sharp from 'sharp';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdirSync } from 'node:fs';
import { serveDist } from './serve.mjs';

const out = (process.argv[2] ?? 'ideas-shots').replace(/\/?$/, '/');
const beforeDist = process.argv[3];
mkdirSync(out, { recursive: true });
const free = () => new Promise((res) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
async function serveOther(dist) {
  const port = await free();
  const child = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', String(port), '--strictPort', '--bypass-lock', '--outDir', dist], { stdio: ['ignore', 'pipe', 'pipe'] });
  await new Promise((resolve, reject) => { const t = setTimeout(() => reject(new Error('preview timeout')), 60000); child.stdout.on('data', (d) => { if (String(d).includes('127.0.0.1')) { clearTimeout(t); resolve(); } }); });
  return { url: `http://127.0.0.1:${port}/`, stop: () => child.kill('SIGTERM') };
}
const VIEWS = [{ n: 'desktop', w: 1440, h: 900, dpr: 1 }, { n: 'ipad', w: 820, h: 1180, dpr: 1, touch: true }, { n: 'phone', w: 390, h: 844, dpr: 2, touch: true, mobile: true }];
const ready = (p) => p.waitForFunction(() => document.body.dataset.state === 'ready' && window.__showcase?.triangles > 0, null, { timeout: 30000 });
const settle = (p, ms = 700) => p.waitForFunction(() => !window.__showcase.busy, null, { timeout: 8000 }).then(() => p.waitForTimeout(ms));

const after = await serveDist();
const before = beforeDist ? await serveOther(beforeDist) : null;
const browser = await chromium.launch({ channel: 'chromium', headless: true, args: [(process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=metal'), '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
try {
  for (const [tag, srv] of [['before', before], ['after', after]]) {
    if (!srv) continue;
    for (const v of VIEWS) {
      const ctx = await browser.newContext({ viewport: { width: v.w, height: v.h }, deviceScaleFactor: v.dpr, hasTouch: !!v.touch, isMobile: !!v.mobile, locale: 'en-US' });
      const page = await ctx.newPage();
      const shot = (name) => page.screenshot({ path: `${out}${tag}-${v.n}-${name}.png` });
      // the loader: the first screen, with the model held back
      await page.route('**/model.glb', async (r) => { await new Promise((x) => setTimeout(x, 2500)); await r.continue(); });
      await page.goto(`${srv.url}#lang=en`);
      await page.waitForTimeout(1200);
      await shot('01-loading');
      await ready(page); await page.waitForTimeout(1200);
      await shot('02-intro');
      await page.evaluate(() => document.getElementById('btn-inspect').click()); await settle(page, 900);
      await page.evaluate(() => window.__showcase.hotspots.open('combustor')); await settle(page, 1100);
      await shot('03-select-combustor');
      await page.evaluate(() => { window.__showcase.hotspots.close(); window.__showcase.rig.setViewMode('xray', true); }); await settle(page, 900);
      await shot('04-xray');
      await page.evaluate(() => { window.__showcase.rig.setViewMode('normal', true); window.__showcase.rig.setExplode(0.8); }); await settle(page, 900);
      await shot('05-exploded');
      await page.evaluate(() => { window.__showcase.rig.setExplode(0); window.__showcase.app.airflow.set(true); }); await settle(page, 1500);
      await shot('06-airflow-hot');
      if (tag === 'after') {
        await page.evaluate(() => window.__showcase.app.airflow.set(false)); await page.waitForTimeout(300);
        const trig = v.mobile ? ['#tab-info', '#btn-viewlink-sheet'] : ['#btn-viewlink'];
        for (const s of trig) await page.locator(s).first().click();
        await page.waitForTimeout(900);
        await shot('07-share');
        // frame strips: a camera move (compressor -> exhaust) and the isolation fade (close -> select)
        await page.keyboard.press('Escape'); await page.evaluate(() => { window.__showcase.hotspots.close(); window.__showcase.stage.resetView(true); }); await settle(page, 500);
        if (v.n === 'desktop') {
          const strip = async (name, start, n, gap) => {
            await page.evaluate(start);
            const frames = [];
            for (let i = 0; i < n; i++) { frames.push(await page.screenshot({ type: 'jpeg', quality: 80 })); await page.waitForTimeout(gap); }
            const w = 480, h = Math.round((w * v.h) / v.w);
            const tiles = await Promise.all(frames.map((f) => sharp(f).resize(w, h).toBuffer()));
            await sharp({ create: { width: w * n, height: h, channels: 3, background: '#111' } }).composite(tiles.map((input, i) => ({ input, left: i * w, top: 0 }))).jpeg({ quality: 82 }).toFile(`${out}strip-${name}.jpg`);
          };
          await strip('camera-move', () => window.__showcase.hotspots.open('exhaust'), 6, 120);
          await settle(page, 600);
          await strip('isolation', () => window.__showcase.hotspots.open('turbine'), 6, 120);
        }
      }
      await ctx.close();
    }
  }
} finally {
  await browser.close();
  after.stop(); before?.stop();
}
console.log('shots in', out);
