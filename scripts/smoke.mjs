// Browser smoke test for the built site (run `npm run build` first; `./t fast` does both).
// Opens dist in Chromium with the GPU and walks the product: loader -> intro, free mode (hotspot,
// callout vs dots, explode framing, x-ray, shortcuts, help popover, About modal, collapsible
// panels), the guided tour (steps, arrows, drag pauses it, resume), TR, deep link, and on a phone
// the draggable bottom sheet. Screenshots go to test-results/.
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import sharp from 'sharp';
import { serveDist } from './serve.mjs';

const out = new URL('../test-results/', import.meta.url).pathname;
mkdirSync(out, { recursive: true });

const checks = [];
const check = (name, ok, detail = '') => {
  checks.push({ name, ok });
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`);
};

/** Standard deviation of luminance over the canvas region: ~0 means a blank canvas. */
async function spread(buf) {
  const { data, info } = await sharp(buf).greyscale().raw().toBuffer({ resolveWithObject: true });
  let sum = 0, sum2 = 0;
  for (const v of data) { sum += v; sum2 += v * v; }
  const n = info.width * info.height;
  const mean = sum / n;
  return Math.sqrt(sum2 / n - mean * mean);
}

const ready = (page) => page.waitForFunction(() => document.body.dataset.state === 'ready' && window.__showcase?.triangles > 0, null, { timeout: 15000 });
const S = (page, fn) => page.evaluate(fn);
/** Waits until the camera flight and the explode animation have finished, plus `extra` ms for the damped refit. */
const settle = (page, extra = 700) => page.waitForFunction(() => !window.__showcase.busy, null, { timeout: 6000 }).then(() => page.waitForTimeout(extra));
const rectOf = (page, sel) => page.evaluate((q) => { const r = document.querySelector(q).getBoundingClientRect(); return { w: r.width, h: r.height }; }, sel);
// SMOKE_ONLY=desktop,tour,mobile re-runs only those parts
const only = process.env.SMOKE_ONLY?.split(',');
const on = (name) => !only || only.includes(name);
const tourText = (page) => page.locator('#tour-count').innerText();

const server = await serveDist();
let browser;
try {
  browser = await chromium.launch({
    channel: 'chromium',
    headless: true,
    args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'],
  });
  const problems = [];
  const watch = (page) => {
    page.on('pageerror', (e) => problems.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') problems.push(`${m.type()}: ${m.text()}`); });
  };

  // ================= desktop 1440x900 =================
  const desktop = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  if (on('desktop')) {
  const page = await desktop.newPage();
  watch(page);
  const t0 = Date.now();
  await page.goto(server.url);
  await ready(page);
  check('page ready', true, `${Date.now() - t0} ms`);
  check('head: title, description, og image, favicon',
    (await page.title()).length > 5
    && (await page.locator('meta[name="description"]').getAttribute('content')).length > 20
    && !!(await page.locator('meta[property="og:image"]').getAttribute('content'))
    && !!(await page.locator('link[rel="icon"]').getAttribute('href')));
  check('canvas draws triangles', (await S(page, () => window.__showcase.triangles)) > 1000);
  check('canvas is not blank', (await spread(await page.locator('canvas').screenshot())) > 8);

  // intro
  await page.waitForTimeout(1000);
  check('intro is shown over the model', (await S(page, () => window.__showcase.mode)) === 'intro' && await page.locator('#intro-title').isVisible());
  check('intro has both actions', await page.locator('#btn-start-tour').isVisible() && await page.locator('#btn-explore').isVisible());
  check('intro has product name and value line', (await page.locator('#intro-title').innerText()).length > 3 && (await page.locator('#intro-line').innerText()).length > 20);
  check('loader handed over', await page.locator('#loader').isHidden());
  await page.screenshot({ path: `${out}desktop-1-intro.png` });

  // free mode, hotspot, callout
  await page.locator('#btn-explore').click();
  await settle(page, 900);
  check('explore freely: free mode, controls visible', (await S(page, () => window.__showcase.mode)) === 'free' && await page.locator('#controls').isVisible());
  const rest = await S(page, () => window.__showcase.modelRect());
  check('assembled model fits the free area', rest.l > 0 && rest.r < 1440 && rest.t > 0 && rest.b < 900, JSON.stringify(rest));
  check('at least 3 hotspots, all buttons', (await S(page, () => window.__showcase.hotspotCount)) >= 3 && (await page.locator('button.hs-dot').count()) >= 3);
  await page.locator('.hs-dot[data-id="housing"]').click();
  await page.waitForFunction(() => document.getElementById('hs-panel').classList.contains('open'), null, { timeout: 5000 });
  await page.waitForTimeout(700);
  check('hotspot opens with a title and text', (await S(page, () => window.__showcase.openHotspot)) === 'housing' && (await page.locator('#hs-panel h3').innerText()).length > 0 && (await page.locator('#hs-panel p').innerText()).length > 10);
  const geo = await S(page, () => {
    const r = document.getElementById('hs-panel').getBoundingClientRect();
    const dots = [...document.querySelectorAll('.hs-dot')].filter((d) => d.dataset.id !== 'housing' && getComputedStyle(d).visibility === 'visible')
      .map((d) => d.getBoundingClientRect()).filter((b) => b.right > r.left && b.left < r.right && b.bottom > r.top && b.top < r.bottom);
    return { l: r.left, t: r.top, r: r.right, b: r.bottom, under: dots.length, leader: document.querySelector('.leader').getAttribute('d').length > 5 };
  });
  check('callout stays inside the viewport', geo.l >= 0 && geo.t >= 0 && geo.r <= 1440 && geo.b <= 900, JSON.stringify(geo));
  check('no dot shows through the open callout', geo.under === 0, `${geo.under} dots`);
  check('leader line is drawn', geo.leader);
  check('hash holds hotspot', await page.waitForFunction(() => location.hash.includes('hotspot=housing'), null, { timeout: 2000 }).then(() => true, () => false));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(100);
  check('Esc closes hotspot', (await S(page, () => window.__showcase.openHotspot)) === null);

  // explode: camera must refit, no part may fill the screen
  await page.locator('#explode').fill('60');
  await page.waitForTimeout(1000);
  const fill60 = await S(page, () => window.__showcase.maxPartFill());
  const r60 = await S(page, () => window.__showcase.modelRect());
  check('explode slider moves parts', Math.abs((await S(page, () => window.__showcase.explode)) - 0.6) < 0.01);
  check('at 60 % no part fills the screen', fill60 < 1, `fill ${fill60.toFixed(2)}`);
  check('at 60 % the whole model is still in view', r60.l >= 0 && r60.r <= 1440 && r60.t >= 0 && r60.b <= 900, JSON.stringify(r60));
  await page.locator('#explode').fill('100');
  await page.waitForTimeout(1000);
  const fill100 = await S(page, () => window.__showcase.maxPartFill());
  check('at 100 % no part fills the screen', fill100 < 1, `fill ${fill100.toFixed(2)}`);

  // x-ray + exploded screenshot
  await page.locator('#explode').fill('60');
  await page.locator('#btn-ghost').click();
  await page.waitForTimeout(1000);
  check('x-ray makes the housing see-through', (await S(page, () => window.__showcase.ghost)) < 0.5 && (await page.locator('#btn-ghost').getAttribute('aria-pressed')) === 'true');
  await page.screenshot({ path: `${out}desktop-3-exploded-xray.png` });

  // keyboard shortcuts
  await page.locator('canvas').click({ position: { x: 720, y: 150 } });
  await page.keyboard.press('x');
  await page.waitForTimeout(600);
  check('X toggles x-ray off', (await S(page, () => window.__showcase.ghost)) > 0.9);
  await page.keyboard.press('r');
  await page.locator('#explode').fill('0');
  await page.keyboard.press('e');
  await settle(page, 100);
  const e1 = await S(page, () => window.__showcase.explode);
  await page.keyboard.press('e');
  await settle(page, 100);
  const e0 = await S(page, () => window.__showcase.explode);
  check('E explodes and assembles', e1 > 0.99 && e0 < 0.01, `${e1.toFixed(2)} -> ${e0.toFixed(2)}`);
  await page.locator('canvas').click({ position: { x: 720, y: 150 } });
  await page.keyboard.press('Space');
  check('Space plays the part animation', await S(page, () => window.__showcase.playing));
  await page.keyboard.press('Space');

  // help popover and About modal
  await page.keyboard.press('?');
  await page.waitForTimeout(400);
  check('? opens the shortcuts popover', await page.locator('#help.open').count() === 1 && (await page.locator('#help li').count()) >= 6);
  await page.locator('#btn-about').click();
  await page.waitForTimeout(500);
  check('opening About closes the popover', await page.locator('#help.open').count() === 0 && await page.locator('#about.open').count() === 1);
  check('About has sections, stack and perf rows', (await page.locator('#about-body section').count()) >= 4 && (await page.locator('#about-body .chips li').count()) >= 2 && (await page.locator('#about-body .kv div').count()) >= 3);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  check('Esc closes About and focus returns', await page.locator('#about.open').count() === 0 && (await S(page, () => document.activeElement?.id)) === 'btn-about');

  // collapsible panels
  await page.locator('#parts-panel .collapse').click();
  await page.waitForTimeout(450);
  check('parts panel collapses', (await page.locator('#parts-panel .collapse').getAttribute('aria-expanded')) === 'false' && (await rectOf(page, '#parts-panel .panel-inner')).h < 2);
  await page.locator('#parts-panel .collapse').click();
  await page.waitForTimeout(400);

  // TR
  await page.locator('.lang button[data-lang="tr"]').click();
  await page.waitForTimeout(300);
  check('TR switches language', (await S(page, () => document.documentElement.lang)) === 'tr' && (await page.locator('#title').innerText()).includes('dişli') && (await page.locator('#btn-ghost').innerText()).includes('Röntgen'));
  await page.locator('#btn-about').click();
  await page.waitForTimeout(400);
  check('About is translated', (await page.locator('#about-body h3').first().textContent()) === 'Nedir');
  await page.keyboard.press('Escape');
  await page.locator('.lang button[data-lang="en"]').click();
  await page.waitForTimeout(300);
  }

  // ================= guided tour (fresh page) =================
  if (on('tour')) {
  const tp = await desktop.newPage();
  watch(tp);
  await tp.goto(server.url);
  await ready(tp);
  await tp.waitForTimeout(800);
  await tp.locator('#btn-start-tour').click();
  await settle(tp);
  check('tour starts at 1 / 6', (await S(tp, () => window.__showcase.mode)) === 'tour' && (await tourText(tp)) === '1 / 6' && (await tp.locator('#hs-panel.open').count()) === 1);
  check('tour hides the side panels', await tp.locator('#parts-panel').isHidden() || (await tp.locator('#parts-panel').evaluate((el) => getComputedStyle(el).visibility)) === 'hidden');
  await tp.keyboard.press('ArrowRight');
  await settle(tp);
  check('arrow key goes to 2 / 6', (await tourText(tp)) === '2 / 6' && (await S(tp, () => window.__showcase.openHotspot)) === 'cover');
  await tp.locator('#tour-next').click();
  await tp.locator('#tour-next').click();
  await settle(tp);
  await tp.locator('#tour-next').click();
  await settle(tp);
  check('step 5 is exploded and see-through', (await tourText(tp)) === '5 / 6' && (await S(tp, () => window.__showcase.explode)) > 0.99 && (await S(tp, () => window.__showcase.ghost)) < 0.5);
  const tr5 = await S(tp, () => ({ fill: window.__showcase.maxPartFill(), rect: window.__showcase.modelRect() }));
  check('exploded tour step keeps every part out of the lens and in view', tr5.fill < 1 && tr5.rect.l >= 0 && tr5.rect.r <= 1440, JSON.stringify(tr5));
  await tp.keyboard.press('ArrowLeft');
  await settle(tp);
  check('arrow left goes back to 4 / 6', (await tourText(tp)) === '4 / 6');
  await tp.screenshot({ path: `${out}desktop-2-tour.png` });
  // any drag takes the camera and pauses the tour
  await tp.mouse.move(700, 300);
  await tp.mouse.down();
  await tp.mouse.move(760, 330, { steps: 6 });
  await tp.mouse.up();
  await tp.waitForTimeout(500);
  check('dragging pauses the tour into free mode', (await S(tp, () => window.__showcase.tour.state)) === 'paused' && (await S(tp, () => window.__showcase.mode)) === 'free');
  check('resume button is offered', await tp.locator('#tour-resume').isVisible());
  await tp.locator('#tour-resume').click();
  await settle(tp);
  check('resume continues at 4 / 6', (await S(tp, () => window.__showcase.tour.state)) === 'active' && (await tourText(tp)) === '4 / 6');
  await tp.keyboard.press('Escape');
  await settle(tp, 100);
  check('Esc ends the tour and reassembles', (await S(tp, () => window.__showcase.tour.state)) === 'idle' && (await S(tp, () => window.__showcase.explode)) < 0.01);
  await tp.close();

  // deep link in a fresh page
  const deep = await desktop.newPage();
  watch(deep);
  await deep.goto(`${server.url}#hotspot=cover&explode=40&lang=tr`);
  await ready(deep);
  await deep.waitForTimeout(600);
  const d = await S(deep, () => ({ h: window.__showcase.openHotspot, e: window.__showcase.explode, l: window.__showcase.lang, m: window.__showcase.mode }));
  check('deep link restores state and skips the intro', d.h === 'cover' && Math.abs(d.e - 0.4) < 0.01 && d.l === 'tr' && d.m === 'free', JSON.stringify(d));
  await deep.close();
  }
  await desktop.close();

  // ================= mobile 390x844 =================
  if (on('mobile')) {
  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const mp = await mobile.newPage();
  watch(mp);
  await mp.goto(server.url);
  await ready(mp);
  await mp.waitForTimeout(1000);
  check('mobile canvas not blank', (await spread(await mp.locator('canvas').screenshot())) > 8);
  check('mobile intro shows both actions', await mp.locator('#btn-start-tour').isVisible() && await mp.locator('#btn-explore').isVisible());
  const mrect0 = await S(mp, () => window.__showcase.modelRect());
  const ins0 = await S(mp, () => window.__showcase.insets);
  check('intro model sits above the text', mrect0.b <= 844 - ins0.bottom + 40 && mrect0.l >= 0 && mrect0.r <= 390, JSON.stringify(mrect0));
  await mp.screenshot({ path: `${out}mobile-1-intro.png` });
  await mp.locator('#btn-start-tour').tap();
  await settle(mp);
  check('mobile tour opens the sheet on Info', (await S(mp, () => window.__showcase.sheetOpen)) && (await mp.locator('#tab-info').getAttribute('aria-selected')) === 'true' && (await mp.locator('#info-title').innerText()).length > 0);
  const mt = await S(mp, () => ({ r: window.__showcase.modelRect(), i: window.__showcase.insets }));
  check('mobile tour step fits above the sheet', mt.r.l >= -6 && mt.r.r <= 396 && mt.r.b <= 844 - mt.i.bottom + 50, JSON.stringify(mt));
  await mp.screenshot({ path: `${out}mobile-2-tour.png` });
  await mp.locator('#tour-exit').tap();
  await settle(mp, 300);
  check('ending the tour returns to free mode', (await S(mp, () => window.__showcase.mode)) === 'free');
  await mp.locator('#explode').fill('60');
  await mp.locator('#btn-ghost').tap();
  await settle(mp, 1000);
  const mfill = await S(mp, () => ({ fill: window.__showcase.maxPartFill(), r: window.__showcase.modelRect() }));
  check('mobile at 60 %: nothing fills the screen, model in view', mfill.fill < 1 && mfill.r.l >= 0 && mfill.r.r <= 390 && mfill.r.t >= 0 && mfill.r.b <= 844, JSON.stringify(mfill));
  await mp.screenshot({ path: `${out}mobile-3-exploded-xray.png` });
  // bottom sheet: open with a tab, drag closed, flick open, flick closed
  await mp.locator('#tab-specs').tap();
  await mp.waitForTimeout(700);
  check('tab opens the sheet', await S(mp, () => window.__showcase.sheetOpen) && (await mp.locator('#spec-list div').first().isVisible()));
  await mp.screenshot({ path: `${out}mobile-4-sheet-open.png` });
  const head = await mp.locator('.sheet-head').boundingBox();
  const hx = head.x + head.width / 2, hy = head.y + 14;
  await mp.mouse.move(hx, hy);
  await mp.mouse.down();
  await mp.mouse.move(hx, hy + 60, { steps: 4 });
  await mp.mouse.move(hx, hy + 250, { steps: 4 });
  await mp.mouse.up();
  await mp.waitForTimeout(700);
  check('dragging the sheet down closes it', !(await S(mp, () => window.__showcase.sheetOpen)));
  // a flick: 40 px in a few milliseconds is far short of half the sheet, but velocity wins
  await mp.evaluate(() => {
    const head = document.querySelector('.sheet-head');
    const r = head.getBoundingClientRect();
    const ev = (type, y) => new PointerEvent(type, { clientX: r.left + 195, clientY: y, pointerId: 7, isPrimary: true, bubbles: true });
    head.dispatchEvent(ev('pointerdown', r.top + 20));
    window.dispatchEvent(ev('pointermove', r.top + 5));
    window.dispatchEvent(ev('pointermove', r.top - 20));
    window.dispatchEvent(ev('pointerup', r.top - 20));
  });
  await mp.waitForTimeout(700);
  check('a short flick up opens the sheet', await S(mp, () => window.__showcase.sheetOpen));
  await mp.locator('#tab-parts').tap();
  await mp.waitForTimeout(400);
  await mp.locator('#part-list button').nth(1).tap();
  await settle(mp, 300);
  check('part list opens the info point on the Info tab', (await S(mp, () => window.__showcase.openHotspot)) === 'cover' && (await mp.locator('#tab-info').getAttribute('aria-selected')) === 'true');
  const overflow = await S(mp, () => document.documentElement.scrollWidth > window.innerWidth);
  check('mobile has no horizontal overflow', !overflow);
  await mobile.close();
  }

  check('no console errors or warnings', problems.length === 0, problems.slice(0, 3).join(' | '));
} catch (err) {
  console.error(err);
  checks.push({ name: 'smoke crashed', ok: false });
} finally {
  await browser?.close();
  server.stop();
}

const failed = checks.filter((c) => !c.ok);
console.log(`\nsmoke: ${checks.length - failed.length}/${checks.length} checks passed`);
process.exit(failed.length ? 1 : 0);
