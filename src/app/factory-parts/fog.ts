import type { Material, WebGLProgramParametersWithUniforms } from 'three';
import { Vector3 } from 'three';

/**
 * A FogExp2 of the factory's own (same idea as the hangar's: injected into the room's materials only, so the pump and every other
 * material of the scene keep their program and stay crisp, and switching environments never recompiles anything). A cool, very dark
 * blue-grey: the plant floor and walls fall into darkness a few metres behind the pump.
 */
export const factoryFog = {
  /** Display-space colour (mixed after tone mapping). */
  colour: new Vector3(0.036, 0.043, 0.052),
  density: { value: 0.13 },
};
const colourU = { value: factoryFog.colour };

export function fogify<T extends Material>(m: T): T {
  m.onBeforeCompile = (s: WebGLProgramParametersWithUniforms) => {
    s.uniforms.uFFogColour = colourU;
    s.uniforms.uFFogDensity = factoryFog.density;
    s.vertexShader = 'varying float vFFogD;\n' + s.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n vFFogD = -mvPosition.z;');
    s.fragmentShader = 'uniform vec3 uFFogColour; uniform float uFFogDensity; varying float vFFogD;\n' + s.fragmentShader.replace(
      '#include <dithering_fragment>',
      'gl_FragColor.rgb = mix(gl_FragColor.rgb, uFFogColour, 1.0 - exp(-uFFogDensity * uFFogDensity * vFFogD * vFFogD));\n#include <dithering_fragment>',
    );
  };
  m.customProgramCacheKey = () => 'factory-fog';
  return m;
}
