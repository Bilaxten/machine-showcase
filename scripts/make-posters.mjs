// Renders the first-screen posters (public/poster/*.webp) from the real renderer: the engine at the intro framing, on the page's studio
// gradient, with every piece of page chrome hidden. One still per aspect: phone (390x844), portrait tablet (820x1180), desktop
// (1440x900) and the embed (900x600, the embed's own framing). Each is encoded as webp, tuned to stay in 30-60 kB.
// Run `npm run build` first, then `npm run posters` (the dev loader shows them as soon as the built site is served).
//   node scripts/make-posters.mjs [product-id]   default turbofan (files desktop.webp ...); another product writes <id>-desktop.webp ... (the build's speed manifest picks them up).
import './deadline.mjs';
import { chromium } from 'playwright';
import sharp from 'sharp';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { serveDist } from './serve.mjs';

const product = process.argv[2] || 'turbofan';
const prefix = product === 'turbofan' ? '' : `${product}-`;
const out = fileURLToPath(new URL('../public/poster/', import.meta.url));
mkdirSync(out, { recursive: true });
const SETS = [
  { name: 'desktop', w: 1440, h: 900, dpr: 1, width: 1280, q: 90 },
  { name: 'portrait', w: 820, h: 1180, dpr: 1, width: 720, q: 90 },
  { name: 'phone', w: 390, h: 844, dpr: 2, width: 560, q: 90 },
  { name: 'embed', w: 900, h: 600, dpr: 1, width: 900, q: 90, query: '?embed=1' },
];
const MIN = 30 * 1024, MAX = 60 * 1024;

const server = await serveDist();
let browser;
try {
  browser = await chromium.launch({ channel: 'chromium', headless: true, args: [(process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=metal'), '--enable-gpu', '--ignore-gpu-blocklist'] });
  for (const set of SETS) {
    const ctx = await browser.newContext({ viewport: { width: set.w, height: set.h }, deviceScaleFactor: set.dpr, hasTouch: set.w < 900 && set.name !== 'embed', isMobile: set.name === 'phone' });
    const page = await ctx.newPage();
    // no poster of its own while it is being made: the loader would cover the canvas
    await page.route('**/poster/*.webp', (r) => r.abort());
    const qs = [set.query?.replace('?', ''), product === 'turbofan' ? '' : `product=${product}`].filter(Boolean).join('&');
    await page.goto(`${server.url}${qs ? `?${qs}` : ''}#lang=en`);
    await page.waitForFunction(() => document.body.dataset.state === 'ready' && window.__showcase?.triangles > 0, null, { timeout: 30000 });
    await page.evaluate(() => {
      const { stage, rig } = window.__showcase;
      stage.autoRotate = false; rig.playing = false;
      void stage.resetView(true); // the home pose: where the intro starts (it then turns slowly)
    });
    await page.addStyleTag({ content: 'body > *:not(#stage), body > *:not(#stage) * { visibility: hidden !important; } #loader { display: none !important; }' });
    await page.waitForTimeout(900);
    const png = await page.screenshot({ type: 'png' });
    // the largest quality that keeps the file under the budget; a plain gradient background bands first, so aim at the upper end
    let buf, q = set.q;
    for (; q >= 30; q -= 3) {
      buf = await sharp(png).resize({ width: set.width }).webp({ quality: q, effort: 6, smartSubsample: true }).toBuffer();
      if (buf.length <= MAX) break;
    }
    writeFileSync(`${out}${prefix}${set.name}.webp`, buf);
    console.log(`${set.name.padEnd(9)} ${set.w}x${set.h} -> ${set.width} px wide, q${q}, ${(buf.length / 1024).toFixed(1)} kB${buf.length < MIN ? ' (under 30 kB: fine)' : ''}`);
    await ctx.close();
  }
} finally {
  await browser?.close();
  server.stop();
}
