/**
 * The scroll message of an embedded story (`?embed=1&mode=scroll`). The host page owns the scroll; a ~1 kB script on it posts the progress
 * (0 at the top of the tall section, 1 at its end) to the iframe. The iframe accepts exactly one shape, from its own parent window only,
 * and nothing but a finite number inside [0, 1]: no other field is ever read.
 */
export const SCROLL_TYPE = 'showroom-scroll';
export const READY_TYPE = 'showroom-ready';

/** The progress a message carries, or null when it is anything else (wrong sender, wrong shape, not a number, outside 0..1). */
export function parseScrollMessage(data: unknown, source: unknown, parent: unknown): number | null {
  if (source !== parent) return null;
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return null;
  const m = data as Record<string, unknown>;
  if (m.type !== SCROLL_TYPE) return null;
  const p = m.progress;
  if (typeof p !== 'number' || !Number.isFinite(p) || p < 0 || p > 1) return null;
  return p;
}
