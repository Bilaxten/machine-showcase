// Lighthouse mobile run against the built site; prints performance, LCP, TTI, FCP and total transfer.
//   node scripts/lighthouse.mjs                 one run of ./dist (what `./t full` does)
//   LH_RUNS=3 node scripts/lighthouse.mjs       three runs, per-run lines and the medians
//   LH_DIST=<dir> node scripts/lighthouse.mjs   measure another build (for example the published version in a temporary worktree)
//   LH_SOFTWARE=1 node scripts/lighthouse.mjs  the same without a GPU (software rasteriser), the way PageSpeed Insights runs
//   LH_JSON=<prefix> node scripts/lighthouse.mjs  also write each run's full report to <prefix>-<n>.json (read them with scripts/lighthouse-detail.mjs)
import { chromium } from 'playwright';
import { launch } from 'chrome-launcher';
import lighthouse from 'lighthouse';
import { resolve } from 'node:path';
import { serveDist } from './serve.mjs';

if (process.env.LH_DIST) process.env.DIST_DIR = resolve(process.env.LH_DIST);
const RUNS = Math.max(1, Number(process.env.LH_RUNS ?? 1));
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };

const server = await serveDist();
let chrome;
try {
  chrome = await launch({
    chromePath: chromium.executablePath(),
    // LH_SOFTWARE=1: no GPU, three.js on the software rasteriser, as on PageSpeed Insights' servers (gpu-ok: that is the point of the variant)
    chromeFlags: process.env.LH_SOFTWARE === '1' ? ['--headless=new', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--mute-audio'] : ['--headless=new', (process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=metal'), '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'],
  });
  const rows = [];
  let last;
  for (let i = 0; i < RUNS; i++) {
    const result = await lighthouse(server.url, { port: chrome.port, output: 'json', onlyCategories: ['performance'], formFactor: 'mobile' });
    last = result.lhr;
    if (process.env.LH_JSON) (await import('node:fs')).writeFileSync(`${process.env.LH_JSON}-${i + 1}.json`, JSON.stringify(last));
    const a = last.audits;
    const row = { perf: Math.round(last.categories.performance.score * 100), lcp: a['largest-contentful-paint'].numericValue / 1000, tti: a.interactive.numericValue / 1000, fcp: a['first-contentful-paint'].numericValue / 1000, tbt: a['total-blocking-time'].numericValue, kb: a['total-byte-weight'].numericValue / 1024, req: a['network-requests'].details.items.length };
    rows.push(row);
    if (RUNS > 1) console.log(`  run ${i + 1}: performance ${row.perf}, LCP ${row.lcp.toFixed(2)} s, TTI ${row.tti.toFixed(2)} s, FCP ${row.fcp.toFixed(2)} s, TBT ${row.tbt.toFixed(0)} ms, ${row.kb.toFixed(0)} kB, ${row.req} requests`);
  }
  const m = (k) => median(rows.map((r) => r[k]));
  console.log(`Lighthouse mobile (simulated Slow 4G)${RUNS > 1 ? `, median of ${RUNS}` : ''}: performance ${Math.round(m('perf'))}`);
  console.log(`  LCP  ${m('lcp').toFixed(2)} s`);
  console.log(`  TTI  ${m('tti').toFixed(2)} s`);
  console.log(`  FCP  ${m('fcp').toFixed(2)} s`);
  console.log(`  TBT  ${m('tbt').toFixed(0)} ms`);
  console.log(`  total transfer ${m('kb').toFixed(0)} kB in ${m('req')} requests`);
} finally {
  await chrome?.kill();
  server.stop();
}
