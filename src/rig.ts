import { Box3, Color, Material, Mesh, MeshStandardMaterial, Object3D, Vector3 } from 'three';
import { T, ease, tween, type Tween } from './motion';
import type { AnimDef, PartDef, Product } from './types';

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

interface Mover {
  obj: Object3D;
  base: Vector3;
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
  ghostOn = false;
  ghostAlpha = 1;
  onExplodeChange?: (t: number) => void;

  private movers = new Map<Object3D, Mover>();
  private anims: Anim[] = [];
  private maxOrder = 0;
  private dur: number;
  private stagger: number;
  private reverse = false;
  private explodeTween?: Tween;
  private ghostTween?: Tween;
  private ghostMeshes: Mesh[] = [];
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
      m = { obj, base: obj.position.clone(), axis: new Vector3(), distance: 0, order: 0, anim: new Vector3() };
      this.movers.set(obj, m);
    }
    return m;
  }

  get hasAnimations() { return this.anims.length > 0; }
  get hasGhost() { return this.ghostMeshes.length > 0; }
  get hasExplode() { return this.maxOrder > 0 || [...this.movers.values()].some((m) => m.distance !== 0); }

  /** Meshes that currently block hotspot sight lines and clicks (ghosted housing does not). */
  pickables(): Mesh[] {
    if (this.ghostAlpha > 0.5) return this.allMeshes;
    const ghost = new Set(this.ghostMeshes);
    return this.allMeshes.filter((m) => !ghost.has(m));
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
    const from = this.explodeT;
    const to = clamp01(target);
    if (from === to) return Promise.resolve();
    if (from <= 0.001 && to > from) this.reverse = false;
    if (from >= 0.999 && to < from) this.reverse = true;
    const k = Math.max(0.3, Math.abs(to - from));
    this.explodeTween = tween(seconds * k, (e) => this.setExplode(from + (to - from) * e), ease.inOutCubic);
    return this.explodeTween.done;
  }

  cancelExplode() { this.explodeTween?.cancel(); }

  private applyPositions() {
    const spread = (this.maxOrder * this.stagger) / this.dur; // fraction of the timeline taken by the stagger
    for (const m of this.movers.values()) {
      let e = 0;
      if (m.distance !== 0) {
        const order = this.reverse ? this.maxOrder - m.order : m.order;
        const delay = (order * this.stagger) / this.dur;
        e = ease.inOutCubic(clamp01(this.explodeT * (1 + spread) - delay));
      }
      m.obj.position.copy(m.base).addScaledVector(m.axis, m.distance * e).add(m.anim);
    }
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

  // ---- ghost housing -----------------------------------------------------------------------

  setGhost(on: boolean, instant = false) {
    this.ghostOn = on;
    this.ghostTween?.cancel();
    const from = this.ghostAlpha;
    const to = on ? 0.2 : 1;
    const apply = (a: number) => {
      this.ghostAlpha = a;
      for (const mesh of this.ghostMeshes) {
        for (const mat of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) setAlpha(mat, a);
      }
    };
    if (instant) { apply(to); return; }
    this.ghostTween = tween(T.ghost, (e) => apply(from + (to - from) * e), ease.inOutQuad);
  }

  // ---- highlight ---------------------------------------------------------------------------

  highlight(partIds: Set<string>) {
    const lit = new Set<Mesh>();
    for (const id of partIds) this.parts.get(id)?.meshes.forEach((m) => lit.add(m));
    for (const m of this.allMeshes) {
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
        const std = mat as MeshStandardMaterial;
        if (!('emissive' in std)) continue;
        std.emissive.copy(lit.has(m) ? this.accent : new Color(0));
        std.emissiveIntensity = lit.has(m) ? 0.25 : 0;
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
