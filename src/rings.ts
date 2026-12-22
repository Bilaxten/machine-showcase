import { BufferAttribute, BufferGeometry, Mesh, type InterleavedBufferAttribute, type Material, type Object3D } from 'three';

type Attr = BufferAttribute | InterleavedBufferAttribute;

/** The first three numbers of every point in `of`, straight from the file's (packed, quantized) array: `getX` per number took seconds in Safari. */
function read(f: Attr | undefined, of: Int32Array): Float32Array {
  const n = of.length, out = new Float32Array(n * 3);
  if (!f) return out.fill(1);
  const il = 'data' in f ? f : null, src = il ? il.data.array : f.array, step = il ? il.data.stride : f.itemSize, at = il ? il.offset : 0;
  const signed = src instanceof Int16Array || src instanceof Int8Array, max = !f.normalized || src instanceof Float32Array ? 1 : 2 ** (src.BYTES_PER_ELEMENT * 8 - (signed ? 1 : 0)) - 1;
  for (let j = 0, o = 0; j < n; j++, o += 3) { const p = of[j] * step + at; out[o] = src[p] / max; out[o + 1] = src[p + 1] / max; out[o + 2] = src[p + 2] / max; }
  if (signed && max > 1) for (let o = 0; o < out.length; o++) if (out[o] < -1) out[o] = -1;
  return out;
}

/**
 * A generated model (scripts/model/turbofan) stores a piece that stands n times round the x axis, a blade or a bolt, only once: the node
 * carries n as `extras.rings`, or where one mesh mixes counts the vertex attribute `_ring` does. This writes the copies out as one ordinary mesh in the part's own space, so
 * everything after it (rig, picking, outlines, shaders) needs to know nothing about it. Models without the mark pass through.
 * `ringAt` holds the place (y, z) of each copy: the cutaway removes a blade as a whole or not at all (src/look/surface.ts).
 * The meshes of a light model share one pool of points, so only the points a mesh uses are touched (all of the pool for each of 69 meshes was 1.9
 * million points), and the loops run over plain arrays: a page that has just opened is not optimised yet, on an iPad this step took 3.4 s.
 * `pause`: awaited about every 8 ms of work, for a page that is on screen already.
 */
export async function expandRings(root: Object3D, pause?: () => Promise<void>): Promise<void> {
  const marked: Mesh[] = [];
  let tint = false; // one tinted mesh and all get vertex colours (white), so they share one shader program
  root.traverse((o) => { const m = o as Mesh; if (m.isMesh && m.userData.rings) { marked.push(m); tint ||= !!m.geometry.attributes.color; } });
  let t0 = performance.now();
  for (const m of marked) {
    if (pause && performance.now() - t0 > 8) { await pause(); t0 = performance.now(); }
    m.updateMatrix();
    const g = m.geometry, a = g.attributes, ring = a._ring, ix = g.index!.array, ni = ix.length, nv = a.position.count;
    const names = tint ? ['position', 'normal', 'color'] : ['position', 'normal'];
    // points and triangles by number of copies. `of`: the set of a point (from 1, 0 is unused), `slot`: its place there
    const slot = new Int32Array(nv), of = new Uint8Array(nv), sets: { n: number; v: Int32Array; i: Int32Array; cv: number; ci: number }[] = [];
    const set = (n: number) => { let s = sets.findIndex((x) => x.n === n); if (s < 0) { s = sets.length; sets.push({ n, v: slot, i: slot, cv: 0, ci: 0 }); } return s + 1; };
    for (let q = 0; q < ni; q++) of[ix[q]] = 1;
    const one = ring ? 0 : set(m.userData.rings as number);
    for (let q = 0; q < nv; q++) if (of[q]) { const s = one || set(ring.getX(q)); of[q] = s; slot[q] = sets[s - 1].cv++; }
    for (let q = 0; q < ni; q++) sets[of[ix[q]] - 1].ci++;
    let vs = 0, is = 0;
    for (const s of sets) { vs += s.n * s.cv; is += s.n * s.ci; s.v = new Int32Array(s.cv); s.i = new Int32Array(s.ci); s.ci = 0; }
    for (let q = 0; q < nv; q++) if (of[q]) sets[of[q] - 1].v[slot[q]] = q;
    for (let q = 0; q < ni; q++) { const s = sets[of[ix[q]] - 1]; s.i[s.ci++] = slot[ix[q]]; }
    const data = names.map(() => new Float32Array(vs * 3)), at = new Float32Array(vs * 2), I = new Uint32Array(is);
    let v = 0, i = 0;
    for (const { n, v: pts, i: tri, cv: c, ci } of sets) {
      const src = names.map((k) => read(a[k], pts)), P = src[0];
      new BufferAttribute(P, 3).applyMatrix4(m.matrix);
      let cy = 0, cz = 0; // the middle of one copy; a piece that stands alone keeps its own points
      if (n > 1) for (let j = 0; j < c; j++) { cy += P[j * 3 + 1] / c; cz += P[j * 3 + 2] / c; }
      for (let k = 0; k < n; k++) {
        const t = (k / n) * Math.PI * 2, co = Math.cos(t), si = Math.sin(t);
        for (let d = 0; d < names.length; d++) {
          const f = src[d], to = data[d];
          if (!k || d > 1) { to.set(f, v * 3); continue; } // the first copy stands where the file has it; colours do not turn
          for (let q = 0, o = v * 3; q < c * 3; q += 3, o += 3) { const y = f[q + 1], z = f[q + 2]; to[o] = f[q]; to[o + 1] = y * co - z * si; to[o + 2] = y * si + z * co; }
        }
        if (n > 1) { const y = cy * co - cz * si, z = cy * si + cz * co; for (let o = v * 2; o < (v + c) * 2; o += 2) { at[o] = y; at[o + 1] = z; } }
        else for (let j = 0, o = v * 2; j < c; j++, o += 2) { at[o] = P[j * 3 + 1]; at[o + 1] = P[j * 3 + 2]; }
        for (let q = 0; q < ci; q++) I[i + q] = v + tri[q];
        i += ci; v += c;
      }
    }
    m.geometry = new BufferGeometry();
    names.forEach((k, d) => m.geometry.setAttribute(k, new BufferAttribute(data[d], 3)));
    m.geometry.setAttribute('ringAt', new BufferAttribute(at, 2));
    m.geometry.setIndex(new BufferAttribute(I, 1));
    m.position.set(0, 0, 0); m.quaternion.identity(); m.scale.set(1, 1, 1); m.updateMatrix();
    if (tint) (m.material as Material).vertexColors = true;
  }
}
