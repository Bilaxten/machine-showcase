/// <reference lib="webworker" />
import { paintJob, type Job } from './run';
import type { Mk } from './surface';

/**
 * The room's painter: paints each job on an OffscreenCanvas (software raster: the 2D canvas never touches the GPU process) and hands the
 * pixels back as a transferable buffer, rows already flipped to the order WebGL wants (bottom row first), alpha not premultiplied (what
 * getImageData returns, and what the canvas upload of the same picture gave).
 */
const mk: Mk = (w, h) => {
  const c = new OffscreenCanvas(w, h);
  const g = c.getContext('2d', { willReadFrequently: true });
  if (!g) throw new Error('no 2d context on OffscreenCanvas');
  return { c, g };
};

self.onmessage = (e: MessageEvent<Job[]>) => {
  for (const job of e.data) {
    try {
      const c = paintJob(job, mk) as OffscreenCanvas;
      const { width: w, height: h } = c;
      const src = c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, w, h).data;
      const out = new Uint8Array(w * h * 4), row = w * 4;
      for (let y = 0; y < h; y++) out.set(src.subarray((h - 1 - y) * row, (h - y) * row), y * row);
      (self as unknown as Worker).postMessage({ key: job.key, w, h, data: out.buffer }, [out.buffer]);
    } catch (err) {
      (self as unknown as Worker).postMessage({ key: job.key, error: String(err) });
    }
  }
};
