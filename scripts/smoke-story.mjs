// Smoke checks for story mode, operating regimes and the section cut (hooked from smoke.mjs, runs on the built site).
//   Called as smokeStory({ newContext, url, check, watch, ready, out }).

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
    check('regimes: the hot-section tint rises with the regime', reg.takeoff.heat > reg.cruise.heat && reg.cruise.heat > reg.idle.heat, JSON.stringify(reg));
    check('regimes: no figures shown (labels only)', !/\d/.test(await app(() => document.getElementById('engine-dock').querySelector('.seg').textContent)));

    // section
    const calls0 = await app(() => { window.__showcase.rig.setViewMode('normal', true); return window.__showcase.stage.renderer.info.render.calls; });
    await page.waitForTimeout(400);
    await page.evaluate(() => { const i = document.getElementById('section'); i.value = '55'; i.dispatchEvent(new Event('input', { bubbles: true })); });
    await page.waitForTimeout(700);
    const sec = await app(() => ({ t: window.__showcase.rig.sectionT, d: window.__showcase.rig.cut.value.w, calls: window.__showcase.stage.renderer.info.render.calls, hash: location.hash, out: document.querySelector('#engine-dock output').textContent }));
    check('section: the slider moves a clipping plane through the model and shows the cut', sec.t === 0.55 && sec.d < 100 && sec.out === '55%', JSON.stringify(sec));
    check('section: cut faces are drawn (the caps add draw calls)', sec.calls > calls0, `${calls0} -> ${sec.calls}`);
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

    // story
    await app(() => window.__showcase.app.regimes.set('takeoff', true));
    await page.click('#btn-story-top');
    await page.waitForTimeout(700);
    const st = await app(() => ({ active: window.__showcase.app.story.active, mode: window.__showcase.mode, count: document.querySelector('#story .story-count').textContent, name: document.querySelector('#story .story-name').textContent, caption: document.querySelector('#story .story-caption').textContent, controlsHidden: getComputedStyle(document.getElementById('controls')).visibility === 'hidden', visible: !document.getElementById('story').hidden }));
    check('story: the entry button opens the story card on step 1 of 6 with a caption', st.active && st.visible && st.count === '01 / 06' && st.caption.length > 15 && st.name.length > 1 && st.mode === 'tour', JSON.stringify(st));
    check('story: the control bar steps aside while it plays', st.controlsHidden);
    await page.waitForTimeout(3500);
    await page.screenshot({ path: `${out}desktop-story-1.png` });
    await page.click('#story [data-act="next"]');
    await page.waitForTimeout(500);
    check('story: Next goes to step 2', (await page.locator('#story .story-count').textContent()) === '02 / 06');
    await page.click('#story [data-act="play"]');
    const frozen = await app(() => document.querySelector('#story .story-bar i:nth-child(2) b').style.getPropertyValue('--f'));
    await page.waitForTimeout(900);
    check('story: Pause freezes the timeline', (await app(() => document.querySelector('#story .story-bar i:nth-child(2) b').style.getPropertyValue('--f'))) === frozen);
    await page.click('#story [data-act="play"]');
    await page.waitForTimeout(500);
    // the whole story runs on its own timeline; here: jump to the last step and let it end
    for (let i = 0; i < 4; i++) { await page.keyboard.press('ArrowRight'); await page.waitForTimeout(150); }
    check('story: the arrow keys step and Next is off on the last step', (await page.locator('#story .story-count').textContent()) === '06 / 06' && await page.locator('#story [data-act="next"]').isDisabled());
    await page.keyboard.press('ArrowLeft');
    await page.waitForTimeout(200);
    check('story: Left arrow goes back', (await page.locator('#story .story-count').textContent()) === '05 / 06');
    // Turkish
    await app(() => window.__showcase.app.text.switchLang('tr'));
    await page.waitForTimeout(900);
    const tr = await app(() => ({ cap: document.querySelector('#story .story-caption').textContent, regime: document.querySelector('#story .story-regime').textContent, btn: document.querySelector('#story [data-act="close"]').getAttribute('aria-label') }));
    check('story: captions, regime tag and controls follow the language (TR)', /Türbin|mil|fan/i.test(tr.cap) && tr.regime === 'Seyir' && /kapat/i.test(tr.btn), JSON.stringify(tr));
    await app(() => window.__showcase.app.text.switchLang('en'));
    await page.waitForTimeout(700);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(1800);
    const after = await app(() => ({ active: window.__showcase.app.story.active, hidden: document.getElementById('story').hidden, mode: window.__showcase.mode, ex: window.__showcase.rig.explodeGoal, vm: window.__showcase.rig.viewMode, regime: window.__showcase.app.regimes.current, section: window.__showcase.app.section.value }));
    check('story: Esc ends it at once and the viewer is back where it was (view mode, explode, regime, no cut)', !after.active && after.hidden && after.mode === 'free' && after.ex === 0 && after.vm === 'xray' && after.regime === 'takeoff' && after.section === 0, JSON.stringify(after));

    // exit by dragging the model
    await page.click('#btn-story-top');
    await page.waitForTimeout(900);
    await page.mouse.move(720, 330);
    await page.mouse.down();
    await page.mouse.move(780, 340, { steps: 4 });
    await page.mouse.up();
    await page.waitForTimeout(500);
    check('story: any drag on the model ends it', !(await app(() => window.__showcase.app.story.active)));

    // exit by the close button
    await page.click('#btn-story-top');
    await page.waitForTimeout(600);
    await page.click('#story [data-act="close"]');
    await page.waitForTimeout(500);
    check('story: the close button ends it', !(await app(() => window.__showcase.app.story.active)));
  } finally {
    await ctx.close();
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
