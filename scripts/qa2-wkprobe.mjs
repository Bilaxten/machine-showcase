import { webkit, devices } from 'playwright';
const b = await webkit.launch({ headless: true });
try {
  const ctx = await b.newContext({ viewport: { width: 800, height: 600 } });
  const p = await ctx.newPage();
  await p.goto('about:blank');
  console.log(JSON.stringify(await p.evaluate(() => { const c = document.createElement('canvas'); const gl = c.getContext('webgl2'); const e = gl && gl.getExtension('WEBGL_debug_renderer_info'); return { gl2: !!gl, r: gl ? String(gl.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : gl.RENDERER)) : null, ua: navigator.userAgent }; })));
  console.log(Object.keys(devices).filter((k) => /iPhone 1[45]|iPad/.test(k)).slice(0, 8));
} finally { await b.close(); }
