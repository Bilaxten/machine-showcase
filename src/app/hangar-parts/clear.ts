import { BufferAttribute, Box3, Matrix4, Mesh, Vector3, type Material } from 'three';
import type { Stage } from '../../stage';

/** Things that can fade on their own, 4 per uniform vector; 0 is "never fades" (and what a mesh without the attribute reads). */
const MAX = 96;
/** Share of the sight lines to the machine a thing may cover before it goes. It comes back at half of that, after a short wait. */
const SHARE = 0.07, WAIT = 0.9, FADE = 0.16;
/** Corners and middle of the picture: what stands right in front of the lens goes too, whether or not it covers the machine. */
const LENS = [-0.7, 0, 0.7].flatMap((x) => [-0.7, 0, 0.7].map((y) => [x, y]));

/**
 * Keeps the machine in sight in a room. Everything that may come between the camera and the machine is entered with `add`; its triangles are
 * written into a coarse grid, touching ones as one thing (a merged mesh holds many: stairs, cabinets, a pipe run). While the view changes, sight lines run from
 * the camera to the machine's surface, a third of them each frame; what they meet fades out whole and is then not drawn at all, so it leaves nothing in the depth buffer either.
 *
 * Drawing: the mesh itself shows only what stands in full (its material never changes), and a second one over the same geometry shows what is on
 * its way in or out, blended and after the machine.
 */
export class ClearView {
  private k = new Float32Array(MAX).fill(1);
  private away = new Float32Array(MAX);
  private share = new Float32Array(MAX).fill(SHARE);
  /** Hits of the last three frames, a third of the sight lines each. */
  private hits = [0, 1, 2].map(() => new Float32Array(MAX));
  private turn = 0;
  /** The view the hits belong to, and for how many more frames lines run after it came to rest. */
  private view = new Matrix4();
  private seenFor = '';
  private left = 3;
  private m = new Matrix4();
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
    this.follow(m, g);
    this.twin.set(m, g);
    return g;
  }

  /** Vertices know their thing (`aItem`): `m` shows what stands in full, `g` what is on its way; a `soft` material (a shadow, blended anyway) takes the thing's opacity. */
  private follow(m: Material, g: Material, soft = false) {
    const before = m.onBeforeCompile, key = m.customProgramCacheKey();
    for (const [mat, ghost] of soft ? [[m, 2] as const] : [[m, 0], [g, 1]] as const) {
      mat.onBeforeCompile = (s, r) => {
        before.call(mat, s, r);
        s.uniforms.uItem = { value: this.k }; s.uniforms.uGhost = { value: ghost };
        s.vertexShader = `attribute float aItem; uniform vec4 uItem[${MAX / 4}]; uniform float uGhost; varying float vItem;\n` + s.vertexShader.replace('#include <project_vertex>',
          '#include <project_vertex>\n int it = int(aItem + 0.5); float ik = uItem[it / 4][it % 4]; vItem = uGhost > 0.5 ? ik : 1.0;\n if (uGhost > 1.5 ? ik <= 0.0 : uGhost > 0.5 ? ik <= 0.0 || ik >= 1.0 : ik < 1.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);');
        s.fragmentShader = 'varying float vItem;\n' + s.fragmentShader.replace('#include <dithering_fragment>', 'gl_FragColor.a *= vItem;\n#include <dithering_fragment>');
      };
      mat.customProgramCacheKey = () => `${key}-item`;
    }
  }

  private idOf = (m: Mesh) => (m.geometry.getAttribute('aItem') as BufferAttribute).getX(0);

  /** How far a mesh entered as a whole is there (0-1), for what else shows it: its image in the floor. */
  amount(of: Mesh): number { return this.k[this.idOf(of)]; }

  /** Painted shadows on the floor fade with what throws them, entered before: `of`, or for each square (four points) the lowest thing that stands over it. */
  shade(mesh: Mesh, of?: Mesh) {
    mesh.updateWorldMatrix(true, false);
    const pos = mesh.geometry.getAttribute('position'), id = new Float32Array(pos.count).fill(of ? this.idOf(of) : 0), box = new Box3(), v = new Vector3(), c = this.cell;
    if (!of) for (let q = 0; q < pos.count; q += 4) {
      box.makeEmpty();
      for (let i = q; i < q + 4; i++) box.expandByPoint(v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld));
      box.expandByVector(v.set((box.min.x - box.max.x) / 5, 0, (box.min.z - box.max.z) / 5)); // the rim is only blur
      let it = 0;
      for (let y = box.min.y; !it && y < this.hall.max.y; y += c) for (let x = box.min.x; !it && x <= box.max.x; x += c) for (let z = box.min.z; !it && z <= box.max.z; z += c) it = this.grid[this.at(x, y, z)] || 0;
      id.fill(it, q, q + 4);
    }
    mesh.geometry.setAttribute('aItem', new BufferAttribute(id, 1));
    this.follow(mesh.material as Material, mesh.material as Material, true);
  }

  /** Counts every thing between `from` and `to` once; the last cells before `to` are the machine's own mounts and flanges. */
  private look(from: Vector3, to: Vector3, spare: number, by: number, hits: Float32Array) {
    const { grid, seen, n: [nx, ny, nz], hall: { min } } = this, c = 1 / this.cell, row = nx * ny, id = ++this.ray;
    let dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
    const len = Math.sqrt(dx * dx + dy * dy + dz * dz), step = this.cell * 0.6, k = (step / len) * c;
    // in cells from here on; what lies outside the grid is empty
    let x = (from.x - min.x) * c, y = (from.y - min.y) * c, z = (from.z - min.z) * c;
    dx *= k; dy *= k; dz *= k;
    for (let i = Math.floor((len - spare) / step); i > 0; i--, x += dx, y += dy, z += dz) {
      if (x < 0 || y < 0 || z < 0 || x >= nx || y >= ny || z >= nz) continue;
      const it = grid[(z | 0) * row + (y | 0) * nx + (x | 0)];
      if (it !== 0 && seen[it] !== id) { seen[it] = id; hits[it] += by; }
    }
  }

  /** A third of the sight lines from where the camera is now. */
  private cast(stage: Stage, all: Vector3[]) {
    const t = this.turn = (this.turn + 1) % 3, { camera } = stage, eye = camera.position, hits = this.hits[t], { p } = this, m = this.view.elements, pts: Vector3[] = [];
    hits.fill(0);
    const every = Math.max(1, Math.floor(all.length / 400));
    for (let i = t * every; i < all.length; i += 3 * every) {
      const { x, y, z } = all[i], w = m[3] * x + m[7] * y + m[11] * z + m[15];
      if (w > 0 && Math.abs(m[0] * x + m[4] * y + m[8] * z + m[12]) < w && Math.abs(m[1] * x + m[5] * y + m[9] * z + m[13]) < w) pts.push(all[i]);
    }
    const use = Math.max(1, Math.floor(pts.length / 43)), n = Math.ceil(pts.length / use) * 3;
    for (let i = 0; i < pts.length; i += use) this.look(eye, pts[i], this.cell * 2, 1 / n, hits);
    for (let i = t; i < LENS.length; i += 3) this.look(eye, p.set(LENS[i][0], LENS[i][1], 0.5).unproject(camera).sub(eye).setLength(this.cell * 6).add(eye), 0, 1, hits);
  }

  /** One frame: `amount` is the explode amount; `dt` 0 or a hidden room: everything takes its place at once. */
  step(dt: number, stage: Stage, amount: number) {
    const { camera } = stage, at = Math.round(amount * 10) / 10, all = stage.surfaceAt!(at), { k, away, share } = this, [h0, h1, h2] = this.hits;
    const key = `${at}|${all.length}`;
    this.m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse.copy(camera.matrixWorld.compose(camera.position, camera.quaternion, camera.scale)).invert());
    if (!dt || key !== this.seenFor || !this.m.equals(this.view)) { this.left = 3; this.seenFor = key; this.view.copy(this.m); }
    for (; this.left > 0; this.left--) { this.cast(stage, all); if (dt) { this.left--; break; } }
    let moved = !dt;
    for (let i = 1; i < this.count; i++) {
      const hit = h0[i] + h1[i] + h2[i], was = k[i];
      if (hit > share[i]) away[i] = WAIT;
      else if (hit < share[i] / 2) away[i] -= dt;
      const to = away[i] > 0 ? 0 : 1, by = dt ? dt / FADE : 1;
      if (was === to) continue;
      k[i] = Math.min(1, Math.max(0, was + (to ? by : -by)));
      moved = true;
    }
    for (const g of this.ghosts) {
      (g.mesh.material as Material).opacity = g.of.opacity;
      if (!moved) continue;
      g.mesh.visible = false;
      for (const i of g.items) if (k[i] > 0 && k[i] < 1) g.mesh.visible = true;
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
