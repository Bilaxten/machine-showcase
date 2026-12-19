// QA3: does the turntable engine on the intro screen ever overlap the intro text block? node scripts/qa3-intro-overlap.mjs <baseUrl> [shotDir tag]
import { chromium, firefox, webkit } from 'playwright';
import { mkdirSync } from 'node:fs';
const eng = { firefox, webkit }[process.env.BROWSER] ?? chromium;
const b = await eng.launch(eng === chromium ? { args: [(process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=metal'), '--enable-gpu', '--ignore-gpu-blocklist'] } : {});
const [url, dir, tag] = process.argv.slice(2); if (dir) mkdirSync(dir, { recursive: true });
let bad = 0;
for (const [w, h, mob] of [[390, 844, 1], [360, 740, 1], [768, 1024, 0], [820, 1180, 0], [1024, 1366, 0], [1180, 820, 0], [1440, 900, 0], [844, 390, 1]]) for (const lang of ['en', 'tr']) {
  const page = await (await b.newContext({ viewport: { width: w, height: h }, hasTouch: !!mob || w < 1200, isMobile: !!mob, deviceScaleFactor: 1 })).newPage();
  await page.goto(url + '#lang=' + lang); await page.waitForFunction(() => document.body.dataset.state === 'ready' && window.__showcase?.triangles > 0, null, { timeout: 40000 }); await page.waitForTimeout(1500);
  let worst = 0, shotDone = false;
  for (let i = 0; i < 9; i++) {
    const o = await page.evaluate(() => { const s = window.__showcase.silhouetteRect(); const bd = document.querySelector('.intro-body').getBoundingClientRect(); const ox = Math.min(s.r, bd.right) - Math.max(s.l, bd.left), oy = Math.min(s.b, bd.bottom) - Math.max(s.t, bd.top); return ox > 0 && oy > 0 ? Math.round(Math.min(ox, oy)) : 0; });
    worst = Math.max(worst, o);
    if (dir && !shotDone && i === 3) { await page.screenshot({ path: `${dir}/${tag}-intro-${w}x${h}-${lang}.png` }); shotDone = true; }
    await page.waitForTimeout(900);
  }
  if (worst > 0) bad++;
  console.log(`${w}x${h} ${lang}: worst overlap ${worst}px${worst ? '  <-- OVERLAP' : ''}`);
  await page.close();
}
console.log('viewports with overlap:', bad);
await b.close();
