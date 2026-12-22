import { BackSide, Box3, BufferGeometry, Color, DoubleSide, FrontSide, Material, Matrix4, MathUtils, Mesh, MeshStandardMaterial, Object3D, Quaternion, ShaderMaterial, Sphere, Vector2, Vector3, Vector4, NoBlending, NormalBlending, type Side } from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { fastRaycast } from './blockRaycast';
import { T, ease, reducedMotion, tween, type Tween } from './motion';
import type { AnimDef, PartDef, Product, ViewMode } from './types';

/** Hooks of the lazy look chunk (src/look), all optional: without it the rig draws the model as the file has it. */
export const lookHook: {
  /** Adds a surface shader to a material whose `userData.look` names one, on top of the rig's own changes. */
  patch?: (sh: Parameters<Material['onBeforeCompile']>[0], kind: string, mesh: Mesh) => void;
  /** Colour of a mesh's flat cut face, null = none. */
  cap?: (m: Mesh, part: string, spool: string | undefined, cut: { value: Vector4 }) => string | null;
  /** Every frame: explode amount, section amount, opacity of the outer shell. */
  tick?: (explode: number, section: number, shell: number) => void;
  /** Light tier (src/look/light.ts): variant of the program, compiling the variants ahead, and solid parts first also while a section is on. */
  key?: () => string;
  warm?: (compile: () => void) => void;
  solid?: boolean;
  /** Light tier: parts faded by a view mode (X-ray) show one wall too, not only the ones dimmed round a card. */
  oneSided?: boolean;
} = {};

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
  /** Offset of the selection lift (parent space): the selected part stands a little towards the camera. */
  lift: Vector3;
}

/** Colour, metalness and roughness of a mesh without a tint, and how far the tint has been applied. */
interface Look { base: Color; metal: number; rough: number; tint: Color; metalT: number; roughT: number; amt: number }

const SPOOL_COLOR = { lp: '#3d8bff', ip: '#2fb5ab', hp: '#ff7a1a' } as const;
/** Colour the hot section takes on at full heat, as a linear additive tint (a warm metal colour, not a light source). */
const HEAT_LOW = new Vector3(0.9, 0.2, 0.07);
/** ...and towards a lighter amber at full heat: bright orange reads as hot metal, a dim saturated orange on a dark base reads as rust or dirt. */
const HEAT_HIGH = new Vector3(1, 0.62, 0.26);
/** Strongest additive tint (at regime glow 1 and part share 1). */
const tintScratch = new Vector3();
const HEAT_MAX = 0.4;
/** Warm tint of the hot section while the hot-gas airflow is on (a share of HEAT_MAX: subtle, the takeoff regime stays the strong state). */
const GLOW_WARM = new Vector3(0.95, 0.42, 0.14);
const GLOW_MAX = 0.17;
/** Selection isolation: opacity the other parts fall to (a ghost), how far the selected part lifts (a share of the model's radius). */
const GHOST = 0.22;
const LIFT_FRAC = 0.055;
interface LiftState { k: number; goal: number; dir: Vector3 | null; wait: number }

/** A door of a part: the node that swings, by how many degrees, about which hinge. */
interface Door { node: Object3D; deg: number; hinge: Vector3 }
/** A part at rest, for the framing: the way it travels in a full explode, its box, its place, and its sampled points (one set for the body, one per door). */
interface Rest { way: Vector3; box: Box3; at: Matrix4; thin: boolean; sets: { pts: Vector3[]; door?: Door }[] }

/** Directions in which the outside of a part is looked for: so close to each other that a fit moves by at most 0.4 % of the part's radius. */
const LOOKS = 600;
/** The points of a set that lie furthest out in some direction: they alone decide a fit, the middle of a silhouette and a screen rectangle. */
function outside(pts: Vector3[]): Vector3[] {
  const n = pts.length, a = new Float32Array(n * 3), keep = new Set<number>(), dir = new Vector3();
  if (n < 100) return pts;
  pts.forEach((p, i) => p.toArray(a, i * 3));
  for (let k = -6; k < LOOKS; k++) {
    // the six axis directions first (a box stays exact), then an even spiral over the sphere
    if (k < 0) dir.set(0, 0, 0).setComponent((k + 6) >> 1, k & 1 ? 1 : -1);
    else dir.setFromSphericalCoords(1, Math.acos(1 - (2 * k + 1) / LOOKS), k * 2.399963);
    const { x, y, z } = dir;
    let best = -Infinity, at = 0;
    for (let i = 0, j = 0; i < n; i++, j += 3) { const d = a[j] * x + a[j + 1] * y + a[j + 2] * z; if (d > best) { best = d; at = i; } }
    keep.add(at);
  }
  return [...keep].map((i) => pts[i]);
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

interface SortItem { id: number; groupOrder: number; renderOrder: number; z: number; material: Material }

/**
 * Everything that moves the model: explode, part animations, ghost fade, part highlight.
 * The explode state is a single number `t` (0..1); the slider and the animate button both go through `setExplode`.
 */
export class Rig {
  readonly parts = new Map<string, Part>();
  readonly allMeshes: Mesh[] = [];
  /** Meshes that already have their own materials and shader hooks (prepare() ran), so swapPart does not do it twice. */
  private readonly prepared = new WeakSet<Mesh>();
  explodeT = 0;
  playing = false;
  /** True while an animated explode or assemble is running. */
  exploding = false;
  /** Where the explode is heading: the target of a running animation, else the current amount. */
  explodeGoal = 0;
  viewMode: ViewMode = 'normal';
  /** Lowest opacity among the housing meshes right now (1 = solid, 0 = gone). */
  ghostAlpha = 1;
  onExplodeChange?: (t: number) => void;
  onViewModeChange?: (mode: ViewMode) => void;

  private movers = new Map<Object3D, Mover>();
  /** Parts that open instead of only sliding: child nodes with `extras.door` (degrees, hinge y and z) swing about the x axis as their part explodes. */
  private doors = new Map<string, Door[]>();
  private anims: Anim[] = [];
  private maxOrder = 0;
  private dur: number;
  private stagger: number;
  /** The parts come back in the order they left, so on the way back the same amount is another arrangement. */
  reverse = false;
  private explodeTween?: Tween;
  private ghostTween?: Tween;
  private ghostMeshes: Mesh[] = [];
  private casingMeshes: Mesh[] = [];
  /** Meshes whose opacity or tint depends on the view mode or the spool overlay. */
  private fadeMeshes = new Set<Mesh>();
  /** Meshes that have nothing to hold them once their part comes apart (`hideWhenExploded`): factor 1 = shown, 0 = gone. */
  private loose = new Map<Mesh, number>();
  private owner = new Map<Mesh, PartDef>();
  private looks = new Map<Mesh, Look>();
  private alpha = new Map<Mesh, number>();
  /** Selection isolation: per-mesh opacity factor (1 = as the view mode has it, GHOST = faded out because another part is selected). */
  private iso = new Map<Mesh, number>();
  private isoOn = new Set<Mesh>();
  /** Parts the selection lifts: eased 0..1, with the direction they stand towards (the camera as the move that selected them ends). */
  private lifts = new Map<string, LiftState>();
  /** Where the camera will be once the running move ends (or is now): the lift direction. Set by the page. */
  cameraAt?: () => Vector3;
  private restRadius = 0;
  /** Parts the selection isolates and the highlight lights now (kept so a configuration change can re-apply both to the new meshes). */
  private isoParts = new Set<string>();
  private litParts = new Set<string>();
  /** Hot-section shares per part id (product.json `hot`). */
  private hot: Record<string, number>;
  /** Strength of the lit part's brightening: the lighting module raises it a little in the focus setup. */
  focusGain = 1;
  /** Hot-gas glow of the hot section (0-1, eased by the lighting module). */
  private glow = 0;
  /** Spool colour overlay: LP rotors blue, HP rotors orange, static parts neutral. */
  overlay = false;
  /** Playback speed of the part animations (1 = as defined). */
  timeScale = 1;
  /**
   * Section cut plane in world space: a fragment with `dot(p, n) > d` is not drawn. One uniform object shared by the model's
   * shader, the outlines, the cut-face caps and the airflow layer. Lives in the (already precompiled) model shader instead of
   * renderer clipping planes, which would change the program of every material and recompile all of them on first use.
   */
  readonly cut = { value: new Vector4(0, 0, 1, 1e5) };
  /** Section amount 0-1 (0: no cut, 1: the plane passes through the engine axis). */
  sectionT = 0;
  /** Operating regime factors, eased: part animation speed and the hot-section tint (0-1). */
  regimeFan = 1;
  regimeHeat = 0;
  private regimeGoal = { fan: 1, heat: 0 };
  /** Hot-section tint: per hot mesh, the share of the regime's heat it takes (product.json `hot`) and the additive colour uniform that drives its shader. */
  private heatUniform = new Map<Mesh, { value: Vector3 }>();
  private heatShare: { u: { value: Vector3 }; w: number }[] = [];
  private caps: Mesh[] = [];
  private capMat?: ShaderMaterial;
  private sectionBox = new Box3();
  private tmpM = new Matrix4();
  /** Outline colour: the accent, drawn at reduced opacity so it reads as a calm line, not a fill. */
  private accent = new Color('#2a8c5a');
  /**
   * Highlight: no colour fill. Lit meshes get a slight brightening (a soft lift plus a rim that follows the silhouette)
   * and a thin outline; everything else dims a little (no glow, no post pass).
   */
  private lit = new Set<Mesh>();
  private dimOf = new Map<Mesh, { value: number }[]>();
  private liftOf = new Map<Mesh, { value: number }[]>();
  /** Per mesh: 1 while its cut-face cap is drawn, then the mesh's own back faces are discarded (the cap paints them flat). */
  private capOf = new Map<Mesh, { value: number }>();
  private hulls = new Map<Mesh, Mesh>();
  /** Outline opacity per hull (eased 0..1 toward the lit state, so an outline fades in and out instead of popping). */
  private hullA = new Map<Mesh, number>();
  /** Strength of the current highlight: 1 for a selection, lower for the hover (calmer, easier on the eye). */
  private strength = 1;
  private outlineMat: ShaderMaterial;
  /** Drawing-buffer size in pixels; the outline keeps a constant pixel width. */
  readonly viewport = new Vector2(1280, 800);
  /** Dim factor of the parts that are not highlighted while something is. */
  private static readonly DIM = 0.5;
  /** Brightening of a lit part (0..1: share of the rim light added on top of its own shading). */
  private static readonly LIFT = 1;
  /** Hover strength relative to a selection. */
  private static readonly SOFT = 0.55;
  static readonly ORDER_OUTLINE = 1;
  static readonly ORDER_INNER = 2;
  static readonly ORDER_SHELL = 3;

  constructor(readonly root: Object3D, product: Product) {
    this.dur = product.explode?.duration ?? T.explode;
    this.stagger = product.explode?.stagger ?? T.stagger;
    this.hot = product.hot ?? {};

    // One shared outline material: an inverted hull pushed out along the normal by a fixed number of pixels.
    this.outlineMat = new ShaderMaterial({
      side: BackSide,
      toneMapped: false,
      // drawn after the opaque parts and before the see-through casings (renderOrder on each hull), never writing depth:
      // a casing in front covers it, an x-ray shell tints it, and the airflow lines stay on top
      transparent: true,
      depthWrite: false,
      uniforms: { uColor: { value: this.accent }, uAlpha: { value: 0.85 }, uPx: { value: 1.5 }, uRes: { value: this.viewport }, uCut: this.cut },
      vertexShader: `uniform float uPx; uniform vec2 uRes; varying vec3 vCutPos;
        void main() {
          vCutPos = (modelMatrix * vec4(position, 1.0)).xyz;
          vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          vec2 d = (projectionMatrix * vec4(normalize(normalMatrix * normal), 0.0)).xy;
          d = length(d) > 1e-5 ? normalize(d) : vec2(0.0);
          p.xy += d * uPx * 2.0 / uRes * p.w;
          gl_Position = p;
        }`,
      fragmentShader: `uniform vec3 uColor; uniform float uAlpha; uniform vec4 uCut; varying vec3 vCutPos;
        void main() { if (dot(vCutPos, uCut.xyz) > uCut.w) discard;
          gl_FragColor = vec4(uColor, uAlpha);
          #include <colorspace_fragment>
        }`,
    });
    // Each mesh gets its own materials so highlight and ghost never leak between parts (see prepareMesh).
    this.prepare(root);

    for (const def of product.parts) {
      const obj = root.getObjectByName(def.node);
      if (!obj) { console.warn(`[rig] part "${def.id}": node "${def.node}" not found`); continue; }
      const part: Part = { def, obj, meshes: meshesOf(obj) };
      this.parts.set(def.id, part);
      this.bindPart(part);
    }

    for (const def of product.animations) {
      const obj = root.getObjectByName(def.node);
      if (!obj) { console.warn(`[rig] animation "${def.id}": node "${def.node}" not found`); continue; }
      this.anims.push({ def, obj, mover: this.mover(obj), phase: 0 });
    }
    this.applyPositions();
    this.warmFit(2500);
  }

  /** Registers a part's node with everything that tracks meshes: the explode mover, heat share, view-mode fades, tints, draw order. */
  private bindPart(part: Part) {
    const { def, obj } = part;
    if (def.explode) {
      this.maxOrder = Math.max(this.maxOrder, def.explode.order);
      const mv = this.mover(obj);
      mv.axis.fromArray(def.explode.axis).normalize();
      mv.distance = def.explode.distance;
      mv.order = def.explode.order;
    }
    const doors = obj.children.filter((c) => c.userData.door).map((node) => { const [deg, y, z] = node.userData.door as number[]; return { node, deg, hinge: new Vector3(0, y, z) }; });
    if (doors.length) this.doors.set(def.id, doors); else this.doors.delete(def.id);
    const hot = this.hot[def.id];
    if (hot) for (const m of part.meshes) this.heatShare.push({ u: this.heatOf(m), w: hot });
    if (def.ghost) this.ghostMeshes.push(...part.meshes);
    if (def.casing) this.casingMeshes.push(...part.meshes);
    for (const m of part.meshes) {
      this.owner.set(m, def);
      if (def.hideWhenExploded?.includes(m.name) || m.userData.cover) { this.loose.set(m, 1); }
      if (this.fades(def, m)) this.fadeMeshes.add(m);
      if (def.tint || (def.spool && def.spool !== 'static')) {
        const std = (Array.isArray(m.material) ? m.material[0] : m.material) as MeshStandardMaterial;
        if (std.color) this.looks.set(m, { base: std.color.clone(), metal: std.metalness, rough: std.roughness, tint: new Color(), metalT: std.metalness, roughT: std.roughness, amt: 0 });
      }
      // Fadeable meshes are transparent-capable from the start, so no fade ever changes their shader.
      if (this.fadeMeshes.has(m)) {
        for (const mat of Array.isArray(m.material) ? m.material : [m.material]) mat.transparent = true;
        // Draw order of everything that blends (three.js draws all opaque meshes first, then the transparent list by
        // renderOrder, then depth): outlines 1, inner see-through parts 2, the outer x-ray shells 3, airflow lines 20+.
        m.renderOrder = def.ghost || def.casing ? Rig.ORDER_SHELL : Rig.ORDER_INNER;
      }
    }
  }

  /** Undoes bindPart for a part that leaves the scene: its meshes are forgotten and the node goes back to its assembled pose. */
  private unbindPart(part: Part) {
    const { obj } = part;
    const mv = this.movers.get(obj);
    if (mv) { obj.position.copy(mv.base); obj.quaternion.copy(mv.baseQuat); this.movers.delete(obj); }
    const gone = new Set(part.meshes);
    this.allMeshes.splice(0, this.allMeshes.length, ...this.allMeshes.filter((m) => !gone.has(m)));
    this.ghostMeshes = this.ghostMeshes.filter((m) => !gone.has(m));
    this.casingMeshes = this.casingMeshes.filter((m) => !gone.has(m));
    this.caps = this.caps.filter((c) => !gone.has(c.parent as Mesh));
    for (const m of gone) {
      const u = this.heatUniform.get(m);
      if (u) this.heatShare = this.heatShare.filter((h) => h.u !== u);
      for (const c of [...m.children]) if (c.name === 'cap' || c.name === 'outline') c.removeFromParent();
      for (const map of [this.heatUniform, this.owner, this.looks, this.alpha, this.iso, this.hulls, this.hullA, this.loose, this.dimOf, this.liftOf, this.capOf] as Map<Mesh, unknown>[]) map.delete(m);
      this.fadeMeshes.delete(m); this.isoOn.delete(m); this.lit.delete(m);
    }
    this.lifts.delete(part.def.id);
    this.rest.delete(part.def.id);
  }

  /**
   * Configurator: the part now shows another node of the scene (the one passed in, which is not in the scene yet); the old one
   * leaves it and is returned so the caller can keep it for the way back. Explode amount, view mode, selection and highlight
   * carry over to the new meshes.
   */
  swapPart(partId: string, next: Object3D): Object3D | null {
    const old = this.swapNode(partId, next);
    if (old) this.settleSwap();
    return old;
  }

  /** Several parts at once (the lite -> full model swap): same as swapPart for each, with the shared re-measure and state restore done once. */
  swapParts(pairs: [string, Object3D][]): Object3D[] {
    const olds: Object3D[] = [];
    for (const [id, next] of pairs) { const old = this.swapNode(id, next); if (old) olds.push(old); }
    if (olds.length) this.settleSwap();
    return olds;
  }

  private swapNode(partId: string, next: Object3D): Object3D | null {
    const part = this.parts.get(partId);
    if (!part || part.obj === next) return null;
    const old = part.obj, parent = old.parent ?? this.root;
    const cast = part.meshes[0]?.castShadow ?? false;
    this.unbindPart(part);
    old.removeFromParent();
    parent.add(next);
    this.prepare(next);
    next.traverse((o) => { const m = o as Mesh; if (m.isMesh) m.castShadow = cast; });
    part.obj = next;
    part.meshes = meshesOf(next);
    part.def.node = next.name;
    this.bindPart(part);
    // a spinning node inside the old one (none of the shipped products has that) follows by name
    for (const a of this.anims) { let o: Object3D | null = a.obj; while (o && o !== old) o = o.parent; if (o) { const n = next.getObjectByName(a.def.node); if (n) { a.obj = n; a.mover = this.mover(n); } } }
    if (this.capMat) for (const m of part.meshes) this.addCap(m);
    return old;
  }

  /** After parts were swapped: everything derived from the old geometry is measured again, explode, fades, section, isolation and highlight are put back. */
  private settleSwap() {
    this.restRadius = 0; this.sectionBox.makeEmpty();
    this.applyPositions();
    this.fadeLoose();
    this.refresh(true);
    if (this.sectionT > 0) this.setSection(this.sectionT);
    if (this.isoParts.size) this.isolate(this.isoParts);
    if (this.litParts.size) this.highlight(this.litParts);
    this.warmFit(400);
  }

  /**
   * Gives every mesh under a node that is not in the scene yet its own materials and the shared shader hooks, so the node can be compiled
   * (renderer.compileAsync) before swapPart puts it in: the lite -> full model swap does that to stay invisible. Safe to call twice.
   */
  prepare(node: Object3D) {
    const def = [...this.parts.values()].find((p) => p.def.node === node.name)?.def;
    node.traverse((o) => { const m = o as Mesh; if (m.isMesh && !this.prepared.has(m)) { this.prepared.add(m); this.prepareMesh(m); }
      // `transparent` is part of the shader's key: set before the ahead-of-time compile, or the swap would link every shader again, frozen
      if (m.isMesh && def && this.fades(def, m)) for (const mat of [m.material].flat()) mat.transparent = true; });
  }

  /** Meshes whose opacity a view mode, the explode or the spool overlay changes. */
  private fades(def: PartDef, m: Mesh): boolean {
    return !!(def.ghost || def.casing || def.fade || def.tint || def.spool || def.overlayFade !== undefined || def.hideWhenExploded?.includes(m.name) || m.userData.cover);
  }

  /**
   * Gives a mesh its own materials and hooks the shared shader changes in. Every material takes a dim factor and a highlight lift
   * on its lit colour (uniforms, one program for all: compiled during load, never recompiled). The lift is a faint overall
   * brightening plus a rim along the silhouette, so a lit part reads as lit from any side, also an inner part behind an x-ray
   * shell, without changing its colour.
   */
  private prepareMesh(m: Mesh) {
    m.material = Array.isArray(m.material) ? m.material.map((x) => x.clone()) : m.material.clone();
    this.allMeshes.push(m);
    fastRaycast(m);
    const list: { value: number }[] = [], lifts: { value: number }[] = [], capOn = { value: 0 };
    for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
      const u = { value: 1 }, l = { value: 0 };
      list.push(u); lifts.push(l);
      mat.forceSinglePass = true; // three.js draws a two-sided see-through material twice a frame and looks its shader up again each time: most of the engine is one
      const kind = mat.userData.look as string | undefined;
      mat.onBeforeCompile = (sh) => {
        sh.uniforms.uDim = u;
        sh.uniforms.uLift = l;
        sh.uniforms.uCut = this.cut;
        sh.uniforms.uCapOn = capOn;
        sh.uniforms.uHeat = this.heatOf(m);
        const rim = sh.fragmentShader.includes('vViewPosition') && sh.fragmentShader.includes('<normal_fragment_begin>')
          ? 'float rimF = 1.0 - abs(dot(normalize(normal), normalize(-vViewPosition)));\n\toutgoingLight += uLift * (0.1 + 0.55 * pow(rimF, 2.0)) * vec3(1.0, 0.98, 0.95);'
          : 'outgoingLight += uLift * 0.08;';
        sh.vertexShader = sh.vertexShader.replace('void main() {', 'varying vec3 vCutPos;\nvoid main() {').replace('#include <project_vertex>', '#include <project_vertex>\n\tvCutPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
        sh.fragmentShader = sh.fragmentShader
          .replace('void main() {', 'uniform float uDim;\nuniform float uLift;\nuniform vec4 uCut;\nuniform float uCapOn;\nuniform vec3 uHeat;\nvarying vec3 vCutPos;\nvoid main() {\n\tif (dot(vCutPos, uCut.xyz) > uCut.w) discard;\n\tif (uCapOn > 0.5 && !gl_FrontFacing) discard;')
          .replace('#include <opaque_fragment>', `outgoingLight *= uDim;\n\t${rim}\n\toutgoingLight += uHeat;\n\t#include <opaque_fragment>`);
        if (kind) lookHook.patch?.(sh, kind, m);
      };
      mat.customProgramCacheKey = () => `dim3${kind ?? ''}${m.geometry.attributes.ringAt ? 'r' : ''}${lookHook.key?.() ?? ''}`;
    }
    this.dimOf.set(m, list);
    this.liftOf.set(m, lifts);
    this.capOf.set(m, capOn);
  }

  private mover(obj: Object3D): Mover {
    let m = this.movers.get(obj);
    if (!m) {
      m = { obj, base: obj.position.clone(), baseQuat: obj.quaternion.clone(), axis: new Vector3(), distance: 0, order: 0, anim: new Vector3(), lift: new Vector3() };
      this.movers.set(obj, m);
    }
    return m;
  }

  get hasAnimations() { return this.anims.length > 0; }
  get hasGhost() { return this.ghostMeshes.length > 0; }
  get hasCasing() { return this.casingMeshes.length > 0; }
  get hasExplode() { return this.maxOrder > 0 || [...this.movers.values()].some((m) => m.distance !== 0); }

  /** Meshes that currently block hotspot sight lines and clicks (ghosted housing does not). */
  pickables(): Mesh[] {
    return this.allMeshes.filter((m) => (this.alpha.get(m) ?? 1) * (this.loose.get(m) ?? 1) > 0.5);
  }

  /** True while the part is see-through or removed by the current view mode. */
  seeThrough(partId: string): boolean {
    const m = this.parts.get(partId)?.meshes[0];
    return !!m && this.targetAlpha(m, this.viewMode) < 0.5;
  }

  /** True while the view mode leaves the part out altogether (the casing in Casing off). */
  removed(partId: string): boolean {
    const m = this.parts.get(partId)?.meshes[0];
    return !!m && this.targetAlpha(m, this.viewMode) < 0.02;
  }

  /** True when a rotate animation spins this node about its own origin. */
  spins(obj: Object3D): boolean { return this.anims.some((a) => a.obj === obj && a.def.type === 'rotate'); }

  /**
   * World position of a point given in a part's local space, with the part's spin animation
   * cancelled: it still follows the part's explode and any other movement, but does not turn.
   */
  unspunWorld(obj: Object3D, local: Vector3, out: Vector3): Vector3 {
    const m = this.movers.get(obj);
    const doors = this.doors.size ? [...this.doors.values()].find((d) => d[0].node.parent === obj) : undefined;
    if (doors) return doors.find((d) => d.hinge.z * local.z >= 0)!.node.localToWorld(out.copy(local)); // a point on a door swings with it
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
    if (!this.exploding) this.explodeGoal = next;
    this.applyPositions();
    this.fadeLoose();
    this.onExplodeChange?.(next);
  }

  /** Loose meshes (a ring of balls that hangs in mid-air once the hub opens) dissolve as the engine comes apart. */
  private fadeLoose() {
    if (!this.loose.size) return;
    const apart = 1 - ease.inOutQuad(clamp01((this.explodeT - 0.02) / 0.1)), cut = 1 - clamp01(this.sectionT / 0.08);
    for (const [m] of this.loose) {
      const k = m.userData.cover === 1 ? cut : apart; // `extras.cover` 1: a fairing that hides what the cutaway shows
      this.loose.set(m, k);
      const a = (this.alpha.get(m) ?? 1) * k * (this.iso.get(m) ?? 1);
      m.visible = a > 0.004;
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) setAlpha(mat, a);
    }
  }

  animateExplode(target: number, seconds = this.dur): Promise<void> {
    this.explodeTween?.cancel();
    this.exploding = false;
    const from = this.explodeT;
    const to = clamp01(target);
    this.explodeGoal = to;
    if (from === to) return Promise.resolve();
    if (from <= 0.001 && to > from) this.reverse = false;
    if (from >= 0.999 && to < from) this.reverse = true;
    const k = Math.max(0.3, Math.abs(to - from));
    this.exploding = true;
    // the amount runs linearly: each part eases on its own stretch of it (progress), so the first part starts moving on
    // the first frame; an eased amount on top of the eased parts held everything still for the first ~0.3 s
    const tw = (this.explodeTween = tween(seconds * k, (e) => this.setExplode(from + (to - from) * e), (x) => x));
    return tw.done.then(() => { if (this.explodeTween === tw) this.exploding = false; });
  }

  cancelExplode() { this.explodeTween?.cancel(); this.exploding = false; this.explodeGoal = this.explodeT; }

  /** Eased progress (0..1) of one mover at explode amount `t`, with the staggered timeline. */
  private progress(m: Mover, t: number): number {
    if (m.distance === 0) return 0;
    const spread = (this.maxOrder * this.stagger) / this.dur; // fraction of the timeline taken by the stagger
    const order = this.reverse ? this.maxOrder - m.order : m.order;
    const delay = (order * this.stagger) / this.dur;
    return ease.inOutQuad(clamp01(t * (1 + spread) - delay));
  }

  private applyPositions() {
    for (const m of this.movers.values()) {
      m.obj.position.copy(m.base).addScaledVector(m.axis, m.distance * this.progress(m, this.explodeT)).add(m.anim).add(m.lift);
    }
    for (const [id, doors] of this.doors) for (const d of doors) this.swing(id, d, this.explodeT).decompose(d.node.position, d.node.quaternion, d.node.scale);
  }

  /** Pose of a door in its part's space at explode amount `t`. */
  private swing(partId: string, d: { deg: number; hinge: Vector3 }, t: number): Matrix4 {
    const m = this.movers.get(this.parts.get(partId)!.obj);
    const q = new Matrix4().makeRotationX(MathUtils.degToRad(d.deg) * (m ? this.progress(m, clamp01(t)) : 0));
    return q.setPosition(d.hinge.clone().sub(d.hinge.clone().applyMatrix4(q)));
  }

  /**
   * What the framing plans with, measured once per part node, assembled and unspun: its box, how far it travels and its surface sample.
   * Every explode step only moves these; measuring the meshes again at each step cost an iPad 10 ms a frame.
   */
  private rest = new Map<string, Rest>();
  /** Goes up when the background pass has thinned the samples: a kept surface set is then worth reading again. */
  fitRev = 0;
  private fitTimer = 0;

  private restOf(id: string): Rest {
    let r = this.rest.get(id);
    if (r) return r;
    const { obj } = this.parts.get(id)!, m = this.movers.get(obj), doors = this.doors.get(id) ?? [], parent = obj.parent;
    const pos = obj.position.clone(), turn = obj.quaternion.clone();
    if (m) { obj.position.copy(m.base); obj.quaternion.copy(m.baseQuat); }
    for (const d of doors) this.swing(id, d, 0).decompose(d.node.position, d.node.quaternion, d.node.scale);
    obj.updateWorldMatrix(true, true);
    const way = m && parent ? parent.localToWorld(m.base.clone().addScaledVector(m.axis, m.distance)).sub(parent.localToWorld(m.base.clone())) : new Vector3();
    const v = new Vector3();
    const take = (top: Object3D, skip: Object3D[]) => {
      const pts: Vector3[] = [];
      top.traverse((o) => {
        if (skip.includes(o.parent!) || o.name === 'cut_face') return;
        const mesh = o as Mesh;
        const pa = mesh.isMesh ? mesh.geometry?.getAttribute('position') : undefined;
        if (!pa) return;
        const step = Math.max(1, Math.floor(pa.count / 300));
        for (let i = 0; i < pa.count; i += step) pts.push(v.fromBufferAttribute(pa, i).applyMatrix4(mesh.matrixWorld).clone());
      });
      return pts;
    };
    const at = obj.matrixWorld.clone(), back = at.clone().invert();
    r = {
      way, box: new Box3().setFromObject(obj), at, thin: false,
      sets: [{ pts: take(obj, doors.map((d) => d.node)) }, ...doors.map((door) => ({ door, pts: take(door.node, []).map((p) => p.applyMatrix4(back)) }))], // a door's points: closed, in the part's space
    };
    this.rest.set(id, r);
    obj.position.copy(pos); obj.quaternion.copy(turn);
    for (const d of doors) this.swing(id, d, this.explodeT).decompose(d.node.position, d.node.quaternion, d.node.scale);
    obj.updateWorldMatrix(false, true);
    return r;
  }

  /** In the background, a part at a time: only the points on a part's outside stay in its sample (no others ever decide a fit). */
  private warmFit(wait: number) {
    clearTimeout(this.fitTimer);
    this.fitTimer = window.setTimeout(() => {
      for (const id of this.parts.keys()) {
        const r = this.restOf(id);
        if (r.thin) continue;
        for (const s of r.sets) s.pts = outside(s.pts);
        r.thin = true;
        this.warmFit(30);
        return;
      }
      this.fitRev++;
    }, wait);
  }

  /** World-space offset of a part from its assembled position at explode amount `t` (0..1). */
  displacementAt(partId: string, t: number): Vector3 {
    const part = this.parts.get(partId);
    const m = part && this.movers.get(part.obj);
    return m ? this.restOf(partId).way.clone().multiplyScalar(this.progress(m, clamp01(t))) : new Vector3();
  }

  /** Bounding box of a part as it will be at explode amount `t` (without the selection lift: the poses and the free-area checks do not depend on it). */
  partBox(partId: string, t = this.explodeT): Box3 {
    if (!this.parts.has(partId)) return new Box3();
    if (this.doors.has(partId)) return new Box3().setFromPoints(this.moved(partId, t));
    return this.restOf(partId).box.clone().translate(this.displacementAt(partId, t));
  }

  /** Bounding box of the whole model as it will be at explode amount `t`. */
  boxAt(t: number): Box3 {
    const box = new Box3();
    for (const id of this.parts.keys()) { box.union(this.partBox(id, t)); }
    return box.isEmpty() ? new Box3().setFromObject(this.root) : box;
  }

  /**
   * Sample of the model's real surface points (world space) as it will be at explode amount `t`: the camera fits the
   * silhouette with these instead of the bounding box, which is far taller than a round, tapering engine seen from above.
   */
  surfaceAt(t: number): Vector3[] { return [...this.parts.keys()].flatMap((id) => this.moved(id, t)); }

  private moved(id: string, t: number): Vector3[] {
    const r = this.restOf(id), d = this.displacementAt(id, t);
    return r.sets.flatMap((s) => {
      const m = s.door ? r.at.clone().multiply(this.swing(id, s.door, t)) : null;
      return s.pts.map((p) => { const q = p.clone(); if (m) q.applyMatrix4(m); return q.add(d); });
    });
  }

  /** Boxes the camera keeps out of (parts that block the view in the current mode), with the parts at explode amount `t`. */
  obstacleBoxes(t = this.explodeT): Box3[] {
    return [...this.parts.keys()].filter((id) => !this.seeThrough(id) && !(this.doors.has(id) && t > 0.3)).map((id) => this.partBox(id, t));
  }

  /** Bounding sphere of a part as it will be at explode amount `t`. */
  partSphere(partId: string, t = this.explodeT): Sphere {
    return this.parts.has(partId) ? this.partBox(partId, t).getBoundingSphere(new Sphere()) : new Sphere();
  }

  // ---- part animations ---------------------------------------------------------------------

  private shadeKey = '';
  private shadeRest = 0;
  /** Whether the machine's shadow may differ from the last frame's: a part moved, faded, came or went (and one second after that), or a turning part stands in the open. Inside the closed casing the rotors throw none. */
  shadowStirs(): boolean {
    let seen = 0;
    for (const m of this.allMeshes) if (m.visible) seen = (seen * 31 + m.id) % 1000003;
    const key = `${this.explodeT.toFixed(4)}|${seen}`;
    if (key !== this.shadeKey) { this.shadeKey = key; this.shadeRest = 60; }
    if (this.playing && (this.explodeT > 0 || this.viewMode !== 'normal')) return true;
    return this.shadeRest > 0 && this.shadeRest-- > 0;
  }

  update(dt: number) {
    this.syncHighlight(dt);
    this.stepIsolation(dt);
    this.stepRegime(dt);
    this.updateCaps();
    this.settleSolid();
    this.settleSides();
    lookHook.tick?.(this.explodeT, this.sectionT, this.ghostMeshes.length ? this.alpha.get(this.ghostMeshes[0]) ?? 1 : 1);
    if (!this.playing || this.anims.length === 0) return;
    dt *= this.timeScale * this.regimeFan;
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

  /**
   * A fadeable part at full opacity is drawn without blending and before everything that blends (`solidFirst`), outer casings first: what
   * they hide is then never shaded, which on a phone is most of the engine. `transparent` stays on, so no shader ever changes. With a cut
   * or an outline on screen the plain order stays: both are drawn between the parts.
   */
  private settleSolid() {
    let plain = this.sectionT > 0 && !lookHook.solid;
    if (!plain) for (const h of this.hulls.values()) if (h.visible) { plain = true; break; }
    for (const m of this.fadeMeshes) for (const mat of Array.isArray(m.material) ? m.material : [m.material]) mat.blending = !plain && mat.opacity > 0.999 && !mat.alphaTest /* a perforated sheet blends at its holes */ ? NoBlending : NormalBlending;
  }

  /**
   * A dimmed part draws only the faces towards the camera: at that opacity its far walls add next to nothing, but they are half of all the
   * layers a tablet has to blend while a card is open. Only the GPU's culling changes: the switch comes one frame after the part has reached
   * its rest, when its see-through program (made ahead by `warmIsolation`) is already in use, and without `needsUpdate`, so nothing compiles.
   */
  private settleSides() {
    for (const m of this.allMeshes) {
      const rest = this.iso.get(m) === GHOST || !!lookHook.oneSided;
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
        const was = this.sides.get(mat);
        if (rest && mat.transparent && mat.opacity < 0.98) {
          if (was === undefined) { if (mat.side === DoubleSide) this.sides.set(mat, mat.side); } else mat.side = FrontSide;
        } else if (was !== undefined) { mat.side = was; this.sides.delete(mat); }
      }
    }
  }
  private readonly sides = new WeakMap<Material, Side>();

  /** Sort for the renderer's blended list: parts that `settleSolid` marked solid come first, outer before inner, near before far; then three's own order. */
  static solidFirst(a: SortItem, b: SortItem): number {
    const sa = a.material.blending === NoBlending, sb = b.material.blending === NoBlending;
    if (a.groupOrder !== b.groupOrder) return a.groupOrder - b.groupOrder;
    if (sa !== sb) return sa ? -1 : 1;
    if (a.renderOrder !== b.renderOrder) return sa ? b.renderOrder - a.renderOrder : a.renderOrder - b.renderOrder;
    if (a.z !== b.z) return sa ? a.z - b.z : b.z - a.z;
    return a.id - b.id;
  }

  // ---- view modes --------------------------------------------------------------------------

  /** Target opacity of a mesh in a view mode: x-ray fades the ghost parts, casing off removes the casing parts. */
  private targetAlpha(mesh: Mesh, mode: ViewMode): number {
    const def = this.owner.get(mesh);
    let a = 1;
    if (mode === 'xray' && mesh.userData.cover) return 0;
    if (mode === 'xray') a = def?.fade?.xray ?? (def?.ghost ? 0.2 : 1);
    else if (mode === 'casingoff') a = def?.fade?.casingoff ?? (def?.casing ? 0 : 1);
    if (this.overlay && def?.overlayFade !== undefined) a = Math.min(a, def.overlayFade);
    return a;
  }

  /** Tint a mesh heads for: the spool colour while the overlay is on, else the part's own tint in x-ray / casing off. */
  private targetTint(mesh: Mesh, mode: ViewMode): { color: Color; metal: number; rough: number } | null {
    const def = this.owner.get(mesh);
    if (!def) return null;
    if (this.overlay && def.spool && def.spool !== 'static') return { color: new Color(SPOOL_COLOR[def.spool]), metal: 0.4, rough: 0.45 };
    if (def.tint && mode !== 'normal') return { color: new Color(def.tint), metal: 0.6, rough: 0.35 };
    return null;
  }

  /** Fades and tints the meshes to the current view mode and overlay (one shared tween, so switching never snaps). */
  private refresh(instant = false, seconds: number = T.fade) {
    const mode = this.viewMode;
    this.ghostTween?.cancel();
    const meshes = [...this.fadeMeshes];
    const from = new Map(meshes.map((m) => [m, this.alpha.get(m) ?? 1]));
    const to = new Map(meshes.map((m) => [m, this.targetAlpha(m, mode)]));
    const tintFrom = new Map<Mesh, number>(), tintTo = new Map<Mesh, number>();
    for (const [m, look] of this.looks) {
      const goal = this.targetTint(m, mode);
      tintFrom.set(m, look.amt);
      tintTo.set(m, goal ? 1 : 0);
      if (goal) { look.tint.copy(goal.color); look.metalT = goal.metal; look.roughT = goal.rough; }
    }
    const apply = (k: number) => {
      let low = 1;
      for (const mesh of meshes) {
        const a = from.get(mesh)! + (to.get(mesh)! - from.get(mesh)!) * k;
        this.alpha.set(mesh, a);
        if (!mesh.userData.cover) low = Math.min(low, a);
        const shown = a * (this.loose.get(mesh) ?? 1) * (this.iso.get(mesh) ?? 1);
        mesh.visible = shown > 0.004;
        for (const mat of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) setAlpha(mat, shown);
      }
      for (const [m, look] of this.looks) {
        look.amt = tintFrom.get(m)! + (tintTo.get(m)! - tintFrom.get(m)!) * k;
        for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
          const std = mat as MeshStandardMaterial;
          std.color.copy(look.base).lerp(look.tint, look.amt);
          std.metalness = look.metal + (look.metalT - look.metal) * look.amt;
          std.roughness = look.rough + (look.roughT - look.rough) * look.amt;
        }
      }
      this.ghostAlpha = low;
    };
    if (instant || reducedMotion()) apply(1);
    else this.ghostTween = tween(seconds, apply, ease.inOutCubic);
  }

  /**
   * View mode `from` blended into `to` by `k` (0-1), no tween: the caller (the scroll story) owns the clock, so every k is a held state.
   * Opacity and tint are the same mix refresh() reaches at the end of its fade; k = 0 and k = 1 are exactly the two modes.
   */
  setViewBlend(from: ViewMode, to: ViewMode, k: number) {
    this.ghostTween?.cancel();
    this.viewMode = k < 0.5 ? from : to;
    let low = 1;
    for (const mesh of this.fadeMeshes) {
      const a0 = this.targetAlpha(mesh, from), a = a0 + (this.targetAlpha(mesh, to) - a0) * k;
      this.alpha.set(mesh, a);
      if (!mesh.userData.cover) low = Math.min(low, a);
      const shown = a * (this.loose.get(mesh) ?? 1) * (this.iso.get(mesh) ?? 1);
      mesh.visible = shown > 0.004;
      for (const mat of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) setAlpha(mat, shown);
    }
    for (const [m, look] of this.looks) {
      const g0 = this.targetTint(m, from), g1 = this.targetTint(m, to);
      const t0 = g0 ? 1 : 0, t1 = g1 ? 1 : 0, goal = g1 ?? g0;
      if (goal) { look.tint.copy(goal.color); look.metalT = goal.metal; look.roughT = goal.rough; }
      look.amt = t0 + (t1 - t0) * k;
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
        const std = mat as MeshStandardMaterial;
        std.color.copy(look.base).lerp(look.tint, look.amt);
        std.metalness = look.metal + (look.metalT - look.metal) * look.amt;
        std.roughness = look.rough + (look.roughT - look.rough) * look.amt;
      }
    }
    this.ghostAlpha = low;
  }

  /** `seconds`: length of the fade (default T.fade; the guided tour passes T.tourFade). */
  setViewMode(mode: ViewMode, instant = false, seconds: number = T.fade) {
    const changed = mode !== this.viewMode;
    this.viewMode = mode;
    this.refresh(instant, seconds);
    if (changed) this.onViewModeChange?.(mode);
  }

  /** Spool colour overlay on or off. */
  setOverlay(on: boolean, instant = false) {
    if (on === this.overlay) return;
    this.overlay = on;
    this.refresh(instant);
  }

  // ---- operating regime --------------------------------------------------------------------

  /**
   * Operating regime: `fan` scales the part animations, `heat` (0-1) tints the hot section. Both ease toward the goal
   * (about a second to settle: a spool-up), or jump when `instant` (and with reduced motion).
   */
  setRegime(fan: number, heat: number, instant = false) {
    this.regimeGoal = { fan, heat };
    if (instant || reducedMotion()) { this.regimeFan = fan; this.regimeHeat = heat; this.applyHeat(); }
  }

  /** True while the regime factors have not reached their goal yet. */
  get regimeSettling() { return Math.abs(this.regimeFan - this.regimeGoal.fan) > 0.002 || Math.abs(this.regimeHeat - this.regimeGoal.heat) > 0.002; }

  private stepRegime(dt: number) {
    if (!this.regimeSettling) return;
    const k = 1 - Math.exp(-dt * 3.2);
    this.regimeFan += (this.regimeGoal.fan - this.regimeFan) * k;
    this.regimeHeat += (this.regimeGoal.heat - this.regimeHeat) * k;
    if (!this.regimeSettling) { this.regimeFan = this.regimeGoal.fan; this.regimeHeat = this.regimeGoal.heat; }
    this.applyHeat();
  }

  /** A mesh's own heat value, made at the first request: the full model's shaders are compiled before its parts are bound, and a stand-in read then would never be replaced. */
  private heatOf(m: Mesh) {
    let u = this.heatUniform.get(m);
    if (!u) this.heatUniform.set(m, u = { value: new Vector3() });
    return u;
  }

  private applyHeat() {
    // only the hottest regime tints: a dim orange on dark metal reads as rust, so idle and cruise stay untinted and takeoff is clearly hot
    const k = HEAT_MAX * MathUtils.smoothstep(this.regimeHeat, 0.45, 1);
    const c = tintScratch.copy(HEAT_LOW).lerp(HEAT_HIGH, this.regimeHeat);
    // the hot-gas glow adds a faint warm tint of its own, strongest on the combustor and the exhaust (each part's share), under the takeoff tint
    const g = this.glow * GLOW_MAX * (1 - k / HEAT_MAX);
    for (const h of this.heatShare) h.u.value.copy(c).multiplyScalar(k * h.w).addScaledVector(GLOW_WARM, g * h.w);
  }

  /** Hot-gas glow of the hot section (0-1): a warm emissive gradient over the combustor, turbines and exhaust; a uniform write, no shader change. */
  setGlow(g: number) {
    if (Math.abs(g - this.glow) < 1e-3) return;
    this.glow = g;
    this.applyHeat();
  }

  // ---- section cut -------------------------------------------------------------------------

  /**
   * Longitudinal section: a plane parallel to the engine axis (+X) that removes the half of the model facing the viewer's
   * default side (+Z). `t` 0 = no cut, 1 = the plane passes through the axis (a half cutaway); in between it slides in from
   * the model's front face, so the cut first slices the outer casing, then the core. Cut faces are drawn as flat caps (see `buildCaps`).
   */
  setSection(t: number) {
    t = clamp01(t);
    this.sectionT = t;
    this.fadeLoose();
    if (t <= 0) { this.cut.value.set(0, 0, 1, 1e5); this.updateCaps(); return; }
    if (this.sectionBox.isEmpty()) this.sectionBox.copy(this.bounds());
    // the shaft axis is z = 0 in every model: the cut ends on it (a hair in front), whatever stands out on one side of the machine, and it
    // starts at the model's own front, so the first step of the slider already cuts
    const r = Math.max(0, this.sectionBox.max.z);
    this.cut.value.set(0, 0, 1, r * (0.0015 + 1.0185 * (1 - t)));
    if (!this.capMat) this.buildCaps(); // once: a look module may draw its own faces and leave `caps` empty
    this.updateCaps();
  }

  /**
   * Cut faces: the back faces of every mesh, drawn flat in one material and clipped by the same plane. Looking into a cut
   * part you see its far wall from the inside; painted as a calm solid it reads as the cut face instead of a hole.
   * Built on the first cut (shared geometry, one material), shown only while a cut is on and the part is opaque.
   */
  private buildCaps() {
    this.capMat = new ShaderMaterial({
      side: BackSide, toneMapped: false,
      // pushed a few depth steps back: where a thin wall has an inner skin a hair under its outer skin, the outer one wins
      polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 4,
      uniforms: { uCut: this.cut, uColor: { value: new Color('#6a6f78') }, uLine: { value: new Color('#8a909a') } },
      vertexShader: `varying vec3 vCutPos; varying vec3 vN;
        void main() { vCutPos = (modelMatrix * vec4(position, 1.0)).xyz; vN = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform vec4 uCut; uniform vec3 uColor; uniform vec3 uLine; varying vec3 vCutPos; varying vec3 vN;
        void main() {
          if (dot(vCutPos, uCut.xyz) > uCut.w) discard;
          // flat section colour, a little darker toward grazing angles, with a faint hatch (screen-space, like a section drawing)
          float shade = 0.82 + 0.18 * abs(vN.z);
          float hatch = smoothstep(0.42, 0.5, abs(fract((gl_FragCoord.x + gl_FragCoord.y) / 9.0) - 0.5));
          gl_FragColor = vec4(mix(uColor * shade, uLine, 0.22 * hatch), 1.0);
          #include <colorspace_fragment>
        }`,
    });
    for (const m of this.allMeshes) this.addCap(m);
  }

  private capTones = new Map<string, ShaderMaterial>();
  private addCap(m: Mesh) {
    if (!this.capMat) return;
    const def = this.owner.get(m), tone = lookHook.cap && def ? lookHook.cap(m, def.id, def.spool, this.cut) : undefined;
    if (tone === null) return;
    let mat = this.capMat;
    if (tone) {
      mat = this.capTones.get(tone) ?? this.capMat.clone();
      mat.uniforms.uCut = this.cut; mat.uniforms.uColor.value = new Color(tone); mat.uniforms.uLine.value = new Color(tone).lerp(new Color('#fff'), 0.25);
      this.capTones.set(tone, mat);
    }
    if (!m.geometry.getAttribute('normal')) m.geometry.computeVertexNormals();
    const cap = new Mesh(m.geometry, mat);
    cap.name = 'cap';
    cap.raycast = () => {};
    cap.frustumCulled = m.frustumCulled;
    cap.visible = false;
    m.add(cap);
    this.caps.push(cap);
  }

  /**
   * Caps follow the cut and the part: shown while cutting, only on parts that are opaque (not x-ray shells) and only on parts the plane
   * actually reaches. A part wholly on the kept side has no cut face, and its own thin-walled skins (outer and inner layer a hair apart)
   * would otherwise fight the flat cap in front of it.
   */
  private updateCaps() {
    if (!this.caps.length) return;
    const on = this.sectionT > 0, c = this.cut.value;
    for (const cap of this.caps) {
      const m = cap.parent as Mesh | null;
      if (!m) { cap.visible = false; continue; }
      cap.visible = on && ((this.alpha.get(m) ?? 1) > 0.98) && this.reachesCut(m, c);
      const u = this.capOf.get(m);
      if (u) u.value = cap.visible ? 1 : 0;
    }
  }

  /** True when any corner of the mesh's bounding box lies beyond the cut plane (the plane cuts it, or the whole part is cut away). */
  private reachesCut(m: Mesh, c: Vector4): boolean {
    const g = m.geometry;
    if (!g.boundingBox) g.computeBoundingBox();
    const b = g.boundingBox!, e = m.matrixWorld.elements;
    for (let i = 0; i < 8; i++) {
      const x = i & 1 ? b.max.x : b.min.x, y = i & 2 ? b.max.y : b.min.y, z = i & 4 ? b.max.z : b.min.z;
      const wx = e[0] * x + e[4] * y + e[8] * z + e[12], wy = e[1] * x + e[5] * y + e[9] * z + e[13], wz = e[2] * x + e[6] * y + e[10] * z + e[14];
      if (wx * c.x + wy * c.y + wz * c.z > c.w) return true;
    }
    return false;
  }

  // ---- selection isolation -----------------------------------------------------------------

  /**
   * The selected parts stay as they are and lift a little towards the camera; every other part fades to a ghost. Both ease over
   * T.isolate. An empty set restores everything. Reduced motion: the ghost applies at once, the lift never.
   */
  isolate(partIds: Set<string>) {
    this.isoParts = new Set(partIds);
    const keep = new Set<Mesh>();
    for (const id of partIds) this.parts.get(id)?.meshes.forEach((m) => keep.add(m));
    this.isoOn = partIds.size ? new Set(this.allMeshes.filter((m) => !keep.has(m))) : new Set();
    if (this.isoOn.size) for (const m of this.isoOn) for (const mat of Array.isArray(m.material) ? m.material : [m.material]) if (!mat.transparent) { mat.transparent = true; mat.needsUpdate = true; }
    for (const [id, l] of this.lifts) if (!partIds.has(id)) l.goal = 0;
    if (!reducedMotion()) for (const id of partIds) {
      if (!this.parts.has(id)) continue;
      const l = this.lifts.get(id);
      if (l) l.goal = 1;
      else this.lifts.set(id, { k: 0, goal: 1, dir: null, wait: 2 });
    }
    if (reducedMotion()) this.stepIsolation(1, true);
  }

  /** Ghost fade and lift, one step (every frame; `jump` finishes both at once). */
  private stepIsolation(dt: number, jump = false) {
    if (!this.isoOn.size && !this.iso.size && !this.lifts.size) return;
    const k = jump || reducedMotion() ? 1 : 1 - Math.exp(-dt / (T.isolate / 3.2));
    // opacity: meshes that are ghosted head for GHOST, all others back to 1
    for (const m of this.allMeshes) {
      const cur = this.iso.get(m) ?? 1, goal = this.isoOn.has(m) ? GHOST : 1;
      if (cur === goal) continue;
      let next = cur + (goal - cur) * k;
      if (Math.abs(goal - next) < 0.01) next = goal;
      if (next === 1) this.iso.delete(m); else this.iso.set(m, next);
      const shown = (this.alpha.get(m) ?? 1) * (this.loose.get(m) ?? 1) * next;
      m.visible = shown > 0.004;
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
        setAlpha(mat, shown);
        // back to a solid part: the opaque variant of its program (compiled with the model) again, so the idle state costs what it always did
        if (next === 1 && !this.fadeMeshes.has(m) && mat.transparent) { mat.transparent = false; mat.needsUpdate = true; }
      }
    }
    // lift
    let moved = false;
    for (const [id, l] of this.lifts) {
      if (l.wait > 0 && l.goal > 0) {
        l.wait -= 1;
        if (l.wait === 0) l.dir = this.liftDirection(id);
        continue;
      }
      const d = l.goal - l.k;
      l.k = Math.abs(d) < 0.004 ? l.goal : l.k + d * k;
      const w = l.dir ? l.dir.clone().multiplyScalar(this.liftSize() * l.k) : new Vector3();
      const mv = this.movers.get(this.parts.get(id)!.obj);
      if (mv) { mv.lift.copy(this.toParentSpace(mv.obj, w)); moved = true; }
      if (l.k === 0 && l.goal === 0) this.lifts.delete(id);
    }
    if (moved) this.applyPositions();
  }

  private liftSize() {
    // not bounds(): with doors that box plans without the lifts and asks for this size again
    if (!this.restRadius) this.restRadius = new Box3().setFromObject(this.root).getBoundingSphere(new Sphere()).radius;
    return this.restRadius * LIFT_FRAC;
  }

  /** The direction from a part's middle to where the camera will be (its goal pose while a move runs). */
  private liftDirection(id: string): Vector3 | null {
    const cam = this.cameraAt?.();
    const part = this.parts.get(id);
    if (!cam || !part) return null;
    const c = this.bounds(part.obj).getCenter(new Vector3());
    const d = cam.clone().sub(c);
    return d.lengthSq() > 1e-6 ? d.normalize() : null;
  }

  /** A world-space offset as a displacement in the parent's local space. */
  private toParentSpace(obj: Object3D, w: Vector3): Vector3 {
    const parent = obj.parent;
    if (!parent) return w;
    parent.updateWorldMatrix(true, false);
    return parent.worldToLocal(w.clone()).sub(parent.worldToLocal(new Vector3()));
  }

  /** World-space lift a part stands at right now (framing plans without it). */
  private liftWorld(partId: string): Vector3 {
    const l = this.lifts.get(partId);
    return l?.dir ? l.dir.clone().multiplyScalar(this.liftSize() * l.k) : new Vector3();
  }

  /** Isolation state of a part (tests): its opacity factor and its lift in model units. */
  isolation(partId: string) {
    const m = this.parts.get(partId)?.meshes[0];
    return { factor: (m && this.iso.get(m)) ?? 1, lift: this.liftWorld(partId).length(), shown: m ? (Array.isArray(m.material) ? m.material[0] : m.material).opacity : 1, visible: !!m && m.visible };
  }

  /**
   * Starts compiling the see-through variant of every solid part's program (once, after the first frame, in one task: the
   * drivers link them in the background), so the first isolation never stalls on a shader compile. The parts end as they were.
   */
  warmIsolation(renderer: import('three').WebGLRenderer, scene: import('three').Scene, camera: import('three').Camera) {
    const flipped: Material[] = [], compile = () => { renderer.compile(scene, camera); };
    lookHook.warm?.(compile);
    for (const m of this.allMeshes) for (const mat of Array.isArray(m.material) ? m.material : [m.material]) if (!mat.transparent) { mat.transparent = true; mat.needsUpdate = true; flipped.push(mat); }
    try { compile(); lookHook.warm?.(compile); } catch { /* the first isolation compiles then */ }
    for (const mat of flipped) { mat.transparent = false; mat.needsUpdate = true; }
  }

  // ---- highlight ---------------------------------------------------------------------------

  /** `ease`: fade to the new state (hover) instead of cutting to it; `soft`: a subtler look (hover). Reduced motion always cuts. */
  highlight(partIds: Set<string>, opts: { ease?: boolean; soft?: boolean } = {}) {
    this.strength = opts.soft ? Rig.SOFT : 1;
    this.litParts = new Set(partIds);
    const lit = new Set<Mesh>();
    for (const id of partIds) this.parts.get(id)?.meshes.forEach((m) => lit.add(m));
    this.lit = lit;
    for (const m of lit) this.addHull(m);
    this.syncHighlight(0, !opts.ease);
  }

  /** Builds one missing outline of these parts and returns false once all are there: called between frames, so the first highlight has none to build. */
  warmOutline(partIds: Iterable<string>): boolean {
    for (const id of partIds) for (const m of this.parts.get(id)?.meshes ?? []) if (!this.hulls.has(m)) { this.addHull(m); return true; }
    return false;
  }

  private addHull(m: Mesh) {
    if (this.hulls.has(m)) return;
    // own material per hull (shared uniforms except the opacity) so each outline fades on its own
    const hm = this.outlineMat.clone();
    hm.uniforms = { ...this.outlineMat.uniforms, uAlpha: { value: 0 } };
    const h = new Mesh(m.name === 'cut_face' ? m.geometry : hullGeometry(m.geometry), hm); // a cut face has no outline (its box is empty)
    h.renderOrder = Rig.ORDER_OUTLINE;
    h.raycast = () => {};
    h.frustumCulled = m.frustumCulled;
    h.visible = false;
    h.name = 'outline';
    m.add(h);
    this.hulls.set(m, h);
  }

  /** Eases the dim of the parts that are not lit and shows the outline of the ones that are (called every frame). */
  private syncHighlight(dt: number, jump = false) {
    const any = this.lit.size > 0;
    const k = jump || reducedMotion() ? 1 : 1 - Math.exp(-dt * 18);
    const dimGoal = 1 - (1 - Rig.DIM) * this.strength;
    for (const [m, list] of this.dimOf) {
      const goal = any && !this.lit.has(m) ? dimGoal : 1;
      for (const u of list) { const d = goal - u.value; u.value = Math.abs(d) < 0.004 ? goal : u.value + d * k; }
      const lift = this.lit.has(m) ? Rig.LIFT * this.strength * this.focusGain : 0;
      for (const u of this.liftOf.get(m)!) { const d = lift - u.value; u.value = Math.abs(d) < 0.004 ? lift : u.value + d * k; }
    }
    for (const [m, h] of this.hulls) {
      const goal = this.lit.has(m) && (this.alpha.get(m) ?? 1) > 0.5 ? this.strength : 0;
      const a0 = this.hullA.get(m) ?? 0;
      const d = goal - a0;
      const a = Math.abs(d) < 0.01 ? goal : a0 + d * k;
      this.hullA.set(m, a);
      (h.material as ShaderMaterial).uniforms.uAlpha.value = this.outlineMat.uniforms.uAlpha.value * a;
      h.visible = a > 0.01;
    }
  }

  /** Highlight state of a part (for tests): its dim factor, its lift, whether its outline is drawn, and the outline look. */
  look(partId: string) {
    const m = this.parts.get(partId)?.meshes[0];
    const h = m && this.hulls.get(m);
    const mat = m && (Array.isArray(m.material) ? m.material[0] : m.material) as MeshStandardMaterial;
    return {
      dim: (m && this.dimOf.get(m)?.[0].value) ?? 1, lift: (m && this.liftOf.get(m)?.[0].value) ?? 0, outline: !!h && h.visible,
      emissive: mat && 'emissive' in mat ? mat.emissive.getHex() * mat.emissiveIntensity : 0,
      outlinePx: this.outlineMat.uniforms.uPx.value as number, outlineAlpha: this.outlineMat.uniforms.uAlpha.value as number,
      order: m?.renderOrder ?? 0, outlineOrder: h?.renderOrder ?? -1,
    };
  }

  /** Outline width in drawing-buffer pixels (call after a resize). */
  setOutline(width: number, height: number, px: number) {
    this.viewport.set(width, height);
    this.outlineMat.uniforms.uPx.value = px;
  }

  // ---- measuring ---------------------------------------------------------------------------

  bounds(obj: Object3D = this.root): Box3 {
    // taken apart, the whole model is its parts' boxes at rest, moved: nothing is measured again while the slider runs
    return obj === this.root && this.explodeT > 0 ? this.boxAt(this.explodeT) : new Box3().setFromObject(obj);
  }
}

/**
 * Geometry for an outline hull: the mesh's own when it has normals. Flat-shaded meshes ship without normals (the
 * shader derives facets), and the hull is pushed out along the normal, so they get a copy with the vertices merged
 * and smooth normals: one closed shell instead of no outline at all (ogv, turbine_hp, bearings had none).
 */
function hullGeometry(src: BufferGeometry): BufferGeometry {
  if (src.getAttribute('normal')) return src;
  const g = new BufferGeometry();
  g.setAttribute('position', src.getAttribute('position'));
  if (src.index) g.setIndex(src.index);
  const merged = mergeVertices(g, 1e-4);
  merged.computeVertexNormals();
  return merged;
}

/**
 * Opacity of a fadeable material. `transparent` stays on for the whole life of the material (set in the
 * constructor, compiled during load): flipping it changes the shader, and the recompile of the first fade
 * stalled a frame for 70 ms. Only uniform-level state changes here, so a fade never touches the program.
 */
function setAlpha(mat: Material, a: number) {
  mat.opacity = a;
  mat.depthWrite = a >= 0.98;
}
