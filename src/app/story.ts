import { productLabel } from './labels';
import { tv } from '../i18n';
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
  document.body.append(invite);

  const setText = () => {
    invite.textContent = productLabel(app.product, 'storyInvite', app.lang, tv('storyInvite', app.lang)).replace('{s}', String(seconds));
  };
  setText();
  bus.on('lang', setText);

  // the entry is the Guided tour button (control bar) and the T key: the story is its first chapter
  const start = (opts?: { atEnd?: boolean }) => { dismiss(); void load().then((p) => p.start(opts)); };
  invite.addEventListener('click', () => app.modes.startTour());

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
  let invited = false;
  const offer = () => {
    if (invited || !has || app.film || modeOf() === 'intro' || app.story.active || readHash().size > 0) return;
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

  return {
    has,
    get active() { return player?.active ?? false; },
    get index() { return player?.index ?? 0; },
    get length() { return steps.length; },
    insetBottom: () => 0,
    start,
    stop: (opts) => player?.stop(opts),
    next: () => player?.next(),
    prev: () => player?.prev(),
  };
}
