import { Object3D, Raycaster, Vector3 } from 'three';
import type { Rig } from './rig';
import type { Stage } from './stage';
import { t, type HotspotDef, type Lang, type Product } from './types';

interface Spot {
  def: HotspotDef;
  anchor: Object3D;
  dot: HTMLButtonElement;
  x: number;
  y: number;
  behind: boolean;
  occluded: boolean;
  occludedSince: number;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * Screen-space hotspots. Each is a DOM dot projected from a 3D anchor every frame.
 * Opening plays: dot -> solid leader line (0.3 s) -> label box -> title -> text.
 */
export class Hotspots {
  private spots: Spot[] = [];
  private raycaster = new Raycaster();
  private tmp = new Vector3();
  private lastOcclusion = 0;
  private openSpot: Spot | null = null;
  private panelH = 0;
  private panelW = 0;
  private openToken = 0;
  radius = 1;
  lang: Lang = 'en';
  onChange?: (id: string | null) => void;

  private panel = document.getElementById('hs-panel')!;
  private panelTitle = this.panel.querySelector('h3')!;
  private panelBody = this.panel.querySelector('p')!;
  private panelIndex = this.panel.querySelector('.hs-index')!;
  private svg = document.getElementById('leaders') as unknown as SVGSVGElement;
  private path = document.createElementNS(SVG_NS, 'path');
  private host = document.getElementById('hotspots')!;

  constructor(private stage: Stage, private rig: Rig, product: Product) {
    this.path.setAttribute('pathLength', '1');
    this.path.classList.add('leader');
    this.svg.appendChild(this.path);

    product.hotspots.forEach((def, i) => {
      let anchor = new Object3D();
      const part = this.rig.parts.get(def.part);
      if (def.worldAnchor) {
        anchor.position.fromArray(def.worldAnchor);
        stage.scene.add(anchor);
      } else if (part) {
        if (def.anchor) anchor.position.fromArray(def.anchor);
        else {
          // centre of the part's bounding box, in part space
          const c = rig.bounds(part.obj).getCenter(new Vector3());
          anchor.position.copy(part.obj.worldToLocal(c));
        }
        part.obj.add(anchor);
      } else {
        console.warn(`[hotspots] "${def.id}": part "${def.part}" not found, skipped`);
        anchor = new Object3D();
        return;
      }
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.className = 'hs-dot';
      dot.textContent = String(i + 1);
      dot.dataset.id = def.id;
      dot.addEventListener('click', (e) => { e.stopPropagation(); this.toggle(def.id); });
      this.host.appendChild(dot);
      this.spots.push({ def, anchor, dot, x: 0, y: 0, behind: false, occluded: false, occludedSince: 0 });
    });
    this.relabel();
    this.panel.querySelector('.hs-close')!.addEventListener('click', () => this.close());
  }

  get openId() { return this.openSpot?.def.id ?? null; }
  get count() { return this.spots.length; }

  relabel() {
    for (const s of this.spots) s.dot.setAttribute('aria-label', t(s.def.title, this.lang));
    if (this.openSpot) this.fill(this.openSpot);
  }

  private fill(s: Spot) {
    this.panelTitle.textContent = t(s.def.title, this.lang);
    this.panelBody.textContent = t(s.def.body, this.lang);
    this.panelIndex.textContent = String(this.spots.indexOf(s) + 1).padStart(2, '0');
  }

  toggle(id: string) { return this.openSpot?.def.id === id ? this.close() : this.open(id); }

  /** Opens one hotspot (closing any other first): fly the camera, then play the reveal. */
  async open(id: string, instant = false) {
    const spot = this.spots.find((s) => s.def.id === id);
    if (!spot) return;
    const token = ++this.openToken;
    this.hidePanel();
    this.openSpot = spot;
    this.spots.forEach((s) => s.dot.classList.toggle('active', s === spot));
    this.rig.highlight(new Set([spot.def.part]));
    this.fill(spot);
    this.onChange?.(id);
    const jobs: Promise<unknown>[] = [];
    if (spot.def.explode !== undefined) {
      if (instant) this.rig.setExplode(spot.def.explode / 100);
      else jobs.push(this.rig.animateExplode(spot.def.explode / 100));
    }
    if (spot.def.view) jobs.push(this.stage.applyView(spot.def.view, instant));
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
      s.anchor.getWorldPosition(this.tmp);
      this.tmp.project(cam);
      s.behind = this.tmp.z > 1;
      s.x = (this.tmp.x * 0.5 + 0.5) * w;
      s.y = (-this.tmp.y * 0.5 + 0.5) * h;
      s.dot.style.transform = `translate3d(${s.x.toFixed(1)}px,${s.y.toFixed(1)}px,0) translate(-50%,-50%)`;
      s.dot.style.visibility = s.behind ? 'hidden' : 'visible';
    }
    if (now - this.lastOcclusion > 120) {
      this.lastOcclusion = now;
      this.updateOcclusion(now);
    }
    this.layout(w, h);
  }

  private updateOcclusion(now: number) {
    const pickables = this.rig.pickables();
    const cam = this.stage.camera.position;
    for (const s of this.spots) {
      s.anchor.getWorldPosition(this.tmp);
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
    if (o && o.occluded && !this.stage.tweening && now - o.occludedSince > 500 && this.panel.classList.contains('open')) this.close();
  }

  private layout(w: number, h: number) {
    const s = this.openSpot;
    if (!s || !this.panel.classList.contains('open')) return;
    if (window.matchMedia('(max-width: 720px)').matches) {
      // bottom sheet: CSS owns the position, no leader line
      this.panel.style.transform = '';
      this.path.setAttribute('d', '');
      return;
    }
    if (this.panelW === 0) this.measurePanel();
    const margin = 16;
    const topLimit = 84;
    const bottomLimit = h - 150;
    let sx = s.x < w / 2 ? 1 : -1;
    const endY = Math.min(bottomLimit - this.panelH / 2, Math.max(topLimit + this.panelH / 2, s.y - 56));
    const dy = Math.abs(endY - s.y);
    let endX = s.x + sx * (dy + 46);
    if (sx > 0 ? endX + this.panelW > w - margin : endX - this.panelW < margin) {
      sx = -sx;
      endX = s.x + sx * (dy + 46);
    }
    const left = sx > 0 ? endX : endX - this.panelW;
    const top = endY - this.panelH / 2;
    this.panel.style.transform = `translate3d(${left.toFixed(1)}px,${top.toFixed(1)}px,0)`;
    this.panel.dataset.side = sx > 0 ? 'right' : 'left';
    const r = 9; // start just outside the dot
    const d = `M${s.x + sx * r * 0.7},${s.y - (endY < s.y ? 1 : -1) * r * 0.7} L${s.x + sx * dy},${endY} L${endX},${endY}`;
    this.path.setAttribute('d', d);
    if (!this.path.classList.contains('draw')) {
      void this.path.getBoundingClientRect();
      this.path.classList.add('draw');
    }
  }

  /** Quick helper for tests and the nav: step through hotspots. */
  ids(): string[] { return this.spots.map((s) => s.def.id); }
}
