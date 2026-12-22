import { boxCorners, screenRect } from '../stage';
import { isMobile, isPhoneDock } from '../ui';
import type { App, FramingApi, Rect } from './context';
import { modeOf } from './dom';

/** Camera framing: the model's bounds per explode amount, and the free screen area (insets) around the UI. */
export function installFraming(app: App): FramingApi {
  const { rig, stage, hotspots, tour, sheet } = app;
  const { header, controls, tourEl, introBody, partsPanel } = app.el;

  /** Screen rectangle (px) of the model's projected bounding box. */
  const modelRect = (): Rect => screenRect(boxCorners(rig.bounds()), stage.camera, innerWidth, innerHeight);
  hotspots.modelRect = modelRect;

  // camera moves plan against the model as it will be when the running explode ends, and keep the camera until it has
  // measured once per explode amount: a fresh measure differs every frame by the spinning parts and would nudge the home pose
  // one cache for both: the move's goal (explodeGoal) and the home auto-framing (the current amount) must read the same box
  // for the same amount, or the camera lands on a pose that the auto-framing then nudges by the spin of the parts
  const boxAtCache = new Map<number, ReturnType<typeof rig.boxAt>>();
  stage.boxAt = (t) => {
    const k = Math.round(t * 1000);
    let box = boxAtCache.get(k);
    if (!box) { if (boxAtCache.size > 64) boxAtCache.clear(); box = rig.boxAt(t); boxAtCache.set(k, box); }
    return box.clone();
  };
  stage.finalBounds = () => stage.boxAt!(rig.explodeGoal);
  const surfaceCache = new Map<number, ReturnType<typeof rig.surfaceAt>>();
  stage.surfaceAt = (t) => {
    const k = Math.round(t * 1000);
    let pts = surfaceCache.get(k);
    if (!pts) { if (surfaceCache.size > 16) surfaceCache.clear(); pts = rig.surfaceAt(t); surfaceCache.set(k, pts); }
    return pts;
  };
  stage.finalAmount = () => rig.explodeGoal;
  stage.currentAmount = () => rig.explodeT;
  stage.shadowStirs = () => rig.shadowStirs();
  // where the bottom bar (or, in the tour, the tour bar) is drawn right now; it slides in a few frames while the insets glide for the whole flight
  stage.barLine = () => {
    const h = innerHeight, edges = [controls, tourEl].filter((el) => el.offsetHeight > 0 && !(el === controls && isMobile() && modeOf() === 'tour')).map((el) => el.getBoundingClientRect().top);
    return (edges.length ? Math.min(...edges) : h) - 8;
  };

  const reframe = (first = false) => {
    const box = rig.bounds();
    stage.setBounds(box, first);
    stage.updateShadow(box);
    stage.obstacles = rig.obstacleSpheres();
  };

  const rect = (el: HTMLElement) => el.getBoundingClientRect();
  const updateInsets = () => {
    const w = innerWidth, h = innerHeight, mobile = isMobile(), mode = modeOf();
    let top = 0, bottom = 0, left = 0, right = 0;
    if (mode === 'intro') {
      top = 24;
      // phones and portrait tablets stack: the model above the text block (side by side, the text runs under the engine in a tall window)
      if (mobile || matchMedia('(min-width: 721px) and (max-width: 1100px) and (orientation: portrait)').matches) bottom = Math.max(0, h - rect(introBody).top + 8);
      else { left = Math.min(640, w * 0.46); bottom = 24; }
    } else {
      top = Math.max(0, rect(header).bottom + 4) + (mobile ? 0 : hotspots.reserve);
      // desktop: the docked information card takes a strip at the right edge; the model is framed beside it
      if (!mobile) right = hotspots.reserveRight;
      // layout positions, not the animated ones (offsetTop ignores transform and translate: the bar sliding in after
      // Inspect must not change the framing the glide planned); on phones the bar rides on the sheet while it moves
      const at = (el: HTMLElement) => el.offsetTop - sheet.lift;
      let edge = (mobile || isPhoneDock()) && mode === 'tour' ? Infinity : at(controls); // phones, also held sideways: the dock steps aside for the tour card
      if (tour.state !== 'idle' || app.story.active) edge = Math.min(edge, at(tourEl));
      bottom = Math.max(0, h - edge + 8);
      // the dimension note sits above the bar: the machine and its lines stay clear of it
      const note = document.getElementById('dims-caption');
      if (mode === 'free' && note && !note.hidden) bottom = Math.max(bottom, h - note.offsetTop + 4);
      if (!mobile && mode === 'free') {
        // the Configure panel stands in the same place and is wider
        const side = (document.body.dataset.cfg && document.getElementById('cfg-panel')) || partsPanel;
        if (!partsPanel.classList.contains('collapsed')) left = side.offsetLeft + side.offsetWidth + 8;
      }
    }
    // the side panel starts under the header block (a wrapped title or credit line, a narrow tablet) and ends above the control bar; it scrolls inside.
    // The Configure panel (same place, same width) takes the same two values.
    const panelTop = mobile ? '' : `${Math.max(parseFloat(getComputedStyle(partsPanel).getPropertyValue('--panel-top-min')) || 112, Math.ceil(rect(header).bottom) + 12)}px`;
    const panelMax = mobile ? '' : `${Math.max(120, controls.offsetTop - 12 - partsPanel.offsetTop)}px`;
    // the flow legend sits under the whole header block (title, chips, a Studio | Hangar row of its own on a narrow tablet)
    document.documentElement.style.setProperty('--hdr-bottom', `${Math.ceil(rect(header).bottom)}px`);
    for (const p of [partsPanel, document.getElementById('cfg-panel')]) { p?.style.setProperty('--panel-top', panelTop); p?.style.setProperty('--panel-max', panelMax); }
    stage.setInsets({ top, right, bottom, left });
  };

  /** The model's geometry changed (configurator): forget the measured boxes and samples, then measure again. */
  const invalidate = () => { boxAtCache.clear(); surfaceCache.clear(); reframe(); };

  return { modelRect, reframe, updateInsets, invalidate };
}
