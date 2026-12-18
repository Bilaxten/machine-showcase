import type { TourState } from '../tour';
import type { Lang, ViewMode } from '../types';
import type { Mode } from './dom';
import type { EnvId } from './environment';

/** Everything a feature can subscribe to instead of being wired into the composition root. */
export interface AppEvents {
  /** The language was switched and the texts were rebuilt. */
  lang: Lang;
  /** intro / free / tour. */
  mode: Mode;
  /** The view mode of the rig changed (normal, x-ray, casing off). */
  viewMode: ViewMode;
  /** The explode amount changed (0-1). */
  explode: number;
  /** An information point opened (id) or closed (null). */
  hotspot: string | null;
  /** The tour changed state or step. */
  tour: TourState;
  /** The airflow layer was switched. */
  airflow: boolean;
  /** The environment was switched (studio / on the wing); fired when the switch starts, the fade follows. */
  env: EnvId;
  /** The operating regime changed (id of `Product.regimes`). */
  regime: string;
  /** The section cut changed (0-1). */
  section: number;
  /** Story mode started (true) or ended (false). */
  story: boolean;
  /** The dimension lines were switched on or off. */
  dims: boolean;
  /** A configurator choice was made: the new configuration code ('' = default). */
  config: string;
  /** Once per rendered frame, after the scene was updated. */
  frame: { dt: number; now: number };
}

type Handler<K extends keyof AppEvents> = (value: AppEvents[K]) => void;

/** Small typed event hub. Handlers run synchronously in subscription order. */
export class Bus {
  private handlers: { [K in keyof AppEvents]?: Handler<K>[] } = {};

  on<K extends keyof AppEvents>(event: K, fn: Handler<K>): () => void {
    const list = (this.handlers[event] ??= []) as Handler<K>[];
    list.push(fn);
    return () => { const i = list.indexOf(fn); if (i >= 0) list.splice(i, 1); };
  }

  emit<K extends keyof AppEvents>(event: K, value: AppEvents[K]) {
    for (const fn of (this.handlers[event] ?? []) as Handler<K>[]) fn(value);
  }
}
