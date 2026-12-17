// QA3: which setting costs frame time on a device. node scripts/qa3-perfprobe.mjs <url>
import { chromium } from 'playwright';
const b = await chromium.connectOverCDP('http://localhost:9222'); const ctx = b.contexts()[0]; const page = await ctx.newPage();
await page.goto(process.argv[2] + '#lang=en', { waitUntil: 'commit' });
await page.waitForFunction(() => document.body.dataset.state === 'ready' && window.__showcase?.triangles > 0, null, { timeout: 60000 });
await page.evaluate(() => document.getElementById('btn-inspect').click()); await page.waitForTimeout(13000);
const fps = (ms = 2500) => page.evaluate((ms) => new Promise((res) => { let n = 0, last = performance.now(); const t0 = last; const f = (t) => { n++; if (t - t0 < ms) requestAnimationFrame(f); else res(+(n / ((t - t0) / 1000)).toFixed(1)); }; requestAnimationFrame(f); }), ms);
const S = () => page.evaluate(() => ({ pr: window.__showcase.stage.renderer.getPixelRatio(), vm: window.__showcase.viewMode, af: window.__showcase.airflow.on, tri: window.__showcase.triangles, res: document.body.dataset.res, calls: window.__showcase.stage.renderer.info.render.calls, size: window.__showcase.stage.renderer.getSize({ set() {}, x: 0, y: 0, copy() { return this; } }) }));
console.log('state', JSON.stringify(await S()));
console.log('default', await fps());
await page.keyboard.press('a'); await page.waitForTimeout(800); console.log('airflow toggled', (await S()).af, await fps());
await page.evaluate(() => { const a = window.__showcase.app; a.setView?.('normal'); }); await page.keyboard.press('v'); await page.waitForTimeout(800); console.log('view', (await S()).vm, await fps());
for (const pr of [1, 0.75]) { await page.evaluate((pr) => window.__showcase.stage.renderer.setPixelRatio(pr), pr); await page.waitForTimeout(600); console.log('pixelRatio', pr, await fps()); }
await page.close(); await b.close();
