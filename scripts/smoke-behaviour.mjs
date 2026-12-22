// Behaviour checks: the camera after a close-up (card closed, Explode all / Assemble, view mode, slider), the free area for a close-up,
// the narrow-screen fit, Escape as one stack of layers, popover focus and resize, links (flushHash, hash-only change, #tour=1.5), no text selection on the stage.
// Hooked into scripts/smoke.mjs by one line. SMOKE_ONLY=behaviour re-runs just this file's checks.
export async function smokeBehaviour({ newContext, check, url, ready, settle, watch }) {
  /** Is the model's real silhouette inside the free area between the panels (4 px give)? */
  const inside = (pg) => pg.evaluate(() => {
    const s = window.__showcase, i = s.freeInsets, r = s.silhouetteRect();
    return r.l >= i.left - 4 && r.r <= innerWidth - i.right + 4 && r.t >= i.top - 4 && r.b <= innerHeight - i.bottom + 4;
  });
  const cam = (pg) => pg.evaluate(() => window.__showcase.stage.camera.position.toArray());
  const idle = (pg) => pg.waitForFunction(() => !window.__showcase.busy, null, { timeout: 8000 }).then(() => pg.waitForTimeout(900));

  // ---- desktop: the camera after a close-up
  {
    const ctx = await newContext({ viewport: { width: 1440, height: 900 } });
    const pg = await ctx.newPage(); watch(pg);
    await pg.goto(`${url}#lang=en`); await ready(pg);
    await pg.locator('#btn-inspect').click(); await idle(pg);
    const ids = await pg.evaluate(() => window.__showcase.hotspots.ids());
    const open = async (id) => { await pg.evaluate((i) => window.__showcase.hotspots.open(i), id); await idle(pg); };
    // the close-up keeps the chosen part whole inside the free area (part list, card, dock)
    const out = [];
    for (const id of [ids[0], ids[2], ids[ids.length - 1]]) {
      await open(id);
      const o = await pg.evaluate((i) => { const s = window.__showcase, p = s.partRect([s.hotspots.defOf(i).part]), n = s.freeInsets; return p.l >= n.left - 3 && p.r <= innerWidth - n.right + 3 && p.t >= n.top - 3 && p.b <= innerHeight - n.bottom + 3; }, id);
      if (!o) out.push(id);
    }
    check('close-up: the chosen part sits entirely inside the free area (list left, card right, dock below)', out.length === 0, out.join(','));
    await pg.locator('.hs-close').click(); await idle(pg);
    check('closing the card eases the camera back: the whole machine inside the free area', (await inside(pg)) && !(await pg.evaluate(() => window.__showcase.stage.focused)));
    await open(ids[2]);
    await pg.locator('#view-seg [data-view="xray"]').click(); await idle(pg);
    check('a view-mode change from a close-up shows the whole machine', await inside(pg));
    await pg.locator('#view-seg [data-view="normal"]').click(); await idle(pg);
    await open(ids[2]);
    await pg.keyboard.press('e'); await idle(pg); await pg.waitForTimeout(1500);
    check('Explode all from a close-up ends with the whole exploded machine inside the free area', await inside(pg));
    await open(ids[2]);
    await pg.keyboard.press('e'); await idle(pg); await pg.waitForTimeout(1500);
    check('Assemble from a close-up ends with the whole machine inside the free area', await inside(pg));
    // the slider: the close-up holds while it is dragged, the release brings the camera back
    await open(ids[2]);
    await pg.evaluate(() => { const sl = document.getElementById('explode'); sl.value = '70'; sl.dispatchEvent(new Event('input', { bubbles: true })); });
    await pg.waitForTimeout(300);
    check('the slider closes an open card at once (one rule for every card)', await pg.evaluate(() => !window.__showcase.openHotspot));
    await pg.evaluate(() => document.getElementById('explode').dispatchEvent(new Event('change', { bubbles: true })));
    await idle(pg);
    check('the slider release refits the whole machine', (await inside(pg)) && !(await pg.evaluate(() => window.__showcase.stage.focused)));
    // a camera the visitor moved stays when the card closes; Explode all / Assemble still keep the whole machine in the frame
    await open(ids[2]);
    await pg.mouse.move(520, 700); await pg.mouse.down(); await pg.mouse.move(640, 740, { steps: 8 }); await pg.mouse.up(); await pg.waitForTimeout(1500);
    const before = await cam(pg);
    if (await pg.evaluate(() => !!window.__showcase.openHotspot)) await pg.locator('.hs-close').click(); // the drag may have hidden the part, which closes its card by itself
    await idle(pg);
    const after = await cam(pg);
    check('a hand-moved camera stays where it is when the card closes', before.every((v, k) => Math.abs(v - after[k]) < 0.05), JSON.stringify([before, after]));
    await pg.keyboard.press('e'); await idle(pg); await pg.waitForTimeout(1500);
    const a1 = await inside(pg);
    await pg.keyboard.press('e'); await idle(pg); await pg.waitForTimeout(1500);
    check('after a hand-moved camera, Explode all and Assemble keep the whole machine in the frame', a1 && (await inside(pg)));
    await ctx.close();
  }

  // ---- small screens: the home pose fills the free width; turned to the long side the camera eases out, and back; a hand-set distance stays
  for (const [w, h] of [[390, 844], [360, 740], [768, 1024]]) {
    for (const product of ['turbofan', 'pump-set']) {
      const ctx = await newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true });
      const pg = await ctx.newPage(); watch(pg);
      await pg.goto(`${url}?product=${product}#lang=en`); await ready(pg);
      await pg.locator('#btn-inspect').tap(); await idle(pg); await pg.waitForTimeout(1500);
      /** Turns the camera `deg` about the vertical axis at its present distance (as a drag does) and lets the framing answer. */
      const turn = async (deg) => {
        await pg.evaluate((d) => {
          const s = window.__showcase, cam = s.stage.camera, t = s.stage.controls.target, off = cam.position.clone().sub(t);
          const a = Math.atan2(off.z, off.x) + d * Math.PI / 180, r = Math.hypot(off.x, off.z);
          cam.position.set(t.x + r * Math.cos(a), t.y + off.y, t.z + r * Math.sin(a));
        }, deg);
        await pg.waitForTimeout(700);
        return pg.evaluate(() => { const s = window.__showcase, i = s.freeInsets, q = s.silhouetteRect(); return { w: (q.r - q.l) / (innerWidth - i.left - i.right), h: (q.b - q.t) / (innerHeight - i.top - i.bottom), d: s.stage.camera.position.distanceTo(s.stage.controls.target) }; });
      };
      const home = await turn(0);
      let worst = 0;
      for (let a = 30; a <= 360; a += 30) worst = Math.max(worst, (await turn(30)).w);
      const back = await turn(0);
      check(`${product} ${w}x${h}: the home pose fills the free area (width or height 82 to 95 %)`, Math.max(home.w, home.h) >= 0.82 && home.w <= 0.95, JSON.stringify(home));
      check(`${product} ${w}x${h}: turned all the way round it never leaves the free width, and the distance comes back`, worst <= 1 && Math.abs(back.d - home.d) < 0.03 * home.d, JSON.stringify({ worst, home: home.d, back: back.d }));
      await pg.evaluate(() => window.__showcase.stage.renderer.domElement.dispatchEvent(new WheelEvent('wheel', { deltaY: -240, bubbles: true, cancelable: true })));
      await pg.waitForTimeout(1500);
      const near = await turn(0), side = await turn(90);
      check(`${product} ${w}x${h}: a distance set by hand is kept while turning`, near.d < home.d * 0.98 && Math.abs(side.d - near.d) < 0.02 * near.d, JSON.stringify({ home: home.d, near: near.d, side: side.d }));
      await ctx.close();
    }
  }

  // ---- Escape is one stack of layers; popover focus; resize; links
  {
    const ctx = await newContext({ viewport: { width: 1440, height: 900 } });
    const pg = await ctx.newPage(); watch(pg);
    await pg.goto(`${url}#lang=en`); await ready(pg);
    await pg.locator('#btn-inspect').click(); await idle(pg);
    const shown = (sel) => pg.evaluate((q) => document.querySelector(q)?.classList.contains('open') ?? false, sel);
    await pg.locator('#btn-quote').dblclick(); await pg.waitForTimeout(900);
    check('a double-click on Request a quote leaves it open', await shown('#quote'));
    await pg.keyboard.press('Escape'); await pg.waitForTimeout(500);
    await pg.locator('#btn-quote').click(); await pg.waitForTimeout(700);
    check('a popover takes the keyboard in (focus lands inside it)', await pg.evaluate(() => !!document.activeElement?.closest('#quote')));
    await pg.setViewportSize({ width: 1000, height: 800 }); await pg.waitForTimeout(400);
    check('an open popover follows a resize (still on screen)', await pg.evaluate(() => { const r = document.getElementById('quote').getBoundingClientRect(); return r.right <= innerWidth + 1 && r.left >= -1; }));
    await pg.setViewportSize({ width: 1440, height: 900 }); await pg.waitForTimeout(300);
    await pg.keyboard.press('Escape'); await pg.waitForTimeout(500);
    check('Escape closes the Request a quote popover', !(await shown('#quote')));
    await pg.keyboard.press('t');
    await pg.waitForFunction(() => window.__showcase.app.story.active, null, { timeout: 10000 }).catch(() => {});
    await pg.locator('#btn-viewlink').click(); await pg.waitForTimeout(400);
    await pg.keyboard.press('Escape'); await pg.waitForTimeout(500);
    check('Escape with Share open during the story closes Share and leaves the story playing', !(await shown('#viewlink')) && (await pg.evaluate(() => window.__showcase.app.story.active)));
    await pg.keyboard.press('Escape'); await pg.waitForTimeout(600);
    check('the next Escape ends the story', !(await pg.evaluate(() => window.__showcase.app.story.active)));
    // flushHash: the link carries the state on screen at once, without a wait
    const link = await pg.evaluate(async () => { const s = window.__showcase; s.rig.setExplode(0.4); return await s.app.cards.viewLink(); });
    check('a copied link carries the state on screen straight away', /explode=40/.test(link), link);
    // a link pasted into this tab is a whole state: the keys of the one before do not leak into it
    await pg.evaluate(() => { location.hash = '#section=50&dims=1&explode=40'; });
    await pg.waitForTimeout(700);
    await pg.evaluate(() => { location.hash = '#view=xray'; });
    await pg.waitForTimeout(900);
    const h = await pg.evaluate(() => location.hash);
    check('a hash-only change starts from the opening state (no section, dims or explode from the previous link)', /view=xray/.test(h) && !/section=|dims=|explode=/.test(h), h);
    // no text selection on the stage
    await pg.mouse.move(700, 450); await pg.mouse.down(); await pg.mouse.move(100, 60, { steps: 6 }); await pg.mouse.up();
    check('a drag across the stage selects no interface text', await pg.evaluate(() => getSelection().toString() === ''));
    await ctx.close();
  }

  // ---- a tour step that is not a whole number in the link does not stick the page in the tour
  {
    const ctx = await newContext({ viewport: { width: 1280, height: 800 } });
    const pg = await ctx.newPage(); watch(pg);
    await pg.goto(`${url}#tour=1.5`); await ready(pg);
    check('#tour=1.5 opens the viewer without a tour and without an error', await pg.evaluate(() => window.__showcase.tour.state === 'idle'));
    await ctx.close();
  }
}
