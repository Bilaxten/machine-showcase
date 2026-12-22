import { Group, Mesh, MeshStandardMaterial, Vector3, type BufferGeometry } from 'three';
import { fogify } from './fog';
import { beam, merge, shade } from './shared';

/** A cradle of the maintenance stand: the part it carries, where it touches (x and radius of the assembled part), how wide its saddle is. */
export interface PostDef { part: string; x: number; radius: number; width: number }

/**
 * What carries the opened engine. While it hangs under the wing without its cowls: two mounts from the pylon down to the fan case and the
 * turbine case. When it comes apart: a floor stand, two rails with one saddle per heavy part, which rides along with its part.
 * Units and axes of the hangar group (x along the engine, y from the floor). About 1,100 triangles, two draw calls and one per saddle.
 */
export function buildCradle(o: { cx: number; yc: number; posts: PostDef[]; hangers: { x: number; radius: number }[]; foot: (x: number) => number; rail: [number, number] }) {
  const { cx, yc } = o, group = new Group(), v = (x: number, y: number, z: number) => new Vector3(x, y, z);
  group.name = 'hangar-cradle';
  const mat = () => fogify(new MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.25, envMapIntensity: 0.6, transparent: true }));
  const add = (list: BufferGeometry[], m: MeshStandardMaterial) => { const q = new Mesh(merge(list), m); q.renderOrder = -2; q.frustumCulled = false; group.add(q); return q; };
  const STEEL: [number, number, number] = [0.20, 0.215, 0.235], PAINT: [number, number, number] = [0.42, 0.27, 0.05], PAD: [number, number, number] = [0.05, 0.052, 0.056];

  // the mounts under the pylon
  const hangMat = mat(), H: BufferGeometry[] = [];
  for (const h of o.hangers) {
    const x = h.x - cx, r = h.radius, top = yc + o.foot(x) - 0.2, a = 24 * Math.PI / 180;
    for (const s of [1, -1]) H.push(shade(beam(v(x, yc + r * Math.cos(a) - 0.02, s * r * Math.sin(a)), v(x, top, s * 0.07), 0.09, 0.11), STEEL));
    H.push(shade(beam(v(x, yc + r - 0.02, 0), v(x, top, 0), 0.12, 0.14), STEEL), shade(beam(v(x - 0.16, top, 0), v(x + 0.16, top, 0), 0.26, 0.2), STEEL));
  }
  const hang = add(H, hangMat);

  // the stand: rails with cross members, saddles on uprights
  const standMat = mat(), Z = 1.25, [x0, x1] = o.rail.map((x) => x - cx), S: BufferGeometry[] = [], n = 7;
  for (const s of [1, -1]) S.push(shade(beam(v(x0, 0.3, s * Z), v(x1, 0.3, s * Z), 0.16, 0.2), STEEL));
  for (let k = 0; k < n; k++) {
    const x = x0 + 0.5 + ((x1 - x0 - 1) * k) / (n - 1);
    S.push(shade(beam(v(x, 0.27, -Z), v(x, 0.27, Z), 0.12, 0.12), STEEL));
    for (const s of [1, -1]) S.push(shade(beam(v(x - 0.12, 0.1, s * Z), v(x + 0.12, 0.1, s * Z), 0.09, 0.2), PAD));
  }
  const rails = add(S, standMat);
  const posts = o.posts.map((p) => {
    const L: BufferGeometry[] = [], w = p.width, r = p.radius, A = Math.min(0.62, 0.95 / r), N = 6, at = (k: number, q: number) => { const a = -A + (2 * A * k) / N; return v(0, yc - q * Math.cos(a), q * Math.sin(a)); };
    for (let k = 0; k < N; k++) {
      L.push(shade(beam(at(k - 0.04, r + 0.03), at(k + 1.04, r + 0.03), w, 0.06), PAD), shade(beam(at(k - 0.04, r + 0.12), at(k + 1.04, r + 0.12), w * 0.8, 0.12), PAINT));
    }
    for (const s of [1, -1]) {
      const end = at(s > 0 ? N : 0, r + 0.12);
      L.push(shade(beam(v(0, 0.36, s * Z), end, 0.13, 0.13), PAINT), shade(beam(v(-0.3, 0.42, s * Z), v(0.3, 0.42, s * Z), 0.22, 0.08), PAINT));
    }
    const low = at(N / 2, r + 0.16), tie = Math.min(low.y - 0.06, 0.36 + (low.y - 0.36) * 0.55);
    if (low.y > 0.9) L.push(shade(beam(v(0, 0.36, 0), low, 0.12, 0.12), PAINT));
    if (tie > 0.6) L.push(shade(beam(v(0, tie, -Z * 0.8), v(0, tie, Z * 0.8), 0.08, 0.08), PAINT));
    return { def: p, mesh: add(L, standMat) };
  });
  const parts = [hang, rails, ...posts.map((p) => p.mesh)];
  return {
    group, materials: [hangMat, standMat],
    /** hang: the mounts (0-1); stand: the floor stand (0-1); at(part): how far the part has moved along x, or undefined while it is hidden. */
    set(fade: (m: MeshStandardMaterial, v: number) => void, hangK: number, standK: number, at: (part: string) => number | undefined) {
      fade(hangMat, hangK); fade(standMat, standK);
      hang.visible = hangK > 0.004; rails.visible = standK > 0.004;
      for (const p of posts) { const d = standK > 0.004 ? at(p.def.part) : undefined; p.mesh.visible = d !== undefined; if (d !== undefined) p.mesh.position.x = p.def.x - cx + d; }
    },
    dispose() { for (const m of parts) m.geometry.dispose(); hangMat.dispose(); standMat.dispose(); },
  };
}
