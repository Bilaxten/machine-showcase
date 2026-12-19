// Studio vs Factory shots of the pump set: node scripts/shoot-factory.mjs <outDir> [sheetName] [only]
//   3 viewports (desktop 1440x900, iPad 820x1180, phone 390x844) x intro, inspect, a selected part, plus the exploded view; one sheet.
//   FACTORY_ONLY=1 shoots the factory column only (the studio shots of an earlier run are reused for the sheet).
import { chromium } from 'playwright';
import sharp from 'sharp';
import { mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { serveDist } from './serve.mjs';

const [out, sheetName = 'sheet.png', onlyArg] = process.argv.slice(2);
if (!out) { console.error('usage: node scripts/shoot-factory.mjs <outDir> [sheetName] [only: desktop,ipad,phone]'); process.exit(2); }
const only = onlyArg ? new Set(onlyArg.split(',')) : null;
mkdirSync(out, { recursive: true });
const server = await serveDist();
const browser = await chromium.launch({ channel: 'chromium', args: [(process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=metal'), '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
const VP = {
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
  ipad: { viewport: { width: 820, height: 1180 }, deviceScaleFactor: 1, hasTouch: true },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true },
};
const ready = (page) => page.waitForFunction(() => document.body.dataset.state === 'ready' && window.__showcase?.triangles > 0, null, { timeout: 40000 });
const idle = (page, extra = 900) => page.waitForFunction(() => !window.__showcase.busy, null, { timeout: 12000 }).catch(() => {}).then(() => page.waitForTimeout(extra));
const factoryUp = (page) => page.waitForFunction(() => { const e = window.__showcase.environment; return e.current === 'factory' && e.roomReady && e.roomVisibility > 0.995; }, null, { timeout: 40000 });
const STATES = process.env.STATES?.split(',') ?? null;
const log = [];
async function shoot(vp, env) {
  const ctx = await browser.newContext({ ...VP[vp], locale: 'en-US' });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) log.push(`[${vp}/${env}] ${m.type()}: ${m.text()}`); });
  page.on('pageerror', (e) => log.push(`[${vp}/${env}] pageerror ${e}`));
  await page.goto(`${server.url}?product=pump-set#lang=en${env === 'factory' ? '&env=factory' : ''}`);
  await ready(page);
  if (env === 'factory') await factoryUp(page);
  await page.waitForTimeout(1500);
  const f = (s) => join(out, `${vp}-${env}-${s}.png`);
  if (!STATES || STATES.includes('intro')) await page.screenshot({ path: f('intro') });
  await page.click('#btn-inspect');
  await page.waitForFunction(() => document.body.dataset.mode === 'free');
  await idle(page, 1500);
  if (!STATES || STATES.includes('inspect')) await page.screenshot({ path: f('inspect') });
  if (!STATES || STATES.includes('part')) {
    await page.evaluate(() => window.__showcase.app.hotspots.open('impeller'));
    await idle(page, 1700);
    await page.screenshot({ path: f('part') });
    await page.keyboard.press('Escape');
    await idle(page, 700);
  }
  if (vp !== 'phone' && (!STATES || STATES.includes('exploded'))) {
    await page.evaluate(() => window.__showcase.rig.animateExplode(1));
    await page.waitForTimeout(600);
    await idle(page, 2000);
    await page.screenshot({ path: f('exploded') });
  }
  await ctx.close();
}
try {
  for (const vp of Object.keys(VP)) {
    if (only && !only.has(vp)) continue;
    if (!process.env.FACTORY_ONLY) await shoot(vp, 'studio');
    await shoot(vp, 'factory');
  }
} finally {
  await browser.close();
  server.stop();
}
console.log(log.length ? log.join('\n') : 'no console errors or warnings');

// ---- the sheet: per viewport a block, studio row over factory row --------------------------------------------------------
const label = (w, text) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="26"><rect width="${w}" height="26" fill="#000" fill-opacity="0.72"/><text x="8" y="18" font-family="Arial" font-size="14" fill="#e8ecef">${text}</text></svg>`);
async function cell(vp, env, state, h) {
  const file = join(out, `${vp}-${env}-${state}.png`);
  if (!existsSync(file)) return null;
  const b = await sharp(file).resize({ height: h }).png().toBuffer();
  const m = await sharp(b).metadata();
  const withLabel = await sharp(b).composite([{ input: label(m.width, `${env === 'studio' ? 'Studio' : 'Factory'} · ${vp} · ${state}`), left: 0, top: 0 }]).png().toBuffer();
  return { buf: withLabel, w: m.width, h };
}
async function block(vp, states, h) {
  const rows = [];
  for (const env of ['studio', 'factory']) {
    const cells = (await Promise.all(states.map((s) => cell(vp, env, s, h)))).filter(Boolean);
    rows.push(cells);
  }
  const W = Math.max(...rows.map((r) => r.reduce((a, c) => a + c.w + 6, 0)));
  const comps = [];
  rows.forEach((r, ri) => { let x = 0; for (const c of r) { comps.push({ input: c.buf, left: x, top: ri * (h + 6) }); x += c.w + 6; } });
  return { buf: await sharp({ create: { width: W, height: 2 * h + 6, channels: 3, background: '#000' } }).composite(comps).png().toBuffer(), w: W, h: 2 * h + 6 };
}
const blocks = [];
for (const [vp, states, h] of [['desktop', ['intro', 'inspect', 'part', 'exploded'], 330], ['ipad', ['intro', 'inspect', 'part', 'exploded'], 470], ['phone', ['intro', 'inspect', 'part'], 470]]) {
  if (existsSync(join(out, `${vp}-factory-intro.png`))) blocks.push(await block(vp, states, h));
}
if (blocks.length) {
  // desktop on top; iPad and phone side by side below
  const [d, ...rest] = blocks;
  const rowBelow = rest.reduce((a, b) => a + b.w + 12, 0);
  const W = Math.max(d.w, rowBelow);
  const comps = [{ input: d.buf, left: 0, top: 0 }];
  let x = 0;
  for (const b of rest) { comps.push({ input: b.buf, left: x, top: d.h + 12 }); x += b.w + 12; }
  const H = d.h + 12 + Math.max(0, ...rest.map((b) => b.h));
  await sharp({ create: { width: W, height: H, channels: 3, background: '#000' } }).composite(comps).png().toFile(join(out, sheetName));
  console.log(`sheet: ${join(out, sheetName)} (${W}x${H})`);
}
