import './style.css';
import { Sphere, Vector2, Vector3, Raycaster } from 'three';
import { applyI18n, tu, type UiKey } from './i18n';
import type { Airflow } from './airflow';
import { Hotspots } from './hotspots';
import { reducedMotion, softIn } from './motion';
import { loadModel, warmLoader, type Early } from './loader';
import { Rig } from './rig';
import { Sheet } from './sheet';
import { Stage } from './stage';
import { Tour } from './tour';
import { Modal, Popover, isMobile, wireCollapsibles } from './ui';
import { site } from './site';
import { isViewMode, t, type Lang, type Product, type ViewMode } from './types';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const base = import.meta.env.BASE_URL.endsWith('/') ? import.meta.env.BASE_URL : `${import.meta.env.BASE_URL}/`;
const pad2 = (n: number) => String(n).padStart(2, '0');

// ---- URL state: #hotspot=<id>&explode=60&tour=3&lang=tr ----------------------------------------
const readHash = () => new URLSearchParams(location.hash.replace(/^#/, ''));

type Mode = 'intro' | 'free' | 'tour';

/** Progress bar: follows the real download (a short CSS transition smooths it); it never holds the loader back. */
class LoaderBar {
  private target = 0;
  private bar = $('progress');
  private fill = this.bar.firstElementChild as HTMLElement;

  set(f: number) {
    this.target = Math.max(this.target, Math.min(1, f));
    this.fill.style.transform = `scaleX(${this.target.toFixed(4)})`;
    this.bar.setAttribute('aria-valuenow', String(Math.round(this.target * 100)));
  }

  finish() { this.set(1); }
}

async function boot() {
  const loader = new LoaderBar();
  const params = new URLSearchParams(location.search);
  // ?film=1: recording mode (no model-credit line in the header, no hover highlight or label on parts); everything else is unchanged
  const film = params.get('film') === '1';
  document.documentElement.dataset.film = film ? '1' : '0';
  let lang: Lang = readHash().get('lang') === 'tr' ? 'tr' : 'en';
  applyI18n(lang);

  warmLoader();
  // index.html already started index.json -> product.json -> model.glb; fall back to plain fetches if that failed
  const earlyAll = (window as unknown as { __early?: Early }).__early;
  const early = earlyAll && earlyAll.base === new URL(base, document.baseURI).href ? earlyAll : undefined;
  let productId = early?.id;
  let product = (await early?.product?.catch(() => undefined)) as Product | undefined;
  productId = early?.id;
  if (!product || !productId) {
    const manifest = (await (await fetch(`${base}products/index.json`)).json()) as { default: string };
    productId = params.get('product') ?? manifest.default;
    product = (await (await fetch(`${base}products/${productId}/product.json`)).json()) as Product;
  }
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
    root = await loadModel(product, base, stage.renderer, (f) => loader.set(0.25 + f * 0.65), early);
  } catch (err) {
    console.error(err);
    showError(tu('loadError', lang));
    return;
  }
  stage.scene.add(root);
  const rig = new Rig(root, product);
  stage.addGroundShadow();
  await stage.precompile();
  const restBall = rig.bounds().getBoundingSphere(new Sphere());

  {
    // the closest the camera may come adapts to the smallest part of this product
    const smallest = Math.min(...product.parts.filter((p) => rig.parts.has(p.id)).map((p) => rig.partSphere(p.id).radius));
    if (Number.isFinite(smallest)) stage.setMinDistance(Math.min(stage.controls.minDistance, Math.max(0.4, smallest * 1.8)));
  }
  const hotspots = new Hotspots(stage, rig, product);
  hotspots.radius = restBall.radius;
  hotspots.modelRect = () => modelRectNow();
  const tour = new Tour(hotspots, rig, product);
  /** Screen rectangle (px) of the model's projected bounding box. */
  const modelRectNow = () => {
    const b = rig.bounds();
    let l = Infinity, t = Infinity, r = -Infinity, bt = -Infinity;
    const v = new Vector3();
    for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) {
      v.set(x, y, z).project(stage.camera);
      const sx = (v.x * 0.5 + 0.5) * innerWidth, sy = (-v.y * 0.5 + 0.5) * innerHeight;
      l = Math.min(l, sx); r = Math.max(r, sx); t = Math.min(t, sy); bt = Math.max(bt, sy);
    }
    return { l, t, r, b: bt };
  };

  // ---- elements -----------------------------------------------------------------------------
  const body = document.body;
  const header = $('top'), controls = $('controls'), tourEl = $('tour'), introBody = document.querySelector<HTMLElement>('.intro-body')!;
  const partsPanel = $('parts-panel');
  const slider = $<HTMLInputElement>('explode'), sliderOut = $('explode-out');
  const btnMotion = $('btn-motion'), btnView = $('btn-view'), btnAirflow = $('btn-airflow'), btnReset = $('btn-reset'), btnTour = $('btn-tour'), btnHelp = $('btn-help'), btnExplode = $('btn-explode');
  const modeOf = () => body.dataset.mode as Mode;

  const sheet = new Sheet($('sheet'), document.querySelector<HTMLElement>('.sheet-head')!, document.querySelector<HTMLElement>('.sheet-body')!);
  sheet.follow(controls, tourEl, $('hint'));
  sheet.show('parts');
  sheet.setOpen(false);
  // the sheet is short: a category opened earlier (a hotspot, a tapped part) would push the last rows out, so every opening of the parts tab starts with all six rows showing
  sheet.onShow = (tab, fresh) => { if (tab === 'parts' && fresh) for (const id of [...expanded]) setExpanded(id, false); };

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
  /** `explodeChanged`: only a change of the explode amount may pull a zoomed-in camera back out; a view-mode switch or a resize never does. */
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
      if (mobile) bottom = Math.max(0, h - rect(introBody).top + 8);
      else { left = Math.min(640, w * 0.46); bottom = 24; }
    } else {
      top = Math.max(0, rect(header).bottom + 4) + (mobile ? 0 : hotspots.reserve);
      // layout positions, not the animated ones (offsetTop ignores transform and translate: the bar sliding in after
      // Inspect must not change the framing the glide planned); on phones the bar rides on the sheet while it moves
      const at = (el: HTMLElement) => el.offsetTop - sheet.lift;
      let edge = mobile && mode === 'tour' ? Infinity : at(controls);
      if (tour.state !== 'idle') edge = Math.min(edge, at(tourEl));
      bottom = Math.max(0, h - edge + 8);
      if (!mobile && mode === 'free') {
        if (!partsPanel.classList.contains('collapsed')) left = partsPanel.offsetLeft + partsPanel.offsetWidth + 8;
      }
    }
    // the side panel ends above the control bar and scrolls inside (a short landscape phone leaves little room)
    partsPanel.style.setProperty('--panel-max', mobile ? '' : `${Math.max(120, controls.offsetTop - 12 - partsPanel.offsetTop)}px`);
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
        toggle.setAttribute('aria-expanded', 'false');
        toggle.innerHTML = '<span class="box" aria-hidden="true"><svg class="ic" viewBox="0 0 24 24"><path d="M6 12h12"/><path class="v" d="M12 6v12"/></svg></span>';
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
  };

  const openPart = () => (hotspots.openId ? product.hotspots.find((h) => h.id === hotspots.openId)?.part : null) ?? pinned;
  const syncPartButtons = () => {
    const open = openPart();
    catButtons.forEach((b, hsId) => b.setAttribute('aria-pressed', String(hsId === hotspots.openId)));
    subButtons.forEach((b, pid) => b.setAttribute('aria-pressed', String(pid === open)));
  };
  const restoreHighlight = (ease = false) => rig.highlight(new Set([openPart()].filter(Boolean) as string[]), { ease });

  /** Category click: open the part's information point (which flies the camera there). */
  const selectPart = (id: string) => {
    if (tour.state === 'active') tour.pause();
    const hs = hotspotOfPart(id);
    if (hs) { void hotspots.toggle(hs.id); return; }
    focusPart(id);
  };

  /** The category a part belongs to: the one whose hotspot is that part, or the one that lists it. */
  const categoryOf = (partId: string) => hotspotOfPart(partId)?.id ?? keyOfPart.get(partId);
  /** A click on a part of the model does what a click on its category row does. */
  const pickCategory = (partId: string) => {
    const cat = categoryOf(partId);
    if (cat && hotspots.openId === cat) return; // already showing it (a running tour): do not toggle it shut
    (catButtons.get(cat ?? '') ?? subButtons.get(partId))?.click();
  };
  let clickTimer = 0;
  /** Part the last double-click / double-tap landed on (read by the camera check). */
  let lastDouble: string | null = null;

  /**
   * The authored camera pose for a part, at the explode amount it shows now: a sub-item's own pose, else its category's
   * (the hotspot's), moved with that part. Undefined: nothing authored, the camera stays.
   */
  const poseOfPart = (id: string) => {
    const own = hotspotOfPart(id) ? undefined : rig.parts.get(id)?.def.view;
    if (own) return hotspots.poseAt(own, id, rig.explodeT);
    const hs = product.hotspots.find((h) => h.id === categoryOf(id));
    return hs?.view ? hotspots.poseAt(hs.view, hs.part, rig.explodeT) : undefined;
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
    const pose = pinned ? poseOfPart(id) : undefined;
    if (pose) void stage.focusView(pose);
  };
  hotspots.autoExplode = params.get('noautoexplode') !== '1';
  hotspots.onHover = (partId) => { if (film) return; if (partId) rig.highlight(new Set([partId]), { ease: true, soft: true }); else restoreHighlight(true); };

  const link = (href: string, text: string) => {
    const a = document.createElement('a');
    a.href = href; a.target = '_blank'; a.rel = 'noopener noreferrer';
    a.textContent = text;
    return a;
  };
  /** Header line under the title: "Model by <author> · <licence>", both linked; the free-text credit when no author is given. */
  const headerCredit = () => {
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
    return frag;
  };

  const buildAbout = () => {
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
    section(num(), tu('aboutWhat', lang), p(tu('aboutWhatText', lang)));
    // performance: the measured rows and the live ones (no notes under them)
    if (a.performance?.length) {
      const dl = rows(a.performance.map((row) => {
        const dd = document.createElement('span');
        dd.className = 'tabular';
        if (row.live) dd.dataset.live = row.live;
        dd.textContent = row.value !== undefined ? t(row.value, lang) : liveValue(row.live);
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
      credit.push([tu('creditSource', lang), c.url && c.title ? link(c.url, title) : title]);
      if (c.author) credit.push([tu('creditBy', lang).replace(/:$/, ''), c.author]);
      if (c.license) credit.push([tu('creditLicense', lang), link(c.license.url, c.license.name)]);
      if (c.modified) credit.push([tu('creditChanges', lang), t(c.modified, lang)]);
      section(num(), tu('aboutCredits', lang), rows(credit));
    } else {
      const text = p('');
      text.append(c.url ? link(c.url, t(c.text, lang)) : t(c.text, lang));
      section(num(), tu('aboutCredits', lang), text);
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
    const lbl = btn.querySelector('.lbl')!;
    const changed = lbl.textContent !== '' && lbl.textContent !== text;
    lbl.textContent = text;
    if (changed) softIn(lbl as HTMLElement);
    btn.title = btn.dataset.key ? `${text} (${btn.dataset.key})` : text;
  };

  const updateButtons = () => {
    setLabel(btnMotion, rig.playing ? 'pause' : 'play');
    btnMotion.setAttribute('aria-pressed', String(rig.playing));
    const vk: UiKey = rig.viewMode === 'xray' ? 'viewXray' : rig.viewMode === 'casingoff' ? 'viewCasingoff' : 'viewFull';
    setLabel(btnView, vk);
    btnView.dataset.view = rig.viewMode;
    btnView.setAttribute('aria-label', `${tu('viewLabel', lang)}: ${tu(vk, lang)}`);
    btnAirflow.setAttribute('aria-pressed', String(airflowOn));
    const touring = tour.state !== 'idle';
    setLabel(btnTour, touring ? 'tourReset' : 'tour');
    btnTour.dataset.touring = String(touring);
    const pct = Math.round(rig.explodeT * 100);
    const exOpen = rig.explodeGoal > 0.5;
    btnExplode.setAttribute('aria-pressed', String(exOpen));
    setLabel(btnExplode, exOpen ? 'assemble' : 'explodeAll');
    sliderOut.textContent = lang === 'tr' ? `%${pct}` : `${pct}%`;
    slider.value = String(pct);
    slider.style.setProperty('--p', `${pct}%`);
    slider.setAttribute('aria-valuetext', sliderOut.textContent);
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
    const eyebrow = [site.name, tu('eyebrow', lang)].filter(Boolean).join('  ·  ');
    document.title = `${[site.name, tu('eyebrow', lang)].filter(Boolean).join(' ')} | ${tu('sampleLabel', lang)}: ${title}`;
    document.querySelector('meta[name="description"]')?.setAttribute('content', tu('introLine', lang));
    document.querySelector('meta[property="og:title"]')?.setAttribute('content', document.title);
    document.querySelector('meta[property="og:description"]')?.setAttribute('content', tu('introLine', lang));
    $('title').textContent = title;
    $('brand-name').textContent = brand;
    $('intro-eyebrow').textContent = eyebrow;
    $('intro-title').textContent = tu('introTitle', lang);
    $('intro-line').textContent = tu('introLine', lang);
    $('intro-sample-label').textContent = tu('sampleLabel', lang);
    $('intro-sample-name').textContent = title;
    $('info-tagline').textContent = line;
    $('credit').replaceChildren(headerCredit());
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
      // the intro only carries the language: the viewer state (view, airflow) is not chosen yet, and writing it here
      // made Inspect read `airflow=0` as the visitor's choice and open without the default airflow
      if (modeOf() === 'intro') {
        if (lang !== 'en') p.set('lang', lang);
        const h = p.toString();
        history.replaceState(null, '', `${location.pathname}${location.search}${h ? `#${h}` : ''}`);
        return;
      }
      if (hotspots.openId) p.set('hotspot', hotspots.openId);
      const e = Math.round(rig.explodeT * 100);
      if (e > 0) p.set('explode', String(e));
      // view and airflow only when they differ from how the viewer opens (product.json start, airflow.default)
      if (rig.viewMode !== startView()) p.set('view', rig.viewMode);
      if (airflowOn !== airflowDefault) p.set('airflow', airflowOn ? '1' : '0');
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
  /** The product wants the airflow layer on when the viewer opens (product.json `airflow.default`). */
  const airflowDefault = !!product.airflow?.default;
  /** Viewer opened: the default airflow, unless the link says otherwise (`#airflow=0`). Lazy chunk, after the first frame. */
  const openAirflow = () => { if (airflowDefault && !readHash().has('airflow')) void setAirflow(true); };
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
    openAirflow();
    if (mode === 'tour') { hideHint(); partsPanel.dataset.hidden = 'true'; }
    else { delete partsPanel.dataset.hidden; }
    updateInsets();
  };

  /**
   * The state the viewer opens in (product.json `start`, airflow.default): explode 0, the part motion playing, the view
   * mode, the airflow layer on, no tour, the parts panel open. The language is the one chosen on the intro screen.
   */
  const startView = (): ViewMode => { const v = product.start?.view; return v && viewModes.includes(v) ? v : 'normal'; };
  const applyStart = (instant = false) => {
    const st = product.start ?? {};
    if (tour.state !== 'idle') tour.stop();
    rig.cancelExplode();
    if (rig.explodeT !== 0) rig.setExplode(0);
    if (st.play !== undefined && rig.hasAnimations) rig.playing = st.play;
    if (rig.viewMode !== startView()) rig.setViewMode(startView(), instant);
    if (partsPanel.classList.contains('collapsed')) {
      partsPanel.classList.remove('collapsed');
      partsPanel.querySelector('.collapse')?.setAttribute('aria-expanded', 'true');
    }
    if (isMobile() && sheet.open) sheet.setOpen(false);
    updateButtons();
  };
  /** Inspect: open the viewer and glide from wherever the intro's turntable is to the authored default pose (one move). */
  const startExplore = () => {
    applyStart();
    setMode('free');
    void stage.resetView();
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
    const stepName = stepDef ? t(stepDef.title, lang) : '';
    const stepChanged = $('tour-name').textContent !== stepName;
    $('tour-count').textContent = `${tour.index + 1} / ${n}`;
    $('tour-paused-count').textContent = `${tour.index + 1} / ${n}`;
    $('tour-name').textContent = stepName;
    if (stepChanged && stepName) { softIn($('tour-name')); softIn($('tour-count')); }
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

  rig.onExplodeChange = (t) => { stage.explodeFrame(t); reframe(); updateButtons(); writeHash(); };
  rig.onViewModeChange = (m) => { airflow?.setMode(m); reframe(); updateButtons(); writeHash(); };
  hotspots.onChange = (id) => {
    updateButtons();
    writeHash();
    emphasize(id);
    body.dataset.hotspot = id ?? '';
    const wasHidden = $('info-detail').hidden;
    $('info-detail').hidden = !id;
    if (id) softIn($('info-detail'), wasHidden ? 220 : 160);
    $('info-default').hidden = !!id;
    if (id && kidsOfKey.get(id)?.length) setExpanded(id, true);
    syncPartButtons();
    if (isMobile()) {
      if (id) sheet.show('info');
      else if (sheet.open && sheet.tab === 'info') sheet.setOpen(false);
    }
  };

  // ---- controls -----------------------------------------------------------------------------
  /** The explode button and the E key: play the full open (or the full close) through the same animation. */
  const toggleExplode = () => {
    void rig.animateExplode(rig.explodeGoal > 0.5 ? 0 : 1);
    updateButtons();
  };
  /** One view-mode control: Full -> X-ray -> Casing off -> Full (only the modes this product has). */
  const viewModes = (['normal', 'xray', 'casingoff'] as ViewMode[]).filter((m) => m === 'normal' || (m === 'xray' ? rig.hasGhost : rig.hasCasing));
  const cycleView = () => rig.setViewMode(viewModes[(viewModes.indexOf(rig.viewMode) + 1) % viewModes.length]);
  const toggleMotion = () => { rig.playing = !rig.playing; updateButtons(); };
  /** One tour control: starts the tour; while a tour is open (running or paused) it restarts it at step 1. The popup's End tour closes it. */
  const toggleTour = () => { if (tour.state === 'idle') startTour(); else startTour(0); };
  /** Reset: back to exactly the state Inspect opens in (view mode, airflow, explode 0, motion, default pose, nothing open, no tour). */
  const resetView = () => {
    pinned = null;
    hotspots.close();
    applyStart();
    if (hasAirflow) void setAirflow(airflowDefault);
    syncPartButtons();
    restoreHighlight();
    void stage.resetView();
  };

  slider.addEventListener('input', () => { rig.cancelExplode(); rig.setExplode(Number(slider.value) / 100); });
  btnExplode.addEventListener('click', toggleExplode);
  btnMotion.addEventListener('click', toggleMotion);
  btnView.addEventListener('click', cycleView);
  btnAirflow.addEventListener('click', toggleAirflow);
  btnReset.addEventListener('click', resetView);
  btnTour.addEventListener('click', toggleTour);
  btnMotion.hidden = !rig.hasAnimations;
  btnView.hidden = viewModes.length < 2;
  btnTour.hidden = tour.length === 0;
  controls.querySelector<HTMLElement>('.explode-group')!.hidden = !rig.hasExplode;

  $('btn-inspect').addEventListener('click', startExplore);
  $('tour-prev').addEventListener('click', () => tour.prev());
  $('tour-next').addEventListener('click', () => tour.next());
  $('tour-exit').addEventListener('click', endTour);
  $('tour-resume').addEventListener('click', () => startTour());
  $('tour-dismiss').addEventListener('click', () => tour.stop());
  $('btn-about').addEventListener('click', () => { buildAbout(); about.open(); });
  $('btn-about-sheet').addEventListener('click', () => { buildAbout(); about.open(); });
  wireCollapsibles(updateInsets);

  /**
   * Language switch: the switch itself answers at once (pressed state, <html lang>), the text fades out,
   * is swapped while invisible, and fades back in (CSS: body.lang-swap / body.lang-out, --lang-fade each way).
   */
  let langTimer = 0;
  const markLang = () => {
    document.documentElement.lang = lang;
    document.querySelectorAll<HTMLButtonElement>('.lang button').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.lang === lang)));
  };
  const switchLang = (next: Lang) => {
    if (next === lang && !langTimer) return;
    lang = next;
    markLang();
    writeHash();
    const swap = () => { applyI18n(lang); setText(); };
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

  // ---- picking: tap on empty space closes, double click / double tap focuses a part ---------
  const canvas = stage.renderer.domElement;
  const ray = new Raycaster();
  const ndc = new Vector2();
  let down: { x: number; y: number; t: number; moved: boolean } | null = null;
  let lastTap: { x: number; y: number; t: number; part: string | null } | null = null;
  canvas.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, t: performance.now(), moved: false }; hideHint(); setHover(null); });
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
  let labelTimer = 0;
  const partAt = (x: number, y: number): string | null => {
    ndc.set((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1);
    ray.setFromCamera(ndc, stage.camera);
    const hit = ray.intersectObjects(rig.pickables(), false)[0];
    return (hit && rig.partOf(hit.object)?.def.id) || null;
  };
  /** The list rows that stand for a part: its own row, or the category row that holds it. */
  const rowsOf = (partId: string): HTMLElement[] => {
    const own = subButtons.get(partId);
    const hs = hotspotOfPart(partId);
    const cat = hs ? catButtons.get(hs.id) : undefined;
    const owner = keyOfPart.get(partId);
    const ownerRow = owner ? catButtons.get(owner) : undefined;
    return [own, cat ?? (own && !own.closest('.sub') ? undefined : ownerRow)].filter(Boolean) as HTMLElement[];
  };
  const setHover = (partId: string | null) => {
    if (partId === hoverPart) return;
    hoverPart = partId;
    hoverRow.forEach((b) => b.classList.remove('hover'));
    hoverRow = partId ? rowsOf(partId) : [];
    hoverRow.forEach((b) => b.classList.add('hover'));
    hoverRow[0]?.scrollIntoView({ block: 'nearest' });
    if (partId) rig.highlight(new Set([partId]), { ease: true, soft: true }); else restoreHighlight(true);
    clearTimeout(labelTimer);
    hoverLabel.classList.remove('on');
    canvas.style.cursor = partId ? 'pointer' : '';
    if (partId) {
      const def = rig.parts.get(partId)?.def;
      labelTimer = window.setTimeout(() => { if (def && hoverPart === partId) { hoverLabel.textContent = t(def.name, lang); hoverLabel.classList.add('on'); } }, 180);
    }
  };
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
    setHover(partAt(x, y));
  };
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
      // the part under the second press, else the one under the first: a spinning fan turns a gap under a still pointer
      const firstPart = lastTap.part;
      lastTap = null;
      clearTimeout(clickTimer);
      tour.pause();
      ndc.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
      ray.setFromCamera(ndc, stage.camera);
      const hit = ray.intersectObjects(rig.pickables(), false)[0];
      const partId = (hit && rig.partOf(hit.object)?.def.id) || firstPart;
      lastDouble = partId ?? null;
      const pose = partId ? poseOfPart(partId) : undefined;
      if (pose) void stage.focusView(pose);
      else void stage.resetView();
    } else {
      const id = partAt(e.clientX, e.clientY);
      lastTap = { x: e.clientX, y: e.clientY, t: now, part: id };
      if (e.pointerType === 'mouse') {
        // a single click on a part: focus its category, once it is clear that no second click follows
        clearTimeout(clickTimer);
        if (id) clickTimer = window.setTimeout(() => pickCategory(id), 330);
      } else {
        // touch has no hover: a single tap on a part selects (highlights) it, a tap on empty space clears
        pinned = id;
        const owner = id ? keyOfPart.get(id) : undefined;
        if (owner) setExpanded(owner, true);
        syncPartButtons();
        restoreHighlight();
      }
    }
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
      case 'v': if (viewModes.length > 1) cycleView(); break;
      case 'a': if (hasAirflow) toggleAirflow(); break;
      case 'r': resetView(); break;
      case 't': if (tour.length) toggleTour(); break;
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
  // a deep link opens on the same start state as Inspect; the link's own keys then override it
  if (startFree) applyStart(true);
  void applyHash(true);
  if (startFree && !deep.has('tour')) showHint();
  // a deep link opens the viewer at once: its default airflow loads after the first frame, never in front of it
  if (startFree) requestAnimationFrame(() => setTimeout(openAirflow, 0));

  let last = performance.now();
  const bufSize = new Vector2();
  let outlineKey = '';
  const frame = (now: number) => {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    stage.renderer.getDrawingBufferSize(bufSize);
    const key = `${bufSize.x}x${bufSize.y}`;
    if (key !== outlineKey) { outlineKey = key; rig.setOutline(bufSize.x, bufSize.y, 2 * stage.renderer.getPixelRatio()); }
    updateInsets();
    rig.update(dt);
    airflow?.update(dt);
    hoverStep();
    stage.render(dt);
    hotspots.update(now);
    if (!firstFrameMs) firstFrameMs = performance.now();
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  // first frame is on screen: finish the bar, then hand over from the loader to the intro
  await new Promise((r) => requestAnimationFrame(r));
  loader.finish();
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
    get hoverPart() { return hoverPart; },
    /** Tests: the hotspot id of every tour step, start the tour at a step, and a part's name in the current language. */
    get tourHotspots() { return (product.tour ?? []).map((st) => st.hotspot); },
    tourStart(i: number) { tour.start(i); },
    /** Sub-item click on a part (as its parts-list row does). */
    focusPart(id: string) { focusPart(id); },
    poseOfPart(id: string) { return poseOfPart(id); },
    get lastDouble() { return lastDouble; },
    /** Parts that have their own authored camera pose. */
    get posedParts() { return product.parts.filter((p) => p.view && rig.parts.has(p.id) && !hotspotOfPart(p.id)).map((p) => p.id); },
    tourStop() { tour.stop(); },
    partName(id: string) { return t(product.parts.find((p) => p.id === id)!.name, lang); },
    /** Parts-list rows currently lit by a hover on the model. */
    get hoverRows() { return hoverRow.map((b) => b.textContent); },
    categoryOf,
    look: (id: string) => rig.look(id),
    /** Part id under a screen point (same pick as the hover). */
    partAt,
    /** Runs the hover pick for a screen point right now; returns the ms it took. */
    hoverNow(x: number, y: number) { const t0 = performance.now(); hoverPending = { x, y }; hoverStep(); return performance.now() - t0; },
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
    get insets() { return stage.insetsGoal; },
    get insetsNow() { return stage.insets; },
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
