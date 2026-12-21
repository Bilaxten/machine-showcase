// Tools for scripts/model/lite-<product>.mjs: the look of a light model, written into the file itself.
//
// The full model gets its surfaces from shader code (src/look), which arrives after the first frame. The light model must already look like
// that: plain materials with the mean colour of each surface, and vertex colours (COLOR_0, linear, multiplied into the material colour) for
// everything that changes along a part: shade inside a duct, heat colours, a stripe. No JavaScript is needed for it, GLTFLoader switches the
// vertex colours on. Materials made here carry `extras.final`: the viewer then draws the numbers as they are (src/materials.ts leaves them).
const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const linear = (c) => (typeof c === 'string' ? [1, 3, 5].map((i) => toLinear(parseInt(c.slice(i, i + 2), 16) / 255)) : c);
const clamp8 = (x) => Math.max(0, Math.min(255, Math.round(x * 255)));

export function liteKit(doc) {
  const R = doc.getRoot(), made = new Map(), baked = new Set();
  const list = (match) => R.listNodes().filter((n) => n.getMesh() && (match instanceof RegExp ? match.test(n.getName()) : n.getName() === match));
  const kit = {
    /** Mesh nodes by name or pattern. */
    list,
    /** Gives the meshes one plain material: `color` '#rrggbb' or linear [r, g, b], `metal` and `rough` 0-1. Same numbers = same material. */
    paint(match, { color, metal = 1, rough = 0.35, double = true }) {
      const key = JSON.stringify([color, metal, rough, double]);
      let m = made.get(key);
      if (!m) { m = doc.createMaterial(`lite_${made.size}`).setBaseColorFactor([...linear(color), 1]).setMetallicFactor(metal).setRoughnessFactor(rough).setDoubleSided(double).setExtras({ final: true }); made.set(key, m); }
      for (const n of list(match)) for (const p of n.getMesh().listPrimitives()) p.setMaterial(m);
    },
    /** Vertex colours: `fn(position, normal)` in model space (assembled pose) returns linear [r, g, b] factors 0-1. `normal` is null on flat-shaded meshes. */
    bake(match, fn) {
      for (const n of list(match)) {
        const w = n.getWorldMatrix(), v = [0, 0, 0];
        for (const p of n.getMesh().listPrimitives()) {
          const P = p.getAttribute('POSITION'), N = p.getAttribute('NORMAL'), out = new Uint8Array(P.getCount() * 3);
          for (let i = 0; i < P.getCount(); i++) {
            P.getElement(i, v);
            const pos = [w[0] * v[0] + w[4] * v[1] + w[8] * v[2] + w[12], w[1] * v[0] + w[5] * v[1] + w[9] * v[2] + w[13], w[2] * v[0] + w[6] * v[1] + w[10] * v[2] + w[14]];
            let nor = null;
            if (N) { N.getElement(i, v); const a = [w[0] * v[0] + w[4] * v[1] + w[8] * v[2], w[1] * v[0] + w[5] * v[1] + w[9] * v[2], w[2] * v[0] + w[6] * v[1] + w[10] * v[2]], l = Math.hypot(...a) || 1; nor = a.map((x) => x / l); }
            fn(pos, nor).forEach((x, k) => { out[i * 3 + k] = clamp8(x); });
          }
          p.setAttribute('COLOR_0', doc.createAccessor().setType('VEC3').setArray(out).setNormalized(true).setBuffer(P.getBuffer()));
          baked.add(p);
        }
      }
    },
    /** White vertex colours on every mesh that has none, once any mesh is baked: all plain parts then share ONE shader program. Called by make-lite. */
    finish() {
      if (!baked.size) return;
      for (const n of R.listNodes()) for (const p of n.getMesh()?.listPrimitives() ?? []) if (!p.getAttribute('COLOR_0') && !p.getMaterial()?.getBaseColorTexture()) kit.white(p);
    },
    white(p) { const P = p.getAttribute('POSITION'); p.setAttribute('COLOR_0', doc.createAccessor().setType('VEC3').setArray(new Uint8Array(P.getCount() * 3).fill(255)).setNormalized(true).setBuffer(P.getBuffer())); },
  };
  return kit;
}
