// Polish pass screenshot set. node scripts/polish2-shots.mjs <outDir> [only-viewport]   (serves dist: run `npm run build` first)
import { chromium } from 'playwright';
import { mkdirSync, readdirSync } from 'node:fs';
import sharp from 'sharp';
import { serveDist } from './serve.mjs';

const out = process.argv[2]; const only = process.argv[3] && process.argv[3] !== 'all' ? process.argv[3] : undefined; const nameRe = process.argv[4] ? new RegExp(process.argv[4]) : null; mkdirSync(out, { recursive: true });
const GPU = [(process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=metal'), '--enable-gpu', '--ignore-gpu-blocklist'];
const PHONE_UA = 'Mozilla/5.0 (Linux; Android 13; SM-A325F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36';
const VP = {
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
  ipad: { viewport: { width: 820, height: 1180 }, deviceScaleFactor: 2, hasTouch: true },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, userAgent: PHONE_UA },
};
const server = await serveDist();
const browser = await chromium.launch({ args: GPU });
const ready = (p) => p.waitForFunction(() => document.body.dataset.state === 'ready' && window.__showcase?.triangles > 0, null, { timeout: 40000 });
const settle = async (p, ms = 2200) => { await p.waitForFunction(() => !window.__showcase.busy).catch(() => {}); await p.waitForTimeout(ms); };
const errors = [];
const shots = [
  ['01-intro-en', '#lang=en', null],
  ['01-intro-tr', '#lang=tr', null],
  ['02-free', '#lang=en', async (p) => { await p.evaluate(() => document.getElementById('btn-inspect').click()); await p.waitForFunction(() => document.body.dataset.mode === 'free'); }],
  ['03-exploded', '#lang=en&explode=100', null],
  ['04-xray-airflow', '#lang=en&view=xray&airflow=1', null],
  ['05-card-en', '#lang=en&hotspot=compressor', null],
  ['05-card-tr', '#lang=tr&hotspot=compressor', null],
  ['06-part-card', '#lang=en', async (p) => { await p.evaluate(() => document.getElementById('btn-inspect').click()); await settle(p, 800); await p.evaluate(() => { const s = window.__showcase; s.focusPart(s.posedParts[0]); }); }],
  ['07-hotspot-exhaust', '#lang=en&hotspot=exhaust', null],
  ['08-tour-mid', '#lang=en&tour=3', null],
  ['09-env-studio', '#lang=en&env=studio', null],
  ['09-env-hangar', '#lang=en&env=hangar', null],
  ['09-env-wing', '#lang=en&env=wing', null],
  ['10-embed', '?embed=1#lang=en', null],
  ['11-about', '#lang=en', async (p) => { await p.evaluate(() => document.getElementById('btn-inspect').click()); await settle(p, 600); await p.evaluate(() => document.getElementById('btn-about').click()); }],
  ['12-engine-panel', '#lang=en', async (p) => { await p.evaluate(() => document.getElementById('btn-inspect').click()); await settle(p, 600); await p.evaluate(() => document.getElementById('btn-engine').click()); }],
  ['13-parts-panel', '#lang=en', async (p) => { await p.evaluate(() => document.getElementById('btn-inspect').click()); await settle(p, 600); await p.evaluate(() => { const t = document.getElementById('tab-parts'); if (t && getComputedStyle(t).display !== 'none') t.click(); }); }],
];
try {
  for (const [vp, o] of Object.entries(VP)) {
    if (only && only !== vp) continue;
    for (const [name, q, act] of shots) {
      if (nameRe && !nameRe.test(name)) continue;
      const ctx = await browser.newContext(o); const page = await ctx.newPage();
      page.on('console', (m) => { if (m.type() === 'error') errors.push(`${vp}/${name}: ${m.text()}`); });
      page.on('pageerror', (e) => errors.push(`${vp}/${name}: pageerror ${e.message}`));
      try {
        await page.goto(name === '10-embed' ? server.url + q : server.url + q);
        await ready(page); if (act) await act(page);
        await settle(page, name.startsWith('01') ? 1800 : 2400);
        await page.screenshot({ path: `${out}/${vp}-${name}.png` });
      } catch (e) { console.log('FAIL', vp, name, e.message.split('\n')[0]); }
      await ctx.close();
    }
    // contact sheet
    const files = readdirSync(out).filter((f) => f.startsWith(vp + '-') && f.endsWith('.png') && !f.includes('contact')).sort();
    const cols = vp === 'desktop' ? 4 : 6; const tw = vp === 'desktop' ? 480 : 240;
    const meta = await sharp(`${out}/${files[0]}`).metadata(); const th = Math.round(tw * meta.height / meta.width);
    const rows = Math.ceil(files.length / cols);
    const comp = await Promise.all(files.map(async (f, i) => ({ input: await sharp(`${out}/${f}`).resize(tw, th).toBuffer(), left: (i % cols) * (tw + 6), top: Math.floor(i / cols) * (th + 6) })));
    await sharp({ create: { width: cols * (tw + 6), height: rows * (th + 6), channels: 3, background: '#000' } }).composite(comp).png().toFile(`${out}/contact-${vp}.png`);
  }
} finally { await browser.close(); server.stop(); }
console.log('console errors:', errors.length); errors.slice(0, 20).forEach((e) => console.log(' ', e));
