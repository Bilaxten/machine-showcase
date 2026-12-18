// Turns the JSON of scripts/speed-profile.mjs into markdown tables.
//   node scripts/speed-report.mjs <profile.json> [title] > file.md
import { readFileSync } from 'node:fs';

const j = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const title = process.argv[3] || 'Load and switch profile';
const names = Object.keys(j.profiles);
const NET = { desktop: 'desktop, no throttling', '3g': 'desktop, Fast 3G (1.6 Mbit/s, 562 ms RTT)', phone: 'phone 390x844 @3x, Slow 4G (1.6 Mbit/s, 150 ms RTT), 4x CPU' };
const f = (v) => (v === null || v === undefined ? '-' : String(v));
const d = (a, b) => (a == null || b == null ? null : a - b);
const ROWS = [
  ['first paint (poster or name; FCP)', (r) => r.fcp, 'ms'],
  ['poster fetched', (r) => r.posterEnd],
  ['JS fetched (entry chunk)', (r) => r.jsEnd],
  ['JS parsed, boot() starts', (r) => r.boot],
  ['product.json in', (r) => r.productJson],
  ['GLB request starts', (r) => r.glbStart],
  ['GLB fetched', (r) => r.glbEnd],
  ['GLB decode (meshopt, + webp textures for the pump) ms', (r) => d(r.parseEnd, r.parseStart)],
  ['env/HDR ready (HDR load + PMREM)', (r) => r.envEnd],
  ['shader compile ms (programs)', (r) => (r.compileEnd == null ? null : `${d(r.compileEnd, r.compileStart)} (${r.programs})`)],
  ['viewer modules installed', (r) => r.installed],
  ['first frame with the model', (r) => r.firstFrame],
  ['interactive (ready: intro usable)', (r) => r.ready],
  ['long-task time over 50 ms (sum)', (r) => r.longTasks],
  ['requests / transferred kB', (r) => `${r.nReq} / ${r.kb}`],
];
let out = `# ${title}\n\nCache policy of the server: \`${j.cache}\`; medians of ${j.runs} runs; all times in ms from navigation start. Chromium, GPU flags \`--use-angle=d3d11 --enable-gpu --ignore-gpu-blocklist\`, CDP throttling.\n\n`;
for (const n of names) {
  const p = j.profiles[n];
  out += `## ${NET[n] ?? n}\n\n| step | cold (empty cache) | warm (second visit) |\n|---|---:|---:|\n`;
  for (const [label, fn] of ROWS) out += `| ${label} | ${f(fn(p.cold))} | ${f(fn(p.warm))} |\n`;
  if (p.switch) {
    // the first profile run stored plain numbers (no poster then: visible = live)
    const norm = (x, runs) => (typeof x === 'number' ? { visible: x, live: x, runs: (runs ?? []).map((v) => [v, v]) } : x);
    const s = { noIdle: norm(p.switch.noIdle, p.switch.runs?.noIdle), afterIdle: norm(p.switch.afterIdle, p.switch.runs?.afterIdle), back: norm(p.switch.back, p.switch.runs?.back) };
    out += `\n**Product switch** (click on the other product's chip on the intro screen; ${p.idle} ms idle on the first page before the click; ms from click):\n\n| switch | new product visible (poster; live model if no poster) | live model drawn |\n|---|---:|---:|\n`;
    out += `| turbofan to pump set, no idle (worst case) | ${f(s.noIdle.visible)} | ${f(s.noIdle.live)} |\n| turbofan to pump set, after idle | ${f(s.afterIdle.visible)} | ${f(s.afterIdle.live)} |\n| pump set back to turbofan | ${f(s.back.visible)} | ${f(s.back.live)} |\n`;
    out += `\nruns (visible, live): no idle ${JSON.stringify(s.noIdle.runs)}, after idle ${JSON.stringify(s.afterIdle.runs)}, back ${JSON.stringify(s.back.runs)}\n`;
  }
  if (p.errors?.length) out += `\nConsole errors: ${p.errors.join(' | ')}\n`;
  out += '\n';
}
process.stdout.write(out);
