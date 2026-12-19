// Frame strip of the intro on the phone profile (Slow 4G, 4x CPU, 390x844 @3x), cold, one frame every 0.5 s: shows that the lite -> full swap is not visible.
//   node scripts/lite-strip.mjs [out.png] [seconds]      (build first; serves dist/ like the speed profile)
import { chromium } from 'playwright';
import sharp from 'sharp';
import { speedServer } from './speed-server.mjs';

const out = process.argv[2] || 'lite-strip.png', secs = Number(process.argv[3] || 9);
const server = await speedServer({ dir: process.env.DIST_DIR || 'dist', cache: 'vercel' });
const browser = await chromium.launch({ channel: 'chromium', headless: true, args: [(process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=metal'), '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
try {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true, locale: 'en-US' });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  const t0 = Date.now();
  await page.goto(`${server.url}#lang=en`, { waitUntil: 'commit' });
  const frames = [];
  for (let i = 0; i <= secs * 2; i++) {
    const wait = t0 + i * 500 - Date.now();
    if (wait > 0) await page.waitForTimeout(wait);
    const at = Date.now() - t0;
    const lod = await page.evaluate(() => document.documentElement.dataset.lod ?? '-').catch(() => '-');
    const png = await page.screenshot({ type: 'png' }).catch(() => null);
    if (png) frames.push({ at, lod, png });
  }
  const W = 195, H = 422, cols = 6, rows = Math.ceil(frames.length / cols), pad = 22;
  const tiles = await Promise.all(frames.map(async (f, i) => {
    const img = await sharp(f.png).resize(W, H).png().toBuffer();
    const label = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${pad}"><rect width="100%" height="100%" fill="#111"/><text x="6" y="15" font-family="monospace" font-size="12" fill="#ddd">${(f.at / 1000).toFixed(1)} s  ${f.lod}</text></svg>`);
    return [{ input: img, left: (i % cols) * W, top: Math.floor(i / cols) * (H + pad) + pad }, { input: label, left: (i % cols) * W, top: Math.floor(i / cols) * (H + pad) }];
  }));
  await sharp({ create: { width: cols * W, height: rows * (H + pad), channels: 3, background: '#111' } }).composite(tiles.flat()).png().toFile(out);
  console.log(`${frames.length} frames -> ${out}; lod per frame: ${frames.map((f) => f.lod).join(' ')}`);
} finally { await browser.close(); server.stop(); }
