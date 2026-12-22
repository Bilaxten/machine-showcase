import { Vector3 } from 'three';
import type { App } from './context';

/**
 * The camera in a shared link (`cam=px,py,pz,tx,ty,tz`), fetched with the viewer's first use. The offset from the target is
 * written as on the screen the poses were authored for, so a link made on a desktop frames the same on a phone.
 * Only copied, shown and sent links carry it; the address bar does not.
 */
const short = (v: number) => String(Math.round(v * 100) / 100);

export function camOf(app: App): string {
  const { camera, controls } = app.stage, t = controls.target, k = app.stage.frameScale();
  const off = camera.position.clone().sub(t).divideScalar(k).add(t);
  return [...off.toArray(), ...t.toArray()].map(short).join(',');
}

export function applyCam(app: App, code: string | null): void {
  const n = (code ?? '').split(',').map(Number);
  if (n.length !== 6 || !n.every((v) => Number.isFinite(v) && Math.abs(v) < 1000)) return;
  const place = () => {
    const target = new Vector3(n[3], n[4], n[5]);
    app.stage.hold(new Vector3(n[0], n[1], n[2]).sub(target).multiplyScalar(app.stage.frameScale()).add(target), target);
    app.hotspots.placed();
  };
  place();
  // a room that is still loading flies to its own wide shot when it arrives: the link's view is put back once
  const off = app.bus.on('env', () => { off(); place(); });
}
