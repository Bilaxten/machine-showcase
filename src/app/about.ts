import { fmtBytes, fmtNumber, fmtValue } from '../format';
import { tu, tx } from '../i18n';
import { t } from '../types';
import { productLabel } from './labels';
import type { App } from './context';
import { $, base, pad2 } from './dom';

/** Figures written at build time (dist/build-stats.json: bundle and model sizes); fetched when About is first opened. */
interface BuildStats { jsGzip: number; modelBytes: number; modelBrotli: number; firstVisitBytes: number }
let stats: BuildStats | null = null, statsAsked = false;

/** The About dialog's text, rebuilt whole (language, figures that arrived). */
export function buildAbout(app: App, opened = false): void {
  const { product, rig, stage } = app;
  const link = (href: string, text: string) => {
    const a = document.createElement('a');
    a.href = href; a.target = '_blank'; a.rel = 'noopener noreferrer';
    a.textContent = text;
    return a;
  };
  const askStats = () => {
    if (statsAsked) return;
    statsAsked = true;
    fetch(`${base}build-stats.json`).then((r) => (r.ok ? r.json() : null)).then((j) => { if (j && typeof j.jsGzip === 'number') { stats = j as BuildStats; build(); } }).catch(() => {});
  };
  const fill = (tpl: string, vars: Record<string, string>) => tpl.replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? '');
  /** Triangles and meshes counted in the loaded model itself (not a number typed into a file). */
  const geometry = () => {
    let tri = 0;
    for (const m of rig.allMeshes) { const g = m.geometry; tri += (g.index ? g.index.count : g.attributes.position.count) / 3; }
    return { tri: Math.round(tri), mesh: rig.allMeshes.length };
  };
  const liveValue = (live?: string) => {
    const lang = app.lang;
    if (live === 'triangles') return fmtNumber(stage.renderer.info.render.triangles, lang, 0);
    if (live === 'firstRender') return app.firstFrameMs ? `${fmtNumber(app.firstFrameMs / 1000, lang, 1)} ${tu('aboutSecond', lang)}` : '-';
    if (live === 'geometry') { const g = geometry(); return fill(tu('aboutGeometry', lang), { tri: fmtNumber(g.tri, lang, 0), mesh: fmtNumber(g.mesh, lang, 0) }); }
    return '-';
  };
  const statValue = (stat?: string) => {
    const lang = app.lang;
    if (!stats) return '-';
    if (stat === 'jsGzip') return fmtBytes(stats.jsGzip, lang);
    if (stat === 'firstVisit') return fmtBytes(stats.firstVisitBytes, lang);
    if (stat === 'model') return fill(tu('aboutModelFile', lang), { a: fmtBytes(stats.modelBytes, lang), b: fmtBytes(stats.modelBrotli, lang) });
    return '-';
  };

  const build = (opened = false) => {
    if (opened) askStats();
    const lang = app.lang;
    const a = product.about ?? {};
    const c = product.credit;
    const host = $('about-body');
    host.replaceChildren();
    const section = (num: string, title: string, ...nodes: (Node | string)[]) => {
      const s = document.createElement('section');
      const h = document.createElement('h3');
      const n = document.createElement('span');
      n.className = 'sec-n';
      n.textContent = num;
      h.append(n, title);
      s.append(h, ...nodes);
      host.appendChild(s);
      return s;
    };
    const p = (text: string) => { const el = document.createElement('p'); el.textContent = text; return el; };
    const rows = (items: [string, Node | string][]) => {
      const dl = document.createElement('dl');
      dl.className = 'kv';
      for (const [k, v] of items) {
        const div = document.createElement('div');
        const dt = document.createElement('dt'), dd = document.createElement('dd');
        dt.textContent = k;
        dd.append(v);
        div.append(dt, dd);
        dl.appendChild(div);
      }
      return dl;
    };
    let n = 0;
    const num = () => pad2(++n);
    section(num(), tu('aboutWhat', lang), p(productLabel(product, 'aboutWhat', lang, tu('aboutWhatText', lang))), ...(a.model ? [p(t(a.model, lang))] : []));
    // performance: the measured rows and the live ones (no notes under them)
    if (a.performance?.length) {
      // a size the build did not write (no build-stats.json on this server) has no row, never a dash
      const figures = a.performance.filter((row) => !row.stat || stats).map((row) => {
        const dd = document.createElement('span');
        dd.className = 'tabular';
        if (row.live) dd.dataset.live = row.live;
        // why the drawn count is above the model's own triangles: a tooltip, so the section keeps no notes under it
        if (row.live === 'triangles') dd.title = tu('aboutDrawnNote', lang);
        dd.textContent = row.value !== undefined ? `${row.approx ? `${tu('aboutApprox', lang)} ` : ''}${fmtValue(row.value, lang)}` : row.stat ? statValue(row.stat) : liveValue(row.live);
        return { dev: row.dev, row: [row.live ? `${t(row.label, lang)} · ${tu('live', lang)}` : t(row.label, lang), dd] as [string, Node] };
      });
      const sec = section(num(), tu('aboutPerf', lang), rows(figures.filter((x) => !x.dev).map((x) => x.row)));
      if (a.performanceNote) sec.append(p(t(a.performanceNote, lang)));
      // numbers a machine buyer has no use for, in one line for those who do
      const dev = figures.filter((x) => x.dev);
      if (dev.length) {
        const line = p(`${tu('aboutDev', lang)}: `);
        line.className = 'about-dev';
        dev.forEach((x, i) => line.append(`${i ? ' · ' : ''}${x.row[0]}: `, x.row[1]));
        sec.append(line);
      }
    }
    if (a.stack?.length) {
      const ul = document.createElement('ul');
      ul.className = 'chips';
      for (const s of a.stack) { const li = document.createElement('li'); li.textContent = s; ul.appendChild(li); }
      section(num(), tu('aboutStack', lang), ul);
    }
    // credits: read from product.json `credit`; the source is a real hyperlink
    const credit: [string, Node | string][] = [];
    if (c.title || c.author) {
      const title = c.title ? `"${c.title}"` : t(c.text, lang);
      const src = document.createDocumentFragment();
      src.append(c.url && c.title ? link(c.url, title) : title);
      if (c.titleNote) src.append(` (${t(c.titleNote, lang)})`);
      credit.push([tu('creditSource', lang), src]);
      if (c.author) credit.push([tu('creditBy', lang).replace(/:$/, ''), c.author]);
      if (c.license) credit.push([tu('creditLicense', lang), link(c.license.url, c.license.name)]);
      if (c.modified) credit.push([tu('creditChanges', lang), t(c.modified, lang)]);
      if (c.environment) {
        const e = c.environment, fig = document.createDocumentFragment();
        fig.append(link(e.url, `"${e.title}"`), lang === 'tr' ? ` — ${e.author}, ` : ` by ${e.author}, `, link(e.license.url, e.license.name));
        if (e.modified) fig.append(`. ${t(e.modified, lang)}.`);
        credit.push([tu('creditScene', lang), fig]);
      }
      if (product.ar) credit.push([tx('arAbout', lang), t(product.ar.note, lang)]);
      section(num(), tu('aboutCredits', lang), rows(credit));
    } else if (!c.environment) {
      const text = p('');
      text.append(c.url ? link(c.url, t(c.text, lang)) : t(c.text, lang));
      section(num(), tu('aboutCredits', lang), text);
    }
    if (c.environment && !(c.title || c.author)) {
      const e = c.environment, line = p('');
      line.append(t(c.text, lang), ' · ', link(e.url, `"${e.title}"`), lang === 'tr' ? ` — ${e.author}, ` : ` by ${e.author}, `, link(e.license.url, e.license.name));
      if (e.modified) line.append(', ', t(e.modified, lang));
      section(num(), tu('aboutCredits', lang), line);
    }
    // a quiet way to the sales page (overview/, next to this page)
    const more = p('');
    const ml = document.createElement('a');
    ml.href = `${new URL('overview/', new URL(base, document.baseURI)).href}#lang=${lang}`;
    ml.textContent = tu('aboutProduct', lang);
    more.className = 'about-more';
    more.append(ml);
    host.appendChild(more);
  };
  build(opened);
}
