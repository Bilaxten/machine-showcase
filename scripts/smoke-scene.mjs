// Scene smoke checks (studio lighting, real shadow, Studio / Hangar environment). Hooked from smoke.mjs: SMOKE_ONLY=scene runs only this.
export async function run({ browser, server, check, problems }) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => problems.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') problems.push(`${m.type()}: ${m.text()}`); });
  const ready = () => page.waitForFunction(() => document.body.dataset.state === 'ready' && window.__showcase?.environment, null, { timeout: 15000 });
  const S = (fn, arg) => page.evaluate(fn, arg);
  try {
    await page.goto(server.url);
    await ready();
    await page.click('#btn-inspect');
    await page.waitForFunction(() => !window.__showcase.busy);
    const info = await S(() => {
      const sc = window.__showcase;
      return { has: sc.environment.has, cur: sc.environment.current, shadows: sc.stage.renderer.shadowMap.enabled, env: !!sc.stage.scene.environment, btn: !!document.getElementById('btn-env') };
    });
    check('scene: studio HDRI environment and shadow map are on', info.shadows && info.env, JSON.stringify(info));
    check('scene: environment toggle exists, default is Studio', info.has && info.btn && info.cur === 'studio', JSON.stringify(info));

    // the hangar (the engine under its wing): wait for the background preload, then the switch fades in fast without a pop
    await page.waitForFunction(() => window.__showcase.environment.hangarReady === true, null, { timeout: 40000 });
    const fade = await S(() => new Promise((res) => {
      const sc = window.__showcase; const t0 = performance.now(); let prev = 0, maxJump = 0;
      sc.environment.set('hangar', { camera: false });
      const f = (n) => { const v = sc.environment.hangarVisibility; maxJump = Math.max(maxJump, Math.abs(v - prev)); prev = v; if (v > 0.99 || n - t0 > 2500) res({ ms: n - t0, v, maxJump }); else requestAnimationFrame(f); };
      requestAnimationFrame(f);
    }));
    check('scene: hangar fades in within 0.8 s without a pop', fade.v > 0.99 && fade.ms <= 800 && fade.maxJump < 0.35, JSON.stringify(fade));
    check('scene: URL hash keeps env=hangar', await page.waitForFunction(() => location.hash.includes('env=hangar'), null, { timeout: 2000 }).then(() => true, () => false));

    await S(() => window.__showcase.rig.setViewMode('casingoff', true));
    await page.waitForTimeout(900);
    check('scene: the wing and pylon hide in cowls-off', (await S(() => window.__showcase.environment.standVisibility)) < 0.02);
    await S(() => window.__showcase.rig.setViewMode('normal', true));
    await S(() => window.__showcase.rig.setExplode(0.6));
    await page.waitForTimeout(900);
    check('scene: the wing and pylon hide when exploded', (await S(() => window.__showcase.environment.standVisibility)) < 0.02);
    await S(() => window.__showcase.rig.setExplode(0));
    await page.waitForTimeout(900);
    check('scene: the wing and pylon return when assembled', (await S(() => window.__showcase.environment.standVisibility)) > 0.95);

    const pose = await S(() => window.__showcase.environment.pose('hangarWide'));
    check('scene: hangarWide pose is exported', !!pose && pose.position.length === 3 && pose.target.length === 3, JSON.stringify(pose));
    const got = await S(() => new Promise((res) => {
      const sc = window.__showcase; const seen = [];
      sc.app.bus.on('env', (v) => seen.push(v));
      sc.environment.set('studio', { camera: false });
      sc.environment.set('studio', { camera: false }); // same id again: no second event
      setTimeout(() => res(seen), 50);
    }));
    check('scene: bus event env fires once per change', got.length === 1 && got[0] === 'studio', JSON.stringify(got));
    await page.waitForTimeout(900);
    await page.waitForTimeout(250);
    check('scene: back to Studio clears the hash and the hangar', !(await S(() => location.hash.includes('env='))) && (await S(() => window.__showcase.environment.hangarVisibility)) === 0);
    await page.keyboard.press('h');
    await page.waitForTimeout(300);
    check('scene: H key switches the environment', (await S(() => window.__showcase.environment.current)) === 'hangar');
    await page.keyboard.press('w');
    await page.waitForTimeout(300);
    check('scene: the W key is gone (the wing is not an environment any more)', (await S(() => window.__showcase.environment.current)) === 'hangar');

    // an old link to the wing opens the hangar
    await page.goto(`${server.url}#env=wing`);
    await ready();
    await page.waitForFunction(() => window.__showcase.environment.hangarVisibility > 0.9, null, { timeout: 40000 }).catch(() => {});
    check('scene: an old #env=wing link opens the hangar', (await S(() => window.__showcase.environment.current)) === 'hangar' && (await S(() => window.__showcase.environment.hangarVisibility)) > 0.9);
  } finally {
    await ctx.close();
  }
}
