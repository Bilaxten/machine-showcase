import { Color, type Material, type Mesh, type MeshStandardMaterial, type Object3D } from 'three';
import type { ConfigChoiceDef, ConfigOptionDef, ConfiguratorDef, Product } from '../types';

/**
 * Product configurator, data layer (product.json `configurator`, README "Configurator data"). A configuration is one choice per
 * option; it is written as a short code (`m2b1f1`: option code + choice code, in option order) that lives in the URL hash (`#cfg=`).
 * Options that equal the default are left out of the code, so the default configuration has no `cfg` at all.
 *
 * Applying happens once, before the rig is built: nodes of the choices that were not picked are removed from the scene and the
 * part definitions are pointed at the picked variant node, so explode, cards, hotspots, bounds and the camera only ever see the
 * chosen configuration. A UI that changes a choice later sets `#cfg=...` and reloads the page (phase 2 may do it live).
 */
export interface ConfigState {
  /** Picked choice id per option id (defaults filled in). */
  choices: Record<string, string>;
  /** Canonical code of the picked configuration; '' for the default configuration. */
  code: string;
}

const choiceOf = (opt: ConfigOptionDef, id: string | undefined): ConfigChoiceDef =>
  opt.choices.find((c) => c.id === id) ?? opt.choices.find((c) => c.id === opt.default) ?? opt.choices[0];

/** Picked choices from a code string (unknown or malformed pairs are ignored, so a stale link still opens the default). */
export function parseConfig(def: ConfiguratorDef, code: string | null | undefined): Record<string, string> {
  const picked: Record<string, string> = {};
  const raw = (code ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
  for (let i = 0; i + 1 < raw.length; i += 2) {
    const opt = def.options.find((o) => o.code === raw[i]);
    const choice = opt?.choices.find((c) => c.code === raw[i + 1]);
    if (opt && choice) picked[opt.id] = choice.id;
  }
  return Object.fromEntries(def.options.map((o) => [o.id, choiceOf(o, picked[o.id]).id]));
}

/** Code of a set of choices: only the options that differ from the default (all of them with `full`). */
export function configCode(def: ConfiguratorDef, choices: Record<string, string>, full = false): string {
  return def.options
    .filter((o) => full || choices[o.id] !== o.default)
    .map((o) => o.code + choiceOf(o, choices[o.id]).code)
    .join('');
}

/** Picks the configuration from `#cfg=` and applies it to the freshly loaded model and product. No `configurator`: nothing changes. */
export function applyConfiguration(root: Object3D, product: Product, code: string | null | undefined): ConfigState | undefined {
  const def = product.configurator;
  if (!def) return undefined;
  const choices = parseConfig(def, code);
  for (const opt of def.options) {
    const pick = choiceOf(opt, choices[opt.id]);
    const keep = new Set(Object.values(pick.nodes ?? {}));
    // parts follow the picked node; the nodes of the other choices leave the scene
    for (const [partId, node] of Object.entries(pick.nodes ?? {})) {
      const part = product.parts.find((p) => p.id === partId);
      if (part) part.node = node;
    }
    for (const c of opt.choices) for (const node of Object.values(c.nodes ?? {})) if (!keep.has(node)) root.getObjectByName(node)?.removeFromParent();
    // a paint choice re-colours the glTF material the option targets and the ones named `<target>_...` (the material every KHR_materials_variants mapping starts from)
    if (opt.target && pick.color) {
      const seen = new Set<Material>();
      root.traverse((o) => {
        for (const m of [(o as Mesh).material].flat() as (Material | undefined)[]) {
          if (m && (m.name === opt.target || m.name.startsWith(`${opt.target}_`)) && !seen.has(m)) { seen.add(m); (m as MeshStandardMaterial).color.set(new Color(pick.color)); }
        }
      });
    }
  }
  return { choices, code: configCode(def, choices) };
}
