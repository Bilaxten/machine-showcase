// Lighthouse mobile run against the built site; prints LCP, TTI and total transfer.
import { chromium } from 'playwright';
import { launch } from 'chrome-launcher';
import lighthouse from 'lighthouse';
import { serveDist } from './serve.mjs';

const server = await serveDist();
let chrome;
try {
  chrome = await launch({
    chromePath: chromium.executablePath(),
    chromeFlags: ['--headless=new', (process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=metal'), '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'],
  });
  const result = await lighthouse(server.url, { port: chrome.port, output: 'json', onlyCategories: ['performance'], formFactor: 'mobile' });
  const a = result.lhr.audits;
  const sec = (id) => (a[id].numericValue / 1000).toFixed(2);
  console.log(`Lighthouse mobile (simulated Slow 4G): performance ${Math.round(result.lhr.categories.performance.score * 100)}`);
  console.log(`  LCP  ${sec('largest-contentful-paint')} s`);
  console.log(`  TTI  ${sec('interactive')} s`);
  console.log(`  FCP  ${sec('first-contentful-paint')} s`);
  console.log(`  total transfer ${(a['total-byte-weight'].numericValue / 1024).toFixed(0)} kB`);
} finally {
  await chrome?.kill();
  server.stop();
}
