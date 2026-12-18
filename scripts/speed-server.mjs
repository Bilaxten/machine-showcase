// Static server for the speed measurements: serves a built dist/ the way the live host does (brotli for text and GLB, ETag, 304),
// with a switchable Cache-Control policy so before/after can be compared on the same machine.
//   CACHE=vercel     (default) every file: public, max-age=0, must-revalidate (what bilaxten.art sends today)
//   CACHE=immutable  /assets/* (content-hashed) and /products/**/*.glb, /poster, /env: long max-age (what a vercel.json header rule would send)
// const s = await speedServer({ dir: 'dist', cache: 'vercel' }); s.url, s.hits (Map path -> {n, n304, bytes}), s.stop()
import { createServer } from 'node:http';
import { brotliCompressSync, constants } from 'node:zlib';
import { createHash } from 'node:crypto';
import { readFileSync, statSync, existsSync } from 'node:fs';
import { join, extname, normalize } from 'node:path';

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.glb': 'model/gltf-binary', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.hdr': 'application/octet-stream', '.txt': 'text/plain', '.usdz': 'model/vnd.usdz+zip' };
const COMPRESS = new Set(['.html', '.js', '.css', '.json', '.wasm', '.glb', '.svg', '.hdr', '.txt']);

export async function speedServer({ dir = 'dist', cache = process.env.CACHE || 'vercel', port = 0 } = {}) {
  const store = new Map();
  const hits = new Map();
  const load = (rel) => {
    if (store.has(rel)) return store.get(rel);
    const file = join(dir, rel);
    let out = null;
    if (existsSync(file) && statSync(file).isFile()) {
      const raw = readFileSync(file), ext = extname(file);
      const br = COMPRESS.has(ext) ? brotliCompressSync(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: 6 } }) : null;
      out = { raw, br, ext, etag: `"${createHash('sha1').update(raw).digest('hex').slice(0, 16)}"` };
    }
    store.set(rel, out);
    return out;
  };
  const policy = (rel) => {
    if (cache === 'immutable' && (/^assets\//.test(rel) || /\.(glb|webp|hdr|woff2)$/.test(rel))) return 'public, max-age=31536000, immutable';
    if (cache === 'immutable' && /^products\/.*\.json$/.test(rel)) return 'public, max-age=300, stale-while-revalidate=86400';
    return 'public, max-age=0, must-revalidate';
  };
  const server = createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    let rel = normalize(decodeURIComponent(u.pathname)).replace(/^[\\/]+/, '').replace(/\\/g, '/');
    if (rel === '' || rel.endsWith('/')) rel += 'index.html';
    const f = load(rel);
    if (!f) { res.writeHead(404); res.end('nf'); return; }
    const h = hits.get(rel) ?? { n: 0, n304: 0, bytes: 0 };
    hits.set(rel, h); h.n++;
    const headers = { 'Content-Type': TYPES[f.ext] || 'application/octet-stream', ETag: f.etag, 'Cache-Control': policy(rel), Vary: 'Accept-Encoding' };
    if (req.headers['if-none-match'] === f.etag) { h.n304++; res.writeHead(304, headers); res.end(); return; }
    const useBr = f.br && /\bbr\b/.test(req.headers['accept-encoding'] || '');
    const body = useBr ? f.br : f.raw;
    if (useBr) headers['Content-Encoding'] = 'br';
    headers['Content-Length'] = body.length;
    h.bytes += body.length;
    res.writeHead(200, headers); res.end(body);
  });
  await new Promise((r) => server.listen(port, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/`;
  return { url, hits, stop: () => server.close() };
}

if (process.argv[1] && process.argv[1].endsWith('speed-server.mjs')) {
  const s = await speedServer({ dir: process.argv[2] || 'dist', port: Number(process.argv[3]) || 4173 });
  console.log(s.url);
}
