// The turbofan for AR: generated from the same definition as the page's models, in plain materials, because neither the page's shader surfaces
// nor vertex colours reach AR Quick Look and Scene Viewer. The heat colours of the rear become three bands. At most 9 materials + the stand.
import { expandRings } from './rings.mjs';
import { engineDocument } from './turbofan/document.mjs';

const LOOK = {
  core: { c: [0.30, 0.298, 0.29], r: 0.42, me: 0.25 },
  cowl: { c: [0.52, 0.512, 0.492], r: 0.3, me: 0 }, lip: { c: [0.80, 0.795, 0.78], r: 0.3, me: 1 }, liner: { c: [0.17, 0.178, 0.19], r: 0.6, me: 0.15 },
  dark: { c: [0.022, 0.023, 0.026], r: 0.32, me: 0 }, fan: { c: [0.33, 0.33, 0.335], r: 0.38, me: 1 }, steel: { c: [0.55, 0.55, 0.56], r: 0.32, me: 1 },
  warm: { c: [0.54, 0.47, 0.37], r: 0.34, me: 1 }, violet: { c: [0.35, 0.29, 0.27], r: 0.34, me: 1 }, blue: { c: [0.23, 0.226, 0.236], r: 0.34, me: 1 },
};
const TO = {
  coreCowl: 'core', cowl: 'cowl', white: 'cowl', lip: 'lip', liner: 'liner', bulk: 'liner', doorEdge: 'liner', gearbox: 'steel', spin: 'dark', seam: 'dark', clip: 'dark', drumDark: 'dark',
  fan: 'fan', ogv: 'fan', frame: 'fan', caseRing: 'fan', steelDark: 'fan', bladesHp: 'warm', drumHp: 'warm', shaftHp: 'warm', turbine: 'warm', turbineLp: 'warm',
  turbineDrum: 'warm', liner2: 'warm', shellCase: 'warm', brass: 'warm', copper: 'warm', nozzle: 'warm', plug: 'blue',
}; // everything else is steel

export function source() {
  const doc = expandRings(engineDocument('lite')), made = {}, buffer = doc.getRoot().listBuffers()[0];
  for (const [k, d] of Object.entries(LOOK)) made[k] = doc.createMaterial(k).setBaseColorFactor([...d.c, 1]).setRoughnessFactor(d.r).setMetallicFactor(d.me).setDoubleSided(true);
  for (const mesh of doc.getRoot().listMeshes()) for (const p of mesh.listPrimitives()) {
    const from = p.getMaterial().getName();
    p.setAttribute('COLOR_0', null).setMaterial(made[TO[from] ?? 'steel']);
    if (from !== 'nozzle' && from !== 'plug') continue;
    // the last part of the nozzle and the front of the plug are violet
    const at = p.getAttribute('POSITION'), ix = p.getIndices().getArray(), keep = [], violet = [], v = [0, 0, 0];
    for (let i = 0; i < ix.length; i += 3) {
      const x = [0, 1, 2].reduce((s, q) => s + at.getElement(ix[i + q], v)[0] / 3, 0);
      (from === 'nozzle' ? x > 3.62 : x < 3.35) ? violet.push(ix[i], ix[i + 1], ix[i + 2]) : keep.push(ix[i], ix[i + 1], ix[i + 2]);
    }
    const index = (a) => doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(a)).setBuffer(buffer);
    mesh.addPrimitive(p.clone().setMaterial(made.violet).setIndices(index(violet)));
    p.setIndices(index(keep));
  }
  return doc;
}
