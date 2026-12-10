import './style.css';
import { Sphere, Vector2, Vector3, Raycaster } from 'three';
import { applyI18n, tu, type UiKey } from './i18n';
import type { Airflow } from './airflow';
import { Hotspots } from './hotspots';
import { loadModel } from './loader';
import { Rig } from './rig';
import { Sheet } from './sheet';
import { Stage } from './stage';
import { Tour } from './tour';
import { Modal, Popover, isMobile, wireCollapsibles } from './ui';
import { isViewMode, t, type Lang, type Product, type ViewMode } from './types';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const base = import.meta.env.BASE_URL.endsWith('/') ? import.meta.env.BASE_URL : `${import.meta.env.BASE_URL}/`;
const pad2 = (n: number) => String(n).padStart(2, '0');

// ---- URL state: #hotspot=<id>&explode=60&tour=3&lang=tr ----------------------------------------
const readHash = () => new URLSearchParams(location.hash.replace(/^#/, ''));

type Mode = 'intro' | 'free' | 'tour';

/** Real progress bar: eased towards the true value, shown for a minimum time so it never flashes. */
class LoaderBar {
  private target = 0;
  private shown = 0;
  private done = false;
  private t0 = performance.now();
  private bar = $('progress');
  private fill = this.bar.firstElementChild as HTMLElement;
  private waiters: (() => void)[] = [];

  constructor() {
    const tick = () => {
      this.shown += (this.target - this.shown) * 0.16;
      if (this.target >= 1 && this.shown > 0.995) this.shown = 1;
      this.fill.style.transform = `scaleX(${this.shown.toFixed(4)})`;
      this.bar.setAttribute('aria-valuenow', String(Math.round(this.shown * 100)));
      if (this.shown >= 1 && performance.now() - this.t0 > 650) {
        this.done = true;
        this.waiters.forEach((w) => w());
        return;
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  set(f: number) { this.target = Math.max(this.target, Math.min(1, f)); }

  finish(): Promise<void> {
    this.target = 1;
    return this.done ? Promise.resolve() : new Promise((r) => this.waiters.push(r));
  }
}

async function boot() {
  const loader = new LoaderBar();
  const params = new URLSearchParams(location.search);
  let lang: Lang = readHash().get('lang') === 'tr' ? 'tr' : 'en';
  applyI18n(lang);

  const manifest = (await (await fetch(`${base}products/index.json`)).json()) as { default: string };
  const productId = params.get('product') ?? manifest.default;
  const product = (await (await fetch(`${base}products/${productId}/product.json`)).json()) as Product;
  product.id = productId;
  loader.set(0.12);
  const nameEl = $('loader-name');
  nameEl.textContent = product.brand?.name ?? t(product.title, lang);
  nameEl.classList.add('on');

  const stage = (() => {
    try { return new Stage($('stage'), product); } catch { return null; }
  })();
  if (!stage) { showError(tu('webglError', lang)); return; }
  loader.set(0.25);

  let root;
  try {
    root = await loadModel(product, base, stage.renderer, (f) => loader.set(0.25 + f * 0.65));
  } catch (err) {
    console.error(err);
    showError(tu('loadError', lang));
    return;
  }
  stage.scene.add(root);
  const rig = new Rig(root, product);
  stage.addGroundShadow();
  const restBall = rig.bounds().getBoundingSphere(new Sphere());

  const hotspots = new Hotspots(stage, rig, product);
  hotspots.radius = restBall.radius;
  const tour = new Tour(hotspots, rig, product);

  // ---- elements -----------------------------------------------------------------------------
  const body = document.body;
  const header = $('top'), controls = $('controls'), tourEl = $('tour'), introBody = document.querySelector<HTMLElement>('.intro-body')!;
  const partsPanel = $('parts-panel'), specsPanel = $('specs-panel');
  const slider = $<HTMLInputElement>('explode'), sliderOut = $('explode-out');
  const btnMotion = $('btn-motion'), btnGhost = $('btn-ghost'), btnCasing = $('btn-casing'), btnAirflow = $('btn-airflow'), btnReset = $('btn-reset'), btnTour = $('btn-tour'), btnHelp = $('btn-help');
  const modeOf = () => body.dataset.mode as Mode;

  const sheet = new Sheet($('sheet'), document.querySelector<HTMLElement>('.sheet-head')!, document.querySelector<HTMLElement>('.sheet-body')!);
  sheet.follow(controls, tourEl, $('hint'));
  sheet.show('parts');
  sheet.setOpen(false);

  // controls height feeds the CSS that stacks the tour bar and hint above it
  new ResizeObserver(() => document.documentElement.style.setProperty('--ctl-h', `${controls.offsetHeight}px`)).observe(controls);
  // the panes are tab panels on phones and plain side panels on desktop
  const syncRoles = () => document.querySelectorAll('.panel').forEach((p) => {
    if (isMobile()) p.setAttribute('role', 'tabpanel'); else p.removeAttribute('role');
  });
  syncRoles();
  window.addEventListener('resize', syncRoles);

  const help = new Popover($('help'), btnHelp);
  const about = new Modal($('about'));

  // ---- framing: tell the camera what the model looks like and how much room it has ----------
  const reframe = (first = false) => {
    const box = rig.bounds();
    stage.setBounds(box, first, rig.explodeT > 0.35);
    stage.updateShadow(box);
    stage.obstacles = product.parts
      .filter((p) => rig.parts.has(p.id) && !rig.seeThrough(p.id))
      .map((p) => { const s = rig.partSphere(p.id); return { c: s.center, r: s.radius }; });
  };

  const rect = (el: HTMLElement) => el.getBoundingClientRect();
  const updateInsets = () => {
    const w = innerWidth, h = innerHeight, mobile = isMobile(), mode = modeOf();
    let top = 0, bottom = 0, left = 0, right = 0;
    if (mode === 'intro') {
      top = 24;
      if (mobile) bottom = Math.max(0, h - rect(introBody).top + 8);
      else { left = Math.min(640, w * 0.46); bottom = 24; }
    } else {
      top = Math.max(0, rect(header).bottom + 4);
      // layout positions, not the animated ones: on phones the bar rides on the sheet while it moves
      const at = (el: HTMLElement) => rect(el).top - (parseFloat(getComputedStyle(el).translate.split(' ')[1] ?? '') || 0) - sheet.lift;
      let edge = mobile && mode === 'tour' ? Infinity : at(controls);
      if (tour.state !== 'idle') edge = Math.min(edge, at(tourEl));
      bottom = Math.max(0, h - edge + 8);
      if (!mobile && mode === 'free') {
        if (!partsPanel.classList.contains('collapsed')) left = rect(partsPanel).right + 8;
        if (!specsPanel.classList.contains('collapsed')) right = w - rect(specsPanel).left + 8;
      }
    }
    stage.setInsets({ top, right, bottom, left });
  };

  // ---- text ---------------------------------------------------------------------------------
  let pinned: string | null = null;
  const catButtons = new Map<string, HTMLButtonElement>(); // hotspot id -> category button
  const subButtons = new Map<string, HTMLButtonElement>(); // part id -> sub-item or plain item button
  const catItems = new Map<string, HTMLElement>(); // hotspot id -> category <li>
  const expanded = new Set<string>(); // hotspot ids of the categories that are open
  const hotspotOfPart = (partId: string) => product.hotspots.find((h) => h.part === partId);
  const keyOfPart = new Map<string, string>(); // part id -> hotspot id of the category that lists it
  const kidsOfKey = new Map<string, string[]>(); // hotspot id -> part ids listed under its category

  const setExpanded = (hsId: string, on: boolean) => {
    if (on) expanded.add(hsId); else expanded.delete(hsId);
    const li = catItems.get(hsId);
    if (!li) return;
    li.classList.toggle('open', on);
    li.querySelector('.cat-toggle')?.setAttribute('aria-expanded', String(on));
    li.querySelector('.sub-wrap')?.toggleAttribute('inert', !on);
  };

  /** Parts list: the numbered hotspot parts are categories, every other part is an indented sub-item of one. */
  const buildLists = () => {
    const list = $('part-list');
    list.replaceChildren();
    catButtons.clear(); subButtons.clear(); catItems.clear(); keyOfPart.clear(); kidsOfKey.clear();
    const has = (id: string) => rig.parts.has(id);
    const partDef = (id: string) => product.parts.find((p) => p.id === id);
    const listed = new Set<string>();
    const lit = (...ids: string[]) => rig.highlight(new Set(ids));
    const item = (cls: string, num: string | null, label: string, ids: string[], onClick: () => void) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = cls;
      if (num !== null) b.innerHTML = '<span class="n tabular"></span><span class="name"></span>';
      else b.innerHTML = '<span class="name"></span>';
      if (num !== null) b.querySelector('.n')!.textContent = num;
      b.querySelector('.name')!.textContent = label;
      b.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') lit(...ids); });
      b.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') restoreHighlight(); });
      b.addEventListener('click', onClick);
      return b;
    };
    // one row per category (product.categories) or, without them, one per hotspot with its `children`
    const rows = product.categories
      ? product.categories.map((c) => {
        const hs = product.hotspots.find((h) => h.id === c.hotspot);
        return { hs, title: c.name, num: c.n, kids: product.parts.filter((p) => p.category === c.n).map((p) => p.id) };
      })
      : product.hotspots.map((hs) => ({ hs, title: hs.title, num: hotspots.numberOf(hs.id), kids: hs.children ?? [] }));
    for (const { hs, title, num, kids: wanted } of rows) {
      const part = hs && partDef(hs.part);
      if (!hs || !part || !has(part.id) || num === 0) continue;
      listed.add(part.id);
      let kids = wanted.filter((id) => has(id) && partDef(id) && !partDef(id)!.unlisted);
      if (kids.length === 1 && kids[0] === part.id) kids = [];
      kidsOfKey.set(hs.id, kids);
      for (const id of kids) keyOfPart.set(id, hs.id);
      const li = document.createElement('li');
      li.className = 'cat';
      const row = document.createElement('div');
      row.className = 'cat-row';
      const main = item('cat-main', pad2(num), t(title, lang), [part.id, ...kids], () => selectPart(part.id));
      catButtons.set(hs.id, main);
      row.appendChild(main);
      li.appendChild(row);
      catItems.set(hs.id, li);
      if (kids.length) {
        const wrapId = `sub-${hs.id}`;
        const toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.className = 'cat-toggle';
        toggle.setAttribute('aria-controls', wrapId);
        toggle.setAttribute('aria-label', `${tu('expand', lang)}: ${t(title, lang)}`);
        toggle.innerHTML = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg><span class="count tabular"></span>';
        toggle.querySelector('.count')!.textContent = String(kids.length);
        toggle.addEventListener('click', () => setExpanded(hs.id, !expanded.has(hs.id)));
        row.appendChild(toggle);
        const wrap = document.createElement('div');
        wrap.className = 'sub-wrap';
        wrap.id = wrapId;
        const inner = document.createElement('div');
        inner.className = 'sub-inner';
        const ul = document.createElement('ul');
        ul.className = 'sub';
        for (const id of kids) {
          listed.add(id);
          const sli = document.createElement('li');
          const b = item('sub-btn', null, t(partDef(id)!.name, lang), [id], () => focusPart(id));
          subButtons.set(id, b);
          sli.appendChild(b);
          ul.appendChild(sli);
        }
        inner.appendChild(ul);
        wrap.appendChild(inner);
        li.appendChild(wrap);
      }
      list.appendChild(li);
      setExpanded(hs.id, expanded.has(hs.id));
    }
    // parts that no category lists keep a plain row of their own
    for (const p of product.parts) {
      if (!has(p.id) || listed.has(p.id) || p.unlisted) continue;
      const li = document.createElement('li');
      const b = item('cat-main', '·', t(p.name, lang), [p.id], () => focusPart(p.id));
      subButtons.set(p.id, b);
      li.appendChild(b);
      list.appendChild(li);
    }
    syncPartButtons();
    const specs = $('spec-list');
    specs.replaceChildren();
    for (const s of product.specs) {
      const row = document.createElement('div');
      const dt = document.createElement('dt'), dd = document.createElement('dd');
      dt.textContent = t(s.label, lang);
      dd.textContent = t(s.value, lang);
      row.append(dt, dd);
      specs.appendChild(row);
    }
  };

  const openPart = () => (hotspots.openId ? product.hotspots.find((h) => h.id === hotspots.openId)?.part : null) ?? pinned;
  const syncPartButtons = () => {
    const open = openPart();
    catButtons.forEach((b, hsId) => b.setAttribute('aria-pressed', String(hsId === hotspots.openId)));
    subButtons.forEach((b, pid) => b.setAttribute('aria-pressed', String(pid === open)));
  };
  const restoreHighlight = () => rig.highlight(new Set([openPart()].filter(Boolean) as string[]));

  /** Category click: open the part's information point (which flies the camera there). */
  const selectPart = (id: string) => {
    if (tour.state === 'active') tour.pause();
    const hs = hotspotOfPart(id);
    if (hs) { void hotspots.toggle(hs.id); return; }
    focusPart(id);
  };

  /** Sub-item click: focus that part with the camera (and pin its highlight), without an information point. */
  const focusPart = (id: string) => {
    if (tour.state === 'active') tour.pause();
    pinned = pinned === id && !hotspots.openId ? null : id;
    hotspots.close();
    // an inner part is hidden behind the casing: take the casing off so the focus shows it; a casing part comes back
    const def = rig.parts.get(id)?.def;
    if (pinned && def && rig.hasCasing) {
      if (def.casing && rig.viewMode === 'casingoff') rig.setViewMode('normal');
      else if (!def.casing && !def.ghost && rig.viewMode === 'normal') rig.setViewMode('casingoff');
    }
    const owner = keyOfPart.get(id);
    if (owner && pinned) setExpanded(owner, true);
    syncPartButtons();
    restoreHighlight();
    if (isMobile() && sheet.open) sheet.setOpen(false);
    if (pinned) {
      const s = rig.partSphere(id);
      void stage.focus(s.center, s.radius);
    }
  };
  hotspots.onHover = (partId) => { if (partId) rig.highlight(new Set([partId])); else restoreHighlight(); };

  const creditText = () => {
    const frag = document.createDocumentFragment();
    frag.append(`${tu('model', lang)}: `);
    if (product.credit.url) {
      const a = document.createElement('a');
      a.href = product.credit.url; a.target = '_blank'; a.rel = 'noopener noreferrer';
      a.textContent = t(product.credit.text, lang);
      frag.appendChild(a);
    } else frag.append(t(product.credit.text, lang));
    return frag;
  };

  const buildAbout = () => {
    const a = product.about ?? {};
    const host = $('about-body');
    host.replaceChildren();
    const section = (title: string, ...nodes: (Node | string)[]) => {
      const s = document.createElement('section');
      const h = document.createElement('h3');
      h.textContent = title;
      s.append(h, ...nodes);
      host.appendChild(s);
      return s;
    };
    const p = (text: string) => { const el = document.createElement('p'); el.textContent = text; return el; };
    section(tu('aboutWhat', lang), p(a.what ? t(a.what, lang) : tu('aboutWhatDefault', lang)));
    section(tu('aboutHow', lang), p(a.how ? t(a.how, lang) : tu('aboutHowDefault', lang)));
    if (a.performance?.length) {
      const dl = document.createElement('dl');
      dl.className = 'kv';
      for (const row of a.performance) {
        const div = document.createElement('div');
        const dt = document.createElement('dt'), dd = document.createElement('dd');
        dt.textContent = t(row.label, lang);
        dd.className = 'tabular';
        if (row.live) dd.dataset.live = row.live;
        dd.textContent = row.value !== undefined ? t(row.value, lang) : liveValue(row.live);
        div.append(dt, dd);
        dl.appendChild(div);
      }
      section(tu('aboutPerf', lang), dl);
    }
    section(tu('aboutModel', lang), p(a.model ? t(a.model, lang) : tu('modelFallback', lang)));
    if (a.stack?.length) {
      const ul = document.createElement('ul');
      ul.className = 'chips';
      for (const s of a.stack) { const li = document.createElement('li'); li.textContent = s; ul.appendChild(li); }
      section(tu('aboutStack', lang), ul);
    }
  };
  let firstFrameMs = 0;
  const liveValue = (live?: string) => {
    if (live === 'triangles') return stage.renderer.info.render.triangles.toLocaleString(lang === 'tr' ? 'tr-TR' : 'en-US');
    if (live === 'firstRender') return firstFrameMs ? `${(firstFrameMs / 1000).toFixed(1)} s` : '-';
    return '-';
  };

  const setLabel = (btn: HTMLElement, key: UiKey) => {
    const text = tu(key, lang);
    btn.querySelector('.lbl')!.textContent = text;
    btn.title = btn.dataset.key ? `${text} (${btn.dataset.key})` : text;
  };

  const updateButtons = () => {
    setLabel(btnMotion, rig.playing ? 'pause' : 'play');
    btnMotion.setAttribute('aria-pressed', String(rig.playing));
    btnGhost.setAttribute('aria-pressed', String(rig.viewMode === 'xray'));
    btnCasing.setAttribute('aria-pressed', String(rig.viewMode === 'casingoff'));
    btnAirflow.setAttribute('aria-pressed', String(airflowOn));
    setLabel(btnTour, tour.state === 'paused' ? 'tourResume' : 'tour');
    btnTour.setAttribute('aria-pressed', String(tour.state === 'active'));
    const pct = Math.round(rig.explodeT * 100);
    sliderOut.textContent = `${pct}%`;
    slider.value = String(pct);
    slider.style.setProperty('--p', `${pct}%`);
    slider.setAttribute('aria-valuetext', `${pct}%`);
    btnReset.title = `${tu('reset', lang)} (R)`;
  };

  const buildLegend = () => {
    const host = $('airflow-legend');
    host.replaceChildren();
    for (const item of product.airflow?.legend ?? []) {
      const span = document.createElement('span');
      const dot = document.createElement('i');
      dot.style.background = product.airflow!.colors[item.color] ?? '#888';
      span.append(dot, t(item.label, lang));
      host.appendChild(span);
    }
  };

  const setText = () => {
    const title = t(product.title, lang), line = t(product.tagline, lang);
    const brand = product.brand?.name ?? '';
    document.title = `${title} | ${tu('eyebrow', lang)}`;
    document.querySelector('meta[name="description"]')?.setAttribute('content', line);
    document.querySelector('meta[property="og:title"]')?.setAttribute('content', document.title);
    document.querySelector('meta[property="og:description"]')?.setAttribute('content', line);
    $('title').textContent = title;
    $('brand-name').textContent = brand;
    $('intro-eyebrow').textContent = [brand, tu('eyebrow', lang)].filter(Boolean).join('  ·  ');
    $('intro-title').textContent = title;
    $('intro-line').textContent = line;
    $('info-tagline').textContent = line;
    $('credit').replaceChildren(creditText());
    $('credit-info').replaceChildren(creditText());
    buildLegend();
    document.querySelectorAll<HTMLButtonElement>('.lang button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lang === lang)));
    updateButtons();
    renderTour();
    buildLists();
    buildAbout();
    hotspots.lang = lang;
    hotspots.relabel();
    restoreHighlight();
  };

  // ---- hash ---------------------------------------------------------------------------------
  let hashTimer = 0;
  const writeHash = () => {
    clearTimeout(hashTimer);
    hashTimer = window.setTimeout(() => {
      const p = new URLSearchParams();
      if (hotspots.openId) p.set('hotspot', hotspots.openId);
      const e = Math.round(rig.explodeT * 100);
      if (e > 0) p.set('explode', String(e));
      if (rig.viewMode !== 'normal') p.set('view', rig.viewMode);
      if (airflowOn) p.set('airflow', '1');
      if (tour.state === 'active') p.set('tour', String(tour.index + 1));
      if (lang !== 'en') p.set('lang', lang);
      const h = p.toString();
      history.replaceState(null, '', `${location.pathname}${location.search}${h ? `#${h}` : ''}`);
    }, 150);
  };

  // ---- airflow layer (lazy: its code and shaders load on the first toggle) ---------------------
  let airflow: Airflow | undefined;
  let airflowOn = false;
  let airflowLoad: Promise<void> | undefined;
  let airflowBeforeTour = false;
  const hasAirflow = !!product.airflow;
  /** Emphasis for an information point: the airflow step data of that hotspot (all lines at full strength without one). */
  const emphasize = (hotspotId: string | null | undefined) => {
    const step = hotspotId ? product.airflow?.steps?.find((x) => x.hotspot === hotspotId) : undefined;
    airflow?.setEmphasis(step?.emphasis, step?.focus);
  };
  const setAirflow = async (on: boolean) => {
    if (!hasAirflow || on === airflowOn && (!on || airflow)) return;
    airflowOn = on;
    body.dataset.airflow = on ? 'on' : 'off';
    $('airflow-legend').hidden = !on;
    // the lines only travel while the fan turns: switching the layer on starts the motion
    if (on && !rig.playing) rig.playing = true;
    updateButtons();
    writeHash();
    if (on && !airflow) {
      airflowLoad ??= import('./airflow').then(({ Airflow }) => {
        airflow = new Airflow(product.airflow!, rig, stage.renderer);
        stage.scene.add(airflow.group);
        airflow.setMode(rig.viewMode);
        emphasize(hotspots.openId);
      });
      await airflowLoad;
    }
    airflow?.setVisible(airflowOn);
    emphasize(hotspots.openId);
  };
  const toggleAirflow = () => { void setAirflow(!airflowOn); };
  btnAirflow.hidden = !hasAirflow;
  window.addEventListener('resize', () => airflow?.setSize());

  // ---- modes --------------------------------------------------------------------------------
  let hintTimer = 0;
  const hideHint = () => { clearTimeout(hintTimer); body.dataset.hint = 'off'; };
  const showHint = () => { body.dataset.hint = 'on'; clearTimeout(hintTimer); hintTimer = window.setTimeout(hideHint, 7000); };

  const setMode = (mode: Mode) => {
    if (modeOf() === mode) return;
    body.dataset.mode = mode;
    hotspots.visible = mode !== 'intro';
    stage.autoRotate = mode === 'intro';
    if (mode === 'intro') return;
    if (mode === 'tour') { hideHint(); partsPanel.dataset.hidden = specsPanel.dataset.hidden = 'true'; }
    else { delete partsPanel.dataset.hidden; delete specsPanel.dataset.hidden; }
    updateInsets();
  };

  const startExplore = () => {
    setMode('free');
    stage.homeActive = true;
    showHint();
  };

  const startTour = (from?: number, instant = false) => {
    if (modeOf() === 'intro') setMode('tour');
    if (tour.state === 'idle') airflowBeforeTour = airflowOn;
    stage.autoRotate = false;
    tour.start(from, instant);
  };

  /** Leave the tour and put the model back together. */
  const endTour = () => {
    tour.stop();
    hotspots.close();
    rig.setViewMode('normal');
    rig.setOverlay(false);
    rig.timeScale = 1;
    void rig.animateExplode(0);
    stage.homeActive = true;
    void stage.resetView();
  };

  const renderTour = () => {
    tourEl.dataset.state = tour.state;
    const n = tour.length;
    const last = tour.index >= n - 1;
    const stepDef = tour.step && hotspots.defOf(tour.step.hotspot);
    $('tour-count').textContent = `${tour.index + 1} / ${n}`;
    $('tour-paused-count').textContent = `${tour.index + 1} / ${n}`;
    $('tour-name').textContent = stepDef ? t(stepDef.title, lang) : '';
    ($('tour-prev') as HTMLButtonElement).disabled = tour.index === 0;
    const next = $('tour-next');
    next.dataset.last = String(last);
    const nextKey: UiKey = last ? 'tourFinish' : 'tourNext';
    next.setAttribute('aria-label', tu(nextKey, lang));
    next.title = `${tu(nextKey, lang)} (→)`;
    ($('tour-prev')).title = `${tu('tourPrev', lang)} (←)`;
    tourEl.style.setProperty('--tour-p', String((tour.index + 1) / Math.max(1, n)));
  };

  let tourWas = tour.state;
  tour.onStep = (step) => { if (step.airflow !== undefined) void setAirflow(step.airflow); };
  tour.onChange = () => {
    // a tour that turned the airflow on gives it back the way the visitor had it
    if (tourWas === 'active' && tour.state === 'idle' && airflowOn !== airflowBeforeTour) void setAirflow(airflowBeforeTour);
    tourWas = tour.state;
    if (tour.state === 'active') setMode('tour');
    else if (modeOf() === 'tour') setMode('free');
    renderTour();
    updateButtons();
    writeHash();
  };

  rig.onExplodeChange = () => { reframe(); updateButtons(); writeHash(); };
  rig.onViewModeChange = (m) => { airflow?.setMode(m); reframe(); updateButtons(); writeHash(); };
  hotspots.onChange = (id) => {
    updateButtons();
    writeHash();
    emphasize(id);
    body.dataset.hotspot = id ?? '';
    $('info-detail').hidden = !id;
    $('info-default').hidden = !!id;
    if (id && kidsOfKey.get(id)?.length) setExpanded(id, true);
    syncPartButtons();
    if (isMobile()) {
      if (id) sheet.show('info');
      else if (sheet.open && sheet.tab === 'info') sheet.setOpen(false);
    }
  };

  // ---- controls -----------------------------------------------------------------------------
  const toggleExplode = () => { void rig.animateExplode(rig.explodeT > 0.5 ? 0 : 1); };
  /** X-ray and casing off exclude each other: choosing one replaces the other, choosing it again goes back to normal. */
  const toggleView = (mode: ViewMode) => rig.setViewMode(rig.viewMode === mode ? 'normal' : mode);
  const toggleGhost = () => toggleView('xray');
  const toggleCasing = () => toggleView('casingoff');
  const toggleMotion = () => { rig.playing = !rig.playing; updateButtons(); };
  const resetView = () => { hotspots.close(); stage.resetView(); };

  slider.addEventListener('input', () => { rig.cancelExplode(); rig.setExplode(Number(slider.value) / 100); });
  btnMotion.addEventListener('click', toggleMotion);
  btnGhost.addEventListener('click', toggleGhost);
  btnCasing.addEventListener('click', toggleCasing);
  btnAirflow.addEventListener('click', toggleAirflow);
  btnReset.addEventListener('click', resetView);
  btnTour.addEventListener('click', () => { if (tour.state === 'active') endTour(); else startTour(); });
  btnMotion.hidden = !rig.hasAnimations;
  btnGhost.hidden = !rig.hasGhost;
  btnCasing.hidden = !rig.hasCasing;
  btnTour.hidden = tour.length === 0;
  $('btn-start-tour').hidden = tour.length === 0;
  controls.querySelector<HTMLElement>('.slider')!.hidden = !rig.hasExplode;

  $('btn-start-tour').addEventListener('click', () => startTour());
  $('btn-explore').addEventListener('click', startExplore);
  $('tour-prev').addEventListener('click', () => tour.prev());
  $('tour-next').addEventListener('click', () => tour.next());
  $('tour-exit').addEventListener('click', endTour);
  $('tour-resume').addEventListener('click', () => startTour());
  $('tour-dismiss').addEventListener('click', () => tour.stop());
  $('btn-about').addEventListener('click', () => { buildAbout(); about.open(); });
  $('btn-about-sheet').addEventListener('click', () => { buildAbout(); about.open(); });
  wireCollapsibles(updateInsets);

  document.querySelectorAll<HTMLButtonElement>('.lang button').forEach((b) => b.addEventListener('click', () => {
    lang = b.dataset.lang as Lang;
    applyI18n(lang);
    setText();
    writeHash();
  }));

  // ---- picking: tap on empty space closes, double click / double tap focuses a part ---------
  const canvas = stage.renderer.domElement;
  const ray = new Raycaster();
  const ndc = new Vector2();
  let down: { x: number; y: number; t: number; moved: boolean } | null = null;
  let lastTap: { x: number; y: number; t: number } | null = null;
  canvas.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, t: performance.now(), moved: false }; hideHint(); });
  canvas.addEventListener('pointermove', (e) => {
    if (!down || down.moved) return;
    if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) { down.moved = true; tour.pause(); }
  });
  canvas.addEventListener('wheel', () => { tour.pause(); hideHint(); }, { passive: true });
  canvas.addEventListener('pointerup', (e) => {
    if (!down) return;
    const moved = down.moved;
    const quick = performance.now() - down.t < 400;
    down = null;
    if (moved || !quick) return;
    // a clean tap on the canvas
    if (tour.state !== 'active') hotspots.close();
    if (isMobile() && sheet.open) sheet.setOpen(false);
    help.close();
    const now = performance.now();
    if (lastTap && now - lastTap.t < 320 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 24) {
      lastTap = null;
      tour.pause();
      ndc.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
      ray.setFromCamera(ndc, stage.camera);
      const hit = ray.intersectObjects(rig.pickables(), false)[0];
      const part = hit && rig.partOf(hit.object);
      if (part) { const s = rig.partSphere(part.def.id); void stage.focus(s.center, s.radius); }
      else void stage.resetView();
    } else lastTap = { x: e.clientX, y: e.clientY, t: now };
  });

  // ---- keyboard -----------------------------------------------------------------------------
  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const target = e.target as HTMLElement;
    const key = e.key;
    if (key === 'Escape') {
      if (help.isOpen) help.close(true);
      else if (about.isOpen) about.close();
      else if (tour.state === 'active') endTour();
      else if (hotspots.openId) hotspots.close();
      else if (isMobile() && sheet.open) sheet.setOpen(false);
      return;
    }
    if (about.isOpen || modeOf() === 'intro') return;
    const onControl = !!target.closest('button, input, a, [role="tab"]');
    if (key === ' ') { if (!onControl) { e.preventDefault(); toggleMotion(); } return; }
    if (key === 'ArrowRight' || key === 'ArrowLeft') {
      if (tour.state !== 'active' || target.closest('input, [role="tab"]')) return;
      e.preventDefault();
      if (key === 'ArrowRight') tour.next(); else tour.prev();
      return;
    }
    switch (key.toLowerCase()) {
      case 'e': if (rig.hasExplode) toggleExplode(); break;
      case 'x': if (rig.hasGhost) toggleGhost(); break;
      case 'c': if (rig.hasCasing) toggleCasing(); break;
      case 'a': if (hasAirflow) toggleAirflow(); break;
      case 'r': resetView(); break;
      case 't': if (tour.length) { if (tour.state === 'active') endTour(); else startTour(); } break;
      case '?': help.toggle(); break;
    }
  });

  // ---- deep links ---------------------------------------------------------------------------
  const applyHash = async (instant: boolean) => {
    const h = readHash();
    const wantLang: Lang = h.get('lang') === 'tr' ? 'tr' : 'en';
    if (wantLang !== lang) { lang = wantLang; applyI18n(lang); setText(); }
    const view = h.get('view');
    const wantView: ViewMode | undefined = isViewMode(view) ? view : undefined;
    if (wantView) rig.setViewMode(wantView, instant);
    if (h.has('airflow')) void setAirflow(h.get('airflow') === '1');
    const ex = Number(h.get('explode'));
    if (h.has('explode') && Number.isFinite(ex)) rig.setExplode(ex / 100);
    const tourStep = Number(h.get('tour'));
    if (h.has('tour') && tourStep >= 1 && tour.length) { startTour(tourStep - 1, instant); return; }
    const hs = h.get('hotspot');
    if (hs && hs !== hotspots.openId) await hotspots.open(hs, { instant, view: wantView, explode: h.has('explode') && Number.isFinite(ex) ? ex : undefined });
    else if (!hs && hotspots.openId) hotspots.close();
  };
  window.addEventListener('hashchange', () => { void applyHash(false); });

  // ---- go -----------------------------------------------------------------------------------
  const deep = readHash();
  const startFree = ['hotspot', 'explode', 'tour', 'view', 'airflow'].some((k) => deep.has(k));
  body.dataset.mode = startFree ? 'free' : 'intro';
  hotspots.visible = startFree;
  stage.autoRotate = !startFree;
  setText();
  updateInsets();
  reframe(true);
  void applyHash(true);
  if (startFree && !deep.has('tour')) showHint();

  let last = performance.now();
  const frame = (now: number) => {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    updateInsets();
    rig.update(dt);
    airflow?.update(dt);
    stage.render(dt);
    hotspots.update(now);
    if (!firstFrameMs) firstFrameMs = performance.now();
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  // first frame is on screen: finish the bar, then hand over from the loader to the intro
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  await loader.finish();
  body.dataset.state = 'ready';
  window.setTimeout(() => { $('loader').hidden = true; }, 900);

  // handle for tests and debugging
  const toScreen = (v: Vector3) => { const p = v.clone().project(stage.camera); return [(p.x * 0.5 + 0.5) * innerWidth, (-p.y * 0.5 + 0.5) * innerHeight]; };
  (window as unknown as Record<string, unknown>).__showcase = {
    get explode() { return rig.explodeT; },
    get lang() { return lang; },
    get mode() { return modeOf(); },
    get tour() { return { state: tour.state, index: tour.index, length: tour.length }; },
    get openHotspot() { return hotspots.openId; },
    get hotspotCount() { return hotspots.count; },
    get triangles() { return stage.renderer.info.render.triangles; },
    get playing() { return rig.playing; },
    get ghost() { return rig.ghostAlpha; },
    get viewMode() { return rig.viewMode; },
    /** Airflow layer: switched on, loaded, and its measured state (lines drawn, haze on, frame guard, CPU ms). */
    get airflow() { return { on: airflowOn, loaded: !!airflow, ...(airflow?.info ?? {}), legendVisible: !$('airflow-legend').hidden }; },
    get airflowLayer() { return airflow; },
    /** Visibility of every mesh of the parts flagged `casing`, and of all other meshes. */
    casingState() {
      const casing = product.parts.filter((p) => p.casing && rig.parts.has(p.id)).flatMap((p) => rig.parts.get(p.id)!.meshes);
      const other = rig.allMeshes.filter((m) => !casing.includes(m));
      return { casing: casing.length, casingHidden: casing.filter((m) => !m.visible).length, other: other.length, otherHidden: other.filter((m) => !m.visible).length };
    },
    /** Screen position (px) of every hotspot dot, and the world anchor of one hotspot. */
    dotPositions() { return Object.fromEntries(hotspots.ids().map((id) => { const w = hotspots.anchorOf(id)!; const [x, y] = toScreen(w); return [id, { x, y }]; })); },
    anchorWorld(id: string) { return hotspots.anchorOf(id)!.toArray(); },
    partEmissive(id: string) { const m = rig.parts.get(id)!.meshes[0].material as { emissiveIntensity?: number }; return m.emissiveIntensity ?? 0; },
    get insets() { return stage.insets; },
    /** A camera flight or an explode animation is still running. */
    get busy() { return stage.tweening || rig.exploding; },
    get sheetOpen() { return sheet.open; },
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
  };
}

function showError(msg: string) {
  const el = $('error');
  el.hidden = false;
  el.textContent = msg;
  $('progress').hidden = true;
}

boot().catch((err) => { console.error(err); showError(String(err?.message ?? err)); });
