import { rng, type Mk, type Surface } from './surface';

/**
 * The factory's big painted textures (wall, floor, roughness, concrete). Pure drawing code on a {@link Mk} surface: no DOM, no three, so the
 * same functions run in the room worker and, as a fallback, on the main thread. Sizes, seeds and colours are the picture.
 */

/** Height of the concrete plinth the base stands on. */
export const PH = 0.12;
export const X0 = -8, X1 = 8, Z0 = -3.2, Z1 = 9, CEIL = 3.6;
export const WALL_H = CEIL + PH;
/** The lamps along the back wall and over the aisle: x of each, height over the floor, z of the rows. */
export const LAMPS = { xs: [-6, -3, 0, 3, 6], y: 2.86, rows: [-2.55, 2.2] };

export interface Foot { x: number; z: number; rx: number; rz: number; a: number }
/** Footprints of everything standing on the floor (the floor texture paints a soft dark pool under each, so nothing floats). */
export const dressingFeet: Foot[] = [
  { x: 3.25, z: 0, rx: 1.6, rz: 0.85, a: 0.5 }, // standby plinth
  { x: 4.63, z: 0, rx: 0.3, rz: 0.3, a: 0.5 }, // its suction collar
  { x: 3.9, z: -0.72, rx: 0.24, rz: 0.24, a: 0.4 }, { x: 3.9, z: -2.3, rx: 0.24, rz: 0.24, a: 0.4 }, // its pipe supports
  { x: 4.3, z: 0, rx: 0.22, rz: 0.22, a: 0.45 }, // the stand under its suction run
  { x: -1.32, z: -0.62, rx: 0.2, rz: 0.2, a: 0.45 }, // stop station
  { x: 5.7, z: -2.85, rx: 1.15, rz: 0.7, a: 0.5 }, // motor control centre
  { x: 7.2, z: -2.4, rx: 0.9, rz: 0.9, a: 0.5 }, // tank
  { x: 6.95, z: 1.5, rx: 1.3, rz: 1.1, a: 0.35 }, // sump and its rail
  { x: -6.75, z: -2.85, rx: 1.15, rz: 0.7, a: 0.5 }, // workbench
  { x: -5.5, z: -2.5, rx: 0.62, rz: 0.5, a: 0.5 }, // tool cabinet
  { x: -7.3, z: 0.6, rx: 0.55, rz: 0.95, a: 0.4 }, // cart
  { x: -6.6, z: -1.95, rx: 0.4, rz: 0.25, a: 0.45 }, // hand tool box
  { x: -7.3, z: -1.3, rx: 0.65, rz: 0.55, a: 0.5 }, // drums
  { x: -5.6, z: -2.95, rx: 0.22, rz: 0.22, a: 0.4 }, // header drop
  { x: 7.55, z: -0.8, rx: 0.5, rz: 0.7, a: 0.3 }, // extinguisher and hose reel
];


/** The duty pump's own lines: these pools are a mesh of their own (src/app/factory.ts), because the lines give way when the pump comes apart. */
export const lineFeet = (suction: number): Foot[] => [
  { x: 0.6, z: -0.72, rx: 0.24, rz: 0.24, a: 0.4 }, { x: 0.6, z: -2.3, rx: 0.24, rz: 0.24, a: 0.4 },
  { x: 1.0, z: 0, rx: 0.22, rz: 0.22, a: 0.45 }, { x: suction + 0.53, z: 0, rx: 0.3, rz: 0.3, a: 0.55 },
];

/** Wall: concrete block to 1.15 m, steel cladding above, and (back wall) a high band of dim windows. Painted in metres from the floor. */
export function paintWall(mk: Mk, w: number, windows: boolean): Surface {
  const h = Math.round((w * WALL_H) / (X1 - X0));
  const { c, g } = mk(w, h);
  const s = w / (X1 - X0);
  const X = (x: number) => (x - X0) * s, Y = (m: number) => h - m * s;
  const base = g.createLinearGradient(0, Y(0), 0, Y(WALL_H));
  base.addColorStop(0, '#4c535b'); base.addColorStop(0.3, '#4a5159'); base.addColorStop(0.7, '#4a525b'); base.addColorStop(1, '#23282e');
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  // block course: mortar joints, a faint highlight above each
  const bh = 1.15;
  g.fillStyle = 'rgba(52,58,66,0.5)'; g.fillRect(0, Y(bh), w, Y(0) - Y(bh));
  for (let m = 0.2, r = 0; m <= bh; m += 0.2, r++) {
    g.fillStyle = 'rgba(0,0,0,0.38)'; g.fillRect(0, Y(m), w, Math.max(1, s * 0.012));
    g.fillStyle = 'rgba(255,255,255,0.03)'; g.fillRect(0, Y(m) - Math.max(1, s * 0.008), w, Math.max(1, s * 0.008));
    for (let x = X0 + (r % 2) * 0.2; x < X1; x += 0.4) { g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(X(x), Y(m + 0.2), Math.max(1, s * 0.01), Y(m) - Y(m + 0.2)); }
  }
  g.fillStyle = 'rgba(190,198,208,0.12)'; g.fillRect(0, Y(bh) - Math.max(1, s * 0.03), w, Math.max(1, s * 0.03));
  g.fillStyle = 'rgba(0,0,0,0.4)'; g.fillRect(0, Y(bh), w, Math.max(1, s * 0.025));
  // profiled steel cladding: fine vertical ribs
  for (let x = X0; x < X1; x += 0.2) {
    g.fillStyle = 'rgba(255,255,255,0.06)'; g.fillRect(X(x), 0, Math.max(1, s * 0.02), Y(bh));
    g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(X(x) + s * 0.09, 0, Math.max(1, s * 0.03), Y(bh));
  }
  // the paint of the block wall: a darker grey-green skirt people cannot dirty, a bright line above it
  g.fillStyle = 'rgba(46,72,66,0.5)'; g.fillRect(0, Y(0.92), w, Y(0) - Y(0.92)); g.fillStyle = 'rgba(214,218,220,0.22)'; g.fillRect(0, Y(0.945), w, Math.max(1, s * 0.022));
  // a dado stripe at the foot
  g.fillStyle = 'rgba(150,114,28,0.3)'; g.fillRect(0, Y(0.16), w, Y(0.1) - Y(0.16));
  // columns: a steel stanchion every 4 m, the wall's structure
  for (let x = -6; x <= 6; x += 4) {
    g.fillStyle = '#525a62'; g.fillRect(X(x) - s * 0.14, 0, s * 0.28, h); // lighter than the wall: a dark band reads as the shadow of something that is not there
    g.fillStyle = 'rgba(16,20,25,0.5)'; g.fillRect(X(x) - s * 0.105, 0, s * 0.21, h); g.fillStyle = '#464d55'; g.fillRect(X(x) - s * 0.09, 0, s * 0.18, h);
    g.fillStyle = 'rgba(214,220,226,0.16)'; g.fillRect(X(x) - s * 0.14, 0, Math.max(1, s * 0.012), h);
  }
  if (windows) {
    // a high ribbon of windows (dim dusk daylight): glass, thin mullions, a sill and a faint spill down the wall
    const m0 = 1.8, m1 = 2.5, bay = 1.5;
    const spill = g.createLinearGradient(0, Y(m0), 0, Y(m0 - 1.1));
    spill.addColorStop(0, 'rgba(120,146,176,0.06)'); spill.addColorStop(1, 'rgba(120,146,176,0)');
    g.fillStyle = spill; g.fillRect(X(-7.5), Y(m0), X(7.5) - X(-7.5), Y(m0 - 1.1) - Y(m0));
    g.fillStyle = '#0d0f12'; g.fillRect(X(-7.6), Y(m1 + 0.06), X(7.6) - X(-7.6), Y(m0 - 0.06) - Y(m1 + 0.06));
    const glass = g.createLinearGradient(0, Y(m1), 0, Y(m0));
    glass.addColorStop(0, '#3f5066'); glass.addColorStop(1, '#68798c');
    for (let x = -7.5; x < 7.5 - 0.01; x += bay) {
      g.fillStyle = glass; g.fillRect(X(x) + s * 0.04, Y(m1), s * (bay - 0.08), Y(m0) - Y(m1));
      // dusk outside: a warm rim over a dark line of roofs and trees, and an old pane that is a little duller than its neighbour
      const px = X(x) + s * 0.04, pw = s * (bay - 0.08), q = Math.abs(Math.sin(x * 12.9898) * 43758.5453) % 1;
      const rim = g.createLinearGradient(0, Y(m0 + 0.42), 0, Y(m0 + 0.1)); rim.addColorStop(0, 'rgba(222,190,150,0)'); rim.addColorStop(1, 'rgba(222,186,142,0.34)'); g.fillStyle = rim; g.fillRect(px, Y(m0 + 0.42), pw, s * 0.42);
      g.fillStyle = 'rgba(24,30,38,0.92)'; g.beginPath(); g.moveTo(px, Y(m0));
      for (let i = 0; i <= 12; i++) { const wx = x + (i / 12) * bay; g.lineTo(px + (pw * i) / 12, Y(m0 + 0.10 + 0.05 * Math.sin(wx * 2.3) + 0.035 * Math.sin(wx * 7.1 + 1) + (Math.sin(wx * 1.1) > 0.55 ? 0.09 : 0))); }
      g.lineTo(px + pw, Y(m0)); g.closePath(); g.fill();
      g.fillStyle = `rgba(12,16,22,${0.05 + 0.2 * q})`; g.fillRect(px, Y(m1), pw, Y(m0) - Y(m1));
      g.fillStyle = 'rgba(255,255,255,0.10)'; g.fillRect(px, Y(m1), pw, Math.max(1, s * 0.03));
    }
    g.fillStyle = '#0d0f12'; g.fillRect(X(-7.6), Y((m0 + m1) / 2) - s * 0.02, X(7.6) - X(-7.6), s * 0.04); // transom
    g.fillStyle = 'rgba(190,198,208,0.16)'; g.fillRect(X(-7.6), Y(m0 - 0.06), X(7.6) - X(-7.6), Math.max(1, s * 0.02));
  }
  // grain
  const r = rng(7);
  for (let i = 0; i < w * h * 0.004; i++) { g.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.05)'; g.fillRect(r() * w, r() * h, 1.5, 1.5); }
  if (windows) { // the lamps wash the wall under them
    g.globalCompositeOperation = 'lighter';
    for (const x of LAMPS.xs) {
      g.save(); g.translate(X(x), Y(LAMPS.y - 0.05)); g.scale(1, 1.25);
      const gr = g.createRadialGradient(0, 0, 0, 0, 0, 1.75 * s); gr.addColorStop(0, 'rgba(255,240,214,0.42)'); gr.addColorStop(0.3, 'rgba(240,226,204,0.17)'); gr.addColorStop(1, 'rgba(220,214,204,0)');
      g.fillStyle = gr; g.fillRect(-1.75 * s, 0, 3.5 * s, 1.75 * s); g.restore();
    }
    g.globalCompositeOperation = 'source-over';
  }
  // darkness above, and towards both ends of the wall
  const top = g.createLinearGradient(0, Y(WALL_H), 0, Y(2.7));
  top.addColorStop(0, 'rgba(4,5,6,0.6)'); top.addColorStop(1, 'rgba(4,5,6,0)');
  g.fillStyle = top; g.fillRect(0, 0, w, Y(2.7));
  const side = g.createLinearGradient(0, 0, w, 0);
  side.addColorStop(0, 'rgba(4,5,6,0.6)'); side.addColorStop(0.2, 'rgba(4,5,6,0.25)'); side.addColorStop(0.5, 'rgba(4,5,6,0)'); side.addColorStop(0.8, 'rgba(4,5,6,0.25)'); side.addColorStop(1, 'rgba(4,5,6,0.6)');
  g.fillStyle = side; g.fillRect(0, 0, w, h);
  return c;
}

/** What years of work leave on a coated floor: faint tyre marks of a pallet truck, scuffs, a few drip marks at the pump. */
function wear(g: ReturnType<Mk>['g'], s: number, X: (x: number) => number, Z: (z: number) => number) {
  const r = rng(77);
  g.save(); g.lineCap = 'round';
  const track = (pts: [number, number][], gap: number, a: number) => {
    for (const off of [-gap / 2, gap / 2]) for (let k = 0; k < 3; k++) {
      g.strokeStyle = `rgba(14,15,17,${a * (0.6 + 0.4 * r())})`; g.lineWidth = s * (0.045 - k * 0.012); g.beginPath();
      const p = pts.map(([x, z], i): [number, number] => { const q = pts[Math.min(i + 1, pts.length - 1)], b = pts[Math.max(i - 1, 0)], dx = q[0] - b[0], dz = q[1] - b[1], l = Math.hypot(dx, dz) || 1; return [X(x - (dz / l) * off), Z(z + (dx / l) * off)]; });
      g.moveTo(p[0][0], p[0][1]); for (let i = 1; i < p.length - 1; i++) g.quadraticCurveTo(p[i][0], p[i][1], (p[i][0] + p[i + 1][0]) / 2, (p[i][1] + p[i + 1][1]) / 2); g.stroke();
    }
  };
  track([[-7, 3.4], [-3.5, 3.5], [-1.2, 2.9], [0.6, 2.1], [2.0, 2.0], [4.5, 2.6], [7.5, 3.2]], 0.5, 0.1);
  track([[-6.5, 2.4], [-4.0, 2.2], [-2.6, 0.8], [-2.4, -1.2], [-3.2, -2.4]], 0.5, 0.1);
  track([[7, 4.4], [2, 3.9], [-2, 3.8], [-7, 3.9]], 0.62, 0.07);
  for (let i = 0; i < 120; i++) { // scuffs and scratches
    const x = X0 + r() * (X1 - X0), z = Z0 + r() * (Z1 - Z0), a = r() * Math.PI, l = 0.05 + r() * 0.3;
    g.strokeStyle = r() < 0.4 ? 'rgba(205,210,212,0.10)' : 'rgba(10,11,13,0.16)'; g.lineWidth = Math.max(1, s * 0.006 * (1 + r())); g.beginPath(); g.moveTo(X(x), Z(z)); g.lineTo(X(x + Math.cos(a) * l), Z(z + Math.sin(a) * l)); g.stroke();
  }
  for (let i = 0; i < 26; i++) { // drips and drying edges round the pump's end
    const x = 0.7 + r(), z = 0.45 + r() * 0.75, q = (0.015 + r() * 0.05) * s;
    g.strokeStyle = 'rgba(210,216,218,0.10)'; g.lineWidth = Math.max(1, s * 0.004); g.fillStyle = 'rgba(8,10,12,0.12)'; g.beginPath(); g.ellipse(X(x), Z(z), q, q * (0.6 + r() * 0.4), r() * 3, 0, Math.PI * 2); g.fill(); g.stroke();
  }
  g.restore();
}

/** Epoxy floor: mottled base, saw-cut joints, the keep-clear line and walkway lines, contact darkening, pools of light, falloff. */
export function paintFloor(mk: Mk, w: number): Surface {
  const h = Math.round((w * (Z1 - Z0)) / (X1 - X0));
  const { c, g } = mk(w, h);
  const s = w / (X1 - X0);
  const X = (x: number) => (x - X0) * s, Z = (z: number) => (z - Z0) * s;
  g.fillStyle = '#5f6364'; g.fillRect(0, 0, w, h);
  const r = rng(11);
  for (let i = 0; i < 90; i++) { // slow mottling: worn and freshly coated patches
    const cx = r() * w, cy = r() * h, rad = (0.8 + r() * 2.6) * s, v = r() < 0.5 ? 255 : 0, a = 0.015 + r() * 0.025;
    const gr = g.createRadialGradient(cx, cy, 0, cx, cy, rad);
    gr.addColorStop(0, `rgba(${v},${v},${v},${a})`); gr.addColorStop(1, `rgba(${v},${v},${v},0)`);
    g.fillStyle = gr; g.fillRect(cx - rad, cy - rad, 2 * rad, 2 * rad);
  }
  for (let i = 0; i < w * h * 0.01; i++) { g.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.06)'; g.fillRect(r() * w, r() * h, 1.2, 1.2); }
  // saw-cut joints every 3 m
  g.fillStyle = 'rgba(3,4,6,0.6)';
  for (let x = X0 + 1; x < X1; x += 3) g.fillRect(X(x), 0, Math.max(1, s * 0.012), h);
  for (let z = Z0 + 0.6; z < Z1; z += 3) g.fillRect(0, Z(z), w, Math.max(1, s * 0.012));
  g.fillStyle = 'rgba(255,255,255,0.03)';
  for (let x = X0 + 1; x < X1; x += 3) g.fillRect(X(x) + Math.max(1, s * 0.012), 0, 1, h);
  // contact darkening: round the plinth and the pipe collars and post (soft, wider than the object)
  const soft = (x: number, z: number, rx: number, rz: number, a: number) => {
    const gr = g.createRadialGradient(X(x), Z(z), 0, X(x), Z(z), rx * s);
    gr.addColorStop(0, `rgba(0,0,0,${a})`); gr.addColorStop(0.55, `rgba(0,0,0,${a * 0.5})`); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.save(); g.translate(X(x), Z(z)); g.scale(1, rz / rx); g.translate(-X(x), -Z(z)); g.fillStyle = gr; g.fillRect(X(x) - rx * s, Z(z) - rx * s, 2 * rx * s, 2 * rx * s); g.restore();
  };
  soft(-0.05, 0, 1.6, 0.86, 0.42);
  // tight contact round the plinth: its own rectangle, blurred
  for (const [b, a2] of [[0.05, 0.75], [0.16, 0.5]]) {
    g.save(); g.shadowColor = `rgba(0,0,0,${a2})`; g.shadowBlur = b * 2 * s; g.shadowOffsetX = 9000; g.fillStyle = '#000';
    g.fillRect(X(-1.05) - 9000, Z(-0.39), 2.0 * s, 0.78 * s); g.restore();
  }
  for (const f of dressingFeet) soft(f.x, f.z, f.rx, f.rz, f.a);
  // the keep-clear line round the pump, in worn yellow, and two walkway lines in front of it
  g.strokeStyle = 'rgba(176,134,30,0.52)'; g.lineWidth = Math.max(2, 0.07 * s);
  g.strokeRect(X(-1.75), Z(-1.1), 3.5 * s, 2.2 * s);
  wear(g, s, X, Z);
  g.strokeStyle = 'rgba(190,198,208,0.2)'; g.lineWidth = Math.max(2, 0.08 * s);
  for (const z of [3.1, 4.1]) { g.beginPath(); g.moveTo(X(-6.5), Z(z)); g.lineTo(X(6.5), Z(z)); g.stroke(); }
  g.setLineDash([0.5 * s, 0.4 * s]); g.lineWidth = Math.max(1.5, 0.05 * s); g.strokeStyle = 'rgba(190,198,208,0.12)';
  g.beginPath(); g.moveTo(X(-6.5), Z(3.6)); g.lineTo(X(6.5), Z(3.6)); g.stroke(); g.setLineDash([]);
  // a floor drain far left: a dark frame with slats
  g.fillStyle = 'rgba(4,5,7,0.8)'; g.fillRect(X(-4.1), Z(2.0), 0.7 * s, 0.4 * s);
  g.fillStyle = 'rgba(150,160,172,0.12)';
  for (let i = 0; i < 9; i++) g.fillRect(X(-4.1) + (0.05 + i * 0.075) * s, Z(2.0) + 0.04 * s, 0.03 * s, 0.32 * s);
  // pools of light (additive): one broad soft key over the pump, a cold spill under the windows
  g.globalCompositeOperation = 'lighter';
  const pool = (x: number, z: number, rx: number, rz: number, a: number, col = '196,210,230') => {
    const gr = g.createRadialGradient(X(x), Z(z), 0, X(x), Z(z), rx * s);
    gr.addColorStop(0, `rgba(${col},${a})`); gr.addColorStop(0.5, `rgba(${col},${a * 0.38})`); gr.addColorStop(1, `rgba(${col},0)`);
    g.save(); g.translate(X(x), Z(z)); g.scale(1, rz / rx); g.translate(-X(x), -Z(z)); g.fillStyle = gr; g.fillRect(X(x) - rx * s, Z(z) - rx * s, 2 * rx * s, 2 * rx * s); g.restore();
  };
  pool(-0.1, 0.1, 3.4, 2.3, 0.17, '240,232,216');
  pool(-4.6, 0.5, 2.6, 1.6, 0.05);
  pool(4.4, 0.5, 2.6, 1.6, 0.05);
  const spill = g.createLinearGradient(0, Z(Z0), 0, Z(Z0 + 2.4));
  spill.addColorStop(0, 'rgba(120,146,176,0.16)'); spill.addColorStop(1, 'rgba(120,146,176,0)');
  g.fillStyle = spill; g.fillRect(X(-7.4), Z(Z0), 14.8 * s, 2.4 * s);
  g.globalCompositeOperation = 'source-over';
  // the room falls off into darkness with distance from the pump
  const cx = X(0), cz = Z(0), rr = 8.6 * s;
  const fall = g.createRadialGradient(cx, cz, 2.2 * s, cx, cz, rr);
  fall.addColorStop(0, 'rgba(5,6,8,0)'); fall.addColorStop(1, 'rgba(5,6,8,0.55)');
  g.save(); g.fillStyle = fall; g.fillRect(0, 0, w, h); g.restore();
  return c;
}

/** Tileable concrete (plinth): fine speckle and a few soft blotches that wrap round the edges. */
export function paintConcrete(mk: Mk, n: number, light: number): Surface {
  const { c, g } = mk(n, n);
  g.fillStyle = `rgb(${light},${light + 1},${light + 3})`; g.fillRect(0, 0, n, n);
  const r = rng(31);
  for (let i = 0; i < 26; i++) {
    const cx = r() * n, cy = r() * n, rad = (0.1 + r() * 0.2) * n, v = r() < 0.5 ? 255 : 0, a = 0.04 + r() * 0.05;
    for (const ox of [-n, 0, n]) for (const oy of [-n, 0, n]) {
      const gr = g.createRadialGradient(cx + ox, cy + oy, 0, cx + ox, cy + oy, rad);
      gr.addColorStop(0, `rgba(${v},${v},${v},${a})`); gr.addColorStop(1, `rgba(${v},${v},${v},0)`);
      g.fillStyle = gr; g.fillRect(cx + ox - rad, cy + oy - rad, 2 * rad, 2 * rad);
    }
  }
  for (let i = 0; i < n * n * 0.06; i++) { g.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.1)'; g.fillRect(r() * n, r() * n, 1.4, 1.4); }
  return c;
}

/** Roughness varies a little across the slab: worn and freshly coated patches. */
export function paintRough(mk: Mk): Surface {
  const { c: rc, g: rg } = mk(256, Math.round((256 * (Z1 - Z0)) / (X1 - X0)));
  rg.fillStyle = 'rgb(150,150,150)'; rg.fillRect(0, 0, rc.width, rc.height);
  const rr = rng(23);
  for (let i = 0; i < 140; i++) {
    const v = 120 + Math.round(rr() * 50), cx = rr() * rc.width, cy = rr() * rc.height, rad = 8 + rr() * 30;
    const gr = rg.createRadialGradient(cx, cy, 0, cx, cy, rad);
    gr.addColorStop(0, `rgba(${v},${v},${v},0.55)`); gr.addColorStop(1, `rgba(${v},${v},${v},0)`);
    rg.fillStyle = gr; rg.fillRect(cx - rad, cy - rad, 2 * rad, 2 * rad);
  }
  return rc;
}
