// Browser smoke test for the built site (run `npm run build` first; `./t fast` does both).
// Opens dist in Chromium with the GPU and walks the product: loader -> intro, free mode (hotspot,
// callout vs dots, explode framing, x-ray, shortcuts, help popover, About modal, collapsible
// panels), the guided tour (steps, arrows, drag pauses it, resume), TR, deep link, and on a phone
// the draggable bottom sheet. Screenshots go to test-results/.
import { chromium, devices, firefox, webkit } from 'playwright';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { serveDist } from './serve.mjs';
import { firefoxApp } from './firefox-app.mjs';

const out = fileURLToPath(new URL('../test-results/', import.meta.url));
mkdirSync(out, { recursive: true });

const checks = [];
let lastCheck = Date.now(), lastName = '(start)';
const check = (name, ok, detail = '') => {
  lastCheck = Date.now(); lastName = name;
  checks.push({ name, ok });
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`);
};

/** Hard time limits: nothing in this run may wait without an end. */
const PART_MS = Number(process.env.SMOKE_PART_MS ?? 240000), IDLE_MS = Number(process.env.SMOKE_IDLE_MS ?? 90000), CLOSE_MS = 15000;
const within = (ms, what, p) => { let t; return Promise.race([p, new Promise((_, rej) => { t = setTimeout(() => rej(new Error(`${what}: no answer in ${ms / 1000} s`)), ms); })]).finally(() => clearTimeout(t)); };
const contexts = new Set();
/** Which open pages still run script: a stuck one would be frozen for a visitor too. */
async function pageStates(list = [...contexts]) {
  const out = [];
  for (const ctx of list) for (const p of ctx.pages()) out.push(`${p.url()} ${await within(5000, 'evaluate', p.evaluate(() => document.body.dataset.state)).then((v) => `answers (${v})`, (e) => `STUCK or gone (${String(e.message).split('\n')[0]})`)}`);
  return out.join(' | ') || 'no open page';
}
/** `close()` of a page or context with a limit: a close that never ends is a failed check, and the run goes on. */
function limitClose(target, ctx) {
  const close = target.close.bind(target);
  target.close = async (...a) => {
    try { await within(CLOSE_MS, 'close', close(...a)); } catch (e) {
      check(`close hung after "${lastName.slice(0, 120)}"`, false, `${e.message}; ${await pageStates([ctx]).catch(() => '?')}`);
    }
  };
}
/**
 * Runs one smoke part; a part that throws is recorded as a failure and the next part still runs, so one round gives the full list.
 * A failure names the second of the run: an outer `timeout N` shorter than the walk (desktop: about 9 minutes) ends the browser's processes first,
 * and that reads as "Page crashed" and "GPU process exited unexpectedly: exit_code=-1073741819" at exactly N seconds.
 */
async function part(name, fn) {
  try { await within(PART_MS, `part ${name}`, fn()); } catch (err) {
    console.error(err);
    check(`part "${name}" crashed ${Math.round(process.uptime())} s into the run: ${String(err?.message ?? err).split('\n')[0].slice(0, 160)}`, false);
  }
}
/** Standard deviation of luminance over the canvas region: ~0 means a blank canvas. */
const VIEWS = ['normal', 'xray', 'casingoff'];
/** Picks a view mode in the 3-way control (on a phone: View button, segment, Done). */
async function pickView(pg, mode, phone = false) {
  if (phone) {
    if (!(await pg.locator('#controls[data-panel="view"]').count())) await pg.locator('#btn-viewmenu').tap();
    await pg.locator(`#view-seg [data-view="${mode}"]`).tap();
    await pg.locator('#btn-panel-done').tap();
  } else await pg.locator(`#view-seg [data-view="${mode}"]`).click();
}
/** What the old cycling button did: the next mode of Normal -> X-ray -> Cutaway. */
async function cycleView(pg, phone = false) {
  const cur = await pg.evaluate(() => window.__showcase.viewMode);
  await pickView(pg, VIEWS[(VIEWS.indexOf(cur) + 1) % 3], phone);
}
async function spread(buf) {
  const { data, info } = await sharp(buf).greyscale().raw().toBuffer({ resolveWithObject: true });
  let sum = 0, sum2 = 0;
  for (const v of data) { sum += v; sum2 += v * v; }
  const n = info.width * info.height;
  const mean = sum / n;
  return Math.sqrt(sum2 / n - mean * mean);
}

/** Mean absolute difference (0..255) between two screenshots of the same size. */
async function imgDiff(a, b) {
  const [x, y] = await Promise.all([a, b].map((buf) => sharp(buf).greyscale().raw().toBuffer()));
  let sum = 0; for (let i = 0; i < x.length; i++) sum += Math.abs(x[i] - y[i]);
  return sum / x.length;
}

/** Real pointer (mouse or touch) press on the EN / TR buttons: each must be fully visible, on top at its centre, and switch the language. */
/** Phone: a tool that lives in the More group (open it, tap the tool; More closes on a pick). */
async function moreTap(pg, sel) {
  if (await pg.evaluate(() => document.getElementById('more-panel').hidden)) await pg.locator('#btn-more').tap();
  await pg.waitForTimeout(150);
  await pg.locator(sel).tap();
}
async function langClicks(page, touch, label) {
  const phoneMore = touch && await page.evaluate(() => matchMedia('(max-width: 720px)').matches);
  if (phoneMore) await page.locator('#btn-more').tap();
  for (const code of ['tr', 'en']) {
    const g = await page.evaluate((c) => {
      const b = document.querySelector(`.lang:not(.intro-lang) button[data-lang="${c}"]`), box = document.querySelector('.lang:not(.intro-lang)').getBoundingClientRect(), r = b.getBoundingClientRect();
      const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return { x: r.x + r.width / 2, y: r.y + r.height / 2, clipped: r.right > box.right + 0.5 || r.left < box.left - 0.5, onTop: top === b };
    }, code);
    if (touch) await page.touchscreen.tap(g.x, g.y); else await page.mouse.click(g.x, g.y);
    await page.waitForTimeout(300);
    const now = await page.evaluate(() => ({ l: document.documentElement.lang, p: document.querySelector('.lang:not(.intro-lang) button[aria-pressed="true"]')?.dataset.lang }));
    await langDone(page);
    check(`${label}: a real ${touch ? 'tap' : 'click'} on ${code.toUpperCase()} switches the language`, !g.clipped && g.onTop && now.l === code && now.p === code, JSON.stringify({ ...g, ...now }));
  }
  if (phoneMore) await page.locator('#btn-more').tap();
}
const ready = (page) => page.waitForFunction(() => document.body.dataset.state === 'ready' && window.__showcase?.triangles > 0, null, { timeout: 15000 });
const S = (page, fn) => page.evaluate(fn);
/** Waits until the camera flight and the explode animation have finished, plus `extra` ms for the damped refit. */
const settle = (page, extra = 700) => page.waitForFunction(() => !window.__showcase.busy, null, { timeout: 6000 }).then(() => page.waitForTimeout(extra));
const rectOf = (page, sel) => page.evaluate((q) => { const r = document.querySelector(q).getBoundingClientRect(); return { w: r.width, h: r.height }; }, sel);
// SMOKE_ONLY=desktop,tour,mobile re-runs only those parts
const only = process.env.SMOKE_ONLY?.split(',');
const FIREFOX = process.env.BROWSER === 'firefox';
// BROWSER=webkit: Playwright's WebKit (the Safari engine). Desktop, mobile (iPhone profile), content, hangar, embed; the pixel-measuring ui / layout parts stay Chromium-only.
const WEBKIT = process.env.BROWSER === 'webkit';
/** Waits until a language switch has finished its fade (text swapped and faded back in). */
const langDone = (page) => page.waitForFunction(() => !document.body.classList.contains('lang-swap'), null, { timeout: 4000 });
const on = (name) => !only || only.includes(name);
const tourText = (page) => page.locator('#tour-count').innerText();

/** Installs window.__recDist(maxMs): camera-to-target distance per frame until the camera has been still for 10 frames. */
function installRec() {
  window.__recDist = (maxMs) => new Promise((res) => {
    const { stage } = window.__showcase; const d = []; const t0 = performance.now(); let still = 0, moved = false;
    // the camera must have moved before "still" ends the recording (a slow double-click starts its flight late)
    const f = (n) => { d.push(stage.camera.position.distanceTo(stage.controls.target)); const k = d.length; if (k > 1 && Math.abs(d[k - 1] - d[k - 2]) > 1e-3) moved = true; if (k > 4 && Math.abs(d[k - 1] - d[k - 2]) < 1e-4 && !window.__showcase.busy) still++; else still = 0; if (n - t0 < maxMs && !(still >= 10 && (moved || n - t0 > maxMs * 0.6))) requestAnimationFrame(f); else res(d); };
    requestAnimationFrame(f);
  });
}
const monotonicDist = (d) => { let dir = 0, flips = 0; for (let i = 1; i < d.length; i++) { const x = d[i] - d[i - 1]; if (Math.abs(x) < 0.01 * d[i]) continue; const sg = Math.sign(x); if (dir && sg !== dir) flips++; dir = sg; } return flips === 0; };


/**
 * Named zoom checks for the two hotspots reported to jump (compressor, exhaust): the four ways to focus a part
 * (hotspot dot, parts-list row, tour step, double-click / double-tap on the part) each record the camera distance
 * per frame; it must change monotonically (one move, never in-then-out) and end where the camera stopped.
 */
async function zoomNamed(pg, label, touch) {
  await pg.evaluate(installRec);
  // parts that can be double-clicked (the first one that is pickable) and the parts-list category that holds each focus
  const parts = { compressor: ['compressor_ip', 'compressor_hp', 'compressor_case'], exhaust: ['exhaust_cone'] };
  const catIndex = { compressor: 2, exhaust: 5 };
  for (const [hs, cands] of Object.entries(parts)) {
    let pt = null; // found before the recording starts: scanning rays would stall the frames being measured
    const acts = {
      'hotspot': { go: () => pg.evaluate((id) => window.__showcase.hotspots.open(id), hs) },
      // exhaust is a category without sub-items: its row is the category row
      'parts-list row': { go: async () => {
        const name = await pg.evaluate((id) => window.__showcase.partName(id), cands[0]);
        const sub = pg.locator('#part-list .sub-btn', { hasText: name });
        await ((await sub.count()) ? sub.first() : pg.locator('#part-list .cat-main').nth(catIndex[hs])).evaluate((e) => e.click());
      } },
      'tour step': { go: async () => { const i = await pg.evaluate((id) => window.__showcase.tourHotspots.indexOf(id), hs); await pg.evaluate((k) => window.__showcase.tourStart(k), i); } },
      [touch ? 'double-tap on the part' : 'double-click on the part']: {
        prep: async () => {
          // the dots are switched off for this check: it is about the focus move, and a tap next to a dot lands on the dot
          // (touch adjustment; the exhaust cone has no point clear of the dots on a phone)
          await pg.evaluate(() => { window.__showcase.rig.setViewMode('casingoff', true); window.__showcase.hotspots.visible = false; });
          // the airflow layer is on by default: its legend covers part of a phone screen, so take it off for the pick
          if (await pg.evaluate(() => window.__showcase.airflow.on)) await pg.keyboard.press('a');
          await pg.waitForTimeout(250);
          pt = await pg.evaluate((ids) => {
            const m = window.__showcase.modelRect();
            // keep clear of every information dot: a tap on a dot opens its callout instead of focusing the part. The real
            // button boxes grown by 26 px: the touch target is 9 px larger than the dot and Chromium snaps a tap a few px
            // further onto it (touch adjustment, as phones do); elementFromPoint alone is not
            // enough, the dots ignore the pointer while the camera settles
            const dots = [...document.querySelectorAll('button.hs-dot')].filter((d) => getComputedStyle(d).pointerEvents !== 'none').map((d) => d.getBoundingClientRect()).filter((r) => r.width > 0);
            const clear = (x, y) => dots.every((r) => x < r.left - 26 || x > r.right + 26 || y < r.top - 26 || y > r.bottom + 26);
            for (const id of ids) for (let y = m.t; y < m.b; y += 4) for (let x = m.l; x < m.r; x += 4) { if (window.__showcase.partAt(x, y) === id && document.elementFromPoint(x, y)?.tagName === 'CANVAS' && clear(x, y)) return { x, y, id }; }
            return null;
          }, cands);
          if (!pt) throw new Error(`none of ${cands.join(', ')} is pickable`);
        },
        go: async () => { if (touch) { await pg.touchscreen.tap(pt.x, pt.y); await pg.waitForTimeout(60); await pg.touchscreen.tap(pt.x, pt.y); } else await pg.mouse.dblclick(pt.x, pt.y); },
      },
    };
    for (const [how, act] of Object.entries(acts)) {
      let ok = false, detail = '';
      try {
        await pg.evaluate(() => { const sc = window.__showcase; if (sc.tour.state !== 'idle') sc.tourStop(); sc.hotspots.close(); sc.rig.setViewMode('normal', true); sc.rig.setExplode?.(0); });
        await pg.keyboard.press('r');
        await settle(pg, 1400);
        await act.prep?.();
        if (act.prep) { await pg.keyboard.press('r'); await settle(pg, 1400); }
        const rec = pg.evaluate(() => window.__recDist(3600));
        await act.go();
        const d = await rec;
        await settle(pg, 400);
        await pg.evaluate(() => { window.__showcase.hotspots.visible = true; });
        let end = await pg.evaluate(() => window.__showcase.stage.camera.position.distanceTo(window.__showcase.stage.controls.target));
        ok = monotonicDist(d) && Math.abs(end - d.at(-1)) < 0.03 * end && d.length > 8;
        detail = `end ${end.toFixed(2)}, path ${d.filter((_, i) => i % 6 === 0).map((x) => x.toFixed(1)).join(' ')}`;
      } catch (e) { detail = String(e).slice(0, 160); }
      check(`${label}: ${hs} focus by ${how} is one smooth move`, ok, detail);
    }
  }
}

/**
 * Holds requestAnimationFrame to ~60 Hz, like a real display: with the frame-rate limit off, headless Chromium
 * draws as fast as the GPU allows (250+ fps), which would make per-frame checks see a different world than a user.
 */
const PACE_60 = () => {
  const raf = window.requestAnimationFrame.bind(window);
  const queue = new Map(); let id = 0, last = 0, pending = false;
  const pump = (t) => {
    if (t - last < 15.5) { raf(pump); return; }
    last = t; pending = false;
    const due = [...queue.values()]; queue.clear();
    for (const cb of due) { try { cb(t); } catch (e) { setTimeout(() => { throw e; }); } }
  };
  window.requestAnimationFrame = (cb) => { queue.set(++id, cb); if (!pending) { pending = true; raf(pump); } return id; };
  window.cancelAnimationFrame = (k) => { queue.delete(k); };
};
/** New context with the 60 Hz pacing (Chromium only: Firefox and WebKit pace themselves). */
const newContext = async (opts) => {
  const ctx = await within(30000, 'newContext', browser.newContext({ locale: 'en-US', ...opts }));
  contexts.add(ctx); ctx.on('close', () => contexts.delete(ctx));
  const newPage = ctx.newPage.bind(ctx);
  ctx.newPage = async () => { const p = await within(30000, 'newPage', newPage()); limitClose(p, ctx); return p; };
  limitClose(ctx, ctx);
  if (!FIREFOX && !WEBKIT) await ctx.addInitScript(PACE_60);
  return ctx;
};
/** WebGL renderer string and the measured frame rate: a software rasteriser (SwiftShader) is a harness fault, not a slow app. */
async function logGpu(page, label) {
  const g = await page.evaluate(() => new Promise((res) => {
    const gl = document.createElement('canvas').getContext('webgl2'); const e = gl?.getExtension('WEBGL_debug_renderer_info');
    const renderer = gl ? String(gl.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : gl.RENDERER)) : 'no WebGL2';
    const ts = []; const f = (n) => { ts.push(n); if (ts.length < 61) requestAnimationFrame(f); else res({ renderer, fps: Math.round(60000 / (ts[60] - ts[0])) }); }; requestAnimationFrame(f);
  }));
  console.log(`     ${label}: WebGL ${g.renderer}, ${g.fps} fps`);
  check(`${label}: WebGL on the GPU (not SwiftShader), frames near display speed`, !/swiftshader|llvmpipe|software/i.test(g.renderer) && g.fps >= 30, `${g.renderer}, ${g.fps} fps`);
}

const server = await serveDist();
let browser, ffHome;
// no new check for IDLE_MS: something waits without a limit (an evaluate on a stuck page); name the pages and stop
const watchdog = setInterval(() => {
  if (Date.now() - lastCheck < IDLE_MS) return;
  clearInterval(watchdog);
  setTimeout(() => process.exit(3), 30000).unref();
  pageStates().catch(() => '?').then((s) => { console.log(`FAIL smoke hung: no check for ${IDLE_MS / 1000} s after "${lastName}" (${s})`); process.exit(3); });
}, 2000);
try {
  // BROWSER=firefox runs the desktop checks in Playwright's Firefox (the engine of Zen); default is Chromium with the GPU.
  browser = WEBKIT
    // no Chromium flags, no init scripts: WebKit draws on its own GPU path and paces requestAnimationFrame itself
    ? await webkit.launch({ headless: true })
    : FIREFOX
    // the app-data folder override in firefox-app.mjs gets past sandboxes that deny ~/Library/Application Support/Firefox
    // plus a throwaway HOME, so nothing of the run lands in the real home folder (removed in finally)
    ? await firefox.launch({ headless: true, env: { ...process.env, HOME: (ffHome = mkdtempSync(join(tmpdir(), 'pw-ff-home-'))) }, executablePath: firefoxApp(firefox.executablePath()), firefoxUserPrefs: { 'webgl.force-enabled': true, 'media.volume_scale': '0.0', 'layout.frame_rate': 60 } })
    : await chromium.launch({
      channel: 'chromium',
      headless: true,
      // Headless has no display link: its begin-frame source falls back to ~5 Hz (200 ms frames) even on the GPU.
      // --disable-frame-rate-limit lets frames run free; PACE_60 (below) then holds requestAnimationFrame to a 60 Hz display.
      args: [(process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=metal'), '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio', '--disable-frame-rate-limit'],
    });
  const problems = [];
  // Firefox only: PMREMGenerator.fromScene (three.js, r187) renders the room into a mipmapped cube target one face at a time
  // and calls generateMipmap while the other faces are still empty, and the first draws that sample the env map hit the same empty levels; Firefox words that driver notice as a warning. It sits
  // inside three and has no effect on the picture, so exactly this message is let through, in the Firefox run only.
  // Also Firefox platform notices, not app problems: the cap line that follows those notices, three's note that Firefox lacks
  // KHR_parallel_shader_compile (it then compiles synchronously), and the deprecation notice raised by this test's own
  // WEBGL_debug_renderer_info query (GPU check).
  const FF_NOTICES = [
    /^WebGL warning: (generateMipmap|drawElements\w*): Tex image TEXTURE_CUBE_MAP_\w+ level \d+ is incurring lazy initialization\.$/,
    /^After reporting \d+, no further warnings will be reported for this WebGL context\.$/,
    /^THREE\.WebGLRenderer: KHR_parallel_shader_compile extension not supported\.$/,
    /^WEBGL_debug_renderer_info is deprecated in Firefox and will be removed\. Please use RENDERER\.$/,
    // Playwright's own Firefox driver (chrome://juggler), not the page
    /^Layout was forced before the page was fully loaded\./,
    // a font preload a page without running text never uses (same as the WebKit note in watch())
    /^The resource at .* preloaded with link preload was not used within a few seconds\./,
  ];
  const ffNotice = (t) => FF_NOTICES.some((r) => r.test(t.replace(/^\[JavaScript Warning: "(.*?)"(?: \{.*\})?\]$/, '$1')));
  const watch = (page) => {
    page.on('pageerror', (e) => problems.push(String(e)));
    // WebKit words an unused font preload as a warning: embeds that show no running text never use Inter / Barlow 600 (a wasted preload, no fault)
    page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') { if (WEBKIT && /was preloaded using link preload but not used/.test(m.text())) return; if (FIREFOX && m.type() === 'warning' && ffNotice(m.text())) return; problems.push(`${m.type()}: ${m.text()}`); } });
  };

  // ================= desktop 1440x900 =================
  const desktop = await newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  if (on('desktop')) {
  const page = await desktop.newPage();
  watch(page);
  const t0 = Date.now();
  await page.goto(server.url);
  await ready(page);
  check('page ready', true, `${Date.now() - t0} ms`);
  await logGpu(page, 'desktop');
  check('head: title, description, og image, favicon',
    (await page.title()).length > 5
    && (await page.locator('meta[name="description"]').getAttribute('content')).length > 20
    && !!(await page.locator('meta[property="og:image"]').getAttribute('content'))
    && !!(await page.locator('link[rel="icon"]').getAttribute('href')));
  check('canvas draws triangles', (await S(page, () => window.__showcase.triangles)) > 1000);

  // intro
  await page.waitForTimeout(1000);
  check('intro is shown over the model', (await S(page, () => window.__showcase.mode)) === 'intro' && await page.locator('#intro-title').isVisible());
  check('intro has ONE button, Inspect, and no tour started', await page.locator('#btn-inspect').isVisible() && (await page.locator('#intro button:not([data-lang]):not(.intro-chip)').count()) === 1 && (await page.locator('#btn-inspect').innerText()).trim().toLowerCase() === 'inspect' && (await S(page, () => window.__showcase.tour.state)) === 'idle');
  check('intro presents the site: one sentence about machines, the sample products as chips, no "sample product" block', /machine/i.test(await page.locator('#intro-line').innerText()) && (await page.locator('#intro-products button, #intro-products a, #intro-products .intro-chip').allInnerTexts()).some((t) => /turbofan/i.test(t)) && (await page.locator('#intro-sample-label, #intro-sample-name, #intro-eyebrow').count()) === 0);
  {
    // the headline of the first painted frame (inline boot script in index.html) equals the text the app writes afterwards, in both languages
    const { readFileSync } = await import('node:fs');
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8'), i18n = readFileSync(new URL('../src/i18n.ts', import.meta.url), 'utf8');
    const boot = html.slice(html.indexOf('id="intro-boot"'));
    const lines = [...i18n.matchAll(/introLine: '([^']+)'/g)].map((m) => m[1]);
    check('the boot text of the intro line equals i18n introLine (EN and TR)', lines.length >= 2 && lines.every((l) => boot.includes(l)), lines.join(' | ').slice(0, 120));
  }
  check('intro has headline and value line', (await page.locator('#intro-title').innerText()).length > 3 && (await page.locator('#intro-line').innerText()).length > 20);
  check('loader handed over', await page.locator('#loader').isHidden());
  check('the "Not to scale" bar is gone', (await page.locator('#scalebar').count()) === 0 && !/not to scale|ölçeksiz/i.test(await page.evaluate(() => document.body.textContent)));
  {
    // language switch on the intro screen: real click, the text fades (never jumps), and the layout box of the intro does not jump
    const g = await page.evaluate(() => { const b = document.querySelector('#intro .lang button[data-lang="tr"]'), r = b.getBoundingClientRect(); const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return { x: r.x + r.width / 2, y: r.y + r.height / 2, onTop: top === b, visible: r.width > 20 && r.height > 20 }; });
    check('the intro screen has an EN/TR switch that is visible and on top', g.onTop && g.visible, JSON.stringify(g));
    const before = await S(page, () => document.getElementById('intro-title').textContent);
    await page.evaluate(() => { window.__opac = []; const el = document.getElementById('intro-line'); const f = () => { window.__opac.push([+getComputedStyle(el).opacity, performance.now()]); if (window.__opac.length < 400 && document.body.classList.contains('lang-swap') || window.__opac.length < 6) requestAnimationFrame(f); }; requestAnimationFrame(f); });
    await page.mouse.click(g.x, g.y);
    await langDone(page);
    const op = await S(page, () => window.__opac);
    const after = await S(page, () => ({ title: document.getElementById('intro-title').textContent, lang: document.documentElement.lang, pressed: document.querySelector('#intro .lang button[aria-pressed="true"]').dataset.lang, other: document.querySelector('.lang:not(.intro-lang) button[aria-pressed="true"]').dataset.lang }));
    const mid = op.some((v) => v[0] < 0.2), steps = op.slice(1).map((v, i) => (Math.abs(v[0] - op[i][0]) * 16.7) / Math.max(16.7, v[1] - op[i][1]));
    check('intro EN/TR: the text swaps to Turkish and the controls switch follows', after.lang === 'tr' && after.title !== before && after.pressed === 'tr' && after.other === 'tr', JSON.stringify(after));
    check('intro EN/TR: slow soft crossfade (text goes out and in over many frames, no single-frame jump)', mid && op.length > 8 && Math.max(...steps) < 0.12, `min ${Math.min(...op.map((v) => v[0])).toFixed(2)}, frames ${op.length}, max step ${Math.max(...steps).toFixed(2)}`);
    await page.locator('#intro .lang button[data-lang="en"]').click();
    await langDone(page);
    check('intro EN/TR: back to English', (await S(page, () => document.documentElement.lang)) === 'en' && (await page.locator('#intro-title').textContent()) === before);
  }
  check('canvas is not blank', (await spread(await page.locator('canvas').screenshot())) > 8);
  await page.screenshot({ path: `${out}desktop-1-intro.png` });

  // free mode: Inspect opens the start state in the intro's language and glides to the authored default pose in one move
  await page.waitForTimeout(1500); // the turntable has turned the model away from the default pose
  await page.locator('#intro .lang button[data-lang="tr"]').click();
  await langDone(page);
  await page.evaluate(installRec);
  const glide = page.evaluate(() => window.__recDist(4000));
  await page.locator('#btn-inspect').click();
  const gd = await glide;
  await settle(page, 300);
  const st0 = await S(page, () => { const s = window.__showcase; const g = s.stage.homeView(); const c = s.stage.camera.position, t = s.stage.controls.target; const gt = new t.constructor().fromArray(g.target), gp = new t.constructor().fromArray(g.position); const want = gp.clone().sub(gt).normalize(), dir = c.clone().sub(t).normalize(); return { lang: s.lang, html: document.documentElement.lang, explode: s.explode, playing: s.playing, view: s.viewMode, airflow: s.airflow.on, tour: s.tour.state, panel: !document.getElementById('parts-panel').classList.contains('collapsed'), sheet: s.sheetOpen, offTarget: t.distanceTo(gt), offDir: dir.distanceTo(want) }; });
  check('Inspect keeps the language chosen on the intro (TR) and the hash carries it', st0.lang === 'tr' && st0.html === 'tr' && await page.waitForFunction(() => location.hash.includes('lang=tr'), null, { timeout: 2000 }).then(() => true, () => false), JSON.stringify(st0));
  check('Inspect opens the start state: explode 0, motion playing, Normal view, airflow off, tour off, parts panel open', st0.explode === 0 && st0.playing && st0.view === 'normal' && !st0.airflow && st0.tour === 'idle' && st0.panel, JSON.stringify(st0));
  check('Inspect glides to the authored default pose in one move (monotonic distance, ends on the pose)', monotonicDist(gd) && gd[0] - gd.at(-1) > 1 && st0.offTarget < 0.05 && st0.offDir < 0.01, `${gd[0].toFixed(2)} -> ${gd.at(-1).toFixed(2)}, ${gd.length} fr, off ${st0.offTarget.toFixed(3)} / ${st0.offDir.toFixed(3)}`);
  const accentChk = await S(page, () => { const c = document.createElement('i'); c.style.color = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim(); document.body.append(c); const rgb = getComputedStyle(c).color; c.remove(); const u = getComputedStyle(document.querySelector('.btn.tool[aria-pressed="true"]') || document.body, '::after').backgroundColor; const f = document.createElement('i'); f.style.color = getComputedStyle(document.documentElement).getPropertyValue('--accent-fill').trim(); document.body.append(f); const fill = getComputedStyle(f).color; f.remove(); return { rgb, u, fill }; });
  const pj = await (await fetch(`${server.url}products/turbofan/product.json`)).text().catch(() => '');
  check('accent line tone is dark green #2a8c5a (rgb 42,140,90), fill tone #145234, not blue or orange; an active tool underline uses the line tone', accentChk.rgb === 'rgb(42, 140, 90)' && accentChk.u === 'rgb(42, 140, 90)' && accentChk.fill === 'rgb(20, 82, 52)', JSON.stringify(accentChk));
  check('About EN performance row says "simulated phone", not "phone proxy"', /simulated phone/.test(pj) && !/phone proxy/i.test(pj));
  await page.screenshot({ path: `${out}desktop-2a-default-tr.png` });
  await page.locator('.lang:not(.intro-lang) button[data-lang="en"]').click();
  await langDone(page);
  await page.screenshot({ path: `${out}desktop-2b-default-en.png` });
  // the rest of the desktop walk starts from the plain view with the motion stopped
  await page.evaluate(() => { const s = window.__showcase; s.rig.setViewMode('normal', true); });
  {
    // the desktop dock: slider + Explode all | Normal X-ray Cutaway | Airflow, Dimensions, Tour | More; rare tools behind More, every button with a word, EN/TR in the header
    const d = await page.evaluate(() => {
      const vis = (e) => { const r = e.getBoundingClientRect(), c = getComputedStyle(e); return r.width > 0 && r.height > 0 && c.visibility !== 'hidden' && c.display !== 'none'; };
      const bar = [...document.querySelectorAll('#controls .btn.tool')].filter(vis);
      return { dock: document.documentElement.dataset.dock, bar: bar.map((b) => b.id), noWord: bar.filter((b) => !(b.querySelector('.lbl')?.textContent || '').trim() || getComputedStyle(b.querySelector('.lbl')).display === 'none').map((b) => b.id), langInHeader: !!document.querySelector('#top .top-actions > .lang'), langInDock: !!document.querySelector('#controls .lang'), over: document.documentElement.scrollWidth > innerWidth };
    });
    check('desktop dock: Airflow, Dimensions, Tour and More are on the bar, each with its word; rare tools sit behind More; EN/TR is in the header', d.dock === 'desk' && ['btn-airflow', 'btn-dims', 'btn-tour', 'btn-more'].every((i) => d.bar.includes(i)) && !d.bar.includes('btn-motion') && d.noWord.length === 0 && d.langInHeader && !d.langInDock && !d.over, JSON.stringify(d));
  }
  await page.locator('#btn-more').click();
  await page.locator('#btn-motion').click();
  await page.waitForTimeout(300);
  check('Inspect: free mode, controls visible, tour not started', (await S(page, () => window.__showcase.tour.state)) === 'idle' && true);
  check('free mode, controls visible', (await S(page, () => window.__showcase.mode)) === 'free' && await page.locator('#controls').isVisible());
  const rest = await S(page, () => window.__showcase.modelRect());
  check('assembled model fits the free area', rest.l > 0 && rest.r < 1440 && rest.t > 0 && rest.b < 900, JSON.stringify(rest));
  const ids = await page.locator('button.hs-dot').evaluateAll((els) => els.map((e) => e.dataset.id));
  check('six hotspots on the air path, all buttons', (await S(page, () => window.__showcase.hotspotCount)) === 6 && ids.join() === 'fan,bypass,compressor,combustor,turbine,exhaust', ids.join());
  check('every part and animation node of the turbofan exists', await S(page, () => {
    const { rig } = window.__showcase;
    return rig.parts.size === 19 && ['fan', 'spinner', 'shafts', 'turbine_lp', 'compressor_ip', 'compressor_hp', 'turbine_hp', 'turbine_ip', 'ogv', 'compressor_case', 'core_case_front', 'combustor_case', 'turbine_case'].every((id) => rig.parts.has(id)) && !rig.parts.has('bypass_duct') && !rig.parts.has('fan_case') && rig.hasAnimations && rig.hasGhost && rig.hasExplode;
  }));
  const prod = await page.evaluate(() => fetch(new URL('products/turbofan/product.json', location.href)).then((r) => r.json()));
  const speed = (node) => prod.animations.find((a) => a.node === node)?.speed;
  check('three shafts: low pressure turns at 8, intermediate at 11, high pressure at 14 the other way, nothing else spins', ['spinner', 'fan', 'shafts', 'turbine_lp'].every((n) => speed(n) === 8) && ['compressor_ip', 'turbine_ip'].every((n) => speed(n) === 11) && ['compressor_hp', 'turbine_hp'].every((n) => speed(n) === -14) && prod.animations.length === 8, prod.animations.map((a) => `${a.node}:${a.speed}`).join(' '));
  check('the spool colours follow the three shafts, no thrust reverser claim', ['fan:lp', 'turbine_lp:lp', 'compressor_ip:ip', 'turbine_ip:ip', 'compressor_hp:hp', 'turbine_hp:hp'].every((q) => prod.parts.find((p) => p.id === q.split(':')[0])?.spool === q.split(':')[1]) && !/thrust reverser/i.test(JSON.stringify(prod.hotspots) + JSON.stringify(prod.parts)));
  check('six categories in airflow order, every part has one', prod.categories.length === 6 && prod.parts.every((p) => p.category >= 1 && p.category <= 6));
  check('model parts are in the right groups', await S(page, () => {
    const g = (id, mesh) => !!window.__showcase.rig.parts.get(id)?.obj.getObjectByName(mesh);
    return g('compressor_hp', 'hp_shaft') && g('compressor_case', 'casing_rings') && !window.__showcase.rig.parts.has('mounts') && !window.__showcase.rig.parts.has('pylon') && g('turbine_case', 'turbine_casing') && g('combustor_case', 'combustor_outer_casing') && g('core_case_front', 'compressor_casing_tube') && g('turbine_lp', 'lp_turbine_drum') && g('turbine_ip', 'ip_turbine_disc') && g('combustor', 'fuel_nozzles')
      // the lip and the liners stay with the inlet cowl, the static bearing does not spin with the shaft, the outlet vanes and their rings are one part
      && g('nacelle_inlet', 'inlet_lip') && g('nacelle_inlet', 'fan_case_liner') && g('bearings', 'front_bearing') && !g('shafts', 'front_bearing') && g('ogv', 'fan_case_ring') && g('ogv', 'outlet_guide_vanes');
  }));
  await page.locator('.hs-dot[data-id="fan"]').click();
  await page.waitForFunction(() => document.getElementById('hs-panel').classList.contains('open'), null, { timeout: 5000 });
  await page.waitForTimeout(700);
  check('hotspot opens with a title and text', (await S(page, () => window.__showcase.openHotspot)) === 'fan' && (await page.locator('#hs-panel h3').innerText()).length > 0 && (await page.locator('#hs-panel p').innerText()).length > 10);
  const geo = await S(page, () => {
    const r = document.getElementById('hs-panel').getBoundingClientRect();
    const dots = [...document.querySelectorAll('.hs-dot')].filter((d) => d.dataset.id !== 'fan' && getComputedStyle(d).visibility === 'visible')
      .map((d) => d.getBoundingClientRect()).filter((b) => b.right > r.left && b.left < r.right && b.bottom > r.top && b.top < r.bottom);
    return { l: r.left, t: r.top, r: r.right, b: r.bottom, under: dots.length, leader: document.querySelector('.leader').getAttribute('d').length > 5 };
  });
  check('callout stays inside the viewport', geo.l >= 0 && geo.t >= 0 && geo.r <= 1440 && geo.b <= 900, JSON.stringify(geo));
  check('no dot shows through the open callout', geo.under === 0, `${geo.under} dots`);
  check('leader line is drawn', geo.leader);
  check('hash holds hotspot', await page.waitForFunction(() => location.hash.includes('hotspot=fan'), null, { timeout: 2000 }).then(() => true, () => false));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(100);
  check('Esc closes hotspot', (await S(page, () => window.__showcase.openHotspot)) === null);

  // header credit line, no specs panel, no footer credit
  const cr = await S(page, () => { const c = document.getElementById('credit'); const as = [...c.querySelectorAll('a')]; return { text: c.textContent, links: as.map((a) => a.href), inFooter: !!document.querySelector('#controls #credit, #controls .credit'), top: !!c.closest('#top'), corner: c.getBoundingClientRect().right > window.innerWidth * 0.6 && c.getBoundingClientRect().top > window.innerHeight * 0.9 }; });
  const crOne = await S(page, () => { const c = document.getElementById('credit'); return c.getClientRects().length === 1 && c.scrollWidth <= c.clientWidth + 1 && c.getBoundingClientRect().height < 20; });
  check('credit: Based on "Roll Royce Trent XWB Engine" by hakai315 (modified) · CC BY 4.0 as one small corner line outside the title block, title and licence linked', !cr.top && cr.corner && crOne && cr.text === 'Based on "Roll Royce Trent XWB Engine" by hakai315 (modified) · CC BY 4.0' /* the engine is our own rebuild: the line says so, like About */ && cr.links.length === 2 && cr.links[0].startsWith('https://sketchfab.com/3d-models/roll-royce-trent-xwb-engine') && cr.links[1] === 'https://creativecommons.org/licenses/by/4.0/', JSON.stringify(cr));
  check('the credit footer under the controls bar is gone', !cr.inFooter);
  check('no specifications panel, tab or strings', (await page.locator('#specs-panel, #spec-list, #tab-specs').count()) === 0 && !/specifications|spec-list|specsTab/i.test(await page.evaluate(() => document.body.innerHTML)));
  check('Help & about is one header button (About is the menu\'s first item, no header About), not in the controls bar', await page.locator('#top #btn-help').count() === 1 && await page.locator('#top #btn-about').count() === 0 && await page.locator('#help #btn-about').count() === 1 && (await page.locator('#controls #btn-help').count()) === 0);
  check('header: a hairline separates EN/TR from Share', await S(page, () => { const l = getComputedStyle(document.querySelector('.lang:not(.intro-lang)')); return l.borderRightWidth === '1px' && l.borderRightStyle === 'solid'; }));
  check('controls: one three-way view control (Normal, X-ray, Cutaway), no separate x-ray or casing buttons', await page.locator('#view-seg [data-view]').count() === 3 && (await page.locator('#btn-ghost, #btn-casing').count()) === 0);
  check('one Tour button; play/pause is plain', /^Guided tour$/.test((await page.locator('#btn-tour .l-long').textContent()).trim()) && /^Spin: (on|off)$/.test((await page.locator('#btn-motion').textContent()).trim()));
  const fonts = await S(page, () => Promise.all([document.fonts.load('600 20px "Barlow Condensed"', 'ğşıİçö'), document.fonts.load('500 12px "JetBrains Mono"', 'ğşıİçö')]).then(() => ({ d: document.fonts.check('600 20px "Barlow Condensed"', 'ABC'), m: document.fonts.check('500 12px "JetBrains Mono"', 'ABC'), tr: document.fonts.check('600 20px "Barlow Condensed"', 'ğşıİçö') && document.fonts.check('500 12px "JetBrains Mono"', 'ğşıİçö') })));
  check('bundled display and mono faces load (Turkish glyphs included)', fonts.d && fonts.m && fonts.tr, JSON.stringify(fonts));

  // explode: camera must refit, no part may fill the screen
  await page.locator('#explode').fill('60');
  await page.waitForTimeout(1000);
  const fill60 = await S(page, () => window.__showcase.maxPartFill());
  const r60 = await S(page, () => window.__showcase.modelRect());
  const s60 = await S(page, () => window.__showcase.silhouetteRect()); // the drawn outline: the box of turned cowl doors is far too large
  check('explode slider moves parts', Math.abs((await S(page, () => window.__showcase.explode)) - 0.6) < 0.01);
  check('at 60 % no part fills the screen', fill60 < 1, `fill ${fill60.toFixed(2)}`);
  check('at 60 % the whole model is still in view', s60.l >= 0 && s60.r <= 1440 && s60.t >= 0 && s60.b <= 900, JSON.stringify(s60));
  await page.locator('#explode').fill('100');
  await page.waitForTimeout(1000);
  const fill100 = await S(page, () => window.__showcase.maxPartFill());
  check('at 100 % no part fills the screen', fill100 < 1, `fill ${fill100.toFixed(2)}`);

  // x-ray + exploded screenshot
  await page.locator('#explode').fill('60');
  await cycleView(page);
  // a fade counts at most 80 ms per frame, so a slow headless frame rate stretches it: wait for the end state, not a fixed time
  await page.waitForFunction(() => window.__showcase.ghost < 0.5, null, { timeout: 12000 }).catch(() => {});
  check('view button: Full -> X-ray makes the nacelle and casings see-through', (await S(page, () => window.__showcase.ghost)) < 0.5 && (await page.locator('#view-seg').getAttribute('data-view')) === 'xray' && (await page.locator('#view-seg [data-view="xray"]').getAttribute('aria-pressed')) === 'true');
  await page.screenshot({ path: `${out}desktop-3-exploded-xray.png` });

  // keyboard shortcuts
  await page.locator('canvas').click({ position: { x: 720, y: 150 } });
  await page.keyboard.press('v');
  await page.waitForTimeout(700);
  check('V cycles X-ray -> Casing off', (await S(page, () => window.__showcase.viewMode)) === 'casingoff');
  await page.keyboard.press('v');
  await page.waitForFunction(() => window.__showcase.ghost > 0.9, null, { timeout: 4000 }).catch(() => {});
  check('V cycles Casing off -> Full', (await S(page, () => window.__showcase.ghost)) > 0.9 && (await S(page, () => window.__showcase.viewMode)) === 'normal');
  await page.locator('#explode').fill('50');
  await page.keyboard.press('Space');
  await page.keyboard.press('r');
  await settle(page, 1400);
  const rs = await S(page, () => { const w = window.__showcase; return { mode: w.viewMode, explode: w.explode, playing: w.playing, open: w.openHotspot }; });
  check('R (Reset) returns to the Inspect start state: Normal view, explode 0, animation playing, nothing open', rs.mode === 'normal' && rs.explode === 0 && rs.playing === true && !rs.open, JSON.stringify(rs));
  await S(page, () => { const w = window.__showcase; w.rig.setViewMode('normal', true); w.rig.playing = false; });
  await page.locator('#explode').fill('0');
  await page.keyboard.press('e');
  await settle(page, 100);
  const e1 = await S(page, () => window.__showcase.explode);
  await page.keyboard.press('e');
  await settle(page, 100);
  const e0 = await S(page, () => window.__showcase.explode);
  check('E explodes and assembles', e1 > 0.99 && e0 < 0.01, `${e1.toFixed(2)} -> ${e0.toFixed(2)}`);
  {
    // the explode button sits next to the slider and plays the full open, then the full close
    const geo = await S(page, () => { const b = document.getElementById('btn-explode').getBoundingClientRect(), s = document.getElementById('explode').getBoundingClientRect(); return { sameRow: Math.abs(b.top + b.height / 2 - (s.top + s.height / 2)) < 30, right: b.left >= s.right - 1, label: document.querySelector('#btn-explode .lbl').textContent }; });
    // per frame: explode amount, camera distance, model height on screen; through the full open and the full close
    const exRec = () => page.evaluate(() => new Promise((res) => { const s = window.__showcase; const d = []; const t0 = performance.now(); let ct = 0; document.getElementById('btn-explode').addEventListener('click', () => { ct = performance.now() - t0; }, { once: true }); const f = (n) => { const r = s.modelRect(); d.push({ t: n - t0, e: s.explode, d: s.stage.camera.position.distanceTo(s.stage.controls.target), h: r.b - r.t }); if (n - t0 < 2600) requestAnimationFrame(f); else res({ d, ct }); }; requestAnimationFrame(f); }));
    const exJudge = ({ d, ct }) => {
      const first = d.findIndex((x) => Math.abs(x.e - d[0].e) > 1e-4), last = d.findLastIndex((x, i) => i && Math.abs(x.e - d[i - 1].e) > 1e-6);
      let flips = 0, sg = 0; for (let i = 1; i < d.length; i++) { const x = d[i].d - d[i - 1].d; if (Math.abs(x) < 1e-4) continue; const g = Math.sign(x); if (sg && g !== sg) flips++; sg = g; }
      const after = d.slice(last + 1).every((x) => Math.abs(x.d - d[last].d) < 1e-4);
      // the start is counted in FRAMES from the first frame the press can show on (a slow frame on a busy machine is one frame, not 44 ms)
      const press = d.findIndex((x) => x.t >= ct);
      return { startFrames: first < 0 || press < 0 ? 9999 : first - press, startMs: first < 0 ? 9999 : Math.round(d[first].t - ct), flips, after, h0: d[0].h, h1: d.at(-1).h };
    };
    // a real mouse press at the button (Playwright's locator click holds frames for its actionability checks)
    const exBox = await page.locator('#btn-explode').boundingBox();
    const press = () => page.mouse.click(exBox.x + exBox.width / 2, exBox.y + exBox.height / 2);
    await page.mouse.move(exBox.x + exBox.width / 2, exBox.y + exBox.height / 2);
    const r1 = exRec();
    await press();
    await page.waitForFunction(() => window.__showcase.explode > 0.05, null, { timeout: 3000 }).catch(() => {});
    const mid = await S(page, () => ({ e: window.__showcase.explode, pressed: document.getElementById('btn-explode').getAttribute('aria-pressed'), label: document.querySelector('#btn-explode .lbl').textContent }));
    await settle(page, 200);
    const full = await S(page, () => window.__showcase.explode);
    const sl = await S(page, () => Number(document.getElementById('explode').value));
    const xo = exJudge(await r1);
    const r2 = exRec();
    await press();
    const xc = exJudge(await r2);
    await settle(page, 200);
    const zero = await S(page, () => window.__showcase.explode);
    check('explode all / assemble start moving within 2 frames of the press, the camera follows in one direction and stops with the parts', xo.startFrames <= 2 && xc.startFrames <= 2 && xo.flips === 0 && xc.flips === 0 && xo.after && xc.after, JSON.stringify({ xo, xc }));
    check('after assembling the model is as large on screen as before the explode (within 2 %)', Math.abs(xc.h1 - xo.h0) / xo.h0 < 0.02, `${xo.h0.toFixed(0)} -> ${xo.h1.toFixed(0)} -> ${xc.h1.toFixed(0)} px`);
    check('explode button: beside the slider, plays 0 -> 100 % (label turns to Assemble) and back to 0', geo.sameRow && geo.right && mid.e > 0.02 && mid.e < 0.99 && mid.pressed === 'true' && /assemble/i.test(mid.label) && full > 0.99 && sl === 100 && zero < 0.01, JSON.stringify({ geo, mid, full, sl, zero }));
  }
  await page.locator('canvas').click({ position: { x: 720, y: 150 } });
  await page.keyboard.press('Space');
  check('Space plays the part animation', await S(page, () => window.__showcase.playing));
  await page.waitForTimeout(400);
  const spin = await S(page, () => {
    const { rig } = window.__showcase;
    return ['fan', 'compressor_hp', 'turbine_lp'].map((id) => { const o = rig.parts.get(id).obj; return { id, rx: o.rotation.x, off: Math.abs(o.rotation.y) + Math.abs(o.rotation.z) + o.position.length() }; });
  });
  check('fan and spools spin about the engine axis without wobble', spin.every((s) => Math.abs(s.rx) > 0.05 && s.off < 1e-3), JSON.stringify(spin));
  // hotspot dots and leaders must not turn with the spinning parts (fan, IP compressor, LP turbine)
  await settle(page, 1300);
  const spinning = ['fan', 'compressor', 'turbine'];
  const samples = [], rxs = [];
  for (let i = 0; i < 9; i++) {
    samples.push(await S(page, () => window.__showcase.dotPositions()));
    rxs.push(await S(page, () => window.__showcase.rig.parts.get('fan').obj.rotation.x));
    await page.waitForTimeout(70);
  }
  const drift = Math.max(...spinning.flatMap((id) => [0, 1].map((k) => {
    const v = samples.map((f) => (k ? f[id].y : f[id].x));
    return Math.max(...v) - Math.min(...v);
  })));
  check('while the fan and spools spin, hotspot dots stay put (< 1 px)', drift < 1 && new Set(rxs.map((x) => x.toFixed(3))).size > 3, `drift ${drift.toFixed(2)} px, fan angles ${rxs.length}`);
  const w0 = await S(page, () => window.__showcase.anchorWorld('turbine'));
  await page.locator('#explode').fill('100');
  await page.waitForTimeout(1000);
  const w1 = await S(page, () => window.__showcase.anchorWorld('turbine'));
  check('the turbine dot still follows its part in the exploded view', w1[0] - w0[0] > 3, `dx ${(w1[0] - w0[0]).toFixed(2)}`);
  await page.locator('#explode').fill('0');
  await page.keyboard.press('Space');

  // casing off: outer casing groups are removed (faded), the rest stays; exclusive with x-ray
  await page.locator('#explode').fill('60');
  await page.waitForTimeout(500);
  await cycleView(page); // Full -> X-ray
  await page.waitForTimeout(800);
  await cycleView(page); // X-ray -> Casing off
  const fade = [];
  for (let i = 0; i < 120; i++) { fade.push(await S(page, () => window.__showcase.ghost)); if (fade.at(-1) < 0.05) break; await page.waitForTimeout(25); }
  check('casing off fades out instead of snapping', fade.some((a) => a > 0.05 && a < 0.95) && fade.at(-1) < 0.05 && fade[0] > 0.1, fade.map((a) => a.toFixed(2)).join(' '));
  await page.waitForTimeout(900);
  const cs = await S(page, () => window.__showcase.casingState());
  check('casing off hides every outer casing group and the pipework that sits on it, and keeps all other parts', cs.casing > 0 && cs.casingHidden === cs.casing && cs.otherHidden === (await S(page, () => window.__showcase.rig.parts.get('accessories').meshes.length)) && (await S(page, () => window.__showcase.viewMode)) === 'casingoff', JSON.stringify(cs));
  check('the combustor casing stays visible with the casing off', await S(page, () => window.__showcase.rig.parts.get('combustor_case').meshes.every((m) => m.visible)));
  check('casing off hides exactly the inlet cowl, the aft nacelle and the pipework', await S(page, () => [...window.__showcase.rig.parts.values()].filter((p) => p.meshes.every((m) => !m.visible)).map((p) => p.def.id).sort().join() === 'accessories,nacelle_aft,nacelle_inlet'));
  const chamber = await S(page, () => { const r = window.__showcase.rig; const m = r.parts.get('combustor_case').meshes[0].material; return { o: m.opacity, r: m.color.r, b: m.color.b, ring: r.parts.get('combustor').meshes[0].material.opacity, core: r.parts.get('turbine_case').meshes[0].material.opacity }; });
  check('combustor reads as a chamber: warm shell at about 0.42, fuel rings solid, core casings 0.2', Math.abs(chamber.o - 0.42) < 0.03 && chamber.r > chamber.b && chamber.ring === 1 && Math.abs(chamber.core - 0.2) < 0.03, JSON.stringify(chamber));
  check('view control reads Casing off', (await page.locator('#view-seg').getAttribute('data-view')) === 'casingoff' && (await page.locator('#view-seg [data-view="casingoff"]').textContent()).trim() === 'Casing off');
  await page.screenshot({ path: `${out}desktop-4-casing-off.png` });
  await cycleView(page);
  await page.waitForTimeout(700);
  const xs = await S(page, () => ({ ...window.__showcase.casingState(), mode: window.__showcase.viewMode }));
  check('the cycle ends at Normal again: all casings back, label Normal', xs.mode === 'normal' && xs.casingHidden === 0 && (await page.locator('#view-seg [data-view="normal"]').getAttribute('aria-pressed')) === 'true', JSON.stringify(xs));
  await page.locator('#explode').fill('0');
  await page.waitForTimeout(600);

  // parts list: six numbered categories, the other parts are expandable sub-items
  const nums = await page.locator('#part-list .cat .cat-main .n').allInnerTexts();
  check('parts list has six numbered categories 01..06', nums.join() === '01,02,03,04,05,06', nums.join());
  check('sub-items are collapsed until their category opens', (await page.locator('#part-list .cat').nth(2).locator('.sub-btn:visible').count()) === 0);
  const disc = await S(page, () => [...document.querySelectorAll('#part-list .cat')].map((li) => { const t = li.querySelector('.cat-toggle'); return t ? { exp: t.getAttribute('aria-expanded'), ctl: !!document.getElementById(t.getAttribute('aria-controls')), box: !!t.querySelector('.box svg'), digits: /\d/.test(t.textContent) } : null; }));
  check('every category with sub-items has a boxed disclosure (aria-expanded, no count); a leaf category (Exhaust) has none', disc.length === 6 && disc[5] === null && disc.slice(0, 5).every((x) => x && ['true', 'false'].includes(x.exp) && x.ctl && x.box && !x.digits), JSON.stringify(disc));
 await page.screenshot({ path: `${out}desktop-4a-parts-closed.png`, clip: { x: 0, y: 90, width: 420, height: 380 } });
  await page.locator('#part-list .cat').nth(2).locator('.cat-toggle').focus();
  await page.keyboard.press('Enter');
  await page.waitForTimeout(600);
  check('the disclosure opens from the keyboard and reports it (aria-expanded true)', (await page.locator('#part-list .cat').nth(2).locator('.cat-toggle').getAttribute('aria-expanded')) === 'true');
  await page.screenshot({ path: `${out}desktop-4b-parts-open.png`, clip: { x: 0, y: 90, width: 420, height: 560 } });
  const subs = await page.locator('#part-list .cat').nth(2).locator('.sub-btn').allInnerTexts();
  check('expanding the compressor category lists its sub-items', subs.length === 4 && subs.includes('High-pressure compressor'), subs.join(' | '));
  await page.locator('#part-list .cat').nth(2).locator('.sub-btn').nth(1).hover();
  await page.waitForTimeout(150);
  check('hovering a sub-item highlights that sub-part', (await S(page, () => window.__showcase.look('compressor_hp').lift)) > 0.5 && (await S(page, () => window.__showcase.look('turbine_lp').lift)) === 0);
  await page.mouse.move(720, 120);
  check('leaving the sub-item removes the highlight', await page.waitForFunction(() => window.__showcase.look('compressor_hp').lift === 0, null, { timeout: 2000 }).then(() => true, () => false));
  await page.locator('#part-list .cat').nth(2).locator('.sub-btn').nth(1).click();
  await settle(page, 300);
  check('clicking a sub-item focuses it (pressed, framed, its group card stays open, other pins step aside)', (await page.locator('#part-list .cat').nth(2).locator('.sub-btn').nth(1).getAttribute('aria-pressed')) === 'true' && (await S(page, () => window.__showcase.openHotspot)) === 'compressor' && (await S(page, () => window.__showcase.framing)) === 'compressor_hp');
  await page.locator('#part-list .cat').nth(0).locator('.cat-toggle').click();
  await page.locator('#part-list .cat').nth(4).locator('.cat-toggle').click();
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${out}desktop-5-parts-expanded.png` });
  await page.locator('#part-list .cat').nth(2).locator('.cat-main').click();
  await settle(page, 300);
  check('clicking a category opens its information point', (await S(page, () => window.__showcase.openHotspot)) === 'compressor');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);

  // ---- hover on the model, pan, one-move focus, callout placement ----
  await page.keyboard.press('Escape');
  await page.keyboard.press('r');
  await page.locator('#explode').fill('0');
  await settle(page, 1200);
  // the blades keep turning while the point is looked for and hovered: a gap in the fan can hold another part by the time the pointer arrives (Firefox's frames land later than Chromium's), so the motion stands still for this check
  await S(page, () => { window.__showcase.rig.timeScale = 0; });
  await page.waitForTimeout(200);
  const pick = await S(page, () => {
    const m = window.__showcase.modelRect();
    for (let y = m.t + 20; y < m.b - 10; y += 6) for (let x = m.l + 20; x < m.r - 10; x += 6) {
      const id = window.__showcase.partAt(x, y);
      // (a fine grid: little more than the exhaust cone shows past the closed nacelle)
      // a point with margin: the same part 8 px around it, so a pixel of camera drift cannot lose it
      if (id && !['nacelle_inlet', 'nacelle_aft', 'pylon'].includes(id) && document.elementFromPoint(x, y)?.tagName === 'CANVAS' && [[8, 0], [-8, 0], [0, 8], [0, -8]].every(([dx, dy]) => window.__showcase.partAt(x + dx, y + dy) === id)) return { x, y, id };
    }
    return null;
  });
  await page.mouse.move(pick.x - 30, pick.y - 30);
  await page.mouse.move(pick.x, pick.y, { steps: 4 });
  await page.waitForTimeout(450);
  const hv = await page.evaluate((pick) => ({ part: window.__showcase.hoverPart, rows: window.__showcase.hoverRows, em: window.__showcase.hoverPart ? window.__showcase.look(window.__showcase.hoverPart).lift : 0, label: document.getElementById('hover-label').textContent, on: document.getElementById('hover-label').classList.contains('on'), lit: document.querySelectorAll('#part-list button.hover').length, tw: window.__showcase.stage.tweening, mode: window.__showcase.mode, now: window.__showcase.partAt(pick.x, pick.y), el: document.elementFromPoint(pick.x, pick.y)?.tagName }), pick);
  check('hovering the model highlights that part, lights its parts-list row and shows its name', hv.part === pick.id && hv.rows.length > 0 && hv.em > 0 && hv.lit > 0 && hv.on && hv.label.length > 2, JSON.stringify({ ...hv, pick: pick.id }));
  const hl = await page.evaluate(({ id, other }) => ({ lit: window.__showcase.look(id), other: window.__showcase.look(other), em: window.__showcase.partEmissive(id), emOther: window.__showcase.partEmissive(other) }), { id: pick.id, other: pick.id === 'fan' ? 'spinner' : 'fan' });
  check('highlight is calm: no colour fill, a lift and a thin translucent outline on the hovered part, the others dimmed a bit (hover is the soft 55 % form)', hl.lit.emissive === 0 && hl.lit.lift >= 0.5 && hl.lit.outline && hl.lit.outlinePx <= 2 && hl.lit.outlineAlpha < 1 && hl.lit.dim > 0.95 && hl.other.dim <= 0.8 && hl.other.dim >= 0.6 && hl.other.lift === 0, JSON.stringify(hl));
  await S(page, () => { window.__showcase.rig.timeScale = 1; });
  check('draw order: outlines before the see-through parts, inner casings before the outer shells, airflow last', await S(page, () => { const s = window.__showcase, L = (id) => s.look(id); return L('fan').outlineOrder === -1 || L('fan').outlineOrder < L('combustor_case').order; }) && await S(page, () => { const s = window.__showcase; return s.look('combustor_case').order < s.look('nacelle_inlet').order && s.look('nacelle_inlet').order < 20; }));
  await page.screenshot({ path: `${out}desktop-7-hover.png` });
  // a click on the highlighted part focuses its category, like clicking the category row (after the double-click window)
  await page.mouse.click(pick.x, pick.y);
  await page.waitForTimeout(700);
  const catWant = await page.evaluate((id) => window.__showcase.categoryOf(id), pick.id);
  check('clicking a highlighted part on the model opens its category (same as its list row)', !!catWant && (await S(page, () => window.__showcase.openHotspot)) === catWant && (await page.locator('#part-list .cat-main[aria-pressed="true"]').count()) === 1, `want ${catWant}, got ${await S(page, () => window.__showcase.openHotspot)}`);
  await page.keyboard.press('Escape');
  await settle(page, 600);
  await page.mouse.move(pick.x - 40, pick.y - 40);
  await page.mouse.move(20, 450, { steps: 3 });
  await page.waitForTimeout(250);
  const hv2 = await S(page, () => ({ part: window.__showcase.hoverPart, lit: document.querySelectorAll('#part-list button.hover').length, on: document.getElementById('hover-label').classList.contains('on') }));
  check('hovering empty space clears the highlight, the row and the label', hv2.part === null && hv2.lit === 0 && !hv2.on, JSON.stringify(hv2));
  // picking cost: a sweep of pointer moves over the model must not stall frames, and one pick is cheap
  const idle = (await page.evaluate(() => new Promise((res) => { const g = []; let last = performance.now(); const t0 = last; const f = (n) => { g.push(n - last); last = n; if (n - t0 < 800) requestAnimationFrame(f); else res(g); }; requestAnimationFrame(f); }))).slice(2);
  const frames = page.evaluate(() => new Promise((res) => { const g = []; let last = performance.now(); const t0 = last; const f = (n) => { g.push(n - last); last = n; if (n - t0 < 1400) requestAnimationFrame(f); else res(g); }; requestAnimationFrame(f); }));
  const m0 = await S(page, () => window.__showcase.modelRect());
  for (let i = 0; i < 40; i++) await page.mouse.move(m0.l + 40 + ((m0.r - m0.l - 80) * i) / 40, m0.t + 60 + ((m0.b - m0.t - 120) * ((i * 7) % 10)) / 10);
  const gaps = (await frames).slice(2);
  const pickMs = await S(page, () => { const m = window.__showcase.modelRect(); let worst = 0; for (let i = 0; i < 15; i++) worst = Math.max(worst, window.__showcase.hoverNow(m.l + 40 + i * 30, (m.t + m.b) / 2)); return worst; });
  check('hover picking never stalls a frame (no worse than 1.5x the idle worst frame, 50 ms floor) and one pick is under 25 ms', Math.max(...gaps) <= Math.max(50, Math.max(...idle) * 1.5 + 30) && pickMs < 25, `worst frame ${Math.max(...gaps).toFixed(0)} ms (idle ${Math.max(...idle).toFixed(0)} ms), worst pick ${pickMs.toFixed(1)} ms`);
  await page.mouse.move(20, 450);
  // casing off: the removed casings are not pickable
  await page.evaluate(() => window.__showcase.rig.setViewMode('casingoff'));
  await page.waitForFunction(() => { const c = window.__showcase.casingState(); return c.casing > 0 && c.casingHidden === c.casing; }, null, { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(300);
  const hidden = await S(page, () => { const m = window.__showcase.modelRect(); const seen = new Set(); for (let y = m.t; y < m.b; y += 12) for (let x = m.l; x < m.r; x += 12) { const id = window.__showcase.partAt(x, y); if (id) seen.add(id); } return [...seen]; });
  check('with the casing off the removed casings are not picked, the core is', !hidden.some((id) => ['nacelle_inlet', 'nacelle_aft', 'pylon'].includes(id)) && hidden.length >= 3, hidden.join());
  await cycleView(page);
  await page.waitForTimeout(500);
  await cycleView(page);
  await page.waitForTimeout(500); // back to Full

  // pan: right drag moves the target, but never out of the model's bounds; reset returns
  const tgt = () => S(page, () => window.__showcase.stage.controls.target.toArray());
  const t0p = await tgt();
  await page.mouse.move(500, 480);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(900, 380, { steps: 8 });
  await page.mouse.move(1430, 120, { steps: 12 });
  await page.mouse.up({ button: 'right' });
  // let the pan settle (damping): wait until the target has stopped moving, so a frame under load cannot read it mid-overshoot
  let t1p = await tgt();
  for (let i = 0, still = 0; i < 40 && still < 4; i++) {
    await page.waitForTimeout(150);
    const n = await tgt();
    still = Math.hypot(...n.map((v, k) => v - t1p[k])) < 0.002 ? still + 1 : 0;
    t1p = n;
  }
  // margin: 5 % of the model radius + 0.05 as before, plus 2 % of the radius for a last damped frame; a broken clamp travels many radii
  const inside = await S(page, () => { const { rig, stage } = window.__showcase; const b = rig.bounds(); const r = Math.hypot(b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z) / 2; const t = stage.controls.target, m = 0.07 * r + 0.05; return t.x >= b.min.x - m && t.x <= b.max.x + m && t.y >= b.min.y - m && t.y <= b.max.y + m && t.z >= b.min.z - m && t.z <= b.max.z + m; });
  check('right-drag pans the target, clamped to the model bounds', Math.hypot(...t1p.map((v, i) => v - t0p[i])) > 0.3 && inside, `${t0p.map((v) => v.toFixed(1))} -> ${t1p.map((v) => v.toFixed(1))}`);
  await page.mouse.move(700, 480);
  await page.mouse.down();
  await page.mouse.move(900, 480, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.down('Shift');
  // opposite way to the right-drag above, which left the target on the bounds edge (a clamped move would read as no pan)
  await page.mouse.move(900, 300);
  await page.mouse.down();
  await page.mouse.move(500, 500, { steps: 8 });
  await page.mouse.up();
  await page.keyboard.up('Shift');
  await page.waitForTimeout(600);
  const t2p = await tgt();
  check('shift + left drag pans too', Math.hypot(...t2p.map((v, i) => v - t1p[i])) > 0.05, `${t2p.map((v) => v.toFixed(1))}`);
  await page.keyboard.press('r');
  await settle(page, 1200);
  // reset goes to the HOME view (the model's centre), not to wherever the target was before the pan (an earlier focus left it on a part)
  const home = await S(page, () => window.__showcase.stage.homeView().target);
  const t3p = await tgt();
  check('Reset view returns the target to the home view', Math.hypot(...t3p.map((v, i) => v - home[i])) < 0.05, `${t3p.map((v) => v.toFixed(2))} vs home ${home.map((v) => v.toFixed(2))}`);

  // focus is ONE move: camera distance never zooms in then out, and it ends where it should
  await page.evaluate(installRec);
  const monotonic = monotonicDist;
  const focusRuns = async (pg, label, actions) => {
    const bad = [];
    for (const [name, act] of actions) {
      await pg.evaluate(() => { window.__showcase.hotspots.close(); }); await pg.keyboard.press('r'); await settle(pg, 1400);
      const rec = pg.evaluate(() => window.__recDist(2600));
      await act();
      const d = await rec;
      await settle(pg, 400);
      const end = await pg.evaluate(() => window.__showcase.stage.camera.position.distanceTo(window.__showcase.stage.controls.target));
      const last = d.at(-1);
      if (!monotonic(d) || Math.abs(end - last) > 0.03 * end) bad.push(`${name}: flips ${monotonic(d) ? 0 : '>0'}, end ${end.toFixed(2)} vs ${last.toFixed(2)}`);
      // the opened hotspot's part ends in the middle of the free area (what no panel or bar covers)
      const off = await pg.evaluate(() => { const s = window.__showcase, sp = s.hotspots.openSpot; if (!sp) return 0; const c = s.rig.partBox(s.hotspots.framing ?? sp.def.part).getCenter(s.stage.camera.position.clone()); c.project(s.stage.camera); const i = s.stage.insets; return Math.hypot((c.x * 0.5 + 0.5) * innerWidth - (i.left + innerWidth - i.right) / 2, (-c.y * 0.5 + 0.5) * innerHeight - (i.top + innerHeight - i.bottom) / 2); });
      // a flight also keeps the model's silhouette above the control bar: with the taller free area of the docked card a close pose can lift the part by a few px
      if (off > 12) bad.push(`${name}: part ${off.toFixed(1)} px off the middle of the free area`);
    }
    check(`${label}: every focus is one smooth move (distance monotonic, ends where it should)`, bad.length === 0, bad.join(' | '));
  };
  const hsIds = ['fan', 'bypass', 'compressor', 'combustor', 'turbine', 'exhaust'];
  const rows = await page.locator('#part-list .cat-toggle').count();
  for (let i = 0; i < rows; i++) await page.locator('#part-list .cat-toggle').nth(i).click();
  await page.waitForTimeout(500);
  const subCount = await page.locator('#part-list .sub-btn').count();
  await focusRuns(page, 'desktop 1440x900', [
    ...hsIds.map((id) => [`hotspot ${id}`, () => page.locator(`.hs-dot[data-id="${id}"]`).evaluate((e) => e.click())]),
    ...[...Array(subCount).keys()].filter((i) => i % 2 === 0).map((i) => [`list item ${i}`, () => page.locator('#part-list .sub-btn').nth(i).evaluate((e) => e.click())]),
    ['double-click a part', async () => { await page.mouse.dblclick(pick.x, pick.y); }],
  ]);

  await zoomNamed(page, 'desktop 1440x900', false);

  // callout placement: it covers the model's projected box by < 15 % of its own area wherever free space exists
  const calloutRuns = async (pg, label) => {
    const out2 = [];
    for (const id of ['fan', 'compressor', 'turbine', 'exhaust']) {
      await pg.evaluate(() => window.__showcase.hotspots.close()); await pg.keyboard.press('r'); await settle(pg, 500);
      await pg.evaluate((i) => window.__showcase.hotspots.open(i), id);
      await pg.waitForFunction(() => document.getElementById('hs-panel').classList.contains('open'), null, { timeout: 6000 });
      await pg.waitForTimeout(900);
      out2.push(await pg.evaluate((i) => {
        const c = window.__showcase.hotspots.calloutRect, m = window.__showcase.modelRect(), ins = window.__showcase.insets;
        const W = c.r - c.l, H = c.b - c.t, A = W * H;
        const iw = Math.min(c.r, m.r) - Math.max(c.l, m.l), ih = Math.min(c.b, m.b) - Math.max(c.t, m.t);
        const over = iw > 0 && ih > 0 ? (iw * ih) / A : 0;
        const aT = ins.top - window.__showcase.hotspots.reserve, aB = innerHeight - ins.bottom, aL = ins.left, aR = innerWidth - ins.right;
        const freeFits = (m.t - aT >= H + 16 && aR - aL >= W + 16) || (aB - m.b >= H + 16 && aR - aL >= W + 16) || (m.l - aL >= W + 16 && aB - aT >= H + 16) || (aR - m.r >= W + 16 && aB - aT >= H + 16);
        const ctl = document.getElementById('controls').getBoundingClientRect(), hd = document.getElementById('top').getBoundingClientRect();
        const lines = document.querySelector('#hs-panel p').textContent.split(/[.!?]\s/).length;
        return { id: i, over: +over.toFixed(2), freeFits, inside: c.l >= 0 && c.t >= 0 && c.r <= innerWidth && c.b <= innerHeight, clear: c.b <= ctl.top + 1 && c.t >= hd.bottom - 1, sentences: lines };
      }, id));
    }
    const bad = out2.filter((o) => !o.inside || !o.clear || o.sentences > 2 || (o.freeFits && o.over >= 0.15));
    check(`${label}: callout sits in free space (overlap < 15 % where it exists), inside the viewport, clear of header and controls, 2 sentences`, bad.length === 0, JSON.stringify(out2));
  };
  await calloutRuns(page, 'desktop 1440x900');
  await page.screenshot({ path: `${out}desktop-8-callout.png` });
  await page.evaluate(() => window.__showcase.hotspots.close());
  {
    const mid = await desktop.newPage();
    watch(mid);
    await mid.setViewportSize({ width: 1024, height: 768 });
    await mid.goto(`${server.url}#explode=0`);
    await ready(mid);
    await mid.waitForTimeout(800);
    await calloutRuns(mid, 'desktop 1024x768');
    await mid.evaluate(() => window.__showcase.hotspots.open('compressor'));
    await mid.waitForTimeout(1200);
    await mid.screenshot({ path: `${out}desktop-9-callout-1024.png` });
    await mid.close();
  }

  // help popover and About modal
  await page.keyboard.press('?');
  await page.waitForTimeout(400);
  const helpSecs = await page.locator('#help section').evaluateAll((els) => els.map((e) => e.dataset.help));
  check('? opens the help: Mouse, Touch and the keyboard shortcuts, no Controls list', await page.locator('#help.open').count() === 1 && helpSecs.join() === 'mouse,touch,keys' && (await page.locator('#help kbd').count()) === 0 && (await page.locator('#help li').count()) >= 6, helpSecs.join());
  await page.screenshot({ path: `${out}desktop-6a-help.png` });
  await page.locator('#btn-about').click();
  await page.waitForTimeout(500);
  check('opening About closes the popover', await page.locator('#help.open').count() === 0 && await page.locator('#about.open').count() === 1);
  const abNums = await page.locator('#about-body .sec-n').allInnerTexts();
  const abPerf = await S(page, () => { const s = document.querySelectorAll('#about-body section')[1]; return { rows: s.querySelectorAll('.kv div').length, heap: /heap now|heap \(live\)/i.test(s.textContent), notes: s.querySelectorAll('p').length, dev: s.querySelector('.about-dev')?.textContent ?? '', visitor: s.querySelector('.kv').textContent }; });
  check('About: four sections 01-04 (what, performance, built with, credits), the five figures for the visitor with their method, the developer figures in one line', abNums.join() === '01,02,03,04' && (await page.locator('#about-body .chips li').count()) >= 2 && abPerf.rows === 4 && !abPerf.heap && abPerf.notes === 2 && /heap/i.test(abPerf.dev) && !/heap|drawn per frame|JavaScript/i.test(abPerf.visitor), JSON.stringify({ abNums, abPerf }));
  const ab = await S(page, () => { const b = document.getElementById('about-body'); return { links: [...b.querySelectorAll('a')].map((a) => ({ t: a.textContent, h: a.href })), text: b.textContent }; });
  check('About credits: the source is a real hyperlink, with author, licence link and the modified note; no "not provided"', ab.links.some((l) => /Roll Royce Trent XWB/.test(l.t) && l.h.startsWith('https://sketchfab.com/3d-models/roll-royce-trent-xwb-engine')) && ab.links.some((l) => l.t === 'CC BY 4.0' && l.h === 'https://creativecommons.org/licenses/by/4.0/') && /hakai315/.test(ab.text) && /own rebuild/i.test(ab.text) && !/not provided|verilmedi/i.test(ab.text), JSON.stringify(ab.links));
  await page.screenshot({ path: `${out}desktop-6-about.png` });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  check('Esc closes About and focus returns to Help & about (the menu About lives in)', await page.locator('#about.open').count() === 0 && (await S(page, () => document.activeElement?.id)) === 'btn-help');

  // collapsible panels
  await page.mouse.move(720, 700);
  const rec = page.evaluate(() => new Promise((res) => {
    const xs = []; const t0 = performance.now();
    const f = (n) => { const r = window.__showcase.modelRect(); xs.push([(r.l + r.r) / 2, n]); if (performance.now() - t0 < 3500) requestAnimationFrame(f); else res(xs); };
    requestAnimationFrame(f);
  }));
  await page.locator('#parts-panel .collapse').click();
  const xsPanel = await rec;
  // Judged on the glide itself, not on the frame rate: the app's tweens count a frame as at most 80 ms (a headless software run
  // draws at ~5 fps, so one frame is one 80 ms step of the ease). Samples closer than 40 ms are one frame read before and after the tween's update.
  const win = 4, speeds = [], jumps = [];
  for (let i = win; i < xsPanel.length; i++) {
    let anim = 0; for (let k = i - win + 1; k <= i; k++) anim += Math.min(80, xsPanel[k][1] - xsPanel[k - 1][1]);
    speeds.push(Math.abs(xsPanel[i][0] - xsPanel[i - win][0]) / Math.max(1, anim));
    jumps.push(Math.abs(xsPanel[i][0] - xsPanel[i - 1][0]));
  }
  const total = Math.abs(xsPanel.at(-1)[0] - xsPanel[0][0]);
  const peak = (2 * total) / 900; // px per ms at the middle of an in-out quad over the 0.9 s camera time
  const pts = xsPanel;
  const lin = await S(page, () => ({ now: window.__showcase.insetsNow.left, goal: window.__showcase.insets.left }));
  check('collapsing the parts panel glides the model: no 4-frame stretch beats the ease (1.6x its peak speed per animation ms), no single jump', total > 40 && Math.max(...speeds) <= peak * 1.6 && Math.max(...jumps) < total * 0.45, `peak step ${Math.max(...speeds).toFixed(3)} px/ms, ease peak ${peak.toFixed(3)}, total ${(pts.at(-1)[0] - pts[0][0]).toFixed(0)} px over ${pts.length} frames, inset ${lin.now.toFixed(0)}->${lin.goal.toFixed(0)}`);
  await page.waitForTimeout(300);
  check('parts panel collapses', (await page.locator('#parts-panel .collapse').getAttribute('aria-expanded')) === 'false' && (await rectOf(page, '#parts-panel .panel-inner')).h < 2);
  await page.locator('#parts-panel .collapse').click();
  await page.waitForTimeout(400);

  await langClicks(page, false, 'desktop');
  // TR
  await page.locator('.lang:not(.intro-lang) button[data-lang="tr"]').click();
  await langDone(page);
  const subTexts = await page.locator('#part-list .sub-btn').evaluateAll((els) => els.map((e) => e.textContent.trim()));
  check('TR parts list: every sub-item has a Turkish name, six categories', subTexts.length === 15 && subTexts.every((x) => x.length > 2) && (await page.locator('#part-list .cat').count()) === 6, subTexts.join(' | '));
  check('TR UI spells turbofan, never türbofan', !/türbofan/i.test(await page.evaluate(() => document.body.innerText + document.title)));
  check('TR switches language', (await S(page, () => document.documentElement.lang)) === 'tr' && (await page.locator('#title').textContent()).toLowerCase().includes('turbofan') && (await page.locator('#view-seg [data-view="normal"]').textContent()).includes('Normal'));
  await page.locator('#btn-help').click();
  await page.locator('#btn-about').click();
  await page.waitForTimeout(400);
  check('About is translated', (await page.locator('#about-body h3').first().textContent()).includes('Bu nedir'));
  check('TR header credit names the model it is based on, its author and the licence', (await page.locator('#credit').innerText()).trim() === 'Temel alınan model: "Roll Royce Trent XWB Engine" — hakai315 (değiştirildi) · CC BY 4.0');
  await page.keyboard.press('Escape');
  await page.locator('.lang:not(.intro-lang) button[data-lang="en"]').click();
  await langDone(page);
  }

  // ================= guided tour (fresh page) =================
  if (on('tour')) {
  const tp = await desktop.newPage();
  watch(tp);
  await tp.goto(server.url);
  await ready(tp);
  await tp.waitForTimeout(800);
  await tp.locator('#btn-inspect').click();
  await settle(tp);
  check('inspect does not start a tour', (await S(tp, () => window.__showcase.tour.state)) === 'idle' && /^Guided tour$/.test((await tp.locator('#btn-tour .l-long').textContent()).trim()));
  // starting the tour from casing off brings the housing back slowly (about 0.6 s, in step with the first flight), not in a quarter of a second
  await tp.evaluate(() => window.__showcase.rig.setViewMode('casingoff', true));
  await tp.waitForTimeout(300);
  const tfade = tp.evaluate(() => new Promise((res) => { const d = []; const t0 = performance.now(); const f = (n) => { d.push([n - t0, window.__showcase.ghost]); if (n - t0 < 1100) requestAnimationFrame(f); else res(d); }; requestAnimationFrame(f); }));
  await tp.evaluate(() => window.__showcase.tourStart(0)); // the Tour button opens the story chapter first (smoke-story); the part tour starts here
  const tf = await tfade, tf0 = tf.find((r) => r[1] > 0.03)?.[0] ?? 0, tf1 = tf.find((r) => r[0] > tf0 && r[1] > 0.97)?.[0] ?? 0;
  check('tour start: the housing fades back in over ~0.6 s (not the 0.25 s of the view button)', tf0 > 0 && tf1 - tf0 > 330 && tf1 - tf0 < 800, `${(tf1 - tf0).toFixed(0)} ms from 3% to 97%`);
  await settle(tp);
  check('the Tour button keeps its label while touring and shows as active (no "Reset tour")', /^Guided tour$/.test((await tp.locator('#btn-tour .l-long').textContent()).trim()) && (await tp.locator('#btn-tour').getAttribute('aria-pressed')) === 'true' && !/reset tour/i.test(await tp.locator('#controls').innerText()));
  check('tour starts at 1 of 6', (await S(tp, () => window.__showcase.mode)) === 'tour' && (await tourText(tp)) === '1 of 6' && (await tp.locator('#hs-panel.open').count()) === 1);
  check('tour hides the side panels', await tp.locator('#parts-panel').isHidden() || (await tp.locator('#parts-panel').evaluate((el) => getComputedStyle(el).visibility)) === 'hidden');
  await tp.keyboard.press('ArrowRight');
  await settle(tp);
  check('arrow key goes to 2 of 6', (await tourText(tp)) === '2 of 6' && (await S(tp, () => window.__showcase.openHotspot)) === 'bypass');
  await tp.locator('#tour-next').click();
  await tp.locator('#tour-next').click();
  await settle(tp);
  await tp.locator('#tour-next').click();
  await settle(tp);
  await tp.waitForTimeout(4500); // the step's second beat: parts slide out, spool colours come on
  check('step 5 (turbine) is exploded with the casing off, spool colours and normal speed', (await tourText(tp)) === '5 of 6' && (await S(tp, () => window.__showcase.viewMode)) === 'casingoff' && Math.abs((await S(tp, () => window.__showcase.explode)) - 0.7) < 0.01 && (await S(tp, () => window.__showcase.ghost)) < 0.5 && (await S(tp, () => window.__showcase.rig.overlay)) && (await S(tp, () => window.__showcase.rig.timeScale)) === 1);
  const tr5 = await S(tp, () => ({ fill: window.__showcase.maxPartFill(), rect: window.__showcase.modelRect() }));
  // the step's authored pose frames its own group (turbine), not the whole exploded stack: no part may fill the lens
  // (the docked card leaves a taller free area than the old callout band did, so authored poses sit ~20 % closer than before: the limit is 1.15, was 1)
  check('exploded tour step keeps every part out of the lens', tr5.fill < 1.15, JSON.stringify(tr5));
  // leaving the exploded turbine step for the exhaust: the camera must not zoom in and then back out while the parts close up
  await tp.evaluate(installRec);
  const recX = tp.evaluate(() => window.__recDist(5000));
  await tp.keyboard.press('ArrowRight');
  const dX = await recX;
  await settle(tp, 400);
  const endX = await S(tp, () => window.__showcase.stage.camera.position.distanceTo(window.__showcase.stage.controls.target));
  check('tour step 5 -> 6 (exploded turbine to exhaust) is one smooth camera move', (await tourText(tp)) === '6 of 6' && monotonicDist(dX) && Math.abs(endX - dX.at(-1)) < 0.03 * endX, `end ${endX.toFixed(2)}, path ${dX.filter((_, i) => i % 6 === 0).map((x) => x.toFixed(1)).join(' ')}`);
  await tp.keyboard.press('ArrowLeft');
  await settle(tp);
  await tp.keyboard.press('ArrowLeft');
  await settle(tp);
  check('Play/Pause is untouched while touring (plain play)', /^Spin: (on|off)$/.test((await tp.locator('#btn-motion').textContent()).trim()));
  check('arrow left goes back to the combustor step, 4 of 6', (await tourText(tp)) === '4 of 6' && (await S(tp, () => window.__showcase.openHotspot)) === 'combustor');
  await tp.screenshot({ path: `${out}desktop-2a-tour-combustor.png` });
  await tp.waitForTimeout(4000);
  await tp.screenshot({ path: `${out}desktop-2-tour.png` });
  // any drag takes the camera and pauses the tour
  // start the drag on a spot where the canvas, not a callout or the tour bar, is under the pointer
  const free = await S(tp, () => {
    for (const [x, y] of [[1100, 420], [1180, 300], [260, 450], [700, 600], [700, 120]]) if (document.elementFromPoint(x, y)?.tagName === 'CANVAS') return { x, y };
    return { x: 1100, y: 420 };
  });
  await tp.mouse.move(free.x, free.y);
  await tp.mouse.down();
  await tp.mouse.move(free.x + 60, free.y + 30, { steps: 6 });
  await tp.mouse.up();
  await tp.waitForTimeout(500);
  check('dragging pauses the tour into free mode', (await S(tp, () => window.__showcase.tour.state)) === 'paused' && (await S(tp, () => window.__showcase.mode)) === 'free');
  check('resume is offered in the tour popup, the Play button does not turn into Resume', await tp.locator('#tour-resume').isVisible() && !/resume/i.test(await tp.locator('#btn-motion').textContent()));
  await tp.locator('#tour-resume').click();
  await settle(tp);
  check('resume continues at 4 of 6', (await S(tp, () => window.__showcase.tour.state)) === 'active' && (await tourText(tp)) === '4 of 6');
  check('one tour bar: previous, "n of 6 · name", next, End; no Reset tour', await S(tp, () => document.querySelectorAll('#tour').length === 1 && !!document.querySelector('#tour-prev') && !!document.querySelector('#tour-next') && !!document.querySelector('#tour-exit') && !/reset tour/i.test(document.body.innerText)));
  await tp.locator('#btn-tour').click();
  await settle(tp, 200);
  check('the Tour button ends a running tour', (await S(tp, () => window.__showcase.tour.state)) === 'idle' && (await S(tp, () => window.__showcase.mode)) === 'free');
  await tp.evaluate(() => window.__showcase.tourStart(0));
  await settle(tp);
  await tp.keyboard.press('Escape');
  await settle(tp, 100);
  check('Esc ends the tour and reassembles', (await S(tp, () => window.__showcase.tour.state)) === 'idle' && (await S(tp, () => window.__showcase.explode)) < 0.01);
  await tp.close();

  // deep link in a fresh page
  const deep = await desktop.newPage();
  watch(deep);
  await deep.goto(`${server.url}#hotspot=combustor&explode=40&lang=tr`);
  await ready(deep);
  await deep.waitForTimeout(600);
  const d = await S(deep, () => ({ h: window.__showcase.openHotspot, e: window.__showcase.explode, l: window.__showcase.lang, m: window.__showcase.mode }));
  check('deep link restores state and skips the intro', d.h === 'combustor' && Math.abs(d.e - 0.4) < 0.01 && d.l === 'tr' && d.m === 'free', JSON.stringify(d));
  await deep.close();
  const cd = await desktop.newPage();
  watch(cd);
  await cd.goto(`${server.url}#view=casingoff`);
  await ready(cd);
  await cd.waitForTimeout(700);
  const cdv = await S(cd, () => ({ v: window.__showcase.viewMode, m: window.__showcase.mode, c: window.__showcase.casingState() }));
  check('#view=casingoff opens with the casing removed', cdv.v === 'casingoff' && cdv.m === 'free' && cdv.c.casingHidden === cdv.c.casing, JSON.stringify(cdv));
  await cd.close();
  }

  // ---- airflow layer, controls bar width, metallic casings ----
  if (on('airflow')) {
  const af = await desktop.newPage();
  watch(af);
  await af.goto(`${server.url}#airflow=1`);
  await ready(af);
  await af.waitForTimeout(2500);
  const a0 = await S(af, () => window.__showcase.airflow);
  check('#airflow=1 opens in free mode with the airflow layer on, loaded lazily, legend shown', a0.on && a0.loaded && a0.legendVisible && (await S(af, () => window.__showcase.mode)) === 'free' && (await af.locator('#btn-airflow').getAttribute('aria-pressed')) === 'true', JSON.stringify(a0));
  check('airflow draws flow lines from the data and starts the motion', a0.lines >= 40 && (await S(af, () => window.__showcase.playing)), `${a0.lines} lines`);
  check('airflow costs well under 1 ms of main-thread time per frame', a0.cpuMs < 1, `${a0.cpuMs.toFixed(3)} ms`);
  const legendText = await af.locator('#airflow-legend').innerText();
  check('legend has two swatches, cool air and hot gas', /cool air/i.test(legendText) && /hot gas/i.test(legendText), legendText.replace(/\s+/g, ' '));
  check('white painted cowl with a bright metal lip', await S(af, () => { const m = (n) => window.__showcase.rig.allMeshes.find((x) => x.name === n)?.material; return ['inlet_skin', 'fan_cowl'].every((n) => m(n).metalness === 0 && m(n).color.r > 0.45) && m('inlet_lip').metalness === 1; }));
  check('blade materials are double sided (fan not sparse with the casing off)', await S(af, () => ['fan_blades', 'hp_blades', 'lp_turbine_drum'].every((n) => { const m = window.__showcase.rig.allMeshes.find((x) => x.name === n); return m && m.material.side === 2; })));
  await af.screenshot({ path: `${out}airflow-1-normal.png` });
  // the lines really travel: two frames a moment apart differ over the canvas
  const f1 = await af.locator('canvas').screenshot();
  await af.waitForTimeout(500);
  const f2 = await af.locator('canvas').screenshot();
  check('the flow lines move while the fan turns', !f1.equals(f2));
  await af.keyboard.press('Space');
  // the flow rate eases to 0 in sim time (a slow frame counts less): wait until it has stopped, then compare two frames
  await af.waitForFunction(() => window.__showcase.airflowLayer.flow === 0, null, { timeout: 20000 }).catch(() => {});
  // the usage hint fades out on the first key press (and by its own 7 s timer): let that finish, it is not the lines
  await af.waitForFunction(() => document.body.dataset.hint !== 'on', null, { timeout: 8000 }).catch(() => {});
  await af.waitForTimeout(700);
  const g1 = await af.locator('canvas').screenshot();
  await af.waitForTimeout(600);
  const g2 = await af.locator('canvas').screenshot();
  // compared by mean pixel change, not byte equality: a sub-pixel settle of the camera or the AA must not count as moving lines
  const moveDiff = await imgDiff(f1, f2), stopDiff = await imgDiff(g1, g2);
  check('pausing the motion stops the lines', stopDiff < moveDiff * 0.1 && !(await S(af, () => window.__showcase.playing)), `moving ${moveDiff.toFixed(3)}, paused ${stopDiff.toFixed(3)}`);
  await af.keyboard.press('Space');
  await af.keyboard.press('a');
  await af.waitForTimeout(900);
  const a1 = await S(af, () => window.__showcase.airflow);
  check('A toggles the airflow off (legend gone, button released)', !a1.on && !a1.legendVisible && (await af.locator('#btn-airflow').getAttribute('aria-pressed')) === 'false');
  check('the hash drops airflow when it is off (off is the default)', await af.waitForFunction(() => !location.hash.includes('airflow'), null, { timeout: 2000 }).then(() => true, () => false));
  await af.keyboard.press('a');
  await af.waitForTimeout(900);
  check('A turns it on again and the hash holds airflow=1', (await S(af, () => window.__showcase.airflow.on)) && await af.waitForFunction(() => location.hash.includes('airflow=1'), null, { timeout: 2000 }).then(() => true, () => false));
  await af.evaluate(() => window.__showcase.rig.setViewMode('normal', true)); // the deep link opened in the start view (X-ray): cycle from Normal
  await af.waitForTimeout(300);
  await cycleView(af);
  await af.waitForTimeout(500);
  await cycleView(af);
  await af.waitForTimeout(2200);
  const cdAir = await S(af, () => ({ v: window.__showcase.viewMode, a: window.__showcase.airflow.on }));
  check('airflow works with casing off', cdAir.v === 'casingoff' && cdAir.a);
  await af.screenshot({ path: `${out}airflow-2-casing-off.png` });
  await cycleView(af);
  await cycleView(af);
  await af.waitForTimeout(1500);
  check('airflow works with x-ray', (await S(af, () => window.__showcase.viewMode)) === 'xray' && (await S(af, () => window.__showcase.airflow.on)));
  await af.screenshot({ path: `${out}airflow-3-xray.png` });
  // heat haze is only for capable GPUs, never with reduced motion
  const rm = await newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  const rp = await rm.newPage();
  watch(rp);
  await rp.goto(`${server.url}#airflow=1`);
  await ready(rp);
  await rp.waitForTimeout(1500);
  check('reduced motion: airflow shows, no heat haze, lines do not travel', await S(rp, () => window.__showcase.airflow.on && window.__showcase.airflow.haze === false));
  await rm.close();
  await af.close();

  const ex = await desktop.newPage();
  watch(ex);
  await ex.goto(`${server.url}#airflow=1&hotspot=exhaust`);
  await ready(ex);
  await ex.waitForTimeout(4000);
  await ex.screenshot({ path: `${out}airflow-4-exhaust.png` });
  const hz = await S(ex, () => window.__showcase.airflow);
  check('exhaust close-up: plume drawn, heat haze on a capable GPU or taken away by the frame guard', hz.on && (hz.haze === true || hz.stage >= 1), JSON.stringify(hz));
  await ex.close();

  // tour: every step turns the airflow on, the step data sets the emphasis, ending the tour gives it back
  const at = await desktop.newPage();
  watch(at);
  await at.goto(server.url);
  await ready(at);
  await at.waitForTimeout(800);
  await at.locator('#btn-inspect').click();
  await at.locator('#btn-tour').click();
  await settle(at);
  await at.waitForTimeout(1200);
  check('tour step 1 turns the airflow on', await S(at, () => window.__showcase.airflow.on && window.__showcase.airflow.loaded));
  await at.keyboard.press('ArrowRight');
  await settle(at);
  await at.waitForTimeout(1500);
  check('bypass step highlights the bypass lines (core dimmed)', await S(at, () => { const l = window.__showcase.airflowLayer; const e = Object.fromEntries(l.layers.map((x) => [x.def.id, x.emph])); return e.bypass > 0.9 && e.core < 0.4; }));
  await at.screenshot({ path: `${out}airflow-5-tour-bypass.png` });
  await at.keyboard.press('Escape');
  await settle(at, 300);
  check('ending the tour gives the airflow back the way it was (off: the default after Inspect)', !(await S(at, () => window.__showcase.airflow.on)));
  // default on: Inspect opens the viewer with the airflow on; #airflow=0 keeps it off
  const ad = await desktop.newPage();
  watch(ad);
  await ad.goto(server.url);
  await ready(ad);
  check('intro (first frame) has not loaded the airflow layer', !(await S(ad, () => window.__showcase.airflow.loaded)));
  await ad.locator('#btn-inspect').click();
  await ad.waitForTimeout(1500);
  // the layer is built hidden in the background 1.5 s after the page opens (airflowLayer `warm`), so it may be loaded by now, but it must not be shown
  check('Inspect opens the viewer in Normal with the airflow off and not shown (airflow.default; the layer may be warmed up hidden)', await S(ad, () => !window.__showcase.airflow.on && !window.__showcase.airflowLayer?.visible && !document.querySelector('#airflow-legend:not([hidden])') && window.__showcase.viewMode === 'normal'));
  await ad.goto(`${server.url}#airflow=0`);
  await ad.reload();
  await ready(ad);
  await ad.waitForTimeout(600);
  check('#airflow=0 opens with the airflow off', !(await S(ad, () => window.__showcase.airflow.on)));
  await ad.close();
  await at.close();

  // controls bar: the explode slider is wide enough, the language buttons are not clipped, EN and TR, 1440 and 1920
  for (const w of [1440, 1920, 1280]) for (const lang of ['en', 'tr']) {
    const cp = await desktop.newPage();
    watch(cp);
    await cp.setViewportSize({ width: w, height: 900 });
    await cp.goto(`${server.url}#explode=0&view=normal&lang=${lang}`);
    await ready(cp);
    await cp.waitForTimeout(500);
    const m = await S(cp, () => { const q = (s) => document.querySelector(s).getBoundingClientRect(); const barR = q('#controls').right; const vis = [...document.querySelectorAll('#controls .btn.tool, #controls .view-seg button')].filter((b) => b.getBoundingClientRect().width > 0); return { slider: q('#explode').width, barR, barL: q('#controls').left, tools: vis.length >= 8 && vis.every((b) => b.getBoundingClientRect().right <= barR + 0.5 && b.getBoundingClientRect().left >= q('#controls').left - 0.5), langInHeader: q('#top .top-actions > .lang').right <= q('#top').right + 0.5 }; });
    check(`${w} px ${lang.toUpperCase()}: explode slider is wide enough (200 px; 140 px below 1440) and nothing overflows the bar, EN/TR sits in the header`, m.slider >= (w >= 1440 ? 200 : 140) && m.tools && m.langInHeader, JSON.stringify(m));
    await cp.close();
  }
  }
  await desktop.close();
  if (on('desktop') || on('story')) await part('story', async () => (await import('./smoke-story.mjs')).smokeStory({ newContext, url: server.url, check, watch, ready, out }));
  if (on('desktop') || on('ideas')) await part('ideas', async () => (await import('./smoke-ideas.mjs')).smokeIdeas({ newContext, url: server.url, check, watch, ready, settle }));
  if (on('fit')) await part('fit', async () => (await import('./smoke-fit.mjs')).smokeFit({ newContext, url: server.url, check, watch, ready, settle }));
  if (!FIREFOX && !WEBKIT && (on('desktop') || on('behaviour'))) await part('behaviour', async () => (await import('./smoke-behaviour.mjs')).smokeBehaviour({ newContext, url: server.url, check, watch, ready, settle }));
  if (!WEBKIT && (on('desktop') || on('polish'))) await part('polish', async () => (await import('./smoke-polish.mjs')).smokePolish({ newContext, url: server.url, check, watch, ready, settle }));

  // ================= mobile 390x844 =================
  if (on('mobile')) {
  // WebKit: the iPhone profile (Safari user agent, touch, DPR 3) at the 390x844 the checks below assume
  const mobile = await newContext(WEBKIT ? { ...devices['iPhone 14'], viewport: { width: 390, height: 844 } } : { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const mp = await mobile.newPage();
  watch(mp);
  await mp.goto(server.url);
  await ready(mp);
  await logGpu(mp, 'mobile');
  await mp.waitForTimeout(1000);
  check('mobile canvas not blank', (await spread(await mp.locator('canvas').screenshot())) > 8);
  check('mobile intro shows the single Inspect button', await mp.locator('#btn-inspect').isVisible() && (await mp.locator('#intro button:not([data-lang]):not(.intro-chip)').count()) === 1);
  const mrect0 = await S(mp, () => window.__showcase.silhouetteRect());
  const ins0 = await S(mp, () => window.__showcase.insets);
  check('intro model sits above the text', mrect0.b <= 844 - ins0.bottom + 40 && mrect0.l >= 0 && mrect0.r <= 390, JSON.stringify(mrect0));
  await mp.screenshot({ path: `${out}mobile-1-intro.png` });
  await mp.locator('#btn-inspect').tap();
  await settle(mp, 1000);
  const mst = await S(mp, () => { const s = window.__showcase; return { explode: s.explode, playing: s.playing, view: s.viewMode, airflow: s.airflow.on, tour: s.tour.state, r: s.silhouetteRect() }; });
  check('mobile Inspect opens the start state (Normal, playing, airflow off) with the model in view', mst.explode === 0 && mst.playing && mst.view === 'normal' && !mst.airflow && mst.tour === 'idle' && mst.r.l >= 0 && mst.r.r <= 390, JSON.stringify(mst));
  check('mobile Inspect keeps the parts sheet closed', !(await S(mp, () => window.__showcase.sheetOpen)));
  await mp.screenshot({ path: `${out}mobile-1b-default.png` });
  await mp.evaluate(() => window.__showcase.rig.setViewMode('normal', true)); // the walk below cycles the view from Normal
  await mp.locator('#btn-tour').tap();
  await settle(mp, 800);
  check('mobile: the Tour button opens the guided tour in the one tour bar (story chapter first, "1 of 6")', (await S(mp, () => window.__showcase.app.story.active)) && (await mp.locator('#tour-count').innerText()) === '1 of 6' && await mp.locator('#tour-exit').isVisible());
  await mp.locator('#tour-exit').tap();
  await settle(mp, 600);
  await mp.evaluate(() => window.__showcase.tourStart(0)); // the part steps
  await settle(mp);
  check('mobile tour opens the sheet on Info', (await S(mp, () => window.__showcase.sheetOpen)) && (await mp.locator('#tab-info').getAttribute('aria-selected')) === 'true' && (await mp.locator('#info-title').innerText()).length > 0);
  // the tour step is a close-up: its information point must sit in the free area above the sheet
  const mt = await S(mp, () => { const b = document.querySelector('.hs-dot.active')?.getBoundingClientRect(); return { dot: b ? { x: b.x + b.width / 2, y: b.y + b.height / 2 } : null, i: window.__showcase.insets }; });
  check('mobile tour step keeps its information point above the sheet', !!mt.dot && mt.dot.x > 10 && mt.dot.x < 380 && mt.dot.y > mt.i.top && mt.dot.y < 844 - mt.i.bottom, JSON.stringify(mt));
  await mp.screenshot({ path: `${out}mobile-2-tour.png` });
  await mp.locator('#tour-exit').tap();
  await settle(mp, 300);
  check('ending the tour returns to free mode', (await S(mp, () => window.__showcase.mode)) === 'free');
  await mp.locator('#btn-explode').tap(); // the dock swaps to the scrub slider on phones
  await mp.locator('#explode').fill('60');
  await mp.locator('#btn-panel-done').tap();
  await cycleView(mp, true);
  await mp.waitForFunction(() => window.__showcase.ghost < 0.5, null, { timeout: 12000 }).catch(() => {});
  await settle(mp, 300);
  const mfill = await S(mp, () => ({ fill: window.__showcase.maxPartFill(), r: window.__showcase.silhouetteRect() }));
  check('mobile at 60 %: nothing fills the screen, model in view', mfill.fill < 1 && mfill.r.l >= 0 && mfill.r.r <= 390 && mfill.r.t >= 0 && mfill.r.b <= 844, JSON.stringify(mfill));
  await mp.screenshot({ path: `${out}mobile-3-exploded-xray.png` });
  await cycleView(mp, true);
  await mp.waitForFunction(() => window.__showcase.viewMode === 'casingoff' && window.__showcase.casingState().casingHidden > 0, null, { timeout: 12000 }).catch(() => {});
  check('mobile: casing off button hides the casing', (await S(mp, () => window.__showcase.viewMode)) === 'casingoff' && (await S(mp, () => window.__showcase.casingState())).casingHidden > 0);
  await mp.screenshot({ path: `${out}mobile-6-casing-off.png` });
  // the layer is on by default after Inspect: the button turns it off, then on again
  if (await S(mp, () => window.__showcase.airflow.on)) { await moreTap(mp, '#btn-airflow'); await mp.waitForTimeout(400); }
  await moreTap(mp, '#btn-airflow');
  await mp.waitForTimeout(2500);
  const mAir = await S(mp, () => window.__showcase.airflow);
  check('mobile: the Airflow button turns the layer on, haze off and fewer lines on a coarse-pointer device', mAir.on && mAir.loaded && mAir.haze === false && mAir.share <= 0.5 && mAir.legendVisible, JSON.stringify(mAir));
  const mRow = await S(mp, () => ({ inMore: !!document.querySelector('#more-panel .lang'), over: document.documentElement.scrollWidth > innerWidth }));
  check('mobile: the language switch lives in the More group (not squeezed into the dock row), no overflow', mRow.inMore && !mRow.over, JSON.stringify(mRow));
  await mp.screenshot({ path: `${out}mobile-7-airflow-casing-off.png` });
  await moreTap(mp, '#btn-airflow');
  await mp.waitForTimeout(500);
  await langClicks(mp, true, 'mobile');
  // bottom sheet: open with a tab, drag closed, flick open, flick closed
  check('mobile sheet has Parts and Info tabs only (no Specs; Configure shows only for a configurable product)', (await mp.locator('.tabs [role="tab"]:visible').count()) === 2);
  await mp.locator('#tab-info').tap();
  await mp.waitForTimeout(700);
  check('tab opens the sheet', await S(mp, () => window.__showcase.sheetOpen) && (await mp.locator('#info-default').isVisible()));
  await mp.screenshot({ path: `${out}mobile-4-sheet-open.png` });
  const head = await mp.locator('.sheet-head').boundingBox();
  const hx = head.x + head.width / 2, hy = head.y + 14;
  if (FIREFOX) {
    // Firefox with touch emulation turns Playwright's mouse into mousedown only (no pointer events): drive the same gesture with pointer events (harness limit, not an app one)
    await mp.evaluate(([x, y]) => {
      const head = document.querySelector('.sheet-head');
      const ev = (type, yy) => new PointerEvent(type, { clientX: x, clientY: yy, pointerId: 9, isPrimary: true, bubbles: true });
      head.dispatchEvent(ev('pointerdown', y));
      for (const d of [15, 30, 60, 120, 180, 250]) window.dispatchEvent(ev('pointermove', y + d));
      window.dispatchEvent(ev('pointerup', y + 250));
    }, [hx, hy]);
  } else {
    await mp.mouse.move(hx, hy);
    await mp.mouse.down();
    await mp.mouse.move(hx, hy + 60, { steps: 4 });
    await mp.mouse.move(hx, hy + 250, { steps: 4 });
    await mp.mouse.up();
  }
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
  await mp.locator('#part-list .cat').nth(2).locator('.cat-toggle').tap();
  await mp.waitForTimeout(700);
  check('mobile parts tab: a category expands into sub-items', (await mp.locator('#part-list .cat').nth(2).locator('.sub-btn:visible').count()) === 4);
  await mp.screenshot({ path: `${out}mobile-5-parts-expanded.png` });
  await mp.locator('#part-list .cat').nth(0).locator('.cat-main').tap();
  await settle(mp, 300);
  check('part list opens the info point on the Info tab', (await S(mp, () => window.__showcase.openHotspot)) === 'fan' && (await mp.locator('#tab-info').getAttribute('aria-selected')) === 'true');
  // focus on a phone is one smooth move too
  await mp.evaluate(installRec);
  const mbad = [];
  for (const id of ['fan', 'compressor', 'combustor', 'exhaust']) {
    await mp.evaluate(() => { window.__showcase.hotspots.close(); window.__showcase.stage.resetView(); });
    await mp.waitForTimeout(1600);
    const rec = mp.evaluate(() => window.__recDist(2600));
    await mp.evaluate((i) => window.__showcase.hotspots.open(i), id);
    const d = await rec;
    await mp.waitForTimeout(500);
    const end = await mp.evaluate(() => window.__showcase.stage.camera.position.distanceTo(window.__showcase.stage.controls.target));
    if (!monotonicDist(d) || Math.abs(end - d.at(-1)) > 0.03 * end) mbad.push(`${id}: ${d.map((x) => x.toFixed(1)).join(' ')} end ${end.toFixed(2)}`);
  }
  check('mobile 390x844: every hotspot focus is one smooth move', mbad.length === 0, mbad.join(' | '));
  await zoomNamed(mp, 'mobile 390x844', true);
  const overflow = await S(mp, () => document.documentElement.scrollWidth > window.innerWidth);
  check('mobile has no horizontal overflow', !overflow);
  await mobile.close();
  }

  if (!FIREFOX && !WEBKIT && on('ui')) await part('ui', async () => (await import('./smoke-ui.mjs')).smokeUi({ newContext, check, url: server.url, ready, settle, watch }));
  if (on('content')) await part('content', async () => (await import('./smoke-content.mjs')).smokeContent({ newContext, url: server.url, check, watch, ready }));
  if (!FIREFOX && !WEBKIT && on('layout')) await part('layout', async () => (await import('./smoke-layout.mjs')).smokeLayout({ newContext, check, url: server.url, ready, settle, watch }));
  if (on('dims')) await part('dims', async () => (await import('./smoke-dims.mjs')).smokeDims({ newContext, url: server.url, check, watch, ready }));
  if (on('scene')) await part('scene', async () => (await import('./smoke-scene.mjs')).run({ browser, server, check, problems: { push: (t) => { if (!(FIREFOX && /^warning: /.test(t) && ffNotice(t.slice(9)))) problems.push(t); } } }));
  if (!FIREFOX && on('embed')) await part('embed', async () => (await import('./smoke-embed.mjs')).smokeEmbed({ newContext, url: server.url, check, watch, ready }));
  if (!FIREFOX && on('ar')) await part('ar', async () => (await import('./smoke-ar.mjs')).smokeAr({ newContext, url: server.url, check, watch, ready }));
  if (!FIREFOX && on('hangar')) await part('hangar', async () => (await import('./smoke-hangar.mjs')).smokeHangar({ newContext, url: server.url, check, watch, ready }));
  if (!FIREFOX && !WEBKIT && on('use')) await part('use', async () => (await import('./smoke-use.mjs')).smokeUse({ newContext, check, url: server.url, ready, watch }));
  check('no console errors or warnings', problems.length === 0, problems.slice(0, 3).join(' | '));
} catch (err) {
  console.error(err);
  checks.push({ name: 'smoke crashed', ok: false });
} finally {
  clearInterval(watchdog);
  await within(CLOSE_MS, 'browser close', browser?.close() ?? Promise.resolve()).catch((e) => check('browser close hung', false, e.message));
  server.stop();
  if (ffHome) rmSync(ffHome, { recursive: true, force: true });
}

const failed = checks.filter((c) => !c.ok);
console.log(`\nsmoke: ${checks.length - failed.length}/${checks.length} checks passed`);
process.exit(failed.length ? 1 : 0);
