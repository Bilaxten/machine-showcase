import type { Group } from 'three';
import type { ViewMode } from './types';

/** Pipes an environment brings to a pump: `ghost: false` drops the ghost stubs; `suction` / `discharge` are model-space point lists (metres) the streamlines follow from / to the flange faces. */
export interface StubOverride { ghost?: boolean; suction?: number[][]; discharge?: number[][] }

/** What the viewer needs from a flow layer: the turbofan's airflow (src/airflow.ts) and the pump's water flow (src/waterFlow.ts) both fit it. */
export interface FlowLayer {
  readonly group: Group;
  /** Numbers for the QA scripts and the debug handle. */
  readonly info: object;
  readonly visible: boolean;
  setVisible(on: boolean): void;
  setMode(mode: ViewMode): void;
  /** Per-step emphasis (0-1 per stream id) and an x range that stays bright. */
  setEmphasis(emphasis?: Record<string, number>, focus?: [number, number]): void;
  /** Screen rectangles (CSS pixels) of open panels the lines fade over. */
  setShade(rects: { l: number; t: number; r: number; b: number }[]): void;
  setSize(): void;
  /** Operating regime: flow speed and density factors (a product without regimes never calls it). */
  setRegime(speed: number, density: number, instant?: boolean): void;
  update(dt: number): void;
  /** The model's geometry changed (a configuration choice): measure it again. */
  refit?(): void;
  /** Water flow: replace the default ghost pipe stubs (an environment with real pipes); `null` restores the product.json ones. */
  setStubs?(s: StubOverride | null): void;
  dispose(): void;
}
