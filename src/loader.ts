import { Group } from 'three';
import { buildPlaceholder } from './placeholder';
import type { Product } from './types';

export type Progress = (fraction: number) => void;

/**
 * Returns the model scene. A GLB is loaded through a lazily imported GLTFLoader with Meshopt,
 * Draco and KTX2 decoders; none of that code or its wasm is downloaded unless a GLB needs it.
 */
export async function loadModel(product: Product, base: string, renderer: import('three').WebGLRenderer, onProgress: Progress): Promise<Group> {
  const { src, procedural } = product.model;
  if (!src) {
    if (procedural !== 'placeholder-gearbox' && procedural) console.warn(`unknown procedural model "${procedural}", using the placeholder`);
    onProgress(1);
    return buildPlaceholder();
  }
  const [{ GLTFLoader }, { MeshoptDecoder }, { DRACOLoader }, { KTX2Loader }] = await Promise.all([
    import('three/examples/jsm/loaders/GLTFLoader.js'),
    import('three/examples/jsm/libs/meshopt_decoder.module.js'),
    import('three/examples/jsm/loaders/DRACOLoader.js'),
    import('three/examples/jsm/loaders/KTX2Loader.js'),
  ]);
  const draco = new DRACOLoader().setDecoderPath(`${base}vendor/draco/`);
  const ktx2 = new KTX2Loader().setTranscoderPath(`${base}vendor/basis/`).detectSupport(renderer);
  const loader = new GLTFLoader().setDRACOLoader(draco).setKTX2Loader(ktx2).setMeshoptDecoder(MeshoptDecoder);
  const url = `${base}products/${product.id}/${src}`;
  const gltf = await new Promise<import('three/examples/jsm/loaders/GLTFLoader.js').GLTF>((resolve, reject) => {
    loader.load(url, resolve, (e) => { if (e.total) onProgress(e.loaded / e.total); }, reject);
  });
  draco.dispose();
  ktx2.dispose();
  onProgress(1);
  return gltf.scene as Group;
}
