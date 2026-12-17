import { Vector3 } from 'three';
import { fmtValue } from '../format';
import { tv } from '../i18n';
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
/** Things on screen the labels must not cover. */
const AVOID = '.hs-dot, #hs-panel.open, #parts-panel, #controls, #top, #airflow-legend, #hover-label, #sheet, #tour, #story-card, #hint, #dims-caption';

interface Rect { l: number; t: number; r: number; b: number }
const hit = (a: Rect, b: Rect, pad = 4) => a.l < b.r + pad && a.r > b.l - pad && a.t < b.b + pad && a.b > b.t - pad;

/**
 * Dimension lines (measure overlay): engineering-style dimension lines drawn in screen space over the model (thin lines with
 * arrowheads, extension lines, a label at mid-span). Which dimensions exist, where they sit in the model and which real-machine
 * figure each one states (with its official source) all come from product.json `dimensions`. The 3D model is a generic one that
 * is not built to the real machine's scale, so the lines span the matching model feature and the label carries the REAL value;
 * a caption says so. The lines are off by default (`#dims=1`, key M, the toggle in the engine row), and they fade out while the model is
 * exploded (the anchor points belong to the assembled model) and during the story.
 */
export function installDimensions(app: App): DimensionsApi {
  const { product, stage, rig, bus } = app;
  const def = product.dimensions;
  const items = def?.items ?? [];
  const has = items.length > 0;
  let on = false;

  const api: DimensionsApi = { get has() { return has; }, get on() { return on; }, set, toggle() { set(!on); } };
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

  interface Item { def: (typeof items)[number]; ext: SVGPathElement; line: SVGPathElement; label: HTMLElement; a: Vector3; b: Vector3; q: Vector3; w: number; h: number }
  const parts: Item[] = items.map((d) => {
    const ext = document.createElementNS(SVG_NS, 'path'); ext.setAttribute('class', 'dim-ext');
    const line = document.createElementNS(SVG_NS, 'path'); line.setAttribute('class', 'dim-line');
    svg.append(ext, line);
    const label = document.createElement('div');
    label.className = 'dim-label';
    label.innerHTML = '<span class="dim-key"></span><span class="dim-val tabular"></span>';
    root.append(label);
    return { def: d, ext, line, label, a: new Vector3(...d.a), b: new Vector3(...d.b), q: new Vector3(...d.offset), w: 0, h: 0 };
  });

  const paintText = () => {
    for (const p of parts) {
      p.label.querySelector('.dim-key')!.textContent = t(p.def.label, app.lang);
      const val = fmtValue(p.def.value, app.lang, 'dot');
      p.label.querySelector('.dim-val')!.textContent = val;
      p.label.title = `${t(p.def.label, app.lang)}: ${val}. ${t(p.def.sourceLabel, app.lang)}. “${p.def.quote}”`;
      p.w = p.h = 0;
    }
    // the source sits in the caption, once per distinct document
    const src = new Map<string, string>();
    for (const p of parts) src.set(p.def.source, t(p.def.sourceLabel, app.lang));
    caption.replaceChildren(document.createTextNode(`${t(def.caption, app.lang)} `));
    for (const [url, label] of src) {
      const a = document.createElement('a');
      a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = label.replace(/, .*$/, '');
      caption.append(a, document.createTextNode(' '));
    }
    lbl.textContent = tv('dimsBtn', app.lang);
    btn.title = `${tv(on ? 'dimsOn' : 'dimsOff', app.lang)} (M)`;
    btn.setAttribute('aria-label', btn.title);
  };

  // the toggle lives in the engine row (the `G` panel above the bar, under regimes and section), not in the bar: the bar has no room
  // for another labelled tool without squeezing the explode slider
  const row = app.regimes.dock.querySelector<HTMLElement>('#dock-tools') ?? Object.assign(document.createElement('div'), { id: 'dock-tools', className: 'dock-row dock-tools' });
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.id = 'btn-dims';
  btn.className = 'dock-toggle';
  btn.dataset.key = 'M';
  btn.setAttribute('aria-pressed', 'false');
  const ic = document.createElementNS(SVG_NS, 'svg');
  ic.setAttribute('class', 'ic'); ic.setAttribute('viewBox', '0 0 24 24'); ic.setAttribute('aria-hidden', 'true'); ic.innerHTML = ICON;
  const lbl = document.createElement('span');
  lbl.className = 'lbl';
  btn.append(ic, lbl);
  row.prepend(btn);
  app.regimes.dock.append(row);
  btn.addEventListener('click', () => set(!on));

  function set(next: boolean) {
    if (!has || next === on) return;
    on = next;
    btn.setAttribute('aria-pressed', String(on));
    root.hidden = !on;
    caption.hidden = !on;
    if (!on) for (const p of parts) p.label.style.visibility = 'hidden';
    paintText();
    bus.emit('dims', on);
    app.url.writeHash();
  }

  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.key.toLowerCase() !== 'm') return;
    if ((e.target as HTMLElement).closest('input, textarea') || modeOf() === 'intro' || document.body.dataset.story === 'on') return;
    if (!document.getElementById('about')?.hidden) return;
    e.preventDefault();
    set(!on);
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
    if (!on) return;
    const gone = rig.explodeT > 0.002 || document.body.dataset.story === 'on' || modeOf() === 'intro';
    // fades out within the first 5 % of an explode: the anchors belong to the assembled model
    root.style.opacity = gone ? '0' : String(Math.max(0, 1 - rig.explodeT * 20));
    caption.style.opacity = root.style.opacity;
    if (gone) { root.style.visibility = 'hidden'; caption.style.visibility = 'hidden'; return; }
    root.style.visibility = caption.style.visibility = 'visible';
    collect(now);
    const taken: Rect[] = [...avoid];
    for (const p of parts) {
      tmpA.copy(p.a).add(p.q); tmpB.copy(p.b).add(p.q);
      const [ax, ay, okA] = scr(p.a), [bx, by, okB] = scr(p.b), [qax, qay, okQa] = scr(tmpA), [qbx, qby, okQb] = scr(tmpB);
      const dx = qbx - qax, dy = qby - qay, len = Math.hypot(dx, dy);
      const vis = okA && okB && okQa && okQb && len >= MIN_LEN;
      p.line.style.display = p.ext.style.display = vis ? '' : 'none';
      if (!vis) { p.label.style.visibility = 'hidden'; continue; }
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
      for (const s of SPOTS) {
        // a label that would cross the screen edge is pushed back inside (it still sits on its line, it only shifts along the edge)
        px = Math.min(innerWidth - 6 - p.w / 2, Math.max(6 + p.w / 2, qax + dx * s)); py = Math.min(innerHeight - 6 - p.h / 2, Math.max(6 + p.h / 2, qay + dy * s));
        const r: Rect = { l: px - p.w / 2, t: py - p.h / 2, r: px + p.w / 2, b: py + p.h / 2 };
        if (taken.some((o) => hit(r, o))) continue;
        placed = r; break;
      }
      if (placed) { taken.push(placed); p.label.style.visibility = 'visible'; p.label.style.transform = `translate(${(px - p.w / 2).toFixed(1)}px, ${(py - p.h / 2).toFixed(1)}px)`; }
      else p.label.style.visibility = 'hidden';
    }
  });

  bus.on('lang', paintText);
  paintText();
  if (readHash().get('dims') === '1') set(true);
  return api;
}
