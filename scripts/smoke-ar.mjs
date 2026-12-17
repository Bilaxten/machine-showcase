// Smoke checks for AR ("see it in your space"): the AR files themselves (static), the button on emulated devices (iPhone Safari, Android
// Chrome, WebView, desktop), the exact links it builds, the size choice, the embed tool, and that nothing AR-related is fetched until a tap.
// A real phone is still needed for the viewers themselves. Hooked from smoke.mjs: SMOKE_ONLY=ar runs only this.
// Called as smokeAr({ newContext, url, check, watch, ready }).
import { existsSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('../dist/products/turbofan/', import.meta.url));
const UA = {
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
  pixel: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
  webview: 'Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0.0.0 Mobile Safari/537.36',
  firefox: 'Mozilla/5.0 (Android 14; Mobile; rv:127.0) Gecko/127.0 Firefox/127.0',
};
/** iOS Safari answers relList.supports('ar') with true; headless Chromium does not, so the iPhone cases stub exactly that answer. */
const STUB_AR = () => { const s = DOMTokenList.prototype.supports; DOMTokenList.prototype.supports = function (t) { return t === 'ar' ? true : s.call(this, t); }; };

export async function smokeAr({ newContext, url, check, watch, ready }) {
  const rel = (p) => new URL(p, url).href;
  const sizes = JSON.parse(readFileSync(`${dir}product.json`, 'utf8')).ar.sizes;
  const e = encodeURIComponent;
  const intent = (glb, title) => `intent://arvr.google.com/scene-viewer/1.0?file=${e(rel(`products/turbofan/${glb}`))}&mode=ar_preferred&resizable=true&title=${e(title)}&link=${e(url)}#Intent;scheme=https;package=com.google.android.googlequicksearchbox;action=android.intent.action.VIEW;S.browser_fallback_url=${e(url)};end;`;

  // ---- the files ----------------------------------------------------------------------------------------------------------
  for (const s of sizes) {
    const usdz = `${dir}${s.usdz}`, glb = `${dir}${s.glb}`;
    check(`ar files (${s.id}): both exist and stay <= 6 MB`, existsSync(usdz) && existsSync(glb) && statSync(usdz).size <= 6 * 1048576 && statSync(glb).size <= 6 * 1048576, `${(statSync(usdz).size / 1048576).toFixed(2)} / ${(statSync(glb).size / 1048576).toFixed(2)} MB`);
    const u = readFileSync(usdz);
    check(`ar files (${s.id}): the USDZ is a zip archive (PK header) and its first file starts on a 64-byte boundary`, u.toString('latin1', 0, 2) === 'PK' && (30 + u.readUInt16LE(26) + u.readUInt16LE(28)) % 64 === 0);
    const g = readFileSync(glb);
    const jsonLen = g.readUInt32LE(12), j = JSON.parse(g.toString('utf8', 20, 20 + jsonLen));
    const pos = j.meshes.flatMap((m) => m.primitives).map((p) => j.accessors[p.attributes.POSITION]);
    const lo = [0, 1, 2].map((k) => Math.min(...pos.map((a) => a.min[k]))), hi = [0, 1, 2].map((k) => Math.max(...pos.map((a) => a.max[k])));
    check(`ar files (${s.id}): GLB 2.0, plain (no extension), <= 10 materials, one mesh per material, float positions`,
      g.toString('latin1', 0, 4) === 'glTF' && g.readUInt32LE(4) === 2 && !j.extensionsUsed && !j.extensionsRequired && j.materials.length <= 10 && j.meshes.length === j.materials.length && pos.every((a) => a.componentType === 5126), JSON.stringify({ ext: j.extensionsUsed, mats: j.materials.length, meshes: j.meshes.length }));
    check(`ar files (${s.id}): GLB is ${s.lengthM} m long (x), stands on y = 0, centred; carries the CC BY credit`,
      Math.abs(hi[0] - lo[0] - s.lengthM) < 0.002 && Math.abs(lo[1]) < 1e-4 && Math.abs(lo[0] + hi[0]) < 0.002 && /hakai315/.test(j.asset.copyright) && /CC BY 4\.0/.test(j.asset.copyright), `${(hi[0] - lo[0]).toFixed(4)} m, floor ${lo[1]}, ${j.asset.copyright?.slice(0, 40)}`);
  }

  // the intro screen covers the header on a phone (as for every tool): the cases start in the viewer, as after Inspect
  const open = async (opts, q = '#view=normal', stub = false) => {
    const ctx = await newContext({ deviceScaleFactor: 2, ...opts });
    if (stub) await ctx.addInitScript(STUB_AR);
    const page = await ctx.newPage();
    watch(page);
    const asked = [];
    page.on('request', (r) => asked.push(r.url()));
    await page.goto(url + q);
    await ready(page);
    await page.waitForTimeout(600);
    return { ctx, page, asked };
  };
  const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
  const arAsks = (asked) => asked.filter((u) => /\/ar\/|\.usdz|engine-ar|50cm/.test(u));
  const btn = (page) => page.evaluate(() => { const b = document.getElementById('btn-ar'); if (!b) return null; const r = b.getBoundingClientRect(); return { shown: b.getClientRects().length > 0 && getComputedStyle(b).visibility !== 'hidden', in: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight, w: r.width, h: r.height, label: b.getAttribute('aria-label'), expanded: b.getAttribute('aria-expanded'), inHeader: !!b.closest('.top-actions'), text: b.textContent.trim(), title: b.title }; });
  const links = (page) => page.evaluate(() => [...document.querySelectorAll('#ar-pop a.ar-opt')].map((a) => ({ href: a.getAttribute('href'), rel: a.getAttribute('rel'), img: !!a.querySelector(':scope > img'), text: a.textContent.trim(), vis: a.getClientRects().length > 0, box: (({ left, right, top, bottom, height }) => ({ left, right, top, bottom, height }))(a.getBoundingClientRect()) })));
  const popOpen = (page) => page.evaluate(() => document.getElementById('ar-pop')?.classList.contains('open') ?? false);

  // ---- desktop: nothing, and nothing fetched --------------------------------------------------------------------------------
  {
    const { ctx, page, asked } = await open({ viewport: { width: 1440, height: 900 } });
    try {
      check('ar desktop: no AR button, no AR popover', (await btn(page)) === null && (await page.locator('#ar-pop').count()) === 0);
      check('ar desktop: no AR file requested on the first visit', arAsks(asked).length === 0, arAsks(asked).join());
    } finally { await ctx.close(); }
  }
  // ---- iPhone Safari --------------------------------------------------------------------------------------------------------
  {
    const { ctx, page, asked } = await open({ ...phone, userAgent: UA.iphone, locale: 'en-US' }, undefined, true);
    try {
      const b = await btn(page);
      check('ar iPhone: the AR button is there, in the header as a 34-44 px icon, inside the screen, labelled for screen readers', !!b && b.shown && b.in && b.inHeader && b.w >= 34 && b.w <= 44 && b.h >= 34 && b.label === 'View in AR' && b.expanded === 'false', JSON.stringify(b));
      const bad = await page.evaluate(() => { const t = document.querySelector('#top'), r = t.getBoundingClientRect(); const kids = [...document.querySelectorAll('#top .top-actions > .btn')].filter((x) => x.getClientRects().length).map((x) => x.getBoundingClientRect()); const ov = kids.some((k, i) => kids.some((m, j) => j > i && k.left < m.right - 1 && m.left < k.right - 1)); return { over: ov, sw: document.documentElement.scrollWidth > innerWidth, h: Math.round(r.height), tH: document.getElementById('title').getBoundingClientRect().height }; });
      check('ar iPhone: the header tools do not overlap and the page has no horizontal overflow', !bad.over && !bad.sw, JSON.stringify(bad));
      check('ar iPhone: nothing AR-related was requested on load', arAsks(asked).length === 0, arAsks(asked).join());
      await page.locator('#btn-ar').tap();
      await page.waitForTimeout(450);
      let l = await links(page);
      check('ar iPhone: the tap opens a two-option choice (real size / tabletop) and aria-expanded follows', (await popOpen(page)) && l.length === 2 && (await btn(page)).expanded === 'true' && l[0].text === 'Real length · 4.5 m' && l[1].text === 'Tabletop · 50 cm', JSON.stringify(l.map((x) => x.text)));
      check('ar iPhone: each option is its own <a rel="ar"> with an <img> child, linking the USDZ (no allowsContentScaling=0, so pinch stays on)',
        l.length === 2 && l.every((x) => x.rel === 'ar' && x.img && x.vis) && l[0].href === rel('products/turbofan/ar/engine.usdz') && l[1].href === rel('products/turbofan/ar/engine-50cm.usdz') && l.every((x) => !/allowsContentScaling/i.test(x.href)), JSON.stringify(l.map((x) => [x.href, x.rel, x.img])));
      check('ar iPhone: the options are 44+ px high and inside the screen', l.every((x) => x.box.height >= 44 && x.box.left >= 0 && x.box.right <= 390 && x.box.bottom <= 844), JSON.stringify(l.map((x) => x.box)));
      check('ar iPhone: opening the choice still fetched no AR file', arAsks(asked).length === 0, arAsks(asked).join());
      await page.screenshot({ path: fileURLToPath(new URL('../test-results/ar-iphone-choice.png', import.meta.url)) });
      await page.keyboard.press('Escape');
      await page.waitForTimeout(450);
      check('ar iPhone: Esc closes the choice and focus returns to the AR button', !(await popOpen(page)) && (await page.evaluate(() => document.activeElement?.id)) === 'btn-ar');
      await page.locator('#btn-ar').tap();
      await page.waitForTimeout(450);
      await page.touchscreen.tap(195, 500);
      await page.waitForTimeout(450);
      check('ar iPhone: a tap outside closes the choice', !(await popOpen(page)));
      await page.locator('#btn-ar').tap();
      await page.waitForTimeout(450);
      await page.locator('#btn-help').tap();
      await page.waitForTimeout(450);
      check('ar iPhone: one popover at a time (opening Help closes the AR choice)', !(await popOpen(page)) && (await page.evaluate(() => document.getElementById('help').classList.contains('open'))));
      await page.keyboard.press('Escape');
      await page.evaluate(() => document.querySelector('#controls .lang button[data-lang="tr"]').click());
      await page.waitForTimeout(700);
      const tr = await btn(page);
      await page.locator('#btn-ar').tap();
      await page.waitForTimeout(450);
      l = await links(page);
      check('ar iPhone: Turkish labels follow the language switch', tr.label === "AR'da gör" && l[0].text === 'Gerçek uzunluk · 4,5 m' && l[1].text === 'Masa üstü · 50 cm', JSON.stringify({ tr, t: l.map((x) => x.text) }));
      // keyboard: Enter on the button opens the choice and focus moves to the first option
      await page.keyboard.press('Escape');
      await page.waitForTimeout(450);
      await page.focus('#btn-ar');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(450);
      check('ar iPhone: Enter on the button opens the choice and puts focus on the first option', await page.evaluate(() => document.activeElement?.classList.contains('ar-opt')));
    } finally { await ctx.close(); }
  }
  // iPad (desktop-class UA, touch): the same path
  {
    const { ctx, page } = await open({ viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true, userAgent: UA.iphone.replace('iPhone; CPU iPhone OS 17_5', 'iPad; CPU OS 17_5') }, undefined, true);
    try {
      const b = await btn(page);
      check('ar iPad (820x1180): the AR button is in the header and inside the screen', !!b && b.shown && b.in && b.inHeader, JSON.stringify(b));
    } finally { await ctx.close(); }
  }
  // iOS Safari that cannot do AR Quick Look (relList.supports("ar") false)
  {
    const { ctx, page } = await open({ ...phone, userAgent: UA.iphone }, undefined, false);
    try { check('ar iPhone without relList "ar" support: no AR button', (await btn(page)) === null); } finally { await ctx.close(); }
  }
  // ---- Android --------------------------------------------------------------------------------------------------------------
  {
    const { ctx, page, asked } = await open({ ...phone, userAgent: UA.pixel });
    try {
      const b = await btn(page);
      check('ar Android Chrome: the AR button is there, in the header, inside the screen', !!b && b.shown && b.in && b.inHeader && b.label === 'View in AR', JSON.stringify(b));
      await page.locator('#btn-ar').tap();
      await page.waitForTimeout(450);
      const l = await links(page);
      const title = (s) => `High-bypass turbofan · ${s}`;
      check('ar Android Chrome: the Scene Viewer intents are exact (GLB, ar_preferred, resizable=true, title, link and fallback back to the page)',
        l.length === 2 && l[0].href === intent('ar/engine-ar.glb', title('Real length · 4.5 m')) && l[1].href === intent('ar/engine-ar-50cm.glb', title('Tabletop · 50 cm')) && l.every((x) => !x.rel), JSON.stringify(l.map((x) => x.href)));
      check('ar Android Chrome: no AR file requested on load or when the choice opens', arAsks(asked).length === 0, arAsks(asked).join());
      await page.evaluate(() => document.querySelector('#controls .lang button[data-lang="tr"]').click());
      await page.waitForTimeout(700);
      const t = await links(page);
      check('ar Android Chrome: the intent title follows the language', t[0].href === intent('ar/engine-ar.glb', 'Yüksek bypass oranlı turbofan · Gerçek uzunluk · 4,5 m'), t[0].href);
    } finally { await ctx.close(); }
  }
  for (const [name, ua] of [['Android WebView', UA.webview], ['Android Firefox', UA.firefox]]) {
    const { ctx, page } = await open({ ...phone, userAgent: ua });
    try { check(`ar ${name}: no AR button`, (await btn(page)) === null); } finally { await ctx.close(); }
  }
  // ---- embed ----------------------------------------------------------------------------------------------------------------
  {
    const { ctx, page } = await open({ ...phone, userAgent: UA.pixel }, '?embed=1');
    try { check('ar embed on Android: off by default (the default bar has no AR)', (await btn(page)) === null || !(await btn(page)).shown); } finally { await ctx.close(); }
  }
  {
    const { ctx, page } = await open({ ...phone, userAgent: UA.pixel }, '?embed=1&tools=explode,ar');
    try {
      const b = await btn(page);
      await page.locator('#btn-ar').tap();
      await page.waitForTimeout(450);
      check('ar embed on Android: tools=ar puts the button in the bar and its choice opens', !!b && b.shown && b.in && !b.inHeader && (await popOpen(page)) && (await links(page)).every((x) => x.vis), JSON.stringify(b));
    } finally { await ctx.close(); }
  }
  {
    const { ctx, page } = await open({ viewport: { width: 700, height: 460 } }, '?embed=1&tools=explode,ar');
    try { check('ar embed on desktop: tools=ar shows no button (the device cannot do AR)', (await btn(page)) === null); } finally { await ctx.close(); }
  }
  // the configurator (opened on a desktop) offers the tool, off by default, and writes it into the address
  {
    const { ctx, page } = await open({ viewport: { width: 1440, height: 900 } });
    try {
      await page.locator('#btn-embed').click();
      await page.waitForSelector('#embed-config.open .ecfg-toollist input[value=ar]', { timeout: 4000 });
      const box = page.locator('#embed-config .ecfg-toollist input[value=ar]');
      const off = !(await box.isChecked());
      const label = await page.locator('#embed-config .ecfg-toollist label:has(input[value=ar])').innerText();
      const code0 = await page.locator('.ecfg-code').inputValue();
      await box.check();
      const code1 = await page.locator('.ecfg-code').inputValue();
      check('ar configurator: "View in AR" is offered, unchecked by default, and checking it adds ar to tools=', off && label === 'View in AR' && !/tools=[^"&]*ar/.test(code0) && /tools=[^"&]*\bar\b/.test(code1), `${label} ${code1.match(/src="([^"]+)"/)?.[1]}`);
    } finally { await ctx.close(); }
  }
  // About lists the AR files
  {
    const { ctx, page } = await open({ viewport: { width: 1440, height: 900 } });
    try {
      await page.locator('#btn-about').click();
      await page.waitForTimeout(500);
      const txt = await page.locator('#about-body').innerText();
      check('ar About: the credits section lists AR (real size or 50 cm, generic model)', /AR\s*[\r\n\t ]+.*4\.483 m.*50 cm/s.test(txt), txt.slice(txt.indexOf('AR'), txt.indexOf('AR') + 120));
    } finally { await ctx.close(); }
  }
}
