#!/usr/bin/env node
// Writes engine-geometry.json (axis, per-group x range, radii and triangle count, flow-path summary) from the FINAL model.glb,
// so the numbers describe what the viewer really shows (after weld, simplify and the part splits).
//
//   node scripts/model/geometry-facts.mjs <model.glb> <engine-geometry.json>
//
// Only vertices that a triangle uses are counted (split meshes keep unused vertices until they are pruned).
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expandRings } from './rings.mjs';

const [glb, outFile] = process.argv.slice(2);
if (!glb || !outFile) { console.error('usage: node scripts/model/geometry-facts.mjs <model.glb> <engine-geometry.json>'); process.exit(2); }
await MeshoptDecoder.ready;
const doc = await new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder }).read(resolve(glb));

expandRings(doc);
const facts = {};
for (const top of (doc.getRoot().getDefaultScene() ?? doc.getRoot().listScenes()[0]).listChildren()) {
  let xmin = 1e9, xmax = -1e9, rmin = 1e9, rmax = 0, tris = 0;
  const stack = [top], a = [0, 0, 0];
  while (stack.length) {
    const n = stack.pop(); stack.push(...n.listChildren());
    const mesh = n.getMesh(); if (!mesh) continue;
    for (const p of mesh.listPrimitives()) {
      const pos = p.getAttribute('POSITION'), idx = p.getIndices().getArray();
      for (const i of new Set(idx)) {
        pos.getElement(i, a);
        xmin = Math.min(xmin, a[0]); xmax = Math.max(xmax, a[0]);
        const r = Math.hypot(a[1], a[2]); rmin = Math.min(rmin, r); rmax = Math.max(rmax, r);
      }
      tris += idx.length / 3;
    }
  }
  facts[top.getName()] = { x: [+xmin.toFixed(3), +xmax.toFixed(3)], radius: [+rmin.toFixed(3), +rmax.toFixed(3)], triangles: tris };
}
const g = facts;
const result = {
  note: 'Assembled model space, metres of the source scene. Written by scripts/model/geometry-facts.mjs from the final model.glb; for the airflow animation.',
  axis: { origin: [0, 0, 0], direction: [1, 0, 0], inletAt: 'min x', exhaustAt: 'max x', radiusOf: 'sqrt(y^2 + z^2)' },
  flowPath: {
    inletRadius: g.nacelle_inlet.radius[0],
    fanTipRadius: g.fan.radius[1],
    fanHubRadius: g.fan.radius[0],
    fanX: g.fan.x,
    bypassInnerWallRadius: g.turbine_case.radius[1],
    bypassOuterWallRadius: g.nacelle_aft.radius[0],
    bypassX: [-2.716, g.nacelle_aft.x[1]], // from the splitter's lip
    coreIntakeRadius: g.core_case_front.radius[1],
    coreCasingRadius: g.turbine_case.radius[1],
    compressorX: [g.compressor_ip.x[0], g.compressor_hp.x[1]],
    combustorX: g.combustor_case.x,
    turbineX: [g.turbine_hp.x[0], g.turbine_lp.x[1]],
    exhaustConeX: g.exhaust_cone.x,
    exhaustConeBaseRadius: g.exhaust_cone.radius[1],
    nacelleExitX: g.nacelle_aft.x[1],
    coreCasingExitX: g.turbine_case.x[1],
  },
  groups: facts,
};
writeFileSync(resolve(outFile), JSON.stringify(result, null, 2) + '\n');
console.log(`geometry facts ${resolve(outFile)}`);
