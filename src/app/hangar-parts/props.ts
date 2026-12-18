import {
  AdditiveBlending, BoxGeometry, BufferGeometry, CanvasTexture, CylinderGeometry, DoubleSide, Float32BufferAttribute, LatheGeometry, Material, Matrix4, Mesh,
  MeshBasicMaterial, MeshStandardMaterial, Object3D, Points, PointsMaterial, Quaternion, SRGBColorSpace, TorusGeometry, Vector2, Vector3,
} from 'three';
import { fogify } from './fog';
import { beam, canvas, merge, rng, shade, strip } from './shared';

/**
 * The hangar's furniture: Poly Haven CC0 props (hangar-props.glb, ~170 kB, vertex-coloured, one material), a tarp-covered second engine on
 * a stand, the gantry crane with its hook, and additive light cones under the high-bay lamps. All the solid pieces merge into ONE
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

/** The tarp-covered second engine on its stand, axis along X. */
function coveredEngine(yc: number, at: Matrix4): BufferGeometry {
  const prof = [[0, -4.6], [1.5, -4.5], [2.35, -3.9], [2.7, -2.2], [2.72, 0.8], [2.35, 2.9], [1.7, 4.1], [1.0, 4.6], [0, 4.75]];
  const lat = new LatheGeometry(prof.map(([r, y]) => new Vector2(r, y)), 13);
  lat.rotateZ(-Math.PI / 2); lat.translate(0, yc, 0);
  const r = rng(41), pos = lat.getAttribute('position');
  for (let i = 0; i < pos.count; i++) { const j = 1 + (r() - 0.5) * 0.07; pos.setY(i, yc + (pos.getY(i) - yc) * j); pos.setZ(i, pos.getZ(i) * j); }
  const tarp = strip(lat); tarp.computeVertexNormals();
  const parts: BufferGeometry[] = [shade(tarp, [0.05, 0.062, 0.058], 0.45, 1.1)];
  const stand: BufferGeometry[] = [];
  for (const sz of [-1, 1]) stand.push(beam(new Vector3(-3.6, 0.55, sz * 1.3), new Vector3(3.6, 0.55, sz * 1.3), 0.4, 0.36));
  for (const x of [-2.2, 2.4]) { stand.push(beam(new Vector3(x, 0.55, -1.4), new Vector3(x, 0.55, 1.4), 0.5, 0.3)); stand.push(new BoxGeometry(0.6, yc - 1.8, 0.7).translate(x, (yc - 1.8) / 2 + 0.7, 0)); }
  parts.push(shade(strip(merge(stand.map((s) => strip(s)))), [0.2, 0.15, 0.04], 0.5, 1));
  return merge(parts).applyMatrix4(at);
}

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
  return shade(merge(P.map((g) => strip(g))), [0.2, 0.15, 0.05], 0.45, 1);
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
  const L = hall.x0 + 1.3;
  // right of the door (the side the default camera sees behind the engine): carts, a leaning ladder, barrels, an extinguisher on a pilaster
  put('toolcart', 30.5, 0, zw + 0.6, 0.12);
  put('storagecart', 37.5, 0, zw + 0.9, -0.08);
  put('ladder', 43.5, 0, zw + 0.8, 0, 1, -0.2);
  put('extinguisher', 24.7, 0.4 * S, hall.z0 + 0.5, 0);
  for (const [n, x, z, yw] of [['barrel1', 55.5, zw + 0.3, 0.3], ['barrel2', 57.9, zw + 0.2, 1.1], ['barrel3', 56.6, zw + 2.0, 2.0], ['barrel1', 59.8, zw + 0.6, 0.6]] as const) put(n, x, 0, z, yw);
  // wall-mounted caged lamps (the back wall)
  const lampY = 17;
  const lamps: [number, number, number][] = [[31, lampY, hall.z0 + 2.6], [50.5, lampY, hall.z0 + 2.6], [-40, lampY, hall.z0 + 2.6]];
  const brackets: BufferGeometry[] = [];
  for (const [x, y, z] of lamps) {
    put('lamp', x, y, z, 0, 1.5);
    brackets.push(beam(new Vector3(x, y + 1.3, hall.z0 + 0.1), new Vector3(x, y + 1.3, z), 0.22, 0.22), beam(new Vector3(x, y, z), new Vector3(x, y + 1.3, z), 0.12), beam(new Vector3(x, y + 0.2, hall.z0 + 0.1), new Vector3(x, y + 1.3, z - 0.8), 0.1));
  }
  solid.push(shade(merge(brackets.map((b) => strip(b))), [0.07, 0.075, 0.085], 0.5, 1));
  // the high-bay fixtures over the cones
  for (const [x, z] of o.cones) put('tube', x, hall.ceil - 3.4, z, 0, 3.2);
  // the covered second engine, beside the back wall on the right
  solid.push(coveredEngine(o.yc, tf(47, 0, -13.5, 0.12, 1)));
  if (!coarse) {
    // left side (seen when orbiting): carts, barrels, a ladder and an extinguisher on the side wall
    put('storagecart', -42, 0, zw + 0.8, 0.1);
    put('toolcart', -48.5, 0, zw + 0.7, -0.2);
    for (const [n, x, z, yw] of [['barrel2', -58, zw + 0.4, 0.2], ['barrel3', -60.4, zw + 0.5, 1.3], ['barrel1', -59.2, zw + 2.2, 2.2]] as const) put(n, x, 0, z, yw);
    put('ladder', L + 0.7, 0, 16, Math.PI / 2, 1, 0, 0.2);
    put('extinguisher', L + 0.4, 0.4 * S, 4, Math.PI / 2);
  }
  solid.push(crane(hall, -6, 24.5, hall.ceil - 18));
  const objects: Object3D[] = [], materials: Material[] = [], lights: Material[] = [];
  if (solid.length) {
    const g = merge(solid.map((s) => strip(s.getAttribute('color') ? s : shade(s, [0.4, 0.4, 0.4]))));
    tris = g.index ? g.index.count / 3 : g.getAttribute('position').count / 3;
    const m = fogify(new MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0.12, color: 0x8a919c, envMapIntensity: 0.35, transparent: true }));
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
    for (let i = 0; i < n; i++) { const t = (g.getAttribute('position').getY(i) - bot) / h; const k = 0.015 + 0.06 * t * t; c[i * 3] = 0.62 * k; c[i * 3 + 1] = 0.74 * k; c[i * 3 + 2] = 1.0 * k; }
    g.setAttribute('color', new Float32BufferAttribute(c, 3));
    cg.push(g);
  }
  if (cg.length) { const cone = new Mesh(merge(cg.map((g) => strip(g))), cm); cone.renderOrder = -4; cone.frustumCulled = false; objects.push(cone); }
  // soft glows at the wall lamps and the high-bay fixtures
  const gp: number[] = [];
  for (const [x, y, z] of lamps) gp.push(x, y - 0.5, z + 1.6);
  for (const [x, z] of cones) gp.push(x, hall.ceil - 4.7, z);
  const gg = new BufferGeometry(); gg.setAttribute('position', new Float32BufferAttribute(gp, 3));
  const dc = canvas(64, 64), dg = dc.getContext('2d')!; const gr = dg.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,240,215,1)'); gr.addColorStop(0.3, 'rgba(255,225,190,0.4)'); gr.addColorStop(1, 'rgba(255,220,180,0)'); dg.fillStyle = gr; dg.fillRect(0, 0, 64, 64);
  const dt = new CanvasTexture(dc); dt.colorSpace = SRGBColorSpace;
  const pm = new PointsMaterial({ size: coarse ? 26 : 36, sizeAttenuation: false, map: dt, color: 0xffe4c0, transparent: true, blending: AdditiveBlending, depthWrite: false, fog: false });
  lights.push(pm);
  const glow = new Points(gg, pm); glow.renderOrder = -3; glow.frustumCulled = false; objects.push(glow);
  return {
    objects, materials, lights, triangles: tris,
    apply(room) { cm.opacity = room; pm.opacity = 0.4 * room; },
  };
}
