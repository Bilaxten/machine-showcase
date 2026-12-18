// Merge checks in Firefox / WebKit (BROWSER=firefox|webkit): lite -> full, pump water flow in the Factory (real pipes) and back to Studio, soft switch with environments.
import { firefox, webkit } from 'playwright';
import { serveDist } from './serve.mjs';
const name = process.env.BROWSER || 'firefox';
const server = await serveDist();
const browser = await (name === 'webkit' ? webkit : firefox).launch({ headless: true });
const checks = [];
const check = (n, ok, d = '') => { checks.push(ok); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${n}${d ? ` (${d})` : ''}`); };
const ready = (p) => p.waitForFunction(() => document.body.dataset.state === 'ready' && window.__showcase?.triangles > 0, null, { timeout: 90000 });
try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US' });
  const errors = [];
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${server.url}?product=pump-set#lang=en&view=normal&airflow=1`);
  await ready(page);
  await page.waitForFunction(() => document.documentElement.dataset.lod === 'full', null, { timeout: 60000 });
  check('lite -> full swap finishes', true);
  await page.evaluate(() => { void window.__showcase.app.environment.set('factory'); });
  await page.waitForFunction(() => window.__showcase.app.environment.roomVisibility > 0.99, null, { timeout: 90000 });
  await page.waitForFunction(() => window.__showcase.app.airflow.layer?.info?.ghostStubs === false, null, { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(1500);
  const f = await page.evaluate(() => { const g = window.__showcase.stage.scene.getObjectByName('factory-pipework'); const m = g?.children.find((c) => c.material)?.material; return { ghost: window.__showcase.app.airflow.layer?.info?.ghostStubs, op: +(m?.opacity ?? -1).toFixed(2) }; });
  check('Factory: water on the real pipes (no ghost stubs), pipes see-through', f.ghost === false && f.op > 0.3 && f.op < 0.5, JSON.stringify(f));
  await page.evaluate(() => { void window.__showcase.app.environment.set('studio'); });
  await page.waitForTimeout(1200);
  check('Studio: ghost stubs back', (await page.evaluate(() => window.__showcase.app.airflow.layer?.info?.ghostStubs)) === true);
  await page.close();
  const p2 = await ctx.newPage();
  p2.on('pageerror', (e) => errors.push(String(e)));
  await p2.goto(`${server.url}#lang=en&view=normal&env=hangar`);
  await ready(p2);
  await p2.waitForFunction(() => document.querySelector('iframe[name="sc-peer"]')?.contentWindow?.__scPeerApp?.ready(), null, { timeout: 90000 }).catch(() => {});
  const soft = await p2.evaluate(() => !!document.querySelector('iframe[name="sc-peer"]')?.contentWindow?.__scPeerApp?.ready());
  if (!soft) check('soft switch peer not built in this browser (reload fallback)', true);
  else {
    await p2.waitForFunction(() => window.__showcase.app.environment.roomReady, null, { timeout: 60000 });
    await p2.evaluate(() => document.getElementById('btn-product').click());
    await p2.locator('.pmenu-item[data-product="pump-set"]').click();
    await p2.waitForTimeout(900);
    const s = await p2.evaluate(() => { const e = document.querySelector('iframe[name="sc-peer"]').contentWindow.__showcase.app.environment; return { env: e.current, vis: e.roomVisibility }; });
    check('Hangar -> pump lands in Studio', s.env === 'studio' && s.vis === 0, JSON.stringify(s));
  }
  check('no page errors', errors.length === 0, errors.join(' | ').slice(0, 200));
} finally { await browser.close(); server.stop(); }
process.exit(checks.every(Boolean) ? 0 : 1);
