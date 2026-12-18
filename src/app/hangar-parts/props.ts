import {
  AdditiveBlending, BoxGeometry, BufferGeometry, CylinderGeometry, DoubleSide, Float32BufferAttribute, Material, Matrix4, Mesh,
  MeshBasicMaterial, MeshStandardMaterial, Object3D, Quaternion, TorusGeometry, Vector3,
} from 'three';
import { fogify } from './fog';
import { beam, merge, shade, strip } from './shared';

/**
 * The hangar's furniture, kept to a minimum: one Poly Haven CC0 tool cart (hangar-props.glb, ~170 kB, vertex-coloured), the high-bay
 * fixtures and a dark gantry crane in the roof, and faint additive light cones under the roof lamps. All the solid pieces merge into ONE
 * draw call; the cones are one more; the lamp glows one more. No realtime shadows, no extra lights.
 */
export type PropGeos = Record<string, BufferGeometry>;

/** Fetches the props GLB (lazy: only when the hangar is picked) and returns one world-space-baked, float, y-up geometry per node, in metres. */
export async function loadProps(url: string): Promise<PropGeos | null> {
  try {
    const [{ GLTFLoader }, { MeshoptDecoder }] = await Promise.all([import('three/examples/jsm/loaders/GLTFLoader.js'), import('three/examples/jsm/libs/meshopt_decoder.module.js')]);
    const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(url);
    gltf.scene.updateMatrixWorld(true);
    const out: PropGeos = {};
    gltf.scene.traverse((ob) => {
      const m = ob as Mesh;
      if (!m.isMesh) return;
      const src = m.geometry, n = src.getAttribute('position').count;
      const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3);
      const p = src.getAttribute('position'), nn = src.getAttribute('normal'), c = src.getAttribute('color');
      for (let i = 0; i < n; i++) {
        pos[i * 3] = p.getX(i); pos[i * 3 + 1] = p.getY(i); pos[i * 3 + 2] = p.getZ(i);
        if (nn) { nor[i * 3] = nn.getX(i); nor[i * 3 + 1] = nn.getY(i); nor[i * 3 + 2] = nn.getZ(i); }
        col[i * 3] = c ? c.getX(i) : 0.4; col[i * 3 + 1] = c ? c.getY(i) : 0.4; col[i * 3 + 2] = c ? c.getZ(i) : 0.4;
      }
      const g = new BufferGeometry();
      g.setAttribute('position', new Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new Float32BufferAttribute(nor, 3)); g.setAttribute('color', new Float32BufferAttribute(col, 3));
      if (src.index) g.setIndex(src.index.clone());
      g.applyMatrix4(m.matrixWorld);
      out[m.name || m.parent?.name || String(Object.keys(out).length)] = g;
    });
    return Object.keys(out).length ? out : null;
  } catch (err) {
    console.warn('hangar props not available, the room stays bare', err);
    return null;
  }
}

export interface PropsOptions {
  geos: PropGeos | null;
  /** Real metres per model unit. */
  mpu: number;
  coarse: boolean;
  /** Hall extents and heights (model units). */
  hall: { x0: number; x1: number; z0: number; z1: number; ceil: number };
  /** Height of the engine axis above the floor. */
  yc: number;
  /** High-bay lamp positions that throw a cone: [x, z]. */
  cones: [number, number][];
}
export interface Props {
  objects: Object3D[];
  /** Opaque lit materials (fade with the room, solid once fully in). */
  materials: Material[];
  /** Additive materials (cones, glows). */
  lights: Material[];
  /** Cone brightness 0-1 times the room fade. */
  apply(room: number): void;
  triangles: number;
}

const tf = (x: number, y: number, z: number, yaw = 0, sx = 1, tiltX = 0, tiltZ = 0) => {
  const q = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), yaw).multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), tiltX)).multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), tiltZ));
  return new Matrix4().compose(new Vector3(x, y, z), q, new Vector3(sx, sx, sx));
};

/** Gantry crane: two bridge girders across the hall, end trucks on runway beams, a trolley and a hook hanging into the upper part of the frame. */
function crane(h: PropsOptions['hall'], bridgeZ: number, hookX: number, hookY: number): BufferGeometry {
  const y = h.ceil - 9.5, P: BufferGeometry[] = [];
  const xa = h.x0 + 1, xb = h.x1 - 1;
  for (const dz of [-1.3, 1.3]) {
    P.push(beam(new Vector3(xa, y, bridgeZ + dz), new Vector3(xb, y, bridgeZ + dz), 0.9, 1.9));
    P.push(beam(new Vector3(xa, y + 1.05, bridgeZ + dz), new Vector3(xb, y + 1.05, bridgeZ + dz), 1.1, 0.12)); // top flange
  }
  for (let x = xa + 4; x < xb; x += 6) P.push(beam(new Vector3(x, y, bridgeZ - 1.3), new Vector3(x + 3, y + 0.9, bridgeZ + 1.3), 0.16)); // bracing
  for (const x of [xa, xb]) {
    P.push(beam(new Vector3(x, y, bridgeZ - 2.6), new Vector3(x, y, bridgeZ + 2.6), 1.6, 1.6)); // end truck
    P.push(beam(new Vector3(x, y + 1.4, h.z0 + 1), new Vector3(x, y + 1.4, h.z1 - 1), 1.1, 1.4)); // runway beam on the wall
  }
  P.push(new BoxGeometry(3.4, 2.1, 2.2).translate(hookX, y - 1.9, bridgeZ)); // trolley
  P.push(beam(new Vector3(hookX, y - 3, bridgeZ), new Vector3(hookX, hookY + 1.4, bridgeZ), 0.1)); // wire rope
  P.push(new BoxGeometry(0.9, 1.1, 0.9).translate(hookX, hookY + 1.0, bridgeZ)); // hook block
  const hook = new TorusGeometry(0.62, 0.15, 6, 12, Math.PI * 1.45); hook.rotateZ(Math.PI * 0.78); hook.translate(hookX, hookY - 0.2, bridgeZ);
  P.push(hook);
  return shade(merge(P.map((g) => strip(g))), [0.045, 0.04, 0.03], 0.45, 1);
}

/** A soft cone of light: additive, black fades to nothing, edges fade with the view angle so it reads as haze rather than a solid. */
function coneMaterial(): MeshBasicMaterial {
  const m = new MeshBasicMaterial({ vertexColors: true, transparent: true, blending: AdditiveBlending, depthWrite: false, side: DoubleSide, fog: false });
  m.onBeforeCompile = (s) => {
    s.vertexShader = 'varying vec3 vCN; varying vec3 vCV;\n' + s.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n vCN = normalize(normalMatrix * normal); vCV = -mvPosition.xyz;');
    s.fragmentShader = 'varying vec3 vCN; varying vec3 vCV;\n' + s.fragmentShader.replace('#include <dithering_fragment>', 'gl_FragColor.rgb *= pow(abs(dot(normalize(vCN), normalize(vCV))), 1.6);\n#include <dithering_fragment>');
  };
  m.customProgramCacheKey = () => 'hangar-cone';
  return m;
}

export function buildProps(o: PropsOptions): Props {
  const { geos, mpu, hall, coarse } = o;
  const S = 1 / mpu; // metres -> units
  const solid: BufferGeometry[] = [];
  let tris = 0;
  const put = (name: string, x: number, y: number, z: number, yaw = 0, k = 1, tiltX = 0, tiltZ = 0) => {
    const g = geos?.[name]; if (!g) return;
    const c = g.clone().applyMatrix4(tf(x, y, z, yaw, S * k, tiltX, tiltZ));
    if (!c.getAttribute('normal')) c.computeVertexNormals();
    solid.push(c);
  };
  const zw = hall.z0 + 1.3; // just off the back wall
  // one dark tool cart left of the door, well off the engine's sightlines in every preset
  put('toolcart', -38, 0, zw + 0.7, 0.12);
  // the high-bay fixtures in the roof, over the cones
  for (const [x, z] of o.cones) put('tube', x, hall.ceil - 3.4, z, 0, 3.2);
  solid.push(crane(hall, -6, 24.5, hall.ceil - 18));
  const objects: Object3D[] = [], materials: Material[] = [], lights: Material[] = [];
  if (solid.length) {
    const g = merge(solid.map((s) => strip(s.getAttribute('color') ? s : shade(s, [0.4, 0.4, 0.4]))));
    tris = g.index ? g.index.count / 3 : g.getAttribute('position').count / 3;
    const m = fogify(new MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0.05, color: 0x5a6068, envMapIntensity: 0.2, transparent: true }));
    materials.push(m);
    const mesh = new Mesh(g, m); mesh.renderOrder = -5; mesh.frustumCulled = false; objects.push(mesh);
  }
  // light cones under the high-bay lamps (two or none on phones)
  const cones = coarse ? o.cones.slice(0, 2) : o.cones;
  const cm = coneMaterial(); lights.push(cm);
  const cg: BufferGeometry[] = [];
  for (const [x, z] of cones) {
    const top = hall.ceil - 4.4, bot = 0.6, h = top - bot;
    const g = new CylinderGeometry(0.9, 13, h, coarse ? 14 : 20, 1, true); g.translate(x, bot + h / 2, z);
    const n = g.getAttribute('position').count, c = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { const t = (g.getAttribute('position').getY(i) - bot) / h; const k = 0.008 + 0.034 * t * t; c[i * 3] = 0.62 * k; c[i * 3 + 1] = 0.74 * k; c[i * 3 + 2] = 1.0 * k; }
    g.setAttribute('color', new Float32BufferAttribute(c, 3));
    cg.push(g);
  }
  if (cg.length) { const cone = new Mesh(merge(cg.map((g) => strip(g))), cm); cone.renderOrder = -4; cone.frustumCulled = false; objects.push(cone); }
  return {
    objects, materials, lights, triangles: tris,
    apply(room) { cm.opacity = room; },
  };
}
