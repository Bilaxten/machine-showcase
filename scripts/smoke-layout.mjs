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
      const other = document.querySelector('#controls .lang button[data-lang="' + (document.documentElement.lang === 'tr' ? 'en' : 'tr') + '"]');
      const o = other.getBoundingClientRect(), hit = document.elementFromPoint(o.left + o.width / 2, o.top + o.height / 2);
      return { title: r('#title'), credit: r('#credit'), panel: r('#parts-panel'), controls: r('#controls'), other: { l: o.left, r: o.right, t: o.top, b: o.bottom, onTop: hit === other, inside: o.left >= 0 && o.right <= innerWidth }, lines, sw: document.documentElement.scrollWidth, vw: innerWidth };
    });
    const tag = `ui tablet ${w}x${h} ${lang}`;
    check(`${tag}: the other language button is fully inside the window and on top (reachable)`, g.other.inside && g.other.onTop, JSON.stringify(g.other));
    check(`${tag}: the title (the product name only) takes at most 2 lines, the parts panel starts below it, and the credit is one small line in the bottom corner clear of the dock`, g.lines <= 2 && g.panel.t >= g.title.b && g.credit.t >= g.controls.b - 1 && g.credit.r > g.vw * 0.5, JSON.stringify({ lines: g.lines, title: g.title.b, credit: g.credit, controls: g.controls.b, panel: g.panel.t }));
    check(`${tag}: the dock is inside the window and nothing scrolls sideways`, g.controls.l >= 0 && g.controls.r <= g.vw && g.controls.b <= h && g.sw <= g.vw, JSON.stringify({ c: g.controls, sw: g.sw }));
    if (lang === 'tr' && w === 768) {
      // a real tap on EN (the other language from TR) switches the language
      const p = await page.evaluate(() => { const b = document.querySelector('#controls .lang button[data-lang="en"]').getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; });
      await page.touchscreen.tap(p.x, p.y);
      await page.waitForTimeout(700);
      check(`${tag}: a tap on EN in the dock switches the language`, (await page.evaluate(() => document.documentElement.lang)) === 'en');
    } else if (lang === 'en' && w === 768) {
      const p = await page.evaluate(() => { const b = document.querySelector('#controls .lang button[data-lang="tr"]').getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; });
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
      const card = document.getElementById('hs-panel'), cp = r('#hs-panel .card-share'), cr = r('#hs-panel');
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
    await page.locator('#hs-panel .card-share').click();
    await page.locator('#share-copy').click();
    await page.waitForTimeout(500);
    const tl = await page.evaluate(`({ toast: ${box('#toast')}, legend: ${box('#airflow-legend')}, on: document.getElementById('toast').classList.contains('on') })`);
    check('ui layout: the "Copied" toast does not sit on the airflow legend', tl.on && !overlap(tl.toast, tl.legend), JSON.stringify(tl));
    // tour vs dock and caption
    await page.evaluate(() => window.__showcase.hotspots.close());
    await page.keyboard.press('g');
    await page.waitForTimeout(500);
    await page.locator('#btn-dims').click();
    await page.waitForTimeout(900);
    const before = await page.evaluate(`({ lang: ${box('#controls .lang')}, btns: ${box('#controls .buttons')}, tour: ${box('#btn-tour')} })`);
    await page.locator('#btn-tour').click();
    await page.waitForTimeout(1800);
    const during = await page.evaluate(`({ lang: ${box('#controls .lang')}, btns: ${box('#controls .buttons')}, tour: ${box('#btn-tour')}, bar: ${box('#tour')}, cap: ${box('#dims-caption')}, capOp: getComputedStyle(document.getElementById('dims-caption')).opacity })`);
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
    const g = await page.evaluate(() => ({ h1: parseFloat(getComputedStyle(document.getElementById('title')).fontSize), ctl: document.getElementById('controls').getBoundingClientRect().width, btn: document.getElementById('btn-reset').getBoundingClientRect().height, m: window.__showcase.modelRect(), left: document.getElementById('parts-panel').getBoundingClientRect().right }));
    check('ui layout: at 2560 px the interface scales up (title 40 px or more, taller buttons, a wider dock)', g.h1 >= 40 && g.btn >= 48 && g.ctl > 1500, JSON.stringify(g));
    check('ui layout: at 2560 px the assembled model sits right of the parts panel', g.m.l >= g.left - 4, JSON.stringify({ model: g.m.l, panelRight: g.left }));
    await ctx.close();
    const z = await newContext({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 2 });
    const zp = await z.newPage();
    watch(zp);
    await go(zp);
    await free(zp);
    await zp.evaluate(() => window.__showcase.hotspots.open('combustor')); await settle(zp, 900);
    const c = await zp.evaluate(`({ card: ${box('#hs-panel')}, copy: ${box('#hs-panel .card-share')}, ctl: ${box('#controls')}, h: innerHeight, hint: getComputedStyle(document.getElementById('hint')).display })`);
    check('ui layout: at 200 % zoom (960x540) the card keeps its copy-link button in view and clear of the dock, and the hint is out of the way', !!c.copy && c.copy.b <= c.card.b + 0.5 && c.card.b <= c.ctl.t && c.hint === 'none', JSON.stringify(c));
    await z.close();
  }
}
