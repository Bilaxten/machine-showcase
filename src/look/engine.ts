import { Mesh, type BufferGeometry, type Material, type Object3D } from 'three';
import { addCut, CUT } from './cut';

/**
 * The turbofan's file already holds its shapes, colours and the names of its surfaces (scripts/model/turbofan). What is added here needs
 * code: the coloured faces of the cutaway, whose outlines travel as `extras.cuts` on the part nodes.
 */
interface CutDef { c: keyof typeof CUT; k: number; a: number[]; b: number[] }

/** Large polished shells of revolution and how far each leans back per unit of height (`rake` in scripts/model/turbofan/engine.mjs). */
const SMOOTH: Record<string, number> = { inlet_lip: 0.045, fan_cowl: 0, fan_cowl_far: 0, spinner_cone: 0, core_nozzle: 0, exhaust_plug: 0 };

/** Normals travel in 8 bits, which ripples a mirror finish. All points of one ring share a slope, so its mean over the ring is exact again. */
function smoothRings(g: BufferGeometry, lean: number): void {
  const P = g.attributes.position, N = g.attributes.normal, n = P.count, at = new Int32Array(n).fill(-1), rings = new Map<number, number>(), sum: number[] = [], C = new Float32Array(n), S = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const y = P.getY(i), z = P.getZ(i), r = Math.sqrt(y * y + z * z);
    if (r < 0.01) continue;
    const c = (C[i] = y / r), s = (S[i] = z / r), nx = N.getX(i), nr = (N.getY(i) - lean * nx) * c + N.getZ(i) * s;
    const k = ((Math.round((P.getX(i) + lean * y) * 250) + 8192) * 4096 + Math.round(r * 250)) * 16 + Math.round(Math.atan2(nr, nx) * 2) + 7; // the last number keeps the two sides of a sharp edge apart
    let j = rings.get(k);
    if (j === undefined) { rings.set(k, (j = sum.length)); sum.push(0, 0); }
    sum[j] += nx; sum[j + 1] += nr; at[i] = j;
  }
  for (let i = 0; i < n; i++) {
    const j = at[i];
    if (j < 0) continue;
    const l = Math.hypot(sum[j], sum[j + 1]) || 1, nx = sum[j] / l, nr = sum[j + 1] / l, ny = nr * C[i] + lean * nx, nz = nr * S[i], q = Math.sqrt(nx * nx + ny * ny + nz * nz);
    N.setXYZ(i, nx / q, ny / q, nz / q);
  }
}

const SHELLS = ['cowl', 'coreCowl', 'lip', 'nozzle', 'plug'];

export function engineLook(root: Object3D): void {
  root.traverse((o) => {
    const m = o as Mesh;
    if (m.isMesh && m.name in SMOOTH) smoothRings(m.geometry, SMOOTH[m.name]);
    // the inner parts fade as one layer; the big outer shells need their back faces drawn first, or single far-side pixels shine through the near side
    if (m.isMesh) (m.material as Material).forceSinglePass = !SHELLS.includes((m.material as Material).name);
  });
  for (const node of root.children.flatMap((c) => [c, ...c.children])) {
    const cuts = node.userData.cuts as CutDef[] | undefined;
    if (cuts) for (const color of new Set(cuts.map((c) => c.c))) addCut(node, cuts.filter((c) => c.c === color), CUT[color]);
  }
}
