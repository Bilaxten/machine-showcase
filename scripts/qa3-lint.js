(() => {
    const out = [], W = innerWidth, H = innerHeight;
    if (document.documentElement.scrollWidth > W + 1) out.push('horizontal overflow ' + document.documentElement.scrollWidth + '>' + W);
    for (const el of document.querySelectorAll('body *')) {
      const cs = getComputedStyle(el); if (cs.visibility === 'hidden' || cs.display === 'none' || +cs.opacity < 0.05) continue;
      const r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) continue;
      if (el.closest('canvas, svg, #leaders, #loader, [hidden], [inert]')) continue;
      let anc = el, hid = false; while ((anc = anc.parentElement)) { const c = getComputedStyle(anc); if (c.visibility === 'hidden' || c.display === 'none' || +c.opacity < 0.05) { hid = true; break; } }
      if (hid) continue;
      const id = el.id ? '#' + el.id : el.tagName.toLowerCase() + (typeof el.className === 'string' && el.className ? '.' + el.className.split(' ')[0] : '');
      const txt = (el.childElementCount === 0 ? el.textContent.trim() : '').slice(0, 30);
      if (txt && el.scrollWidth > el.clientWidth + 2 && cs.overflow !== 'visible' && !/ellipsis/.test(cs.textOverflow)) out.push(`clipped "${txt}" ${id}`);
      if (txt && (r.right > W + 1 || r.left < -1 || r.bottom > H + 1 || r.top < -1) && cs.position !== 'static') out.push(`off-screen "${txt}" ${id} ${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.right)},${Math.round(r.bottom)}`);
      if (txt && parseFloat(cs.fontSize) < 10.5) out.push(`tiny ${cs.fontSize} "${txt}" ${id}`);
      if ((el.tagName === 'BUTTON' || el.tagName === 'A') && (r.width < 40 || r.height < 40) && !el.closest('.hs-dot')) out.push(`small target ${Math.round(r.width)}x${Math.round(r.height)} ${id} "${el.textContent.trim().slice(0, 20)}"`);
    }
    return [...new Set(out)].slice(0, 30);
})()
