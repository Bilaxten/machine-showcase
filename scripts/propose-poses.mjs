// Proposes the authored camera poses in product.json (run once offline, then hand-check the renders it writes):
//   npm run build && node scripts/propose-poses.mjs [product] [--write]
// For the default view, every hotspot (category, tour step) and every other part it fits the bounding box of the
// group (the tour step's highlighted parts, else the hotspot's part; a part alone) at that group's explode amount,
// looking along the direction already authored (hotspot `view`, else its category's, else the default view), at a
// 1440x900 screen with no UI covering it (`camera.frame`). The page then only tweens to these poses.
// Without --write it prints the proposal; with --write it stores it and renders test-results/poses/<id>.png.
import { chromium } from 'playwright';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { serveDist } from './serve.mjs';

const productId = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? 'turbofan';
const write = process.argv.includes('--write');
const file = `public/products/${productId}/product.json`;
const product = JSON.parse(readFileSync(file, 'utf8'));
const server = await serveDist();
const b = await chromium.launch({ channel: 'chromium', headless: true, args: [(process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=metal'), '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
try {
  const p = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  await p.goto(server.url + (productId === 'turbofan' ? '' : `?product=${productId}`)); // the default product, or ?product=<id>
  await p.waitForFunction(() => document.body.dataset.state === 'ready', null, { timeout: 20000 });
  const out = await p.evaluate((prod) => {
    const { stage, rig } = window.__showcase;
    const V = stage.camera.position.constructor;
    const r2 = (v) => v.toArray().map((x) => Math.round(x * 100) / 100);
    stage.insetsGoal = { top: 0, right: 0, bottom: 0, left: 0 }; // fit for the whole 1440x900 screen (= camera.frame)
    const tv = Math.tan((stage.camera.fov * Math.PI) / 360);
    const dirOf = (v) => new V().fromArray(v.position).sub(new V().fromArray(v.target)).normalize();
    const groupBox = (ids, t) => { const box = rig.partBox(ids[0], t).clone(); for (const id of ids.slice(1)) box.union(rig.partBox(id, t)); return box; };
    const model = rig.boxAt(0);
    const pose = (ids, t, dir, occ) => {
      const box = groupBox(ids.filter((id) => rig.parts.has(id)), t);
      const c = box.getCenter(new V());
      model.clampPoint(c, c);
      const d = Math.max(1.5, stage.fitBoxDistance(box, dir, occ, c));
      return { position: r2(c.clone().addScaledVector(dir, d)), target: r2(c), ...(t ? { explode: Math.round(t * 100) } : {}) };
    };
    const homeDir = dirOf(prod.camera);
    const home = pose([...rig.parts.keys()], 0, homeDir, 0.9);
    const hotspots = {}, parts = {};
    for (const h of prod.hotspots) {
      const step = (prod.tour ?? []).find((s) => s.hotspot === h.id);
      const t = (h.explode ?? 0) / 100;
      hotspots[h.id] = pose(step?.highlight ?? [h.part], t, h.view ? dirOf(h.view) : homeDir, 0.6);
    }
    for (const part of prod.parts) {
      if (prod.hotspots.some((h) => h.part === part.id) || !rig.parts.has(part.id)) continue;
      const cat = prod.categories?.find((c) => c.n === part.category);
      const hs = prod.hotspots.find((h) => h.id === cat?.hotspot);
      parts[part.id] = pose([part.id], 0, hs?.view ? dirOf(hs.view) : homeDir, 0.45);
    }
    return { home, frame: { v: Math.round(tv * 1e4) / 1e4, h: Math.round(tv * 1.6 * 1e4) / 1e4 }, hotspots, parts };
  }, product);
  console.log(JSON.stringify(out, null, 1));
  if (write) {
    product.camera = { ...product.camera, position: out.home.position, target: out.home.target, frame: out.frame };
    for (const h of product.hotspots) h.view = out.hotspots[h.id];
    for (const part of product.parts) if (out.parts[part.id]) part.view = out.parts[part.id];
    writeFileSync(file, JSON.stringify(product, null, 2) + '\n');
    // hand-check renders: each pose at its explode, whole screen, as authored
    mkdirSync('test-results/poses', { recursive: true });
    const shots = [['home', out.home, null], ...Object.entries(out.hotspots).map(([id, v]) => [id, v, null]), ...Object.entries(out.parts).map(([id, v]) => [`part-${id}`, v, id])];
    for (const [name, v] of shots) {
      await p.evaluate(({ v, partId }) => {
        const { stage, rig } = window.__showcase;
        rig.cancelExplode(); rig.setExplode((v.explode ?? 0) / 100);
        rig.setViewMode(partId && !rig.parts.get(partId).def.casing ? 'casingoff' : 'casingoff', true);
        if (!partId && !v.explode) rig.setViewMode('normal', true);
        rig.highlight(new Set(partId ? [partId] : []));
        stage.camera.position.fromArray(v.position); stage.controls.target.fromArray(v.target); stage.camera.lookAt(stage.controls.target);
        stage.homeActive = false; stage.focused = true;
      }, { v, partId: name.startsWith('part-') ? name.slice(5) : null });
      await p.waitForTimeout(250);
      await p.screenshot({ path: `test-results/poses/${name}.png` });
    }
    console.log(`wrote ${file} and ${shots.length} renders in test-results/poses/`);
  }
} finally { await b.close(); server.stop(); }
