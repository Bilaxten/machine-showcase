// Smoke test for the sales page (dist/overview/): loads without console errors, requests no viewer / three.js code before the visitor
// starts the demo, the mailto carries the subject, the TR/EN toggle works, no horizontal scroll on a phone. Run `npm run build` first.
import './deadline.mjs';
import { chromium } from 'playwright';
import { serveDist } from './serve.mjs';

const checks = [];
const check = (name, ok, detail = '') => { checks.push(ok); console.log(`${ok ? 'ok  ' : 'FAIL'} landing: ${name}${detail ? ` (${detail})` : ''}`); };

const server = await serveDist();
const browser = await chromium.launch({ channel: 'chromium', headless: true, args: [(process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=metal'), '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US' });
  const page = await ctx.newPage();
  const errors = [], urls = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('requestfailed', (r) => errors.push(`failed: ${r.url()}`));
  page.on('request', (r) => urls.push(new URL(r.url()).pathname));
  await page.goto(`${server.url}overview/`);
  await page.waitForLoadState('networkidle');
  await page.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 500) { window.scrollTo({ top: y, behavior: 'instant' }); await new Promise((r) => setTimeout(r, 60)); } window.scrollTo({ top: 0, behavior: 'instant' }); });
  await page.waitForLoadState('networkidle');
  check('loads with no console errors or failed requests', errors.length === 0, errors.slice(0, 3).join(' | '));
  const heavy = urls.filter((u) => /\/assets\/(index|GLTFLoader|three|meshopt|draco|environment)|model\.glb|\/products\/|\/vendor\//.test(u));
  check('no three.js / viewer chunk and no model requested before interaction', heavy.length === 0, heavy.join(', '));
  const imgs = await page.evaluate(() => [...document.querySelectorAll('img')].map((i) => ({ ok: i.complete && i.naturalWidth > 0, alt: i.alt })));
  check('all images load; shots have alt text', imgs.every((i) => i.ok) && imgs.filter((i) => i.alt).length >= 5, `${imgs.length} images`);

  // language: EN first (browser locale), toggle to TR and back
  const lang = () => page.evaluate(() => document.documentElement.lang);
  const vis = (sel) => page.locator(sel).first().innerText();
  check('opens in the browser language (en)', (await lang()) === 'en' && /buyer's hands/.test(await vis('h1')));
  const mailEn = await page.locator('a.btn-primary[data-mail]').first().getAttribute('href');
  check('EN mailto has the subject', /^mailto:[^?]+\?subject=Showroom%20demo%20request/.test(mailEn ?? ''), mailEn);
  await page.locator('.lang button[data-lang="tr"]').click();
  check('TR toggle switches language, headline, pressed state and image', (await lang()) === 'tr' && /müşterinin elinde/.test(await vis('h1'))
    && (await page.locator('.lang button[data-lang="tr"]').getAttribute('aria-pressed')) === 'true'
    && /explode-tr\.webp$/.test(await page.locator('img[data-shot="explode"]').getAttribute('src') ?? ''));
  const mailTr = await page.locator('a.btn-primary[data-mail]').first().getAttribute('href');
  check('TR mailto has the subject', /subject=Showroom%20demo%20talebi/.test(mailTr ?? ''), mailTr);
  await page.locator('.lang button[data-lang="en"]').click();
  check('toggle back to EN', (await lang()) === 'en' && /buyer's hands/.test(await vis('h1')));

  // phone: no sideways scroll
  const m = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  const ph = await m.newPage();
  await ph.goto(`${server.url}overview/`); await ph.waitForLoadState('networkidle');
  check('phone 390: no horizontal scroll', await ph.evaluate(() => document.documentElement.scrollWidth <= 390));
  await m.close();

  // the demo starts only on a click, and then loads the viewer
  const before = urls.length;
  await page.locator('#launch').click();
  await page.waitForSelector('#demo iframe', { timeout: 5000 });
  await page.waitForFunction(() => document.querySelector('#demo iframe').contentDocument?.body?.dataset.state === 'ready', null, { timeout: 40000 }).catch(() => {});
  const after = urls.slice(before);
  check('launching the demo loads the viewer in an iframe', after.some((u) => /\/assets\/index-.*\.js$/.test(u)) && after.some((u) => /model\.glb$/.test(u)), `${after.length} requests`);
} finally { await browser.close(); server.stop(); }
if (checks.includes(false)) { console.log(`landing smoke: ${checks.filter((c) => !c).length} FAILED`); process.exit(1); }
console.log(`landing smoke: ${checks.length} checks passed`);
