import { productLabel } from './labels';
import { tu, tv } from '../i18n';
import { tn } from '../i18n2';
import type { App, StoryApi } from './context';
import { modeOf, readHash } from './dom';
import type { Player } from './storyPlayer';

/**
 * Story chapter of the guided tour: a one-line invitation after the first Inspect (it starts the tour). The player itself (card,
 * timeline, camera choreography) is a separate chunk that loads on the first start, so the story costs nothing at load.
 */
export function installStory(app: App): StoryApi {
  const { product, bus } = app;
  const steps = product.story?.steps ?? [];
  const has = steps.length > 0;
  /** The story runs on its own clock (steps advance after their duration; flights happen inside it), so the length is the sum. */
  const seconds = Math.round(steps.reduce((a, s) => a + s.duration, 0));
  let player: Player | undefined;
  let loading: Promise<Player> | undefined;

  const load = () => (loading ??= import('./storyPlayer').then((m) => (player = m.createPlayer(app))));

  // ---- entry points -------------------------------------------------------------------------
  const invite = document.createElement('div');
  invite.id = 'story-invite'; invite.hidden = true;
  invite.setAttribute('role', 'status');
  // one sentence, a button that starts the tour and a way to dismiss it
  const inviteText = document.createElement('span');
  inviteText.className = 'invite-text';
  const inviteGo = document.createElement('button');
  inviteGo.type = 'button'; inviteGo.className = 'btn cta fill sm invite-go';
  const inviteX = document.createElement('button');
  inviteX.type = 'button'; inviteX.className = 'icon-btn invite-x';
  inviteX.innerHTML = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  invite.append(inviteText, inviteGo, inviteX);
  document.body.append(invite);

  const setText = () => {
    inviteText.textContent = productLabel(app.product, 'storyInvite', app.lang, tv('storyInvite', app.lang)).replace('{s}', String(seconds));
    inviteGo.textContent = tn('tourStart', app.lang);
    inviteX.setAttribute('aria-label', tu('close', app.lang));
  };
  setText();
  bus.on('lang', setText);

  // the entry is the Guided tour button (control bar) and the T key: the story is its first chapter
  // a stop (Escape, End, a touch on the model) that comes while the code is still loading cancels the start
  let request = 0, starting = false;
  const start = (opts?: { atEnd?: boolean }) => {
    dismiss();
    const mine = ++request;
    starting = true;
    void load().then((p) => { if (mine === request) { starting = false; p.start(opts); } }, () => { if (mine === request) starting = false; });
  };
  const stop = (opts?: { camera?: boolean; handoff?: boolean }) => { request++; starting = false; player?.stop(opts); };
  for (const ev of ['pointerdown', 'wheel', 'touchstart'] as const) app.stage.renderer.domElement.addEventListener(ev, () => { if (starting) stop(); }, { capture: true, passive: true });
  inviteGo.addEventListener('click', () => app.modes.startTour());
  inviteX.addEventListener('click', () => dismiss());

  // ---- invitation: one quiet line, gone on the first interaction ------------------------------
  let inviteTimer = 0;
  const dismiss = (e?: Event) => {
    if (e && invite.contains(e.target as Node)) return;
    clearTimeout(inviteTimer);
    removeEventListener('pointerdown', dismiss, true);
    removeEventListener('keydown', dismiss, true);
    removeEventListener('wheel', dismiss, true);
    invite.classList.remove('on');
    window.setTimeout(() => { invite.hidden = true; }, 400);
  };
  // a link with a state of its own (a part, a tour step, an explode amount) is a visitor who came for that: no invitation. The language, the room and the configuration are not
  const deepLinked = () => [...readHash().keys()].some((k) => !['lang', 'cfg', 'env'].includes(k));
  let invited = false;
  const offer = () => {
    if (invited || !has || app.film || modeOf() === 'intro' || app.story.active || deepLinked()) return;
    invited = true;
    inviteTimer = window.setTimeout(() => {
      if (app.story.active) return;
      invite.hidden = false;
      requestAnimationFrame(() => invite.classList.add('on'));
      addEventListener('pointerdown', dismiss, { capture: true, once: true });
      addEventListener('keydown', dismiss, { capture: true, once: true });
      addEventListener('wheel', dismiss, { capture: true, once: true, passive: true });
      inviteTimer = window.setTimeout(dismiss, 16000);
    }, 1800);
  };
  bus.on('mode', (m) => { if (m !== 'intro') offer(); });
  bus.on('story', (on) => { app.text.updateButtons(); if (on) dismiss(); });
  // a visitor who takes the machine apart, cuts it, opens a card or changes the room has found the way: the offer goes (or never comes) and stays away
  let settled = false;
  const found = () => { if (settled || modeOf() === 'intro') return; settled = true; if (invited) dismiss(); invited = true; };
  bus.on('explode', (x) => { if (x > 0) found(); });
  bus.on('section', (x) => { if (x > 0) found(); });
  bus.on('hotspot', (id) => { if (id) found(); });
  bus.on('env', found);

  return {
    has,
    get active() { return player?.active ?? false; },
    get starting() { return starting; },
    get index() { return player?.index ?? 0; },
    get length() { return steps.length; },
    start,
    stop,
    next: () => player?.next(),
    prev: () => player?.prev(),
  };
}
