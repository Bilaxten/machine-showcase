// Smoke test of the product switch speed on the built site (`npm run build` first; `./t fast` does both):
//  - after the first product is interactive and idle, the other product's data, model and poster are fetched in the background
//    (window.__showcase.prefetched, one network request for its model while idle);
//  - SOFT switch: the other product's viewer is already booted in a hidden peer iframe; the click shows it in place (<= 500 ms to a live
//    model, no navigation), the language carries over, the way back works the same, the address bar follows;
//  - RELOAD fallback (a low-memory device builds no peer): the poster fades in at once (<= 500 ms) and the new page takes its model
//    from the cache (no network request) and draws it (<= 2.5 s here, generous for a loaded machine);
//  - no console errors anywhere; Data Saver and an embed fetch nothing in the background; old ?product= URLs still open the product.
import './deadline.mjs';
import { chromium } from 'playwright';
import { serveDist } from './serve.mjs';

const checks = [];
const check = (name, ok, detail = '') => { checks.push({ name, ok }); console.log(`${ok ? 'ok  ' : 'FAIL'} switch: ${name}${detail ? ` (${detail})` : ''}`); };
const server = await serveDist();
const browser = await chromium.launch({ channel: 'chromium', headless: true, args: [process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
const isReady = () => document.body.dataset.state === 'ready' && window.__showcase?.triangles > 0;
// timing is taken inside the pages (a poll from outside cannot see a page that is navigating)
const TIMING = () => {
  addEventListener('click', () => { try { sessionStorage.setItem('t.clk', String(Date.now())); } catch { /* none */ } }, true);
  const seen = () => {
    if (document.querySelector('.switch-veil') && !sessionStorage.getItem('t.veil')) sessionStorage.setItem('t.veil', String(Date.now()));
    if (!window.__posterAt && document.querySelector('#loader .poster img.in')) window.__posterAt = Date.now();
    const f = document.querySelector('iframe[name="sc-peer"]');
    if (f && f.style.opacity === '1' && !window.__fadeAt) window.__fadeAt = Date.now();
    if (f && f.style.opacity === '0' && window.__fadeAt && !window.__fadeBackAt) window.__fadeBackAt = Date.now();
  };
  new MutationObserver(seen).observe(document, { subtree: true, attributes: true, childList: true });
};
const lowMem = () => Object.defineProperty(navigator, 'deviceMemory', { value: 2 });

try {
  // ======================= SOFT switch =========================================================================================================
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US' });
    await ctx.addInitScript(TIMING);
    const page = await ctx.newPage();
    const errors = [], glbReqs = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('request', (r) => { if (/\/model\.glb/.test(r.url())) glbReqs.push(r.url().replace(server.url, '')); });
    await page.goto(`${server.url}#lang=en`);
    await page.waitForFunction(isReady, null, { timeout: 40000 });
    check('turbofan opens (default product)', (await page.evaluate(() => window.__showcase.productId)) === 'turbofan');
    // the first screen has the link to itself: nothing of the other product moves before the visitor acts
    await page.waitForTimeout(3000);
    check('before any input the other product is not fetched (no request, nothing prefetched)', glbReqs.filter((u) => /pump-set/.test(u)).length === 0 && (await page.evaluate(() => window.__showcase.prefetched.length)) === 0, JSON.stringify(glbReqs));
    const t0 = Date.now();
    await page.keyboard.press('Shift'); // the first deliberate input starts the background fetch
    await page.waitForFunction(() => window.__showcase.prefetched.includes('pump-set'), null, { timeout: 20000 }).catch(() => {});
    check('after the first input and an idle moment the other product is prefetched (data, model, poster)', (await page.evaluate(() => window.__showcase.prefetched)).includes('pump-set'), `${Date.now() - t0} ms after the input`);
    check('its model was requested in the background', glbReqs.filter((u) => /pump-set/.test(u)).length >= 1, JSON.stringify(glbReqs.filter((u) => /pump-set/.test(u))));
    await page.waitForFunction(() => document.querySelector('iframe[name="sc-peer"]')?.contentWindow?.__scPeerApp?.ready(), null, { timeout: 30000 }).catch(() => {});
    const peerReady = await page.evaluate(() => !!document.querySelector('iframe[name="sc-peer"]')?.contentWindow?.__scPeerApp?.ready());
    check('the other product is booted in a hidden peer (live model, paused)', peerReady, `ready ${Date.now() - t0} ms after the first input`);
    console.log(`     desktop: copy ready ${Date.now() - t0} ms after the first input`);
    const peerPaused = await page.evaluate(() => document.querySelector('iframe[name="sc-peer"]')?.contentDocument?.documentElement.dataset.peerIdle === '1');
    check('the hidden peer draws no frames', peerPaused);

    await page.evaluate(() => { sessionStorage.removeItem('t.clk'); });
    await page.locator('#btn-inspect').click(); // into the viewer first: the soft switch carries the state across
    await page.waitForTimeout(400);
    await page.evaluate(() => { sessionStorage.removeItem('t.clk'); window.__navMark = 'same-document'; });
    await page.locator('#top .brand-chips .intro-chip[data-product="pump-set"]').click(); // the chips under the title (one tap)
    await page.waitForFunction(() => window.__fadeAt, null, { timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(400); // the address is written 150 ms after the switch
    const a = await page.evaluate(() => ({ lat: window.__fadeAt + 180 - Number(sessionStorage.getItem('t.clk')), same: window.__navMark === 'same-document', url: location.search + location.hash }));
    check('soft switch to the pump set: live model in <= 500 ms', a.lat > 0 && a.lat <= 500, `${a.lat} ms`);
    check('no navigation happened (same document), the address bar follows', a.same && a.url.includes('product=pump-set'), a.url);
    const fr = page.frameLocator('iframe[name="sc-peer"]');
    check('the pump set shows, in the viewer, in English', (await fr.locator('body').getAttribute('data-mode')) === 'free' && /pump/i.test((await fr.locator('#title').textContent()) ?? '') && (await page.evaluate(() => document.querySelector('iframe[name="sc-peer"]').contentWindow.__showcase.lang)) === 'en');
    check('the old copy is paused behind it', await page.evaluate(() => document.documentElement.dataset.peerIdle === '1'));
    check('the top page carries the pump set title and its page is inert, and the visible copy is not hidden from assistive technology', await page.evaluate(() => /pump/i.test(document.title) && document.querySelector('iframe[name="sc-peer"]').getAttribute('aria-hidden') === 'false' && document.getElementById('controls').hasAttribute('inert')), await page.title());
    check('the pump set is live (frames drawn, parts present)', await page.evaluate(() => { const s = document.querySelector('iframe[name="sc-peer"]').contentWindow.__showcase; return s.triangles > 0 && s.rig.parts.size === 15; }));
    await fr.locator('#explode').fill('60');
    await page.waitForTimeout(500);
    check('the pump set is interactive (explode slider moves the parts)', (await page.evaluate(() => document.querySelector('iframe[name="sc-peer"]').contentWindow.__showcase.explode)) > 0.4);
    // and back
    await page.evaluate(() => { sessionStorage.removeItem('t.clk'); window.__fadeBackAt = 0; });
    await fr.locator('#top .brand-chips .intro-chip[data-product="turbofan"]').click();
    await page.waitForFunction(() => window.__fadeBackAt, null, { timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(400);
    const b = await page.evaluate(() => ({ lat: window.__fadeBackAt + 180 - Number(sessionStorage.getItem('t.clk')), idle: document.documentElement.dataset.peerIdle, url: location.search }));
    check('soft switch back to the turbofan: live model in <= 500 ms', b.lat > 0 && b.lat <= 500, `${b.lat} ms`);
    check('the turbofan is running again, the address is the default one', b.idle === '0' && !b.url.includes('product='), JSON.stringify(b));
    check('back on the turbofan: its title is on top, the page is live again and the hidden copy is hidden again', await page.evaluate(() => /turbofan/i.test(document.title) && !document.getElementById('controls').hasAttribute('inert') && document.querySelector('iframe[name="sc-peer"]').getAttribute('aria-hidden') === 'true'), await page.evaluate(() => JSON.stringify({ title: document.title, inert: document.getElementById('controls').hasAttribute('inert'), aria: document.querySelector('iframe[name="sc-peer"]').getAttribute('aria-hidden') })));
    check('no console errors across the soft switches', errors.length === 0, errors.join(' | ').slice(0, 300));
    await ctx.close();
  }

  // ======================= SOFT switch with environments ======================================================================================
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US' });
    const page = await ctx.newPage();
    const errors = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(`${server.url}#lang=en&view=normal&env=hangar`);
    await page.waitForFunction(isReady, null, { timeout: 40000 });
    await page.waitForFunction(() => document.querySelector('iframe[name="sc-peer"]')?.contentWindow?.__scPeerApp?.ready({ lang: 'en', mode: 'free', view: 'normal', env: 'studio' }), null, { timeout: 40000 });
    await page.waitForFunction(() => window.__showcase.app.environment.roomReady && window.__showcase.app.environment.current === 'hangar', null, { timeout: 40000 });
    const peerState = () => page.evaluate(() => { const w = document.querySelector('iframe[name="sc-peer"]').contentWindow; const e = w.__showcase.app.environment; return { env: e.current, vis: +e.roomVisibility.toFixed(2), idle: w.document.documentElement.dataset.peerIdle, hash: location.hash }; });
    await page.locator('#top .brand-chips .intro-chip[data-product="pump-set"]').click();
    await page.waitForFunction(() => window.__fadeAt || document.querySelector('iframe[name="sc-peer"]')?.style.opacity === '1', null, { timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(500);
    const hp = await peerState();
    check('soft switch turbofan in the Hangar -> pump set: the pump has no hangar, it opens in its own default (Studio), shown, no stale hash', hp.env === 'studio' && hp.vis === 0 && hp.idle === '0' && !hp.hash.includes('env='), JSON.stringify(hp));
    await page.evaluate(() => document.querySelector('iframe[name="sc-peer"]').contentWindow.__showcase.app.environment.set('factory', { instant: true }));
    await page.waitForFunction(() => document.querySelector('iframe[name="sc-peer"]').contentWindow.__showcase.app.environment.roomVisibility > 0.99, null, { timeout: 15000 });
    // the address is written by a debounced timer (150 ms url + 170 ms mirror), so wait for the condition instead of a fixed delay
    const addrT0 = Date.now();
    const addrOk = await page.waitForFunction(() => location.hash.includes('env=factory') && location.search.includes('product=pump-set'), null, { timeout: 5000 }).then(() => true, () => false);
    check('the pump in the Factory writes env=factory to the address bar (the top page)', addrOk, `${await page.evaluate(() => location.search + location.hash)} after ${Date.now() - addrT0} ms`);
    const fr = page.frameLocator('iframe[name="sc-peer"]');
    await fr.locator('#top .brand-chips .intro-chip[data-product="turbofan"]').click();
    await page.waitForTimeout(900);
    const tb = await page.evaluate(() => { const e = window.__showcase.app.environment; return { env: e.current, vis: +e.roomVisibility.toFixed(2), idle: document.documentElement.dataset.peerIdle, url: location.search + location.hash }; });
    check('soft switch pump in the Factory -> turbofan: the turbofan lands in its default (Studio, the Hangar is left), shown, the address has no env', tb.env === 'studio' && tb.vis === 0 && tb.idle === '0' && !tb.url.includes('env=') && !tb.url.includes('product='), JSON.stringify(tb));
    // the other way: Studio -> Hangar stays in the turbofan; a switch after that carries nothing wrong
    check('no console errors across the soft switches with environments', errors.length === 0, errors.join(' | ').slice(0, 300));
    await ctx.close();
  }

  // ======================= no input at all: the page that sits untouched still gets its other product (after ~10 s) ==================================
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US' });
    const page = await ctx.newPage();
    await page.goto(`${server.url}#lang=en`);
    await page.waitForFunction(isReady, null, { timeout: 40000 });
    const t0 = Date.now();
    await page.waitForTimeout(8000);
    const early = await page.evaluate(() => window.__showcase.prefetched.length);
    await page.waitForFunction(() => window.__showcase.prefetched.includes('pump-set'), null, { timeout: 20000 }).catch(() => {});
    const got = await page.evaluate(() => window.__showcase.prefetched.includes('pump-set'));
    check('left untouched, the page fetches the other product after about 10 s (not before 8 s)', early === 0 && got, `${Date.now() - t0} ms after ready`);
    await ctx.close();
  }

  // ======================= phone profile: how soon after the first tap the copy is ready ======================================================================
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'en-US' });
    const page = await ctx.newPage();
    await page.goto(`${server.url}#lang=en`);
    await page.waitForFunction(isReady, null, { timeout: 40000 });
    await page.waitForTimeout(1000);
    const t0 = Date.now();
    await page.touchscreen.tap(195, 300);
    await page.waitForFunction(() => document.querySelector('iframe[name="sc-peer"]')?.contentWindow?.__scPeerApp?.ready(), null, { timeout: 40000 }).catch(() => {});
    const ms = Date.now() - t0;
    const ok = await page.evaluate(() => !!document.querySelector('iframe[name="sc-peer"]')?.contentWindow?.__scPeerApp?.ready());
    console.log(`     phone: copy ready ${ms} ms after the first tap`);
    check('phone: the hidden copy is ready within 20 s of the first tap', ok && ms < 20000, `${ms} ms`);
    await ctx.close();
  }

  // ======================= RELOAD fallback (no peer on a low-memory device) ====================================================================
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US' });
    await ctx.addInitScript(lowMem);
    await ctx.addInitScript(TIMING);
    const page = await ctx.newPage();
    const errors = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(String(e)));
    const sw = async (id, query) => {
      await page.waitForFunction((x) => window.__showcase.prefetched.includes(x), id, { timeout: 20000 }).catch(() => {});
      await page.evaluate(() => { sessionStorage.removeItem('t.veil'); sessionStorage.removeItem('t.clk'); });
      await page.locator(`#intro .intro-chip[data-product="${id}"]`).first().click();
      await page.waitForFunction((q) => document.body?.dataset.state === 'ready' && window.__showcase?.triangles > 0 && (q ? location.search.includes(q) : !location.search.includes('product=')), query, { timeout: 20000 }).catch(() => {});
      return page.evaluate(() => {
        const clk = Number(sessionStorage.getItem('t.clk')), veil = Number(sessionStorage.getItem('t.veil')) || 0;
        const ready = performance.timeOrigin + (performance.getEntriesByName('sc:ready')[0]?.startTime ?? NaN);
        const vis = Math.min(veil ? veil + 220 : Infinity, window.__posterAt || Infinity);
        return { visible: Number.isFinite(vis) ? vis - clk : -1, live: ready - clk };
      });
    };
    await page.goto(`${server.url}#lang=en`);
    await page.waitForFunction(isReady, null, { timeout: 40000 });
    check('reload fallback: no peer is built on a low-memory device', (await page.locator('iframe[name="sc-peer"]').count()) === 0);
    await page.waitForFunction(() => window.__showcase.prefetched.includes('pump-set'), null, { timeout: 20000 }).catch(() => {});
    const a = await sw('pump-set', 'product=pump-set');
    check('reload fallback to the pump set: poster visible <= 500 ms', a.visible >= 0 && a.visible <= 500, `${a.visible} ms`);
    check('reload fallback to the pump set: live model drawn <= 2.5 s', a.live > 0 && a.live <= 2500, `${Math.round(a.live)} ms`);
    const fromCache = await page.evaluate(() => { const r = performance.getEntriesByType('resource').find((x) => /model\.glb/.test(x.name)); return r ? { size: r.transferSize, body: r.decodedBodySize } : null; });
    check('the new page took the model from the cache (no network)', !!fromCache && fromCache.size === 0 && fromCache.body > 0, JSON.stringify(fromCache));
    check('the language stayed (EN)', (await page.evaluate(() => window.__showcase.lang)) === 'en');
    const b = await sw('turbofan', '');
    check('reload fallback back to the turbofan: poster visible <= 500 ms', b.visible >= 0 && b.visible <= 500, `${b.visible} ms`);
    check('no console errors across the reload switches', errors.length === 0, errors.join(' | ').slice(0, 300));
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
  }

  // ======================= Data Saver and the embed fetch nothing in the background ===========================================================
  for (const [name, url, init] of [
    ['Data Saver', `${server.url}#lang=en`, () => Object.defineProperty(navigator, 'connection', { value: { saveData: true, effectiveType: '4g' } })],
    ['an embed', `${server.url}?embed=1#lang=en`, () => {}],
  ]) {
    const c2 = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US' });
    await c2.addInitScript(init);
    const p2 = await c2.newPage();
    const reqs = [];
    p2.on('request', (r) => { if (/pump-set/.test(r.url())) reqs.push(r.url()); });
    await p2.goto(url);
    await p2.waitForFunction(isReady, null, { timeout: 40000 });
    await p2.waitForTimeout(4500);
    check(`${name}: no background fetch of the other product, no peer`, reqs.length === 0 && (await p2.locator('iframe[name="sc-peer"]').count()) === 0, reqs.join(' '));
    await c2.close();
  }
} finally { await browser.close(); server.stop(); }
const bad = checks.filter((c) => !c.ok);
console.log(`\nswitch smoke: ${checks.length - bad.length}/${checks.length} passed`);
process.exit(bad.length ? 1 : 0);
