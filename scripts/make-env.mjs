// Shrinks a Radiance .hdr (RGBE) environment map to a small RLE .hdr: node scripts/make-env.mjs <in.hdr> <out.hdr> [width] [--png preview.png]
// Used once to make public/env/studio.hdr from a CC0 Poly Haven studio (see public/env/README.txt).
import { readFileSync, writeFileSync } from 'node:fs';
import sharp from 'sharp';

function decode(buf) {
  let p = 0;
  const line = () => { let s = ''; while (buf[p] !== 10) s += String.fromCharCode(buf[p++]); p++; return s; };
  if (!line().startsWith('#?')) throw new Error('not a Radiance file');
  while (line() !== '') { /* header */ }
  const m = /-Y (\d+) \+X (\d+)/.exec(line());
  const h = +m[1], w = +m[2];
  const out = new Float32Array(w * h * 3);
  const row = new Uint8Array(w * 4);
  for (let y = 0; y < h; y++) {
    if (buf[p] !== 2 || buf[p + 1] !== 2) throw new Error('flat rgbe not supported');
    p += 4;
    for (let c = 0; c < 4; c++) {
      let x = 0;
      while (x < w) {
        let n = buf[p++];
        if (n > 128) { n -= 128; const v = buf[p++]; while (n--) row[4 * x++ + c] = v; }
        else while (n--) row[4 * x++ + c] = buf[p++];
      }
    }
    for (let x = 0; x < w; x++) {
      const e = row[4 * x + 3];
      const f = e ? Math.pow(2, e - 136) : 0;
      for (let c = 0; c < 3; c++) out[(y * w + x) * 3 + c] = row[4 * x + c] * f;
    }
  }
  return { w, h, data: out };
}

function down(img, w2) {
  const h2 = w2 / 2, k = img.w / w2;
  const out = new Float32Array(w2 * h2 * 3);
  for (let y = 0; y < h2; y++) for (let x = 0; x < w2; x++) {
    const acc = [0, 0, 0];
    for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) for (let c = 0; c < 3; c++) acc[c] += img.data[((y * k + j) * img.w + x * k + i) * 3 + c];
    for (let c = 0; c < 3; c++) out[(y * w2 + x) * 3 + c] = acc[c] / (k * k);
  }
  return { w: w2, h: h2, data: out };
}

function encode(img) {
  const { w, h, data } = img;
  const parts = [Buffer.from(`#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y ${h} +X ${w}\n`)];
  for (let y = 0; y < h; y++) {
    const px = new Uint8Array(w * 4);
    for (let x = 0; x < w; x++) {
      const r = data[(y * w + x) * 3], g = data[(y * w + x) * 3 + 1], b = data[(y * w + x) * 3 + 2];
      const v = Math.max(r, g, b);
      if (v < 1e-32) continue;
      const e = Math.ceil(Math.log2(v) + 1e-9), s = Math.pow(2, -e) * 256;
      px.set([Math.min(255, r * s), Math.min(255, g * s), Math.min(255, b * s), e + 128], x * 4);
    }
    const bytes = [2, 2, w >> 8, w & 255];
    for (let c = 0; c < 4; c++) {
      let x = 0;
      while (x < w) {
        let run = 1;
        while (x + run < w && run < 127 && px[4 * (x + run) + c] === px[4 * x + c]) run++;
        if (run >= 3) { bytes.push(128 + run, px[4 * x + c]); x += run; continue; }
        let n = 0; const start = x;
        while (x < w && n < 128) {
          let r2 = 1; while (x + r2 < w && r2 < 3 && px[4 * (x + r2) + c] === px[4 * x + c]) r2++;
          if (r2 >= 3) break;
          x++; n++;
        }
        bytes.push(n); for (let i = 0; i < n; i++) bytes.push(px[4 * (start + i) + c]);
      }
    }
    parts.push(Buffer.from(bytes));
  }
  return Buffer.concat(parts);
}

const [inp, outp, ws, , png] = process.argv.slice(2);
const img = down(decode(readFileSync(inp)), Number(ws) || 256);
if (outp && outp !== '-') writeFileSync(outp, encode(img));
if (png) {
  const px = Buffer.alloc(img.w * img.h * 3);
  for (let i = 0; i < px.length; i++) { const v = img.data[i]; px[i] = Math.min(255, Math.pow(v / (1 + v), 1 / 2.2) * 255 * 1.4); }
  await sharp(px, { raw: { width: img.w, height: img.h, channels: 3 } }).resize(img.w * 2).png().toFile(png);
}
console.log(`${img.w}x${img.h}`);
