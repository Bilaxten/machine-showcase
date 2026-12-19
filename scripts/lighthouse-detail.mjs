// Reads Lighthouse reports written by `LH_JSON=<prefix> node scripts/lighthouse.mjs` and prints what drives the numbers:
// the LCP element and its phases, every request (start, end, size), the long tasks and the main-thread work.
//   node scripts/lighthouse-detail.mjs <report.json> [more.json ...]
import { readFileSync } from 'node:fs';

for (const file of process.argv.slice(2)) {
  const lhr = JSON.parse(readFileSync(file, 'utf8'));
  const a = lhr.audits;
  const sec = (id) => (a[id]?.numericValue / 1000).toFixed(2);
  console.log(`\n== ${file}: performance ${Math.round(lhr.categories.performance.score * 100)}, LCP ${sec('largest-contentful-paint')} s, TTI ${sec('interactive')} s, FCP ${sec('first-contentful-paint')} s, TBT ${a['total-blocking-time'].numericValue.toFixed(0)} ms`);
  const lcpEl = a['largest-contentful-paint-element'] ?? a['lcp-breakdown-insight'];
  const flat = JSON.stringify(lcpEl?.details ?? {}).slice(0, 900);
  console.log('LCP element audit:', flat);
  const origin = new URL(lhr.finalDisplayedUrl).origin + '/';
  const nr = a['network-requests'].details.items;
  console.log(`requests (${nr.length}): start ms, end ms, kB transferred, type, priority, url`);
  for (const r of [...nr].sort((x, y) => x.networkRequestTime - y.networkRequestTime)) console.log(`  ${r.networkRequestTime.toFixed(0).padStart(6)} ${r.networkEndTime.toFixed(0).padStart(6)} ${((r.transferSize ?? 0) / 1024).toFixed(0).padStart(5)} ${String(r.resourceType).padEnd(10)} ${String(r.priority).padEnd(8)} ${r.url.replace(origin, '/').slice(0, 80)}`);
  const lt = a['long-tasks']?.details?.items ?? [];
  console.log(`long tasks (${lt.length}): start ms, duration ms, url`);
  for (const t of lt) console.log(`  ${t.startTime.toFixed(0).padStart(6)} ${t.duration.toFixed(0).padStart(5)} ${String(t.url).replace(origin, '/').slice(0, 80)}`);
  console.log('main thread:', (a['mainthread-work-breakdown']?.details?.items ?? []).map((x) => `${x.groupLabel} ${x.duration.toFixed(0)} ms`).join(', '));
}
