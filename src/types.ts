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
  spool?: 'lp' | 'hp' | 'static';
  /** Opacity of a static part while the spool colour overlay is on, so the turning parts stand out. */
  overlayFade?: number;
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

export interface AboutDef {
  what?: L;
  how?: L;
  /** Optional extra note in the credits section (the credit itself comes from `credit`). */
  model?: L;
  /** Optional paragraph about this sample (falls back to `what`). */
  sample?: L;
  /** `live` fields are measured in the browser: triangles drawn, first frame time. */
  performance?: { label: L; value?: L; live?: 'triangles' | 'firstRender' | 'heap' }[];
  /** How the `value` numbers were measured (machine, network, runs); shown under the table. */
  performanceNote?: L;
  stack?: string[];
}

export interface Product {
  id: string;
  /** Maker or brand name, shown above the product name. */
  brand?: { name: string };
  title: L;
  tagline: L;
  model: { src?: string; procedural?: string };
  /**
   * Model attribution. `text` is the free-form line (fallback); with `author` and `license` the viewer
   * header shows "Model by <author> · <licence>" as links and the About modal the full credit.
   */
  credit: { text: L; url?: string; title?: string; author?: string; license?: { name: string; url: string }; modified?: L };
  camera: {
    position: V3; target: V3; fov?: number; minDistance?: number; maxDistance?: number;
    /** Half-angle tangents (vertical, horizontal) of the free area the authored poses were fitted for. */
    frame?: { v: number; h: number };
  };
  explode?: { duration?: number; stagger?: number };
  categories?: CategoryDef[];
  parts: PartDef[];
  hotspots: HotspotDef[];
  animations: AnimDef[];
  /** Optional airflow overlay (flow lines, hot exhaust plume). Without it the Airflow control is not offered. */
  airflow?: AirflowDef;
  /** How the viewer opens on Inspect: view mode and whether the parts move (explode starts at 0, the tour off). */
  start?: { view?: ViewMode; play?: boolean };
  tour?: TourStep[];
  about?: AboutDef;
  /** Legacy: the specifications panel was removed; the field is accepted and ignored. */
  specs?: { label: L; value: L }[];
}

export function t(value: L, lang: Lang): string {
  return typeof value === 'string' ? value : value[lang] ?? value.en;
}
