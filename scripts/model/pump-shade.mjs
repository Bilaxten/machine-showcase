// Corner shade of the pump set, measured once here and not in the page (it blocked a tablet for seconds): the assembled set is dropped into a
// small grid and blurred at two radii. src/look/pump.ts reads how much metal stands in front of each point (near: corners, far: whole recesses).
// The blurred grid is smooth, so every second cell is enough; stored as differences along x it compresses to about 27 kB on the way.
const CELL = 0.012;
/** Header: 3 uint16 sizes, 2 unused bytes, then float32 lo[3], size[3]; body: near and far as bytes, each a difference to its left neighbour. */
export function pumpShade(doc) {
  const parts = [];
  const walk = (node, top) => {
    if (/__(m1|m3|b2)$/.test(top)) return; // only the parts of the default configuration
    if (node.getMesh()) {
      const w = node.getWorldMatrix(), v = [0, 0, 0];
      for (const p of node.getMesh().listPrimitives()) {
        const P = p.getAttribute('POSITION'), out = new Float64Array(P.getCount() * 3);
        for (let i = 0; i < P.getCount(); i++) { P.getElement(i, v); for (let k = 0; k < 3; k++) out[i * 3 + k] = w[k] * v[0] + w[k + 4] * v[1] + w[k + 8] * v[2] + w[k + 12]; }
        parts.push({ P: out, I: p.getIndices().getArray() });
      }
    }
    for (const c of node.listChildren()) walk(c, top);
  };
  for (const n of doc.getRoot().getDefaultScene()?.listChildren() ?? doc.getRoot().listScenes()[0].listChildren()) walk(n, n.getName());
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (const { P } of parts) for (let i = 0; i < P.length; i++) { lo[i % 3] = Math.min(lo[i % 3], P[i]); hi[i % 3] = Math.max(hi[i % 3], P[i]); }
  for (let k = 0; k < 3; k++) { lo[k] -= CELL * 7; hi[k] += CELL * 7; }
  const [nx, ny, nz] = [0, 1, 2].map((k) => 2 * Math.ceil((hi[k] - lo[k]) / CELL / 2)), n = nx * ny * nz;
  let g = new Float32Array(n), t = new Float32Array(n);
  for (const { P, I } of parts) for (let i = 0; i < I.length; i += 3) {
    const [a, b, c] = [I[i], I[i + 1], I[i + 2]].map((q) => [P[q * 3], P[q * 3 + 1], P[q * 3 + 2]]), d = (x, y) => Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
    const s = Math.max(1, Math.ceil(Math.max(d(a, b), d(a, c), d(b, c)) / (CELL * 0.7)));
    for (let u = 0; u <= s; u++) for (let v = 0; v <= s - u; v++) {
      const [x, y, z] = [0, 1, 2].map((k) => Math.floor((a[k] + ((b[k] - a[k]) * u + (c[k] - a[k]) * v) / s - lo[k]) / CELL));
      g[x + nx * (y + ny * z)] = 1;
    }
  }
  const blur = (step, len, r) => { for (let i = 0; i < n; i++) if (Math.floor(i / step) % len === 0) for (let k = 0; k < len; k++) { let s = 0; for (let j = Math.max(0, k - r); j <= Math.min(len - 1, k + r); j++) s += g[i + j * step]; t[i + k * step] = s / (2 * r + 1); } [g, t] = [t, g]; };
  const pass = (r) => { blur(1, nx, r); blur(nx, ny, r); blur(nx * ny, nz, r); };
  const [hx, hy, hz] = [nx / 2, ny / 2, nz / 2], m = hx * hy * hz, body = new Uint8Array(m * 2);
  const half = (gain, at) => {
    for (let z = 0; z < hz; z++) for (let y = 0; y < hy; y++) for (let x = 0, left = 0; x < hx; x++) {
      let s = 0;
      for (let c = 0; c < 8; c++) s += Math.min(255, g[2 * x + (c & 1) + nx * (2 * y + ((c >> 1) & 1) + ny * (2 * z + (c >> 2)))] * gain);
      const q = Math.round(s / 32) * 4; // 64 steps: read smoothly between cells anyway
      body[at + x + hx * (y + hy * z)] = q - left; left = q;
    }
  };
  pass(1); pass(1); half(400, 0);
  pass(3); pass(2); half(700, m);
  const head = new Uint8Array(32), view = new DataView(head.buffer);
  [hx, hy, hz].forEach((x, k) => view.setUint16(k * 2, x, true));
  lo.forEach((x, k) => view.setFloat32(8 + k * 4, x, true)); [nx, ny, nz].forEach((x, k) => view.setFloat32(20 + k * 4, x * CELL, true));
  return Buffer.concat([head, body]);
}
