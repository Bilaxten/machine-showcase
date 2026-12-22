import './style.css';
import './ui2.css';
import './ui3.css';
import './ui4.css';
import { Sphere } from 'three';
import { applyI18n, langFrom, tu } from './i18n';
import { Bus } from './app/bus';
import type { App } from './app/context';
import { $, base, getEls, readHash } from './app/dom';
import { installAirflow } from './app/airflowLayer';
import { installAr } from './app/ar';
import { installBridge } from './app/bridge';
import { applyConfiguration } from './app/configurator';
import { installCards } from './app/cards';
import { installConfigure } from './app/configure';
import { installControls } from './app/controls';
import { installHelpMenu } from './app/helpmenu';
import { installCredit } from './app/credit';
import { installDebug } from './app/debug';
import { installEmbed, installEmbedEntry, parseEmbed, prepareEmbed } from './app/embed';
import { installFraming } from './app/framing';
import { fetchProduct, LoaderBar, showError } from './app/load';
import { startLoop } from './app/loop';
import { installLighting } from './app/lighting';
import { installModes } from './app/modes';
import { installParts } from './app/parts';
import { installQuote } from './app/quote';
import { installViewMode } from './app/viewmode';
import { installPicking } from './app/picking';
import { installRegimes } from './app/regimes';
import { installShare } from './app/share';
import { installSnapshot } from './app/snapshot';
import { fetchProductList, installSwitcher } from './app/switcher';
import { installSection } from './app/section';
import { installDimensions } from './app/dimensions';
import { installStory } from './app/story';
import { installText } from './app/text';
import { installUrl } from './app/url';
import { Hotspots } from './hotspots';
import { loadModel, warmLoader } from './loader';
import { createLod, lighten, swapToFull } from './app/lod';
import { Rig } from './rig';
import { Sheet } from './sheet';
import { Stage } from './stage';
import { Tour } from './tour';
import { Modal, Popover, isMobile } from './ui';
import { t, type Lang, type ViewMode } from './types';

/** Composition root: loads the product and the model, builds the engine objects, installs the app modules in order, starts the loop. */
async function boot() {
  performance.mark('sc:boot');
  const loader = new LoaderBar();
  const params = new URLSearchParams(location.search);
  // ?film=1: recording mode (no model-credit line in the header, no hover highlight or label on parts); everything else is unchanged
  const film = params.get('film') === '1';
  document.documentElement.dataset.film = film ? '1' : '0';
  // ?embed=1: the chrome-light viewer for an iframe (src/app/embed.ts); its options land in the hash before anything reads it
  const embed = parseEmbed(location.search, location.hash);
  if (embed) prepareEmbed(embed);
  const lang: Lang = langFrom(readHash());
  applyI18n(lang);

  warmLoader();
  const productList = fetchProductList(); // the switcher's list (a few hundred bytes), fetched while the model downloads
  const environmentModule = import('./app/environment'); // a few kB: fetched while the model downloads, not after it (a round trip on slow 4G)
  const { product, early } = await fetchProduct(params);
  loader.set(0.12);
  performance.mark('sc:product');
  const nameEl = $('loader-name');
  // index.html already painted this name from the product.json it fetched at the parse: re-setting the same text would replace the painted text node
  // (a new paint of the page's largest text, hundreds of ms after the first one), so only a different name is written
  const shown = product.brand?.name ?? t(product.title, lang);
  if (nameEl.textContent !== shown) nameEl.textContent = shown;
  nameEl.classList.add('on');

  const stage = (() => {
    try { return new Stage($('stage'), product); } catch { return null; }
  })();
  if (!stage) { showError(tu('webglError', lang), { title: tu('failTitle', lang), hint: tu('webglHint', lang), reload: tu('reload', lang) }); return; }
  loader.set(0.25);
  performance.mark('sc:stage');
  // a lost context (memory pressure, a long time in the background) cannot be drawn into: after a short grace period for an automatic restore, say so and offer a reload
  {
    let lostTimer = 0;
    const cv = stage.renderer.domElement;
    cv.addEventListener('webglcontextlost', (e) => { e.preventDefault(); lostTimer = window.setTimeout(() => { const l = document.documentElement.lang === 'tr' ? 'tr' : 'en'; showError(tu('ctxLost', l), { title: tu('failTitle', l), hint: tu('ctxHint', l), reload: tu('reload', l) }); }, 2500); });
    cv.addEventListener('webglcontextrestored', () => clearTimeout(lostTimer));
  }

  let loaded;
  try {
    loaded = await loadModel(product, base, stage.renderer, (f) => loader.set(0.25 + f * 0.65), early);
  } catch (err) {
    console.error(err);
    showError(tu('loadError', lang), { title: tu('failTitle', lang), hint: tu('loadHint', lang), reload: tu('reload', lang) });
    return;
  }
  const root = loaded.root;
  performance.mark(loaded.lite ? 'sc:model-lite' : 'sc:model');
  const lod = createLod(loaded.lite), light = loaded.light;
  if (document.documentElement.dataset.gpu === 'light') stage.lightShadow();
  const config = applyConfiguration(root, product, readHash().get('cfg')); // before the rig: it reads the nodes
  stage.scene.add(root);
  const rig = new Rig(root, product);
  rig.cameraAt = () => stage.goalPosition();
  stage.renderer.setTransparentSort(Rig.solidFirst as never);
  stage.addGroundShadow();
  performance.mark('sc:compile-start');
  await stage.environmentReady();
  performance.mark('sc:compile-end', { detail: stage.renderer.info.programs?.length ?? 0 });
  const restBall = rig.bounds().getBoundingSphere(new Sphere());

  {
    // the closest the camera may come adapts to the smallest part of this product
    const smallest = Math.min(...product.parts.filter((p) => rig.parts.has(p.id)).map((p) => rig.partSphere(p.id).radius));
    if (Number.isFinite(smallest)) stage.setMinDistance(Math.min(stage.controls.minDistance, Math.max(0.28, smallest * 1.8)));
  }
  performance.mark('sc:rig');
  const hotspots = new Hotspots(stage, rig, product);
  hotspots.radius = restBall.radius;
  const tour = new Tour(hotspots, rig, product);

  const el = getEls();
  const sheet = new Sheet($('sheet'), document.querySelector<HTMLElement>('.sheet-head')!, document.querySelector<HTMLElement>('.sheet-body')!);
  sheet.follow(el.controls, el.tourEl, $('hint'));
  // the airflow legend in the tour sits just above the tour card, whatever height the card has (ui3.css)
  new ResizeObserver(() => document.documentElement.style.setProperty('--tour-h', `${el.tourEl.offsetHeight}px`)).observe(el.tourEl);
  sheet.show('parts');
  sheet.setOpen(false);

  // controls height feeds the CSS that stacks the tour bar and hint above it
  new ResizeObserver(() => document.documentElement.style.setProperty('--ctl-h', `${el.controls.offsetHeight}px`)).observe(el.controls);
  // the panes are tab panels on phones and plain side panels on desktop
  const syncRoles = () => document.querySelectorAll('.panel').forEach((p) => {
    if (isMobile()) p.setAttribute('role', 'tabpanel'); else p.removeAttribute('role');
  });
  syncRoles();
  window.addEventListener('resize', syncRoles);

  /** One control: Full -> X-ray -> Casing off -> Full (only the modes this product has). */
  const viewModes = (['normal', 'xray', 'casingoff'] as ViewMode[]).filter((m) => m === 'normal' || (m === 'xray' ? rig.hasGhost : rig.hasCasing));

  // the shared hub; the module slots below are filled by the installers (modules only call each other at run time)
  const app = {
    product, params, film, lang, pinned: null, firstFrameMs: 0, lod,
    stage, rig, hotspots, tour, sheet,
    help: new Popover($('help'), el.btnHelp),
    about: new Modal($('about')),
    el, bus: new Bus(), viewModes, config,
  } as App;
  if (light) lod.lighten = () => { void lighten(app, light); };
  app.framing = installFraming(app);
  app.parts = installParts(app);
  app.text = installText(app);
  app.url = installUrl(app);
  app.airflow = installAirflow(app);
  app.modes = installModes(app);
  app.controls = installControls(app);
  installViewMode(app);
  app.picking = installPicking(app);
  app.cards = installCards(app); // also fills app.dock: modules that add dock buttons install after this line
  installBridge(app);
  app.environment = (await environmentModule).installEnvironment(app);
  app.regimes = installRegimes(app);
  installLighting(app); // after the environment: its frame handler multiplies what the scene package wrote
  app.section = installSection(app);
  app.story = installStory(app);
  app.snapshot = installSnapshot(app);
  installShare(app);
  app.dimensions = installDimensions(app);
  app.configure = installConfigure(app);
  installAr(app);
  if (embed) installEmbed(embed); else installEmbedEntry(app);
  app.quote = installQuote(app); // last: the filled button is the right-most item of the header
  installCredit(app);
  installHelpMenu(app);
  installSwitcher(app, await productList);
  // the modules above added lights and materials: link the first frame's programs here, in parallel, not one by one inside that frame
  await stage.precompile();
  performance.mark('sc:installed');

  // ---- go -----------------------------------------------------------------------------------
  const deep = readHash();
  const startFree = !!embed || ['hotspot', 'explode', 'tour', 'view', 'airflow', 'section', 'dims', 'regime', 'cam'].some((k) => deep.has(k));
  el.body.dataset.mode = startFree ? 'free' : 'intro';
  hotspots.visible = startFree;
  el.header.inert = !startFree;
  stage.autoRotate = !startFree;
  app.text.setText();
  app.framing.updateInsets();
  app.framing.reframe(true);
  // a deep link opens on the same start state as Inspect; the link's own keys then override it
  if (startFree) app.url.applyStart(true);
  void app.url.applyHash(true);
  if (startFree && !deep.has('tour') && !deep.has('hotspot')) app.modes.showHint();
  // a deep link opens the viewer at once: its default airflow loads after the first frame, never in front of it
  if (startFree) requestAnimationFrame(() => setTimeout(() => app.airflow.openDefault(), 0));

  startLoop(app);

  // first frame is on screen: finish the bar, then hand over from the loader to the intro
  await new Promise((r) => requestAnimationFrame(r));
  loader.finish();
  el.body.dataset.state = 'ready';
  performance.mark('sc:ready');
  window.setTimeout(() => { $('loader').hidden = true; }, 900);
  // the poster has cross-faded to the live model: warm the hangar up in the background (idle slots, small steps), so choosing it later is instant
  window.setTimeout(() => { app.lod.whenFull(() => { window.setTimeout(() => { void app.environment.preload(); }, 1200); }); }, 1000); // after the lite -> full swap: the room's build and compile never share frames with it
  window.setTimeout(() => app.lod.whenFull(() => window.setTimeout(() => { app.airflow.warm(); app.dimensions.load?.(); }, 800)), 1500); // the same rule as the room: never inside the lite -> full swap

  // after the first frame, in the background: the see-through shader variants the selection isolation needs
  window.setTimeout(() => rig.warmIsolation(stage.renderer, stage.scene, stage.camera), 900);
  installDebug(app);
  // the full model decodes in the background; its swap for the lite proxy needs the finished viewer (nothing is shown about it)
  if (loaded.full) void swapToFull(app, loaded.full());
  // an embed that asked for the story starts it once the first frame is on screen
  if (embed?.story && app.story.has) app.story.start();
}

boot().catch((err) => {
  // the browser's own words ("Failed to fetch") help nobody: a short line in the page's language and a way to try again
  console.error(err);
  const lang: Lang = document.documentElement.lang === 'tr' ? 'tr' : 'en';
  showError(tu('loadError', lang), { title: tu('failTitle', lang), hint: tu('loadHint', lang), reload: tu('reload', lang) });
});
