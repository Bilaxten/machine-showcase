// Load and switch profile of the built site (run `npm run build` first). Chromium with the GPU flags, CDP network/CPU throttling,
// a local brotli/ETag server (scripts/speed-server.mjs) that sends the live host's headers (CACHE=vercel) or long-lived ones (CACHE=immutable).
//   node scripts/speed-profile.mjs [--profiles desktop,3g,phone] [--runs 3] [--cache vercel|immutable] [--idle ms] [--out file.json] [--no-switch]
// Per profile: cold load (empty cache) and warm load (same context, second visit) of the default product, then the product switch
// (click on the other product's chip -> its model drawn) turbofan -> pump-set -> turbofan, after `idle` ms on the first page.
// All times are ms from navigation start unless noted; medians over the runs.
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';
import { speedServer } from './speed-server.mjs';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const runs = Number(arg('runs', 3));
const cache = arg('cache', process.env.CACHE || 'vercel');
const only = arg('profiles', 'desktop,3g,phone').split(',');
const idleArg = arg('idle', '');
const outFile = arg('out', '');
const doSwitch = !process.argv.includes('--no-switch');
const GPU = [process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'];
const PROFILES = {
  desktop: { ctx: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, locale: 'en-US' }, net: null, cpu: 1, idle: 4000 },
  '3g': { ctx: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, locale: 'en-US' }, net: { offline: false, latency: 562, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 }, cpu: 1, idle: 14000 },
  // "medium connection": 10 Mbit/s down, 5 up, 40 ms RTT (the README's measured profile); desktop CPU, and the same link with the phone's 4x CPU and screen
  medium: { ctx: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, locale: 'en-US' }, net: { offline: false, latency: 40, downloadThroughput: (10 * 1024 * 1024) / 8, uploadThroughput: (5 * 1024 * 1024) / 8 }, cpu: 1, idle: 4000 },
  'medium-phone': { ctx: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, locale: 'en-US' }, net: { offline: false, latency: 40, downloadThroughput: (10 * 1024 * 1024) / 8, uploadThroughput: (5 * 1024 * 1024) / 8 }, cpu: 4, idle: 6000 },
  phone: { ctx: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, locale: 'en-US' }, net: { offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 }, cpu: 4, idle: 10000 },
};
const median = (a) => { const b = a.filter((x) => Number.isFinite(x)).sort((x, y) => x - y); return b.length ? b[Math.floor(b.length / 2)] : NaN; };
const r0 = (x) => (Number.isFinite(x) ? Math.round(x) : null);

const INIT = () => {
  window.__lcp = []; window.__long = [];
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lcp.push([Math.round(e.startTime), e.element?.id || e.element?.tagName || '', (e.url || '').split('/').slice(-2).join('/')]); }).observe({ type: 'largest-contentful-paint', buffered: true }); } catch { /* none */ }
  window.__gaps = []; let last = 0;
  const tick = (t) => { if (last) window.__gaps.push([Math.round(t), Math.round(t - last)]); last = t; requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__long.push([Math.round(e.startTime), Math.round(e.duration)]); }).observe({ type: 'longtask', buffered: true }); } catch { /* none */ }
};

async function setup(browser, prof) {
  const ctx = await browser.newContext(prof.ctx);
  await ctx.addInitScript(INIT);
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Network.enable');
  if (prof.net) await cdp.send('Network.emulateNetworkConditions', prof.net);
  if (prof.cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: prof.cpu });
  return { ctx, page, cdp, errors };
}

const ready = (page, timeout = 120000) => page.waitForFunction(() => document.body?.dataset.state === 'ready' && window.__showcase?.triangles > 0, null, { timeout, polling: 'raf' });
// the lite proxy -> full model swap is done (or there never was a proxy); the timeline is read after it so the full-model marks exist
const settled = (page, timeout = 120000) => page.waitForFunction(() => document.documentElement.dataset.lod === 'full', null, { timeout, polling: 100 }).catch(() => undefined);

/** Timeline of the page that was just loaded (all in ms from navigation start). */
async function timeline(page, urlBase) {
  return page.evaluate((base) => {
    const m = {}; for (const e of performance.getEntriesByType('mark')) if (e.name.startsWith('sc:')) m[e.name.slice(3)] = Math.round(e.startTime);
    const prog = performance.getEntriesByName('sc:compile-end')[0]?.detail ?? null;
    const res = performance.getEntriesByType('resource').map((r) => ({ n: r.name.replace(base, ''), s: Math.round(r.startTime), e: Math.round(r.responseEnd), tx: r.transferSize, cached: r.transferSize === 0 && r.decodedBodySize > 0 }));
    const find = (re) => res.filter((r) => re.test(r.n));
    const js = find(/^assets\/index-.*\.js$/)[0], glb = find(/model\.glb(\?|$)/)[0], poster = find(/^poster\//)[0], json = find(/product\.json(\?|$)/)[0];
    const fcp = performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? null;
    const lcp = window.__lcp ?? [];
    return {
      fcp: fcp && Math.round(fcp), firstPaintOf: lcp[0] ?? null, posterEnd: poster?.e ?? null, jsEnd: js?.e ?? null, boot: m.boot ?? null, productJson: json?.e ?? null,
      glbStart: glb?.s ?? null, glbEnd: glb?.e ?? null, glbCached: glb?.cached ?? null, glbTransfer: glb?.tx ?? null,
      parseStart: m['parse-start'] ?? null, parseEnd: m['parse-end'] ?? null, envStart: m['env-start'] ?? null, envEnd: m['env-end'] ?? null,
      envChunk: m['env-chunk'] ?? null, envHdr: m['env-hdr'] ?? null, stage: m.stage ?? null, model: m.model ?? null, modelLite: m['model-lite'] ?? null, fullDecoded: m['full-decoded'] ?? null, fullCompiled: m['full-compiled'] ?? null, fullSwap: m['full-swap'] ?? null, swapGap: (() => { const a = m['full-compiled'], b = m['full-swap']; return a == null ? null : Math.max(0, ...(window.__gaps ?? []).filter((g) => g[0] >= a - 20 && g[0] <= b + 400).map((g) => g[1])); })(), liteEnd: find(/model-lite\.glb(\?|$)/)[0]?.e ?? null, rig: m.rig ?? null, installed: m.installed ?? null, compileStart: m['compile-start'] ?? null, compileEnd: m['compile-end'] ?? null, programs: prog, firstFrame: m['first-frame'] ?? null, ready: m.ready ?? null,
      longTasks: (window.__long ?? []).filter((x) => x[0] < 20000).reduce((a, x) => a + Math.max(0, x[1] - 50), 0), nReq: res.length,
      kb: Math.round(res.reduce((a, r) => a + (r.tx || 0), 0) / 1024),
    };
  }, urlBase);
}

async function loadOnce(page, url) {
  await page.goto('about:blank');
  await page.goto(url, { waitUntil: 'commit' });
  await ready(page);
  await settled(page);
  await page.waitForTimeout(500);
}

/** Click on the other product's chip. Returns { visible, live } in ms: when the new product first shows (its poster, in the veil or in the new page's loader; the live model when the product has no poster) and when its live model is drawn. */
async function switchTo(page, id) {
  const t0 = performance.now();
  await page.locator(`#intro .intro-chip[data-product="${id}"]`).first().click({ timeout: 20000 });
  let visible = null;
  for (;;) {
    try {
      const st = await page.evaluate(() => {
        const v = document.querySelector('.switch-veil');
        return { s: document.body?.dataset.state, vo: v ? parseFloat(getComputedStyle(v).opacity) : 0, poster: !!document.querySelector('#loader .poster img.in') && document.body?.dataset.state === 'loading', t: window.__showcase?.triangles ?? 0, q: location.search };
      });
      const now = performance.now() - t0;
      const isNew = st.q.includes(id) === (id !== 'turbofan');
      if (visible === null && (st.vo >= 0.95 || st.poster) && (st.vo >= 0.95 || isNew)) visible = now;
      if (st.s === 'ready' && st.t > 0 && isNew) return { visible: visible ?? now, live: now };
    } catch { /* navigating */ }
    if (performance.now() - t0 > 90000) throw new Error('switch timeout');
    await page.waitForTimeout(8);
  }
}

const server = await speedServer({ dir: process.env.DIST_DIR || 'dist', cache });
const browser = await chromium.launch({ channel: 'chromium', headless: true, args: GPU });
const result = { cache, runs, profiles: {} };
try {
  for (const name of only) {
    const prof = PROFILES[name];
    const idle = Number(idleArg || prof.idle);
    { // a throwaway visit starts the browser's GPU process, so the first measured run is not the one that pays for it
      const w = await setup(browser, { ...prof, net: null, cpu: 1 });
      try { await loadOnce(w.page, server.url); } finally { await w.ctx.close(); }
    }
    const cold = [], warm = [], sw1 = [], sw2 = [], sw1idle = [], errs = [];
    const med = (rows, k) => r0(median(rows.map((r) => r[k])));
    const sum = (rows) => ({ visible: med(rows, 'visible'), live: med(rows, 'live'), runs: rows.map((r) => [r0(r.visible), r0(r.live)]) });
    for (let i = 0; i < runs; i++) {
      server.hits.clear();
      const s = await setup(browser, prof);
      try {
        await loadOnce(s.page, server.url);
        cold.push(await timeline(s.page, server.url));
        await loadOnce(s.page, server.url);
        warm.push(await timeline(s.page, server.url));
        errs.push(...s.errors);
      } finally { await s.ctx.close(); }
      if (doSwitch) try {
        // a fresh visitor: load, idle (the background fetch of the other product may run), click, then back
        const t = await setup(browser, prof);
        try {
          await loadOnce(t.page, server.url);
          await t.page.waitForTimeout(idle);
          sw1idle.push(await switchTo(t.page, 'pump-set'));
          await t.page.waitForTimeout(idle);
          sw2.push(await switchTo(t.page, 'turbofan'));
          errs.push(...t.errors);
        } finally { await t.ctx.close(); }
        // the first switch with no idle time at all (worst case)
        const u = await setup(browser, prof);
        try {
          await loadOnce(u.page, server.url);
          sw1.push(await switchTo(u.page, 'pump-set'));
        } finally { await u.ctx.close(); }
      } catch (e) { errs.push(`switch run failed: ${e.message.split('\n')[0]}`); }
    }
    const agg = (rows) => Object.fromEntries(Object.keys(rows[0]).map((k) => [k, typeof rows[0][k] === 'number' || rows[0][k] === null ? r0(median(rows.map((r) => r[k]))) : rows[0][k]]));
    result.profiles[name] = { idle, cold: agg(cold), warm: agg(warm), coldRuns: cold, warmRuns: warm, switch: doSwitch && sw1.length && sw2.length && sw1idle.length ? { noIdle: sum(sw1), afterIdle: sum(sw1idle), back: sum(sw2) } : null, errors: [...new Set(errs)].slice(0, 5) };
    console.log(name, JSON.stringify({ cold: result.profiles[name].cold, warm: result.profiles[name].warm, switch: result.profiles[name].switch, errors: result.profiles[name].errors }));
  }
} finally { await browser.close(); server.stop(); }
if (outFile) writeFileSync(outFile, JSON.stringify(result, null, 1));
