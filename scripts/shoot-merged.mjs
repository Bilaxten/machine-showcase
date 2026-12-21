// Screenshots of the merged v2 build: node scripts/shoot-merged.mjs <outDir> [url]  (SHOTS=intro,inspect,wing,card,takeoff,section,story,tr, ONLY=desktop|phone)
// Desktop 1440x900 and iPhone 13, GPU on, DPR 1, browser closed in finally.
import { chromium, devices } from 'playwright';
import { mkdirSync } from 'node:fs';
import { serveDist } from './serve.mjs';

const [out, given] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const want = new Set((process.env.SHOTS ?? 'intro,inspect,engine,wing,card,takeoff,section,story,tr').split(','));
const server = given ? { url: given, stop() {} } : await serveDist();
const browser = await chromium.launch({ args: [(process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=metal'), '--enable-gpu', '--ignore-gpu-blocklist'] });
try {
  for (const [name, opts] of [['desktop', { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 }], ['phone', { ...devices['iPhone 13'], deviceScaleFactor: 1 }]]) {
    if (process.env.ONLY && process.env.ONLY !== name) continue;
    const page = await (await browser.newContext(opts)).newPage();
    const problems = [];
    page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) problems.push(m.text()); });
    page.on('pageerror', (e) => problems.push(String(e)));
    const shot = (tag) => page.screenshot({ path: `${out}/${name}-${tag}.png` });
    const A = (fn, arg) => page.evaluate(fn, arg);
    await page.goto(server.url, { waitUntil: 'load' });
    await page.waitForFunction(() => document.body.dataset.state === 'ready' && window.__showcase?.triangles > 0, null, { timeout: 30000 });
    await page.waitForTimeout(1200);
    if (want.has('intro')) await shot('01-intro');
    await page.click('#btn-inspect');
    await page.waitForFunction(() => document.body.dataset.mode === 'free' && !window.__showcase.busy);
    await page.waitForTimeout(2600);
    if (want.has('inspect')) await shot('02-inspect');
    if (want.has('engine')) {
      await page.click('#btn-engine');
      await page.waitForTimeout(700);
      await shot('02b-engine-row');
      await page.click('#btn-engine');
      await page.waitForTimeout(500);
    }
    if (want.has('wing')) {
      await A(() => window.__showcase.rig.setViewMode('normal', true));
      await A(() => window.__showcase.app.environment.set('wing'));
      await page.waitForTimeout(2600);
      await shot('03-wing');
      await A(() => window.__showcase.app.environment.set('studio'));
      await page.waitForTimeout(1800);
    }
    if (want.has('card')) {
      await A(() => window.__showcase.app.hotspots.open('turbine'));
      await page.waitForTimeout(2600);
      await shot('04-card');
      await A(() => window.__showcase.app.hotspots.close());
      await page.waitForTimeout(1500);
    }
    if (want.has('takeoff')) {
      await A(() => { const a = window.__showcase.app; a.regimes.set('takeoff', true); });
      await page.waitForTimeout(2200);
      await shot('05-takeoff');
      await A(() => window.__showcase.app.regimes.set('cruise', true));
    }
    if (want.has('section')) {
      await A(() => { const a = window.__showcase.app; a.rig.setViewMode('normal', true); return a.section.set(0.5, true); });
      await page.waitForTimeout(1200);
      await shot('06-section-050');
      await A(() => window.__showcase.app.section.set(0, true));
      await page.waitForTimeout(600);
    }
    if (want.has('story')) {
      await page.click('#btn-story-top');
      const seen = new Set(); const t0 = Date.now();
      while (Date.now() - t0 < 90000) {
        const c = await A(() => document.querySelector('#story .story-count')?.textContent ?? '');
        const n = c.slice(0, 2);
        if (n && !seen.has(n)) {
          seen.add(n);
          if (n === '01') { await page.waitForTimeout(1200); await shot('07-story-01a-wing'); await page.waitForTimeout(3600); }
          else await page.waitForTimeout(5400);
          await shot(`07-story-${n}`);
        }
        const done = await A(() => document.querySelector('#story [data-act="play"]')?.getAttribute('aria-label'));
        if (seen.size === 6 && /again|Yeniden/i.test(done ?? '')) break;
        await page.waitForTimeout(400);
      }
      const env = await A(() => window.__showcase.app.environment.current);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(2500);
      await shot('08-after-story');
      console.log(name, 'story steps', [...seen].join(','), 'env during end', env, 'env after exit', await A(() => window.__showcase.app.environment.current));
    }
    if (want.has('tr')) {
      await A(() => window.__showcase.app.hotspots.close?.());
      await page.click('.lang:not(.intro-lang) button[data-lang="tr"]');
      await page.waitForTimeout(1200);
      await shot('09-tr');
    }
    console.log(name, 'console problems:', problems.slice(0, 4));
    await page.close();
  }
} finally { await browser.close(); server.stop(); }
