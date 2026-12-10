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

export interface Product {
  id: string;
  title: L;
  tagline: L;
  model: { src?: string; procedural?: string };
  credit: { text: L; url?: string };
  camera: { position: V3; target: V3; fov?: number; minDistance?: number; maxDistance?: number };
  explode?: { duration?: number; stagger?: number };
  parts: PartDef[];
  hotspots: HotspotDef[];
  animations: AnimDef[];
  specs: { label: L; value: L }[];
}

export function t(value: L, lang: Lang): string {
  return typeof value === 'string' ? value : value[lang] ?? value.en;
}
