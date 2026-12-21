import { AlwaysStencilFunc, BackSide, Color, DecrementWrapStencilOp, FrontSide, IncrementWrapStencilOp, Mesh, NotEqualStencilFunc, PlaneGeometry, ShaderMaterial, ZeroStencilOp, type Object3D, type Vector4 } from 'three';

/**
 * Cut faces for parts built from closed solids that may overlap (the pump). For each group of meshes the stencil buffer counts the surfaces
 * behind the cut plane: back faces add one, front faces take one away, so what is left is how many solids the plane passes through at that
 * pixel. A flat face is then drawn in the plane wherever that is not zero. Walls show as walls, bores and passages stay open, at every
 * position of the plane and from every side. Costs nothing while no section is on.
 */
interface Group { meshes: { host: Mesh; masks: Mesh[] }[]; face: Mesh; order: number }
const groups = new Map<string, Group>();
let cut: { value: Vector4 } | undefined;
export const setCutUniform = (u: { value: Vector4 } | undefined) => { cut ??= u; };

const VERT = 'varying vec3 vC; void main() { vec4 p = modelMatrix * vec4(position, 1.0); vC = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }';
const mask = (back: boolean) => new ShaderMaterial({
  side: back ? BackSide : FrontSide, colorWrite: false, depthWrite: false, depthTest: false,
  uniforms: { uCut: cut! }, vertexShader: VERT, fragmentShader: 'uniform vec4 uCut; varying vec3 vC; void main() { if (dot(vC, uCut.xyz) > uCut.w) discard; gl_FragColor = vec4(1.0); }',
  stencilWrite: true, stencilFunc: AlwaysStencilFunc,
  stencilZPass: back ? IncrementWrapStencilOp : DecrementWrapStencilOp, stencilZFail: back ? IncrementWrapStencilOp : DecrementWrapStencilOp,
});
let masks: [ShaderMaterial, ShaderMaterial] | undefined;

function faceMesh(tone: string): Mesh {
  const col = new Color(tone);
  const m = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
    toneMapped: false, side: 2,
    uniforms: { uCut: cut!, uCol: { value: col } },
    vertexShader: 'uniform vec4 uCut; void main() { gl_Position = projectionMatrix * viewMatrix * vec4(position.xy * 6.0, uCut.w, 1.0); }',
    fragmentShader: `uniform vec3 uCol;
      void main() { float h = smoothstep(0.40, 0.5, abs(fract((gl_FragCoord.x + gl_FragCoord.y) / 8.0) - 0.5));
        gl_FragColor = vec4(uCol * (0.92 + 0.22 * h), 1.0);
        #include <colorspace_fragment>
      }`,
    stencilWrite: true, stencilRef: 0, stencilFunc: NotEqualStencilFunc, stencilFail: ZeroStencilOp, stencilZFail: ZeroStencilOp, stencilZPass: ZeroStencilOp,
  }));
  m.name = 'cut_face'; m.frustumCulled = false; m.raycast = () => {}; m.visible = false;
  return m;
}

/** Puts a mesh into the group of cut faces `key`; groups are drawn in `order` (a later one paints over an earlier one). */
export function addToSection(m: Mesh, key: string, tone: string, order: number) {
  if (!cut) return;
  masks ??= [mask(true), mask(false)];
  let g = groups.get(key);
  if (!g) { g = { meshes: [], face: faceMesh(tone), order }; groups.set(key, g); [...groups.values()].sort((a, b) => a.order - b.order).forEach((x, i) => { x.order = -200 + i * 2; }); }
  const list = masks.map((mat) => { const k = new Mesh(m.geometry, mat); k.name = 'cap'; k.raycast = () => {}; k.visible = false; m.add(k); return k; });
  g.meshes.push({ host: m, masks: list });
  for (const x of groups.values()) { x.face.renderOrder = x.order + 1; for (const y of x.meshes) for (const k of y.masks) k.renderOrder = x.order; }
  let top: Object3D = m; while (top.parent) top = top.parent;
  if (g.face.parent !== top) top.add(g.face);
}

/** Every frame: shows the faces of the parts that are there and opaque. */
export function stepSection(t: number) {
  for (const g of groups.values()) {
    let any = false;
    if (g.meshes.some((x) => !x.masks[0].parent)) g.meshes = g.meshes.filter((x) => x.masks[0].parent); // the configurator took the part out
    for (const { host, masks: list } of g.meshes) {
      const mat = (Array.isArray(host.material) ? host.material[0] : host.material), on = t > 0 && host.visible && mat.opacity > 0.98;
      any ||= on;
      for (const k of list) k.visible = on;
    }
    g.face.visible = any;
  }
}
