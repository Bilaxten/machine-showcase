// Camera check over EVERY focus path (not part of ./t fast, ~3-4 min): for each hotspot, open it by its dot, its
// parts-list row, its tour step and a double-click (desktop) / double-tap (phone) on its part, and reset from it.
// A per-frame recorder keeps the camera distance and pose: the distance must change monotonically (one move, never
// in-then-out) and nothing may move the camera after the move has landed. Run after `npm run build`:
//   node scripts/camera-matrix.mjs [desktop,mobile] [dot,row,tour,dbl]   (reset runs with dot)
import { chromium } from 'playwright';
import { serveDist } from './serve.mjs';
const only = process.argv[2]?.split(',');
const wayOnly = process.argv[3]?.split(',');
// 60 Hz requestAnimationFrame, as in smoke.mjs (headless runs unthrottled with --disable-frame-rate-limit)
const PACE_60 = () => { const raf = window.requestAnimationFrame.bind(window); const queue = new Map(); let id = 0, last = 0, pending = false; const pump = (t) => { if (t - last < 15.5) { raf(pump); return; } last = t; pending = false; const due = [...queue.values()]; queue.clear(); for (const cb of due) { try { cb(t); } catch (e) { setTimeout(() => { throw e; }); } } }; window.requestAnimationFrame = (cb) => { queue.set(++id, cb); if (!pending) { pending = true; raf(pump); } return id; }; window.cancelAnimationFrame = (k) => { queue.delete(k); }; };
const server = await serveDist();
const b = await chromium.launch({ channel: 'chromium', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio', '--disable-frame-rate-limit'] });
let bad = 0, n = 0;
try {
  for (const [dev, opts] of [['desktop', { viewport: { width: 1440, height: 900 } }], ['mobile', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }]]) {
    if (only && !only.includes(dev)) continue;
    const ctx = await b.newContext(opts); await ctx.addInitScript(PACE_60);
    const p = await ctx.newPage();
    p.on('pageerror', (e) => console.log('PAGEERR', String(e))); p.on('crash', () => console.log('CRASH')); p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('CONSOLE', m.text().slice(0, 200)); }); b.on('disconnected', () => console.log('BROWSER DISCONNECTED')); p.on('close', () => console.log('CLOSED')); p.on('popup', (q) => console.log('POPUP', q.url()));
    await p.goto(server.url);
    await p.waitForFunction(() => document.body.dataset.state === 'ready', null, { timeout: 20000 });
    await p.locator('#btn-inspect').click();
    await p.waitForFunction(() => !window.__showcase.busy); await p.waitForTimeout(600);
    await p.evaluate(() => {
      window.__rec = () => new Promise((res) => {
        const { stage } = window.__showcase; const d = [], tg = []; let after = 0, landed = null, drift = 0, seen = false;
        const t0 = performance.now();
        const f = (now) => {
          const pos = stage.camera.position.clone(), tgt = stage.controls.target.clone();
          d.push(pos.distanceTo(tgt));
          if (window.__showcase.busy) seen = true; // a double-tap starts its move a few frames late: land only after the move was seen
          if (seen && !window.__showcase.busy) { if (!landed) landed = { pos, tgt }; after++; drift = Math.max(drift, pos.distanceTo(landed.pos), tgt.distanceTo(landed.tgt)); }
          if (now - t0 < 6000 && after < 60) requestAnimationFrame(f); else res({ d, drift, frames: d.length });
        };
        requestAnimationFrame(f);
      });
    });
    const hs = await p.evaluate(() => window.__showcase.hotspots.ids());
    const tourIds = await p.evaluate(() => window.__showcase.tourHotspots);
    const reset = async () => { await p.evaluate(() => { const sc = window.__showcase; if (sc.tour.state !== 'idle') sc.tourStop(); sc.hotspots.close(); sc.rig.setViewMode('normal', true); sc.rig.cancelExplode(); sc.rig.setExplode(0); }); await p.keyboard.press('r'); await p.waitForFunction(() => !window.__showcase.busy); await p.waitForTimeout(500); };
    const judge = (name, r) => {
      const d = r.d; let dir = 0, flips = 0; for (let i = 1; i < d.length; i++) { const x = d[i] - d[i - 1]; if (Math.abs(x) < 0.002 * d[i]) continue; const s = Math.sign(x); if (dir && s !== dir) flips++; dir = s; }
      const ok = flips === 0 && r.drift < 1e-3 && d.length > 8; n++; if (!ok) bad++;
      console.log(`${ok ? 'ok  ' : 'BAD '} ${dev} ${name}: flips ${flips}, drift after landing ${r.drift.toExponential(1)}, ${d[0].toFixed(2)} -> ${d.at(-1).toFixed(2)} (${r.frames} fr)${ok ? '' : ' path ' + d.filter((_, i) => i % 5 === 0).map((x) => x.toFixed(2)).join(' ')}`);
    };
    for (const id of hs) {
      const ways = {
        dot: () => p.evaluate((i) => window.__showcase.hotspots.open(i), id),
        row: () => p.evaluate((i) => { const btns = [...document.querySelectorAll('#part-list .cat-main')]; btns[window.__showcase.hotspots.ids().indexOf(i)].click(); }, id),
        tour: () => p.evaluate((k) => window.__showcase.tourStart(k), tourIds.indexOf(id)),
        dbl: 'dbl',
      };
      for (const [way, go] of Object.entries(ways)) {
        if (wayOnly && !wayOnly.includes(way)) continue;
        await reset();
        if (way === 'tour' && tourIds.indexOf(id) < 0) continue;
        if (go === 'dbl') {
          await p.evaluate(() => { window.__showcase.rig.setViewMode('casingoff', true); window.__showcase.hotspots.visible = false; }); // a tap next to a dot lands on the dot (touch adjustment)
          await p.waitForTimeout(150);
          const pt = await p.evaluate((hid) => { const sc = window.__showcase; const part = sc.hotspots.spots.find((s) => s.def.id === hid).def.part; const m = sc.modelRect(); for (let y = m.t; y < m.b; y += 4) for (let x = m.l; x < m.r; x += 4) if (sc.partAt(x, y) === part && document.elementFromPoint(x, y)?.tagName === 'CANVAS') return { x, y }; return null; }, id);
          if (!pt) { console.log(`skip ${dev} ${id} dbl: part not pickable`); continue; }
          const rec = p.evaluate(() => window.__rec());
          if (dev === 'mobile') { await p.touchscreen.tap(pt.x, pt.y); await p.waitForTimeout(60); await p.touchscreen.tap(pt.x, pt.y); } else await p.mouse.dblclick(pt.x, pt.y);
          judge(`${id} by ${dev === 'mobile' ? 'double-tap' : 'double-click'}`, await rec);
          await p.evaluate(() => { window.__showcase.hotspots.visible = true; });
        } else {
          const rec = p.evaluate(() => window.__rec());
          await go();
          judge(`${id} by ${way}`, await rec);
          if (way === 'dot') { const rec2 = p.evaluate(() => window.__rec()); await p.keyboard.press('r'); judge(`reset from ${id}`, await rec2); }
        }
      }
    }
    await ctx.close();
  }
} finally { await b.close(); server.stop(); }
console.log(`\n${n - bad}/${n} camera moves clean`);
process.exit(bad ? 1 : 0);
