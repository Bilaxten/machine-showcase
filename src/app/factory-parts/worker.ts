import { BoxGeometry, BufferGeometry, CylinderGeometry, Float32BufferAttribute, Matrix4, Quaternion, SphereGeometry, Vector3 } from 'three';
import { merge } from '../hangar-parts/shared';

/**
 * The scale figure of the Factory: a plant worker in a hard hat taking notes on a clipboard. Procedural (smooth capsules and spheres joined at
 * the joints, vertex colours, no texture), facing +z with the feet on y = 0, about 1.8 m with the hat. Colours stay desaturated so the figure
 * never fights the blue pump; the hard hat is the one safety-yellow accent.
 */
type RGB = [number, number, number];

const paint = (g: BufferGeometry, c: RGB): BufferGeometry => {
  const n = g.getAttribute('position').count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c[0]; a[i * 3 + 1] = c[1]; a[i * 3 + 2] = c[2]; }
  g.setAttribute('color', new Float32BufferAttribute(a, 3));
  g.deleteAttribute('uv');
  return g;
};

const UP = new Vector3(0, 1, 0);
const V = (x: number, y: number, z: number) => new Vector3(x, y, z);

/** A tapered round limb from a to b (radius ra at a, rb at b). */
function limb(a: Vector3, b: Vector3, ra: number, rb: number, c: RGB): BufferGeometry {
  const d = b.clone().sub(a), len = d.length();
  const g = new CylinderGeometry(rb, ra, len, 14, 1, false);
  g.applyMatrix4(new Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), new Quaternion().setFromUnitVectors(UP, d.normalize()), V(1, 1, 1)));
  return paint(g, c);
}

const ball = (p: Vector3, r: number, c: RGB, s: [number, number, number] = [1, 1, 1]): BufferGeometry => {
  const g = new SphereGeometry(r, 16, 12);
  g.scale(s[0], s[1], s[2]);
  g.translate(p.x, p.y, p.z);
  return paint(g, c);
};

export function buildWorker(): BufferGeometry {
  // vertex colours are linear: these are darker than they look
  const trousers: RGB = [0.07, 0.085, 0.11], jacket: RGB = [0.16, 0.19, 0.21], skin: RGB = [0.3, 0.2, 0.15], boot: RGB = [0.04, 0.04, 0.045];
  const hat: RGB = [0.85, 0.5, 0.02], board: RGB = [0.07, 0.065, 0.06], paper: RGB = [0.9, 0.9, 0.86];
  const parts: BufferGeometry[] = [];

  for (const s of [-1, 1]) {
    // legs: a slight knee bend (the knee leads), boots
    const hip = V(s * 0.09, 0.93, 0), knee = V(s * 0.095, 0.5, 0.035), ankle = V(s * 0.095, 0.085, -0.005);
    parts.push(limb(hip, knee, 0.078, 0.06, trousers), ball(knee, 0.06, trousers), limb(knee, ankle, 0.058, 0.044, trousers));
    const sole = new BoxGeometry(0.105, 0.075, 0.27); sole.translate(s * 0.095, 0.04, 0.05);
    parts.push(paint(sole, boot), ball(V(s * 0.095, 0.075, 0.17), 0.05, boot, [1, 0.8, 1]));
  }
  parts.push(ball(V(0, 0.95, 0), 0.17, trousers, [1, 0.68, 0.64]));

  // torso: a tapered jacket, shoulders wider than the waist
  const torso = new CylinderGeometry(0.19, 0.155, 0.5, 22, 1);
  torso.scale(1.12, 1, 0.68); torso.translate(0, 1.2, 0);
  parts.push(paint(torso, jacket), ball(V(0, 1.45, 0), 0.19, jacket, [1.08, 0.36, 0.66]), ball(V(0, 0.96, 0), 0.158, jacket, [1.1, 0.35, 0.68]));

  // neck and head
  parts.push(limb(V(0, 1.45, 0), V(0, 1.56, 0.005), 0.052, 0.048, skin));
  parts.push(ball(V(0, 1.63, 0.01), 0.095, skin, [0.88, 1.1, 1.0]));
  parts.push(ball(V(0, 1.615, 0.1), 0.017, skin)); // nose
  for (const s of [-1, 1]) parts.push(ball(V(s * 0.083, 1.625, 0.0), 0.02, skin, [0.5, 1, 0.8]));

  // hard hat: dome, brim (longer at the front), one ridge
  const dome = new SphereGeometry(0.118, 22, 12, 0, Math.PI * 2, 0, Math.PI / 2);
  dome.scale(1, 0.86, 1.1); dome.translate(0, 1.665, 0.005);
  const brim = new CylinderGeometry(0.128, 0.128, 0.012, 24); brim.scale(1, 1, 1.22); brim.translate(0, 1.668, 0.03);
  const ridge = new BoxGeometry(0.022, 0.014, 0.2); ridge.translate(0, 1.762, 0.005);
  parts.push(paint(dome, hat), paint(brim, hat), paint(ridge, hat));

  // left arm hangs; right arm bent at the elbow, holding the clipboard against the chest
  parts.push(ball(V(-0.205, 1.41, 0), 0.062, jacket), limb(V(-0.205, 1.41, 0), V(-0.235, 1.13, 0.02), 0.056, 0.045, jacket), ball(V(-0.235, 1.13, 0.02), 0.046, jacket), limb(V(-0.235, 1.13, 0.02), V(-0.215, 0.89, 0.07), 0.044, 0.036, jacket), ball(V(-0.213, 0.86, 0.075), 0.038, skin, [0.8, 1.1, 0.9]));
  const sh = V(0.205, 1.41, 0), el = V(0.245, 1.14, 0.05), hand = V(0.07, 1.2, 0.27);
  parts.push(ball(sh, 0.062, jacket), limb(sh, el, 0.056, 0.045, jacket), ball(el, 0.046, jacket), limb(el, hand, 0.044, 0.036, jacket), ball(hand, 0.038, skin));
  const cb = new BoxGeometry(0.24, 0.32, 0.016); cb.rotateX(-0.28); cb.translate(0.0, 1.24, 0.285);
  const pp = new BoxGeometry(0.205, 0.27, 0.006); pp.rotateX(-0.28); pp.translate(0.0, 1.245, 0.296);
  parts.push(paint(cb, board), paint(pp, paper));

  return merge(parts.map((g) => (g.index ? g.toNonIndexed() : g))); // normals as built: smooth on the round parts, flat on the boxes
}
