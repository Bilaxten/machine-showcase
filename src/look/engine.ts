import { Mesh, type Material, type Object3D } from 'three';
import { addCut, CUT } from './cut';

/**
 * The turbofan's file already holds its shapes, colours and the names of its surfaces (scripts/model/turbofan). What is added here needs
 * code: the coloured faces of the cutaway, whose outlines travel as `extras.cuts` on the part nodes.
 */
interface CutDef { c: keyof typeof CUT; k: number; a: number[]; b: number[] }

export function engineLook(root: Object3D): void {
  root.traverse((o) => {
    const m = o as Mesh;
    if (m.isMesh) (m.material as Material).forceSinglePass = true; // the shells fade as one layer: no second pass for their back faces
  });
  for (const node of root.children.flatMap((c) => [c, ...c.children])) {
    const cuts = node.userData.cuts as CutDef[] | undefined;
    if (cuts) for (const color of new Set(cuts.map((c) => c.c))) addCut(node, cuts.filter((c) => c.c === color), CUT[color]);
  }
}
