// QA3: headless probes of layout items. node scripts/qa3-headless.mjs <baseUrl> <outDir> <tag>
import { chromium, firefox, webkit } from 'playwright';
import { mkdirSync } from 'node:fs'; import { join } from 'node:path';
const [base, out, tag = 'x'] = process.argv.slice(2); mkdirSync(out, { recursive: true });
const eng = { firefox, webkit }[process.env.BROWSER] ?? chromium;
const b = await eng.launch(eng === chromium ? { args: [(process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=metal'), '--enable-gpu', '--ignore-gpu-blocklist'] } : {});
const VP = { desktop: { viewport: { width: 1440, height: 900 } }, ipadP: { viewport: { width: 768, height: 1024 }, hasTouch: true, deviceScaleFactor: 2 }, ipadL: { viewport: { width: 1180, height: 820 }, hasTouch: true, deviceScaleFactor: 2 }, phone: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 } };
for (const [name, o] of Object.entries(VP)) {
  if (process.env.ONLY && process.env.ONLY !== name) continue;
  const ctx = await b.newContext(o); const page = await ctx.newPage();
  await page.goto(base + '#lang=en'); await page.waitForFunction(() => document.body.dataset.state === 'ready' && window.__showcase?.triangles > 0, null, { timeout: 40000 });
  await page.evaluate(() => document.getElementById('btn-inspect').click()); await page.waitForFunction(() => document.body.dataset.mode === 'free'); await page.waitForFunction(() => !window.__showcase.busy).catch(() => {}); await page.waitForTimeout(1800);
  await page.screenshot({ path: join(out, `${tag}-${name}-free.png`) });
  const r = await page.evaluate(() => ({ model: window.__showcase.modelRect(), sil: window.__showcase.silhouetteRect(), w: innerWidth, h: innerHeight }));
  console.log(name, 'free silhouette width share', ((r.sil.r - r.sil.l) / r.w).toFixed(2), JSON.stringify(r.sil, (k, v) => typeof v === 'number' ? Math.round(v) : v));
  for (const id of ['fan', 'exhaust', 'turbine']) {
    const ok = await page.evaluate((id) => { const ids = window.__showcase.hotspots.ids(); const m = ids.find((x) => x.includes(id)) ?? null; if (m) window.__showcase.hotspots.open(m); return m; }, id);
    if (!ok) { console.log(name, 'no hotspot', id); continue; }
    await page.waitForFunction(() => !window.__showcase.busy).catch(() => {}); await page.waitForTimeout(1600);
    const dots = await page.evaluate(() => Object.fromEntries(Object.entries(window.__showcase.dotPositions()).map(([k, v]) => [k, [Math.round(v.x), Math.round(v.y)]])));
    const W = o.viewport.width; const off = Object.entries(dots).filter(([k, [x, y]]) => x > W - 4 || x < 4 || y < 4 || y > o.viewport.height - 4).map(([k]) => k);
    const hit = await page.evaluate(() => { const c = document.getElementById('hs-panel'); const r = c && getComputedStyle(c).display !== 'none' ? c.getBoundingClientRect() : null; return r && { l: Math.round(r.left), t: Math.round(r.top) }; });
    console.log(name, 'open', ok, 'offscreen dots:', JSON.stringify(off), 'card', JSON.stringify(hit));
    await page.screenshot({ path: join(out, `${tag}-${name}-card-${id}.png`) });
  }
  await ctx.close();
}
await b.close();
