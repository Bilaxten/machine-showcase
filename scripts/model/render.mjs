#!/usr/bin/env node
// Renders a GLB from named views with headless Chromium (GPU) and three.js, for checking the model pipeline.
//
//   node scripts/model/render.mjs <model.glb> <out-dir> [--views 3q,side,front,top,back,xray,cut] [--color] [--hide regex] [--xray regex] [--size 1600x900]
//
// Engine axis = X (inlet at -X), centred on the origin. Views are fixed around the engine envelope.
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = join(dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2);
const flag = (n, d) => { const i = args.indexOf(`--${n}`); if (i < 0) return d; return args.splice(i, 2)[1]; };
const bool = (n) => { const i = args.indexOf(`--${n}`); if (i < 0) return false; args.splice(i, 1); return true; };
const views = flag('views', '3q,side,front,top,xray,cut').split(',');
const hide = flag('hide', '');
const xrayRe = flag('xray', 'nacelle|pylon|bypass_duct|core_cowl|fan_cowl|inlet_|cowl_band|pylon_');
const [w, h] = flag('size', '1600x900').split('x').map(Number);
const colorByGroup = bool('color');
const [glb, outDir] = args.map((a) => resolve(a));
if (!glb || !outDir) { console.error('usage: node scripts/model/render.mjs <model.glb> <out-dir> [--views ...] [--color] [--hide re] [--xray re]'); process.exit(2); }
mkdirSync(outDir, { recursive: true });

const mime = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.glb': 'model/gltf-binary', '.json': 'application/json', '.wasm': 'application/wasm' };
const server = createServer((req, res) => {
  const p = decodeURIComponent(req.url.split('?')[0]);
  let file = null;
  if (p === '/model.glb') file = glb;
  else if (p === '/favicon.ico') { res.writeHead(204); res.end(); return; }
  else if (p === '/') file = join(repo, 'scripts/model/viewer.html');
  else if (p.startsWith('/repo/node_modules/')) file = join(repo, p.slice(6));
  if (!file || !existsSync(file)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': mime[extname(file)] ?? 'application/octet-stream' });
  res.end(readFileSync(file));
}).listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const url = `http://127.0.0.1:${server.address().port}/`;

// Camera presets (engine axis X; model radius about 6; pylon reaches +x). Target = engine centre.
const C = [1.2, 0, 0];
const V = {
  '3q': { pos: [-9, 5.5, 14], target: C },
  '3q-rear': { pos: [14, 4.5, 9], target: C },
  side: { pos: [1.2, 0, 24], target: C, fov: 30 },
  front: { pos: [-24, 0.3, 0.3], target: [0, 0, 0], fov: 22 },
  top: { pos: [1.2, 24, 0.01], target: C, fov: 30 },
  xray: { pos: [-8, 4.5, 13], target: C, xray: true },
  cut: { pos: [-1, 3, 16], target: C, clip: { normal: [0, 0, -1], d: 0 }, fov: 28 },
  fan: { pos: [-9.5, 2.2, 5.5], target: [-3.2, 0, 0], fov: 30, xray: true },
  compressor: { pos: [-2.2, 1.6, 3.2], target: [-1, 0, 0], fov: 30, xray: true },
  turbine: { pos: [2.5, 1.8, 4.2], target: [1.8, 0, 0], fov: 30, xray: true },
  core: { pos: [-4, 2.5, 7], target: [0.3, 0, 0], fov: 32, xray: true },
};
let browser;
try {
  browser = await chromium.launch({ channel: 'chromium', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  page.on('pageerror', (e) => console.error('pageerror', e));
  page.on('console', (m) => { if (m.type() === 'error') console.error('console', m.text()); });
  await page.goto(url);
  await page.waitForFunction(() => document.body.dataset.ready === '1', null, { timeout: 60000 });
  if (bool('info')) console.log(JSON.stringify(await page.evaluate(() => window.info())));
  for (const name of views) {
    const v = V[name];
    if (!v) { console.error(`unknown view ${name}`); continue; }
    await page.evaluate((o) => window.render(o), { w, h, pos: v.pos, target: v.target, fov: v.fov, clip: v.clip, colorByGroup, hide: hide ? [hide] : [], xray: v.xray ? [xrayRe] : (flag.length && args.includes('--xray-all') ? [xrayRe] : []) });
    const f = join(outDir, `${name}${colorByGroup ? '-color' : ''}.png`);
    await page.screenshot({ path: f });
    console.log(f);
  }
} finally {
  await browser?.close();
  server.close();
}
