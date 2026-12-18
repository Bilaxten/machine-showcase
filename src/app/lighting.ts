import { MathUtils } from 'three';
import { T, reducedMotion } from '../motion';
import type { App } from './context';

/**
 * Per-mode light setups. The scene has the lights it always had (the image-based environment, the key, the rim); a mode only
 * changes how strong they are, so no shader is ever recompiled and nothing costs a frame more:
 *  - exploded: the rim from behind rises, so the loose parts part from each other,
 *  - x-ray: the ambient (environment) dims and the rim, which draws the edges of the ghosted shells, comes up,
 *  - focus (a part is selected): the selected part is lit a little more (the rig's highlight lift) and the room a touch less,
 *  - hot gas (the airflow layer is on): a faint warm emissive tint on the combustor, turbines and exhaust.
 * Each goal is eased over T.light (0.4 s). Environment: the strength of the environment map is multiplied on top of whatever the
 * scene package (studio, wing, hangar) set this frame, so the three environments keep their own base look.
 */
export function installLighting(app: App) {
  const { stage, rig, hotspots, bus, product } = app;
  const KEY = stage.key.intensity, RIM = stage.rim.intensity;
  const hasHot = !!product.hot && Object.keys(product.hot).length > 0;
  const cur = { explode: 0, xray: 0, focus: 0, hot: 0 };
  let lastEnv = NaN, lastBase = stage.scene.environmentIntensity;

  const goals = () => ({
    explode: MathUtils.smoothstep(rig.explodeT, 0.03, 0.3),
    xray: rig.viewMode === 'xray' ? 1 : 0,
    focus: hotspots.openId || app.pinned ? 1 : 0,
    hot: hasHot && app.airflow.on ? 1 : 0,
  });

  const apply = () => {
    const { explode, xray, focus, hot } = cur;
    // the rim also lights the hangar room: while the hangar is up its boost mostly fades out, so the room stays dark and calm
    // and the engine stays the brightest thing (the modes only ever dim the environment, never brighten it)
    const room = 1 - 0.85 * (app.environment?.hangarVisibility ?? 0);
    stage.rim.intensity = RIM * (1 + (0.7 * explode + 0.9 * xray) * room);
    stage.key.intensity = KEY * (1 - 0.05 * explode - 0.12 * xray);
    rig.focusGain = 1 + 0.35 * focus;
    rig.setGlow(hot);
    // the environment map: whatever strength the scene package wrote this frame, times the mode's factor
    // (if nobody rewrote it since our last write, the base is the one we remembered: the factor never compounds)
    const env = stage.scene.environmentIntensity;
    if (env !== lastEnv) lastBase = env;
    stage.scene.environmentIntensity = lastBase * (1 - 0.34 * xray - 0.05 * focus);
    lastEnv = stage.scene.environmentIntensity;
  };

  bus.on('frame', ({ dt }) => {
    const g = goals();
    const k = reducedMotion() ? 1 : 1 - Math.exp(-dt / (T.light / 3.2));
    for (const key of Object.keys(cur) as (keyof typeof cur)[]) {
      const d = g[key] - cur[key];
      cur[key] = Math.abs(d) < 0.002 ? g[key] : cur[key] + d * k;
    }
    apply();
  });
  return { state: cur };
}
