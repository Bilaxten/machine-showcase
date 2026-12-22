import type { Group } from 'three';
import { lookHook } from '../rig';
import { engineLook } from './engine';
import { loadShade, pumpLook } from './pump';
import { patchSurface, uniforms } from './surface';

/** The pump's shade grid starts to download with this module, not only when its model has been read. */
if ((window as { __early?: { id?: string } }).__early?.id === 'pump-set') void loadShade();

const s01 = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Surfaces, extra geometry and cut faces of the full model. Loaded beside the full file, applied before the rig sees it. Returns false when the product has none. */
export async function applyLook(root: Group): Promise<boolean> {
  const pump = !!root.getObjectByName('volute_casing');
  if (!pump && !root.getObjectByName('nacelle_inlet')) return false;
  if (pump) {
    await loadShade();
    lookHook.patch = patchSurface;
    lookHook.cap = undefined;
    lookHook.tick = (explode) => { uniforms.uEnv.value.set(0, 0, 1 - s01(0, 0.2, explode), 1); };
    performance.mark('sc:look-start');
    pumpLook(root);
    performance.mark('sc:look-end');
    return true;
  }
  lookHook.patch = patchSurface;
  lookHook.cap = () => null; // walls have faces of their own (cut.ts); a blade is never sliced
  lookHook.tick = (explode, section, shell) => { uniforms.uShell.value = shell; uniforms.uEnv.value.set((1 - s01(0, 0.12, explode)) * shell, s01(0.3, 1, section), 1 - s01(0, 0.2, explode), 1); };
  performance.mark('sc:look-start');
  engineLook(root);
  performance.mark('sc:look-end');
  return true;
}
