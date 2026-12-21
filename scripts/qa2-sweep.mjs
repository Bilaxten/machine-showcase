// QA sweep: every control, EN + TR, desktop / iPad / phone. node scripts/qa2-sweep.mjs <outDir> [only-vp] ; writes shots + prints findings
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { serveDist } from './serve.mjs';
const [out, onlyVp] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const server = await serveDist();
const browser = await chromium.launch({ args: [(process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=metal'), '--enable-gpu', '--ignore-gpu-blocklist'] });
const VPS = { desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 }, ipad: { viewport: { width: 768, height: 1024 }, deviceScaleFactor: 1, hasTouch: true }, phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true } };
const idle = (p, x = 900) => p.waitForFunction(() => !window.__showcase.busy, null, { timeout: 9000 }).catch(() => {}).then(() => p.waitForTimeout(x));
const findings = [];
const note = (vp, lang, what) => { findings.push(`${vp}/${lang}: ${what}`); console.log('FIND', vp, lang, what); };
/** Layout lint of everything visible: clipped text, off-screen boxes, small touch targets, horizontal overflow. */
async function lint(page, vp, lang, where) {
  const r = await page.evaluate(() => {
    const out = [], W = innerWidth, H = innerHeight, touch = matchMedia('(pointer: coarse)').matches;
    if (document.documentElement.scrollWidth > W + 1) out.push('horizontal overflow ' + document.documentElement.scrollWidth + '>' + W);
    for (const el of document.querySelectorAll('body *')) {
      const cs = getComputedStyle(el); if (cs.visibility === 'hidden' || cs.display === 'none' || +cs.opacity < 0.05) continue;
      const r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) continue;
      if (el.closest('canvas, svg, #leaders, #loader, [hidden], [inert]')) continue;
      let anc = el, hiddenAnc = false; while ((anc = anc.parentElement)) { const c = getComputedStyle(anc); if (c.visibility === 'hidden' || c.display === 'none' || +c.opacity < 0.05) { hiddenAnc = true; break; } }
      if (hiddenAnc) continue;
      const id = el.id ? '#' + el.id : el.tagName.toLowerCase() + (el.className && typeof el.className === 'string' ? '.' + el.className.split(' ')[0] : '');
      const txt = (el.childElementCount === 0 ? el.textContent.trim() : '').slice(0, 30);
      if (txt && el.scrollWidth > el.clientWidth + 2 && cs.overflow !== 'visible' && !/ellipsis/.test(cs.textOverflow)) out.push(`clipped text "${txt}" ${id} ${el.scrollWidth}>${el.clientWidth}`);
      if (txt && cs.textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth + 2) out.push(`ellipsis-truncated "${txt}" ${id}`);
      if (txt && (r.right > W + 1 || r.left < -1 || r.bottom > H + 1 || r.top < -1) && cs.position !== 'static' ) out.push(`off-screen "${txt}" ${id} ${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.right)},${Math.round(r.bottom)}`);
      if (txt) { const fs = parseFloat(cs.fontSize); if (fs < 10.5) out.push(`tiny text ${fs}px "${txt}" ${id}`); }
      if (touch && (el.tagName === 'BUTTON' || el.tagName === 'A') && (r.width < 40 || r.height < 40) && !el.closest('.hs-dot')) out.push(`small target ${Math.round(r.width)}x${Math.round(r.height)} ${id} "${el.textContent.trim().slice(0, 20)}"`);
    }
    return [...new Set(out)].slice(0, 25);
  });
  for (const x of r) note(vp, lang, `[${where}] ${x}`);
}
async function shot(page, name) { await page.screenshot({ path: join(out, name + '.png') }); }
try {
  for (const [vp, opts] of Object.entries(VPS)) {
    if (onlyVp && onlyVp !== vp) continue;
    for (const lang of ['en', 'tr']) {
      const ctx = await browser.newContext({ locale: lang === 'tr' ? 'tr-TR' : 'en-US', acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'], ...opts });
      const page = await ctx.newPage();
      const tap = async (loc) => (opts.hasTouch ? loc.tap() : loc.click());
      page.on('pageerror', (e) => note(vp, lang, 'PAGEERROR ' + e));
      page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) note(vp, lang, 'console ' + m.type() + ': ' + m.text().slice(0, 150)); });
      page.on('requestfailed', (r) => note(vp, lang, 'request failed ' + r.url().slice(-60)));
      const P = `${vp}-${lang}`;
      await page.goto(server.url + `#lang=${lang}`);
      await page.waitForFunction(() => document.body.dataset.state === 'ready' && window.__showcase?.triangles > 0, null, { timeout: 25000 });
      await page.waitForTimeout(1200);
      await shot(page, `${P}-01-intro`); await lint(page, vp, lang, 'intro');
      await tap(page.locator('#btn-inspect')); await page.waitForFunction(() => document.body.dataset.mode === 'free'); await idle(page, 1500);
      await shot(page, `${P}-02-free`); await lint(page, vp, lang, 'free');
      // header controls
      const hdr = await page.evaluate(() => [...document.querySelectorAll('#top button, #top a')].filter((b) => b.getBoundingClientRect().width > 0).map((b) => (b.id || '') + '|' + (b.getAttribute('aria-label') || b.textContent.trim()).slice(0, 24)));
      console.log(P, 'header controls', JSON.stringify(hdr));
      // help
      if (await page.locator('#btn-help').isVisible()) { await tap(page.locator('#btn-help')); await page.waitForTimeout(600); await shot(page, `${P}-03-help`); await lint(page, vp, lang, 'help'); await page.keyboard.press('Escape'); await page.waitForTimeout(400); }
      // about
      if (await page.locator('#btn-about').isVisible()) { await tap(page.locator('#btn-about')); await page.waitForTimeout(800); await shot(page, `${P}-04-about`); await lint(page, vp, lang, 'about'); await page.keyboard.press('Escape'); await page.waitForTimeout(500); if (await page.locator('#about.open').count()) note(vp, lang, 'Esc does not close About'); }
      // embed configurator
      const emb = page.locator('#top button, #top a, #controls button, #sheet button').filter({ hasText: /embed|g[öo]m/i }).first();
      if (await emb.count() && await emb.isVisible()) { await tap(emb); await page.waitForTimeout(900); await shot(page, `${P}-05-embed`); await lint(page, vp, lang, 'embed'); await page.keyboard.press('Escape'); await page.waitForTimeout(500); } else note(vp, lang, 'no visible Embed control');
      // save png
      const png = page.locator('#top button, #top a, #controls button').filter({ hasText: /png/i }).first();
      if (await png.count() && await png.isVisible()) { const dl = page.waitForEvent('download', { timeout: 6000 }).catch(() => null); await tap(png); const d = await dl; if (!d) note(vp, lang, 'Save PNG gave no download'); else console.log(P, 'png', d.suggestedFilename()); await page.waitForTimeout(500); } else note(vp, lang, 'no visible Save PNG control');
      // environments
      for (const env of ['hangar', 'wing', 'studio']) {
        const b = page.locator('[data-env]').filter({ visible: true }).locator(`xpath=self::*[@data-env="${env}"]`).first();
        if (await b.count()) { await tap(b); } else await page.evaluate((e) => window.__showcase.environment.set(e), env);
        await idle(page, 1800); await shot(page, `${P}-06-env-${env}`); await lint(page, vp, lang, 'env ' + env);
      }
      // dock tools: explode, view, airflow, engine, dims
      await page.evaluate(() => window.__showcase.rig.animateExplode(1)); await idle(page, 1800); await shot(page, `${P}-07-exploded`); await lint(page, vp, lang, 'exploded');
      await page.evaluate(() => window.__showcase.rig.animateExplode(0)); await idle(page, 1500);
      // keyboard shortcuts (desktop)
      if (!opts.hasTouch) for (const k of ['v', 'v', 'a', 'a', 'r', 'g', 'g', '?', 'Escape', 'p']) { await page.keyboard.press(k); await page.waitForTimeout(350); if (k === '?') { await shot(page, `${P}-08-keys-help`); } }
      // dimensions
      const dims = page.locator('button, [role=switch]').filter({ hasText: /dimension|boyut|ölçü/i }).filter({ visible: true }).first();
      if (await dims.count()) { await tap(dims); await idle(page, 1200); await shot(page, `${P}-09-dims`); await lint(page, vp, lang, 'dims'); await tap(dims); } else note(vp, lang, 'no visible Dimensions control (may live under Engine)');
      // parts list + hotspot
      await page.evaluate(() => window.__showcase.hotspots.open('compressor')); await idle(page, 1800); await shot(page, `${P}-10-hotspot`); await lint(page, vp, lang, 'hotspot card');
      // tour
      await page.keyboard.press('Escape').catch(() => {});
      await tap(page.locator('#btn-tour')); await idle(page, 2000); await shot(page, `${P}-11-tour`); await lint(page, vp, lang, 'tour');
      const nx = page.locator('#tour-next'); if (await nx.isVisible()) { await tap(nx); await idle(page, 1800); await shot(page, `${P}-12-tour2`); }
      const ex = page.locator('#tour-exit'); if (await ex.isVisible()) await tap(ex); await idle(page, 800);
      // story
      const story = page.locator('button, a').filter({ hasText: /story|hik[âa]ye/i }).filter({ visible: true }).first();
      if (await story.count()) { await tap(story); await page.waitForTimeout(3500); await shot(page, `${P}-13-story`); await lint(page, vp, lang, 'story'); await page.keyboard.press('Escape'); await idle(page, 800); } else note(vp, lang, 'no visible Story control');
      // language switch
      const other = lang === 'en' ? 'tr' : 'en';
      const lb = page.locator(`.lang:not(.intro-lang) button[data-lang="${other}"]`).filter({ visible: true }).first();
      if (await lb.count()) { await tap(lb); await page.waitForTimeout(900); await lint(page, vp, other, 'after switch'); await tap(page.locator(`.lang:not(.intro-lang) button[data-lang="${lang}"]`).filter({ visible: true }).first()); await page.waitForTimeout(800); } else note(vp, lang, 'no visible language switch');
      await ctx.close();
    }
    // deep links
    const ctx = await browser.newContext({ ...opts });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => note(vp, '-', 'PAGEERROR ' + e));
    page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) note(vp, '-', 'console ' + m.text().slice(0, 150)); });
    let i = 0;
    for (const h of ['#hotspot=turbine&explode=60&view=xray&lang=tr', '#env=wing', '#env=hangar&explode=100', '#dims=1', '#tour=3', '#view=casingoff&airflow=1&section=40', '#hotspot=nonsense&explode=999&view=bogus']) {
      await page.goto(server.url + 'about:blank'.slice(0, 0)); await page.goto(server.url + h); await page.reload();
      await page.waitForFunction(() => document.body.dataset.state === 'ready' && window.__showcase?.triangles > 0, null, { timeout: 25000 }).catch(() => note(vp, '-', 'deep link never ready ' + h));
      await page.waitForTimeout(2500); await shot(page, `${vp}-dl${++i}`); await lint(page, vp, '-', 'deeplink ' + h);
    }
    await ctx.close();
  }
} finally { await browser.close(); server.stop(); }
console.log('\nFINDINGS', findings.length);
