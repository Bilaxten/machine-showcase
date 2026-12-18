// Smoke checks for the Hangar environment (hooked from smoke.mjs: SMOKE_ONLY=hangar runs only this).
//   Called as smokeHangar({ newContext, url, check, watch, ready }).
// Covers: nothing hangar-specific on the first load, the lazy fetch and its size, switch and back, the three-way control (EN / TR,
// header widths, phone dock cycle), keys, deep link, embed + configurator, view modes / explode / x-ray readability, frame rate,
// story, Save PNG, reduced motion, and a product without a hangar showing no Hangar option.
import sharp from 'sharp';

/** Standard deviation of luminance of a PNG buffer (0 = blank). */
async function spread(buf) {
  const { data, info } = await sharp(buf).greyscale().raw().toBuffer({ resolveWithObject: true });
  let sum = 0, sum2 = 0;
  for (const v of data) { sum += v; sum2 += v * v; }
  const n = info.width * info.height, mean = sum / n;
  return Math.sqrt(sum2 / n - mean * mean);
}

export async function smokeHangar({ newContext, url, check, watch, ready }) {
  const E = (page, fn, arg) => page.evaluate(fn, arg);
  const idle = (page, extra = 600) => page.waitForFunction(() => !window.__showcase.busy, null, { timeout: 20000 }).then(() => page.waitForTimeout(extra));
  const cur = (page) => E(page, () => window.__showcase.environment.current);
  const hv = (page) => E(page, () => window.__showcase.environment.hangarVisibility);
  /** Frames per second over 90 frames (the paced requestAnimationFrame of the smoke: 60 is display speed). */
  const fps = (page) => E(page, () => new Promise((res) => { const ts = []; const f = (n) => { ts.push(n); if (ts.length < 91) requestAnimationFrame(f); else res(Math.round(90000 / (ts[90] - ts[0]))); }; requestAnimationFrame(f); }));
  const open = async (opts, q = '') => {
    const ctx = await newContext({ acceptDownloads: true, ...opts });
    const page = await ctx.newPage();
    watch(page);
    return { ctx, page, go: async (extra = q) => { await page.goto(url + extra); await ready(page); await page.waitForTimeout(500); } };
  };

  // ---- 1. first load: nothing hangar-specific is requested; picking it fetches one small chunk ---------------------------------------
  {
    const { ctx, page, go } = await open({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    const urls = [];
    let bytes = 0, after = false, extra = 0;
    page.on('response', async (r) => { try { const n = (await r.body()).length; if (after) extra += n; else bytes += n; urls.push(r.url()); } catch { /* aborted */ } });
    try {
      await go();
      await page.click('#btn-inspect');
      await idle(page);
      await E(page, () => window.__showcase.environment.set('wing', { instant: true }));
      await E(page, () => window.__showcase.environment.set('studio', { instant: true }));
      await page.waitForTimeout(400);
      const early = urls.filter((u) => /hangar/i.test(u));
      console.log(`     first load + Inspect + wing round trip: ${(bytes / 1024).toFixed(0)} kB over ${urls.length} requests`);
      check('hangar: nothing hangar-specific is requested on the first load (no chunk, no texture)', early.length === 0, early.join(' '));
      check('hangar: the page offers three environments, Studio first and pressed', await E(page, () => [...document.querySelectorAll('#env-seg button')].map((b) => `${b.dataset.env}:${b.getAttribute('aria-pressed')}`).join()) === 'studio:true,hangar:false,wing:false');
      await E(page, () => window.__showcase.app.airflow.set(true)); // the viewer opens with the airflow off: turn it on so the parked state is a change
      await page.waitForTimeout(700);
      const before = await E(page, () => ({ air: window.__showcase.app.airflow.on, play: window.__showcase.rig.playing }));
      after = true;
      await page.click('#env-seg [data-env="hangar"]');
      await page.waitForFunction(() => window.__showcase.environment.hangarVisibility > 0.97, null, { timeout: 40000 });
      await idle(page);
      const chunk = urls.filter((u) => /hangar/i.test(u));
      console.log(`     picking Hangar fetched ${chunk.length} file(s), ${(extra / 1024).toFixed(0)} kB`);
      check('hangar: choosing it fetches the hangar chunk, the mannequin and the props file (3 requests), <= 1.5 MB in all', chunk.length === 3 && chunk.some((u) => /\.js/.test(u)) && chunk.some((u) => /hangar-figure\.glb/.test(u)) && chunk.some((u) => /hangar-props\.glb/.test(u)) && extra <= 1.5 * 1024 * 1024 && extra > 1000, `${chunk.length} files, ${extra} bytes`);
      const parked = await E(page, () => ({ air: window.__showcase.app.airflow.on, play: window.__showcase.rig.playing }));
      check('hangar: the engine on its stand is not running: airflow off and the rotor still on entering (it was on before)', before.air && before.play && !parked.air && !parked.play, JSON.stringify({ before, parked }));
      check('hangar: the Hangar button is pressed, the URL says env=hangar', (await E(page, () => document.querySelector('#env-seg [data-env="hangar"]').getAttribute('aria-pressed'))) === 'true' && await page.waitForFunction(() => location.hash.includes('env=hangar'), null, { timeout: 2000 }).then(() => true, () => false));
      await E(page, () => window.__showcase.rig.setViewMode('normal', true)); // Inspect opens in x-ray (the stand is dimmed there: checked below)
      await page.waitForTimeout(900);
      const st = await E(page, () => { const e = window.__showcase.environment; return { cur: e.current, h: e.hangarVisibility, w: e.wingVisibility, s: e.standVisibility }; });
      check('hangar: fully in, the wing is out, the transport stand is on', st.cur === 'hangar' && st.h > 0.97 && st.w === 0 && st.s > 0.97, JSON.stringify(st));
      // the fade never pops
      await page.click('#env-seg [data-env="studio"]');
      await idle(page, 900);
      await page.waitForTimeout(400);
      check('hangar: leaving the hangar restores airflow and the rotor as they were', await E(page, () => window.__showcase.app.airflow.on && window.__showcase.rig.playing));
      check('hangar: back to Studio empties the hangar and clears the URL', (await cur(page)) === 'studio' && (await hv(page)) === 0 && !(await E(page, () => location.hash.includes('env='))));
      const again = urls.filter((u) => /hangar/i.test(u)).length;
      await page.click('#env-seg [data-env="hangar"]');
      await page.waitForFunction(() => window.__showcase.environment.hangarVisibility > 0.97, null, { timeout: 40000 });
      check('hangar: the second visit does not fetch again', urls.filter((u) => /hangar/i.test(u)).length === again);

      // fade: no frame-to-frame pop (a frame that took <= 45 ms never moves it by more than a third), done inside 0.8 s on a machine that keeps up
      await page.click('#env-seg [data-env="studio"]');
      await idle(page, 700);
      const fade = await E(page, () => new Promise((res) => {
        const e = window.__showcase.environment; let prev = e.hangarVisibility, pop = 0, last = performance.now(); const t0 = last, dts = [];
        e.set('hangar', { camera: false });
        const f = (n) => { const v = e.hangarVisibility, dt = n - last; last = n; dts.push(dt); if (dt <= 45) pop = Math.max(pop, Math.abs(v - prev)); prev = v; if (v > 0.99 || n - t0 > 4000) res({ v, ms: Math.round(n - t0), pop: +pop.toFixed(3), medianDt: Math.round(dts.sort((a, b) => a - b)[dts.length >> 1]) }); else requestAnimationFrame(f); };
        requestAnimationFrame(f);
      }));
      check('hangar: fades in without a pop, and within 0.8 s when frames keep up', fade.v > 0.99 && fade.pop < 0.35 && (fade.medianDt > 25 || fade.ms <= 800), JSON.stringify(fade));

      // keys: H toggles the hangar, W the wing; wing and hangar cross-fade
      await idle(page, 500);
      await page.keyboard.press('h'); await page.waitForTimeout(500);
      check('hangar: the H key leaves the hangar (back to Studio)', (await cur(page)) === 'studio');
      await page.keyboard.press('h'); await page.waitForTimeout(500);
      check('hangar: the H key enters the hangar', (await cur(page)) === 'hangar');
      await page.keyboard.press('w');
      await page.waitForFunction(() => { const e = window.__showcase.environment; return e.wingVisibility > 0.9 && e.hangarVisibility === 0; }, null, { timeout: 8000 }).catch(() => {});
      const cross = await E(page, () => { const e = window.__showcase.environment; return { cur: e.current, h: e.hangarVisibility, w: e.wingVisibility }; });
      check('hangar: W from the hangar goes to the wing, the hangar fades out', cross.cur === 'wing' && cross.h === 0 && cross.w > 0.9, JSON.stringify(cross));
      await E(page, () => window.__showcase.environment.set('hangar'));
      await idle(page, 900);

      // the wide pose
      const pose = await E(page, () => window.__showcase.environment.pose('hangarWide'));
      check('hangar: the hangarWide pose is exported', !!pose && pose.position.length === 3 && pose.target.length === 3, JSON.stringify(pose));

      // frame rate: the hangar must not cost more than a sliver of the studio's speed (x-ray + airflow, the heaviest view)
      await E(page, () => { window.__showcase.rig.setViewMode('xray', true); return window.__showcase.app.airflow.set(true); });
      await idle(page, 900);
      const fH = await fps(page);
      await E(page, () => window.__showcase.environment.set('studio', { instant: true }));
      await page.waitForTimeout(700);
      const fS = await fps(page);
      await E(page, () => window.__showcase.environment.set('hangar', { instant: true }));
      await page.waitForTimeout(500);
      console.log(`     fps (x-ray + airflow): studio ${fS}, hangar ${fH}`);
      check('hangar: frames stay near display speed (within 10 % of the studio in the same view, and >= 24 fps on this machine)', fH >= fS * 0.9 && fH >= 24, `studio ${fS}, hangar ${fH}`);

      // x-ray stays readable: the see-through engine keeps its contrast against the hangar, the stand dims
      const clip = { x: 520, y: 280, width: 560, height: 360 };
      const xr = await spread(await page.screenshot({ clip }));
      const standX = await E(page, () => window.__showcase.environment.standVisibility);
      check('hangar: x-ray with airflow stays readable (contrast in the engine region, the stand dims to 30 %)', xr > 25 && Math.abs(standX - 0.3) < 0.05, `spread ${xr.toFixed(1)}, stand ${standX}`);
      await E(page, () => window.__showcase.rig.setViewMode('casingoff', true));
      await idle(page, 900);
      const co = await E(page, () => { const e = window.__showcase.environment; return { h: e.hangarVisibility, s: e.standVisibility }; });
      check('hangar: casing off keeps the hangar and removes the stand', co.h > 0.97 && co.s === 0, JSON.stringify(co));
      await E(page, () => window.__showcase.rig.setViewMode('normal', true));
      await idle(page, 700);
      check('hangar: back to the full view brings the stand back', (await E(page, () => window.__showcase.environment.standVisibility)) > 0.97);
      await E(page, () => window.__showcase.rig.animateExplode(1));
      await idle(page, 1600);
      const ex = await E(page, () => { const e = window.__showcase.environment; return { h: e.hangarVisibility, s: e.standVisibility, ex: window.__showcase.explode }; });
      check('hangar: exploded, the room stays and the stand makes room', ex.h > 0.97 && ex.s === 0 && ex.ex > 0.95, JSON.stringify(ex));
      const exShot = await spread(await page.screenshot({ clip: { x: 300, y: 250, width: 800, height: 400 } }));
      check('hangar: the exploded engine is readable against the floor (contrast)', exShot > 25, `spread ${exShot.toFixed(1)}`);
      await E(page, () => window.__showcase.rig.animateExplode(0));
      await idle(page, 1600);

      // ground shadow sits on the hangar floor, not under the engine
      const ground = await E(page, () => { const s = window.__showcase; const g = s.environment; const box = s.rig.bounds(); let y = null; s.stage.scene.traverse((o) => { if (o.receiveShadow && o.isMesh && o.position) y = o.position.y; }); return { floor: y, engineMin: box.min.y, h: g.hangarVisibility }; });
      check('hangar: the contact shadow lies on the hangar floor, below the stand (not under the engine)', ground.floor !== null && ground.floor < ground.engineMin - 0.5, JSON.stringify(ground));

      // Save PNG keeps working
      await page.click('#btn-share');
      const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 8000 }), page.click('#share-png')]);
      const path = await dl.path();
      const { readFileSync } = await import('node:fs');
      const buf = readFileSync(path);
      check('hangar: Save PNG downloads a real image of the hangar view', buf.subarray(0, 4).toString('hex') === '89504e47' && buf.length > 20000 && (await spread(buf)) > 12, `${buf.length} bytes`);

      // the story keeps working and the visitor stays in the hangar
      await E(page, () => window.__showcase.rig.setViewMode('normal', true));
      await page.click('#btn-tour'); // the guided tour opens with the story chapter
      await page.waitForTimeout(1500);
      const s1 = await E(page, () => ({ active: window.__showcase.app.story.active, env: window.__showcase.environment.current, h: window.__showcase.environment.hangarVisibility }));
      await page.click('#tour-next'); await page.waitForTimeout(900);
      await page.click('#tour-next'); await page.waitForTimeout(900);
      const s2 = await E(page, () => ({ active: window.__showcase.app.story.active, env: window.__showcase.environment.current, h: window.__showcase.environment.hangarVisibility, count: document.querySelector('#tour-count').textContent }));
      check('hangar: the story runs inside the hangar and does not switch the environment', s1.active && s1.env === 'hangar' && s2.active && s2.env === 'hangar' && s2.h > 0.97 && s2.count === '3 of 6', JSON.stringify({ s1, s2 }));
      await page.keyboard.press('Escape');
      await page.waitForTimeout(900);
      check('hangar: leaving the story keeps the visitor in the hangar', (await cur(page)) === 'hangar' && !(await E(page, () => window.__showcase.app.story.active)));
    } finally { await ctx.close(); }
  }

  // ---- 2. deep link ------------------------------------------------------------------------------------------------------------
  {
    const { ctx, page, go } = await open({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    try {
      await go('#env=hangar');
      await page.waitForFunction(() => window.__showcase.environment.hangarVisibility > 0.9, null, { timeout: 10000 }).catch(() => {});
      check('hangar: #env=hangar deep link opens in the hangar', (await cur(page)) === 'hangar' && (await hv(page)) > 0.9, `${await cur(page)} ${await hv(page)}`);
      await page.click('#btn-inspect');
      await page.waitForTimeout(1500);
      check('hangar: opened by link and entering the viewer, the engine stays parked (airflow off, rotor still)', await E(page, () => !window.__showcase.app.airflow.on && !window.__showcase.rig.playing));
    } finally { await ctx.close(); }
  }

  // ---- 3. embed + configurator -----------------------------------------------------------------------------------------------------
  {
    const { ctx, page, go } = await open({ viewport: { width: 600, height: 400 }, deviceScaleFactor: 1 });
    try {
      await go('?embed=1&env=hangar&airflow=0');
      await page.waitForFunction(() => window.__showcase.environment.hangarVisibility > 0.9, null, { timeout: 10000 }).catch(() => {});
      check('hangar: embed param env=hangar opens the embed in the hangar', (await cur(page)) === 'hangar' && (await hv(page)) > 0.9, `${await cur(page)} ${await hv(page)}`);
    } finally { await ctx.close(); }
    const ea = await open({ viewport: { width: 600, height: 400 }, deviceScaleFactor: 1 });
    try {
      await ea.go('?embed=1&env=hangar&airflow=1');
      await ea.page.waitForTimeout(800);
      check('hangar: an explicit airflow=1 in the embed address wins over the parked engine', await E(ea.page, () => window.__showcase.app.airflow.on));
      await ea.ctx.close();
    } finally { await ctx.close(); }
    const d = await open({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    try {
      await d.go();
      await d.page.click('#btn-inspect');
      await d.page.click('#btn-embed');
      await d.page.waitForSelector('#embed-config:not([hidden]) [data-f=env] .seg button[data-v=hangar]', { timeout: 6000 });
      const labels = await E(d.page, () => [...document.querySelectorAll('#embed-config [data-f=env] .seg button')].map((b) => b.textContent).join('|'));
      await d.page.click('#embed-config [data-f=env] .seg button[data-v=hangar]');
      await d.page.waitForTimeout(300);
      const code = await d.page.locator('#embed-config .ecfg-code').inputValue();
      check('hangar: the embed configurator offers Studio | Hangar | On the wing and writes env=hangar into the snippet', labels === 'Studio|Hangar|On the wing' && /env=hangar/.test(code), `${labels} ${code.slice(0, 120)}`);
    } finally { await d.ctx.close(); }
  }

  // ---- 4. the control: header widths, TR, phone dock, a11y ------------------------------------------------------------------------
  for (const [w, h] of [[1440, 900], [1180, 820], [900, 1000], [768, 1024], [721, 900]]) {
    const { ctx, page, go } = await open({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
    try {
      await go();
      await page.click('#btn-inspect');
      for (const lang of ['en', 'tr']) {
        if (lang === 'tr') { await page.click('#controls .lang button[data-lang="tr"]'); await page.waitForTimeout(700); }
        const g = await E(page, () => {
          const seg = document.getElementById('env-seg'), r = seg.getBoundingClientRect();
          const others = [...document.querySelectorAll('#top h1, #top .btn.tool, #top .credit')].filter((e) => e.getClientRects().length).map((e) => e.getBoundingClientRect());
          const hit = others.some((o) => !(o.right <= r.left + 0.5 || o.left >= r.right - 0.5 || o.bottom <= r.top + 0.5 || o.top >= r.bottom - 0.5));
          const btns = [...seg.querySelectorAll('button')].map((b) => ({ t: b.textContent, l: b.getBoundingClientRect().left, r: b.getBoundingClientRect().right, label: b.title }));
          return { l: r.left, r: r.right, vw: innerWidth, sw: document.documentElement.scrollWidth, hit, aria: seg.getAttribute('aria-label'), btns };
        });
        check(`hangar: ${w}px ${lang.toUpperCase()}: the three-way control fits the header, overlaps nothing, no overflow`, g.l >= 0 && g.r <= g.vw && !g.hit && g.sw <= g.vw && g.btns.length === 3 && g.btns.every((b) => b.r - b.l >= 40), JSON.stringify(g));
        const want = lang === 'en' ? { aria: 'Environment', t: 'Studio|Hangar|Wing', title: 'Show in the hangar (H)' } : { aria: 'Ortam', t: 'Stüdyo|Hangar|Kanat', title: 'Hangarda göster (H)' };
        check(`hangar: ${w}px ${lang.toUpperCase()}: screen-reader group label, button names and tooltips are translated`, g.aria === want.aria && g.btns.map((b) => b.t).join('|') === want.t && g.btns[1].label === want.title, JSON.stringify(g.btns));
        if (w !== 1440) break; // widths other than the desktop: EN only for the fit, TR is the wider case so run it at the narrowest too
      }
      if (w === 721) {
        await page.click('#controls .lang button[data-lang="tr"]'); await page.waitForTimeout(700);
        const g = await E(page, () => { const r = document.getElementById('env-seg').getBoundingClientRect(); const others = [...document.querySelectorAll('#top h1, #top .btn.tool, #top .credit')].filter((e) => e.getClientRects().length).map((e) => e.getBoundingClientRect()); return { r: r.right, vw: innerWidth, hit: others.some((o) => !(o.right <= r.left + 0.5 || o.left >= r.right - 0.5 || o.bottom <= r.top + 0.5 || o.top >= r.bottom - 0.5)) }; });
        check('hangar: 721px TR: the control still fits the icon-only header', g.r <= g.vw && !g.hit, JSON.stringify(g));
      }
    } finally { await ctx.close(); }
  }
  {
    const { ctx, page, go } = await open({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
    try {
      await go();
      await page.tap('#btn-inspect');
      await page.waitForTimeout(1200);
      check('hangar: phone 390: the dock button is the entry (the header control is hidden)', await E(page, () => document.getElementById('env-seg').getClientRects().length === 0 && document.getElementById('btn-env').getClientRects().length > 0));
      const seen = [];
      for (let i = 0; i < 3; i++) {
        await page.tap('#btn-env');
        await page.waitForTimeout(900);
        seen.push(await cur(page));
      }
      check('hangar: phone: the dock button steps Studio -> Hangar -> Wing -> Studio', seen.join() === 'hangar,wing,studio', seen.join());
      await E(page, () => window.__showcase.environment.set('studio', { instant: true }));
      await page.waitForTimeout(800);
      const fPhoneStudio = await fps(page);
      await page.tap('#btn-env'); await idleSafe(page);
      const f = await fps(page);
      console.log(`     phone hangar fps: ${f}`);
      check('hangar: phone 390x844: frames stay near display speed (>= 24 fps; the studio view is measured beside it)', f >= 24 && f >= fPhoneStudio * 0.85, `hangar ${f} fps, studio ${fPhoneStudio} fps`);
      check('hangar: phone: no horizontal overflow', await E(page, () => document.documentElement.scrollWidth <= innerWidth));
    } finally { await ctx.close(); }
  }

  // ---- 5. reduced motion: the switch is immediate ----------------------------------------------------------------------------------
  {
    const { ctx, page, go } = await open({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, reducedMotion: 'reduce' });
    try {
      await go();
      await page.click('#btn-inspect');
      await page.waitForTimeout(300);
      await page.click('#env-seg [data-env="hangar"]');
      await page.waitForTimeout(500);
      check('hangar: reduced motion: the switch is immediate (no fade)', (await hv(page)) === 1 && (await cur(page)) === 'hangar', String(await hv(page)));
    } finally { await ctx.close(); }
  }

  // ---- 6. a product without a hangar shows no Hangar option ---------------------------------------------------------------------------
  {
    const { ctx, page, go } = await open({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    try {
      await go('?product=placeholder');
      const g = await E(page, () => ({ seg: !!document.getElementById('env-seg'), btn: !!document.getElementById('btn-env'), has: window.__showcase.environment?.has, hangar: !!document.querySelector('[data-env="hangar"]') }));
      check('hangar: a product without environments shows no Hangar option', !g.hangar && !g.seg && !g.btn && !g.has, JSON.stringify(g));
    } finally { await ctx.close(); }
  }

  async function idleSafe(page) { await page.waitForTimeout(1500); }
}
