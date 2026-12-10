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
  x: number;
  y: number;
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
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const mobileQuery = window.matchMedia('(max-width: 720px)');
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
  private host = document.getElementById('hotspots')!;

  constructor(private stage: Stage, private rig: Rig, private product: Product) {
    this.path.setAttribute('pathLength', '1');
    this.path.classList.add('leader');
    this.svg.appendChild(this.path);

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
      this.spots.push({ def, n: i + 1, anchor, local, obj: part?.obj ?? null, dot, x: 0, y: 0, behind: false, occluded: false, occludedSince: 0 });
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
  set visible(on: boolean) { this.host.classList.toggle('off', !on); }

  relabel() {
    for (const s of this.spots) s.dot.setAttribute('aria-label', `${s.n}. ${t(s.def.title, this.lang)}`);
    if (this.openSpot) this.fill(this.openSpot);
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
   * The camera view of a hotspot, authored for the assembled model. It travels with the part to
   * wherever the explode amount puts it and backs off until the whole part fits on screen.
   */
  viewFor(def: HotspotDef, explodeT: number): View {
    const stage = this.stage;
    const partBox = this.rig.partBox(def.part, explodeT);
    const dirOf = () => stage.camera.position.clone().sub(stage.controls.target).normalize();
    if (explodeT > 0.35) {
      // taken apart: show the whole stack so the part is seen in context, never filling the screen
      const box = this.rig.boxAt(explodeT);
      const target = box.getCenter(new Vector3());
      const dir = def.view ? new Vector3().fromArray(def.view.position).sub(new Vector3().fromArray(def.view.target)).normalize() : dirOf();
      return { position: target.clone().addScaledVector(dir, stage.fitBoxDistance(box, dir, 0.9, target)).toArray(), target: target.toArray() };
    }
    const disp = this.rig.displacementAt(def.part, explodeT);
    if (!def.view) {
      const dir = dirOf();
      const c = partBox.getCenter(new Vector3());
      return { position: c.clone().addScaledVector(dir, stage.fitBoxDistance(partBox, dir, 0.7, c)).toArray(), target: c.toArray() };
    }
    const target = new Vector3().fromArray(def.view.target).add(disp);
    const off = new Vector3().fromArray(def.view.position).add(disp).sub(target);
    const dir = off.clone().normalize();
    const dist = Math.max(off.length(), stage.fitBoxDistance(partBox, dir, 0.75, target));
    return { position: target.clone().addScaledVector(dir, dist).toArray(), target: target.toArray() };
  }

  /** Opens one hotspot (closing any other first): fly the camera, then play the reveal. */
  async open(id: string, opts: OpenOptions = {}) {
    const spot = this.spots.find((s) => s.def.id === id);
    if (!spot) return;
    const { instant = false } = opts;
    const token = ++this.openToken;
    this.hidePanel();
    this.openSpot = spot;
    this.spots.forEach((s) => s.dot.classList.toggle('active', s === spot));
    this.rig.highlight(new Set(opts.highlight ?? [spot.def.part]));
    this.fill(spot);
    const view = opts.view ?? resolveView(undefined, opts.ghost) ?? resolveView(spot.def.viewMode, spot.def.ghost);
    if (view !== undefined) this.rig.setViewMode(view, instant);
    this.onChange?.(id);
    const jobs: Promise<unknown>[] = [];
    const explode = (opts.explode ?? spot.def.explode);
    const targetT = explode !== undefined ? explode / 100 : this.rig.explodeT;
    if (explode !== undefined) {
      if (instant) this.rig.setExplode(targetT);
      else jobs.push(this.rig.animateExplode(targetT));
    }
    this.stage.homeActive = false;
    jobs.push(this.stage.applyView(this.viewFor(spot.def, targetT), instant));
    await Promise.all(jobs);
    if (token !== this.openToken) return; // superseded by another click
    this.measurePanel();
    this.panel.classList.add('open');
  }

  close() {
    if (!this.openSpot) return;
    this.openToken++;
    this.openSpot = null;
    this.spots.forEach((s) => s.dot.classList.remove('active'));
    this.rig.highlight(new Set());
    this.hidePanel();
    this.onChange?.(null);
  }

  private hidePanel() {
    this.panel.classList.remove('open');
    this.path.classList.remove('draw');
    this.path.setAttribute('d', '');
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
      s.x = (this.tmp.x * 0.5 + 0.5) * w;
      s.y = (-this.tmp.y * 0.5 + 0.5) * h;
      s.dot.style.transform = `translate3d(${s.x.toFixed(1)}px,${s.y.toFixed(1)}px,0) translate(-50%,-50%)`;
    }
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

  private layout(w: number, h: number) {
    const s = this.openSpot;
    if (!s || !this.panel.classList.contains('open') || mobileQuery.matches) {
      this.path.setAttribute('d', '');
      this.panelRect = { l: 0, t: 0, r: 0, b: 0 };
      return;
    }
    if (this.panelW === 0) this.measurePanel();
    const W = this.panelW, H = this.panelH;
    const ins = this.stage.insets;
    // free area: between the header, the controls and any open side panel
    const aL = ins.left + 16, aR = w - ins.right - 16, aT = ins.top + 8, aB = h - ins.bottom - 8;
    let sx = s.x < (aL + aR) / 2 ? 1 : -1;
    const endY = Math.min(aB - H / 2, Math.max(aT + H / 2, s.y - 56));
    const dy = Math.abs(endY - s.y);
    const run = dy + 44;
    const fits = (dir: number) => (dir > 0 ? s.x + run + W <= aR : s.x - run - W >= aL);
    if (!fits(sx) && fits(-sx)) sx = -sx;
    let left = sx > 0 ? s.x + run : s.x - run - W;
    left = Math.min(aR - W, Math.max(aL, left));
    let top = endY - H / 2;
    // never cover the open dot itself
    if (s.x > left - 22 && s.x < left + W + 22 && s.y > top - 22 && s.y < top + H + 22) {
      top = s.y > (aT + aB) / 2 ? s.y - H - 30 : s.y + 30;
      top = Math.min(aB - H, Math.max(aT, top));
    }
    this.panelRect = { l: left, t: top, r: left + W, b: top + H };
    this.panel.style.transform = `translate3d(${left.toFixed(1)}px,${top.toFixed(1)}px,0)`;
    const edgeX = s.x <= left ? left : s.x >= left + W ? left + W : null;
    if (edgeX === null) { this.path.setAttribute('d', ''); return; }
    this.panel.dataset.side = edgeX === left ? 'right' : 'left';
    const ex = edgeX === left ? 1 : -1;
    const ly = Math.min(top + H - 14, Math.max(top + 14, endY));
    const dyy = Math.abs(ly - s.y);
    const r = 11; // start just outside the dot
    const kx = s.x + ex * Math.min(dyy, Math.abs(edgeX - s.x));
    const d = `M${s.x + ex * r * 0.7},${s.y + (ly < s.y ? -1 : 1) * r * 0.7} L${kx},${ly} L${edgeX},${ly}`;
    this.path.setAttribute('d', d);
    if (!this.path.classList.contains('draw')) {
      void this.path.getBoundingClientRect();
      this.path.classList.add('draw');
    }
  }
}
