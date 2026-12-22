import type { Mk, Surface } from './surface';
import * as H from './hangar-paint';
import * as F from './factory-paint';

/**
 * The room's big textures as jobs: plain data (sent to the worker as is) plus the one dispatcher that turns a job into a painted surface.
 * `key` names the texture to the room build. Sizes and everything else that decides the picture live in hangar-paint.ts / factory-paint.ts.
 */
export type Job =
  | { key: string; kind: 'h-wall'; w: number; door: boolean }
  | { key: string; kind: 'h-floor'; w: number }
  | { key: string; kind: 'h-ao'; R: number; xa: number; xb: number; of: 'wing' | 'engine' }
  | { key: string; kind: 'h-rough' }
  | { key: string; kind: 'h-skin'; size: number }
  | { key: string; kind: 'h-pylon' }
  | { key: string; kind: 'h-sky'; coarse: boolean }
  | { key: string; kind: 'h-apron'; coarse: boolean }
  | { key: string; kind: 'f-wall'; w: number; windows: boolean }
  | { key: string; kind: 'f-floor'; w: number }
  | { key: string; kind: 'f-rough' }
  | { key: string; kind: 'f-concrete'; n: number; light: number };

export function paintJob(j: Job, mk: Mk): Surface {
  switch (j.kind) {
    case 'h-wall': return H.paintWall(mk, j.w, Math.round((j.w * H.CEIL) / (H.X1 - H.X0)), j.door);
    case 'h-floor': {
      // pools of light under the luminaires (and the cold daylight spill from the door)
      const pools: [number, number, number][] = [];
      for (const x of H.LAMPS_X) for (const z of H.LAMPS_Z) pools.push([x, z, Math.max(0.35, 1.25 - Math.hypot(x, z) / 34)]);
      return H.paintFloor(mk, j.w, Math.round((j.w * (H.Z1 - H.Z0)) / (H.X1 - H.X0)), pools);
    }
    case 'h-ao': return H.paintAo(mk, j.R, j.xa, j.xb, j.of);
    case 'h-rough': return H.paintRough(mk);
    case 'h-skin': return H.paintSkin(mk, j.size);
    case 'h-pylon': return H.paintPylon(mk);
    case 'h-sky': return H.paintSky(mk, j.coarse);
    case 'h-apron': return H.paintApron(mk, j.coarse);
    case 'f-wall': return F.paintWall(mk, j.w, j.windows);
    case 'f-floor': return F.paintFloor(mk, j.w);
    case 'f-rough': return F.paintRough(mk);
    case 'f-concrete': return F.paintConcrete(mk, j.n, j.light);
  }
}
