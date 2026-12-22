import type { Lang } from './types';

const ui = {
  en: {
    parts: 'Parts', info: 'Info', explode: 'Explode', explodeAll: 'Explode all', assemble: 'Assemble',
    play: 'Spin', pause: 'Stop', viewFull: 'Normal', viewXray: 'X-ray', viewCasingoff: 'Casing off', viewLabel: 'View mode', airflow: 'Airflow', reset: 'Reset view', resetShort: 'Reset', tour: 'Tour', tourReset: 'Reset tour', help: 'Help', about: 'About',
    close: 'Close', model: 'Model', loading: 'Loading', language: 'Language', hotspots: 'Information points',
    eyebrow: 'Interactive 3D showcase', inspect: 'Inspect',
    introTitle: 'Show your machine in 3D', introLine: 'An interactive 3D showcase for machine makers: orbit a machine, take it apart, see through it and follow the flow inside.', sampleLabel: 'Sample product',
    tourPrev: 'Previous step', tourNext: 'Next step', tourExit: 'End', tourFinish: 'Finish', tourPaused: 'Tour paused', tourResume: 'Resume tour',
    tourLabel: 'Guided tour', collapse: 'Collapse', expand: 'Expand', sheet: 'Details',
    hintTouch: 'Drag to rotate · Tap a numbered point',
    hint: 'Drag to rotate · Click a numbered point',
    loadError: 'The model could not be loaded.', webglError: 'WebGL is not available in this browser.',
    failTitle: 'The 3D view could not start', webglHint: 'Try another browser, or switch on hardware acceleration in this browser\'s settings, then reload the page.', loadHint: 'Check your connection and reload the page.', reload: 'Reload', ctxLost: 'The graphics connection was interrupted.', ctxHint: 'This can happen when the device runs low on memory or the tab was in the background for a long time. Reload the page to continue.',
    helpTitle: 'Help', hMouse: 'Mouse', hTouch: 'Touch screen',
    gDrag: 'Drag', gRight: 'Right-drag', gWheel: 'Wheel', gHover: 'Hover', gClick: 'Click part', gDouble: 'Double-click', gOne: 'One finger', gTwo: 'Two fingers', gTap: 'Tap', gDoubleTap: 'Double-tap', gSheet: 'Bottom sheet',
    mDrag: 'Orbit around the model', mRight: 'Pan (Shift + drag does the same)', mWheel: 'Zoom (trackpad: two-finger scroll)', mHover: 'Highlight the part', mClick: 'Focus its category', mDouble: 'Focus the part; on empty space, reset the view',
    tOne: 'Orbit around the model', tTwo: 'Pinch to zoom, drag to pan', tTap: 'Highlight a part; tap empty space to clear', tDouble: 'Focus the part; on empty space, reset the view', tSheet: 'Swipe up or down to open or close it',
    aboutTitle: 'About Showroom', aboutWhat: 'What this is', aboutPerf: 'Performance', aboutStack: 'Built with', aboutCredits: 'Credits',
    aboutWhatText: 'A web showcase that lets customers inspect a machine in 3D: orbit it, explode it into parts, see through the casing, follow the airflow and take a guided tour, in English and Turkish.',
    aboutProduct: 'About this product',
    tbd: 'to be measured', live: 'live',
    aboutModelFile: '{a} as served; {b} with brotli', aboutGeometry: '{tri} triangles, {mesh} meshes', aboutApprox: 'about', aboutSecond: 's', aboutDev: 'For developers',
    aboutDrawnNote: 'The per-frame count is higher than the model\'s own triangles: see-through casings, part outlines and the shadow pass draw some parts more than once.',
    airflowLegend: 'Airflow colours', creditBy: 'Model by', creditSource: 'Source', creditLicense: 'Licence', creditChanges: 'Changes', creditScene: 'Scene figure',
    modelFallback: 'Model credit not provided.',
  },
  tr: {
    parts: 'Parçalar', info: 'Bilgi', explode: 'Ayır', explodeAll: 'Tümünü ayır', assemble: 'Birleştir',
    play: 'Döndür', pause: 'Durdur', viewFull: 'Normal', viewXray: 'Röntgen', viewCasingoff: 'Gövdesiz', viewLabel: 'Görünüm modu', airflow: 'Hava akışı', reset: 'Görünümü sıfırla', resetShort: 'Sıfırla', tour: 'Tur', tourReset: 'Turu sıfırla', help: 'Yardım', about: 'Hakkında',
    close: 'Kapat', model: 'Model', loading: 'Yükleniyor', language: 'Dil', hotspots: 'Bilgi noktaları',
    eyebrow: 'Etkileşimli 3B vitrin', inspect: 'İncele',
    introTitle: 'Makinenizi 3B gösterin', introLine: 'Makine üreticileri için etkileşimli 3B vitrin: makineyi döndürün, parçalarına ayırın, içini görün, içindeki akışı izleyin.', sampleLabel: 'Örnek ürün',
    tourPrev: 'Önceki adım', tourNext: 'Sonraki adım', tourExit: 'Bitir', tourFinish: 'Bitir', tourPaused: 'Tur duraklatıldı', tourResume: 'Turu sürdür',
    tourLabel: 'Rehberli tur', collapse: 'Daralt', expand: 'Genişlet', sheet: 'Ayrıntılar',
    hintTouch: 'Döndürmek için sürükleyin · Numaralı bir noktaya dokunun',
    hint: 'Döndürmek için sürükleyin · Numaralı bir noktaya tıklayın',
    loadError: 'Model yüklenemedi.', webglError: 'Bu tarayıcıda WebGL kullanılamıyor.',
    failTitle: '3B görünüm başlatılamadı', webglHint: 'Başka bir tarayıcı deneyin ya da bu tarayıcının ayarlarından donanım hızlandırmayı açıp sayfayı yenileyin.', loadHint: 'Bağlantınızı kontrol edip sayfayı yenileyin.', reload: 'Yenile', ctxLost: 'Grafik bağlantısı kesildi.', ctxHint: 'Cihazın belleği azaldığında ya da sekme uzun süre arka planda kaldığında olabilir. Devam etmek için sayfayı yenileyin.',
    helpTitle: 'Yardım', hMouse: 'Fare', hTouch: 'Dokunmatik ekran',
    gDrag: 'Sürükle', gRight: 'Sağ tuşla sürükle', gWheel: 'Tekerlek', gHover: 'Üzerine gel', gClick: 'Parçaya tıkla', gDouble: 'Çift tıkla', gOne: 'Tek parmak', gTwo: 'İki parmak', gTap: 'Dokun', gDoubleTap: 'Çift dokun', gSheet: 'Alt panel',
    mDrag: 'Modelin etrafında döndürür', mRight: 'Kaydırır (Shift + sürükle de aynısı)', mWheel: 'Yakınlaştırır (dokunmatik yüzey: iki parmakla kaydırma)', mHover: 'Parçayı vurgular', mClick: 'Kategorisine odaklanır', mDouble: 'Parçaya odaklanır; boş yerde görünümü sıfırlar',
    tOne: 'Modelin etrafında döndürür', tTwo: 'Açıp kapayarak yakınlaştırır, sürükleyerek kaydırır', tTap: 'Parçayı vurgular; boş yere dokununca kalkar', tDouble: 'Parçaya odaklanır; boş yerde görünümü sıfırlar', tSheet: 'Yukarı ya da aşağı kaydırarak açar veya kapatır',
    aboutTitle: 'Showroom hakkında', aboutWhat: 'Bu nedir?', aboutPerf: 'Performans', aboutStack: 'Kullanılan teknolojiler', aboutCredits: 'Künye',
    aboutWhatText: 'Müşterilerin bir makineyi 3B incelemesini sağlayan web vitrini: döndürün, parçalarına ayırın, gövdenin içini görün, hava akışını izleyin ve rehberli turla gezin; Türkçe ve İngilizce.',
    aboutProduct: 'Bu ürün hakkında',
    tbd: 'ölçülecek', live: 'canlı',
    aboutModelFile: 'Sunulduğu hâliyle {a}; brotli ile {b}', aboutGeometry: '{tri} üçgen, {mesh} parça (mesh)', aboutApprox: 'yaklaşık', aboutSecond: 'sn', aboutDev: 'Geliştiriciler için',
    aboutDrawnNote: 'Kare başına sayı, modelin kendi üçgen sayısından yüksektir: saydam gövdeler, parça dış hatları ve gölge geçişi bazı parçaları birden fazla kez çizer.',
    airflowLegend: 'Hava akışı renkleri', creditBy: 'Model:', creditSource: 'Kaynak', creditLicense: 'Lisans', creditChanges: 'Değişiklikler', creditScene: 'Sahne figürü',
    modelFallback: 'Model için atıf bilgisi verilmedi.',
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
    el.textContent = el.dataset.i18n === 'hint' && window.matchMedia('(pointer: coarse)').matches ? tu('hintTouch', lang) : text; // touch screens get the touch wording
    const btn = el.closest<HTMLElement>('[data-key]');
    if (btn) btn.title = `${btn.dataset.tip ? tu(btn.dataset.tip as UiKey, lang) : text} (${btn.dataset.key})`;
  });
  document.querySelectorAll<HTMLElement>('[data-i18n-aria]').forEach((el) => {
    el.setAttribute('aria-label', tu(el.dataset.i18nAria as UiKey, lang));
  });
}

// ---- information cards, dock and call to action (src/app/cards.ts, src/app/dock.ts) -------------------------------------
const uiCards = {
  en: {
    cardPrev: 'Previous information point', cardNext: 'Next information point',
    ctaDefault: 'Request a quote',
    ctaDemo: 'In your own product this button opens your sales form or an e-mail to your team.',
    copyLink: 'Copy link to this view', copied: 'Copied', copyFailed: 'Could not copy the link',
    specsTitle: 'Model facts', specsHint: 'counted in the 3D model', specSource: 'Source: model page',
    realTitle: 'Real engine', realName: 'Rolls-Royce Trent XWB-84',
    dockLabel: 'Controls',
  },
  tr: {
    cardPrev: 'Önceki bilgi noktası', cardNext: 'Sonraki bilgi noktası',
    ctaDefault: 'Teklif iste',
    ctaDemo: 'Kendi ürününüzde bu düğme teklif formunuzu ya da satış ekibinize hazır bir e-posta taslağı açar.',
    copyLink: 'Bu görünümün bağlantısını kopyala', copied: 'Kopyalandı', copyFailed: 'Bağlantı kopyalanamadı',
    specsTitle: 'Model verileri', specsHint: '3B modelde sayıldı', specSource: 'Kaynak: model sayfası',
    realTitle: 'Gerçek motor', realName: 'Rolls-Royce Trent XWB-84',
    dockLabel: 'Kontroller',
  },
} as const;

export type CardKey = keyof (typeof uiCards)['en'];
export const tc = (key: CardKey, lang: Lang): string => uiCards[lang][key];
// ---- environment toggle (scene package) -------------------------------------------------------
const envUi = {
  en: { envLabel: 'Environment', envStudio: 'Studio', envHangar: 'Hangar', envToHangar: 'Show in the hangar', envFactory: 'Factory', envToFactory: 'Show in the factory', envToStudio: 'Show in the studio', envParked: 'The engine is parked here: airflow is off' },
  tr: { envLabel: 'Ortam', envStudio: 'Stüdyo', envHangar: 'Hangar', envToHangar: 'Hangarda göster', envFactory: 'Fabrika', envToFactory: 'Fabrikada göster', envToStudio: 'Stüdyoda göster', envParked: 'Motor hangarda çalışmıyor, hava akışı kapandı' },
} as const;
export type EnvKey = keyof (typeof envUi)['en'];
export const te = (key: keyof (typeof envUi)['en'], lang: Lang): string => envUi[lang][key];
// ---- v2: story mode, operating regimes, section (kept apart from the v1 table above) -------------------------------------

const v2 = {
  en: {
    storyEntry: 'Story', storyTitle: 'How thrust is made', storyLabel: 'Story',
    storyInvite: 'Watch how thrust is made in {s} seconds, then tour each part',
    storyPrev: 'Previous step', storyNext: 'Next step', storyPause: 'Pause story', storyPlay: 'Resume story', storyReplay: 'Watch again', storyClose: 'Close story',
    storyStep: 'Step',
    regimeLabel: 'Operating mode', sectionLabel: 'Section', sectionOff: 'Off', engineControls: 'Thrust and section controls', engineBtn: 'Thrust & section',
    dimsBtn: 'Dimensions', dimsOn: 'Dimensions on', dimsOff: 'Dimensions off',
  },
  tr: {
    storyEntry: 'Hikâye', storyTitle: 'İtki nasıl üretilir', storyLabel: 'Hikâye',
    storyInvite: 'İtkinin {s} saniyede nasıl üretildiğini izleyin, sonra her parçayı gezin',
    storyPrev: 'Önceki adım', storyNext: 'Sonraki adım', storyPause: 'Hikâyeyi duraklat', storyPlay: 'Hikâyeyi sürdür', storyReplay: 'Yeniden izle', storyClose: 'Hikâyeyi kapat',
    storyStep: 'Adım',
    regimeLabel: 'Çalışma durumu', sectionLabel: 'Kesit', sectionOff: 'Kapalı', engineControls: 'İtki ve kesit kontrolleri', engineBtn: 'İtki ve kesit',
    dimsBtn: 'Ölçüler', dimsOn: 'Ölçüler açık', dimsOff: 'Ölçüler kapalı',
  },
} as const;

export type V2Key = keyof (typeof v2)['en'];
export const tv = (key: V2Key, lang: Lang): string => v2[lang][key];
// ---- v2: embed mode, embed configurator, save as PNG (src/app/embed.ts, embedConfig.ts, snapshot.ts) -------------------------
const ex = {
  en: {
    shareLabel: 'Share', shareVia: 'Share via…', shareQr: 'QR code of this view', shareTitle: 'Share this view',
    snapLabel: 'Save PNG', snapSaved: 'Image saved', snapFailed: 'Could not save the image', snapModel: 'Model', snapModified: 'modified',
    embedBtn: 'Embed', embedTitle: 'Embed Showroom',
    embedIntro: 'Pick what the embedded viewer shows, then paste the code into your page.',
    ePreview: 'Preview', eOptions: 'Options', eCode: 'Code to paste',
    eLang: 'Language', eAccent: 'Accent colour', eAccentReset: 'Default', eEnv: 'Environment', eStudio: 'Studio', eHangar: 'Hangar', eFactory: 'Factory',
    eAirflow: 'Airflow on at the start', eStory: 'Start the story automatically', eBg: 'Background', eBgSolid: 'Studio', eBgClear: 'Transparent',
    eTools: 'Tools in the bar', eSize: 'Size (px)', eWidth: 'Width', eHeight: 'Height',
    eCopy: 'Copy', eCopied: 'Copied', eCopyFailed: 'Could not copy: select the code and copy it', eCredit: 'The model credit line stays in the embed (CC BY 4.0).', eAllow: 'Keep the allow attribute: fullscreen lets the viewer go full screen, and xr-spatial-tracking lets AR work inside the frame.',
    eFrameTitle: '3D showcase',
    arBtn: 'View in AR', arTitle: 'See it in your space', arAbout: 'AR', tool_ar: 'View in AR',
    arHint: 'Point at the floor and move slowly', arMove: 'Tap to move', arClose: 'Close AR', arDenied: 'AR needs camera permission', arFailed: 'AR could not start',
    tool_explode: 'Explode', tool_play: 'Spin / run', tool_view: 'View mode', tool_airflow: 'Airflow', tool_reset: 'Reset', tool_tour: 'Tour', tool_env: 'Environment',
    tool_engine: 'Thrust & section', tool_story: 'Story', tool_dims: 'Dimensions', tool_png: 'Save PNG', tool_lang: 'Language switch', tool_about: 'About', tool_help: 'Help',
  },
  tr: {
    shareLabel: 'Paylaş', shareVia: 'Şununla paylaş…', shareQr: 'Bu görünümün QR kodu', shareTitle: 'Bu görünümü paylaş',
    snapLabel: 'PNG kaydet', snapSaved: 'Görsel kaydedildi', snapFailed: 'Görsel kaydedilemedi', snapModel: 'Model', snapModified: 'değiştirildi',
    embedBtn: 'Göm', embedTitle: "Showroom'u sitenize gömün",
    embedIntro: 'Gömülü görüntüleyicinin neyi göstereceğini seçin, sonra kodu sayfanıza yapıştırın.',
    ePreview: 'Önizleme', eOptions: 'Seçenekler', eCode: 'Yapıştırılacak kod',
    eLang: 'Dil', eAccent: 'Vurgu rengi', eAccentReset: 'Varsayılan', eEnv: 'Ortam', eStudio: 'Stüdyo', eHangar: 'Hangar', eFactory: 'Fabrika',
    eAirflow: 'Hava akışı başlangıçta açık', eStory: 'Hikâyeyi kendiliğinden başlat', eBg: 'Arka plan', eBgSolid: 'Stüdyo', eBgClear: 'Saydam',
    eTools: 'Çubuktaki araçlar', eSize: 'Boyut (px)', eWidth: 'Genişlik', eHeight: 'Yükseklik',
    eCopy: 'Kopyala', eCopied: 'Kopyalandı', eCopyFailed: 'Kopyalanamadı: kodu seçip kopyalayın', eCredit: 'Model atıf satırı gömülü görünümde de kalır (CC BY 4.0).', eAllow: 'allow özniteliğini bırakın: fullscreen tam ekrana, xr-spatial-tracking çerçeve içinde AR\'a izin verir.',
    eFrameTitle: '3B vitrin',
    arBtn: "AR'da gör", arTitle: 'Kendi ortamınızda görün', arAbout: 'AR', tool_ar: "AR'da gör",
    arHint: 'Telefonu zemine doğrultun ve yavaşça gezdirin', arMove: 'Taşımak için dokunun', arClose: "AR'ı kapat", arDenied: 'AR için kamera izni gerekli', arFailed: 'AR başlatılamadı',
    tool_explode: 'Ayır', tool_play: 'Dönüş / çalışma', tool_view: 'Görünüm modu', tool_airflow: 'Hava akışı', tool_reset: 'Sıfırla', tool_tour: 'Tur', tool_env: 'Ortam',
    tool_engine: 'İtki ve kesit', tool_story: 'Hikâye', tool_dims: 'Ölçüler', tool_png: 'PNG kaydet', tool_lang: 'Dil seçici', tool_about: 'Hakkında', tool_help: 'Yardım',
  },
} as const;

export type ExKey = keyof (typeof ex)['en'];
export const tx = (key: ExKey, lang: Lang): string => ex[lang][key];

/** The query as the page was opened with it: the address is rewritten while the other product shows. */
const search = typeof location === 'undefined' ? '' : location.search;
/** The language a visitor gets without `lang` in the hash: the query's (`?lang=tr`), else Turkish when the browser's first language is Turkish, else English. */
export function defaultLang(): Lang {
  const q = /[?&]lang=(tr|en)\b/.exec(search);
  if (q) return q[1] as Lang;
  const l = ((typeof navigator !== 'undefined' && (navigator.languages?.[0] ?? navigator.language)) || '').toLowerCase();
  return l.startsWith('tr') ? 'tr' : 'en';
}
/** `lang` from the address when it is valid, else the browser default. */
export function langFrom(h: URLSearchParams): Lang {
  const v = h.get('lang');
  return v === 'tr' || v === 'en' ? v : defaultLang();
}
