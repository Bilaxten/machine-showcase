import { tv } from '../i18n';
import type { App, StoryApi } from './context';
import { modeOf, readHash } from './dom';
import type { Player } from './storyPlayer';

const PLAY_ICON = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M10.2 8.6l5 3.4-5 3.4z"/></svg>';

/**
 * Story mode entry: the header button, a one-line invitation after the first Inspect, the intro link. The player itself (card,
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
    invite.textContent = tv('storyInvite', app.lang).replace('{s}', String(seconds));
  };
  setText();
  bus.on('lang', setText);

  app.dock.add({ id: 'story', icon: PLAY_ICON, label: { en: tv('storyEntry', 'en'), tr: tv('storyEntry', 'tr') }, order: 90, onClick: () => start() });
  if (!has) app.dock.setHidden('story', true);
  // desktop: a labelled entry in the header (the bar keeps the tools; the dock button is the phone entry)
  const top = document.createElement('button');
  top.type = 'button'; top.id = 'btn-story-top'; top.className = 'btn tool'; top.dataset.key = '';
  top.setAttribute('aria-pressed', 'false');
  top.innerHTML = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M10.2 8.6l5 3.4-5 3.4z"/></svg><span class="lbl"></span>';
  top.hidden = !has;
  const paintTop = () => { const x = tv('storyEntry', app.lang); top.querySelector('.lbl')!.textContent = x; top.title = x; };
  paintTop();
  bus.on('lang', paintTop);
  top.addEventListener('click', () => start());
  document.querySelector('.top-actions')?.prepend(top);
  const start = () => { dismiss(); void load().then((p) => p.start()); };
  invite.addEventListener('click', start);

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
  bus.on('story', (on) => { app.dock.setPressed('story', on); top.setAttribute('aria-pressed', String(on)); if (on) dismiss(); });

  return {
    has,
    get active() { return player?.active ?? false; },
    insetBottom: () => player?.insetBottom() ?? 0,
    start,
    stop: () => player?.stop(),
  };
}
