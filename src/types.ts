export type Lang = 'en' | 'tr';
/** A string, or one string per language. */
export type L = string | { en: string; tr?: string };
export type V3 = [number, number, number];

/**
 * An authored camera pose: where the camera sits and what it looks at, written by scripts/propose-poses.mjs from the
 * model's bounds and hand-checked. `explode` (0-100) is the explode amount the pose was authored for; at another amount
 * the pose travels with its part. The distance was fitted for the free area `camera.frame` describes and is scaled by
 * that ratio on other screens (a phone), nothing else is computed at runtime.
 */
export interface View { position: V3; target: V3; explode?: number }

/** Housing view: everything shown, housing see-through (x-ray), or the outer casing removed. */
export type ViewMode = 'normal' | 'xray' | 'casingoff';
export const VIEW_MODES: readonly ViewMode[] = ['normal', 'xray', 'casingoff'];
export const isViewMode = (v: unknown): v is ViewMode => VIEW_MODES.includes(v as ViewMode);
/** Resolves the new `viewMode` field and the older boolean `ghost` (true: x-ray, false: normal). */
export const resolveView = (viewMode?: ViewMode, ghost?: boolean): ViewMode | undefined =>
  viewMode ?? (ghost === undefined ? undefined : ghost ? 'xray' : 'normal');

export interface PartDef {
  id: string;
  /** Name of the node in the GLB (or procedural model) that represents this part. */
  node: string;
  name: L;
  /** Part list description line (optional). */
  desc?: L;
  explode?: { axis: V3; distance: number; order: number };
  /** Housing-like parts that the x-ray view makes transparent. */
  ghost?: boolean;
  /** Outer casing (nacelle, cowls): the "casing off" view hides these parts completely. */
  casing?: boolean;
  /** Left out of the parts list (it is covered by another row). */
  unlisted?: boolean;
  /** Authored camera pose for focusing this part (sub-item click, double-click on it). */
  view?: View;
  /** Category (number of `Product.categories`) the part is listed under. */
  category?: number;
  /** Opacity (0-1) this part has in the x-ray and casing-off views; overrides `ghost` / `casing`. */
  fade?: { xray?: number; casingoff?: number };
  /** Tint (hex) the part takes on in the x-ray and casing-off views, so a shell reads as a chamber. */
  tint?: string;
  /** Spool the part belongs to: tinted blue (lp) or orange (hp) by the spool colour overlay. */
  spool?: 'lp' | 'ip' | 'hp' | 'static';
  /** Opacity of a static part while the spool colour overlay is on, so the turning parts stand out. */
  overlayFade?: number;
  /** Names of this part's meshes that fade out as soon as the engine is exploded (the model gives them nothing to hang on). */
  hideWhenExploded?: string[];
}

/** A numbered group of parts in the parts list. Clicking it opens `hotspot`. */
export interface CategoryDef {
  id: string;
  n: number;
  name: L;
  hotspot?: string;
}

export interface HotspotDef {
  id: string;
  part: string;
  /** Anchor in the part's local space. Omitted: centre of the part's bounding box. */
  anchor?: V3;
  /** Anchor in world space, not following any part (alternative to `part` + `anchor`). */
  worldAnchor?: V3;
  title: L;
  body: L;
  /** Saved camera view the hotspot flies to. */
  view?: View;
  /** Explode amount (0-100) to set when the hotspot opens. */
  explode?: number;
  /** View mode to set when the hotspot opens. Omitted: leave as it is. */
  viewMode?: ViewMode;
  /** Older form of `viewMode`: true is x-ray, false is normal. */
  ghost?: boolean;
  /** Parts listed as indented sub-items under this hotspot's category in the parts list. */
  children?: string[];
}

export interface AnimDef {
  id: string;
  /** Node name (a part node or any child node, e.g. a planet gear). */
  node: string;
  type: 'rotate' | 'translate';
  axis: V3;
  /** rotate: radians per second. translate: oscillation speed in radians per second. */
  speed: number;
  /** translate only: amplitude in model units. */
  amount?: number;
}

/** One step of the guided tour. Steps default to the hotspots in order. */
export interface TourStep {
  hotspot: string;
  /** Explode amount (0-100) for this step. */
  explode?: number;
  /** View mode for this step. */
  viewMode?: ViewMode;
  /** Older form of `viewMode`: true is x-ray, false is normal. */
  ghost?: boolean;
  /** Part ids to highlight (default: the hotspot's part). */
  highlight?: string[];
  /** Playback speed of the part animations (1 = as defined). */
  time?: number;
  /** Airflow layer for this step: true turns it on (with the step's emphasis from `airflow.steps`), false off. Omitted: leave as it is. */
  airflow?: boolean;
  /** Authored camera pose of this step (default: the hotspot's `view`). */
  view?: View;
  /** Second beat of the step, a moment after the camera has arrived. */
  then?: { explode?: number; spool?: boolean; time?: number; delay?: number };
}

/** One family of flow lines: a band between an inner and an outer radius along the engine axis (+X), sampled into thin lines. */
export interface AirflowStream {
  id: string;
  /** Concentric radial layers and lines per layer (around the axis). */
  rings: number;
  perRing: number;
  /** Stations `[x, innerRadius, outerRadius, swirlRadians?]`, increasing x. The band is smoothed between them. */
  stations: number[][];
  /** Colour along x: `[x, colour key of airflow.colors]`. */
  ramp: [number, string][];
  /** Draw over the model (no depth test) in x-ray and casing off, where parts would hide the lines. */
  overlay?: boolean;
  /** Which part moves the line at an x when the model explodes: `[x, part id]`, increasing x. */
  follow?: [number, string][];
  /** Flow speed relative to the others (default 1). */
  speed?: number;
  /** Local flow pace along x: `[x, factor]` (default 1 everywhere). The light travels faster where the factor is above 1 (the nozzle) and its dashes stretch there. */
  pace?: [number, number][];
}

export interface AirflowDef {
  /** Turn the layer on when the viewer opens (after Inspect, or a deep link); `#airflow=0` and the toggle still turn it off. */
  default?: boolean;
  /** Named colours (hex) the ramps and the legend refer to. */
  colors: Record<string, string>;
  streams: AirflowStream[];
  /** Hot jet behind the exhaust: radius per x, wrapped in a heat haze. */
  plume?: { profile: [number, number][]; hot: string; cool: string; alpha?: number; follow?: string; haze?: { radius: number; strength: number } };
  /** Per tour hotspot: emphasis (0-1) per stream id (and `plume`), and an x range (`focus`) that stays bright while the rest dims. */
  steps?: { hotspot: string; emphasis?: Record<string, number>; focus?: [number, number] }[];
  /** The two legend swatches (colour key and label). */
  legend?: { color: string; label: L }[];
}

/**
 * The flow layer of a product (the Airflow / Water flow toggle): `air` is drawn from `airflow` (streams along the engine axis), `water` is
 * built from the loaded model (suction flange, impeller eye, volute, discharge flange; see src/waterFlow.ts) and needs only the colours here.
 */
export interface FlowDef {
  kind: 'air' | 'water';
  /** The toggle's label ("Airflow", "Water flow"). Omitted: the generic text. */
  label?: L;
  /** Named colours (hex) of a water flow: `suction`, `discharge`. */
  colors?: Record<string, string>;
  /** Legend swatches (colour key and label); an air flow falls back to `airflow.legend`. */
  legend?: { color: string; label: L }[];
  /** Water flow speed per picked configurator choice: `{ option: "motor", factors: { m1: 0.7, m2: 1, m3: 1.4 } }`. */
  speedBy?: { option: string; factors: Record<string, number> };
  /**
   * Water flow, the pipes the streamlines run in: faint ghost stubs on both flanges (default), or `false` for none (an environment with real
   * pipes). Lengths in metres: `suction` the straight stub, `rise` + `bend` (elbow radius) + `run` the discharge stub, `turn` the horizontal
   * direction the elbow bends to (default +X).
   */
  stubs?: false | { suction?: number; rise?: number; bend?: number; run?: number; turn?: [number, number, number] };
  /** Water flow: model-space points (metres) of real pipes the streamlines follow instead of the stubs: `suction` ends at the suction flange face, `discharge` starts at the discharge flange face. Also settable at run time with `layer.setStubs`. */
  path?: { suction?: number[][]; discharge?: number[][] };
}

export interface AboutDef {
  what?: L;
  how?: L;
  /** Optional extra note in the credits section (the credit itself comes from `credit`). */
  model?: L;
  /** Optional paragraph about this sample (falls back to `what`). */
  sample?: L;
  /** `live` fields are measured in the browser: triangles drawn, first frame time. */
  performance?: { label: L; value?: ValueDef; /** "about" in front of the value */ approx?: boolean; /** A developer's figure: it goes into the one "For developers" line under the table. */ dev?: boolean; live?: 'triangles' | 'firstRender' | 'heap' | 'geometry'; /** Figure written at build time into build-stats.json (scripts/build-stats.mjs), so it cannot drift from the build. */ stat?: 'model' | 'jsGzip' | 'firstVisit' }[];
  /** How the `value` numbers were measured (machine, network, runs); shown under the table. */
  performanceNote?: L;
  stack?: string[];
}

/** Version of the product.json schema; scripts/validate-product.mjs rejects any other value. */
export const SCHEMA_VERSION = 1;

/** Viewer state a story step (or any scripted moment) sets; omitted fields are left as they are. */
export interface ViewState {
  /** Explode amount, 0-100. */
  explode?: number;
  viewMode?: ViewMode;
  airflow?: boolean;
  /** Part animations playing. */
  play?: boolean;
  /** Section cut, 0-1 (0: no cut, 1: the cutting plane passes through the engine axis). */
  section?: number;
  /** Spool colour overlay (low-pressure parts blue, high-pressure parts orange). */
  spool?: boolean;
}

/** One beat of the story mode: a caption, a camera pose, the viewer state, an operating regime. */
export interface StoryStep {
  id: string;
  caption: L;
  /** Hotspot whose information point belongs to this step (must exist). */
  hotspot?: string;
  /** Part ids to highlight (must exist). */
  highlight?: string[];
  /** Authored camera pose (default: the hotspot's `view`). */
  view?: View;
  /** Pose used instead of `view` on a portrait phone (a narrow screen crops a pose authored for the desktop). */
  phoneView?: View;
  state?: ViewState;
  /** Operating regime (id of `Product.regimes`) active during this step. */
  regime?: string;
  /** Seconds the step stays before the next one. */
  duration: number;
}

/** An operating regime of the machine (idle, cruise, ...): scales the motion and the airflow, heats the hot section. */
export interface RegimeDef {
  id: string;
  label: L;
  /** Part animation speed factor (1 = as defined in `animations`). */
  fanRpm: number;
  /** Airflow line speed factor (1 = as defined). */
  airflowSpeed: number;
  /** Glow of the hot section, 0-1. */
  hotGlow: number;
}

/**
 * A measured figure, formatted from its numbers per language (src/format.ts): `{ n: 374.5, dp: 1, unit: "kN", alt: { n: 84200, unit: "lbf" } }`
 * or a ratio `{ ratio: [9.6, 1], dp: 1 }`. `dp` is the number of decimals shown; `unit` may be `{ en, tr }`.
 */
export interface Quantity {
  n?: number;
  ratio?: [number, number];
  dp?: number;
  unit?: L;
  alt?: Quantity;
}

/** A displayed value: text (as is, or `{ en, tr }`), a plain number, or a quantity. */
export type ValueDef = L | number | Quantity;

/** A specification line. A spec without a source is not allowed: the build fails. */
export interface SpecDef {
  key: L;
  value: ValueDef;
  /** Short note under the line (abbreviations used in the value, what the model count means). */
  note?: L;
  unit?: string;
  /** http(s) URL the value comes from. */
  source: string;
  /** Information point (hotspot id) whose card shows this line; without it the line shows on every card. */
  hotspot?: string;
  /** `real` = a figure of the real engine the model approximates (shown in its own block); default `model` = counted in the 3D model. */
  group?: 'model' | 'real';
  /** Link text for the source (defaults to a generic label). */
  sourceLabel?: L;
}

/**
 * One dimension line (product.json `dimensions.items`). `a` and `b` are scene-space points of the 3D model (assembled, explode 0)
 * that the line spans; `offset` moves the line away from them (the extension lines run from a and b to the line). The shown
 * value is the REAL machine's figure (`value`) with the official `source` and the exact `quote` it was taken from.
 */
export interface DimensionDef {
  id: string;
  label: L;
  a: V3;
  b: V3;
  offset: V3;
  /** Real figure as shown, with units: a quantity (`{ n: 4.483, dp: 3, unit: "m", alt: { n: 176.5, dp: 1, unit: "in" } }`) formatted per language. */
  value: ValueDef;
  /** `real` (default): a figure of the real machine, from an official document. `model`: the nominal size of this 3D model (1 unit = 1 m) and `source` points at the product's own page. */
  basis?: 'real' | 'model';
  /** http(s) URL of the official document. */
  source: string;
  sourceLabel: L;
  /** The sentence or table row of the source the figure is copied from. */
  /** A string is quoted as written; our own words (a nominal size of this model) are given per language. */
  quote: string | L;
}

export interface DimensionsDef {
  /** Note shown while the lines are on: the model is not built to scale, the values are the real machine's. */
  caption: L;
  short?: L;
  items: DimensionDef[];
}

export interface CtaDef { label: L; href: string }

/**
 * One choice of a configurator option. `nodes` (part id -> glTF node name) swaps meshes: the nodes of the choices that were not
 * picked are removed and the part follows the picked node. `color` (hex) paints the option's `target` material; `variant` names the
 * matching KHR_materials_variants variant of the GLB, so any glTF viewer can switch it too.
 */
export interface ConfigChoiceDef {
  id: string;
  /** one character, used in the configuration code */
  code: string;
  label: L;
  /** Short lower-case name for the one-line summary ("skid", "green"); defaults to the label. */
  short?: L;
  detail?: L;
  nodes?: Record<string, string>;
  color?: string;
  variant?: string;
  /** Dimension lines this choice changes (dimension id to the fields that differ: end points and the stated value). */
  dimensions?: Record<string, Partial<Pick<DimensionDef, 'a' | 'b' | 'offset' | 'value'>>>;
}
export interface ConfigOptionDef {
  id: string;
  /** one letter, used in the configuration code */
  code: string;
  label: L;
  /** Choice id used when the code does not mention this option. */
  default: string;
  /** Paint options: name of the glTF material the choice colours recolour. */
  target?: string;
  choices: ConfigChoiceDef[];
}
/** Configurator data (applied by src/app/configurator.ts, UI in a later phase). */
export interface ConfiguratorDef { note?: L; options: ConfigOptionDef[] }

/** A lighting / environment preset the viewer can switch to. */
export interface EnvironmentDef {
  id: string;
  label: L;
  /** Named camera poses of this environment (the hangar authors `hangarWide`: the wide shot). */
  poses?: Record<string, View>;
  /** Hangar: where the transport stand cradles the engine (world x on the engine axis, and the casing's outer radius there). Default: two mounts from the model's box. */
  stand?: {
    mounts: { x: number; radius: number }[];
    /** Hangar, engine without its cowls: where the pylon's mounts meet the engine. */
    hangers?: { x: number; radius: number }[];
    /** Hangar, exploded: the saddles of the floor stand (the part each one carries, where it touches the assembled part, its width). */
    posts?: { part: string; x: number; radius: number; width: number }[];
  };
  /** Hangar and factory: real metres per model unit, so the 1.8 m scale figure is the right size (default: the casing is 3 m across; the factory expects metres). */
  metresPerUnit?: number;
  /** Factory: where the room's pipework meets the product (read from the model: flange faces, bolt circles, terminal boxes). */
  factory?: FactoryDef;
}

/** A flanged port of the product: the pipework's mating flange sits on it. Model units (metres), model coordinates. */
export interface FactoryPort {
  /** Centre of the product flange's outer face (the mating flange starts here). */
  at: [number, number, number];
  /** Unit direction the pipe leaves in. */
  dir: [number, number, number];
  flangeR: number;
  flangeT: number;
  pipeR: number;
  boltCircle: number;
  bolts: number;
  boltPhase?: number;
}
export interface FactoryDef {
  ports: { suction: FactoryPort; discharge: FactoryPort };
  /** Rear gland of the terminal box for each motor choice id (the configurator's `motor` option). */
  terminals: Record<string, [number, number, number]>;
  /** Anchor lugs of the open baseplate (the configurator's `base` choice b1): x positions and the z offset of the bolts. */
  anchors: { x: number[]; z: number };
}

export interface Product {
  id: string;
  /** Schema version of this file (see SCHEMA_VERSION). */
  schemaVersion: number;
  /** Maker or brand name, shown above the product name. */
  brand?: { name: string };
  title: L;
  tagline: L;
  model: { src?: string; procedural?: string };
  /**
   * Model attribution. `text` is the free-form line (fallback); with `author` and `license` the viewer
   * header shows "Model by <author> · <licence>" as links and the About modal the full credit.
   */
  credit: { text: L; url?: string; title?: string; author?: string; license?: { name: string; url: string }; modified?: L; titleNote?: L;
    /** A third-party asset used only in one environment (CC BY needs it visible while that room is up): the corner line adds it then, About always lists it. */
    environment?: { env: string; title: string; url: string; author: string; license: { name: string; url: string }; modified?: L } };
  camera: {
    position: V3; target: V3; fov?: number; minDistance?: number; maxDistance?: number;
    /** Half-angle tangents (vertical, horizontal) of the free area the authored poses were fitted for. */
    frame?: { v: number; h: number };
    /** Phone portrait: angle (degrees) between the home view direction and the product's long axis. A smaller angle looks more from the front, so a long product fills more of a tall, narrow screen. */
    phoneYaw?: number;
  };
  explode?: { duration?: number; stagger?: number };
  categories?: CategoryDef[];
  parts: PartDef[];
  hotspots: HotspotDef[];
  animations: AnimDef[];
  /** Optional airflow overlay (flow lines, hot exhaust plume). Without it the Airflow control is not offered. */
  airflow?: AirflowDef;
  /** The flow toggle of this product: what it shows (`air` along `airflow`, `water` through the pump), its label, legend and speed rule. */
  flow?: FlowDef;
  /** How the viewer opens on Inspect: view mode and whether the parts move (explode starts at 0, the tour off). */
  start?: { view?: ViewMode; play?: boolean };
  tour?: TourStep[];
  about?: AboutDef;
  /** Story mode: a scripted walk through the machine. */
  story?: { steps: StoryStep[] };
  /** Operating regimes the story (or a switch) can select. */
  regimes?: RegimeDef[];
  /** Parts the hot-section tint reaches: part id to share (0-1) of the regime's `hotGlow`. */
  hot?: Record<string, number>;
  /** Specifications, each with its source. */
  specs?: SpecDef[];
  /** AR on phones: one pair of files (USDZ for iOS, GLB for Android) per size the visitor can pick; built offline by scripts/build-ar.mjs. */
  ar?: { sizes: { id: string; usdz: string; glb: string; lengthM: number; label: L; triangles?: number }[]; note: L };
  /** Dimension lines (measure overlay) with the real machine's sourced figures. */
  dimensions?: DimensionsDef;
  /** Call to action shown with the info cards. */
  cta?: CtaDef;
  /** Options a visitor can configure (motor, mounting, finish); see src/app/configurator.ts. */
  configurator?: ConfiguratorDef;
  /** Lighting / environment presets; the first one is the default. */
  environments?: EnvironmentDef[];
  /** Product-specific wording for the few labels that are not part of the generic UI texts (the engine controls, the run toggle, the story). */
  ui?: ProductUi;
}

/** Labels a product words itself; everything left out falls back to the generic (turbofan) texts in src/i18n.ts. */
export interface ProductUi {
  /** The button that opens the extra controls row (regimes, section cut) of the bar, and the row's accessible name. */
  engineBtn?: L;
  engineControls?: L;
  /** The run toggle of the bar (part animation on / off). */
  play?: L;
  pause?: L;
  /** Noun of the run toggle ("Spin: on", a pump "Run: on"). */
  spin?: L;
  /** Title of the story chapter in the tour bar, and the invitation line (`{s}` = seconds). */
  storyTitle?: L;
  storyInvite?: L;
  /** The intro paragraph and the tip of the "See inside" button, when the generic ones name things this product does not have. */
  introLine?: L;
  seeInsideTip?: L;
  /** The "What is this" paragraph of About. */
  aboutWhat?: L;
}

/** One entry of products/index.json: a product the viewer can switch to. */
export interface ProductListItem { id: string; title: L; /** short name for the switcher */ short: L; }

export function t(value: L, lang: Lang): string {
  return typeof value === 'string' ? value : value[lang] ?? value.en;
}
