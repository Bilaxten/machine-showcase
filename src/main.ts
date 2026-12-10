import './style.css';
import { Box3, Raycaster, Vector2, Vector3 } from 'three';
import { applyI18n, tu } from './i18n';
import { Hotspots } from './hotspots';
import { loadModel } from './loader';
import { Rig } from './rig';
import { Stage } from './stage';
import { t, type Lang, type Product } from './types';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const base = import.meta.env.BASE_URL.endsWith('/') ? import.meta.env.BASE_URL : `${import.meta.env.BASE_URL}/`;

// ---- URL state: #hotspot=<id>&explode=60&lang=tr ----------------------------------------------
const readHash = () => new URLSearchParams(location.hash.replace(/^#/, ''));

function setProgress(f: number) {
  $('progress').firstElementChild!.setAttribute('style', `width:${Math.round(f * 100)}%`);
}

async function boot() {
  const params = new URLSearchParams(location.search);
  let lang: Lang = readHash().get('lang') === 'tr' ? 'tr' : 'en';
  applyI18n(lang);

  const manifest = (await (await fetch(`${base}products/index.json`)).json()) as { default: string };
  const productId = params.get('product') ?? manifest.default;
  const product = (await (await fetch(`${base}products/${productId}/product.json`)).json()) as Product;
  product.id = productId;
  setProgress(0.08);

  const stage = (() => {
    try { return new Stage($('stage'), product); } catch { return null; }
  })();
  if (!stage) { showError(tu('webglError', lang)); return; }

  let root;
  try {
    root = await loadModel(product, base, stage.renderer, (f) => setProgress(0.08 + f * 0.92));
  } catch (err) {
    console.error(err);
    showError(tu('loadError', lang));
    return;
  }
  stage.scene.add(root);
  const rig = new Rig(root, product);
  const box = rig.bounds();
  const size = box.getSize(new Vector3());
  const radius = size.length() / 2;
  stage.addGroundShadow(root, box.min.y, Math.max(size.x, size.z) / 2);

  const hotspots = new Hotspots(stage, rig, product);
  hotspots.radius = radius;

  // keep CSS and the camera informed about how much of the bottom the controls cover
  const controls = $('controls');
  const measure = () => {
    const covered = Math.round(innerHeight - controls.getBoundingClientRect().top);
    document.documentElement.style.setProperty('--ctl-h', `${Math.max(0, covered - 16)}px`);
    stage.bottomInset = covered;
    stage.resize();
  };
  new ResizeObserver(measure).observe(controls);
  window.addEventListener('resize', measure);
  measure();

  // ---- text ---------------------------------------------------------------------------------
  const partsPanel = $('parts-panel'), specsPanel = $('specs-panel');
  const slider = $<HTMLInputElement>('explode'), sliderOut = $('explode-out');
  const btnExplode = $('btn-explode'), btnMotion = $('btn-motion'), btnGhost = $('btn-ghost');
  const btnParts = $('btn-parts'), btnSpecs = $('btn-specs');

  let pinned: string | null = null;
  const partButtons = new Map<string, HTMLButtonElement>();

  const buildLists = () => {
    const list = $('part-list');
    list.replaceChildren();
    product.parts.forEach((p, i) => {
      if (!rig.parts.has(p.id)) return;
      const li = document.createElement('li');
      const b = document.createElement('button');
      b.type = 'button';
      b.innerHTML = `<span class="n">${String(i + 1).padStart(2, '0')}</span><span class="name"></span>`;
      b.querySelector('.name')!.textContent = t(p.name, lang);
      b.setAttribute('aria-pressed', String(pinned === p.id));
      b.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') rig.highlight(new Set([p.id])); });
      b.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') restoreHighlight(); });
      b.addEventListener('click', () => selectPart(p.id));
      li.appendChild(b);
      list.appendChild(li);
      partButtons.set(p.id, b);
    });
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

  const restoreHighlight = () => {
    const open = hotspots.openId ? product.hotspots.find((h) => h.id === hotspots.openId)?.part : null;
    rig.highlight(new Set([open ?? pinned].filter(Boolean) as string[]));
  };

  const selectPart = (id: string) => {
    pinned = pinned === id ? null : id;
    partButtons.forEach((b, pid) => b.setAttribute('aria-pressed', String(pid === pinned)));
    hotspots.close();
    restoreHighlight();
    if (pinned) {
      const part = rig.parts.get(pinned)!;
      const b = rig.bounds(part.obj);
      void stage.focus(b.getCenter(new Vector3()), b.getSize(new Vector3()).length() / 2);
    }
  };

  const setText = () => {
    document.title = t(product.title, lang);
    $('title').textContent = t(product.title, lang);
    $('tagline').textContent = t(product.tagline, lang);
    const credit = $('credit');
    credit.replaceChildren(`${tu('model', lang)}: `);
    if (product.credit.url) {
      const a = document.createElement('a');
      a.href = product.credit.url; a.target = '_blank'; a.rel = 'noopener noreferrer';
      a.textContent = t(product.credit.text, lang);
      credit.appendChild(a);
    } else credit.append(t(product.credit.text, lang));
    document.querySelectorAll<HTMLButtonElement>('.lang button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lang === lang)));
    updateButtons();
    buildLists();
    hotspots.lang = lang;
    hotspots.relabel();
    restoreHighlight();
  };

  const updateButtons = () => {
    btnExplode.textContent = tu(rig.explodeT > 0.5 ? 'assemble' : 'explodeBtn', lang);
    btnMotion.textContent = tu(rig.playing ? 'pause' : 'motion', lang);
    btnMotion.setAttribute('aria-pressed', String(rig.playing));
    btnGhost.setAttribute('aria-pressed', String(rig.ghostOn));
    sliderOut.textContent = `${Math.round(rig.explodeT * 100)}%`;
    slider.value = String(Math.round(rig.explodeT * 100));
    slider.setAttribute('aria-valuetext', sliderOut.textContent);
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
      if (lang !== 'en') p.set('lang', lang);
      const h = p.toString();
      history.replaceState(null, '', `${location.pathname}${location.search}${h ? `#${h}` : ''}`);
    }, 150);
  };

  rig.onExplodeChange = () => { updateButtons(); writeHash(); };
  hotspots.onChange = (id) => {
    writeHash();
    document.body.dataset.hotspot = id ?? '';
    if (id) { partsPanel.classList.remove('open'); specsPanel.classList.remove('open'); btnParts.setAttribute('aria-pressed', 'false'); btnSpecs.setAttribute('aria-pressed', 'false'); }
  };

  // ---- controls -----------------------------------------------------------------------------
  slider.addEventListener('input', () => { rig.cancelExplode(); rig.setExplode(Number(slider.value) / 100); });
  btnExplode.addEventListener('click', () => { void rig.animateExplode(rig.explodeT > 0.5 ? 0 : 1); });
  btnMotion.addEventListener('click', () => { rig.playing = !rig.playing; updateButtons(); });
  btnGhost.addEventListener('click', () => { rig.setGhost(!rig.ghostOn); updateButtons(); });
  btnMotion.hidden = !rig.hasAnimations;
  btnGhost.hidden = !rig.hasGhost;
  $('controls').querySelector<HTMLElement>('.slider')!.hidden = !rig.hasExplode;
  btnExplode.hidden = !rig.hasExplode;

  const togglePanel = (panel: HTMLElement, btn: HTMLElement, other: HTMLElement, otherBtn: HTMLElement) => {
    const open = !panel.classList.contains('open');
    panel.classList.toggle('open', open);
    btn.setAttribute('aria-pressed', String(open));
    other.classList.remove('open');
    otherBtn.setAttribute('aria-pressed', 'false');
    if (open) hotspots.close();
  };
  btnParts.addEventListener('click', () => togglePanel(partsPanel, btnParts, specsPanel, btnSpecs));
  btnSpecs.addEventListener('click', () => togglePanel(specsPanel, btnSpecs, partsPanel, btnParts));

  document.querySelectorAll<HTMLButtonElement>('.lang button').forEach((b) => b.addEventListener('click', () => {
    lang = b.dataset.lang as Lang;
    applyI18n(lang);
    setText();
    writeHash();
  }));

  // ---- picking: click outside closes, double click / double tap focuses a part ---------------
  const canvas = stage.renderer.domElement;
  const ray = new Raycaster();
  const ndc = new Vector2();
  let down: { x: number; y: number; t: number } | null = null;
  let lastTap: { x: number; y: number; t: number } | null = null;
  canvas.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; });
  canvas.addEventListener('pointerup', (e) => {
    if (!down) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    const quick = performance.now() - down.t < 400;
    down = null;
    if (moved > 6 || !quick) return;
    // a clean tap on empty canvas
    hotspots.close();
    partsPanel.classList.remove('open'); specsPanel.classList.remove('open');
    btnParts.setAttribute('aria-pressed', 'false'); btnSpecs.setAttribute('aria-pressed', 'false');
    const now = performance.now();
    if (lastTap && now - lastTap.t < 320 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 24) {
      lastTap = null;
      ndc.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
      ray.setFromCamera(ndc, stage.camera);
      const hit = ray.intersectObjects(rig.pickables(), false)[0];
      const part = hit && rig.partOf(hit.object);
      if (part) {
        const b: Box3 = rig.bounds(part.obj);
        void stage.focus(b.getCenter(new Vector3()), b.getSize(new Vector3()).length() / 2);
      } else void stage.resetView();
    } else lastTap = { x: e.clientX, y: e.clientY, t: now };
  });
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape') hotspots.close(); });

  // ---- deep links ---------------------------------------------------------------------------
  const applyHash = async (instant: boolean) => {
    const h = readHash();
    const wantLang: Lang = h.get('lang') === 'tr' ? 'tr' : 'en';
    if (wantLang !== lang) { lang = wantLang; applyI18n(lang); setText(); }
    const ex = Number(h.get('explode'));
    if (h.has('explode') && Number.isFinite(ex)) rig.setExplode(ex / 100);
    const hs = h.get('hotspot');
    if (hs && hs !== hotspots.openId) await hotspots.open(hs, instant);
    else if (!hs && hotspots.openId) hotspots.close();
  };
  window.addEventListener('hashchange', () => { void applyHash(false); });

  // ---- go -----------------------------------------------------------------------------------
  setText();
  void applyHash(true);

  let last = performance.now();
  const frame = (now: number) => {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    rig.update(dt);
    stage.render();
    hotspots.update(now);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  // first frame is on screen: drop the poster
  requestAnimationFrame(() => requestAnimationFrame(() => {
    setProgress(1);
    document.body.dataset.state = 'ready';
    const poster = $('poster');
    window.setTimeout(() => poster.classList.add('gone'), 700);
  }));

  // handle for tests and debugging
  (window as unknown as Record<string, unknown>).__showcase = {
    get explode() { return rig.explodeT; },
    get lang() { return lang; },
    get openHotspot() { return hotspots.openId; },
    get hotspotCount() { return hotspots.count; },
    get triangles() { return stage.renderer.info.render.triangles; },
    get playing() { return rig.playing; },
    get ghost() { return rig.ghostAlpha; },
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
