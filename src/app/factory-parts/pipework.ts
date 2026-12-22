import {
  BoxGeometry, BufferGeometry, CanvasTexture, Float32BufferAttribute, CatmullRomCurve3, CircleGeometry, CylinderGeometry, Curve, Material, Matrix4, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, Object3D, Quaternion, SRGBColorSpace, TorusGeometry, TubeGeometry, Vector3,
} from 'three';
import { fogify } from './fog';
import { canvas, merge, shade, strip } from '../hangar-parts/shared';
import type { FactoryPort } from '../../types';

/** The stop station's post: behind the motor's end, out of the picture's front from every view the room allows (factory.ts, fence). */
export const STOP = { x: -1.75, z: -1.35 };
/** Height (plinth top = 0) and depth of the common discharge header on the back wall, and its radius: both pumps tee into it. */
export const HY = 1.312, HZ = -2.95, HR = 0.075;

/**
 * The pipework of the pump room (everything that gives way when the pump is exploded, x-rayed or cut away), in the order a fitter builds
 * it. Suction, against the flow from the pump: eccentric reducer (flat side up, no air pocket), a straight run on a stand, a butterfly
 * valve between flanges, a long bend into the floor. Discharge, with the flow: increaser, spool with the pressure gauge, non-return valve,
 * gate valve with its handwheel, a bend, and a level run on two supports to the tee in the common header. Weld beads at the joints, flow
 * arrows and green bands (water) on the runs. Then the motor's cable and its steel conduit to the isolator on the stop station's post, and the anchor bolts.
 *
 * Every position starts from the ports in product.json (read from the model: scripts/model/build-pump-set.mjs, flange faces and
 * bolt circles), so the mating flanges sit exactly on the pump's. The conduit follows the motor frame size, the shanks follow the
 * baseplate type; nothing else of the pipework changes with the configuration (the shaft height is the same for every option).
 * Coordinates are model units (metres), x and z as in the model, y from the pump's lowest point (the plinth top).
 */
export interface PipeworkOptions {
  suction: FactoryPort;
  discharge: FactoryPort;
  /** Terminal-box rear gland of each motor choice (x, y, z), model coordinates. */
  terminals: Record<string, [number, number, number]>;
  /** Anchor lugs of the open baseplate: x positions and the z offset of the bolts. */
  anchors: { x: number[]; z: number };
  /** Height of the plant floor below the pump's base (negative). */
  floorY: number;
  /** Where the discharge line enters the back wall. */
  wallZ: number;
  coarse: boolean;
  /** Without bolts and without the parts of a configuration: for the lines of the second bay. */
  plain?: boolean;
}

export interface Pipework {
  objects: Object3D[];
  /** Everything here fades together (opacity 0-1). */
  materials: (MeshStandardMaterial | MeshBasicMaterial)[];
  /** Picks the variant parts: the conduit of the motor choice, the shanks of the open baseplate. */
  setConfig(choices: Record<string, string>): void;
  triangles: number;
  /** Centre lines of the two process pipes (group-local metres) for the water flow: `suction` runs from the floor to the pump's suction flange face, `discharge` from the discharge flange face up the riser, round the bend to the wall. */
  flowPaths: { suction: number[][]; discharge: number[][] };
  /** The same lines once more for the standby pump: plain vertex-coloured geometry, moved along x. */
  copy(dx: number): BufferGeometry[];
  dispose(): void;
}

const V = (x: number, y: number, z: number) => new Vector3(x, y, z);
const Y = new Vector3(0, 1, 0);

/** Open or capped cylinder from a to b. */
function cyl(a: Vector3, b: Vector3, r: number, seg: number, open = false, r1 = r): BufferGeometry {
  const len = a.distanceTo(b);
  const g = new CylinderGeometry(r1, r, len, seg, 1, open);
  const q = new Quaternion().setFromUnitVectors(Y, b.clone().sub(a).normalize());
  g.applyMatrix4(new Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, V(1, 1, 1)));
  return strip(g);
}
/** A disc (flange, plate) of thickness t starting at p, running along dir. */
const disc = (p: Vector3, dir: Vector3, r: number, t: number, seg: number) => cyl(p, p.clone().addScaledVector(dir, t), r, seg);

/** Two unit vectors perpendicular to dir. */
function basis(dir: Vector3): [Vector3, Vector3] {
  const u = Math.abs(dir.y) > 0.9 ? V(1, 0, 0) : V(0, 1, 0);
  const a = new Vector3().crossVectors(dir, u).normalize();
  return [a, new Vector3().crossVectors(dir, a).normalize()];
}
/** n points on a circle of radius r about c, in the plane perpendicular to dir. */
function ring(c: Vector3, dir: Vector3, r: number, n: number, phase = 0): Vector3[] {
  const [a, b] = basis(dir);
  return Array.from({ length: n }, (_, i) => c.clone().addScaledVector(a, r * Math.cos(phase + (i / n) * Math.PI * 2)).addScaledVector(b, r * Math.sin(phase + (i / n) * Math.PI * 2)));
}
/** A bolt head or nut: six sides and the far end; the end that sits on the metal is never seen. */
const hex = (a: Vector3, b: Vector3, r: number) => { const g = cyl(a, b, r, 6); for (const n of ['position', 'normal']) { const at = g.getAttribute(n); g.setAttribute(n, new Float32BufferAttribute((at.array as Float32Array).slice(0, 54 * 3), 3)); } return g; };
/** Hex-ish heads (six sides) on a bolt circle. */
const headsOn = (c: Vector3, dir: Vector3, rc: number, n: number, phase: number, r: number, h: number) =>
  ring(c, dir, rc, n, phase).map((p) => hex(p, p.clone().addScaledVector(dir, h), r));

/** The bolts of a joint on the pump's side: heads behind the pump's flange (thickness t) and shanks through its empty holes (the nuts sit on the pipe's flange). */
const flangeBolts = (at: Vector3, d: Vector3, t: number, p: FactoryPort): BufferGeometry[] => {
  const back = at.clone().addScaledVector(d, -t);
  return ring(back, d, p.boltCircle, p.bolts, p.boltPhase ?? 0).flatMap((q) => [hex(q, q.clone().addScaledVector(d, -0.0125), 0.0135), cyl(q, q.clone().addScaledVector(d, t), 0.0079, 6, true)]);
};

/** A circular arc of a pipe: starts at p0 heading d0, turns towards d1 (perpendicular) with centreline radius rb. */
class Arc3 extends Curve<Vector3> {
  constructor(private p0: Vector3, private d0: Vector3, private d1: Vector3, private rb: number) { super(); }
  getPoint(t: number, target = new Vector3()) {
    const th = (t * Math.PI) / 2;
    const c = this.p0.clone().addScaledVector(this.d1, this.rb);
    return target.copy(c).addScaledVector(this.d1, -this.rb * Math.cos(th)).addScaledVector(this.d0, this.rb * Math.sin(th));
  }
}
const bendEnd = (p0: Vector3, d0: Vector3, d1: Vector3, rb: number) => p0.clone().addScaledVector(d0, rb).addScaledVector(d1, rb);
const bend = (p0: Vector3, d0: Vector3, d1: Vector3, rb: number, r: number, seg: number) => strip(new TubeGeometry(new Arc3(p0, d0, d1, rb), seg, r, seg < 12 ? 16 : 24, false));

/** Smooth rings along a line: tapers and cast bodies. Each entry is a centre and a radius; the rings stay square to `dir` (an eccentric reducer keeps its faces parallel). */
function loft(dir: Vector3, rings: [Vector3, number][], seg: number): BufferGeometry {
  const pos: number[] = [], idx: number[] = [], ref = ring(V(0, 0, 0), dir, 1, seg);
  for (const [c, r] of rings) for (const p of ref) pos.push(c.x + p.x * r, c.y + p.y * r, c.z + p.z * r);
  for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < seg; j++) { const a = i * seg + j, b = i * seg + (j + 1) % seg; idx.push(a, b, a + seg, b, b + seg, a + seg); }
  const g = new BufferGeometry(); g.setAttribute('position', new Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  // `ring` may run either way round the axis: the first normal tells
  const n = g.getAttribute('normal'), out = ref[0].x * n.getX(0) + ref[0].y * n.getY(0) + ref[0].z * n.getZ(0);
  if (out < 0) { for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]]; g.setIndex(idx); g.computeVertexNormals(); }
  return strip(g);
}
/** A painted arrow wrapped on a pipe: from c along dir, centred on the side the pipe shows towards `side`. */
function arrow(c: Vector3, dir: Vector3, side: Vector3, r: number, len: number, w: number): BufferGeometry {
  const t = new Vector3().crossVectors(dir, side).normalize(), pos: number[] = [], nor: number[] = [], M = 6;
  const at = (u: number, v: number): [Vector3, Vector3] => { const a = v / r, n = side.clone().multiplyScalar(Math.cos(a)).addScaledVector(t, Math.sin(a)); return [c.clone().addScaledVector(dir, u).addScaledVector(n, r + 0.0012), n]; };
  const quad = (u0: number, w0: number, u1: number, w1: number) => { for (let j = 0; j < M; j++) { const a = -1 + (2 * j) / M, b = -1 + (2 * (j + 1)) / M; for (const [u, v] of [[u0, a * w0], [u1, a * w1], [u1, b * w1], [u0, a * w0], [u1, b * w1], [u0, b * w0]]) { const [p, n] = at(u, v); pos.push(p.x, p.y, p.z); nor.push(n.x, n.y, n.z); } } };
  quad(0, w * 0.2, len * 0.6, w * 0.2); quad(len * 0.6, w * 0.5, len, 0.0002);
  const g = new BufferGeometry(); g.setAttribute('position', new Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new Float32BufferAttribute(nor, 3));
  return g;
}

const tri = (g: BufferGeometry) => (g.index ? g.index.count : g.getAttribute('position').count) / 3;

/** The dial of the gauge: pale face, ticks, a red end zone and a needle; dim like everything else (the pump stays the brightest thing). */
function dial(): CanvasTexture {
  const c = canvas(128, 128), g = c.getContext('2d', { willReadFrequently: true })!;
  g.fillStyle = '#b9b6a8'; g.fillRect(0, 0, 128, 128);
  const cx = 64, cy = 64;
  g.strokeStyle = '#26282b'; g.lineWidth = 2;
  for (let i = 0; i <= 20; i++) {
    const a = (Math.PI * 0.75) + (i / 20) * Math.PI * 1.5, long = i % 5 === 0;
    g.lineWidth = long ? 3 : 1.5;
    g.beginPath(); g.moveTo(cx + Math.cos(a) * (long ? 40 : 46), cy + Math.sin(a) * (long ? 40 : 46)); g.lineTo(cx + Math.cos(a) * 54, cy + Math.sin(a) * 54); g.stroke();
  }
  g.strokeStyle = '#8c2b22'; g.lineWidth = 5; g.beginPath(); g.arc(cx, cy, 50, Math.PI * 0.75 + Math.PI * 1.5 * 0.82, Math.PI * 2.25); g.stroke();
  g.fillStyle = '#26282b'; g.font = '600 15px Arial, sans-serif'; g.textAlign = 'center'; g.fillText('bar', cx, cy + 32);
  const a = Math.PI * 0.75 + Math.PI * 1.5 * 0.46;
  g.strokeStyle = '#15171a'; g.lineWidth = 4; g.beginPath(); g.moveTo(cx - Math.cos(a) * 12, cy - Math.sin(a) * 12); g.lineTo(cx + Math.cos(a) * 42, cy + Math.sin(a) * 42); g.stroke();
  g.fillStyle = '#15171a'; g.beginPath(); g.arc(cx, cy, 6, 0, Math.PI * 2); g.fill();
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.anisotropy = 4;
  return t;
}

export function buildPipework(o: PipeworkOptions): Pipework {
  const seg = o.plain ? 14 : o.coarse ? 16 : 24, heads = o.plain ? (): BufferGeometry[] => [] : headsOn;
  const mats: (MeshStandardMaterial | MeshBasicMaterial)[] = [];
  const std = (color: number, rough: number, metal: number) => {
    const m = fogify(new MeshStandardMaterial({ color, roughness: rough, metalness: metal, transparent: true, envMapIntensity: 0.8 }));
    mats.push(m); return m;
  };
  // process pipe: a light grey enamel, so the blue pump stays the coloured thing; valves in a dark blue-grey, bright parts zinc
  const pipeM = std(0x8b959c, 0.42, 0.15);
  const valveM = std(0x2c4a60, 0.42, 0.2);
  const steelM = std(0x9aa0a6, 0.42, 0.85);
  const wheelM = std(0xa12a20, 0.42, 0.1);
  const conduitM = std(0x15171a, 0.55, 0.1);
  const boxM = std(0x6a7178, 0.55, 0.4);
  const bandM = std(0x2c7d55, 0.5, 0.1); // service identification bands on the pipes (green: water)
  const postM = std(0x3a424a, 0.55, 0.3);
  const arrowM = std(0xe4e6e4, 0.6, 0);
  for (const m of [bandM, arrowM]) { m.polygonOffset = true; m.polygonOffsetFactor = -1; m.polygonOffsetUnits = -1; } // paint on a pipe, not a sleeve
  const faceM = fogify(new MeshBasicMaterial({ map: dial(), transparent: true }));
  mats.push(faceM);

  const BA: BufferGeometry[] = [], P: BufferGeometry[] = [], VB: BufferGeometry[] = [], ST: BufferGeometry[] = [], WH: BufferGeometry[] = [], PO: BufferGeometry[] = [], AR: BufferGeometry[] = [];
  /** A weld bead round a joint. */
  const weld = (c: Vector3, dir: Vector3, r: number) => { if (!o.coarse) P.push(strip(new TorusGeometry(r + 0.0006, 0.0034, 3, 18).applyMatrix4(new Matrix4().compose(c, new Quaternion().setFromUnitVectors(V(0, 0, 1), dir), V(1, 1, 1))))); };
  let tris = 0;
  const floor = o.floorY;
  let faceGeo: BufferGeometry | undefined;
  const arcPts = (p0: Vector3, d0: Vector3, d1: Vector3, rb: number, n = 8) => { const c = new Arc3(p0, d0, d1, rb); return Array.from({ length: n + 1 }, (_, i) => c.getPoint(i / n)); };
  const flowSuction: Vector3[] = [], flowDischarge: Vector3[] = [];

  // ---- suction: reducer, straight run, butterfly valve, long bend, floor ----
  {
    const s = o.suction, d = V(...s.dir), at = V(...s.at), t = s.flangeT, R = s.pipeR + 0.012, RF = 0.112, down = V(0, -1, 0);
    P.push(disc(at, d, s.flangeR, t, seg));
    ST.push(...heads(at.clone().addScaledVector(d, t), d, s.boltCircle, s.bolts, s.boltPhase ?? 0, 0.0095, 0.012));
    if (!o.plain) ST.push(...flangeBolts(at, d, 0.0225, s));
    let x = t;
    const low = R - s.pipeR, c = (k: number) => at.clone().addScaledVector(d, k).addScaledVector(Y, -low); // the wider pipe hangs lower: flat side up
    P.push(loft(d, [[at.clone().addScaledVector(d, x - 0.002), s.pipeR], [at.clone().addScaledVector(d, x + 0.012), s.pipeR], [c(x + 0.078), R], [c(x + 0.09), R]], seg));
    weld(at.clone().addScaledVector(d, x + 0.001), d, s.pipeR + 0.002); x += 0.09; weld(c(x), d, R);
    P.push(cyl(c(x), c(x + 0.16), R, seg, true));
    AR.push(arrow(c(x + 0.142), d.clone().negate(), V(0, 0, 1), R, 0.1, 0.05), arrow(c(x + 0.142), d.clone().negate(), V(0, 0, -1), R, 0.1, 0.05));
    BA.push(cyl(c(x + 0.012), c(x + 0.03), R + 0.0012, seg, true));
    // an adjustable stand under the straight run
    { const xs = at.x + x + 0.085, y1 = at.y - low - R;
      PO.push(cyl(V(xs, floor + 0.012, 0), V(xs, floor + 0.2, 0), 0.024, 10), cyl(V(xs, y1 - 0.05, 0), V(xs, y1 - 0.02, 0), 0.02, 10), new BoxGeometry(0.15, 0.012, 0.15).translate(xs, floor + 0.006, 0), new BoxGeometry(0.05, 0.008, 0.1).translate(xs, y1 - 0.016, 0));
      ST.push(cyl(V(xs, floor + 0.2, 0), V(xs, y1 - 0.04, 0), 0.011, 8), cyl(V(xs, floor + 0.2, 0), V(xs, floor + 0.214, 0), 0.021, 6));
      const u = new TorusGeometry(R + 0.004, 0.0045, 6, o.coarse ? 12 : 20).rotateY(Math.PI / 2); u.translate(xs, at.y - low, 0); ST.push(strip(u));
      for (const a of [-1, 1]) for (const b of [-1, 1]) ST.push(cyl(V(xs + a * 0.055, floor + 0.012, b * 0.055), V(xs + a * 0.055, floor + 0.024, b * 0.055), 0.0075, 6)); }
    x += 0.16; weld(c(x), d, R);
    // butterfly valve: a wafer body held between two flanges by long studs, neck, position plate and lever (along the pipe = open)
    P.push(disc(c(x), d, RF, 0.02, seg)); const v0 = x; x += 0.02;
    VB.push(cyl(c(x), c(x + 0.046), 0.086, seg)); const vm = c(x + 0.023); x += 0.046;
    P.push(disc(c(x), d, RF, 0.02, seg)); x += 0.02;
    for (const p of ring(c(0), d, 0.096, 8, 0.3927)) { const at = (h: number) => p.clone().addScaledVector(d, h); ST.push(cyl(at(v0), at(x), 0.0065, 6, true)); if (!o.plain) ST.push(hex(at(v0), at(v0 - 0.01), 0.011), hex(at(x), at(x + 0.01), 0.011)); }
    VB.push(cyl(vm.clone().addScaledVector(Y, 0.08), vm.clone().addScaledVector(Y, 0.15), 0.021, 12), disc(vm.clone().addScaledVector(Y, 0.15), Y, 0.038, 0.008, 14));
    ST.push(cyl(vm.clone().addScaledVector(Y, 0.158), vm.clone().addScaledVector(Y, 0.18), 0.009, 8));
    WH.push(strip(new BoxGeometry(0.2, 0.009, 0.026).translate(vm.x - 0.07, vm.y + 0.176, vm.z)), strip(new BoxGeometry(0.075, 0.017, 0.032).translate(vm.x - 0.14, vm.y + 0.176, vm.z)));
    weld(c(x + 0.001), d, R); P.push(cyl(c(x), c(x + 0.03), R, seg, true)); x += 0.03; weld(c(x), d, R);
    const rb = 0.14, p1 = c(x), p2 = bendEnd(p1, d, down, rb);
    P.push(bend(p1, d, down, rb, R, o.coarse ? 10 : 12)); weld(p2, Y, R);
    // the water's path: up from the floor collar, round the bend, along the run into the pump's flange face
    flowSuction.push(V(p2.x, floor + 0.04, p2.z), ...arcPts(p1, d, down, rb).reverse(), c(t + 0.09), at.clone());
    P.push(cyl(p2, V(p2.x, floor + 0.012, p2.z), R, seg, true));
    // the floor collar: a sleeve plate where the line goes into the floor
    P.push(disc(V(p2.x, floor, p2.z), Y, R + 0.045, 0.012, seg), cyl(V(p2.x, floor + 0.012, p2.z), V(p2.x, floor + 0.05, p2.z), R + 0.014, seg, true), disc(V(p2.x, floor + 0.05, p2.z), Y, R + 0.02, 0.008, seg));
    ST.push(...heads(V(p2.x, floor + 0.012, p2.z), Y, R + 0.031, 6, 0, 0.007, 0.009));
  }

  // ---- discharge ----
  const dsc = o.discharge, dd = V(...dsc.dir), dat = V(...dsc.at);
  const ft = 0.02, rd = 0.05, fr = 0.098, bc = 0.078, nb = 8;
  const yAt = (k: number) => dat.clone().addScaledVector(dd, k);
  /** The front of the valves: a little round from +x towards the viewer's side (+z), so covers and wheel face the usual camera. */
  const sd = V(Math.cos(0.78), 0, Math.sin(0.78)).normalize(), side = new Vector3().crossVectors(sd, Y).normalize();
  let k = 0;
  P.push(disc(dat, dd, dsc.flangeR, dsc.flangeT, seg)); k += dsc.flangeT; // on the pump's flange: nuts on its far face
  ST.push(...heads(yAt(k), dd, dsc.boltCircle, dsc.bolts, dsc.boltPhase ?? 0, 0.0095, 0.012));
  if (!o.plain) ST.push(...flangeBolts(dat, dd, 0.0215, dsc));
  P.push(loft(dd, [[yAt(k - 0.002), dsc.pipeR], [yAt(k + 0.01), dsc.pipeR], [yAt(k + 0.056), rd], [yAt(k + 0.066), rd]], seg)); weld(yAt(k + 0.001), dd, dsc.pipeR + 0.002); k += 0.066; weld(yAt(k), dd, rd);
  P.push(cyl(yAt(k), yAt(k + 0.054), rd, seg, true));
  const gaugeC = yAt(k + 0.027); k += 0.054; weld(yAt(k - 0.001), dd, rd);
  /** Two flanges face to face with a gasket line, and their studs. */
  const joint = (a: BufferGeometry[], b: BufferGeometry[]) => {
    a.push(disc(yAt(k), dd, fr, ft, seg)); b.push(disc(yAt(k + ft + 0.002), dd, fr, ft, seg));
    if (!o.plain) for (const p of ring(dat, dd, bc, nb, 0.3927)) { const lo = k - 0.01, hi = k + 2 * ft + 0.012; ST.push(hex(p.clone().addScaledVector(dd, lo + 0.01), p.clone().addScaledVector(dd, lo), 0.0105), hex(p.clone().addScaledVector(dd, hi - 0.01), p.clone().addScaledVector(dd, hi), 0.0105)); }
    k += 2 * ft + 0.002;
  };
  joint(P, VB);
  // non-return valve: a cast body that swells to the front, a bolted cover on a slant, the hinge pin's boss, the arrow of the flow
  {
    const len = 0.128, b = (h: number, out: number, r: number): [Vector3, number] => [yAt(k + h).addScaledVector(sd, out), r];
    VB.push(loft(dd, [b(-0.002, 0, 0.056), b(0.012, 0.002, 0.056), b(0.04, 0.014, 0.068), b(0.074, 0.018, 0.07), b(0.108, 0.004, 0.058), b(len + 0.002, 0, 0.056)], seg));
    const cd = sd.clone().addScaledVector(Y, 0.62).normalize(), c0 = yAt(k + 0.078).addScaledVector(sd, 0.03);
    VB.push(cyl(c0, c0.clone().addScaledVector(cd, 0.062), 0.04, seg), disc(c0.clone().addScaledVector(cd, 0.062), cd, 0.056, 0.012, seg), disc(c0.clone().addScaledVector(cd, 0.075), cd, 0.056, 0.011, seg));
    ST.push(...heads(c0.clone().addScaledVector(cd, 0.086), cd, 0.046, 6, 0.2, 0.0065, 0.008));
    const hp = yAt(k + 0.1).addScaledVector(sd, 0.038); VB.push(cyl(hp.clone().addScaledVector(side, -0.066), hp.clone().addScaledVector(side, 0.066), 0.012, 10)); ST.push(cyl(hp.clone().addScaledVector(side, 0.064), hp.clone().addScaledVector(side, 0.074), 0.011, 6), cyl(hp.clone().addScaledVector(side, -0.074), hp.clone().addScaledVector(side, -0.064), 0.011, 6));
    for (const q of [side, side.clone().negate()]) AR.push(arrow(yAt(k + 0.028).addScaledVector(sd, 0.014), dd, q, 0.0705, 0.074, 0.04));
    k += len;
  }
  joint(VB, VB);
  // gate valve: a flat-sided body, bonnet, yoke, rising stem, handwheel
  {
    const len = 0.132, mid = yAt(k + len / 2);
    VB.push(loft(dd, [[yAt(k - 0.002), 0.056], [yAt(k + 0.02), 0.057], [yAt(k + 0.046), 0.07], [yAt(k + len - 0.046), 0.07], [yAt(k + len - 0.02), 0.057], [yAt(k + len + 0.002), 0.056]], seg));
    const n0 = mid.clone().addScaledVector(sd, 0.05), n1 = mid.clone().addScaledVector(sd, 0.115);
    VB.push(cyl(n0, n1, 0.042, seg), disc(n1, sd, 0.058, 0.012, seg), disc(n1.clone().addScaledVector(sd, 0.013), sd, 0.058, 0.012, seg), cyl(n1.clone().addScaledVector(sd, 0.025), n1.clone().addScaledVector(sd, 0.05), 0.03, 14, false, 0.018));
    ST.push(...heads(n1.clone().addScaledVector(sd, 0.025), sd, 0.047, 6, 0.3, 0.0065, 0.008));
    const y0 = n1.clone().addScaledVector(sd, 0.02), y1 = mid.clone().addScaledVector(sd, 0.218);
    for (const sg of [-1, 1]) VB.push(cyl(y0.clone().addScaledVector(side, sg * 0.034), y1.clone().addScaledVector(side, sg * 0.03), 0.0075, 8));
    VB.push(cyl(y1.clone().addScaledVector(side, -0.04), y1.clone().addScaledVector(side, 0.04), 0.0115, 10));
    const hub = mid.clone().addScaledVector(sd, 0.246), rimR = 0.082, [u, w] = basis(sd);
    ST.push(cyl(n1, hub.clone().addScaledVector(sd, 0.05), 0.0075, 10));
    WH.push(strip(new TorusGeometry(rimR, 0.0082, 6, o.coarse ? 22 : 32).applyMatrix4(new Matrix4().compose(hub, new Quaternion().setFromUnitVectors(V(0, 0, 1), sd), V(1, 1, 1)))));
    for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2 + 0.4; WH.push(cyl(hub, hub.clone().addScaledVector(u, Math.cos(a) * rimR).addScaledVector(w, Math.sin(a) * rimR), 0.0055, 6)); }
    WH.push(cyl(hub.clone().addScaledVector(sd, -0.012), hub.clone().addScaledVector(sd, 0.015), 0.018, 12));
    k += len;
  }
  joint(VB, P);
  // ---- the gauge: on the pump's side of the non-return valve, so it shows what the pump makes ----
  {
    const g = V(0.80, 0.14, 0.58).normalize(), at = (h: number) => gaugeC.clone().addScaledVector(g, rd + h);
    P.push(cyl(at(-0.008), at(0.014), 0.014, 12));
    ST.push(cyl(at(0.012), at(0.03), 0.0115, 6), cyl(at(0.03), at(0.05), 0.0065, 8), cyl(at(0.05), at(0.072), 0.012, 10), cyl(at(0.061).addScaledVector(Y, 0.01), at(0.061).addScaledVector(Y, 0.026), 0.005, 6), cyl(at(0.072), at(0.094), 0.007, 8));
    WH.push(cyl(at(0.052).addScaledVector(Y, 0.028), at(0.092).addScaledVector(Y, 0.03), 0.0042, 6));
    const c0 = at(0.094), c1 = at(0.124);
    PO.push(cyl(c0, c1, 0.047, seg));
    ST.push(strip(new TorusGeometry(0.047, 0.0048, 6, o.coarse ? 18 : 24).applyMatrix4(new Matrix4().compose(c1, new Quaternion().setFromUnitVectors(V(0, 0, 1), g), V(1, 1, 1)))));
    faceGeo = new CircleGeometry(0.0435, o.coarse ? 20 : 32).applyMatrix4(new Matrix4().compose(c1.clone().addScaledVector(g, 0.0004), new Quaternion().setFromUnitVectors(V(0, 0, 1), g), V(1, 1, 1)));
  }
  // ---- up, round, and level back to the tee in the common header ----
  const rb = 0.14, kBend = HY - rb - dat.y, b0 = yAt(kBend), back = V(0, 0, -1), b1 = bendEnd(b0, dd, back, rb), tee = V(b1.x, b1.y, HZ + HR);
  weld(yAt(k + 0.001), dd, rd); P.push(cyl(yAt(k), b0, rd, seg, true)); weld(b0, dd, rd);
  P.push(bend(b0, dd, back, rb, rd, o.coarse ? 10 : 12)); weld(b1, back, rd);
  P.push(cyl(b1, V(tee.x, tee.y, HZ), rd, seg, true));
  P.push(loft(back, [[tee.clone().addScaledVector(back, -0.05), rd + 0.001], [tee.clone().addScaledVector(back, -0.018), rd + 0.004], [tee.clone().addScaledVector(back, 0.004), rd + 0.018]], seg));
  flowDischarge.push(dat.clone(), b0.clone(), ...arcPts(b0, dd, back, rb).slice(1), V(b1.x, b1.y, HZ + HR + 0.02));
  const along = (z: number) => V(b1.x, b1.y, z);
  for (const q of [V(1, 0, 0), V(-1, 0, 0)]) { AR.push(arrow(along(-0.36), back, q, rd, 0.17, 0.052), arrow(along(-2.2), back, q, rd, 0.17, 0.052)); }
  for (const z of [-0.3, -0.6, -2.12]) BA.push(cyl(along(z), along(z + 0.03), rd + 0.0012, seg, true));
  // a flanged joint half way
  P.push(disc(along(-1.42), back, fr, ft, seg), disc(along(-1.442), back, fr, ft, seg)); ST.push(...heads(along(-1.42), V(0, 0, 1), bc, nb, 0.3927, 0.0105, 0.012), ...heads(along(-1.462), back, bc, nb, 0.3927, 0.0105, 0.012));
  weld(along(-1.419), back, rd); weld(along(-1.463), back, rd);
  // two pipe supports, the first right behind the pump: post, base plate, cradle and U-bolt
  for (const zs of [-0.72, -2.3]) {
    const top = b1.y - rd - 0.022;
    PO.push(strip(new BoxGeometry(0.05, top - floor, 0.05).translate(b1.x, (top + floor) / 2, zs)), new BoxGeometry(0.18, 0.012, 0.18).translate(b1.x, floor + 0.006, zs), new BoxGeometry(0.14, 0.012, 0.07).translate(b1.x, top + 0.006, zs), new BoxGeometry(0.05, 0.02, 0.05).translate(b1.x, top + 0.014, zs));
    const u = new TorusGeometry(rd + 0.005, 0.0045, 6, 16, Math.PI); u.translate(b1.x, b1.y, zs); ST.push(strip(u));
    for (const sx of [-1, 1]) ST.push(cyl(V(b1.x + sx * (rd + 0.005), b1.y, zs), V(b1.x + sx * (rd + 0.005), top - 0.018, zs), 0.0045, 6), cyl(V(b1.x + sx * (rd + 0.005), top - 0.01, zs), V(b1.x + sx * (rd + 0.005), top, zs), 0.009, 6));
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) ST.push(cyl(V(b1.x + sx * 0.066, floor + 0.012, zs + sz * 0.066), V(b1.x + sx * 0.066, floor + 0.028, zs + sz * 0.066), 0.0085, 6));
  }

  // ---- variants: the conduit of each motor, the anchor shanks of the open baseplate ----
  const variants: { key: string; kind: 'motor' | 'base'; value: string; mesh: Mesh }[] = [];
  const toMesh = (list: BufferGeometry[], m: Material, order = -2) => {
    const g = merge(list.map((x) => strip(x)));
    tris += tri(g);
    const mesh = new Mesh(g, m); mesh.renderOrder = order; mesh.frustumCulled = false;
    return mesh;
  };
  const objects: Object3D[] = [];
  if (!o.plain) for (const [id, t] of Object.entries(o.terminals)) {
    const [tx, ty, tz] = t;
    // the motor cable hangs from its gland to a steel conduit behind the base; the conduit runs along the plinth and up the post to the isolator
    const cx = tx - 0.07, cz = -0.345;
    const pts = [V(tx, ty, tz - 0.012), V(tx, ty + 0.004, tz - 0.075), V(tx - 0.01, ty - 0.045, tz - 0.15), V(tx - 0.035, ty - 0.17, cz + 0.035), V(cx, 0.19, cz), V(cx, 0.105, cz)];
    const tube = strip(new TubeGeometry(new CatmullRomCurve3(pts, false, 'centripetal'), o.coarse ? 18 : 28, 0.0135, 7, false));
    const gland = cyl(V(tx, ty, tz), V(tx, ty, tz - 0.034), 0.02, 8);
    const nut = cyl(V(tx, ty, tz - 0.026), V(tx, ty, tz - 0.04), 0.0235, 6);
    const cm = toMesh([tube], conduitM, -2);
    const gm = toMesh([gland, nut], steelM, -2);
    const run = [V(cx, 0.115, cz), V(cx, 0.06, cz), V(cx, 0.012, cz), V(cx - 0.045, -0.006, cz), V(cx - 0.12, -0.006, cz), V(-1.0, -0.006, cz), V(-1.075, -0.006, cz), V(-1.115, -0.02, cz), V(-1.12, floor + 0.05, cz), V(-1.125, floor + 0.018, cz - 0.02), V(-1.16, floor + 0.014, cz - 0.06), V(STOP.x + 0.02, floor + 0.014, STOP.z + 0.14), V(STOP.x - 0.038, floor + 0.022, STOP.z + 0.072), V(STOP.x - 0.042, floor + 0.07, STOP.z + 0.07), V(STOP.x - 0.042, 0.5, STOP.z + 0.07), V(STOP.x - 0.042, 0.81, STOP.z + 0.07)];
    const fb = toMesh([new TubeGeometry(new CatmullRomCurve3(run, false, 'centripetal'), o.coarse ? 44 : 64, 0.0125, 7, false), cyl(V(cx, 0.128, cz), V(cx, 0.095, cz), 0.0185, 10),
      ...[-0.62, -0.95].filter((x) => x < cx - 0.1).map((x) => new BoxGeometry(0.022, 0.006, 0.062).translate(x, 0.0075, cz)), new BoxGeometry(0.05, 0.006, 0.02).translate(STOP.x - 0.025, 0.3, STOP.z + 0.083)], boxM, -2);
    for (const m of [cm, gm, fb]) { m.visible = false; m.name = `conduit-${id}`; objects.push(m); variants.push({ key: `motor-${id}`, kind: 'motor', value: id, mesh: m }); }
  }
  if (!o.plain) {
    const sh: BufferGeometry[] = [];
    for (const x of o.anchors.x) for (const sg of [-1, 1]) {
      sh.push(cyl(V(x, -0.03, sg * o.anchors.z), V(x, 0.012, sg * o.anchors.z), 0.0075, 8)); // the base brings its own washers and nuts
    }
    const m = toMesh(sh, steelM, -2); m.visible = false; m.name = 'anchors-b1'; objects.push(m);
    variants.push({ key: 'base-b1', kind: 'base', value: 'b1', mesh: m });
  }

  const solids: [BufferGeometry[], Material][] = [[P, pipeM], [BA, bandM], [VB, valveM], [ST, steelM], [WH, wheelM], [PO, postM], [AR, arrowM]];
  for (const [list, m] of solids) { if (list.length) objects.push(toMesh(list, m)); }
  const face = new Mesh(faceGeo!, faceM); face.renderOrder = -1; face.frustumCulled = false; objects.push(face); tris += tri(faceGeo!);
  // the bores: the flanges' dark insides are hidden by the pump's own faces; no caps needed elsewhere

  return {
    objects, materials: mats, triangles: tris,
    flowPaths: { suction: flowSuction.map((v) => [v.x, v.y, v.z]), discharge: flowDischarge.map((v) => [v.x, v.y, v.z]) },
    copy(dx) {
      const dim = (m: MeshStandardMaterial | MeshBasicMaterial): [number, number, number] => [m.color.r * 0.42, m.color.g * 0.42, m.color.b * 0.42];
      return solids.filter(([list]) => list.length).map(([list, m]) => shade(merge(list.map((x) => strip(x))).translate(dx, 0, 0), dim(m as MeshStandardMaterial), 0.5, 1));
    },
    setConfig(choices) {
      for (const v of variants) v.mesh.visible = choices[v.kind] === v.value;
    },
    dispose() {
      for (const ob of objects) (ob as Mesh).geometry?.dispose();
      for (const m of mats) { (m as MeshBasicMaterial).map?.dispose(); m.dispose(); }
    },
  };
}
