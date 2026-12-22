import { tu } from '../i18n';
import { isMobile } from '../ui';
import { t } from '../types';
import type { App, PartsApi } from './context';
import { $, pad2 } from './dom';

/** The parts list (categories and sub-items), the part highlight, and focusing a part with the camera. */
export function installParts(app: App): PartsApi {
  const { product, rig, stage, hotspots, tour, sheet, film, params } = app;

  const catButtons = new Map<string, HTMLButtonElement>(); // hotspot id -> category button
  const subButtons = new Map<string, HTMLButtonElement>(); // part id -> sub-item or plain item button
  const catItems = new Map<string, HTMLElement>(); // hotspot id -> category <li>
  const expanded = new Set<string>(); // hotspot ids of the categories that are open
  const hotspotOfPart = (partId: string) => product.hotspots.find((h) => h.part === partId);
  const keyOfPart = new Map<string, string>(); // part id -> hotspot id of the category that lists it
  const kidsOfKey = new Map<string, string[]>(); // hotspot id -> part ids listed under its category

  // the sheet is short: a category opened earlier (a hotspot, a tapped part) would push the last rows out, so every opening of the parts tab starts with all six rows showing
  sheet.onShow = (tab, fresh) => { if (tab === 'parts' && fresh) for (const id of [...expanded]) setExpanded(id, false); };

  /** `only`: an accordion step (a hotspot or a picked part opens its category): every other open category folds. A click on a disclosure box stays independent. */
  function setExpanded(hsId: string, on: boolean, only = false) {
    if (on && only) for (const other of [...expanded]) if (other !== hsId) setExpanded(other, false);
    if (on) expanded.add(hsId); else expanded.delete(hsId);
    const li = catItems.get(hsId);
    if (!li) return;
    li.classList.toggle('open', on);
    const tg = li.querySelector<HTMLElement>('.cat-toggle');
    tg?.setAttribute('aria-expanded', String(on));
    if (tg?.dataset.title) tg.setAttribute('aria-label', `${tu(on ? 'collapse' : 'expand', app.lang)}: ${tg.dataset.title}`);
    li.querySelector('.sub-wrap')?.toggleAttribute('inert', !on);
  }

  /** Parts list: the numbered hotspot parts are categories, every other part is an indented sub-item of one. */
  const buildLists = () => {
    const lang = app.lang;
    const list = $('part-list');
    list.replaceChildren();
    catButtons.clear(); subButtons.clear(); catItems.clear(); keyOfPart.clear(); kidsOfKey.clear();
    const has = (id: string) => rig.parts.has(id);
    const partDef = (id: string) => product.parts.find((p) => p.id === id);
    const listed = new Set<string>();
    const lit = (...ids: string[]) => rig.highlight(new Set(ids));
    const item = (cls: string, num: string | null, label: string, ids: string[], onClick: () => void) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = cls;
      if (num !== null) b.innerHTML = '<span class="n tabular"></span><span class="name"></span>';
      else b.innerHTML = '<span class="name"></span>';
      if (num !== null) b.querySelector('.n')!.textContent = num;
      b.querySelector('.name')!.textContent = label;
      // on movement, not on entry: a row that slides under a resting pointer (a category unfolding after a click) lights nothing
      let lighting = false;
      b.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' && !lighting) { lighting = true; lit(...ids); } });
      b.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') { lighting = false; restoreHighlight(); } });
      b.addEventListener('click', () => { lighting = false; });
      b.addEventListener('click', onClick);
      return b;
    };
    // one row per category (product.categories) or, without them, one per hotspot with its `children`
    const rows = product.categories
      ? product.categories.map((c) => {
        const hs = product.hotspots.find((h) => h.id === c.hotspot);
        return { hs, title: c.name, num: c.n, kids: product.parts.filter((p) => p.category === c.n).map((p) => p.id) };
      })
      : product.hotspots.map((hs) => ({ hs, title: hs.title, num: hotspots.numberOf(hs.id), kids: hs.children ?? [] }));
    for (const { hs, title, num, kids: wanted } of rows) {
      const part = hs && partDef(hs.part);
      if (!hs || !part || !has(part.id) || num === 0) continue;
      listed.add(part.id);
      let kids = wanted.filter((id) => has(id) && partDef(id) && !partDef(id)!.unlisted);
      if (kids.length === 1 && kids[0] === part.id) kids = [];
      kidsOfKey.set(hs.id, kids);
      for (const id of kids) keyOfPart.set(id, hs.id);
      const li = document.createElement('li');
      li.className = 'cat';
      const row = document.createElement('div');
      row.className = 'cat-row';
      const main = item('cat-main', pad2(num), t(title, lang), [part.id, ...kids], () => selectPart(part.id));
      catButtons.set(hs.id, main);
      row.appendChild(main);
      li.appendChild(row);
      catItems.set(hs.id, li);
      if (kids.length) {
        const wrapId = `sub-${hs.id}`;
        const toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.className = 'cat-toggle';
        toggle.setAttribute('aria-controls', wrapId);
        toggle.dataset.title = t(title, lang);
        toggle.setAttribute('aria-label', `${tu('expand', lang)}: ${t(title, lang)}`);
        toggle.setAttribute('aria-expanded', 'false');
        toggle.innerHTML = '<span class="box" aria-hidden="true"><svg class="ic" viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg></span>';
        toggle.addEventListener('click', () => setExpanded(hs.id, !expanded.has(hs.id)));
        row.appendChild(toggle);
        const wrap = document.createElement('div');
        wrap.className = 'sub-wrap';
        wrap.id = wrapId;
        const inner = document.createElement('div');
        inner.className = 'sub-inner';
        const ul = document.createElement('ul');
        ul.className = 'sub';
        for (const id of kids) {
          listed.add(id);
          const sli = document.createElement('li');
          const b = item('sub-btn', null, t(partDef(id)!.name, lang), [id], () => focusPart(id));
          subButtons.set(id, b);
          sli.appendChild(b);
          ul.appendChild(sli);
        }
        inner.appendChild(ul);
        wrap.appendChild(inner);
        li.appendChild(wrap);
      }
      list.appendChild(li);
      setExpanded(hs.id, expanded.has(hs.id));
    }
    // parts that no category lists keep a plain row of their own
    for (const p of product.parts) {
      if (!has(p.id) || listed.has(p.id) || p.unlisted) continue;
      const li = document.createElement('li');
      const b = item('cat-main', '·', t(p.name, lang), [p.id], () => focusPart(p.id));
      subButtons.set(p.id, b);
      li.appendChild(b);
      list.appendChild(li);
    }
    syncPartButtons();
  };

  const openPart = () => hotspots.framing ?? (hotspots.openId ? product.hotspots.find((h) => h.id === hotspots.openId)?.part : null) ?? app.pinned;
  const syncPartButtons = () => {
    const open = openPart();
    catButtons.forEach((b, hsId) => b.setAttribute('aria-pressed', String(hsId === hotspots.openId)));
    subButtons.forEach((b, pid) => b.setAttribute('aria-pressed', String(pid === open)));
  };
  const restoreHighlight = (ease = false) => rig.highlight(new Set([openPart()].filter(Boolean) as string[]), { ease });

  /** Category click: open the part's information point (which flies the camera there). */
  const selectPart = (id: string) => {
    if (tour.state === 'active') tour.pause();
    const hs = hotspotOfPart(id);
    // after a sub-part focus the group's card is already open on that part: the category row takes it to the group itself
    if (hs) { if (hotspots.framing) { app.pinned = null; void hotspots.open(hs.id); } else void hotspots.toggle(hs.id); return; }
    focusPart(id);
  };

  /** The category a part belongs to: the one whose hotspot is that part, or the one that lists it. */
  const categoryOf = (partId: string) => hotspotOfPart(partId)?.id ?? keyOfPart.get(partId);
  /** A click on a part of the model does what a click on its category row does. */
  const pickCategory = (partId: string) => {
    const cat = categoryOf(partId);
    if (cat && hotspots.openId === cat) return; // already showing it (a running tour): do not toggle it shut
    (catButtons.get(cat ?? '') ?? subButtons.get(partId))?.click();
  };

  /**
   * The authored camera pose for a part, at the explode amount it shows now: a sub-item's own pose, else its category's
   * (the hotspot's), moved with that part. Undefined: nothing authored, the camera stays.
   */
  const poseOfPart = (id: string) => {
    const own = hotspotOfPart(id) ? undefined : rig.parts.get(id)?.def.view;
    if (own) return hotspots.poseAt(own, id, rig.explodeT);
    const hs = product.hotspots.find((h) => h.id === categoryOf(id));
    return hs?.view ? hotspots.poseAt(hs.view, hs.part, rig.explodeT) : undefined;
  };

  /** Sub-item click: focus that part with the camera (and pin its highlight), without an information point. */
  const focusPart = (id: string) => {
    if (tour.state === 'active') tour.pause();
    app.pinned = app.pinned === id && (!hotspots.openId || hotspots.framing === id) ? null : id;
    hotspots.close();
    // an inner part is hidden behind the casing: take the casing off so the focus shows it; a casing part comes back
    const def = rig.parts.get(id)?.def;
    if (app.pinned && def && rig.hasCasing) {
      hotspots.remember();
      if (def.casing && rig.viewMode === 'casingoff') rig.setViewMode('normal');
      else if (!def.casing && !def.ghost && rig.viewMode === 'normal') rig.setViewMode('casingoff');
    }
    const owner = keyOfPart.get(id);
    if (owner && app.pinned) setExpanded(owner, true, true);
    syncPartButtons();
    restoreHighlight();
    rig.isolate(new Set(app.pinned ? [app.pinned] : [])); // the pinned part stands out; the others ghost (an open card's own set takes over in hotspots.open)
    if (isMobile() && sheet.open) sheet.setOpen(false);
    if (!app.pinned) { hotspots.giveBack(); return; }
    // the camera frames the part itself (3/4 angle, in the free area) and its group's card stays open, the other pins step aside
    const hsId = categoryOf(id);
    if (hsId && product.hotspots.some((h) => h.id === hsId)) { void hotspots.open(hsId, { frame: id }); return; }
    const pose = poseOfPart(id);
    if (pose) void stage.focusView(pose);
  };
  hotspots.autoExplode = params.get('noautoexplode') !== '1';
  hotspots.onHover = (partId) => { if (film) return; if (partId) rig.highlight(new Set([partId]), { ease: true, soft: true }); else restoreHighlight(true); };

  /** The list rows that stand for a part: its own row, or the category row that holds it. */
  const rowsOf = (partId: string): HTMLElement[] => {
    const own = subButtons.get(partId);
    const hs = hotspotOfPart(partId);
    const cat = hs ? catButtons.get(hs.id) : undefined;
    const owner = keyOfPart.get(partId);
    const ownerRow = owner ? catButtons.get(owner) : undefined;
    return [own, cat ?? (own && !own.closest('.sub') ? undefined : ownerRow)].filter(Boolean) as HTMLElement[];
  };

  /**
   * Touch has no hover: a single tap on a part selects it (a tap on empty space clears). A selection shows its information at once:
   * the part's card opens (on a phone the sheet peeks up with its name, two lines and the request button), as a click does on desktop.
   */
  const tapPart = (id: string | null) => {
    app.pinned = id;
    const owner = id ? keyOfPart.get(id) : undefined;
    if (owner) setExpanded(owner, true, true);
    const cat = id && tour.state !== 'active' ? categoryOf(id) : undefined;
    if (cat && product.hotspots.some((h) => h.id === cat)) {
      app.pinned = null;
      syncPartButtons();
      if (hotspots.openId !== cat) void hotspots.open(cat);
      return;
    }
    syncPartButtons();
    restoreHighlight();
  };

  const expandCategory = (hsId: string) => {
    if (kidsOfKey.get(hsId)?.length) setExpanded(hsId, true, true);
    else for (const other of [...expanded]) setExpanded(other, false); // a leaf category (Exhaust): nothing to open, the others still fold
  };

  return { buildLists, syncPartButtons, restoreHighlight, selectPart, focusPart, pickCategory, tapPart, poseOfPart, categoryOf, hotspotOfPart, expandCategory, rowsOf };
}
