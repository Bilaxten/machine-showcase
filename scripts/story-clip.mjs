// Records a smooth 10 s scroll through the story and encodes it (h264_nvenc). node scripts/story-clip.mjs <outDir>  (needs `npm run build`)
// Also prints the frame cost of the scene while it scrolls (the scene's own frame stats).
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { chromium } from 'playwright';
import { serveDist } from './serve.mjs';

const out = process.argv[2] ?? 'test-results/story-clips';
mkdirSync(out, { recursive: true });
const server = await serveDist();
const browser = await chromium.launch({ channel: 'chromium', headless: true, args: [(process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=metal'), '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
try {
  for (const [name, w, h, dsf, mobile] of [['desktop', 1440, 900, 1, false], ['phone', 390, 844, 2, true]]) {
    const dir = mkdtempSync(`${tmpdir()}/story-${name}-`);
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: dsf, isMobile: mobile, hasTouch: mobile, recordVideo: { dir, size: { width: w, height: h } } });
    const page = await ctx.newPage();
    await page.goto(`${server.url}story/`);
    await page.waitForFunction(() => document.body.dataset.state === 'ready' && window.__story?.info().renders > 0, null, { timeout: 40000 });
    await page.waitForTimeout(2000);
    await page.evaluate(() => window.__story.resetStats());
    await page.evaluate(() => new Promise((done) => {
      const t0 = performance.now(), max = document.documentElement.scrollHeight - innerHeight;
      const tick = (t) => { const k = Math.min(1, (t - t0) / 10000); scrollTo(0, max * k); k < 1 ? requestAnimationFrame(tick) : done(); };
      requestAnimationFrame(tick);
    }));
    await page.waitForTimeout(1500);
    const s = await page.evaluate(() => window.__story.info());
    console.log(`${name}: scene frames during the scroll ${s.fpsFrames}, avg ${s.avgMs?.toFixed?.(1)} ms, p95 ${s.p95Ms?.toFixed?.(1)} ms`);
    await ctx.close();
    const webm = readdirSync(dir).find((f) => f.endsWith('.webm'));
    const r = spawnSync('ffmpeg', ['-y', '-hwaccel', 'cuda', '-i', `${dir}/${webm}`, '-vf', 'fps=30,format=yuv420p', '-c:v', 'h264_nvenc', '-preset', 'p5', '-cq', '21', '-an', `${out}/story-${name}.mp4`], { stdio: 'inherit' });
    console.log(`${name}: ffmpeg exit ${r.status}`);
    rmSync(dir, { recursive: true });
  }
} finally { await browser.close(); server.stop(); }
