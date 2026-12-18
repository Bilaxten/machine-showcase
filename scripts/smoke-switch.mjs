// Smoke test of the product switch speed on the built site (`npm run build` first; `./t fast` does both):
//  - after the first product is interactive and idle, the other product's data, model and poster are fetched in the background
//    (window.__showcase.prefetched, one network request for its model while idle);
//  - the switch (click on the other chip) shows the new product's poster at once (<= 500 ms), the new page takes its model from
//    the cache (no network request for it) and has the live model drawn (<= 2.5 s here, generous for a loaded CI machine);
//  - the way back works the same; no console errors anywhere;
//  - Data Saver and an embed fetch nothing in the background; the old ?product= URL still opens the product.
import { chromium } from 'playwright';
import { serveDist } from './serve.mjs';

const checks = [];
const check = (name, ok, detail = '') => { checks.push({ name, ok }); console.log(`${ok ? 'ok  ' : 'FAIL'} switch: ${name}${detail ? ` (${detail})` : ''}`); };
const server = await serveDist();
const browser = await chromium.launch({ channel: 'chromium', headless: true, args: [process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
const isReady = () => document.body.dataset.state === 'ready' && window.__showcase?.triangles > 0;
try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US' });
  const page = await ctx.newPage();
  const errors = [], glbReqs = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('request', (r) => { if (/\/model\.glb/.test(r.url())) glbReqs.push({ url: r.url().replace(server.url, ''), t: Date.now() }); });

  await page.goto(`${server.url}#lang=en`);
  await page.waitForFunction(isReady, null, { timeout: 40000 });
  check('turbofan opens (default product)', (await page.evaluate(() => window.__showcase.productId)) === 'turbofan');
  const idleStart = Date.now();
  await page.waitForFunction(() => window.__showcase.prefetched.includes('pump-set'), null, { timeout: 20000 }).catch(() => {});
  const pre = await page.evaluate(() => window.__showcase.prefetched);
  check('after idle the other product is prefetched (data, model, poster)', pre.includes('pump-set'), `${Date.now() - idleStart} ms after ready, prefetched ${JSON.stringify(pre)}`);
  const pumpFetches = glbReqs.filter((r) => /pump-set/.test(r.url));
  check('its model was requested exactly once, in the background', pumpFetches.length === 1, JSON.stringify(pumpFetches.map((r) => r.url)));

  // ---- turbofan -> pump-set -------------------------------------------------------------------------------------------------------
  // Timing is taken inside the pages (a Playwright poll cannot see a page that is navigating): the click time and the moment the
  // veil started are kept in sessionStorage; the new page notes when its poster first showed and when its live model was ready.
  await ctx.addInitScript(() => {
    addEventListener('click', () => { try { sessionStorage.setItem('t.clk', String(Date.now())); } catch { /* none */ } }, true);
    const seen = () => {
      if (document.querySelector('.switch-veil') && !sessionStorage.getItem('t.veil')) sessionStorage.setItem('t.veil', String(Date.now()));
      if (!window.__posterAt && document.querySelector('#loader .poster img.in')) window.__posterAt = Date.now();
    };
    new MutationObserver(seen).observe(document, { subtree: true, attributes: true, childList: true });
  });
  const sw = async (id, query) => {
    await page.reload(); // the init script above is only in the pages opened from now on
    await page.waitForFunction(isReady, null, { timeout: 40000 });
    await page.evaluate(() => { sessionStorage.removeItem('t.veil'); sessionStorage.removeItem('t.clk'); });
    await page.waitForFunction((x) => window.__showcase.prefetched.includes(x), id, { timeout: 20000 }).catch(() => {});
    await page.locator(`.intro-chip[data-product="${id}"]`).first().click();
    await page.waitForFunction((q) => document.body?.dataset.state === 'ready' && window.__showcase?.triangles > 0 && (q ? location.search.includes(q) : !location.search.includes('product=')), query, { timeout: 20000 }).catch(() => {});
    const t = await page.evaluate(() => {
      const clk = Number(sessionStorage.getItem('t.clk')), veil = Number(sessionStorage.getItem('t.veil')) || 0;
      const ready = performance.timeOrigin + (performance.getEntriesByName('sc:ready')[0]?.startTime ?? NaN);
      const poster = window.__posterAt ?? NaN;
      const vis = Math.min(veil ? veil + 220 : Infinity, poster || Infinity);
      return { visible: Number.isFinite(vis) ? vis - clk : -1, live: ready - clk };
    });
    return t;
  };
  const a = await sw('pump-set', 'product=pump-set');
  check('switch to the pump set: poster visible <= 500 ms', a.visible >= 0 && a.visible <= 500, `${a.visible} ms`);
  check('switch to the pump set: live model drawn <= 2.5 s', a.live > 0 && a.live <= 2500, `${a.live} ms`);
  check('the pump set is what is shown', (await page.evaluate(() => window.__showcase.productId)) === 'pump-set' && /pump/i.test(await page.evaluate(() => document.getElementById('title').textContent)));
  const fromCache = await page.evaluate(() => { const r = performance.getEntriesByType('resource').find((x) => /model\.glb/.test(x.name)); return r ? { size: r.transferSize, body: r.decodedBodySize } : null; });
  check('the new page took the model from the cache (no network)', !!fromCache && fromCache.size === 0 && fromCache.body > 0, JSON.stringify(fromCache));
  check('the language stayed (EN)', (await page.evaluate(() => window.__showcase.lang)) === 'en');

  // ---- and back ----------------------------------------------------------------------------------------------------------------------
  await page.waitForFunction(() => window.__showcase.prefetched.includes('turbofan'), null, { timeout: 20000 }).catch(() => {});
  const b = await sw('turbofan', '');
  check('switch back to the turbofan: poster visible <= 500 ms', b.visible >= 0 && b.visible <= 500, `${b.visible} ms`);
  check('switch back: live model drawn <= 2.5 s', b.live > 0 && b.live <= 2500, `${b.live} ms`);
  check('no console errors across the switches', errors.length === 0, errors.join(' | ').slice(0, 300));

  // ---- old URLs ------------------------------------------------------------------------------------------------------------------------
  await page.goto('about:blank');
  await page.goto(`${server.url}?product=pump-set#lang=tr`);
  await page.waitForFunction(isReady, null, { timeout: 40000 });
  check('an old ?product=pump-set#lang=tr link still opens the pump set in Turkish', (await page.evaluate(() => window.__showcase.productId)) === 'pump-set' && (await page.evaluate(() => window.__showcase.lang)) === 'tr');
  await page.goto('about:blank');
  await page.goto(`${server.url}?product=placeholder#lang=en`);
  await page.waitForFunction(isReady, null, { timeout: 40000 });
  check('the procedural product (no model file, no poster) still opens', (await page.evaluate(() => window.__showcase.productId)) === 'placeholder');
  check('no console errors on the old links', errors.length === 0, errors.join(' | ').slice(0, 300));
  await ctx.close();

  // ---- Data Saver and the embed fetch nothing in the background ------------------------------------------------------------------------
  for (const [name, url, init] of [
    ['Data Saver', `${server.url}#lang=en`, () => Object.defineProperty(navigator, 'connection', { value: { saveData: true, effectiveType: '4g' } })],
    ['an embed', `${server.url}?embed=1#lang=en`, () => {}],
  ]) {
    const c2 = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US' });
    await c2.addInitScript(init);
    const p2 = await c2.newPage();
    const reqs = [];
    p2.on('request', (r) => { if (/\/model\.glb|pump-set/.test(r.url())) reqs.push(r.url()); });
    await p2.goto(url);
    await p2.waitForFunction(isReady, null, { timeout: 40000 });
    await p2.waitForTimeout(4500);
    check(`${name}: no background fetch of the other product`, !reqs.some((u) => /pump-set/.test(u)), reqs.join(' '));
    await c2.close();
  }
} finally { await browser.close(); server.stop(); }
const bad = checks.filter((c) => !c.ok);
console.log(`\nswitch smoke: ${checks.length - bad.length}/${checks.length} passed`);
process.exit(bad.length ? 1 : 0);
