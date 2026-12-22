import { MathUtils, Spherical, Vector3 } from 'three';
import type { Lang } from '../types';
import type { App } from './context';
import { modeOf } from './dom';

/**
 * The keyboard's part of the viewer, fetched when it is first needed (the 3D view takes the keyboard, or Help opens):
 * arrow keys turn and tilt the model and +/- zoom it while the view has the focus, and Help lists the shortcuts.
 */
const TEXT: Record<Lang, { head: string; rows: [string, string][] }> = {
  en: {
    head: 'Keyboard',
    rows: [['← → ↑ ↓', 'Turn and tilt the model (view focused)'], ['+ −', 'Zoom in and out (view focused)'], ['E', 'Explode or assemble'], ['V', 'Next view mode'], ['A', 'Flow on or off'], ['T', 'Guided tour'], ['M', 'Dimensions'], ['G', 'Thrust and section'], ['H', 'Studio or hangar'], ['F', 'Studio or factory'], ['R', 'Reset the view'], ['Space', 'Run or stop'], ['Esc', 'Close']],
  },
  tr: {
    head: 'Klavye',
    rows: [['← → ↑ ↓', 'Modeli döndürür ve eğer (görünüm seçiliyken)'], ['+ −', 'Yakınlaştırır, uzaklaştırır (görünüm seçiliyken)'], ['E', 'Parçalara ayırır ya da toplar'], ['V', 'Sıradaki görünüm'], ['A', 'Akışı açar, kapatır'], ['T', 'Rehberli tur'], ['M', 'Ölçüler'], ['G', 'İtki ve kesit'], ['H', 'Stüdyo ya da hangar'], ['F', 'Stüdyo ya da fabrika'], ['R', 'Görünümü sıfırlar'], ['Boşluk', 'Hareketi başlatır, durdurur'], ['Esc', 'Kapatır']],
  },
};

const TURN = Math.PI / 18;

export function installKeys(app: App): void {
  const { stage, rig } = app;
  const view = stage.renderer.domElement;
  view.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || modeOf() === 'intro') return;
    const k = e.key;
    // during the tour the arrows step it (src/app/controls.ts); the zoom keys still work
    const step = modeOf() === 'tour' ? 0 : TURN;
    const move: [number, number, number] | undefined = k === 'ArrowLeft' ? [-step, 0, 1] : k === 'ArrowRight' ? [step, 0, 1] : k === 'ArrowUp' ? [0, -step, 1] : k === 'ArrowDown' ? [0, step, 1]
      : k === '+' || k === '=' ? [0, 0, 1 / 1.15] : k === '-' || k === '_' ? [0, 0, 1.15] : undefined;
    if (!move || (move[2] === 1 && !step)) return;
    e.preventDefault();
    const [turn, tilt, zoom] = move, { controls, camera } = stage, t = controls.target;
    const s = new Spherical().setFromVector3(camera.position.clone().sub(t));
    s.theta += turn;
    s.phi = MathUtils.clamp(s.phi + tilt, 0.05, controls.maxPolarAngle);
    s.radius = MathUtils.clamp(s.radius * zoom, controls.minDistance, controls.maxDistance);
    stage.hold(new Vector3().setFromSpherical(s).add(t), t.clone(), zoom !== 1, true);
  });

  const section = document.createElement('section');
  section.dataset.help = 'keys';
  const room = (id: string) => !!app.product.environments?.some((e) => e.id === id);
  const paint = () => {
    const x = TEXT[app.lang];
    const h = document.createElement('h3');
    h.textContent = x.head;
    const ul = document.createElement('ul');
    const has: Record<string, boolean> = { H: room('hangar'), F: room('factory'), E: rig.hasExplode, V: app.viewModes.length > 1, A: app.airflow.has, T: app.tour.length > 0, M: app.dimensions.has, G: app.regimes.has, Space: rig.hasAnimations, Boşluk: rig.hasAnimations };
    for (const [key, what] of x.rows) {
      if (has[key] === false) continue;
      const li = document.createElement('li'), keys = document.createElement('span'), chip = document.createElement('span'), text = document.createElement('span');
      keys.className = 'keys'; chip.className = 'chip'; chip.textContent = key; text.textContent = what;
      keys.append(chip); li.append(keys, text); ul.append(li);
    }
    section.replaceChildren(h, ul);
  };
  paint();
  app.bus.on('lang', paint);
  document.getElementById('help')?.append(section);
}
