/**
 * One shared timing vocabulary (seconds). CSS mirrors it as --dur (and --dur-move, which
 * reduced motion shortens); easing is in-out cubic everywhere, also mirrored as --ease.
 */
export const T = {
  dur: 0.3,
  /** View-mode fades (x-ray, casing off): slower than a UI transition so the housing dissolves instead of flickering. */
  fade: 0.6,
  camera: 0.9,
  explode: 1.4,
  stagger: 0.06,
};

export const ease = {
  inOutQuad: (x: number) => (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2),
  inOutCubic: (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2),
};

const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
/** Reduced motion: camera flights, explode and fades become cuts; nothing decorative moves. */
export const reducedMotion = () => mq.matches;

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
  const start = performance.now();
  const step = (now: number) => {
    if (cancelled) return;
    const k = Math.min(1, Math.max(0, (now - start) / (seconds * 1000)));
    update(easing(k));
    if (k < 1) raf = requestAnimationFrame(step);
    else resolve();
  };
  raf = requestAnimationFrame(step);
  return { cancel() { cancelled = true; cancelAnimationFrame(raf); }, done };
}
