import type { Lang } from './types';

/** UI refinement strings (quote request, view segments, See inside, More, guided tour bar, sheet handle, hint memory). Kept apart from the older tables. */
const t2 = {
  en: {
    quoteDefault: 'Request a quote', quoteTitle: 'Request a quote', quoteProduct: 'Product', quotePart: 'Part', quoteLink: 'View link', quoteWhole: 'Whole product',
    quoteDemo: 'In your own product this button opens your sales form or an e-mail to your team, filled in with this:',
    quoteSubject: 'Quote request: {product}', quoteBodyHead: 'Hello, I would like a quote for {product}.', quotePartLine: 'Part: {part}', quoteLinkLine: 'The view I was looking at: {link}',
    quoteClose: 'Close',
    seeInside: 'See inside', seeInsideTip: 'See through the casing', viewSegLabel: 'View mode',
    more: 'More', moreLabel: 'More controls', done: 'Done', explodeScrub: 'Explode', explodeDone: 'Done', dimsShort: 'Sizes',
    tourGuided: 'Guided tour', tourShort: 'Tour', tourStepOf: '{n} of {total}', sheetExpand: 'Show more', sheetCollapse: 'Show less',
    hintDone: 'Got it', shareClose: 'Close', viewShort: 'View',
    creditLine: 'Model credit',
    quoteConfig: 'Configuration', quoteConfigLine: 'Configuration: {summary} (code {code})', quoteConfigDefault: 'default',
    configure: 'Configure', configureTitle: 'Configure', configureLabel: 'Configure this product', configureClose: 'Close', configureYours: 'Your configuration', configureReset: 'Reset', configureOptions: 'Options',
    switchProduct: 'Change product', switchLabel: 'Product', switchNow: 'Showing', sampleProducts: '{n} sample products',
    quoteShort: 'Quote', quoteSetup: 'Request a quote for this setup',
    helpAbout: 'Help & about', embedShare: 'Embed on your site', techDetails: 'Technical details',
    spinName: 'Spin', stateOn: 'on', stateOff: 'off', scene: 'Scene',
    tabParts: 'Parts', tabConfigure: 'Configure', partOf: 'Part of {group}',
    tourStart: 'Start the tour', cfgHint: 'Motor, base and paint can be changed under Configure.', helpShort: 'Help',
  },
  tr: {
    quoteDefault: 'Teklif iste', quoteTitle: 'Teklif iste', quoteProduct: 'Ürün', quotePart: 'Parça', quoteLink: 'Görünüm bağlantısı', quoteWhole: 'Ürünün tamamı',
    quoteDemo: 'Kendi ürününüzde bu düğme, şu bilgilerle doldurulmuş teklif formunuzu ya da bir e-posta taslağı açar:',
    quoteSubject: 'Teklif isteği: {product}', quoteBodyHead: 'Merhaba, {product} için teklif almak istiyorum.', quotePartLine: 'Parça: {part}', quoteLinkLine: 'Baktığım görünüm: {link}',
    quoteClose: 'Kapat',
    seeInside: 'İçini gör', seeInsideTip: 'Gövdenin içini gösterir', viewSegLabel: 'Görünüm modu',
    more: 'Diğer', moreLabel: 'Diğer kontroller', done: 'Tamam', explodeScrub: 'Ayır', explodeDone: 'Tamam', dimsShort: 'Ölçü',
    tourGuided: 'Rehberli tur', tourShort: 'Tur', tourStepOf: '{n} / {total}', sheetExpand: 'Daha fazla göster', sheetCollapse: 'Daha az göster',
    hintDone: 'Anladım', shareClose: 'Kapat', viewShort: 'Görünüm',
    creditLine: 'Model atfı',
    quoteConfig: 'Yapılandırma', quoteConfigLine: 'Yapılandırma: {summary} (kod {code})', quoteConfigDefault: 'varsayılan',
    configure: 'Yapılandır', configureTitle: 'Yapılandır', configureLabel: 'Bu ürünü yapılandır', configureClose: 'Kapat', configureYours: 'Yapılandırmanız', configureReset: 'Sıfırla', configureOptions: 'Seçenekler',
    switchProduct: 'Ürünü değiştir', switchLabel: 'Ürün', switchNow: 'Gösterilen', sampleProducts: '{n} örnek ürün',
    quoteShort: 'Teklif', quoteSetup: 'Bu yapılandırma için teklif iste',
    helpAbout: 'Yardım ve bilgi', embedShare: 'Sitenize göm', techDetails: 'Teknik ayrıntılar',
    spinName: 'Dönüş', stateOn: 'açık', stateOff: 'kapalı', scene: 'Sahne',
    tabParts: 'Parçalar', tabConfigure: 'Yapılandır', partOf: '{group} grubunun parçası',
    tourStart: 'Turu başlat', cfgHint: 'Motor, taban ve boya Yapılandır sekmesinde değişir.', helpShort: 'Yardım',
  },
} as const;

export type N2Key = keyof (typeof t2)['en'];
export const tn = (key: N2Key, lang: Lang, vars?: Record<string, string | number>): string => {
  const s: string = t2[lang][key];
  return vars ? s.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? '')) : s;
};
