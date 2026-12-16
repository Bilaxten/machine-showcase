import { Vector2 } from 'three';
import type { App } from './context';

/** The render loop: one `requestAnimationFrame` chain; features hook in through the `frame` bus event. */
export function startLoop(app: App) {
  const { rig, stage, hotspots, bus } = app;
  let last = performance.now();
  const bufSize = new Vector2();
  let outlineKey = '';
  const frame = (now: number) => {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    stage.renderer.getDrawingBufferSize(bufSize);
    const key = `${bufSize.x}x${bufSize.y}`;
    if (key !== outlineKey) { outlineKey = key; rig.setOutline(bufSize.x, bufSize.y, 2 * stage.renderer.getPixelRatio()); }
    app.framing.updateInsets();
    rig.update(dt);
    app.airflow.layer?.update(dt);
    app.picking.hoverStep();
    stage.render(dt);
    hotspots.update(now);
    if (!app.firstFrameMs) app.firstFrameMs = performance.now();
    bus.emit('frame', { dt, now });
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
