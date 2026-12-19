import { firefox, chromium } from 'playwright';
import sharp from 'sharp';
import { serveDist } from './serve.mjs';
import { firefoxApp } from './firefox-app.mjs';
import { mkdtempSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
const server = await serveDist();
const b = process.env.BROWSER === 'chromium' ? await chromium.launch({ args: [(process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=metal'), '--enable-gpu', '--ignore-gpu-blocklist'] }) : await firefox.launch({ headless: true, env: { ...process.env, HOME: mkdtempSync(join(tmpdir(), 'pw-ff-home-')) }, executablePath: firefoxApp(firefox.executablePath()), firefoxUserPrefs: { 'webgl.force-enabled': true } });
try {
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
  const af = await ctx.newPage();
  await af.goto(server.url + '#airflow=1');
  await af.waitForFunction(() => document.body.dataset.state === 'ready' && window.__showcase?.triangles > 0);
  await af.waitForTimeout(2500);
  await af.keyboard.press('Space');
  await af.waitForFunction(() => window.__showcase.airflowLayer.flow === 0, null, { timeout: 20000 }).catch(() => console.log('flow never 0', 0));
  await af.waitForTimeout(400);
  const g1 = await af.locator('canvas').screenshot(); await af.waitForTimeout(600); const g2 = await af.locator('canvas').screenshot();
  const [x, y] = await Promise.all([g1, g2].map((buf) => sharp(buf).raw().toBuffer({ resolveWithObject: true })));
  const w = x.info.width, ch = x.info.channels; let minx = 1e9, maxx = -1, miny = 1e9, maxy = -1, n = 0;
  for (let i = 0; i < x.data.length; i += ch) { let d = 0; for (let c = 0; c < 3; c++) d += Math.abs(x.data[i + c] - y.data[i + c]); if (d > 12) { const p = i / ch; const px = p % w, py = (p / w) | 0; minx = Math.min(minx, px); maxx = Math.max(maxx, px); miny = Math.min(miny, py); maxy = Math.max(maxy, py); n++; } }
  let s = 0; for (let i = 0; i < x.data.length; i++) s += Math.abs(x.data[i] - y.data[i]); console.log('mean', s / x.data.length); console.log(await af.evaluate(() => window.__showcase.airflowLayer.layers.map((l) => [l.def.id, l.xr, l.mat.uniforms.uXray?.value])), 'changed px', n, 'bbox', minx, miny, maxx, maxy, await af.evaluate(() => ({ flow: window.__showcase.airflowLayer.flow, rot: window.__showcase.playing, vm: window.__showcase.viewMode })));
} finally { await b.close(); server.stop(); }
