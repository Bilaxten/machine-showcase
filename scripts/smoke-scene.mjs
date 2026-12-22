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
    check('scene: the wing and pylon stay in cowls-off (the engine hangs from them)', (await S(() => window.__showcase.environment.standVisibility)) > 0.95);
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

    // the section cut: a cut nacelle shows ONE calm face, no fragments (the thin inner skins of the casing used to fight the flat cap in front of them)
    await page.goto(server.url);
    await ready();
    await page.click('#btn-inspect');
    await page.waitForFunction(() => !window.__showcase.busy);
    await page.waitForTimeout(1500);
    const { default: sharp } = await import('sharp');
    await page.addStyleTag({ content: '.hs-dot { display: none !important; }' }); // the numbered dots sit in the window
    for (const v of [10, 20]) {
      await S((v) => {
        const { stage } = window.__showcase;
        const i = document.querySelector('#section'); i.value = v; i.dispatchEvent(new Event('input', { bubbles: true }));
        stage.camera.position.set(0, 0.5, 24); stage.controls.target.set(0, -0.3, 0); stage.controls.update();
      }, v);
      await page.waitForTimeout(1200);
      // rotors, vanes and struts stand between the window and the wall, and the cut faces draw their own red lines in it: only the
      // nacelle stays for this picture (layers, so nothing the viewer does per frame brings them back)
      await S(() => {
        const { app, stage } = window.__showcase;
        for (const [id, part] of app.rig.parts) if (!id.startsWith('nacelle')) part.obj.traverse((o) => o.layers.set(31));
        stage.scene.traverse((o) => { if (o.name === 'cut_face') o.layers.set(31); });
      });
      await page.waitForTimeout(300);
      const clip = await S(() => {
        const { stage } = window.__showcase;
        const m = stage.scene.getObjectByName('fan_case_liner'); // the inner duct wall the cut opens a window onto
        const bb = m.geometry.boundingBox ?? (m.geometry.computeBoundingBox(), m.geometry.boundingBox);
        m.updateWorldMatrix(true, false);
        let l = 1e9, t = 1e9, r = -1e9, b = -1e9;
        for (let k = 0; k < 8; k++) { const q = m.localToWorld(m.position.clone().set(k & 1 ? bb.max.x : bb.min.x, k & 2 ? bb.max.y : bb.min.y, k & 4 ? bb.max.z : bb.min.z)).project(stage.camera); l = Math.min(l, (q.x * 0.5 + 0.5) * innerWidth); r = Math.max(r, (q.x * 0.5 + 0.5) * innerWidth); t = Math.min(t, (-q.y * 0.5 + 0.5) * innerHeight); b = Math.max(b, (-q.y * 0.5 + 0.5) * innerHeight); }
        const w = r - l, h = b - t;
        return { x: Math.round(l + w * 0.15), y: Math.round(t + h * 0.15), width: Math.round(w * 0.7), height: Math.round(h * 0.7) };
      });
      const grab = async () => { const { data, info } = await sharp(await page.screenshot({ clip })).greyscale().raw().toBuffer({ resolveWithObject: true }); return { data, w: info.width, h: info.height }; };
      const a = await grab();
      await S(() => { const { stage } = window.__showcase; stage.camera.position.x += 0.003; stage.camera.position.y += 0.002; stage.controls.update(); });
      await page.waitForTimeout(500);
      const c = await grab();
      let gx = 0, n = 0, diff = 0;
      for (let y = 0; y < a.h; y++) for (let x = 1; x < a.w; x++) { gx += Math.abs(a.data[y * a.w + x] - a.data[y * a.w + x - 1]); n++; }
      for (let k = 0; k < a.data.length; k++) diff += Math.abs(a.data[k] - c.data[k]);
      const grad = gx / n, nudge = diff / a.data.length;
      // fragments (z-fighting) are high-frequency and change with a camera nudge of a few thousandths of a unit; a calm face does neither
      check(`scene: section ${v} % in Normal: the window onto the inner wall is calm (no fragments, steady under a tiny camera nudge)`, a.w > 20 && a.h > 40 && grad < 1.8 && nudge < 0.6, JSON.stringify({ clip, grad: +grad.toFixed(2), nudge: +nudge.toFixed(2) }));
    }
  } finally {
    await ctx.close();
  }
}
