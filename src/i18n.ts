import type { Lang } from './types';

const ui = {
  en: {
    parts: 'Parts', info: 'Info', explode: 'Explode',
    play: 'Play', pause: 'Pause', viewFull: 'Full', viewXray: 'X-ray', viewCasingoff: 'Casing off', viewLabel: 'View mode', airflow: 'Airflow', reset: 'Reset view', resetShort: 'Reset', tour: 'Tour', tourReset: 'Reset tour', help: 'Help', about: 'About',
    close: 'Close', model: 'Model', loading: 'Loading', language: 'Language', hotspots: 'Information points',
    eyebrow: 'Interactive 3D showcase', inspect: 'Inspect',
    introTitle: 'Show your machine in 3D', introLine: 'An interactive 3D showcase for machine manufacturers. One JSON file and one model per product: orbit, take it apart, see through it, follow the airflow, take a guided tour.', sampleLabel: 'Sample product', scaleNote: 'Not to scale',
    tourPrev: 'Previous step', tourNext: 'Next step', tourExit: 'End tour', tourFinish: 'Finish', tourPaused: 'Tour paused', tourResume: 'Resume tour',
    tourLabel: 'Guided tour', collapse: 'Collapse', expand: 'Expand', sheet: 'Details',
    hint: 'Drag to rotate, right-drag or two fingers to pan, scroll or pinch to zoom, double-click a part to focus',
    loadError: 'The model could not be loaded.', webglError: 'WebGL is not available in this browser.',
    helpTitle: 'Keyboard shortcuts',
    kExplode: 'Explode or assemble', kView: 'Cycle view: full, X-ray, casing off', kAirflow: 'Show the airflow', kPlay: 'Play or pause motion', kReset: 'Reset view', kPan: 'Hold and drag to pan (or right-drag)',
    kTour: 'Start the tour, or restart it', kSteps: 'Tour: previous or next step', kHelp: 'Show this help', kEsc: 'Close panel, popover or tour',
    aboutTitle: 'About this showcase', aboutWhat: 'What this is', aboutHow: 'For manufacturers', aboutSample: 'This sample', aboutPerf: 'Performance', aboutStack: 'Built with', aboutCredits: 'Credits',
    aboutWhatText: 'A web showcase that lets customers inspect a machine in 3D: orbit it, explode it into parts, see through the casing, follow the airflow and take a guided tour, in English and Turkish.',
    aboutHowText: 'Each product is one model file (GLB) and one JSON file that describes its parts, information points, tour and texts. Swap those two files and the page shows your machine; no code change.',
    aboutPerfNote: 'Placeholders until measured on the release build.', tbd: 'to be measured',
    airflowLegend: 'Airflow colours', creditBy: 'Model by', creditSource: 'Source', creditLicense: 'Licence', creditChanges: 'Changes',
    modelFallback: 'Model credit not provided.',
  },
  tr: {
    parts: 'Parçalar', info: 'Bilgi', explode: 'Patlat',
    play: 'Oynat', pause: 'Duraklat', viewFull: 'Tam', viewXray: 'Röntgen', viewCasingoff: 'Kasasız', viewLabel: 'Görünüm modu', airflow: 'Hava akışı', reset: 'Görünümü sıfırla', resetShort: 'Sıfırla', tour: 'Tur', tourReset: 'Turu baştan başlat', help: 'Yardım', about: 'Hakkında',
    close: 'Kapat', model: 'Model', loading: 'Yükleniyor', language: 'Dil', hotspots: 'Bilgi noktaları',
    eyebrow: 'Etkileşimli 3B vitrin', inspect: 'İncele',
    introTitle: 'Makinenizi 3B gösterin', introLine: 'Makine üreticileri için etkileşimli 3B vitrin. Ürün başına bir JSON dosyası ve bir model: döndürün, parçalarına ayırın, içini görün, hava akışını izleyin, rehberli turla gezin.', sampleLabel: 'Örnek ürün', scaleNote: 'Ölçeksiz',
    tourPrev: 'Önceki adım', tourNext: 'Sonraki adım', tourExit: 'Turu bitir', tourFinish: 'Bitir', tourPaused: 'Tur duraklatıldı', tourResume: 'Turu sürdür',
    tourLabel: 'Rehberli tur', collapse: 'Daralt', expand: 'Genişlet', sheet: 'Ayrıntılar',
    hint: 'Döndürmek için sürükleyin, kaydırmak için sağ tuşla sürükleyin ya da iki parmak kullanın, yakınlaştırmak için kaydırın ya da iki parmakla açın, odaklanmak için parçaya çift tıklayın',
    loadError: 'Model yüklenemedi.', webglError: 'Bu tarayıcıda WebGL kullanılamıyor.',
    helpTitle: 'Klavye kısayolları',
    kExplode: 'Patlat ya da birleştir', kView: 'Görünümü değiştir: tam, röntgen, kasasız', kAirflow: 'Hava akışını göster', kPlay: 'Hareketi başlat ya da durdur', kReset: 'Görünümü sıfırla', kPan: 'Basılı tutup sürükleyin: kaydır (ya da sağ tuşla sürükleyin)',
    kTour: 'Turu başlat ya da baştan başlat', kSteps: 'Tur: önceki ya da sonraki adım', kHelp: 'Bu yardımı göster', kEsc: 'Paneli, açılır pencereyi ya da turu kapat',
    aboutTitle: 'Bu vitrin hakkında', aboutWhat: 'Bu nedir', aboutHow: 'Üreticiler için', aboutSample: 'Bu örnek', aboutPerf: 'Performans', aboutStack: 'Kullanılanlar', aboutCredits: 'Künye',
    aboutWhatText: 'Müşterilerin bir makineyi 3B incelemesini sağlayan web vitrini: döndürün, parçalarına ayırın, kasanın içini görün, hava akışını izleyin ve rehberli turla gezin; Türkçe ve İngilizce.',
    aboutHowText: 'Her ürün bir model dosyası (GLB) ve parçalarını, bilgi noktalarını, turunu ve metinlerini anlatan bir JSON dosyasıdır. İki dosyayı değiştirin, sayfa sizin makinenizi gösterir; kod değişmez.',
    aboutPerfNote: 'Yayın sürümünde ölçülene kadar yer tutucudur.', tbd: 'ölçülecek',
    airflowLegend: 'Hava akışı renkleri', creditBy: 'Model:', creditSource: 'Kaynak', creditLicense: 'Lisans', creditChanges: 'Değişiklikler',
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
