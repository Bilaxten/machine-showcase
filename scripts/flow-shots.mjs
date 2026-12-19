// Flow shots (turbofan airflow, pump water flow): desktop and phone stills, a contact sheet and two short clips, on the built site.
// Usage: node scripts/flow-shots.mjs [outDir]   (run `npm run build` first). Clips are recorded by Playwright, then encoded with NVENC.
import { chromium } from 'playwright';
import sharp from 'sharp';
import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { serveDist } from './serve.mjs';

const out = process.argv[2] ?? 'C:/Users/ugury/Documents/Projects/machine-showcase-assets/v2-research/flow';
mkdirSync(out, { recursive: true });
const server = await serveDist();
const browser = await chromium.launch({ channel: 'chromium', headless: true, args: [(process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=metal'), '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
const ready = (p) => p.waitForFunction(() => document.body.dataset.state === 'ready' && window.__showcase?.triangles > 0, null, { timeout: 60000 });
const shots = [];
try {
  const scenes = [
    ['turbofan-idle-normal', '', 'normal', "app.regimes.set('idle', true)"],
    ['turbofan-idle-xray', '', 'xray', "app.regimes.set('idle', true)"],
    ['turbofan-takeoff-normal', '', 'normal', "app.regimes.set('takeoff', true)"],
    ['turbofan-takeoff-xray', '', 'xray', "app.regimes.set('takeoff', true)"],
    ['pump-normal', '?product=pump-set', 'normal', ''],
    ['pump-xray', '?product=pump-set', 'xray', ''],
    ['pump-cutaway', '?product=pump-set', 'casingoff', ''],
  ];
  const only = process.env.PUMP_ONLY ? scenes.filter((x) => x[0].startsWith('pump')) : scenes;
  const tag = process.env.TAG ?? '';
  for (const [dev, vp, mobile] of process.env.CLIPS_ONLY ? [] : [['desktop', { width: 1440, height: 900 }, false], ['phone', { width: 390, height: 844 }, true]]) {
    const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile, locale: 'en-US' });
    for (const [name, q, view, js] of only) {
      const page = await ctx.newPage();
      const errs = [];
      page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
      await page.goto(`${server.url}${q}#lang=en&airflow=1&view=${view}`, { waitUntil: 'domcontentloaded', timeout: 90000 });
      await ready(page);
      await page.locator('#btn-inspect').click().catch(() => {});
      await page.waitForTimeout(1200);
      if (js) await page.evaluate(`(() => { const app = window.__showcase.app; ${js}; })()`);
      await page.waitForTimeout(2800);
      const f = `${out}/${tag}${dev}-${name}.png`;
      await page.screenshot({ path: f });
      shots.push({ f, label: `${dev} ${name}`, dev });
      if (errs.length) console.log('console errors', name, errs.slice(0, 2));
      await page.close();
    }
    await ctx.close();
  }
  // contact sheet: desktop 4 + 3 at 720 wide, phones 7 at 195 wide
  if (!process.env.CLIPS_ONLY) {
  const tile = async (s, w) => sharp(s.f).resize({ width: w }).extend({ bottom: 22, background: '#111' }).composite([]).toBuffer();
  const d = shots.filter((s) => s.dev === 'desktop'), p = shots.filter((s) => s.dev === 'phone');
  const dW = 720, pW = 195;
  const dt = await Promise.all(d.map((s) => sharp(s.f).resize({ width: dW }).toBuffer()));
  const pt = await Promise.all(p.map((s) => sharp(s.f).resize({ width: pW }).toBuffer()));
  const dH = Math.round(dW * 900 / 1440), pH = Math.round(pW * 844 / 390);
  const cols = 2, rowsD = Math.ceil(d.length / cols);
  const W = dW * cols, H = rowsD * dH + pH + 8;
  const comp = [];
  dt.forEach((b, i) => comp.push({ input: b, left: (i % cols) * dW, top: Math.floor(i / cols) * dH }));
  pt.forEach((b, i) => comp.push({ input: b, left: i * (pW + 4), top: rowsD * dH + 8 }));
  await sharp({ create: { width: Math.max(W, pt.length * (pW + 4)), height: H, channels: 3, background: '#0b0c0d' } }).composite(comp).png().toFile(`${out}/${process.env.SHEET ?? 'sheet'}.png`);
  void tile;
  }

  // clips: 4 s each, 1280x720
  for (const [name, q, js] of (process.env.PUMP_ONLY ? [] : [['turbofan-takeoff', '', "app.regimes.set('idle', true); setTimeout(() => app.regimes.set('takeoff'), 1200)"]]).concat([['pump-running' + (process.env.TAG ? '-v2' : ''), '?product=pump-set', '']])) {
    // CDP screencast (frames with real timestamps) instead of recordVideo, which captures at about 25 fps: the frames are laid out on a 60 fps grid
    const dir = `${out}/_rec`;
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await ctx.newPage();
    await page.goto(`${server.url}${q}#lang=en&view=xray`, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await ready(page);
    await page.locator('#btn-inspect').click().catch(() => {});
    await page.waitForTimeout(1500);
    const cdp = await ctx.newCDPSession(page);
    const frames = [];
    cdp.on('Page.screencastFrame', (e) => { frames.push({ t: e.metadata.timestamp, data: e.data }); cdp.send('Page.screencastFrameAck', { sessionId: e.sessionId }).catch(() => {}); });
    await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: 1280, maxHeight: 720, everyNthFrame: 1 });
    await page.waitForTimeout(500);
    await page.evaluate(`(() => { const app = window.__showcase.app; ${js}; app.airflow.set(true); })()`);
    await page.waitForTimeout(4800);
    await cdp.send('Page.stopScreencast');
    await ctx.close();
    const tEnd = frames.at(-1).t, keep = frames.filter((f) => f.t >= tEnd - 4.2);
    const lines = [];
    keep.forEach((f, i) => {
      const file = `${dir}/f${String(i).padStart(5, '0')}.jpg`;
      writeFileSync(file, Buffer.from(f.data, 'base64'));
      lines.push(`file '${file}'`, `duration ${((keep[i + 1]?.t ?? f.t + 1 / 60) - f.t).toFixed(5)}`);
    });
    lines.push(`file '${dir}/f${String(keep.length - 1).padStart(5, '0')}.jpg'`);
    writeFileSync(`${dir}/list.txt`, lines.join('\n'));
    const gaps = keep.slice(1).map((f, i) => f.t - keep[i].t).sort((x, y) => x - y);
    console.log(`${name}: captured ${keep.length} frames in ${(keep.at(-1).t - keep[0].t).toFixed(2)} s = ${(keep.length / (keep.at(-1).t - keep[0].t)).toFixed(1)} fps, median gap ${(gaps[gaps.length >> 1] * 1000).toFixed(1)} ms, worst ${(gaps.at(-1) * 1000).toFixed(0)} ms`);
    const r = spawnSync('ffmpeg', ['-y', '-f', 'concat', '-safe', '0', '-i', `${dir}/list.txt`, '-vf', 'fps=60,format=yuv420p', '-c:v', 'h264_nvenc', '-preset', 'p5', '-cq', '21', '-an', `${out}/${name}.mp4`], { stdio: 'inherit' });
    if (r.status === 0) rmSync(dir, { recursive: true, force: true });
  }
} finally { await browser.close(); server.stop(); }
console.log('done', out);
