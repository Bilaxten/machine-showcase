import { chromium, webkit } from 'playwright';
const eng = process.env.BROWSER === 'webkit' ? webkit : chromium;
const b = await eng.launch(eng === chromium ? { args: [(process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=metal'), '--enable-gpu', '--ignore-gpu-blocklist'] } : {});
const [url, out] = process.argv.slice(2);
for (const [w, h] of [[1024, 1300], [1024, 1366], [820, 1042], [1180, 820]]) {
  const page = await (await b.newContext({ viewport: { width: w, height: h }, hasTouch: true, deviceScaleFactor: 1 })).newPage();
  await page.goto(url + '#lang=en'); await page.waitForFunction(() => window.__showcase?.triangles > 0); await page.waitForTimeout(2500);
  await page.screenshot({ path: `${out}-${w}x${h}.png` });
  console.log(w, h, JSON.stringify(await page.evaluate(() => { const t = document.getElementById('intro-line').getBoundingClientRect(); return { introLineRight: Math.round(t.right), sil: window.__showcase.silhouetteRect() }; }), (k, v) => typeof v === 'number' ? Math.round(v) : v));
}
await b.close();
