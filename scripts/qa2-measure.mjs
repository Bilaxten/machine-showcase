// Measures the model's screen box at explode 0 / 100 in Studio and Hangar: node scripts/qa2-measure.mjs [outDir] [suffix]
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { serveDist } from './serve.mjs';
const [out, suf = ''] = process.argv.slice(2);
if (out) mkdirSync(out, { recursive: true });
const server = await serveDist();
const browser = await chromium.launch({ args: [(process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=metal'), '--enable-gpu', '--ignore-gpu-blocklist'] });
const idle = (p, x = 1500) => p.waitForFunction(() => !window.__showcase.busy, null, { timeout: 9000 }).then(() => p.waitForTimeout(x));
try {
  for (const [w, h] of [[1440, 900], [768, 1024], [1280, 720]]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => console.log('pageerror', e));
    await page.goto(server.url);
    await page.waitForFunction(() => document.body.dataset.state === 'ready' && window.__showcase?.triangles > 0, null, { timeout: 20000 });
    await page.waitForTimeout(800);
    await page.click('#btn-inspect');
    await page.waitForFunction(() => document.body.dataset.mode === 'free');
    await idle(page);
    for (const env of ['studio', 'hangar']) {
      await page.evaluate((e) => window.__showcase.environment.set(e), env);
      await idle(page, 1600);
      for (const ex of [0, 1]) {
        await page.evaluate((x) => window.__showcase.rig.animateExplode(x), ex);
        await page.waitForTimeout(400); await idle(page, 1800);
        const m = await page.evaluate(() => { const r = window.__showcase.modelRect(); const f = window.__showcase.stage.frame ?? null; return { l: Math.round(r.l), r: Math.round(r.r), t: Math.round(r.t), b: Math.round(r.b), iw: innerWidth, ih: innerHeight, ins: window.__showcase.stage.insetsGoal }; });
        console.log(`${w}x${h} ${env} ex=${ex}: x ${m.l}..${m.r} (${Math.round((m.r - m.l) / m.iw * 100)}% of width) y ${m.t}..${m.b} ins ${JSON.stringify(m.ins)}`);
        if (out) await page.screenshot({ path: join(out, `a1-${w}x${h}-${env}-ex${ex * 100}${suf}.png`) });
      }
    }
    await ctx.close();
  }
} finally { await browser.close(); server.stop(); }
