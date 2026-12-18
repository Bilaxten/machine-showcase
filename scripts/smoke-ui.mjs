// Smoke checks for the v2 UI: phone layout (dock, sheet size, legend, tour header, touch targets), the docked information
// card (beside the model, prev/next, keys, model facts, call to action, copy link). Hooked into scripts/smoke.mjs by one line;
// runs in Chromium only. SMOKE_ONLY=ui re-runs just this file's checks.
const CLIP = ['clipboard-read', 'clipboard-write'];

export async function smokeUi({ newContext, check, url, ready, settle, watch }) {
  const open = async (page, id) => { await page.evaluate((i) => window.__showcase.hotspots.open(i), id); await settle(page, 500); };
  const openId = (page) => page.evaluate(() => window.__showcase.openHotspot);
  const goFree = async (page) => { await page.goto(url); await ready(page); await page.locator('#btn-inspect').click(); await settle(page, 600); };

  // ================= desktop: the card is docked beside the model =================
  {
    const ctx = await newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, permissions: CLIP });
    const page = await ctx.newPage();
    watch(page);
    await goFree(page);
    await open(page, 'fan');
    const g = await page.evaluate(() => {
      const c = document.getElementById('hs-panel').getBoundingClientRect(), m = window.__showcase.modelRect(), h = document.getElementById('top').getBoundingClientRect(), k = document.getElementById('controls').getBoundingClientRect();
      return { c: { l: c.left, t: c.top, r: c.right, b: c.bottom }, m, headerB: h.bottom, ctlT: k.top, w: innerWidth };
    });
    check('ui desktop: the card is docked at the right edge, inside the window, clear of header and control bar', g.c.r <= g.w && g.c.l > g.w * 0.6 && g.c.t >= g.headerB && g.c.b <= g.ctlT, JSON.stringify(g.c));
    check('ui desktop: the card does not cover the model (the framing leaves its strip free)', g.m.r <= g.c.l + 2, `model right ${Math.round(g.m.r)}, card left ${Math.round(g.c.l)}`);
    // prev / next, keys, wrap-around
    await page.locator('#hs-panel .card-step[data-dir="next"]').click();
    await settle(page, 300);
    const afterNext = await openId(page);
    await page.keyboard.press('ArrowRight'); await settle(page, 300);
    const afterKey = await openId(page);
    await page.keyboard.press('ArrowLeft'); await settle(page, 300);
    await page.keyboard.press('ArrowLeft'); await settle(page, 300);
    const afterBack = await openId(page);
    await page.locator('#hs-panel .card-step[data-dir="prev"]').click(); await settle(page, 300);
    const wrapped = await openId(page);
    check('ui desktop: next / prev arrows and the left / right keys step through the information points, with wrap-around', afterNext === 'bypass' && afterKey === 'compressor' && afterBack === 'fan' && wrapped === 'exhaust', JSON.stringify({ afterNext, afterKey, afterBack, wrapped }));
    // model facts: only counted, each with the model page as source; none on a card that has no counted fact
    await open(page, 'fan');
    const facts = await page.evaluate(() => ({ title: document.querySelector('#hs-panel .card-specs h4')?.textContent, rows: [...document.querySelectorAll('#hs-panel .card-specs dl div')].map((r) => r.textContent), src: document.querySelector('#hs-panel .card-src')?.href }));
    check('ui desktop: the fan card shows its counted model fact (22 fan blades) labelled as a model fact, with the Sketchfab model page as source', /model facts/i.test(facts.title ?? '') && facts.rows.some((r) => /Fan blades/.test(r) && /22/.test(r)) && /^https:\/\/sketchfab\.com\/3d-models\//.test(facts.src ?? ''), JSON.stringify(facts));
    const spec = await page.evaluate(async () => { const p = await (await fetch('./products/turbofan/product.json')).json(); return { specs: p.specs, credit: p.credit.url, cta: p.cta }; });
    const modelSpecs = spec.specs.filter((s) => s.group !== 'real'), realSpecs = spec.specs.filter((s) => s.group === 'real');
    check('ui desktop: every counted model fact has the credit page as source and states no performance figure', modelSpecs.length > 0 && modelSpecs.every((s) => s.source === spec.credit) && !modelSpecs.some((s) => /thrust|bypass ratio|rpm|kn|lbf/i.test(`${JSON.stringify(s.key)}${s.unit ?? ''}`)));
    check('ui desktop: every real-engine figure sits in its own block and cites a Rolls-Royce or EASA document', realSpecs.length >= 6 && realSpecs.every((s) => /^https:\/\/(www\.rolls-royce\.com|www\.easa\.europa\.eu)\//.test(s.source)));
    const fanBlocks = await page.evaluate(() => [...document.querySelectorAll('#hs-panel .card-specs')].map((b) => ({ real: b.classList.contains('card-specs-real'), title: b.querySelector('h4')?.textContent ?? '' })));
    check('ui desktop: the fan card has a separate "Real engine · Rolls-Royce Trent XWB-84" block after the model facts', fanBlocks.length === 2 && !fanBlocks[0].real && fanBlocks[1].real && /real engine.*Rolls-Royce Trent XWB-84/i.test(fanBlocks[1].title), JSON.stringify(fanBlocks));
    await open(page, 'combustor');
    check('ui desktop: a card without a counted fact shows no model-facts block (nothing invented)', (await page.locator('#hs-panel .card-specs:not(.card-specs-real)').count()) === 0);
    // call to action: href from product.json; the demo target opens an inline note
    await open(page, 'turbine');
    const cta = page.locator('#hs-panel .card-cta');
    const href = await cta.getAttribute('href');
    await cta.click();
    const noteOpen = await page.locator('#hs-panel .card-note').isVisible();
    const noteText = await page.locator('#hs-panel .card-note').innerText();
    await cta.click();
    const noteShut = !(await page.locator('#hs-panel .card-note').isVisible());
    check('ui desktop: the CTA takes its label and href from product.json; the demo href opens a customer-facing inline note (no file names) and closes it again', href === spec.cta.href && (await cta.textContent()) === spec.cta.label.en && noteOpen && noteText.length > 20 && !/demo|json|product\./i.test(noteText) && noteShut, JSON.stringify({ href, noteOpen, noteShut }));
    // copy link: the URL with the hash state lands on the clipboard, a toast confirms
    await page.locator('#hs-panel .card-share').click();
    await page.locator('#share-copy').click();
    await page.waitForTimeout(450);
    const clip = await page.evaluate(() => navigator.clipboard.readText());
    const toast = await page.locator('#toast.on').textContent().catch(() => ''); // innerText would be upper-cased by the CSS
    check('ui desktop: "Copy link to this view" copies the address with the hotspot state and shows "Copied"', /#.*hotspot=turbine/.test(clip) && toast === 'Copied', JSON.stringify({ clip, toast }));
    // Turkish
    await page.locator('#controls .lang button[data-lang="tr"]').click();
    await page.waitForFunction(() => !document.body.classList.contains('lang-swap'), null, { timeout: 4000 });
    await page.locator('#hs-panel .card-share').click();
    await page.locator('#share-copy').click();
    await page.waitForTimeout(450);
    const tr = await page.evaluate(() => ({ cta: document.querySelector('#hs-panel .card-cta')?.textContent, copy: document.querySelector('#hs-panel .card-share')?.textContent, toast: document.getElementById('toast').textContent, specs: document.querySelector('#hs-panel .card-specs h4')?.textContent }));
    check('ui desktop TR: CTA, copy button, facts title and toast are Turkish', tr.cta === 'Teknik bilgi iste' && tr.copy.includes('Paylaş') && tr.toast === 'Kopyalandı' && /Model verileri/.test(tr.specs), JSON.stringify(tr));
    await ctx.close();
  }

  // ================= phones: iPhone 13 and a small Android =================
  for (const [label, vp] of [['iPhone 13 390x844', { width: 390, height: 844 }], ['Android 360x740', { width: 360, height: 740 }]]) {
    const ctx = await newContext({ viewport: vp, deviceScaleFactor: 1, isMobile: true, hasTouch: true, permissions: CLIP });
    const page = await ctx.newPage();
    watch(page);
    await goFree(page);
    const H = vp.height;
    const dock = await page.evaluate(() => {
      const row = [...document.querySelectorAll('#btn-explode, #controls .buttons .btn, #controls .lang button')].filter((b) => b.getBoundingClientRect().width > 0).map((b) => { const r = b.getBoundingClientRect(); return { id: b.id || b.dataset.lang, t: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }; });
      const c = document.getElementById('controls').getBoundingClientRect();
      return { row, h: Math.round(c.height), slider: getComputedStyle(document.querySelector('#controls .slider')).display };
    });
    const tops = dock.row.map((b) => b.t);
    check(`ui ${label}: one compact dock row (all buttons on one line), tools at least 34 x 44 px (nine tools and the language toggle fit one row), slider folded away`, Math.max(...tops) - Math.min(...tops) <= 4 && dock.row.length >= 6 && dock.row.every((b) => b.w >= 33.5 && b.h >= 43.5) && dock.slider === 'none', JSON.stringify(dock));
    check(`ui ${label}: the whole dock (with the airflow legend) is at most 12% of the window height`, dock.h <= H * 0.12, `${dock.h} px of ${H}`);
    // the explode button expands the slider; dragging it explodes
    await page.locator('#btn-explode').tap();
    await page.waitForTimeout(200);
    const sl = await page.evaluate(() => { const r = document.getElementById('explode').getBoundingClientRect(); return { shown: getComputedStyle(document.querySelector('#controls .slider')).display !== 'none', h: Math.round(r.height), expanded: document.getElementById('btn-explode').getAttribute('aria-expanded') }; });
    await page.evaluate(() => { const s = document.getElementById('explode'); s.value = '40'; s.dispatchEvent(new Event('input', { bubbles: true })); });
    await page.waitForTimeout(200);
    const ex = await page.evaluate(() => window.__showcase.explode);
    check(`ui ${label}: the explode button expands the slider (44 px high) and it explodes the model`, sl.shown && sl.h >= 43.5 && sl.expanded === 'true' && Math.abs(ex - 0.4) < 0.02, JSON.stringify({ ...sl, ex }));
    await page.locator('#btn-explode').tap();
    await page.evaluate(() => { const s = document.getElementById('explode'); s.value = '0'; s.dispatchEvent(new Event('input', { bubbles: true })); });
    // legend sits in the bar and gives way to the card
    const legendIn = await page.evaluate(() => { const l = document.getElementById('airflow-legend'); return { inBar: !!l.closest('#controls'), shown: getComputedStyle(l).display !== 'none' && !l.hidden }; });
    check(`ui ${label}: the airflow legend is part of the bar (it does not float over the model)`, legendIn.inBar && legendIn.shown, JSON.stringify(legendIn));
    await open(page, 'fan');
    await page.waitForTimeout(500);
    const card = await page.evaluate(() => {
      const s = document.getElementById('sheet').getBoundingClientRect(), ins = window.__showcase.insets;
      const legend = getComputedStyle(document.getElementById('airflow-legend')).display;
      const btns = [...document.querySelectorAll('#info-detail .card-step, #info-detail .card-actions .btn, #sheet .tabs button')].map((b) => { const r = b.getBoundingClientRect(); return { c: b.className || b.id, w: Math.round(r.width), h: Math.round(r.height) }; });
      return { sheetH: Math.round(innerHeight - s.top), free: innerHeight - ins.top - ins.bottom, legend, btns, h1: document.querySelector('#info-detail h3').textContent };
    });
    check(`ui ${label}: the open sheet is at most 38% of the window height`, card.sheetH <= H * 0.38, `${card.sheetH} px of ${H}`);
    check(`ui ${label}: with the card open the free area for the model is at least 42% of the window height`, card.free >= H * 0.42, `${Math.round(card.free)} px of ${H} (${(card.free / H).toFixed(2)})`);
    check(`ui ${label}: the legend is hidden while a card is open`, card.legend === 'none', card.legend);
    check(`ui ${label}: card arrows, CTA, copy button and sheet tabs are at least 44 px`, card.btns.length >= 5 && card.btns.every((b) => b.w >= 43.5 && b.h >= 43.5), JSON.stringify(card.btns));
    await page.locator('#info-detail .card-step[data-dir="next"]').tap();
    await settle(page, 300);
    const nx = await openId(page);
    await page.locator('#info-detail .card-step[data-dir="prev"]').tap();
    await settle(page, 300);
    check(`ui ${label}: the arrows in the sheet step through the information points`, nx === 'bypass' && (await openId(page)) === 'fan', nx);
    await page.locator('#info-detail .card-cta').tap();
    check(`ui ${label}: the CTA opens the inline note in the sheet`, await page.locator('#info-detail .card-note').isVisible());
    // tour: the step name is never cut off
    const cut = [];
    for (let i = 0; i < 6; i++) {
      await page.evaluate((k) => window.__showcase.tourStart(k), i);
      await page.waitForTimeout(450);
      const n = await page.evaluate(() => { const e = document.getElementById('tour-name'); return { text: e.textContent, cut: e.scrollHeight > e.clientHeight + 1 || e.scrollWidth > e.clientWidth + 1, lines: Math.round(e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight)) }; });
      if (n.cut || !n.text) cut.push(`${i + 1}: ${JSON.stringify(n)}`);
    }
    check(`ui ${label}: the tour header shows every step name in full (no ellipsis)`, cut.length === 0, cut.join(' | '));
    const tourG = await page.evaluate(() => { const t = document.getElementById('tour').getBoundingClientRect(); return { w: t.width, btns: [...document.querySelectorAll('#tour-prev, #tour-next, #tour-exit')].map((b) => Math.min(b.getBoundingClientRect().width, b.getBoundingClientRect().height)), legend: getComputedStyle(document.getElementById('airflow-legend')).display }; });
    check(`ui ${label}: tour arrows and End tour are 44 px, the legend is hidden during the tour`, tourG.btns.every((v) => v >= 43.5) && tourG.legend === 'none', JSON.stringify(tourG));
    await page.evaluate(() => window.__showcase.tourStop());
    check(`ui ${label}: no horizontal overflow`, !(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)));
    await ctx.close();
  }
}
