/**
 * Technical words that keep their English spelling in every language: CSS `text-transform: uppercase` follows the language of the
 * element, so under `lang="tr"` "JavaScript" and "gzip" become "JAVASCRİPT" and "GZİP" (dotted capital I). Wrapping the word in a
 * `lang="en"` span makes the uppercase rule use the English mapping for just that word; the rest of the label stays Turkish.
 */
const SRC = '\\b(JavaScript|gzip|Vite|Brotli|Lighthouse|Playwright)\\b';
const WORDS = new RegExp(SRC);

function mark(root: Element) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (WORDS.test(n.nodeValue ?? '') && !(n.parentElement?.closest('[lang="en"][data-tech]')) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT),
  });
  const hits: Text[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) hits.push(n as Text);
  for (const node of hits) {
    const parts = (node.nodeValue ?? '').split(new RegExp(SRC, 'g'));
    const frag = document.createDocumentFragment();
    parts.forEach((part, i) => {
      if (i % 2 === 1) { const s = document.createElement('span'); s.lang = 'en'; s.dataset.tech = ''; s.textContent = part; frag.appendChild(s); }
      else if (part) frag.appendChild(document.createTextNode(part));
    });
    node.replaceWith(frag);
  }
}

/** Keeps `root` (the About sheet) marked after every rebuild (language switch included). */
export function installTechWords(root: Element | null) {
  if (!root) return;
  let queued = false;
  const run = () => { queued = false; mark(root); };
  new MutationObserver(() => { if (!queued) { queued = true; queueMicrotask(run); } }).observe(root, { childList: true, subtree: true });
  mark(root);
}
