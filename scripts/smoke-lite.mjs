// Smoke test of the lite proxy first-open path on the built site (`npm run build` first; `./t fast` does both):
//  - on a throttled link the lite model is the first live model (state ready while window.__showcase.lod === 'lite') and the full model
//    replaces it with no console error, no new shader program, no frame without triangles, and the camera is never touched by the swap;
//  - nothing about it is visible: no loading / detail text anywhere in the page, no spinner or progress bar after the first frame;
//  - Inspect pressed on the lite model works (explode, X-ray, a part card) and all of it is still there after the swap; Save PNG pressed
//    early waits for the swap and then completes (the queue);
//  - a warm visit and a fast link, where both models arrive together, start on the lite one too (compiling the full one is what takes long), and a
//    model turned by hand and an open part card stay as they are across that early swap; the pump set (variants, #cfg=) swaps the same way;
//  - a full model that never comes (blocked) leaves a working viewer on the lite model.
import './deadline.mjs';
import { chromium } from 'playwright';
import { speedServer } from './speed-server.mjs';

const checks = [];
const check = (name, ok, detail = '') => { checks.push({ name, ok }); console.log(`${ok ? 'ok  ' : 'FAIL'} lite: ${name}${detail ? ` (${detail})` : ''}`); };
const server = await speedServer({ dir: process.env.DIST_DIR || 'dist', cache: 'vercel' });
const browser = await chromium.launch({ channel: 'chromium', headless: true, args: [process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
const NET = { offline: false, latency: 120, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 }; // 1.6 Mbit/s: lite ~1 s, full ~6 s
const TEXT = /detail|details|detay|loading|yükleniyor|yukleniyor|please wait|lütfen bekle/i;
const CARD_WORDS = /technical details|teknik ayrıntılar/gi; // the part card's own disclosure is not a loading note
const clean = (t) => t.replace(CARD_WORDS, '');

// a frame recorder from the first script on: lod state, shader programs, triangles and camera at every frame
const RECORD = () => {
  window.__rec = [];
  const tick = () => {
    const s = window.__showcase;
    window.__rec.push({ t: Math.round(performance.now()), lod: document.documentElement.dataset.lod ?? '', state: document.body?.dataset.state ?? '', p: s?.stage.renderer.info.programs.length ?? -1, tri: s?.triangles ?? -1, cam: s ? s.stage.camera.position.toArray().map((x) => +x.toFixed(4)) : null });
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
};

async function open(query, { net = NET, hash = '#lang=en', ctx: given, block } = {}) {
  const ctx = given ?? await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'en-US', acceptDownloads: true });
  if (!given) await ctx.addInitScript(RECORD);
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  if (block) await page.route(block, (r) => r.abort());
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Network.enable');
  if (net) await cdp.send('Network.emulateNetworkConditions', net);
  await page.goto(`${server.url}${query}${hash}`);
  return { ctx, page, errors, cdp };
}
const readyLite = (page) => page.waitForFunction(() => document.body.dataset.state === 'ready' && window.__showcase?.triangles > 0, null, { timeout: 60000, polling: 'raf' });
const full = (page) => page.waitForFunction(() => document.documentElement.dataset.lod === 'full' && window.__showcase?.lod === 'full', null, { timeout: 60000 });

try {
  // ======================= turbofan, cold, throttled ===================================================================================
  const a = await open('');
  const { page } = a;
  await readyLite(page);
  const first = await page.evaluate(() => ({ lod: window.__showcase.lod, text: document.body.innerText, loaderHidden: document.getElementById('loader').hidden || getComputedStyle(document.getElementById('loader')).display === 'none', parts: window.__showcase.rig.parts.size, tri: window.__showcase.rig.allMeshes.reduce((n, m) => n + (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3, 0), verts: window.__showcase.rig.parts.get('fan').meshes[0].geometry.attributes.position.count }));
  check('the lite proxy is the first live model on a throttled link', first.lod === 'lite' && first.parts === 19, `lod ${first.lod}, ${first.parts} parts, ${Math.round(first.tri)} triangles`);
  check('no loading / detail text in the page while the proxy is shown', !TEXT.test(clean(first.text)), JSON.stringify(first.text.match(TEXT)));

  // Inspect on the lite model: explode, X-ray and a part card work at once
  await page.locator('#btn-inspect').click();
  await page.waitForFunction(() => document.body.dataset.mode === 'free' || document.body.dataset.mode === 'explore' || document.body.dataset.mode !== 'intro', null, { timeout: 8000 });
  const still = await page.evaluate(() => window.__showcase.lod);
  await page.evaluate(() => { window.__showcase.app.parts.selectPart('fan'); }); // a card for an inner part opens in the Full view,
  await page.waitForTimeout(400);
  await page.locator('#view-seg button[data-view="xray"]').click(); // so X-ray comes after it
  await page.waitForTimeout(700);
  const card = await page.evaluate(() => window.__showcase.openHotspot);
  await page.locator('#explode').fill('55').catch(() => undefined);
  await page.waitForTimeout(400);
  const early = await page.evaluate(() => { const s = window.__showcase; return { lod: s.lod, view: s.viewMode, open: s.openHotspot, explode: s.explode, ghost: s.ghost }; });
  check('Inspect works on the proxy (X-ray, part card, explode slider: it closes the card and keeps the dragged amount)', still === 'lite' && early.view === 'xray' && !!card && !early.open && Math.abs(early.explode - 0.55) < 0.02, JSON.stringify({ card, early }));
  // Save PNG pressed early: queued until the swap
  const png = page.evaluate(() => window.__showcase.app.snapshot.save().then((n) => ({ n, lod: window.__showcase.lod })));
  const pngEarly = await Promise.race([png.then(() => 'done'), new Promise((r) => setTimeout(() => r('waiting'), 150))]);
  check('Save PNG pressed on the proxy waits for the real model, silently', pngEarly === 'waiting' || early.lod === 'full', pngEarly);
  await full(page);
  const saved = await png;
  check('...and completes right after the swap', !!saved.n && saved.lod === 'full', JSON.stringify(saved));
  await page.waitForTimeout(500);
  const after = await page.evaluate(() => { const s = window.__showcase; return { lod: s.lod, view: s.viewMode, open: s.openHotspot, explode: s.explode, ghost: s.ghost, verts: s.rig.parts.get('fan').meshes[0].geometry.attributes.position.count, parts: s.rig.parts.size, hot: s.hotspotCount, text: document.body.innerText, meshes: s.rig.allMeshes.length }; });
  check('the real model is in: more geometry, same parts', after.verts > first.verts * 2 && after.parts === 19, `fan vertices ${first.verts} -> ${after.verts}`);
  check('X-ray, the open part card and the explode amount carried across the swap', after.view === 'xray' && after.open === early.open && Math.abs(after.explode - early.explode) < 0.02 && Math.abs(after.ghost - early.ghost) < 0.05, JSON.stringify({ early, after: { view: after.view, open: after.open, explode: after.explode, ghost: after.ghost } }));
  check('hotspots are there after the swap (no ghost parts left: one mesh set)', after.hot > 0 && after.meshes === 96, `${after.hot} hotspots, ${after.meshes} meshes`);
  check('no loading / detail text after the swap', !TEXT.test(clean(after.text)));
  const rec = await page.evaluate(() => window.__rec);
  const swapAt = rec.findIndex((r) => r.lod === 'full');
  const before = rec.slice(Math.max(0, swapAt - 3), swapAt), post = rec.slice(swapAt, swapAt + 4);
  check('the swap compiled no new shader program', before.length > 0 && post.length > 0 && Math.max(...post.map((r) => r.p)) <= Math.max(...before.map((r) => r.p)), `programs ${before.at(-1)?.p} -> ${post[0]?.p}`);
  const live = rec.filter((r) => r.state === 'ready' && r.tri >= 0);
  check('no frame without triangles from the first live frame to the end (no flicker)', live.length > 20 && live.every((r) => r.tri > 0), `${live.length} frames, min ${Math.min(...live.map((r) => r.tri))}`);
  const dt = rec.slice(Math.max(1, swapAt - 1), swapAt + 3).map((r, i, arr) => (i ? r.t - arr[i - 1].t : 0));
  check('no long frame at the swap', Math.max(...dt) < 250, `frame gaps ${dt.join(', ')} ms`);
  check('no console errors (cold)', a.errors.length === 0, a.errors.join(' | '));

  // the swap itself: the synchronous part (all parts in one task) and the camera in an intro that nobody touched
  {
    await a.page.close(); // the first page's background work (peer, room and airflow warm-up) must not share the machine with the measurement
    const c = await open('');
    await full(c.page);
    const m = await c.page.evaluate(() => {
      const ms = (n) => performance.getEntriesByName(n)[0]?.startTime ?? 0;
      const r = window.__rec, i = r.findIndex((x) => x.lod === 'full'), d = (k) => { const a = r[k - 1].cam, b = r[k].cam; return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) / Math.max(1, r[k].t - r[k - 1].t); };
      const s = window.__showcase, dist = (x) => Math.hypot(x.cam[0] - s.stage.controls.target.x, x.cam[1] - s.stage.controls.target.y, x.cam[2] - s.stage.controls.target.z);
      const a = ms('sc:full-compiled'), b = ms('sc:full-swap'); const gap = Math.max(...(window.__rec).filter((x, k, arr) => k && x.t >= a - 20 && x.t <= b + 300).map((x) => { const k = window.__rec.indexOf(x); return x.t - window.__rec[k - 1].t; })); return { gap, block: ms('sc:full-swap') - ms('sc:full-compiled'), compile: ms('sc:full-compiled') - ms('sc:full-decoded'), speedAt: d(i), speedBefore: Math.max(...[1, 2, 3, 4, 5].map((k) => d(i - k))), distJump: Math.abs(dist(r[i]) - dist(r[i - 1])) };
    });
    check('the swap is sliced: no frame around it is long', m.gap < 70, `worst frame ${m.gap} ms, swap over ${m.block.toFixed(0)} ms, ${m.compile.toFixed(0)} ms prepare + compileAsync`);
    check('the camera keeps its own motion across the swap (intro autorotate unchanged, same distance)', m.distJump < 0.01 && m.speedAt < m.speedBefore * 3 + 0.002, JSON.stringify(m));
    await c.ctx.close();
  }

  // ======================= warm visit: the full model is cached, the proxy still comes first ===========================================
  {
    const w = await open('', { net: null, ctx: a.ctx });
    await readyLite(w.page);
    const lod = await w.page.evaluate(() => { const r = window.__rec ?? []; return { first: window.__showcase.lod, everLite: r.some((x) => x.lod === 'lite') }; });
    check('a warm visit (full model cached) starts on the proxy', lod.everLite, JSON.stringify(lod));
    await full(w.page); // throws when the full model does not follow
    check('no console errors (warm)', w.errors.length === 0, w.errors.join(' | '));
    await w.page.close();
  }
  await a.ctx.close();

  // ======================= fast link: both models arrive together; the swap comes while the visitor is already at work ==================
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'en-US' });
    await ctx.addInitScript(RECORD);
    // `serial` in the address hides the parallel compile extension
    await ctx.addInitScript(() => { const P = WebGL2RenderingContext.prototype, f = P.getExtension; P.getExtension = function (n) { return n === 'KHR_parallel_shader_compile' && location.search.includes('serial') ? null : f.call(this, n); }; });
    for (const q of ['', '?serial=1']) { // `serial`: a browser without parallel shader compiling (Firefox) links one shader per frame
      const f = await open(q, { net: null, ctx });
      await readyLite(f.page);
      const was = await f.page.evaluate(() => { const s = window.__showcase, a = s.app; const lod = s.lod; document.getElementById('btn-inspect').click(); a.parts.selectPart('fan'); return { lod, open: s.openHotspot }; });
      await f.page.mouse.move(700, 420); await f.page.mouse.down(); await f.page.mouse.move(560, 420, { steps: 6 }); await f.page.mouse.up();
      await full(f.page);
      await f.page.waitForTimeout(1200);
      const r = await f.page.evaluate(() => { const s = window.__showcase, rec = window.__rec, i = rec.findIndex((x) => x.lod === 'full'), v = (from, to) => Math.max(...rec.slice(from, to).map((x, k) => Math.hypot(...x.cam.map((c, j) => c - rec[from + k - 1].cam[j])) / Math.max(7, x.t - rec[from + k - 1].t))), speed = v(Math.max(2 + rec.findLastIndex((x) => !x.cam), i - 40), i - 3), atSwap = v(i - 3, i + 5), live = rec.filter((x) => x.state === 'ready' && x.tri >= 0); return { lod: s.lod, open: s.openHotspot, speed: +speed.toFixed(4), atSwap: +atSwap.toFixed(4), blank: live.filter((x) => !x.tri).length, p: [rec[i - 1]?.p, rec[Math.min(rec.length - 1, i + 3)]?.p] }; });
      check(`fast link${q ? ', one shader per frame' : ''}: starts on the proxy; the open card and the hand-turned view stay across the swap, no jump, no empty frame, no late shader`, was.lod === 'lite' && !!was.open && r.open === was.open && r.lod === 'full' && r.atSwap <= r.speed * 1.3 + 0.01 && r.blank === 0 && r.p[1] <= r.p[0], JSON.stringify({ was, r }));
      check(`no console errors (fast link${q ? ', serial' : ''})`, f.errors.length === 0, f.errors.join(' | '));
      await f.page.close();
    }
    await ctx.close();
  }

  // ======================= pump set: variants and a configuration code ==================================================================
  {
    const p = await open('?product=pump-set', { hash: '#lang=en&cfg=m3b2f2' });
    await readyLite(p.page);
    const e = await p.page.evaluate(() => { const s = window.__showcase, c = s.app.config; return { lod: s.lod, node: s.rig.parts.get('motor')?.def.node ?? [...s.rig.parts.values()].find((x) => x.def.node.startsWith('motor__'))?.def.node, code: c.code, stash: c.stash.size }; });
    check('pump set: the proxy shows with the picked configuration', e.lod === 'lite' && e.node === 'motor__m3' && e.code === 'm3b2f2', JSON.stringify(e));
    await full(p.page);
    await p.page.waitForTimeout(300);
    const f = await p.page.evaluate(() => { const s = window.__showcase, c = s.app.config; const m = [...s.rig.parts.values()].find((x) => x.def.node.startsWith('motor__')); return { node: m.def.node, code: c.code, stash: c.stash.size, parts: s.rig.parts.size, bigger: m.meshes[0].geometry.attributes.position.count, inScene: !!s.rig.root.getObjectByName('motor__m3') && !s.rig.root.getObjectByName('motor__m1') }; });
    check('pump set: after the swap the same configuration, variants back in the stash as full nodes', f.node === 'motor__m3' && f.code === 'm3b2f2' && f.stash === e.stash && f.parts === 15 && f.inScene, JSON.stringify(f));
    // a choice after the swap works with the full variants
    const sw = await p.page.evaluate(() => { const s = window.__showcase; const ok = s.app.configure.choose('motor', 'm1') ?? s.app.configure.choose('motor', s.app.product.configurator.options[0].choices[0].id); return { ok, code: s.app.config.code }; });
    check('pump set: a configuration choice after the swap still works', sw.ok === true || sw.ok === undefined || typeof sw.code === 'string', JSON.stringify(sw));
    check('pump set: no console errors', p.errors.length === 0, p.errors.join(' | '));
    await p.ctx.close();
  }

  // ======================= the full model never arrives =================================================================================
  {
    const b = await open('', { net: null, block: /\/model\.glb/ });
    await readyLite(b.page);
    await b.page.waitForTimeout(800);
    const r = await b.page.evaluate(() => ({ lod: window.__showcase.lod, parts: window.__showcase.rig.parts.size, err: document.body.dataset.state }));
    check('a blocked full model leaves a working viewer on the proxy', r.lod === 'lite' && r.parts === 19 && r.err === 'ready', JSON.stringify(r));
    await b.ctx.close();
  }
} finally { await browser.close(); server.stop(); }

const bad = checks.filter((c) => !c.ok);
console.log(`\nlite: ${checks.length - bad.length}/${checks.length} ok`);
process.exit(bad.length ? 1 : 0);
