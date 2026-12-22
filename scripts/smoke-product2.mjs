// Smoke test of the second product (`?product=pump-set`) on the built site: it loads without console errors, explode and the
// information cards work, the dimension lines show, a configuration code (#cfg=) swaps the variant nodes and the paint, and the
// turbofan is still the default product, unchanged. Run `npm run build` first (`./t fast` does both).
import './deadline.mjs';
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
  check('?product=pump-set loads: title and part count', (await S(() => document.querySelector('#title .t-name').textContent)) === 'Centrifugal pump set' && (await S(() => window.__showcase.rig.parts.size)) === 15);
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

  // ---- water flow: the pump's Flow toggle -------------------------------------------------------------------------------------
  const errBefore = errors.length;
  await open('?product=pump-set', 'airflow=1&view=xray');
  await page.waitForFunction(() => window.__showcase.airflow.loaded, null, { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(2500);
  const wf = await S(() => ({ label: document.querySelector('#btn-airflow .lbl')?.textContent, hidden: document.getElementById('btn-airflow').hidden, legend: document.getElementById('airflow-legend').innerText, a: window.__showcase.airflow }));
  check('water flow: the toggle exists and is called "Water flow", the legend says Suction / Discharge', !wf.hidden && wf.label === 'Water flow' && /Suction/.test(wf.legend) && /Discharge/.test(wf.legend), JSON.stringify({ l: wf.label, g: wf.legend }));
  check('water flow renders: on, loaded (kind water), streamlines drawn, running', wf.a.on && wf.a.loaded && wf.a.kind === 'water' && wf.a.lines >= 30 && wf.a.flow > 0.9 && wf.a.inside === 1, JSON.stringify(wf.a).slice(0, 200));
  const pix = await page.screenshot({ clip: { x: 700, y: 150, width: 740, height: 520 } });
  const sharp = (await import('sharp')).default;
  const raw = await sharp(pix).raw().toBuffer({ resolveWithObject: true });
  let cyan = 0;
  for (let i = 0; i < raw.data.length; i += raw.info.channels) if (raw.data[i + 2] > 200 && raw.data[i + 1] > 150 && raw.data[i] < 150) cyan++;
  check('water flow is visible in the frame (cyan/blue streamline pixels)', cyan > 400, `${cyan} px`);
  await page.keyboard.press('Escape');
  const speeds = {};
  for (const [id, code] of [['m1', 'm1'], ['m2', 'm2'], ['m3', 'm3']]) {
    await S((c) => window.__showcase.app.configure.choose('motor', c), code);
    await page.waitForTimeout(2600);
    speeds[id] = await S(() => window.__showcase.airflow.flow);
  }
  check('water flow speed follows the motor size: 5.5 kW < 7.5 kW < 11 kW', speeds.m1 < speeds.m2 && speeds.m2 < speeds.m3 && speeds.m1 > 0.4, JSON.stringify(speeds));
  await S(() => window.__showcase.app.configure.choose('motor', 'm2'));
  await S(() => { window.__showcase.app.rig.playing = false; });
  await page.waitForTimeout(2600);
  check('water flow stops when the pump is not running', (await S(() => window.__showcase.airflow.flow)) === 0);
  await S(() => { window.__showcase.app.rig.playing = true; });
  await page.waitForTimeout(1500);
  await page.evaluate(() => window.__showcase.app.rig.setViewMode?.('normal'));
  await page.waitForTimeout(2500);
  const nv = await S(() => ({ mode: window.__showcase.app.rig.viewMode, inside: window.__showcase.airflow.inside }));
  check('Normal view: only the streamlines outside the casing (inside share eases to 0)', nv.mode === 'normal' && nv.inside < 0.01, JSON.stringify(nv));
  await page.locator('#btn-airflow').click();
  await page.waitForTimeout(300);
  check('the Flow toggle switches the water flow off', !(await S(() => window.__showcase.airflow.on)) && (await S(() => document.getElementById('airflow-legend').hidden)));
  check('no console errors with the water flow', errors.length === errBefore, errors.slice(errBefore).join(' | ').slice(0, 300));

  // ---- the switcher, the live configurator, the quote summary, product labels --------------------------------------------------
  await open('?product=pump-set');
  check('pump set: the run toggle says Run, the engine row says Section (product.json ui), Studio / Factory tabs (the header control the turbofan uses for Studio / Hangar)', (await S(() => document.querySelector('#btn-motion .lbl')?.textContent)).startsWith('Run: ') && (await S(() => document.querySelector('#btn-engine .lbl')?.textContent)) === 'Section' && JSON.stringify(await S(() => [...document.querySelectorAll('#env-seg button')].map((b) => b.textContent))) === '["Studio","Factory"]' && (await S(() => getComputedStyle(document.getElementById('env-seg')).display)) !== 'none');
  await page.locator('#btn-inspect').click();
  await idle();
  check('switcher: the title is plain text (the heading), a chip row under it names both products with the current one pressed, no dropdown trigger, no count badge', (await S(() => document.querySelector('#title .t-name')?.textContent?.length > 3 && !document.querySelector('#title button') && !document.querySelector('.ps-count'))) && (await S(() => [...document.querySelectorAll('#top .brand-chips .intro-chip')].map((b) => b.dataset.product + ':' + b.getAttribute('aria-pressed')).join(','))) === 'turbofan:false,pump-set:true' && (await S(() => getComputedStyle(document.getElementById('btn-product')).display)) === 'none');
  // live configuration: one page, no navigation, no reload (a marker on window survives)
  await S(() => { window.__marker = 'same-page'; window.__loads = 0; window.addEventListener('beforeunload', () => { window.__loads++; }); });
  await page.locator('#explode').fill('60');
  await idle();
  await page.locator('#ptab-cfg-0').click(); // the Configure tab of the left panel
  await page.waitForTimeout(400);
  const before = await S(() => ({ nodes: window.__showcase.rig.parts.get('motor').obj.name, meshes: window.__showcase.rig.allMeshes.length, explode: window.__showcase.explode }));
  await page.locator('#cfg-panel [data-option="motor"] [data-choice="m3"]').click();
  await page.locator('#cfg-panel [data-option="base"] [data-choice="b2"]').click();
  await page.locator('#cfg-panel [data-option="finish"] [data-choice="green"]').click();
  await page.waitForTimeout(500);
  const live = await S(() => ({ marker: window.__marker, motor: window.__showcase.rig.parts.get('motor').obj.name, base: window.__showcase.rig.parts.get('base_frame').obj.name, hash: location.hash, explode: window.__showcase.explode, meshes: window.__showcase.rig.allMeshes.length, attached: window.__showcase.rig.allMeshes.every((m) => { let o = m; while (o.parent) o = o.parent; return o === window.__showcase.stage.scene; }), summary: document.getElementById('cfg-summary')?.textContent, scene: (() => { const n = []; window.__showcase.stage.scene.traverse((o) => n.push(o.name)); return n; })(), paint: (() => { const m = window.__showcase.rig.parts.get('volute_casing').meshes.map((x) => x.material).flat().find((x) => x.name === 'paint_blue_cast'); return !!m && m.color.g > m.color.b && m.color.g > m.color.r; })(), rest: window.__showcase.rig.parts.get('motor').obj.position.toArray() }));
  check('live config change: same page (no navigation), motor and base nodes swapped, paint green', live.marker === 'same-page' && live.motor === 'motor__m3' && live.base === 'base_frame__b2' && live.paint, JSON.stringify({ m: live.marker, motor: live.motor, base: live.base, paint: live.paint }));
  check('live config change: explode amount kept, one motor and one base in the scene, every tracked mesh is in the scene', Math.abs(live.explode - before.explode) < 0.02 && live.scene.includes('motor__m3') && !live.scene.includes('motor__m2') && live.scene.includes('base_frame__b2') && !live.scene.includes('base_frame__b1') && live.attached, `${before.explode} -> ${live.explode}, meshes ${before.meshes} -> ${live.meshes}, all attached ${live.attached}`);
  await page.waitForTimeout(300);
  check('the hash cfg follows every change (m3b2f2) and the panel shows the summary', (await S(() => location.hash)).includes('cfg=m3b2f2') && live.summary === '11 kW · skid · green', `${await S(() => location.hash)} / ${live.summary}`);
  await page.locator('#cfg-panel [data-option="motor"] [data-choice="m2"]').click();
  await page.locator('#cfg-panel [data-option="base"] [data-choice="b1"]').click();
  await page.locator('#cfg-panel [data-option="finish"] [data-choice="blue"]').click();
  await page.waitForTimeout(400);
  check('back to the defaults: no cfg in the hash', !(await S(() => location.hash)).includes('cfg') && (await S(() => window.__marker)) === 'same-page');
  await page.locator('#cfg-panel [data-option="base"] [data-choice="b2"]').click();
  await page.locator('#cfg-panel [data-option="finish"] [data-choice="green"]').click();
  await page.waitForTimeout(300);
  await page.keyboard.press('Escape');
  // the quote button carries the configuration (summary and code) next to the view link
  await page.locator('#btn-quote').click();
  await page.waitForTimeout(600);
  const quote = await S(() => document.getElementById('quote')?.textContent ?? '');
  const req = await S(() => window.__showcase.app.quote.request().then((r) => ({ body: r.body, config: r.config, href: r.href })));
  check('quote preview shows the configuration; the request body has summary, code and the cfg view link', /Configuration/.test(quote) && /7\.5 kW · skid · green/.test(quote) && /Configuration: 7\.5 kW · skid · green \(code b2f2\)/.test(req.body) && /cfg=b2f2/.test(req.body) && req.config?.code === 'b2f2', req.body.split(String.fromCharCode(10)).join(' | ').slice(0, 260));
  await page.keyboard.press('Escape');
  check('no page load happened during all of it', (await S(() => window.__loads)) === 0 && (await S(() => window.__marker)) === 'same-page');
  // an old link still restores, and the dimension line follows the skid
  await open('?product=pump-set', 'cfg=m3b2f2&dims=1');
  await page.waitForTimeout(600);
  check('old #cfg= link restores: 11 kW, skid; dimension "Overall length" shows 1.704 m for the skid', (await S(() => window.__showcase.rig.parts.get('motor').obj.name)) === 'motor__m3' && /1\.704/.test(await S(() => document.getElementById('dims')?.textContent ?? '')));
  // ---- the Factory environment: idle preload, instant switch, fade on explode / x-ray, hash, embed, configuration, flange alignment ----
  {
    const reqs = [];
    let counting = false;
    page.on('request', (r) => { if (counting && r.frame() === page.mainFrame() && !/favicon/.test(r.url())) reqs.push(r.url()); });
    const env = () => S(() => window.__showcase.environment);
    const state = () => S(() => { const e = window.__showcase.environment; return { cur: e.current, room: e.roomVisibility, stand: e.standVisibility, ready: e.factoryReady, has: e.hasFactory, hangar: e.hasHangar }; });
    const pipes = () => S(() => { const g = window.__showcase.stage.scene.getObjectByName('factory-pipework'); return { shown: !!g && g.visible, names: g ? g.children.filter((c) => c.visible).map((c) => c.name).filter(Boolean) : [] }; });
    const t0 = Date.now();
    await open('?product=pump-set');
    const early = await S(() => performance.getEntriesByType('resource').map((e) => e.name).filter((n) => /factory/i.test(n)));
    check('factory: nothing factory-specific is fetched before the first frame has faded in', early.length === 0, early.join(' '));
    await page.waitForFunction(() => window.__showcase.environment.factoryReady === true, null, { timeout: 40000 });
    const pre = await S(() => ({ cur: window.__showcase.environment.current, group: !!window.__showcase.stage.scene.getObjectByName('environment-factory'), shown: window.__showcase.stage.scene.getObjectByName('environment-factory')?.visible, files: performance.getEntriesByType('resource').map((e) => e.name).filter((n) => /factory|hangar-(figure|props)/i.test(n)).length }));
    check('factory: the idle preload builds it hidden after the first frame (still Studio, group in the scene but not drawn)', pre.cur === 'studio' && pre.group && pre.shown === false && (await state()).has, JSON.stringify(pre) + ` ${Date.now() - t0} ms`);
    await page.locator('#btn-inspect').click();
    await idle();
    await S(() => window.__showcase.environment.set('studio', { instant: true }));
    await page.waitForTimeout(300);
    reqs.length = 0; counting = true;
    await page.locator('#env-seg button[data-env="factory"]').click();
    await page.waitForFunction(() => window.__showcase.environment.roomVisibility > 0.99, null, { timeout: 8000 });
    await page.waitForTimeout(500);
    counting = false;
    const sw = await state();
    check('factory: Studio -> Factory with zero requests after the click (preloaded), the room fully in', sw.cur === 'factory' && sw.room > 0.99 && reqs.length === 0, `${JSON.stringify(sw)} reqs=${reqs.join(' ')}`);
    check('factory: the header control shows Factory pressed, the hash says env=factory', (await S(() => document.querySelector('#env-seg button[data-env="factory"]').getAttribute('aria-pressed'))) === 'true' && (await S(() => location.hash)).includes('env=factory'), await S(() => location.hash));
    const tri = await S(() => { let n = 0; window.__showcase.stage.scene.getObjectByName('environment-factory').traverse((o) => { if (o.isMesh && o.visible) { const g = o.geometry; n += (g.index ? g.index.count : g.attributes.position.count) / 3; } }); return Math.round(n); });
    console.log(`     factory room triangles drawn: ${tri}`);
    // the cap went from 40k to 60k with the room's dressing (standby pump bay, headers, switchgear, bench and tools: ~16.6k triangles, 3 more draw calls)
    check('factory: triangle budget (room + dressing + pipework + mannequin) stays under 72k', tri > 3000 && tri <= 72000, String(tri));
    const figH = await S(() => { const f = window.__showcase.stage.scene.getObjectByName('factory-figure'); if (!f) return null; const g = f.geometry; g.computeBoundingBox(); return { h: (g.boundingBox.max.y - g.boundingBox.min.y) * f.scale.y, feet: g.boundingBox.min.y, tris: (g.index ? g.index.count : g.attributes.position.count) / 3, vis: f.visible }; });
    check('factory: the scale figure is 1.8 m tall (bounding box), feet on the floor, <= 30k triangles, shown on desktop', !!figH && Math.abs(figH.h - 1.8) < 0.005 && Math.abs(figH.feet) < 0.005 && figH.tris <= 30000 && figH.vis, JSON.stringify(figH));
    // flange alignment: the mating flanges sit on the pump's own flanges, from the ports in product.json
    const align = await S(() => {
      const s = window.__showcase, def = s.app.product.environments.find((e) => e.id === 'factory').factory.ports, r = {};
      for (const [k, id] of [['suction', 'suction_flange'], ['discharge', 'discharge_flange']]) {
        const b = s.rig.bounds(s.rig.parts.get(id).obj), p = def[k], c = [(b.min.x + b.max.x) / 2, (b.min.y + b.max.y) / 2, (b.min.z + b.max.z) / 2];
        const ax = k === 'suction' ? 0 : 1; // the flange's axis: the port sits between the flange's two faces along it, centred on the others
        r[k] = { along: p.at[ax] > b.min.getComponent(ax) && p.at[ax] < b.max.getComponent(ax) + 0.002, centred: [0, 1, 2].filter((i) => i !== ax).every((i) => Math.abs(c[i] - p.at[i]) < 0.002), box: [b.min.toArray().map((n) => +n.toFixed(3)), b.max.toArray().map((n) => +n.toFixed(3))] };
      }
      return r;
    });
    check('factory: the suction and discharge ports of product.json sit on the pump\'s real flange faces (GLB bounds)', align.suction.along && align.suction.centred && align.discharge.along && align.discharge.centred, JSON.stringify(align));
    check('factory: pipework shown, default configuration (7.5 kW, open base): the m2 conduit and the anchor shanks', (await pipes()).shown && JSON.stringify((await pipes()).names.sort()) === JSON.stringify(['anchors-b1', 'conduit-m2', 'conduit-m2', 'conduit-m2']), JSON.stringify(await pipes()));
    // fade: only explode takes the pipes away (the parts move through them); the worker stays in every view
    await page.locator('#explode').fill('100');
    await idle();
    await page.waitForTimeout(900);
    const ex = await state();
    check('factory: exploding fades the pipes (stand ~0, pipework hidden) while the room and the worker stay', ex.stand < 0.03 && ex.room > 0.99 && !(await pipes()).shown && await S(() => window.__showcase.stage.scene.getObjectByName('factory-figure').visible), JSON.stringify(ex));
    await page.locator('#explode').fill('0');
    await idle();
    await page.waitForTimeout(900);
    const back = await state();
    check('factory: assembling brings the pipes back', back.stand > 0.97 && (await pipes()).shown, JSON.stringify(back));
    await S(() => window.__showcase.rig.setViewMode('xray', true));
    await page.waitForTimeout(900);
    const xr = await state();
    await S(() => window.__showcase.rig.setViewMode('casingoff', true));
    await page.waitForTimeout(900);
    const co = await state();
    await S(() => window.__showcase.rig.setViewMode('normal', true));
    await page.waitForTimeout(700);
    check('factory: x-ray and cutaway keep the pipes, the worker and the room', xr.stand > 0.97 && co.stand > 0.97 && co.room > 0.99 && await S(() => window.__showcase.stage.scene.getObjectByName('factory-figure').visible), `xray ${xr.stand.toFixed(2)} cutaway ${co.stand.toFixed(2)}`);
    // the water flow runs along the real pipes: the ghost stubs are the studio's pipes, the pipes turn see-through for the water
    await S(() => window.__showcase.app.airflow.set(true));
    await page.waitForFunction(() => window.__showcase.app.airflow.layer?.info?.ghostStubs === false, null, { timeout: 20000 }).catch(() => {});
    await page.waitForTimeout(1500);
    const pipeOp = () => S(() => { const g = window.__showcase.stage.scene.getObjectByName('factory-pipework'); const m = g?.children.find((c) => c.material)?.material; return { vis: !!g?.visible, op: +(m?.opacity ?? -1).toFixed(2), dw: m?.depthWrite }; });
    const fl = await S(() => window.__showcase.app.airflow.layer?.info);
    const fn = await pipeOp();
    check('factory + water flow: ghost stubs off (the streamlines follow the real pipes), pipes see-through but there, not hiding the water (no depth write)', fl?.kind === 'water' && fl.ghostStubs === false && fn.vis && fn.op > 0.3 && fn.op < 0.5 && fn.dw === false, JSON.stringify({ ghost: fl?.ghostStubs, ...fn }));
    await S(() => window.__showcase.rig.setViewMode('xray', true));
    await page.waitForTimeout(1200);
    const fx = await pipeOp();
    await S(() => window.__showcase.rig.setViewMode('casingoff', true));
    await page.waitForTimeout(1200);
    const fc = await pipeOp();
    await S(() => window.__showcase.rig.setViewMode('normal', true));
    await page.waitForTimeout(900);
    check('factory + water flow: X-ray and Cutaway keep the pipes see-through around the water', fx.vis && fx.op >= 0.2 && fx.op < 0.5 && fc.vis && fc.op >= 0.2 && fc.op < 0.5, JSON.stringify({ xray: fx, cutaway: fc }));
    await page.locator('#explode').fill('100');
    await idle();
    await page.waitForTimeout(900);
    check('factory + water flow: exploded hides the water and the pipes', !(await pipeOp()).vis, JSON.stringify(await pipeOp()));
    await page.locator('#explode').fill('0');
    await idle();
    await page.waitForTimeout(900);
    // live configuration: the conduit follows the motor, the shanks the base
    await page.locator('#ptab-cfg-0').click(); // the Configure tab of the left panel
    await page.waitForTimeout(300);
    await page.locator('#cfg-panel [data-option="motor"] [data-choice="m3"]').click();
    await page.locator('#cfg-panel [data-option="base"] [data-choice="b2"]').click();
    await page.waitForTimeout(500);
    const cfg3 = await pipes();
    check('factory: a live configuration change moves the conduit to the 11 kW terminal box and drops the anchor shanks (skid)', JSON.stringify(cfg3.names.sort()) === JSON.stringify(['conduit-m3', 'conduit-m3', 'conduit-m3']), JSON.stringify(cfg3));
    await page.keyboard.press('Escape');
    // back to the studio: the room fades out, the hash clears
    await page.locator('#env-seg button[data-env="studio"]').click();
    await page.waitForFunction(() => window.__showcase.environment.roomVisibility < 0.01, null, { timeout: 8000 });
    await page.waitForTimeout(400);
    check('factory: Factory -> Studio fades the room out and clears env from the hash', (await S(() => location.hash)).includes('env=') === false && (await state()).cur === 'studio');
    check('factory -> Studio: the water flow gets its ghost stubs back', (await S(() => window.__showcase.app.airflow.layer?.info?.ghostStubs)) === true);
    await S(() => window.__showcase.app.airflow.set(false));
    // labels: EN Factory, TR Fabrika
    await page.locator('.lang:not(.intro-lang) button[data-lang="tr"]').click();
    await page.waitForTimeout(500);
    check('factory: labels EN "Factory" / TR "Fabrika"', JSON.stringify(await S(() => [...document.querySelectorAll('#env-seg button')].map((b) => b.textContent))) === '["Stüdyo","Fabrika"]', JSON.stringify(await S(() => [...document.querySelectorAll('#env-seg button')].map((b) => b.textContent))));
    // the address
    await open('?product=pump-set', 'env=factory');
    await page.waitForFunction(() => window.__showcase.environment.current === 'factory' && window.__showcase.environment.roomVisibility > 0.99, null, { timeout: 40000 });
    check('factory: #env=factory restores the factory from the address', (await state()).cur === 'factory' && (await pipes()).shown);
    await open('?product=pump-set', 'env=factory&cfg=m3b2f2');
    await page.waitForFunction(() => window.__showcase.environment.roomVisibility > 0.99, null, { timeout: 40000 });
    check('factory: #env=factory&cfg=m3b2f2 opens the factory with the 11 kW conduit and the skid', JSON.stringify((await pipes()).names.sort()) === JSON.stringify(['conduit-m3', 'conduit-m3', 'conduit-m3']), JSON.stringify(await pipes()));
    check('factory: a turbofan link with env=factory is ignored (the turbofan has no factory)', await (async () => { await page.goto('about:blank'); await page.goto(`${server.url}#lang=en&env=factory`); await page.waitForFunction(() => document.body.dataset.state === 'ready' && window.__showcase?.triangles > 0, null, { timeout: 40000 }); return (await state()).cur === 'studio' && !(await state()).has; })());
    // embed: the environment opens in the factory
    await open('?product=pump-set&embed=1', 'env=factory&tools=env,explode');
    await page.waitForFunction(() => window.__showcase.environment.current === 'factory' && window.__showcase.environment.roomVisibility > 0.99, null, { timeout: 40000 });
    check('factory: embed with env=factory opens in the factory (the Studio / Factory control is on the bar)', (await state()).cur === 'factory' && (await S(() => !document.getElementById('btn-env')?.hasAttribute('data-embed-off'))));
    await open('?product=pump-set&embed=1', 'tools=explode,view');
    await page.waitForTimeout(3500);
    check('factory: an embed without the environment tool never fetches or builds it (no preload)', (await state()).ready === false && (await S(() => performance.getEntriesByType('resource').filter((e) => /factory/i.test(e.name)).length)) === 0);
    check('factory: no console errors', errors.length === 0, errors.join(' | ').slice(0, 300));
  }

  // switch: turbofan -> pump -> turbofan through the switcher (a fast reload that keeps the language), no console errors
  await open('');
  check('turbofan: the intro lists two sample products (chips), the header has the same two chips, Studio/Hangar tabs exist', (await S(() => document.querySelectorAll('#intro .intro-chip').length)) === 2 && (await S(() => document.querySelectorAll('#top .brand-chips .intro-chip').length)) === 2 && (await S(() => !!document.getElementById('env-seg') && !document.getElementById('env-seg').hidden)));
  await Promise.all([page.waitForURL((u) => u.searchParams.get('product') === 'pump-set'), page.locator('#intro .intro-chip[data-product="pump-set"]').click()]);
  await page.waitForFunction(() => document.body.dataset.state === 'ready' && window.__showcase?.triangles > 0, null, { timeout: 40000 });
  check('intro chip: pump set, URL has ?product=pump-set, language kept', (await S(() => location.search)) === '?product=pump-set' && (await S(() => document.documentElement.lang)) === 'en' && (await S(() => document.querySelector('#title .t-name').textContent)) === 'Centrifugal pump set');
  await page.locator('#btn-inspect').click();
  await idle();
  await Promise.all([page.waitForURL((u) => !u.searchParams.has('product')), page.locator('#top .brand-chips .intro-chip[data-product="turbofan"]').click()]);
  await page.waitForFunction(() => document.body.dataset.state === 'ready' && window.__showcase?.triangles > 0, null, { timeout: 40000 });
  const back = await S(() => ({ search: location.search, mode: document.body.dataset.mode, parts: window.__showcase.rig.parts.size, play: document.querySelector('#btn-motion .lbl')?.textContent }));
  check('menu: back on the turbofan (no product in the URL), straight in the viewer, turbofan parts', !back.search.includes('product') && back.mode === 'free' && back.parts === 19 && /^Spin: /.test(back.play), JSON.stringify(back));
  check('no console errors across the switches and the live configuration', errors.length === 0, errors.join(' | ').slice(0, 300));

  await open('');
  check('the turbofan is still the default product', (await S(() => document.getElementById('title').textContent)).length > 0 && (await S(() => window.__showcase.rig.parts.size)) === 19 && !(await S(() => !!window.__showcase.app.config)));
  check('no console errors on the turbofan', errors.length === 0, errors.join(' | ').slice(0, 300));
} finally {
  await browser.close();
  server.stop();
}
const bad = checks.filter((c) => !c.ok);
console.log(bad.length ? `product2 smoke: ${bad.length} FAILED` : `product2 smoke: all ${checks.length} checks passed`);
process.exit(bad.length ? 1 : 0);
