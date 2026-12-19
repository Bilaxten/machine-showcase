// Frame cost without the vsync / frame-rate limit: node scripts/perf-frames.mjs <url> [label]
// Chromium flags --disable-frame-rate-limit --disable-gpu-vsync make requestAnimationFrame run as fast as the GPU / main thread allow,
// so the mean frame time is the real cost of a frame (a vsynced 60 Hz page always reads ~16.7 ms).
import { chromium } from 'playwright';

const [url, label = 'run'] = process.argv.slice(2);
const browser = await chromium.launch({ args: [(process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=metal'), '--enable-gpu', '--ignore-gpu-blocklist', '--disable-frame-rate-limit', '--disable-gpu-vsync'] });
try {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })).newPage();
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForFunction(() => document.body.dataset.state === 'ready' && window.__showcase?.triangles > 0, null, { timeout: 30000 });
  await page.click('#btn-inspect');
  await page.waitForFunction(() => document.body.dataset.mode === 'free' && !window.__showcase.busy);
  await page.waitForTimeout(2500);
  const frames = (ms) => page.evaluate((ms) => new Promise((res) => {
    const d = []; let last = performance.now(); const t0 = last;
    const f = (t) => { d.push(t - last); last = t; if (t - t0 < ms) requestAnimationFrame(f); else { d.sort((a, b) => a - b); const mean = d.reduce((a, b) => a + b, 0) / d.length; res({ n: d.length, mean: +mean.toFixed(2), p50: +d[d.length >> 1].toFixed(2), p95: +d[Math.floor(d.length * 0.95)].toFixed(2), max: +d[d.length - 1].toFixed(2) }); } };
    requestAnimationFrame(f);
  }), ms);
  const out = {};
  out.xrayAirflow = await frames(3000);
  await page.evaluate(() => window.__showcase.rig.setViewMode('normal', true));
  await page.waitForTimeout(800);
  out.normalAirflow = await frames(3000);
  await page.click('#btn-airflow');
  await page.waitForTimeout(800);
  out.normalNoAirflow = await frames(3000);
  out.hoverPickMs = await page.evaluate(() => { const r = []; for (let i = 0; i < 12; i++) r.push(window.__showcase.hoverNow(520 + i * 40, 420)); r.sort((a, b) => a - b); return { median: +r[6].toFixed(1), max: +r[11].toFixed(1) }; });
  console.log(label, JSON.stringify(out));
} finally { await browser.close(); }
