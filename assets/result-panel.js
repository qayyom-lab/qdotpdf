/* Preview (option 3, mirrored): the finished page as two columns.
   Left: a "Your file" card with a large file icon, the file name, the facts in boxes, the Download button,
   Start Over and All Tools, and the share box.
   Right: the "Done" heading, "Back to (tool)", the page count with Zoom, and the pages in a grid that scrolls down.
   It only moves the tool's own elements, so every tool keeps its own Download links and buttons.
   Phones show the panel first, then the rest. */
(() => {
  'use strict';
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = 'assets/result-panel.css?v=4';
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

  const sizeCache = new WeakMap();

  /* What the result holds, as one fact box: ["Pages", "12"], ["Images", "6"] or null. */
  const countFor = (box, ext) => {
    if (ext === 'zip') {
      const n = box.querySelectorAll('.conversion-card').length;
      return n ? ['Images', String(n)] : null;
    }
    const info = [...box.querySelectorAll('.finish-preview-info, .preview-info')].map((p) => p.textContent).join(' ');
    const m = info.match(/(\d+)\s+pages?\b/i);
    return m ? ['Pages', m[1]] : null;
  };

  const fact = (label, value, cls) => {
    const box = el('div', 'qd-fact' + (cls ? ' ' + cls : ''));
    box.append(el('span', 'qd-fact-label', label), el('strong', 'qd-fact-value', value));
    return box;
  };

  const fillFile = (box, block, links) => {
    const first = links[0];
    const name = first.getAttribute('download') || '';
    const ext = extOf(name);
    const key = links.map((a) => a.getAttribute('href') + '|' + a.getAttribute('download')).join(',');
    const sizeLine = box.querySelector('.finish-size');
    const sizeNote = sizeLine && !plainSize.test(sizeLine.textContent) ? sizeLine.textContent.trim() : '';
    const count = countFor(box, ext);
    const state = key + '#' + (count || []).join(':') + '#' + sizeNote;
    if (block.dataset.qdState === state) return;
    block.dataset.qdState = state;

    const nameText = links.length > 1 ? links.length + ' files' : name;
    block.replaceChildren(el('span', 'qd-kicker', links.length > 1 ? 'Your files' : 'Your file'), iconFor(ext, links.length), el('strong', 'qd-file-name', nameText));
    block.querySelector('.qd-file-name').title = nameText;

    const facts = el('div', 'qd-facts');
    if (links.length > 1) facts.append(fact('Files', String(links.length)));
    else if (count) facts.append(fact(count[0], count[1]));
    if (ext) facts.append(fact('Format', ext === 'jpeg' ? 'JPG' : ext.toUpperCase()));
    const sizeBox = fact('Size', '');
    sizeBox.hidden = true;
    facts.append(sizeBox);
    const saved = sizeNote.match(/\(([\d.]+)%\s*smaller\)/i);
    if (saved) facts.append(fact('Saved', Math.round(Number(saved[1])) + '%', 'qd-fact-good'));
    block.append(facts);
    const noteText = sizeNote.replace(/\s*\([\d.]+%\s*smaller\)/i, '').replace(/^\s*[\d.]+\s*(KB|MB|GB|B)\s*·\s*/i, '').trim();
    if (noteText) block.append(el('p', 'qd-file-note', noteText));

    const href = first.getAttribute('href') || '';
    const known = sizeCache.get(first);
    const fromText = (first.textContent.match(/·\s*([\d.]+\s*(KB|MB|GB))\s*$/i) || [])[1];
    const show = (t) => { sizeBox.querySelector('.qd-fact-value').textContent = t; sizeBox.hidden = false; };
    const lineSize = sizeLine && plainSize.test(sizeLine.textContent) ? sizeLine.textContent.trim() : '';
    const arrow = (sizeNote.match(/→\s*([\d.]+\s*(KB|MB|GB))/i) || [])[1];
    if (lineSize) show(lineSize);
    else if (arrow) show(arrow);
    else if (links.length === 1 && fromText) show(fromText);
    else if (links.length === 1 && known && known.href === href) show(known.text);
    else if (links.length === 1 && href.startsWith('blob:')) {
      fetch(href).then((r) => r.blob()).then((b) => {
        const text = sizeText(b.size);
        sizeCache.set(first, { href, text });
        if (first.getAttribute('href') === href && block.isConnected) show(text);
      }).catch(() => {});
    }
    if (!facts.querySelector('.qd-fact:not([hidden])') && sizeBox.hidden) facts.hidden = true;
  };

  /* The size moves to a fact box, so the single Download button reads "Download PDF", "Download ZIP" and so on. */
  const tidyButtons = (links) => {
    if (links.length !== 1) return;
    const a = links[0];
    const t = a.textContent.trim();
    const e = extOf(a.getAttribute('download')).toUpperCase();
    const next = /^Download\b/i.test(t) && !/original/i.test(t) && e ? 'Download ' + e : t.replace(/\s*·\s*[\d.]+\s*(KB|MB|GB)\s*$/i, '');
    if (t !== next) a.textContent = next;
  };

  const moveTo = (parent, child, first) => {
    if (!child || child.parentElement === parent) return;
    if (first) parent.prepend(child); else parent.append(child);
  };

  const narrow = matchMedia('(max-width: 860px)');
  const STRIPS = '.finish-preview-strip, .conversion-strip, .preview-strip, .sp-results';
  const ZOOM = '.qdot-result-zoom, .qdot-thumb-zoom';

  const arrange = (box) => {
    const dl = box.querySelector('.finish-downloads, #downloads');
    if (!dl) return;
    const links = [...dl.querySelectorAll('a[download]')];
    if (!links.length) return;

    let panel = box.querySelector(':scope > .qd-panel');
    let main = box.querySelector(':scope > .qd-main');
    if (!panel) {
      panel = el('div', 'qd-panel');
      panel.append(el('div', 'qd-file'), el('div', 'qd-actions'));
      main = el('div', 'qd-main');
      main.append(el('div', 'qd-head'));
      const tick = box.querySelector(':scope > .tick');
      if (tick) tick.after(panel, main); else box.prepend(panel, main);
    }
    const file = panel.querySelector('.qd-file');
    const actions = panel.querySelector('.qd-actions');
    const head = box.querySelector(':scope > .qd-head') || main.querySelector(':scope > .qd-head');

    // Left card: file, Download, notes, Start Over and All Tools, then the share box.
    if (dl.previousElementSibling !== file) file.after(dl);
    for (const note of box.querySelectorAll(':scope > .done-note, .qd-main .done-note')) actions.before(note);

    // Everything else the tool made goes to the right column.
    for (const child of [...box.children]) {
      if (child === panel || child === main || child === head || child.classList.contains('tick')) continue;
      main.append(child);
    }
    // Merge and the page tools put "Continue with this PDF" right after the Download links.
    for (const extra of panel.querySelectorAll(':scope > :not(.qd-file, .qd-actions, .finish-downloads, #downloads, .done-note, .qs-card)')) main.append(extra);

    // Right column top: the ring and the "Done" heading.
    const ring = box.querySelector('.qd-ring');
    if (ring && ring.parentElement !== head) head.prepend(ring);
    const h2 = main.querySelector(':scope > h2') || box.querySelector(':scope > h2') || head.querySelector('h2');
    if (h2 && h2.parentElement !== head) head.append(h2);
    // Phones show one column, so the heading goes above the file card there.
    if (narrow.matches) { if (panel.previousElementSibling !== head) panel.before(head); }
    else if (main.firstElementChild !== head) main.prepend(head);

    // "← Back to (tool)" sits above the page count and Zoom; Start Over, All Tools and Continue go to the left card.
    const buttons = [...main.querySelectorAll('button, a')];
    const back = buttons.find((b) => /^\s*←/.test(b.textContent) && !b.closest('.qs-card'));
    const restart = buttons.find((b) => b.matches('[data-job-start-over], #merge-start-over-result') || /^\s*Start Over\s*$/i.test(b.textContent));
    const home = buttons.find((b) => b.matches('a[href="/"]') && !b.closest('.qs-card'));
    const nextTools = main.querySelector('.next-tools');
    if (nextTools && nextTools.childElementCount) moveTo(actions, nextTools);
    moveTo(actions, home);
    moveTo(actions, restart);
    if (home && actions.lastElementChild === home && restart) actions.append(restart);

    const zoom = main.querySelector(ZOOM);
    const strip = main.querySelector(STRIPS);
    let bar = main.querySelector('.qd-pages-bar');
    if (zoom && !zoom.closest('.qd-pages-bar')) {
      if (!bar) { bar = el('div', 'qd-pages-bar'); bar.append(el('strong', 'qd-pages-count')); }
      zoom.before(bar);
      bar.append(zoom);
    }
    if (back) {
      let row = main.querySelector('.qd-back');
      if (!row) row = el('div', 'qd-back');
      const anchor = bar || (strip && strip.parentElement === main ? strip : null);
      if (anchor) { if (row.nextElementSibling !== anchor) anchor.before(row); }
      else if (head.parentElement === main) { if (row.previousElementSibling !== head) head.after(row); }
      else if (main.firstElementChild !== row) main.prepend(row);
      moveTo(row, back);
    }
    if (bar) {
      const count = countFor(box, extOf(links[0].getAttribute('download')));
      const label = count ? count[1] + ' ' + (count[1] === '1' ? count[0].slice(0, -1) : count[0]).toLowerCase() : '';
      const target = bar.querySelector('.qd-pages-count');
      if (target.textContent !== label) target.textContent = label;
    }
    box.classList.toggle('qd-has-strip', !!strip);

    // The share box goes last in the left card.
    const share = box.querySelector('.qs-card');
    if (share && panel.lastElementChild !== share) panel.append(share);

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
  narrow.addEventListener('change', scan);
  scan();
})();
