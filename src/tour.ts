import type { Hotspots } from './hotspots';
import type { Rig } from './rig';
import type { Product, TourStep } from './types';

export type TourState = 'idle' | 'active' | 'paused';

/**
 * Guided tour: walks through the product's tour steps (product.json `tour`, or every hotspot in
 * order). Each step opens a hotspot, sets the explode amount and the x-ray, and flies the camera.
 */
export class Tour {
  readonly steps: TourStep[];
  state: TourState = 'idle';
  index = 0;
  onChange?: () => void;
  private token = 0;

  constructor(private hotspots: Hotspots, private rig: Rig, product: Product) {
    const known = new Set(hotspots.ids());
    const raw = product.tour ?? product.hotspots.map((h) => ({ hotspot: h.id }));
    this.steps = raw.filter((s) => known.has(s.hotspot));
  }

  get length() { return this.steps.length; }
  get step() { return this.steps[this.index]; }

  /** Starts at `from` (default: the first step) or, when paused, continues where it stopped. */
  start(from?: number, instant = false) {
    if (!this.length) return;
    this.index = from ?? (this.state === 'paused' ? this.index : 0);
    this.hotspots.autoClose = false;
    this.state = 'active';
    void this.go(this.index, instant);
  }

  private async go(i: number, instant = false) {
    const token = ++this.token;
    this.index = Math.min(this.length - 1, Math.max(0, i));
    const step = this.steps[this.index];
    this.onChange?.();
    if (step.ghost !== undefined) this.rig.setGhost(step.ghost, instant);
    await this.hotspots.open(step.hotspot, { instant, explode: step.explode });
    if (token !== this.token) return;
  }

  next() {
    if (this.state !== 'active') return;
    if (this.index >= this.length - 1) this.stop();
    else void this.go(this.index + 1);
  }

  prev() {
    if (this.state === 'active' && this.index > 0) void this.go(this.index - 1);
  }

  /** The user took the camera: leave the tour but remember the step so it can be resumed. */
  pause() {
    if (this.state !== 'active') return;
    this.token++;
    this.state = 'paused';
    this.hotspots.autoClose = true;
    this.onChange?.();
  }

  /** End the tour (finished or dismissed). */
  stop() {
    this.token++;
    this.state = 'idle';
    this.index = 0;
    this.hotspots.autoClose = true;
    this.onChange?.();
  }
}
