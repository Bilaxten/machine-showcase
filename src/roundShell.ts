import { BufferAttribute, BufferGeometry, Matrix3, Mesh, Object3D, Vector3 } from 'three';

/**
 * Rounds the engine's outer shell after it is loaded. The nacelle is the biggest thing on screen and its source meshes have few segments
 * round it and only a few rings along it, so a close view showed straight facets on the outline. Each triangle is split in four (`levels`
 * times) and every new point is put on the curve the vertex normals describe (the edge rule of PN triangles) instead of on the straight
 * edge. Nothing is downloaded for it, the original points stay where they are (anchors and dimensions do not move) and the normals of the
 * new points are the normalised sum of the two ends, so smooth stays smooth and a hard edge (the normals are split there) stays hard.
 *
 * No cracks: the offset of an edge's new point is the average over every triangle that has this edge, in any of the listed meshes. The
 * ends are matched by position with a tolerance (the parts are quantised separately, so the same corner differs by a few tenths of a
 * millimetre between two parts), so both sides of a seam between two parts, and the two copies of a vertex split by a hard edge, get
 * the same point. A mesh without normals (the thin bands, flat-shaded) lies on the shell: its normal is straight out from the engine's
 * axis (along x, through the middle of the listed meshes), which rounds it round the ring and leaves it straight along the engine.
 * It keeps having no normals, so it is still shaded flat, now by smaller facets.
 */
const WELD = 1.5e-3;  // scene units (metres): ends closer than this are one point; the shortest edge is 9 mm, the part-to-part mismatch 0.4 mm
const FOLD = 0.5;     // the normals at the two ends of an edge more than 60 degrees apart: a fold, not a curve, that side stays straight

interface Part { levels: number; mesh: Mesh; p: number[]; n: number[]; cid: number[]; idx: Uint32Array; hasN: boolean }

const DENSE = 1000; // a mesh with this many triangles is already dense round the ring: one level less (the lip, 2048 triangles)
const idxLen = (src: ArrayLike<number> | undefined, count: number) => (src ? src.length : count) / 3;

/** Open-addressing table of integer pairs (a <= b) to slot numbers 0, 1, 2 ... in order of first sight. */
function pairTable(maxPairs: number) {
  let size = 16;
  while (size < maxPairs * 2) size <<= 1;
  const mask = size - 1, ka = new Int32Array(size).fill(-1), kb = new Int32Array(size), val = new Int32Array(size);
  let count = 0;
  return {
    slot(a: number, b: number): number {
      let h = (Math.imul(a, 73856093) ^ Math.imul(b, 19349663)) >>> 0;
      h = (h ^ (h >>> 15)) & mask;
      for (;;) {
        if (ka[h] < 0) { ka[h] = a; kb[h] = b; val[h] = count; return count++; }
        if (ka[h] === a && kb[h] === b) return val[h];
        h = (h + 1) & mask;
      }
    },
    get count() { return count; },
  };
}

export function roundShell(root: Object3D, names: readonly string[], levels: number): void {
  if (levels < 1 || !names.length) return;
  root.updateMatrixWorld(true);
  const want = new Set(names), found: Mesh[] = [], seenGeo = new Map<BufferGeometry, number>();
  root.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh || !want.has(mesh.name)) return;
    seenGeo.set(mesh.geometry, (seenGeo.get(mesh.geometry) ?? 0) + 1);
    found.push(mesh);
  });
  const v = new Vector3(), nm = new Matrix3(), parts: Part[] = [];
  // the shell's axis: along x through the middle of the meshes that have normals
  let y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const mesh of found) {
    const g = mesh.geometry, pos = g.getAttribute('position');
    // only plain position (+ normal) triangle meshes of one material, not shared with another mesh
    if (!pos || g.groups.length > 1 || seenGeo.get(g)! > 1 || Object.keys(g.attributes).some((k) => k !== 'position' && k !== 'normal') || g.morphAttributes.position) { console.warn(`roundShell: skipped ${mesh.name}`); continue; }
    const nor = g.getAttribute('normal'), p: number[] = [], n: number[] = [];
    nm.getNormalMatrix(mesh.matrixWorld);
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      p.push(v.x, v.y, v.z);
      if (nor) {
        y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y); z0 = Math.min(z0, v.z); z1 = Math.max(z1, v.z);
        v.fromBufferAttribute(nor, i).applyMatrix3(nm).normalize();
        n.push(v.x, v.y, v.z);
      }
    }
    const src = g.index?.array;
    parts.push({ levels: levels - (idxLen(src, pos.count) >= DENSE ? 1 : 0), mesh, p, n, cid: [], idx: src ? Uint32Array.from(src) : Uint32Array.from({ length: pos.count }, (_, i) => i), hasN: !!nor });
  }
  if (!parts.length) return;
  const cy = (y0 + y1) / 2, cz = (z0 + z1) / 2;
  for (const w of parts) {
    if (w.hasN) continue;
    for (let i = 0; i < w.p.length; i += 3) {
      v.set(0, w.p[i + 1] - cy, w.p[i + 2] - cz).normalize();
      w.n.push(v.x, v.y, v.z);
    }
  }

  // one id per point in space, across all the meshes: a grid with cells of twice the weld distance, so a point only has to look at the nearer neighbour on each axis
  const grid = new Map<number, number[]>(), rep: number[] = [], CS = WELD * 2;
  let ids = 0;
  const cell = (x: number, y: number, z: number) => (x + 4096) * 67108864 + (y + 4096) * 8192 + (z + 4096);
  for (const w of parts) {
    for (let i = 0; i < w.p.length; i += 3) {
      const x = w.p[i], y = w.p[i + 1], z = w.p[i + 2], fx = x / CS, fy = y / CS, fz = z / CS, ix = Math.floor(fx), iy = Math.floor(fy), iz = Math.floor(fz);
      const sx = fx - ix < 0.5 ? -1 : 1, sy = fy - iy < 0.5 ? -1 : 1, sz = fz - iz < 0.5 ? -1 : 1;
      let id = -1;
      for (let m = 0; m < 8 && id < 0; m++) {
        const list = grid.get(cell(ix + (m & 1 ? sx : 0), iy + (m & 2 ? sy : 0), iz + (m & 4 ? sz : 0)));
        if (list) for (const r of list) if (Math.hypot(rep[r * 3] - x, rep[r * 3 + 1] - y, rep[r * 3 + 2] - z) < WELD) { id = r; break; }
      }
      if (id < 0) {
        id = ids++;
        rep.push(x, y, z);
        const key = cell(ix, iy, iz), list = grid.get(key);
        if (list) list.push(id); else grid.set(key, [id]);
      } else {
        w.p[i] = rep[id * 3]; w.p[i + 1] = rep[id * 3 + 1]; w.p[i + 2] = rep[id * 3 + 2]; // the same corner of two parts becomes exactly one point: closes the sub-millimetre gaps left by quantising each part on its own
      }
      w.cid.push(id);
    }
  }

  for (let l = 0; l < levels; l++) {
    const act = parts.filter((w) => w.levels > l);
    if (!act.length) break;
    let tris = 0;
    for (const w of act) tris += w.idx.length / 3;
    // 1: every edge of every triangle: the offset of the new point, summed over all the triangles that share it
    const edges = pairTable(tris * 3), ox = new Float64Array(tris * 3), oy = new Float64Array(tris * 3), oz = new Float64Array(tris * 3), oc = new Int32Array(tris * 3);
    const occ = act.map(({ p, n, cid, idx }) => {
      const slots = new Int32Array(idx.length);
      for (let t = 0; t < idx.length; t += 3) {
        for (let e = 0; e < 3; e++) {
          const ia = idx[t + e], ib = idx[t + (e + 1) % 3], a = ia * 3, b = ib * 3;
          const dx = p[b] - p[a], dy = p[b + 1] - p[a + 1], dz = p[b + 2] - p[a + 2];
          const curve = n[a] * n[b] + n[a + 1] * n[b + 1] + n[a + 2] * n[b + 2] >= FOLD;
          const wa = curve ? dx * n[a] + dy * n[a + 1] + dz * n[a + 2] : 0, wb = curve ? -(dx * n[b] + dy * n[b + 1] + dz * n[b + 2]) : 0;
          const ca = cid[ia], cb = cid[ib], s = edges.slot(ca < cb ? ca : cb, ca < cb ? cb : ca);
          ox[s] -= (wa * n[a] + wb * n[b]) / 8;
          oy[s] -= (wa * n[a + 1] + wb * n[b + 1]) / 8;
          oz[s] -= (wa * n[a + 2] + wb * n[b + 2]) / 8;
          oc[s]++;
          slots[t + e] = s;
        }
      }
      return slots;
    });
    // 2: split every triangle in four; a new point is made once per pair of vertices of its mesh (the two sides of a hard edge keep their own normals)
    const base = ids;
    act.forEach((w, wi) => {
      const { p, n, cid, idx } = w, slots = occ[wi], mine = pairTable(idx.length), mid = new Int32Array(idx.length).fill(-1), out = new Uint32Array(idx.length * 4);
      const split = (t: number, e: number): number => {
        const ia = idx[t + e], ib = idx[t + (e + 1) % 3], s = mine.slot(ia < ib ? ia : ib, ia < ib ? ib : ia);
        if (mid[s] >= 0) return mid[s];
        const A = ia * 3, B = ib * 3, cs = slots[t + e], k = 1 / oc[cs], at = p.length / 3;
        p.push((p[A] + p[B]) / 2 + ox[cs] * k, (p[A + 1] + p[B + 1]) / 2 + oy[cs] * k, (p[A + 2] + p[B + 2]) / 2 + oz[cs] * k);
        v.set(n[A] + n[B], n[A + 1] + n[B + 1], n[A + 2] + n[B + 2]).normalize();
        n.push(v.x, v.y, v.z);
        cid.push(base + cs);
        return (mid[s] = at);
      };
      for (let t = 0, o = 0; t < idx.length; t += 3, o += 12) {
        const a = idx[t], b = idx[t + 1], c = idx[t + 2], ab = split(t, 0), bc = split(t, 1), ca = split(t, 2);
        out.set([a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca], o);
      }
      w.idx = out;
    });
    ids += edges.count;
  }

  // back to each mesh's own space
  for (const { mesh, p, n, idx, hasN } of parts) {
    const inv = mesh.matrixWorld.clone().invert(), g = new BufferGeometry(), P = new Float32Array(p.length), N = hasN ? new Float32Array(p.length) : null;
    nm.getNormalMatrix(inv);
    for (let i = 0; i < p.length; i += 3) {
      v.set(p[i], p[i + 1], p[i + 2]).applyMatrix4(inv).toArray(P, i);
      if (N) v.set(n[i], n[i + 1], n[i + 2]).applyMatrix3(nm).normalize().toArray(N, i);
    }
    g.setAttribute('position', new BufferAttribute(P, 3));
    if (N) g.setAttribute('normal', new BufferAttribute(N, 3));
    g.setIndex(new BufferAttribute(p.length / 3 > 65535 ? idx : Uint16Array.from(idx), 1));
    g.name = mesh.geometry.name;
    mesh.geometry.dispose();
    mesh.geometry = g;
  }
}
