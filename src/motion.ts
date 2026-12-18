/**
 * One shared timing vocabulary (seconds). CSS mirrors it as --dur (and --dur-move, which
 * reduced motion shortens); easing is in-out cubic everywhere, also mirrored as --ease.
 */
export const T = {
  dur: 0.3,
  /** View-mode fades (x-ray, casing off): quick and eased, so the housing dissolves instead of popping. */
  fade: 0.25,
  /** Casing fade when the guided tour changes the view mode (tour start, a step): slower, to ride along the tour's own flight. */
  tourFade: 0.6,
  camera: 0.9,
  /** Camera flight to a hotspot or the default pose (in-out). */
  focus: 1.1,
  /** The first flight of the guided tour, from wherever the view is to step 1. */
  tourIn: 1.5,
  explode: 1.4,
  stagger: 0.06,
  /** Camera move table: a short hop takes `camShort`, a long one `camLong` (the user-facing range is 0.8 to 1.6 s). Stage.moveSeconds scales between them by distance. */
  camShort: 0.8,
  camLong: 1.5,
  /** The guided tour glides slower between its stops: its moves sit in the upper part of the table. */
  tourShort: 1.2,
  tourLong: 1.6,
  /** A part selection: the others fade to a ghost, the selected one lifts, and back. */
  isolate: 0.4,
  /** Light setup of a mode (exploded, x-ray, focus, hot gas) eases to its goal over this. */
  light: 0.4,
};

export const ease = {
  /** The one curve of every camera move (flights, panel glides, the explode framing): smootherstep, peak speed 1.9x the mean, soft at both ends. */
  camera: (x: number) => x * x * x * (x * (x * 6 - 15) + 10),
  inOutQuad: (x: number) => (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2),
  inOutCubic: (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2),
};

const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
/** Reduced motion: camera flights, explode and fades become cuts; nothing decorative moves. */
export const reducedMotion = () => mq.matches;

/** Longest frame (ms) a tween counts as one step of progress. */
const MAX_STEP = 80;

export interface Tween { cancel(): void; done: Promise<void> }

/** Runs `update(k)` with k eased 0..1 over `seconds`. Resolves on completion (not on cancel). */
export function tween(seconds: number, update: (k: number) => void, easing = ease.inOutCubic): Tween {
  let raf = 0;
  let cancelled = false;
  let resolve!: () => void;
  const done = new Promise<void>((r) => (resolve = r));
  if (seconds <= 0 || reducedMotion()) {
    update(1);
    resolve();
    return { cancel() {}, done };
  }
  // Progress advances by frame time, but a single long frame (a shader compile, a GC pause, a busy tab) counts for at most
  // MAX_STEP: the move then carries on from where it was instead of skipping ahead and jumping.
  let elapsed = 0, prev = performance.now();
  const step = (now: number) => {
    if (cancelled) return;
    elapsed += Math.min(MAX_STEP, Math.max(0, now - prev));
    prev = now;
    const k = Math.min(1, elapsed / (seconds * 1000));
    update(easing(k));
    if (k < 1) raf = requestAnimationFrame(step);
    else resolve();
  };
  raf = requestAnimationFrame(step);
  return { cancel() { cancelled = true; cancelAnimationFrame(raf); }, done };
}

/** Soft entrance for text that just changed: opacity 0 -> 1, ~160 ms, never blocks input. Reduced motion: opacity only, shorter. */
export function softIn(el: HTMLElement, ms = 160) {
  if (typeof el.animate !== 'function') return;
  el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: reducedMotion() ? 80 : ms, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
}
