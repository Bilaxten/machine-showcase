// QA3: serves dist/ on the LAN and injects a probe into index.html: console/error log, and a remote eval channel,
// so a real iPad (Safari Web Inspector is off) can be inspected from here.
//   node scripts/qa3-probe-server.mjs [port=4174]      then:  GET /__logs   POST /__eval  (body = JS, returns the result as JSON)
import { createServer } from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { join, extname, normalize } from 'node:path';
const root = join(process.cwd(), 'dist'), port = +(process.argv[2] || 4174);
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.glb': 'model/gltf-binary', '.hdr': 'application/octet-stream', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.usdz': 'model/vnd.usdz+zip', '.wasm': 'application/wasm' };
const probe = `<script>(function(){var q=function(p,b){try{fetch('/__'+p,{method:'POST',body:typeof b==='string'?b:JSON.stringify(b)})}catch(e){}};
['log','info','warn','error'].forEach(function(k){var o=console[k];console[k]=function(){q('log',k+': '+[].map.call(arguments,String).join(' '));o.apply(console,arguments)}});
addEventListener('error',function(e){q('log','PAGEERROR '+e.message+' '+(e.filename||'')+':'+e.lineno)});addEventListener('unhandledrejection',function(e){q('log','REJECTION '+e.reason)});
q('log','probe up '+navigator.userAgent+' '+innerWidth+'x'+innerHeight+' dpr '+devicePixelRatio);
var ID=Date.now();(function poll(){fetch('/__cmd?id='+ID).then(function(r){return r.json()}).then(function(c){if(!c.js)return;Promise.resolve().then(function(){return (0,eval)(c.js)}).then(function(v){q('result',{id:c.id,v:v})},function(e){q('result',{id:c.id,err:String(e)})})}).catch(function(){}).then(function(){setTimeout(poll,400)})})();})();</script>`;
let latest = 0, logs = [], queue = [], results = new Map(), nid = 1;
const body = (req) => new Promise((r) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => r(b)); });
createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x'); const p = u.pathname;
  if (p === '/__log') { logs.push(await body(req)); res.end('ok'); return; }
  if (p === '/__logs') { res.end(logs.splice(0).join('\n')); return; }
  if (p === '/__cmd') { const id = +u.searchParams.get('id'); latest = Math.max(latest, id); res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(id === latest ? queue.shift() ?? {} : {})); return; }
  if (p === '/__result') { const o = JSON.parse(await body(req)); results.set(o.id, o); res.end('ok'); return; }
  if (p === '/__eval') { const id = nid++; queue.push({ id, js: await body(req) }); const t0 = Date.now(); while (!results.has(id) && Date.now() - t0 < 25000) await new Promise((r) => setTimeout(r, 100)); res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(results.get(id) ?? { timeout: true })); results.delete(id); return; }
  let f = join(root, normalize(p)); if (!existsSync(f) || statSync(f).isDirectory()) f = join(root, 'index.html');
  let data = readFileSync(f); res.setHeader('Content-Type', types[extname(f)] || 'application/octet-stream'); res.setHeader('Cache-Control', 'no-store');
  if (f.endsWith('index.html')) data = Buffer.from(data.toString().replace('<head>', '<head>' + probe));
  res.end(data);
}).listen(port, '0.0.0.0', () => console.log('probe server', port));
