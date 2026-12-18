// Smoke test of the second product (`?product=pump-set`) on the built site: it loads without console errors, explode and the
// information cards work, the dimension lines show, a configuration code (#cfg=) swaps the variant nodes and the paint, and the
// turbofan is still the default product, unchanged. Run `npm run build` first (`./t fast` does both).
import { chromium } from 'playwright';
import { serveDist } from './serve.mjs';

const checks = [];
const check = (name, ok, detail = '') => { checks.push({ name, ok }); console.log(`${ok ? 'ok  ' : 'FAIL'} product2: ${name}${detail ? ` (${detail})` : ''}`); };
const server = await serveDist();
const browser = await chromium.launch({ channel: 'chromium', headless: true, args: [process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  const S = (fn, arg) => page.evaluate(fn, arg);
  const open = async (query, hash = '') => {
    await page.goto('about:blank'); // a hash-only change would not reload the page
    await page.goto(`${server.url}${query}#lang=en${hash ? `&${hash}` : ''}`);
    await page.waitForFunction(() => document.body.dataset.state === 'ready' && window.__showcase?.triangles > 0, null, { timeout: 40000 });
  };
  const idle = () => page.waitForFunction(() => !window.__showcase.busy, null, { timeout: 15000 }).catch(() => {});

  await open('?product=pump-set');
  check('?product=pump-set loads: title and part count', (await S(() => document.getElementById('title').textContent)) === 'Centrifugal pump set' && (await S(() => window.__showcase.rig.parts.size)) === 15);
  check('default configuration: 7.5 kW motor node, no cfg in the hash', (await S(() => window.__showcase.rig.parts.get('motor').obj.name)) === 'motor__m2' && !(await S(() => location.hash.includes('cfg'))));

  await page.locator('#btn-inspect').click();
  await idle();
  await page.locator('#explode').fill('100');
  await idle();
  check('explode moves the parts along the shaft axis (amount 1: motor back, volute forward, base frame stays)', (await S(() => window.__showcase.explode)) > 0.99 && (await S(() => { const r = window.__showcase.rig; return r.parts.get('volute_casing').obj.position.x - r.parts.get('motor').obj.position.x; })) > 0.7);
  await page.locator('#explode').fill('0');
  await idle();
  check('assemble returns to 0', (await S(() => window.__showcase.explode)) < 0.01);

  await S(() => window.__showcase.app.hotspots.open('impeller'));
  await idle();
  check('information card opens for the impeller (card text, counted spec)', (await S(() => window.__showcase.openHotspot)) === 'impeller' && /impeller/i.test(await S(() => document.getElementById('hs-panel')?.textContent ?? '')) && /Impeller vanes/.test(await S(() => document.getElementById('hs-panel')?.textContent ?? '')));
  await page.keyboard.press('Escape');

  await page.keyboard.press('m');
  await page.waitForTimeout(500);
  check('dimension lines show 3 labels with the model caption', (await S(() => document.querySelectorAll('#dims .dim-label').length)) === 3 && /Nominal size of this 3D model/.test(await S(() => document.getElementById('dims-caption').textContent)));
  check('no console errors on the pump set', errors.length === 0, errors.join(' | ').slice(0, 300));

  await open('?product=pump-set', 'cfg=m3b2f2');
  const cfg = await S(() => ({ node: window.__showcase.rig.parts.get('motor').obj.name, base: window.__showcase.rig.parts.get('base_frame').obj.name, cfg: window.__showcase.app.config, parts: window.__showcase.rig.parts.size, ids: [...window.__showcase.rig.parts.values()].map((p) => p.obj.name) }));
  check('#cfg=m3b2f2 picks the 11 kW motor and the skid, green paint', cfg.node === 'motor__m3' && cfg.base === 'base_frame__b2' && cfg.cfg?.choices.finish === 'green' && cfg.cfg?.code === 'm3b2f2' && cfg.parts === 15, JSON.stringify(cfg.cfg));
  check('variant nodes that were not picked are gone from the scene', await S(() => { const names = []; window.__showcase.stage.scene.traverse((o) => names.push(o.name)); return !names.includes('motor__m1') && !names.includes('motor__m2') && !names.includes('base_frame__b1') && names.includes('motor__m3'); }));
  check('paint colour follows the finish (green)', await S(() => { const m = window.__showcase.rig.parts.get('volute_casing').meshes.map((x) => x.material).flat().find((x) => x.name === 'paint_blue_cast'); return !!m && m.color.g > m.color.b && m.color.g > m.color.r; }));
  await page.locator('#btn-inspect').click();
  await idle();
  await page.waitForTimeout(400);
  check('the configuration stays in the link while using the viewer', (await S(() => location.hash)).includes('cfg=m3b2f2'));
  await page.locator('#explode').fill('100');
  await idle();
  check('explode works on a configured product', (await S(() => window.__showcase.explode)) > 0.99);
  check('no console errors with a configuration', errors.length === 0, errors.join(' | ').slice(0, 300));

  await open('');
  check('the turbofan is still the default product', (await S(() => document.getElementById('title').textContent)).length > 0 && (await S(() => window.__showcase.rig.parts.size)) === 18 && !(await S(() => !!window.__showcase.app.config)));
  check('no console errors on the turbofan', errors.length === 0, errors.join(' | ').slice(0, 300));
} finally {
  await browser.close();
  server.stop();
}
const bad = checks.filter((c) => !c.ok);
console.log(bad.length ? `product2 smoke: ${bad.length} FAILED` : `product2 smoke: all ${checks.length} checks passed`);
process.exit(bad.length ? 1 : 0);
