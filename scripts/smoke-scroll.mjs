// Smoke test of the scroll story (dist/story/, `npm run build` first; `./t fast` does both):
//  - scroll progress maps to the right scene state, forwards and backwards (explode, view mode, flow, outlined parts), with damping;
//  - nothing prevents the default of wheel / touch / scroll (native scrolling only), keyboard scrolls, the canvas is touch-action pan-y;
//  - the scene renders only when something changes, and not while the canvas is off screen;
//  - reduced motion: stepped static states per panel, no easing, no spin;
//  - no WebGL: poster and text panels remain, nothing throws;
//  - the embedded story (?embed=1&mode=scroll in the host demo page): follows the host script, rejects junk messages;
//  - no console errors. SMOKE_BROWSER=chromium|firefox|webkit picks the engine (default chromium).
import './deadline.mjs';
import { chromium, firefox, webkit } from 'playwright';
import { serveDist } from './serve.mjs';

const checks = [];
const check = (name, ok, detail = '') => { checks.push(ok); console.log(`${ok ? 'ok  ' : 'FAIL'} scroll: ${name}${detail ? ` (${detail})` : ''}`); };
const kind = process.env.SMOKE_BROWSER || 'chromium';
const server = await serveDist();
const launch = {
  chromium: () => chromium.launch({ channel: 'chromium', headless: true, args: [(process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=metal'), '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] }),
  firefox: () => firefox.launch({ headless: true }),
  webkit: () => webkit.launch({ headless: true }),
}[kind];
const browser = await launch();
const errors = [];
const watch = (page, tag, allow = /^$/) => {
  page.on('console', (m) => { if (m.type() === 'error' && !allow.test(m.text())) errors.push(`${tag}: ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`${tag}: ${e}`));
  page.on('response', (r) => { if (r.status() >= 400) errors.push(`${tag}: HTTP ${r.status()} ${r.url()}`); });
};
const info = (page) => page.evaluate(() => window.__story.info());
const settle = (page, p) => page.waitForFunction((q) => { const s = window.__story?.info(); return s && s.renders > 0 && Math.abs(s.pe - s.target) < 1e-3 && (q === undefined || Math.abs(s.target - q) < 0.02); }, p, { timeout: 10000 });
const go = async (page, p) => {
  await page.evaluate((q) => window.scrollTo({ top: q * (document.documentElement.scrollHeight - innerHeight), behavior: 'instant' }), p);
  await settle(page, p);
  await page.waitForTimeout(250);
};
const ready = (page) => page.waitForFunction(() => document.body.dataset.state === 'ready' && window.__story?.info().renders > 0, null, { timeout: 40000 });
const innerWidthOf = (o) => o.viewport.width, innerHeightOf = (o) => o.viewport.height;
const near = (a, b, e = 0.02) => Math.abs(a - b) <= e;

try {
  // ======================= the page: states, forwards and backwards, damping =============================================
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US' });
  await ctx.addInitScript(() => {
    // records every preventDefault on a scroll-type event, and the wheel / touch listeners that are not passive
    window.__prevented = [];
    const pd = Event.prototype.preventDefault;
    Event.prototype.preventDefault = function () { if (['wheel', 'touchstart', 'touchmove', 'touchend', 'scroll', 'mousewheel'].includes(this.type) && this.cancelable) window.__prevented.push(this.type); return pd.call(this); };
    // net non-passive wheel / touch listeners (the test tool's own hit-target probes are not the page's)
    const live = new Map();
    window.__active = () => [...live.values()];
    const add = EventTarget.prototype.addEventListener, del = EventTarget.prototype.removeEventListener;
    const watched = ['wheel', 'touchstart', 'touchmove', 'mousewheel'];
    EventTarget.prototype.addEventListener = function (type, fn, opts) {
      if (watched.includes(type) && !(opts && typeof opts === 'object' && opts.passive) && !/InjectedScript|addHitTarget/.test(new Error().stack)) live.set(fn, type);
      return add.call(this, type, fn, opts);
    };
    EventTarget.prototype.removeEventListener = function (type, fn, opts) { live.delete(fn); return del.call(this, type, fn, opts); };
  });
  const page = await ctx.newPage();
  watch(page, 'page');
  await page.goto(`${server.url}story/`);
  await ready(page);
  await page.waitForTimeout(1500); // lite -> full swap, flow layer warm-up
  const s = await info(page);
  const at = s.positions, ids = s.beats;
  check('opens with the poster gone and the 3D view drawing', s.gl === 'on' && (await page.locator('.poster').evaluate((e) => getComputedStyle(e).opacity)) === '0', ids.join(','));
  check('the text panels are real HTML in reading order', await page.evaluate(() => { const h = [...document.querySelectorAll('main section h1, main section h2')]; return h.length >= 5 && h[0].tagName === 'H1' && h.every((x, i) => i === 0 || x.tagName === 'H2'); }));
  check('one beat per panel, rising progress values', at.length === ids.length && at.every((v, i) => i === 0 || v > at[i - 1]), at.map((v) => v.toFixed(2)).join(' '));

  const iApart = ids.indexOf('apart'), iAir = ids.indexOf('air'), iEnd = ids.length - 1;
  const state = async (p) => { await go(page, p); return info(page); };
  const a0 = await state(at[0]);
  check('whole: not exploded, normal view, no flow', near(a0.explode, 0, 0.01) && a0.view === 'normal' && !a0.flow && !a0.playing);
  const a1 = await state(at[1]);
  check('casing: x-ray view, not exploded', a1.view === 'xray' && near(a1.explode, 0, 0.01));
  const a2 = await state(at[iApart]);
  check('apart: fully exploded, the named parts outlined', near(a2.explode, 1, 0.01) && a2.lit.includes('fan'), a2.lit);
  const a3 = await state(at[iApart + 1]);
  check('together: assembled again', near(a3.explode, 0, 0.01) && a3.lit === '');
  const a4 = await state(at[iAir]);
  check('air: x-ray, flow running at takeoff, fan turning', a4.view === 'xray' && a4.flow && a4.playing && a4.regime > 1.3, `regime ${a4.regime}`);
  const a5 = await state(at[iEnd]);
  check('closing: the two actions are there', a5.near === iEnd && (await page.locator('#end .acts a, #end .acts button').count()) === 2 && /interactive showroom/i.test(await page.locator('#end .acts a').first().innerText()));
  // backwards
  const b4 = await state(at[iAir]), b2 = await state(at[iApart]), b0 = await state(at[0]);
  check('backwards: the same states on the way back', b4.flow && near(b2.explode, 1, 0.01) && near(b0.explode, 0, 0.01) && b0.view === 'normal' && !b0.flow, `air flow ${b4.flow}, apart ${b2.explode.toFixed(2)}, whole ${b0.explode.toFixed(2)}`);
  // damping: a jump is eased, not cut
  await page.evaluate((q) => window.scrollTo({ top: q * (document.documentElement.scrollHeight - innerHeight), behavior: 'instant' }), at[iApart]);
  await page.waitForTimeout(90);
  const mid = await info(page);
  check('damping: shortly after a jump the scene is on its way, not there', mid.pe > 0 && mid.pe < mid.target - 0.01, `pe ${mid.pe.toFixed(3)} -> ${mid.target.toFixed(3)}`);
  await settle(page, at[iApart]);

  // ======================= no scroll-jacking ==============================================================================
  await go(page, at[1]);
  const y0 = await page.evaluate(() => scrollY);
  await page.mouse.move(500, 400);
  await page.mouse.wheel(0, 300);
  await page.waitForTimeout(600);
  const y1 = await page.evaluate(() => scrollY);
  const synth = await page.evaluate(() => {
    const c = document.querySelector('#gl canvas');
    return { notPrevented: c.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, cancelable: true, bubbles: true })), touch: getComputedStyle(c).touchAction };
  });
  check('the wheel scrolls the page, also over the canvas', y1 > y0, `${y0} -> ${y1}`);
  const spy = await page.evaluate(() => [window.__prevented, window.__active()]);
  check('no preventDefault on wheel, touch or scroll events; no active wheel / touch listeners', synth.notPrevented && spy[0].length === 0 && (await page.evaluate(() => window.__active().length)) === 0, JSON.stringify(spy));
  check('the canvas lets a vertical drag scroll (touch-action pan-y)', synth.touch === 'pan-y', synth.touch);
  const yk = await page.evaluate(() => scrollY);
  await page.keyboard.press('PageDown');
  await page.waitForTimeout(700);
  check('keyboard scrolls the page', (await page.evaluate(() => scrollY)) > yk);
  // a horizontal drag turns the machine a little, then it settles back
  await go(page, at[0]);
  await page.mouse.move(900, 450);
  await page.mouse.down();
  await page.mouse.move(1100, 450, { steps: 6 });
  const yaw = (await info(page)).yaw;
  await page.mouse.up();
  await page.waitForTimeout(2500);
  const yawAfter = (await info(page)).yaw;
  check('a horizontal drag rotates a little and springs back', Math.abs(yaw) > 1 && Math.abs(yaw) <= 26.01 && Math.abs(yawAfter) < 0.5, `yaw ${yaw} -> ${yawAfter}`);

  // ======================= panels leave before the header; named parts are tied to the model =================================
  {
    const hits = [];
    for (let k = 0; k <= 60; k++) {
      await page.evaluate((q) => window.scrollTo({ top: q * (document.documentElement.scrollHeight - innerHeight), behavior: 'instant' }), k / 60);
      await page.waitForTimeout(40);
      hits.push(...await page.evaluate(() => [...document.querySelectorAll('.panel')].filter((p) => { const r = p.getBoundingClientRect(); return +getComputedStyle(p).opacity > 0.05 && (r.top < 56 || r.bottom > innerHeight - 20); }).map((p) => p.parentElement.dataset.beat)));
    }
    check('a panel that is visible never reaches the header or the credit line', hits.length === 0, [...new Set(hits)].join());
    await go(page, at[iApart]);
    await page.waitForTimeout(500);
    const mk = await page.evaluate(() => [...document.querySelectorAll('#marks > g')].map((g) => ({ shown: g.getAttribute('display') !== 'none', line: g.querySelector('line').style.strokeDasharray })));
    check('apart: a leader from each named part to its part, drawn', mk.length === 3 && mk.every((m) => m.shown && m.line !== ''), JSON.stringify(mk));
    {
      const ends = await page.evaluate(() => [...document.querySelectorAll('#marks > g')].map((g) => { const d = g.querySelector('.dt'); return window.__story.pick(+d.getAttribute('cx'), +d.getAttribute('cy')); }));
      check('each leader ends on a visible surface of the part it names (ray)', JSON.stringify(ends) === JSON.stringify(['fan', 'compressor_hp', 'turbine_lp']), JSON.stringify(ends));
      const geo = await page.evaluate(() => [...document.querySelectorAll('#marks > g')].map((g) => { const l = g.querySelector('line'), t = g.querySelector('.lb').getBBox(); return { x: +l.getAttribute('x1'), y1: +l.getAttribute('y1'), y2: +l.getAttribute('y2'), l: t.x, r: t.x + t.width, t: t.y, b: t.y + t.height, mid: g.querySelector('.dt').getAttribute('cy') }; }));
      let clean = geo.every((a) => a.x === +a.x && a.y2 > a.y1 && a.t >= 56);
      for (const a of geo) for (const b of geo) if (a !== b) { if (a.x === b.x || (a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b)) clean = false; if (a.x > b.l && a.x < b.r && a.y1 + 4 > b.t && a.y1 - 4 < b.b + (b.y2 - b.y1)) clean = false; }
      check('leaders are vertical from a label row above the machine; none crosses another leader or a label', clean, JSON.stringify(geo.map((g) => [Math.round(g.x), Math.round(g.y1), Math.round(g.y2)])));
    }
    await go(page, at[0]);
    await page.waitForTimeout(300);
    check('whole: no leaders', (await page.evaluate(() => [...document.querySelectorAll('#marks > g')].every((g) => g.getAttribute('display') === 'none'))));
    const sh = await (async () => { await go(page, at[iApart]); return (await info(page)).shot; })();
    check('apart: the machine spans 55-66 % of the width and stays in the frame', sh.widthPct >= 55 && sh.widthPct <= 66 && sh.l >= 0 && sh.r <= 1440 && sh.t >= 0 && sh.b <= 900, JSON.stringify(sh));
  }

  // ======================= the solid -> ghost change is one even dissolve, at every scroll position =============================
  {
    const seq = [];
    for (let k = 0; k <= 12; k++) {
      const q = at[0] + ((at[1] - at[0]) * k) / 12;
      await page.evaluate((v) => window.scrollTo({ top: v * (document.documentElement.scrollHeight - innerHeight), behavior: 'instant' }), q);
      await settle(page, q);
      seq.push((await info(page)).shell);
    }
    const alphas = seq.map((x) => x.alpha);
    const mono = alphas.every((v, i) => i === 0 || v <= alphas[i - 1] + 1e-6);
    const between = seq.filter((x) => x.alpha > 0.3 && x.alpha < 0.97);
    check('whole -> casing: the casing opacity falls steadily with the scroll, through held in-between states', mono && alphas[0] === 1 && alphas[12] < 0.35 && between.length >= 3, alphas.join(' '));
    check('while the casing is partly see-through every shell has a depth twin (one layer is blended, in any order)', between.every((x) => x.twins === x.shells) && seq[0].twins === 0, JSON.stringify(between.map((x) => x.twins)) + '/' + seq[0].shells);
  }

  // ======================= renders only when something changes ============================================================
  await go(page, at[0]);
  await page.waitForTimeout(1200);
  const r0 = (await info(page)).renders;
  await page.waitForTimeout(900);
  const r1 = (await info(page)).renders;
  check('idle on the whole machine: no frames are drawn', r1 - r0 <= 1, `${r1 - r0} renders in 0.9 s`);
  await go(page, at[iAir]);
  await page.waitForTimeout(800);
  const f0 = (await info(page)).renders;
  await page.waitForTimeout(900);
  const f1 = (await info(page)).renders;
  check('the airflow beat animates', f1 - f0 > 8, `${f1 - f0} renders in 0.9 s`);

  // ======================= language, links ================================================================================
  await page.locator('.lang button[data-lang="tr"]').click();
  await page.waitForTimeout(300);
  check('TR toggle: headings, actions and the address follow', /Yüksek bypass/.test(await page.locator('h1').innerText()) && /vitrini aç/.test(await page.locator('#end .acts a').first().innerText()) && /lang=tr/.test(page.url()) && (await page.evaluate(() => document.documentElement.lang)) === 'tr');
  const open = new URL(await page.locator('#end .acts a').first().getAttribute('href'), page.url());
  check('the showroom link goes to the viewer root with the language', open.hash === '#lang=tr' && !open.pathname.includes('/story'), open.href);
  await ctx.close();

  // ======================= pump arc, phone ================================================================================
  {
    const c = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
    const p = await c.newPage();
    watch(p, 'pump');
    await p.goto(`${server.url}story/?product=pump-set&lang=en`);
    await ready(p);
    await p.waitForTimeout(1200);
    const pi = await info(p);
    check('pump arc: whole, cutaway, apart, water, closing; phone layout', pi.beats.join() === 'whole,cut,apart,water,end' && pi.layout === 'bottom', pi.beats.join());
    await go(p, pi.positions[1]); const cut = await info(p);
    await go(p, pi.positions[2]); const ap = await info(p);
    await go(p, pi.positions[3]); const wa = await info(p);
    check('pump states: cutaway view, apart with the impeller outlined, water flow on', cut.view === 'casingoff' && near(ap.explode, 1, 0.01) && ap.lit === 'impeller' && wa.flow && wa.view === 'xray', `${cut.view} ${ap.explode.toFixed(2)} ${ap.lit} ${wa.flow}`);
    {
      const bad = [];
      for (let k = 0; k <= 40; k++) {
        await p.evaluate((q) => window.scrollTo({ top: q * (document.documentElement.scrollHeight - innerHeight), behavior: 'instant' }), k / 40);
        await settle(p);
        const sh = (await info(p)).shot;
        if (sh.l < -1 || sh.r > 391 || sh.t < 0 || sh.b > 844) bad.push(`${k}:${sh.l},${sh.r}`);
      }
      check('phone: the machine stays fully in frame through every transition', bad.length === 0, bad.slice(0, 5).join(' '));
    }
    check('phone: numbered dots instead of leaders (pump: the impeller is 1)', await (async () => { await go(p, pi.positions[2]); await p.waitForTimeout(400); return p.evaluate(() => { const g = document.querySelector('#marks > g'); return g.getAttribute('display') !== 'none' && g.querySelector('.bd').getAttribute('display') === 'inline' && g.querySelector('line').getAttribute('display') === 'none' && !['none', 'normal'].includes(getComputedStyle(document.querySelector('.parts li'), '::before').content); }); })());
    check('phone: a numbered dot sits on a visible surface of the impeller (ray)', await (async () => { await go(p, pi.positions[2]); await p.waitForTimeout(600); return p.evaluate(() => { const g = document.querySelector('#marks > g .bd'); const m = /translate\(([\d.]+) ([\d.]+)\)/.exec(g.getAttribute('transform') ?? ''); return !!m && window.__story.pick(+m[1], +m[2]) === 'impeller'; }); })());
    check('phone: no sideways scroll', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await c.close();
  }

  // ======================= names while scrolling, text off the machine on a phone, the poster = the live first frame ================
  {
    // a steady scroll (700 px/s on desktop; 350 px/s on the phone profile, where the headless GPU draws about 9 frames/s) through the taken-apart panel; per frame: is the panel readable, are the names / dots there, does any panel cover the machine
    const steady = (page, litAt, from, to, speed = 0.7) => page.evaluate(async ([litAt, from, to, speed]) => {
      const beats = [...document.querySelectorAll('.beats > .beat')], max = document.documentElement.scrollHeight - innerHeight;
      const phone = document.documentElement.dataset.layout === 'bottom';
      let readable = 0, shown = 0, frames = 0, covered = 0, y = from * max, last = performance.now();
      scrollTo({ top: y, behavior: 'instant' });
      await new Promise((r) => setTimeout(r, 900));
      while (y < to * max) {
        await new Promise((r) => requestAnimationFrame(r));
        const now = performance.now(); y += speed * (now - last); last = now;
        scrollTo({ top: y, behavior: 'instant' });
        await new Promise((r) => requestAnimationFrame(r));
        frames++;
        const op = +getComputedStyle(beats[litAt].firstElementChild).opacity;
        if (op > 0.5) {
          readable++;
          const gs = [...document.querySelectorAll('#marks > g')];
          const ok = gs.length > 0 && gs.every((g) => g.getAttribute('display') !== 'none' && (phone ? +g.querySelector('.bd').style.opacity > 0.5 : +g.querySelector('.lb').style.opacity > 0.5));
          if (ok) shown++;
        }
        if (phone) {
          const b = window.__story.info().shot;
          for (const sec of beats) {
            const el = sec.firstElementChild, o = +getComputedStyle(el).opacity;
            if (o < 0.1) continue;
            const r = el.getBoundingClientRect();
            if (r.top < b.b - 2 && r.bottom > b.t + 2 && r.left < b.r && r.right > b.l) covered++;
          }
        }
      }
      return { frames, readable, shown, covered };
    }, [litAt, from, to, speed]);
    {
      const iA = ids.indexOf('apart');
      const c = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const dp = await c.newPage();
      watch(dp, 'desktop-steady');
      await dp.goto(`${server.url}story/`);
      await ready(dp);
      await dp.waitForTimeout(1500);
      const dpos = (await info(dp)).positions;
      const a = await steady(dp, iA, dpos[iA] - 0.1, dpos[iA] + 0.1);
      await c.close();
      check('desktop, scrolling: the names are up for at least 70 % of the time the taken-apart panel is readable', a.readable >= 3 && a.shown / a.readable >= 0.7, JSON.stringify(a));
    }
    for (const product of ['turbofan', 'pump-set']) {
      const c = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
      const p = await c.newPage();
      watch(p, 'phone-' + product);
      await p.goto(`${server.url}story/?product=${product}&lang=en`);
      await ready(p);
      await p.waitForTimeout(1500);
      const pi = await info(p), iA = pi.beats.indexOf('apart');
      const a = await steady(p, iA, pi.positions[iA] - 0.12, pi.positions[iA] + 0.12, 0.35), all = await steady(p, iA, 0.02, 0.98, 0.35);
      check(`phone ${product}, scrolling: the numbered dots are up for at least 70 % of the time the taken-apart panel is readable`, a.readable >= 4 && a.shown / a.readable >= 0.7, JSON.stringify(a));
      check(`phone ${product}: no visible panel overlaps the machine's screen box, at any point of a steady scroll`, a.covered + all.covered === 0, JSON.stringify({ near: a, all }));
      await c.close();
    }
    // poster vs live first frame: the machine's box in both, as a share of the viewport
    const sizes = [['1440', { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 }], ['820', { viewport: { width: 820, height: 1180 }, deviceScaleFactor: 1, hasTouch: true }], ['390', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true }]];
    const boxOf = (pg, a, base) => pg.evaluate(async ([a, base]) => {
      const load = (b64) => new Promise((res, rej) => { const im = new Image(); im.onload = () => { const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight; const x = c.getContext('2d'); x.drawImage(im, 0, 0); res({ d: x.getImageData(0, 0, c.width, c.height).data, w: c.width, h: c.height }); }; im.onerror = () => rej(new Error('decode')); im.src = 'data:image/png;base64,' + b64; });
      const A = await load(a), B = await load(base);
      let l = A.w, r = 0, t = A.h, b = 0;
      for (let y = 0; y < A.h; y++) for (let x = 0; x < A.w; x++) { const i = (y * A.w + x) * 4; if (Math.abs(A.d[i] - B.d[i]) + Math.abs(A.d[i + 1] - B.d[i + 1]) + Math.abs(A.d[i + 2] - B.d[i + 2]) > 70) { if (x < l) l = x; if (x > r) r = x; if (y < t) t = y; if (y > b) b = y; } }
      return { l: l / A.w, r: r / A.w, t: t / A.h, b: b / A.h };
    }, [a, base]);
    for (const product of ['turbofan', 'pump-set']) for (const [name, opts] of sizes) {
      const c = await browser.newContext(opts);
      const p = await c.newPage();
      watch(p, `poster-${product}-${name}`);
      await p.goto(`${server.url}story/?product=${product}&lang=en`);
      await ready(p);
      await p.waitForTimeout(2000);
      await p.waitForFunction(() => { const i = document.querySelector('#poster img'); return !i || (i.complete && i.naturalWidth > 0); });
      const iv = await info(p);
      const cover = '.beats, .bar, .credit, #marks, .skip { visibility: hidden !important; }';
      const shot = async (css) => { const h = await p.addStyleTag({ content: cover + css }); const buf = await p.screenshot(); await h.evaluate((n) => n.remove()); return buf.toString('base64'); };
      const empty = await shot('.poster, #gl { visibility: hidden !important; }');
      const live = await shot('.poster { visibility: hidden !important; }');
      const post = await shot('#gl { visibility: hidden !important; } body .poster, body .poster img { opacity: 1 !important; transition: none !important; }');
      const bl = await boxOf(p, live, empty), bp = await boxOf(p, post, empty);
      const d = Math.max(...['l', 'r', 't', 'b'].map((k) => Math.abs(bl[k] - bp[k])));
      check(`poster ${product} ${name}: the machine's box matches the live frame within 2 % of the viewport`, d <= 0.02, `live ${JSON.stringify(bl)} poster ${JSON.stringify(bp)} max diff ${(d * 100).toFixed(1)} %`);
      const f = iv.first, sh = iv.shot;
      const dd = f ? Math.max(Math.abs(f.l - sh.l) / innerWidthOf(opts), Math.abs(f.r - sh.r) / innerWidthOf(opts), Math.abs(f.t - sh.t) / innerHeightOf(opts), Math.abs(f.b - sh.b) / innerHeightOf(opts)) : 1;
      check(`poster ${product} ${name}: the live first frame is where the settled view is (no jump after the model swap)`, dd <= 0.02, `first ${JSON.stringify(f)} settled ${JSON.stringify(sh)}`);
      await c.close();
    }
  }

  // ======================= reduced motion: stepped static states ============================================================
  {
    const c = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
    const p = await c.newPage();
    watch(p, 'reduced');
    await p.goto(`${server.url}story/`);
    await ready(p);
    await p.waitForTimeout(1200);
    const rm = await info(p);
    const seen = [], steps = [];
    let snapped = true;
    for (let k = 0; k <= 20; k++) {
      await p.evaluate((q) => window.scrollTo({ top: q * (document.documentElement.scrollHeight - innerHeight), behavior: 'instant' }), k / 20);
      await p.waitForTimeout(150);
      const x = await info(p);
      seen.push(+x.explode.toFixed(3));
      steps.push(x.near);
      if (Math.abs(x.pe - x.target) > 1e-6) snapped = false;
    }
    check('reduced motion: every scroll position is a stepped state (exploded 0 or 1, no in-between)', seen.every((v) => v === 0 || v === 1) && snapped, [...new Set(seen)].join(','));
    check('reduced motion: the state changes per panel, in order, and nothing spins', steps.every((v, i) => i === 0 || v >= steps[i - 1]) && new Set(steps).size === rm.beats.length && !(await info(p)).playing, [...new Set(steps)].join(','));
    check('reduced motion: panels are plain (full opacity, no scroll fading)', await p.evaluate(() => [...document.querySelectorAll('.panel')].every((e) => getComputedStyle(e).opacity === '1')));
    await p.waitForTimeout(1500);
    const r0 = (await info(p)).renders;
    await p.waitForTimeout(800);
    check('reduced motion: nothing animates on the last panel either', (await info(p)).renders - r0 <= 1);
    await c.close();
  }

  // ======================= no WebGL: poster and text =======================================================================
  {
    const c = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await c.addInitScript(() => {
      const get = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (t, ...r) { return /webgl/i.test(String(t)) ? null : get.call(this, t, ...r); };
    });
    const p = await c.newPage();
    watch(p, 'no-webgl', /WebGL|webgl|context/i);
    await p.goto(`${server.url}story/`);
    await p.waitForFunction(() => document.body.dataset.gl === 'off', null, { timeout: 20000 });
    await p.waitForTimeout(600);
    const nw = await p.evaluate(() => ({
      canvas: !!document.querySelector('#gl canvas'), poster: getComputedStyle(document.querySelector('.poster')).opacity, img: !!document.querySelector('.poster img')?.complete,
      panels: document.querySelectorAll('main section').length, h1: document.querySelector('h1')?.innerText, actions: document.querySelectorAll('#end .acts a, #end .acts button').length,
    }));
    check('without WebGL: the poster stays, all panels and both actions are there, no canvas', !nw.canvas && nw.poster === '1' && nw.img && nw.panels >= 5 && nw.actions === 2 && /turbofan/i.test(nw.h1), JSON.stringify(nw));
    await c.close();
  }

  // ======================= embedded: the host owns the scroll ===============================================================
  {
    const c = await browser.newContext({ viewport: { width: 1200, height: 800 } });
    const p = await c.newPage();
    watch(p, 'embed');
    await p.goto(`${server.url}story/embed-demo.html`);
    let f;
    for (let k = 0; k < 100 && !(f = p.frames().find((x) => x !== p.mainFrame() && /story/.test(x.url()))); k++) await p.waitForTimeout(100);
    await f.waitForFunction(() => document.body.dataset.state === 'ready' && window.__story?.info().renders > 0, null, { timeout: 40000 });
    const fi = () => f.evaluate(() => window.__story.info());
    const still = () => f.waitForFunction(() => Math.abs(window.__story.info().pe - window.__story.info().target) < 1e-3, null, { timeout: 8000 });
    check('embed: no scroll of its own in the iframe, no header', await f.evaluate(() => getComputedStyle(document.documentElement).overflow === 'hidden' && getComputedStyle(document.querySelector('.bar')).display === 'none' && document.documentElement.dataset.mode === 'scroll'));
    const sect = await p.evaluate(() => { const s = document.querySelector('[data-showroom-section]'); return { top: s.offsetTop, h: s.offsetHeight }; });
    const span = sect.h - 800;
    const hostTo = async (q) => { await p.evaluate((y) => window.scrollTo({ top: y, behavior: 'instant' }), sect.top + q * span); await p.waitForTimeout(500); };
    await hostTo(0.5);
    const e1 = await fi();
    check('embed: the host script posts the progress and the story follows it', near(e1.progress, 0.5, 0.03) && e1.accepted > 0, `progress ${e1.progress.toFixed(3)}, accepted ${e1.accepted}`);
    await hostTo(0);
    await still();
    const top = await fi();
    await hostTo(0.62);
    await still();
    const later = await fi();
    check('embed: the scene moves with the host scroll', top.near === 0 && later.near > top.near, `near ${top.near} -> ${later.near}`);
    // junk messages: wrong type, wrong shapes, out of range, not a number
    const before = await fi();
    const junk = [
      { type: 'showroom-scroll', progress: 2 }, { type: 'showroom-scroll', progress: -0.1 }, { type: 'showroom-scroll', progress: '0.3' }, { type: 'showroom-scroll', progress: NaN },
      { type: 'showroom-scroll', progress: Infinity }, { type: 'showroom-scroll', progress: null }, { type: 'showroom-scroll', progress: [0.3] }, { type: 'showroom-scroll' },
      { type: 'other', progress: 0.3 }, { progress: 0.3 }, 'showroom-scroll', 0.3, null, [], { type: 'showroom-scroll', progress: { valueOf: 0.3 } },
    ];
    await p.evaluate((list) => { const w = document.querySelector('iframe').contentWindow; for (const m of list) w.postMessage(m, '*'); }, junk);
    await p.waitForTimeout(300);
    const after = await fi();
    check('embed: junk messages change nothing (wrong type, shape, range, not a number)', after.accepted === before.accepted && near(after.target, before.target, 1e-9) && after.rejected - before.rejected === junk.length, `accepted ${before.accepted} -> ${after.accepted}, rejected +${after.rejected - before.rejected} of ${junk.length}`);
    await f.evaluate(() => window.postMessage({ type: 'showroom-scroll', progress: 0.9 }, '*')); // from the frame itself, not the parent
    await p.waitForTimeout(200);
    const self = await fi();
    check('embed: a message from anyone but the parent window is ignored', self.accepted === before.accepted && near(self.target, before.target, 1e-9));
    await p.evaluate(() => document.querySelector('iframe').contentWindow.postMessage({ type: 'showroom-scroll', progress: 0.25 }, '*'));
    await p.waitForTimeout(200);
    check('embed: a valid message from the parent is accepted', near((await fi()).target, 0.25, 1e-6));
    // off screen: no frames (a tall block after the story pushes the iframe out of the viewport)
    await p.evaluate(() => { const d = document.createElement('div'); d.style.height = '3000px'; document.body.appendChild(d); });
    await hostTo(1);
    await p.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
    await p.waitForTimeout(900);
    const o0 = (await fi()).renders;
    await p.waitForTimeout(800);
    const o1 = (await fi()).renders;
    check('embed: no frames are drawn while the iframe is off screen', o1 - o0 <= 1, `${o1 - o0}`);
    await c.close();
  }

  check('no console errors', errors.length === 0, errors.slice(0, 4).join(' | '));
} finally {
  await browser.close();
  server.stop();
}
const bad = checks.filter((x) => !x).length;
console.log(`${bad ? 'FAIL' : 'ok'}: ${checks.length - bad}/${checks.length} scroll checks (${kind})`);
process.exit(bad ? 1 : 0);
