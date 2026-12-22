// Using the site: faults a blind review found, one check each (story at rest, dimensions on a small screen, markers that let the view through, a deep link on a phone held sideways, a shared cut view).
const W = (p, ms) => p.waitForTimeout(ms);

export async function smokeUse({ newContext, url, check, watch, ready }) {
  const open = async (path, vp, touch = false) => {
    const ctx = await newContext({ viewport: vp, hasTouch: touch, isMobile: touch && vp.width < 700 });
    const page = await ctx.newPage();
    watch(page);
    await page.goto(url + path);
    if (!path.startsWith('story')) await ready(page);
    return { ctx, page };
  };

  // 1: the quote button on the last screen of the story answers in place
  for (const vp of [{ width: 390, height: 844 }, { width: 768, height: 1024 }]) {
    const { ctx, page } = await open('story/?lang=en', vp, true);
    await page.waitForSelector('#end .acts button');
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    await W(page, 1500);
    const state = () => page.evaluate(() => { const p = document.querySelector('#end .panel'), n = document.querySelector('#end .note'), r = n.getBoundingClientRect(); return { y: Math.round(scrollY), o: +getComputedStyle(p).opacity, note: n.textContent.length, seen: r.top >= 0 && r.bottom <= innerHeight }; });
    const a = await state();
    await page.locator('#end .acts button').tap();
    await W(page, 800);
    const b = await state();
    check(`use: story ${vp.width}x${vp.height}: "Request a quote" stays put and the answer is readable`, b.note > 0 && b.seen && b.o > 0.95 && b.y >= a.y, JSON.stringify({ a, b }));
    await ctx.close();
  }

  // 2: every chapter reads in full at rest on a phone held sideways
  for (const lang of ['en', 'tr']) {
    const { ctx, page } = await open(`story/?lang=${lang}`, { width: 844, height: 390 }, true);
    await page.waitForSelector('#end .panel');
    const n = await page.locator('section.beat').count(), bad = [];
    for (let i = 0; i < n; i++) {
      await page.evaluate((k) => document.querySelectorAll('section.beat')[k].scrollIntoView({ block: 'center' }), i);
      await W(page, 500);
      const s = await page.evaluate((k) => { const p = document.querySelectorAll('section.beat .panel')[k], r = p.getBoundingClientRect(); return { o: +getComputedStyle(p).opacity, t: Math.round(r.top), b: Math.round(r.bottom), h: innerHeight }; }, i);
      if (s.o < 0.95 || s.t < 0 || s.b > s.h) bad.push(`${i}: ${JSON.stringify(s)}`);
    }
    check(`use: story 844x390 ${lang}: all ${n} chapters are fully readable at rest`, n > 0 && bad.length === 0, bad.join(' | '));
    await ctx.close();
  }

  // 3 + 6: a link whose only setting is dimensions, phone held sideways, both products
  for (const q of ['', '?product=pump-set']) {
    const { ctx, page } = await open(`${q}#dims=1`, { width: 844, height: 390 }, true);
    await W(page, 3500);
    const d = await page.evaluate(() => {
      const inside = (r) => r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
      const labels = [...document.querySelectorAll('#dims .dim-label')].filter((e) => getComputedStyle(e).visibility === 'visible');
      const note = document.getElementById('dims-caption').getBoundingClientRect();
      return { on: window.__showcase.app.dimensions.on, hash: location.hash, shown: labels.length, all: document.querySelectorAll('#dims .dim-label').length, out: labels.filter((e) => !inside(e.getBoundingClientRect())).length, noteH: Math.round(note.height), folded: document.getElementById('parts-panel').classList.contains('collapsed') };
    });
    check(`use: ${q || 'turbofan'} #dims=1 at 844x390 opens with the lines, every label on screen, a one-line note, the parts list folded`, d.on && d.hash.includes('dims=1') && d.shown === d.all && d.out === 0 && d.noteH < 30 && d.folded, JSON.stringify(d));
    await ctx.close();
  }

  // 5: a marker does not block the view
  {
    const { ctx, page } = await open('', { width: 1440, height: 900 });
    await page.locator('#btn-inspect').click();
    await W(page, 2500);
    const cam = () => page.evaluate(() => { const { stage, hotspots } = window.__showcase; return { dist: stage.camera.position.distanceTo(stage.controls.target), az: stage.controls.getAzimuthalAngle(), open: hotspots.openId }; });
    const dot = async () => { const r = await page.locator('.hs-dot[data-id="fan"]').boundingBox(); return [r.x + r.width / 2, r.y + r.height / 2]; };
    const a = await cam();
    await page.mouse.move(...(await dot())); await page.mouse.wheel(0, 300); await W(page, 900);
    const b = await cam();
    const [x, y] = await dot();
    await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 170, y, { steps: 8 }); await page.mouse.up(); await W(page, 900);
    const c = await cam();
    await page.mouse.click(...(await dot())); await W(page, 1200);
    const d = await cam();
    check('use: wheel and drag that start on a marker move the view, a click still opens its card', b.dist > a.dist * 1.03 && Math.abs(c.az - b.az) > 0.2 && !c.open && d.open === 'fan', JSON.stringify({ a, b, c, d }));
    await ctx.close();
  }

  // 8: a shared cut view at takeoff arrives cut, at takeoff, with its slider
  {
    const { ctx, page } = await open('#section=55&regime=takeoff', { width: 1440, height: 900 });
    await W(page, 3000);
    const s = await page.evaluate(() => ({ cut: window.__showcase.rig.sectionT, regime: window.__showcase.app.regimes.current, hash: location.hash, slider: document.getElementById('engine-dock')?.checkVisibility() ?? false }));
    check('use: a link with section and takeoff arrives cut, at takeoff, with the section slider', Math.abs(s.cut - 0.55) < 0.01 && s.regime === 'takeoff' && s.hash.includes('section=55') && s.hash.includes('regime=takeoff') && s.slider, JSON.stringify(s));
    await ctx.close();
  }
}
