// Smoke checks for embed mode (?embed=1), its URL parameters, the embed configurator and "Save view as PNG".
// Hooked from smoke.mjs: SMOKE_ONLY=embed runs only this. Called as smokeEmbed({ newContext, url, check, watch, ready }).
import { readFileSync } from 'node:fs';
import sharp from 'sharp';

const SIZE = (page) => page.evaluate(() => ({ sw: document.documentElement.scrollWidth, sh: document.documentElement.scrollHeight, iw: innerWidth, ih: innerHeight }));
/** Ids of the bar tools that are shown (the explode button counts for the explode tool). */
// the tools an embed offers: on a phone width the dock keeps Explode / View / Tour in the bar and the rest in More, so a tool counts when it is not switched off by `tools` and sits in the bar or the More group
const tools = (page) => page.evaluate(() => {
  const out = [];
  for (const b of document.querySelectorAll('#controls .btn.tool, .lang:not(.intro-lang)')) {
    const id = b.id.replace(/^btn-/, '') || 'lang';
    if (['more', 'panel-done', 'viewmenu', 'inside', 'embed-more'].includes(id) || b.hasAttribute('data-embed-off') || b.hidden) continue;
    if (b.getClientRects().length > 0 || b.closest('#more-panel')) out.push(id);
  }
  const seg = document.getElementById('view-seg');
  if (seg && !seg.hasAttribute('data-embed-off')) out.push('view');
  return out;
});
const visible = (page, sel) => page.evaluate((s) => { const e = document.querySelector(s); return !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden'; }, sel);
const DEFAULT = ['explode', 'view', 'airflow', 'reset', 'tour', 'png'];
const same = (a, b) => [...a].sort().join() === [...b].sort().join();

/** Clicks a tool; at phone widths the secondary ones sit in the More group, so it is opened first. */
async function clickTool(page, sel) {
  if (!(await page.locator(sel).isVisible()) && (await page.locator('#btn-more').isVisible())) { await page.click('#btn-more'); await page.waitForTimeout(300); }
  await page.click(sel);
}

export async function smokeEmbed({ newContext, url, check, watch, ready }) {
  const open = async (w, h, q, opts = {}) => {
    const ctx = await newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, acceptDownloads: true, ...opts });
    const page = await ctx.newPage();
    watch(page);
    await page.goto(url + q);
    await ready(page);
    await page.waitForTimeout(700);
    return { ctx, page };
  };

  // ---- defaults at 600x400 and 375x600 ----------------------------------------------------------------------------------
  for (const [w, h] of [[600, 400], [375, 600]]) {
    const { ctx, page } = await open(w, h, '?embed=1', w < 500 ? { hasTouch: true, isMobile: true } : {});
    try {
      const s = await SIZE(page);
      const bar = await page.evaluate(() => { const r = document.getElementById('controls').getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom }; });
      check(`embed ${w}x${h}: no overflow, the bar is inside the frame`, s.sw <= s.iw && s.sh <= s.ih && bar.l >= 0 && bar.r <= w && bar.b <= h && bar.t > 0, JSON.stringify({ s, bar }));
      check(`embed ${w}x${h}: opens the viewer (no intro), no title block, no About / Help, no parts sheet`,
        (await page.evaluate(() => document.body.dataset.mode)) === 'free' &&  !(await visible(page, '#btn-about')) && !(await visible(page, '#btn-help')) && !(await visible(page, '#sheet')) && !(await visible(page, '#parts-panel')) && !(await visible(page, '#intro')));
      check(`embed ${w}x${h}: the model credit line stays, and the product name is shown`, await visible(page, '#credit') && await visible(page, 'h1') && /turbofan/i.test(await page.locator('h1').first().innerText()));
      check(`embed ${w}x${h}: the default bar is ${DEFAULT.join(', ')}`, same(await tools(page), DEFAULT), (await tools(page)).join());
      const inBar = await page.evaluate(() => { const c = document.getElementById('controls').getBoundingClientRect(); return [...document.querySelectorAll('#controls .btn.tool')].filter((b) => b.getClientRects().length).every((b) => { const r = b.getBoundingClientRect(); return r.left >= c.left - 1 && r.right <= c.right + 1; }); });
      check(`embed ${w}x${h}: every tool button sits inside the bar`, inBar);
    } finally { await ctx.close(); }
  }

  // ---- the parameters --------------------------------------------------------------------------------------------------
  {
    const { ctx, page } = await open(600, 400, '?embed=1&lang=tr&accent=d4572a&env=wing&airflow=0&tools=explode,airflow&bg=transparent');
    try {
      const st = await page.evaluate(() => {
        const a = window.__showcase.app, root = document.documentElement;
        return { lang: root.lang, accent: root.style.getPropertyValue('--accent'), env: window.__showcase.environment.current, airflow: a.airflow.on, story: a.story.active, bg: getComputedStyle(document.body).backgroundColor, bgImg: getComputedStyle(document.body).backgroundImage, rootBg: getComputedStyle(root).backgroundColor };
      });
      check('embed params: lang=tr, accent=d4572a, airflow=0, and an old env=wing link opens the hangar (the wing is part of it now)', st.lang === 'tr' && st.accent === 'rgb(212 87 42)' && st.env === 'hangar' && st.airflow === false, JSON.stringify(st));
      check('embed params: bg=transparent clears the page background', st.bg === 'rgba(0, 0, 0, 0)' && st.bgImg === 'none' && st.rootBg === 'rgba(0, 0, 0, 0)', JSON.stringify(st));
      check('embed params: tools=explode,airflow shows only those two', same(await tools(page), ['explode', 'airflow']), (await tools(page)).join());
    } finally { await ctx.close(); }
  }
  {
    const { ctx, page } = await open(600, 400, '?embed=1&story=1');
    try {
      await page.waitForFunction(() => window.__showcase?.app?.story?.active, null, { timeout: 8000 }).catch(() => {});
      check('embed params: story=1 starts the story by itself', await page.evaluate(() => window.__showcase.app.story.active));
    } finally { await ctx.close(); }
  }
  {
    // the hash works as well as the query; a language, an environment and a view in the hash reach the same state
    const { ctx, page } = await open(600, 400, '#embed=1&lang=tr&view=xray&tools=explode,about,help,lang');
    try {
      const st = await page.evaluate(() => ({ embed: document.documentElement.dataset.embed, lang: document.documentElement.lang, view: window.__showcase.viewMode }));
      check('embed: #embed=1 in the hash works (lang, view)', st.embed === '1' && st.lang === 'tr' && st.view === 'xray', JSON.stringify(st));
      check('embed: tools=about,help,lang shows About, Help and the language switch', (await visible(page, '#btn-help')) && (await page.locator('#help #btn-about').count()) === 1 && (await page.evaluate(() => { const l = document.querySelector('.lang:not(.intro-lang)'); return !!l && !l.hasAttribute('data-embed-off'); })));
    } finally { await ctx.close(); }
  }
  {
    // invalid and hostile values are ignored; nothing is injected
    const evil = '?embed=1&lang=xx&accent=red%3Bcolor&env=%3Cb%3E&airflow=2&view=zzz&story=yes&bg=%22%3E%3Cscript%3Ewindow.__pwn=1%3C%2Fscript%3E&tools=%3Cimg%20src%3Dx%20onerror%3Dwindow.__pwn%3D1%3E,bogus';
    const { ctx, page } = await open(600, 400, evil);
    try {
      const st = await page.evaluate(() => ({ lang: document.documentElement.lang, accent: document.documentElement.style.getPropertyValue('--accent'), env: window.__showcase.environment.current, bg: document.documentElement.dataset.embedBg ?? null, pwn: window.__pwn ?? null, injected: document.querySelectorAll('img[src="x"], body script:not([src]):not(#poster-boot):not(#intro-boot)').length, story: window.__showcase.app.story.active }));
      check('embed params: invalid or hostile values are ignored (lang, accent, env, bg, story) and nothing is injected', st.lang === 'en' && st.accent === '' && st.env === 'studio' && st.bg === null && st.pwn === null && st.injected === 0 && st.story === false, JSON.stringify(st));
      check('embed params: unknown tools fall back to the default bar', same(await tools(page), DEFAULT), (await tools(page)).join());
    } finally { await ctx.close(); }
    const { ctx: c2, page: p2 } = await open(600, 400, '?embed=1&accent=f00');
    try { check('embed params: a three-digit hex accent works', (await p2.evaluate(() => document.documentElement.style.getPropertyValue('--accent'))) === 'rgb(255 0 0)'); }
    finally { await c2.close(); }
  }

  // ---- save view as PNG ------------------------------------------------------------------------------------------------
  {
    const { ctx, page } = await open(600, 400, '?embed=1');
    try {
      const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 8000 }), clickTool(page, '#btn-png')]);
      const name = dl.suggestedFilename();
      const path = await dl.path();
      const buf = readFileSync(path);
      const meta = await sharp(buf).metadata();
      const cv = await page.evaluate(() => ({ w: window.__showcase.stage.renderer.domElement.width, h: window.__showcase.stage.renderer.domElement.height }));
      check('png: the bar tool downloads a PNG named turbofan-<view>.png at the canvas resolution', /^turbofan-[a-z0-9-]+\.png$/.test(name) && buf.subarray(0, 4).toString('hex') === '89504e47' && meta.width === cv.w && meta.height === cv.h && buf.length > 5000, JSON.stringify({ name, meta: [meta.width, meta.height], cv, bytes: buf.length }));
      const stat = await sharp(buf).stats();
      check('png: the image is not blank (the model and the studio background are in it)', stat.channels.some((c) => c.stdev > 8), JSON.stringify(stat.channels.map((c) => Math.round(c.stdev))));
      await page.evaluate(() => window.__showcase.hotspots.open('fan'));
      await page.waitForTimeout(900);
      const [dl2] = await Promise.all([page.waitForEvent('download', { timeout: 8000 }), page.keyboard.press('p')]);
      check('png: the P key saves too; an open information point names the file', dl2.suggestedFilename() === 'turbofan-fan.png', dl2.suggestedFilename());
    } finally { await ctx.close(); }
    const { ctx: c2, page: p2 } = await open(600, 400, '?embed=1&tools=explode,view');
    try {
      let got = false;
      p2.once('download', () => { got = true; });
      await p2.keyboard.press('p');
      await p2.waitForTimeout(1200);
      check('png: without png in tools the button is hidden and P does nothing', !(await visible(p2, '#btn-png')) && !got);
    } finally { await c2.close(); }
    const { ctx: cd, page: pd } = await open(600, 480, '?embed=1&tools=dims');
    try {
      const st = await pd.evaluate(() => ({ dims: !!document.getElementById('btn-dims') && document.getElementById('btn-dims').getClientRects().length > 0, engineBtn: document.getElementById('btn-engine').getClientRects().length > 0, regimes: [...document.querySelectorAll('#engine-dock .dock-row')].filter((r) => r.getClientRects().length > 0).map((r) => r.id || 'row') }));
      await pd.click('#btn-dims');
      await pd.waitForTimeout(500);
      const on = await pd.evaluate(() => ({ lines: !document.getElementById('dims').hidden, hash: location.hash }));
      check('embed: tools=dims shows the Dimensions toggle in the bar (no Engine button, no regimes or section) and it works', st.dims && !st.engineBtn && st.regimes.length === 0 && on.lines, JSON.stringify({ st, on }));
    } finally { await cd.close(); }
    const { ctx: c3, page: p3 } = await open(600, 400, '?embed=1&bg=transparent');
    try {
      const [dl] = await Promise.all([p3.waitForEvent('download', { timeout: 8000 }), clickTool(p3, '#btn-png')]);
      const raw = await sharp(await dl.path()).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      let clear = 0; for (let i = 3; i < raw.data.length; i += 4) if (raw.data[i] === 0) clear++;
      check('png: a transparent embed saves a transparent background', clear > raw.info.width * raw.info.height * 0.1, `${clear} clear pixels`);
    } finally { await c3.close(); }
  }

  // ---- the configurator ------------------------------------------------------------------------------------------------
  {
    const ctx = await newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, permissions: process.env.BROWSER === 'webkit' ? [] : ['clipboard-read', 'clipboard-write'] }); // WebKit has no clipboard permission names (harness only)
    const page = await ctx.newPage();
    watch(page);
    try {
      await page.goto(url);
      await ready(page);
      await page.click('#btn-inspect');
      await page.waitForTimeout(1500);
      await page.click('#btn-viewlink');
      check('configurator: Embed is an item of the Share popover (no header button of its own)', (await visible(page, '#vl-embed')) && !(await page.locator('#btn-embed').count()));
      await page.click('#vl-embed');
      await page.waitForSelector('#embed-config.open');
      const code = () => page.inputValue('#embed-config .ecfg-code');
      const first = await code();
      check('configurator: a copy-ready <iframe> snippet at 600 x 400 with the embed address', /^<iframe src="[^"]*\?embed=1" width="600" height="400" /.test(first) && first.endsWith('</iframe>'), first);
      await page.waitForFunction(() => document.querySelector('#embed-config .ecfg-frame')?.getAttribute('src')?.includes('embed=1'), null, { timeout: 5000 });
      const fr = page.frames().find((f) => f.url().includes('embed=1'));
      await fr.waitForFunction(() => document.body.dataset.state === 'ready' && window.__showcase?.triangles > 0, null, { timeout: 20000 });
      check('configurator: the live preview is the embed (chrome-light, in an iframe)', await fr.evaluate(() => document.documentElement.dataset.embed === '1' && getComputedStyle(document.getElementById('intro')).display === 'none' && getComputedStyle(document.getElementById('sheet')).display === 'none'));
      await page.click('#embed-config [data-f=lang] [data-v=tr]');
      await page.fill('#embed-config .ecfg-color', '#d4572a');
      await page.check('#embed-config [data-f=airflow] input'); // the product opens with the airflow off now, so on is the change
      await page.check('#embed-config .ecfg-toollist input[value=story]');
      await page.uncheck('#embed-config .ecfg-toollist input[value=png]');
      await page.click('#embed-config [data-f=bg] [data-v=clear]');
      await page.fill('#embed-config .ecfg-w', '480');
      await page.fill('#embed-config .ecfg-h-in', '320');
      const s = await code();
      const q = new URL(/src="([^"]*)"/.exec(s)[1].replace(/&amp;/g, '&')).searchParams;
      check('configurator: the snippet follows the choices (lang, accent, airflow, tools, background, size)', q.get('embed') === '1' && q.get('lang') === 'tr' && q.get('accent') === 'd4572a' && q.get('airflow') === '1' && q.get('bg') === 'transparent' && q.get('tools') === 'explode,view,airflow,reset,tour,story' && /width="480" height="320"/.test(s), s);
      await page.waitForFunction(() => document.querySelector('#embed-config .ecfg-frame').getAttribute('src').includes('lang=tr'), null, { timeout: 5000 });
      await page.click('#embed-config .ecfg-copy');
      await page.waitForTimeout(200);
      // headless WebKit refuses clipboard reads (no permission name to grant): there only the confirmation is checked (harness limit)
      const clip = process.env.BROWSER === 'webkit' ? s : await page.evaluate(() => navigator.clipboard.readText());
      check('configurator: Copy puts the snippet on the clipboard and confirms', clip === s && (await page.textContent('#embed-config .ecfg-copy')) === 'Copied', clip.slice(0, 60));
      // the snippet runs: an iframe made from it loads the embed
      const probe = await ctx.newPage();
      await probe.setContent(s.replace(/src="[^"]*"/, (m) => m));
      let f2; for (let i = 0; i < 50 && !f2; i++) { f2 = probe.frames().find((f) => f.url().includes('embed=1')); if (!f2) await probe.waitForTimeout(100); }
      await f2.waitForFunction(() => document.body.dataset.state === 'ready', null, { timeout: 20000 });
      check('configurator: the pasted snippet loads the embed with its options', await f2.evaluate(() => document.documentElement.lang === 'tr' && document.documentElement.dataset.embedBg === 'transparent'));
      await probe.close();
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => document.getElementById('embed-config').hidden, null, { timeout: 2000 });
      check('configurator: Esc closes it', true);
      // TR strings
      await page.click('.lang:not(.intro-lang) button[data-lang="tr"]');
      await page.waitForTimeout(900);
      await page.click('#btn-viewlink');
      await page.click('#vl-embed');
      await page.waitForSelector('#embed-config.open');
      check('configurator: Turkish strings (item, title, Copy)', (await page.textContent('#vl-embed .lbl')) === 'Sitenize göm' && (await page.textContent('#ecfg-title')) === "Showroom'u sitenize gömün" && (await page.textContent('#embed-config .ecfg-copy')) === 'Kopyala');
      await page.keyboard.press('Escape');
      await page.click('#btn-viewlink');
      const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 8000 }), page.click('#vl-png')]);
      check('png: Save PNG in the Share popover of the normal page saves a view too', /^turbofan-[a-z0-9-]+\.png$/.test(dl.suggestedFilename()), dl.suggestedFilename());
    } finally { await ctx.close(); }
    const mctx = await newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
    const mp = await mctx.newPage();
    watch(mp);
    try {
      await mp.goto(url);
      await ready(mp);
      await mp.tap('#btn-inspect');
      await mp.waitForTimeout(1200);
      const where = await mp.evaluate(() => ({ share: document.getElementById('btn-viewlink').parentElement.className, shareShown: getComputedStyle(document.getElementById('btn-viewlink')).display !== 'none', embHeader: document.getElementById('btn-embed') ? 'present' : 'none', over: document.documentElement.scrollWidth > innerWidth }));
      check('phone: Share is the header icon (Embed is an item of its sheet), the bar keeps its five buttons, no overflow', where.share === 'top-actions' && where.shareShown && where.embHeader === 'none' && !where.over, JSON.stringify(where));
      await mp.tap('#btn-viewlink');
      await mp.waitForTimeout(300);
      await mp.tap('#vl-embed');
      await mp.waitForSelector('#embed-config.open');
      const o = await mp.evaluate(() => { const c = document.querySelector('#embed-config .modal-card'); const st = document.querySelector('#embed-config .ecfg-stage').getBoundingClientRect(), sc = document.querySelector('#embed-config .ecfg-scaler').getBoundingClientRect(); return { x: c.scrollWidth > c.clientWidth + 1, inside: sc.left >= st.left && sc.right <= st.right + 0.5 }; });
      check('phone: the configurator fits the screen without sideways scrolling, the preview fits its box', !o.x && o.inside, JSON.stringify(o));
    } finally { await mctx.close(); }
  }
}
