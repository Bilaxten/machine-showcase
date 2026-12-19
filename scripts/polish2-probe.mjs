import { chromium } from 'playwright';
import { serveDist } from './serve.mjs';
const server = await serveDist();
const b = await chromium.launch({ args: [(process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=metal'), '--enable-gpu', '--ignore-gpu-blocklist'] });
const ready = (p) => p.waitForFunction(() => document.body.dataset.state === 'ready' && window.__showcase?.triangles > 0, null, { timeout: 40000 });
const errs = [];
for (const h of ['#hotspot=zzz', '#explode=abc&view=foo&tour=99&env=zzz&lang=xx&section=999&airflow=x', '#tour=0&hotspot=&explode=-50', '#explode=1e9&section=-3']) {
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } }); const p = await ctx.newPage();
  p.on('console', (m) => m.type() === 'error' && errs.push(h + ' ' + m.text())); p.on('pageerror', (e) => errs.push(h + ' PE ' + e.message));
  await p.goto(server.url + h); await ready(p).catch((e) => errs.push(h + ' NOT READY')); await p.waitForTimeout(800);
  console.log(h, JSON.stringify(await p.evaluate(() => ({ mode: document.body.dataset.mode, ex: window.__showcase.explode, lang: document.documentElement.lang }))));
  await ctx.close();
}
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce' }); const p = await ctx.newPage();
p.on('pageerror', (e) => errs.push('RM PE ' + e.message));
await p.goto(server.url + '#lang=en'); await ready(p);
await p.evaluate(() => document.getElementById('btn-inspect').click()); await p.waitForTimeout(1500);
const r = await p.evaluate(() => {
  const bad = [];
  document.querySelectorAll('button, a, input, [role=button], [role=tab]').forEach((e) => {
    const cs = getComputedStyle(e); if (cs.display === 'none' || cs.visibility === 'hidden' || e.closest('[hidden]')) return;
    const name = (e.getAttribute('aria-label') || e.textContent || e.title || (e.labels && e.labels[0]?.textContent) || '').trim();
    const rc = e.getBoundingClientRect();
    if (!name) bad.push('NONAME ' + (e.id || e.className));
    if (rc.width && (rc.width < 40 || rc.height < 40)) bad.push(`SMALL ${e.id || e.className} ${Math.round(rc.width)}x${Math.round(rc.height)}`);
    if (e.tagName !== 'INPUT' && cs.touchAction !== 'manipulation' && cs.touchAction !== 'none') bad.push('TOUCH ' + (e.id || e.className) + ' ' + cs.touchAction);
  });
  return { bad: bad.slice(0, 30), autoRotate: window.__showcase.autoRotate };
});
console.log(JSON.stringify(r, null, 1));
console.log('ERRORS', errs);
await b.close(); server.stop();
