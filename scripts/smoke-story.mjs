// Smoke checks for story mode, operating regimes and the section cut (hooked from smoke.mjs, runs on the built site).
//   Called as smokeStory({ newContext, url, check, watch, ready, out }).

/** Pixels in the cut colour of the static walls (brick red, src/look/cut.ts) in the middle of the viewer. */
async function redPixels(page) {
  const { default: sharp } = await import('sharp');
  const { data, info } = await sharp(await page.screenshot({ clip: { x: 360, y: 120, width: 1000, height: 650 } })).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  let n = 0;
  // red by hue, not by one exact value: the faces are shaded and hatched, and thin strips are blended at their edges
  for (let i = 0; i < data.length; i += info.channels) { const [r, g, b] = [data[i], data[i + 1], data[i + 2]]; if (r > 70 && r > 1.6 * g && r > 1.6 * b && Math.abs(g - b) < 22) n++; }
  return n;
}

export async function smokeStory({ newContext, url, check, watch, ready, out }) {
  const ctx = await newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  watch(page);
  const app = (fn, arg) => page.evaluate(fn, arg);
  try {
    await page.goto(url);
    await ready(page);
    await page.waitForTimeout(600);

    // never forced: the intro keeps its ONE button and the story is not running
    check('story: nothing starts by itself', !(await app(() => window.__showcase.app.story.active)));
    await page.click('#btn-inspect');
    await page.waitForTimeout(2600);

    // invitation: one line, gone on the first interaction
    check('story: a one-line invitation shows after Inspect', await page.locator('#story-invite.on').count() === 1);
    await page.mouse.move(720, 400);
    await page.mouse.down(); await page.mouse.up();
    await page.waitForTimeout(700);
    check('story: the invitation disappears on the first interaction', await page.locator('#story-invite').isHidden());

    // regimes
    check('dock: Engine button opens the regime + section row (no floating card)', await page.locator('#controls #engine-dock').count() === 1 && await page.locator('#engine-dock').isHidden());
    await page.keyboard.press('g');
    await page.waitForTimeout(250);
    check('dock: G opens the engine row inside the control bar', await page.locator('#engine-dock').isVisible() && await page.locator('#btn-engine[aria-expanded="true"]').count() === 1);
    const dock = await app(() => ({ regimes: [...document.querySelectorAll('#engine-dock .seg button')].map((b) => b.textContent), section: !!document.querySelector('#engine-dock #section'), pressed: document.querySelector('#engine-dock .seg [aria-pressed="true"]')?.dataset.regime }));
    check('regimes: Idle / Cruise / Takeoff in a segmented control, Cruise active (the factor-1 state)', dock.regimes.join('|') === 'Idle|Cruise|Takeoff' && dock.pressed === 'cruise' && dock.section, JSON.stringify(dock));
    const reg = {};
    for (const id of ['takeoff', 'idle', 'cruise']) {
      await page.click(`#engine-dock [data-regime="${id}"]`);
      await page.waitForTimeout(250);
      const mid = await app(() => window.__showcase.rig.regimeFan);
      await page.waitForTimeout(1500);
      reg[id] = await app((mid) => ({ fan: window.__showcase.rig.regimeFan, heat: window.__showcase.rig.regimeHeat, mid }), mid);
    }
    check('regimes: the fan factor follows Takeoff > Cruise > Idle and settles (no jump: a value in between after 250 ms)', reg.takeoff.fan > 1.3 && Math.abs(reg.cruise.fan - 1) < 0.02 && reg.idle.fan < 0.35 && reg.takeoff.mid > 1 && reg.takeoff.mid < reg.takeoff.fan, JSON.stringify(reg));
    // airflow speed per regime: idle slow, cruise medium, takeoff very fast, eased (a value in between shortly after the switch)
    await app(() => window.__showcase.app.airflow.set(true));
    await page.waitForFunction(() => window.__showcase.airflow.loaded, null, { timeout: 15000 }).catch(() => {});
    const air = {};
    for (const id of ['idle', 'cruise', 'takeoff']) {
      await page.click(`#engine-dock [data-regime="${id}"]`);
      await page.waitForTimeout(350);
      const mid = await app(() => window.__showcase.airflowLayer.flow);
      await page.waitForTimeout(4500);
      air[id] = { mid, flow: await app(() => window.__showcase.airflowLayer.flow) };
    }
    check('airflow speed scales with the regime: idle < cruise < takeoff, takeoff at least 2.5x the old 1.6 factor', air.idle.flow < air.cruise.flow && air.cruise.flow < air.takeoff.flow && air.takeoff.flow >= 4 && air.takeoff.flow / air.cruise.flow > 2, JSON.stringify(air));
    check('airflow speed ramps into takeoff (no jump: below the target 350 ms after the switch)', air.takeoff.mid < air.takeoff.flow * 0.8 && air.takeoff.mid >= air.cruise.flow * 0.9, JSON.stringify(air.takeoff));
    await app(() => window.__showcase.app.airflow.set(false));
    await page.click('#engine-dock [data-regime="cruise"]');
    check('regimes: the hot-section tint rises with the regime', reg.takeoff.heat > reg.cruise.heat && reg.cruise.heat > reg.idle.heat, JSON.stringify(reg));
    check('regimes: no figures shown (labels only)', !/\d/.test(await app(() => document.getElementById('engine-dock').querySelector('.seg').textContent)));

    // section
    await app(() => window.__showcase.rig.setViewMode('normal', true));
    await page.waitForTimeout(1200);
    const calls0 = await app(() => window.__showcase.stage.renderer.info.render.calls);
    await page.evaluate(() => { const i = document.getElementById('section'); i.value = '55'; i.dispatchEvent(new Event('input', { bubbles: true })); });
    await page.waitForTimeout(700);
    const sec = await app(() => ({ t: window.__showcase.rig.sectionT, d: window.__showcase.rig.cut.value.w, calls: window.__showcase.stage.renderer.info.render.calls, hash: location.hash, out: document.querySelector('#engine-dock output').textContent }));
    check('section: the slider moves a clipping plane through the model and shows the cut', sec.t === 0.55 && sec.d < 100 && sec.out === '55%', JSON.stringify(sec));
    // the engine's cut faces are flat strips of its own (src/look/cut.ts), in brick red for the static walls: look for that red in the picture
    // in X-ray (the open card's view) a cut face is see-through: look at it in Normal
    await app(() => window.__showcase.rig.setViewMode('normal', true));
    await page.waitForTimeout(700);
    const redCut = await redPixels(page);
    check('section: cut faces are drawn (the red cut colour is in the picture)', redCut > 500, `${redCut} red pixels`);
    check('section: kept in the URL hash', /section=55/.test(sec.hash), sec.hash);
    await page.screenshot({ path: `${out}desktop-story-section.png` });
    await app(() => window.__showcase.rig.setViewMode('casingoff', true));
    await app(() => window.__showcase.rig.animateExplode(0.5));
    await page.waitForTimeout(1800);
    await app(() => window.__showcase.app.airflow.set(true));
    await page.waitForTimeout(800);
    const combo = await app(() => ({ t: window.__showcase.rig.sectionT, ex: window.__showcase.rig.explodeT, vm: window.__showcase.rig.viewMode, af: window.__showcase.app.airflow.on, tri: window.__showcase.triangles }));
    check('section: works together with cowls off, explode and the airflow layer', combo.t === 0.55 && combo.ex > 0.45 && combo.vm === 'casingoff' && combo.af && combo.tri > 1000, JSON.stringify(combo));
    await page.screenshot({ path: `${out}desktop-story-section-combo.png` });
    await app(() => { const a = window.__showcase.app; a.rig.animateExplode(0); a.rig.setViewMode('xray', true); return a.section.set(0, true); });
    await page.waitForTimeout(1400);
    check('section: back to 0 removes the cut', await app(() => window.__showcase.rig.cut.value.w >= 1e4 && !document.location.hash.includes('section')));

    // the guided tour: ONE entry. The story chapter ("How thrust is made") is its first stop, in the same bar as the parts
    check('guided tour: no separate Story button in the header or the bar', await page.locator('#btn-story-top, #btn-story').count() === 0);
    await app(() => window.__showcase.app.regimes.set('takeoff', true));
    // Esc closes one layer at a time: the engine panel of the checks above goes first, so that Esc below is the tour's
    if (await app(() => document.getElementById('controls').dataset.eng === 'open')) await page.keyboard.press('Escape');
    await page.click('#btn-tour');
    await page.waitForTimeout(700);
    const st = await app(() => ({ active: window.__showcase.app.story.active, mode: window.__showcase.mode, count: document.querySelector('#tour-count').textContent, name: document.querySelector('#tour-name').textContent, caption: document.querySelector('#tour-caption').textContent, bars: document.querySelectorAll('#tour').length, cards: document.querySelectorAll('#story').length, barShown: getComputedStyle(document.getElementById('tour')).visibility === 'visible', pressed: document.getElementById('btn-tour').getAttribute('aria-pressed'), hash: location.hash }));
    check('guided tour: the Tour button opens the story chapter on beat 1 of 6 in the one tour bar, with a caption', st.active && st.barShown && st.count === '1 of 6' && st.caption.length > 15 && /thrust/i.test(st.name) && st.mode === 'tour' && st.bars === 1 && st.pressed === 'true' && /tour=0/.test(st.hash), JSON.stringify(st));
    check('guided tour: no second player card, no Reset tour', st.cards === 0 && !/reset tour/i.test(await app(() => document.body.innerText)));
    await page.waitForTimeout(3500);
    await page.screenshot({ path: `${out}desktop-story-1.png` });
    await page.click('#tour-next');
    await page.waitForTimeout(500);
    check('guided tour: Next goes to beat 2', (await page.locator('#tour-count').textContent()) === '2 of 6');
    const space = () => app(() => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }))); // from the page body: on a focused button Space presses that button
    await space();
    await page.waitForTimeout(150);
    const frozen = await app(() => document.querySelector('#tour .tour-segs i:nth-child(2) b').style.getPropertyValue('--f'));
    await page.waitForTimeout(900);
    check('guided tour: Space pauses the timeline', (await app(() => document.querySelector('#tour .tour-segs i:nth-child(2) b').style.getPropertyValue('--f'))) === frozen);
    await space();
    await page.waitForTimeout(500);
    for (let i = 0; i < 4; i++) { await page.keyboard.press('ArrowRight'); await page.waitForTimeout(150); }
    const c6 = await page.locator('#tour-count').textContent();
    check('guided tour: the arrow keys step the beats up to 6 of 6', c6 === '6 of 6', c6);
    await page.keyboard.press('ArrowLeft');
    await page.waitForTimeout(200);
    check('guided tour: Left arrow goes back', (await page.locator('#tour-count').textContent()) === '5 of 6');
    // Turkish
    await app(() => window.__showcase.app.text.switchLang('tr'));
    await page.waitForTimeout(900);
    const tr = await app(() => ({ cap: document.querySelector('#tour-caption').textContent, count: document.querySelector('#tour-count').textContent, btn: document.querySelector('#tour-exit').getAttribute('title') }));
    check('guided tour: caption, counter and controls follow the language (TR)', /Türbin|mil|fan|yakıt|gaz/i.test(tr.cap) && tr.count === '5 / 6' && /Bitir/i.test(tr.btn), JSON.stringify(tr));
    await app(() => window.__showcase.app.text.switchLang('en'));
    await page.waitForTimeout(700);
    // after the last beat the tour goes on to the parts, and back
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(300);
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(1500);
    const part1 = await app(() => ({ story: window.__showcase.app.story.active, tour: window.__showcase.tour.state, count: document.querySelector('#tour-count').textContent, name: document.querySelector('#tour-name').textContent, hash: location.hash }));
    check('guided tour: Next after the last beat goes on to part 1 of 6 (Fan) in the same bar', !part1.story && part1.tour === 'active' && part1.count === '1 of 6' && /fan/i.test(part1.name) && /tour=1/.test(part1.hash), JSON.stringify(part1));
    await page.keyboard.press('ArrowLeft');
    await page.waitForTimeout(1500);
    check('guided tour: Prev from part 1 returns to the story chapter', await app(() => window.__showcase.app.story.active && document.querySelector('#tour-count').textContent === '6 of 6'));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(1800);
    const after = await app(() => ({ active: window.__showcase.app.story.active, tour: window.__showcase.tour.state, mode: window.__showcase.mode, ex: window.__showcase.rig.explodeGoal, vm: window.__showcase.rig.viewMode, regime: window.__showcase.app.regimes.current, section: window.__showcase.app.section.value, pressed: document.getElementById('btn-tour').getAttribute('aria-pressed') }));
    check('guided tour: Esc ends it at once (free mode, assembled, no cut, the button released)', !after.active && after.tour === 'idle' && after.mode === 'free' && after.ex === 0 && after.section === 0 && after.pressed === 'false', JSON.stringify(after));
    // a clean run: what the visitor had before the tour is what Esc gives back (view mode, regime)
    await app(() => { window.__showcase.rig.setViewMode('xray', true); });
    await page.click('#btn-tour');
    await page.waitForTimeout(1500);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(1800);
    const clean = await app(() => ({ vm: window.__showcase.rig.viewMode, regime: window.__showcase.app.regimes.current }));
    check('guided tour: ending it restores the view mode and the regime the visitor had', clean.vm === 'xray' && clean.regime === 'takeoff', JSON.stringify(clean));

    // exit by dragging the model
    await page.click('#btn-tour');
    await page.waitForTimeout(900);
    await page.mouse.move(720, 330);
    await page.mouse.down();
    await page.mouse.move(780, 340, { steps: 4 });
    await page.mouse.up();
    await page.waitForTimeout(500);
    check('guided tour: any drag on the model ends the story chapter', !(await app(() => window.__showcase.app.story.active)));

    // exit by the End button; the Tour button ends it too
    await page.click('#btn-tour');
    await page.waitForTimeout(600);
    await page.click('#tour-exit');
    await page.waitForTimeout(500);
    check('guided tour: End ends it', !(await app(() => window.__showcase.app.story.active)));
    await page.click('#btn-tour');
    await page.waitForTimeout(600);
    await page.click('#btn-tour');
    await page.waitForTimeout(500);
    check('guided tour: the Tour button (shown as active) ends it', !(await app(() => window.__showcase.app.story.active)));
    // #tour=0 deep link opens the story chapter
    await page.goto(`${url}#tour=0`);
    await ready(page);
    await page.waitForTimeout(1500);
    check('guided tour: #tour=0 opens the story chapter', await app(() => window.__showcase.app.story.active));
  } finally {
    await ctx.close();
  }

  // the pump set draws its cut faces too
  const ctxP = await newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  try {
    const pp = await ctxP.newPage();
    watch(pp);
    await pp.goto(`${url}?product=pump-set#section=55`);
    await ready(pp);
    await pp.waitForTimeout(2500);
    const n = await redPixels(pp);
    check('section: pump set: cut faces are drawn (the red cut colour is in the picture)', n > 2000, `${n} red pixels`);
  } finally {
    await ctxP.close();
  }

  // a deep link carries the cut and opens the viewer
  const ctx2 = await newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  try {
    const p2 = await ctx2.newPage();
    watch(p2);
    await p2.goto(`${url}#section=40`);
    await ready(p2);
    await p2.waitForTimeout(700);
    const dl = await p2.evaluate(() => ({ s: window.__showcase.app.section.value, mode: window.__showcase.mode }));
    check('section: #section=40 restores the cut and opens the viewer', Math.abs(dl.s - 0.4) < 0.001 && dl.mode === 'free', JSON.stringify(dl));
  } finally {
    await ctx2.close();
  }
}
