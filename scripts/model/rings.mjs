// Node side of src/rings.ts: a generated model stores a piece that stands n times round the x axis once, with n in the node's
// `extras.rings`, or in the vertex attribute `_RING` where one mesh mixes counts.
// `expandRings` writes the copies out, for tools that need the finished geometry (AR export, facts, counts).
const vectors = (accessor) => { const out = [], v = [0, 0, 0]; for (let i = 0; i < accessor.getCount(); i++) { accessor.getElement(i, v); out.push([...v]); } return out; };

/** Triangles a node's mesh draws. */
export const ringTriangles = (node) => (node.getMesh()?.listPrimitives() ?? []).reduce((n, p) => n + primitiveTriangles(p, node.getExtras().rings ?? 1), 0);
function primitiveTriangles(prim, all) {
  const ix = prim.getIndices(), ring = prim.getAttribute('_RING');
  if (!ix) return prim.getAttribute('POSITION').getCount() / 3;
  if (!ring) return (all * ix.getCount()) / 3;
  let n = 0;
  for (let k = 0; k < ix.getCount(); k += 3) n += ring.getScalar(ix.getScalar(k));
  return n;
}

export function expandRings(doc) {
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh || !node.getExtras().rings) continue;
    const m = node.getMatrix(), buffer = doc.getRoot().listBuffers()[0], acc = (type, array) => doc.createAccessor().setType(type).setArray(array).setBuffer(buffer);
    for (const p of mesh.listPrimitives()) {
      const ring = p.getAttribute('_RING'), idx = p.getIndices().getArray(), P = [], N = [], C = [], I = [];
      const pos = vectors(p.getAttribute('POSITION')).map((v) => [0, 1, 2].map((r) => m[r] * v[0] + m[4 + r] * v[1] + m[8 + r] * v[2] + m[12 + r])), nor = vectors(p.getAttribute('NORMAL')), col = p.getAttribute('COLOR_0') ? vectors(p.getAttribute('COLOR_0')) : null;
      const count = pos.map((_, i) => ring?.getScalar(i) ?? node.getExtras().rings);
      for (const n of new Set(count)) {
        const own = count.flatMap((c, i) => (c === n ? [i] : [])), slot = new Map(own.map((q, j) => [q, j])), tri = [...idx].filter((q) => count[q] === n);
        for (let k = 0; k < n; k++) {
          const a = (k / n) * Math.PI * 2, s = Math.sin(a), q = Math.cos(a), at = P.length / 3;
          for (const i of own) { P.push(pos[i][0], pos[i][1] * q - pos[i][2] * s, pos[i][1] * s + pos[i][2] * q); N.push(nor[i][0], nor[i][1] * q - nor[i][2] * s, nor[i][1] * s + nor[i][2] * q); if (col) C.push(...col[i]); }
          for (const i of tri) I.push(at + slot.get(i));
        }
      }
      p.setAttribute('POSITION', acc('VEC3', new Float32Array(P))).setAttribute('NORMAL', acc('VEC3', new Float32Array(N))).setAttribute('_RING', null).setIndices(acc('SCALAR', new Uint32Array(I)));
      if (col) p.setAttribute('COLOR_0', acc('VEC3', new Float32Array(C)));
    }
    node.setMatrix([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]).setExtras({});
  }
  return doc;
}
