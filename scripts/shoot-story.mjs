// Screenshots of story mode, operating regimes and the section cut (desktop + iPhone 13 portrait), for a visual review.
//   node scripts/shoot-story.mjs [baseUrl] [outDir]
import { chromium, devices } from 'playwright';
import { mkdirSync } from 'node:fs';

const base = process.argv[2] ?? 'http://localhost:5191/';
const out = process.argv[3] ?? 'test-results/story';
mkdirSync(out, { recursive: true });
const GPU = [(process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=metal'), '--enable-gpu', '--ignore-gpu-blocklist'];

const fps = (page, ms = 2500) => page.evaluate((ms) => new Promise((res) => {
  let n = 0; const t0 = performance.now();
  const f = (t) => { n++; if (t - t0 < ms) requestAnimationFrame(f); else res(Math.round((n * 1000) / (t - t0))); };
  requestAnimationFrame(f);
}), ms);

async function run(tag, ctxOpts) {
  const browser = await chromium.launch({ args: GPU });
  try {
    const ctx = await browser.newContext({ ...ctxOpts, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    const problems = [];
    page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) problems.push(m.text()); });
    page.on('pageerror', (e) => problems.push(String(e)));
    await page.goto(base, { waitUntil: 'load' });
    await page.waitForFunction(() => document.body.dataset.state === 'ready' && window.__showcase?.triangles > 0, null, { timeout: 30000 });
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${out}/${tag}-00-intro.png` });
    await page.click('#btn-inspect');
    await page.waitForTimeout(3200);
    await page.screenshot({ path: `${out}/${tag}-01-inspect-invite.png` });
    const fpsInspect = await fps(page);

    // regimes
    for (const id of ['idle', 'cruise', 'takeoff']) {
      await page.click(`[data-regime="${id}"]`);
      await page.waitForTimeout(1800);
      await page.screenshot({ path: `${out}/${tag}-02-regime-${id}.png` });
    }
    // section 0.5 and 1 (normal view), then with casing off + explode
    await page.evaluate(() => { const a = window.__showcase.app; a.rig.setViewMode('normal', true); a.regimes.set('takeoff', true); });
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${out}/${tag}-02-regime-takeoff-normal.png` });
    await page.evaluate(() => window.__showcase.app.regimes.set('cruise', true));
    await page.evaluate(() => window.__showcase.app.section.set(0.5, true));
    await page.waitForTimeout(900);
    await page.screenshot({ path: `${out}/${tag}-03-section-050.png` });
    await page.evaluate(() => window.__showcase.app.section.set(1, true));
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${out}/${tag}-03-section-100.png` });
    await page.evaluate(() => { const a = window.__showcase.app; a.rig.setViewMode('casingoff', true); void a.rig.animateExplode(0.5); a.section.set(0.6, true); });
    await page.waitForTimeout(2400);
    await page.screenshot({ path: `${out}/${tag}-03-section-casingoff-explode.png` });
    const fpsSection = await fps(page);
    const hash = await page.evaluate(() => location.hash);
    await page.evaluate(() => { const a = window.__showcase.app; a.section.set(0, true); a.rig.animateExplode(0); });
    await page.waitForTimeout(1500);

    // story
    await page.click('#btn-story-top');
    const seen = new Set();
    const t0 = Date.now();
    let fpsStory = 0;
    while (Date.now() - t0 < 80000) {
      const c = await page.evaluate(() => document.querySelector('#story .story-count')?.textContent ?? '');
      const n = c.slice(0, 2);
      if (n && !seen.has(n)) {
        seen.add(n);
        await page.waitForTimeout(n === '01' ? 6200 : 5600); // camera flight done, caption read
        await page.screenshot({ path: `${out}/${tag}-04-story-${n}.png` });
        if (n === '03') fpsStory = await fps(page, 2000);
      }
      const done = await page.evaluate(() => document.querySelector('#story [data-act="play"]')?.getAttribute('aria-label'));
      if (seen.size === 6 && /again|Yeniden/i.test(done ?? '')) break;
      await page.waitForTimeout(400);
    }
    await page.screenshot({ path: `${out}/${tag}-04-story-end.png` });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(2500);
    await page.screenshot({ path: `${out}/${tag}-05-after-esc.png` });
    const active = await page.evaluate(() => window.__showcase.app.story.active);
    console.log(JSON.stringify({ tag, steps: [...seen], fpsInspect, fpsSection, fpsStory, hash, activeAfterEsc: active, problems: problems.slice(0, 6) }));
  } finally { await browser.close(); }
}

const only = process.env.ONLY;
if (!only || only === 'desktop') await run('desktop', { viewport: { width: 1440, height: 900 } });
if (!only || only === 'iphone13') await run('iphone13', { ...devices['iPhone 13'] });
