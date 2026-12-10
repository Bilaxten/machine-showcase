import type { Lang } from './types';

const ui = {
  en: {
    parts: 'Parts', info: 'Info', explode: 'Explode', explodeAll: 'Explode all', assemble: 'Assemble',
    play: 'Play', pause: 'Pause', viewFull: 'Full', viewXray: 'X-ray', viewCasingoff: 'Casing off', viewLabel: 'View mode', airflow: 'Airflow', reset: 'Reset view', resetShort: 'Reset', tour: 'Tour', tourReset: 'Reset tour', help: 'Help', about: 'About',
    close: 'Close', model: 'Model', loading: 'Loading', language: 'Language', hotspots: 'Information points',
    eyebrow: 'Interactive 3D showcase', inspect: 'Inspect',
    introTitle: 'Show your machine in 3D', introLine: 'An interactive 3D showcase for machine manufacturers. One JSON file and one model per product: orbit, take it apart, see through it, follow the airflow, take a guided tour.', sampleLabel: 'Sample product',
    tourPrev: 'Previous step', tourNext: 'Next step', tourExit: 'End tour', tourFinish: 'Finish', tourPaused: 'Tour paused', tourResume: 'Resume tour',
    tourLabel: 'Guided tour', collapse: 'Collapse', expand: 'Expand', sheet: 'Details',
    hint: 'Drag to rotate, right-drag or two fingers to pan, scroll or pinch to zoom, double-click a part to focus',
    loadError: 'The model could not be loaded.', webglError: 'WebGL is not available in this browser.',
    helpTitle: 'Help', hControls: 'Controls', hKeys: 'Keyboard', hMouse: 'Mouse', hTouch: 'Touch screen', hExplodeBtn: 'Explode all',
    cExplode: 'Slider: take the model apart by hand, from 0 to 100 %', cExplodeBtn: 'Button: plays the full explode, press again to play it back together', cPlay: 'Starts or stops the moving parts (rotors, spools)',
    cView: 'Cycles Full, X-ray (casing see-through) and Casing off', cAirflow: 'Shows the airflow with its colour legend', cReset: 'Returns the camera to the start view',
    cTour: 'Starts the guided tour; while it runs the button restarts it', cParts: 'List of parts: click a category for its information point, a part to focus it, the arrow to expand', cLang: 'Switches the language, also on the start screen',
    gDrag: 'Drag', gRight: 'Right-drag', gWheel: 'Wheel', gHover: 'Hover', gClick: 'Click part', gDouble: 'Double-click', gOne: 'One finger', gTwo: 'Two fingers', gTap: 'Tap', gDoubleTap: 'Double-tap', gSheet: 'Bottom sheet',
    mDrag: 'Orbit around the model', mRight: 'Pan (Shift + drag does the same)', mWheel: 'Zoom in and out (trackpad: two-finger scroll)', mHover: 'Highlights the part and its row in the list', mClick: 'Focuses the part\'s category (same as its list row)', mDouble: 'Focuses that part; on empty space, resets the view',
    tOne: 'Drag to orbit', tTwo: 'Pinch to zoom, drag together to pan', tTap: 'Highlights the part; a tap on empty space clears it', tDouble: 'Focuses that part; on empty space, resets the view', tSheet: 'Swipe the Parts / Info sheet up or down',
    kExplode: 'Explode or assemble (plays the full motion)', kView: 'Cycle view: full, X-ray, casing off', kAirflow: 'Show the airflow', kPlay: 'Play or pause motion', kReset: 'Reset view', kPan: 'Hold and drag to pan (or right-drag)',
    kTour: 'Start the tour, or restart it', kSteps: 'Tour: previous or next step', kHelp: 'Show this help', kEsc: 'Close panel, popover or tour',
    aboutTitle: 'About this showcase', aboutWhat: 'What this is', aboutHow: 'For manufacturers', aboutSample: 'This sample', aboutPerf: 'Performance', aboutStack: 'Built with', aboutCredits: 'Credits',
    aboutWhatText: 'A web showcase that lets customers inspect a machine in 3D: orbit it, explode it into parts, see through the casing, follow the airflow and take a guided tour, in English and Turkish.',
    aboutHowText: 'Each product is one model file (GLB) and one JSON file that describes its parts, information points, tour and texts. Swap those two files and the page shows your machine; no code change.',
    aboutPerfNote: 'Values marked live are read on your device right now.', tbd: 'to be measured', live: 'live',
    airflowLegend: 'Airflow colours', creditBy: 'Model by', creditSource: 'Source', creditLicense: 'Licence', creditChanges: 'Changes',
    modelFallback: 'Model credit not provided.',
  },
  tr: {
    parts: 'Parçalar', info: 'Bilgi', explode: 'Patlat', explodeAll: 'Tümünü patlat', assemble: 'Birleştir',
    play: 'Oynat', pause: 'Duraklat', viewFull: 'Tam', viewXray: 'Röntgen', viewCasingoff: 'Kasasız', viewLabel: 'Görünüm modu', airflow: 'Hava akışı', reset: 'Görünümü sıfırla', resetShort: 'Sıfırla', tour: 'Tur', tourReset: 'Turu baştan başlat', help: 'Yardım', about: 'Hakkında',
    close: 'Kapat', model: 'Model', loading: 'Yükleniyor', language: 'Dil', hotspots: 'Bilgi noktaları',
    eyebrow: 'Etkileşimli 3B vitrin', inspect: 'İncele',
    introTitle: 'Makinenizi 3B gösterin', introLine: 'Makine üreticileri için etkileşimli 3B vitrin. Ürün başına bir JSON dosyası ve bir model: döndürün, parçalarına ayırın, içini görün, hava akışını izleyin, rehberli turla gezin.', sampleLabel: 'Örnek ürün',
    tourPrev: 'Önceki adım', tourNext: 'Sonraki adım', tourExit: 'Turu bitir', tourFinish: 'Bitir', tourPaused: 'Tur duraklatıldı', tourResume: 'Turu sürdür',
    tourLabel: 'Rehberli tur', collapse: 'Daralt', expand: 'Genişlet', sheet: 'Ayrıntılar',
    hint: 'Döndürmek için sürükleyin, kaydırmak için sağ tuşla sürükleyin ya da iki parmak kullanın, yakınlaştırmak için kaydırın ya da iki parmakla açın, odaklanmak için parçaya çift tıklayın',
    loadError: 'Model yüklenemedi.', webglError: 'Bu tarayıcıda WebGL kullanılamıyor.',
    helpTitle: 'Yardım', hControls: 'Kontroller', hKeys: 'Klavye', hMouse: 'Fare', hTouch: 'Dokunmatik ekran', hExplodeBtn: 'Tümünü patlat',
    cExplode: 'Kaydırıcı: modeli elle, 0 ile 100 % arasında parçalarına ayırır', cExplodeBtn: 'Düğme: tam patlamayı oynatır, tekrar basınca geri birleştirir', cPlay: 'Hareketli parçaları (rotorlar, miller) başlatır ya da durdurur',
    cView: 'Tam, Röntgen (kasa saydam) ve Kasasız görünümleri arasında geçer', cAirflow: 'Hava akışını renk açıklamasıyla gösterir', cReset: 'Kamerayı başlangıç görünümüne döndürür',
    cTour: 'Rehberli turu başlatır; tur sürerken düğme turu baştan başlatır', cParts: 'Parça listesi: kategoriye tıklayınca bilgi noktası, parçaya tıklayınca odak, oka tıklayınca alt parçalar açılır', cLang: 'Dili değiştirir, başlangıç ekranında da var',
    gDrag: 'Sürükle', gRight: 'Sağ tuşla sürükle', gWheel: 'Tekerlek', gHover: 'Üzerine gel', gClick: 'Parçaya tıkla', gDouble: 'Çift tıkla', gOne: 'Tek parmak', gTwo: 'İki parmak', gTap: 'Dokun', gDoubleTap: 'Çift dokun', gSheet: 'Alt panel',
    mDrag: 'Modelin etrafında döndürür', mRight: 'Kaydırır (Shift + sürükle de aynısı)', mWheel: 'Yakınlaştırır ve uzaklaştırır (dokunmatik yüzey: iki parmakla kaydırma)', mHover: 'Parçayı ve listedeki satırını vurgular', mClick: 'Parçanın kategorisine odaklanır (listedeki satırıyla aynı)', mDouble: 'O parçaya odaklanır; boş yerde görünümü sıfırlar',
    tOne: 'Sürükleyerek döndürür', tTwo: 'Sıkıştırarak yakınlaştırır, birlikte sürükleyerek kaydırır', tTap: 'Parçayı vurgular; boş yere dokunmak vurguyu kaldırır', tDouble: 'O parçaya odaklanır; boş yerde görünümü sıfırlar', tSheet: 'Parçalar / Bilgi panelini yukarı ya da aşağı çekin',
    kExplode: 'Patlat ya da birleştir (tam hareketi oynatır)', kView: 'Görünümü değiştir: tam, röntgen, kasasız', kAirflow: 'Hava akışını göster', kPlay: 'Hareketi başlat ya da durdur', kReset: 'Görünümü sıfırla', kPan: 'Basılı tutup sürükleyin: kaydır (ya da sağ tuşla sürükleyin)',
    kTour: 'Turu başlat ya da baştan başlat', kSteps: 'Tur: önceki ya da sonraki adım', kHelp: 'Bu yardımı göster', kEsc: 'Paneli, açılır pencereyi ya da turu kapat',
    aboutTitle: 'Bu vitrin hakkında', aboutWhat: 'Bu nedir', aboutHow: 'Üreticiler için', aboutSample: 'Bu örnek', aboutPerf: 'Performans', aboutStack: 'Kullanılanlar', aboutCredits: 'Künye',
    aboutWhatText: 'Müşterilerin bir makineyi 3B incelemesini sağlayan web vitrini: döndürün, parçalarına ayırın, kasanın içini görün, hava akışını izleyin ve rehberli turla gezin; Türkçe ve İngilizce.',
    aboutHowText: 'Her ürün bir model dosyası (GLB) ve parçalarını, bilgi noktalarını, turunu ve metinlerini anlatan bir JSON dosyasıdır. İki dosyayı değiştirin, sayfa sizin makinenizi gösterir; kod değişmez.',
    aboutPerfNote: 'Canlı işaretli değerler şu an kendi cihazınızda okunur.', tbd: 'ölçülecek', live: 'canlı',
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
