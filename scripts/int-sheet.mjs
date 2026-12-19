// Review sheet of the merged build (speed + flow + factory): desktop 1440x900 and phone 390x844 frames and one contact sheet, on the built site.
// Usage: node scripts/int-sheet.mjs [outDir]   (run `npm run build` first)
import { chromium } from 'playwright';
import sharp from 'sharp';
import { mkdirSync } from 'node:fs';
import { serveDist } from './serve.mjs';

const out = process.argv[2] ?? 'C:/Users/ugury/Documents/Projects/machine-showcase-assets/v2-research/int';
mkdirSync(out, { recursive: true });
const server = await serveDist();
let browser;
const ready = (p) => p.waitForFunction(() => document.body.dataset.state === 'ready' && window.__showcase?.triangles > 0, null, { timeout: 60000 });
const S = (p, fn) => p.evaluate(fn);
const shots = [];
try {
  browser = await chromium.launch({ channel: 'chromium', headless: true, args: [(process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=metal'), '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
  for (const [dev, vp, mobile] of [['desktop', { width: 1440, height: 900 }, false], ['phone', { width: 390, height: 844 }, true]]) {
    const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile, locale: 'en-US' });
    const errors = [];
    const open = async (q, hash) => {
      const page = await ctx.newPage();
      page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
      page.on('pageerror', (e) => errors.push(String(e)));
      await page.goto(`${server.url}${q}#lang=en${hash ? `&${hash}` : ''}`, { waitUntil: 'domcontentloaded', timeout: 90000 });
      await ready(page);
      return page;
    };
    const snap = async (page, name, label) => {
      const f = `${out}/${dev}-${name}.png`;
      await page.screenshot({ path: f });
      shots.push({ f, label: `${dev}: ${label}`, dev });
    };
    // 1 turbofan intro
    let page = await open('', '');
    await page.waitForTimeout(2500);
    await snap(page, '1-turbofan-intro', 'turbofan intro');
    await page.close();
    // 2 turbofan in the Hangar, takeoff airflow
    page = await open('', 'view=normal&env=hangar&airflow=1');
    await page.waitForFunction(() => window.__showcase.app.environment.current === 'hangar' && window.__showcase.app.environment.roomVisibility > 0.99, null, { timeout: 40000 });
    await S(page, () => { const a = window.__showcase.app; a.rig.playing = true; a.regimes.set('takeoff', true); });
    await page.waitForTimeout(4200);
    await snap(page, '2-turbofan-hangar-takeoff', 'turbofan, Hangar, takeoff airflow');
    await page.close();
    // 3 pump studio, water flow and ghost stubs
    page = await open('?product=pump-set', 'view=normal&airflow=1');
    await page.waitForTimeout(3800);
    await snap(page, '3-pump-studio-water', 'pump, Studio, water flow + ghost stubs');
    // 4 / 5 factory normal and x-ray (the same page: Studio -> Factory live)
    await S(page, () => { void window.__showcase.app.environment.set('factory'); });
    await page.waitForFunction(() => window.__showcase.app.environment.roomVisibility > 0.99, null, { timeout: 40000 });
    await page.waitForTimeout(3500);
    await snap(page, '4-pump-factory-normal', 'pump, Factory, water in the real pipes (Normal)');
    // legend vs worker at this size, EN then TR (the longer labels)
    for (const lang of ['tr', 'en']) {
      await page.locator(`#controls .lang button[data-lang="${lang}"]`).click().catch(() => {});
      await page.waitForTimeout(900);
      const ov = await S(page, () => {
        const l = document.getElementById('airflow-legend').getBoundingClientRect();
        const { stage } = window.__showcase, fig = stage.scene.getObjectByName('factory-figure');
        fig.geometry.computeBoundingBox();
        const bb = fig.geometry.boundingBox, pts = [];
        for (const x of [bb.min.x, bb.max.x]) for (const y of [bb.min.y, bb.max.y]) for (const z of [bb.min.z, bb.max.z]) {
          const v = fig.localToWorld(new (stage.camera.position.constructor)(x, y, z)).project(stage.camera);
          pts.push([(v.x + 1) / 2 * innerWidth, (1 - v.y) / 2 * innerHeight]);
        }
        const r = { l: Math.min(...pts.map((p) => p[0])), r: Math.max(...pts.map((p) => p[0])), t: Math.min(...pts.map((p) => p[1])), b: Math.max(...pts.map((p) => p[1])) };
        return { legend: [l.left, l.top, l.right, l.bottom].map(Math.round), worker: [r.l, r.t, r.r, r.b].map(Math.round), overlap: l.left < r.r && l.right > r.l && l.top < r.b && l.bottom > r.t && fig.visible };
      });
      console.log(dev, lang, 'legend/worker', JSON.stringify(ov));
      if (lang === 'tr') await snap(page, '4b-pump-factory-normal-tr', 'pump, Factory, Normal, TR legend');
    }
    await S(page, () => window.__showcase.app.rig.setViewMode('xray', true));
    await page.waitForTimeout(3000);
    await snap(page, '5-pump-factory-xray', 'pump, Factory, X-ray');
    await S(page, () => window.__showcase.app.rig.setViewMode('normal', true));
    // 6 worker close-up
    await S(page, () => {
      const { stage } = window.__showcase, a = window.__showcase.app;
      a.airflow.set(false);
      const fig = stage.scene.getObjectByName('factory-figure');
      const b = new (stage.camera.position.constructor)().setFromMatrixPosition(fig.matrixWorld);
      fig.geometry.computeBoundingBox();
      const c = fig.geometry.boundingBox.getCenter(b.clone()).applyMatrix4(fig.matrixWorld);
      stage.controls.target.set(c.x, c.y + 0.25, c.z);
      stage.camera.position.set(c.x + 0.75, c.y + 0.3, c.z + 1.6);
      stage.controls.update();
    });
    await page.waitForTimeout(1500);
    await snap(page, '6-pump-worker', 'pump worker close-up');
    await page.close();
    // 7 the soft switch mid-crossfade (the fade is stretched so the frame can be caught): turbofan in the Hangar -> pump set
    if (!mobile) {
      page = await open('', 'view=normal&env=hangar');
      await page.waitForFunction(() => document.querySelector('iframe[name="sc-peer"]')?.contentWindow?.__scPeerApp?.ready(), null, { timeout: 40000 });
      await page.evaluate(() => { document.querySelector('iframe[name="sc-peer"]').style.transitionDuration = '1600ms'; });
      await page.evaluate(() => document.getElementById('btn-product').click());
      await page.locator('.pmenu-item[data-product="pump-set"]').click();
      await page.waitForTimeout(700);
      await snap(page, '7-switch-mid-crossfade', 'soft switch mid-crossfade (Hangar -> pump)');
      await page.close();
    }
    console.log(dev, 'console errors:', errors.length, errors.slice(0, 3));
    await ctx.close();
  }
  // contact sheet: desktop 4 x 2 at 640 wide (7 frames), phones 6 at 213 wide
  const label = (t, w) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="22"><rect width="100%" height="100%" fill="#111"/><text x="6" y="15" font-family="Arial" font-size="12" fill="#ddd">${t.replace(/&/g, '&amp;')}</text></svg>`);
  const tile = async (s, w) => sharp(s.f).resize({ width: w }).toBuffer().then(async (b) => { const m = await sharp(b).metadata(); return { b, h: m.height + 22, s }; });
  const d = await Promise.all(shots.filter((x) => x.dev === 'desktop').map((s) => tile(s, 640)));
  const p = await Promise.all(shots.filter((x) => x.dev === 'phone').map((s) => tile(s, 213)));
  const colsD = 2, rowH = Math.max(...d.map((t) => t.h)), rowsD = Math.ceil(d.length / colsD);
  const pH = Math.max(...p.map((t) => t.h));
  const W = 640 * colsD + 10, H = rowH * rowsD + pH + 10;
  const comps = [];
  d.forEach((t, i) => { const x = (i % colsD) * 640 + (i % colsD ? 10 : 0), y = Math.floor(i / colsD) * rowH; comps.push({ input: label(t.s.label, 640), left: x, top: y }, { input: t.b, left: x, top: y + 22 }); });
  p.forEach((t, i) => { const x = i * 215, y = rowH * rowsD + 10; comps.push({ input: label(t.s.label.replace('phone: ', ''), 213), left: x, top: y }, { input: t.b, left: x, top: y + 22 }); });
  await sharp({ create: { width: Math.max(W, 215 * p.length), height: H, channels: 3, background: '#000' } }).composite(comps).png().toFile(`${out}/sheet.png`);
  console.log(`sheet: ${out}/sheet.png (${shots.length} frames)`);
} finally {
  await browser?.close();
  server.stop();
}
