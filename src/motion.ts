/** One shared timing vocabulary (seconds). CSS mirrors --t-fast / --t-base. */
export const T = {
  fast: 0.3,
  base: 0.6,
  camera: 0.9,
  explode: 1.4,
  stagger: 0.06,
  ghost: 0.3,
};

export const ease = {
  inOutQuad: (x: number) => (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2),
  inOutCubic: (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2),
};

export interface Tween { cancel(): void; done: Promise<void> }

/** Runs `update(k)` with k eased 0..1 over `seconds`. Resolves on completion (not on cancel). */
export function tween(seconds: number, update: (k: number) => void, easing = ease.inOutCubic): Tween {
  let raf = 0;
  let cancelled = false;
  let resolve!: () => void;
  const done = new Promise<void>((r) => (resolve = r));
  if (seconds <= 0) {
    update(1);
    resolve();
    return { cancel() {}, done };
  }
  const start = performance.now();
  const step = (now: number) => {
    if (cancelled) return;
    const k = Math.min(1, (now - start) / (seconds * 1000));
    update(easing(k));
    if (k < 1) raf = requestAnimationFrame(step);
    else resolve();
  };
  raf = requestAnimationFrame(step);
  return { cancel() { cancelled = true; cancelAnimationFrame(raf); }, done };
}
