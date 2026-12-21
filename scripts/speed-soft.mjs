// Soft product switch timing under the throttle profiles: load the default product, wait until the peer (the other product, booted and
// paused in a hidden iframe) is ready, click the other product's intro chip, and report click -> live model of the other product (ms),
// then the way back. Also how long the peer took to be ready after the first page was ready.
//   node scripts/speed-soft.mjs [desktop|phone|3g] [runs=2]
import { chromium } from 'playwright';
import { speedServer } from './speed-server.mjs';

const prof = process.argv[2] || 'desktop', runs = Number(process.argv[3]) || 2;
const P = {
  desktop: { ctx: { viewport: { width: 1440, height: 900 }, locale: 'en-US' }, net: null, cpu: 1 },
  '3g': { ctx: { viewport: { width: 1440, height: 900 }, locale: 'en-US' }, net: { offline: false, latency: 562, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 }, cpu: 1 },
  phone: { ctx: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, locale: 'en-US' }, net: { offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 }, cpu: 4 },
}[prof];
const server = await speedServer({ dir: process.env.DIST_DIR || 'dist', cache: process.env.CACHE || 'vercel' });
const browser = await chromium.launch({ channel: 'chromium', headless: true, args: [process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
const out = [];
try {
  for (let i = 0; i < runs; i++) {
    const ctx = await browser.newContext(P.ctx);
    await ctx.addInitScript(() => {
      addEventListener('click', () => { window.__clk = Date.now(); }, true);
      new MutationObserver(() => { const f = document.querySelector('iframe[name="sc-peer"]'); if (f && f.style.opacity === '1' && !window.__fadeAt) window.__fadeAt = Date.now(); if (f && f.style.opacity === '0' && window.__fadeAt && !window.__backAt) window.__backAt = Date.now(); }).observe(document, { subtree: true, attributes: true, childList: true });
    });
    const page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page);
    if (P.net) await cdp.send('Network.emulateNetworkConditions', P.net);
    if (P.cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: P.cpu });
    const t0 = Date.now();
    await page.goto(`${server.url}#lang=en`);
    await page.waitForFunction(() => document.body.dataset.state === 'ready' && window.__showcase?.triangles > 0, null, { timeout: 120000 });
    const readyAt = Date.now() - t0;
    await page.waitForFunction(() => document.querySelector('iframe[name="sc-peer"]')?.contentWindow?.__scPeerApp?.ready(), null, { timeout: 180000 });
    const peerAt = Date.now() - t0;
    await page.locator('#intro .intro-chip[data-product="pump-set"]').first().click();
    await page.waitForFunction(() => window.__fadeAt, null, { timeout: 10000 });
    const to = await page.evaluate(() => window.__fadeAt + 180 - window.__clk);
    await page.waitForTimeout(800);
    out.push({ readyAt, peerReadyAfter: peerAt - readyAt, toPump: to });
    await ctx.close();
  }
} catch (e) { console.log('error', e.message.split('\n')[0]); } finally { await browser.close(); server.stop(); }
console.log(prof, JSON.stringify(out));
