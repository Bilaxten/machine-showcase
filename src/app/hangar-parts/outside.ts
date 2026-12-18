import {
  AdditiveBlending, BufferGeometry, CanvasTexture, Float32BufferAttribute, Material, Mesh, MeshBasicMaterial, Object3D, PlaneGeometry, Points, PointsMaterial, SRGBColorSpace,
} from 'three';
import { canvas, rng } from './shared';

/**
 * What lies beyond the hangar door: a dusk sky card (unlit, no fog) with a warm horizon, a few faint stars and a skyline of terminal
 * buildings, an apron with taxiway markings, a field of distant apron lights, (the parked aircraft and the tower were dropped: calmer) ~35 m out (
 * the haze). 6 draw calls, one 2048x512 canvas and one 1024x512 canvas; nothing here is fetched.
 */
export interface Outside {
  objects: Object3D[];
  /** Opaque materials (no alpha in their maps): they fade with the room and are drawn opaque once fully in. */
  materials: Material[];
  /** Additive lights: faded by `apply`. */
  lights: Material[];
  /** Sets the lights' opacity (room fade 0-1) and runs the beacon (seconds). */
  apply(room: number, seconds: number): void;
}

/** The sky card and apron stop within the camera's far plane (200): the card hangs 80 units behind the door. */
const SKY = { w: 400, h: 120, y0: -10, z: -80 };
const APRON = { w: 400, d: 80 };

function paintSky(coarse: boolean): HTMLCanvasElement {
  const w = coarse ? 1024 : 2048, h = w / 4;
  const c = canvas(w, h), g = c.getContext('2d')!;
  const X = (x: number) => ((x + SKY.w / 2) / SKY.w) * w, Y = (y: number) => h - ((y - SKY.y0) / SKY.h) * h;
  const gr = g.createLinearGradient(0, Y(110), 0, Y(-1));
  gr.addColorStop(0, '#060a15'); gr.addColorStop(0.32, '#0b1426'); gr.addColorStop(0.6, '#15233d'); gr.addColorStop(0.8, '#2a3a58');
  gr.addColorStop(0.9, '#3d3c4e'); gr.addColorStop(0.955, '#3a3444'); gr.addColorStop(1, '#4a3a44');
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
  // the sun's afterglow, off to one side
  const gl = g.createRadialGradient(X(34), Y(0), 0, X(34), Y(0), 150 * (w / SKY.w));
  gl.addColorStop(0, 'rgba(255,170,105,0.14)'); gl.addColorStop(0.35, 'rgba(230,130,100,0.1)'); gl.addColorStop(1, 'rgba(200,110,100,0)');
  g.save(); g.translate(X(34), Y(0)); g.scale(1, 0.32); g.translate(-X(34), -Y(0)); g.fillStyle = gl; g.fillRect(0, 0, w, h * 4); g.restore();
  // a few faint stars, only in the deep part of the sky
  const r = rng(3);
  for (let i = 0; i < 190; i++) {
    const y = 22 + r() * 88, a = 0.12 + 0.4 * r() * Math.min(1, (y - 22) / 60);
    g.fillStyle = `rgba(214,226,255,${a.toFixed(2)})`; const s = r() < 0.12 ? 2.2 : 1.3; g.fillRect(X(-200 + r() * 400), Y(y), s, s);
  }
  // skyline: low terminal blocks, a control tower, light masts, all in silhouette with a few lit windows
  const sil = '#0b1019';
  g.fillStyle = sil;
  const r2 = rng(9);
  let x = -150;
  while (x < 190) {
    const bw = 14 + r2() * 30, bh = 2.2 + r2() * 5.5;
    g.fillRect(X(x), Y(bh), (bw / SKY.w) * w, Y(-2) - Y(bh));
    for (let k = 0; k < bw / 3.2; k++) if (r2() < 0.35) { g.fillStyle = `rgba(255,200,130,${0.35 + r2() * 0.4})`; g.fillRect(X(x + 1.5 + k * 3.2), Y(bh - 1 - r2() * (bh - 1.8)), 2, 2); g.fillStyle = sil; }
    x += bw + 2 + r2() * 10;
  }
  g.fillStyle = sil;
  g.fillStyle = 'rgba(5,9,18,0.66)'; g.fillRect(0, 0, w, h); // muted twilight: dimmed well below the room's own brightness
  return c;
}

function paintApron(coarse: boolean): HTMLCanvasElement {
  const w = coarse ? 512 : 1024, h = w / 2;
  const c = canvas(w, h), g = c.getContext('2d')!;
  // v: top = far (z = -126), bottom = near the door
  const gr = g.createLinearGradient(0, 0, 0, h);
  gr.addColorStop(0, '#7e6564'); gr.addColorStop(0.1, '#3a3f4e'); gr.addColorStop(0.35, '#1b212c'); gr.addColorStop(1, '#0d1219');
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
  const X = (x: number) => ((x + APRON.w / 2) / APRON.w) * w, V = (d: number) => (1 - d / APRON.d) * h; // d = metres-ish distance out from the door
  // the sky's afterglow on the wet surface
  const gl = g.createRadialGradient(X(34), V(80), 0, X(34), V(80), 150 * (w / APRON.w));
  gl.addColorStop(0, 'rgba(255,160,110,0.4)'); gl.addColorStop(1, 'rgba(255,160,110,0)');
  g.save(); g.translate(X(34), V(80)); g.scale(1, 0.4); g.translate(-X(34), -V(80)); g.fillStyle = gl; g.fillRect(0, 0, w, h * 4); g.restore();
  const r = rng(5);
  for (let i = 0; i < w * h * 0.01; i++) { g.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.06)'; g.fillRect(r() * w, r() * h, 1.4, 1.4); }
  // slab joints and a taxiway centreline curving toward the aircraft
  g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 1;
  for (let x = -200; x < 200; x += 22) { g.beginPath(); g.moveTo(X(x), 0); g.lineTo(X(x), h); g.stroke(); }
  g.strokeStyle = 'rgba(214,166,40,0.32)'; g.lineWidth = Math.max(1.2, 0.5 * (w / APRON.w)); g.beginPath(); g.moveTo(X(-6), V(0));
  g.lineTo(X(-6), V(80)); g.stroke();
  g.strokeStyle = 'rgba(210,214,222,0.16)'; g.setLineDash([6, 8]); g.beginPath(); g.moveTo(X(-40), V(10)); g.lineTo(X(-40), V(80)); g.stroke(); g.setLineDash([]);
  // the far end melts into the sky's lowest, dimmed band: no bright seam at the horizon
  const mist = g.createLinearGradient(0, 0, 0, h * 0.35); mist.addColorStop(0, 'rgba(8,12,22,0.9)'); mist.addColorStop(1, 'rgba(8,12,22,0)');
  g.fillStyle = mist; g.fillRect(0, 0, w, h * 0.35);
  g.fillStyle = 'rgba(5,9,18,0.55)'; g.fillRect(0, 0, w, h);
  return c;
}

const dotTex = () => {
  const c = canvas(64, 64), g = c.getContext('2d')!;
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; return t;
};

export function buildOutside(o: { coarse: boolean; doorX: number; z0: number }): Outside {
  const objects: Object3D[] = [], materials: Material[] = [], lights: Material[] = [];
  const add = (m: Object3D, order: number) => { m.renderOrder = order; m.frustumCulled = false; objects.push(m); };
  const basic = (map: CanvasTexture | null, extra: Partial<MeshBasicMaterial> = {}) => { const m = new MeshBasicMaterial({ map, ...extra }); materials.push(m); return m; };

  const skyTex = new CanvasTexture(paintSky(o.coarse)); skyTex.colorSpace = SRGBColorSpace;
  const sky = new Mesh(new PlaneGeometry(SKY.w, SKY.h), basic(skyTex, { fog: false }));
  sky.position.set(o.doorX, SKY.y0 + SKY.h / 2, o.z0 + SKY.z);
  add(sky, -9);
  const apronTex = new CanvasTexture(paintApron(o.coarse)); apronTex.colorSpace = SRGBColorSpace; apronTex.anisotropy = 4;
  const apron = new Mesh(new PlaneGeometry(APRON.w, APRON.d), basic(apronTex, { fog: false }));
  apron.rotation.x = -Math.PI / 2; apron.position.set(o.doorX, -0.05, o.z0 - APRON.d / 2);
  apron.geometry.translate(0, 0, 0);
  add(apron, -8.5);

  // lights: a double row of blue taxiway edge lights, a few distant floodlight glows (additive; no fog, they are the haze's own light)
  const dot = dotTex();
  const pos: number[] = [], col: number[] = [];
  for (let d = 16; d < 74; d += 5.2) {
    const cx = -6 + 36 * Math.pow(Math.min(1, Math.max(0, (d - 20) / 70)), 1.6);
    for (const s of [-1, 1]) { pos.push(o.doorX + cx + s * 7.5, 0.3, o.z0 - d); col.push(0.25, 0.42, 1); }
  }
  for (let x = -120; x < 140; x += 17) { pos.push(o.doorX + x, 0.4, o.z0 - 76); col.push(1, 0.78, 0.5); }
  const dg = new BufferGeometry(); dg.setAttribute('position', new Float32BufferAttribute(pos, 3)); dg.setAttribute('color', new Float32BufferAttribute(col, 3));
  const dm = new PointsMaterial({ size: o.coarse ? 2.5 : 3, sizeAttenuation: false, map: dot, vertexColors: true, transparent: true, blending: AdditiveBlending, depthWrite: false, fog: false });
  lights.push(dm); add(new Points(dg, dm), -7.5);
  return {
    objects, materials, lights,
    apply(r, t) {
      dm.opacity = 0.7 * r; void t;
    },
  };
}
