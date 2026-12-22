// The story's own posters: the opening frame of the live page (whole machine, nothing else), per aspect and product.
// node scripts/story-posters.mjs   (needs `npm run build`; writes public/poster/story-<product>-<kind>.webp; rebuild afterwards)
// Desktop is shot at 1440x960 (a narrow desktop aspect, so the machine's size follows the width like on every wider screen),
// portrait at 820x1180, phone at 390x844 (2x). The page shows them with object-fit: cover.
import './deadline.mjs';
import { chromium } from 'playwright';
import sharp from 'sharp';
import { serveDist } from './serve.mjs';

const KINDS = [['desktop', { viewport: { width: 1440, height: 960 }, deviceScaleFactor: 1 }, 78], ['portrait', { viewport: { width: 820, height: 1180 }, deviceScaleFactor: 1, hasTouch: true }, 78], ['phone', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true }, 70]];
const PRODUCTS = [['turbofan', 'story-'], ['pump-set', 'story-pump-set-']];
const server = await serveDist();
const browser = await chromium.launch({ channel: 'chromium', headless: true, args: [(process.platform === 'win32' ? '--use-angle=d3d11' : '--use-angle=metal'), '--enable-gpu', '--ignore-gpu-blocklist'] });
try {
  for (const [product, name] of PRODUCTS) for (const [kind, opts, q] of KINDS) {
    const ctx = await browser.newContext(opts);
    const page = await ctx.newPage();
    await page.goto(`${server.url}story/?product=${product}`);
    await page.waitForFunction(() => document.body.dataset.state === 'ready', null, { timeout: 30000 });
    await page.waitForTimeout(2000);
    await page.addStyleTag({ content: '.beats, .bar, .credit, #marks, .skip, .poster { visibility: hidden !important; }' });
    const png = await page.screenshot();
    const out = `public/poster/${name}${kind}.webp`;
    const info = await sharp(png).webp({ quality: q, effort: 6 }).toFile(out);
    console.log(out, info.width + 'x' + info.height, info.size, 'B');
    await ctx.close();
  }
} finally { await browser.close(); server.stop(); }
