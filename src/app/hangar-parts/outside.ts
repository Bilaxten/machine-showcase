import {
  AdditiveBlending, BufferGeometry, CanvasTexture, CylinderGeometry, DoubleSide, ExtrudeGeometry, Float32BufferAttribute, Material, Matrix4, Mesh,
  MeshBasicMaterial, Object3D, PlaneGeometry, Points, PointsMaterial, Quaternion, Shape, SRGBColorSpace, Vector3,
} from 'three';
import { fogify } from './fog';
import { canvas, merge, rng, shade, strip } from './shared';

/**
 * What lies beyond the hangar door: a dusk sky card (unlit, no fog) with a warm horizon, a few faint stars and a skyline of terminal
 * buildings, an apron with taxiway markings, a field of distant apron lights, and a parked airliner's tail ~35 m out (low-poly, in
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

/** The sky card and apron stop within the camera's far plane (200): the card hangs 112 units behind the door. */
const SKY = { w: 400, h: 120, y0: -10, z: -112 };
const APRON = { w: 400, d: 112 };

function paintSky(coarse: boolean): HTMLCanvasElement {
  const w = coarse ? 1024 : 2048, h = w / 4;
  const c = canvas(w, h), g = c.getContext('2d')!;
  const X = (x: number) => ((x + SKY.w / 2) / SKY.w) * w, Y = (y: number) => h - ((y - SKY.y0) / SKY.h) * h;
  const gr = g.createLinearGradient(0, Y(110), 0, Y(-1));
  gr.addColorStop(0, '#060a15'); gr.addColorStop(0.32, '#0b1426'); gr.addColorStop(0.6, '#15233d'); gr.addColorStop(0.8, '#2a3a58');
  gr.addColorStop(0.9, '#5b5870'); gr.addColorStop(0.955, '#a8776a'); gr.addColorStop(1, '#e0a470');
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
  // the sun's afterglow, off to one side
  const gl = g.createRadialGradient(X(34), Y(0), 0, X(34), Y(0), 150 * (w / SKY.w));
  gl.addColorStop(0, 'rgba(255,170,105,0.55)'); gl.addColorStop(0.35, 'rgba(230,130,100,0.2)'); gl.addColorStop(1, 'rgba(200,110,100,0)');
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
  g.fillRect(X(66), Y(20), 2.6 * (w / SKY.w), Y(0) - Y(20)); // tower stem
  g.beginPath(); g.moveTo(X(60), Y(24)); g.lineTo(X(76), Y(24)); g.lineTo(X(74), Y(20)); g.lineTo(X(62), Y(20)); g.closePath(); g.fill(); // tower cab
  g.fillStyle = 'rgba(255,210,140,0.4)'; g.fillRect(X(62), Y(23), 12 * (w / SKY.w), 1.6);
  for (const mx of [-40, 8, 98, 140]) { g.fillStyle = sil; g.fillRect(X(mx), Y(15), 1.1 * (w / SKY.w), Y(0) - Y(15)); g.fillRect(X(mx - 2.2), Y(15.2), 5.5 * (w / SKY.w), 2); }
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
  const gl = g.createRadialGradient(X(34), V(110), 0, X(34), V(110), 150 * (w / APRON.w));
  gl.addColorStop(0, 'rgba(255,160,110,0.4)'); gl.addColorStop(1, 'rgba(255,160,110,0)');
  g.save(); g.translate(X(34), V(110)); g.scale(1, 0.4); g.translate(-X(34), -V(110)); g.fillStyle = gl; g.fillRect(0, 0, w, h * 4); g.restore();
  const r = rng(5);
  for (let i = 0; i < w * h * 0.01; i++) { g.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.06)'; g.fillRect(r() * w, r() * h, 1.4, 1.4); }
  // slab joints and a taxiway centreline curving toward the aircraft
  g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 1;
  for (let x = -200; x < 200; x += 22) { g.beginPath(); g.moveTo(X(x), 0); g.lineTo(X(x), h); g.stroke(); }
  g.strokeStyle = 'rgba(214,166,40,0.32)'; g.lineWidth = Math.max(1.2, 0.5 * (w / APRON.w)); g.beginPath(); g.moveTo(X(-6), V(0));
  g.lineTo(X(-6), V(110)); g.stroke();
  g.strokeStyle = 'rgba(210,214,222,0.16)'; g.setLineDash([6, 8]); g.beginPath(); g.moveTo(X(-40), V(10)); g.lineTo(X(-40), V(110)); g.stroke(); g.setLineDash([]);
  return c;
}

const dotTex = () => {
  const c = canvas(64, 64), g = c.getContext('2d')!;
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; return t;
};

/** A parked narrow-body seen from behind: tapering rear fuselage, fin, tailplane. Local frame: nose toward -z, tail toward +z, fuselage axis at height yc. */
function airliner(): { body: BufferGeometry; fin: BufferGeometry; yc: number; tip: [number, number, number]; top: [number, number, number] } {
  const yc = 7.2, rad = 3.6;
  const parts: BufferGeometry[] = [];
  const cyl = new CylinderGeometry(rad, rad, 26, 16, 1, false); // along y: turn to z
  cyl.rotateX(Math.PI / 2); cyl.translate(0, yc, -33);
  parts.push(shade(strip(cyl), [0.05, 0.06, 0.085], 0.35, 1));
  const taper = new CylinderGeometry(0.9, rad, 36, 16, 6, false); // top = tail end
  taper.rotateX(-Math.PI / 2); taper.translate(0, yc + 0.5, -2 + 0); // spans z -20..16
  taper.translate(0, 0, 0);
  parts.push(shade(strip(taper), [0.05, 0.06, 0.085], 0.35, 1));
  // tailplane
  const st = new Shape(); st.moveTo(-1, 3.5); st.lineTo(-11.5, 11.5); st.lineTo(-11.5, 13.8); st.lineTo(-1, 10.5); st.lineTo(1, 10.5); st.lineTo(11.5, 13.8); st.lineTo(11.5, 11.5); st.lineTo(1, 3.5); st.closePath();
  const sg = new ExtrudeGeometry(st, { depth: 0.35, bevelEnabled: false }); sg.rotateX(-Math.PI / 2); sg.translate(0, yc + 1.6, 0);
  parts.push(shade(strip(sg), [0.045, 0.055, 0.08], 0.5, 1));
  const fs = new Shape(); fs.moveTo(-8, 3.3); fs.lineTo(2.6, 18.5); fs.quadraticCurveTo(4.4, 20, 6.4, 18.5); fs.lineTo(11.5, 3.0); fs.closePath();
  const fg = new ExtrudeGeometry(fs, { depth: 0.55, bevelEnabled: false }); fg.rotateY(-Math.PI / 2); fg.translate(0.275, yc, 0);
  const fin = shade(strip(fg), [0.015, 0.06, 0.09], 0.55, 1);
  // a pale livery band on the fin
  const bs = new Shape(); bs.moveTo(-2.6, 9.4); bs.lineTo(5.3, 12.8); bs.lineTo(6.4, 11.2); bs.lineTo(-2.0, 7.9); bs.closePath();
  const bg = new ExtrudeGeometry(bs, { depth: 0.62, bevelEnabled: false }); bg.rotateY(-Math.PI / 2); bg.translate(0.31, yc, 0);
  parts.push(shade(strip(bg), [0.1, 0.11, 0.135], 0.6, 1));
  return { body: merge(parts), fin, yc, tip: [0, yc + 18.6, 4.6], top: [0, yc + rad + 0.3, -4] };
}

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

  // the parked airliner, 3/4 from behind, ~35 m out
  const a = airliner();
  const place = new Matrix4().compose(new Vector3(o.doorX + 47, -0.05, o.z0 - 70), new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -0.38), new Vector3(0.8, 0.8, 0.8));
  a.body.applyMatrix4(place); a.fin.applyMatrix4(place);
  const bodyMat = fogify(new MeshBasicMaterial({ vertexColors: true, side: DoubleSide }));
  const finMat = fogify(new MeshBasicMaterial({ vertexColors: true, side: DoubleSide }));
  materials.push(bodyMat, finMat);
  add(new Mesh(a.body, bodyMat), -8); add(new Mesh(a.fin, finMat), -8);
  const world = (p: [number, number, number]) => { const v = new Float32Array(p); const m = place.elements; return [m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12], m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13], m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14]]; };

  // lights: a double row of blue taxiway edge lights, a few distant floodlight glows (additive; no fog, they are the haze's own light)
  const dot = dotTex();
  const pos: number[] = [], col: number[] = [];
  for (let d = 16; d < 96; d += 5.2) {
    const cx = -6 + 36 * Math.pow(Math.min(1, Math.max(0, (d - 20) / 70)), 1.6);
    for (const s of [-1, 1]) { pos.push(o.doorX + cx + s * 7.5, 0.3, o.z0 - d); col.push(0.25, 0.42, 1); }
  }
  for (let x = -120; x < 140; x += 17) { pos.push(o.doorX + x, 0.4, o.z0 - 104); col.push(1, 0.78, 0.5); }
  const dg = new BufferGeometry(); dg.setAttribute('position', new Float32BufferAttribute(pos, 3)); dg.setAttribute('color', new Float32BufferAttribute(col, 3));
  const dm = new PointsMaterial({ size: o.coarse ? 3 : 3.5, sizeAttenuation: false, map: dot, vertexColors: true, transparent: true, blending: AdditiveBlending, depthWrite: false, fog: false });
  lights.push(dm); add(new Points(dg, dm), -7.5);
  const gp: number[] = [], gc: number[] = [];
  for (const [x, y, z, k] of [[-30, 11, -100, 1], [62, 13, -102, 1], [100, 12, -104, 0.9], [-74, 10, -102, 0.8], [18, 12, -106, 0.8]] as const) { gp.push(o.doorX + x, y, o.z0 + z); gc.push(1 * k, 0.72 * k, 0.45 * k); }
  const gg = new BufferGeometry(); gg.setAttribute('position', new Float32BufferAttribute(gp, 3)); gg.setAttribute('color', new Float32BufferAttribute(gc, 3));
  const gm = new PointsMaterial({ size: o.coarse ? 26 : 34, sizeAttenuation: false, map: dot, vertexColors: true, transparent: true, blending: AdditiveBlending, depthWrite: false, fog: false, opacity: 0.55 });
  lights.push(gm); add(new Points(gg, gm), -7.5);
  // anti-collision beacon (red, on the fuselage) and the fin-tip strobe (white)
  const bp = new BufferGeometry(); bp.setAttribute('position', new Float32BufferAttribute([...world(a.top), ...world(a.tip)], 3)); bp.setAttribute('color', new Float32BufferAttribute([1, 0.1, 0.06, 1, 1, 1], 3));
  const bm = new PointsMaterial({ size: 11, sizeAttenuation: false, map: dot, vertexColors: true, transparent: true, blending: AdditiveBlending, depthWrite: false, fog: false });
  lights.push(bm); add(new Points(bp, bm), -7.4);

  return {
    objects, materials, lights,
    apply(r, t) {
      dm.opacity = r; gm.opacity = 0.55 * r;
      bm.opacity = r * ((t % 1.1) < 0.14 ? 1 : 0.2); // red beacon and strobe: a short flash every 1.1 s
    },
  };
}
