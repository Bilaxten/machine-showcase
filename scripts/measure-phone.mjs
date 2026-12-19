// How big the engine reads at home: projected silhouette (surface points) as a share of the screen. node scripts/measure-phone.mjs [url]
import { chromium, devices } from 'playwright';
import { serveDist } from './serve.mjs';

const given = process.argv[2];
const server = given ? { url: given, stop() {} } : await serveDist();
const browser = await chromium.launch({ args: [(process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=metal'), '--enable-gpu', '--ignore-gpu-blocklist'] });
try {
  for (const [name, opts] of [['iPhone 13', { ...devices['iPhone 13'], deviceScaleFactor: 1 }], ['desktop 1440x900', { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 }]]) {
    const page = await (await browser.newContext(opts)).newPage();
    await page.goto(server.url, { waitUntil: 'load' });
    await page.waitForFunction(() => document.body.dataset.state === 'ready' && window.__showcase?.triangles > 0, null, { timeout: 20000 });
    await page.click('#btn-inspect');
    await page.waitForFunction(() => document.body.dataset.mode === 'free' && !window.__showcase.busy);
    await page.waitForTimeout(2500);
    const r = await page.evaluate(async () => {
      const { stage, rig } = window.__showcase;
      const pts = stage.surfaceAt(rig.explodeT);
      let l = 1e9, t = 1e9, r = -1e9, b = -1e9;
      for (const p of pts) { const v = p.clone().project(stage.camera); const x = (v.x * 0.5 + 0.5) * innerWidth, y = (-v.y * 0.5 + 0.5) * innerHeight; l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); b = Math.max(b, y); }
      return { w: innerWidth, h: innerHeight, l, r, t, b, heightPct: (100 * (b - t)) / innerHeight, widthPct: (100 * (r - l)) / innerWidth, inside: l >= 0 && r <= innerWidth && t >= 0 && b <= innerHeight };
    });
    console.log(name, JSON.stringify({ ...r, l: Math.round(r.l), r: Math.round(r.r), t: Math.round(r.t), b: Math.round(r.b), heightPct: +r.heightPct.toFixed(1), widthPct: +r.widthPct.toFixed(1) }));
    await page.close();
  }
} finally { await browser.close(); server.stop(); }
