import { Vector2 } from 'three';
import type { App } from './context';
import { arLive } from './arState';

/** The render loop: one `requestAnimationFrame` chain; features hook in through the `frame` bus event. */
export function startLoop(app: App) {
  const { rig, stage, hotspots, bus } = app;
  let last = performance.now();
  const bufSize = new Vector2();
  let outlineKey = '';
  // Adaptive resolution (touch devices only): a mid-range phone GPU renders this scene at about 22 fps at the 1.25 pixel ratio the stage
  // starts with. When a whole second of frames averages slower than 38 ms three times in a row (4 s after the viewer opened, so loading
  // and the first glide never count), the ratio steps down to 1. If the next two seconds are not at least 12 % faster the device is not
  // fill-rate bound (an iPad): the ratio goes back and the check stops. A single stall over 250 ms restarts the window.
  // A device that is still slower than 24 fps for five seconds after that gets the light tier (README "Light tier"), once. In the light tier the
  // ratio steps down earlier: small phones are happier with 40 frames than with the sharper picture.
  const coarse = matchMedia('(pointer: coarse)').matches, adaptive = coarse && (window.devicePixelRatio || 1) > 1, isLight = () => document.documentElement.dataset.gpu === 'light';
  let state: 'watch' | 'judge' | 'done' = adaptive ? 'watch' : 'done';
  let winStart = 0, winFrames = 0, slow = 0, calmUntil = app.el.body.dataset.mode === 'intro' ? Infinity : performance.now() + 4000, avgBefore = 0, judged = 0, heavy = 0;
  bus.on('mode', (m) => { if (m !== 'intro') calmUntil = performance.now() + 4000; });
  const adapt = (now: number, gap: number) => {
    const watch = coarse && !!app.lod.lighten && !isLight();
    if ((state === 'done' && !watch) || document.hidden || now < calmUntil) { winStart = 0; return; }
    if (!winStart || gap > 250) { winStart = now; winFrames = 0; }
    winFrames++;
    if (now - winStart < 1000) return;
    const avg = (now - winStart) / winFrames, ok = winFrames >= 6;
    winStart = now; winFrames = 0;
    if (state === 'done') {
      heavy = avg > 42 ? heavy + 1 : 0;
      if (heavy >= 5) { const go = app.lod.lighten!; app.lod.lighten = undefined; app.lod.whenFull(go); app.el.body.dataset.res += ` light ${avg.toFixed(0)}ms`; }
    } else if (state === 'watch') {
      slow = ok && avg > (isLight() ? 27 : 38) ? slow + 1 : 0;
      if (slow >= 3) { slow = 0; avgBefore = avg; judged = 0; state = 'judge'; stage.renderer.setPixelRatio(1); app.el.body.dataset.res = `down ${avg.toFixed(0)}ms`; }
    } else if (++judged >= 2) {
      const keep = isLight() || avg <= avgBefore * 0.88;
      if (!keep) stage.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25));
      app.el.body.dataset.res = `${keep ? 'kept' : 'reverted'} ${avgBefore.toFixed(0)}>${avg.toFixed(0)}ms`; // read by the QA scripts
      state = 'done';
    }
  };
  const frame = (now: number) => {
    if (arLive.active) { last = now; winStart = 0; requestAnimationFrame(frame); return; } // an AR session owns the renderer: nothing is drawn here until it ends
    // the copy behind the other product (src/app/peer.ts) draws nothing once its first frame is on screen
    if (app.firstFrameMs && document.documentElement.dataset.peerIdle === '1') { last = now; winStart = 0; requestAnimationFrame(frame); return; }
    const dt = Math.min(0.1, (now - last) / 1000);
    const gap = now - last;
    last = now;
    adapt(now, gap);
    stage.renderer.getDrawingBufferSize(bufSize);
    const key = `${bufSize.x}x${bufSize.y}`;
    if (key !== outlineKey) { outlineKey = key; rig.setOutline(bufSize.x, bufSize.y, 2 * stage.renderer.getPixelRatio()); }
    app.framing.updateInsets();
    rig.update(dt);
    app.airflow.layer?.update(dt);
    app.picking.hoverStep();
    stage.render(dt);
    hotspots.update(now);
    if (!app.firstFrameMs) { app.firstFrameMs = performance.now(); performance.mark('sc:first-frame'); }
    bus.emit('frame', { dt, now });
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
