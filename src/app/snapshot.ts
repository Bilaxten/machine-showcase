import { tx } from '../i18n';
import { t } from '../types';
import type { App } from './context';

export interface SnapshotApi {
  /** Renders one frame and downloads the canvas as `<product>-<part or view>.png`; resolves to the file name. */
  save(): Promise<string | null>;
  /** The file name the next save would use. */
  fileName(): string;
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'view';

/**
 * "Save view as PNG": one frame is drawn into the canvas and copied straight away (the drawing buffer is not preserved between
 * frames), at the canvas's device resolution, onto the page's studio gradient (a transparent background in an embed that asked
 * for one). The bar tool is `P`; in an embed it shows only when the address asks for `png` in `tools`.
 */
export function installSnapshot(app: App): SnapshotApi {
  const { product, rig, stage } = app;

  const fileName = () => {
    const what = app.hotspots.openId ?? app.pinned ?? (rig.explodeT > 0.05 ? 'exploded' : rig.viewMode === 'normal' ? 'view' : rig.viewMode);
    return `${slug(product.id)}-${slug(what)}.png`;
  };

  /** The model's credit as one line for the image: the licence (CC BY) wants the title, the author, the licence and a note of changes. */
  const creditLine = (): string => {
    const c = product.credit, lang = app.lang;
    if (!(c.title && c.author)) return `${tx('snapModel', lang)}: ${t(c.text, lang)}`;
    const who = lang === 'tr' ? `"${c.title}", ${c.author}` : `"${c.title}" by ${c.author}`;
    return `${tx('snapModel', lang)}: ${who}${c.license ? ` · ${c.license.name}` : ''}${c.modified ? ` (${tx('snapModified', lang)})` : ''}`;
  };

  /** Draws the credit into the bottom-left corner, sized to the image and with a soft shadow so it reads on any background. */
  const drawCredit = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
    const px = Math.max(11, Math.round(w / 100));
    const mono = getComputedStyle(document.documentElement).getPropertyValue('--mono').trim() || 'ui-monospace, Menlo, Consolas, monospace';
    ctx.save();
    ctx.font = `500 ${px}px ${mono}`;
    ctx.textBaseline = 'alphabetic';
    let text = creditLine();
    const max = w - px * 3;
    while (ctx.measureText(text).width > max && text.length > 12) text = `${text.slice(0, -2).trimEnd()}…`; // a very narrow image: cut the end
    ctx.shadowColor = 'rgba(0,0,0,0.7)'; ctx.shadowBlur = px * 0.45;
    ctx.fillStyle = 'rgba(236,238,240,0.82)';
    ctx.fillText(text, px * 1.4, h - px * 1.2);
    ctx.restore();
  };

  /** A copy of the frame on the studio gradient (none in a transparent embed) with the credit line drawn in. */
  const flatten = (src: HTMLCanvasElement): HTMLCanvasElement => {
    const out = document.createElement('canvas');
    out.width = src.width; out.height = src.height;
    const ctx = out.getContext('2d')!;
    if (document.documentElement.dataset.embedBg !== 'transparent') {
      const css = getComputedStyle(document.documentElement);
      const c = (v: string) => css.getPropertyValue(v).trim() || '#1b1c1f';
      // the page's radial studio gradient (ellipse 90% 80% at 50% 38%)
      ctx.save();
      ctx.translate(out.width * 0.5, out.height * 0.38);
      ctx.scale(out.width * 0.9, out.height * 0.8);
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      g.addColorStop(0, c('--bg-2')); g.addColorStop(0.52, c('--bg-1')); g.addColorStop(1, c('--bg-0'));
      ctx.fillStyle = g;
      ctx.fillRect(-1.2, -1.2, 2.4, 2.4);
      ctx.restore();
    }
    ctx.drawImage(src, 0, 0);
    drawCredit(ctx, out.width, out.height);
    return out;
  };

  const save = async (): Promise<string | null> => {
    const canvas = stage.renderer.domElement;
    // draw and copy in the same task: the buffer is cleared once the frame has been shown
    stage.renderer.render(stage.scene, stage.camera);
    const blob = await new Promise<Blob | null>((res) => flatten(canvas).toBlob(res, 'image/png'));
    if (!blob) { app.cards.toast(tx('snapFailed', app.lang)); return null; }
    const name = fileName();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
    app.cards.toast(tx('snapSaved', app.lang));
    return name;
  };

  const btn = app.dock.add({
    id: 'png', key: 'P', order: 70,
    icon: '<rect x="3" y="6" width="18" height="13" rx="1"/><circle cx="12" cy="12.5" r="3.4"/><path d="M8.5 6l1.2-2.5h4.6L15.5 6"/>',
    label: { en: tx('snapLabel', 'en'), tr: tx('snapLabel', 'tr') },
    onClick: () => { void save(); },
  });

  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.key.toLowerCase() !== 'p') return;
    if ((e.target as HTMLElement).closest('input, textarea') || document.body.dataset.mode === 'intro' || document.body.dataset.story === 'on') return;
    if (!document.getElementById('about')?.hidden) return;
    e.preventDefault();
    void save();
  });

  // outside an embed the tool sits in the header next to Embed and About (the bar has no room for another button: the explode
  // slider keeps its 200 px, and the phone dock its nine tools); an embed keeps it in the bar, where `tools` can switch it off
  if (document.documentElement.dataset.embed !== '1') {
    document.querySelector('.top-actions')?.insertBefore(btn, document.getElementById('btn-embed'));
    // phones: the header has no room for it (the title block would wrap to more lines), so the same action sits in the engine row
    const row = Object.assign(document.createElement('div'), { id: 'dock-tools', className: 'dock-row dock-tools' });
    const alt = document.createElement('button');
    alt.type = 'button'; alt.id = 'btn-png-dock'; alt.className = 'dock-toggle';
    alt.innerHTML = `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${btn.querySelector('svg')!.innerHTML}</svg><span class="lbl"></span>`;
    alt.addEventListener('click', () => { void save(); });
    row.append(alt);
    app.regimes.dock.append(row);
    // phones: the sheet's Info tab (what is open before any card) carries the action as well, one tap from the bar, no panel to open first
    const sheetBtn = document.createElement('button');
    sheetBtn.type = 'button'; sheetBtn.id = 'btn-png-sheet'; sheetBtn.className = 'btn';
    sheetBtn.innerHTML = `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${btn.querySelector('svg')!.innerHTML}</svg><span class="lbl"></span>`;
    sheetBtn.addEventListener('click', () => { void save(); });
    document.getElementById('info-default')?.append(sheetBtn);
    const paint = () => { const l = tx('snapLabel', app.lang); alt.querySelector('.lbl')!.textContent = l; alt.title = `${l} (P)`; alt.setAttribute('aria-label', l); sheetBtn.querySelector('.lbl')!.textContent = l; };
    paint();
    app.bus.on('lang', paint);
  }

  return { save, fileName };
}
