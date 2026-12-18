// Lists the node tree of a GLB: name, mesh triangles, material, world bounds. Usage: node scripts/model/inspect-glb.mjs file.glb
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { getBounds } from '@gltf-transform/functions';
import draco3d from 'draco3dgltf';
import { MeshoptDecoder } from 'meshoptimizer';
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'draco3d.decoder': await draco3d.createDecoderModule(), 'meshopt.decoder': MeshoptDecoder });
const doc = await io.read(process.argv[2]);
const root = doc.getRoot();
const tris = (m) => m.listPrimitives().reduce((n, p) => n + (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3, 0);
const f = (v) => v.map((x) => x.toFixed(3)).join(',');
let total = 0;
const walk = (n, d) => {
  const m = n.getMesh();
  const b = getBounds(n);
  if (m) total += tris(m);
  console.log(`${'  '.repeat(d)}${n.getName()}${m ? ` [mesh ${m.getName()} tris ${tris(m)} mats ${m.listPrimitives().map((p) => p.getMaterial()?.getName()).join('/')}]` : ''} bb[${f(b.min)}]..[${f(b.max)}]`);
  n.listChildren().forEach((c) => walk(c, d + 1));
};
const scene = root.getDefaultScene() ?? root.listScenes()[0];
scene.listChildren().forEach((n) => walk(n, 0));
const sb = getBounds(scene);
console.log('TOTAL tris', total, 'nodes', root.listNodes().length, 'meshes', root.listMeshes().length, 'materials', root.listMaterials().map((m) => m.getName()).join(', '), 'textures', root.listTextures().length, 'ext', root.listExtensionsUsed().map((e) => e.extensionName).join(','));
console.log('bbox', f(sb.min), f(sb.max), 'size', f([0, 1, 2].map((i) => sb.max[i] - sb.min[i])));
