import { fmtBytes, fmtNumber, fmtValue } from '../format';
import { applyI18n, tu, tv, tx, type UiKey } from '../i18n';
import { tn } from '../i18n2';
import { reducedMotion, softIn } from '../motion';
import { site } from '../site';
import { isMobile } from '../ui';
import { t, type Lang } from '../types';
import { productLabel } from './labels';
import type { App, TextApi } from './context';
import { $, base, pad2 } from './dom';

/** Everything that depends on the language: texts, button labels, the About modal, the tour bar, the language switch. */
export function installText(app: App): TextApi {
  const { product, rig, stage, hotspots, tour, bus } = app;
  const { body, slider, sliderOut, btnMotion, btnAirflow, btnReset, btnTour, btnExplode, tourEl } = app.el;

  const link = (href: string, text: string) => {
    const a = document.createElement('a');
    a.href = href; a.target = '_blank'; a.rel = 'noopener noreferrer';
    a.textContent = text;
    return a;
  };
  /** Header line under the title: "Model by <author> · <licence>", both linked; the free-text credit when no author is given. */
  const headerCredit = () => {
    const lang = app.lang;
    const c = product.credit;
    const frag = document.createDocumentFragment();
    if (c.title && c.author) {
      // attribution as published: "<title>" by <author> · <licence> (TR: "<title>" — <author>), the title linked to its source
      const title = `"${c.title}"`;
      frag.append(c.url ? link(c.url, title) : title, lang === 'tr' ? ` — ${c.author}` : ` by ${c.author}`);
      if (c.license) frag.append(' · ', link(c.license.url, c.license.name));
    } else if (c.author) {
      frag.append(`${tu('creditBy', lang)} `, c.url ? link(c.url, c.author) : c.author);
      if (c.license) frag.append(' · ', link(c.license.url, c.license.name));
    } else frag.append(t(c.text, lang));
    const e = c.environment;
    if (e && app.environment?.current === e.env) {
      // the scene credit is one piece: the line may wrap before it, never inside it
      const env = document.createElement('span');
      env.className = 'cr-env';
      env.append(link(e.url, `"${e.title}"`), lang === 'tr' ? ` — ${e.author} · ` : ` by ${e.author} · `, link(e.license.url, e.license.name));
      frag.append(' · ', env);
    }
    return frag;
  };

  /** Figures written at build time (dist/build-stats.json: bundle and model sizes); fetched when About is first opened. */
  interface BuildStats { jsGzip: number; modelBytes: number; modelBrotli: number; firstVisitBytes: number }
  let stats: BuildStats | null = null, statsAsked = false;
  const askStats = () => {
    if (statsAsked) return;
    statsAsked = true;
    fetch(`${base}build-stats.json`).then((r) => (r.ok ? r.json() : null)).then((j) => { if (j && typeof j.jsGzip === 'number') { stats = j as BuildStats; buildAbout(); } }).catch(() => {});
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

  const buildAbout = (opened = false) => {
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
      const dl = rows(a.performance.map((row) => {
        const dd = document.createElement('span');
        dd.className = 'tabular';
        if (row.live) dd.dataset.live = row.live;
        // why the drawn count is above the model's own triangles: a tooltip, so the section keeps no notes under it
        if (row.live === 'triangles') dd.title = tu('aboutDrawnNote', lang);
        dd.textContent = row.value !== undefined ? `${row.approx ? `${tu('aboutApprox', lang)} ` : ''}${fmtValue(row.value, lang)}` : row.stat ? statValue(row.stat) : liveValue(row.live);
        return [row.live ? `${t(row.label, lang)} · ${tu('live', lang)}` : t(row.label, lang), dd] as [string, Node];
      }));
      section(num(), tu('aboutPerf', lang), dl);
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

  const setLabel = (btn: HTMLElement, key: UiKey) => {
    // the run toggle is worded by the product (a pump "Runs", an engine "Plays")
    const text = key === 'play' || key === 'pause' ? productLabel(product, key, app.lang, tu(key, app.lang)) : tu(key, app.lang);
    const lbl = btn.querySelector('.lbl')!;
    const changed = lbl.textContent !== '' && lbl.textContent !== text;
    lbl.textContent = text;
    if (changed) softIn(lbl as HTMLElement);
    btn.title = btn.dataset.key ? `${text} (${btn.dataset.key})` : text;
  };

  const updateButtons = () => {
    const lang = app.lang;
    // the run toggle names the thing and its state ("Spin: on", a pump "Run: off"), so it never reads as an action that may or may not have happened
    {
      const text = `${productLabel(product, 'spin', lang, tn('spinName', lang))}: ${tn(rig.playing ? 'stateOn' : 'stateOff', lang)}`;
      const lbl = btnMotion.querySelector('.lbl')!;
      const changed = lbl.textContent !== '' && lbl.textContent !== text;
      lbl.textContent = text;
      if (changed) softIn(lbl as HTMLElement);
      btnMotion.title = `${text} (Space)`;
      btnMotion.setAttribute('aria-label', text);
    }
    btnMotion.setAttribute('aria-pressed', String(rig.playing));
    btnAirflow.setAttribute('aria-pressed', String(app.airflow.on));
    // the flow toggle is worded by the product ("Airflow" for an engine, "Water flow" for a pump)
    const flowName = product.flow?.label ? t(product.flow.label, lang) : '';
    if (flowName) {
      const lbl = btnAirflow.querySelector('.lbl');
      if (lbl && lbl.textContent !== flowName) lbl.textContent = flowName;
      btnAirflow.title = `${flowName} (${btnAirflow.dataset.key ?? 'A'})`;
    }
    // one guided tour (story chapter, then the parts): the button only shows that it is on
    const touring = tour.state !== 'idle' || app.story.active;
    const tl = btnTour.querySelector('.l-long'), ts = btnTour.querySelector('.l-short');
    if (tl && ts) { tl.textContent = tn('tourGuided', lang); ts.textContent = tn('tourShort', lang); }
    btnTour.title = `${tn('tourGuided', lang)} (T)`;
    btnTour.setAttribute('aria-label', tn('tourGuided', lang));
    btnTour.setAttribute('aria-pressed', String(touring));
    btnTour.dataset.touring = String(touring);
    const pct = Math.round(rig.explodeT * 100);
    const exOpen = rig.explodeGoal > 0.5;
    btnExplode.setAttribute('aria-pressed', String(exOpen));
    setLabel(btnExplode, isMobile() ? 'explode' : exOpen ? 'assemble' : 'explodeAll');
    sliderOut.textContent = lang === 'tr' ? `%${pct}` : `${pct}%`;
    slider.value = String(pct);
    slider.style.setProperty('--p', `${pct}%`);
    slider.setAttribute('aria-valuetext', sliderOut.textContent);
    btnReset.title = `${tu('reset', lang)} (R)`;
  };

  const buildLegend = () => {
    const host = $('airflow-legend');
    host.replaceChildren();
    const colors = product.flow?.colors ?? product.airflow?.colors ?? {};
    for (const item of product.flow?.legend ?? product.airflow?.legend ?? []) {
      const span = document.createElement('span');
      const dot = document.createElement('i');
      dot.style.background = colors[item.color] ?? '#888';
      span.append(dot, t(item.label, app.lang));
      host.appendChild(span);
    }
  };

  /** The one tour bar: Prev / "3 of 7 · Compressor" / Next / End. The story chapter ("How thrust is made") is the first of the chapters, the parts follow. */
  const renderTour = () => {
    const lang = app.lang;
    const story = app.story.active;
    // the guided tour is the story chapter (its six beats), then the six parts: "3 of 6" counts within the stop that is on
    const n = story ? app.story.length : tour.length;
    const at = story ? app.story.index : tour.index;
    tourEl.dataset.state = story ? 'active' : tour.state;
    const stepDef = tour.step && hotspots.defOf(tour.step.hotspot);
    const stepName = story ? productLabel(product, 'storyTitle', lang, tv('storyTitle', lang)) : stepDef ? t(stepDef.title, lang) : '';
    const count = tn('tourStepOf', lang, { n: at + 1, total: n });
    const stepChanged = $('tour-name').textContent !== stepName;
    $('tour-count').textContent = count;
    $('tour-paused-count').textContent = count;
    $('tour-name').textContent = stepName;
    if (stepChanged && stepName) { softIn($('tour-name')); softIn($('tour-count')); }
    // inside the story chapter the arrows step its beats; the first beat has nothing before it
    ($('tour-prev') as HTMLButtonElement).disabled = story ? app.story.index === 0 : at === 0 && !app.story.has;
    const last = !story && tour.index >= tour.length - 1;
    const next = $('tour-next');
    next.dataset.last = String(last);
    const nextKey: UiKey = last ? 'tourFinish' : 'tourNext';
    next.setAttribute('aria-label', tu(nextKey, lang));
    next.title = `${tu(nextKey, lang)} (→)`;
    ($('tour-prev')).title = `${tu('tourPrev', lang)} (←)`;
    $('tour-exit').title = `${tu('tourExit', lang)} (Esc)`;
    tourEl.setAttribute('aria-label', `${tu('tourLabel', lang)}: ${count} · ${stepName}`);
    tourEl.style.setProperty('--tour-p', String((at + 1) / Math.max(1, n)));
  };

  const introLine = (lang: Lang) => productLabel(product, 'introLine', lang, tu('introLine', lang));

  const setText = () => {
    const lang = app.lang;
    const title = t(product.title, lang), line = t(product.tagline, lang);
    const brand = product.brand?.name ?? '';
    const eyebrow = [site.name, tu('eyebrow', lang)].filter(Boolean).join('  ·  ');
    document.title = `${[site.name, tu('eyebrow', lang)].filter(Boolean).join(' ')} | ${tu('sampleLabel', lang)}: ${title}`;
    document.querySelector('meta[name="description"]')?.setAttribute('content', introLine(lang));
    document.querySelector('meta[property="og:title"]')?.setAttribute('content', document.title);
    document.querySelector('meta[property="og:description"]')?.setAttribute('content', introLine(lang));
    document.querySelector('meta[name="twitter:title"]')?.setAttribute('content', document.title);
    document.querySelector('meta[name="twitter:description"]')?.setAttribute('content', introLine(lang));
    document.querySelector('meta[property="og:locale"]')?.setAttribute('content', lang === 'tr' ? 'tr_TR' : 'en_US');
    ($('title').querySelector('.t-name') ?? $('title')).textContent = title; // the switcher makes the title a button around a .t-name span
    $('brand-name').textContent = brand;
    $('intro-eyebrow').textContent = eyebrow;
    $('intro-title').textContent = tu('introTitle', lang);
    $('intro-line').textContent = introLine(lang);
    $('intro-sample-label').textContent = tu('sampleLabel', lang);
    $('intro-sample-name').textContent = title;
    $('info-tagline').textContent = line;
    $('credit').replaceChildren(headerCredit());
    buildLegend();
    document.querySelectorAll<HTMLButtonElement>('.lang button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lang === lang)));
    updateButtons();
    renderTour();
    app.parts.buildLists();
    buildAbout();
    hotspots.lang = lang;
    hotspots.relabel();
    app.parts.restoreHighlight();
    bus.emit('lang', lang);
  };

  /**
   * Language switch: the switch itself answers at once (pressed state, <html lang>), the text fades out,
   * is swapped while invisible, and fades back in (CSS: body.lang-swap / body.lang-out, --lang-fade each way).
   */
  let langTimer = 0;
  const markLang = () => {
    document.documentElement.lang = app.lang;
    document.querySelectorAll<HTMLButtonElement>('.lang button').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.lang === app.lang)));
  };
  const switchLang = (next: Lang) => {
    if (next === app.lang && !langTimer) return;
    app.lang = next;
    markLang();
    app.url.writeHash();
    const swap = () => { applyI18n(app.lang); setText(); };
    clearTimeout(langTimer);
    if (reducedMotion() || body.dataset.state !== 'ready') { swap(); body.classList.remove('lang-swap', 'lang-out'); langTimer = 0; return; }
    const fadeMs = 450;
    body.style.setProperty('--lang-fade', `${fadeMs}ms`);
    body.classList.add('lang-swap', 'lang-out');
    langTimer = window.setTimeout(() => {
      swap();
      requestAnimationFrame(() => requestAnimationFrame(() => {
        body.classList.remove('lang-out');
        langTimer = window.setTimeout(() => { body.classList.remove('lang-swap'); langTimer = 0; }, fadeMs + 40);
      }));
    }, fadeMs + 30);
  };
  document.querySelectorAll<HTMLButtonElement>('.lang button').forEach((b) => b.addEventListener('click', () => switchLang(b.dataset.lang as Lang)));

  window.addEventListener('resize', updateButtons);

  if (product.credit.environment) bus.on('env', () => $('credit').replaceChildren(headerCredit()));
  return { setText, updateButtons, renderTour, buildAbout, switchLang };
}
