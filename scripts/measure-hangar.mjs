// Hangar switch timing: click on HANGAR -> hangar fully visible, plus long tasks and fps while the page idles after the first frame.
//   node scripts/measure-hangar.mjs            (run `npm run build` first)
//   NET=none|4g|3g  PROFILE=desktop|phone  CPU=1|4  DWELL=ms (idle wait before the click when the build has no preload flag)
// Prints one JSON line per run. Chromium with the GPU flags, requestAnimationFrame paced to 60 Hz like the smoke test.
import { chromium } from 'playwright';
import { serveDist } from './serve.mjs';

const NETS = {
  none: null,
  '4g': { offline: false, latency: 170, downloadThroughput: (9 * 1024 * 1024) / 8, uploadThroughput: (9 * 1024 * 1024) / 8 },
  '3g': { offline: false, latency: 562, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 },
};
const PROFILES = {
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
};
const PACE_60 = () => {
  const raf = window.requestAnimationFrame.bind(window);
  const queue = new Map(); let id = 0, last = 0, pending = false;
  const pump = (t) => { if (t - last < 15.5) { raf(pump); return; } last = t; pending = false; const due = [...queue.values()]; queue.clear(); for (const cb of due) { try { cb(t); } catch (e) { setTimeout(() => { throw e; }); } } };
  window.requestAnimationFrame = (cb) => { queue.set(++id, cb); if (!pending) { pending = true; raf(pump); } return id; };
  window.cancelAnimationFrame = (k) => { queue.delete(k); };
  // long tasks and the click time
  window.__long = [];
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__long.push([Math.round(e.startTime), Math.round(e.duration)]); }).observe({ entryTypes: ['longtask'] }); } catch { /* none */ }
  addEventListener('click', () => { window.__click = performance.now(); }, true);
};

const server = await serveDist();
const browser = await chromium.launch({ channel: 'chromium', headless: true, args: [(process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=metal'), '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio', '--disable-frame-rate-limit'] });
const rows = [];
try {
  for (const profile of (process.env.PROFILE ?? 'desktop,phone').split(',')) {
    for (const net of (process.env.NET ?? 'none,4g,3g').split(',')) {
      const ctx = await browser.newContext({ locale: 'en-US', ...PROFILES[profile] });
      await ctx.addInitScript(PACE_60);
      const page = await ctx.newPage();
      const cdp = await ctx.newCDPSession(page);
      const cpu = Number(process.env.CPU ?? 1);
      if (cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
      await cdp.send('Network.enable');
      const n = NETS[net];
      if (n) await cdp.send('Network.emulateNetworkConditions', n);
      const reqs = [];
      page.on('request', (r) => reqs.push({ t: Date.now(), u: r.url() }));
      await page.goto(server.url);
      await page.waitForFunction(() => document.body.dataset.state === 'ready' && window.__showcase?.triangles > 0, null, { timeout: 180000 });
      const tReady = await page.evaluate(() => performance.now());
      if (profile === 'phone') await page.tap('#btn-inspect'); else await page.click('#btn-inspect');
      // idle the way a visitor looks at the model: fps sampled over the window, until the preload (if the build has one) is done
      const dwell = await page.evaluate(({ dwellMs }) => new Promise((res) => {
        const ts = []; const t0 = performance.now(); let hasFlag = false;
        const f = (n) => {
          ts.push(n);
          const e = window.__showcase.environment;
          hasFlag = 'hangarReady' in e;
          const done = hasFlag ? e.hangarReady : n - t0 > dwellMs;
          if (done || n - t0 > 120000) res({ ms: Math.round(n - t0), hasFlag, ready: hasFlag ? e.hangarReady : null, frames: ts }); else requestAnimationFrame(f);
        };
        requestAnimationFrame(f);
      }), { dwellMs: Number(process.env.DWELL ?? 4000) });
      const marks = await page.evaluate(() => { const o = {}; for (const m of performance.getEntriesByType('mark')) if (m.name.startsWith('hangar:')) (o[m.name] ??= []).push(Math.round(m.startTime)); return o; });
      // the preload window: from the first hangar fetch to the compiled mark (frames and long tasks inside it only)
      const w0 = marks['hangar:fetched']?.[0] ?? Infinity, w1 = marks['hangar:compiled']?.[0] ?? -Infinity;
      const inWin = dwell.frames.filter((t) => t >= w0 - 50 && t <= w1);
      const wdts = inWin.slice(1).map((v, i) => v - inWin[i]);
      const winFps = wdts.length ? Math.round((1000 * wdts.length) / wdts.reduce((a, b) => a + b, 0)) : null;
      const dts = dwell.frames.slice(1).map((v, i) => v - dwell.frames[i]);
      const fpsAll = Math.round((1000 * dts.length) / dts.reduce((a, b) => a + b, 0));
      const slowFrames = dts.filter((d) => d > 50).length;
      await page.waitForTimeout(500);
      const before = reqs.length;
      const p0 = await page.evaluate(() => window.__showcase.stage.renderer.info.programs.length);
      const target = process.env.TARGET ?? 'hangar';
      if (target === 'wing') await page.evaluate(() => { window.__click = performance.now(); window.__showcase.environment.set('wing'); });
      else if (profile === 'phone') await page.tap('#btn-env'); else await page.click('#env-seg [data-env="hangar"]');
      const sw = await page.evaluate((target) => new Promise((res) => {
        const e = window.__showcase.environment; const t0 = window.__click ?? performance.now(); let first = 0, last = t0, maxDt = 0;
        const f = (n) => {
          const v = target === 'wing' ? e.wingVisibility : e.hangarVisibility;
          if (!first && v > 0.05) first = n - t0;
          if (n - t0 < 1000) maxDt = Math.max(maxDt, n - last);
          last = n;
          if (v > 0.97 || n - t0 > 90000) res({ first: Math.round(first), full: Math.round(n - t0), v, maxDt: Math.round(maxDt), p1: window.__showcase.stage.renderer.info.programs.length }); else requestAnimationFrame(f);
        };
        requestAnimationFrame(f);
      }), target);
      // phone: the dock button steps studio -> hangar on the first press (the order is studio, hangar, wing)
      const after = reqs.slice(before).filter((r) => /hangar|env\//.test(r.u)).length;
      const long = await page.evaluate(() => window.__long);
      const click = await page.evaluate(() => window.__click);
      const preLong = long.filter(([s]) => s >= tReady && s < click);
      const postLong = long.filter(([s]) => s >= click);
      const winLong = long.filter(([st]) => st >= w0 - 50 && st <= w1);
      const row = {
        preloadWindowMs: w1 > w0 ? w1 - w0 : null, preloadFps: winFps, preloadFramesOver50: wdts.filter((d) => d > 50).length, preloadMaxFrameMs: Math.round(Math.max(0, ...wdts)),
        preloadSlowFrames: inWin.slice(1).map((t, i) => [Math.round(inWin[i]), Math.round(t - inWin[i])]).filter(([, d]) => d > 50), preloadLongList: winLong, preloadLongTasks: winLong.length, preloadLongMax: Math.max(0, ...winLong.map(([, d]) => d)), marks,
        profile, net, cpu, target: process.env.TARGET ?? 'hangar', programsBefore: p0, programsAfter: sw.p1, maxFrameMsAfterClick: sw.maxDt, switchFirstMs: sw.first, switchFullMs: sw.full, hangarRequestsAfterClick: after,
        preloadWaitMs: dwell.ms, hasPreloadFlag: dwell.hasFlag, idleFps: fpsAll, framesOver50: slowFrames,
        longTasksBeforeClick: preLong.length, longMaxBeforeClick: Math.max(0, ...preLong.map(([, d]) => d)),
        longTasksAfterClick: postLong.length, longMaxAfterClick: Math.max(0, ...postLong.map(([, d]) => d)),
        hangarFilesBeforeClick: reqs.slice(0, before).filter((r) => /hangar/i.test(r.u)).length,
      };
      rows.push(row);
      console.log(JSON.stringify(row));
      await ctx.close();
    }
  }
} finally { await browser.close(); server.stop(); }
