import { BufferGeometry, Color, Float32BufferAttribute, Mesh, MeshStandardMaterial } from 'three';
import { merge } from '../hangar-parts/shared';

/**
 * The standby pump in the second bay is the duty pump's own light model (the file the page has already shown first, so it comes out of the
 * browser's cache): the default motor and base, turned into one vertex-coloured geometry in dimmer paint. Null when the file is not there.
 */
export async function loadStandby(url: string): Promise<BufferGeometry | null> {
  try {
    const [{ GLTFLoader }, { MeshoptDecoder }] = await Promise.all([import('three/examples/jsm/loaders/GLTFLoader.js'), import('three/examples/jsm/libs/meshopt_decoder.module.js')]);
    const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(url), parts: BufferGeometry[] = [];
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse((ob) => {
      const m = ob as Mesh;
      if (!m.isMesh) return;
      // two motors may share one mesh, so only the names of nodes count, not those of the primitives inside them
      for (let p = m as Mesh['parent']; p; p = p.parent) if (gltf.parser.associations.get(p)?.nodes !== undefined && /__(m1|m3|b2)/.test(p.name)) return;
      // what the housings hide at this distance stays out: impeller, coupling halves, the motor's inside, small bolts
      const at = m.parent === gltf.scene ? m.name : m.parent?.name ?? '';
      if (/^(impeller|coupling|coupling_spider|coupling_hub_pump)$/.test(at) || /^(motor|terminal|base)/.test(at) && (m.material as MeshStandardMaterial).name === 'fastener' || /^motor/.test(at) && /^(cast_iron|bronze|rotor_steel)$/.test((m.material as MeshStandardMaterial).name)) return;
      const src = m.geometry, mat = m.material as MeshStandardMaterial, n = src.getAttribute('position').count, g = new BufferGeometry();
      const col = mat.map && !/^guard/.test(mat.name) ? new Color(0.5, 0.5, 0.5) : mat.color, k = mat.metalness > 0.5 ? 0.3 : /^guard/.test(mat.name) ? 0.5 : 0.62, vc = src.getAttribute('color');
      for (const name of ['position', 'normal']) { const a = src.getAttribute(name), f = new Float32Array(n * 3); for (let i = 0; i < n; i++) { f[i * 3] = a.getX(i); f[i * 3 + 1] = a.getY(i); f[i * 3 + 2] = a.getZ(i); } g.setAttribute(name, new Float32BufferAttribute(f, 3)); }
      const c = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { c[i * 3] = col.r * k * (vc ? vc.getX(i) : 1); c[i * 3 + 1] = col.g * k * (vc ? vc.getY(i) : 1); c[i * 3 + 2] = col.b * k * (vc ? vc.getZ(i) : 1); }
      g.setAttribute('color', new Float32BufferAttribute(c, 3));
      if (src.index) g.setIndex(src.index.clone());
      g.applyMatrix4(m.matrixWorld);
      parts.push(g.index ? g.toNonIndexed() : g);
    });
    return parts.length ? merge(parts) : null;
  } catch (err) {
    console.warn('standby pump not available, the second bay stays empty', err);
    return null;
  }
}
