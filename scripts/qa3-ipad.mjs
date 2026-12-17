// QA3: small WebDriverAgent helper for the real iPad. node scripts/qa3-ipad.mjs <cmd> [args]
//   shot <png> | url <url> | tap <x> <y> | swipe <x1> <y1> <x2> <y2> [ms] | pinch <cx> <cy> <fromGap> <toGap> | size | find <predicate>
import { writeFileSync } from 'node:fs';
const W = process.env.WDA || 'http://192.168.1.136:8100';
const j = async (m, p, b) => { const r = await fetch(W + p, { method: m, headers: { 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); return r.json(); };
let sid = (await j('GET', '/status')).sessionId;
if (!sid) sid = (await j('POST', '/session', { capabilities: { alwaysMatch: { bundleId: 'com.apple.mobilesafari' } } })).sessionId;
const S = `/session/${sid}`;
const [cmd, ...a] = process.argv.slice(2);
const act = (actions) => j('POST', `${S}/actions`, { actions });
const finger = (id, steps) => ({ type: 'pointer', id, parameters: { pointerType: 'touch' }, actions: steps });
if (cmd === 'shot') { const r = await j('GET', '/screenshot'); writeFileSync(a[0], Buffer.from(r.value, 'base64')); console.log('saved', a[0]); }
else if (cmd === 'size') console.log(JSON.stringify((await j('GET', `${S}/window/size`)).value));
else if (cmd === 'tap') console.log(JSON.stringify(await act([finger('f1', [{ type: 'pointerMove', duration: 0, x: +a[0], y: +a[1] }, { type: 'pointerDown' }, { type: 'pause', duration: 60 }, { type: 'pointerUp' }])])));
else if (cmd === 'swipe') console.log(JSON.stringify(await act([finger('f1', [{ type: 'pointerMove', duration: 0, x: +a[0], y: +a[1] }, { type: 'pointerDown' }, { type: 'pointerMove', duration: +(a[4] || 400), x: +a[2], y: +a[3] }, { type: 'pointerUp' }])])));
else if (cmd === 'pinch') { const [cx, cy, g0, g1] = a.map(Number); console.log(JSON.stringify(await act([finger('f1', [{ type: 'pointerMove', duration: 0, x: cx - g0 / 2, y: cy }, { type: 'pointerDown' }, { type: 'pointerMove', duration: 500, x: cx - g1 / 2, y: cy }, { type: 'pointerUp' }]), finger('f2', [{ type: 'pointerMove', duration: 0, x: cx + g0 / 2, y: cy }, { type: 'pointerDown' }, { type: 'pointerMove', duration: 500, x: cx + g1 / 2, y: cy }, { type: 'pointerUp' }])]))); }
else if (cmd === 'url') {
  const r = await j('POST', `${S}/url`, { url: a[0] }); console.log('url', JSON.stringify(r).slice(0, 200));
} else if (cmd === 'source') { const r = await j('GET', `${S}/source?format=json`); console.log(JSON.stringify(r).slice(0, 6000)); }
else if (cmd === 'raw') console.log(JSON.stringify(await j(a[0], a[1], a[2] && JSON.parse(a[2]))).slice(0, 3000));
