/**
 * The copy-ready embed code of the scroll story: a tall host section with the sticky iframe, and the ~1 kB host script that posts the
 * scroll progress to it. Pure strings, no imports: the Share / Embed dialog can call `storyEmbedSnippet()` and show the result.
 */
export interface StorySnippetOptions {
  /** Address of the story page; default: this page's own story address. */
  url?: string;
  product?: string;
  lang?: 'en' | 'tr';
  /** Height of the host section in viewport heights (the longer, the slower the story); default 600. */
  heightVh?: number;
}

/** The host script. It posts { type: 'showroom-scroll', progress } (0..1) to every iframe marked data-showroom-scroll. */
export const HOST_SCRIPT = `(function () {
  var frames = document.querySelectorAll('iframe[data-showroom-scroll]'), raf = 0;
  function send() {
    raf = 0;
    for (var i = 0; i < frames.length; i++) {
      var f = frames[i], s = f.closest('[data-showroom-section]') || f.parentNode, r = s.getBoundingClientRect();
      var span = r.height - f.offsetHeight, p = span > 0 ? Math.min(1, Math.max(0, -r.top / span)) : 0;
      try { f.contentWindow.postMessage({ type: 'showroom-scroll', progress: p }, new URL(f.src, location.href).origin); } catch (e) {}
    }
  }
  function ask() { if (!raf) raf = requestAnimationFrame(send); }
  addEventListener('scroll', ask, { passive: true });
  addEventListener('resize', ask);
  addEventListener('message', function (e) { if (e.data && e.data.type === 'showroom-ready') ask(); });
  for (var i = 0; i < frames.length; i++) frames[i].addEventListener('load', ask);
  ask();
})();`;

/** The snippet to paste into a page. */
export function storyEmbedSnippet(opts: StorySnippetOptions = {}): string {
  const base = opts.url ?? (typeof location !== 'undefined' ? new URL('./', location.href).href : 'https://example.com/showroom/story/');
  const q = new URLSearchParams({ embed: '1', mode: 'scroll' });
  if (opts.product) q.set('product', opts.product);
  if (opts.lang) q.set('lang', opts.lang);
  const src = `${base}${base.includes('?') ? '&' : '?'}${q.toString()}`;
  const h = Math.max(200, Math.round(opts.heightVh ?? 600));
  return [
    `<section data-showroom-section style="position:relative;height:${h}vh">`,
    `  <iframe data-showroom-scroll src="${src}" title="3D story" loading="lazy"`,
    `    allow="fullscreen" style="position:sticky;top:0;display:block;width:100%;height:100vh;border:0"></iframe>`,
    `</section>`,
    `<script>${HOST_SCRIPT}</script>`,
  ].join('\n');
}
