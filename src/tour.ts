import type { Hotspots } from './hotspots';
import { T } from './motion';
import type { Rig } from './rig';
import { resolveView, type Product, type TourStep } from './types';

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
  /** A step is about to open (before its camera flight): lets the page apply fields the tour does not know, like `airflow`. */
  onStep?: (step: TourStep, instant: boolean) => void;
  private token = 0;
  private firstFlight = false;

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
    this.firstFlight = true;
    void this.go(this.index, instant);
  }

  private async go(i: number, instant = false) {
    const token = ++this.token;
    this.index = Math.min(this.length - 1, Math.max(0, i));
    const step = this.steps[this.index];
    const first = this.firstFlight;
    this.firstFlight = false;
    this.onChange?.();
    this.rig.timeScale = step.time ?? 1;
    this.rig.setOverlay(false, instant);
    this.onStep?.(step, instant);
    await this.hotspots.open(step.hotspot, { instant, explode: step.explode, view: resolveView(step.viewMode, step.ghost), highlight: step.highlight, camera: step.view, flight: first ? T.tourIn : 'tour', viewFade: T.tourFade });
    if (token !== this.token || !step.then) return;
    // second beat: slide the parts out, slow down for the spool colours, ...
    const { delay = 1.4, explode, spool, time } = step.then;
    if (!instant) await new Promise((r) => setTimeout(r, delay * 1000));
    if (token !== this.token) return;
    if (time !== undefined) this.rig.timeScale = time;
    if (spool !== undefined) this.rig.setOverlay(spool, instant);
    if (explode !== undefined) {
      // open the hotspot again at the new explode amount: that also re-frames the camera on the moved parts
      await this.hotspots.open(step.hotspot, { instant, explode, view: resolveView(step.viewMode, step.ghost), highlight: step.highlight, flight: 'tour', viewFade: T.tourFade });
    }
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
