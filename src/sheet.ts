import { reducedMotion } from './motion';

/**
 * The mobile bottom sheet. A drag handle plus tabs on top, a body underneath. It can be dragged
 * with the finger (rubber-banding past the ends) and flicked open or closed; velocity wins over
 * distance. Elements in `followers` ride on top of the sheet by the same amount.
 */
export class Sheet {
  open = false;
  moving = false;
  tab = 'parts';
  onChange?: () => void;
  /** A tab is being shown; `fresh` = the sheet was closed or showed another tab until now. */
  onShow?: (tab: string, fresh: boolean) => void;
  private offset = 0; // 0 = fully open, bodyH = only the head shows
  private drag: { y: number; start: number; samples: { y: number; t: number }[]; captured: boolean; id: number } | null = null;
  private timer = 0;
  private followers: HTMLElement[] = [];

  constructor(private el: HTMLElement, private head: HTMLElement, private body: HTMLElement) {
    head.addEventListener('pointerdown', (e) => this.down(e));
    const tabs = [...head.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    tabs.forEach((b) => {
      b.addEventListener('click', () => {
        if (this.open && this.tab === b.dataset.tab) this.setOpen(false);
        else this.show(b.dataset.tab!);
      });
      b.addEventListener('keydown', (e) => {
        const i = tabs.indexOf(b);
        const to = e.key === 'ArrowRight' ? tabs[(i + 1) % tabs.length] : e.key === 'ArrowLeft' ? tabs[(i + tabs.length - 1) % tabs.length] : null;
        if (to) { e.preventDefault(); to.focus(); this.show(to.dataset.tab!); }
      });
    });
    window.addEventListener('resize', () => this.apply(false));
    this.apply(false);
  }

  follow(...els: HTMLElement[]) { this.followers.push(...els); this.apply(false); }

  private get bodyH() { return this.body.offsetHeight; }

  /** Pixels of the sheet body currently showing. */
  get lift() { return Math.max(0, this.bodyH - this.offset); }

  show(tab: string) {
    const fresh = !this.open || this.tab !== tab;
    this.tab = tab;
    this.el.dataset.tab = tab;
    this.el.querySelectorAll<HTMLButtonElement>('[role="tab"]').forEach((b) => {
      const on = b.dataset.tab === tab;
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
    });
    this.onShow?.(tab, fresh);
    this.setOpen(true);
    this.onChange?.();
  }

  setOpen(open: boolean) {
    this.open = open;
    this.offset = open ? 0 : this.bodyH;
    this.apply(true);
    this.el.classList.toggle('is-open', open);
    this.onChange?.();
  }

  private apply(animate: boolean) {
    if (!this.open && !this.drag) this.offset = this.bodyH;
    this.el.classList.toggle('dragging', !!this.drag);
    document.body.dataset.sheet = this.open ? 'open' : 'closed'; // picks the 320 ms open / 220 ms close duration for the sheet and its followers
    this.el.style.transform = `translate3d(0,${this.offset}px,0)`;
    const lift = this.lift;
    for (const f of this.followers) {
      f.classList.toggle('dragging', !!this.drag);
      f.style.setProperty('translate', `0 ${-lift}px`);
    }
    if (animate && !this.drag) {
      this.moving = true;
      clearTimeout(this.timer);
      this.timer = window.setTimeout(() => { this.moving = false; }, reducedMotion() ? 50 : 420);
    }
  }

  private down(e: PointerEvent) {
    if (this.drag || !e.isPrimary) return;
    this.drag = { y: e.clientY, start: this.offset, samples: [{ y: e.clientY, t: performance.now() }], captured: false, id: e.pointerId };
    // follow the pointer on the window so a mouse drag that leaves the handle keeps working
    window.addEventListener('pointermove', this.onMove);
    window.addEventListener('pointerup', this.onUp);
    window.addEventListener('pointercancel', this.onUp);
  }

  private onMove = (e: PointerEvent) => this.move(e);
  private onUp = (e: PointerEvent) => {
    if (!this.drag || e.pointerId !== this.drag.id) return;
    window.removeEventListener('pointermove', this.onMove);
    window.removeEventListener('pointerup', this.onUp);
    window.removeEventListener('pointercancel', this.onUp);
    this.up(e);
  };

  private move(e: PointerEvent) {
    const d = this.drag;
    if (!d || e.pointerId !== d.id) return;
    const dy = e.clientY - d.y;
    if (!d.captured) {
      if (Math.abs(dy) < 6) return;
      d.captured = true;
      this.moving = true;
    }
    d.samples.push({ y: e.clientY, t: performance.now() });
    if (d.samples.length > 6) d.samples.shift();
    let o = d.start + dy;
    const H = this.bodyH;
    // friction instead of a hard stop at both ends
    if (o < 0) o = -Math.pow(-o, 0.72);
    if (o > H) o = H + Math.pow(o - H, 0.72);
    this.offset = o;
    this.apply(false);
    this.onChange?.();
  }

  private up(e: PointerEvent) {
    const d = this.drag;
    if (!d || e.pointerId !== d.id) return;
    this.drag = null;
    if (!d.captured) { this.apply(false); return; }
    // velocity over the last 100 ms of the gesture, so a pause before the flick does not dilute it
    const b = d.samples[d.samples.length - 1];
    const a = d.samples.find((x) => b.t - x.t <= 100 && x !== b) ?? b;
    const v = a === b ? 0 : (b.y - a.y) / Math.max(1, b.t - a.t); // px per ms, positive = downward
    const H = this.bodyH;
    const open = Math.abs(v) > 0.35 ? v < 0 : this.offset < H / 2;
    // swallow the click that follows a drag so a tab under the finger is not activated
    const swallow = (ev: Event) => ev.stopPropagation();
    this.head.addEventListener('click', swallow, true);
    window.setTimeout(() => this.head.removeEventListener('click', swallow, true), 60);
    this.open = open;
    this.offset = open ? 0 : H;
    this.apply(true);
    this.el.classList.toggle('is-open', open);
    this.onChange?.();
  }
}
