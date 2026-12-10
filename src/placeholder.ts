import {
  BoxGeometry, BufferGeometry, CylinderGeometry, ExtrudeGeometry, Group, LatheGeometry, Mesh, MeshStandardMaterial,
  Path, Shape, Vector2,
} from 'three';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Procedural stand-in for the real model: a small planetary gearbox along the Z axis.
 * Every part is a named top-level node whose pivot sits on the axis, so explode and rotation
 * behave exactly like they will with an exported GLB.
 */

const steel = (color: number, roughness = 0.4, metalness = 0.9) =>
  new MeshStandardMaterial({ color, roughness, metalness });

function lathe(profile: [number, number][], segments = 72): BufferGeometry {
  // profile points are [radius, z]; Lathe turns around Y, so tip Y onto Z afterwards.
  const g = new LatheGeometry(profile.map(([r, z]) => new Vector2(r, z)), segments);
  g.rotateX(Math.PI / 2);
  return toCreasedNormals(g, Math.PI / 5);
}

function toothPoints(teeth: number, rRoot: number, rTip: number): Vector2[] {
  const pts: Vector2[] = [];
  const p = (Math.PI * 2) / teeth;
  for (let i = 0; i < teeth; i++) {
    const a = i * p;
    for (const [f, r] of [[0, rRoot], [0.15, rTip], [0.45, rTip], [0.6, rRoot], [0.8, rRoot]] as const) {
      pts.push(new Vector2(Math.cos(a + f * p) * r, Math.sin(a + f * p) * r));
    }
  }
  return pts;
}

function circlePath(r: number): Path {
  const path = new Path();
  path.absarc(0, 0, r, 0, Math.PI * 2, true);
  return path;
}

function extrude(shape: Shape, depth: number): BufferGeometry {
  const g = new ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 48 });
  g.translate(0, 0, -depth / 2);
  return g;
}

function gear(teeth: number, module_: number, thickness: number, bore: number): BufferGeometry {
  const rPitch = (teeth * module_) / 2;
  const shape = new Shape(toothPoints(teeth, rPitch - module_ * 1.1, rPitch + module_ * 0.9));
  shape.holes.push(circlePath(bore));
  return extrude(shape, thickness);
}

function ringGear(teeth: number, module_: number, thickness: number, outer: number): BufferGeometry {
  const rPitch = (teeth * module_) / 2;
  const shape = new Shape();
  shape.absarc(0, 0, outer, 0, Math.PI * 2, false);
  shape.holes.push(new Path(toothPoints(teeth, rPitch + module_ * 1.1, rPitch - module_ * 0.9)));
  return extrude(shape, thickness);
}

function named<T extends Mesh | Group>(obj: T, name: string): T {
  obj.name = name;
  return obj;
}

export function buildPlaceholder(): Group {
  const root = new Group();
  root.name = 'placeholder_gearbox';
  const m = 0.05; // gear module: sun 16 teeth r=0.4, planet 12 teeth r=0.3, ring 40 teeth r=1.0

  // Housing: tube with rear wall, front flange and a bearing boss. Ghostable.
  const housing = named(new Mesh(lathe([
    [0.26, -1.18], [0.42, -1.18], [0.42, -1.0], [1.5, -1.0], [1.5, 0.82], [1.66, 0.82], [1.66, 1.0],
    [1.38, 1.0], [1.38, -0.85], [0.42, -0.85], [0.26, -0.85], [0.26, -1.18],
  ]), steel(0x8b9096, 0.5, 0.8)), 'housing');
  (housing.material as MeshStandardMaterial).side = 2;

  const ring = named(new Mesh(ringGear(40, m, 0.5, 1.38), steel(0x6c7178, 0.45, 0.85)), 'ring_gear');

  const sun = named(new Mesh(gear(16, m, 0.46, 0.15), steel(0xcfd2d6, 0.28, 0.95)), 'sun_gear');

  const shaft = named(new Mesh(lathe([
    [0, -1.9], [0.12, -1.9], [0.12, -1.0], [0.15, -1.0], [0.15, 1.85], [0.12, 1.85], [0.12, 1.9], [0, 1.9],
  ], 40), steel(0xdadde0, 0.22, 0.95)), 'shaft');
  // keyway-ish flat on the shaft end for readability
  const key = new Mesh(new BoxGeometry(0.05, 0.05, 0.5), steel(0xa9adb2));
  key.position.set(0, 0.14, 1.6);
  shaft.add(key);

  // Planet carrier: front plate, three pins, three spinning planet gears.
  const carrier = named(new Group(), 'planet_carrier');
  const plate = new Mesh(lathe([
    [0.2, 0.36], [0.98, 0.36], [0.98, 0.46], [0.46, 0.46], [0.3, 0.7], [0.2, 0.7], [0.2, 0.36],
  ]), steel(0x5a5f67, 0.5, 0.8));
  carrier.add(plate);
  const planetMat = steel(0xb9bdc3, 0.32, 0.92);
  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI * 2) / 3;
    const planet = named(new Group(), `planet_${i + 1}`);
    planet.position.set(Math.cos(a) * 0.7, Math.sin(a) * 0.7, 0);
    planet.add(new Mesh(gear(12, m, 0.42, 0.06), planetMat));
    const pin = new Mesh(new CylinderGeometry(0.06, 0.06, 0.8, 24), steel(0x8f949a));
    pin.rotation.x = Math.PI / 2;
    pin.position.z = 0.2;
    planet.add(pin);
    carrier.add(planet);
  }

  // Front cover with bolts and a seal collar.
  const cover = named(new Group(), 'cover');
  cover.add(new Mesh(lathe([
    [0.2, 1.06], [1.5, 1.06], [1.5, 1.18], [0.34, 1.18], [0.34, 1.3], [0.2, 1.3], [0.2, 1.06],
  ]), steel(0x464a50, 0.55, 0.8)));
  const boltMat = steel(0x9a9ea4, 0.35, 0.9);
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI * 2) / 8 + Math.PI / 8;
    const bolt = new Mesh(new CylinderGeometry(0.075, 0.075, 0.07, 6), boltMat);
    bolt.rotation.x = Math.PI / 2;
    bolt.position.set(Math.cos(a) * 1.27, Math.sin(a) * 1.27, 1.215);
    cover.add(bolt);
  }

  root.add(housing, ring, carrier, sun, shaft, cover);
  return root;
}
