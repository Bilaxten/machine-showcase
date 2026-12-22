// Fit checks: the defects of "looks fine on my screen, but ..." that a layout test with fixed numbers misses. At 360, 390, 820 and 1280 px, in English and Turkish,
// over the states a visitor really reaches (free view, Help menu, Share, product menu, More, part card, tour step, Configure, the Factory scene), it asserts:
//   1. no visible control has clipped or ellipsised label text (text cut by its own box or a clipping parent, text-overflow, line-clamp, past the window edge);
//   2. the title (plain text, the product chips sit under it) has at most two lines and no word is broken across lines (and no short label such as "5.5 kW" wraps);
//   3. no button that should show a text label is empty (its label exists but is not rendered), except the known icon-only buttons;
//   4. the credit line is readable: no line of it is covered by the dock, the sheet or anything else, and none leaves the window.
// Run alone: SMOKE_ONLY=fit node scripts/smoke.mjs   (BROWSER=webkit for Safari's engine). Hooked into scripts/smoke.mjs by one line.

/** Runs in the page. Returns the offenders of the four checks for what is on screen right now. */
function audit() {
  const vw = innerWidth, vh = innerHeight;
  const shown = (el) => {
    for (let e = el; e && e !== document.documentElement; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (e.hidden || cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) < 0.05) return false;
    }
    return true;
  };
  const name = (el) => `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${typeof el.className === 'string' && el.className ? `.${el.className.trim().split(/\s+/)[0]}` : ''}`;
  const textNodes = (root) => {
    const out = [];
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) if (n.textContent.trim() && shown(n.parentElement)) out.push(n);
    return out;
  };
  const rangeRect = (n) => { const r = document.createRange(); r.selectNodeContents(n); return r.getBoundingClientRect(); };
  const inView = (r) => r.width > 0 && r.height > 0 && r.right > 0 && r.left < vw && r.bottom > 0 && r.top < vh;
  /** Words that are broken across lines, and the number of lines of a text node. */
  const lines = (n) => {
    const r = document.createRange(); r.selectNodeContents(n);
    const tops = new Set([...r.getClientRects()].filter((x) => x.width > 0).map((x) => Math.round(x.top / 3)));
    return tops.size;
  };
  const brokenWords = (n) => {
    const out = [];
    const re = /\S+/g; const t = n.textContent;
    for (let m = re.exec(t); m; m = re.exec(t)) {
      const r = document.createRange(); r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length);
      const tops = new Set([...r.getClientRects()].filter((x) => x.width > 0).map((x) => Math.round(x.top / 3)));
      if (tops.size > 1) out.push(m[0]);
    }
    return out;
  };

  const CONTROL = 'button, a[href], [role="tab"], [role="menuitem"], [role="menuitemradio"], label, summary, .btn, #tour-name, .t-name, .pm-name, .cfg-label, .cfg-summary';
  const clipped = [], broken = [], empty = [], wrapped = [];
  const seen = new Set();
  for (const c of document.querySelectorAll(CONTROL)) {
    if (!shown(c)) continue;
    const cr = c.getBoundingClientRect();
    if (!inView(cr)) continue;
    // 1a: text-overflow and line-clamp that really cut something
    for (const el of [c, ...c.querySelectorAll('*')]) {
      if (!shown(el) || seen.has(el)) continue;
      seen.add(el);
      const cs = getComputedStyle(el);
      if (cs.textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth + 1) clipped.push(`${name(el)} ellipsis "${el.textContent.trim().slice(0, 30)}"`);
      const clamp = cs.webkitLineClamp || cs.getPropertyValue('-webkit-line-clamp');
      if (clamp && clamp !== 'none' && el.scrollHeight > el.clientHeight + 1) clipped.push(`${name(el)} clamp "${el.textContent.trim().slice(0, 30)}"`);
    }
    // 1b: each text node against the clipping ancestors and the window
    for (const n of textNodes(c)) {
      const tr = rangeRect(n);
      if (!inView(tr)) continue;
      const label = n.textContent.trim().slice(0, 30);
      if (tr.right > vw + 1 || tr.left < -1) { clipped.push(`${name(n.parentElement)} past the window edge "${label}"`); continue; }
      let scrolledAway = false;
      for (let a = n.parentElement; a && a !== document.documentElement; a = a.parentElement) {
        const cs = getComputedStyle(a);
        const ar = a.getBoundingClientRect();
        const scrollX = cs.overflowX === 'auto' || cs.overflowX === 'scroll', scrollY = cs.overflowY === 'auto' || cs.overflowY === 'scroll';
        const clipX = cs.overflowX !== 'visible', clipY = cs.overflowY !== 'visible';
        if (clipX) {
          if (tr.right > ar.right + 1.5 || tr.left < ar.left - 1.5) { if (scrollX) scrolledAway = true; else clipped.push(`${name(n.parentElement)} cut by ${name(a)} (x) "${label}"`); break; }
        }
        if (clipY) {
          if (tr.bottom > ar.bottom + 1.5 || tr.top < ar.top - 1.5) { if (scrollY) scrolledAway = true; else clipped.push(`${name(n.parentElement)} cut by ${name(a)} (y) "${label}"`); break; }
        }
        if (scrollX || scrollY) break;
      }
      if (scrolledAway) continue;
      // 2: words are never broken; a short label (an option such as "5.5 kW") does not wrap at all
      const bw = brokenWords(n);
      if (bw.length) broken.push(`${name(n.parentElement)}: ${bw.join(', ')}`);
      else if (n.textContent.trim().length <= 8 && /\s/.test(n.textContent.trim()) && lines(n) > 1) wrapped.push(`${name(n.parentElement)} "${n.textContent.trim()}"`);
    }
  }

  // 2: the title
  const t = document.querySelector('#title .t-name');
  const title = { text: t?.textContent ?? '', lines: 0, broken: [] };
  if (t && shown(t)) for (const n of textNodes(t)) { title.lines = Math.max(title.lines, lines(n)); title.broken.push(...brokenWords(n)); }

  // 3: a button that should show text but shows none. Icon-only buttons are listed; everything else with a label must render it
  const ICON_ONLY = '.icon-btn, .icon-only, #sheet-handle, .top-actions .btn, #tour button, .hs-dot, .card-viewlink, .pop-x, .help-x, .cfg-x, .cat-toggle, .row-toggle, #part-list .sub-btn, .tech-toggle, #tour-prev, #tour-next, #tour-exit, .hs-x, .card-close, .collapse';
  for (const b of document.querySelectorAll('button, [role="tab"]')) {
    if (!shown(b) || !inView(b.getBoundingClientRect()) || b.matches(ICON_ONLY)) continue;
    // only where the design names every control: the menus, sheets, panels and cards, and the dock where it has labels (a phone, an iPad); the desktop dock keeps some icon-only tools on purpose
    if (!b.closest('#help, #viewlink, #more-panel, #product-menu, #cfg-panel, #sheet, #hs-panel, #quote, #about, .popover') && !(b.closest('#controls') && (matchMedia('(max-width: 720px)').matches || matchMedia('(min-width: 721px) and (max-width: 1179px) and (pointer: coarse)').matches))) continue;
    const hasText = textNodes(b).some((n) => rangeRect(n).width > 0);
    if (!hasText) empty.push(`${name(b)} (aria-label "${b.getAttribute('aria-label') ?? ''}")`);
  }

  // 4: the credit
  const credit = document.getElementById('credit');
  const creditProblems = [];
  if (credit && shown(credit)) {
    const dock = document.getElementById('controls');
    const dr = dock && shown(dock) ? dock.getBoundingClientRect() : null;
    for (const n of textNodes(credit)) {
      const r = document.createRange(); r.selectNodeContents(n);
      for (const lr of r.getClientRects()) {
        if (lr.width <= 0 || !inView(lr)) continue;
        if (lr.right > vw + 1 || lr.left < -1 || lr.bottom > vh + 1) creditProblems.push(`outside the window "${n.textContent.trim().slice(0, 24)}"`);
        if (dr && lr.right > dr.left && lr.left < dr.right && lr.bottom > dr.top + 0.5 && lr.top < dr.bottom - 0.5) creditProblems.push(`under the dock "${n.textContent.trim().slice(0, 24)}"`);
        const hit = document.elementFromPoint(Math.min(vw - 1, Math.max(0, lr.left + lr.width / 2)), Math.min(vh - 1, Math.max(0, lr.top + lr.height / 2)));
        if (hit && !credit.contains(hit)) creditProblems.push(`covered by ${name(hit)} "${n.textContent.trim().slice(0, 24)}"`);
      }
    }
  }
  return { clipped: [...new Set(clipped)], broken: [...new Set(broken)], wrapped: [...new Set(wrapped)], empty: [...new Set(empty)], title, credit: [...new Set(creditProblems)] };
}

export async function smokeFit({ newContext, check, url, ready, settle, watch }) {
  const SIZES = [
    { id: 360, w: 360, h: 740, touch: true },
    { id: 390, w: 390, h: 844, touch: true },
    { id: 820, w: 820, h: 1180, touch: true },
    { id: 1280, w: 1280, h: 720, touch: false },
  ];
  const free = (p) => p.waitForFunction(() => document.body.dataset.mode === 'free' && !window.__showcase.busy, null, { timeout: 30000 });
  const clickAny = async (p, sels) => {
    for (const s of sels) {
      const loc = p.locator(s).first();
      if (await loc.count() && await loc.isVisible().catch(() => false)) { await loc.click({ timeout: 4000 }).catch(() => {}); return s; }
    }
    return false;
  };

  // one cell = one size in one language; every state of it runs in one browser context, the cells of a language run side by side
  const cell = async (sz, lang) => {
    const found = [];
    const ctx = await newContext({ viewport: { width: sz.w, height: sz.h }, deviceScaleFactor: 1, isMobile: sz.touch, hasTouch: sz.touch, locale: lang === 'tr' ? 'tr-TR' : 'en-US' });
    const open = async (q = '') => {
      const page = await ctx.newPage(); watch(page);
      await page.goto(`${url}${q}#lang=${lang}`, { waitUntil: 'domcontentloaded', timeout: 90000 });
      await ready(page);
      return page;
    };
    const look = async (page, state, wait = 700) => {
      await page.waitForTimeout(wait);
      const r = await page.evaluate(audit);
      found.push({ state, ...r });
    };
    const esc = async (page) => { await page.keyboard.press('Escape'); await page.waitForTimeout(450); };

    // the turbofan: the long title
    let page = await open();
    await page.click('#btn-inspect'); await free(page); await page.waitForTimeout(1800);
    await look(page, 'free');
    await page.evaluate(() => window.__showcase.app.hotspots.open('compressor')); await page.waitForTimeout(2200);
    await look(page, 'part card');
    await page.evaluate(() => window.__showcase.app.hotspots.close()); await page.waitForTimeout(600);
    // the product switch is the chip row under the title now (looked at with every other state of the page); no menu to open
    if (await clickAny(page, ['#btn-viewlink'])) { await look(page, 'share', 500); await esc(page); }
    if (await clickAny(page, ['#btn-help'])) { await look(page, 'help menu', 500); await esc(page); }
    else if (sz.touch && sz.w < 720 && await clickAny(page, ['#btn-more'])) {
      await look(page, 'more', 500);
      if (await clickAny(page, ['#btn-help-more'])) { await look(page, 'help menu (from More)', 500); await esc(page); }
      await clickAny(page, ['#btn-panel-done']); await page.waitForTimeout(300);
    }
    await page.evaluate(() => window.__showcase.tourStart(3)); await page.waitForTimeout(3800);
    await look(page, 'tour step');
    await page.close();

    // the pump: Configure, then the Factory scene with its second credit
    page = await open('?product=pump-set');
    await page.click('#btn-inspect'); await free(page); await page.waitForTimeout(1500);
    await look(page, 'pump free');
    const cfg = await clickAny(page, sz.w < 720 ? ['#tab-configure', '#btn-configure', '#btn-more'] : ['#tab-configure', '#ptab-cfg-0', '#btn-configure']);
    if (cfg === '#btn-more') await clickAny(page, ['#btn-configure']);
    await page.waitForTimeout(900);
    await look(page, 'configure');
    await page.keyboard.press('Escape'); await clickAny(page, ['#btn-panel-done']); await page.waitForTimeout(400);
    await page.evaluate(() => { void window.__showcase.app.environment.set('factory'); });
    await page.waitForFunction(() => window.__showcase.app.environment.roomVisibility > 0.99, null, { timeout: 40000 }).catch(() => {});
    await look(page, 'factory', 2200);
    await ctx.close();
    return found;
  };

  for (const lang of ['en', 'tr']) {
    const cells = await Promise.all(SIZES.map(async (sz) => ({ sz, found: await cell(sz, lang).catch((e) => [{ state: 'cell failed', clipped: [String(e).slice(0, 160)], broken: [], wrapped: [], empty: [], title: { lines: 0, broken: [] }, credit: [] }]) })));
    const L = lang.toUpperCase();
    const list = (pick) => cells.flatMap(({ sz, found }) => found.flatMap((f) => pick(f).map((x) => `${sz.id}/${f.state}: ${x}`)));
    check(`fit ${L}: no visible control has clipped or ellipsised label text (360, 390, 820, 1280 px)`, list((f) => f.clipped).length === 0, list((f) => f.clipped).slice(0, 8).join(' | '));
    check(`fit ${L}: the title has at most two lines and no word is broken (anywhere), and a short option label never wraps`,
      cells.every(({ found }) => found.every((f) => f.title.lines <= 2 && f.title.broken.length === 0)) && list((f) => f.broken).length === 0 && list((f) => f.wrapped).length === 0,
      JSON.stringify({ titles: cells.map(({ sz, found }) => [sz.id, found[0]?.title.text, found[0]?.title.lines]), broken: list((f) => f.broken).slice(0, 5), wrapped: list((f) => f.wrapped).slice(0, 5) }));
    check(`fit ${L}: no button that should have a text label is empty`, list((f) => f.empty).length === 0, list((f) => f.empty).slice(0, 8).join(' | '));
    check(`fit ${L}: the credit is readable and clear of the dock (both credits in the Factory)`, list((f) => f.credit).length === 0 && cells.every(({ found }) => found.some((f) => f.state === 'factory')), list((f) => f.credit).slice(0, 6).join(' | '));
  }
}
