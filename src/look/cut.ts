import { BufferAttribute, Color, DoubleSide, Mesh, ShaderMaterial, type BufferGeometry, type Object3D } from 'three';
import { faceOf, type P2 } from './lathe';

/** Colours of the cut faces: castings and shells in a muted brick red, the two shafts in the interface's own spool colours, calmed down. */
export const CUT = { shell: '#8f3f36', core: '#a8604a', lp: '#3d6596', ip: '#6089ab', hp: '#c18f3f', fixed: '#6d7480' };

/**
 * Real cut faces for turned parts. The faces are flat strips (x, r) that the vertex shader lays into the slider's plane: at a distance w
 * from the axis a wall of radius r is met at y = sqrt(r² - w²). They ignore the part's spin, so a turning drum keeps a still section.
 * `position` stays all zero: shadows, bounds and picking never see these meshes.
 */
export function cutMesh(strips: [P2[], P2[]][], color: string): Mesh {
  const g: BufferGeometry = faceOf(strips), at = g.attributes.position;
  g.setAttribute('aCut', at);
  g.setAttribute('position', new BufferAttribute(new Float32Array(at.count * 3), 3));
  const mat = new ShaderMaterial({
    side: DoubleSide, toneMapped: false,
    uniforms: { uCol: { value: new Color(color) } },
    vertexShader: `attribute vec3 aCut; uniform vec4 uCut; varying vec2 vS;
      void main() {
        float w = min(uCut.w, 50.0), y2 = aCut.y * aCut.y - w * w;
        vec4 o = modelMatrix * vec4(aCut.x, 0.0, 0.0, 1.0); vec3 transformed = vec3(0.0); vS = aCut.xy;
        vec4 p = vec4(o.x, o.y + sign(aCut.y) * sqrt(max(y2, 0.0)), w - 0.0015, 1.0);
        #include <project_vertex>
        vCutPos = p.xyz;
        gl_Position = uCut.w > 50.0 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * p;
      }`,
    fragmentShader: `uniform vec3 uCol; varying vec2 vS;
      void main() {
        float h = smoothstep(0.40, 0.5, abs(fract((gl_FragCoord.x + gl_FragCoord.y) / 8.0) - 0.5));
        gl_FragColor = vec4(uCol * (0.92 + 0.22 * h) * uDim, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const m = new Mesh(g, mat);
  m.name = 'cut_face'; m.frustumCulled = false; m.raycast = () => {};
  return m;
}

/** A wall of thickness `t` under a profile, as a strip. */
export const wall = (pts: P2[], t: number): [P2[], P2[]] => [pts, pts.map(([x, r], i): P2 => {
  const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return [x + ((b[1] - a[1]) / l) * t, Math.max(0, r - ((b[0] - a[0]) / l) * t)];
})];
export const addCut = (node: Object3D | undefined, strips: [P2[], P2[]][], color: string) => { node?.add(cutMesh(strips, color)); };
