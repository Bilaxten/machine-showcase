import { BoxGeometry, BufferGeometry, CanvasTexture, Float32BufferAttribute, Mesh, type MeshStandardMaterial } from 'three';
import { canvas } from './shared';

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

/** Work clothes instead of smooth plastic: a fine weave, folds that catch less light underneath, and no shine. `metres` per model unit. */
export function clothShade(m: MeshStandardMaterial, metres = 1) {
  const before = m.onBeforeCompile, key = m.customProgramCacheKey();
  m.onBeforeCompile = (s, r) => {
    before.call(m, s, r);
    s.vertexShader = 'varying vec3 vCp; varying vec3 vCn;\n' + s.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>\n vCp = position * ${metres.toFixed(4)}; vCn = normal;`);
    s.fragmentShader = 'varying vec3 vCp; varying vec3 vCn;\n' + s.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      { vec3 n = normalize(vCn), q = vCp * 34.0; float fold = sin(q.y * 0.9 + 2.2 * sin(q.x * 0.55) + 1.4 * sin(q.z * 0.6)) * sin(q.x * 0.4 - q.y * 0.35 + 1.7);
        float cloth = smoothstep(0.08, 0.16, vCp.y) * (1.0 - smoothstep(1.46, 1.52, vCp.y));
        float face = smoothstep(1.47, 1.53, vCp.y) * (1.0 - smoothstep(1.645, 1.66, vCp.y)); // skin catches more light than the dark clothes
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.6 + vec3(0.30, 0.175, 0.115), face);
        diffuseColor.rgb *= mix(1.0, 0.86 + 0.16 * fold, cloth) * (0.62 + 0.38 * smoothstep(-0.7, 0.6, n.y)) * mix(0.72, 1.0, smoothstep(0.0, 0.5, vCp.y)); }`);
  };
  m.customProgramCacheKey = () => `${key}-cloth`;
}

/** The figure's shadow (1.2 m square, turned with him): tight and dark at the two boots, a faint wide one round them. */
export function bootShadow(): CanvasTexture {
  const c = canvas(128, 128), g = c.getContext('2d', { willReadFrequently: true })!;
  const spot = (x: number, y: number, rx: number, ry: number, a: number) => {
    g.save(); g.translate(x, y); g.scale(1, ry / rx);
    const q = g.createRadialGradient(0, 0, 0, 0, 0, rx); q.addColorStop(0, `rgba(0,0,0,${a})`); q.addColorStop(0.45, `rgba(0,0,0,${a * 0.5})`); q.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = q; g.fillRect(-rx, -rx, 2 * rx, 2 * rx); g.restore();
  };
  spot(64, 58, 56, 44, 0.34); spot(52, 66, 13, 19, 0.85); spot(77, 66, 13, 19, 0.85);
  return new CanvasTexture(c);
}
