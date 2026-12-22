import { Box3, BufferAttribute, BufferGeometry, Color, DoubleSide, Mesh, ShaderMaterial, type Object3D } from 'three';

/** Colours of the cut faces: static shells in brick red, the shafts in three related tones (low pressure blue, intermediate teal, high pressure gold). */
export const CUT = { shell: '#8f3f36', core: '#a8604a', lp: '#3f73b3', ip: '#4f9c97', hp: '#d09a3c', fixed: '#6d7480' };

/** Tone a wall takes where the plane only grazes it (a thin red patch in the middle of a casing would look like a stray line): the skin's own. */
const SKIN: Record<string, string> = { [CUT.shell]: '#85878a', [CUT.core]: '#8f7d62' };

/** A section face: two lines of x, r pairs with the wall between them. `k` 1 = the wall leans with the inlet. */
interface Strip { k: number; a: number[]; b: number[] }

/**
 * Real cut faces for turned parts. The faces are flat strips (x, r) that the vertex shader lays into the slider's plane: at a distance w
 * from the axis a wall of radius r is met at y = sqrt(r² - w²). They ignore the part's spin, so a turning drum keeps a still section.
 * `position` stays all zero: shadows, bounds and picking never see these meshes.
 */
function cutMesh(strips: Strip[], color: string): Mesh {
  const P: number[] = [], I: number[] = [];
  for (const { a, b, k } of strips) for (const m of [1, -1]) {
    const at = P.length / 3, n = a.length / 2;
    for (let i = 0; i < n; i++) P.push(a[i * 2], a[i * 2 + 1] * m, k, b[i * 2], b[i * 2 + 1] * m, k);
    for (let i = 0; i < n - 1; i++) { const q = at + i * 2; I.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); }
  }
  const g = new BufferGeometry();
  g.setAttribute('aCut', new BufferAttribute(new Float32Array(P), 3));
  g.setAttribute('position', new BufferAttribute(new Float32Array(P.length), 3));
  g.setIndex(I);
  g.boundingBox = new Box3(); // empty: a box round the zeros would stretch every part to the origin
  const mat = new ShaderMaterial({
    side: DoubleSide, toneMapped: false,
    uniforms: { uCol: { value: new Color(color) }, uSkin: { value: new Color(SKIN[color] ?? color) } },
    vertexShader: `attribute vec3 aCut; uniform vec4 uCut; varying vec2 vS; varying float vG;
      void main() {
        float w = min(uCut.w, 50.0), y2 = aCut.y * aCut.y - w * w, y = sign(aCut.y) * sqrt(max(y2, 0.0));
        vec4 o = modelMatrix * vec4(aCut.x - aCut.z * 0.045 * y * (1.0 - smoothstep(-4.8, -3.7, aCut.x)), 0.0, 0.0, 1.0); vec3 transformed = vec3(0.0); vS = aCut.xy; vG = w / max(abs(aCut.y), 1e-3);
        vec4 p = vec4(o.x, o.y + y, w - 0.0015, 1.0);
        #include <project_vertex>
        vCutPos = p.xyz;
        gl_Position = uCut.w > 50.0 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * p;
      }`,
    fragmentShader: `uniform vec3 uCol, uSkin; varying vec2 vS; varying float vG;
      void main() {
        gl_FragColor = vec4(mix(uCol, uSkin, smoothstep(0.9, 0.975, vG)) * uDim, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const m = new Mesh(g, mat);
  m.name = 'cut_face'; m.frustumCulled = false; m.raycast = () => {};
  return m;
}

export const addCut = (node: Object3D, strips: Strip[], color: string) => { node.add(cutMesh(strips, color)); };

/** Cut faces of the pump: castings and frames brick red, the turning group blue, bronze stays bronze, bolts and bearings grey (the engine's colours). */
const TURNS = /^(shaft|impeller|coupling|coupling_hub_pump)$/;
export function tone(mat: string, part: string): [string, string, number] | null {
  if (mat === 'plastic_black' && /^(shaft|casing_cover)$/.test(part)) return ['seal', CUT.ip, 6]; // the two rings of the shaft seal
  if (/^(guard_|nameplate|mark)/.test(mat)) return null;
  if (mat === 'bronze') return ['bronze', CUT.hp, 2];
  if (mat === 'rubber' || mat === 'plastic_black') return ['soft', '#2f3238', 4];
  if (mat === 'fastener') return ['bolt', CUT.fixed, 5];
  if (mat === 'rotor_steel' || TURNS.test(part)) return ['turn', CUT.lp, 3];
  if (mat === 'cast_iron' && part === 'motor') return ['core', CUT.core, 1];
  return ['cast', CUT.shell, 0];
}
