// QA3: drive the showroom on a REAL device's Chrome over CDP (adb forward tcp:9222 localabstract:chrome_devtools_remote).
// node scripts/qa3-device.mjs <baseUrl> <outDir> <lang> <prefix>   prints load time, fps samples, console problems and a layout lint
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
const [base, out, lang = 'en', P = 'dev'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const browser = await chromium.connectOverCDP('http://localhost:9222');
const ctx = browser.contexts()[0];
const page = await ctx.newPage();
const find = (...a) => console.log('FIND', ...a);
page.on('pageerror', (e) => find('PAGEERROR', String(e)));
page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) find('console', m.type(), m.text().slice(0, 160)); });
page.on('requestfailed', (r) => find('request failed', r.url().slice(-70)));
const idle = (x = 900) => page.waitForFunction(() => !window.__showcase.busy, null, { timeout: 9000 }).catch(() => {}).then(() => page.waitForTimeout(x));
const shot = async (n) => { await page.screenshot({ path: join(out, `${P}-${lang}-${n}.png`) }); };
let cdp0;
const tap = async (loc) => { await loc.scrollIntoViewIfNeeded().catch(() => {}); const b = await loc.boundingBox(); const x = b.x + b.width / 2, y = b.y + b.height / 2; cdp0 ??= await ctx.newCDPSession(page); await cdp0.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] }); await page.waitForTimeout(60); await cdp0.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); };
const fps = (ms = 2500) => page.evaluate((ms) => new Promise((res) => { let n = 0, worst = 0, last = performance.now(); const t0 = last; const f = (t) => { n++; worst = Math.max(worst, t - last); last = t; if (t - t0 < ms) requestAnimationFrame(f); else res({ fps: +(n / ((t - t0) / 1000)).toFixed(1), worstFrameMs: +worst.toFixed(0) }); }; requestAnimationFrame(f); }), ms);
async function lint(where) {
  const r = await page.evaluate(() => {
    const out = [], W = innerWidth, H = innerHeight;
    if (document.documentElement.scrollWidth > W + 1) out.push('horizontal overflow ' + document.documentElement.scrollWidth + '>' + W);
    for (const el of document.querySelectorAll('body *')) {
      const cs = getComputedStyle(el); if (cs.visibility === 'hidden' || cs.display === 'none' || +cs.opacity < 0.05) continue;
      const r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) continue;
      if (el.closest('canvas, svg, #leaders, #loader, [hidden], [inert]')) continue;
      let anc = el, hid = false; while ((anc = anc.parentElement)) { const c = getComputedStyle(anc); if (c.visibility === 'hidden' || c.display === 'none' || +c.opacity < 0.05) { hid = true; break; } }
      if (hid) continue;
      const id = el.id ? '#' + el.id : el.tagName.toLowerCase() + (typeof el.className === 'string' && el.className ? '.' + el.className.split(' ')[0] : '');
      const txt = (el.childElementCount === 0 ? el.textContent.trim() : '').slice(0, 30);
      if (txt && el.scrollWidth > el.clientWidth + 2 && cs.overflow !== 'visible' && !/ellipsis/.test(cs.textOverflow)) out.push(`clipped "${txt}" ${id}`);
      if (txt && (r.right > W + 1 || r.left < -1 || r.bottom > H + 1 || r.top < -1) && cs.position !== 'static') out.push(`off-screen "${txt}" ${id} ${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.right)},${Math.round(r.bottom)}`);
      if (txt && parseFloat(cs.fontSize) < 10.5) out.push(`tiny ${cs.fontSize} "${txt}" ${id}`);
      if ((el.tagName === 'BUTTON' || el.tagName === 'A') && (r.width < 40 || r.height < 40) && !el.closest('.hs-dot')) out.push(`small target ${Math.round(r.width)}x${Math.round(r.height)} ${id} "${el.textContent.trim().slice(0, 20)}"`);
    }
    return [...new Set(out)].slice(0, 20);
  });
  for (const x of r) find(`[${where}]`, x);
}
try {
  const t0 = Date.now();
  await page.goto(base + `#lang=${lang}`, { waitUntil: 'commit' });
  await page.waitForFunction(() => document.body.dataset.state === 'ready' && window.__showcase?.triangles > 0, null, { timeout: 60000 });
  console.log('LOAD ms to ready', Date.now() - t0);
  console.log('VIEWPORT', JSON.stringify(await page.evaluate(() => ({ w: innerWidth, h: innerHeight, dpr: devicePixelRatio, coarse: matchMedia('(pointer: coarse)').matches }))));
  await page.waitForTimeout(1200); await shot('01-intro'); await lint('intro');
  await tap(page.locator('#btn-inspect')); await page.waitForFunction(() => document.body.dataset.mode === 'free'); await idle(1500);
  await shot('02-free'); await lint('free');
  console.log('FPS idle', JSON.stringify(await fps()));
  await page.evaluate(() => window.__showcase.rig.animateExplode(1)); const f1 = fps(1400); await f1.then((r) => console.log('FPS exploding', JSON.stringify(r))); await idle(1500); await shot('03-exploded'); await lint('exploded');
  console.log('FPS exploded static', JSON.stringify(await fps()));
  await page.evaluate(() => window.__showcase.rig.animateExplode(0)); await idle(1200);
  for (const env of ['hangar', 'wing', 'studio']) { await page.evaluate((e) => window.__showcase.app.environment?.set?.(e) ?? window.__showcase.environment?.set?.(e), env); await idle(2200); await shot(`04-env-${env}`); console.log('FPS env', env, JSON.stringify(await fps())); }
  await page.evaluate(() => window.__showcase.hotspots.open('compressor')); await idle(1800); await shot('05-hotspot'); await lint('hotspot card');
  await page.keyboard.press('Escape').catch(() => {});
  await page.evaluate(() => { const a = window.__showcase.app; a.airflow?.set?.(true); }).catch(() => {});
  await page.goto(base + `#lang=${lang}&view=xray&airflow=1`); await page.reload();
  await page.waitForFunction(() => document.body.dataset.state === 'ready' && window.__showcase?.triangles > 0, null, { timeout: 60000 });
  await page.waitForTimeout(3000); await shot('06-xray-airflow'); console.log('FPS xray+airflow', JSON.stringify(await fps(3000))); console.log('AIRFLOW', JSON.stringify(await page.evaluate(() => { const a = window.__showcase.airflow; const { on, loaded, haze, guard, lines } = a; return { on, loaded, haze, guard, lines }; })));
  await lint('xray airflow');
  // tour
  await page.goto(base + `#lang=${lang}`); await page.reload();
  await page.waitForFunction(() => document.body.dataset.state === 'ready' && window.__showcase?.triangles > 0, null, { timeout: 60000 });
  await tap(page.locator('#btn-inspect')); await idle(1200);
  await tap(page.locator('#btn-tour')); await idle(2500); await shot('07-tour'); await lint('tour');
  await tap(page.locator('#tour-next')); await idle(2500); await shot('08-tour2');
  await tap(page.locator('#tour-exit')); await idle(800);
  // pinch via CDP touch
  const cdp = await ctx.newCDPSession(page);
  const w = await page.evaluate(() => innerWidth), h = await page.evaluate(() => innerHeight);
  const cx = w / 2, cy = h * 0.4;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: cx - 40, y: cy, id: 1 }, { x: cx + 40, y: cy, id: 2 }] });
  for (let i = 1; i <= 10; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: cx - 40 - i * 12, y: cy, id: 1 }, { x: cx + 40 + i * 12, y: cy, id: 2 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await idle(900); await shot('09-pinched');
  console.log('DONE');
} catch (e) { console.log('ERROR', String(e).slice(0, 400)); await shot('zz-error').catch(() => {}); }
await page.close().catch(() => {}); await browser.close().catch(() => {});
