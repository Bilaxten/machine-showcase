import { BackSide, Color, CubeCamera, DoubleSide, HalfFloatType, LinearFilter, Mesh, PlaneGeometry, PMREMGenerator, Scene, ShaderMaterial, SphereGeometry, Vector2, Vector3, WebGLCubeRenderTarget, type WebGLRenderer } from 'three';

/**
 * The light the metal mirrors, made in code: a dark room with a few soft boxes that have clear edges and dark gaps between them. Polished
 * metal is only as rich as the contrast in its reflection, so the boxes are bright (well over 1) and the room between them is nearly black.
 * One list of panels per place. Nothing is downloaded for it.
 */
interface Panel { at: [number, number, number]; size: [number, number]; col: number; k: number; roll?: number }
interface EnvDef { top: number; mid: number; low: number; k: number; panels: Panel[] }

export type EnvName = 'studio' | 'hangar' | 'factory';
const row = (xs: number[], zs: number[], y: number, size: [number, number], col: number, k: number): Panel[] => xs.flatMap((x) => zs.map((z): Panel => ({ at: [x, y, z], size, col, k })));

export const ENVS: Record<EnvName, EnvDef> = {
  studio: {
    top: 0x222a36, mid: 0x39424f, low: 0x16181c, k: 1.5,
    panels: [
      { at: [-0.5, 6.6, 4.6], size: [11.5, 2.5], col: 0xfffaf2, k: 7.5 },        // the key: a long box over the camera side
      { at: [1.0, 6.4, -4.9], size: [9, 1.5], col: 0xffe2bd, k: 5.2 },           // warm strip behind, draws the upper edge
      { at: [7.6, 1.5, 4.8], size: [3.0, 5.2], col: 0xbfd6ff, k: 2.6 },          // cool side, right
      { at: [-7.4, 1.0, 3.4], size: [1.5, 6.2], col: 0xf3f6ff, k: 4.6 },         // upright strip for the inlet lip
      { at: [-7.6, 2.2, -4.2], size: [2.6, 4.6], col: 0xffe9cf, k: 2.6 },
      { at: [0.5, -0.9, 9.5], size: [13, 0.7], col: 0xcfe0ff, k: 1.7 },          // low, thin line along the side
      { at: [-3.0, -4.6, 5.0], size: [13, 4.2], col: 0xb9c2d0, k: 0.75 },        // the lit floor in front: keeps the underside of a polished lip from going black
      { at: [8.4, 2.6, -2.6], size: [2.2, 4.8], col: 0xe4edff, k: 3.0 },
    ],
  },
  hangar: {
    top: 0x20262e, mid: 0x5b6672, low: 0x3a4046, k: 1.0,
    panels: [
      ...row([-13.5, -4.5, 4.5, 13.5], [-9, -1.5, 6, 13.5], 13, [5.4, 1.1], 0xfff6e8, 15),
      { at: [-2, 3.6, -15], size: [22, 8.5], col: 0xb4cbea, k: 1.3 },            // daylight through the door
    ],
  },
  factory: {
    top: 0x1d2329, mid: 0x4b535c, low: 0x33373c, k: 1.0,
    panels: [
      ...row([-4.2, 0, 4.2], [-0.9, 3.4], 4.4, [3.2, 0.5], 0xfff4e2, 17),
      { at: [0, 2.6, -5.2], size: [16, 1.3], col: 0xb4ccee, k: 2.0 },
    ],
  },
};

const drawn = new Map<EnvName, WebGLCubeRenderTarget>();
/** After a lost graphics context: draws every room that was in use again, into the same textures. */
export function relight(renderer: WebGLRenderer): void { for (const [name, target] of drawn) lightRoom(renderer, name, target); }

/**
 * Mali phones (seen on a Mali-G52, Chrome 159) cannot draw into the smaller levels of a half-float cube that was allocated level by level: the
 * blurred reflections stay garbage and the whole model turns black, white and pink. The same cube allocated in one piece is right on them.
 * three.js allocates level by level, so while `draw` runs, such an allocation is turned into one `texStorage2D` for the whole cube.
 */
export function wholeCubes<T>(renderer: WebGLRenderer, draw: () => T): T {
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const plain = gl.texImage2D, done = new WeakSet<WebGLTexture>();
  const isFace = (t: number) => t >= gl.TEXTURE_CUBE_MAP_POSITIVE_X && t <= gl.TEXTURE_CUBE_MAP_NEGATIVE_Z;
  gl.texImage2D = function (this: WebGL2RenderingContext, ...a: unknown[]) {
    const [target, level, format, width] = a as number[];
    if (a.length === 9 && a[8] === null && format === gl.RGBA16F && isFace(target)) {
      const tex = gl.getParameter(gl.TEXTURE_BINDING_CUBE_MAP) as WebGLTexture | null;
      if (tex && done.has(tex)) return;
      if (tex && level > 0) {
        const size = width << level; // PMREMGenerator keeps the levels down to 8 x 8
        gl.texStorage2D(gl.TEXTURE_CUBE_MAP, Math.log2(size) - 2, format, size, size);
        done.add(tex);
        return;
      }
    }
    (plain as (...b: unknown[]) => void).apply(gl, a);
  } as typeof gl.texImage2D;
  try { return draw(); } finally { delete (gl as { texImage2D?: unknown }).texImage2D; }
}

/** Draws one of the rooms above into a small cube and prefilters it; `target` is refilled when given, so whoever holds its texture keeps it. */
export function lightRoom(renderer: WebGLRenderer, name: EnvName, target: WebGLCubeRenderTarget | null = null): WebGLCubeRenderTarget {
  const def = ENVS[name], scene = new Scene();
  const c = (hex: number, k: number) => { const v = new Color(hex); return new Vector3(v.r * k, v.g * k, v.b * k); };
  const sky = new Mesh(new SphereGeometry(60, 24, 16), new ShaderMaterial({
    side: BackSide, depthWrite: false,
    uniforms: { a: { value: c(def.top, def.k) }, b: { value: c(def.mid, def.k) }, d: { value: c(def.low, def.k) } },
    vertexShader: 'varying vec3 p; void main(){ p = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'varying vec3 p; uniform vec3 a, b, d; void main(){ float y = normalize(p).y; gl_FragColor = vec4(y > 0.0 ? mix(b, a, smoothstep(0.0, 0.7, y)) : mix(b, d, smoothstep(0.0, 0.25, -y)), 1.0); }',
  }));
  scene.add(sky);
  const plane = new PlaneGeometry(1, 1);
  for (const p of def.panels) {
    // soft edges: a hard one shows the steps of the small map on polished metal
    const m = new Mesh(plane, new ShaderMaterial({
      side: DoubleSide, transparent: true, depthWrite: false, uniforms: { c: { value: c(p.col, p.k) }, s: { value: new Vector2(...p.size) } },
      vertexShader: 'varying vec2 q; void main(){ q = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying vec2 q; uniform vec3 c; uniform vec2 s; void main(){ vec2 e = min(q, 1.0 - q) * s, w = min(vec2(0.32), s * 0.3); e = smoothstep(vec2(0.0), w, e); gl_FragColor = vec4(c, e.x * e.y); }',
    }));
    m.position.set(...p.at); m.scale.set(p.size[0], p.size[1], 1); m.lookAt(0, 0, 0);
    if (name !== 'studio' && p.at[1] > 4) m.rotation.set(Math.PI / 2, 0, 0); // lamps hang level under the roof
    scene.add(m);
  }
  const cube = new WebGLCubeRenderTarget(window.matchMedia('(pointer: coarse)').matches ? 256 : 512, { type: HalfFloatType, magFilter: LinearFilter, minFilter: LinearFilter });
  new CubeCamera(0.1, 100, cube).update(renderer, scene);
  const pmrem = new PMREMGenerator(renderer);
  const out = wholeCubes(renderer, () => pmrem.fromCubemap(cube.texture, target as never) as unknown as WebGLCubeRenderTarget);
  pmrem.dispose(); cube.dispose(); plane.dispose();
  scene.traverse((o) => { const m = o as Mesh; if (m.isMesh) { m.geometry.dispose(); (m.material as ShaderMaterial).dispose(); } });
  drawn.set(name, out);
  return out;
}
