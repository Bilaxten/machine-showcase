import { BoxGeometry, BufferGeometry, Float32BufferAttribute, Mesh } from 'three';

/**
 * The scale figure of both rooms: a worker in a hard hat (public/env/factory-worker.glb, built by scripts/bake-worker.mjs; CC BY 4.0,
 * credited in each product's `credit.environment`).
 */
/** Loads the scale figure (a quantised, meshopt-packed, vertex-coloured worker: one mesh, floats out) with its own lazy file. */
export async function loadFigure(url: string): Promise<BufferGeometry | null> {
  try {
    const [{ GLTFLoader }, { MeshoptDecoder }] = await Promise.all([import('three/examples/jsm/loaders/GLTFLoader.js'), import('three/examples/jsm/libs/meshopt_decoder.module.js')]);
    const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(url);
    gltf.scene.updateMatrixWorld(true);
    let geo: BufferGeometry | null = null;
    gltf.scene.traverse((ob) => {
      const m = ob as Mesh; if (geo || !m.isMesh) return;
      // the quantised attributes are normalised integers with the scale in the node: bake the node in and hand out plain floats
      const src = m.geometry, g = new BufferGeometry();
      for (const name of ['position', 'normal', 'color']) {
        const a = src.getAttribute(name); if (!a) continue;
        const f = new Float32Array(a.count * 3);
        for (let i = 0; i < a.count; i++) { f[i * 3] = a.getX(i); f[i * 3 + 1] = a.getY(i); f[i * 3 + 2] = a.getZ(i); }
        g.setAttribute(name, new Float32BufferAttribute(f, 3));
      }
      if (src.index) g.setIndex(src.index.clone());
      g.applyMatrix4(m.matrixWorld);
      geo = g;
    });
    return geo;
  } catch (err) {
    console.warn('scale figure not available, using a box silhouette', err);
    return null;
  }
}

/** The figure at its true size in the caller's units: exactly `height` tall, feet on y = 0 (a plain dark box when the file could not be had). */
export function figureGeometry(figure: BufferGeometry | null | undefined, height: number): BufferGeometry {
  let g: BufferGeometry;
  if (figure) g = figure.clone();
  else {
    g = new BoxGeometry(0.4, 1.8, 0.22);
    g.setAttribute('color', new Float32BufferAttribute(new Float32Array(g.getAttribute('position').count * 3).fill(0.12), 3));
  }
  g.computeBoundingBox();
  const bb = g.boundingBox!, k = height / (bb.max.y - bb.min.y);
  g.scale(k, k, k);
  g.translate(0, -bb.min.y * k, 0);
  g.computeBoundingBox();
  return g;
}
