import { chromium } from 'playwright';
const b = await chromium.launch({ args: [(process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=metal'), '--enable-gpu', '--ignore-gpu-blocklist'] });
for (const [W, H] of [[1440, 900], [1280, 720], [1920, 1080]]) {
  const page = await (await b.newContext({ viewport: { width: W, height: H } })).newPage();
  await page.goto(process.argv[2] + '#lang=en'); await page.waitForFunction(() => window.__showcase?.triangles > 0);
  await page.evaluate(() => document.getElementById('btn-inspect').click()); await page.waitForTimeout(2500);
  const ids = await page.evaluate(() => window.__showcase.hotspots.ids());
  for (const id of ids) {
    await page.evaluate((id) => window.__showcase.hotspots.open(id), id); await page.waitForFunction(() => !window.__showcase.busy).catch(() => {}); await page.waitForTimeout(1500);
    const r = await page.evaluate(() => { const d = window.__showcase.dotPositions(); const c = document.getElementById('hs-panel').getBoundingClientRect(); return { dots: Object.entries(d).map(([k, v]) => k + ':' + Math.round(v.x) + ',' + Math.round(v.y)), cardL: Math.round(c.left) }; });
    const bad = r.dots.filter((s) => { const [x, y] = s.split(':')[1].split(',').map(Number); return x > r.cardL - 6 || x < 6 || y < 6 || y > H - 6; });
    if (bad.length) console.log(W + 'x' + H, 'open', id, 'cardL', r.cardL, 'dots hidden/offscreen', bad.join(' '));
  }
  console.log(W + 'x' + H, 'checked', ids.length);
}
await b.close();
