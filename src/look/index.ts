import type { Group } from 'three';
import { lookHook } from '../rig';
import { CUT } from './cut';
import { engineLook } from './engine';
import { pumpLook } from './pump';
import { patchSurface, uniforms } from './surface';

const s01 = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Surfaces, extra geometry and cut faces of the full model. Loaded beside the full file, applied before the rig sees it. Returns false when the product has none. */
export function applyLook(root: Group): boolean {
  const pump = !!root.getObjectByName('volute_casing');
  if (!pump && !root.getObjectByName('nacelle_inlet')) return false;
  lookHook.patch = patchSurface;
  if (pump) {
    lookHook.cap = undefined;
    lookHook.tick = (explode) => { uniforms.uEnv.value.set(0, 0, 1 - s01(0, 0.2, explode), 1); };
    pumpLook(root);
    return true;
  }
  lookHook.cap = (m) => (m.name === 'gearbox' ? CUT.fixed : null); // walls have faces of their own (cut.ts); a blade is never sliced
  lookHook.tick = (explode, section, shell) => { uniforms.uShell.value = shell; uniforms.uEnv.value.set((1 - s01(0, 0.12, explode)) * shell, s01(0.3, 1, section), 1 - s01(0, 0.2, explode), 1); };
  engineLook(root);
  return true;
}
