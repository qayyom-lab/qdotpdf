/* Preview: the finished page as two columns.
   Left: a QdotPDF teal panel with the "Done" heading, a large file icon, the file name and facts, and the Download button.
   Right: the page previews, the buttons that go back or start over, and the share box.
   It only moves the tool's own elements, so every tool keeps its own Download links and buttons.
   Phones show the panel first, then the rest. */
(() => {
  'use strict';
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = 'assets/result-panel.css?v=3';
  document.head.append(link);

  const RESULT = '#done, #finish-done, #sp-done';
  const NS = 'http://www.w3.org/2000/svg';
  const extOf = (name) => ((name || '').match(/\.([a-z0-9]+)$/i) || [])[1]?.toLowerCase() || '';
  const sizeText = (n) => n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
  const plainSize = /^\s*\d+(\.\d+)?\s*(KB|MB|GB|B)\s*$/i;
  const visible = (el) => !el.hidden && el.getClientRects().length > 0;
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };

  /* Icons for results that are not a PDF. Drawn in the brand colours; the PDF icon is the user's own artwork. */
  const svgIcon = (kind) => {
    const s = document.createElementNS(NS, 'svg');
    s.setAttribute('viewBox', '0 0 120 140');
    s.setAttribute('class', 'qd-file-icon');
    s.setAttribute('aria-hidden', 'true');
    const page = (x, y, fill) => `<path d="M${x} ${y}h56l20 20v84a8 8 0 0 1-8 8H${x}a8 8 0 0 1-8-8V${y + 8}a8 8 0 0 1 8-8z" fill="${fill}" stroke="#087b82" stroke-width="5" stroke-linejoin="round"/>`;
    const band = (label) => `<rect x="10" y="84" width="100" height="30" rx="7" fill="#e58b1e"/><text x="60" y="106" text-anchor="middle" font-family="Inter,Arial,sans-serif" font-weight="800" font-size="21" fill="#fff">${label}</text>`;
    if (kind === 'zip' || kind === 'images') {
      s.innerHTML = page(30, 6, '#d7efed') + page(20, 14, '#ffffff')
        + '<rect x="32" y="36" width="54" height="38" rx="5" fill="#e3f6f5" stroke="#087b82" stroke-width="4"/>'
        + '<circle cx="46" cy="48" r="5" fill="#e58b1e"/><path d="M36 70l14-14 10 10 8-7 14 11" fill="none" stroke="#087b82" stroke-width="4" stroke-linejoin="round"/>'
        + band(kind === 'zip' ? 'ZIP' : 'IMAGES');
    } else if (kind === 'image') {
      s.innerHTML = page(20, 8, '#ffffff')
        + '<rect x="32" y="30" width="54" height="42" rx="5" fill="#e3f6f5" stroke="#087b82" stroke-width="4"/>'
        + '<circle cx="46" cy="43" r="5" fill="#e58b1e"/><path d="M36 68l14-14 10 10 8-7 14 11" fill="none" stroke="#087b82" stroke-width="4" stroke-linejoin="round"/>'
        + band('IMAGE');
    } else {
      s.innerHTML = page(20, 8, '#ffffff')
        + '<path d="M34 34h46M34 46h46M34 58h30" stroke="#087b82" stroke-width="5" stroke-linecap="round"/>'
        + band(kind === 'txt' ? 'TXT' : 'FILE');
    }
    return s;
  };
  const iconFor = (ext, count) => {
    if (ext === 'pdf') {
      const img = el('img', 'qd-file-icon');
      img.src = 'assets/pdf-file-icon.png?v=1';
      img.alt = '';
      img.setAttribute('aria-hidden', 'true');
      img.width = 150; img.height = 166;
      return img;
    }
    if (ext === 'zip') return svgIcon('zip');
    if (/^(jpe?g|png|webp)$/.test(ext)) return svgIcon(count > 1 ? 'images' : 'image');
    return svgIcon(ext);
  };

  const chip = (text, cls) => el('span', 'qd-chip' + (cls ? ' ' + cls : ''), text);
  const sizeCache = new WeakMap();

  const countFor = (box, ext) => {
    if (ext === 'zip') {
      const n = box.querySelectorAll('.conversion-card').length;
      return n ? n + (n === 1 ? ' image' : ' images') : '';
    }
    const info = [...box.querySelectorAll('.finish-preview-info, .preview-info')].map((p) => p.textContent).join(' ');
    const m = info.match(/(\d+)\s+pages?\b/i);
    return m ? m[1] + (m[1] === '1' ? ' page' : ' pages') : '';
  };

  const fillFile = (box, block, links) => {
    const first = links[0];
    const name = first.getAttribute('download') || '';
    const ext = extOf(name);
    const key = links.map((a) => a.getAttribute('href') + '|' + a.getAttribute('download')).join(',');
    const sizeLine = box.querySelector('.finish-size');
    const sizeNote = sizeLine && !plainSize.test(sizeLine.textContent) ? sizeLine.textContent.trim() : '';
    const count = countFor(box, ext);
    const state = key + '#' + count + '#' + sizeNote;
    if (block.dataset.qdState === state) return;
    block.dataset.qdState = state;

    const nameText = links.length > 1 ? links.length + ' files' : name;
    block.replaceChildren(iconFor(ext, links.length), el('strong', 'qd-file-name', nameText));
    block.querySelector('.qd-file-name').title = nameText;
    const chips = el('div', 'qd-chips');
    const sizeChip = chip('');
    sizeChip.hidden = true;
    chips.append(sizeChip);
    if (count) chips.append(chip(count));
    const saved = sizeNote.match(/\(([\d.]+)%\s*smaller\)/i);
    if (saved) chips.append(chip(Math.round(Number(saved[1])) + '% smaller', 'qd-chip-good'));
    block.append(chips);
    const noteText = sizeNote.replace(/\s*\([\d.]+%\s*smaller\)/i, '').replace(/^\s*[\d.]+\s*(KB|MB|GB|B)\s*·\s*/i, '').trim();
    if (noteText) block.append(el('p', 'qd-file-note', noteText));

    const href = first.getAttribute('href') || '';
    const known = sizeCache.get(first);
    const fromText = (first.textContent.match(/·\s*([\d.]+\s*(KB|MB|GB))\s*$/i) || [])[1];
    const show = (t) => { sizeChip.textContent = t; sizeChip.hidden = false; };
    const lineSize = sizeLine && plainSize.test(sizeLine.textContent) ? sizeLine.textContent.trim() : '';
    if (lineSize) show(lineSize);
    else if (links.length === 1 && fromText) show(fromText);
    else if (links.length === 1 && known && known.href === href) show(known.text);
    else if (links.length === 1 && href.startsWith('blob:')) {
      fetch(href).then((r) => r.blob()).then((b) => {
        const text = sizeText(b.size);
        sizeCache.set(first, { href, text });
        if (first.getAttribute('href') === href && block.isConnected) show(text);
      }).catch(() => {});
    }
  };

  /* The size moves to a chip, so the single Download button reads "Download PDF", "Download ZIP" and so on. */
  const tidyButtons = (links) => {
    if (links.length !== 1) return;
    const a = links[0];
    const t = a.textContent.trim();
    const e = extOf(a.getAttribute('download')).toUpperCase();
    const next = /^Download\b/i.test(t) && !/original/i.test(t) && e ? 'Download ' + e : t.replace(/\s*·\s*[\d.]+\s*(KB|MB|GB)\s*$/i, '');
    if (t !== next) a.textContent = next;
  };

  const arrange = (box) => {
    const dl = box.querySelector('.finish-downloads, #downloads');
    if (!dl) return;
    const links = [...dl.querySelectorAll('a[download]')];
    if (!links.length) return;

    let panel = box.querySelector(':scope > .qd-panel');
    let main = box.querySelector(':scope > .qd-main');
    if (!panel) {
      panel = el('div', 'qd-panel');
      panel.append(el('div', 'qd-panel-head'), el('div', 'qd-file'));
      main = el('div', 'qd-main');
      const tick = box.querySelector(':scope > .tick');
      if (tick) tick.after(panel, main); else box.prepend(panel, main);
    }
    const head = panel.querySelector('.qd-panel-head');
    const file = panel.querySelector('.qd-file');

    const ring = box.querySelector('.qd-ring');
    if (ring && ring.parentElement !== head) head.prepend(ring);
    const h2 = box.querySelector(':scope > h2') || head.querySelector('h2');
    if (h2 && h2.parentElement !== head) head.append(h2);
    if (dl.parentElement !== panel) panel.append(dl);
    for (const note of box.querySelectorAll(':scope > .done-note')) panel.append(note);

    for (const child of [...box.children]) {
      if (child === panel || child === main || child.classList.contains('tick')) continue;
      main.append(child);
    }
    // Merge and the page tools put "Continue with this PDF" right after the Download links; it belongs on the right.
    for (const extra of panel.querySelectorAll(':scope > :not(.qd-panel-head, .qd-file, .finish-downloads, #downloads, .done-note)')) main.prepend(extra);

    box.classList.add('qd-split');
    fillFile(box, file, links);
    tidyButtons(links);
  };

  const scan = () => {
    for (const box of document.querySelectorAll(RESULT)) {
      if (!visible(box)) continue;
      arrange(box);
    }
  };
  let queued = false;
  const later = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; scan(); }); } };
  new MutationObserver(later).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['hidden', 'href'] });
  scan();
})();
