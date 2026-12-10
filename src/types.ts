export type Lang = 'en' | 'tr';
/** A string, or one string per language. */
export type L = string | { en: string; tr?: string };
export type V3 = [number, number, number];

export interface View { position: V3; target: V3 }

export interface PartDef {
  id: string;
  /** Name of the node in the GLB (or procedural model) that represents this part. */
  node: string;
  name: L;
  /** Part list description line (optional). */
  desc?: L;
  explode?: { axis: V3; distance: number; order: number };
  /** Housing-like parts that the "ghost" toggle makes transparent. */
  ghost?: boolean;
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
  /** X-ray (see through the `ghost` parts) to set when the hotspot opens. Omitted: leave as it is. */
  ghost?: boolean;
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
  /** See through the ghost parts (housing) in this step. */
  ghost?: boolean;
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
