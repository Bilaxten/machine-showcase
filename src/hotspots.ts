import { Box3, Object3D, Raycaster, Vector3 } from 'three';
import type { Rig } from './rig';
import { boxCorners, screenRect, type Flight, type Stage } from './stage';
import { resolveView, t, type HotspotDef, type Lang, type Product, type View, type ViewMode } from './types';

interface Spot {
  def: HotspotDef;
  n: number;
  /** World-space anchor object (worldAnchor hotspots). */
  anchor: Object3D | null;
  /** Anchor in the part's local space (part hotspots). */
  local: Vector3;
  obj: Object3D | null;
  dot: HTMLButtonElement;
  /** Where the dot is drawn (the projected anchor, moved apart from its neighbours when they overlap). */
  x: number;
  y: number;
  /** The projected anchor itself. */
  ax: number;
  ay: number;
  behind: boolean;
  occluded: boolean;
  occludedSince: number;
  /** Left out: on top of a nearer number, or behind the machine right beside one. */
  stacked: boolean;
  /** Its part is not there to point at: taken off by the view mode, or (a part of the outside) behind another part. */
  covered: boolean;
  dist: number;
}

export interface OpenOptions {
  instant?: boolean;
  /** Explode amount (0-100) for this opening; overrides the hotspot's own. */
  explode?: number;
  /** View mode for this opening; overrides the hotspot's own. */
  view?: ViewMode;
  /** Older form of `view`: x-ray on or off. */
  ghost?: boolean;
  /** Parts to highlight; default: the hotspot's part. */
  highlight?: string[];
  /** Authored camera pose for this opening (a tour step's own); default: the hotspot's `view`. */
  camera?: View;
  /** A sub-part focus (parts list): the camera frames this part at a 3/4 angle, other pins hide, explode and view mode stay as they are. */
  frame?: string;
  /** Camera flight: seconds, 'tour' (the tour's slow dolly), or by the table scaled by distance (default). */
  flight?: Flight;
  /** Seconds of the view-mode fade (default: T.fade; the tour passes T.tourFade). */
  viewFade?: number;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const mobileQuery = window.matchMedia('(max-width: 720px)');
/** Dot diameter plus a small gap: dots closer than this are moved apart. */
const DOT_GAP = 30;
/** Share of the free area (what the header, panels and bar leave) that a framed part fills; the rest is its safe margin. */
const FRAME_FILL = 0.76;
const pad2 = (n: number) => String(n).padStart(2, '0');

/**
 * Screen-space hotspots. Each is a DOM dot projected from a 3D anchor every frame.
 * Opening plays: dot -> solid leader line with one elbow -> card -> title -> text.
 * On desktop the card is docked at the right edge, beside the model (the framing reserves that strip, see `reserveRight`);
 * on phones the text lives in the bottom sheet's Info tab instead.
 */
export class Hotspots {
  private spots: Spot[] = [];
  private raycaster = new Raycaster();
  private tmp = new Vector3();
  private occCursor = 0;
  private lastOcclusion = 0;
  private openSpot: Spot | null = null;
  /** The view as the visitor had it before a card changed it, and their own camera moves when the card opened; null: nothing to give back. */
  private before: { view: ViewMode; explode: number; moves: number } | null = null;
  /** The open anchor has been in plain sight, at this count of the visitor's own camera moves; -1 = never (see updateOcclusion). */
  private seenAt = -1;
  private panelH = 0;
  private panelW = 0;
  private openToken = 0;
  /** A sub-part is focused: only the open pin shows. */
  private frameId: string | null = null;
  private keepPathUntil = 0;
  private panelRect = { l: 0, t: 0, r: 0, b: 0 };
  private measuredAt = 0;
  radius = 1;
  lang: Lang = 'en';
  /** A part the visitor turns out of sight takes its card with it after a moment, except during the tour. */
  autoClose = true;
  onChange?: (id: string | null) => void;
  onHover?: (partId: string | null) => void;

  private panel = document.getElementById('hs-panel')!;
  private panelTitle = this.panel.querySelector('h3')!;
  private panelBody = this.panel.querySelector('p')!;
  private panelIndex = this.panel.querySelector('.hs-index')!;
  private infoTitle = document.getElementById('info-title')!;
  private infoBody = document.getElementById('info-body')!;
  private infoIndex = document.getElementById('info-index')!;
  private svg = document.getElementById('leaders') as unknown as SVGSVGElement;
  private path = document.createElementNS(SVG_NS, 'path');
  /** Short ticks from a moved-apart dot back to the point it marks. */
  private ticks = document.createElementNS(SVG_NS, 'path');
  private host = document.getElementById('hotspots')!;

  constructor(private stage: Stage, private rig: Rig, private product: Product) {
    this.path.setAttribute('pathLength', '1');
    this.path.classList.add('leader');
    this.svg.appendChild(this.path);
    this.ticks.classList.add('tick');
    this.svg.appendChild(this.ticks);

    product.hotspots.forEach((def, i) => {
      const part = this.rig.parts.get(def.part);
      let anchor: Object3D | null = null;
      const local = new Vector3();
      if (def.worldAnchor) {
        anchor = new Object3D();
        anchor.position.fromArray(def.worldAnchor);
        stage.scene.add(anchor);
      } else if (part) {
        if (def.anchor) local.fromArray(def.anchor);
        else {
          // centre of the part's bounding box, in part space
          const c = rig.bounds(part.obj).getCenter(new Vector3());
          local.copy(part.obj.worldToLocal(c));
        }
      } else {
        console.warn(`[hotspots] "${def.id}": part "${def.part}" not found, skipped`);
        return;
      }
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.className = 'hs-dot';
      dot.textContent = String(i + 1);
      dot.dataset.id = def.id;
      dot.addEventListener('click', (e) => { e.stopPropagation(); if (!this.passedOn) this.toggle(def.id); });
      dot.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') this.onHover?.(def.part); });
      dot.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') this.onHover?.(null); });
      this.host.appendChild(dot);
      this.spots.push({ def, n: i + 1, anchor, local, obj: part?.obj ?? null, dot, x: 0, y: 0, ax: 0, ay: 0, behind: false, occluded: false, occludedSince: 0, stacked: false, covered: false, dist: 0 });
      dot.addEventListener('wheel', (e) => { e.preventDefault(); stage.renderer.domElement.dispatchEvent(new WheelEvent('wheel', e)); }, { passive: false });
    });
    this.relabel();
    this.passToView();
    this.panel.querySelector('.hs-close')!.addEventListener('click', () => this.close(true));
    // the layout turned between phone and desktop with a card open (a phone rotated): frame the part again for the free area it has now
    mobileQuery.addEventListener('change', () => {
      const s = this.openSpot;
      if (s && document.body.dataset.mode !== 'tour') void this.open(s.def.id, { instant: true, frame: this.frameId ?? undefined, explode: this.rig.explodeT * 100 });
    });
  }

  /** The last press on a number went on to the 3D view (a drag or a pinch), so it opens no card. */
  private passedOn = false;

  /**
   * The numbers must not block the view. A press on one stays a press on the number until the pointer moves, or a second finger comes
   * down; from then on it is the view's: the canvas is handed the press and captures the pointer (orbit, pan, pinch).
   */
  private passToView() {
    const down = new Set<number>();
    let held: PointerEvent[] = [];
    const pass = () => {
      this.passedOn ||= held.length > 0;
      for (const e of held.splice(0)) this.stage.renderer.domElement.dispatchEvent(new PointerEvent('pointerdown', e));
    };
    window.addEventListener('pointerdown', (e) => {
      if (!e.isTrusted) return;
      if (e.isPrimary) { down.clear(); held = []; this.passedOn = false; }
      down.add(e.pointerId);
      if (this.host.contains(e.target as Node) && e.button === 0) held.push(e);
      if (down.size > 1) pass();
    }, true);
    window.addEventListener('pointermove', (e) => { if (held.some((h) => h.pointerId === e.pointerId && Math.hypot(e.clientX - h.clientX, e.clientY - h.clientY) > 6)) pass(); }, true);
    for (const type of ['pointerup', 'pointercancel'] as const) window.addEventListener(type, (e) => { down.delete(e.pointerId); held = held.filter((h) => h.pointerId !== e.pointerId); }, true);
  }

  /** A part now shows another node (configurator): spots anchored to it follow, and a centred anchor is measured again on the new node. */
  rebind() {
    for (const s of this.spots) {
      if (s.anchor) continue;
      const part = this.rig.parts.get(s.def.part);
      if (!part) continue;
      s.obj = part.obj;
      if (s.def.anchor) continue;
      const c = this.rig.bounds(part.obj).getCenter(new Vector3());
      s.local.copy(part.obj.worldToLocal(c));
    }
  }

  /**
   * World position of a spot's anchor. A part that spins (fan, spools) is anchored to its un-spun
   * transform, so the dot and its leader stay put while it turns and still follow the explode.
   */
  worldOf(s: Spot, out: Vector3): Vector3 {
    if (s.anchor) return s.anchor.getWorldPosition(out);
    this.rig.unspunWorld(s.obj!, s.local, out);
    // the section took the point away: the number moves back onto the cut face
    out.z = Math.min(out.z, this.rig.cut.value.w);
    return out;
  }

  /** Current world anchor of a hotspot (for tests). */
  anchorOf(id: string): Vector3 | null {
    const s = this.spots.find((x) => x.def.id === id);
    return s ? this.worldOf(s, new Vector3()) : null;
  }

  /** The sub-part the camera is framed on (parts list), or null. */
  get framing() { return this.frameId; }
  get openId() { return this.openSpot?.def.id ?? null; }
  get count() { return this.spots.length; }
  ids(): string[] { return this.spots.map((s) => s.def.id); }
  numberOf(hotspotId: string): number { return this.spots.find((s) => s.def.id === hotspotId)?.n ?? 0; }
  defOf(id: string): HotspotDef | undefined { return this.spots.find((s) => s.def.id === id)?.def; }

  /** Dots are decoration during the intro; they come back once the user starts. */
  /** Whether opening a hotspot applies its authored explode amount. */
  autoExplode = true;

  set visible(on: boolean) { this.host.classList.toggle('off', !on); this.host.inert = !on; }

  relabel() {
    for (const s of this.spots) {
      const name = t(s.def.title, this.lang);
      // the accessible name is also shown on hover and keyboard focus (a tooltip drawn by CSS from data-name)
      s.dot.setAttribute('aria-label', `${s.n}. ${name}`);
      s.dot.dataset.name = name;
    }
    if (this.openSpot) this.fill(this.openSpot);
  }

  private fillInfo(s: Spot) {
    const index = `${pad2(s.n)} / ${pad2(this.product.hotspots.length)}`;
    this.infoTitle.textContent = this.titleOf(s);
    this.infoBody.textContent = t(s.def.body, this.lang);
    this.infoIndex.textContent = index;
  }

  /** The card's name: the category's, or the sub-part the camera is framed on (a sub-item of the parts list). */
  private titleOf(s: Spot): string {
    const sub = this.frameId ? this.product.parts.find((p) => p.id === this.frameId) : undefined;
    return sub ? t(sub.name, this.lang) : t(s.def.title, this.lang);
  }

  private fill(s: Spot) {
    const title = this.titleOf(s), body = t(s.def.body, this.lang);
    const index = `${pad2(s.n)} / ${pad2(this.product.hotspots.length)}`;
    this.panelTitle.textContent = this.infoTitle.textContent = title;
    this.panelBody.textContent = this.infoBody.textContent = body;
    this.panelIndex.textContent = this.infoIndex.textContent = index;
  }

  toggle(id: string) { return this.openSpot?.def.id === id ? this.close(true) : this.open(id); }

  /**
   * An authored pose of `part`, moved with that part from the explode amount it was authored for to `explodeT`
   * (a plain translation: at the authored amount it is the pose itself).
   */
  poseAt(view: View, part: string, explodeT: number): View {
    const shift = this.rig.displacementAt(part, explodeT).sub(this.rig.displacementAt(part, (view.explode ?? 0) / 100));
    const add = (v: View['target']) => new Vector3().fromArray(v).add(shift).toArray();
    return { position: add(view.position), target: add(view.target) };
  }

  /**
   * The authored direction, framed on `parts` as they will sit at explode amount `t`: the camera aims at the middle of their
   * projected box and stands far enough that it fills `FRAME_FILL` of the free area the open panels leave (insets), so the
   * selected part is whole, with a margin, and never under the header or a panel. `threeQuarter` turns an end-on direction
   * (down the engine axis) to a front 3/4 one. Read on the move's first frame, once the layout settled.
   */
  private framed(view: View, parts: string[], t: number, threeQuarter = false): View {
    const box = new Box3();
    for (const p of parts) box.union(this.rig.partBox(p, t));
    if (box.isEmpty()) return view;
    const c0 = box.getCenter(new Vector3());
    let dir = new Vector3().fromArray(view.position).sub(new Vector3().fromArray(view.target)).normalize();
    if (threeQuarter) {
      const sx = dir.x < 0 ? -1 : 1, yz = Math.hypot(dir.y, dir.z) || 1;
      if (Math.abs(dir.x) > 0.62) dir.set(sx * 0.62, (dir.y / yz) * 0.78, (dir.z / yz) * 0.78);
      if (dir.y < 0.22) { dir.y = 0.22; }
      if (Math.abs(dir.z) < 0.35) dir.z = 0.5;
      dir.normalize();
    }
    else {
      // a part in the aft two thirds is seen side-on: from the front quarter the fan's blades fill the foreground and cut across it
      const all = this.rig.bounds();
      if (c0.x > all.min.x + 0.3 * (all.max.x - all.min.x) && dir.x < -0.1) {
        const yz = Math.hypot(dir.y, dir.z) || 1;
        dir.set(-0.1, (dir.y / yz) * 0.995, (dir.z / yz) * 0.995).normalize();
      }
    }
    // in a room the part is framed from where the camera may stand
    if (this.stage.fence) { const at = c0.clone().addScaledVector(dir, new Vector3().fromArray(view.position).distanceTo(new Vector3().fromArray(view.target)) * this.stage.frameScale()); this.stage.fence.limit(at, c0, t); dir = at.sub(c0).normalize(); }
    const pts = boxCorners(box);
    const c = c0.clone().add(this.stage.silhouetteShift(pts, dir, c0));
    let dist = this.stage.fitPointsDistance(pts, dir, FRAME_FILL, c) / this.stage.frameScale();
    // an authored close-up is never pulled in: the framing only stands further out when the part would not fit (or sit inside the margin)
    if (!threeQuarter) dist = Math.max(dist, new Vector3().fromArray(view.position).distanceTo(new Vector3().fromArray(view.target)));
    return { ...view, position: c.clone().addScaledVector(dir, dist).toArray(), target: c.toArray() };
  }

  /** Opens one hotspot (closing any other first): fly the camera, then play the reveal. */
  async open(id: string, opts: OpenOptions = {}) {
    const spot = this.spots.find((s) => s.def.id === id);
    if (!spot) return;
    const { instant = false } = opts;
    const token = ++this.openToken;
    // switching from another callout: let the old one fade out (150 ms) before its text is replaced, so it dissolves instead of swapping
    const fading = this.panel.classList.contains('open') && !instant;
    this.hidePanel();
    this.remember();
    this.before!.moves = this.stage.handMoves;
    this.openSpot = spot;
    this.seenAt = -1;
    this.frameId = opts.frame ?? null; // before the card is filled: a sub-part names the card
    this.spots.forEach((s) => s.dot.classList.toggle('active', s === spot));
    const sel = new Set(opts.frame ? [opts.frame] : opts.highlight ?? [spot.def.part]);
    this.rig.highlight(sel);
    this.rig.isolate(sel); // the others fade to a ghost, the selected part lifts a little towards the camera
    if (fading) {
      this.fillInfo(spot);
      window.setTimeout(() => { if (token === this.openToken) { this.fill(spot); this.measurePanel(); } }, 160);
    } else this.fill(spot);
    this.measurePanel();
    const view = opts.frame ? undefined : opts.view ?? resolveView(undefined, opts.ghost) ?? resolveView(spot.def.viewMode, spot.def.ghost);
    if (view !== undefined) this.rig.setViewMode(view, instant, opts.viewFade);
    this.onChange?.(id);
    const jobs: Promise<unknown>[] = [];
    // `autoExplode` off (?noautoexplode=1): a hotspot no longer explodes/assembles the model by itself; only an explicit amount does
    const explode = opts.frame ? undefined : opts.explode ?? (this.autoExplode ? spot.def.explode : undefined);
    const targetT = explode !== undefined ? explode / 100 : this.rig.explodeT;
    if (explode !== undefined) {
      if (instant) this.rig.setExplode(targetT);
      else jobs.push(this.rig.animateExplode(targetT));
    }
    // one move to the authored pose of this opening (read on the move's first frame, once the layout settled)
    // a hotspot's own pose is re-aimed at the middle of its part, so the part ends up in the middle of the free area (an authored tour pose stays as written)
    const pose = opts.camera ?? spot.def.view;
    const shown = opts.frame ? [opts.frame] : opts.highlight ?? [spot.def.part];
    const subView = opts.frame ? this.rig.parts.get(opts.frame)?.def.view ?? pose : undefined;
    if (subView) jobs.push(this.stage.focusView(() => this.framed(this.poseAt(subView, opts.frame!, targetT), [opts.frame!], targetT, true), instant, opts.flight));
    else if (pose) jobs.push(this.stage.focusView(() => (opts.camera ? this.poseAt(pose, spot.def.part, targetT) : this.framed(this.poseAt(pose, spot.def.part, targetT), shown, targetT)), instant, opts.flight));
    await Promise.all(jobs);
    if (token !== this.openToken) return; // superseded by another click
    this.measurePanel();
    this.panel.classList.add('open');
  }

  /** Notes the visitor's own view before a card (or a part focus) changes it; the first of a row of cards counts. */
  remember() { this.before ??= { view: this.rig.viewMode, explode: this.rig.explodeGoal, moves: this.stage.handMoves }; }
  /** The camera was placed by a link, not by the visitor's hand. */
  placed() { if (this.before) this.before.moves = this.stage.handMoves; }
  /** The visitor chose a view themself (or a reset, a link, the tour's end did): there is nothing to give back. */
  forget() { this.before = null; }
  /** The view mode the visitor had before the open card. */
  get ownView() { return this.before?.view ?? this.rig.viewMode; }
  /**
   * The view the visitor had before the card: its mode, its explode amount, and the whole machine in the frame (`whole` false: the mode
   * alone, the explode control moves the rest). A camera the visitor has moved since the card opened leaves everything as they put it.
   */
  giveBack(whole = true) {
    const b = this.before;
    this.before = null;
    if (!b) { if (whole) this.stage.refitWhole(); return; }
    if (this.stage.handMoves !== b.moves) return;
    if (this.rig.viewMode !== b.view) this.rig.setViewMode(b.view);
    if (!whole) return;
    if (Math.abs(this.rig.explodeGoal - b.explode) > 0.002) void this.rig.animateExplode(b.explode);
    void this.stage.resetView();
  }

  /** Closes the card. `refit`: the visitor closed it (not another move taking over): the view they had before it comes back. */
  close(refit = false) {
    if (!this.openSpot) { if (refit && this.before) this.giveBack(); return; }
    this.openToken++;
    this.openSpot = null;
    this.frameId = null;
    this.spots.forEach((s) => s.dot.classList.remove('active'));
    this.rig.highlight(new Set());
    this.rig.isolate(new Set());
    this.hidePanel();
    this.onChange?.(null);
    if (refit) this.giveBack();
  }

  private hidePanel() {
    this.panel.classList.remove('open');
    this.path.classList.remove('draw'); // fades out; the path stays in place until the fade is done
    this.keepPathUntil = performance.now() + 170;
    this.panelRect = { l: 0, t: 0, r: 0, b: 0 };
  }

  private measurePanel() {
    this.panelW = this.panel.offsetWidth;
    this.panelH = this.panel.offsetHeight;
  }

  /** Per-frame: project anchors, throttled occlusion test, panel and leader layout. */
  update(now: number) {
    const w = window.innerWidth, h = window.innerHeight;
    const cam = this.stage.camera;
    for (const s of this.spots) {
      this.worldOf(s, this.tmp);
      s.dist = cam.position.distanceTo(this.tmp);
      this.tmp.project(cam);
      s.behind = this.tmp.z > 1;
      s.ax = s.x = (this.tmp.x * 0.5 + 0.5) * w;
      s.ay = s.y = (-this.tmp.y * 0.5 + 0.5) * h;
    }
    this.declutter();
    for (const s of this.spots) s.dot.style.transform = `translate3d(${s.x.toFixed(1)}px,${s.y.toFixed(1)}px,0) translate(-50%,-50%)`;
    // raycasts only while the dots are shown (the intro hides them: ~130 ms of ray tests on a phone during the first frames)
    if (now - this.lastOcclusion > 120 && !this.host.classList.contains('off')) {
      this.lastOcclusion = now;
      this.updateOcclusion(now);
    }
    this.layout(w, h);
    // the open callout always sits above every dot: a dot that would peek through it is hidden
    const r = this.panelRect;
    for (const s of this.spots) {
      const under = r.r > r.l && s !== this.openSpot && s.x > r.l - 14 && s.x < r.r + 14 && s.y > r.t - 14 && s.y < r.b + 14;
      s.dot.style.visibility = s.behind || under || s.stacked || (this.out(s) && s !== this.openSpot) ? 'hidden' : 'visible';
      s.dot.classList.toggle('quiet', !!this.openSpot && s !== this.openSpot && (!!this.frameId || s.occluded));
    }
  }

  /**
   * Dots whose projected anchors are closer than a dot is wide would stack and overdraw their numbers (the front view
   * puts five anchors within one dot's reach). They are pushed apart to a clear gap (the open dot stays where it is,
   * the others give way) and a short tick joins each moved dot to the point it marks.
   */
  private declutter() {
    const tour = document.body.dataset.mode === 'tour';
    // the dot is 34 px on phones (touch targets): the gap follows its real size, or the numbers overlap
    // a phone asks for more: the 40 px touch areas of two dots never overlap (--hs-gap, src/ui4.css)
    const phone = window.matchMedia('(max-width: 720px)').matches;
    const gap = Math.max(DOT_GAP, (this.spots[0]?.dot.offsetWidth || 26) + 6, phone ? this.touchGap() : 0);
    // numbers that pile up (seen from the front) are thinned out, not spread: the open one stays, then those in plain sight, the nearest first
    const size = this.spots[0]?.dot.offsetWidth || 26;
    const live: Spot[] = [];
    const rank = (s: Spot) => (s === this.openSpot ? 0 : s.occluded ? 2 : 1);
    for (const s of this.spots.filter((s) => !s.behind && (!this.out(s) || s === this.openSpot) && (!tour || s === this.openSpot) && !(this.frameId && s !== this.openSpot)).sort((a, b) => rank(a) - rank(b) || a.dist - b.dist)) {
      s.stacked = live.some((k) => Math.hypot(k.ax - s.ax, k.ay - s.ay) < size * (s.occluded ? 1 : 0.6));
      if (!s.stacked) live.push(s);
    }
    live.sort((a, b) => a.n - b.n);
    for (let it = 0; it < 24; it++) {
      let moved = false;
      for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++) {
        const a = live[i], b = live[j];
        let dx = b.x - a.x, dy = b.y - a.y;
        let d = Math.hypot(dx, dy);
        if (d >= gap - 0.5) continue;
        if (d < 0.01) { const ang = (j * 2.399) % (Math.PI * 2); dx = Math.cos(ang); dy = Math.sin(ang); d = 1; }
        const push = (gap - d) / d;
        const wa = a === this.openSpot ? 0 : b === this.openSpot ? 1 : 0.5;
        a.x -= dx * push * wa; a.y -= dy * push * wa;
        b.x += dx * push * (1 - wa); b.y += dy * push * (1 - wa);
        moved = true;
      }
      if (!moved) break;
    }
    // no dot is cut off by the screen edge: one whose anchor is at (or just past) an edge slides in to a margin (its tick still points at the anchor)
    {
      const w = window.innerWidth, h = window.innerHeight, edge = Math.ceil((this.spots[0]?.dot.offsetWidth || 26) / 2) + 6;
      const { top, bottom } = this.stage.insets;
      const lo = Math.max(edge, Math.min(top, h * 0.4) + 4), hi = h - Math.max(edge, Math.min(bottom, h * 0.5) - 4);
      for (const s of this.spots) {
        if (s.behind || s.stacked || this.out(s) || s.ax < -80 || s.ax > w + 80 || s.ay < -80 || s.ay > h + 80) continue;
        s.x = Math.min(w - edge, Math.max(edge, s.x));
        s.y = Math.min(hi, Math.max(lo, s.y));
      }
    }
    let d = '';
    if (!this.host.classList.contains('off')) for (const s of live) if (!s.dot.classList.contains('quiet') && Math.hypot(s.x - s.ax, s.y - s.ay) > 4) d += `M${s.ax.toFixed(1)},${s.ay.toFixed(1)}L${s.x.toFixed(1)},${s.y.toFixed(1)}`;
    this.ticks.setAttribute('d', d);
  }

  /** True while the number would point at nothing. */
  private out(s: Spot) { return s.covered || this.rig.removed(s.def.part); }

  private gapAt = -1;
  private gapPx = 0;
  /** Centre-to-centre distance of two dots on a phone, from the page's --hs-gap (read again when the window changes size). */
  private touchGap(): number {
    if (this.gapAt !== window.innerWidth) { this.gapAt = window.innerWidth; this.gapPx = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--hs-gap')) || 0; }
    return this.gapPx;
  }

  private updateOcclusion(now: number) {
    const pickables = this.rig.pickables();
    const cam = this.stage.camera.position;
    // raycasts against a dense model are not free: test the open spot every time and the others one per pass
    const turn = this.spots[this.occCursor++ % Math.max(1, this.spots.length)];
    const tested = this.spots.length <= 3 ? this.spots : this.spots.filter((s) => s === this.openSpot || s === turn);
    for (const s of tested) {
      this.worldOf(s, this.tmp);
      const dist = cam.distanceTo(this.tmp);
      const dir = this.tmp.clone().sub(cam).normalize();
      this.raycaster.set(cam, dir);
      this.raycaster.far = dist - this.radius * 0.04;
      const first = this.raycaster.intersectObjects(pickables, false).find((h) => h.point.z <= this.rig.cut.value.w), hit = !!first;
      // a part inside the one in front (the fan in the nacelle, everything in a casing) keeps its number; one that stands behind it loses it
      const by = first && this.rig.partOf(first.object)?.def, own = this.rig.parts.get(s.def.part)?.def;
      s.covered = !!by && by.id !== s.def.part && (by.category === undefined || by.category !== own?.category) && resolveView(s.def.viewMode, s.def.ghost) === 'normal' && !this.rig.partBox(by.id).containsPoint(this.tmp);
      if (hit && !s.occluded) s.occludedSince = now;
      s.occluded = hit;
      s.dot.classList.toggle('occluded', hit);
    }
    const o = this.openSpot;
    // Only the visitor's own camera may close a card: a part the visitor saw and then turned out of sight. An anchor that sits inside
    // its own part or behind a guard (coupling, motor, baseplate) is never "seen", and a camera flight or an explode is not the visitor's.
    if (!o || this.stage.tweening) return;
    if (!o.occluded && this.seenAt < 0) this.seenAt = this.stage.handMoves;
    if (this.autoClose && !this.frameId && o.occluded && this.seenAt >= 0 && this.stage.handMoves > this.seenAt && now - o.occludedSince > 500 && this.panel.classList.contains('open')) { this.close(); this.forget(); }
  }

  /** Extra room at the top of the stage (kept for the framing; the docked card no longer needs it). */
  reserve = 0;
  /** Width (px) of the strip at the right edge that the docked card occupies while it is open (desktop); the framing keeps the model out of it. Read from the layout as it is now (a phone turned sideways docks the card). */
  get reserveRight() {
    if (!this.openSpot || mobileQuery.matches) return 0;
    const now = performance.now();
    if (this.panelW === 0 || now - this.measuredAt > 150) { this.measurePanel(); this.measuredAt = now; }
    return this.panelW + this.dockMargin() + 16;
  }
  /** Screen rectangle of the model's projected box; set by the page. */
  modelRect?: () => { l: number; t: number; r: number; b: number };

  private silCache?: { at: number; rect: { l: number; t: number; r: number; b: number } };
  /** Screen rectangle of the model's real surface (not its box, which has empty corners), refreshed a few times a second; the leader keeps off it. */
  private surfaceRect(w: number, h: number) {
    const now = performance.now();
    if (this.silCache && now - this.silCache.at < 200) return this.silCache.rect;
    const pts = this.stage.surfaceAt?.(this.stage.currentAmount?.() ?? 0);
    if (!pts?.length) return undefined;
    this.silCache = { at: now, rect: screenRect(pts, this.stage.camera, w, h) };
    return this.silCache.rect;
  }

  /** Gap between the docked card and the right edge of the window. */
  private dockMargin() { return window.innerWidth <= 1100 ? 16 : 32; }

  private layout(w: number, h: number) {
    const s = this.openSpot;
    if (!s || !this.panel.classList.contains('open') || mobileQuery.matches) {
      if (performance.now() >= this.keepPathUntil) this.path.setAttribute('d', '');
      this.panelRect = { l: 0, t: 0, r: 0, b: 0 };
      return;
    }
    const now = performance.now();
    if (this.panelW === 0 || now - this.measuredAt > 150) { this.measurePanel(); this.measuredAt = now; }
    const W = this.panelW;
    const ins = this.stage.insetsGoal;
    // docked: the right edge, from just under the header down to the control bar; taller content scrolls inside the card
    const top = ins.top + 8;
    const maxH = Math.max(160, h - ins.bottom - 8 - top);
    this.panel.style.maxHeight = `${maxH.toFixed(0)}px`;
    const H = Math.min(this.panelH, maxH);
    const left = w - W - this.dockMargin();
    this.panelRect = { l: left, t: top, r: left + W, b: top + H };
    this.panel.style.transform = `translate3d(${left.toFixed(1)}px,${top.toFixed(1)}px,0)`;
    // leader: from the dot to the nearest panel edge, one elbow at most
    const r = 11; // start just outside the dot
    let d: string;
    if (s.x >= left + 12 && s.x <= left + W - 12 && (s.y < top || s.y > top + H)) {
      const ey = s.y < top ? top : top + H;
      d = `M${s.x},${s.y + (ey > s.y ? r : -r)} L${s.x},${ey}`;
    } else if (s.x > left && s.x < left + W) {
      this.path.setAttribute('d', '');
      return;
    } else {
      const ex = s.x <= left ? 1 : -1;
      const edgeX = ex > 0 ? left : left + W;
      const ly = Math.min(top + H - 14, Math.max(top + 14, s.y));
      // the run to the card must not cut across the model (more than a short stretch of it, like a dot at the tip): when it would, leave the dot straight up (or down) to just
      // outside the model's projected box and run along that line to the card edge instead
      const m = this.surfaceRect(w, h);
      const crosses = !!m && ex > 0 && m.r > s.x + 140 && ly > m.t && ly < m.b;
      const clear = [m ? m.t - 10 : NaN, m ? m.b + 10 : NaN].filter((y) => y >= top + 14 && y <= top + H - 14).sort((p, q) => Math.abs(p - s.y) - Math.abs(q - s.y))[0];
      if (crosses && clear !== undefined) {
        // same 45° elbow as the direct route (a straight-up run plus a right angle read as a different, L-shaped style): climb diagonally towards the card to the clear line
        const up = clear < s.y ? -1 : 1;
        const kx = s.x + ex * Math.min(Math.abs(clear - s.y), Math.abs(edgeX - s.x));
        d = `M${s.x + ex * r * 0.7},${s.y + up * r * 0.7} L${kx},${clear} L${edgeX},${clear}`;
      } else {
        const kx = s.x + ex * Math.min(Math.abs(ly - s.y), Math.abs(edgeX - s.x));
        d = `M${s.x + ex * r * 0.7},${s.y + (ly < s.y ? -1 : ly > s.y ? 1 : 0) * r * 0.7} L${kx},${ly} L${edgeX},${ly}`;
      }
    }
    this.path.setAttribute('d', d);
    if (!this.path.classList.contains('draw')) {
      void this.path.getBoundingClientRect();
      this.path.classList.add('draw');
    }
  }

  /** Panel rectangle on screen (for tests), or null while no callout is shown. */
  get calloutRect() { const r = this.panelRect; return r.r > r.l ? { ...r } : null; }
}
