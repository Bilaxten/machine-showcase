import { applyI18n, defaultLang, langFrom } from '../i18n';
import { isViewMode, type Lang, type ViewMode } from '../types';
import { isMobile } from '../ui';
import type { App, UrlApi } from './context';
import { modeOf, readHash } from './dom';
import { baseSearch, idle, mirrorUrl } from './peer';

/** URL state (#hotspot=<id>&explode=60&tour=3&lang=tr): written as the viewer changes, read for deep links. */
export function installUrl(app: App): UrlApi {
  const { product, rig, hotspots, tour, sheet } = app;
  const { partsPanel } = app.el;

  let hashTimer = 0;
  /** Until the link has been read, nothing writes the address: a module's own start-up write would wipe the keys the link came with. */
  let read = false;
  /** Extra keys other modules put in the link of the viewer (the room), added when the hash is written. */
  const decorators: ((p: URLSearchParams) => void)[] = [];
  const commit = () => {
    if (idle() || !read) return; // a paused copy behind the other product never touches the address
    const p = new URLSearchParams();
    // the intro only carries the language: the viewer state (view, airflow) is not chosen yet, and writing it here
    // made Inspect read `airflow=0` as the visitor's choice and open without the default airflow
    if (app.config?.code) p.set('cfg', app.config.code); // the configuration is part of every link
    if (modeOf() === 'intro') {
      if (app.lang !== defaultLang()) p.set('lang', app.lang);
      const h = p.toString();
      history.replaceState(null, '', `${location.pathname}${baseSearch}${h ? `#${h}` : ''}`);
      mirrorUrl(h ? `#${h}` : '');
      return;
    }
    if (hotspots.openId) p.set('hotspot', hotspots.openId);
    const e = Math.round(rig.explodeT * 100);
    if (e > 0) p.set('explode', String(e));
    // view and airflow only when they differ from how the viewer opens (product.json start, airflow.default)
    if (rig.viewMode !== startView()) p.set('view', rig.viewMode);
    if (app.airflow.on !== app.airflow.defaultOn) p.set('airflow', app.airflow.on ? '1' : '0');
    if (app.dimensions.on) p.set('dims', '1');
    if (app.section.value > 0) p.set('section', String(Math.round(app.section.value * 100)));
    if (tour.state === 'active') p.set('tour', String(tour.index + 1));
    else if (app.story?.active) p.set('tour', '0'); // the story chapter comes before the first part
    if (app.regimes.changed) p.set('regime', app.regimes.current!);
    if (app.lang !== defaultLang()) p.set('lang', app.lang);
    for (const d of decorators) d(p);
    const h = p.toString();
    history.replaceState(null, '', `${location.pathname}${baseSearch}${h ? `#${h}` : ''}`);
    mirrorUrl(h ? `#${h}` : '');
  };
  /** The address follows 150 ms after a change (one write for a burst of them). */
  const writeHash = () => { clearTimeout(hashTimer); hashTimer = window.setTimeout(commit, 150); };
  /** Writes the address now: a link that is copied, shown as a code or sent carries the state on screen. */
  const flushHash = () => { clearTimeout(hashTimer); commit(); };

  /**
   * The state the viewer opens in (product.json `start`, airflow.default): explode 0, the part motion playing, the view
   * mode, the airflow layer on, no tour, the parts panel open. The language is the one chosen on the intro screen.
   */
  const startView = (): ViewMode => { const v = product.start?.view; return v && app.viewModes.includes(v) ? v : 'normal'; };
  const applyStart = (instant = false) => {
    const st = product.start ?? {};
    if (tour.state !== 'idle') tour.stop();
    hotspots.forget();
    rig.cancelExplode();
    if (rig.explodeT !== 0) rig.setExplode(0);
    if (app.section.value > 0) void app.section.set(0, instant);
    app.dimensions.set(false);
    app.regimes.reset(instant);
    if (st.play !== undefined && rig.hasAnimations) rig.playing = st.play;
    if (rig.viewMode !== startView()) rig.setViewMode(startView(), instant);
    if (partsPanel.classList.contains('collapsed')) {
      partsPanel.classList.remove('collapsed');
      partsPanel.querySelector('.collapse')?.setAttribute('aria-expanded', 'true');
    }
    if (isMobile() && sheet.open) sheet.setOpen(false);
    app.text.updateButtons();
  };

  const applyHash = async (instant: boolean) => {
    const h = readHash();
    read = true;
    const wantLang: Lang = langFrom(h);
    if (wantLang !== app.lang) { app.lang = wantLang; applyI18n(app.lang); app.text.setText(); }
    const view = h.get('view');
    const wantView: ViewMode | undefined = isViewMode(view) && app.viewModes.includes(view) ? view : undefined; // a mode the product lacks (a link from another product) is ignored
    const hs = h.get('hotspot');
    // with a card in the link the view belongs to the card (it is set as it opens), so closing it leads back to the view the viewer opens in
    if (wantView && (!hs || hs === hotspots.openId || !hotspots.defOf(hs))) rig.setViewMode(wantView, instant);
    if (h.has('airflow')) void app.airflow.set(h.get('airflow') === '1');
    const ex = Number(h.get('explode'));
    if (h.has('explode') && Number.isFinite(ex)) rig.setExplode(ex / 100);
    if (h.has('dims')) app.dimensions.set(h.get('dims') === '1');
    const sec = Number(h.get('section'));
    if (h.has('section') && Number.isFinite(sec)) {
      void app.section.set(sec / 100, instant);
      // a shared cut arrives with its slider
      if (sec > 0 && app.el.controls.dataset.eng !== 'open') document.getElementById('btn-engine')?.click();
    }
    const regime = h.get('regime');
    if (regime) app.regimes.set(regime, instant);
    const tourStep = Number(h.get('tour'));
    if (h.has('tour') && Number.isInteger(tourStep) && tourStep >= 1 && tour.length) { app.modes.startTour(tourStep - 1, instant); return; }
    if (h.get('tour') === '0' && app.story.has) { app.modes.startTour(); return; }
    if (hs && hs !== hotspots.openId) await hotspots.open(hs, { instant, view: wantView, explode: h.has('explode') && Number.isFinite(ex) ? ex : undefined });
    else if (!hs && hotspots.openId) hotspots.close();
    if (h.has('cam')) (await import('./cam')).applyCam(app, h.get('cam'));
  };
  // through app.url so modules that wrap applyHash (environment: #env=wing) see hash changes too
  // a link pasted into this tab is a whole state of its own: the viewer goes back to how it opens, then the link's keys apply on top
  window.addEventListener('hashchange', () => {
    applyStart(true);
    if (app.airflow.has) void app.airflow.set(app.airflow.defaultOn);
    void app.url.applyHash(false);
  });

  return { writeHash, flushHash, decorate: (f) => { decorators.push(f); }, applyHash, startView, applyStart };
}
