import { Group, type Mesh, type Object3D } from 'three';
import { applyConfiguration, paintAll } from './configurator';
import type { App } from './context';

/**
 * Lite proxy -> full model. The viewer is first built on the lite model (src/loader.ts: same node names, a tenth of the triangles, ~120 kB);
 * when the full model has been decoded this module swaps it in, part by part, through the same `Rig.swapPart` the configurator uses
 * (explode amount, view mode, selection, highlight and the spinning parts carry over). The swap is invisible by construction:
 *  - nothing is shown: no text, spinner or indicator; the proxy just becomes sharper;
 *  - the full model's materials are made by the same code as the proxy's (`Rig.prepare`) and compiled with `renderer.compileAsync` first,
 *    so the swap uses programs that already exist: all parts change inside one task, the next frame is the first one with full geometry;
 *  - the proxy keeps the silhouette (scripts/make-lite.mjs), so there is no jump in size or position, and the camera is never touched.
 * Actions that need the finished model (a PNG of the view) wait with `whenFull`; everything else (Inspect, part cards, explode, X-ray) works
 * on the proxy right away and simply keeps working across the swap.
 */
export interface LodApi {
  /** 'lite' while the proxy is what is drawn, 'full' once the real model is in (or when there never was a proxy). */
  readonly state: 'lite' | 'full';
  /** Runs `cb` now when the full model is in, otherwise right after the swap. */
  whenFull(cb: () => void): void;
  /** Called by the swap (or by the boot when there is no proxy). */
  settle(full: boolean): void;
  /** Set when the device may still move to the light tier; src/app/loop.ts calls it once, when the finished surfaces turn out too slow. */
  lighten?: () => void;
}

export function createLod(lite: boolean): LodApi {
  const queue: (() => void)[] = [];
  let state: 'lite' | 'full' = lite ? 'lite' : 'full';
  const publish = () => { document.documentElement.dataset.lod = state; };
  publish();
  return {
    get state() { return state; },
    whenFull(cb) { if (state === 'full') cb(); else queue.push(cb); },
    settle(full) { if (full) state = 'full'; publish(); queue.splice(0).forEach((cb) => cb()); },
  };
}

const dispose = (o: Object3D) => o.traverse((x) => {
  const m = x as Mesh;
  if (!m.isMesh) return;
  m.geometry?.dispose();
  for (const mat of [m.material].flat()) mat?.dispose();
});

/** Swaps the decoded full model in for the proxy. Resolves when done; never throws (a failure keeps the proxy). */
export async function swapToFull(app: App, full: Promise<Group | null>): Promise<void> {
  const { lod, rig, product, stage } = app;
  try {
    const fullRoot = await full;
    if (!fullRoot) { lod.settle(false); return; }
    performance.mark('sc:full-decoded');
    const names = new Map<string, Object3D>();
    fullRoot.traverse((o) => { if (o.name) names.set(o.name, o); });
    // the same configuration the proxy shows now (this takes the nodes of the other choices out of the full model)
    const cfg = app.config;
    const code0 = cfg?.code ?? '';
    if (cfg) applyConfiguration(fullRoot, product, cfg.code);
    const nodeOf = (id: string) => names.get(rig.parts.get(id)!.def.node);
    const ids = [...rig.parts.keys()];
    // The work is sliced so no frame carries all of it (a phone with a 4x slower CPU spent 140 to 170 ms in one frame): materials are made
    // and the shaders compiled ahead, then the parts go in over three frames, in groups of about equal triangle count (a part is its own
    // object, so a group changing a frame earlier than the next is not visible). Old nodes are disposed afterwards.
    const frame = () => new Promise<void>((r) => { const t = window.setTimeout(r, 120); requestAnimationFrame(() => { clearTimeout(t); r(); }); }); // a hidden tab has no frames
    const tris = (n: Object3D) => { let c = 0; n.traverse((o) => { const g = (o as Mesh).geometry; if (g) c += (g.index ? g.index.count : g.attributes.position.count) / 3; }); return c; };
    const work = ids.map((id) => ({ id, w: nodeOf(id) ? tris(nodeOf(id)!) : 0 })).sort((x, y) => y.w - x.w);
    const total = work.reduce((n, x) => n + x.w, 0) || 1;
    const groups: string[][] = [[], [], []];
    let acc = 0;
    for (const x of work) { groups[Math.min(2, Math.floor((acc / total) * 3))].push(x.id); acc += x.w; }
    const holder = new Group();
    for (const g of groups) {
      for (const id of g) { const n = nodeOf(id); if (n) { rig.prepare(n); holder.add(n); } }
      await frame();
    }
    const { renderer: gl, camera, scene } = stage;
    // without this extension (Firefox) every shader linked before the next frame holds that frame back, all of them together for seconds: one per frame then
    if (!gl.extensions.has('KHR_parallel_shader_compile')) {
      const list: Object3D[] = [];
      holder.traverse((o) => { if ((o as Mesh).isMesh) list.push(o); });
      for (const m of list) {
        const n = gl.info.programs!.length;
        gl.compile(m, camera, scene);
        if (gl.info.programs!.length > n) { await frame(); await frame(); }
      }
    }
    await gl.compileAsync(holder, camera, scene).catch(() => undefined); // the programs exist already: same code, same parameters
    performance.mark('sc:full-compiled');
    const oldStash = cfg ? [...cfg.stash.values()] : [];
    const olds: Object3D[] = [];
    for (const g of groups) {
      const pairs: [string, Object3D][] = [];
      for (const id of g) {
        const next = nodeOf(id);
        if (!next) { console.warn(`[lod] part "${id}": node not in the full model, keeping the proxy part`); continue; }
        rig.prepare(next);
        pairs.push([id, next]);
      }
      olds.push(...rig.swapParts(pairs));
      await frame();
    }
    olds.forEach(dispose);
    if (cfg && product.configurator) {
      // variants that are not picked wait in the stash again, now as full nodes
      const picked = new Set(product.parts.map((p) => p.node));
      const stash = new Map<string, Object3D>();
      for (const o of product.configurator.options) for (const c of o.choices) for (const n of Object.values(c.nodes ?? {})) {
        const node = names.get(n);
        if (node && !picked.has(n) && !stash.has(n)) { node.removeFromParent(); stash.set(n, node); }
      }
      cfg.stash = stash;
      oldStash.forEach(dispose);
      if (cfg.code !== code0) paintAll(rig.root, product, cfg); // a choice was made while the swap was compiling
    }
    app.hotspots.rebind();
    app.dimensions?.refresh();
    performance.mark('sc:full-swap');
    lod.settle(true);
  } catch (err) {
    console.error(err);
    lod.settle(false);
  }
}

/**
 * Light tier, found out late: the GPU's name said nothing (index.html `tier`), the frame times did. The light tier's model goes in the same way
 * the full one did, at a moment when nobody drags, flies or opens the machine, and the device remembers it for its next visits.
 */
export async function lighten(app: App, light: () => Promise<Group | null>): Promise<void> {
  const { stage, rig } = app;
  let held = 0;
  const down = (e: PointerEvent) => { if (e.type === 'pointerdown' || e.buttons) held = 1; }, up = () => { held = 0; };
  for (const t of ['pointerdown', 'pointermove'] as const) addEventListener(t, down, true); // a finger that is down already shows by its moves
  for (const t of ['pointerup', 'pointercancel']) addEventListener(t, up, true);
  const root = await light();
  while (held || stage.tweening || rig.exploding) await new Promise((r) => setTimeout(r, 250));
  if (!root) return;
  await swapToFull(app, Promise.resolve(root));
  stage.lightShadow();
  document.documentElement.dataset.gpu = 'light';
  try { localStorage.setItem('sc-gpu', JSON.stringify({ v: 'light', t: Date.now() })); } catch { /* private mode: measured again next time */ }
}
