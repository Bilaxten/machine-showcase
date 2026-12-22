import { Vector3 } from 'three';
import { fmtValue } from '../format';
import { reducedMotion } from '../motion';
import { tv } from '../i18n';
import { tn } from '../i18n2';
import { t } from '../types';
import type { App, DimensionsApi } from './context';
import { modeOf, readHash } from './dom';

const SVG_NS = 'http://www.w3.org/2000/svg';
const ICON = '<path d="M4 6v12M20 6v12M4 12h16M7 9l-3 3 3 3M17 9l3 3-3 3"/>';
/** Arrowhead length and half-width (px), gap between an extension line and the model point, overshoot past the dimension line. */
const ARROW = 8, BARB = 3, GAP = 4, OVER = 6;
/** Shortest dimension line (px) that is still drawn: end-on views collapse a dimension to a dot. */
const MIN_LEN = 36;
/** Where along the line the label may sit, in order of preference. */
const SPOTS = [0.5, 0.36, 0.64, 0.24, 0.76, 0.14, 0.86];
/** Offsets of the label from its line (across it, along it), in order of preference; 1 = must stay clear of the other lines. */
const TRIES = [[0, 0, 1], [-1, 0, 1], [1, 0, 1], [0, -1, 1], [0, 1, 1], [0, 0, 0], [-1, 0, 0], [1, 0, 0], [0, -1, 0], [0, 1, 0]];
/** Things on screen the labels must not cover. */
const AVOID = '.hs-dot, #cfg-panel, #hs-panel.open, #parts-panel, #controls, #top, #airflow-legend, #hover-label, #sheet, #tour, #story-card, #hint, #dims-caption, #credit, #quote, #more-panel';

interface Rect { l: number; t: number; r: number; b: number }
const hit = (a: Rect, b: Rect, pad = 4) => a.l < b.r + pad && a.r > b.l - pad && a.t < b.b + pad && a.b > b.t - pad;

/**
 * Dimension lines (measure overlay): engineering-style dimension lines drawn in screen space over the model (thin lines with
 * arrowheads, extension lines, a label at mid-span). Which dimensions exist, where they sit in the model and which real-machine
 * figure each one states (with its official source) all come from product.json `dimensions`. The 3D model is a generic one that
 * is not built to the real machine's scale, so the lines span the matching model feature and the label carries the REAL value;
 * a caption says so. The lines are off by default (`#dims=1`, key M, the Dimensions button of the main bar).
 *
 * Two things are kept apart: `on`, what the visitor asked for (the link, the Share URL and the embed read it), and what is on screen.
 * The lines are hidden while the model is exploded (the anchor points belong to the assembled model), during the story and in the
 * intro. The button only shows pressed while the lines are really drawn; pressing it while they are hidden closes the model (the
 * Explode control's own animation) and shows them, and when the camera stands so that no line would be long enough, eases it back to
 * the default framing for that press.
 */
export function installDimensions(app: App): DimensionsApi {
  const { product, stage, rig, bus } = app;
  const def = product.dimensions;
  const items = def?.items ?? [];
  const has = items.length > 0;
  let on = false;

  const api: DimensionsApi = { get has() { return has; }, get on() { return on; }, set, toggle() { press(); }, refresh() { refreshConfig(); } };
  if (!has || !def) return api;

  // ---- DOM: one SVG for every line, HTML labels (text wraps and scales like the rest of the UI) --------------------------
  const root = document.createElement('div');
  root.id = 'dims';
  root.hidden = true;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('aria-hidden', 'true');
  root.append(svg);
  const caption = document.createElement('p');
  caption.id = 'dims-caption';
  caption.hidden = true;
  document.body.append(root, caption);

  interface Item { base: (typeof items)[number]; def: (typeof items)[number]; ext: SVGPathElement; line: SVGPathElement; label: HTMLElement; a: Vector3; b: Vector3; q: Vector3; w: number; h: number }
  const parts: Item[] = items.map((d) => {
    const ext = document.createElementNS(SVG_NS, 'path'); ext.setAttribute('class', 'dim-ext');
    const line = document.createElementNS(SVG_NS, 'path'); line.setAttribute('class', 'dim-line');
    svg.append(ext, line);
    const label = document.createElement('div');
    label.className = 'dim-label';
    label.innerHTML = '<span class="dim-key"></span><span class="dim-val tabular"></span>';
    root.append(label);
    return { base: d, def: d, ext, line, label, a: new Vector3(...d.a), b: new Vector3(...d.b), q: new Vector3(...d.offset), w: 0, h: 0 };
  });

  /** Little room: a phone, upright or sideways. The note is one short line there; sideways the parts list folds away while the lines are on. */
  const low = window.matchMedia('(max-height: 500px)'), tight = window.matchMedia('(max-width: 720px), (max-height: 500px)');
  let folded = false;
  const fold = () => {
    const panel = app.el.partsPanel, shut = panel.classList.contains('collapsed'), want = on && low.matches;
    if (want ? shut : !folded) return;
    folded = want;
    if (shut !== want) panel.querySelector<HTMLButtonElement>('.collapse')?.click();
  };
  const reach = () => { stage.include = on ? parts.flatMap((p) => [p.a.clone().add(p.q), p.b.clone().add(p.q)]) : []; };

  /** The picked configuration's changes to a line (product.json `configurator...choices[].dimensions`): another end point, another stated value. */
  const refreshConfig = () => {
    const cfg = app.config, defs = product.configurator?.options ?? [];
    for (const p of parts) {
      let d = p.base;
      for (const o of defs) {
        const pick = o.choices.find((c) => c.id === cfg?.choices[o.id]);
        const ov = pick?.dimensions?.[p.base.id];
        if (ov) d = { ...d, ...ov };
      }
      p.def = d;
      p.a.set(...d.a); p.b.set(...d.b); p.q.set(...d.offset);
    }
    reach();
    paintText();
  };

  const paintText = () => {
    for (const p of parts) {
      p.label.querySelector('.dim-key')!.textContent = t(p.def.label, app.lang);
      const val = fmtValue(p.def.value, app.lang, 'dot');
      p.label.querySelector('.dim-val')!.textContent = val;
      p.label.title = `${t(p.def.label, app.lang)}: ${val}. ${t(p.def.sourceLabel, app.lang)}. “${typeof p.def.quote === 'string' ? p.def.quote : t(p.def.quote, app.lang)}”`;
      p.w = p.h = 0;
    }
    // the source sits in the caption, once per distinct document (a model's nominal size has no source but the sentence itself)
    const src = new Map<string, string>();
    for (const p of parts) if (p.def.basis !== 'model') src.set(p.def.source, t(p.def.sourceLabel, app.lang));
    caption.replaceChildren(document.createTextNode(`${t((tight.matches && def.short) || def.caption, app.lang)} `));
    for (const [url, label] of src) {
      const a = document.createElement('a');
      a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = label.replace(/, .*$/, '');
      caption.append(a, document.createTextNode(' '));
    }
    lbl.textContent = window.matchMedia('(max-width: 720px)').matches ? tn('dimsShort', app.lang) : tv('dimsBtn', app.lang);
    btn.title = `${tv(pressed ? 'dimsOn' : 'dimsOff', app.lang)} (M)`;
    btn.setAttribute('aria-label', tv('dimsBtn', app.lang));
  };

  // the toggle is a button of the main bar (on a phone it moves into the More group with the other secondary tools)
  const btn = app.dock.add({ id: 'dims', key: 'M', order: 38, icon: ICON, label: { en: tv('dimsBtn', 'en'), tr: tv('dimsBtn', 'tr') }, onClick: () => press() });
  btn.setAttribute('aria-pressed', 'false');
  const lbl = btn.querySelector<HTMLElement>('.lbl')!;

  /** Why the lines are not drawn right now: the model is (or is about to be) exploded, the story plays, or the intro is up. */
  const hidden = () => rig.explodeT > 0.002 || (rig.exploding && rig.explodeGoal > 0.002) || document.body.dataset.story === 'on' || modeOf() === 'intro';
  /** The last moment a line with its label was on screen. A camera that leaves none for a while (end-on, far, in close) counts as hidden too. */
  let drawnAt = 0, graceUntil = 0;
  const shown = () => { const n = performance.now(); return on && !hidden() && (n - drawnAt < 700 || n < graceUntil); };
  /** The button claims only what is on screen. */
  let pressed = false;
  const syncButton = () => {
    const next = shown();
    if (next === pressed) return;
    pressed = next;
    btn.setAttribute('aria-pressed', String(pressed));
    btn.title = `${tv(pressed ? 'dimsOn' : 'dimsOff', app.lang)} (M)`;
  };
  /** After a press: once the model is closed, check that a line can be seen; when none can, the camera goes home (once, for this press). */
  let reveal = 0;

  /** The request itself (the link, the hash, Reset): no side effect on the model or the camera. */
  function set(next: boolean) {
    if (!has || next === on) return;
    on = next;
    drawnAt = performance.now(); // the first frames after switching on get a moment to draw
    if (!on) reveal = 0;
    root.hidden = !on;
    caption.hidden = !on;
    if (!on) for (const p of parts) p.label.style.visibility = 'hidden';
    paintText();
    syncButton();
    fold();
    // the note takes a strip of its own and the lines stand beside the model: the framing makes room for both
    reach();
    app.framing.updateInsets();
    bus.emit('dims', on);
    app.url.writeHash();
  }

  /** The button and the M key. Lines on screen: off. Otherwise: on, and whatever keeps them away is dealt with, so a press always ends in lines. */
  function press() {
    if (!has) return;
    if (shown()) { set(false); return; }
    set(true);
    const closing = rig.exploding && rig.explodeGoal <= 0.002;
    if ((rig.explodeT > 0.002 || rig.exploding) && !closing) { void rig.animateExplode(0); app.text.updateButtons(); }
    reveal = performance.now();
    syncButton();
  }

  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.key.toLowerCase() !== 'm') return;
    if ((e.target as HTMLElement).closest('textarea, input:not([type="range"])') || modeOf() === 'intro' || document.body.dataset.story === 'on') return;
    if (!document.getElementById('about')?.hidden) return;
    e.preventDefault();
    press();
  });

  // ---- per frame ------------------------------------------------------------------------------------------------------------
  const v = new Vector3();
  const scr = (p: Vector3): [number, number, boolean] => {
    v.copy(p).project(stage.camera);
    return [(v.x * 0.5 + 0.5) * innerWidth, (-v.y * 0.5 + 0.5) * innerHeight, v.z < 1 && Math.abs(v.x) < 4 && Math.abs(v.y) < 4];
  };
  const tmpA = new Vector3(), tmpB = new Vector3();
  let avoid: Rect[] = [];
  let avoidAt = 0;

  const collect = (now: number) => {
    if (now - avoidAt < 120) return; // layout changes slowly: measure a few times a second, not every frame
    avoidAt = now;
    avoid = [];
    for (const el of document.querySelectorAll<HTMLElement>(AVOID)) {
      if (el.hidden) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2 || getComputedStyle(el).visibility === 'hidden') continue;
      avoid.push({ l: r.left, t: r.top, r: r.right, b: r.bottom });
    }
  };

  bus.on('frame', ({ now }) => {
    syncButton();
    if (!on) return;
    const gone = hidden();
    // nothing is drawn while the anchors do not belong to the model on screen
    root.style.opacity = gone ? '0' : '1';
    caption.style.opacity = root.style.opacity;
    if (gone) { drawnAt = now; root.style.visibility = 'hidden'; caption.style.visibility = 'hidden'; if (document.body.dataset.story === 'on' || modeOf() === 'intro') reveal = 0; return; }
    root.style.visibility = caption.style.visibility = 'visible';
    let drawn = 0, offScreen = false;
    collect(now);
    const taken: Rect[] = [...avoid];
    const lines = parts.map((p) => [scr(tmpA.copy(p.a).add(p.q)), scr(tmpB.copy(p.b).add(p.q))]);
    /** A label over another dimension's line reads as that one's. */
    const crosses = (r: Rect, own: number) => lines.some(([a, b], i) => i !== own && [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1].some((k) => {
      const x = a[0] + (b[0] - a[0]) * k, y = a[1] + (b[1] - a[1]) * k;
      return x > r.l - 4 && x < r.r + 4 && y > r.t - 4 && y < r.b + 4;
    }));
    for (const [n, p] of parts.entries()) {
      tmpA.copy(p.a).add(p.q); tmpB.copy(p.b).add(p.q);
      const [ax, ay, okA] = scr(p.a), [bx, by, okB] = scr(p.b), [qax, qay, okQa] = scr(tmpA), [qbx, qby, okQb] = scr(tmpB);
      const dx = qbx - qax, dy = qby - qay, len = Math.hypot(dx, dy);
      const vis = okA && okB && okQa && okQb && len >= MIN_LEN;
      p.line.style.display = p.ext.style.display = vis ? '' : 'none';
      if (!vis) { p.label.style.visibility = 'hidden'; continue; }
      offScreen ||= [[qax, qay], [qbx, qby]].some(([x, y]) => x < 0 || y < 0 || x > innerWidth || y > innerHeight);
      const ux = dx / len, uy = dy / len, nx = -uy, ny = ux;
      // dimension line with an arrowhead at each end
      const head = (x: number, y: number, s: number) => `M${(x + s * ux * ARROW + nx * BARB).toFixed(1)} ${(y + s * uy * ARROW + ny * BARB).toFixed(1)}L${x.toFixed(1)} ${y.toFixed(1)}L${(x + s * ux * ARROW - nx * BARB).toFixed(1)} ${(y + s * uy * ARROW - ny * BARB).toFixed(1)}`;
      p.line.setAttribute('d', `M${qax.toFixed(1)} ${qay.toFixed(1)}L${qbx.toFixed(1)} ${qby.toFixed(1)}${head(qax, qay, 1)}${head(qbx, qby, -1)}`);
      // extension lines: from just off the model point to just past the dimension line
      const ext = (x: number, y: number, qx: number, qy: number) => {
        const ex = qx - x, ey = qy - y, el = Math.hypot(ex, ey);
        if (el < GAP + 2) return '';
        const ex1 = ex / el, ey1 = ey / el;
        return `M${(x + ex1 * GAP).toFixed(1)} ${(y + ey1 * GAP).toFixed(1)}L${(qx + ex1 * OVER).toFixed(1)} ${(qy + ey1 * OVER).toFixed(1)}`;
      };
      p.ext.setAttribute('d', ext(ax, ay, qax, qay) + ext(bx, by, qbx, qby));
      // label at mid-span; slides along the line when something is in the way, hides when nothing is free
      if (!p.w) { p.label.style.visibility = 'hidden'; const r = p.label.getBoundingClientRect(); p.w = r.width; p.h = r.height; }
      let placed: Rect | null = null, px = 0, py = 0;
      // on the line first; when something is in the way all along it (a phone held sideways), just above or below it
      // first clear of the other lines, beside its own line if need be; only when that leaves nothing, across one
      const steep = Math.abs(dy) > Math.abs(dx);
      for (const [across, along, clear] of TRIES) for (const s of SPOTS) {
        if (placed) break;
        const side = steep ? across : along, lift = steep ? along : across;
        // a label that would cross the screen edge is pushed back inside (it still sits on its line, it only shifts along the edge)
        const x = Math.min(innerWidth - 6 - p.w / 2, Math.max(6 + p.w / 2, qax + dx * s + side * (p.w / 2 + 8))), y = Math.min(innerHeight - 6 - p.h / 2, Math.max(6 + p.h / 2, qay + dy * s + lift * (p.h + 6)));
        const r: Rect = { l: x - p.w / 2, t: y - p.h / 2, r: x + p.w / 2, b: y + p.h / 2 };
        if (!taken.some((o) => hit(r, o)) && !(clear && crosses(r, n))) { placed = r; px = x; py = y; }
      }
      if (placed) { drawn++; taken.push(placed); p.label.style.visibility = 'visible'; p.label.style.transform = `translate(${(px - p.w / 2).toFixed(1)}px, ${(py - p.h / 2).toFixed(1)}px)`; }
      else p.label.style.visibility = 'hidden';
    }
    if (drawn) drawnAt = now;
    if (reveal && now - reveal > 400) {
      reveal = 0;
      if (!drawn || offScreen) { graceUntil = now + 2200; void stage.resetView(reducedMotion()); } // the camera is on its way: the button holds
    }
  });

  bus.on('lang', paintText);
  paintText();
  tight.addEventListener('change', paintText);
  low.addEventListener('change', fold);
  if (app.config) refreshConfig();
  if (readHash().get('dims') === '1') set(true);
  return api;
}
