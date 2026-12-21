/**
 * Drawing surfaces for the room's painted textures. No DOM and no three here: the painters run in a Web Worker (OffscreenCanvas) and, as a
 * fallback, on the main thread (a plain canvas element), with the same code.
 */
export type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export type Surface = HTMLCanvasElement | OffscreenCanvas;
/** Makes a w x h surface and its 2D context (software raster: the room is painted once and read back, never drawn live). */
export type Mk = (w: number, h: number) => { c: Surface; g: Ctx };

/** Deterministic noise (the textures must look the same on every visit). */
export function rng(seed: number) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
