// Which views of a room need nothing hidden: scans yaw, tilt and distance round the room's opening view with everything drawn (no fading).
//   node scripts/room-range.mjs [out.json]    DIST_DIR=<build> ROOMS=hangar,factory SIZES=1440x900,390x844 EXPLODE=0,100 YAW=-180:170:10 TILT=2,8,... DIST=0.6,1,1.5
// Every thing in the room gets its own flat colour and the machine another, so one small picture tells what covers the machine (share of its pixels, by
// thing) and what stands near the lens (share of the picture taken by things closer than NEAR of the way to the machine). DIST is in opening distances (ABS=1: units).
// REACH=1: every view is first brought inside the range the room sets (src/app/hangar-parts/range.ts), so the scan shows what a visitor can really reach;
// ALONG moves the aim along the machine, as a pan or a part card does.
import { writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { serveDist } from './serve.mjs';

const env = (k, d) => process.env[k] ?? d, list = (k, d) => env(k, d).split(',');
const span = (s) => { if (!s.includes(':')) return s.split(',').map(Number); const [a, b, c] = s.split(':').map(Number); return Array.from({ length: Math.floor((b - a) / c) + 1 }, (_, i) => a + i * c); };
const YAW = span(env('YAW', '-180:170:10')), TILT = span(env('TILT', '2,8,15,25,40,60')), DIST = span(env('DIST', '0.6,1,1.5')), NEAR = +env('NEAR', '0.45');
const ROOMS = { hangar: '', factory: '?product=pump-set' };

const setup = () => {
  const s = window.__showcase, { stage, rig } = s, { scene, renderer } = stage;
  const root = rig.root ?? [...rig.parts.values()][0].obj.parent, room = scene.children.find((c) => /^environment-(hangar|factory)$/.test(c.name));
  let basic; scene.traverse((o) => { if (!basic && o.material?.type === 'MeshBasicMaterial') basic = o.material; });
  const flat = (id) => {
    const m = basic.clone(); m.map = null; m.side = 2; m.transparent = false; m.depthWrite = m.depthTest = true; m.vertexColors = false; m.toneMapped = false; m.visible = true;
    m.onBeforeCompile = (sh) => {
      sh.vertexShader = 'attribute float aItem; varying float vI; varying float vD; void main(){ vec4 p = vec4(position, 1.0);\n#ifdef USE_INSTANCING\n p = instanceMatrix * p;\n#endif\n p = modelViewMatrix * p; vI = aItem; vD = -p.z; gl_Position = projectionMatrix * p; }';
      sh.fragmentShader = `varying float vI; varying float vD; void main(){ float d = clamp(vD / 80.0, 0.0, 1.0) * 255.0; gl_FragColor = vec4(${id}.0 / 255.0, floor(vI + 0.5) / 255.0, floor(d) / 255.0, fract(d)); }`;
    };
    m.customProgramCacheKey = () => `flat${id}`;
    return m;
  };
  // floor, walls, roof, shadows, pictures and light cones cannot stand in front of anything as long as the camera is inside
  const things = [], names = {};
  room.updateMatrixWorld(true);
  room.traverse((o) => {
    if (!o.isMesh || o.parent?.isMesh) return;
    const g = o.geometry, pos = g.getAttribute('position'), it = g.getAttribute('aItem');
    if (o.material.type === 'MeshBasicMaterial' && !/lamp/i.test(o.name) && pos.count < 2000 && !it) return;
    if (g.type === 'PlaneGeometry' || o.material.blending === 2) return;
    const id = things.length + 1; things.push({ o, mat: flat(id) });
    const boxes = {}, v = o.position.clone(), step = pos.count > 60000 ? 3 : 1;
    for (let i = 0; i < pos.count; i += step) { const k = it ? it.getX(i) : 0, b = (boxes[k] ??= [9e9, 9e9, 9e9, -9e9, -9e9, -9e9]); v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld); for (const [j, c] of [v.x, v.y, v.z].entries()) { b[j] = Math.min(b[j], c); b[j + 3] = Math.max(b[j + 3], c); } }
    for (const [k, b] of Object.entries(boxes)) names[`${id}/${k}`] = `${o.name || o.parent?.name || ''} ${b.map((q) => +q.toFixed(1)).join(',')}`;
  });
  const own = []; root.traverse((o) => { if (o.isMesh) own.push({ o, mat: flat(255) }); });
  const RT = stage.key.shadow.map.constructor, W = 240, H = Math.round(240 * innerHeight / innerWidth), w = H > 300 ? Math.round(300 * innerWidth / innerHeight) : W, h = Math.min(H, 300);
  window.__scan = { s, stage, scene, renderer, root, room, things, own, names, rt: new RT(w, h), w, h, near: basic, stand: room.children.filter((c) => /wing|pipework/.test(c.name)) };
  const c = stage.camera, t = stage.controls.target, o = c.position.clone().sub(t), d = o.length();
  return { yaw: +(Math.atan2(o.x, o.z) * 57.2958).toFixed(1), tilt: +(Math.asin(o.y / d) * 57.2958).toFixed(1), dist: +d.toFixed(2), target: t.toArray().map((q) => +q.toFixed(2)), names };
};
/** One height and distance, every yaw. `along`: the aim moved along the machine (-1 to 1 half lengths). */
const row = ({ yaws, tilt, dist, near, stand, along, reach, ex }) => {
  const S = window.__scan, { stage, scene, renderer, root, room, things, own, rt, w, h } = S, cam = stage.camera, P = cam.position.clone(), Q = cam.quaternion.clone(), out = [];
  const was = scene.children.map((c) => c.visible), mats = [...things, ...own].map((x) => [x.o, x.o.material, x.o.onBeforeRender, x.o.visible]), rv = root.visible;
  const kids = []; room.traverse((o) => kids.push([o, o.visible]));
  const box = S.s.rig.bounds(), t = box.getCenter(P.clone()); t.x += along * (box.max.x - box.min.x) / 2;
  const bg = scene.background; scene.background = null; const env = scene.environment;
  const oa = renderer.getClearAlpha(), clear = renderer.shadowMap.needsUpdate; renderer.setClearAlpha(0); renderer.shadowMap.needsUpdate = false;
  scene.children.forEach((c) => { let p = root; while (p.parent !== scene) p = p.parent; c.visible = c === room || c === p; });
  const thingSet = new Set(things.map((x) => x.o));
  room.traverse((o) => { if (o.isMesh && !thingSet.has(o)) o.visible = false; });
  for (const x of S.stand) x.visible = stand;
  for (const x of [...things, ...own]) x.o.material = x.mat;
  const px = new Uint8Array(w * h * 4), only = new Uint8Array(w * h * 4);
  for (const yaw of yaws) {
    const a = yaw / 57.2958, e = tilt / 57.2958;
    cam.position.set(t.x + dist * Math.sin(a) * Math.cos(e), t.y + dist * Math.sin(e), t.z + dist * Math.cos(a) * Math.cos(e)); if (reach) stage.fence.limit(cam.position, t, ex / 100); cam.lookAt(t); cam.updateMatrixWorld();
    const real = cam.position.distanceTo(t);
    renderer.setRenderTarget(rt);
    room.visible = false; renderer.clear(); renderer.render(scene, cam); renderer.readRenderTargetPixels(rt, 0, 0, w, h, only);
    room.visible = true; renderer.clear(); renderer.render(scene, cam); renderer.readRenderTargetPixels(rt, 0, 0, w, h, px);
    let mine = 0, close = 0, nearest = 999; const by = {}, cl = {};
    for (let i = 0; i < px.length; i += 4) {
      const m = only[i] === 255, id = px[i];
      if (m) { mine++; if (id !== 255) { const k = `${id}/${px[i + 1]}`; by[k] = (by[k] ?? 0) + 1; } }
      if (id && id !== 255) { const d = (px[i + 2] + px[i + 3] / 255) / 255 * 80; if (d < near * real) { close++; const k = `${id}/${px[i + 1]}`; cl[k] = (cl[k] ?? 0) + 1; } if (d < nearest) nearest = d; }
    }
    const top = (o, n) => Object.entries(o).map(([k, v]) => [k, +(100 * v / n).toFixed(1)]).filter((x) => x[1] >= 0.3).sort((x, y) => y[1] - x[1]).slice(0, 4);
    out.push({ yaw, tilt, dist, along, real: +real.toFixed(1), at: [Math.atan2(cam.position.x - t.x, cam.position.z - t.z), Math.asin((cam.position.y - t.y) / real)].map((q) => +(q * 57.2958).toFixed(0)), hid: +(100 * Object.values(by).reduce((x, y) => x + y, 0) / Math.max(1, mine)).toFixed(1), by: top(by, Math.max(1, mine)), close: +(100 * close / (w * h)).toFixed(1), cl: top(cl, w * h), nearest: +nearest.toFixed(2), area: +(100 * mine / (w * h)).toFixed(1), p: cam.position.toArray().map((v) => +v.toFixed(1)) });
  }
  renderer.setRenderTarget(null); renderer.setClearAlpha(oa); scene.background = bg; renderer.shadowMap.needsUpdate = true;
  for (const [o, m, , v] of mats) { o.material = m; o.visible = v; } for (const [o, v] of kids) o.visible = v; scene.children.forEach((c, i) => { c.visible = was[i]; }); root.visible = rv;
  cam.position.copy(P); cam.quaternion.copy(Q); cam.updateMatrixWorld();
  return out;
};

const server = await serveDist();
const browser = await chromium.launch({ headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const all = [];
try {
  for (const room of list('ROOMS', 'hangar,factory')) for (const size of list('SIZES', '1440x900')) {
    const [w, h] = size.split('x').map(Number), touch = w < 1000, ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch, deviceScaleFactor: 1 }), page = await ctx.newPage();
    page.on('pageerror', (e) => console.log('page error', String(e)));
    await page.goto(`${server.url}${ROOMS[room]}#env=${room}&explode=0&airflow=0`);
    await page.waitForFunction((r) => window.__showcase?.environment?.current === r && window.__showcase.environment.roomVisibility > 0.99 && window.__showcase.lod === 'full' && !window.__showcase.busy, room, { timeout: 60000 });
    await page.waitForTimeout(1500);
    const at = await page.evaluate(setup);
    console.log(`${room} ${size}: opens at yaw ${at.yaw}, tilt ${at.tilt}, distance ${at.dist}, target ${at.target}`);
    if (process.env.NAMES) for (const [k, v] of Object.entries(at.names)) console.log('  ', k, v);
    for (const ex of span(env('EXPLODE', '0'))) {
      await page.evaluate((t) => { window.__showcase.rig.playing = false; window.__showcase.rig.setExplode(t / 100); }, ex);
      await page.waitForTimeout(400);
      for (const k of DIST) for (const tilt of TILT) for (const along of span(env('ALONG', '0'))) {
        const dist = process.env.ABS ? k : at.dist * k;
        const rows = await page.evaluate(row, { yaws: YAW, tilt, dist, near: NEAR, stand: ex < 18, along, reach: !!process.env.REACH, ex });
        for (const r of rows) all.push({ room, size, ex, ...r });
        console.log(`${room} ${size} ex${ex} d${dist.toFixed(1)} t${tilt} a${along} | ` + rows.map((r) => `${r.yaw}:${Math.round(r.hid)}${r.close >= 0.5 ? `!${Math.round(r.close)}` : ''}`).join(' '));
      }
    }
    if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify({ names: at.names, rows: all }));
    await ctx.close();
  }
} finally { await browser.close().catch(() => {}); server.stop(); }
