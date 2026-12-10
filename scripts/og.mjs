// Renders the Open Graph still (public/og.png, 1200x630) from the built site: the intro layout
// with the model taken half apart and the buttons hidden. Run `npm run build` first, then `npm run og`.
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import { serveDist } from './serve.mjs';

const dest = fileURLToPath(new URL('../public/og.png', import.meta.url));
const server = await serveDist();
let browser;
try {
  browser = await chromium.launch({ channel: 'chromium', headless: true, args: [(process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=metal'), '--enable-gpu', '--ignore-gpu-blocklist'] });
  const page = await (await browser.newContext({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 })).newPage();
  await page.goto(server.url);
  await page.waitForFunction(() => document.body.dataset.state === 'ready' && window.__showcase?.triangles > 0, null, { timeout: 15000 });
  await page.addStyleTag({ content: '.intro-actions{display:none!important}' });
  await page.evaluate(() => { window.__showcase.stage.autoRotate = false; window.__showcase.rig.setExplode(0.45); });
  await page.waitForTimeout(2500);
  await page.screenshot({ path: dest });
  console.log(`wrote ${dest}`);
} finally {
  await browser?.close();
  server.stop();
}
