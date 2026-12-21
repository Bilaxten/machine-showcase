import {
  BoxGeometry, BufferGeometry, CanvasTexture, CatmullRomCurve3, CircleGeometry, CylinderGeometry, Curve, Material, Matrix4, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, Object3D, Quaternion, SRGBColorSpace, TorusGeometry, TubeGeometry, Vector3,
} from 'three';
import { fogify } from './fog';
import { canvas, merge, strip } from '../hangar-parts/shared';
import type { FactoryPort } from '../../types';

/**
 * The pipework of the pump room (everything that gives way when the pump is exploded, x-rayed or cut away): the suction line (flanged
 * to the pump's suction flange, out through a long-radius bend and down into the floor), the discharge line (flanged to the discharge
 * flange, a flanged gate valve with its handwheel, a pressure gauge on a tee, up through a bend and back to the wall, on one pipe
 * support), a flexible conduit from the motor's terminal box to a floor box, and the anchor-bolt shanks under the open baseplate.
 *
 * Every position comes from the ports in product.json (read from the model: scripts/model/build-pump-set.mjs, flange faces and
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
/** Hex-ish heads (six sides) on a bolt circle. */
const heads = (c: Vector3, dir: Vector3, rc: number, n: number, phase: number, r: number, h: number) =>
  ring(c, dir, rc, n, phase).map((p) => cyl(p, p.clone().addScaledVector(dir, h), r, 6));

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
const bend = (p0: Vector3, d0: Vector3, d1: Vector3, rb: number, r: number, seg: number) => strip(new TubeGeometry(new Arc3(p0, d0, d1, rb), seg, r, Math.max(10, seg), false));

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
  const seg = o.coarse ? 16 : 24;
  const mats: (MeshStandardMaterial | MeshBasicMaterial)[] = [];
  const std = (color: number, rough: number, metal: number) => {
    const m = fogify(new MeshStandardMaterial({ color, roughness: rough, metalness: metal, transparent: true, envMapIntensity: 0.3 }));
    mats.push(m); return m;
  };
  // process pipe: a dark blue-grey epoxy; flanges slightly darker; valve body a deeper blue; bright parts a dull zinc
  const pipeM = std(0x262e34, 0.42, 0.5);
  const valveM = std(0x15242f, 0.55, 0.25);
  const steelM = std(0x535a61, 0.5, 0.8);
  const wheelM = std(0x4a2723, 0.65, 0.2);
  const conduitM = std(0x15171a, 0.55, 0.1);
  const boxM = std(0x5b6168, 0.55, 0.5);
  const bandM = std(0x2b5a47, 0.55, 0.2); // service identification bands on the pipes (a muted green: water)
  const postM = std(0x2d333a, 0.6, 0.4);
  const faceM = fogify(new MeshBasicMaterial({ map: dial(), transparent: true }));
  mats.push(faceM);

  const BA: BufferGeometry[] = [], P: BufferGeometry[] = [], VB: BufferGeometry[] = [], ST: BufferGeometry[] = [], WH: BufferGeometry[] = [], PO: BufferGeometry[] = [];
  let tris = 0;
  const floor = o.floorY;
  let faceGeo: BufferGeometry | undefined;
  const arcPts = (p0: Vector3, d0: Vector3, d1: Vector3, rb: number, n = 8) => { const c = new Arc3(p0, d0, d1, rb); return Array.from({ length: n + 1 }, (_, i) => c.getPoint(i / n)); };
  const flowSuction: Vector3[] = [], flowDischarge: Vector3[] = [];

  // ---- suction: out of the pump's flange, a long-radius bend, down into the floor ----
  {
    const s = o.suction, d = V(...s.dir), at = V(...s.at);
    const t = s.flangeT;
    P.push(disc(at, d, s.flangeR, t, seg));
    ST.push(...heads(at.clone().addScaledVector(d, t), d, s.boltCircle, s.bolts, s.boltPhase ?? 0, 0.0095, 0.012));
    const p1 = at.clone().addScaledVector(d, t + 0.15);
    P.push(cyl(at.clone().addScaledVector(d, t), p1, s.pipeR, seg, true));
    const down = V(0, -1, 0), rb = 0.12;
    P.push(bend(p1, d, down, rb, s.pipeR, o.coarse ? 10 : 16));
    const p2 = bendEnd(p1, d, down, rb);
    // the water's path: up from the floor collar, round the bend, along the pipe into the pump's flange face
    flowSuction.push(V(p2.x, floor + 0.04, p2.z), ...arcPts(p1, d, down, rb).reverse(), at.clone());
    const foot = V(p2.x, floor + 0.012, p2.z);
    P.push(cyl(p2, foot, s.pipeR, seg, true));
    // the floor collar: a sleeve plate where the line goes into the floor
    P.push(disc(V(p2.x, floor, p2.z), Y, s.pipeR + 0.03, 0.012, seg));
    P.push(cyl(V(p2.x, floor + 0.012, p2.z), V(p2.x, floor + 0.05, p2.z), s.pipeR + 0.014, seg, true));
    P.push(disc(V(p2.x, floor + 0.05, p2.z), Y, s.pipeR + 0.02, 0.008, seg));
    BA.push(cyl(V(p2.x, floor + 0.13, p2.z), V(p2.x, floor + 0.19, p2.z), s.pipeR + 0.003, seg, true));
    ST.push(...heads(V(p2.x, floor + 0.012, p2.z), Y, s.pipeR + 0.018, 6, 0, 0.006, 0.008));
  }

  // ---- discharge: flange, spool, flanged gate valve, spool, tee with the gauge, bend, run to the wall ----
  const dsc = o.discharge, dd = V(...dsc.dir), dat = V(...dsc.at);
  const rd = dsc.pipeR, fr = dsc.flangeR, ft = dsc.flangeT;
  const yAt = (k: number) => dat.clone().addScaledVector(dd, k);
  let k = 0;
  const flange = (nbolts: boolean) => { P.push(disc(yAt(k), dd, fr, ft, seg)); if (nbolts) ST.push(...heads(yAt(k + ft), dd, dsc.boltCircle, dsc.bolts, dsc.boltPhase ?? 0, 0.0085, 0.011)); k += ft; };
  flange(true); // mating flange on the pump's: bolt heads on its far face
  const pipe = (len: number) => { P.push(cyl(yAt(k), yAt(k + len), rd, seg, true)); k += len; };
  pipe(0.028);
  // spool flange, then the valve's lower flange 2 mm above it (gasket), four studs through both
  const spoolLo = k;
  flange(false);
  k += 0.002;
  const valveLo = k;
  P.push(disc(yAt(k), dd, fr, ft, seg)); k += ft;
  const bodyLen = 0.14;
  const vMid = yAt(k + bodyLen / 2);
  VB.push(cyl(yAt(k), yAt(k + bodyLen), 0.054, seg, true));
  // the body bulges towards the bonnet: a cast belly
  VB.push(strip(new CylinderGeometry(0.066, 0.066, 0.086, seg, 1, false).applyMatrix4(new Matrix4().makeTranslation(vMid.x, vMid.y, vMid.z))));
  k += bodyLen;
  P.push(disc(yAt(k), dd, fr, ft, seg)); k += ft;
  const valveHi = k - ft;
  k += 0.002;
  flange(false);
  const spoolHi = k - ft;
  for (const [a, b] of [[spoolLo - 0.008, valveLo + ft + 0.008], [valveHi - 0.008, spoolHi + ft + 0.008]]) {
    ring(dat, dd, dsc.boltCircle, dsc.bolts, dsc.boltPhase ?? 0).forEach((p) => {
      ST.push(cyl(p.clone().addScaledVector(dd, a), p.clone().addScaledVector(dd, b), 0.0055, 8));
      ST.push(cyl(p.clone().addScaledVector(dd, a), p.clone().addScaledVector(dd, a + 0.011), 0.0095, 6), cyl(p.clone().addScaledVector(dd, b - 0.011), p.clone().addScaledVector(dd, b), 0.0095, 6));
    });
  }
  // bonnet, yoke, stem and handwheel: the stem points 40 degrees round from +x towards the viewer's side (+z), so the wheel faces the usual camera
  {
    const sd = V(Math.cos(0.7), 0, Math.sin(0.7)).normalize();
    const n0 = vMid.clone().addScaledVector(sd, 0.05);
    const n1 = vMid.clone().addScaledVector(sd, 0.15);
    VB.push(cyl(n0, n1, 0.036, o.coarse ? 12 : 18), disc(n1, sd, 0.052, 0.014, seg));
    // yoke: two posts to a cross-head, the stem running through it
    const side = new Vector3().crossVectors(sd, Y).normalize();
    const y0 = n1.clone().addScaledVector(sd, 0.014), y1 = vMid.clone().addScaledVector(sd, 0.255);
    for (const sg of [-1, 1]) VB.push(cyl(y0.clone().addScaledVector(side, sg * 0.036), y1.clone().addScaledVector(side, sg * 0.036), 0.0075, 8));
    VB.push(cyl(y1.clone().addScaledVector(side, -0.046), y1.clone().addScaledVector(side, 0.046), 0.011, 8));
    const hub = vMid.clone().addScaledVector(sd, 0.285);
    ST.push(cyl(n1, hub.clone().addScaledVector(sd, 0.02), 0.0075, 8));
    // the wheel: a rim, four spokes and a hub nut
    const rimR = 0.078;
    const rim = new TorusGeometry(rimR, 0.0085, 8, o.coarse ? 22 : 34);
    rim.applyMatrix4(new Matrix4().compose(hub, new Quaternion().setFromUnitVectors(V(0, 0, 1), sd), V(1, 1, 1)));
    WH.push(strip(rim));
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.4;
      const [u, w] = basis(sd);
      const tip = hub.clone().addScaledVector(u, Math.cos(a) * rimR).addScaledVector(w, Math.sin(a) * rimR);
      WH.push(cyl(hub, tip, 0.0055, 6));
    }
    WH.push(cyl(hub.clone().addScaledVector(sd, -0.012), hub.clone().addScaledVector(sd, 0.016), 0.017, 10));
  }
  // a short length of pipe, then the tee for the gauge
  const kTee = k + 0.055;
  pipe(0.12);
  const gaugeC = yAt(kTee);
  {
    const g = V(0.72, 0.18, 0.67).normalize();
    P.push(strip(new CylinderGeometry(0.022, 0.022, 0.05, 10, 1, true).applyMatrix4(new Matrix4().compose(gaugeC.clone().addScaledVector(g, rd + 0.01), new Quaternion().setFromUnitVectors(Y, g), V(1, 1, 1)))));
    const s0 = gaugeC.clone().addScaledVector(g, rd + 0.02), s1 = gaugeC.clone().addScaledVector(g, rd + 0.095);
    ST.push(cyl(s0, s1, 0.0105, 8));
    // case, bezel and the dial, facing along the stem
    const c0 = s1, c1 = s1.clone().addScaledVector(g, 0.034);
    PO.push(cyl(c0, c1, 0.047, seg));
    const bezel = new TorusGeometry(0.047, 0.0048, 8, o.coarse ? 18 : 28);
    bezel.applyMatrix4(new Matrix4().compose(c1, new Quaternion().setFromUnitVectors(V(0, 0, 1), g), V(1, 1, 1)));
    ST.push(strip(bezel));
    const face = new CircleGeometry(0.0425, o.coarse ? 20 : 32);
    face.applyMatrix4(new Matrix4().compose(c1.clone().addScaledVector(g, 0.0004), new Quaternion().setFromUnitVectors(V(0, 0, 1), g), V(1, 1, 1)));
    faceGeo = face;
  }
  // up to the bend and back to the wall
  const rb = 0.12;
  const kBend = k + 0.03;
  P.push(cyl(yAt(k), yAt(kBend), rd, seg, true));
  const b0 = yAt(kBend), back = V(0, 0, -1);
  P.push(bend(b0, dd, back, rb, rd, o.coarse ? 10 : 16));
  const b1 = bendEnd(b0, dd, back, rb);
  const wall = V(b1.x, b1.y, o.wallZ);
  flowDischarge.push(dat.clone(), b0.clone(), ...arcPts(b0, dd, back, rb).slice(1), V(b1.x, b1.y, o.wallZ + 0.12));
  P.push(cyl(b1, wall, rd, seg, true));
  // wall penetration: an escutcheon plate and a ring of four screws
  P.push(disc(V(wall.x, wall.y, wall.z + 0.014), back, rd + 0.034, 0.014, seg));
  P.push(cyl(V(wall.x, wall.y, wall.z + 0.1), V(wall.x, wall.y, wall.z + 0.014), rd + 0.016, seg, true));
  P.push(disc(V(wall.x, wall.y, wall.z + 0.1), back, rd + 0.022, 0.012, seg));
  for (const zb of [0.45, 1.2]) BA.push(cyl(V(wall.x, wall.y, wall.z + zb), V(wall.x, wall.y, wall.z + zb + 0.06), rd + 0.003, seg, true));
  ST.push(...heads(V(wall.x, wall.y, wall.z + 0.014), V(0, 0, 1), rd + 0.021, 4, Math.PI / 4, 0.005, 0.007));
  // pipe support: one post with a U-clamp, a base plate with its anchor bolts
  {
    const zs = o.wallZ * 0.52;
    const top = b1.y - rd - 0.03;
    PO.push(cyl(V(b1.x, floor, zs), V(b1.x, top, zs), 0.026, 4));
    PO.push(new BoxGeometry(0.2, 0.012, 0.2).translate(b1.x, floor + 0.006, zs));
    PO.push(new BoxGeometry(0.15, 0.012, 0.08).translate(b1.x, top + 0.006, zs));
    const u = new TorusGeometry(rd + 0.008, 0.0045, 6, 16, Math.PI).rotateZ(Math.PI);
    u.translate(b1.x, b1.y, zs);
    ST.push(strip(u));
    for (const sx of [-1, 1]) ST.push(cyl(V(b1.x + sx * (rd + 0.008), b1.y, zs), V(b1.x + sx * (rd + 0.008), top + 0.026, zs), 0.0045, 6));
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) ST.push(cyl(V(b1.x + sx * 0.07, floor + 0.012, zs + sz * 0.07), V(b1.x + sx * 0.07, floor + 0.03, zs + sz * 0.07), 0.0085, 6));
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
  for (const [id, t] of Object.entries(o.terminals)) {
    const [tx, ty, tz] = t;
    const pts = [V(tx, ty, tz - 0.012), V(tx, ty + 0.012, tz - 0.09), V(tx, ty + 0.002, tz - 0.2), V(tx, ty - 0.1, tz - 0.31), V(tx, ty - 0.27, tz - 0.42), V(tx, ty - 0.43, tz - 0.51), V(tx, ty - 0.5, tz - 0.64), V(tx, floor + 0.082, tz - 0.7)];
    const tube = strip(new TubeGeometry(new CatmullRomCurve3(pts, false, 'centripetal'), o.coarse ? 22 : 40, 0.0135, 8, false));
    const gland = cyl(V(tx, ty, tz), V(tx, ty, tz - 0.034), 0.02, 8);
    const nut = cyl(V(tx, ty, tz - 0.026), V(tx, ty, tz - 0.04), 0.0235, 6);
    const cm = toMesh([tube], conduitM, -2);
    const gm = toMesh([gland, nut], steelM, -2);
    // the floor box: a cast box with a cover plate, the conduit entering from the top
    const fz = tz - 0.7;
    const fb = toMesh([new BoxGeometry(0.15, 0.07, 0.15).translate(tx, floor + 0.035, fz), new BoxGeometry(0.17, 0.012, 0.17).translate(tx, floor + 0.076, fz), cyl(V(tx, floor + 0.082, fz), V(tx, floor + 0.1, fz), 0.02, 8)], boxM, -2);
    for (const m of [cm, gm, fb]) { m.visible = false; m.name = `conduit-${id}`; objects.push(m); variants.push({ key: `motor-${id}`, kind: 'motor', value: id, mesh: m }); }
  }
  {
    const sh: BufferGeometry[] = [];
    for (const x of o.anchors.x) for (const sg of [-1, 1]) {
      sh.push(cyl(V(x, -0.06, sg * o.anchors.z), V(x, 0.02, sg * o.anchors.z), 0.0075, 8), cyl(V(x, 0.0, sg * o.anchors.z), V(x, 0.004, sg * o.anchors.z), 0.0215, 10));
    }
    const m = toMesh(sh, steelM, -2); m.visible = false; m.name = 'anchors-b1'; objects.push(m);
    variants.push({ key: 'base-b1', kind: 'base', value: 'b1', mesh: m });
  }

  const solids: [BufferGeometry[], Material][] = [[P, pipeM], [BA, bandM], [VB, valveM], [ST, steelM], [WH, wheelM], [PO, postM]];
  for (const [list, m] of solids) { if (list.length) objects.push(toMesh(list, m)); }
  const face = new Mesh(faceGeo!, faceM); face.renderOrder = -1; face.frustumCulled = false; objects.push(face); tris += tri(faceGeo!);
  // the bores: the flanges' dark insides are hidden by the pump's own faces; no caps needed elsewhere

  return {
    objects, materials: mats, triangles: tris,
    flowPaths: { suction: flowSuction.map((v) => [v.x, v.y, v.z]), discharge: flowDischarge.map((v) => [v.x, v.y, v.z]) },
    setConfig(choices) {
      for (const v of variants) v.mesh.visible = choices[v.kind] === v.value;
    },
    dispose() {
      for (const ob of objects) (ob as Mesh).geometry?.dispose();
      for (const m of mats) { (m as MeshBasicMaterial).map?.dispose(); m.dispose(); }
    },
  };
}
