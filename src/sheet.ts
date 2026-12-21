import { reducedMotion } from './motion';

export type Snap = 'closed' | 'peek' | 'full';

/**
 * The mobile bottom sheet. A drag handle plus tabs on top, a body underneath. It has three rests: closed, a peek (about a third of
 * the window: the part name, two lines and the request button) and full. It can be dragged with the finger (rubber-banding past
 * the ends) and flicked between them; velocity wins over distance. The handle also toggles peek and full with a tap.
 * Elements in `followers` ride on top of the sheet by the same amount.
 */
export class Sheet {
  open = false;
  snap: Snap = 'closed';
  moving = false;
  tab = 'parts';
  /** Snap a tab opens at when it was not showing (the Configure tab shows all of its content: 'full'); other tabs open at the peek. */
  tabSnap: Record<string, Snap> = {};
  onChange?: () => void;
  /** A tab is being shown; `fresh` = the sheet was closed or showed another tab until now. */
  onShow?: (tab: string, fresh: boolean) => void;
  private offset = 0; // 0 = full, bodyH = only the head shows, in between = the peek
  private drag: { y: number; start: number; samples: { y: number; t: number }[]; captured: boolean; id: number } | null = null;
  private timer = 0;
  private followers: HTMLElement[] = [];
  private headH = 0;

  private handle: HTMLElement | null;

  constructor(private el: HTMLElement, private head: HTMLElement, private body: HTMLElement) {
    head.addEventListener('pointerdown', (e) => this.down(e));
    this.handle = head.querySelector<HTMLElement>('.sheet-handle');
    this.handle?.addEventListener('click', () => { if (!this.open) this.show(this.tab); else this.setOpen(true, this.snap === 'peek' ? 'full' : 'peek'); });
    const tabs = [...head.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    tabs.forEach((b) => {
      b.addEventListener('click', () => {
        if (this.open && this.tab === b.dataset.tab) this.setOpen(false);
        else this.show(b.dataset.tab!);
      });
      b.addEventListener('keydown', (e) => {
        const shown = tabs.filter((x) => !x.hidden); // a tab a product does not have (Configure) is skipped
        const i = shown.indexOf(b);
        const to = e.key === 'ArrowRight' ? shown[(i + 1) % shown.length] : e.key === 'ArrowLeft' ? shown[(i + shown.length - 1) % shown.length] : null;
        if (to) { e.preventDefault(); to.focus(); this.show(to.dataset.tab!); }
      });
    });
    window.addEventListener('resize', () => this.apply(false));
    // the head changes height (the tour shrinks it): the peek is measured against it, so the sheet finds its place again
    new ResizeObserver(() => { const h = head.offsetHeight; if (h !== this.headH) { this.headH = h; this.apply(false); } }).observe(head);
    this.apply(false);
  }

  follow(...els: HTMLElement[]) { this.followers.push(...els); this.apply(false); }

  private get bodyH() { return this.body.offsetHeight; }

  /** Pixels of the body that show in the peek: about a third of the window in all (head included), never more than the body has. */
  private get peekBody() { return Math.min(this.bodyH, Math.max(150, Math.round(window.innerHeight * 0.33) - this.head.offsetHeight)); }

  private offsetOf(snap: Snap) { return snap === 'full' ? 0 : snap === 'peek' ? this.bodyH - this.peekBody : this.bodyH; }

  /** Pixels of the sheet body currently showing. */
  get lift() { return Math.max(0, this.bodyH - this.offset); }

  show(tab: string, snap?: Snap) {
    const fresh = !this.open || this.tab !== tab;
    this.tab = tab;
    this.el.dataset.tab = tab;
    this.el.querySelectorAll<HTMLButtonElement>('[role="tab"]').forEach((b) => {
      const on = b.dataset.tab === tab;
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
    });
    this.onShow?.(tab, fresh);
    // without a snap: an open sheet keeps its height, a closed one opens to the peek
    this.setOpen(true, snap ?? (fresh ? this.tabSnap[tab] : undefined) ?? (this.open ? this.snap : 'peek'));
    this.onChange?.();
  }

  setOpen(open: boolean, snap: Snap = 'peek') {
    this.open = open;
    this.snap = open ? snap : 'closed';
    this.offset = this.offsetOf(this.snap);
    this.apply(true);
    this.el.classList.toggle('is-open', open);
    this.onChange?.();
  }

  private apply(animate: boolean) {
    if (!this.drag) this.offset = this.offsetOf(this.snap);
    this.el.dataset.snap = this.snap;
    this.handle?.setAttribute('aria-expanded', String(this.snap === 'full'));
    this.el.classList.toggle('dragging', !!this.drag);
    document.body.dataset.sheet = this.open ? 'open' : 'closed'; // picks the 320 ms open / 220 ms close duration for the sheet and its followers
    this.el.style.transform = `translate3d(0,${this.offset}px,0)`;
    const lift = this.lift;
    document.documentElement.style.setProperty('--sheet-lift', `${lift}px`); // for things that sit above the sheet but cannot be followers (the tour's airflow legend)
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
    // the three rests, top to bottom; a flick goes on to the next one in its direction, a slow drag to the nearest
    const rests: [Snap, number][] = [['full', this.offsetOf('full')], ['peek', this.offsetOf('peek')], ['closed', this.offsetOf('closed')]];
    let to = rests.reduce((a, b) => (Math.abs(b[1] - this.offset) < Math.abs(a[1] - this.offset) ? b : a));
    if (Math.abs(v) > 0.35) {
      const from = this.offset;
      to = v < 0 ? [...rests].reverse().find((r) => r[1] < from - 8) ?? rests[0] : rests.find((r) => r[1] > from + 8) ?? rests[rests.length - 1];
    }
    // swallow the click that follows a drag so a tab under the finger is not activated
    const swallow = (ev: Event) => ev.stopPropagation();
    this.head.addEventListener('click', swallow, true);
    window.setTimeout(() => this.head.removeEventListener('click', swallow, true), 60);
    this.open = to[0] !== 'closed';
    this.snap = to[0];
    this.apply(true);
    this.el.classList.toggle('is-open', this.open);
    this.onChange?.();
  }
}
