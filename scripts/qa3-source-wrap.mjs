import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
const b = await chromium.launch({ args: [(process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=metal'), '--enable-gpu', '--ignore-gpu-blocklist'] });
const out = process.argv[3];
for (const [name, o] of [['desktop', { viewport: { width: 1440, height: 900 } }], ['ipadL', { viewport: { width: 1180, height: 820 }, hasTouch: true }], ['phone', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }]]) for (const lang of ['en', 'tr']) {
  const page = await (await b.newContext(o)).newPage();
  await page.goto(process.argv[2] + '#lang=' + lang); await page.waitForFunction(() => window.__showcase?.triangles > 0);
  await page.evaluate(() => document.getElementById('btn-inspect').click()); await page.waitForTimeout(2000);
  for (const id of await page.evaluate(() => window.__showcase.hotspots.ids())) {
    await page.evaluate((id) => window.__showcase.hotspots.open(id), id); await page.waitForTimeout(1200);
    const r = await page.evaluate(() => [...document.querySelectorAll('.card-src')].filter((a) => a.offsetParent).map((a) => { const rg = document.createRange(); rg.selectNodeContents(a); const rects = [...rg.getClientRects()]; const lines = new Set(rects.map((q) => Math.round(q.top))).size; const lastW = Math.max(...rects.filter((q) => Math.round(q.top) === Math.max(...rects.map((z) => Math.round(z.top)))).map((q) => q.width)); return { t: a.textContent.trim().slice(0, 60), lines, lastLineW: Math.round(lastW), w: Math.round(a.getBoundingClientRect().width) }; }));
    for (const x of r) if (x.lines > 1) console.log(name, lang, id, JSON.stringify(x));
    if (out && /EASA/.test(JSON.stringify(r))) { mkdirSync(out, { recursive: true }); await page.screenshot({ path: `${out}/src-${name}-${lang}-${id}.png` }); }
  }
}
await b.close();
