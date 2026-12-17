// Renders the Open Graph still (public/og.png, 1200x630) from the built v2 site: the engine in x-ray with the airflow layer and
// the real-value dimension lines, the chrome of the embed viewer hidden, a Turkish headline and the four things v2 adds.
// Run `npm run build` first, then `npm run og` and `python scripts/og-shrink.py` (the raw screenshot is 370 kB, link previews want less). The text is the link-preview copy: change it here, not in the PNG.
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import { serveDist } from './serve.mjs';

const dest = process.argv[2] ?? fileURLToPath(new URL('../public/og.png', import.meta.url));
const server = await serveDist();
let browser;
try {
  browser = await chromium.launch({ channel: 'chromium', headless: true, args: [(process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=metal'), '--enable-gpu', '--ignore-gpu-blocklist'] });
  const page = await (await browser.newContext({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 })).newPage();
  await page.goto(`${server.url}#lang=tr&view=xray&airflow=1&explode=0&dims=1`);
  await page.waitForFunction(() => document.body.dataset.state === 'ready' && window.__showcase?.triangles > 0, null, { timeout: 20000 });
  await page.evaluate(() => { window.__showcase.stage.autoRotate = false; });
  await page.waitForTimeout(2500);
  // bigger engine for a thumbnail: dolly in 18 % and slide it to the right, clear of the headline
  await page.evaluate(() => { const { camera, controls } = window.__showcase.stage; const k = 0.82; camera.position.sub(controls.target).multiplyScalar(k).add(controls.target); controls.target.x -= 0.5; controls.update(); });
  await page.addStyleTag({ content: `
    #controls, #dims-caption, #airflow-legend, #hint, #toast, #hover-label, #sheet, #hs-panel, .top-actions, #top h1, #brand-name, #story-invite, #tour, #frame, #hotspots, #leaders { visibility: hidden !important; } /* hidden, not removed: the framing measures them */
    #top { visibility: hidden; }
    #og-credit { position: fixed; left: 44px; bottom: 22px; z-index: 40; font-family: var(--mono); font-size: 11px; letter-spacing: .02em; color: var(--muted); }
    .hs-dot, .hs-ring { visibility: hidden !important; }
    #og { position: fixed; left: 44px; top: 56px; z-index: 40; pointer-events: none; }
    #og .eyebrow { margin: 0 0 8px; color: var(--accent-2, #2a8c5a); }
    #og h2 { margin: 0; font-family: var(--display); font-size: 64px; font-weight: 600; line-height: 0.95; text-transform: uppercase; color: var(--text); }
    #og ul { display: grid; grid-template-columns: repeat(2, max-content); gap: 8px; margin: 18px 0 0; padding: 0; list-style: none; }
    #og li { padding: 6px 10px; border: 1px solid var(--line-strong, rgba(255,255,255,.22)); background: rgba(27,28,31,.72); font-family: var(--mono); font-size: 12px; letter-spacing: .06em; text-transform: uppercase; color: var(--text-2); }
    #og li::before { content: ''; display: inline-block; width: 6px; height: 6px; margin-right: 8px; background: #2a8c5a; vertical-align: 1px; }
  ` });
  await page.evaluate(() => {
    const d = document.createElement('div');
    d.id = 'og';
    d.innerHTML = '<p class="eyebrow">Etkileşimli 3B vitrin</p><h2>Makinenizi<br>3B gösterin</h2><ul><li>Hava akışı</li><li>Ölçü çizgileri</li><li>Hikâye</li><li>Bölüm kesiti</li></ul>';
    const c = document.createElement('p');
    c.id = 'og-credit';
    c.textContent = 'Model: "Roll Royce Trent XWB Engine", hakai315, CC BY 4.0';
    document.body.append(c);
    document.body.append(d);
  });
  await page.waitForTimeout(4500);
  await page.screenshot({ path: dest });
  console.log(`wrote ${dest}`);
} finally {
  await browser?.close();
  server.stop();
}
