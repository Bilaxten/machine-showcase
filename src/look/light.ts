import { Color, DoubleSide, LinearFilter, LinearMipmapLinearFilter, Matrix4, Mesh, NoBlending, NoToneMapping, OrthographicCamera, Scene, ShaderChunk, ShaderMaterial, Vector2, WebGLRenderTarget, type Group, type Material, type MeshPhysicalMaterial, type MeshStandardMaterial, type Object3D, type WebGLRenderer } from 'three';
import { lookHook, Rig } from '../rig';
import { addCut, CUT, tone } from './cut';
import CUTS from './engine-cuts.json';
import { COMMON, KINDS } from './surface';

/**
 * Light tier: the same machine for a phone GPU that cannot afford src/look/surface.ts. The light model carries its colours and shades as vertex
 * colours; what is added here costs next to nothing per pixel:
 *  - one short lighting function for every lit material of the page (machine and rooms) instead of three.js' full one, no clear coat;
 *  - the cowl's panel lines, latches and fasteners come from one small picture, drawn once on the GPU by the very code of the full surface;
 *  - without a section the program has no `discard`, so the GPU can drop hidden pixels before shading them; the variant with the cut is compiled ahead;
 *  - solid parts are drawn before the room, so its floor and walls are never shaded behind the machine (`drawFirst`);
 *  - ghosts (X-ray, the parts round an open card) draw one layer per wall instead of two;
 *  - the section shows its coloured faces, and a blade is taken away whole, like in the full look.
 */

/** Two lights and the studio's reflection: GGX with the visibility and Fresnel terms folded into one fraction (Karis 2014), no second scattering. */
const LIGHTING = /* glsl */`
void ltDirect(const in IncidentLight l, const in vec3 p, const in vec3 N, const in vec3 V, const in vec3 cc, const in PhysicalMaterial m, inout ReflectedLight o) {
  vec3 H = normalize(l.direction + V), e = l.color * (saturate(dot(N, l.direction)) * RECIPROCAL_PI);
  float a = m.roughness * m.roughness, a2 = a * a, nh = saturate(dot(N, H)), lh = saturate(dot(l.direction, H)), d = nh * nh * (a2 - 1.0) + 1.0;
  o.directSpecular += e * m.specularColorBlended * min(a2 / (d * d * max(0.1, lh * lh) * (a * 4.0 + 2.0)), 60.0);
  o.directDiffuse += e * m.diffuseContribution;
}
void ltDiffuse(const in vec3 irradiance, const in vec3 p, const in vec3 N, const in vec3 V, const in vec3 cc, const in PhysicalMaterial m, inout ReflectedLight o) { o.indirectDiffuse += irradiance * RECIPROCAL_PI * m.diffuseContribution; }
void ltSpecular(const in vec3 radiance, const in vec3 irradiance, const in vec3 ccr, const in vec3 p, const in vec3 N, const in vec3 V, const in vec3 cc, const in PhysicalMaterial m, inout ReflectedLight o) {
  vec4 r = m.roughness * vec4(-1.0, -0.0275, -0.572, 0.022) + vec4(1.0, 0.0425, 1.04, -0.04);
  float a = min(r.x * r.x, exp2(-9.28 * saturate(dot(N, V)))) * r.x + r.y;
  vec2 f = vec2(-1.04, 1.04) * a + r.zw;
  o.indirectSpecular += radiance * (m.specularColorBlended * f.x + m.specularF90 * f.y) * (1.0 + m.specularColorBlended * (1.0 / (f.x + f.y) - 1.0));
  o.indirectDiffuse += irradiance * RECIPROCAL_PI * m.diffuseContribution;
}
#undef RE_Direct
#undef RE_IndirectDiffuse
#undef RE_IndirectSpecular
#define RE_Direct ltDirect
#define RE_IndirectDiffuse ltDiffuse
#define RE_IndirectSpecular ltSpecular
`;

let cheap = false;
/** Changes three.js' own shader text, before anything is compiled with it: the machine and the rooms all get the short lighting. */
function cheapen() {
  if (cheap) return;
  cheap = true;
  ShaderChunk.lights_physical_pars_fragment += LIGHTING;
  const drop = (from: 'lights_physical_fragment' | 'lights_fragment_begin', a: string, b: string) => { ShaderChunk[from] = ShaderChunk[from].replace(a, b); };
  drop('lights_physical_fragment', 'vec3 dxy = max( abs( dFdx( nonPerturbedNormal ) ), abs( dFdy( nonPerturbedNormal ) ) );', '');
  drop('lights_physical_fragment', 'float geometryRoughness = max( max( dxy.x, dxy.y ), dxy.z );', 'const float geometryRoughness = 0.02;');
  drop('lights_fragment_begin', 'material.dfg = texture2D( dfgLUT, vec2( material.roughness, dotNVms ) ).rg;', 'material.dfg = vec2( 1.0, 0.0 );');
  // the rooms' painted structures (vertex colours, all matte): what they mirror is as blurred as the light they get, one look into the studio is enough
  const maps = 'vec3 iblRadiance = getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );';
  ShaderChunk.lights_fragment_maps = ShaderChunk.lights_fragment_maps.replace(maps, `
    #if defined( USE_COLOR ) && ! defined( LT_MACHINE )
      vec3 iblRadiance = iblIrradiance * RECIPROCAL_PI;
    #else
      ${maps}
    #endif`);
}

/** The cowl's skin unrolled: along x its length, along y the angle from top to keel (both sides alike). rgb = square root of the colour, a = roughness. */
const skin = { uLtMap: { value: null as WebGLRenderTarget['texture'] | null }, uLtX: { value: new Vector2(0, 1) } };
const ANGLE = 'atan(abs(P.z), P.y) / 3.14159265';

function drawSkin(meshes: Mesh[], renderer: WebGLRenderer) {
  const N = 1024;
  let lo = 1e9, hi = -1e9;
  for (const m of meshes) { m.geometry.computeBoundingBox(); const b = m.geometry.boundingBox!; lo = Math.min(lo, b.min.x); hi = Math.max(hi, b.max.x); }
  skin.uLtX.value.set(lo, 1 / (hi - lo));
  const base = (meshes[0].material as MeshStandardMaterial).color;
  const mat = new ShaderMaterial({
    side: DoubleSide, depthTest: false, depthWrite: false, toneMapped: false,
    uniforms: { uLtX: skin.uLtX, uBase: { value: base }, uShell: { value: 1 } },
    vertexShader: `uniform vec2 uLtX; varying vec3 vP; varying vec3 vLkW;
      void main() { vec3 P = position; vP = P; vLkW = P; gl_Position = vec4((P.x - uLtX.x) * uLtX.y * 2.0 - 1.0, ${ANGLE} * 2.0 - 1.0, 0.0, 1.0); }`,
    fragmentShader: `${COMMON}
      uniform vec3 uBase;
      void main() {
        if (vP.z < 0.0) discard;
        vec3 P = vP, c = uBase; float R = max(length(P.yz), 1e-4), px = ${((hi - lo) / N).toFixed(5)}, ro = 0.3, me = 0.0; const bool lkFr = true;
        ${KINDS.cowl}
        gl_FragColor = vec4(sqrt(c), ro); }`,
  });
  const scene = new Scene(), cam = new OrthographicCamera(), was = renderer.getRenderTarget(), clear = renderer.getClearColor(new Color()), alpha = renderer.getClearAlpha(), tm = renderer.toneMapping;
  for (const m of meshes) { const k = new Mesh(m.geometry, mat); k.frustumCulled = false; scene.add(k); }
  const rt = new WebGLRenderTarget(N, N, { depthBuffer: false, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, anisotropy: 2 });
  renderer.toneMapping = NoToneMapping;
  renderer.setRenderTarget(rt);
  renderer.setClearColor(new Color(Math.sqrt(base.r), Math.sqrt(base.g), Math.sqrt(base.b)), 0.3);
  renderer.clear();
  renderer.render(scene, cam);
  renderer.setRenderTarget(was);
  renderer.setClearColor(clear, alpha);
  renderer.toneMapping = tm;
  mat.dispose();
  skin.uLtMap.value = rt.texture;
}

/** Materials in use, and the section's faces. */
const mats = new Set<Material>();
const faces: Mesh[] = [];
let cutOn = false;
const flip = (on: boolean) => { cutOn = on; for (const m of mats) m.needsUpdate = true; };

interface Item { material: Material; renderOrder: number; z: number; id: number; groupOrder: number }
/** Solid machine parts (outer first), then what hides others, nearest group first, then the flat backdrops in their own order. */
const rank = (m: Material) => (m.blending === NoBlending ? 0 : m.depthWrite && m.depthTest ? 1 : 2);
function order(a: Item, b: Item): number {
  const ra = rank(a.material), rb = rank(b.material);
  if (ra !== rb) return ra - rb;
  if (ra === 0) return Rig.solidFirst(a as never, b as never);
  return (ra === 1 ? b.renderOrder - a.renderOrder : a.renderOrder - b.renderOrder) || a.z - b.z || a.id - b.id;
}

/**
 * The machine's fadeable parts are `transparent` for life (src/rig.ts), and three.js draws those after everything opaque: the whole room would be
 * shaded behind them first. A part the rig marked solid counts as opaque while the lists are made, and is itself again when its turn comes, so its
 * program never changes.
 */
let hooked: Object3D | null = null, last: Mesh | null = null;
function drawFirst(from: Mesh) {
  let scene: Object3D = from;
  while (scene.parent) scene = scene.parent;
  if (scene === hooked || !(scene as Scene).isScene) return;
  hooked = scene;
  const solid: Material[] = [];
  (scene as Scene).onBeforeRender = () => { for (const m of mats) if (m.transparent && m.blending === NoBlending) { m.transparent = false; solid.push(m); } };
  (scene as Scene).onAfterRender = () => { for (const m of solid) m.transparent = true; solid.length = 0; };
}

type Shader = Parameters<Material['onBeforeCompile']>[0];
function patch(sh: Shader, kind: string, mesh: Mesh) {
  for (const m of [mesh.material].flat()) if (!mats.has(m)) { mats.add(m); m.addEventListener('dispose', () => { mats.delete(m); }); }
  const vs = (a: string, b: string) => { sh.vertexShader = sh.vertexShader.replace(a, b); }, fs = (a: string, b: string) => { sh.fragmentShader = sh.fragmentShader.replace(a, b); };
  last = mesh;
  mesh.onBeforeRender = (_r, _s, _c, _g, m) => { if (m.blending === NoBlending) m.transparent = true; };
  // the machine receives no shadow: neither the map nor its coordinates
  sh.vertexShader = `#undef USE_SHADOWMAP\n${sh.vertexShader}`; sh.fragmentShader = `#undef USE_SHADOWMAP\n#define LT_MACHINE\n${sh.fragmentShader}`;
  if (!cutOn) {
    vs('vCutPos = (modelMatrix * vec4(transformed, 1.0)).xyz;', '');
    fs('if (dot(vCutPos, uCut.xyz) > uCut.w) discard;', ''); fs('if (uCapOn > 0.5 && !gl_FrontFacing) discard;', '');
  } else if (mesh.geometry.attributes.ringAt) { // a blade is cut away as a whole (src/look/surface.ts)
    vs('void main() {', 'attribute vec2 ringAt;\nvoid main() {');
    vs('vCutPos = (modelMatrix * vec4(transformed, 1.0)).xyz;', 'vCutPos = (modelMatrix * vec4(transformed.x, ringAt, 1.0)).xyz;');
  }
  if (kind !== 'ltcowl') return;
  Object.assign(sh.uniforms, skin);
  vs('void main() {', 'uniform vec2 uLtX; varying vec2 vLt;\nvoid main() {');
  vs('#include <project_vertex>', `#include <project_vertex>\n{ vec3 P = transformed; vLt = vec2((P.x - uLtX.x) * uLtX.y, ${ANGLE}); }`);
  fs('void main() {', 'uniform sampler2D uLtMap; varying vec2 vLt;\nvoid main() {');
  fs('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
    { vec4 s = texture2D(uLtMap, vLt); diffuseColor.rgb = gl_FrontFacing ? s.rgb * s.rgb : vec3(0.115, 0.150, 0.125); roughnessFactor = gl_FrontFacing ? s.a : 0.65; }`);
}

/** Every frame: the right program for the cut, faces only while they are needed. */
function tick(_explode: number, section: number) {
  if ((section > 0) !== cutOn) flip(section > 0);
  if (last) { drawFirst(last); last = null; }
  for (const f of faces) f.layers.mask = section > 0 ? 1 : 0;
}

/** Numbers that differ from the light file: there it only bridges the first seconds, here it stays. Mirror-like faces go softer, they would show the dark side of the studio. */
const TUNE: Record<string, { c?: number; r?: number; me?: number }> = {
  fanEdge: { c: 0.42, r: 0.5, me: 0 }, spin: { r: 0.36 }, steel_machined: { r: 0.5 }, rotor_steel: { r: 0.5 }, bronze: { r: 0.48 },
};

/** The lining is one tone from the lip to the rub strip (the light file has it lighter at the ends, in steps as coarse as its rings). */
function evenLiner(m: Mesh) {
  const c = m.geometry.attributes.color;
  if (c) for (let i = 0; i < c.count; i++) if (c.getX(i) > 0.105) c.setXYZ(i, 0.125, 0.131, 0.139);
}

/** Bare metal inside the pump: the baked corner shade is that of the closed machine, half of it stays for X-ray and the opened state. */
function lessShade(m: Mesh) {
  const c = m.geometry.attributes.color;
  if (c && !m.geometry.userData.lit) for (let i = 0; i < c.count; i++) c.setXYZ(i, (1 + c.getX(i)) / 2, (1 + c.getY(i)) / 2, (1 + c.getZ(i)) / 2);
  m.geometry.userData.lit = true;
}

/** Applied to every model the light tier shows, before the rig sees it. */
export async function applyLight(root: Group, renderer: WebGLRenderer): Promise<boolean> {
  cheapen();
  renderer.setOpaqueSort(order as never);
  const engine = !!root.getObjectByName('nacelle_inlet');
  Object.assign(lookHook, { patch, tick, key: () => (cutOn ? 'lc' : 'l'), solid: true, oneSided: true, warm: (compile: () => void) => { const was = cutOn; flip(!was); compile(); flip(was); } });
  lookHook.cap = engine ? () => null : (m, part) => tone((m.material as Material).name, part)?.[1] ?? null;
  const cowl: Mesh[] = [], seams: Mesh[] = [];
  root.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh) return;
    const mat = m.material as MeshPhysicalMaterial;
    if (mat.name === 'seam') { seams.push(m); return; } // the cowl's picture has them, finer
    mat.userData = { ...mat.userData, look: engine && mat.name === 'cowl' ? 'ltcowl' : 'lt' };
    if (mat.clearcoat) mat.clearcoat = 0;
    const t = TUNE[mat.name];
    if (t) { mat.roughness = t.r ?? mat.roughness; mat.metalness = t.me ?? mat.metalness; if (t.c) mat.color.setScalar(t.c); }
    if (mat.name === 'liner') evenLiner(m);
    if (!engine && t) lessShade(m);
    if (engine && mat.name === 'cowl') { m.updateMatrix(); if (!m.matrix.equals(new Matrix4())) { m.geometry.applyMatrix4(m.matrix); m.position.set(0, 0, 0); m.quaternion.identity(); m.scale.set(1, 1, 1); } cowl.push(m); }
  });
  for (const m of seams) m.removeFromParent();
  if (cowl.length) drawSkin(cowl, renderer);
  if (engine) for (const [name, cuts] of Object.entries(CUTS as Record<string, { c: keyof typeof CUT; k: number; a: number[]; b: number[] }[]>)) {
    const node = root.getObjectByName(name);
    if (node) for (const c of new Set(cuts.map((x) => x.c))) { addCut(node, cuts.filter((x) => x.c === c), CUT[c]); faces.push(node.children[node.children.length - 1] as Mesh); }
  }
  return true;
}
