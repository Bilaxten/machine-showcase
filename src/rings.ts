import { BufferAttribute, BufferGeometry, Mesh, type Material, type Object3D } from 'three';

/**
 * A generated model (scripts/model/turbofan) stores a piece that stands n times round the x axis, a blade or a bolt, only once: the node
 * carries n as `extras.rings`, or where one mesh mixes counts the vertex attribute `_ring` does. This writes the copies out as one ordinary mesh in the part's own space, so
 * everything after it (rig, picking, outlines, shaders) needs to know nothing about it. Models without the mark pass through.
 * `ringAt` holds the place (y, z) of each copy: the cutaway removes a blade as a whole or not at all (src/look/surface.ts).
 */
export function expandRings(root: Object3D): void {
  const marked: Mesh[] = [];
  let tint = false; // one tinted mesh and all get vertex colours (white), so they share one shader program
  root.traverse((o) => { const m = o as Mesh; if (m.isMesh && m.userData.rings) { marked.push(m); tint ||= !!m.geometry.attributes.color; } });
  for (const m of marked) {
    m.updateMatrix();
    const g = m.geometry, a = g.attributes, ring = a._ring, all = m.userData.rings as number, ix = g.index!, nv = a.position.count;
    const names = tint ? ['position', 'normal', 'color'] : ['position', 'normal'];
    const src = names.map((k) => { const f = a[k], out = new Float32Array(nv * 3).fill(1); if (f) for (let q = 0; q < nv; q++) { out[q * 3] = f.getX(q); out[q * 3 + 1] = f.getY(q); out[q * 3 + 2] = f.getZ(q); } return out; });
    new BufferAttribute(src[0], 3).applyMatrix4(m.matrix);
    // vertices and triangles by number of copies
    const sets = new Map<number, { v: number[]; i: number[] }>(), slot = new Int32Array(nv);
    const set = (n: number) => { let s = sets.get(n); if (!s) sets.set(n, s = { v: [], i: [] }); return s; };
    const used = new Uint8Array(nv); // the meshes of a light model share one pool of points
    for (let q = 0; q < ix.count; q++) used[ix.getX(q)] = 1;
    for (let q = 0; q < nv; q++) if (used[q]) { const s = set(ring ? ring.getX(q) : all); slot[q] = s.v.length; s.v.push(q); }
    for (let q = 0; q < ix.count; q++) set(ring ? ring.getX(ix.getX(q)) : all).i.push(slot[ix.getX(q)]);
    let vs = 0, is = 0;
    for (const [n, s] of sets) { vs += n * s.v.length; is += n * s.i.length; }
    const data = names.map(() => new Float32Array(vs * 3)), at = new Float32Array(vs * 2), I = new Uint32Array(is);
    let v = 0, i = 0;
    for (const [n, s] of sets) {
      let cy = 0, cz = 0; // the middle of one copy; a piece that stands alone keeps its own points
      for (const q of s.v) { cy += src[0][q * 3 + 1] / s.v.length; cz += src[0][q * 3 + 2] / s.v.length; }
      for (let k = 0; k < n; k++) {
        const t = (k / n) * Math.PI * 2, co = Math.cos(t), si = Math.sin(t);
        s.v.forEach((q, j) => {
          const o = (v + j) * 3;
          for (let d = 0; d < names.length; d++) {
            const f = src[d], y = f[q * 3 + 1], z = f[q * 3 + 2], turn = d < 2;
            data[d][o] = f[q * 3]; data[d][o + 1] = turn ? y * co - z * si : y; data[d][o + 2] = turn ? y * si + z * co : z;
          }
          const y = n > 1 ? cy : src[0][q * 3 + 1], z = n > 1 ? cz : src[0][q * 3 + 2];
          at[(v + j) * 2] = y * co - z * si; at[(v + j) * 2 + 1] = y * si + z * co;
        });
        for (const q of s.i) I[i++] = v + q;
        v += s.v.length;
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
