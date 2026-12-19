// Load profile on a phone with Slow 4G and a 4x slower CPU (DevTools throttling, real timings, not Lighthouse's simulation).
// node scripts/load-profile.mjs [runs=3] [--shot dir/prefix]   prints FCP, "ready" (model drawn, intro usable), requests, transfer.
import { chromium, devices } from 'playwright';
import { serveDist } from './serve.mjs';

const runs = Number(process.argv[2]) || 3;
const shotAt = process.argv.indexOf('--shot');
const shot = shotAt > 0 ? process.argv[shotAt + 1] : null;
const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
const server = await serveDist();
const browser = await chromium.launch({ args: [(process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=metal'), '--enable-gpu', '--ignore-gpu-blocklist'] }); // gpu-ok: same flags as every other browser script here
const out = [];
try {
  for (let i = 0; i < runs; i++) {
    const ctx = await browser.newContext({ ...devices['iPhone 13'] });
    try {
      const page = await ctx.newPage();
      const cdp = await ctx.newCDPSession(page);
      await cdp.send('Network.enable');
      await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
      await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 });
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
      let bytes = 0; const reqs = [];
      cdp.on('Network.loadingFinished', (e) => { bytes += e.encodedDataLength; });
      cdp.on('Network.responseReceived', (e) => reqs.push({ url: e.response.url.replace(server.url, ''), t: e.response.timing?.requestTime ? 0 : 0 }));
      const t0 = Date.now();
      await page.goto(server.url, { waitUntil: 'commit' });
      await page.waitForFunction(() => document.body?.dataset.state === 'ready', null, { timeout: 120000, polling: 50 });
      const ready = Date.now() - t0;
      const m = await page.evaluate(() => ({ fcp: performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? 0, lcp: 0, res: performance.getEntriesByType('resource').map((r) => [r.name.split('/').slice(-2).join('/'), Math.round(r.startTime), Math.round(r.responseEnd)]) }));
      out.push({ fcp: m.fcp, ready, kb: bytes / 1024, res: m.res });
      if (shot && i === 0) { await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 }); await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }); await page.waitForTimeout(1500); await page.screenshot({ path: `${shot}.png` }); }
    } finally { await ctx.close(); }
  }
  for (const r of out) console.log(`FCP ${(r.fcp / 1000).toFixed(2)} s   ready ${(r.ready / 1000).toFixed(2)} s   ${r.kb.toFixed(0)} kB`);
  console.log(`median: FCP ${(median(out.map((r) => r.fcp)) / 1000).toFixed(2)} s   ready ${(median(out.map((r) => r.ready)) / 1000).toFixed(2)} s   ${median(out.map((r) => r.kb)).toFixed(0)} kB`);
  if (process.env.RES) for (const [n, s, e] of out[0].res) console.log(`  ${n.padEnd(48)} ${String(s).padStart(6)} -> ${String(e).padStart(6)} ms`);
} finally { await browser.close(); server.stop(); }
