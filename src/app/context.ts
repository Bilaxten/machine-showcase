import type { Hotspots } from '../hotspots';
import type { Rig } from '../rig';
import type { Sheet } from '../sheet';
import type { Stage } from '../stage';
import type { Tour } from '../tour';
import type { Modal, Popover } from '../ui';
import type { FlowLayer } from '../flowLayer';
import type { Lang, Product, View, ViewMode } from '../types';
import type { Bus } from './bus';
import type { CardsApi } from './cards';
import type { DockApi } from './dock';
import type { EnvironmentApi } from './environment';
import type { QuoteApi } from './quote';
import type { Els, Mode } from './dom';

/** Screen rectangle (px). */
export interface Rect { l: number; t: number; r: number; b: number }

export interface FramingApi {
  /** Screen rectangle of the model's projected bounding box. */
  modelRect(): Rect;
  /** Tell the camera what the model looks like now (bounds, shadow, obstacles). */
  reframe(first?: boolean): void;
  /** Free screen area for the camera: what the header, bars and panels leave over. */
  updateInsets(): void;
  /** The model's geometry changed (a configuration choice): measure it again. */
  invalidate(): void;
}

export interface PartsApi {
  buildLists(): void;
  syncPartButtons(): void;
  restoreHighlight(ease?: boolean): void;
  /** Category click: open the part's information point. */
  selectPart(id: string): void;
  /** Sub-item click: focus the part with the camera, no information point. */
  focusPart(id: string): void;
  /** A click on a part of the model does what a click on its category row does. */
  pickCategory(partId: string): void;
  /** A tap on a part (touch): highlight it, open its category row. */
  tapPart(id: string | null): void;
  poseOfPart(id: string): View | undefined;
  categoryOf(partId: string): string | undefined;
  hotspotOfPart(partId: string): Product['hotspots'][number] | undefined;
  /** Opens a category row that has sub-items (no-op without any). */
  expandCategory(hsId: string): void;
  /** The list rows that stand for a part (its own, or its category's). */
  rowsOf(partId: string): HTMLElement[];
}

export interface TextApi {
  /** Rebuild every language-dependent text. */
  setText(): void;
  updateButtons(): void;
  renderTour(): void;
  buildAbout(opened?: boolean): void;
  /** Switch the language with the cross-fade. */
  switchLang(next: Lang): void;
}

export interface UrlApi {
  writeHash(): void;
  /** Writes the address now (a copied link, a code or a request carries the state on screen). */
  flushHash(): void;
  /** Lets a module add keys to the address when it is written. */
  decorate(add: (p: URLSearchParams) => void): void;
  applyHash(instant: boolean): Promise<void>;
  /** The view mode the viewer opens in (product.json `start`). */
  startView(): ViewMode;
  /** Put the viewer in the state Inspect opens in. */
  applyStart(instant?: boolean): void;
}

export interface AirflowApi {
  readonly has: boolean;
  readonly defaultOn: boolean;
  readonly on: boolean;
  readonly layer: FlowLayer | undefined;
  /** Remembered when a tour starts so it can give the layer back the way the visitor had it. */
  beforeTour: boolean;
  set(on: boolean): Promise<void>;
  toggle(): void;
  /** Viewer opened: the default airflow, unless the link says otherwise. */
  openDefault(): void;
  /** Builds the layer and compiles its shaders in the background without showing it. */
  warm(): void;
  emphasize(hotspotId: string | null | undefined): void;
}

export interface ModesApi {
  setMode(mode: Mode): void;
  hideHint(): void;
  showHint(): void;
  startExplore(): void;
  /** Guided tour: no index = a paused tour resumes, else the story chapter (when there is one) and then the parts; an index = that part. */
  startTour(from?: number, instant?: boolean, handoff?: boolean): void;
  /** End the guided tour (story chapter or parts) and put the model back together. */
  endTour(): void;
  /** The tour bar's arrows: inside the story chapter they step its beats, then lead on to the parts, and back. */
  guidedPrev(): void;
  guidedNext(): void;
}

export interface ControlsApi {
  toggleExplode(): void;
  cycleView(): void;
  toggleMotion(): void;
  toggleTour(): void;
  resetView(): void;
}

export interface PickingApi {
  readonly hoverPart: string | null;
  readonly hoverRows: HTMLElement[];
  /** Part the last double-click / double-tap landed on. */
  readonly lastDouble: string | null;
  partAt(x: number, y: number): string | null;
  hoverStep(): void;
  /** Runs the hover pick for a screen point right now. */
  hoverNow(x: number, y: number): void;
}

/** Operating regimes (idle / cruise / takeoff): the switch and what it drives. */
export interface RegimesApi {
  readonly has: boolean;
  /** Id of the active regime (product.json `regimes`). */
  readonly current: string | null;
  readonly changed: boolean;
  /** Switch regime: the fan, the airflow and the hot-section tint ease to the new factors (`instant`: no easing). */
  set(id: string, instant?: boolean): void;
  /** Back to the regime the product opens in. */
  reset(instant?: boolean): void;
  /** Re-applies the active regime to the airflow layer (it loads lazily). */
  syncAirflow(): void;
  /** The dock the engine controls (regime switch, section slider) live in. */
  readonly dock: HTMLElement;
}

/** Live section cut (a longitudinal plane through the engine). */
export interface SectionApi {
  /** 0 = no cut, 1 = the plane passes through the engine axis. */
  readonly value: number;
  /** Set the cut; animated unless `instant`. Resolves when the move ended. */
  set(value: number, instant?: boolean): Promise<void>;
}

/** Dimension lines (measure overlay, product.json `dimensions`). */
export interface DimensionsApi {
  readonly has: boolean;
  readonly on: boolean;
  set(on: boolean): void;
  toggle(): void;
  /** The configuration changed: the lines take the end points and values of the picked choices. */
  refresh(): void;
  /** Fetches the code that draws the lines, ahead of the first press. */
  load?(): void;
}

/** Story mode: a narrated walk through the machine (product.json `story`). */
export interface StoryApi {
  readonly has: boolean;
  readonly active: boolean;
  /** The player's code is still loading after a start request. */
  readonly starting: boolean;
  /** Beat shown now (0-based) and how many there are. */
  readonly index: number;
  readonly length: number;
  /** The story chapter of the guided tour. `atEnd`: open on its last beat (coming back from the first part). */
  start(opts?: { atEnd?: boolean }): void;
  stop(opts?: { camera?: boolean; handoff?: boolean }): void;
  next(): void;
  prev(): void;
}

/**
 * Shared state and the module APIs. The composition root (main.ts) creates it with the engine objects and installs the
 * modules in a fixed order; modules call each other through it at run time, never at install time.
 */
export interface App {
  product: Product;
  params: URLSearchParams;
  /** ?film=1: recording mode. */
  film: boolean;
  lang: Lang;
  /** Part pinned by a sub-item click or a tap. */
  pinned: string | null;
  firstFrameMs: number;
  /** Lite proxy -> full model (src/app/lod.ts): `state`, and `whenFull` for what must wait for the real geometry. */
  lod: import('./lod').LodApi;
  stage: Stage;
  rig: Rig;
  hotspots: Hotspots;
  tour: Tour;
  sheet: Sheet;
  help: Popover;
  about: Modal;
  el: Els;
  bus: Bus;
  /** The view modes this product offers, in cycling order. */
  viewModes: ViewMode[];
  framing: FramingApi;
  parts: PartsApi;
  text: TextApi;
  url: UrlApi;
  airflow: AirflowApi;
  modes: ModesApi;
  controls: ControlsApi;
  picking: PickingApi;
  /** Information cards: prev/next, specs, call to action, copy link (installed by src/app/cards.ts). */
  cards: CardsApi;
  /** The control dock: modules add their buttons here (installed together with the cards). */
  dock: DockApi;
  snapshot: import('./snapshot').SnapshotApi;
  /** The Share popover (header, phone Info tab, card); absent in an embed. */
  share?: { readonly isOpen: boolean; close(returnFocus?: boolean): void; toggleFrom(from: HTMLElement): void };
  /** Studio / hangar environment (scene package); absent until installed, `has` is false for products without a hangar. */
  environment: EnvironmentApi;
  regimes: RegimesApi;
  section: SectionApi;
  story: StoryApi;
  dimensions: DimensionsApi;
  /** "Request a quote": the header, sheet and card buttons (src/app/quote.ts). */
  quote: QuoteApi;
  /** The picked configuration of a product that has a `configurator` (applied before the rig was built). */
  config?: import('./configurator').ConfigState;
  /** The Configure panel of a product with a `configurator` (src/app/configure.ts). */
  configure?: import('./configure').ConfigureApi;
}
