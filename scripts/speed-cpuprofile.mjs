// CPU profile of one cold load (V8 sampling profiler over CDP) under a throttle profile: prints the functions with the most self time and
// the most inclusive time, and the time per source file. Run `npm run build` first.
//   node scripts/speed-cpuprofile.mjs [desktop|phone] [--cpu 4]
import { chromium, devices } from 'playwright';
import { speedServer } from './speed-server.mjs';

const prof = process.argv[2] || 'phone';
const cpu = Number(process.argv[process.argv.indexOf('--cpu') + 1]) || (prof === 'phone' ? 4 : 1);
const server = await speedServer({ dir: process.env.DIST_DIR || 'dist' });
const browser = await chromium.launch({ channel: 'chromium', headless: true, args: [process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
try {
  const w = await browser.newContext(prof === 'phone' ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 } });
  const wp = await w.newPage(); await wp.goto(server.url); await wp.waitForFunction(() => document.body.dataset.state === 'ready'); await w.close();
  const ctx = await browser.newContext(prof === 'phone' ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
  await cdp.send('Network.enable');
  if (prof === 'phone') await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 });
  await cdp.send('Profiler.start');
  await page.goto(server.url, { waitUntil: 'commit' });
  await page.waitForFunction(() => document.body.dataset.state === 'ready' && window.__showcase?.triangles > 0, null, { timeout: 120000 });
  await page.waitForTimeout(500);
  const { profile } = await cdp.send('Profiler.stop');
  const byId = new Map(profile.nodes.map((n) => [n.id, n]));
  const self = new Map();
  profile.samples.forEach((id, i) => self.set(id, (self.get(id) ?? 0) + (profile.timeDeltas[i] || 0)));
  const parent = new Map(); for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
  const key = (n) => `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.replace(server.url, '').split('/').pop()}:${n.callFrame.lineNumber}`;
  const selfBy = new Map(), inclBy = new Map(), fileBy = new Map();
  for (const [id, us] of self) {
    const n = byId.get(id); const k = key(n);
    selfBy.set(k, (selfBy.get(k) ?? 0) + us);
    const f = n.callFrame.url.replace(server.url, '').split('/').pop() || n.callFrame.functionName;
    fileBy.set(f, (fileBy.get(f) ?? 0) + us);
    const seen = new Set();
    for (let c = id; c; c = parent.get(c)) { const kk = key(byId.get(c)); if (!seen.has(kk)) { seen.add(kk); inclBy.set(kk, (inclBy.get(kk) ?? 0) + us); } }
  }
  const top = (m, n) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${(v / 1000).toFixed(0).padStart(6)} ms  ${k}`).join('\n');
  console.log(`--- ${prof} cpu x${cpu}: self time (ms, wall under throttle)\n${top(selfBy, 22)}\n--- inclusive\n${top(inclBy, 40)}\n--- by file\n${top(fileBy, 12)}`);
} finally { await browser.close(); server.stop(); }
