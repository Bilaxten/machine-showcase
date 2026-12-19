// Full-page shots of the sales page at 1440, 820 and 390 (EN, plus TR at desktop), a contact sheet and the page weight: node scripts/landing-review.mjs <outDir>
import { chromium } from 'playwright';
import sharp from 'sharp';
import { mkdirSync, readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { serveDist } from './serve.mjs';

const out = process.argv[2].replace(/\/?$/, '/');
mkdirSync(out, { recursive: true });
const VIEWS = [{ n: 'desktop-1440', w: 1440, h: 900, dpr: 1 }, { n: 'ipad-820', w: 820, h: 1180, dpr: 1, touch: true }, { n: 'phone-390', w: 390, h: 844, dpr: 2, touch: true, mobile: true }];
const server = await serveDist();
const browser = await chromium.launch({ channel: 'chromium', headless: true, args: [(process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=metal'), '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
const files = [];
try {
  for (const [lang, views] of [['en', VIEWS], ['tr', [VIEWS[0], VIEWS[2]]]]) {
    for (const v of views) {
      const ctx = await browser.newContext({ viewport: { width: v.w, height: v.h }, deviceScaleFactor: v.dpr, hasTouch: !!v.touch, isMobile: !!v.mobile, locale: lang === 'tr' ? 'tr-TR' : 'en-US' });
      const page = await ctx.newPage();
      const sizes = new Map();
      page.on('response', async (r) => { try { const b = await r.body(); sizes.set(new URL(r.url()).pathname, { raw: b.length, ct: r.headers()['content-type'] ?? '' }); } catch {} });
      await page.goto(`${server.url}overview/`); await page.waitForLoadState('networkidle');
      const first = new Map(sizes);
      await page.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 400) { window.scrollTo({ top: y, behavior: 'instant' }); await new Promise((r) => setTimeout(r, 80)); } window.scrollTo({ top: 0, behavior: 'instant' }); });
      await page.waitForLoadState('networkidle'); await page.waitForTimeout(400);
      const name = `landing-${v.n}-${lang}.png`;
      await page.screenshot({ path: out + name, fullPage: true });
      files.push(name);
      const sum = (m) => [...m].reduce((s, [, f]) => s + f.raw, 0);
      console.log(`${name}: first view ${(sum(first) / 1024).toFixed(0)} kB raw (${first.size} files), whole page ${(sum(sizes) / 1024).toFixed(0)} kB raw (${sizes.size} files); three/viewer chunks: ${[...sizes.keys()].filter((p) => /\/assets\/(index|GLTF)|model\.glb/.test(p)).length}`);
      await ctx.close();
    }
  }
  // contact sheet: the three EN shots side by side, scaled to one height
  const H = 1800;
  const parts = await Promise.all(files.filter((f) => f.endsWith('-en.png')).map(async (f) => { const b = await sharp(out + f).resize({ height: H, fit: 'inside' }).png().toBuffer(); return { b, m: await sharp(b).metadata() }; }));
  let x = 0; const comp = parts.map((p) => { const c = { input: p.b, left: x, top: 0 }; x += p.m.width + 24; return c; });
  await sharp({ create: { width: x - 24, height: H, channels: 3, background: '#0e0f10' } }).composite(comp).png().toFile(out + 'landing-sheet.png');
} finally { await browser.close(); server.stop(); }
