import { Group } from 'three';
import { tuneMaterials } from './materials';
import { buildPlaceholder } from './placeholder';
import { expandRings } from './rings';
import type { Product } from './types';

export type Progress = (fraction: number) => void;

/** Handles the inline script in index.html starts before any module code runs (see there). */
export interface Early { base: string; id?: string; product?: Promise<Product>; glb?: Promise<ArrayBuffer | null>; lite?: Promise<ArrayBuffer> | null; /** weak GPU or not, and the model file of the light tier (index.html) */ tier?: Promise<string>; light?: string; loaded: number; total: number }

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

/** What loadModel hands back: the scene to build the viewer on, and (when that is the lite proxy) what reads the full one: called once the first frame is on screen, so reading it never holds that frame back. */
export interface Loaded { root: Group; lite: boolean; full?: () => Promise<Group | null>; /** The light tier's model, for a device that turns out too slow (src/app/lod.ts). */ light?: () => Promise<Group | null> }

/**
 * Returns the model scene. A GLB is parsed by a lazily imported GLTFLoader with the Meshopt decoder; Draco and KTX2 (and their wasm)
 * are imported only when the file's JSON asks for them. `early` carries the downloads the page already started while the scripts were
 * still arriving: the full model, and the lite proxy (same node names, a tenth of the triangles) when the build made one. The
 * proxy is shown first on every visit that has one, also when the full model is cached: a fast link delivers both together, and reading the full
 * one and compiling its surfaces is what takes seconds. The full
 * model then comes with `full`, to be swapped in by src/app/lod.ts. A missing or broken proxy is simply skipped.
 */
export async function loadModel(product: Product, base: string, renderer: import('three').WebGLRenderer, onProgress: Progress, early?: Early): Promise<Loaded> {
  const { src, procedural } = product.model;
  if (!src) {
    if (procedural !== 'placeholder-gearbox' && procedural) console.warn(`unknown procedural model "${procedural}", using the placeholder`);
    onProgress(1);
    return { root: buildPlaceholder(), lite: false };
  }
  const dir = `${base}products/${product.id}/`;
  const libsReady = warmLoader();
  const own = !!early && early.id === product.id;
  let poll = 0;
  const fullBuf = (async () => {
    let buffer: ArrayBuffer | null = null;
    if (own && early!.glb) {
      poll = window.setInterval(() => { if (early!.total) onProgress(Math.min(1, early!.loaded / early!.total)); }, 80);
      buffer = await early!.glb.catch(() => null);
    }
    buffer ??= await fetchBuffer(`${dir}${src}`, onProgress);
    performance.mark('sc:glb-buffer');
    return buffer;
  })();
  const liteBuf = own && early!.lite ? early!.lite.catch(() => null) : null;

  // surfaces, extra geometry and cut faces of the full model: fetched beside it, a failure leaves the plain model. The light tier has its own, for every model it shows
  const tier = (own && early!.tier) || Promise.resolve('full');
  const lightLook = () => import('./look/light').then((m) => m.applyLight).catch(() => null);
  const look = tier.then((t) => (t === 'light' ? lightLook() : import('./look/index').then((m) => m.applyLook).catch(() => null)));

  /** Parses one GLB into a scene (shared by the proxy and the full model); only the full model gets its surfaces and cut faces (src/look). */
  const parse = async (buffer: ArrayBuffer, isFull = false, own = look, pause?: () => Promise<void>): Promise<Group> => {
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
    const gltf = await new Promise<GLTF>((resolve, reject) => loader.parse(buffer, dir, resolve, reject));
    disposables.forEach((d) => d.dispose());
    await expandRings(gltf.scene, pause);
    const styled = (isFull || (await tier) === 'light') && await (await own)?.(gltf.scene as Group, renderer);
    if (!styled) tuneMaterials(gltf.scene);
    return gltf.scene as Group;
  };

  const light = own && early!.light ? () => fetchBuffer(early!.light!, () => undefined).then((b) => parse(b, true, lightLook())).catch(() => null) : undefined;

  // the proxy comes first on every visit that has one, also when the full model is already here: reading the full model and compiling its surfaces
  // is what a first frame waits for, not its download. Only a proxy that is still missing 400 ms after the full model is given up
  const lite = liteBuf && await Promise.race([liteBuf, fullBuf.then(() => new Promise<null>((r) => setTimeout(r, 400, null)), () => liteBuf)]);
  if (lite) {
    window.clearInterval(poll);
    performance.mark('sc:lite-buffer');
    performance.mark('sc:parse-start');
    const root = await parse(lite);
    performance.mark('sc:parse-end');
    onProgress(1);
    const full = () => fullBuf.then((b) => parse(b, true, look, () => new Promise((r) => setTimeout(r)))).catch((err) => { console.error(err); return null; });
    return { root, lite: true, full, light };
  }
  const buffer = await fullBuf.finally(() => window.clearInterval(poll));
  performance.mark('sc:parse-start');
  const root = await parse(buffer, true);
  performance.mark('sc:parse-end');
  onProgress(1);
  return { root, lite: false, light };
}
