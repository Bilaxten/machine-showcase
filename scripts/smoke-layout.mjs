import { fileURLToPath } from 'node:url';
// Smoke checks for the layout polish: tablet portrait (the TR switch is reachable), phone landscape (intro text, header and card fit),
// the parts accordion, focus after card steps, the tour bar vs the dock and the dimension caption, the toast vs the airflow legend,
// Turkish uppercase of technical words, large screens, 200 % zoom. Hooked into scripts/smoke.mjs; Chromium only.
// SMOKE_ONLY=layout re-runs just this file's checks.
export async function smokeLayout({ newContext, check, url, ready, settle: settleHard, watch }) {
  // the machine may be loaded: a camera flight that outlasts the wait is not what these checks are about
  const settle = (page, extra) => settleHard(page, extra).catch(() => page.waitForTimeout(extra ?? 700));
  const go = async (page, hash = '') => { await page.goto(url + hash); await page.waitForFunction(() => document.body.dataset.state === 'ready' && window.__showcase?.triangles > 0, null, { timeout: 45000 }); await page.waitForTimeout(900); };
  const free = async (page) => { await page.locator('#btn-inspect').click(); await settle(page, 700); };
  const box = (sel) => `(() => { const r = document.querySelector(${JSON.stringify(sel)})?.getBoundingClientRect(); return r ? { l: r.left, t: r.top, r: r.right, b: r.bottom } : null; })()`;
  const overlap = (a, b) => !!a && !!b && a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5;

  // ================= tablets, portrait and landscape: nothing clipped, TR reachable =================
  for (const [w, h] of [[768, 1024], [820, 1180], [1024, 768]]) for (const lang of ['en', 'tr']) {
    const ctx = await newContext({ viewport: { width: w, height: h }, hasTouch: true });
    const page = await ctx.newPage();
    watch(page);
    await go(page, lang === 'tr' ? '#lang=tr' : '');
    await free(page);
    const g = await page.evaluate(() => {
      const r = (s) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom }; };
      const lines = (() => { const t = document.getElementById('title'); return Math.round(t.getBoundingClientRect().height / parseFloat(getComputedStyle(t).lineHeight)); })();
      const other = document.querySelector('.lang:not(.intro-lang) button[data-lang="' + (document.documentElement.lang === 'tr' ? 'en' : 'tr') + '"]');
      const o = other.getBoundingClientRect(), hit = document.elementFromPoint(o.left + o.width / 2, o.top + o.height / 2);
      return { title: r('#title'), credit: r('#credit'), panel: r('#parts-panel'), controls: r('#controls'), other: { l: o.left, r: o.right, t: o.top, b: o.bottom, onTop: hit === other, inside: o.left >= 0 && o.right <= innerWidth }, lines, sw: document.documentElement.scrollWidth, vw: innerWidth };
    });
    const tag = `ui tablet ${w}x${h} ${lang}`;
    check(`${tag}: the other language button is fully inside the window and on top (reachable)`, g.other.inside && g.other.onTop, JSON.stringify(g.other));
    check(`${tag}: the title (the product name only) takes at most 2 lines, the parts panel starts below it, and the credit is one small line in the bottom corner clear of the dock`, g.lines <= 2 && g.panel.t >= g.title.b && g.credit.t >= g.controls.b - 1 && g.credit.r > g.vw * 0.5, JSON.stringify({ lines: g.lines, title: g.title.b, credit: g.credit, controls: g.controls.b, panel: g.panel.t }));
    check(`${tag}: the dock is inside the window and nothing scrolls sideways`, g.controls.l >= 0 && g.controls.r <= g.vw && g.controls.b <= h && g.sw <= g.vw, JSON.stringify({ c: g.controls, sw: g.sw }));
    if (lang === 'tr' && w === 768) {
      // a real tap on EN (the other language from TR) switches the language
      const p = await page.evaluate(() => { const b = document.querySelector('.lang:not(.intro-lang) button[data-lang="en"]').getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; });
      await page.touchscreen.tap(p.x, p.y);
      await page.waitForTimeout(700);
      check(`${tag}: a tap on EN in the dock switches the language`, (await page.evaluate(() => document.documentElement.lang)) === 'en');
    } else if (lang === 'en' && w === 768) {
      const p = await page.evaluate(() => { const b = document.querySelector('.lang:not(.intro-lang) button[data-lang="tr"]').getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; });
      await page.touchscreen.tap(p.x, p.y);
      await page.waitForTimeout(700);
      check(`${tag}: a tap on TR in the dock switches the language (TR is reachable on an iPad in portrait)`, (await page.evaluate(() => document.documentElement.lang)) === 'tr');
    }
    await ctx.close();
  }

  // ================= phone landscape: intro, header, card =================
  for (const [w, h] of [[844, 390], [740, 360]]) for (const lang of ['en', 'tr']) {
    const ctx = await newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true });
    const page = await ctx.newPage();
    watch(page);
    await go(page, lang === 'tr' ? '#lang=tr' : '');
    const tag = `ui phone landscape ${w}x${h} ${lang}`;
    const intro = await page.evaluate(() => { const b = document.querySelector('.intro-body').getBoundingClientRect(); const lastIn = [...document.querySelectorAll('.intro-body > *')].filter((e) => getComputedStyle(e).display !== 'none').pop().getBoundingClientRect(); return { r: b.right, b: Math.max(b.bottom, lastIn.bottom), t: b.top, w: innerWidth, h: innerHeight }; });
    check(`${tag}: the intro text stays in the strip left of the model and inside the height`, intro.r <= Math.min(640, intro.w * 0.46) + 2 && intro.t >= 0 && intro.b <= intro.h, JSON.stringify(intro));
    await free(page);
    await page.locator('#hotspots button').first().click();
    await settle(page, 900);
    const g = await page.evaluate(() => {
      const r = (s) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom }; };
      const card = document.getElementById('hs-panel'), cp = r('#hs-panel .card-viewlink'), cr = r('#hs-panel');
      return { credit: r('#credit'), actions: r('.top-actions'), panel: r('#parts-panel'), card: cr, copy: cp, ctl: r('#controls'), h: innerHeight, scroll: card.scrollHeight > card.clientHeight, mh: getComputedStyle(card).maxHeight, st: card.scrollTop };
    });
    check(`${tag}: the credit is a corner line clear of the header tools and the dock`, g.credit.t >= g.ctl.b - 2 || g.credit.l >= g.ctl.r - 1 || g.credit.r <= g.ctl.l + 1, JSON.stringify({ credit: g.credit, ctl: g.ctl }));
    check(`${tag}: the open card fits above the dock and its copy-link button is in view (the card scrolls under it)`, g.card.b <= g.ctl.t && g.card.b <= g.h && !!g.copy && g.copy.b <= g.card.b + 0.5 && g.copy.t >= g.card.t, JSON.stringify({ card: g.card, copy: g.copy, ctl: g.ctl.t, scroll: g.scroll, mh: g.mh, st: g.st }));
    await ctx.close();
  }

  // ================= desktop 1440x900: accordion, focus, tour vs dock and dimension caption, toast vs legend =================
  {
    const ctx = await newContext({ viewport: { width: 1440, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'] });
    const page = await ctx.newPage();
    watch(page);
    await go(page);
    await free(page);
    await page.evaluate(() => window.__showcase.hotspots.open('fan')); await settle(page, 500);
    const next = page.locator('#hs-panel .card-step[data-dir="next"]');
    for (let i = 0; i < 5; i++) { await next.click(); await settle(page, 300); }
    const open = await page.evaluate(() => ({ n: document.querySelectorAll('#part-list .cat.open').length, b: document.getElementById('parts-panel').getBoundingClientRect().bottom, c: document.getElementById('controls').getBoundingClientRect().top }));
    check('ui layout: stepping through the cards leaves one category open in the parts list (accordion) and the panel clear of the dock', open.n <= 1 && open.b <= open.c, JSON.stringify(open));
    // focus stays on the pressed button
    await next.focus();
    await page.keyboard.press('Enter');
    await settle(page, 300);
    await page.waitForFunction(() => document.activeElement?.matches?.('.card-step[data-dir="next"]'), null, { timeout: 3000 }).then(() => true).catch(() => false)
      .then(async (ok) => check('ui layout: after Next the keyboard focus is still on the Next button (not lost to the page)', ok, await page.evaluate(() => document.activeElement?.className || document.activeElement?.tagName)));
    await page.locator('#hs-panel .card-step[data-dir="prev"]').click();
    await settle(page, 300);
    await page.waitForFunction(() => document.activeElement?.matches?.('.card-step[data-dir="prev"]'), null, { timeout: 3000 }).then(() => true).catch(() => false)
      .then((ok) => check('ui layout: after Previous the focus is on the Previous button', ok));
    // toast vs airflow legend
    await page.locator('#hs-panel .card-viewlink').click();
    await page.locator('#vl-copy').click();
    await page.waitForTimeout(500);
    const tl = await page.evaluate(`({ toast: ${box('#toast')}, legend: ${box('#airflow-legend')}, on: document.getElementById('toast').classList.contains('on') })`);
    check('ui layout: the "Copied" toast does not sit on the airflow legend', tl.on && !overlap(tl.toast, tl.legend), JSON.stringify(tl));
    // tour vs dock and caption
    await page.evaluate(() => window.__showcase.hotspots.close());
    await page.keyboard.press('g');
    await page.waitForTimeout(500);
    await page.locator('#btn-dims').click();
    await page.waitForTimeout(900);
    const before = await page.evaluate(`({ lang: ${box('.lang:not(.intro-lang)')}, btns: ${box('#controls .buttons')}, tour: ${box('#btn-tour')} })`);
    await page.locator('#btn-tour').click();
    await page.waitForTimeout(1800);
    const during = await page.evaluate(`({ lang: ${box('.lang:not(.intro-lang)')}, btns: ${box('#controls .buttons')}, tour: ${box('#btn-tour')}, bar: ${box('#tour')}, cap: ${box('#dims-caption')}, capOp: getComputedStyle(document.getElementById('dims-caption')).opacity })`);
    check('ui layout: starting the tour does not move the dock (language switch and tool buttons stay put)', Math.abs(before.lang.l - during.lang.l) < 1 && Math.abs(before.btns.l - during.btns.l) < 1 && Math.abs(before.btns.r - during.btns.r) < 1, JSON.stringify({ before: before.lang, during: during.lang }));
    check('ui layout: the tour bar does not sit on the dimension caption', !overlap(during.bar, during.cap) || Number(during.capOp) === 0, JSON.stringify({ bar: during.bar, cap: during.cap, op: during.capOp }));
    await page.keyboard.press('Escape');
    await ctx.close();
  }

  // ================= Turkish: technical words keep their dotless i in the uppercase labels =================
  {
    const ctx = await newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    watch(page);
    await go(page, '#lang=tr');
    await free(page);
    await page.locator('#btn-help').click();
    await page.locator('#btn-about').click();
    await page.waitForTimeout(900);
    const txt = await page.evaluate(() => document.getElementById('about-body').innerText);
    check('ui layout: TR About shows JavaScript and gzip with a plain i (not JavaScrİpt / gzİp)', /JavaScript/.test(txt) && /gzip/.test(txt) && !/JavaScrİpt|GZİP|gzİp/i.test(txt), txt.split('\n').filter((l) => /javascr|gzip/i.test(l)).join(' | '));
    await ctx.close();
  }

  // ================= large screen and 200 % zoom =================
  {
    const ctx = await newContext({ viewport: { width: 2560, height: 1440 } });
    const page = await ctx.newPage();
    watch(page);
    await go(page);
    await free(page);
    const g = await page.evaluate(() => ({ h1: parseFloat(getComputedStyle(document.getElementById('title')).fontSize), ctl: document.getElementById('controls').getBoundingClientRect().width, btn: document.getElementById('btn-tour').getBoundingClientRect().height, m: window.__showcase.modelRect(), left: document.getElementById('parts-panel').getBoundingClientRect().right }));
    check('ui layout: at 2560 px the interface scales up (title 40 px or more, taller buttons, a wider dock)', g.h1 >= 40 && g.btn >= 48 && g.ctl > 1500, JSON.stringify(g));
    check('ui layout: at 2560 px the assembled model sits right of the parts panel', g.m.l >= g.left - 4, JSON.stringify({ model: g.m.l, panelRight: g.left }));
    await ctx.close();
    const z = await newContext({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 2 });
    const zp = await z.newPage();
    watch(zp);
    await go(zp);
    await free(zp);
    await zp.evaluate(() => window.__showcase.hotspots.open('combustor')); await settle(zp, 900);
    const c = await zp.evaluate(`({ card: ${box('#hs-panel')}, copy: ${box('#hs-panel .card-viewlink')}, ctl: ${box('#controls')}, h: innerHeight, hint: getComputedStyle(document.getElementById('hint')).display })`);
    check('ui layout: at 200 % zoom (960x540) the card keeps its copy-link button in view and clear of the dock, and the hint is out of the way', !!c.copy && c.copy.b <= c.card.b + 0.5 && c.card.b <= c.ctl.t && c.hint === 'none', JSON.stringify(c));
    await z.close();
  }

  // ================= header: Studio | Hangar (Studio | Factory) centred on the viewport, clear of the title and the actions; product chips under the title =================
  {
    const headerGeom = () => {
      const R = (e) => { const b = e.getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top, b: b.bottom }; };
      const seg = document.getElementById('env-seg'), vw = document.documentElement.clientWidth;
      if (!seg || getComputedStyle(seg).display === 'none') return { seg: null, vw };
      const s = R(seg);
      const parts = [];
      const rg = document.createRange(); rg.selectNodeContents(document.getElementById('title'));
      for (const q of rg.getClientRects()) parts.push(['title', { l: q.left, r: q.right, t: q.top, b: q.bottom }]);
      for (const c of document.querySelectorAll('#top .brand-chips .intro-chip')) if (c.offsetWidth) parts.push(['chip', R(c)]);
      for (const c of document.querySelectorAll('#top .top-actions > *')) if (c.offsetWidth) parts.push(['actions', R(c)]);
      const hit = parts.filter(([, p]) => p.l < s.r + 4 && s.l - 4 < p.r && p.t < s.b && s.t < p.b).map(([k]) => k);
      const out = parts.filter(([, p]) => p.l < -0.5 || p.r > vw + 0.5).map(([k]) => k);
      const chips = [...document.querySelectorAll('#top .brand-chips .intro-chip')].map((c) => ({ on: c.getAttribute('aria-pressed') === 'true', cur: c.getAttribute('aria-current') === 'true', vis: c.offsetWidth > 0 && c.getBoundingClientRect().right <= vw }));
      const tr = document.getElementById('btn-product');
      return { vw, seg: s, off: (s.l + s.r) / 2 - vw / 2, hit, out, chips, trig: tr ? getComputedStyle(tr).display : 'none', pr: !!document.querySelector('#title button, .ps-count'), sw: document.documentElement.scrollWidth - vw, panelTop: document.getElementById('parts-panel').getBoundingClientRect().top, hdrB: document.getElementById('top').getBoundingClientRect().bottom };
    };
    const SIZES = [[768, 1024], [1024, 768], [1180, 820], [1280, 720], [1440, 900], [1920, 1080]];
    for (const product of ['turbofan', 'pump-set']) for (const lang of ['en', 'tr']) {
      const ctx = await newContext({ viewport: { width: 1280, height: 800 } });
      const page = await ctx.newPage();
      watch(page);
      await page.goto(url + (product === 'pump-set' ? '?product=pump-set' : '') + (lang === 'tr' ? '#lang=tr' : ''));
      await page.waitForFunction(() => document.body.dataset.state === 'ready' && window.__showcase?.triangles > 0, null, { timeout: 45000 });
      await free(page);
      const bad = [];
      for (const [w, h] of SIZES) {
        await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(250);
        const g = await page.evaluate(headerGeom);
        const why = [];
        if (!g.seg) why.push('no env-seg');
        else {
          if (Math.abs(g.off) > 1) why.push(`off-centre ${g.off.toFixed(1)}`);
          if (g.hit.length) why.push(`touches ${[...new Set(g.hit)].join('+')}`);
          if (g.out.length) why.push(`outside the window: ${[...new Set(g.out)].join('+')}`);
          if (g.sw > 0) why.push('scrolls sideways');
          if (g.panelTop < g.hdrB) why.push(`the panel (${Math.round(g.panelTop)}) starts above the header bottom (${Math.round(g.hdrB)})`);
        }
        if (g.chips.length !== 2 || g.chips.some((c) => !c.vis) || g.chips.filter((c) => c.on).length !== 1 || g.chips.filter((c) => c.cur).length !== 1) why.push('chips: ' + JSON.stringify(g.chips));
        if (g.trig !== 'none' || g.pr) why.push('the dropdown trigger / count is shown beside the chips');
        if (why.length) bad.push(`${w}x${h}: ${why.join('; ')}`);
      }
      check(`header ${product} ${lang}: Studio | ${product === 'pump-set' ? 'Factory' : 'Hangar'} is centred on the viewport (+-1 px), clear of the title and the actions, the chips are inside the window with the current one marked, the panel starts below the header, at 768x1024 1024x768 1180x820 1280x720 1440x900 1920x1080`, bad.length === 0, bad.join(' | '));
      await ctx.close();
    }

    // the chips switch the product with one tap or click: desktop, tablet, phone
    for (const [tag, vp, opts] of [['desktop 1440x900', { width: 1440, height: 900 }, {}], ['tablet 820x1180', { width: 820, height: 1180 }, { hasTouch: true }], ['phone 390x844', { width: 390, height: 844 }, { hasTouch: true, isMobile: true }]]) {
      const ctx = await newContext({ viewport: vp, ...opts });
      const page = await ctx.newPage();
      watch(page);
      await go(page);
      await free(page);
      const chip = page.locator('#top .brand-chips .intro-chip[data-product="pump-set"]');
      const g = await page.evaluate(() => {
        const c = document.querySelector('#top .brand-chips .intro-chip[data-product="pump-set"]'), b = c.getBoundingClientRect(), cx = b.left + b.width / 2;
        const on = (y) => !!document.elementFromPoint(cx, y)?.closest('.intro-chip');
        const hs = [...document.querySelectorAll('#hotspots button')].filter((h) => { const r = h.getBoundingClientRect(); return r.width && r.left < b.right && r.right > b.left && r.top < b.bottom && r.bottom > b.top; }).length;
        const tr = document.querySelector('#tour-legend, .tour-legend'), tb = tr ? tr.getBoundingClientRect() : null;
        return { h: b.height, topHit: on(b.top - 3.5), botHit: on(b.bottom + 3.5), centre: on(b.top + b.height / 2), hs, legendOver: !!tb && tb.height > 0 && tb.top < b.bottom && tb.bottom > b.top, vw: innerWidth, r: b.right, name: document.getElementById('title').textContent, btns: [...document.querySelectorAll('#top .top-actions button')].filter((x) => x.offsetWidth).some((x) => { const r = x.getBoundingClientRect(); return r.left < b.right && r.right > b.left && r.top < b.bottom && r.bottom > b.top; }) };
      });
      check(`header chips ${tag}: visible, a 44 px hit area (36 px chip), on top at the centre, no header button or hotspot under it`, g.h >= 35.5 && g.centre && g.topHit && g.botHit && g.hs === 0 && !g.btns && !g.legendOver && g.r <= g.vw, JSON.stringify(g));
      if (opts.hasTouch) await chip.tap(); else await chip.click();
      const sw = await page.waitForFunction(() => /product=pump-set/.test(location.search), null, { timeout: 20000 }).then(() => true).catch(() => false);
      check(`header chips ${tag}: one tap on "Pump set" switches the product (the address says product=pump-set)`, sw, await page.evaluate(() => location.search + location.hash).catch(() => ''));
      await ctx.close();
    }
    // 4 or more products and a phone held sideways: a bordered "Change product" button instead of the chips
    {
      const ctx = await newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
      const page = await ctx.newPage();
      watch(page);
      await go(page);
      await free(page);
      const g = await page.evaluate(() => { const t = document.getElementById('btn-product'), cs = getComputedStyle(t), r = t.getBoundingClientRect(); const ch = document.querySelector('#top .brand-chips'); return { disp: cs.display, border: cs.borderTopWidth, text: t.textContent.trim(), h: r.height, chips: ch ? getComputedStyle(ch).display : 'none', inView: r.right <= innerWidth && r.bottom <= 120 }; });
      check('header 844x390 (phone sideways): a bordered "Change product" button instead of the chip row', g.disp !== 'none' && parseFloat(g.border) >= 1 && /^Change product/.test(g.text) && g.chips === 'none' && g.inView, JSON.stringify(g));
      await ctx.close();
    }
  }
  await smokePhoneFixes({ newContext, check, url, ready, watch });
}

/**
 * Phone 457x926 with a 25 px bottom inset (the Galaxy A32 in Chrome): rect checks for the four phone fixes, on both products opened
 * directly and after a soft switch in both directions (the second product lives in an iframe, where env() is 0):
 *  - the tour legend is one short line above the tour card; the tour card clears the sheet in every step;
 *  - the sheet sits at the same height direct and switched, after the tour, a pause and a rotation;
 *  - the product chips under the title have a tap area of at least 44 px that stays on the chip; the AR close button clears Chrome's toolbar.
 * `shots` (a file name prefix) writes screenshots into test-results/.
 */
export async function smokePhoneFixes({ newContext, check, url, ready, watch, shots = '' }) {
  const W = 457, H = 926, OUT = fileURLToPath(new URL('../test-results/', import.meta.url));
  const measure = () => {
    const r = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom, h: b.height, w: b.width }; };
    const q = (s) => document.querySelector(s);
    const shown = (e) => !!e && !e.hidden && getComputedStyle(e).display !== 'none' && getComputedStyle(e).visibility !== 'hidden' && e.getBoundingClientRect().height > 0;
    const probe = document.createElement('div');
    probe.style.cssText = 'position:fixed;visibility:hidden;padding-bottom:env(safe-area-inset-bottom,0px)';
    document.body.append(probe);
    const envB = getComputedStyle(probe).paddingBottom; probe.remove();
    return {
      vh: innerHeight, mode: document.body.dataset.mode, envB, safeB: getComputedStyle(document.documentElement).getPropertyValue('--safe-b').trim(),
      sheet: r(q('#sheet')), head: r(q('.sheet-head')), body: r(q('.sheet-body')), tour: shown(q('#tour')) ? r(q('#tour')) : null,
      legend: shown(q('#airflow-legend')) ? r(q('#airflow-legend')) : null,
    };
  };
  const tapArea = () => {
    const b = document.querySelector('#top .brand-chips .intro-chip[aria-pressed="false"]'), br = b.getBoundingClientRect(), cx = br.left + br.width / 2, cy = br.top + br.height / 2;
    const is = (x, y) => !!document.elementFromPoint(x, y)?.closest('.intro-chip');
    let top = cy, bot = cy; while (is(cx, top - 1) && top > cy - 60) top--; while (is(cx, bot + 1) && bot < cy + 60) bot++;
    let l = cx, rr = cx; while (is(l - 1, cy) && l > cx - 300) l--; while (is(rr + 1, cy) && rr < cx + 300) rr++;
    // nothing else that takes a tap may sit inside the band the button claims
    const others = [...document.querySelectorAll('button, a, [role="button"], input')].filter((e) => !b.contains(e) && e !== b && getComputedStyle(e).visibility !== 'hidden' && getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().width > 0 && getComputedStyle(e).pointerEvents !== 'none');
    const hit = others.filter((e) => { const o = e.getBoundingClientRect(); return o.left < rr && o.right > l && o.top < bot && o.bottom > top && !e.closest('#sheet') && !e.closest('[hidden]'); }).map((e) => e.id || e.className).slice(0, 5);
    return { w: br.width, h: br.height, l: br.left, t: br.top, tapH: bot - top, tapL: l, tapR: rr, hit };
  };
  const frameOf = (page) => page.frames().find((f) => f.name() === 'sc-peer');
  const shot = (page, name) => shots ? page.screenshot({ path: `${OUT}${shots}-${name}.png` }) : Promise.resolve();
  const open = async (page, q) => {
    await page.goto(url + q);
    await page.waitForFunction(() => document.body.dataset.state === 'ready' && window.__showcase?.triangles > 0, null, { timeout: 45000 });
    await page.waitForTimeout(900);
    await page.locator('#btn-inspect').click();
    await page.waitForTimeout(1200);
  };
  const peerReady = (page) => page.waitForFunction(() => { const f = document.querySelector('iframe[name="sc-peer"]'); return !!f?.contentWindow?.__scPeerApp?.ready?.(); }, null, { timeout: 90000, polling: 500 });
  const switchTo = async (fr, id, page) => {
    await fr.locator(`#top .brand-chips .intro-chip[data-product="${id}"]`).tap();
    await page.waitForTimeout(1400);
  };
  /** The Tour button as a visitor taps it: the story chapter first, then the part steps; measured at every step. */
  const runTour = async (fr, page, tag) => {
    const out = { start: await fr.evaluate(measure), steps: [] };
    await fr.locator('#btn-tour').tap();
    await page.waitForTimeout(1800);
    for (let i = 0; i < 20; i++) {
      const m = await fr.evaluate(measure);
      if (m.mode !== 'tour') break;
      out.steps.push(m);
      if (m.legend && !out.shotLegend) { out.shotLegend = true; await shot(page, `${tag}-tour-legend`); }
      if (i === 0) await shot(page, `${tag}-tour-1`);
      if (out.steps.length === 8) await shot(page, `${tag}-tour-8`);
      await fr.locator('#tour-next').tap();
      await page.waitForTimeout(1300);
    }
    out.end = await fr.evaluate(measure);
    // a pause: start again, go into the part steps, then take the camera
    await fr.locator('#btn-tour').tap();
    await page.waitForTimeout(1800);
    for (let i = 0; i < 6; i++) { await fr.locator('#tour-next').tap(); await page.waitForTimeout(500); }
    await page.waitForTimeout(900);
    await fr.evaluate(() => document.querySelector('canvas').dispatchEvent(new WheelEvent('wheel', { deltaY: 1 })));
    await page.waitForTimeout(700);
    out.paused = await fr.evaluate(measure);
    await fr.evaluate(() => window.__showcase.tourStop());
    await page.waitForTimeout(800);
    out.stopped = await fr.evaluate(measure);
    await fr.evaluate(() => window.dispatchEvent(new Event('resize')));
    await page.waitForTimeout(700);
    out.settled = await fr.evaluate(measure);
    return out;
  };
  const rotate = async (page, fr) => {
    await page.setViewportSize({ width: H, height: W }); await page.waitForTimeout(600);
    await page.setViewportSize({ width: W, height: H }); await page.waitForTimeout(900);
    return fr.evaluate(measure);
  };
  const judge = (tag, t, rot, area, expectLegend) => {
    // closed: the head is the only part showing; open: the sheet top is higher up
    const consistent = (m) => m.sheet.t <= m.vh - m.head.h + 1.5 && (m.sheet.t >= m.vh - m.head.h - 1.5 || m.body.h > 0);
    const all = [t.start, ...t.steps, t.end, t.paused, t.stopped, rot];
    const withCard = t.steps.filter((m) => m.tour);
    const worst = Math.max(...withCard.map((m) => m.tour.b - m.sheet.t));
    const legends = t.steps.filter((m) => m.legend);
    const first = t.steps[0];
    check(`phone fixes ${tag}: the tour card clears the sheet in every step (${t.steps.length} steps)`, t.steps.length >= 6 && withCard.length === t.steps.length && worst <= 0.5, `worst overlap ${worst.toFixed(1)} px`);
    check(`phone fixes ${tag}: the sheet moves down with its shorter head when the tour starts (28 px)`, Math.abs(first.sheet.t - (t.start.sheet.t + 28)) < 1.5, JSON.stringify({ start: t.start.sheet.t, tour: first.sheet.t }));
    check(`phone fixes ${tag}: the airflow legend is one short line above the tour card`, (!expectLegend || legends.length > 0) && legends.every((m) => m.legend.h < 40 && m.tour && m.legend.b <= m.tour.t + 0.5 && m.legend.b >= m.tour.t - 12), JSON.stringify(legends.map((m) => ({ h: Math.round(m.legend.h), b: Math.round(m.legend.b), card: Math.round(m.tour?.t ?? -1) })).slice(0, 3)));
    check(`phone fixes ${tag}: the sheet body keeps its height in the tour, after it, paused and after a rotation`, all.every((m) => Math.abs(m.body.h - t.start.body.h) < 0.5 && consistent(m)), JSON.stringify(all.map((m) => Math.round(m.body.h))));
    check(`phone fixes ${tag}: after the tour the sheet is already where a resize would put it`, Math.abs(t.stopped.sheet.t - t.settled.sheet.t) < 0.5, `${t.stopped.sheet.t} vs ${t.settled.sheet.t}`);
    check(`phone fixes ${tag}: after a rotation the sheet top is where it started`, Math.abs(rot.sheet.t - t.start.sheet.t) < 0.5, `${rot.sheet.t} vs ${t.start.sheet.t}`);
    check(`phone fixes ${tag}: the product chip has a tap area of at least 44 px that stays on the chip and clear of other controls`, area.tapH >= 44 && area.tapL >= area.l - 1 && area.tapR <= area.l + area.w + 1 && area.hit.length === 0, JSON.stringify(area));
  };

  const ctx = await newContext({ viewport: { width: W, height: H }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  watch(page);
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 0, bottom: 25, left: 0, right: 0 } });
  // ---- product 1 direct, then switched to product 2 and back ----
  await open(page, '');
  const top1 = page.mainFrame();
  const mainEnv = await top1.evaluate(measure);
  check('phone fixes: the emulated bottom inset reaches the top page (env = 25 px)', mainEnv.envB === '25px', mainEnv.envB);
  const D1rot = await rotate(page, top1);
  const D1 = await runTour(top1, page, 'p1-direct');
  const D1area = await top1.evaluate(tapArea);
  await shot(page, 'p1-direct-closed');
  judge('product 1 direct', D1, D1rot, D1area, true);
  await peerReady(page);
  const pf = frameOf(page);
  const iframeEnv = await pf.evaluate(measure);
  console.log(`info phone fixes: inside the iframe env(safe-area-inset-bottom) = ${iframeEnv.envB}, --safe-b = ${iframeEnv.safeB}`);
  const [id1, other] = await top1.evaluate(() => [...document.querySelectorAll('.pmenu-item')].map((b) => b.dataset.product));
  await switchTo(top1, other, page);
  const S2rot = await rotate(page, pf);
  const S2 = await runTour(pf, page, 'p2-switched');
  const S2area = await pf.evaluate(tapArea);
  await shot(page, 'p2-switched-closed');
  check('phone fixes: the switched page uses the top page inset (--safe-b = 25 px inside the iframe)', iframeEnv.safeB === '25px' && S2.start.safeB === '25px', `env in the iframe ${iframeEnv.envB}, --safe-b ${S2.start.safeB}`);
  judge('product 2 switched', S2, S2rot, S2area, false);
  // back to product 1
  await switchTo(pf, id1, page);
  const B1 = await top1.evaluate(measure);
  check('phone fixes: product 1 after switching back sits where it was left (a switch does not move the sheet)', Math.abs(B1.sheet.t - D1.settled.sheet.t) < 0.5, `${B1.sheet.t} vs ${D1.settled.sheet.t}`);
  await ctx.close();

  // ---- product 2 direct, then switched to product 1 ----
  const ctx2 = await newContext({ viewport: { width: W, height: H }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
  const page2 = await ctx2.newPage();
  watch(page2);
  const cdp2 = await ctx2.newCDPSession(page2);
  await cdp2.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 0, bottom: 25, left: 0, right: 0 } });
  await open(page2, `?product=${other}`);
  const top2 = page2.mainFrame();
  const D2rot = await rotate(page2, top2);
  const D2 = await runTour(top2, page2, 'p2-direct');
  const D2area = await top2.evaluate(tapArea);
  judge('product 2 direct', D2, D2rot, D2area, false);
  await peerReady(page2);
  const pf2 = frameOf(page2);
  await switchTo(top2, id1, page2);
  const S1rot = await rotate(page2, pf2);
  const S1 = await runTour(pf2, page2, 'p1-switched');
  const S1area = await pf2.evaluate(tapArea);
  judge('product 1 switched', S1, S1rot, S1area, true);
  check('phone fixes: the sheet top is the same direct and switched (both products)', Math.abs(S2.start.sheet.t - D2.start.sheet.t) < 0.5 && Math.abs(S1.start.sheet.t - D1.start.sheet.t) < 0.5, JSON.stringify({ p2: [D2.start.sheet.t, S2.start.sheet.t], p1: [D1.start.sheet.t, S1.start.sheet.t] }));
  // the AR close button: headless has no AR session, so the overlay element is made here with the page's own CSS
  const xr = await page2.evaluate(() => {
    const o = document.createElement('div'); o.id = 'xr-overlay'; const b = document.createElement('button'); b.className = 'xr-close'; o.append(b); document.body.append(o);
    const cs = getComputedStyle(b), r = { top: parseFloat(cs.top), left: parseFloat(cs.left), w: b.getBoundingClientRect().width, h: b.getBoundingClientRect().height }; o.remove(); return r;
  });
  check('phone fixes: the AR close button starts at least 68 px from the top (clears the browser toolbar)', xr.top >= 68, JSON.stringify(xr));
  await ctx2.close();
}
