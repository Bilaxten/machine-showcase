import type { Lang } from './types';

const ui = {
  en: {
    parts: 'Parts', specs: 'Specifications', explode: 'Explode', explodeBtn: 'Explode', assemble: 'Assemble',
    motion: 'Run motion', pause: 'Pause motion', ghost: 'Ghost housing', close: 'Close', model: 'Model',
    hint: 'Drag to rotate, scroll or pinch to zoom, double-tap a part to focus', loading: 'Loading',
    partsBtn: 'Parts', specsBtn: 'Specs', loadError: 'The model could not be loaded.', webglError: 'WebGL is not available in this browser.',
    resetView: 'Reset view', language: 'Language', hotspots: 'Information points',
  },
  tr: {
    parts: 'Parçalar', specs: 'Teknik özellikler', explode: 'Patlat', explodeBtn: 'Patlat', assemble: 'Birleştir',
    motion: 'Hareketi başlat', pause: 'Hareketi durdur', ghost: 'Gövdeyi saydamlaştır', close: 'Kapat', model: 'Model',
    hint: 'Döndürmek için sürükleyin, yakınlaştırmak için kaydırın ya da iki parmakla açın, odaklanmak için parçaya çift dokunun', loading: 'Yükleniyor',
    partsBtn: 'Parçalar', specsBtn: 'Özellikler', loadError: 'Model yüklenemedi.', webglError: 'Bu tarayıcıda WebGL kullanılamıyor.',
    resetView: 'Görünümü sıfırla', language: 'Dil', hotspots: 'Bilgi noktaları',
  },
} as const;

export type UiKey = keyof (typeof ui)['en'];
export const tu = (key: UiKey, lang: Lang): string => ui[lang][key];

/** Fills every [data-i18n] / [data-i18n-aria] element. */
export function applyI18n(lang: Lang): void {
  document.documentElement.lang = lang;
  document.querySelectorAll<HTMLElement>('[data-i18n]').forEach((el) => {
    el.textContent = tu(el.dataset.i18n as UiKey, lang);
  });
  document.querySelectorAll<HTMLElement>('[data-i18n-aria]').forEach((el) => {
    el.setAttribute('aria-label', tu(el.dataset.i18nAria as UiKey, lang));
  });
}
