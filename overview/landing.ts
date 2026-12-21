// Landing page script: language toggle, mailto subject, lazy live demo. Imports nothing: three.js is only ever loaded
// by the viewer itself, inside the iframe, after the visitor starts the demo.

type Lang = 'en' | 'tr';
const MAIL = 'uguryurumez.uy@gmail.com';
const SUBJECT: Record<Lang, string> = { en: 'Showroom demo request', tr: 'Showroom demo talebi' };
const BODY: Record<Lang, string> = {
  en: 'Machine / product:\nWhere I would show it (website, fair, dealers):\n',
  tr: 'Makine / ürün:\nNerede göstermek istiyorum (web sitesi, fuar, bayiler):\n',
};
const TITLE: Record<Lang, string> = { en: 'Showroom: an interactive 3D showroom for your machine', tr: 'Showroom: makineniz için etkileşimli 3B vitrin' };
const DESC: Record<Lang, string> = {
  en: 'An interactive 3D showroom for machine manufacturers. Buyers turn the machine, take it apart and look inside. One line to embed; works at fairs and on tablets and phones, and on a phone AR places it in your room.',
  tr: 'Makine üreticileri için etkileşimli 3B vitrin. Alıcı makineyi döndürür, parçalarına ayırır, içine bakar. Sitenize tek satırla gömülür; fuarda, tablette ve telefonda çalışır, telefonda AR ile odanıza yerleştirilir.',
};

/** The viewer's root: the build base, absolute when published (/showroomv2/), else one level up from /overview/. */
const base = import.meta.env.BASE_URL;
const viewerRoot = new URL(base.startsWith('.') ? '../' : base, document.baseURI).href;

const root = document.documentElement;
const lang = (): Lang => (root.lang === 'tr' ? 'tr' : 'en');

function paint(): void {
  const l = lang();
  document.title = TITLE[l];
  document.querySelector('meta[name="description"]')?.setAttribute('content', DESC[l]);
  for (const b of document.querySelectorAll<HTMLButtonElement>('.lang button')) b.setAttribute('aria-pressed', String(b.dataset.lang === l));
  const mail = `mailto:${MAIL}?subject=${encodeURIComponent(SUBJECT[l])}&body=${encodeURIComponent(BODY[l])}`;
  for (const a of document.querySelectorAll<HTMLAnchorElement>('a[data-mail]')) a.href = mail;
  for (const a of document.querySelectorAll<HTMLAnchorElement>('a[data-live]')) a.href = `${viewerRoot}#lang=${l}`;
  for (const a of document.querySelectorAll<HTMLAnchorElement>('a[data-story]')) a.href = `${viewerRoot}story/?lang=${l}`;
  for (const img of document.querySelectorAll<HTMLImageElement>('img[data-shot]')) {
    // the picture of the page's own language is the first and only one requested (no src in the HTML, so no EN picture loads first on a TR page)
    const src = new URL(`${base.startsWith('.') ? '../' : base}overview/img/${img.dataset.shot}-${l}.webp`, document.baseURI).href;
    if (img.src !== src) img.src = src;
    img.alt = img.dataset[l === 'tr' ? 'altTr' : 'altEn'] ?? '';
  }
  const frame = document.querySelector<HTMLIFrameElement>('#demo iframe');
  if (frame) frame.title = l === 'tr' ? 'Canlı 3B demo' : 'Live 3D demo';
}

function setLang(l: Lang): void {
  root.lang = l;
  history.replaceState(null, '', `#lang=${l}`);
  paint();
}

for (const b of document.querySelectorAll<HTMLButtonElement>('.lang button')) b.addEventListener('click', () => setLang(b.dataset.lang === 'tr' ? 'tr' : 'en'));

const launch = document.getElementById('launch');
const demo = document.getElementById('demo');
launch?.addEventListener('click', () => {
  if (!demo || demo.querySelector('iframe')) return;
  const f = document.createElement('iframe');
  f.src = `${viewerRoot}?embed=1&lang=${lang()}`;
  f.allow = 'xr-spatial-tracking; fullscreen';
  f.title = lang() === 'tr' ? 'Canlı 3B demo' : 'Live 3D demo';
  demo.append(f);
  demo.classList.add('live');
  f.focus();
});

paint();
