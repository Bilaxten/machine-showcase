export type Lang = 'en' | 'tr';
/** A string, or one string per language. */
export type L = string | { en: string; tr?: string };
export type V3 = [number, number, number];

export interface View { position: V3; target: V3 }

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
  /** Outer casing (nacelle, cowls, pylon): the "casing off" view hides these parts completely. */
  casing?: boolean;
  /** Left out of the parts list (it is covered by another row). */
  unlisted?: boolean;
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
  /** Second beat of the step, a moment after the camera has arrived. */
  then?: { explode?: number; spool?: boolean; time?: number; delay?: number };
}

export interface AboutDef {
  what?: L;
  how?: L;
  /** Model credit and licence line (falls back to `credit.text`). */
  model?: L;
  /** `live` fields are measured in the browser: triangles drawn, first frame time. */
  performance?: { label: L; value?: L; live?: 'triangles' | 'firstRender' }[];
  stack?: string[];
}

export interface Product {
  id: string;
  /** Maker or brand name, shown above the product name. */
  brand?: { name: string };
  title: L;
  tagline: L;
  model: { src?: string; procedural?: string };
  credit: { text: L; url?: string };
  camera: { position: V3; target: V3; fov?: number; minDistance?: number; maxDistance?: number };
  explode?: { duration?: number; stagger?: number };
  categories?: CategoryDef[];
  parts: PartDef[];
  hotspots: HotspotDef[];
  animations: AnimDef[];
  tour?: TourStep[];
  about?: AboutDef;
  specs: { label: L; value: L }[];
}

export function t(value: L, lang: Lang): string {
  return typeof value === 'string' ? value : value[lang] ?? value.en;
}
