import type { Lang } from './types';

const ui = {
  en: {
    parts: 'Parts', info: 'Info', explode: 'Explode', explodeAll: 'Explode all', assemble: 'Assemble',
    play: 'Play', pause: 'Pause', viewFull: 'Normal', viewXray: 'X-ray', viewCasingoff: 'Cowls off', viewLabel: 'View mode', airflow: 'Airflow', reset: 'Reset view', resetShort: 'Reset', tour: 'Tour', tourReset: 'Reset tour', help: 'Help', about: 'About',
    close: 'Close', model: 'Model', loading: 'Loading', language: 'Language', hotspots: 'Information points',
    eyebrow: 'Interactive 3D showcase', inspect: 'Inspect',
    introTitle: 'Show your machine in 3D', introLine: 'An interactive 3D showcase for machine manufacturers. Orbit the product, take it apart, see through it, follow the airflow, take a guided tour, or place it in your own space with AR.', sampleLabel: 'Sample product',
    tourPrev: 'Previous step', tourNext: 'Next step', tourExit: 'End tour', tourFinish: 'Finish', tourPaused: 'Tour paused', tourResume: 'Resume tour',
    tourLabel: 'Guided tour', collapse: 'Collapse', expand: 'Expand', sheet: 'Details',
    hintTouch: 'Drag to rotate, two fingers to pan, pinch to zoom, double-tap a part to focus',
    hint: 'Drag to rotate, right-drag or two fingers to pan, scroll or pinch to zoom, double-click a part to focus',
    loadError: 'The model could not be loaded.', webglError: 'WebGL is not available in this browser.',
    failTitle: 'The 3D view could not start', webglHint: 'Try another browser, or switch on hardware acceleration in this browser\'s settings, then reload the page.', loadHint: 'Check your connection and reload the page.', reload: 'Reload', ctxLost: 'The graphics connection was interrupted.', ctxHint: 'This can happen when the device runs low on memory or the tab was in the background for a long time. Reload the page to continue.',
    helpTitle: 'Help', hMouse: 'Mouse', hTouch: 'Touch screen',
    gDrag: 'Drag', gRight: 'Right-drag', gWheel: 'Wheel', gHover: 'Hover', gClick: 'Click part', gDouble: 'Double-click', gOne: 'One finger', gTwo: 'Two fingers', gTap: 'Tap', gDoubleTap: 'Double-tap', gSheet: 'Bottom sheet',
    mDrag: 'Orbit around the model', mRight: 'Pan (Shift + drag does the same)', mWheel: 'Zoom in and out (trackpad: two-finger scroll)', mHover: 'Highlights the part and its row in the list', mClick: 'Focuses the part\'s category (same as its list row)', mDouble: 'Focuses that part; on empty space, resets the view',
    tOne: 'Orbits around the model', tTwo: 'Pinching zooms; dragging together pans', tTap: 'Highlights the part; a tap on empty space clears it', tDouble: 'Focuses that part; on empty space, resets the view', tSheet: 'Opens or closes the Parts / Info sheet when swiped up or down',
    aboutTitle: 'About this showcase', aboutWhat: 'What this is', aboutPerf: 'Performance', aboutStack: 'Built with', aboutCredits: 'Credits',
    aboutWhatText: 'A web showcase that lets customers inspect a machine in 3D: orbit it, explode it into parts, see through the casing, follow the airflow and take a guided tour, in English and Turkish.',
    aboutProduct: 'About this product',
    tbd: 'to be measured', live: 'live',
    aboutModelFile: '{a} as served; {b} with brotli', aboutGeometry: '{tri} triangles, {mesh} meshes', aboutApprox: 'about', aboutSecond: 's',
    aboutDrawnNote: 'The per-frame count is higher than the model\'s own triangles: see-through casings, part outlines and the shadow pass draw some parts more than once.',
    airflowLegend: 'Airflow colours', creditBy: 'Model by', creditSource: 'Source', creditLicense: 'Licence', creditChanges: 'Changes',
    modelFallback: 'Model credit not provided.',
  },
  tr: {
    parts: 'Parçalar', info: 'Bilgi', explode: 'Ayır', explodeAll: 'Tümünü ayır', assemble: 'Birleştir',
    play: 'Oynat', pause: 'Durdur', viewFull: 'Normal', viewXray: 'Röntgen', viewCasingoff: 'Kaportasız', viewLabel: 'Görünüm modu', airflow: 'Hava akışı', reset: 'Görünümü sıfırla', resetShort: 'Sıfırla', tour: 'Tur', tourReset: 'Turu sıfırla', help: 'Yardım', about: 'Hakkında',
    close: 'Kapat', model: 'Model', loading: 'Yükleniyor', language: 'Dil', hotspots: 'Bilgi noktaları',
    eyebrow: 'Etkileşimli 3B vitrin', inspect: 'İncele',
    introTitle: 'Makinenizi 3B gösterin', introLine: 'Makine üreticileri için etkileşimli 3B vitrin. Ürünü döndürün, parçalarına ayırın, içini görün, hava akışını izleyin, rehberli turla gezin ya da AR ile kendi mekânınıza yerleştirin.', sampleLabel: 'Örnek ürün',
    tourPrev: 'Önceki adım', tourNext: 'Sonraki adım', tourExit: 'Turu bitir', tourFinish: 'Bitir', tourPaused: 'Tur duraklatıldı', tourResume: 'Turu sürdür',
    tourLabel: 'Rehberli tur', collapse: 'Daralt', expand: 'Genişlet', sheet: 'Ayrıntılar',
    hintTouch: 'Döndürmek için sürükleyin, kaydırmak için iki parmak kullanın, yakınlaştırmak için iki parmağınızı açın, odaklanmak için parçaya çift dokunun',
    hint: 'Döndürmek için sürükleyin, kaydırmak için sağ tuşla sürükleyin ya da iki parmak kullanın, yakınlaştırmak için tekerleği çevirin ya da iki parmağınızı açın, odaklanmak için parçaya çift tıklayın',
    loadError: 'Model yüklenemedi.', webglError: 'Bu tarayıcıda WebGL kullanılamıyor.',
    failTitle: '3B görünüm başlatılamadı', webglHint: 'Başka bir tarayıcı deneyin ya da bu tarayıcının ayarlarından donanım hızlandırmayı açıp sayfayı yenileyin.', loadHint: 'Bağlantınızı kontrol edip sayfayı yenileyin.', reload: 'Yenile', ctxLost: 'Grafik bağlantısı kesildi.', ctxHint: 'Cihazın belleği azaldığında ya da sekme uzun süre arka planda kaldığında olabilir. Devam etmek için sayfayı yenileyin.',
    helpTitle: 'Yardım', hMouse: 'Fare', hTouch: 'Dokunmatik ekran',
    gDrag: 'Sürükle', gRight: 'Sağ tuşla sürükle', gWheel: 'Tekerlek', gHover: 'Üzerine gel', gClick: 'Parçaya tıkla', gDouble: 'Çift tıkla', gOne: 'Tek parmak', gTwo: 'İki parmak', gTap: 'Dokun', gDoubleTap: 'Çift dokun', gSheet: 'Alt panel',
    mDrag: 'Modelin etrafında döndürür', mRight: 'Kaydırır (Shift + sürükle de aynısı)', mWheel: 'Yakınlaştırır ve uzaklaştırır (dokunmatik yüzey: iki parmakla kaydırma)', mHover: 'Parçayı ve listedeki satırını vurgular', mClick: 'Parçanın kategorisine odaklanır (listedeki satırıyla aynı)', mDouble: 'O parçaya odaklanır; boş yerde görünümü sıfırlar',
    tOne: 'Modelin etrafında döndürür', tTwo: 'Parmakları açıp kapatarak yakınlaştırır ve uzaklaştırır, birlikte sürükleyerek kaydırır', tTap: 'Parçayı vurgular; boş yere dokunmak vurguyu kaldırır', tDouble: 'O parçaya odaklanır; boş yerde görünümü sıfırlar', tSheet: 'Parçalar / Bilgi panelini yukarı ya da aşağı kaydırınca açar ya da kapatır',
    aboutTitle: 'Bu vitrin hakkında', aboutWhat: 'Bu nedir?', aboutPerf: 'Performans', aboutStack: 'Kullanılan teknolojiler', aboutCredits: 'Künye',
    aboutWhatText: 'Müşterilerin bir makineyi 3B incelemesini sağlayan web vitrini: döndürün, parçalarına ayırın, gövdenin içini görün, hava akışını izleyin ve rehberli turla gezin; Türkçe ve İngilizce.',
    aboutProduct: 'Bu ürün hakkında',
    tbd: 'ölçülecek', live: 'canlı',
    aboutModelFile: 'Sunulduğu hâliyle {a}; brotli ile {b}', aboutGeometry: '{tri} üçgen, {mesh} parça (mesh)', aboutApprox: 'yaklaşık', aboutSecond: 'sn',
    aboutDrawnNote: 'Kare başına sayı, modelin kendi üçgen sayısından yüksektir: saydam gövdeler, parça dış hatları ve gölge geçişi bazı parçaları birden fazla kez çizer.',
    airflowLegend: 'Hava akışı renkleri', creditBy: 'Model:', creditSource: 'Kaynak', creditLicense: 'Lisans', creditChanges: 'Değişiklikler',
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
    ctaDefault: 'Request technical info',
    ctaDemo: 'In your own product this button opens your sales form or an e-mail to your team.',
    copyLink: 'Copy link to this view', copied: 'Copied', copyFailed: 'Could not copy the link',
    specsTitle: 'Model facts', specsHint: 'counted in the 3D model', specSource: 'Source: model page',
    realTitle: 'Real engine', realName: 'Rolls-Royce Trent XWB-84',
    dockLabel: 'Controls',
  },
  tr: {
    cardPrev: 'Önceki bilgi noktası', cardNext: 'Sonraki bilgi noktası',
    ctaDefault: 'Teknik bilgi iste',
    ctaDemo: 'Kendi ürününüzde bu düğme satış formunuzu ya da ekibinize e-posta penceresini açar.',
    copyLink: 'Bu görünümün linkini kopyala', copied: 'Kopyalandı', copyFailed: 'Link kopyalanamadı',
    specsTitle: 'Model verileri', specsHint: '3B modelde sayıldı', specSource: 'Kaynak: model sayfası',
    realTitle: 'Gerçek motor', realName: 'Rolls-Royce Trent XWB-84',
    dockLabel: 'Kontroller',
  },
} as const;

export type CardKey = keyof (typeof uiCards)['en'];
export const tc = (key: CardKey, lang: Lang): string => uiCards[lang][key];
// ---- environment toggle (scene package) -------------------------------------------------------
const envUi = {
  en: { envLabel: 'Environment', envStudio: 'Studio', envWing: 'On the wing', envWingShort: 'Wing', envHangar: 'Hangar', envToHangar: 'Show in the hangar', envToWing: 'Show on the wing', envToStudio: 'Show in the studio' },
  tr: { envLabel: 'Ortam', envStudio: 'Stüdyo', envWing: 'Kanat altında', envWingShort: 'Kanat', envHangar: 'Hangar', envToHangar: 'Hangarda göster', envToWing: 'Kanat altında göster', envToStudio: 'Stüdyoda göster' },
} as const;
export type EnvKey = keyof (typeof envUi)['en'];
export const te = (key: keyof (typeof envUi)['en'], lang: Lang): string => envUi[lang][key];
// ---- v2: story mode, operating regimes, section (kept apart from the v1 table above) -------------------------------------

const v2 = {
  en: {
    storyEntry: 'Story', storyTitle: 'How thrust is made', storyLabel: 'Story',
    storyInvite: 'Watch the {s}-second story: how thrust is made',
    storyPrev: 'Previous step', storyNext: 'Next step', storyPause: 'Pause story', storyPlay: 'Resume story', storyReplay: 'Watch again', storyClose: 'Close story',
    storyStep: 'Step',
    regimeLabel: 'Regime', sectionLabel: 'Section', sectionOff: 'Off', engineControls: 'Engine controls', engineBtn: 'Engine',
    dimsBtn: 'Dimensions', dimsOn: 'Dimensions on', dimsOff: 'Dimensions off',
  },
  tr: {
    storyEntry: 'Hikâye', storyTitle: 'İtki nasıl üretilir', storyLabel: 'Hikâye',
    storyInvite: '{s} saniyelik hikâyeyi izleyin: itki nasıl üretilir',
    storyPrev: 'Önceki adım', storyNext: 'Sonraki adım', storyPause: 'Hikâyeyi duraklat', storyPlay: 'Hikâyeyi sürdür', storyReplay: 'Yeniden izle', storyClose: 'Hikâyeyi kapat',
    storyStep: 'Adım',
    regimeLabel: 'Rejim', sectionLabel: 'Kesit', sectionOff: 'Kapalı', engineControls: 'Motor kontrolleri', engineBtn: 'Motor',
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
    embedBtn: 'Embed', embedTitle: 'Embed this showcase',
    embedIntro: 'Pick what the embedded viewer shows, then paste the code into your page.',
    ePreview: 'Preview', eOptions: 'Options', eCode: 'Code to paste',
    eLang: 'Language', eAccent: 'Accent colour', eAccentReset: 'Default', eEnv: 'Environment', eStudio: 'Studio', eHangar: 'Hangar', eWing: 'On the wing',
    eAirflow: 'Airflow on at the start', eStory: 'Start the story automatically', eBg: 'Background', eBgSolid: 'Studio', eBgClear: 'Transparent',
    eTools: 'Tools in the bar', eSize: 'Size (px)', eWidth: 'Width', eHeight: 'Height',
    eCopy: 'Copy', eCopied: 'Copied', eCopyFailed: 'Could not copy: select the code and copy it', eCredit: 'The model credit line stays in the embed (CC BY 4.0).', eAllow: 'Keep the allow attribute: fullscreen lets the viewer go full screen, and xr-spatial-tracking lets AR work inside the frame.',
    eFrameTitle: '3D showcase',
    arBtn: 'View in AR', arTitle: 'See it in your space', arAbout: 'AR', tool_ar: 'View in AR',
    arHint: 'Point at the floor and move slowly', arMove: 'Tap to move', arClose: 'Close AR', arDenied: 'AR needs camera permission', arFailed: 'AR could not start',
    tool_explode: 'Explode', tool_play: 'Play', tool_view: 'View mode', tool_airflow: 'Airflow', tool_reset: 'Reset', tool_tour: 'Tour', tool_env: 'Environment',
    tool_engine: 'Engine', tool_story: 'Story', tool_dims: 'Dimensions', tool_png: 'Save PNG', tool_lang: 'Language switch', tool_about: 'About', tool_help: 'Help',
  },
  tr: {
    shareLabel: 'Paylaş', shareVia: 'Şununla paylaş…', shareQr: 'Bu görünümün QR kodu', shareTitle: 'Bu görünümü paylaş',
    snapLabel: 'PNG kaydet', snapSaved: 'Görsel kaydedildi', snapFailed: 'Görsel kaydedilemedi', snapModel: 'Model', snapModified: 'değiştirildi',
    embedBtn: 'Göm', embedTitle: 'Bu vitrini sitenize gömün',
    embedIntro: 'Gömülü görüntüleyicinin neyi göstereceğini seçin, sonra kodu sayfanıza yapıştırın.',
    ePreview: 'Önizleme', eOptions: 'Seçenekler', eCode: 'Yapıştırılacak kod',
    eLang: 'Dil', eAccent: 'Vurgu rengi', eAccentReset: 'Varsayılan', eEnv: 'Ortam', eStudio: 'Stüdyo', eHangar: 'Hangar', eWing: 'Kanat altında',
    eAirflow: 'Hava akışı başlangıçta açık', eStory: 'Hikâyeyi kendiliğinden başlat', eBg: 'Arka plan', eBgSolid: 'Stüdyo', eBgClear: 'Saydam',
    eTools: 'Çubuktaki araçlar', eSize: 'Boyut (px)', eWidth: 'Genişlik', eHeight: 'Yükseklik',
    eCopy: 'Kopyala', eCopied: 'Kopyalandı', eCopyFailed: 'Kopyalanamadı: kodu seçip kopyalayın', eCredit: 'Model atıf satırı gömülü görünümde de kalır (CC BY 4.0).', eAllow: 'allow özniteliğini bırakın: fullscreen tam ekrana, xr-spatial-tracking çerçeve içinde AR\'ye izin verir.',
    eFrameTitle: '3B vitrin',
    arBtn: "AR'da gör", arTitle: 'Bulunduğunuz yerde görün', arAbout: 'AR', tool_ar: "AR'da gör",
    arHint: 'Telefonu zemine doğrult ve yavaşça gezdir', arMove: 'Taşımak için dokun', arClose: "AR'ı kapat", arDenied: 'AR için kamera izni gerekli', arFailed: 'AR başlatılamadı',
    tool_explode: 'Ayır', tool_play: 'Oynat', tool_view: 'Görünüm modu', tool_airflow: 'Hava akışı', tool_reset: 'Sıfırla', tool_tour: 'Tur', tool_env: 'Ortam',
    tool_engine: 'Motor', tool_story: 'Hikâye', tool_dims: 'Ölçüler', tool_png: 'PNG kaydet', tool_lang: 'Dil düğmesi', tool_about: 'Hakkında', tool_help: 'Yardım',
  },
} as const;

export type ExKey = keyof (typeof ex)['en'];
export const tx = (key: ExKey, lang: Lang): string => ex[lang][key];

/** The language a visitor gets without `lang` in the address: Turkish when the browser's first language is Turkish, else English. */
export function defaultLang(): Lang {
  const l = ((typeof navigator !== 'undefined' && (navigator.languages?.[0] ?? navigator.language)) || '').toLowerCase();
  return l.startsWith('tr') ? 'tr' : 'en';
}
/** `lang` from the address when it is valid, else the browser default. */
export function langFrom(h: URLSearchParams): Lang {
  const v = h.get('lang');
  return v === 'tr' || v === 'en' ? v : defaultLang();
}
