// Header/bar layout shots: node scripts/shoot-fix1.mjs <outDir>  (desktop 1280 EN/TR + engine row, 1440, iPhone 13)
import { chromium, devices } from 'playwright';
import { mkdirSync } from 'node:fs';
import { serveDist } from './serve.mjs';

const [out] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const server = await serveDist();
const browser = await chromium.launch({ args: [(process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=metal'), '--enable-gpu', '--ignore-gpu-blocklist'] });
try {
  const runs = [
    ['desktop-1280', { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 }, 'en'],
    ['desktop-1280-tr', { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 }, 'tr'],
    ['desktop-1440', { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 }, 'en'],
    ['phone', { ...devices['iPhone 13'], deviceScaleFactor: 1 }, 'en'],
  ];
  for (const [name, opts, lang] of runs) {
    const page = await (await browser.newContext(opts)).newPage();
    await page.goto(`${server.url}#lang=${lang}`, { waitUntil: 'load' });
    await page.waitForFunction(() => document.body.dataset.state === 'ready' && window.__showcase?.triangles > 0, null, { timeout: 30000 });
    await page.waitForTimeout(1000);
    await page.click('#btn-inspect');
    await page.waitForFunction(() => document.body.dataset.mode === 'free' && !window.__showcase.busy);
    await page.waitForTimeout(2600);
    await page.screenshot({ path: `${out}/fix1-${name}.png` });
    if (name === 'desktop-1280') {
      await page.click('#env-seg [data-env="wing"]');
      await page.waitForTimeout(2800);
      await page.screenshot({ path: `${out}/fix1-${name}-wing.png` });
      await page.click('#env-seg [data-env="studio"]');
      await page.waitForTimeout(1500);
      await page.click('#btn-engine');
      await page.waitForTimeout(900);
      await page.screenshot({ path: `${out}/fix1-${name}-engine.png` });
    }
  }
} finally { await browser.close(); server.stop?.(); }
