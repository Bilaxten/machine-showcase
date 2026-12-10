import { Box3, Color, Material, Matrix4, Mesh, MeshStandardMaterial, Object3D, Quaternion, Sphere, Vector3 } from 'three';
import { T, ease, reducedMotion, tween, type Tween } from './motion';
import type { AnimDef, PartDef, Product, ViewMode } from './types';

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

interface Mover {
  obj: Object3D;
  base: Vector3;
  /** Rotation before any spin animation. */
  baseQuat: Quaternion;
  axis: Vector3;
  distance: number;
  order: number;
  /** Offset from a translate animation. */
  anim: Vector3;
}

interface Anim { def: AnimDef; obj: Object3D; mover: Mover; phase: number }

export interface Part {
  def: PartDef;
  obj: Object3D;
  meshes: Mesh[];
}

const meshesOf = (obj: Object3D): Mesh[] => {
  const out: Mesh[] = [];
  obj.traverse((o) => { if ((o as Mesh).isMesh) out.push(o as Mesh); });
  return out;
};

/**
 * Everything that moves the model: explode, part animations, ghost fade, part highlight.
 * The explode state is a single number `t` (0..1); the slider and the animate button both go through `setExplode`.
 */
export class Rig {
  readonly parts = new Map<string, Part>();
  readonly allMeshes: Mesh[] = [];
  explodeT = 0;
  playing = false;
  /** True while an animated explode or assemble is running. */
  exploding = false;
  viewMode: ViewMode = 'normal';
  /** Lowest opacity among the housing meshes right now (1 = solid, 0 = gone). */
  ghostAlpha = 1;
  onExplodeChange?: (t: number) => void;
  onViewModeChange?: (mode: ViewMode) => void;

  private movers = new Map<Object3D, Mover>();
  private anims: Anim[] = [];
  private maxOrder = 0;
  private dur: number;
  private stagger: number;
  private reverse = false;
  private explodeTween?: Tween;
  private ghostTween?: Tween;
  private ghostMeshes: Mesh[] = [];
  private casingMeshes: Mesh[] = [];
  private alpha = new Map<Mesh, number>();
  private tmpM = new Matrix4();
  private accent = new Color('#ff7a1a');

  constructor(readonly root: Object3D, product: Product) {
    this.dur = product.explode?.duration ?? T.explode;
    this.stagger = product.explode?.stagger ?? T.stagger;

    // Each mesh gets its own materials so highlight and ghost never leak between parts.
    root.traverse((o) => {
      const m = o as Mesh;
      if (!m.isMesh) return;
      m.material = Array.isArray(m.material) ? m.material.map((x) => x.clone()) : m.material.clone();
      this.allMeshes.push(m);
    });

    for (const def of product.parts) {
      const obj = root.getObjectByName(def.node);
      if (!obj) { console.warn(`[rig] part "${def.id}": node "${def.node}" not found`); continue; }
      const part: Part = { def, obj, meshes: meshesOf(obj) };
      this.parts.set(def.id, part);
      if (def.explode) {
        this.maxOrder = Math.max(this.maxOrder, def.explode.order);
        this.mover(obj).axis.fromArray(def.explode.axis).normalize();
        const mv = this.mover(obj);
        mv.distance = def.explode.distance;
        mv.order = def.explode.order;
      }
      if (def.ghost) this.ghostMeshes.push(...part.meshes);
      if (def.casing) this.casingMeshes.push(...part.meshes);
    }

    for (const def of product.animations) {
      const obj = root.getObjectByName(def.node);
      if (!obj) { console.warn(`[rig] animation "${def.id}": node "${def.node}" not found`); continue; }
      this.anims.push({ def, obj, mover: this.mover(obj), phase: 0 });
    }
    this.applyPositions();
  }

  private mover(obj: Object3D): Mover {
    let m = this.movers.get(obj);
    if (!m) {
      m = { obj, base: obj.position.clone(), baseQuat: obj.quaternion.clone(), axis: new Vector3(), distance: 0, order: 0, anim: new Vector3() };
      this.movers.set(obj, m);
    }
    return m;
  }

  get hasAnimations() { return this.anims.length > 0; }
  get hasGhost() { return this.ghostMeshes.length > 0; }
  get hasCasing() { return this.casingMeshes.length > 0; }
  get ghostOn() { return this.viewMode === 'xray'; }
  get hasExplode() { return this.maxOrder > 0 || [...this.movers.values()].some((m) => m.distance !== 0); }

  /** Meshes that currently block hotspot sight lines and clicks (ghosted housing does not). */
  pickables(): Mesh[] {
    if (this.alpha.size === 0) return this.allMeshes;
    return this.allMeshes.filter((m) => (this.alpha.get(m) ?? 1) > 0.5);
  }

  /** True while the part is see-through or removed by the current view mode. */
  seeThrough(partId: string): boolean {
    const d = this.parts.get(partId)?.def;
    return !!d && ((this.viewMode === 'xray' && !!d.ghost) || (this.viewMode === 'casingoff' && !!d.casing));
  }

  /** True when a rotate animation spins this node about its own origin. */
  spins(obj: Object3D): boolean { return this.anims.some((a) => a.obj === obj && a.def.type === 'rotate'); }

  /**
   * World position of a point given in a part's local space, with the part's spin animation
   * cancelled: it still follows the part's explode and any other movement, but does not turn.
   */
  unspunWorld(obj: Object3D, local: Vector3, out: Vector3): Vector3 {
    const m = this.movers.get(obj);
    if (!m || !obj.parent || !this.spins(obj)) return obj.localToWorld(out.copy(local));
    obj.parent.updateWorldMatrix(true, false);
    this.tmpM.compose(obj.position, m.baseQuat, obj.scale);
    return out.copy(local).applyMatrix4(this.tmpM).applyMatrix4(obj.parent.matrixWorld);
  }

  partOf(obj: Object3D): Part | undefined {
    for (const p of this.parts.values()) {
      let o: Object3D | null = obj;
      while (o) { if (o === p.obj) return p; o = o.parent; }
    }
    return undefined;
  }

  // ---- explode -----------------------------------------------------------------------------

  /** Shared entry point: slider (immediate) and button (animated) both end up here. */
  setExplode(t: number) {
    const next = clamp01(t);
    if (this.explodeT >= 0.999 && next < this.explodeT) this.reverse = true; // reassemble in the same part order
    if (next <= 0) this.reverse = false;
    if (next >= 1 && this.explodeT < 0.001) this.reverse = false;
    this.explodeT = next;
    this.applyPositions();
    this.onExplodeChange?.(next);
  }

  animateExplode(target: number, seconds = this.dur): Promise<void> {
    this.explodeTween?.cancel();
    this.exploding = false;
    const from = this.explodeT;
    const to = clamp01(target);
    if (from === to) return Promise.resolve();
    if (from <= 0.001 && to > from) this.reverse = false;
    if (from >= 0.999 && to < from) this.reverse = true;
    const k = Math.max(0.3, Math.abs(to - from));
    this.exploding = true;
    const tw = (this.explodeTween = tween(seconds * k, (e) => this.setExplode(from + (to - from) * e), ease.inOutCubic));
    return tw.done.then(() => { if (this.explodeTween === tw) this.exploding = false; });
  }

  cancelExplode() { this.explodeTween?.cancel(); this.exploding = false; }

  /** Eased progress (0..1) of one mover at explode amount `t`, with the staggered timeline. */
  private progress(m: Mover, t: number): number {
    if (m.distance === 0) return 0;
    const spread = (this.maxOrder * this.stagger) / this.dur; // fraction of the timeline taken by the stagger
    const order = this.reverse ? this.maxOrder - m.order : m.order;
    const delay = (order * this.stagger) / this.dur;
    return ease.inOutCubic(clamp01(t * (1 + spread) - delay));
  }

  private applyPositions() {
    for (const m of this.movers.values()) {
      m.obj.position.copy(m.base).addScaledVector(m.axis, m.distance * this.progress(m, this.explodeT)).add(m.anim);
    }
  }

  /** World-space offset of a part from its assembled position at explode amount `t` (0..1). */
  displacementAt(partId: string, t: number): Vector3 {
    const part = this.parts.get(partId);
    const m = part && this.movers.get(part.obj);
    if (!part || !m || !part.obj.parent) return new Vector3();
    const parent = part.obj.parent;
    const at = m.base.clone().addScaledVector(m.axis, m.distance * this.progress(m, clamp01(t)));
    return parent.localToWorld(at).sub(parent.localToWorld(m.base.clone()));
  }

  /** Bounding box of a part as it will be at explode amount `t`. */
  partBox(partId: string, t = this.explodeT): Box3 {
    const part = this.parts.get(partId);
    if (!part) return new Box3();
    return this.bounds(part.obj).translate(this.displacementAt(partId, t).sub(this.displacementAt(partId, this.explodeT)));
  }

  /** Bounding box of the whole model as it will be at explode amount `t`. */
  boxAt(t: number): Box3 {
    const box = new Box3();
    for (const id of this.parts.keys()) { box.union(this.partBox(id, t)); }
    return box.isEmpty() ? this.bounds() : box;
  }

  /** Bounding sphere of a part as it will be at explode amount `t`. */
  partSphere(partId: string, t = this.explodeT): Sphere {
    const part = this.parts.get(partId);
    if (!part) return new Sphere();
    const sph = this.bounds(part.obj).getBoundingSphere(new Sphere());
    sph.center.add(this.displacementAt(partId, t)).sub(this.displacementAt(partId, this.explodeT));
    return sph;
  }

  // ---- part animations ---------------------------------------------------------------------

  update(dt: number) {
    if (!this.playing || this.anims.length === 0) return;
    for (const a of this.anims) {
      if (a.def.type === 'rotate') {
        a.obj.rotateOnAxis(new Vector3().fromArray(a.def.axis).normalize(), a.def.speed * dt);
      } else {
        a.phase += a.def.speed * dt;
        a.mover.anim.fromArray(a.def.axis).normalize().multiplyScalar((a.def.amount ?? 0) * Math.sin(a.phase));
      }
    }
    this.applyPositions();
  }

  // ---- view modes --------------------------------------------------------------------------

  /** Target opacity of a mesh in a view mode: x-ray fades the ghost parts, casing off removes the casing parts. */
  private targetAlpha(mesh: Mesh, mode: ViewMode): number {
    if (mode === 'xray' && this.ghostMeshes.includes(mesh)) return 0.2;
    if (mode === 'casingoff' && this.casingMeshes.includes(mesh)) return 0;
    return 1;
  }

  /** Fades the housing to the given view mode (one shared tween, so switching modes never snaps). */
  setViewMode(mode: ViewMode, instant = false) {
    const changed = mode !== this.viewMode;
    this.viewMode = mode;
    this.ghostTween?.cancel();
    const meshes = [...new Set([...this.ghostMeshes, ...this.casingMeshes])];
    const from = new Map(meshes.map((m) => [m, this.alpha.get(m) ?? 1]));
    const to = new Map(meshes.map((m) => [m, this.targetAlpha(m, mode)]));
    const apply = (k: number) => {
      let low = 1;
      for (const mesh of meshes) {
        const a = from.get(mesh)! + (to.get(mesh)! - from.get(mesh)!) * k;
        this.alpha.set(mesh, a);
        low = Math.min(low, a);
        mesh.visible = a > 0.004;
        for (const mat of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) setAlpha(mat, a);
      }
      this.ghostAlpha = low;
    };
    if (instant || reducedMotion()) apply(1);
    else this.ghostTween = tween(T.dur, apply, ease.inOutQuad);
    if (changed) this.onViewModeChange?.(mode);
  }

  /** Older entry point: x-ray on or off. */
  setGhost(on: boolean, instant = false) { this.setViewMode(on ? 'xray' : 'normal', instant); }

  // ---- highlight ---------------------------------------------------------------------------

  highlight(partIds: Set<string>) {
    const lit = new Set<Mesh>();
    for (const id of partIds) this.parts.get(id)?.meshes.forEach((m) => lit.add(m));
    for (const m of this.allMeshes) {
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
        const std = mat as MeshStandardMaterial;
        if (!('emissive' in std)) continue;
        std.emissive.copy(lit.has(m) ? this.accent : new Color(0));
        std.emissiveIntensity = lit.has(m) ? 0.1 : 0;
      }
    }
  }

  // ---- measuring ---------------------------------------------------------------------------

  bounds(obj: Object3D = this.root): Box3 { return new Box3().setFromObject(obj); }
}

function setAlpha(mat: Material, a: number) {
  const transparent = a < 0.999;
  if (mat.transparent !== transparent) { mat.transparent = transparent; mat.needsUpdate = true; }
  mat.opacity = a;
  mat.depthWrite = !transparent;
}
