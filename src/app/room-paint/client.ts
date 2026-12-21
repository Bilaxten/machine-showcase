import { CanvasTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat, SRGBColorSpace, Texture, UnsignedByteType } from 'three';
import type { Job } from './run';
import type { Mk, Surface } from './surface';

/** How a painted picture becomes a texture (the same settings the canvas textures had). */
export interface TexOpts { srgb?: boolean; aniso?: number; repeat?: boolean }

interface Done { w: number; h: number; data: ArrayBuffer }
/** No message from the worker for this long: it is taken as lost and the main thread paints the rest itself. */
const SILENCE_MS = 8000;

/** Plain canvas element, software raster (the picture is painted once and uploaded; a GPU canvas would block the GPU process while it rasterises). */
const mkMain: Mk = (w, h) => {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return { c, g: c.getContext('2d', { willReadFrequently: true })! };
};

/**
 * Paints the room's big textures in a Web Worker (OffscreenCanvas) and hands them over as pixel buffers, so the main thread (which draws the
 * intro's model meanwhile) never rasterises them. Without a worker or OffscreenCanvas 2D, or when the worker errors or goes silent, each
 * texture is painted here instead, one per call (the room build pauses between its steps). One worker: `dispose()` ends it.
 */
export class RoomPaint {
  /** The last `texture()` painted on the main thread (the caller should then give the next frame a breath). */
  local = false;
  private worker: Worker | null = null;
  private jobs = new Map<string, Job>();
  private done = new Map<string, Done | null>();
  private waiting = new Map<string, ((d: Done | null) => void)[]>();
  private beat = 0;
  private run: ((j: Job, mk: Mk) => Surface) | undefined;

  constructor() {
    try {
      if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') return;
      const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
      w.onmessage = (e: MessageEvent<{ key: string; w: number; h: number; data: ArrayBuffer; error?: string }>) => {
        this.beat = performance.now();
        const m = e.data;
        this.settle(m.key, m.error ? null : { w: m.w, h: m.h, data: m.data });
      };
      w.onerror = (e) => { e.preventDefault?.(); this.fail(); };
      w.onmessageerror = () => this.fail();
      this.worker = w;
      this.beat = performance.now();
    } catch { this.worker = null; }
  }

  /** Queues the textures the room will ask for, in the order it will ask; `run` paints one on the main thread when the worker cannot. */
  request(jobs: Job[], run: (j: Job, mk: Mk) => Surface): void {
    this.run = run;
    for (const j of jobs) this.jobs.set(j.key, j);
    if (this.worker) { try { this.worker.postMessage(jobs); } catch { this.fail(); } }
  }

  async texture(key: string, o: TexOpts = {}): Promise<Texture> {
    const d = await this.pixels(key);
    this.local = !d;
    if (d) {
      const t = new DataTexture(new Uint8Array(d.data), d.w, d.h, RGBAFormat, UnsignedByteType);
      // the worker flipped the rows already; the mip chain and the filters are a canvas texture's
      t.flipY = false; t.generateMipmaps = true; t.minFilter = LinearMipmapLinearFilter; t.magFilter = LinearFilter;
      return this.finish(t, o);
    }
    const job = this.jobs.get(key);
    if (!job || !this.run) throw new Error(`room texture ${key} was never requested`);
    return this.finish(new CanvasTexture(this.run(job, mkMain) as HTMLCanvasElement), o);
  }

  dispose(): void {
    this.worker?.terminate();
    this.worker = null;
    this.release();
    this.done.clear();
  }

  private finish(t: Texture, o: TexOpts): Texture {
    if (o.srgb) t.colorSpace = SRGBColorSpace;
    if (o.aniso) t.anisotropy = o.aniso;
    if (o.repeat) t.wrapS = t.wrapT = RepeatWrapping;
    t.needsUpdate = true;
    return t;
  }

  private pixels(key: string): Promise<Done | null> {
    if (this.done.has(key)) { const d = this.done.get(key)!; this.done.delete(key); return Promise.resolve(d); }
    if (!this.worker) return Promise.resolve(null);
    return new Promise((res) => {
      (this.waiting.get(key) ?? this.waiting.set(key, []).get(key)!).push(res);
      const watch = () => {
        if (!this.worker || !this.waiting.get(key)?.includes(res)) return;
        if (performance.now() - this.beat >= SILENCE_MS) this.fail(); else window.setTimeout(watch, 1000);
      };
      window.setTimeout(watch, SILENCE_MS);
    });
  }

  private settle(key: string, d: Done | null): void {
    const w = this.waiting.get(key);
    if (w?.length) { this.waiting.delete(key); for (const r of w) r(d); } else this.done.set(key, d);
  }

  /** The worker is gone (error, silence): everything not delivered yet is painted here. */
  private fail(): void {
    this.worker?.terminate();
    this.worker = null;
    this.release();
  }

  private release(): void {
    const all = [...this.waiting.values()].flat();
    this.waiting.clear();
    for (const r of all) r(null);
  }
}
