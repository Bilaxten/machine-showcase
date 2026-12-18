import type { WebGLRenderer } from 'three';

/**
 * Shared by the two flow layers (src/airflow.ts, src/waterFlow.ts): the moving-dash pattern of a flow line and the weak-GPU test.
 * Kept in its own tiny module so the water layer does not pull the airflow layer's chunk in.
 */

/** True on phones, tablets and software or low-end mobile renderers: no haze, fewer lines. */
export function weakGpu(renderer: WebGLRenderer): boolean {
  if (window.matchMedia('(pointer: coarse)').matches) return true;
  try {
    const gl = renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const name = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
    return /swiftshader|llvmpipe|software|basic render|mali|adreno|powervr|videocore/i.test(name);
  } catch { return false; }
}

/**
 * GLSL: `vec3 flowDash(float w, float phase, float period, float lineV, float len)`.
 * `w` is the position along the line (already warped by the local pace), `phase` the travel, `lineV` a 0-1 per-line random. Returns
 * x = dash intensity (1 at the bright head, fading to 0 along the tail, `len` = tail length as a share of the period), y = head glow
 * (a short bright cap), z = thickness factor (thin tail, full-width head). The head leads (towards +w).
 */
export const FLOW_DASH_GLSL = /* glsl */ `
vec3 flowDash(float w, float phase, float period, float lineV, float len) {
  float s = fract((w - phase * (0.86 + 0.28 * lineV)) / period + lineV * 17.0);
  float d = 1.0 - s;
  float tail = pow(1.0 - smoothstep(0.0, len, d), 1.8);
  float dash = tail * smoothstep(0.0, 0.025, d);
  float head = (1.0 - smoothstep(0.0, 0.055, d)) * smoothstep(0.0, 0.012, d);
  return vec3(dash, head, mix(0.34, 1.0, pow(dash, 0.7)));
}`;
