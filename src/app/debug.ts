import { Vector3 } from 'three';
import { t } from '../types';
import type { App } from './context';
import { $, modeOf } from './dom';
import { prefetched } from './prefetch';

/** `window.__showcase`: the handle the smoke test and manual debugging read. */
export function installDebug(app: App) {
  const { product, rig, stage, hotspots, tour, sheet } = app;
  const toScreen = (v: Vector3) => { const p = v.clone().project(stage.camera); return [(p.x * 0.5 + 0.5) * innerWidth, (-p.y * 0.5 + 0.5) * innerHeight]; };
  (window as unknown as Record<string, unknown>).__showcase = {
    get explode() { return rig.explodeT; },
    get explodeGoal() { return rig.explodeGoal; },
    get exploding() { return rig.exploding; },
    get productId() { return product.id; },
    /** Product ids whose files the background fetch has completed (src/app/prefetch.ts). */
    get prefetched() { return prefetched(); },
    /** 'lite' while the lite proxy is what is drawn, 'full' after the swap (src/app/lod.ts). */
    get lod() { return app.lod.state; },
    get lang() { return app.lang; },
    get mode() { return modeOf(); },
    get tour() { return { state: tour.state, index: tour.index, length: tour.length }; },
    get openHotspot() { return hotspots.openId; },
    get hotspotCount() { return hotspots.count; },
    get triangles() { return stage.renderer.info.render.triangles; },
    get playing() { return rig.playing; },
    get ghost() { return rig.ghostAlpha; },
    get viewMode() { return rig.viewMode; },
    get hoverPart() { return app.picking.hoverPart; },
    /** Tests: the hotspot id of every tour step, start the tour at a step, and a part's name in the current language. */
    get tourHotspots() { return (product.tour ?? []).map((st) => st.hotspot); },
    tourStart(i: number) { tour.start(i); },
    /** Sub-item click on a part (as its parts-list row does). */
    focusPart(id: string) { app.parts.focusPart(id); },
    poseOfPart(id: string) { return app.parts.poseOfPart(id); },
    get lastDouble() { return app.picking.lastDouble; },
    /** Parts that have their own authored camera pose. */
    get posedParts() { return product.parts.filter((p) => p.view && rig.parts.has(p.id) && !app.parts.hotspotOfPart(p.id)).map((p) => p.id); },
    tourStop() { tour.stop(); },
    partName(id: string) { return t(product.parts.find((p) => p.id === id)!.name, app.lang); },
    /** Parts-list rows currently lit by a hover on the model. */
    get hoverRows() { return app.picking.hoverRows.map((b) => b.textContent); },
    /** Screen rectangle of a part's projected box (corners), and the free area the panels leave (for the framing checks). */
    partRect(ids: string[]) {
      let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
      for (const id of ids) {
        const bx = rig.partBox(id, rig.explodeT);
        for (const x of [bx.min.x, bx.max.x]) for (const y of [bx.min.y, bx.max.y]) for (const z of [bx.min.z, bx.max.z]) { const [sx, sy] = toScreen(new Vector3(x, y, z)); l = Math.min(l, sx); r = Math.max(r, sx); t = Math.min(t, sy); b = Math.max(b, sy); }
      }
      return { l, t, r, b };
    },
    get freeInsets() { return { ...stage.insetsGoal }; },
    get framing() { return hotspots.framing; },
    /** Screen rectangle of the model's real surface (not its bounding box, which has empty corners in a front-quarter view). */
    silhouetteRect() {
      let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
      for (const p of stage.surfaceAt?.(rig.explodeT) ?? []) { const [x, y] = toScreen(p); l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); b = Math.max(b, y); }
      return { l, t, r, b };
    },
    categoryOf: (id: string) => app.parts.categoryOf(id),
    look: (id: string) => rig.look(id),
    /** Part id under a screen point (same pick as the hover). */
    partAt: (x: number, y: number) => app.picking.partAt(x, y),
    /** Runs the hover pick for a screen point right now; returns the ms it took. */
    hoverNow(x: number, y: number) { const t0 = performance.now(); app.picking.hoverNow(x, y); return performance.now() - t0; },
    /** Airflow layer: switched on, loaded, and its measured state (lines drawn, haze on, frame guard, CPU ms). */
    get airflow() { return { on: app.airflow.on, loaded: !!app.airflow.layer, ...(app.airflow.layer?.info ?? {}), legendVisible: !$('airflow-legend').hidden }; },
    get airflowLayer() { return app.airflow.layer; },
    /** Visibility of every mesh of the parts flagged `casing`, and of all other meshes. */
    casingState() {
      const casing = product.parts.filter((p) => p.casing && rig.parts.has(p.id)).flatMap((p) => rig.parts.get(p.id)!.meshes).filter((m) => m.name !== 'cut_face');
      // meshes that fade out while the model is exploded (`hideWhenExploded`) are counted apart: their state follows the explode, not the view
      const loose = new Set(product.parts.flatMap((p) => p.hideWhenExploded ?? []));
      const other = rig.allMeshes.filter((m) => !casing.includes(m) && !loose.has(m.name));
      return { casing: casing.length, casingHidden: casing.filter((m) => !m.visible).length, other: other.length, otherHidden: other.filter((m) => !m.visible).length, loose: loose.size };
    },
    /** Screen position (px) of every hotspot dot, and the world anchor of one hotspot. */
    dotPositions() { return Object.fromEntries(hotspots.ids().map((id) => { const w = hotspots.anchorOf(id)!; const [x, y] = toScreen(w); return [id, { x, y }]; })); },
    anchorWorld(id: string) { return hotspots.anchorOf(id)!.toArray(); },
    partEmissive(id: string) { const m = rig.parts.get(id)!.meshes[0].material as { emissiveIntensity?: number }; return m.emissiveIntensity ?? 0; },
    get insets() { return stage.insetsGoal; },
    get insetsNow() { return stage.insets; },
    /** A camera flight or an explode animation is still running. */
    get busy() { return stage.tweening || rig.exploding; },
    get sheetOpen() { return sheet.open; },
    get sheetSnap() { return sheet.snap; },
    /** Largest share of the half-height of the screen that any one part covers (1 = fills it). */
    maxPartFill() {
      const tan = Math.tan((stage.camera.fov * Math.PI) / 360);
      return Math.max(...product.parts.filter((p) => rig.parts.has(p.id)).map((p) => {
        const s = rig.partSphere(p.id);
        const d = stage.camera.position.distanceTo(s.center);
        return d <= s.radius ? 9 : s.radius / Math.sqrt(d * d - s.radius * s.radius) / tan;
      }));
    },
    /** Screen rectangle (px) of the whole model's bounding box corners. */
    modelRect() {
      const b = rig.bounds();
      const xs: number[] = [], ys: number[] = [];
      for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) {
        const [sx, sy] = toScreen(new Vector3(x, y, z)); xs.push(sx); ys.push(sy);
      }
      return { l: Math.min(...xs), r: Math.max(...xs), t: Math.min(...ys), b: Math.max(...ys) };
    },
    rig, stage, hotspots,
    /** The app hub (state, bus, module APIs) for features and debugging. */
    app,
  };
}
