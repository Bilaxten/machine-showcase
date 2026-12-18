import { Group } from 'three';
import { tuneMaterials } from './materials';
import { buildPlaceholder } from './placeholder';
import type { Product } from './types';

export type Progress = (fraction: number) => void;

/** Handles the inline script in index.html starts before any module code runs (see there). */
export interface Early { base: string; id?: string; product?: Promise<Product>; glb?: Promise<ArrayBuffer | null>; loaded: number; total: number }

type GLTF = import('three/examples/jsm/loaders/GLTFLoader.js').GLTF;

let libs: Promise<[typeof import('three/examples/jsm/loaders/GLTFLoader.js'), typeof import('three/examples/jsm/libs/meshopt_decoder.module.js')]> | undefined;
/** Starts downloading the GLTF loader and the Meshopt decoder; call it as early as possible. */
export function warmLoader() {
  libs ??= Promise.all([import('three/examples/jsm/loaders/GLTFLoader.js'), import('three/examples/jsm/libs/meshopt_decoder.module.js')]);
  return libs;
}

/** Downloads a file with byte progress (the content length is the encoded size, so the fraction is clamped). */
async function fetchBuffer(url: string, onProgress: Progress): Promise<ArrayBuffer> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  const total = Number(res.headers.get('content-length')) || 0;
  if (!res.body) return res.arrayBuffer();
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.length;
    if (total) onProgress(Math.min(1, loaded / total));
  }
  const out = new Uint8Array(loaded);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out.buffer;
}

/** Extensions listed in the GLB's JSON chunk; Draco and KTX2 decoders are only loaded when a model asks for them. */
function glbExtensions(buf: ArrayBuffer): string {
  if (buf.byteLength < 20) return '';
  const view = new DataView(buf);
  if (view.getUint32(0, true) !== 0x46546c67) return '';
  return new TextDecoder().decode(new Uint8Array(buf, 20, Math.min(view.getUint32(12, true), buf.byteLength - 20)));
}

/**
 * Returns the model scene. A GLB is parsed by a lazily imported GLTFLoader with the Meshopt decoder; Draco
 * and KTX2 (and their wasm) are imported only when the file's JSON asks for them. `early` carries a download
 * the page already started while the scripts were still arriving.
 */
export async function loadModel(product: Product, base: string, renderer: import('three').WebGLRenderer, onProgress: Progress, early?: Early): Promise<Group> {
  const { src, procedural } = product.model;
  if (!src) {
    if (procedural !== 'placeholder-gearbox' && procedural) console.warn(`unknown procedural model "${procedural}", using the placeholder`);
    onProgress(1);
    return buildPlaceholder();
  }
  const dir = `${base}products/${product.id}/`;
  const libsReady = warmLoader();
  let buffer: ArrayBuffer | null = null;
  if (early?.glb && early.id === product.id) {
    const poll = window.setInterval(() => { if (early.total) onProgress(Math.min(1, early.loaded / early.total)); }, 80);
    buffer = await early.glb.catch(() => null).finally(() => window.clearInterval(poll));
  }
  buffer ??= await fetchBuffer(`${dir}${src}`, onProgress);
  performance.mark('sc:glb-buffer');
  const [{ GLTFLoader }, { MeshoptDecoder }] = await libsReady;
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const json = glbExtensions(buffer);
  const disposables: { dispose(): void }[] = [];
  if (json.includes('KHR_draco_mesh_compression')) {
    const { DRACOLoader } = await import('three/examples/jsm/loaders/DRACOLoader.js');
    const draco = new DRACOLoader().setDecoderPath(`${base}vendor/draco/`);
    loader.setDRACOLoader(draco);
    disposables.push(draco);
  }
  if (json.includes('KHR_texture_basisu')) {
    const { KTX2Loader } = await import('three/examples/jsm/loaders/KTX2Loader.js');
    const ktx2 = new KTX2Loader().setTranscoderPath(`${base}vendor/basis/`).detectSupport(renderer);
    loader.setKTX2Loader(ktx2);
    disposables.push(ktx2);
  }
  performance.mark('sc:parse-start');
  const gltf = await new Promise<GLTF>((resolve, reject) => loader.parse(buffer, dir, resolve, reject));
  performance.mark('sc:parse-end');
  disposables.forEach((d) => d.dispose());
  onProgress(1);
  tuneMaterials(gltf.scene);
  return gltf.scene as Group;
}
