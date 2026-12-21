import { Color, Mesh, MeshStandardMaterial, type Object3D } from 'three';

/**
 * Metal look for the studio lighting, applied once to a freshly loaded model (before the rig records the base looks).
 * A near-mirror metal reads as chrome plastic under a softbox, so no metal goes below a floor roughness and the big
 * outer shells (named in FINISH, matched by material name; other products simply get the floor) become satin, brushed
 * or anodized. Very dark metals keep their depth but never go fully black: a little lift lets the rim light find them.
 */
const ROUGHNESS_FLOOR = 0.3;
const FINISH: Record<string, { roughness?: number; metalness?: number }> = {
  nacelle_alu: { roughness: 0.42, metalness: 1 },       // anodized aluminium skin
  panel_grey: { roughness: 0.56 },                         // painted inner barrel
  steel_brushed: { roughness: 0.5 },                       // brushed steel hubs and rings
  titanium: { roughness: 0.36 },                           // fan blades: satin, still catches a highlight along the edge
  compressor_alloy: { roughness: 0.4 },
  pipe_steel: { roughness: 0.46 },
};

export function tuneMaterials(root: Object3D) {
  const seen = new Set<MeshStandardMaterial>();
  const hsl = { h: 0, s: 0, l: 0 };
  root.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      const mat = m as MeshStandardMaterial;
      if (!mat.isMeshStandardMaterial || seen.has(mat) || mat.userData.final) continue; // `final`: a light model painted by scripts/model/lite-kit.mjs
      seen.add(mat);
      if (mat.metalness < 0.5) continue;
      const f = FINISH[mat.name];
      mat.roughness = Math.max(f?.roughness ?? mat.roughness, ROUGHNESS_FLOOR);
      if (f?.metalness !== undefined) mat.metalness = f.metalness;
      mat.color.getHSL(hsl);
      if (hsl.l < 0.2) mat.color.lerp(new Color(0x3a3d44), 0.35);
    }
  });
}
