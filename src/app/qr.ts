/**
 * A small dependency-free QR Code generator (ISO/IEC 18004, byte mode, error correction level M, versions 1 to 10: up to 213 bytes,
 * enough for the page address with its hash state). Loaded lazily by the Share popover. `qrMatrix` returns the modules (true = dark);
 * `qrSvg` makes the markup (an SVG, not a canvas: it stays sharp at any pixel ratio).
 */

// Per version 1..10 at level M: EC codewords per block, then [blocks, data codewords per block] groups.
const EC_M: { ec: number; groups: [number, number][] }[] = [
  { ec: 10, groups: [[1, 16]] }, { ec: 16, groups: [[1, 28]] }, { ec: 26, groups: [[1, 44]] }, { ec: 18, groups: [[2, 32]] },
  { ec: 24, groups: [[2, 43]] }, { ec: 16, groups: [[4, 27]] }, { ec: 18, groups: [[4, 31]] }, { ec: 22, groups: [[2, 38], [2, 39]] },
  { ec: 22, groups: [[3, 36], [2, 37]] }, { ec: 26, groups: [[4, 43], [1, 44]] },
];
const ALIGN: number[][] = [[], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];

const dataCodewords = (v: number) => EC_M[v - 1].groups.reduce((a, [n, k]) => a + n * k, 0);

/** Reed-Solomon over GF(256) (polynomial 0x11d). */
const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 0x100) x ^= 0x11d; }
for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
const mul = (a: number, b: number) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);

function rsRemainder(data: number[], degree: number): number[] {
  let gen = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array(gen.length + 1).fill(0);
    gen.forEach((c, j) => { next[j] ^= c; next[j + 1] ^= mul(c, EXP[i]); });
    gen = next;
  }
  const rem = new Array(degree).fill(0);
  for (const d of data) {
    const f = d ^ rem.shift()!;
    rem.push(0);
    if (f) for (let i = 0; i < degree; i++) rem[i] ^= mul(gen[i + 1], f);
  }
  return rem;
}

/** The data bits of the text (UTF-8 bytes) for a version: mode, length, bytes, terminator, padding. */
function dataBits(bytes: Uint8Array, v: number): number[] {
  const bits: number[] = [];
  const put = (val: number, n: number) => { for (let i = n - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
  put(0b0100, 4);
  put(bytes.length, v < 10 ? 8 : 16);
  bytes.forEach((b) => put(b, 8));
  const cap = dataCodewords(v) * 8;
  put(0, Math.min(4, cap - bits.length));
  while (bits.length % 8) bits.push(0);
  for (let pad = 0xec; bits.length < cap; pad ^= 0xec ^ 0x11) put(pad, 8);
  return bits;
}

/** Codewords of all blocks, interleaved, data then error correction. */
function interleave(data: number[], v: number): number[] {
  const { ec, groups } = EC_M[v - 1];
  const blocks: number[][] = [];
  let at = 0;
  for (const [n, k] of groups) for (let i = 0; i < n; i++) { blocks.push(data.slice(at, at + k)); at += k; }
  const eccs = blocks.map((b) => rsRemainder(b, ec));
  const out: number[] = [];
  const maxK = Math.max(...blocks.map((b) => b.length));
  for (let i = 0; i < maxK; i++) for (const b of blocks) if (i < b.length) out.push(b[i]);
  for (let i = 0; i < ec; i++) for (const e of eccs) out.push(e[i]);
  return out;
}

/** BCH code: `val` followed by its remainder modulo `poly` (format info: 5 + 10 bits, version info: 6 + 12 bits). */
const bch = (val: number, poly: number) => {
  const deg = poly.toString(2).length - 1;
  let r = val << deg;
  for (let i = r.toString(2).length - 1; i >= deg; i--) if ((r >>> i) & 1) r ^= poly << (i - deg);
  return (val << deg) | r;
};

export function qrMatrix(text: string): boolean[][] {
  const bytes = new TextEncoder().encode(text);
  let v = 1;
  while (v <= 10 && bytes.length + (v < 10 ? 2 : 3) > dataCodewords(v)) v++;
  if (v > 10) throw new Error('QR: text too long');
  const n = 17 + 4 * v;
  const mod: boolean[][] = Array.from({ length: n }, () => new Array(n).fill(false));
  const fn: boolean[][] = Array.from({ length: n }, () => new Array(n).fill(false)); // function modules (not masked, not data)
  const set = (x: number, y: number, dark: boolean) => { if (x >= 0 && y >= 0 && x < n && y < n) { mod[y][x] = dark; fn[y][x] = true; } };

  // finder patterns with separators, timing, alignment, dark module
  for (const [cx, cy] of [[3, 3], [n - 4, 3], [3, n - 4]]) {
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const d = Math.max(Math.abs(dx), Math.abs(dy));
      set(cx + dx, cy + dy, d !== 4 && d !== 2);
    }
  }
  for (let i = 8; i < n - 8; i++) { set(i, 6, i % 2 === 0); set(6, i, i % 2 === 0); }
  const al = ALIGN[v - 1];
  for (const cy of al) for (const cx of al) {
    if ((cx === 6 && cy === 6) || (cx === 6 && cy === al[al.length - 1]) || (cx === al[al.length - 1] && cy === 6)) continue;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }
  set(8, n - 8, true);
  // reserve the format and version areas
  for (let i = 0; i < 9; i++) if (i !== 6) { set(8, i, false); set(i, 8, false); } // not the timing pattern at 6
  for (let i = 0; i < 8; i++) { set(n - 1 - i, 8, false); set(8, n - 1 - i, false); }
  set(8, n - 8, true);
  if (v >= 7) {
    const info = bch(v, 0x1f25);
    for (let i = 0; i < 18; i++) { const dark = ((info >>> i) & 1) === 1, a = n - 11 + (i % 3), b = Math.floor(i / 3); set(a, b, dark); set(b, a, dark); }
  }

  // codewords in the zig-zag order
  const words = interleave(rsDataToWords(dataBits(bytes, v)), v);
  const bits: number[] = [];
  for (const w of words) for (let i = 7; i >= 0; i--) bits.push((w >>> i) & 1);
  const place = (mask: (x: number, y: number) => boolean) => {
    let k = 0;
    for (let right = n - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let vert = 0; vert < n; vert++) for (let j = 0; j < 2; j++) {
        const x = right - j, up = ((right + 1) & 2) === 0, y = up ? n - 1 - vert : vert;
        if (fn[y][x]) continue;
        const bit = k < bits.length ? bits[k] === 1 : false;
        k++;
        mod[y][x] = bit !== mask(x, y);
      }
    }
  };
  const masks: ((x: number, y: number) => boolean)[] = [
    (x, y) => (x + y) % 2 === 0, (_x, y) => y % 2 === 0, (x) => x % 3 === 0, (x, y) => (x + y) % 3 === 0,
    (x, y) => (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0, (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
    (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
  ];
  const writeFormat = (m: number) => {
    const f = bch((0b00 << 3) | m, 0x537) ^ 0x5412; // level M = 00
    const bit = (i: number) => ((f >>> i) & 1) === 1;
    for (let i = 0; i <= 5; i++) mod[i][8] = bit(i);
    mod[7][8] = bit(6); mod[8][8] = bit(7); mod[8][7] = bit(8);
    for (let i = 9; i < 15; i++) mod[8][14 - i] = bit(i);
    for (let i = 0; i < 8; i++) mod[8][n - 1 - i] = bit(i);
    for (let i = 8; i < 15; i++) mod[n - 15 + i][8] = bit(i);
    mod[n - 8][8] = true;
  };
  let bestScore = Infinity, bestMod: boolean[][] = mod;
  for (let m = 0; m < 8; m++) {
    place(masks[m]); writeFormat(m);
    const sc = penalty(mod);
    if (sc < bestScore) { bestScore = sc; bestMod = mod.map((r) => r.slice()); }
  }
  return bestMod;
}

const rsDataToWords = (bits: number[]): number[] => {
  const out: number[] = [];
  for (let i = 0; i < bits.length; i += 8) { let w = 0; for (let j = 0; j < 8; j++) w = (w << 1) | bits[i + j]; out.push(w); }
  return out;
};

function penalty(m: boolean[][]): number {
  const n = m.length;
  let score = 0;
  const run = (get: (i: number) => boolean) => {
    let len = 1;
    for (let i = 1; i < n; i++) { if (get(i) === get(i - 1)) { len++; if (len === 5) score += 3; else if (len > 5) score++; } else len = 1; }
  };
  for (let a = 0; a < n; a++) { run((i) => m[a][i]); run((i) => m[i][a]); }
  for (let y = 0; y < n - 1; y++) for (let x = 0; x < n - 1; x++) if (m[y][x] === m[y][x + 1] && m[y][x] === m[y + 1][x] && m[y][x] === m[y + 1][x + 1]) score += 3;
  const pat = [true, false, true, true, true, false, true, false, false, false, false];
  for (let a = 0; a < n; a++) for (let i = 0; i + 11 <= n; i++) {
    for (const flip of [false, true]) {
      const rev = (k: number) => pat[flip ? 10 - k : k];
      let h = true, w = true;
      for (let k = 0; k < 11 && (h || w); k++) { if (m[a][i + k] !== rev(k)) h = false; if (m[i + k][a] !== rev(k)) w = false; }
      if (h) score += 40;
      if (w) score += 40;
    }
  }
  let dark = 0;
  for (const r of m) for (const c of r) if (c) dark++;
  score += Math.floor(Math.abs((dark * 100) / (n * n) - 50) / 5) * 10;
  return score;
}

/** The code as SVG markup: dark modules (one path, runs merged per row) on a white ground with a 4-module quiet zone. */
export function qrSvg(text: string): string {
  const m = qrMatrix(text), n = m.length, q = 4, total = n + q * 2;
  let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    if (!m[y][x]) continue;
    let e = x;
    while (e + 1 < n && m[y][e + 1]) e++;
    d += `M${x + q} ${y + q}h${e - x + 1}v1h-${e - x + 1}z`;
    x = e;
  }
  return `<rect width="${total}" height="${total}" fill="#fff"/><path d="${d}" fill="#111"/>|${total}`;
}
