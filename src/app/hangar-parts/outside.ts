import {
  AdditiveBlending, BufferGeometry, CanvasTexture, Float32BufferAttribute, Material, Mesh, MeshBasicMaterial, Object3D, PlaneGeometry, Points, PointsMaterial, SRGBColorSpace, Texture,
} from 'three';
import { canvas } from './shared';
import { APRON, SKY } from '../room-paint/hangar-paint';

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

const dotTex = () => {
  const c = canvas(64, 64), g = c.getContext('2d', { willReadFrequently: true })!;
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; return t;
};

/** `sky` and `apron` are the painted textures (room-paint/hangar-paint.ts). */
export function buildOutside(o: { coarse: boolean; doorX: number; z0: number; sky: Texture; apron: Texture }): Outside {
  const objects: Object3D[] = [], materials: Material[] = [], lights: Material[] = [];
  const add = (m: Object3D, order: number) => { m.renderOrder = order; m.frustumCulled = false; objects.push(m); };
  const basic = (map: Texture | null, extra: Partial<MeshBasicMaterial> = {}) => { const m = new MeshBasicMaterial({ map, ...extra }); materials.push(m); return m; };

  const sky = new Mesh(new PlaneGeometry(SKY.w, SKY.h), basic(o.sky, { fog: false }));
  sky.position.set(o.doorX, SKY.y0 + SKY.h / 2, o.z0 + SKY.z);
  add(sky, -9);
  const apron = new Mesh(new PlaneGeometry(APRON.w, APRON.d), basic(o.apron, { fog: false }));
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
