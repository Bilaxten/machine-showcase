import type { Lang } from './types';

const ui = {
  en: {
    parts: 'Parts', specs: 'Specifications', specsTab: 'Specs', info: 'Info', explode: 'Explode',
    play: 'Play', pause: 'Pause', xray: 'X-ray', casing: 'Casing off', airflow: 'Airflow', reset: 'Reset view', resetShort: 'Reset', tour: 'Tour', help: 'Help', about: 'About',
    close: 'Close', model: 'Model', loading: 'Loading', language: 'Language', hotspots: 'Information points',
    eyebrow: 'Interactive 3D showcase', tourStart: 'Guided tour', explore: 'Explore freely',
    tourPrev: 'Previous step', tourNext: 'Next step', tourExit: 'End tour', tourFinish: 'Finish', tourPaused: 'Tour paused', tourResume: 'Resume',
    tourLabel: 'Guided tour', collapse: 'Collapse', expand: 'Expand', sheet: 'Details',
    hint: 'Drag to rotate, scroll or pinch to zoom, double-tap a part to focus',
    loadError: 'The model could not be loaded.', webglError: 'WebGL is not available in this browser.',
    helpTitle: 'Keyboard shortcuts',
    kExplode: 'Explode or assemble', kXray: 'X-ray the housing', kCasing: 'Remove the outer casing', kAirflow: 'Show the airflow', kPlay: 'Play or pause motion', kReset: 'Reset view',
    kTour: 'Start the guided tour', kSteps: 'Tour: previous or next step', kHelp: 'Show this help', kEsc: 'Close panel, popover or tour',
    aboutTitle: 'About this showcase', aboutWhat: 'What it is', aboutHow: 'How it is built', aboutPerf: 'Performance',
    airflowLegend: 'Airflow colours', aboutModel: 'Model and licence', aboutStack: 'Built with',
    aboutWhatDefault: 'An interactive 3D showcase of one product.',
    aboutHowDefault: 'Every product is one JSON file plus one model file.',
    modelFallback: 'Model credit not provided.',
  },
  tr: {
    parts: 'Parçalar', specs: 'Teknik özellikler', specsTab: 'Özellikler', info: 'Bilgi', explode: 'Patlat',
    play: 'Oynat', pause: 'Duraklat', xray: 'Röntgen', casing: 'Kasasız', airflow: 'Hava akışı', reset: 'Görünümü sıfırla', resetShort: 'Sıfırla', tour: 'Tur', help: 'Yardım', about: 'Hakkında',
    close: 'Kapat', model: 'Model', loading: 'Yükleniyor', language: 'Dil', hotspots: 'Bilgi noktaları',
    eyebrow: 'Etkileşimli 3B vitrin', tourStart: 'Rehberli tur', explore: 'Serbest keşfet',
    tourPrev: 'Önceki adım', tourNext: 'Sonraki adım', tourExit: 'Turu bitir', tourFinish: 'Bitir', tourPaused: 'Tur duraklatıldı', tourResume: 'Devam et',
    tourLabel: 'Rehberli tur', collapse: 'Daralt', expand: 'Genişlet', sheet: 'Ayrıntılar',
    hint: 'Döndürmek için sürükleyin, yakınlaştırmak için kaydırın ya da iki parmakla açın, odaklanmak için parçaya çift dokunun',
    loadError: 'Model yüklenemedi.', webglError: 'Bu tarayıcıda WebGL kullanılamıyor.',
    helpTitle: 'Klavye kısayolları',
    kExplode: 'Patlat ya da birleştir', kXray: 'Gövdeyi saydamlaştır', kCasing: 'Dış kasayı kaldır', kAirflow: 'Hava akışını göster', kPlay: 'Hareketi başlat ya da durdur', kReset: 'Görünümü sıfırla',
    kTour: 'Rehberli turu başlat', kSteps: 'Tur: önceki ya da sonraki adım', kHelp: 'Bu yardımı göster', kEsc: 'Paneli, açılır pencereyi ya da turu kapat',
    aboutTitle: 'Bu vitrin hakkında', aboutWhat: 'Nedir', aboutHow: 'Nasıl yapıldı', aboutPerf: 'Performans',
    airflowLegend: 'Hava akışı renkleri', aboutModel: 'Model ve lisans', aboutStack: 'Kullanılanlar',
    aboutWhatDefault: 'Tek bir ürünün etkileşimli 3B vitrini.',
    aboutHowDefault: 'Her ürün bir JSON dosyası ve bir model dosyasıdır.',
    modelFallback: 'Model bilgisi verilmedi.',
  },
} as const;

export type UiKey = keyof (typeof ui)['en'];
export const tu = (key: UiKey, lang: Lang): string => ui[lang][key];

/**
 * Fills every [data-i18n] (text), [data-i18n-aria] (aria-label) element. An element with data-key
 * also gets a title tooltip that names its keyboard shortcut.
 */
export function applyI18n(lang: Lang): void {
  document.documentElement.lang = lang;
  document.querySelectorAll<HTMLElement>('[data-i18n]').forEach((el) => {
    const text = tu(el.dataset.i18n as UiKey, lang);
    el.textContent = text;
    const btn = el.closest<HTMLElement>('[data-key]');
    if (btn) btn.title = `${btn.dataset.tip ? tu(btn.dataset.tip as UiKey, lang) : text} (${btn.dataset.key})`;
  });
  document.querySelectorAll<HTMLElement>('[data-i18n-aria]').forEach((el) => {
    el.setAttribute('aria-label', tu(el.dataset.i18nAria as UiKey, lang));
  });
}
