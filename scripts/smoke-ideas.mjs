// Smoke checks for the "ideas" round: poster-first loading, the Share popover with its QR code, selection isolation, camera move timing,
// per-mode lighting. Hooked into scripts/smoke.mjs by one line. SMOKE_ONLY=ideas re-runs just this file's checks.
export async function smokeIdeas({ newContext, check, url, ready, settle, watch }) {
  const S = (page, fn, arg) => page.evaluate(fn, arg);

  // ---- poster first: the still is on screen before the canvas draws; the loader hands over to the live canvas
  {
    const ctx = await newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage(); watch(page);
    // hold the model back, so "before the canvas" is a state the test can look at
    // the model is held until the check has looked at the still (a gate, not a timer: a slow machine cannot let it finish first)
    let release; const gate = new Promise((r) => { release = r; });
    await page.route('**/model*.glb', async (route) => { await gate; await route.continue(); }); // the light model too: it loads first
    await page.goto(`${url}#lang=en`);
    await page.waitForFunction(() => { const i = document.querySelector('#loader .poster img'); return i && i.complete && i.naturalWidth > 0 && getComputedStyle(i).opacity === '1'; }, null, { timeout: 8000 }).catch(() => {});
    const early = await S(page, () => { const i = document.querySelector('#loader .poster img'); const r = i?.getBoundingClientRect(); return { src: i?.dataset.still, w: i?.naturalWidth, vis: !!i && getComputedStyle(i).opacity === '1' && r.width >= innerWidth - 1 && r.height >= innerHeight - 1, state: document.body.dataset.state, live: !!window.__showcase, bar: !!document.querySelector('#loader #progress') }; });
    check('poster: the still (desktop) fills the loader and is visible before the canvas has drawn, with a progress bar', early.vis && early.src === 'desktop.webp' && early.state === 'loading' && !early.live && early.bar, JSON.stringify(early));
    release();
    await ready(page); await page.waitForTimeout(900);
    const late = await S(page, () => ({ op: getComputedStyle(document.getElementById('loader')).opacity, none: getComputedStyle(document.getElementById('loader')).pointerEvents === 'none' }));
    check('poster: when the live canvas is ready the loader (poster) fades out and stops catching clicks', Number(late.op) < 0.05 && late.none, JSON.stringify(late));
    await ctx.close();

    const sizes = {};
    for (const n of ['desktop', 'portrait', 'phone', 'embed']) sizes[n] = await (await fetch(`${url}poster/${n}.webp`)).arrayBuffer().then((b) => b.byteLength);
    check('poster: four webp stills (desktop, portrait, phone, embed), each under 60 kB', Object.values(sizes).every((b) => b > 2000 && b < 60 * 1024), JSON.stringify(sizes));

    const pick = async (opts, hash = '', q = '') => {
      const c = await newContext(opts); const p = await c.newPage(); watch(p);
      let release; const gate = new Promise((r2) => { release = r2; });
      await p.route('**/model.glb', async (route) => { await gate; await route.continue(); });
      await p.goto(`${url}${q}${hash}`);
      await p.waitForTimeout(500);
      const r = await S(p, () => document.querySelector('#loader .poster img')?.dataset.still ?? null);
      release(); await c.close(); return r;
    };
    const phone = await pick({ viewport: { width: 390, height: 844 } });
    const tab = await pick({ viewport: { width: 820, height: 1180 } });
    const emb = await pick({ viewport: { width: 600, height: 400 } }, '', '?embed=1');
    const deep = await pick({ viewport: { width: 1440, height: 900 } }, '#hotspot=combustor');
    check('poster: the right still per aspect (phone, portrait tablet, embed); a deep link to a view has none', phone === 'phone.webp' && tab === 'portrait.webp' && emb === 'embed.webp' && deep === null, JSON.stringify({ phone, tab, emb, deep }));
  }

  // ---- Share: one popover (header), link copy, QR code, Esc and outside press close it, TR strings
  {
    const ctx = await newContext({ viewport: { width: 1440, height: 900 } });
    if (!process.env.BROWSER || process.env.BROWSER === 'chromium') { try { await ctx.grantPermissions(['clipboard-read', 'clipboard-write']); } catch { /* no clipboard permission names */ } }
    const page = await ctx.newPage(); watch(page);
    await page.goto(`${url}#lang=en`); await ready(page);
    await page.locator('#btn-inspect').click(); await settle(page, 600);
    await page.locator('#btn-viewlink').click();
    await page.waitForSelector('#viewlink.open', { timeout: 2000 });
    const items = await S(page, () => ({ labels: [...document.querySelectorAll('#viewlink .vl-item:not([hidden]) .lbl')].map((e) => e.textContent), png: !!document.getElementById('btn-png'), native: !document.getElementById('vl-native').hidden }));
    check('share: one Share button in the header opens a popover with Copy link and Save PNG (no system sheet on a mouse device); the old Save PNG button is gone', items.labels.join('|') === 'Copy link to this view|Save PNG|Embed on your site' && !items.png && !items.native, JSON.stringify(items));
    await page.waitForFunction(() => document.querySelector('#vl-qr path')?.getAttribute('d')?.length > 200, null, { timeout: 4000 }).catch(() => {});
    const qr = await S(page, () => { const c = document.getElementById('vl-qr'); const r = c.getBoundingClientRect(); const vb = c.viewBox.baseVal.width; return { w: Math.round(r.width), h: Math.round(r.height), modules: vb, dLen: c.querySelector('path')?.getAttribute('d')?.length ?? 0, label: c.getAttribute('aria-label'), shown: document.querySelector('#viewlink .vl-qr').dataset.on, canvases: document.querySelectorAll('canvas').length }; });
    check('share: the QR code of the view link renders (square SVG with its modules, labelled; the page still has one canvas)', qr.w >= 100 && qr.w === qr.h && qr.modules >= 29 && qr.dLen > 200 && qr.shown === '1' && /QR/.test(qr.label) && qr.canvases === 1, JSON.stringify(qr));
    // the popover is gone when its fade has ended: wait for that (up to 4 s), not a fixed guess a loaded machine can overrun
    const gone = () => page.waitForFunction(() => document.getElementById('viewlink').hidden, null, { timeout: 4000 }).catch(() => {});
    await page.keyboard.press('Escape');
    await gone();
    const closedEsc = await S(page, () => document.getElementById('viewlink').hidden);
    await page.locator('#btn-viewlink').click(); await page.waitForSelector('#viewlink.open');
    await page.mouse.click(300, 500);
    await gone();
    const closedOut = await S(page, () => document.getElementById('viewlink').hidden);
    check('share: Esc closes the popover, and so does a press outside it', closedEsc && closedOut, JSON.stringify({ closedEsc, closedOut }));
    await page.evaluate(() => window.__showcase.hotspots.open('turbine', { instant: true })); await settle(page, 500);
    await page.locator('#btn-viewlink').click(); await page.waitForSelector('#viewlink.open');
    await page.locator('#vl-copy').click();
    await page.waitForTimeout(500);
    const clip = await page.evaluate(() => navigator.clipboard.readText()).catch(() => '');
    const toast = await page.locator('#toast.on').textContent().catch(() => '');
    check('share: "Copy link to this view" copies the address with the view state, shows "Copied" and closes the popover', (clip === '' && process.env.BROWSER && process.env.BROWSER !== 'chromium' || /#.*hotspot=turbine/.test(clip)) && toast === 'Copied' && (await S(page, () => document.getElementById('viewlink').hidden)), JSON.stringify({ clip, toast }));
    await page.locator('.lang:not(.intro-lang) button[data-lang="tr"]').click(); await page.waitForFunction(() => !document.body.classList.contains('lang-swap'), null, { timeout: 4000 });
    const tr = await S(page, () => ({ btn: document.querySelector('#btn-viewlink .lbl').textContent, copy: document.querySelector('#vl-copy .lbl').textContent, png: document.querySelector('#vl-png .lbl').textContent, card: document.querySelector('#hs-panel .card-viewlink')?.getAttribute('aria-label') }));
    check('share: Turkish strings (Paylaş, link, PNG kaydet)', tr.btn === 'Paylaş' && /kopyala/.test(tr.copy) && tr.png === 'PNG kaydet' && /Paylaş/.test(tr.card ?? ''), JSON.stringify(tr));
    await ctx.close();

    const mc = await newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await mc.addInitScript(() => { window.__shared = null; Object.defineProperty(navigator, 'share', { value: (d) => { window.__shared = d; return Promise.resolve(); }, configurable: true }); });
    const mp = await mc.newPage(); watch(mp);
    await mp.goto(`${url}#lang=en`); await ready(mp);
    await mp.locator('#btn-inspect').tap(); await settle(mp, 600);
    await mp.locator('#btn-viewlink').tap(); await mp.waitForSelector('#viewlink.open', { timeout: 2000 });
    await mp.waitForTimeout(500); // the popover scales in
    const ph = await S(mp, () => { const r = document.getElementById('viewlink').getBoundingClientRect(); const items = [...document.querySelectorAll('#viewlink .vl-item:not([hidden])')].map((e) => ({ id: e.id, h: Math.round(e.getBoundingClientRect().height) })); return { inView: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight, items }; });
    check('share: on a phone the system share sheet is the first entry, every target is 44 px, the sheet stays in view', ph.inView && ph.items[0]?.id === 'vl-native' && ph.items.length === 4 && ph.items.every((i) => i.h >= 44), JSON.stringify(ph));
    await mp.locator('#vl-native').tap(); await mp.waitForTimeout(600);
    const shared = await S(mp, () => window.__shared);
    check('share: the system share sheet gets the view link', !!shared && /^https?:/.test(shared.url ?? ''), JSON.stringify(shared));
    await mc.close();
  }

  // ---- selection isolation, camera move timing, per-mode lighting
  {
    const ctx = await newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage(); watch(page);
    await page.goto(`${url}#lang=en`); await ready(page);
    await page.locator('#btn-inspect').click(); await settle(page, 800);
    const iso = (ids) => S(page, (ids) => Object.fromEntries(ids.map((id) => [id, window.__showcase.rig.isolation(id)])), ids);
    await page.evaluate(() => window.__showcase.hotspots.open('combustor'));
    await settle(page, 1000);
    const sel = await iso(['combustor_case', 'combustor', 'fan', 'compressor_hp', 'turbine_lp']);
    const others = ['fan', 'compressor_hp', 'turbine_lp'].map((k) => sel[k]);
    check('isolation: selecting a part fades the others to a ghost (about 22 %) and lifts the selected part towards the camera', others.every((o) => o.factor < 0.3 && o.lift === 0) && sel.combustor_case.factor === 1 && sel.combustor_case.lift > 0.03, JSON.stringify(sel));
    const free = await S(page, () => { const s = window.__showcase; return { pick: s.rig.pickables().length, all: s.rig.allMeshes.length }; });
    check('isolation: ghosted parts stay in the scene and pickable (a click on one selects it)', free.pick > free.all * 0.5, JSON.stringify(free));
    await page.evaluate(() => window.__showcase.hotspots.close());
    await page.waitForTimeout(900);
    const back = await iso(['fan', 'compressor_hp', 'combustor_case']);
    check('isolation: closing the card restores every part (ghost factor 1, no lift) within 0.9 s', Object.values(back).every((b) => b.factor === 1 && b.lift === 0), JSON.stringify(back));
    // camera move table: a hop, and a move across the model; both inside 0.8 to 1.6 s, the long one longer, wall time close to the plan
    const moveOf = async (id) => { await page.evaluate((id) => window.__showcase.hotspots.open(id), id); await settle(page, 300); return S(page, () => ({ ...window.__showcase.stage.lastMove })); };
    await page.evaluate(() => window.__showcase.stage.resetView(true));
    const m1 = await moveOf('compressor'), m2 = await moveOf('combustor'), m3 = await moveOf('exhaust');
    const inTable = [m1, m2, m3].every((m) => m.seconds >= 0.8 - 1e-6 && m.seconds <= 1.6 + 1e-6 && m.ms >= m.seconds * 1000 - 120 && m.ms <= m.seconds * 1000 + 700);
    check('camera: every move lasts 0.8 to 1.6 s from the table, scaled by distance (the three moves differ)', inTable && new Set([m1, m2, m3].map((m) => m.seconds.toFixed(2))).size > 1, JSON.stringify({ m1, m2, m3 }));
    const tourMove = await (async () => { await page.evaluate(() => { window.__showcase.hotspots.close(); window.__showcase.tourStart(1); }); await settle(page, 400); await page.evaluate(() => window.__showcase.app.tour.next()); await settle(page, 400); return S(page, () => ({ ...window.__showcase.stage.lastMove })); })();
    check('camera: the tour glides within the upper end of the table (1.2 to 1.6 s)', tourMove.seconds >= 1.2 - 1e-6 && tourMove.seconds <= 1.6 + 1e-6, JSON.stringify(tourMove));
    await page.evaluate(() => { window.__showcase.tourStop(); window.__showcase.hotspots.close(); });
    await page.waitForTimeout(300);
    // lighting: x-ray dims the environment and raises the rim; exploded raises the rim; both ease back
    const L = () => S(page, () => { const s = window.__showcase.stage; return { env: s.scene.environmentIntensity, rim: s.rim.intensity, key: s.key.intensity }; });
    await page.evaluate(() => { window.__showcase.rig.setViewMode('normal', true); window.__showcase.rig.cancelExplode(); window.__showcase.rig.setExplode(0); }); await page.waitForTimeout(900);
    const n0 = await L();
    await page.evaluate(() => window.__showcase.rig.setViewMode('xray', true)); await page.waitForTimeout(700);
    const x = await L();
    await page.evaluate(() => window.__showcase.rig.setViewMode('normal', true)); await page.evaluate(() => window.__showcase.rig.setExplode(1)); await page.waitForTimeout(700);
    const e = await L();
    await page.evaluate(() => window.__showcase.rig.setExplode(0)); await page.waitForTimeout(700);
    const n1 = await L();
    check('lighting: x-ray dims the ambient and lifts the rim, exploded lifts the rim; normal returns to the base', x.env < n0.env * 0.8 && x.rim > n0.rim * 1.4 && e.rim > n0.rim * 1.3 && Math.abs(n1.rim - n0.rim) < 0.02 && Math.abs(n1.env - n0.env) < 0.02, JSON.stringify({ n0, x, e, n1 }));
    await ctx.close();

    // reduced motion: the ghost is immediate, nothing lifts
    const rc = await newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
    const rp = await rc.newPage(); watch(rp);
    await rp.goto(`${url}#lang=en`); await ready(rp);
    await rp.locator('#btn-inspect').click(); await rp.waitForTimeout(600);
    await rp.evaluate(() => window.__showcase.hotspots.open('combustor')); await rp.waitForTimeout(500);
    const r = await S(rp, () => ({ fan: window.__showcase.rig.isolation('fan'), sel: window.__showcase.rig.isolation('combustor_case') }));
    check('isolation: reduced motion ghosts the others at once and does not lift the selected part', r.fan.factor < 0.3 && r.sel.lift === 0, JSON.stringify(r));
    await rc.close();
  }
}
