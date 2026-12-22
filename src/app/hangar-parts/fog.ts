import type { Material, WebGLProgramParametersWithUniforms } from 'three';
import { Vector3 } from 'three';

/**
 * A FogExp2 of the hangar's own: a blue-grey dusk haze applied to the room's materials (walls, floor, props, the parked aircraft) by
 * their distance from the camera. It is injected into those materials' shaders instead of using scene.fog, so the engine (and every
 * other material of the scene) keeps its program and stays crisp, and switching environments never recompiles anything. The sky card,
 * the light cones and the apron lights simply do not call fogify, so they are exempt.
 */
export const hangarFog = {
  /** Display-space colour (the fog is mixed after tone mapping). */
  colour: new Vector3(0.165, 0.178, 0.198),
  density: { value: 0.0085 },
};
const colourU = { value: hangarFog.colour };

export function fogify<T extends Material>(m: T): T {
  m.onBeforeCompile = (s: WebGLProgramParametersWithUniforms) => {
    s.uniforms.uHFogColour = colourU;
    s.uniforms.uHFogDensity = hangarFog.density;
    s.vertexShader = 'varying float vHFogD;\n' + s.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n vHFogD = -mvPosition.z;');
    s.fragmentShader = 'uniform vec3 uHFogColour; uniform float uHFogDensity; varying float vHFogD;\n' + s.fragmentShader.replace(
      '#include <dithering_fragment>',
      'gl_FragColor.rgb = mix(gl_FragColor.rgb, uHFogColour, 1.0 - exp(-uHFogDensity * uHFogDensity * vHFogD * vHFogD));\n#include <dithering_fragment>',
    );
  };
  m.customProgramCacheKey = () => 'hangar-fog';
  return m;
}
