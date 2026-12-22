// How much of the machine is really visible in the rooms, from every camera a visitor can reach.
//   node scripts/room-view.mjs [out dir]     DIST_DIR=<build> ROOMS=hangar,factory SIZES=1440x900,390x844 STATES=closed,off,exploded,card
// For a grid of 24 azimuths x 4 heights x 2 distances it holds the camera there, lets the stage apply its own limits, runs the room's frame steps until
// they settle, and compares four pictures: with and without the machine, with and without the room. Visible = pixels the machine changes in the
// full picture / pixels it covers with the room hidden. Prints minimum, 5 % and mean per case, saves the worst pictures, then replays three real drags.
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';
import { serveDist } from './serve.mjs';

const out = process.argv[2] ?? 'test-results/room-view';
mkdirSync(out, { recursive: true });
const list = (k, d) => (process.env[k] ?? d).split(',');
const SIZES = list('SIZES', '1440x900,390x844,844x390,768x1024').map((s) => s.split('x').map(Number)), STATES = list('STATES', 'closed,off,exploded,card');
const ROOMS = { hangar: '', factory: '?product=pump-set' }, FAST = +(process.env.AZ ?? 24);

/** In the page: puts the camera at azimuth / height / distance and measures. */
const probe = ({ az, h, k, state }) => {
  const s = window.__showcase, { stage, rig } = s, { camera, controls, renderer, scene } = stage;
  const root = rig.root ?? [...rig.parts.values()][0].obj.parent, room = scene.children.find((c) => /^environment-(hangar|factory)$/.test(c.name));
  const V = camera.position.constructor, t = (window.__t ??= controls.target.clone()), d0 = (window.__d ??= camera.position.distanceTo(t));
  const real = renderer.render, el = h * Math.PI / 180, a = az * Math.PI / 180, d = d0 * k;
  stage.hold(new V(Math.sin(a) * Math.cos(el), Math.sin(el), Math.cos(a) * Math.cos(el)).multiplyScalar(d).add(t), t.clone(), state === 'card' || k !== 1);
  renderer.render = () => {};
  for (let i = 0; i < 24; i++) { stage.render(0.05); s.app.bus.emit('frame', { dt: 0.05, now: performance.now() }); }
  delete renderer.render; if (renderer.render !== real) renderer.render = real;
  camera.updateMatrixWorld();
  const gl = renderer.getContext(), W = gl.drawingBufferWidth, H = gl.drawingBufferHeight;
  const shot = (m, r) => { const mv = root.visible, rv = room.visible; root.visible = m; room.visible = r && rv; renderer.render(scene, camera); const px = new Uint8Array(W * H * 4); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px); root.visible = mv; room.visible = rv; return px; };
  const A = shot(true, true), B = shot(false, true), C = shot(true, false), D = shot(false, false);
  let own = 0, seen = 0;
  const differs = (p, q, i, n) => Math.abs(p[i] - q[i]) + Math.abs(p[i + 1] - q[i + 1]) + Math.abs(p[i + 2] - q[i + 2]) + (n ? Math.abs(p[i + 3] - q[i + 3]) : 0) > 4;
  for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) { const i = (y * W + x) * 4; if (differs(C, D, i, true)) { own++; if (differs(A, B, i, false)) seen++; } }
  const p = camera.position;
  return { az, h, k, share: own ? seen / own : 0, area: own / (W * H / 4), p: [p.x, p.y, p.z].map((v) => +v.toFixed(2)) };
};

const server = await serveDist();
const browser = await chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const quit = async () => { await browser.close().catch(() => {}); server.stop(); };
process.on('SIGINT', () => void quit().then(() => process.exit(1))); process.on('SIGTERM', () => void quit().then(() => process.exit(1)));
const problems = [];
let low = 1;
try {
  const open = async (room, w, h) => {
    const touch = w < 1000, ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch, deviceScaleFactor: 1 }), page = await ctx.newPage();
    page.on('pageerror', (e) => problems.push(String(e))); page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
    await page.goto(`${server.url}${ROOMS[room]}#env=${room}&explode=0&airflow=0`);
    await page.waitForFunction((r) => window.__showcase?.environment?.current === r && window.__showcase.environment.roomVisibility > 0.99 && window.__showcase.lod === 'full' && !window.__showcase.busy, room, { timeout: 60000 });
    await page.evaluate(() => { const s = window.__showcase; s.rig.setViewMode('normal', true); s.rig.playing = false; });
    await page.waitForTimeout(1500);
    return page;
  };
  const cases = Object.keys(ROOMS).filter((r) => list('ROOMS', 'hangar,factory').includes(r)).flatMap((room) => SIZES.map((s) => [room, ...s]));
  const run = async ([room, w, h]) => {
    const page = await open(room, w, h), name = `${room}-${w}x${h}`;
    await page.screenshot({ path: `${out}/${name}-open.png` });
    for (const state of STATES) {
      await page.evaluate(async (st) => {
        const s = window.__showcase; window.__t = window.__d = undefined;
        s.rig.setViewMode(st === 'off' ? 'casingoff' : 'normal', true);
        const sl = document.getElementById('explode'); sl.value = st === 'exploded' ? 100 : 0; sl.dispatchEvent(new Event('input', { bubbles: true })); sl.dispatchEvent(new Event('change', { bubbles: true }));
        if (st === 'card') void s.hotspots.open(s.hotspots.ids()[2]); else void s.stage.resetView(true);
      }, state);
      await page.waitForFunction(() => !window.__showcase.busy).catch(() => {}); await page.waitForTimeout(1500);
      const rows = [];
      for (const k of state === 'card' ? [1] : [1, 1.8]) for (const e of [3, 22, 48, 78]) for (let i = 0; i < FAST; i++) rows.push(await page.evaluate(probe, { az: (i * 360) / FAST, h: e, k, state }));
      rows.sort((a, b) => a.share - b.share);
      low = Math.min(low, rows[0].share);
      const pct = (v) => `${(v * 100).toFixed(1)} %`;
      console.log(`${name} ${state}: min ${pct(rows[0].share)}, 5th pct ${pct(rows[Math.floor(rows.length * 0.05)].share)}, mean ${pct(rows.reduce((n, r) => n + r.share, 0) / rows.length)}, under 60 %: ${rows.filter((r) => r.share < 0.6).length}/${rows.length}, smallest in frame ${pct(Math.min(...rows.map((r) => r.area)))}`);
      for (const r of rows.slice(0, 3)) console.log(`   ${pct(r.share)} az ${r.az} h ${r.h} x${r.k} at ${r.p}`);
      for (const [n, r] of rows.slice(0, 2).entries()) { await page.evaluate(probe, { ...r, state }); await page.waitForTimeout(400); await page.screenshot({ path: `${out}/${name}-${state}-worst${n}.png` }); }
    }
    await page.context().close();
  };
  const queue = process.env.DRAGS === 'only' ? [] : [...cases];
  await Promise.all([0, 1, 2].map(async () => { while (queue.length) await run(queue.shift()); }));

  // the blind visitor's drags, by the real mouse; the largest step the camera takes between two frames of a drag (a jerk) is printed too
  const drags = { wing: ['hangar', [700, 700, 600, 700], [700, 700, 600, 700], [700, 700, 600, 700]], above: ['hangar', [560, 650, 300, 720], [560, 650, 300, 720], [700, 650, 700, 740]], phone: ['hangar', [300, 600, 220, 600], [300, 600, 180, 600], [300, 600, 180, 600]], standby: ['factory', [700, 740, 500, 740], [700, 740, 500, 740], [700, 740, 600, 740]] };
  for (const [name, [room, ...seq]] of Object.entries(drags)) {
    const page = await (name === 'phone' ? open(room, 390, 844) : open(room, 1440, 900));
    for (const [i, [x, y, x2, y2]] of seq.entries()) {
      await page.evaluate(() => { const c = window.__showcase.stage.camera.position; window.__path = []; const go = () => { if (!window.__path) return; window.__path.push(c.toArray()); requestAnimationFrame(go); }; go(); });
      await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x2, y2, { steps: 24 }); await page.mouse.up(); await page.waitForTimeout(1600);
      const jerk = await page.evaluate(() => { const p = window.__path; window.__path = undefined; const st = p.slice(1).map((q, j) => Math.hypot(q[0] - p[j][0], q[1] - p[j][1], q[2] - p[j][2])); return Math.max(...st) / Math.hypot(...p[0]); });
      await page.screenshot({ path: `${out}/drag-${name}-${i + 1}.png` });
      console.log(`drag ${name} ${i + 1}: largest step ${(jerk * 100).toFixed(1)} % of the distance`);
    }
    await page.context().close();
  }
} finally { await quit(); }
if (problems.length) console.log('page problems:', [...new Set(problems)].slice(0, 5));
console.log(`lowest visible share: ${(low * 100).toFixed(1)} %`);
process.exit(low < +(process.env.MIN ?? 0) || problems.length ? 1 : 0);
