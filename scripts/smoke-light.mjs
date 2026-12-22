// Smoke test of the light tier (README "Light tier") on the built site:
//  - the tier: small phone GPUs by name, strong ones, Apple devices and mice stay on the full look; ?gpu= wins; an earlier measurement is remembered;
//  - the light tier never downloads the full model, settles, stays inside its triangle budget, and explode, X-ray, casing off, section and a card work;
//  - the first section compiles nothing (its shader variant is made ahead);
//  - a phone with an unknown GPU that turns out slow gets the light tier while it runs, never under a finger, and starts with it next time.
import './deadline.mjs';
import { chromium } from 'playwright';
import { speedServer } from './speed-server.mjs';

const checks = [];
const check = (name, ok, detail = '') => { checks.push({ name, ok }); console.log(`${ok ? 'ok  ' : 'FAIL'} light: ${name}${detail ? ` (${detail})` : ''}`); };
const server = await speedServer({ dir: process.env.DIST_DIR || 'dist', cache: 'vercel' });
const browser = await chromium.launch({ channel: 'chromium', headless: true, args: [process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
const ANDROID = 'Mozilla/5.0 (Linux; Android 13; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36';

/** Runs in the page before anything else: another GPU name, and frames that take `ms` longer. */
const FAKE = ({ gpu, ms }) => {
  if (gpu) for (const c of [WebGLRenderingContext, WebGL2RenderingContext]) { const get = c.prototype.getParameter; c.prototype.getParameter = function (p) { return p === 37446 ? gpu : get.call(this, p); }; }
  if (ms) { const raf = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = (cb) => raf((t) => { if (window.__slow !== false && window.__showcase) { const end = performance.now() + ms; while (performance.now() < end); } cb(t); }); }
};
async function open(query, { gpu = '', ms = 0, touch = true, ua = ANDROID, ctx: given } = {}) {
  const ctx = given ?? await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 1.5, hasTouch: touch, isMobile: touch, locale: 'en-US', ...(touch ? { userAgent: ua } : {}) });
  if (!given) await ctx.addInitScript(FAKE, { gpu, ms });
  const page = await ctx.newPage(), errors = [], files = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('request', (r) => { const m = /(model[\w-]*\.glb)/.exec(r.url()); if (m) files.push(m[1]); });
  await page.goto(`${server.url}${query}#lang=en&hint=0`);
  return { ctx, page, errors, files };
}
const settled = (page) => page.waitForFunction(() => document.body.dataset.state === 'ready' && window.__showcase?.lod === 'full', null, { timeout: 40000 });
const tierOf = async (opts, query = '') => { const o = await open(query, opts); await o.page.waitForFunction(() => document.documentElement.dataset.gpu, null, { timeout: 15000 }); const t = await o.page.evaluate(() => document.documentElement.dataset.gpu); await o.ctx.close(); return t; };

try {
  const IPAD = 'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
  const cases = [
    ['ANGLE (ARM, Mali-G52 MC2, OpenGL ES 3.2)', 'light'], ['Mali-G57 MC2', 'light'], ['Mali-G72 MP3', 'light'], ['ANGLE (Qualcomm, Adreno (TM) 610, OpenGL ES 3.2)', 'light'], ['PowerVR Rogue GE8320', 'light'],
    ['Mali-G57 MC5', 'full'], ['Mali-G72 MP18', 'full'], ['Mali-G78 MP14', 'full'], ['Mali-G710 MC10', 'full'], ['ANGLE (Qualcomm, Adreno (TM) 740, OpenGL ES 3.2)', 'full'], ['Adreno (TM) 650', 'full'], ['Samsung Xclipse 920', 'full'],
  ];
  const got = await Promise.all(cases.map(([gpu]) => tierOf({ gpu })));
  check('the tier follows the GPU name', got.every((t, i) => t === cases[i][1]), cases.map(([g], i) => `${g.replace(/ANGLE \(|, OpenGL.*/g, '')}: ${got[i]}`).join(', '));
  const [ipad, mouse, forced, off] = await Promise.all([tierOf({ gpu: 'Mali-G52 MC2', ua: IPAD }), tierOf({ gpu: 'Mali-G52 MC2', touch: false }), tierOf({ touch: false }, '?gpu=light'), tierOf({ gpu: 'Mali-G52 MC2' }, '?gpu=full')]);
  check('Apple devices and mice keep the full look, ?gpu= wins', ipad === 'full' && mouse === 'full' && forced === 'light' && off === 'full', JSON.stringify({ ipad, mouse, forced, off }));

  for (const [id, budget] of [['turbofan', 160000], ['pump-set', 90000]]) {
    const { ctx, page, errors, files } = await open(`?product=${id}`, { gpu: 'Mali-G52 MC2' });
    await settled(page);
    check(`${id}: the full model is never downloaded`, !files.includes('model.glb'), files.join(', '));
    await page.waitForTimeout(3000); // the shader variants are made ahead 0.9 s after the start
    const run = await page.evaluate(async () => {
      const s = window.__showcase, wait = (ms) => new Promise((r) => setTimeout(r, ms)), keys = () => s.stage.renderer.info.programs.map((p) => p.cacheKey), out = {}; // the machine's own programs carry the rig's key; a room getting ready in the background does not count
      s.app.url.applyStart(true); await wait(600);
      out.idle = s.triangles; const had = new Set(keys());
      await s.app.section.set(0.6, true); await wait(400); const added = keys().filter((k) => !had.has(k)); out.machine = added.filter((k) => /dim3/.test(k)).length; out.other = added.length - out.machine; out.had = [...had].filter((k) => /dim3/.test(k)).length; out.cut = s.rig.sectionT; await s.app.section.set(0, true);
      s.rig.setViewMode('xray', true); await wait(300); out.ghost = s.ghost;
      if (s.rig.hasCasing) { s.rig.setViewMode('casingoff', true); await wait(300); }
      s.rig.setViewMode('normal', true); s.rig.setExplode(1); await wait(300); out.explode = s.explode; s.rig.setExplode(0);
      await s.hotspots.open(s.hotspots.ids()[1], { instant: true }); await wait(400); out.card = s.openHotspot;
      return out;
    });
    check(`${id}: inside the triangle budget`, run.idle > 5000 && run.idle < budget, `${run.idle} of ${budget}`);
    check(`${id}: the first section compiles no machine shader`, run.cut > 0.5 && run.had > 0 && run.machine === 0, `${run.had} machine programs before, ${run.machine} new, ${run.other} others`);
    check(`${id}: X-ray, explode and a card work`, run.ghost < 0.5 && run.explode === 1 && !!run.card, JSON.stringify(run));
    check(`${id}: no console errors`, !errors.length, errors.slice(0, 2).join(' | '));
    await ctx.close();
  }

  // an unknown GPU, 60 ms a frame: resolution first, then the light tier, but not while a finger is down
  const s = await open('', { gpu: 'Some New GPU', ms: 60 });
  await settled(s.page);
  const start = await s.page.evaluate(() => document.documentElement.dataset.gpu);
  await s.page.locator('#btn-inspect').click();
  await s.page.evaluate(() => { const down = () => document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); down(); window.__held = setInterval(down, 50); });
  await s.page.waitForFunction(() => / light /.test(document.body.dataset.res ?? ''), null, { timeout: 40000 });
  await s.page.evaluate(() => { window.__slow = false; });
  await s.page.waitForTimeout(3500);
  const held = await s.page.evaluate(() => document.documentElement.dataset.gpu);
  await s.page.evaluate(() => { clearInterval(window.__held); document.body.dispatchEvent(new PointerEvent('pointerup', { bubbles: true })); });
  await s.page.waitForFunction(() => document.documentElement.dataset.gpu === 'light', null, { timeout: 15000 });
  const end = await s.page.evaluate(() => ({ tri: window.__showcase.triangles, res: document.body.dataset.res, saved: localStorage.getItem('sc-gpu') }));
  check('a slow phone with an unknown GPU moves to the light tier, after the finger is up', start === 'full' && held === 'full' && end.tri < 160000 && /light/.test(end.saved ?? ''), JSON.stringify({ start, held, ...end }));
  const again = await open('', { ctx: s.ctx });
  await settled(again.page);
  check('...and starts with it on the next visit', !again.files.includes('model.glb') && await again.page.evaluate(() => document.documentElement.dataset.gpu) === 'light', again.files.join(', '));
  check('no console errors in the change', !s.errors.length && !again.errors.length, [...s.errors, ...again.errors].slice(0, 2).join(' | '));
} finally {
  await browser.close();
  server.stop();
}
const bad = checks.filter((c) => !c.ok);
console.log(`${checks.length - bad.length}/${checks.length} light tier checks passed`);
process.exit(bad.length ? 1 : 0);
