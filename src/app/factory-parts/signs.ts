import { BufferGeometry, CanvasTexture, Float32BufferAttribute, SRGBColorSpace } from 'three';
import { canvas } from '../hangar-parts/shared';

/** Safety signs of the pump room as pictograms (ISO 7010 shapes and colours), so there is no text to read, misread or translate. */
export function signTexture(anisotropy: number): CanvasTexture {
  const n = 256, c = canvas(n * 4, n), g = c.getContext('2d', { willReadFrequently: true })!;
  const plate = (i: number) => { g.fillStyle = '#e9ebea'; g.fillRect(i * n, 0, n, n); };
  const disc = (i: number) => { plate(i); g.fillStyle = '#1257a0'; g.beginPath(); g.arc(i * n + n / 2, n / 2, n * 0.44, 0, Math.PI * 2); g.fill(); };
  const tri = (i: number) => {
    plate(i); g.lineJoin = 'round';
    const path = (k: number) => { g.beginPath(); g.moveTo(i * n + n / 2, n * (0.5 - 0.4 * k)); g.lineTo(i * n + n * (0.5 + 0.42 * k), n * (0.5 + 0.33 * k)); g.lineTo(i * n + n * (0.5 - 0.42 * k), n * (0.5 + 0.33 * k)); g.closePath(); };
    g.fillStyle = g.strokeStyle = '#15171a'; g.lineWidth = n * 0.07; path(1); g.stroke(); g.fill(); g.fillStyle = '#f2b90c'; path(0.84); g.fill();
  };
  g.lineCap = 'round';
  const head = (i: number) => { g.fillStyle = '#f4f5f4'; g.beginPath(); g.ellipse(i * n + 128, 122, 46, 56, 0, 0, Math.PI * 2); g.fill(); g.beginPath(); g.moveTo(i * n + 66, 222); g.quadraticCurveTo(i * n + 74, 178, i * n + 128, 176); g.quadraticCurveTo(i * n + 182, 178, i * n + 190, 222); g.closePath(); g.fill(); };
  // ear protection
  g.save(); disc(0); g.beginPath(); g.arc(128, 128, n * 0.44, 0, Math.PI * 2); g.clip(); head(0);
  g.strokeStyle = '#1257a0'; g.lineWidth = 9; g.beginPath(); g.arc(128, 118, 55, Math.PI, 0); g.stroke();
  for (const x of [74, 182]) { g.fillStyle = '#1257a0'; g.fillRect(x - 17, 94, 34, 56); g.fillStyle = '#f4f5f4'; g.fillRect(x - 11, 100, 22, 44); } g.restore();
  // eye protection
  g.save(); disc(1); g.beginPath(); g.arc(n + 128, 128, n * 0.44, 0, Math.PI * 2); g.clip(); head(1);
  g.fillStyle = '#1257a0'; for (const x of [106, 150]) { g.beginPath(); g.arc(n + x, 112, 19, 0, Math.PI * 2); g.fill(); } g.fillRect(n + 78, 106, 100, 9); g.restore();
  // rotating parts: two gears in mesh
  tri(2);
  const gear = (x: number, y: number, r: number, t: number) => { g.fillStyle = '#15171a'; g.beginPath(); for (let k = 0; k < t * 4; k++) { const a = (k / (t * 4)) * Math.PI * 2, q = k % 4 < 2 ? r : r * 0.76; g.lineTo(2 * n + x + Math.cos(a) * q, y + Math.sin(a) * q); } g.closePath(); g.fill(); g.fillStyle = '#f2b90c'; g.beginPath(); g.arc(2 * n + x, y, r * 0.3, 0, Math.PI * 2); g.fill(); };
  gear(108, 152, 33, 8); gear(156, 126, 25, 7);
  // electricity
  tri(3); g.fillStyle = '#15171a'; g.beginPath(); for (const [x, y] of [[142, 64], [104, 138], [126, 138], [110, 190], [156, 118], [132, 118], [154, 64]]) g.lineTo(3 * n + x, y); g.closePath(); g.fill();
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.anisotropy = anisotropy;
  return t;
}

/** Plates facing the room: centre x, bottom y, z, size, which pictogram (0 ear, 1 eye, 2 rotating parts, 3 electricity). */
export function signs(list: [number, number, number, number, number][]): BufferGeometry {
  const pos: number[] = [], uv: number[] = [], nor: number[] = [];
  for (const [x, y, z, s, i] of list) for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) { pos.push(x + (u - 0.5) * s, y + v * s, z); uv.push((i + u) / 4, v); nor.push(0, 0, 1); }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  return g;
}
