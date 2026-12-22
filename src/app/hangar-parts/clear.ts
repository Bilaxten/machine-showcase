import { BufferAttribute, Box3, Mesh, Vector3, type Material } from 'three';
import type { Stage } from '../../stage';

/** Things that can fade on their own, 4 per uniform vector; 0 is "never fades" (and what a mesh without the attribute reads). */
const MAX = 96;
/** Share of the sight lines to the machine a thing may cover before it goes. It comes back at half of that, after a short wait. */
const SHARE = 0.07, WAIT = 0.9, FADE = 0.16;
/** Corners and middle of the picture: what stands right in front of the lens goes too, whether or not it covers the machine. */
const LENS = [-0.7, 0, 0.7].flatMap((x) => [-0.7, 0, 0.7].map((y) => [x, y]));

/**
 * Keeps the machine in sight in a room. Everything that may come between the camera and the machine is entered with `add`; its triangles are
 * written into a coarse grid, touching ones as one thing (a merged mesh holds many: stairs, cabinets, a pipe run). Each frame sight lines run from the
 * camera to the machine's surface; what they meet fades out whole and is then not drawn at all, so it leaves nothing in the depth buffer either.
 *
 * Drawing: the mesh itself shows only what stands in full (its material never changes), and a second one over the same geometry shows what is on
 * its way in or out, blended and after the machine.
 */
export class ClearView {
  private k = new Float32Array(MAX).fill(1);
  private away = new Float32Array(MAX);
  private share = new Float32Array(MAX).fill(SHARE);
  private hits = new Float32Array(MAX);
  private seen = new Int32Array(MAX);
  private ray = 0;
  private count = 1;
  private grid: Uint8Array;
  private n: [number, number, number];
  private ghosts: { mesh: Mesh; of: Material; items: Set<number> }[] = [];
  private twin = new Map<Material, Material>();
  private p = new Vector3();
  private d = new Vector3();
  private want = 0;
  private last = 0;

  /** @param hall the room's inside @param space where the camera may be (both world space) @param cell size of a grid cell */
  constructor(private hall: Box3, private space: Box3, private cell: number) {
    hall.expandByScalar(cell); // what stands exactly on the floor or at a wall is inside the grid
    const s = hall.getSize(new Vector3()).divideScalar(cell);
    this.n = [Math.ceil(s.x) + 1, Math.ceil(s.y) + 1, Math.ceil(s.z) + 1];
    this.grid = new Uint8Array(this.n[0] * this.n[1] * this.n[2]);
  }

  private at(x: number, y: number, z: number): number {
    const { min } = this.hall, c = this.cell, [nx, ny, nz] = this.n;
    const i = Math.floor((x - min.x) / c), j = Math.floor((y - min.y) / c), k = Math.floor((z - min.z) / c);
    return i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz ? -1 : (k * ny + j) * nx + i;
  }

  /** Enters meshes (already in the scene graph, at their place). `whole`: they fade as one thing; else every connected piece on its own. */
  add(meshes: Mesh[], whole = false, share = SHARE) {
    const cells: number[] = [], { grid } = this, NEW = 255, a = new Vector3(), b = new Vector3(), c = new Vector3(), step = this.cell * 0.7;
    const mark = (x: number, y: number, z: number) => { const i = this.at(x, y, z); if (i >= 0 && grid[i] !== NEW) { grid[i] = NEW; cells.push(i); } };
    for (const m of meshes) {
      m.updateWorldMatrix(true, false);
      const pos = m.geometry.getAttribute('position'), ix = m.geometry.index, count = ix ? ix.count : pos.count;
      for (let t = 0; t < count; t += 3) {
        let q = [a, b, c].map((v, i) => v.fromBufferAttribute(pos, ix ? ix.getX(t + i) : t + i).applyMatrix4(m.matrixWorld));
        // start at the corner across from the longest side: a long thin triangle then takes few samples
        const l = [q[1].distanceTo(q[2]), q[2].distanceTo(q[0]), q[0].distanceTo(q[1])], f = l.indexOf(Math.max(...l));
        q = [q[f], q[(f + 1) % 3], q[(f + 2) % 3]];
        const nu = Math.ceil(q[0].distanceTo(q[1]) / step) || 1, nv = Math.ceil(q[0].distanceTo(q[2]) / step) || 1;
        for (let i = 0; i <= nu; i++) for (let j = 0, u = i / nu; j <= Math.ceil(nv * (1 - u)); j++) {
          const v = Math.min(1 - u, j / nv), w = 1 - u - v;
          mark(q[0].x * w + q[1].x * u + q[2].x * v, q[0].y * w + q[1].y * u + q[2].y * v, q[0].z * w + q[1].z * u + q[2].z * v);
        }
      }
    }
    // connected cells are one thing; the largest get the numbers
    const things: number[][] = [], [nx, ny] = this.n;
    if (whole) things.push(cells);
    else for (const start of cells) {
      if (grid[start] !== NEW) continue;
      const thing = [start]; grid[start] = 0;
      for (let q = 0; q < thing.length; q++) for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const i = thing[q] + dx + (dy + dz * ny) * nx;
        if (grid[i] === NEW) { grid[i] = 0; thing.push(i); }
      }
      things.push(thing);
    }
    for (const t of things.sort((x, y) => y.length - x.length)) {
      const id = this.count < MAX ? this.count++ : 0;
      this.share[id] = share;
      for (const i of t) grid[i] = id;
    }
    for (const m of meshes) {
      const pos = m.geometry.getAttribute('position'), id = new Float32Array(pos.count), items = new Set<number>();
      for (let i = 0; i < pos.count; i++) { a.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld); items.add(id[i] = grid[this.at(a.x, a.y, a.z)] ?? 0); }
      m.geometry.setAttribute('aItem', new BufferAttribute(id, 1));
      const of = m.material as Material, g = new Mesh(m.geometry, this.twinOf(of));
      g.renderOrder = 40; g.frustumCulled = false; g.visible = false;
      m.add(g);
      this.ghosts.push({ mesh: g, of, items });
    }
  }

  private twinOf(m: Material): Material {
    let g = this.twin.get(m);
    if (g) return g;
    g = m.clone();
    g.transparent = g.forceSinglePass = true;
    const before = m.onBeforeCompile, key = m.customProgramCacheKey();
    for (const [mat, ghost] of [[m, 0], [g, 1]] as const) {
      mat.onBeforeCompile = (s, r) => {
        before.call(mat, s, r);
        s.uniforms.uItem = { value: this.k }; s.uniforms.uGhost = { value: ghost };
        s.vertexShader = `attribute float aItem; uniform vec4 uItem[${MAX / 4}]; uniform float uGhost; varying float vItem;\n` + s.vertexShader.replace('#include <project_vertex>',
          '#include <project_vertex>\n int it = int(aItem + 0.5); float ik = uItem[it / 4][it % 4]; vItem = uGhost > 0.5 ? ik : 1.0;\n if (uGhost > 0.5 ? ik <= 0.0 || ik >= 1.0 : ik < 1.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);');
        s.fragmentShader = 'varying float vItem;\n' + s.fragmentShader.replace('#include <dithering_fragment>', 'gl_FragColor.a *= vItem;\n#include <dithering_fragment>');
      };
      mat.customProgramCacheKey = () => `${key}-item`;
    }
    this.twin.set(m, g);
    return g;
  }

  /** Counts every thing between `from` and `to` once; the last cells before `to` are the machine's own mounts and flanges. */
  private look(from: Vector3, to: Vector3, spare: number, by: number) {
    const d = this.d.copy(to).sub(from), len = d.length(), step = this.cell * 0.6, n = Math.floor((len - spare) / step), id = ++this.ray;
    d.multiplyScalar(step / len);
    let { x, y, z } = from;
    for (let i = 0; i < n; i++, x += d.x, y += d.y, z += d.z) {
      const it = this.grid[this.at(x, y, z)];
      if (it && this.seen[it] !== id) { this.seen[it] = id; this.hits[it] += by; }
    }
  }

  /** One frame: `amount` is the explode amount; `dt` 0 or a hidden room: everything takes its place at once. */
  step(dt: number, stage: Stage, amount: number) {
    const { camera } = stage, eye = camera.position, all = stage.surfaceAt!(Math.round(amount * 10) / 10), { hits, k, away, share, p } = this;
    const every = Math.max(1, Math.floor(all.length / 400)), pts: Vector3[] = [];
    for (let i = 0; i < all.length; i += every) { p.copy(all[i]).project(camera); if (Math.abs(p.x) < 1 && Math.abs(p.y) < 1 && p.z < 1) pts.push(all[i]); }
    hits.fill(0);
    const use = Math.max(1, Math.floor(pts.length / 130)), n = Math.ceil(pts.length / use);
    for (let i = 0; i < pts.length; i += use) this.look(eye, pts[i], this.cell * 2, 1 / n);
    for (const [x, y] of LENS) this.look(eye, p.set(x, y, 0.5).unproject(camera).sub(eye).setLength(this.cell * 6).add(eye), 0, 1);
    for (let i = 1; i < this.count; i++) {
      if (hits[i] > share[i]) away[i] = WAIT;
      else if (hits[i] < share[i] / 2) away[i] -= dt;
      const to = away[i] > 0 ? 0 : 1, by = dt ? dt / FADE : 1;
      k[i] = Math.min(1, Math.max(0, k[i] + (to ? by : -by)));
    }
    for (const g of this.ghosts) {
      g.mesh.visible = false;
      for (const i of g.items) if (k[i] > 0 && k[i] < 1) g.mesh.visible = true;
      (g.mesh.material as Material).opacity = g.of.opacity;
    }
  }

  /** Keeps the camera inside the room: it slides in along its own line of sight where a wall, the roof or the floor is nearer, and out again after it. */
  hold = (cam: Vector3, tgt: Vector3) => {
    const d = this.d.copy(cam).sub(tgt), r = d.length(), { min, max } = this.space;
    let far = Infinity;
    for (const a of ['x', 'y', 'z'] as const) if (d[a]) far = Math.min(far, Math.max(0.2, ((d[a] > 0 ? max : min)[a] - tgt[a]) * r / d[a]));
    // `want`: the distance the visitor had before a wall shortened it; zooming in from there starts anew
    this.want = this.last && r > this.last * 0.999 ? Math.max(this.want, r) : r;
    const to = Math.min(this.want, far);
    this.last = to < this.want ? to : 0;
    if (Math.abs(to - r) > 1e-5) cam.copy(tgt).addScaledVector(d, to / r);
  };

  dispose() { for (const m of this.twin.values()) m.dispose(); }
}
