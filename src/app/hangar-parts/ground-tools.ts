import { BufferGeometry } from 'three';
import { Part, rgb, type RGB } from './ground-kit';

/** Workshop gear (metres, front faces +x, floor at y = 0): roller cabinets, hand-carried tool boxes, a workbench and a pegboard tool wall. */
const BOARD = rgb(0x14171b), STEELL = rgb(0x8d939b), STEELM = rgb(0x6c727a), GRAPH = rgb(0x2a2e34), DARK = rgb(0x181b1f), RED = rgb(0x74302c), WOOD = rgb(0x5b4632), YEL = rgb(0x8c7a30), ORG = rgb(0x8a4f2a), BLUE = rgb(0x44596d);

/** Wheeled roller cabinet: a drawer stack under a lidded top chest, on four castors. `skin` is the drawer-front colour. */
export function rollerCabinet(skin: RGB = RED, drawers = 5): BufferGeometry {
  const p = new Part(), D = 0.55, W = 0.95, y0 = 0.14;
  p.box(0, y0 + 0.42, 0, D, 0.84, W, DARK);
  const h = 0.8 / drawers;
  for (let i = 0; i < drawers; i++) {
    const y = y0 + 0.03 + h * (i + 0.5);
    p.box(D / 2 + 0.01, y, 0, 0.03, h - 0.025, W - 0.07, skin);
    p.box(D / 2 + 0.04, y + h * 0.28, 0, 0.03, 0.025, W * 0.6, STEELL);
  }
  p.box(0, y0 + 0.86, 0, D + 0.04, 0.05, W + 0.04, STEELM);
  p.box(-0.04, y0 + 1.05, 0, D - 0.1, 0.34, W - 0.06, skin);
  p.box(D / 2 - 0.04, y0 + 1.05, 0, 0.03, 0.04, W * 0.5, STEELL);
  p.box(-0.04, y0 + 1.24, 0, D - 0.06, 0.05, W - 0.02, STEELM);
  p.bar([-D / 2 - 0.02, y0 + 0.9, -W / 2 + 0.05], [-D / 2 - 0.12, y0 + 1.0, -W / 2 + 0.05], 0.04, STEELM);
  for (const x of [-0.2, 0.2]) for (const s of [-1, 1]) p.wheel(x, 0.07, s * (W / 2 - 0.06), 0.07, 0.04, STEELM, 8);
  return p.done();
}

/** A hand-carried tool box, closed (lid, latch, handle) or open with two cantilever trays and a few tools in them. */
export function toolBox(open: boolean, skin: RGB = RED): BufferGeometry {
  const p = new Part(), W = 0.5, D = 0.22;
  p.box(0, 0.11, 0, D, 0.22, W, skin);
  p.box(0, 0.01, 0, D + 0.02, 0.02, W + 0.02, GRAPH);
  if (!open) {
    p.box(0, 0.25, 0, D + 0.02, 0.07, W + 0.02, skin);
    p.box(D / 2 + 0.02, 0.25, 0, 0.02, 0.05, 0.08, STEELL);
    p.ring(0, 0.28, 0, 0.12, 0.012, STEELM, { ry: Math.PI / 2 }, Math.PI, 8);
    return p.done();
  }
  p.box(0, 0.24, 0, D - 0.02, 0.03, W - 0.04, DARK);
  p.box(-D / 2 - 0.1, 0.5, 0, 0.02, 0.34, W + 0.02, skin, { rz: -0.18 });
  for (const [dy, dx] of [[0.2, 0.06], [0.3, -0.02]] as const) {
    p.box(dx, 0.22 + dy, 0, D * 0.9, 0.02, W - 0.06, STEELM);
    p.box(dx + D * 0.45, 0.22 + dy + 0.03, 0, 0.015, 0.05, W - 0.06, STEELM);
    p.bar([dx, 0.22 + dy, -W / 2 + 0.06], [dx, 0.13, -W / 2 + 0.06], 0.012, STEELL);
    p.bar([dx, 0.22 + dy, W / 2 - 0.06], [dx, 0.13, W / 2 - 0.06], 0.012, STEELL);
  }
  for (let i = 0; i < 4; i++) p.box(0.06, 0.255 + 0.0, -0.17 + i * 0.1, 0.03, 0.012, 0.09, i % 2 ? STEELL : YEL, { ry: 0.1 * i });
  p.box(-0.05, 0.255 + 0.05, 0.12, 0.04, 0.04, 0.12, STEELL);
  return p.done();
}

/** Workbench with a vise, a shelf and a drawer block; the pegboard hangs above it (see toolWall). */
export function workbench(): BufferGeometry {
  const p = new Part(), W = 2.8, D = 0.75;
  p.box(0, 0.92, 0, D, 0.06, W, rgb(0x4a3f33));
  p.box(0.0, 0.88, 0, D - 0.04, 0.05, W - 0.04, STEELM);
  for (const x of [-D / 2 + 0.05, D / 2 - 0.05]) for (const s of [-1, 1]) p.box(x, 0.45, s * (W / 2 - 0.06), 0.07, 0.9, 0.07, STEELM);
  p.box(0, 0.22, 0, D - 0.06, 0.04, W - 0.1, GRAPH);
  p.box(0.0, 0.55, W / 2 - 0.45, D - 0.1, 0.6, 0.78, DARK);
  for (let i = 0; i < 3; i++) p.box(D / 2 - 0.04, 0.35 + i * 0.2, W / 2 - 0.45, 0.03, 0.17, 0.72, BLUE);
  p.box(0.22, 1.05, -W / 2 + 0.35, 0.2, 0.16, 0.18, STEELM); p.box(0.3, 1.0, -W / 2 + 0.35, 0.1, 0.06, 0.26, DARK);
  p.cyl(0.32, 1.1, -W / 2 + 0.35, 0.02, 0.18, 'z', STEELL, 6);
  return p.done();
}

// ---- the pegboard tool wall -------------------------------------------------------------------------------------------

/** Pegboard 3.6 x 1.5 m facing +x; tools are flat silhouettes just proud of it. u runs along z (the board's width), v up. */
export function toolWall(): BufferGeometry {
  const p = new Part(), BW = 3.6, BH = 1.55, V0 = 0, X = 0.04, T = 0.022;
  p.box(0, V0 + BH / 2, 0, 0.04, BH, BW, BOARD);
  p.box(0.01, V0 + BH + 0.02, 0, 0.07, 0.04, BW + 0.06, GRAPH); p.box(0.01, V0 - 0.02, 0, 0.07, 0.04, BW + 0.06, GRAPH);
  for (const s of [-1, 1]) p.box(0.01, V0 + BH / 2, s * (BW / 2 + 0.02), 0.07, BH, 0.04, GRAPH);
  // a shelf along the foot with two cans and a drawer organiser
  p.box(0.14, V0 + 0.04, 0, 0.3, 0.04, BW - 0.1, GRAPH);
  for (const [u, c] of [[-1.5, STEELM], [-1.38, ORG], [1.2, STEELM]] as const) p.cyl(0.16, V0 + 0.14, u, 0.06, 0.16, 'y', c, 8);
  for (let i = 0; i < 6; i++) p.box(0.16, V0 + 0.12, 0.35 + i * 0.1, 0.16, 0.12, 0.08, i % 2 ? BLUE : STEELM);
  const at = (u: number, v: number) => [X, V0 + v, u] as [number, number, number];
  // open-end spanners in a size row (handles grow with size), heads are a ring plus a notch block
  for (let i = 0; i < 8; i++) {
    const u = -1.62 + i * 0.1, len = 0.22 + i * 0.028, v = 1.28 - len / 2;
    p.box(X, v, u, T, len, 0.024 + i * 0.0015, STEELL);
    p.ring(X, 1.28 + 0.015, u, 0.026 + i * 0.002, 0.012, STEELL, { ry: Math.PI / 2 }, Math.PI * 1.7, 7);
    p.box(X, 1.28 - len + 0.0, u, T, 0.05, 0.048, STEELL);
  }
  // ring spanners under them, shorter, offset
  for (let i = 0; i < 6; i++) {
    const u = -0.78 + i * 0.1, len = 0.2 + i * 0.03;
    p.box(X, 1.28 - len / 2, u, T, len, 0.024, STEELM);
    p.ring(X, 1.28 + 0.01, u, 0.028 + i * 0.002, 0.014, STEELM, { ry: Math.PI / 2 }, Math.PI * 2, 7);
  }
  // ratchets and a torque wrench: long handle, round head
  for (const [u, len, c] of [[-0.12, 0.32, STEELL], [-0.02, 0.38, STEELL], [0.1, 0.62, YEL]] as [number, number, RGB][]) {
    p.box(X, 1.35 - len / 2, u, T, len, 0.03, c);
    p.cyl(X, 1.35 + 0.025, u, 0.04, T * 1.2, 'x', c, 8);
    p.box(X, 1.35 - len + 0.03, u, T, 0.07, 0.035, GRAPH);
  }
  // a socket row on a rail (dark sockets, lighter rim)
  p.box(X, 0.92, -1.42, 0.03, 0.025, 0.52, GRAPH);
  for (let i = 0; i < 9; i++) { p.cyl(X + 0.012, 0.965 + (i % 2) * 0.0, -1.64 + i * 0.054, 0.02 + (i % 3) * 0.004, 0.06 + (i % 3) * 0.008, 'y', i % 3 ? STEELM : STEELL, 6); }
  // hammers
  for (const [u, hv] of [[0.42, 1.1], [0.56, 1.14], [0.7, 1.06]] as const) {
    p.box(X, hv - 0.18, u, T, 0.36, 0.028, WOOD);
    p.box(X, hv + 0.03, u, 0.03, 0.05, 0.1, STEELL);
    p.box(X, hv + 0.03, u - 0.07, 0.03, 0.04, 0.05, STEELL);
  }
  // screwdrivers: coloured handle, steel shaft
  for (let i = 0; i < 7; i++) {
    const u = 0.95 + i * 0.075, hl = 0.1 + (i % 3) * 0.02, sl = 0.12 + (i % 4) * 0.04;
    p.box(X, 1.32 - hl / 2, u, 0.03, hl, 0.032, i % 2 ? YEL : ORG);
    p.box(X, 1.32 + sl / 2, u, 0.015, sl, 0.01, STEELL);
  }
  // pliers: two crossed handles, a jaw
  for (const [u, v] of [[-1.5, 0.78], [-1.28, 0.78]] as const) {
    p.box(X, v - 0.1, u - 0.015, T, 0.22, 0.02, RED, { rx: 0.12 }); p.box(X, v - 0.1, u + 0.015, T, 0.22, 0.02, RED, { rx: -0.12 });
    p.box(X, v + 0.05, u, T, 0.11, 0.045, STEELL);
  }
  // a hacksaw: frame, blade, handle
  p.bar(at(0.05, 0.84), at(0.55, 0.84), 0.016, STEELL); p.bar(at(0.05, 0.62), at(0.55, 0.62), 0.016, STEELM);
  p.bar(at(0.55, 0.84), at(0.55, 0.62), 0.016, STEELL); p.bar(at(0.05, 0.84), at(-0.02, 0.62), 0.016, STEELL);
  p.box(X, 0.55, -0.02, 0.03, 0.12, 0.04, YEL);
  // wrenches, a second row: adjustable spanner and a mallet
  p.box(X, 0.64, 1.0, T, 0.34, 0.03, STEELL); p.box(X, 0.83, 1.0, T, 0.07, 0.07, STEELL);
  p.box(X, 0.66, 1.2, 0.03, 0.34, 0.03, WOOD); p.box(X, 0.86, 1.2, 0.04, 0.08, 0.16, GRAPH);
  // coiled air hose on a peg: stacked rings and a tail
  for (let i = 0; i < 5; i++) p.ring(X + 0.02, 0.36, 1.45, 0.17 - i * 0.012, 0.022, ORG, { ry: Math.PI / 2 }, Math.PI * 2, 12);
  p.bar(at(1.45, 0.2), at(1.25, 0.06), 0.03, ORG);
  // a few hooks' worth of clamps and a tape measure
  for (let i = 0; i < 3; i++) p.box(X, 0.42, -1.55 + i * 0.12, 0.03, 0.2, 0.05, BLUE);
  p.box(X, 0.4, 0.5, 0.04, 0.08, 0.08, YEL);
  // outline shadows: a slightly darker offset board behind the spanners and the saw for a "hung" look
  p.box(X - 0.015, 1.14, -1.27, 0.004, 0.34, 0.95, rgb(0x0a0c0f));
  return p.done();
}

/** A freestanding panel frame for the pegboard: two posts with feet and back braces, a top rail (the board itself is toolWall). */
export function partition(): BufferGeometry {
  const p = new Part(), Z = 1.95;
  for (const s of [-1, 1]) {
    p.box(-0.1, 1.4, s * Z, 0.1, 2.8, 0.12, GRAPH);
    p.box(-0.1, 0.05, s * Z, 0.9, 0.1, 0.14, GRAPH);
    p.bar([-0.1, 1.5, s * Z], [-0.95, 0.08, s * Z], 0.07, GRAPH);
  }
  p.box(-0.1, 2.78, 0, 0.12, 0.1, 2 * Z + 0.14, GRAPH);
  p.box(-0.1, 0.9, 0, 0.1, 0.08, 2 * Z, GRAPH);
  return p.done();
}

/** Two-shelf tool trolley with a push handle, a tool box and a can on the shelves. */
export function toolCart(skin: RGB = RED): BufferGeometry {
  const p = new Part();
  for (const [y, h] of [[0.28, 0.04], [0.82, 0.05]] as const) p.box(0, y, 0, 0.55, h, 0.95, STEELM);
  p.box(0.27, 0.87, 0, 0.02, 0.07, 0.95, STEELM); p.box(-0.27, 0.87, 0, 0.02, 0.07, 0.95, STEELM);
  for (const x of [-0.24, 0.24]) for (const s of [-1, 1]) p.box(x, 0.45, s * 0.44, 0.04, 0.9, 0.04, GRAPH);
  p.bar([-0.26, 0.85, -0.44], [-0.45, 1.05, -0.44], 0.035, STEELL); p.bar([-0.26, 0.85, 0.44], [-0.45, 1.05, 0.44], 0.035, STEELL); p.bar([-0.45, 1.05, -0.44], [-0.45, 1.05, 0.44], 0.035, STEELL);
  p.box(0, 0.95, -0.15, 0.3, 0.14, 0.4, skin); p.box(0, 1.03, -0.15, 0.32, 0.02, 0.42, STEELM);
  p.cyl(0.05, 0.93, 0.28, 0.06, 0.14, 'y', ORG, 8); p.box(0.0, 0.36, 0.1, 0.4, 0.1, 0.5, DARK);
  for (const x of [-0.2, 0.2]) for (const s of [-1, 1]) p.wheel(x, 0.07, s * 0.44, 0.07, 0.04, STEELM, 8);
  return p.done();
}
