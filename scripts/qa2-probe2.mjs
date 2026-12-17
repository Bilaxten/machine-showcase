import { firefox } from 'playwright';
import { serveDist } from './serve.mjs';
import { firefoxApp } from './firefox-app.mjs';
import { mkdtempSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
const server = await serveDist();
const b = await firefox.launch({ headless: true, env: { ...process.env, HOME: mkdtempSync(join(tmpdir(), 'pw-ff-home-')) }, executablePath: firefoxApp(firefox.executablePath()), firefoxUserPrefs: { 'webgl.force-enabled': true } });
try {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const p = await ctx.newPage();
  await p.goto(server.url);
  await p.waitForFunction(() => document.body.dataset.state === 'ready' && window.__showcase?.triangles > 0);
  await p.waitForTimeout(800);
  await p.locator('#btn-inspect').tap(); await p.waitForTimeout(1200);
  await p.locator('#tab-info').tap(); await p.waitForTimeout(800);
  console.log('open', await p.evaluate(() => window.__showcase.sheetOpen));
  await p.evaluate(() => { window.__ev = []; for (const t of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'touchstart', 'mousedown']) window.addEventListener(t, (e) => window.__ev.push(t + ':' + (e.pointerType || '') + ':' + (e.target.className || e.target.id || e.target.tagName)), true); });
  const head = await p.locator('.sheet-head').boundingBox(); console.log(head);
  const hx = head.x + head.width / 2, hy = head.y + 14;
  await p.mouse.move(hx, hy); await p.mouse.down(); await p.mouse.move(hx, hy + 60, { steps: 4 }); await p.mouse.move(hx, hy + 250, { steps: 4 }); await p.mouse.up();
  await p.waitForTimeout(700);
  console.log('open after', await p.evaluate(() => window.__showcase.sheetOpen), (await p.evaluate(() => window.__ev)).slice(0, 14));
} finally { await b.close(); server.stop(); }
