// Smoke checks for the content package: locale-formatted numbers (TR 4,483 m), the call-to-action note, About figures that come from the
// build, the story length in the invitation, the failure screen without WebGL, the loose ball ring, the credit drawn into the PNG.
// Called as smokeContent({ browser, newContext, url, check, watch, ready, settle }) from smoke.mjs.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const dist = fileURLToPath(new URL('../dist/', import.meta.url));

export async function smokeContent({ newContext, url, check, watch, ready }) {
  // no lang in the address: a Turkish browser gets Turkish, an English one English, and an explicit lang wins
  for (const [locale, hash, want] of [['tr-TR', '', 'tr'], ['en-US', '', 'en'], ['tr-TR', '#lang=en', 'en']]) {
    const c = await newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, locale });
    const pg = await c.newPage();
    watch(pg);
    try {
      await pg.goto(`${url}${hash}`);
      await ready(pg);
      const got = await pg.evaluate(() => document.documentElement.lang);
      check(`content: ${locale} browser, address "${hash || '(none)'}" opens in ${want}`, got === want, got);
    } finally { await c.close(); }
  }
  const ctx = await newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, acceptDownloads: true });
  const page = await ctx.newPage();
  watch(page);
  try {
    await page.goto(`${url}#lang=tr&dims=1&explode=0`);
    await ready(page);
    await page.waitForTimeout(1500);
    const dims = await page.evaluate(() => [...document.querySelectorAll('#dims .dim-val')].map((e) => e.textContent));
    check('content: TR dimension values use Turkish separators (4,483 m, not 4.483 m)', dims.includes('4,483 m · 176,5 in') && dims.includes('3,00 m · 118 in'), JSON.stringify(dims));
    await page.evaluate(() => { window.__showcase.app.dimensions.set(false); });

    // the exhaust card holds the take-off thrust
    await page.evaluate(() => window.__showcase.app.hotspots.open('exhaust'));
    await page.waitForTimeout(900);
    const specTr = await page.evaluate(() => [...document.querySelectorAll('#hs-panel .card-specs dd')].map((e) => e.textContent));
    check('content: TR thrust reads 374,5 kN (84.200 lbf)', specTr.includes('374,5 kN (84.200 lbf)'), JSON.stringify(specTr));
    // About in Turkish: separators and the unit sn on every time
    await page.keyboard.press('Escape');
    await page.click('#btn-help');
    await page.click('#btn-about');
    await page.waitForTimeout(900);
    const aboutTr = await page.evaluate(() => [...document.querySelectorAll('#about .kv > div')].map((d) => [d.querySelector('dt').textContent, d.querySelector('dd').textContent]));
    const timesTr = aboutTr.filter((r) => /3b görüntü|ilk kare/i.test(r[0])).map((r) => r[1]);
    check('content: About times in Turkish use sn throughout, with a decimal comma', timesTr.length === 4 && timesTr.every((v) => /^\d+,\d sn( \(\d+,\d ila \d+,\d\))?$/.test(v)), JSON.stringify(timesTr));
    await page.keyboard.press('Escape');
    await page.evaluate(() => window.__showcase.app.hotspots.open('exhaust'));
    await page.waitForTimeout(900);
    // call-to-action note: customer-facing, no file names, both languages
    const note = async () => { await page.click('#hs-panel .card-cta'); await page.waitForTimeout(400); const txt = await page.evaluate(() => { const q = document.getElementById('quote'); return q?.classList.contains('open') ? q.innerText : ''; }); if (await page.evaluate(() => document.getElementById('quote')?.classList.contains('open'))) await page.click('#hs-panel .card-cta'); await page.waitForTimeout(300); return txt; };
    const noteTr = await note();
    await page.click('.lang:not(.intro-lang) button[data-lang="en"]');
    await page.waitForTimeout(700);
    const noteEn = await note();
    check('content: the request-info note is customer-facing (no demo, no file names) in EN and TR', noteEn.length > 20 && noteTr.length > 20 && !/json|demo|product\./i.test(noteEn + noteTr), `${noteEn} | ${noteTr}`);
    const specEn = await page.evaluate(() => [...document.querySelectorAll('#hs-panel .card-specs dd')].map((e) => e.textContent));
    check('content: EN thrust reads 374.5 kN (84,200 lbf)', specEn.includes('374.5 kN (84,200 lbf)'), JSON.stringify(specEn));
    await page.keyboard.press('Escape');

    // the fan card: the blade count is shown once, the abbreviations are explained on the compressor card
    await page.evaluate(() => window.__showcase.app.hotspots.open('fan'));
    await page.waitForTimeout(700);
    const fanKeys = await page.evaluate(() => [...document.querySelectorAll('#hs-panel .card-specs dt')].map((e) => e.textContent));
    check('content: "Fan blades" appears once on the fan card', fanKeys.filter((k) => /fan blades/i.test(k)).length === 1, JSON.stringify(fanKeys));
    await page.evaluate(() => window.__showcase.app.hotspots.open('compressor'));
    await page.waitForTimeout(700);
    const abbr = await page.evaluate(() => document.querySelector('#hs-panel .card-specs .kv-note')?.textContent ?? '');
    check('content: IP / HP are explained on first use', /intermediate/i.test(abbr) && /high-pressure/i.test(abbr), abbr);
    await page.keyboard.press('Escape');

    // About: the figures come from the build and the page, the count per frame is explained
    await page.click('#btn-help');
    await page.click('#btn-about');
    await page.waitForTimeout(900);
    const stats = JSON.parse(readFileSync(`${dist}build-stats.json`, 'utf8'));
    const about = await page.evaluate(() => [...document.querySelectorAll('#about .kv > div')].map((d) => [d.querySelector('dt').textContent, d.querySelector('dd').textContent]));
      const kb = (stats.jsGzip / 1024).toFixed(1);
    // the developer figures are one line under the table, not rows
    const devLine = await page.evaluate(() => document.querySelector('#about .about-dev')?.textContent ?? '');
    // a label may carry " · live" itself, so the value is the first figure after the label's colon
    const dev = (re) => devLine.match(new RegExp(`(?:${re.source})[^:]*:\\s*([\\d.,]+)`, 'i'))?.[1] ?? '';
    check('content: About shows the initial JavaScript size of this build', dev(/JavaScript \(gzip\)/i).replace(',', '.').startsWith(kb), `${dev(/JavaScript \(gzip\)/i)} vs ${kb}`);
    const geo = await page.evaluate(() => { let t = 0; for (const m of window.__showcase.rig.allMeshes) { const g = m.geometry; t += (g.index ? g.index.count : g.attributes.position.count) / 3; } return Math.round(t); });
    check('content: About model geometry is counted from the loaded model', dev(/geometry|geometrisi/i).replace(/\D/g, '').startsWith(String(geo)), `${dev(/geometry|geometrisi/i)} vs ${geo}`);
    const unitRows = about.filter((r) => /first 3d view|first frame/i.test(r[0])).map((r) => r[1]);
    check('content: About times use the unit of the language (EN s)', unitRows.length === 4 && unitRows.every((v) => /^\d+\.\d s( \(\d+\.\d to \d+\.\d\))?$/.test(v)), JSON.stringify(unitRows));
    const drawn = await page.evaluate(() => document.querySelector('#about [data-live="triangles"]')?.getAttribute('title') ?? '');
    check('content: About explains (tooltip on the drawn-triangles row) why the per-frame count is higher than the model', drawn.length > 40, drawn);
    await page.keyboard.press('Escape');

    // story invitation: the length is the sum of the steps
    const sum = await page.evaluate(() => Math.round(window.__showcase.app.product.story.steps.reduce((a, s) => a + s.duration, 0)));
    const inv = await page.evaluate(() => document.getElementById('story-invite').textContent);
    check('content: the story invitation names the real length', inv.includes(String(sum)) && !inv.includes('{'), `${inv} (${sum} s)`);

    // loose balls: gone once exploded, back when assembled
    await page.click('.lang:not(.intro-lang) button[data-lang="en"]');
    await page.evaluate(() => window.__showcase.rig.setExplode(0));
    await page.waitForTimeout(300);
    const balls = (n) => page.evaluate(() => { const m = window.__showcase.rig.allMeshes.find((x) => x.name === 'fan_hub_balls'); return { visible: m.visible, opacity: m.material.opacity }; });
    const asm = await balls();
    await page.evaluate(() => window.__showcase.rig.setExplode(0.35));
    await page.waitForTimeout(300);
    const exp = await balls();
    check('content: the hub ball ring is shown assembled and gone when exploded', asm.visible && !exp.visible, JSON.stringify({ asm, exp }));
    await page.evaluate(() => window.__showcase.rig.setExplode(0));

    // Save PNG: the credit line is drawn into the bottom-left corner
    const dl = page.waitForEvent('download');
    await page.keyboard.press('p');
    const file = await (await dl).path();
    const b64 = readFileSync(file).toString('base64');
    const lit = await page.evaluate(async (data) => {
      const img = new Image(); img.src = `data:image/png;base64,${data}`; await img.decode();
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
      const g = c.getContext('2d'); g.drawImage(img, 0, 0);
      const y0 = Math.round(img.height - img.width / 100 * 3), px = g.getImageData(0, y0, Math.round(img.width * 0.4), img.height - y0).data;
      let bright = 0; for (let i = 0; i < px.length; i += 4) if (px[i] > 150 && px[i + 1] > 150) bright++;
      return { bright, w: img.width, h: img.height };
    }, b64);
    check('content: the saved PNG carries the CC BY credit line in its bottom-left corner', lit.bright > 150, JSON.stringify(lit));
  } finally {
    await ctx.close();
  }

  // no WebGL: the loader turns into a failure screen (no spinner, no progress bar, the message and what to try)
  const bare = await newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  const dead = await bare.newPage();
  await dead.addInitScript(() => {
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...rest) { return /webgl/i.test(String(type)) ? null : get.call(this, type, ...rest); };
  });
  try {
    await dead.goto(`${url}#lang=tr`);
    await dead.waitForSelector('#loader.failed', { timeout: 10000 });
    const f = await dead.evaluate(() => {
      const vis = (s) => { const e = document.querySelector(s); return !!e && getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().width > 0; };
      return { ring: vis('#loader svg'), bar: vis('#progress'), title: document.querySelector('.fail-title')?.textContent, msg: document.querySelector('.fail-msg')?.textContent, hint: document.querySelector('.fail-hint')?.textContent, img: vis('.fail-img'), state: document.body.dataset.state };
    });
    check('content: without WebGL the spinner and progress bar are gone and a message with a next step shows', !f.ring && !f.bar && f.title && f.msg && f.hint && f.state === 'error', JSON.stringify(f));
  } finally {
    await bare.close();
  }
}
