import type { Product, ViewMode } from '../types';

/**
 * The story of a product as a list of beats. Scroll progress moves the scene between neighbouring beats; each beat holds one idea and one
 * text panel. Everything here is authored numbers: how far the machine is taken apart, which view mode, whether the flow layer runs, where
 * the camera looks from. The camera distance is not authored: it is fitted to the machine's silhouette at that explode amount (scene.ts).
 */
export type Kind = 'turbofan' | 'pump' | 'generic';

export interface Beat {
  id: string;
  /** Explode amount, 0-1. */
  explode: number;
  view: ViewMode;
  /** Flow layer (airflow or water) on, and the fan / impeller turning. */
  flow: boolean;
  /** Operating regime id (product.regimes) the beat runs at. */
  regime: string | null;
  /** Parts that are outlined while the beat is on screen. */
  lit: string[];
  /** Camera: degrees round the vertical from the +Z side towards +X; elevation above the horizon; share of the free area the machine fills. `P` = portrait screens. */
  az: number; azP: number; el: number; fill: number; fillP: number;
  /** Side of the screen the text takes on a wide screen (-1 left, 1 right); the machine takes the other. */
  side: -1 | 1;
}

export const kindOf = (p: Product): Kind => (p.flow?.kind === 'water' ? 'pump' : p.airflow ? 'turbofan' : 'generic');

const b = (id: string, o: Partial<Beat> & Pick<Beat, 'az' | 'azP' | 'side'>): Beat => ({
  id, explode: 0, view: 'normal', flow: false, regime: null, lit: [], el: 13, fill: 0.9, fillP: 0.94, ...o,
});

/** The beats of a product, in order. The last one is always the closing panel. */
export function arcOf(p: Product): Beat[] {
  const kind = kindOf(p);
  if (kind === 'turbofan') {
    return [
      b('whole', { az: -40, azP: -58, el: 13, side: -1 }),
      b('casing', { view: 'xray', az: -32, azP: -54, el: 14, side: 1 }),
      b('apart', { view: 'xray', explode: 1, az: -18, azP: -50, el: 12, fill: 1.02, fillP: 0.97, lit: ['fan', 'compressor_hp', 'turbine_lp'], side: -1 }),
      b('together', { az: -6, azP: -46, el: 12, fill: 0.82, side: 1 }),
      b('air', { view: 'xray', flow: true, regime: 'takeoff', az: 8, azP: -42, el: 11, side: -1 }),
      b('end', { view: 'xray', flow: true, regime: 'takeoff', az: 22, azP: -38, el: 12, fill: 0.84, fillP: 0.9, side: 1 }),
    ];
  }
  if (kind === 'pump') {
    return [
      b('whole', { az: 40, azP: 44, el: 15, side: -1 }),
      b('cut', { view: 'casingoff', az: 32, azP: 40, el: 16, side: 1 }),
      b('apart', { explode: 1, az: 20, azP: 34, el: 13, fill: 0.98, fillP: 0.97, lit: ['impeller'], side: -1 }),
      b('water', { view: 'xray', flow: true, az: 8, azP: 28, el: 14, side: 1 }),
      b('end', { view: 'xray', flow: true, az: -4, azP: 22, el: 15, fill: 0.84, fillP: 0.9, side: -1 }),
    ];
  }
  return [
    b('whole', { az: -34, azP: -50, side: -1 }),
    b('apart', { explode: 1, az: -16, azP: -44, side: 1 }),
    b('end', { az: 4, azP: -40, fill: 0.84, side: -1 }),
  ];
}
