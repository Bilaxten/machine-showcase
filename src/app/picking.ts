import { Raycaster, Vector2 } from 'three';
import { t } from '../types';
import { isMobile } from '../ui';
import type { App, PickingApi } from './context';
import { $, modeOf } from './dom';

/** Picking on the model: hover highlight and label, tap on empty space closes, double click / double tap focuses a part. */
export function installPicking(app: App): PickingApi {
  const { rig, stage, hotspots, tour, sheet, help, film } = app;

  const canvas = stage.renderer.domElement;
  const ray = new Raycaster();
  const ndc = new Vector2();
  let down: { x: number; y: number; t: number; moved: boolean; /** the part highlighted under the pointer when it was pressed (the one the visitor saw) */ seen: string | null } | null = null;
  let lastTap: { x: number; y: number; t: number; part: string | null } | null = null;
  let clickTimer = 0;
  /** Part the last double-click / double-tap landed on (read by the camera check). */
  let lastDouble: string | null = null;
  canvas.addEventListener('pointerdown', (e) => {
    // the highlight comes from an earlier pick; a part that kept turning (the fan) may be another one under this pixel now,
    // so while the pointer has not moved since that pick, the press means the part the visitor saw lit
    const seen = hoverPart && hoverAt && Math.hypot(e.clientX - hoverAt.x, e.clientY - hoverAt.y) <= 4 ? hoverPart : null;
    down = { x: e.clientX, y: e.clientY, t: performance.now(), moved: false, seen };
    app.modes.hideHint(); setHover(null);
  });
  // a press that ends outside the canvas (or is cancelled) must not leave the hover switched off
  const release = () => { down = null; };
  window.addEventListener('pointercancel', release);
  window.addEventListener('blur', release);
  window.addEventListener('pointerup', () => queueMicrotask(release));

  // ---- hover on the model: highlight the part under the pointer, light its list row, name it in a label ----
  const hoverLabel = $('hover-label');
  let hoverPart: string | null = null;
  let hoverRow: HTMLElement[] = [];
  let hoverPending: { x: number; y: number } | null = null;
  /** Where the pick behind the current highlight was taken. */
  let hoverAt: { x: number; y: number } | null = null;
  let labelTimer = 0;
  const partAt = (x: number, y: number): string | null => {
    ndc.set((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1);
    ray.setFromCamera(ndc, stage.camera);
    const hit = ray.intersectObjects(rig.pickables(), false)[0];
    return (hit && rig.partOf(hit.object)?.def.id) || null;
  };
  function setHover(partId: string | null) {
    if (partId === hoverPart) return;
    hoverPart = partId;
    hoverRow.forEach((b) => b.classList.remove('hover'));
    hoverRow = partId ? app.parts.rowsOf(partId) : [];
    hoverRow.forEach((b) => b.classList.add('hover'));
    hoverRow[0]?.scrollIntoView({ block: 'nearest' });
    if (partId) rig.highlight(new Set([partId]), { ease: true, soft: true }); else app.parts.restoreHighlight(true);
    clearTimeout(labelTimer);
    hoverLabel.classList.remove('on');
    canvas.style.cursor = partId ? 'pointer' : '';
    if (partId) {
      const def = rig.parts.get(partId)?.def;
      labelTimer = window.setTimeout(() => { if (def && hoverPart === partId) { hoverLabel.textContent = t(def.name, app.lang); hoverLabel.classList.add('on'); } }, 180);
    }
  }
  const hoverOk = () => !film && !!hoverPending && !down && !stage.tweening && !isMobile() && modeOf() !== 'intro';
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    hoverLabel.style.transform = `translate3d(${e.clientX + 14}px,${e.clientY + 16}px,0)`;
    hoverPending = { x: e.clientX, y: e.clientY };
  });
  canvas.addEventListener('pointerleave', () => { hoverPending = null; setHover(null); });
  /** Once per frame, called from the render loop: at most one raycast, none while dragging or while the camera flies. */
  const hoverStep = () => {
    if (!hoverPending) return;
    // while the camera flies the pick waits (the pointer may rest where it is); a press or a mode that has no hover drops it
    if (stage.tweening && !down && !isMobile() && modeOf() !== 'intro') { setHover(null); return; }
    if (!hoverOk()) { if (down) setHover(null); hoverPending = null; return; }
    const { x, y } = hoverPending;
    hoverPending = null;
    hoverAt = { x, y };
    setHover(partAt(x, y));
  };
  canvas.addEventListener('pointermove', (e) => {
    if (!down || down.moved) return;
    if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) { down.moved = true; tour.pause(); }
  });
  canvas.addEventListener('wheel', () => { tour.pause(); app.modes.hideHint(); }, { passive: true });
  canvas.addEventListener('pointerup', (e) => {
    if (!down) return;
    const moved = down.moved;
    const seen = down.seen;
    const quick = performance.now() - down.t < 400;
    down = null;
    if (moved || !quick) return;
    // a clean tap on the canvas
    // the view from before the card comes back; a mouse click on a part opens the next card, which takes the camera itself
    const id = seen ?? partAt(e.clientX, e.clientY);
    if (tour.state !== 'active') hotspots.close(!id || e.pointerType !== 'mouse');
    if (isMobile() && sheet.open) sheet.setOpen(false);
    help.close();
    const now = performance.now();
    if (lastTap && now - lastTap.t < 320 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 24) {
      // the part under the second press, else the one under the first: a spinning fan turns a gap under a still pointer
      const firstPart = lastTap.part;
      lastTap = null;
      clearTimeout(clickTimer);
      tour.pause();
      ndc.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
      ray.setFromCamera(ndc, stage.camera);
      const hit = ray.intersectObjects(rig.pickables(), false)[0];
      const partId = seen ?? ((hit && rig.partOf(hit.object)?.def.id) || firstPart);
      lastDouble = partId ?? null;
      const pose = partId ? app.parts.poseOfPart(partId) : undefined;
      if (pose) void stage.focusView(pose);
      else void stage.resetView();
    } else {
      lastTap = { x: e.clientX, y: e.clientY, t: now, part: id };
      if (e.pointerType === 'mouse') {
        // a single click on a part: focus its category, once it is clear that no second click follows
        clearTimeout(clickTimer);
        if (id) clickTimer = window.setTimeout(() => app.parts.pickCategory(id), 330);
      } else {
        // touch has no hover: a single tap on a part selects (highlights) it, a tap on empty space clears
        app.parts.tapPart(id);
      }
    }
  });

  return {
    get hoverPart() { return hoverPart; },
    get hoverRows() { return hoverRow; },
    get lastDouble() { return lastDouble; },
    partAt,
    hoverStep,
    hoverNow(x: number, y: number) { hoverPending = { x, y }; hoverStep(); },
  };
}
