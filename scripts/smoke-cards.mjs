// Every information card of BOTH products, opened from the parts list, the dot, the "next" arrow and a direct link, on desktop and
// phone, must still be open 3 s later (a card whose anchor sits inside its own part used to close itself after half a second).
// Run `npm run build` first. CARDS_ONLY=pump-set,phone,list narrows it (any of product, viewport, way).
import './deadline.mjs';
import { chromium } from 'playwright';
import { serveDist } from './serve.mjs';

const only = (process.env.CARDS_ONLY ?? '').split(',').filter(Boolean);
const pick = (all) => { const hit = all.filter((x) => only.includes(x)); return hit.length ? hit : all; };
const PRODUCTS = pick(['turbofan', 'pump-set']);
const VIEWPORTS = pick(['desktop', 'phone']);
const WAYS = pick(['list', 'dot', 'arrow', 'link']);
const HOLD = 3000;

const server = await serveDist();
const browser = await chromium.launch({ channel: 'chromium', headless: true, args: [process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
const failures = [];
let total = 0;

async function run(product, viewport) {
  const phone = viewport === 'phone';
  const ctx = await browser.newContext(phone ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, locale: 'en-US' } : { viewport: { width: 1440, height: 900 }, locale: 'en-US' });
  const page = await ctx.newPage();
  const ready = () => page.waitForFunction(() => document.body.dataset.state === 'ready' && window.__showcase?.triangles > 0, null, { timeout: 60000 });
  const idle = () => page.waitForFunction(() => !window.__showcase.busy, null, { timeout: 15000 }).catch(() => {});
  const go = async (hash = '') => {
    await page.goto('about:blank');
    await page.goto(`${server.url}?product=${product}#lang=en${hash}`);
    await ready();
  };
  /** Still open HOLD ms after the camera arrived: the open id, the card shown (desktop panel, phone sheet). */
  const held = async (id, way) => {
    total++;
    await page.waitForFunction((i) => window.__showcase.openHotspot === i, id, { timeout: 5000 }).catch(() => {});
    await idle();
    await page.waitForTimeout(HOLD);
    const s = await page.evaluate((p) => ({ id: window.__showcase.openHotspot, shown: p ? !document.getElementById('info-detail').hidden : document.getElementById('hs-panel').classList.contains('open') }), phone);
    if (s.id !== id || !s.shown) { failures.push(`${product} ${viewport} ${way} ${id}: ${s.id === id ? 'card not shown' : `open=${s.id}`}`); console.log(`FAIL cards: ${failures.at(-1)}`); }
  };
  /** Back to the state Inspect opens in, so one card's view never helps (or hurts) the next. */
  const reset = async () => { await page.evaluate(() => window.__showcase.app.controls.resetView()); await idle(); await page.waitForTimeout(250); };

  await go();
  await page.evaluate(() => document.getElementById('btn-inspect').click());
  await idle();
  const ids = await page.evaluate(() => window.__showcase.hotspots.ids());
  for (const way of WAYS.filter((w) => w !== 'link')) {
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      await reset();
      if (way === 'list') await page.evaluate((n) => document.querySelectorAll('#part-list > li.cat .cat-main')[n].click(), i);
      else if (way === 'dot') await page.evaluate((h) => document.querySelector(`.hs-dot[data-id="${h}"]`).click(), id);
      else {
        await page.evaluate((h) => window.__showcase.hotspots.open(h), ids[(i + ids.length - 1) % ids.length]);
        await idle();
        await page.waitForTimeout(200);
        await page.evaluate((p) => document.querySelector(`${p ? '#info-detail' : '#hs-panel'} .card-step[data-dir="next"]`).click(), phone);
      }
      await held(id, way);
    }
  }
  if (WAYS.includes('link')) for (const id of ids) { await go(`&hotspot=${id}`); await held(id, 'link'); }
  console.log(`done cards: ${product} ${viewport} (${ids.length} cards)`);
  await ctx.close();
}

/** A fresh page on an exploded, casing-off deep link, then explode and click a part: no page error (a stack overflow there, fixed in f1104cc). */
async function explodeClick() {
  total++;
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US' });
  const page = await ctx.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(String(e.message ?? e)));
  const idle = () => page.waitForFunction(() => !window.__showcase.busy, null, { timeout: 15000 }).catch(() => {});
  try {
    await page.goto(`${server.url}?product=turbofan#lang=en&hotspot=turbine&explode=70&view=casingoff`);
    await page.waitForFunction(() => document.body.dataset.state === 'ready' && window.__showcase?.triangles > 0, null, { timeout: 60000 });
    await page.waitForFunction(() => document.documentElement.dataset.lod === 'full', null, { timeout: 60000 }).catch(() => {});
    await idle();
    await page.locator('#explode').fill('85');
    await page.waitForTimeout(1500);
    await idle();
    await page.evaluate(() => window.__showcase.app.parts.tapPart('compressor_hp'));
    await page.waitForTimeout(1000);
    await page.evaluate(() => document.querySelectorAll('#part-list > li.cat .cat-main')[0].click());
    await page.waitForTimeout(1000);
  } finally { await ctx.close(); }
  if (errors.length) { failures.push(`explode then click: ${errors[0].slice(0, 160)}`); console.log(`FAIL cards: ${failures.at(-1)}`); }
  else console.log('done cards: explode then click a part, no page error');
}

try {
  const jobs = PRODUCTS.flatMap((p) => VIEWPORTS.map((v) => () => run(p, v).catch((e) => { failures.push(`${p} ${v} crashed: ${String(e.message ?? e).split('\n')[0]}`); console.log(`FAIL cards: ${failures.at(-1)}`); })));
  await Promise.all(jobs.map((j) => j()));
  if (PRODUCTS.includes('turbofan') && VIEWPORTS.includes('desktop')) await explodeClick().catch((e) => { failures.push(`explode then click crashed: ${String(e.message ?? e).split('\n')[0]}`); console.log(`FAIL cards: ${failures.at(-1)}`); });
} finally { await browser.close(); server.stop(); }
console.log(`cards: ${total - failures.length}/${total} held open for ${HOLD / 1000} s${failures.length ? `\n${failures.join('\n')}` : ''}`);
process.exit(failures.length ? 1 : 0);
