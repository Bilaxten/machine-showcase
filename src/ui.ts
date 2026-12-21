import { reducedMotion } from './motion';

/** The button pressed last (a click does not focus a button in Safari). */
let lastPressed: HTMLElement | null = null;
document.addEventListener('pointerdown', (e) => { lastPressed = (e.target as HTMLElement | null)?.closest?.('button') ?? null; }, true);

export const isMobile = () => window.matchMedia('(max-width: 720px)').matches;

/** The phone dock (five labelled buttons and a More group): a narrow window, or a phone held sideways (a touch screen with little height). */
export const PHONE_DOCK = '(max-width: 720px), (pointer: coarse) and (max-height: 500px)';
export const isPhoneDock = () => window.matchMedia(PHONE_DOCK).matches;

/** Shows an element that is `hidden`, then lets CSS fade it in on the next frame. */
function reveal(el: HTMLElement) {
  el.hidden = false;
  void el.offsetWidth;
  el.classList.add('open');
}

function conceal(el: HTMLElement) {
  el.classList.remove('open');
  // hidden once the fade has really ended (a busy page, WebKit under load, delivers a plain timer late); the timer stays as the fallback
  const done = () => { el.removeEventListener('transitionend', onEnd); window.clearTimeout(timer); if (!el.classList.contains('open')) el.hidden = true; };
  const onEnd = (e: TransitionEvent) => { if (e.target === el && e.propertyName === 'opacity') done(); };
  const timer = window.setTimeout(done, reducedMotion() ? 20 : 320);
  el.addEventListener('transitionend', onEnd);
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';
const popovers = new Set<Popover>();

/**
 * Escape closes ONE layer: the highest rank that is open (dialogs and popovers 4, a bar panel 3, the tour or story 2, a card 1, the
 * phone sheet 0). Each layer says whether it is open and how it closes; no module listens for Escape on its own.
 */
const layers: { rank: number; open: () => boolean; close: () => void }[] = [];
export const addLayer = (rank: number, open: () => boolean, close: () => void) => { layers.push({ rank, open, close }); };
/** A popover or a dialog is open (the story waits while one is). */
export const dialogOpen = () => layers.some((l) => l.rank === 4 && l.open());
window.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || e.ctrlKey || e.metaKey || e.altKey) return;
  let top: (typeof layers)[number] | undefined;
  for (const l of layers) if (l.open() && (!top || l.rank > top.rank)) top = l;
  if (!top) return;
  e.stopImmediatePropagation();
  top.close();
}, true);

/**
 * A popover anchored above its trigger. It scales out of the trigger, closes on Esc, on a press
 * outside it, and when another popover opens.
 */
export class Popover {
  /** Width in px (placed within the viewport). */
  width = 340;
  /** The element it is anchored to now: its own trigger, or another one that asked for it with `openFrom` (marked `data-popover-for="<id>"`). */
  private cur: HTMLElement;
  constructor(readonly el: HTMLElement, readonly trigger: HTMLElement) {
    this.cur = trigger;
    if (!el.hasAttribute('tabindex')) el.tabIndex = -1;
    popovers.add(this);
    addLayer(4, () => this.isOpen, () => this.close(true));
    trigger.addEventListener('click', () => this.toggle());
    // an open popover follows a resize or a turn of the phone (or closes when its trigger is gone from the screen)
    window.addEventListener('resize', () => { if (!this.isOpen) return; if (this.cur.getClientRects().length) this.place(); else this.close(); });
    // the keyboard stays inside: Tab past either end closes it and goes on from its trigger
    el.addEventListener('keydown', (e) => {
      if (e.key !== 'Tab') return;
      const items = this.items();
      if (items.length && (e.shiftKey ? document.activeElement !== items[0] : document.activeElement !== items[items.length - 1])) return;
      e.preventDefault();
      this.close(true);
    });

    document.addEventListener('pointerdown', (e) => {
      const t = e.target as HTMLElement | null;
      if (this.isOpen && !el.contains(t) && !trigger.contains(t) && !t?.closest?.(`[data-popover-for="${el.id}"]`)) this.close();
    });
  }

  /** Opens (or closes, when it is open from the same element) anchored to another trigger. */
  toggleFrom(from: HTMLElement) {
    if (this.isOpen && this.cur === from) { this.close(); return; }
    if (this.isOpen) this.close();
    this.cur = from;
    this.open();
  }

  get isOpen() { return this.el.classList.contains('open'); }

  toggle() { if (this.isOpen) this.close(); else this.open(); }

  private items() { return [...this.el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.offsetParent !== null); }

  open() {
    for (const p of popovers) if (p !== this) p.close();
    this.place();
    reveal(this.el);
    this.cur.setAttribute('aria-expanded', 'true');
    (this.items()[0] ?? this.el).focus({ preventScroll: true }); // a dialog takes the keyboard in
  }

  close(returnFocus = false) {
    if (!this.isOpen) return;
    // focus inside would be lost to the page: it goes back to the trigger
    const inside = this.el.contains(document.activeElement);
    conceal(this.el);
    this.cur.setAttribute('aria-expanded', 'false');
    if (returnFocus || inside) this.cur.focus({ preventScroll: true });
  }

  /** Opens below a trigger in the top half of the screen (the header), above one in the bottom half. */
  private place() {
    const r = this.cur.getBoundingClientRect();
    const w = Math.min(this.width, window.innerWidth - 16);
    this.el.style.width = `${w}px`;
    const left = Math.min(window.innerWidth - w - 8, Math.max(8, r.left + r.width / 2 - w / 2));
    this.el.style.left = `${left}px`;
    const below = r.top < window.innerHeight / 2;
    this.el.style.top = below ? `${r.bottom + 10}px` : '';
    this.el.style.bottom = below ? '' : `${window.innerHeight - r.top + 10}px`;
    this.el.style.transformOrigin = `${r.left + r.width / 2 - left}px ${below ? '0' : '100%'}`;
  }
}

/** A modal dialog with a focus trap, Esc to close and focus restored to the opener. */
export class Modal {
  private opener: HTMLElement | null = null;
  private card: HTMLElement;
  /** Runs when it closes, however it was closed (its own buttons, Escape). */
  onClose?: () => void;

  constructor(readonly el: HTMLElement) {
    this.card = el.querySelector<HTMLElement>('.modal-card')!;
    addLayer(4, () => this.isOpen, () => this.close());
    el.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => this.close()));
    el.addEventListener('keydown', (e) => {
      if (e.key !== 'Tab') return;
      const items = [...this.card.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.offsetParent !== null);
      if (!items.length) return;
      const first = items[0], last = items[items.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === this.card)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    });
  }

  get isOpen() { return this.el.classList.contains('open'); }

  open() {
    // Safari does not focus a button on click: fall back to the button that was pressed last, so Esc returns focus to it
    const act = document.activeElement as HTMLElement | null;
    this.opener = act && act !== document.body ? act : lastPressed;
    for (const p of popovers) p.close();
    reveal(this.el);
    this.card.focus({ preventScroll: true });
  }

  close() {
    if (!this.isOpen) return;
    conceal(this.el);
    this.opener?.focus({ preventScroll: true });
    this.onClose?.();
  }
}

/** Wires every .collapse button to fold its panel (desktop). */
export function wireCollapsibles(onToggle: () => void) {
  document.querySelectorAll<HTMLButtonElement>('.panel .collapse').forEach((btn) => {
    const panel = btn.closest<HTMLElement>('.panel')!;
    btn.addEventListener('click', () => {
      const collapsed = panel.classList.toggle('collapsed');
      btn.setAttribute('aria-expanded', String(!collapsed));
      onToggle();
    });
  });
}
