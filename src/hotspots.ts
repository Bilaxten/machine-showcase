import { Object3D, Raycaster, Vector3 } from 'three';
import type { Rig } from './rig';
import type { Stage } from './stage';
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
  /** Seconds of the camera flight (default: T.focus). */
  flight?: number;
  /** Seconds of the view-mode fade (default: T.fade; the tour passes T.tourFade). */
  viewFade?: number;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const mobileQuery = window.matchMedia('(max-width: 720px)');
/** Dot diameter plus a small gap: dots closer than this are moved apart. */
const DOT_GAP = 30;
const pad2 = (n: number) => String(n).padStart(2, '0');

/**
 * Screen-space hotspots. Each is a DOM dot projected from a 3D anchor every frame.
 * Opening plays: dot -> solid leader line with one elbow -> label box -> title -> text.
 * On phones the text lives in the bottom sheet's Info tab instead of a floating box.
 */
export class Hotspots {
  private spots: Spot[] = [];
  private raycaster = new Raycaster();
  private tmp = new Vector3();
  private occCursor = 0;
  private lastOcclusion = 0;
  private openSpot: Spot | null = null;
  private panelH = 0;
  private panelW = 0;
  private openToken = 0;
  private keepPathUntil = 0;
  private panelRect = { l: 0, t: 0, r: 0, b: 0 };
  radius = 1;
  lang: Lang = 'en';
  /** Hotspots hidden behind the model close their panel after a moment, except during the tour. */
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
      dot.addEventListener('click', (e) => { e.stopPropagation(); this.toggle(def.id); });
      dot.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') this.onHover?.(def.part); });
      dot.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') this.onHover?.(null); });
      this.host.appendChild(dot);
      this.spots.push({ def, n: i + 1, anchor, local, obj: part?.obj ?? null, dot, x: 0, y: 0, ax: 0, ay: 0, behind: false, occluded: false, occludedSince: 0 });
    });
    this.relabel();
    this.panel.querySelector('.hs-close')!.addEventListener('click', () => this.close());
  }

  /**
   * World position of a spot's anchor. A part that spins (fan, spools) is anchored to its un-spun
   * transform, so the dot and its leader stay put while it turns and still follow the explode.
   */
  worldOf(s: Spot, out: Vector3): Vector3 {
    if (s.anchor) return s.anchor.getWorldPosition(out);
    return this.rig.unspunWorld(s.obj!, s.local, out);
  }

  /** Current world anchor of a hotspot (for tests). */
  anchorOf(id: string): Vector3 | null {
    const s = this.spots.find((x) => x.def.id === id);
    return s ? this.worldOf(s, new Vector3()) : null;
  }

  get openId() { return this.openSpot?.def.id ?? null; }
  get count() { return this.spots.length; }
  ids(): string[] { return this.spots.map((s) => s.def.id); }
  numberOf(hotspotId: string): number { return this.spots.find((s) => s.def.id === hotspotId)?.n ?? 0; }
  defOf(id: string): HotspotDef | undefined { return this.spots.find((s) => s.def.id === id)?.def; }

  /** Dots are decoration during the intro; they come back once the user starts. */
  /** Whether opening a hotspot applies its authored explode amount. */
  autoExplode = true;

  set visible(on: boolean) { this.host.classList.toggle('off', !on); }

  relabel() {
    for (const s of this.spots) s.dot.setAttribute('aria-label', `${s.n}. ${t(s.def.title, this.lang)}`);
    if (this.openSpot) this.fill(this.openSpot);
  }

  private fillInfo(s: Spot) {
    const index = `${pad2(s.n)} / ${pad2(this.product.hotspots.length)}`;
    this.infoTitle.textContent = t(s.def.title, this.lang);
    this.infoBody.textContent = t(s.def.body, this.lang);
    this.infoIndex.textContent = index;
  }

  private fill(s: Spot) {
    const title = t(s.def.title, this.lang), body = t(s.def.body, this.lang);
    const index = `${pad2(s.n)} / ${pad2(this.product.hotspots.length)}`;
    this.panelTitle.textContent = this.infoTitle.textContent = title;
    this.panelBody.textContent = this.infoBody.textContent = body;
    this.panelIndex.textContent = this.infoIndex.textContent = index;
  }

  toggle(id: string) { return this.openSpot?.def.id === id ? this.close() : this.open(id); }

  /**
   * An authored pose of `part`, moved with that part from the explode amount it was authored for to `explodeT`
   * (a plain translation: at the authored amount it is the pose itself).
   */
  poseAt(view: View, part: string, explodeT: number): View {
    const shift = this.rig.displacementAt(part, explodeT).sub(this.rig.displacementAt(part, (view.explode ?? 0) / 100));
    const add = (v: View['target']) => new Vector3().fromArray(v).add(shift).toArray();
    return { position: add(view.position), target: add(view.target) };
  }

  /** The same pose (direction and distance) aimed at the centre of `part` as it will sit at explode amount `t`. */
  private centred(view: View, part: string, t: number): View {
    const box = this.rig.partBox(part, t);
    if (box.isEmpty()) return view;
    const target = box.getCenter(new Vector3());
    const off = new Vector3().fromArray(view.position).sub(new Vector3().fromArray(view.target));
    return { ...view, position: target.clone().add(off).toArray(), target: target.toArray() };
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
    this.openSpot = spot;
    this.spots.forEach((s) => s.dot.classList.toggle('active', s === spot));
    this.rig.highlight(new Set(opts.highlight ?? [spot.def.part]));
    if (fading) {
      this.fillInfo(spot);
      window.setTimeout(() => { if (token === this.openToken) { this.fill(spot); this.measurePanel(); } }, 160);
    } else this.fill(spot);
    this.placed = null;
    this.measurePanel();
    this.reserve = mobileQuery.matches ? 0 : Math.min(this.panelH + 24, window.innerHeight * 0.34);
    const view = opts.view ?? resolveView(undefined, opts.ghost) ?? resolveView(spot.def.viewMode, spot.def.ghost);
    if (view !== undefined) this.rig.setViewMode(view, instant, opts.viewFade);
    this.onChange?.(id);
    const jobs: Promise<unknown>[] = [];
    // `autoExplode` off (?noautoexplode=1): a hotspot no longer explodes/assembles the model by itself; only an explicit amount does
    const explode = opts.explode ?? (this.autoExplode ? spot.def.explode : undefined);
    const targetT = explode !== undefined ? explode / 100 : this.rig.explodeT;
    if (explode !== undefined) {
      if (instant) this.rig.setExplode(targetT);
      else jobs.push(this.rig.animateExplode(targetT));
    }
    // one move to the authored pose of this opening (read on the move's first frame, once the layout settled)
    // a hotspot's own pose is re-aimed at the middle of its part, so the part ends up in the middle of the free area (an authored tour pose stays as written)
    const pose = opts.camera ?? spot.def.view;
    if (pose) jobs.push(this.stage.focusView(() => (opts.camera ? this.poseAt(pose, spot.def.part, targetT) : this.centred(this.poseAt(pose, spot.def.part, targetT), spot.def.part, targetT)), instant, opts.flight));
    await Promise.all(jobs);
    if (token !== this.openToken) return; // superseded by another click
    this.measurePanel();
    this.placed = null;
    this.panel.classList.add('open');
  }

  close() {
    if (!this.openSpot) return;
    this.openToken++;
    this.openSpot = null;
    this.reserve = 0;
    this.placed = null;
    this.spots.forEach((s) => s.dot.classList.remove('active'));
    this.rig.highlight(new Set());
    this.hidePanel();
    this.onChange?.(null);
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
      this.tmp.project(cam);
      s.behind = this.tmp.z > 1;
      s.ax = s.x = (this.tmp.x * 0.5 + 0.5) * w;
      s.ay = s.y = (-this.tmp.y * 0.5 + 0.5) * h;
    }
    this.declutter();
    for (const s of this.spots) s.dot.style.transform = `translate3d(${s.x.toFixed(1)}px,${s.y.toFixed(1)}px,0) translate(-50%,-50%)`;
    if (now - this.lastOcclusion > 120) {
      this.lastOcclusion = now;
      this.updateOcclusion(now);
    }
    this.layout(w, h);
    // the open callout always sits above every dot: a dot that would peek through it is hidden
    const r = this.panelRect;
    for (const s of this.spots) {
      const under = r.r > r.l && s !== this.openSpot && s.x > r.l - 14 && s.x < r.r + 14 && s.y > r.t - 14 && s.y < r.b + 14;
      s.dot.style.visibility = s.behind || under ? 'hidden' : 'visible';
    }
  }

  /**
   * Dots whose projected anchors are closer than a dot is wide would stack and overdraw their numbers (the front view
   * puts five anchors within one dot's reach). They are pushed apart to a clear gap (the open dot stays where it is,
   * the others give way) and a short tick joins each moved dot to the point it marks.
   */
  private declutter() {
    const tour = document.body.dataset.mode === 'tour';
    const live = this.spots.filter((s) => !s.behind && (!tour || s === this.openSpot));
    for (let it = 0; it < 24; it++) {
      let moved = false;
      for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++) {
        const a = live[i], b = live[j];
        let dx = b.x - a.x, dy = b.y - a.y;
        let d = Math.hypot(dx, dy);
        if (d >= DOT_GAP - 0.5) continue;
        if (d < 0.01) { const ang = (j * 2.399) % (Math.PI * 2); dx = Math.cos(ang); dy = Math.sin(ang); d = 1; }
        const push = (DOT_GAP - d) / d;
        const wa = a === this.openSpot ? 0 : b === this.openSpot ? 1 : 0.5;
        a.x -= dx * push * wa; a.y -= dy * push * wa;
        b.x += dx * push * (1 - wa); b.y += dy * push * (1 - wa);
        moved = true;
      }
      if (!moved) break;
    }
    let d = '';
    if (!this.host.classList.contains('off')) for (const s of live) if (Math.hypot(s.x - s.ax, s.y - s.ay) > 4) d += `M${s.ax.toFixed(1)},${s.ay.toFixed(1)}L${s.x.toFixed(1)},${s.y.toFixed(1)}`;
    this.ticks.setAttribute('d', d);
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
      const hit = this.raycaster.intersectObjects(pickables, false).length > 0;
      if (hit && !s.occluded) s.occludedSince = now;
      s.occluded = hit;
      s.dot.classList.toggle('occluded', hit);
    }
    const o = this.openSpot;
    // a hotspot that has been hidden behind the model for a while takes its panel with it
    if (this.autoClose && o && o.occluded && !this.stage.tweening && now - o.occludedSince > 500 && this.panel.classList.contains('open')) this.close();
  }

  /** Extra room at the top of the stage while a callout is open (desktop): the framing leaves it free so the callout sits above the model. */
  reserve = 0;
  /** Screen rectangle of the model's projected bounding box; set by the page. */
  modelRect?: () => { l: number; t: number; r: number; b: number };
  private placed: { left: number; top: number } | null = null;
  private placedAt = 0;

  /** Fraction of the panel at (left, top) that lies over the model's box. */
  private overlap(left: number, top: number, W: number, H: number, m: { l: number; t: number; r: number; b: number }) {
    const iw = Math.min(left + W, m.r) - Math.max(left, m.l);
    const ih = Math.min(top + H, m.b) - Math.max(top, m.t);
    return iw > 0 && ih > 0 ? (iw * ih) / (W * H) : 0;
  }

  /**
   * Picks the spot for the callout: the free region of the stage where it covers the least of the
   * model's projected box (above it first, then beside it), never over the open dot, always inside the
   * area the header, the controls and the side panel leave. Re-evaluated a few times a second, and the
   * old spot is kept unless the new one is clearly better, so it does not hop around.
   */
  private place(s: Spot, W: number, H: number, aL: number, aR: number, aT: number, aB: number, now: number) {
    if (now - this.placedAt < 120 && this.placed) return this.placed;
    this.placedAt = now;
    const m = this.modelRect?.() ?? { l: 0, t: 0, r: 0, b: 0 };
    const maxL = Math.max(aL, aR - W), maxT = Math.max(aT, aB - H);
    const score = (left: number, top: number) => {
      const cx = left + W / 2, cy = top + H / 2;
      if (s.x > left - 22 && s.x < left + W + 22 && s.y > top - 22 && s.y < top + H + 22) return Infinity;
      let v = this.overlap(left, top, W, H, m) * 1000 + Math.hypot(cx - s.x, cy - s.y) * 0.12;
      if (top + H <= m.t + 4) v -= 25; // above the model
      return v;
    };
    let best = { left: maxL, top: aT }, bestV = Infinity;
    const xs: number[] = [], ys: number[] = [];
    for (let x = aL; x < maxL; x += 24) xs.push(x);
    xs.push(maxL);
    for (let y = aT; y < maxT; y += 20) ys.push(y);
    ys.push(maxT);
    for (const top of ys) for (const left of xs) {
      const v = score(left, top);
      if (v < bestV) { bestV = v; best = { left, top }; }
    }
    const prev = this.placed;
    if (prev) {
      const left = Math.min(maxL, Math.max(aL, prev.left)), top = Math.min(maxT, Math.max(aT, prev.top));
      if (score(left, top) <= bestV + 30) best = { left, top };
    }
    this.placed = best;
    return best;
  }

  private layout(w: number, h: number) {
    const s = this.openSpot;
    if (!s || !this.panel.classList.contains('open') || mobileQuery.matches) {
      if (performance.now() >= this.keepPathUntil) this.path.setAttribute('d', '');
      this.panelRect = { l: 0, t: 0, r: 0, b: 0 };
      this.placed = null;
      return;
    }
    if (this.panelW === 0) this.measurePanel();
    const W = this.panelW, H = this.panelH;
    const ins = this.stage.insetsGoal;
    // free area: between the header, the controls and any open side panel (the reserved band belongs to the callout)
    const aL = ins.left + 16, aR = w - ins.right - 16, aT = Math.max(0, ins.top - this.reserve) + 8, aB = h - ins.bottom - 8;
    const { left, top } = this.place(s, W, H, aL, aR, aT, aB, performance.now());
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
      const kx = s.x + ex * Math.min(Math.abs(ly - s.y), Math.abs(edgeX - s.x));
      d = `M${s.x + ex * r * 0.7},${s.y + (ly < s.y ? -1 : ly > s.y ? 1 : 0) * r * 0.7} L${kx},${ly} L${edgeX},${ly}`;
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
