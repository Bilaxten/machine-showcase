// Smoke checks for the polish pass: identity tags, failure states, reduced motion, touch behaviour, embed snippet, phone Save PNG.
// Hooked into scripts/smoke.mjs by one line. SMOKE_ONLY=polish re-runs just this file's checks.
export async function smokePolish({ newContext, check, url, ready, settle, watch }) {
  // ---- head: share and identity tags, switching with the language
  {
    const ctx = await newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage(); watch(page);
    await page.goto(`${url}#lang=en`); await ready(page);
    const head = () => page.evaluate(() => {
      const m = (s) => document.querySelector(s)?.getAttribute('content') ?? '';
      return { lang: document.documentElement.lang, title: document.title, desc: m('meta[name="description"]'), ogT: m('meta[property="og:title"]'), ogI: m('meta[property="og:image"]'), w: m('meta[property="og:image:width"]'), h: m('meta[property="og:image:height"]'), twC: m('meta[name="twitter:card"]'), twI: m('meta[name="twitter:image"]'), twT: m('meta[name="twitter:title"]'), loc: m('meta[property="og:locale"]'), theme: m('meta[name="theme-color"]'), canon: document.querySelector('link[rel="canonical"]')?.getAttribute('href') ?? '', touch: document.querySelector('link[rel="apple-touch-icon"]')?.getAttribute('href') ?? '', icon: document.querySelector('link[rel="icon"]')?.getAttribute('href') ?? '' };
    });
    const en = await head();
    check('polish head: OG and Twitter tags (image 1200x630), canonical, apple-touch-icon, theme-color, favicon', !!en.ogI && en.w === '1200' && en.h === '630' && en.twC === 'summary_large_image' && !!en.twI && !!en.twT && !!en.canon && !!en.touch && /^#/.test(en.theme) && !!en.icon, JSON.stringify(en));
    await page.evaluate(() => document.querySelector('.lang:not(.intro-lang) button[data-lang="tr"]').click());
    await page.waitForFunction(() => document.documentElement.lang === 'tr' && document.querySelector('meta[property=\"og:locale\"]')?.getAttribute('content') === 'tr_TR', null, { timeout: 4000 }).catch(() => {});
    const tr = await head();
    check('polish head: switching the language updates html lang, title, description, og and twitter text, og:locale', en.lang === 'en' && tr.lang === 'tr' && tr.title !== en.title && tr.desc !== en.desc && tr.ogT === tr.title && tr.twT === tr.title && en.loc === 'en_US' && tr.loc === 'tr_TR', `${en.loc} -> ${tr.loc}`);
    const png = await page.evaluate(async (u) => { const r = await fetch(u); return { ok: r.ok, type: r.headers.get('content-type') }; }, en.touch);
    check('polish head: apple-touch-icon file exists and is a PNG', png.ok && /png/.test(png.type ?? ''), JSON.stringify(png));
    await ctx.close();
  }

  // ---- bad deep links: no console error (watch() fails the page otherwise), the viewer still opens
  {
    const ctx = await newContext({ viewport: { width: 1280, height: 800 } });
    for (const h of ['#hotspot=nope', '#explode=abc&view=foo&tour=99&env=zzz&lang=xx&section=999&airflow=x', '#tour=0&hotspot=&explode=-50']) {
      const page = await ctx.newPage(); watch(page);
      await page.goto(url + h); await ready(page);
      check(`polish deep link ${h.slice(0, 32)}: opens, language is valid, nothing thrown`, await page.evaluate(() => ['en', 'tr'].includes(document.documentElement.lang) && window.__showcase.triangles > 0));
      await page.close();
    }
    await ctx.close();
  }

  // ---- reduced motion: no auto-rotate, camera flights are cuts, the explode lands at once
  {
    const ctx = await newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
    const page = await ctx.newPage(); watch(page);
    await page.goto(`${url}#lang=en`); await ready(page); await page.waitForTimeout(600);
    check('polish reduced motion: the intro does not auto-rotate', await page.evaluate(() => window.__showcase.stage.controls.autoRotate === false));
    await page.locator('#btn-inspect').click(); await settle(page, 300);
    await page.evaluate(() => window.__showcase.hotspots.open('fan'));
    const t0 = Date.now();
    await page.waitForFunction(() => !window.__showcase.busy, null, { timeout: 3000 });
    check('polish reduced motion: a camera flight to a hotspot is a cut (done within 400 ms)', Date.now() - t0 < 400, `${Date.now() - t0} ms`);
    await ctx.close();
  }

  // ---- touch: no double-tap zoom or tap delay on controls; Save PNG is one tap from the phone sheet
  {
    const ctx = await newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    const page = await ctx.newPage(); watch(page);
    await page.goto(`${url}#lang=en`); await ready(page);
    await page.locator('#btn-inspect').tap(); await settle(page, 600);
    const bad = await page.evaluate(() => [...document.querySelectorAll('button, [role="tab"]')].filter((e) => e.offsetParent !== null && !['manipulation', 'none'].includes(getComputedStyle(e).touchAction)).map((e) => e.id || e.className));
    check('polish touch: every visible button has touch-action manipulation (no double-tap zoom)', bad.length === 0, bad.join(','));
    await page.locator('#tab-info').tap(); await page.waitForTimeout(600);
    const vis = await page.evaluate(() => { const b = document.getElementById('btn-viewlink'), r = b?.getBoundingClientRect(); const q = document.getElementById('btn-quote-sheet'), qr = q?.getBoundingClientRect(); return { ok: !!b && r.height >= 44 && r.width >= 44 && r.right <= innerWidth && r.top >= 0 && !!q && qr.height >= 44 && qr.bottom <= innerHeight, r: r && [Math.round(r.top), Math.round(r.bottom), innerHeight], open: window.__showcase.sheetOpen }; });
    check('polish phone: Share is a 44 px header icon and the Request a quote button sits in the sheet Info tab (44 px, in view)', vis.ok, JSON.stringify(vis));
    await ctx.close();
  }

  // ---- WebGL context lost: the page says so and offers a reload (Chromium: Firefox logs the deliberate loss as a console warning)
  if (!process.env.BROWSER) {
    const ctx = await newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage(); watch(page);
    await page.goto(`${url}#lang=en`); await ready(page);
    await page.evaluate(() => { const gl = document.querySelector('#stage canvas').getContext('webgl2'); gl.getExtension('WEBGL_lose_context')?.loseContext(); });
    const shown = await page.waitForFunction(() => document.body.dataset.state === 'error' && document.querySelector('#loader .fail-reload'), null, { timeout: 6000 }).then(() => true, () => false);
    check('polish failure: a lost WebGL context shows the failure panel with a Reload button', shown);
    // the context comes back (a tab that sat in the background): the environment map is made again, the metal is not black.
    // Its own page without watch(): three itself logs three harmless 'delete' warnings while it restores the context
    const back = await ctx.newPage(); await back.goto(`${url}#lang=en`); await ready(back); await back.locator('#btn-inspect').click(); await settle(back, 2500);
    const { default: sharp } = await import('sharp');
    const light = async () => (await sharp(await back.screenshot({ clip: { x: 400, y: 200, width: 600, height: 350 } })).stats()).channels[1].mean;
    const before = await light();
    await back.evaluate(async () => { const x = document.querySelector('#stage canvas').getContext('webgl2').getExtension('WEBGL_lose_context'); x.loseContext(); await new Promise((r) => setTimeout(r, 500)); x.restoreContext(); });
    await back.waitForTimeout(2500);
    const after = await light();
    check('polish failure: after a restored WebGL context the model is as bright as before', Math.abs(after - before) < before * 0.05, `${before.toFixed(1)} > ${after.toFixed(1)}`);
    await ctx.close();
  }

  // ---- embed snippet carries allow="xr-spatial-tracking; fullscreen"
  {
    const ctx = await newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage(); watch(page);
    await page.goto(url); await ready(page); await page.locator('#btn-inspect').click(); await settle(page, 600);
    await page.locator('#btn-viewlink').click();
    await page.locator('#vl-embed').click();
    await page.waitForSelector('#embed-config .ecfg-code', { timeout: 6000 });
    const code = await page.inputValue('#embed-config .ecfg-code');
    const note = await page.locator('#embed-config .ecfg-note').innerText();
    check('polish embed: the snippet has allow="xr-spatial-tracking; fullscreen" and the dialog explains it', code.includes('allow="xr-spatial-tracking; fullscreen"') && /xr-spatial-tracking/.test(note), note.slice(0, 80));
    await ctx.close();
  }

  // ---- framing: a selected part sits whole inside the free area the open panels leave, at the three viewports; a sub-part focus hides the other pins
  for (const [label, o] of [['desktop', { viewport: { width: 1440, height: 900 } }], ['iPad portrait', { viewport: { width: 820, height: 1180 }, hasTouch: true }], ['phone', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }]]) {
    const ctx = await newContext(o);
    const page = await ctx.newPage(); watch(page);
    await page.goto(`${url}#lang=en&hotspot=compressor`); await ready(page); await settle(page, 2600);
    const r = await page.evaluate(() => { const s = window.__showcase; return { rect: s.partRect(['compressor_ip']), ins: s.freeInsets, w: innerWidth, h: innerHeight }; });
    const m = 3;
    check(`polish framing ${label}: the compressor's part box (its projected corners) stays inside the free area (card, header, bar, parts list)`, r.rect.l >= r.ins.left - m && r.rect.r <= r.w - r.ins.right + m && r.rect.t >= r.ins.top - m && r.rect.b <= r.h - r.ins.bottom + m, JSON.stringify(r));
    await page.evaluate(() => { const s = window.__showcase; s.focusPart(s.posedParts[0]); });
    await settle(page, 2600);
    const f = await page.evaluate(() => { const s = window.__showcase; return { framing: s.framing, rect: s.partRect([s.framing]), ins: s.freeInsets, w: innerWidth, h: innerHeight, shown: [...document.querySelectorAll('.hs-dot')].filter((d) => getComputedStyle(d).opacity !== '0' && getComputedStyle(d).visibility !== 'hidden').length }; });
    check(`polish framing ${label}: a sub-part focus frames the part inside the free area and leaves one pin`, !!f.framing && f.rect.l >= f.ins.left - m && f.rect.r <= f.w - f.ins.right + m && f.rect.t >= f.ins.top - m && f.rect.b <= f.h - f.ins.bottom + m && f.shown <= 1, JSON.stringify(f));
    await ctx.close();
  }
}
