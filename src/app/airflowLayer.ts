import type { Airflow } from '../airflow';
import type { AirflowApi, App } from './context';
import { $, readHash } from './dom';

/** The airflow layer (lazy: its code and shaders load on the first toggle). */
export function installAirflow(app: App): AirflowApi {
  const { product, rig, stage, hotspots, bus } = app;
  const { body, btnAirflow } = app.el;

  let layer: Airflow | undefined;
  let on = false;
  let load: Promise<void> | undefined;
  const has = !!product.airflow;
  /** The product wants the airflow layer on when the viewer opens (product.json `airflow.default`). */
  const defaultOn = !!product.airflow?.default;

  /** Emphasis for an information point: the airflow step data of that hotspot (all lines at full strength without one). */
  const emphasize = (hotspotId: string | null | undefined) => {
    const step = hotspotId ? product.airflow?.steps?.find((x) => x.hotspot === hotspotId) : undefined;
    layer?.setEmphasis(step?.emphasis, step?.focus);
  };
  /** Loads the layer's code and builds it (hidden): the first switch-on, often inside a tour step, then costs nothing. */
  const ensure = () => {
    load ??= import('../airflow').then(({ Airflow }) => {
      layer = new Airflow(product.airflow!, rig, stage.renderer);
      stage.scene.add(layer.group);
      layer.setMode(rig.viewMode);
      emphasize(hotspots.openId);
    });
    return load;
  };
  const set = async (next: boolean) => {
    if (!has || next === on && (!next || layer)) return;
    on = next;
    body.dataset.airflow = on ? 'on' : 'off';
    $('airflow-legend').hidden = !on;
    // the lines only travel while the fan turns: switching the layer on starts the motion
    if (on && !rig.playing) rig.playing = true;
    app.text.updateButtons();
    app.url.writeHash();
    if (on && !layer) {
      await ensure();
    }
    layer?.setVisible(on);
    emphasize(hotspots.openId);
    bus.emit('airflow', on);
  };
  /** A product that opens with the airflow off (the turbofan): build the layer and compile its shaders in the background, so the first switch-on (a tour step, See inside) does not stall. */
  const warm = () => {
    if (!has || defaultOn || layer) return;
    void ensure().then(() => {
      if (!layer || on) return;
      layer.setVisible(true);
      try { stage.renderer.compile(stage.scene, stage.camera); } catch { /* compiled on first use then */ }
      layer.setVisible(false);
    });
  };

  // the lines fade over whatever panel is open: the card, the parts list (desktop and tablet), the sheet (phone)
  const sheetEl = document.getElementById('sheet');
  bus.on('frame', () => {
    if (!layer || !on) return;
    const rects: { l: number; t: number; r: number; b: number }[] = [];
    const box = (el: HTMLElement | null) => {
      if (!el || el.hidden || el.dataset.hidden === 'true' || el.classList.contains('collapsed') || !el.offsetWidth) return;
      const r = el.getBoundingClientRect();
      rects.push({ l: r.left, t: r.top, r: r.right, b: r.bottom });
    };
    const card = hotspots.calloutRect;
    if (card) rects.push(card);
    if (window.matchMedia('(max-width: 720px)').matches) { if (app.sheet.open) box(sheetEl); } else box(app.el.partsPanel);
    layer.setShade(rects);
  });

  btnAirflow.hidden = !has;
  window.addEventListener('resize', () => layer?.setSize());

  return {
    has,
    defaultOn,
    get on() { return on; },
    get layer() { return layer; },
    beforeTour: false,
    set,
    toggle() { void set(!on); },
    /** Viewer opened: the default airflow, unless the link says otherwise (`#airflow=0`). Lazy chunk, after the first frame. */
    openDefault() { if (defaultOn && !readHash().has('airflow')) void set(true); },
    emphasize,
    warm,
  };
}
