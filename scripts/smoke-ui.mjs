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
    // call to action: the filled Request a quote button (label from product.json); it opens the request note with product, part and view link
    await open(page, 'turbine');
    const cta = page.locator('#hs-panel .card-cta');
    const ctaLabel = (await cta.textContent()).trim();
    const ctaFilled = await cta.evaluate((el) => getComputedStyle(el).backgroundColor);
    await cta.click();
    await page.waitForTimeout(300);
    const q = await page.evaluate(() => ({ shown: !!document.getElementById('quote')?.classList.contains('open'), text: document.getElementById('quote')?.innerText ?? '' }));
    const req = await page.evaluate(() => window.__showcase.app.quote.request());
    check('ui desktop: the card CTA is a filled button labelled from product.json ("Request a quote"); it opens the request with product, part and view link', ctaLabel === spec.cta.label.en && ctaFilled === 'rgb(20, 82, 52)' && q.shown && /High-bypass turbofan/i.test(q.text) && /Turbine/i.test(q.text) && /hotspot=turbine/.test(req.link) && /Turbine/i.test(req.part) && /turbofan/i.test(req.product), JSON.stringify({ ctaLabel, ctaFilled, q, req: { part: req.part, link: req.link } }));
    await page.keyboard.press('Escape');
    // the header button: one filled accent button, always there on desktop, request carries the state
    const hb = await page.evaluate(() => { const b = document.getElementById('btn-quote'); const r = b.getBoundingClientRect(); const all = [...document.querySelectorAll('#top .top-actions .btn')].map((x) => x.getBoundingClientRect().right); return { text: b.textContent.trim(), bg: getComputedStyle(b).backgroundColor, rightmost: r.right >= Math.max(...all) - 0.5, shown: r.width > 0 }; });
    check('ui desktop: the header has one filled accent "Request a quote" button, right-most', /^Request a quote/.test(hb.text) && hb.bg === 'rgb(20, 82, 52)' && hb.rightmost && hb.shown, JSON.stringify(hb));
    await open(page, 'turbine'); // Esc closed the card with the request note
    // copy link: the URL with the hash state lands on the clipboard, a toast confirms
    await page.locator('#hs-panel .card-viewlink').click();
    await page.locator('#vl-copy').click();
    await page.waitForTimeout(450);
    const clip = await page.evaluate(() => navigator.clipboard.readText());
    const toast = await page.locator('#toast.on').textContent().catch(() => ''); // innerText would be upper-cased by the CSS
    check('ui desktop: "Copy link to this view" copies the address with the hotspot state and shows "Copied"', /#.*hotspot=turbine/.test(clip) && toast === 'Copied', JSON.stringify({ clip, toast }));
    // view modes: a three-way control (Normal / X-ray / Cutaway); "See inside" is one click to X-ray with the airflow on
    await page.keyboard.press('Escape');
    await page.evaluate(() => { const a = window.__showcase.app; a.hotspots.close(); a.rig.setViewMode('normal', true); a.airflow.set(false); });
    await page.waitForTimeout(600);
    const vm0 = await page.evaluate(() => ({ segs: [...document.querySelectorAll('#view-seg .view-seg [data-view]')].map((b) => `${b.dataset.view}:${b.textContent.trim()}:${b.getAttribute('aria-pressed')}`).join(), inside: !!document.getElementById('btn-inside'), air: window.__showcase.airflow.on, tip: document.querySelector('#view-seg [data-view="xray"]')?.title ?? '' }));
    check('ui desktop: view mode is one 3-way control in Normal with airflow off; See inside is merged into it (no separate button, the X-ray segment carries the see-through tip)', vm0.segs === 'normal:Normal:true,xray:X-ray:false,casingoff:Casing off:false' && !vm0.inside && !vm0.air && /through the casing/i.test(vm0.tip), JSON.stringify(vm0));
    await page.locator('#view-seg [data-view="xray"]').click();
    await page.waitForFunction(() => window.__showcase.viewMode === 'xray', null, { timeout: 6000 }).catch(() => {});
    await page.waitForFunction(() => /view=xray/.test(location.hash), null, { timeout: 3000 }).catch(() => {});
    const vm1 = await page.evaluate(() => ({ v: window.__showcase.viewMode, hash: location.hash }));
    check('ui desktop: the X-ray segment switches the view; the hash carries it', vm1.v === 'xray' && /view=xray/.test(vm1.hash), JSON.stringify(vm1));
    await page.locator('#view-seg [data-view="casingoff"]').click();
    await page.waitForFunction(() => window.__showcase.viewMode === 'casingoff', null, { timeout: 4000 }).catch(() => {});
    const vm2 = await page.evaluate(() => window.__showcase.viewMode);
    await page.locator('#view-seg [data-view="normal"]').click();
    await page.waitForFunction(() => window.__showcase.viewMode === 'normal', null, { timeout: 4000 }).catch(() => {});
    check('ui desktop: the segments switch directly (Cutaway, back to Normal) without cycling', vm2 === 'casingoff' && (await page.evaluate(() => window.__showcase.viewMode)) === 'normal');
    // desktop Share keeps the QR code; hotspots have accessible names (hover/focus tooltip) and a focus ring; the parts-list rows are in the Tab order
    await page.locator('#btn-viewlink').click();
    await page.waitForTimeout(700);
    check('ui desktop: Share shows the QR code on a large screen', await page.evaluate(() => { const q = document.getElementById('vl-qr'); return q.getBoundingClientRect().width > 100 && !!q.innerHTML; }));
    await page.keyboard.press('Escape');
    await page.evaluate(() => window.__showcase.hotspots.close());
    await page.waitForTimeout(300);
    const dots = await page.evaluate(() => [...document.querySelectorAll('.hs-dot')].map((d) => ({ label: d.getAttribute('aria-label'), name: d.dataset.name, tab: d.tabIndex })));
    check('ui desktop: every hotspot dot has an accessible name (n. Title) and the same name for its hover and focus tooltip', dots.length === 6 && dots.every((d) => /^\d\. .{3,}/.test(d.label ?? '') && d.name && d.label.endsWith(d.name) && d.tab >= 0), JSON.stringify(dots));
    await page.locator('.hs-dot').first().focus();
    await page.keyboard.press('Shift+Tab'); await page.keyboard.press('Tab');
    await page.waitForTimeout(350);
    const ring = await page.evaluate(() => { const d = document.activeElement; const cs = getComputedStyle(d), tip = getComputedStyle(d, '::after'); return { is: d.classList.contains('hs-dot'), outline: cs.outlineStyle, w: parseFloat(cs.outlineWidth), tip: tip.opacity }; });
    check('ui desktop: a keyboard-focused hotspot has a visible focus ring and shows its name', ring.is && ring.outline !== 'none' && ring.w >= 2 && ring.tip === '1', JSON.stringify(ring));
    await page.locator('body').click({ position: { x: 700, y: 700 } }).catch(() => {});
    const rows = await page.evaluate(() => { const bs = [...document.querySelectorAll('#parts-panel .panel-wrap button')].filter((b) => b.getBoundingClientRect().width > 0); return { n: bs.length, native: bs.every((b) => b.tagName === 'BUTTON' && b.tabIndex >= 0) }; });
    const reached = new Set();
    await page.locator('#parts-panel .panel-wrap button').first().focus();
    for (let i = 0; i < rows.n + 4; i++) { const id = await page.evaluate(() => { const a = document.activeElement; if (!a.closest('#parts-panel .panel-wrap')) return null; a.dataset.tabSeen = '1'; return 1; }); if (id) reached.add(i); await page.keyboard.press('Tab'); }
    const reach = await page.evaluate(() => [...document.querySelectorAll('#parts-panel .panel-wrap button')].filter((b) => b.getBoundingClientRect().height > 2 && getComputedStyle(b).visibility !== 'hidden' && !b.closest('[inert], [hidden]') && !b.dataset.tabSeen).map((b) => b.className + ':' + b.textContent.trim().slice(0, 12)));
    check('ui desktop: the parts-list rows are native buttons and Tab reaches them', rows.n >= 6 && rows.native && reach.length === 0, JSON.stringify({ rows, unreached: reach }));
    await open(page, 'turbine');
    // Turkish
    await page.locator('.lang:not(.intro-lang) button[data-lang="tr"]').click();
    await page.waitForFunction(() => !document.body.classList.contains('lang-swap'), null, { timeout: 4000 });
    await page.locator('#hs-panel .card-viewlink').click();
    await page.locator('#vl-copy').click();
    await page.waitForTimeout(450);
    const tr = await page.evaluate(() => ({ cta: document.querySelector('#hs-panel .card-cta')?.textContent, copy: document.querySelector('#hs-panel .card-viewlink')?.getAttribute('aria-label'), toast: document.getElementById('toast').textContent, specs: document.querySelector('#hs-panel .card-specs h4')?.textContent }));
    check('ui desktop TR: CTA, copy button, facts title and toast are Turkish', tr.cta === 'Teklif iste' && tr.copy.includes('Paylaş') && tr.toast === 'Kopyalandı' && /Model verileri/.test(tr.specs), JSON.stringify(tr));
    await ctx.close();
  }

  // ================= deep links keep their mode; the bottom hint is remembered =================
  {
    const ctx = await newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    watch(page);
    await page.goto(`${url}#view=casingoff&airflow=1`); await ready(page); await page.waitForTimeout(900);
    const dl = await page.evaluate(() => ({ v: window.__showcase.viewMode, air: window.__showcase.airflow.on, pressed: document.querySelector('#view-seg [data-view="casingoff"]').getAttribute('aria-pressed') }));
    check('ui: a deep link with a view mode and airflow keeps working with the 3-way control', dl.v === 'casingoff' && dl.air && dl.pressed === 'true', JSON.stringify(dl));
    await page.goto(url); await ready(page); await page.evaluate(() => localStorage.removeItem('showroom.hint.done')); await page.reload(); await ready(page);
    await page.locator('#btn-inspect').click(); await settle(page, 600);
    const h0 = await page.evaluate(() => document.body.dataset.hint);
    await page.mouse.move(700, 420); await page.mouse.down(); await page.mouse.move(780, 450, { steps: 8 }); await page.mouse.up();
    await page.waitForTimeout(900);
    const h1 = await page.evaluate(() => ({ hint: document.body.dataset.hint, stored: localStorage.getItem('showroom.hint.done') }));
    await page.reload(); await ready(page); await page.locator('#btn-inspect').click(); await page.waitForTimeout(1500);
    const h2 = await page.evaluate(() => document.body.dataset.hint);
    check('ui: the bottom hint fades after the first drag and stays away on the next visit (localStorage)', h0 === 'on' && h1.hint !== 'on' && !!h1.stored && h2 !== 'on', JSON.stringify({ h0, h1, h2 }));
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
      const row = [...document.querySelectorAll('#btn-explode, #controls .buttons .btn')].filter((b) => b.getBoundingClientRect().width > 0).map((b) => { const r = b.getBoundingClientRect(); return { id: b.id, l: Math.round(r.left), t: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), lbl: b.querySelector('.lbl')?.textContent.trim() }; });
      const c = document.getElementById('controls').getBoundingClientRect();
      row.sort((a, b) => a.l - b.l);
      return { row, h: Math.round(c.height), slider: getComputedStyle(document.querySelector('#controls .slider')).display, hdr: [...document.querySelectorAll('#top .top-actions .btn')].filter((b) => b.getBoundingClientRect().width > 0).map((b) => b.id) };
    });
    const tops = dock.row.map((b) => b.t);
    check(`ui ${label}: the dock is one row of at most five labelled buttons plus More (Explode, View, Dims, Tour, More), each at least 44 px high, slider folded away`, Math.max(...tops) - Math.min(...tops) <= 4 && dock.row.length === 5 && dock.row.every((b) => b.w >= 50 && b.h >= 43.5 && b.lbl) && dock.row.map((b) => b.id).join() === 'btn-explode,btn-viewmenu,btn-dims,btn-tour,btn-more' && dock.slider === 'none', JSON.stringify(dock));
    check(`ui ${label}: the header shows Share and Quote (no embed icon, no About, no Help icon: Help & about lives in More)`, dock.hdr.includes('btn-viewlink') && dock.hdr.includes('btn-quote') && !dock.hdr.includes('btn-embed') && !dock.hdr.includes('btn-about') && !dock.hdr.includes('btn-help'), dock.hdr.join());
    check(`ui ${label}: the whole dock is at most 12% of the window height`, dock.h <= H * 0.12, `${dock.h} px of ${H}`);
    // Explode swaps the dock in place to a full-width 0-100 % scrub with a Done button
    await page.locator('#btn-explode').tap();
    await page.waitForTimeout(250);
    const sl = await page.evaluate(() => { const r = document.getElementById('explode').getBoundingClientRect(), c = document.getElementById('controls').getBoundingClientRect(), d = document.getElementById('btn-panel-done').getBoundingClientRect(); return { shown: getComputedStyle(document.querySelector('#controls .slider')).display !== 'none', h: Math.round(r.height), wFrac: +(r.width / c.width).toFixed(2), done: d.width > 0, panel: document.getElementById('controls').dataset.panel, ctlH: Math.round(c.height) }; });
    await page.evaluate(() => { const s = document.getElementById('explode'); s.value = '40'; s.dispatchEvent(new Event('input', { bubbles: true })); });
    await page.waitForTimeout(200);
    const ex = await page.evaluate(() => window.__showcase.explode);
    check(`ui ${label}: Explode swaps the dock in place to a wide scrub slider (44 px high) with Done, and it explodes the model`, sl.shown && sl.h >= 43.5 && sl.wFrac > 0.5 && sl.done && sl.panel === 'explode' && sl.ctlH <= dock.h + 6 && Math.abs(ex - 0.4) < 0.02, JSON.stringify({ ...sl, ex }));
    await page.locator('#btn-panel-done').tap();
    await page.evaluate(() => { const s = document.getElementById('explode'); s.value = '0'; s.dispatchEvent(new Event('input', { bubbles: true })); });
    await page.waitForTimeout(250);
    // View: the three-way control; More: Embed, language and the rest
    await page.locator('#btn-viewmenu').tap();
    await page.waitForTimeout(250);
    const seg = await page.evaluate(() => [...document.querySelectorAll('#view-seg [data-view]')].map((b) => ({ v: b.dataset.view, t: b.textContent.trim(), w: Math.round(b.getBoundingClientRect().width), h: Math.round(b.getBoundingClientRect().height) })));
    await page.locator('#view-seg [data-view="xray"]').tap();
    await page.waitForFunction(() => window.__showcase.viewMode === 'xray', null, { timeout: 4000 });
    await page.locator('#btn-panel-done').tap();
    await page.waitForTimeout(250);
    check(`ui ${label}: View opens Normal / X-ray / Cutaway as three segments and a tap switches the mode`, seg.map((b) => b.t).join('|') === 'Normal|X-ray|Casing off' && seg.every((b) => b.w >= 70 && b.h >= 43.5) && (await page.evaluate(() => window.__showcase.viewMode)) === 'xray', JSON.stringify(seg));
    await page.evaluate(() => window.__showcase.rig.setViewMode('normal', true));
    await page.locator('#btn-more').tap();
    await page.waitForTimeout(250);
    const more = await page.evaluate(() => { const p = document.getElementById('more-panel'); return { shown: !p.hidden && getComputedStyle(p).display !== 'none', items: [...p.querySelectorAll('.btn, .lang button')].filter((b) => b.getBoundingClientRect().width > 0).map((b) => (b.querySelector('.lbl')?.textContent ?? b.textContent).trim()) }; });
    check(`ui ${label}: More holds Help & about, the language switch and the other tools, all labelled`, more.shown && more.items.includes('Help & about') && more.items.includes('EN') && more.items.includes('TR') && more.items.includes('Airflow') && more.items.every(Boolean), JSON.stringify(more));
    await page.locator('#btn-more').tap();
    await page.waitForTimeout(250);
    await page.evaluate(() => window.__showcase.app.airflow.set(true));
    await page.waitForTimeout(1500);
    // legend sits in the bar and gives way to the card
    const legendIn = await page.evaluate(() => { const l = document.getElementById('airflow-legend'); return { inBar: !!l.closest('#controls'), shown: getComputedStyle(l).display !== 'none' && !l.hidden }; });
    check(`ui ${label}: the airflow legend is part of the bar (it does not float over the model)`, legendIn.inBar && legendIn.shown, JSON.stringify(legendIn));
    await open(page, 'fan');
    await page.waitForTimeout(700);
    const card = await page.evaluate(() => {
      const s = document.getElementById('sheet').getBoundingClientRect(), ins = window.__showcase.insets;
      const legend = getComputedStyle(document.getElementById('airflow-legend')).display;
      const btns = [...document.querySelectorAll('#info-detail .card-step, #info-detail .card-actions .btn, #sheet .tabs button')].map((b) => { const r = b.getBoundingClientRect(); return { c: b.className || b.id, w: Math.round(r.width), h: Math.round(r.height) }; });
      return { sheetH: Math.round(innerHeight - s.top), free: innerHeight - ins.top - ins.bottom, legend, btns, h1: document.querySelector('#info-detail h3').textContent };
    });
    check(`ui ${label}: a selection auto-opens the sheet to a peek of 30-38% of the window height`, (await page.evaluate(() => window.__showcase.sheetSnap)) === 'peek' && card.sheetH >= H * 0.28 && card.sheetH <= H * 0.38, `${card.sheetH} px of ${H}`);
    check(`ui ${label}: with the card open the free area for the model is at least 42% of the window height`, card.free >= H * 0.42, `${Math.round(card.free)} px of ${H} (${(card.free / H).toFixed(2)})`);
    check(`ui ${label}: the legend is hidden while a card is open`, card.legend === 'none', card.legend);
    check(`ui ${label}: card arrows, request button, share icon and sheet tabs are at least 44 px`, card.btns.length >= 5 && card.btns.filter((b) => b.w > 0).every((b) => b.w >= 43.5 && b.h >= 43.5), JSON.stringify(card.btns));
    await page.locator('#info-detail .card-step[data-dir="next"]').tap();
    await settle(page, 300);
    const nx = await openId(page);
    await page.locator('#info-detail .card-step[data-dir="prev"]').tap();
    await settle(page, 300);
    check(`ui ${label}: the arrows in the sheet step through the information points`, nx === 'bypass' && (await openId(page)) === 'fan', nx);
    // the peek shows the name, two lines and the request button; the other hotspots step aside; the handle expands it
    const pk = await page.evaluate(() => { const b = document.querySelector('#info-detail .card-cta').getBoundingClientRect(), p = document.getElementById('info-body'), sh = document.getElementById('sheet').getBoundingClientRect(); const lh = parseFloat(getComputedStyle(p).lineHeight); return { ctaIn: b.bottom <= innerHeight && b.top >= sh.top, lines: Math.round(p.getBoundingClientRect().height / lh), name: document.querySelector('#info-detail h3').textContent, others: [...document.querySelectorAll('.hs-dot:not(.active)')].every((d) => getComputedStyle(d).opacity === '0') }; });
    check(`ui ${label}: the peek shows the part name, at most three lines of text and the request button; the other hotspots are hidden`, pk.ctaIn && pk.lines <= 3 && pk.name.length > 2 && pk.others, JSON.stringify(pk));
    await page.locator('#sheet-handle').tap();
    await page.waitForTimeout(600);
    const full = await page.evaluate(() => ({ snap: window.__showcase.sheetSnap, h: innerHeight - document.getElementById('sheet').getBoundingClientRect().top }));
    check(`ui ${label}: the drag handle expands the peek to the full sheet and a second tap folds it back`, full.snap === 'full' && full.h > H * 0.5, JSON.stringify(full));
    await page.locator('#sheet-handle').tap();
    await page.waitForTimeout(500);
    await page.locator('#info-detail .card-cta').tap();
    await page.waitForTimeout(400);
    const pq = await page.evaluate(async () => { const q = document.getElementById('quote'); return { shown: q.classList.contains('open'), text: q.innerText, link: (await window.__showcase.app.quote.request()).link }; });
    check(`ui ${label}: the request carries the product, the selected part and the view link`, pq.shown && /Fan/i.test(pq.text) && /hotspot=fan/.test(pq.link), JSON.stringify(pq));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    // Share is a bottom sheet with no QR code on a phone; Help shows the touch branch; no hotspot dot is cut off by the screen edge
    await page.evaluate(() => window.__showcase.hotspots.close());
    await page.waitForTimeout(500);
    await page.locator('#btn-viewlink').tap();
    await page.waitForTimeout(600);
    const shr = await page.evaluate(() => { const e = document.getElementById('viewlink'), r = e.getBoundingClientRect(), q = document.getElementById('vl-qr'); return { open: e.classList.contains('open'), bottomSheet: Math.abs(r.bottom - innerHeight) < 2 && r.left <= 1 && r.right >= innerWidth - 1, qrShown: q.getBoundingClientRect().width > 0 && !!q.innerHTML, close: !!e.querySelector('.pop-x') && e.querySelector('.pop-x').getBoundingClientRect().width >= 40 }; });
    check(`ui ${label}: Share opens as a bottom sheet (full width, at the bottom, a close button) and shows no QR code`, shr.open && shr.bottomSheet && !shr.qrShown && shr.close, JSON.stringify(shr));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
    await page.locator('#btn-more').tap();
    await page.waitForTimeout(250);
    await page.locator('#btn-help-more').tap();
    await page.waitForTimeout(400);
    const hp = await page.evaluate(() => { const vis = (s) => [...document.querySelectorAll(`#help ${s}`)].some((n) => n.getBoundingClientRect().width > 0); const first = [...document.querySelectorAll('#help [data-help]')].find((n) => n.getBoundingClientRect().width > 0); return { touch: vis('[data-help="touch"]'), mouse: vis('[data-help="mouse"]'), coarse: matchMedia('(pointer: coarse)').matches, first: first?.dataset.help }; });
    check(`ui ${label}: Help & about, opened from More, shows the touch gestures first and hides the mouse-only rows on a touch screen`, hp.touch && !hp.mouse && hp.first === 'touch', JSON.stringify(hp));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    const edge = await page.evaluate(() => [...document.querySelectorAll('.hs-dot')].filter((d) => getComputedStyle(d).visibility !== 'hidden' && d.getBoundingClientRect().width > 0).map((d) => { const r = d.getBoundingClientRect(); return { n: d.textContent, l: Math.round(r.left), r: Math.round(innerWidth - r.right), t: Math.round(r.top) }; }).filter((d) => d.l < 4 || d.r < 4 || d.t < 4));
    check(`ui ${label}: no hotspot dot is cut off by a screen edge`, edge.length === 0, JSON.stringify(edge));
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
    check(`ui ${label}: tour arrows and End tour are 44 px, the airflow legend (when on) rides above the tour bar`, tourG.btns.every((v) => v >= 43.5) && (tourG.legend === 'none' || tourG.legend === 'flex'), JSON.stringify(tourG));
    await page.evaluate(() => window.__showcase.tourStop());
    check(`ui ${label}: no horizontal overflow`, !(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)));
    await ctx.close();
  }
}
