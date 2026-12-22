import { rng, type Mk, type Surface } from './surface';

/**
 * The hangar's big painted textures (wall, floor, contact shadow, roughness, wing skin, sky, apron). Pure drawing code on a {@link Mk} surface:
 * no DOM, no three, so the same functions run in the room worker and, as a fallback, on the main thread. Sizes, seeds and colours are
 * the picture: change them only on purpose.
 */

export const CEIL = 40;
export const X0 = -64, X1 = 64, Z0 = -26, Z1 = 54;
/** The back wall's door opening (centre x, width, height). */
export const DOOR = { x: -6, w: 46, h: 24 };
/** The engine's contact-shadow plane: size and centre (units, hangar-local). */
export const AX = 44, AZ = 44, aoX = 2, aoZ = 0;
/** The sky card and apron stop within the camera's far plane (200): the card hangs 80 units behind the door. */
export const SKY = { w: 400, h: 120, y0: -10, z: -80 };
export const APRON = { w: 400, d: 80 };
/** The luminaires' grid (x and z): the floor paints a pool of light under each, and the room hangs a lamp there. */
export const LAMPS_X = [21, 32, 43, 54], LAMPS_Z = [-19, -8, 27, 45]; // beside the door opening and clear of the wing
/** Height the lamps hang at, over the floor. */
export const LAMP_Y = 11.6;
/** The wing's span stations (R units), which the skin's seams follow. */
export const WZ0 = -8.6, WZ1 = 13;

/** The wall: cladding, pilasters, a dado band, and (back wall) the door opening onto dim daylight with a faint aircraft nose in it. */
export function paintWall(mk: Mk, w: number, h: number, withDoor: boolean): Surface {
  const { c, g } = mk(w, h);
  const s = w / (X1 - X0); // px per unit
  const X = (x: number) => (x - X0) * s, Y = (y: number) => h - (y / CEIL) * h;
  const base = g.createLinearGradient(0, Y(0), 0, Y(CEIL));
  base.addColorStop(0, '#5c6167'); base.addColorStop(9 / CEIL, '#6b7076'); base.addColorStop(20 / CEIL, '#4a4f56'); base.addColorStop(1, '#2b3036');
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  // profiled cladding: fine vertical ribs
  for (let x = X0; x < X1; x += 0.9) {
    g.fillStyle = 'rgba(255,255,255,0.075)'; g.fillRect(X(x), 0, Math.max(1, s * 0.12), h);
    g.fillStyle = 'rgba(0,0,0,0.16)'; g.fillRect(X(x) + s * 0.4, 0, Math.max(1, s * 0.16), h);
  }
  // pilasters
  for (let x = -58; x <= 58; x += 21) {
    const px = X(x), pw = s * 1.5;
    g.fillStyle = 'rgba(0,0,0,0.38)'; g.fillRect(px - pw / 2, 0, pw, h);
    g.fillStyle = 'rgba(255,255,255,0.05)'; g.fillRect(px - pw / 2, 0, Math.max(1, s * 0.1), h);
  }
  // dado band and a painted safety rail
  g.fillStyle = 'rgba(38,43,51,0.92)'; g.fillRect(0, Y(3.2), w, Y(0) - Y(3.2));
  g.fillStyle = 'rgba(190,198,208,0.12)'; g.fillRect(0, Y(3.2), w, Math.max(1, s * 0.12));
  {
    // yellow-black hazard band along the foot of the wall, dim like everything on the walls
    const y0 = Y(1.15), y1 = Y(0), st = (y1 - y0) * 1.1;
    g.save(); g.beginPath(); g.rect(0, y0, w, y1 - y0); g.clip();
    g.fillStyle = 'rgba(120,92,24,0.22)'; g.fillRect(0, y0, w, y1 - y0);
    g.fillStyle = 'rgba(10,11,13,0.3)';
    for (let x = -st; x < w + st; x += st * 1.6) { g.beginPath(); g.moveTo(x, y1); g.lineTo(x + st * 0.8, y1); g.lineTo(x + st * 0.8 + (y1 - y0), y0); g.lineTo(x + (y1 - y0), y0); g.closePath(); g.fill(); }
    g.restore();
    g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(0, y0 - Math.max(1, s * 0.1), w, Math.max(1, s * 0.1));
  }
  // a grazing fill on the upper wall so the corrugation reads faintly before the darkness takes it
  const graze = g.createLinearGradient(0, Y(3.2), 0, Y(26));
  graze.addColorStop(0, 'rgba(120,136,158,0.13)'); graze.addColorStop(1, 'rgba(120,136,158,0)');
  g.fillStyle = graze; g.fillRect(0, Y(26), w, Y(3.2) - Y(26));
  if (withDoor) {
    const dx0 = DOOR.x - DOOR.w / 2, dx1 = DOOR.x + DOOR.w / 2;
    const L = X(dx0), R = X(dx1), T = Y(DOOR.h), B = Y(0);
    // the opening is cut out of the wall (alpha 0): the dusk sky card, the apron and the parked aircraft are real geometry behind it
    g.clearRect(L, T, R - L, B - T);
    // door frame and the stacked door leaves at both sides
    g.fillStyle = '#0e1013';
    g.fillRect(L - s * 1.6, T - s * 2, s * 1.6, B - T + s * 2); g.fillRect(R, T - s * 2, s * 1.6, B - T + s * 2); g.fillRect(L - s * 1.6, T - s * 2.2, R - L + s * 3.2, s * 2.2);
    g.fillStyle = 'rgba(190,204,222,0.22)'; g.fillRect(L - s * 1.6, T - s * 2.2, R - L + s * 3.2, Math.max(1, s * 0.14));
    g.fillRect(L - s * 1.6, T - s * 2, Math.max(1, s * 0.12), B - T + s * 2); g.fillRect(R + s * 1.5, T - s * 2, Math.max(1, s * 0.12), B - T + s * 2);
    // the door's overhead track: a beam over the opening with hanger brackets, and a pair of guide rails down each jamb
    {
      const bt = T - s * 5.2, bh = s * 1.7, bl = L - s * 14, br = R + s * 14;
      g.fillStyle = '#1c2128'; g.fillRect(bl, bt, br - bl, bh);
      g.fillStyle = 'rgba(190,204,222,0.16)'; g.fillRect(bl, bt, br - bl, Math.max(1, s * 0.1));
      g.fillStyle = 'rgba(0,0,0,0.4)'; g.fillRect(bl, bt + bh * 0.62, br - bl, Math.max(1, s * 0.12));
      g.fillStyle = '#14181d';
      for (let x = bl + s * 2; x < br; x += s * 4.5) g.fillRect(x, bt + bh, s * 0.35, s * 1.9);
    }
  }
  // darkness above and a touch of grain, so the cladding never reads as a flat ramp
  const r = rng(7);
  for (let i = 0; i < w * h * 0.004; i++) { g.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.05)'; g.fillRect(r() * w, r() * h, 1.5, 1.5); }
  const top = g.createLinearGradient(0, Y(CEIL), 0, Y(26));
  top.addColorStop(0, 'rgba(4,5,6,0.35)'); top.addColorStop(1, 'rgba(4,5,6,0)');
  g.fillStyle = top; g.fillRect(0, 0, w, Y(26));
  const hi = g.createLinearGradient(0, Y(30), 0, Y(14)); hi.addColorStop(0, 'rgba(3,4,5,0.12)'); hi.addColorStop(1, 'rgba(3,4,5,0)');
  g.fillStyle = hi; g.fillRect(0, Y(30), w, Y(14) - Y(30));
  return c;
}

/** The epoxy floor: base, slab joints, grain, bay lines, hatch strips, light pools, falloff into darkness. */
export function paintFloor(mk: Mk, w: number, h: number, pools: [number, number, number][]): Surface {
  const { c, g } = mk(w, h);
  const sx = w / (X1 - X0), sz = h / (Z1 - Z0);
  const X = (x: number) => (x - X0) * sx, Z = (z: number) => (z - Z0) * sz;
  const base = g.createLinearGradient(0, 0, 0, h);
  base.addColorStop(0, '#505254'); base.addColorStop(1, '#46484b');
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  const r = rng(11);
  for (let i = 0; i < w * h * 0.012; i++) { g.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.07)'; g.fillRect(r() * w, r() * h, 1.2, 1.2); }
  // saw-cut slab joints every 12 units
  g.fillStyle = 'rgba(4,5,7,0.55)';
  for (let x = X0 + 4; x < X1; x += 12) g.fillRect(X(x), 0, Math.max(1, sx * 0.07), h);
  for (let z = Z0 + 2; z < Z1; z += 12) g.fillRect(0, Z(z), w, Math.max(1, sz * 0.07));
  g.fillStyle = 'rgba(255,255,255,0.035)';
  for (let x = X0 + 4; x < X1; x += 12) g.fillRect(X(x) + Math.max(1, sx * 0.07), 0, 1, h);
  // painted lines
  const line = (x0: number, z0: number, x1: number, z1: number, wd: number, col: string) => {
    g.strokeStyle = col; g.lineWidth = Math.max(1.5, wd * sx); g.beginPath(); g.moveTo(X(x0), Z(z0)); g.lineTo(X(x1), Z(z1)); g.stroke();
  };
  const bx0 = -9.5, bx1 = 9.5, bz0 = -10.5, bz1 = 10.5, arm = 3.6; // the engine bay under the wing: as wide as the wing section above it reaches at the engine
  const Y = 'rgba(200,146,22,0.66)';
  for (const [cx, cz, dx, dz] of [[bx0, bz0, 1, 1], [bx1, bz0, -1, 1], [bx0, bz1, 1, -1], [bx1, bz1, -1, -1]] as const) {
    line(cx, cz, cx + dx * arm, cz, 0.28, Y); line(cx, cz, cx, cz + dz * arm, 0.28, Y);
  }
  // the walkway lines and the door sill
  const W = 'rgba(190,198,208,0.28)', YL = 'rgba(196,142,22,0.38)';
  // the engine bay: a full rectangle under the corner brackets, a pedestrian aisle in yellow on each side, a keep-clear line along the back wall
  g.strokeStyle = 'rgba(200,146,22,0.22)'; g.lineWidth = Math.max(1.5, 0.16 * sx); g.strokeRect(X(bx0), Z(bz0), (bx1 - bx0) * sx, (bz1 - bz0) * sz);
  line(-34, 12.5, 34, 12.5, 0.2, YL); line(-34, -12.5, 34, -12.5, 0.2, YL); line(-34, -12.5, -34, 12.5, 0.2, YL); line(34, -12.5, 34, 12.5, 0.2, YL);
  line(-60, Z0 + 5.5, 60, Z0 + 5.5, 0.22, 'rgba(196,142,22,0.3)');
  line(-30, 10.5, 30, 10.5, 0.16, W); line(-30, -10.5, 30, -10.5, 0.16, W);
  for (let x = -30; x < 30; x += 3) line(x, 0.0, x + 1.4, 0.0, 0.1, 'rgba(200,206,214,0.08)');
  // the sliding door's floor rails and their ties
  for (const zr of [Z0 + 0.55, Z0 + 1.55]) line(DOOR.x - DOOR.w / 2 - 6, zr, DOOR.x + DOOR.w / 2 + 6, zr, 0.14, 'rgba(176,188,204,0.34)');
  for (let x = DOOR.x - DOOR.w / 2 - 5; x < DOOR.x + DOOR.w / 2 + 6; x += 2.6) line(x, Z0 + 0.55, x, Z0 + 1.55, 0.08, 'rgba(10,12,14,0.5)');
  // hazard hatching: along the door sill and in the bay's far edge
  const hatch = (x0: number, z0: number, x1: number, z1: number) => {
    g.save(); g.beginPath(); g.rect(X(x0), Z(z0), (x1 - x0) * sx, (z1 - z0) * sz); g.clip();
    g.fillStyle = 'rgba(190,140,22,0.6)'; g.fillRect(X(x0), Z(z0), (x1 - x0) * sx, (z1 - z0) * sz);
    g.strokeStyle = 'rgba(18,20,23,0.92)'; g.lineWidth = 0.55 * sx;
    for (let k = x0 - (z1 - z0); k < x1; k += 1.3) { g.beginPath(); g.moveTo(X(k), Z(z1)); g.lineTo(X(k + (z1 - z0)), Z(z0)); g.stroke(); }
    g.restore();
  };
  hatch(DOOR.x - DOOR.w / 2, Z0 + 0.3, DOOR.x + DOOR.w / 2, Z0 + 1.2);
  hatch(bx0 + arm + 0.8, bz0 - 0.45, bx1 - arm - 0.8, bz0 + 0.1);
  // wear: the wheel tracks of the tugs in and out of the door, turning scuffs, a few old drips, slabs of slightly different age
  const rw = rng(29);
  for (let x = X0 + 4; x < X1; x += 12) for (let z = Z0 + 2; z < Z1; z += 12) { g.fillStyle = rw() < 0.5 ? `rgba(255,255,255,${(rw() * 0.03).toFixed(3)})` : `rgba(0,0,0,${(rw() * 0.09).toFixed(3)})`; g.fillRect(X(x), Z(z), 12 * sx, 12 * sz); }
  const track = (p: [number, number][], gauge: number, a: number) => {
    for (const s of [-1, 1]) for (let k = 0; k < 4; k++) {
      g.strokeStyle = `rgba(10,11,13,${(a * (0.5 + rw() * 0.6)).toFixed(3)})`; g.lineWidth = (0.16 + rw() * 0.2) * sx; g.beginPath();
      const o = s * gauge + (rw() - 0.5) * 0.35;
      p.forEach(([x, z], i) => { const q = p[Math.min(i + 1, p.length - 1)], b = p[Math.max(i - 1, 0)], l = Math.hypot(q[0] - b[0], q[1] - b[1]) || 1, nx = -(q[1] - b[1]) / l, nz = (q[0] - b[0]) / l; if (i) g.lineTo(X(x + nx * o), Z(z + nz * o)); else g.moveTo(X(x + nx * o), Z(z + nz * o)); });
      g.stroke();
    }
  };
  const arc = (cx: number, cz: number, rad: number, a0: number, a1: number): [number, number][] => Array.from({ length: 28 }, (_, i) => { const t = a0 + ((a1 - a0) * i) / 27; return [cx + Math.cos(t) * rad, cz + Math.sin(t) * rad]; });
  g.lineCap = 'butt';
  track([[-19, Z0], [-19, -8], ...arc(-6, -8, 13, Math.PI, Math.PI * 0.55)], 1.5, 0.15);
  track([...arc(8, Z0, 22, Math.PI * 0.02, Math.PI * 0.5), [-20, Z0 + 22]], 1.5, 0.11);
  track(arc(22, 16, 13, Math.PI * 0.9, Math.PI * 1.7), 1.3, 0.14); track(arc(-24, 20, 15, -0.5, 1.1), 1.5, 0.12);
  for (let i = 0; i < 46; i++) { const x = -26 + rw() * 60, z = -20 + rw() * 44, q = 0.12 + rw() * rw() * 0.6; g.fillStyle = `rgba(12,12,13,${(0.05 + rw() * 0.11).toFixed(3)})`; g.beginPath(); g.ellipse(X(x), Z(z), q * sx, q * sz * (0.6 + rw() * 0.5), rw() * 3, 0, Math.PI * 2); g.fill(); }
  // pools of light under the luminaires (and the cold daylight spill from the door)
  g.globalCompositeOperation = 'lighter';
  for (const [x, z, k] of pools) {
    const rr = 15 * sx;
    const gr = g.createRadialGradient(X(x), Z(z), 0, X(x), Z(z), rr);
    gr.addColorStop(0, `rgba(190,204,224,${0.11 * k})`); gr.addColorStop(0.55, `rgba(160,176,200,${0.04 * k})`); gr.addColorStop(1, 'rgba(140,156,180,0)');
    g.save(); g.translate(X(x), Z(z)); g.scale(1, sz / sx * 0.95); g.translate(-X(x), -Z(z));
    g.fillStyle = gr; g.fillRect(X(x) - rr, Z(z) - rr, 2 * rr, 2 * rr); g.restore();
  }
  {
    // one broad soft overhead key over the bay: the engine and the room share it
    const rx = 19 * sx, cx0 = X(0), cz0 = Z(0);
    const gr = g.createRadialGradient(cx0, cz0, 0, cx0, cz0, rx);
    gr.addColorStop(0, 'rgba(236,232,222,0.30)'); gr.addColorStop(0.45, 'rgba(222,220,214,0.14)'); gr.addColorStop(1, 'rgba(160,176,200,0)');
    g.save(); g.translate(cx0, cz0); g.scale(1, (0.72 * sz) / sx); g.translate(-cx0, -cz0);
    g.fillStyle = gr; g.fillRect(cx0 - rx, cz0 - rx, 2 * rx, 2 * rx); g.restore();
  }
  const spill = g.createLinearGradient(0, Z(Z0), 0, Z(Z0 + 22));
  spill.addColorStop(0, 'rgba(140,160,184,0.16)'); spill.addColorStop(1, 'rgba(140,160,184,0)');
  g.fillStyle = spill; g.fillRect(X(DOOR.x - DOOR.w / 2), Z(Z0), DOOR.w * sx, 22 * sz);
  g.globalCompositeOperation = 'source-over';
  const seam = g.createLinearGradient(0, Z(Z0), 0, Z(Z0 + 14)); seam.addColorStop(0, 'rgba(3,4,6,0.5)'); seam.addColorStop(1, 'rgba(3,4,6,0)'); g.fillStyle = seam; g.fillRect(0, Z(Z0), w, 14 * sz);
  // falloff: darker with distance from the engine bay (the room falls off into darkness)
  const cx = X(0), cz = Z(0), rr = 52 * sx;
  const fall = g.createRadialGradient(cx, cz, 14 * sx, cx, cz, rr);
  fall.addColorStop(0, 'rgba(6,7,9,0)'); fall.addColorStop(1, 'rgba(6,7,9,0.42)');
  g.save(); g.translate(cx, cz); g.scale(1, sz / sx); g.translate(-cx, -cz); g.fillStyle = fall; g.fillRect(cx - rr * 1.6, cz - rr * 1.6 * (sx / sz), rr * 3.2, rr * 3.2 * (sx / sz)); g.restore();
  return c;
}


/** The soft contact shadows under the engine and the wing. R = the engine's outer radius, xa..xb = the mounts' span (units, hangar-local). */
export function paintAo(mk: Mk, R: number, xa: number, xb: number, of: 'wing' | 'engine'): Surface {
  const { c: aoC, g: ag } = mk(512, Math.round((512 * AZ) / AX));
  const kx = aoC.width / AX, kz = aoC.height / AZ;
  const px = (x: number) => (x - aoX + AX / 2) * kx, pz = (z: number) => (z - aoZ + AZ / 2) * kz;
  if (of === 'wing') {
    // the wing's shadow: its plan outline, blurred by an off-canvas shadow (works in every browser, unlike a canvas filter)
    const le = (zr: number) => 0.42 - 0.5 * zr, ch = (zr: number) => 4.2 + 0.28 * zr;
    const zs = [-7.8, -3, 0, 3, 6, 10];
    const outline: [number, number][] = [...zs.map((zr): [number, number] => [le(zr) * R, zr * R]), ...[...zs].reverse().map((zr): [number, number] => [(le(zr) + ch(zr)) * R, zr * R])];
    const off = 4000;
    ag.save();
    ag.shadowColor = 'rgba(0,0,0,0.34)'; ag.shadowBlur = 5 * kx; ag.shadowOffsetX = off; ag.fillStyle = '#000';
    ag.beginPath(); outline.forEach(([x, z], i) => { const X = px(x) - off, Z = pz(z); if (i) ag.lineTo(X, Z); else ag.moveTo(X, Z); }); ag.closePath(); ag.fill();
    ag.restore();
  } else {
    // the engine's: dense under the nacelle, soft at the edges
    const gr = ag.createRadialGradient(px(0), pz(0), 0, px(0), pz(0), R * 1.75 * kz);
    for (let k = 0; k <= 12; k++) gr.addColorStop(k / 12, `rgba(0,0,0,${(0.74 * Math.exp(-((k / 12) ** 2) * 3.6) * (1 - (k / 12) ** 4)).toFixed(3)})`);
    ag.save(); ag.translate(px(0), pz(0)); ag.scale((xb - xa + 8) / (2.9 * R), 1); ag.translate(-px(0), -pz(0)); ag.fillStyle = gr; ag.fillRect(px(0) - R * 1.75 * kz * 4, pz(0) - R * 1.75 * kz, R * 14 * kz, R * 3.5 * kz); ag.restore();
  }
  // the plane's own rim fades out, so no edge of it ever shows on the floor
  ag.globalCompositeOperation = 'destination-in';
  for (const [x1, y1] of [[aoC.width, 0], [0, aoC.height]]) {
    const e = ag.createLinearGradient(0, 0, x1, y1);
    e.addColorStop(0, 'rgba(0,0,0,0)'); e.addColorStop(0.2, '#000'); e.addColorStop(0.8, '#000'); e.addColorStop(1, 'rgba(0,0,0,0)');
    ag.fillStyle = e; ag.fillRect(0, 0, aoC.width, aoC.height);
  }
  return aoC;
}

/** Roughness varies a little across the slab (0.28-0.42): worn and freshly coated patches. */
export function paintRough(mk: Mk): Surface {
  const { c: rc, g: rg } = mk(256, Math.round((256 * (Z1 - Z0)) / (X1 - X0)));
  rg.fillStyle = 'rgb(89,89,89)'; rg.fillRect(0, 0, rc.width, rc.height);
  const rr = rng(23);
  for (let i = 0; i < 160; i++) {
    const v = 71 + Math.round(rr() * 36), cx = rr() * rc.width, cy = rr() * rc.height, rad = 8 + rr() * 30;
    const gr = rg.createRadialGradient(cx, cy, 0, cx, cy, rad);
    gr.addColorStop(0, `rgba(${v},${v},${v},0.55)`); gr.addColorStop(1, `rgba(${v},${v},${v},0)`);
    rg.fillStyle = gr; rg.fillRect(cx - rad, cy - rad, 2 * rad, 2 * rad);
  }
  return rc;
}

export function paintSky(mk: Mk, coarse: boolean): Surface {
  const w = coarse ? 1024 : 2048, h = w / 4;
  const { c, g } = mk(w, h);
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
  g.fillStyle = 'rgba(5,9,18,0.36)'; g.fillRect(0, 0, w, h); // muted twilight: dimmed well below the room's own brightness
  return c;
}


export function paintApron(mk: Mk, coarse: boolean): Surface {
  const w = coarse ? 512 : 1024, h = w / 2;
  const { c, g } = mk(w, h);
  // v: top = far (z = -126), bottom = near the door
  const gr = g.createLinearGradient(0, 0, 0, h);
  gr.addColorStop(0, '#7e6564'); gr.addColorStop(0.1, '#3a3f4e'); gr.addColorStop(0.35, '#1b212c'); gr.addColorStop(1, '#262d38');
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
  g.fillStyle = 'rgba(5,9,18,0.3)'; g.fillRect(0, 0, w, h);
  return c;
}


/** Skin texture (panel lines, rivet rows, slat and flap breaks, light streaking). u runs along the chord, v along the span. */
export function paintSkin(mk: Mk, size: number): Surface {
  const W = size, H = size;
  const { c, g } = mk(W, H);
  g.fillStyle = '#7d848c'; g.fillRect(0, 0, W, H);
  const r = rng(11);
  // faint streaks along the chord (airflow and weather), a little lighter towards the leading edge
  for (let i = 0; i < 260; i++) {
    const y = r() * H, x = r() * W * 0.7, w = W * (0.12 + r() * 0.3);
    g.fillStyle = `rgba(${r() < 0.5 ? '20,24,30' : '170,178,188'},${0.03 + r() * 0.05})`; g.fillRect(x, y, w, 1 + r() * 2);
  }
  const gl = g.createLinearGradient(0, 0, W, 0);
  gl.addColorStop(0, 'rgba(255,255,255,0.07)'); gl.addColorStop(0.55, 'rgba(0,0,0,0)'); gl.addColorStop(1, 'rgba(0,0,0,0.1)');
  g.fillStyle = gl; g.fillRect(0, 0, W, H);
  const U = (u: number) => u * W, V = (z: number) => ((z - WZ0) / (WZ1 - WZ0)) * H;
  const line = (x0: number, y0: number, x1: number, y1: number, w: number, dark: number, rivets: boolean) => {
    g.strokeStyle = `rgba(6,8,11,${Math.min(1, dark * 1.5)})`; g.lineWidth = w + 0.6; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
    g.strokeStyle = `rgba(200,208,218,${dark * 0.25})`; g.lineWidth = Math.max(1, w * 0.5); g.beginPath(); g.moveTo(x0 + 1, y0 + 1); g.lineTo(x1 + 1, y1 + 1); g.stroke();
    if (rivets) {
      const len = Math.hypot(x1 - x0, y1 - y0), n = Math.round(len / 7);
      for (let i = 0; i <= n; i++) { const t = i / n; g.fillStyle = 'rgba(12,15,20,0.55)'; g.fillRect(x0 + (x1 - x0) * t - 1, y0 + (y1 - y0) * t + 4, 2, 2); }
    }
  };
  // chordwise breaks: slat / front spar / box / flap hinge / flap trailing edge
  const u = (v: number, w: number, dark: number, rivets = false) => line(U(v), 0, U(v), H, w, dark, rivets);
  u(0.095, 2, 0.28, false); u(0.17, 1.4, 0.5); u(0.36, 1.2, 0.4); u(0.58, 1.2, 0.4); u(0.69, 3, 0.8, true); u(0.93, 1.6, 0.55);
  // spanwise seams: slat segments forward of the break, skin panels over the box, flap segments aft
  const sl = [-7.2, -4.6, -2.0, 0.9, 3.6, 6.4, 9.2];
  for (const z of sl) line(U(0), V(z), U(0.095), V(z), 1.6, 0.26, false);
  for (let z = -7.6; z < 12.6; z += 1.15) line(U(0.095), V(z), U(0.69), V(z), 1.1, 0.34, false);
  for (const z of [-5.6, -2.6, 3.4, 6.2, 9.0]) { line(U(0.69), V(z - 0.5), U(0.93), V(z - 0.5), 2.2, 0.7, false); line(U(0.69), V(z + 0.5), U(0.93), V(z + 0.5), 2.2, 0.7, false); }
  // access panels: small rectangles on the box
  for (let i = 0; i < 70; i++) {
    const x = U(0.2 + r() * 0.36), y = V(WZ0 + r() * (WZ1 - WZ0)), w = 14 + r() * 26, h = 9 + r() * 12;
    g.strokeStyle = 'rgba(14,17,22,0.38)'; g.lineWidth = 1; g.strokeRect(x, y, w, h);
  }
  return c;
}


/** The pylon's skin: plainer and darker, a few faint seams only. */
export function paintPylon(mk: Mk): Surface {
  const { c: pc, g: pg } = mk(256, 256);
  pg.fillStyle = '#80868d'; pg.fillRect(0, 0, 256, 256);
  pg.strokeStyle = 'rgba(8,10,13,0.22)'; pg.lineWidth = 2;
  for (const x of [0.34, 0.58, 0.78]) { pg.beginPath(); pg.moveTo(x * 256, 0); pg.lineTo(x * 256, 256); pg.stroke(); }
  pg.beginPath(); pg.moveTo(0, 0.55 * 256); pg.lineTo(256, 0.55 * 256); pg.stroke();
  return pc;
}
