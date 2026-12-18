// Composes merged/review.png: before (live) | after (merged) per topic and viewport. node scripts/review-sheet.mjs <dir>
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';
const dir = process.argv[2].replace(/\/?$/, '/');
const H = 360;
const VIEWS = [['desktop', 'Masaüstü 1440x900', 1440, 900], ['ipad', 'iPad dikey 820x1180', 820, 1180], ['phone', 'Telefon 390x844', 390, 844]];
const ROWS = [['01-loading', 'Yükleme', true], ['02-intro', 'Açılış (stüdyo)', true], ['03-hangar-intro', 'Hangar: açılış', true], ['04-hangar-inspect', 'Hangar: inceleme', true], ['05-select', 'Parça seçimi', true], ['06-share', 'Paylaş', false], ['07-exploded', 'Patlatılmış görünüm (stüdyo)', true]];
const cell = (tag, v, key, has) => {
  const w = Math.round((H * v[2]) / v[3]);
  if (tag === 'before' && !has) return `<div class="c none" style="width:${w}px;height:${H}px">canlı karşılığı yok</div>`;
  return `<img class="c" style="width:${w}px;height:${H}px" src="file:///${dir}${tag}-${v[0]}-${key}.png">`;
};
let html = `<html><body style="margin:0;background:#101214;color:#e8eaed;font:15px 'Segoe UI',sans-serif;padding:24px">
<style>.c{display:block;object-fit:cover;border:1px solid #2c3136}.none{display:flex;align-items:center;justify-content:center;border:1px dashed #3a4147;color:#7b858d;font-size:13px;text-align:center;box-sizing:border-box}
.row{display:flex;gap:28px;margin-bottom:26px}.g{display:flex;gap:6px}.lb{font-size:12px;color:#8b959d;margin-bottom:4px}h2{margin:10px 0 6px;font-size:18px;color:#7fd6a3}h1{margin:0 0 4px;font-size:24px}</style>
<h1>Showroom v2: önce / sonra</h1><div class="lb" style="margin-bottom:16px">Sol: yayındaki sürüm (bilaxten.art/showroomv2), sağ: birleştirilmiş sürüm (hangar + fikirler)</div>`;
for (const [key, label, has] of ROWS) {
  html += `<h2>${label}</h2><div class="row">`;
  for (const v of VIEWS) html += `<div><div class="lb">${v[1]}: önce | sonra</div><div class="g">${cell('before', v, key, has)}${cell('after', v, key, true)}</div></div>`;
  html += '</div>';
}
html += '</body></html>';
const f = `${dir}review.html`;
writeFileSync(f, html);
const b = await chromium.launch();
try {
  const p = await b.newPage({ viewport: { width: 2300, height: 800 } });
  await p.goto(`file:///${f}`);
  await p.waitForLoadState('load');
  await p.waitForTimeout(800);
  await p.screenshot({ path: `${dir}review.png`, fullPage: true });
  console.log(await p.evaluate(() => `${document.documentElement.scrollWidth}x${document.documentElement.scrollHeight}`));
} finally { await b.close(); }
