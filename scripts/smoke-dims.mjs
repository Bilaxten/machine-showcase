// Smoke checks for the dimension lines (measure overlay): off by default, toggle + hash, real values and sources from product.json,
// labels clear of each other and of the UI, follow the camera, fade out when exploded, TR, deep link, phone.
const labelsOf = (page) => page.evaluate(() => [...document.querySelectorAll('#dims .dim-label')].map((e) => {
  const r = e.getBoundingClientRect(), cs = getComputedStyle(e);
  return { key: e.querySelector('.dim-key').textContent, val: e.querySelector('.dim-val').textContent, l: r.left, t: r.top, r: r.right, b: r.bottom, shown: cs.visibility === 'visible' && r.width > 0 };
}));
const clear = (page) => page.evaluate(() => {
  const rects = (sel) => [...document.querySelectorAll(sel)].filter((e) => !e.hidden && e.getBoundingClientRect().width > 2 && getComputedStyle(e).visibility !== 'hidden').map((e) => e.getBoundingClientRect());
  const labels = rects('#dims .dim-label'), others = rects('.hs-dot, #hs-panel.open, #parts-panel, #controls, #top, #airflow-legend, #sheet, #dims-caption');
  const x = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
  let bad = '';
  labels.forEach((a, i) => {
    if (a.left < 0 || a.top < 0 || a.right > innerWidth || a.bottom > innerHeight) bad += ` label${i} off-screen;`;
    labels.slice(i + 1).forEach((b) => { if (x(a, b)) bad += ' labels overlap;'; });
    others.forEach((o) => { if (x(a, o)) bad += ` label${i} covers a UI element;`; });
  });
  return { n: labels.length, bad };
});
const lineD = (page) => page.evaluate(() => [...document.querySelectorAll('#dims .dim-line')].map((p) => p.getAttribute('d')).join('|'));

const tapEngine = async (page) => { const c = await page.evaluate(() => { const r = document.getElementById('btn-engine').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }); await page.touchscreen.tap(c[0], c[1]); };
const tapDims = async (page) => { const c = await page.evaluate(() => { const r = document.getElementById('btn-dims').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }); await page.touchscreen.tap(c[0], c[1]); };

export async function smokeDims({ newContext, url, check, watch, ready }) {
  const desk = await newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const page = await desk.newPage();
  watch(page);
  await page.goto(url);
  await ready(page);
  await page.locator('#btn-inspect').click();
  await page.waitForFunction(() => window.__showcase.mode === 'free', null, { timeout: 6000 });
  await page.waitForFunction(() => !window.__showcase.busy, null, { timeout: 8000 });
  await page.waitForTimeout(800);

  // product.json: the real figures and their official sources are data, not code
  const dims = await page.evaluate(async () => (await (await fetch('products/turbofan/product.json')).json()).dimensions);
  check('dims: product.json carries length and fan diameter, each with an official source URL and a quoted passage', dims.items.length >= 2 && dims.items.every((d) => /^https:\/\/([a-z0-9-]+\.)*(rolls-royce\.com|easa\.europa\.eu)\//.test(d.source) && d.quote.length > 10 && d.sourceLabel.en && d.sourceLabel.tr && (typeof d.value === 'object' ? typeof d.value.n === 'number' && !!d.value.unit : /\d/.test(d.value))) && dims.items.some((d) => d.id === 'length') && dims.items.some((d) => d.id === 'fan'), JSON.stringify(dims.items.map((d) => [d.id, d.value])));

  const off = await page.evaluate(() => ({ hidden: document.getElementById('dims')?.hidden ?? true /* its code comes after the first picture */, pressed: document.getElementById('btn-dims').getAttribute('aria-pressed'), label: document.querySelector('#btn-dims .lbl').textContent, hash: location.hash }));
  const home = await page.evaluate(() => ({ inEngineRow: !!document.querySelector('#engine-dock #btn-dims'), inBar: !!document.querySelector('#controls .buttons #btn-dims') }));
  check('dims: off by default, a labelled toggle in the main bar (not in the engine row), no hash param', off.hidden && off.pressed === 'false' && off.label === 'Dimensions' && !off.hash.includes('dims') && !home.inEngineRow && home.inBar, JSON.stringify({ off, home }));

  await page.locator('#btn-more').click(); // the engine tool sits behind More on a desktop dock
  await page.locator('#btn-engine').click();
  await page.locator('#btn-dims').click();
  await page.waitForTimeout(500);
  const ls = await labelsOf(page);
  const on = await page.evaluate(() => ({ vis: !document.getElementById('dims').hidden, pressed: document.getElementById('btn-dims').getAttribute('aria-pressed'), hash: location.hash, cap: document.getElementById('dims-caption').textContent, link: document.querySelector('#dims-caption a')?.href, sw: getComputedStyle(document.querySelector('#dims .dim-line')).strokeWidth, lines: document.querySelectorAll('#dims .dim-line').length }));
  check('dims: the toggle shows two dimension lines with the real values, units and a source caption', on.vis && on.pressed === 'true' && on.lines === 2 && ls.length === 2 && ls.every((l) => l.shown) && ls.some((l) => l.val.includes('4.483 m') && l.val.includes('176.5 in')) && ls.some((l) => l.val.includes('3.00 m') && l.val.includes('118 in')) && /Rolls-Royce|EASA/.test(on.cap) && /easa\.europa\.eu/.test(on.link) && parseFloat(on.sw) >= 1, JSON.stringify({ ...on, ls: ls.map((l) => l.val) }));
  await page.waitForTimeout(300);
  check('dims: the state is in the URL hash (#dims=1)', (await page.evaluate(() => location.hash)).includes('dims=1'));
  const c1 = await clear(page);
  check('dims: desktop labels sit inside the screen, clear of each other, the dots, the parts list, the bar and the caption', c1.n === 2 && c1.bad === '', JSON.stringify(c1));
  await page.screenshot({ path: 'test-results/dims-desktop.png' });

  // the lines follow the camera
  const d0 = await lineD(page);
  await page.evaluate(() => { const { stage } = window.__showcase; stage.camera.position.set(0, 0.5, 24); stage.controls.target.set(0, -0.3, 0); stage.controls.update(); });
  await page.waitForTimeout(700);
  const d1 = await lineD(page);
  const c2 = await clear(page);
  check('dims: the lines follow the camera and the labels stay clear in the side view', d0 !== d1 && c2.bad === '' && c2.n === 2, JSON.stringify(c2));

  // exploded: the anchors belong to the assembled model, so the lines fade out (documented), and the button only claims what is on screen
  const pressed = () => page.evaluate(() => document.getElementById('btn-dims').getAttribute('aria-pressed'));
  const linesNow = () => page.evaluate(() => ({ vis: getComputedStyle(document.getElementById('dims')).visibility, lines: [...document.querySelectorAll('#dims .dim-line')].filter((l) => l.style.display !== 'none').length, labels: [...document.querySelectorAll('#dims .dim-label')].filter((l) => l.style.visibility === 'visible').length }));
  const closed = () => page.waitForFunction(() => window.__showcase.explode === 0 && !window.__showcase.exploding, null, { timeout: 9000 });
  await page.evaluate(() => window.__showcase.rig.setExplode(0.6));
  await page.waitForTimeout(500);
  const ex = await page.evaluate(() => ({ o: getComputedStyle(document.getElementById('dims')).visibility, c: getComputedStyle(document.getElementById('dims-caption')).visibility }));
  const exPressed = await pressed();
  await page.evaluate(() => window.__showcase.rig.setExplode(0));
  await page.waitForTimeout(500);
  const back = await page.evaluate(() => getComputedStyle(document.getElementById('dims')).visibility);
  check('dims: hidden while exploded, back when assembled', ex.o === 'hidden' && ex.c === 'hidden' && back === 'visible', JSON.stringify({ ex, back }));
  check('dims: the button shows not pressed while the lines are hidden by an exploded model, pressed again once it is assembled', exPressed === 'false' && (await pressed()) === 'true', JSON.stringify({ exPressed, after: await pressed() }));

  // pressing it while the model is (even 1 %) exploded closes the model with the Explode control's animation, then the lines appear
  for (const amount of [0.01, 0.6, 1]) {
    await page.evaluate((a) => { window.__showcase.rig.setExplode(a); }, amount);
    await page.waitForTimeout(300);
    const before = await pressed();
    await page.locator('#btn-dims').click();
    await page.waitForTimeout(250);
    const mid = await page.evaluate(() => ({ goal: window.__showcase.explodeGoal, pct: document.getElementById('explode-out').textContent }));
    await closed();
    await page.waitForTimeout(500);
    const after = { pressed: await pressed(), ...(await linesNow()), slider: await page.evaluate(() => document.getElementById('explode').value) };
    check(`dims: pressing it with the model ${Math.round(amount * 100)} % exploded closes the model, then the lines (and the pressed state) are there`, before === 'false' && mid.goal === 0 && after.pressed === 'true' && after.vis === 'visible' && after.lines === 2 && after.labels === 2 && after.slider === '0', JSON.stringify({ before, mid, after }));
  }
  // the slider and the Explode button hide them the same way; the dims press after them ends in lines
  await page.locator('#explode').fill('30');
  await page.waitForTimeout(400);
  const sl = { pressed: await pressed(), ...(await linesNow()) };
  await page.keyboard.press('m');
  await closed();
  await page.waitForTimeout(500);
  const slAfter = { pressed: await pressed(), ...(await linesNow()) };
  check('dims: exploding with the slider hides them (button not pressed); M closes the model and brings them back', sl.pressed === 'false' && sl.vis === 'hidden' && slAfter.pressed === 'true' && slAfter.lines === 2 && slAfter.labels === 2, JSON.stringify({ sl, slAfter }));
  await page.locator('#btn-explode').click();
  await page.waitForFunction(() => window.__showcase.explode > 0.99, null, { timeout: 9000 });
  const full = { pressed: await pressed(), ...(await linesNow()) };
  await page.locator('#btn-dims').click();
  await closed();
  await page.waitForTimeout(500);
  const fullAfter = { pressed: await pressed(), ...(await linesNow()) };
  check('dims: Explode all hides them; one press of Dimensions closes the model and shows them', full.pressed === 'false' && fullAfter.pressed === 'true' && fullAfter.lines === 2 && fullAfter.labels === 2, JSON.stringify({ full, fullAfter }));
  // the camera end-on: every line would be a dot, so one press eases the camera back to the default framing
  await page.evaluate(() => { const { stage } = window.__showcase; const t = stage.controls.target, d = stage.camera.position.distanceTo(t); stage.camera.position.set(t.x + d, t.y, t.z); stage.controls.update(); });
  await page.waitForTimeout(500);
  await page.locator('#btn-dims').click(); // off
  await page.waitForTimeout(300);
  await page.locator('#btn-dims').click(); // on, with the camera where no line can be seen
  await page.waitForTimeout(3500);
  const endOn = { pressed: await pressed(), ...(await linesNow()) };
  check('dims: end-on camera: a press still ends in visible lines with labels (the camera eases back to the default framing)', endOn.pressed === 'true' && endOn.lines >= 1 && endOn.labels >= 1, JSON.stringify(endOn));

  // TR
  await page.locator('.lang:not(.intro-lang) button[data-lang="tr"]').click();
  await page.waitForFunction(() => !document.body.classList.contains('lang-swap'), null, { timeout: 4000 });
  await page.waitForTimeout(500);
  const tr = await page.evaluate(() => ({ btn: document.querySelector('#btn-dims .lbl').textContent, keys: [...document.querySelectorAll('#dims .dim-key')].map((e) => e.textContent), cap: document.getElementById('dims-caption').textContent }));
  check('dims: TR labels, button and caption', tr.btn === 'Ölçüler' && tr.keys.includes('Çıplak motor, flanştan flanşa') /* the figure is the bare engine, not the nacelle */ && tr.keys.includes('Fan çapı') && /Gerçek Trent/.test(tr.cap), JSON.stringify(tr));
  await page.keyboard.press('m');
  await page.waitForTimeout(300);
  check('dims: key M switches the lines off', await page.evaluate(() => document.getElementById('dims').hidden && !location.hash.includes('dims')));
  await page.close();

  // deep link
  const dl = await desk.newPage();
  watch(dl);
  await dl.goto(`${url}#dims=1`);
  await ready(dl);
  await dl.waitForTimeout(1500);
  const dd = await dl.evaluate(() => ({ m: window.__showcase.mode, on: !document.getElementById('dims').hidden, p: document.getElementById('btn-dims').getAttribute('aria-pressed') }));
  check('dims: #dims=1 opens the viewer with the lines on', dd.m === 'free' && dd.on && dd.p === 'true', JSON.stringify(dd));
  await dl.close();

  // phone
  const ph = await newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  const mp = await ph.newPage();
  watch(mp);
  await mp.goto(`${url}#dims=1`);
  await ready(mp);
  await mp.waitForFunction(() => !window.__showcase.busy, null, { timeout: 8000 });
  await mp.waitForTimeout(1500);
  const dock = await mp.evaluate(() => { const r = document.getElementById('btn-dims').getBoundingClientRect(); return { w: r.width, h: r.height, inRow: r.left >= 0 && r.right <= innerWidth }; });
  await tapDims(mp);
  await mp.waitForTimeout(400);
  const tapped = await mp.evaluate(() => document.getElementById('dims').hidden);
  await tapDims(mp);
  await mp.waitForTimeout(500);
  const pl = await labelsOf(mp);
  const pc = await clear(mp);
  check('dims: phone: the labelled toggle is one of the five dock buttons (tap switches it off and on), labels readable, clear and inside the screen', dock.w >= 50 && dock.h >= 43.5 && dock.inRow && tapped === true && pl.length === 2 && pl.every((l) => l.shown) && pc.bad === '' && (await mp.evaluate(() => document.documentElement.scrollWidth <= innerWidth)), JSON.stringify({ dock, tapped, pc, shown: pl.map((l) => l.shown) }));
  await mp.screenshot({ path: 'test-results/dims-phone.png' });
  await mp.close();
}
