import { Color, type Material, type Mesh, type MeshStandardMaterial, type Object3D } from 'three';
import type { Rig } from '../rig';
import { t, type ConfigChoiceDef, type ConfigOptionDef, type ConfiguratorDef, type Lang, type Product } from '../types';

/**
 * Product configurator, data layer (product.json `configurator`, README "Configurator data"). A configuration is one choice per
 * option; it is written as a short code (`m2b1f1`: option code + choice code, in option order) that lives in the URL hash (`#cfg=`).
 * Options that equal the default are left out of the code, so the default configuration has no `cfg` at all.
 *
 * Applying happens once, before the rig is built: nodes of the choices that were not picked are removed from the scene and the
 * part definitions are pointed at the picked variant node, so explode, cards, hotspots, bounds and the camera only ever see the
 * chosen configuration. A choice made later (src/app/configure.ts) goes through `setChoice`: the nodes that were taken out of the scene
 * wait in `stash`, the part swaps to the picked node (`Rig.swapPart`: explode, view mode and selection carry over) and the paint is
 * recoloured, all without a reload.
 */
export interface ConfigState {
  /** Picked choice id per option id (defaults filled in). */
  choices: Record<string, string>;
  /** Canonical code of the picked configuration; '' for the default configuration. */
  code: string;
  /** Nodes of the choices that are not in the scene right now, by node name (they come back when their choice is picked). */
  stash: Map<string, Object3D>;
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
  const stash = new Map<string, Object3D>();
  for (const opt of def.options) {
    const pick = choiceOf(opt, choices[opt.id]);
    const keep = new Set(Object.values(pick.nodes ?? {}));
    // parts follow the picked node; the nodes of the other choices leave the scene
    for (const [partId, node] of Object.entries(pick.nodes ?? {})) {
      const part = product.parts.find((p) => p.id === partId);
      if (part) part.node = node;
    }
    for (const c of opt.choices) for (const node of Object.values(c.nodes ?? {})) if (!keep.has(node)) { const n = root.getObjectByName(node); if (n) { n.removeFromParent(); stash.set(node, n); } }
    paint(root, opt, pick);
  }
  return { choices, code: configCode(def, choices), stash };
}

/** Applies every paint option of the picked configuration to a scene (the lite -> full swap does this when a choice was made meanwhile). */
export function paintAll(root: Object3D, product: Product, state: ConfigState) {
  const def = product.configurator;
  if (def) for (const o of def.options) paint(root, o, choiceOf(o, state.choices[o.id]));
}

/** A paint choice re-colours the glTF material the option targets and the ones named `<target>_...` (the material every KHR_materials_variants mapping starts from). */
function paint(root: Object3D, opt: ConfigOptionDef, pick: ConfigChoiceDef) {
  if (!opt.target || !pick.color) return;
  const seen = new Set<Material>();
  root.traverse((o) => {
    for (const m of [(o as Mesh).material].flat() as (Material | undefined)[]) {
      if (m && (m.name === opt.target || m.name.startsWith(`${opt.target}_`)) && !seen.has(m)) { seen.add(m); (m as MeshStandardMaterial).color.set(new Color(pick.color)); }
    }
  });
}

/**
 * Picks another choice of one option on the running viewer. Returns false when it already is the picked one.
 * The caller refreshes what depends on the geometry (hotspot anchors, framing, dimension lines).
 */
export function setChoice(state: ConfigState, product: Product, rig: Rig, optionId: string, choiceId: string): boolean {
  const def = product.configurator;
  const opt = def?.options.find((o) => o.id === optionId);
  const pick = opt?.choices.find((c) => c.id === choiceId);
  if (!def || !opt || !pick || state.choices[opt.id] === pick.id) return false;
  for (const [partId, node] of Object.entries(pick.nodes ?? {})) {
    const next = state.stash.get(node);
    if (!next) continue;
    state.stash.delete(node);
    const old = rig.swapPart(partId, next);
    if (old) state.stash.set(old.name, old);
  }
  state.choices[opt.id] = pick.id;
  state.code = configCode(def, state.choices);
  // the nodes brought back in come with their original paint: every paint option is applied again to the whole scene
  for (const o of def.options) paint(rig.root, o, choiceOf(o, state.choices[o.id]));
  return true;
}

/** "7.5 kW · skid · green": the short names (else the labels) of the picked choices, in option order. */
export function configSummary(def: ConfiguratorDef, choices: Record<string, string>, lang: Lang): string {
  return def.options.map((o) => (() => { const c = choiceOf(o, choices[o.id]); return t(c.short ?? c.label, lang); })()).join(' · ');
}
