/* Stage 1.41: the two-panel finish page, shared by every tool.
   It rearranges each tool's existing finish screen (#done, #finish-done or #sp-done) without changing how
   the tool works: the same Download links, Back, Start Over and share card are moved, not replaced.
   - Left card: YOUR FILE, the QdotPDF file icon with the real type (PDF, JPG, PNG, TXT, ZIP, "8 files"),
     name, facts, Download, trust note, buttons, share.
   - Right card: heading, "Continue with this PDF" (the site's tools menu; PDF results only), every page of
     the result (7 per row by default, zoom bar 3-10, scrolls).
   - Long jobs: the same layout shows the orange ring with the real page count ("Page 45 of 120").
   No fake delay: quick jobs go straight to the finish page and Download works at once.
   Replaces finish-ring.js (its heading and Download-label rules are kept here). */
(() => {
  'use strict';
  const SECTIONS = '#done, #finish-done, #sp-done';
  const $ = (id) => document.getElementById(id);
  const page = location.pathname.split('/').pop() || '';
  const imagePage = /^pdf-to-(jpg|png|webp)\.html$/.test(page);
  const C = 2 * Math.PI * 62;
  const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const make = (tag, cls, html) => { const n = document.createElement(tag); if (cls) n.className = cls; if (html != null) n.innerHTML = html; return n; };
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const sizeText = (n) => n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
  const extOf = (name) => ((name || '').match(/\.([a-z0-9]+)$/i) || [])[1]?.toLowerCase() || '';
  const setHidden = (n, h) => { if (n.hidden !== h) n.hidden = h; };
  const isImg = (e) => /^(jpe?g|png|webp)$/.test(e);
  const ring = (fraction, big, small) => '<svg class="f141-ring" viewBox="0 0 150 150" aria-hidden="true" focusable="false">'
    + '<circle class="trk" cx="75" cy="75" r="62" fill="none" stroke-width="16"/>'
    + '<circle class="arc" cx="75" cy="75" r="62" fill="none" stroke-width="16" stroke-linecap="round" transform="rotate(-90 75 75)" style="--c:' + C
    + ';stroke-dasharray:' + C + ';stroke-dashoffset:' + (C * (1 - fraction)) + '"/>'
    + (big != null ? '<text x="75" y="80">' + esc(big) + '</text><text class="s" x="75" y="101">' + esc(small || '') + '</text>' : '')
    + '</svg>';
  const ICONS = { PDF: 'PDF file', XLSX: 'Excel file', CSV: 'CSV file', DOCX: 'Word file', PPTX: 'PowerPoint file' }; // these have an icon of their own
  const iconHtml = (label) => ICONS[label]
    ? '<img src="assets/brand/qdotpdf-file-' + label.toLowerCase() + '.png" alt="' + ICONS[label] + '" width="129" height="150">'
    : '<span class="f141-file"><img src="assets/brand/qdotpdf-file-blank.png" alt="" aria-hidden="true" width="129" height="150"><b class="' + (label.length > 4 ? 'long' : '') + '">' + esc(label) + '</b></span>';

  // Tools a finished PDF can continue to (same grouping as the homepage). The current page is left out.
  const TOOLS = [
    ['Organize', [['merge-pdf.html', 'Merge PDF'], ['split-pdf.html', 'Split PDF'], ['organize-pdf.html', 'Organize PDF'], ['rotate-pdf.html', 'Rotate PDF'],
      ['extract-pdf-pages.html', 'Extract pages'], ['delete-pdf-pages.html', 'Delete pages'], ['add-blank-page-to-pdf.html', 'Add blank pages']]],
    ['Optimize & print', [['compress-pdf.html', 'Compress PDF'], ['resize-pdf.html', 'Resize PDF'], ['crop-pdf.html', 'Crop PDF'], ['ocr-pdf.html', 'OCR PDF'],
      ['grayscale-pdf.html', 'Grayscale PDF'], ['multiple-pages-per-sheet.html', 'Pages per sheet'], ['booklet-pdf.html', 'Booklet PDF']]],
    ['Edit & sign', [['edit-pdf.html', 'Edit PDF'], ['sign-pdf.html', 'Sign PDF'], ['fill-pdf-forms.html', 'Fill PDF forms'], ['flatten-pdf.html', 'Flatten PDF'],
      ['add-page-numbers-to-pdf.html', 'Add page numbers'], ['watermark-pdf.html', 'Watermark PDF']]],
    ['Convert', [['pdf-to-word.html', 'PDF to Word'], ['pdf-to-excel.html', 'PDF to Excel'], ['pdf-to-powerpoint.html', 'PDF to PowerPoint'], ['pdf-to-jpg.html', 'PDF to JPG'], ['pdf-to-png.html', 'PDF to PNG'], ['pdf-to-webp.html', 'PDF to WebP'], ['pdf-to-text.html', 'PDF to text']]],
    ['Security', [['protect-pdf.html', 'Protect PDF'], ['unlock-pdf.html', 'Unlock PDF'], ['redact-pdf.html', 'Redact PDF'], ['pdf-metadata.html', 'PDF metadata']]]
  ];
  // Word and Excel results go on with the PDF they were made from (`source`), because the PDF tools open PDFs only.
  const handoff = async (target, link, source) => {
    const blob = source || await (await fetch(link.href)).blob();
    const file = new File([blob], source?.name || link.getAttribute('download') || 'document.pdf', { type: 'application/pdf' });
    // Stage 1.52: stored as plain bytes, because Safari's Private Browsing can't store File objects.
    const bytes = await file.arrayBuffer();
    await new Promise((resolve, reject) => {
      const open = indexedDB.open('qdotpdf-home-handoff', 1);
      open.onupgradeneeded = () => open.result.createObjectStore('handoff');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction('handoff', 'readwrite');
        tx.objectStore('handoff').put([{ name: file.name, type: file.type, lastModified: file.lastModified, bytes }], 'files');
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => { db.close(); reject(tx.error); };
      };
    });
    location.assign(target + '?from=home');
  };

  /* Stage 1.55: open any page large and download it on its own (finish-pages.js), the same in every tool. */
  let pagesKit = null;
  const pageTools = (v, link) => {
    const plain = link && page === 'redact-pdf.html' && !v.preview.querySelector('figure') && v.drawn !== link.href; // Redact draws no preview of its own
    if (!plain && !v.preview.querySelector('figure:not([data-fp])')) return;
    if (plain) v.drawn = link.href;
    pagesKit ||= import('./finish-pages.js?v=stage-1-61d');
    pagesKit.then((kit) => { kit.prepare(v.done, v.preview); if (plain) return kit.drawPages(v.done, v.preview); }).catch(() => {});
  };

  /* ---------- one finish screen ---------- */
  const views = new WeakMap();
  const mine = (n) => n.classList && (n.classList.contains('f141-card') || n.classList.contains('f141-hold') || n.classList.contains('f141-gone'));

  const create = (done) => {
    const v = { done };
    done.classList.add('f141');
    v.left = make('div', 'f141-card f141-left');
    v.phoneHead = make('div', 'f141-phead');
    v.icon = make('div', 'f141-icon');
    v.name = make('p', 'f141-name');
    v.sub = make('p', 'f141-sub');
    v.facts = make('div', 'f141-facts');
    v.dl = make('div', 'f141-dl');
    v.scan = make('p', 'scan-note f141-scan'); // the same note above Download, where the file card stands first (phone, tablet)
    v.scan.hidden = true;
    v.noteBox = make('div', 'f141-notebox');
    v.row = make('div', 'f141-row');
    v.shareBox = make('div', 'f141-sharebox');
    v.left.append(v.phoneHead, make('span', 'f141-tag', 'YOUR FILE'), v.icon, v.name, v.sub, v.facts, v.scan, v.dl, v.noteBox, v.row, v.shareBox);

    v.right = make('div', 'f141-card f141-right');
    v.backBox = make('div', 'f141-backbox');
    const top = make('div', 'f141-top');
    v.titleBox = make('div', 'f141-titlebox');
    v.lead = make('p', 'f141-lead');
    v.titleBox.append(v.lead);
    v.cont = make('div', 'f141-cont');
    v.cbtn = make('button', 'f141-cbtn', 'Continue with this PDF <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>');
    v.cbtn.type = 'button';
    v.cbtn.setAttribute('aria-haspopup', 'true');
    v.cbtn.setAttribute('aria-expanded', 'false');
    v.menu = make('div', 'f141-menu');
    v.menu.hidden = true;
    v.menu.setAttribute('role', 'menu');
    v.cont.append(v.cbtn, v.menu);
    top.append(v.titleBox, v.cont);
    v.gridHead = make('div', 'f141-gridhead');
    v.gridText = make('span');
    v.zoom = make('label', 'f141-zoom', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4M8 11h6"/></svg>'
      + '<input type="range" min="3" max="10" step="1" aria-label="Page preview size">'
      + '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4M8 11h6M11 8v6"/></svg>');
    const range = v.zoom.querySelector('input');
    let cols = 7;
    try { cols = Number(localStorage.getItem('qdotpdf-finish-cols')) || 7; } catch {}
    cols = Math.min(10, Math.max(3, cols));
    range.value = String(13 - cols); // further right = bigger pages = fewer per row
    done.style.setProperty('--f141-cols', String(cols));
    range.addEventListener('input', () => {
      const n = 13 - Number(range.value);
      done.style.setProperty('--f141-cols', String(n));
      try { localStorage.setItem('qdotpdf-finish-cols', String(n)); } catch {}
    });
    v.gridHead.append(v.gridText, v.zoom);
    v.preview = make('div', 'f141-preview');
    v.extras = make('div', 'f141-extras');
    v.right.append(v.backBox, top, v.gridHead, v.preview, v.extras);

    v.cbtn.addEventListener('click', () => toggleMenu(v, v.menu.hidden));
    document.addEventListener('click', (e) => { if (!v.menu.hidden && !v.cont.contains(e.target)) toggleMenu(v, false); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !v.menu.hidden) { toggleMenu(v, false); v.cbtn.focus(); } });
    fillMenu(v);
    views.set(done, v);
    return v;
  };
  const toggleMenu = (v, open) => {
    v.menu.hidden = !open;
    v.cbtn.setAttribute('aria-expanded', String(open));
    if (open) v.menu.querySelector('button')?.focus();
  };
  const fillMenu = (v) => {
    for (const [group, tools] of TOOLS) {
      const list = tools.filter(([href]) => href !== page);
      if (!list.length) continue;
      v.menu.append(make('h4', '', esc(group)));
      for (const [href, label] of list) {
        const b = make('button');
        b.type = 'button';
        b.setAttribute('role', 'menuitem');
        b.textContent = label;
        b.addEventListener('click', () => {
          toggleMenu(v, false);
          const link = v.dl.querySelector('a[download]');
          if (!link) return;
          b.disabled = true;
          handoff(href, link, v.done.qdotSource).catch(() => { b.disabled = false; location.assign(href); });
        });
        v.menu.append(b);
      }
    }
    v.menu.append(v.menuNote = make('p', '', 'Your PDF opens in the tool you pick. No new upload.'));
  };

  // Move each piece of the tool's own finish screen into its place. Runs again whenever the tool redraws it.
  const absorb = (v) => {
    const done = v.done;
    if (v.left.parentNode !== done) {
      // The tool drew a fresh finish screen (a new run): clear what the last run left in the two cards.
      for (const box of [v.dl, v.noteBox, v.row, v.backBox, v.preview, v.extras]) box.replaceChildren();
      v.titleBox.querySelectorAll('h2').forEach((n) => n.remove());
      v.key = null;
      done.prepend(v.left, v.right); v.h2 = null;
    }
    if (v.h2 && !v.h2.isConnected) v.h2 = null;
    const kids = [...done.children].filter((n) => !mine(n));
    for (const n of kids) {
      const c = n.classList;
      if (c.contains('tick') || c.contains('qd-ring') || n.tagName.toLowerCase() === 'svg') { n.classList.add('f141-gone'); continue; }
      if (n.tagName === 'H2' && !v.h2) { v.h2 = n; v.titleBox.prepend(n); continue; }
      if (n.matches('#downloads, .finish-downloads, .sp-downloads')) { v.dl.append(n); continue; }
      if (c.contains('done-note')) { v.noteBox.append(n); continue; }
      if (c.contains('qs-card')) {
        const hold = make('div', 'qs-card f141-hold');
        hold.hidden = true;
        done.append(hold); // share.js looks for a card directly inside the finish screen
        const h3 = n.querySelector('h3');
        if (h3) h3.textContent = 'Saved you time? Share QdotPDF with a friend';
        v.shareBox.replaceChildren(n);
        continue;
      }
      if (n.id === 'back' || n.id === 'merge-start-over-result' || n.matches('a.btn-primary, a[href="/"], a[href="./"]')) { placeButton(v, n); continue; }
      if (n.matches('.finish-result-actions, .conversion-result-actions, .sp-result-actions, .result-actions, .pdf-print-result-actions, [class*="result-actions"]')) {
        for (const b of [...n.children]) placeButton(v, b);
        n.classList.add('f141-gone');
        continue;
      }
      if (n.tagName === 'BUTTON') { placeButton(v, n); continue; }
      if (n.id === 'result-preview' || n.matches('.sp-results, .merge-result-strip, .preview-strip, .finish-preview-strip, .finish-preview-info, .preview-info, .qdot-result-zoom, .finish-size, .office-look, .scan-note, .pr-stage, .pr-side')) { v.preview.append(n); continue; }
      if (c.contains('next-tools')) { n.classList.add('f141-gone'); continue; }
      v.extras.append(n); // anything else stays visible, under the pages
    }
    // Split with one result has no "download all" link: show its own Download link in the left card too.
    if (kids.length) {
      v.dl.querySelectorAll('.f141-proxy').forEach((a) => a.remove());
      const own = v.preview.querySelectorAll('.sp-results a[download]');
      if (!v.dl.querySelector('a[download]') && own.length === 1) {
        const a = make('a', 'download f141-proxy');
        a.href = own[0].href; a.download = own[0].getAttribute('download') || 'document.pdf';
        v.dl.append(a);
      }
    }
  };
  const placeButton = (v, b) => {
    const t = (b.textContent || '').trim();
    if (b.id === 'back' || /^←|^back to (?!all tools)/i.test(t)) {
      b.className = 'f141-back';
      const h1 = (document.querySelector('main h1')?.textContent || '').trim();
      const named = (t.match(/back to (.+)$/i) || [])[1] || '';
      // Shared engines (Sign uses Edit, Flatten uses Fill Forms, converters say "Conversion"): name this page's tool.
      if (h1 && h1.length < 34 && /(pdf|forms|conversion|splitting)$/i.test(named) && named.toLowerCase() !== h1.toLowerCase()) b.textContent = '← Back to ' + h1;
      else if (!/^←/.test(t)) b.textContent = '← ' + t;
      v.backBox.replaceChildren(b);
      return;
    }
    if (/all tools/i.test(t) || b.matches('a[href="/"], a[href="./"]')) { b.className = 'f141-btn'; b.textContent = 'All tools'; v.row.prepend(b); return; }
    if (/start over/i.test(t) || b.hasAttribute('data-job-start-over')) { b.classList.remove('btn', 'btn-secondary', 'btn-primary'); b.classList.add('f141-btn'); b.textContent = 'Start over'; v.row.append(b); return; }
    v.extras.append(b);
  };

  const headingFor = (links, original) => {
    if (/partial|^no |fail|error/i.test(original)) return null;
    if (/searchable/i.test(original)) return ['Done.', 'Your searchable PDF is ready'];
    if (/redacted/i.test(original)) return ['Done.', 'Your redacted PDF is ready'];
    if (/filled/i.test(original)) return ['Done.', 'Your filled PDF is ready'];
    const exts = links.map((a) => extOf(a.getAttribute('download')));
    if (!exts.length) return null;
    if (exts.length > 1) return ['Done.', exts.every(isImg) ? 'Your images are ready' : 'Your files are ready'];
    const e = exts[0];
    if (e === 'pdf') return ['Done.', 'Your PDF is ready'];
    if (e === 'txt') return ['Done.', 'Your text file is ready'];
    if (e === 'docx') return ['Done.', 'Your Word document is ready'];
    if (e === 'pptx') return ['Done.', 'Your presentation is ready'];
    if (e === 'xlsx') return ['Done.', 'Your Excel file is ready'];
    if (e === 'csv') return ['Done.', 'Your CSV file is ready'];
    if (isImg(e)) return ['Done.', 'Your image is ready'];
    if (e === 'zip') return ['Done.', imagePage ? 'Your images are ready' : 'Your files are ready'];
    return null;
  };

  const fact = (label, value, cls) => '<div class="f141-fact ' + (cls || '') + '"><small>' + esc(label) + '</small><b>' + esc(value) + '</b></div>';
  let shownBusy = -1e9; // when the big progress ring was last on screen
  const playIcon = (v, label) => {
    const show = () => { if (!v.done.hidden) v.icon.innerHTML = iconHtml(v.label || label); };
    v.icon.classList.remove('f141-play');
    if (reduce()) { show(); return; }
    if (performance.now() - shownBusy < 2500) { v.icon.innerHTML = iconHtml(v.label || label); void v.icon.offsetWidth; v.icon.classList.add('f141-play'); return; } // the ring has already turned: do not play it a second time
    v.icon.innerHTML = ring(0);
    void v.icon.offsetWidth;
    v.icon.classList.add('f141-play');
    setTimeout(show, 620);
  };
  const sizes = new Map();
  const texts = new Map();
  const pageCounts = new Map();

  const refresh = (done) => {
    const v = views.get(done) || create(done);
    absorb(v);
    const links = [...v.dl.querySelectorAll('a[download]')];
    const exts = links.map((a) => extOf(a.getAttribute('download')));
    const parts = v.preview.querySelectorAll('.sp-result').length;
    const figures = v.preview.querySelectorAll('figure').length;
    const info = v.preview.querySelector('.preview-info, .finish-preview-info')?.textContent || '';
    const pagesFromInfo = (info.match(/(\d+)\s+pages?/) || [])[1];
    const isPdf = exts.length === 1 && exts[0] === 'pdf';
    // Redact keeps every page, so its file bar ("name.pdf · 8 pages") gives the count when the file can't be read.
    const counted = isPdf ? (pageCounts.get(links[0].getAttribute('href'))
      || (page === 'redact-pdf.html' ? ((document.querySelector('main')?.textContent || '').match(/·\s*(\d+)\s+pages?/) || [])[1] : null)) : null;
    const fmt = (e) => (e || 'pdf').toUpperCase().replace('JPEG', 'JPG');
    const label = exts.length > 1 ? exts.length + ' files'
      : exts[0] === 'zip' && imagePage && figures > 1 ? figures + ' files'
      : fmt(exts[0]);
    const key = links.map((a) => a.getAttribute('href')).join('|');
    const own = done.qdotResult; // Protect PDF has its own words, and no pages for a locked file (protect-form.js)

    // Download buttons: name the format, no size (the size is in the facts box).
    for (const a of links) {
      const want = links.length > 1 ? 'Download ' + (a.getAttribute('download') || '') : 'Download ' + fmt(exts[0]);
      if (a.textContent !== want) a.textContent = want;
    }
    if (key !== v.key) {
      v.key = key;
      v.label = label;
      if (v.h2) { delete v.h2.dataset.f141Html; }
      if (links.length) playIcon(v, label);
      const mode = document.body.dataset.mode || '';
      v.name.textContent = links.length > 1 ? links.length + ' files' : (links[0]?.getAttribute('download') || '');
      v.sub.textContent = mode === 'merge' ? 'Your PDFs, joined into one file' : links.length > 1 ? 'Download each file below' : own?.copy || 'Your new copy';
      v.lead.textContent = own?.lead || (mode === 'merge' ? 'Merged' : 'Made') + ' on your device. Check the result before you download.';
      for (const a of links) {
        const href = a.getAttribute('href') || '';
        if (!href.startsWith('blob:') || sizes.has(href)) continue;
        sizes.set(href, null);
        fetch(href).then((r) => r.blob()).then(async (b) => {
          sizes.set(href, b.size);
          const dn = a.getAttribute('download') || '';
          if (/\.txt$/i.test(dn)) texts.set(href, (await b.text()));
          if (/\.pdf$/i.test(dn) && b.size < 60e6) { // page count for tools with no preview (e.g. Redact)
            const raw = await b.text();
            const m = raw.match(/\/Type\s*\/Page(?![s\w])/g);
            if (m) pageCounts.set(href, m.length);
          }
          later();
        }).catch(() => {});
      }
    } else if (v.label !== label && links.length) { v.label = label; if (!v.icon.classList.contains('f141-play') || v.icon.querySelector('img')) v.icon.innerHTML = iconHtml(label); }
    if (v.h2) {
      if (!v.h2.dataset.f141Html) v.h2.dataset.f141Orig = v.h2.textContent.trim();
      const h = own ? ['Done.', own.title] : headingFor(links, v.h2.dataset.f141Orig || '');
      const html = h ? '<span class="d">' + h[0] + '</span> ' + h[1] : esc(v.h2.dataset.f141Orig || '');
      if (v.h2.dataset.f141Html !== html) {
        v.h2.dataset.f141Html = html;
        v.h2.innerHTML = html;
        v.phoneHead.innerHTML = '<p class="f141-ph">' + html + '</p><p class="f141-sub">' + esc(own?.short || 'Check the result before you download.') + '</p>';
      }
    }

    // facts
    const total = links.reduce((s, a) => s + (sizes.get(a.getAttribute('href')) || 0), 0);
    const known = links.length > 0 && links.every((a) => sizes.get(a.getAttribute('href')));
    const txt = links.length === 1 && exts[0] === 'txt' ? texts.get(links[0].getAttribute('href')) : null;
    const words = txt != null ? (txt.match(/\S+/g) || []).length : null;
    const look = v.preview.querySelector('.office-look'), [ownLabel, ownCount] = (v.preview.querySelector('.office-notes')?.dataset.count || '').split('|');
    const countLabel = ownLabel ? ownLabel : exts[0] === 'txt' && links.length === 1 ? 'Words' : isPdf ? 'Pages' : (exts.length && exts.every(isImg)) || imagePage ? 'Images' : 'Files';
    const count = ownLabel ? ownCount : isPdf ? (pagesFromInfo || figures || counted || (sizes.get(links[0]?.getAttribute('href')) ? '—' : '…')) : countLabel === 'Images' ? (figures || links.length || '…') : countLabel === 'Words' ? (words == null ? '…' : words.toLocaleString('en')) : links.length;
    const saved = ((v.preview.querySelector('.finish-size')?.textContent || '').match(/([\d.]+)\s*%\s*smaller/i) || [])[1];
    const files = document.body.dataset.mode === 'merge' ? ((($('document-count')?.textContent || '').match(/(\d+)\s+files?/) || [])[1]) : null;
    const fourth = saved ? fact('Saved', Math.round(Number(saved)) + '%', 'extra')
      : files ? fact('Files joined', files, 'extra') : fact('Uploaded', 'Nothing', 'extra');
    const format = !exts.length ? '…' : exts.every((e) => e === exts[0]) ? fmt(exts[0]) : 'Mixed';
    const html = (parts > 1 ? fact('PDFs', String(parts)) : fact(countLabel, String(count))) + fact('Format', format)
      + fact(links.length > 1 ? 'Total size' : 'Size', known ? sizeText(total) : '…', 'size') + fourth;
    if (v.facts.dataset.v !== html) { v.facts.dataset.v = html; v.facts.innerHTML = html; }

    const caution = v.preview.querySelector('.scan-note:not([hidden])')?.textContent || '';
    if (v.scan.textContent !== caution) v.scan.textContent = caution;
    setHidden(v.scan, !caution);

    // pages grid
    const list = v.preview.querySelector('.sp-results');
    const strip = list || v.preview.querySelector('.merge-result-strip, .preview-strip, .finish-preview-strip');
    const n = list && parts > 1 ? parts : isPdf ? (pagesFromInfo || figures) : figures;
    const what = list && parts > 1 ? 'PDF' : isPdf || strip?.classList.contains('office-strip') ? (links.some((l) => extOf(l.getAttribute('download')) === 'pptx') ? 'slide' : 'page') : 'preview';
    const gh = strip ? (String(n) === '1' ? '<b>1 ' + what + '</b> · open it to see it large' : n ? '<b>All ' + n + ' ' + what + 's</b> · ' + (list && parts > 1 ? 'open or download any page' : 'open any one large, or download only that one') : '<b>Your result</b>') : '';
    if (v.gridText.dataset.v !== gh) { v.gridText.dataset.v = gh; v.gridText.innerHTML = gh; }
    if (strip && strip.getAttribute('aria-label') !== 'Preview of the result. Scroll to check every page.') strip.setAttribute('aria-label', 'Preview of the result. Scroll to check every page.');
    // text results: show the start of the text so it can be checked before download
    if (!strip && txt != null && !v.preview.querySelector('.f141-txt')) {
      const box = make('pre', 'f141-txt');
      box.textContent = txt.length > 6000 ? txt.slice(0, 6000) + '\n…' : (txt.trim() || '(No text was found in this PDF.)');
      box.tabIndex = 0;
      box.setAttribute('aria-label', 'Start of the text file');
      v.preview.append(box);
      v.gridText.innerHTML = '<b>Text preview</b> · the start of your file';
    }
    if (look) v.gridText.innerHTML = '<b>Your tables</b> · scroll to check them';
    if (!strip && !look && !own?.locked && txt == null && links.length && !v.preview.querySelector('.f141-nopreview')) {
      v.preview.append(make('div', 'f141-nopreview', '<b>Ready to download</b><span>This tool does not draw a preview here. Open the downloaded copy to check every page before you share it.</span>'));
    }
    if (strip || look || own?.locked || txt != null) v.preview.querySelector('.f141-nopreview')?.remove();
    const hasTxt = !!v.preview.querySelector('.f141-txt, .f141-nopreview, .office-look');
    const shown = strip || own?.locked;
    setHidden(v.gridHead, !strip && !hasTxt);
    setHidden(v.zoom, !strip || !!list);
    const source = !isPdf && v.done.qdotSource;
    if (v.fromSource !== !!source) {
      v.fromSource = !!source;
      v.cbtn.firstChild.textContent = source ? 'Continue with the original PDF ' : 'Continue with this PDF ';
      v.menuNote.textContent = source ? 'Your original PDF opens in the tool you pick, for example to edit it. No new upload.' : 'Your PDF opens in the tool you pick. No new upload.';
    }
    setHidden(v.cont, (!isPdf && !source) || !!own?.noContinue); // the other tools can't open a protected file
    v.right.classList.toggle('f141-nogrid', !shown && !hasTxt);
    setHidden(v.row, !v.row.children.length);
    pageTools(v, isPdf ? links[0] : null);
    headerShare(v);
  };

  /* Edit PDF has no header Share pill (the editor needs the room); show one on its finish page. */
  let shareWrap = null;
  const headerShare = (v) => {
    if (document.querySelector('.qs-pill-wrap')) return;
    const header = document.querySelector('body > header');
    const row = v.shareBox.querySelector('.qs-row');
    if (!header || !row) return;
    if (!shareWrap) {
      shareWrap = make('div', 'f141-sharewrap');
      const pill = make('button', 'qs-pill', '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2"><circle cx="18" cy="5.5" r="2.8"/><circle cx="6" cy="12" r="2.8"/><circle cx="18" cy="18.5" r="2.8"/><path d="M8.5 10.7l7-3.9M8.5 13.3l7 3.9"/></svg><span>Share</span>');
      pill.type = 'button';
      pill.setAttribute('aria-haspopup', 'true');
      pill.setAttribute('aria-expanded', 'false');
      const box = make('div', 'f141-sharemenu');
      box.hidden = true;
      for (const n of row.children) {
        if (n.tagName === 'A') { const c = n.cloneNode(true); c.removeAttribute('class'); box.append(c); continue; }
        const c = make('button', '', n.innerHTML);
        c.type = 'button';
        c.addEventListener('click', () => { navigator.clipboard?.writeText('https://qdotpdf.com/').then(() => { const l = c.querySelector('.qs-label'); if (l) { l.textContent = 'Copied'; setTimeout(() => { l.textContent = 'Copy link'; }, 2000); } }).catch(() => {}); });
        box.append(c);
      }
      pill.addEventListener('click', () => { box.hidden = !box.hidden; pill.setAttribute('aria-expanded', String(!box.hidden)); });
      document.addEventListener('click', (e) => { if (!box.hidden && !shareWrap.contains(e.target)) { box.hidden = true; pill.setAttribute('aria-expanded', 'false'); } });
      shareWrap.append(pill, box);
      const sw = header.querySelector('.theme-switch');
      if (sw) sw.after(shareWrap); else header.append(shareWrap);
    }
    setHidden(shareWrap, false);
  };

  /* ---------- long jobs: the ring shows real progress in the same place ---------- */
  // Only after the person starts a job, so background work (such as live previews) never takes over the page.
  let armedAt = -1e9;
  document.addEventListener('click', (e) => {
    const b = e.target.closest?.('button, input[type=submit]');
    if (!b || b.closest('.f141-card, header, .stage-progress, .qs-card')) return;
    if (b.matches('#run, .finish-run, .btn-primary, [type=submit]')) armedAt = performance.now();
  }, true);
  document.addEventListener('submit', () => { armedAt = performance.now(); }, true);
  let busy = null, hidden = [];
  const busyView = (done) => {
    if (busy) return busy;
    busy = make('section');
    busy.id = 'f141-busy';
    busy.hidden = true;
    busy.setAttribute('aria-hidden', 'true'); // the progress panel keeps speaking to screen readers
    busy.innerHTML = '<div class="f141-card f141-left"><span class="f141-tag">YOUR FILE</span><div class="f141-icon"></div>'
      + '<p class="f141-prog"></p><p class="f141-sub">On your device · nothing is uploaded</p>'
      + '<span class="f141-wait">Your download will be ready here</span><button type="button" class="f141-cancel" hidden>Cancel</button></div>'
      + '<div class="f141-card f141-right"><div class="f141-top"><div><h2></h2><p class="f141-lead">Keep this tab open. ' + (page === 'protect-pdf.html' ? 'Your file will be ready here soon.' : 'Your pages will show here when it is done.') + '</p></div></div>'
      + '<div class="f141-skel">' + '<i></i>'.repeat(14) + '</div></div>';
    busy.querySelector('.f141-cancel').addEventListener('click', () => document.querySelector('.stage-progress .stage-progress-cancel')?.click());
    done.before(busy);
    return busy;
  };
  const endBusy = () => {
    if (!busy || busy.hidden) return;
    busy.hidden = true;
    document.body.classList.remove('f141-busy');
    for (const n of hidden) n.classList.remove('f141-off');
    hidden = [];
  };
  const HEAD = { 'merge-pdf.html': 'Merging your PDFs…', 'compress-pdf.html': 'Compressing your PDF…', 'split-pdf.html': 'Splitting your PDF…', 'ocr-pdf.html': 'Making your PDF searchable…', 'protect-pdf.html': 'Protecting your PDF…' };
  const watchBusy = (done) => {
    const panel = document.querySelector('.stage-progress');
    const title = panel?.querySelector('.stage-progress-head strong')?.textContent || '';
    const on = !!panel && !panel.hidden && done.hidden && /processing/i.test(title) && performance.now() - armedAt < 600000;
    if (!on) { if (busy && !busy.hidden) shownBusy = performance.now(); endBusy(); return; }
    const view = busyView(done);
    const bar = panel.querySelector('progress');
    const max = bar && bar.hasAttribute('value') ? Number(bar.max) : 0;
    const val = max ? Number(bar.value) : 0;
    const frac = max ? Math.min(1, val / max) : 0;
    const pct = max ? Math.round(frac * 100) + '%' : '…';
    const msg = panel.querySelector('[role=status]')?.textContent || 'Working…';
    const prog = !max ? msg : val >= max ? 'Saving…' : /\bfile\b/i.test(msg) && !/page/i.test(msg) ? msg : 'Page ' + (Number.isInteger(val) ? Math.max(1, val) : Math.floor(val) + 1) + ' of ' + max;
    const iconBox = view.querySelector('.f141-icon');
    const svg = iconBox.querySelector('svg');
    if (!svg) iconBox.innerHTML = ring(frac, pct, 'done');
    else {
      svg.querySelector('.arc').style.strokeDashoffset = String(C * (1 - frac));
      const t = svg.querySelectorAll('text');
      if (t[0] && t[0].textContent !== pct) t[0].textContent = pct;
    }
    const p = view.querySelector('.f141-prog');
    if (p.textContent !== prog) p.textContent = prog;
    const h = view.querySelector('h2');
    const head = HEAD[page] || (document.body.dataset.mode === 'merge' ? 'Merging your PDFs…' : 'Working on your file…');
    if (h.textContent !== head) h.textContent = head;
    setHidden(view.querySelector('.f141-cancel'), !!panel.querySelector('.stage-progress-cancel')?.hidden);
    if (view.hidden) {
      view.hidden = false;
      document.body.classList.add('f141-busy');
      // Set the tool's own screen aside while the ring shows (the status line stays).
      for (const n of view.parentElement.children) {
        if (n === view || n === done || n.hidden || n.matches('[role=status], #status, #finish-status, h1, .qdot-tool-heading, .merge-tool-heading, .restore-banner, script, style')) continue;
        n.classList.add('f141-off');
        hidden.push(n);
      }
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
  };

  let queued = false;
  const later = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      const done = document.querySelector(SECTIONS);
      if (!done) return;
      watchBusy(done);
      if (!done.hidden) refresh(done);
      else { if (shareWrap) setHidden(shareWrap, true); pagesKit?.then((kit) => { if (done.hidden) kit.forget(); }).catch(() => {}); }
    });
  };
  new MutationObserver(later).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['hidden', 'value', 'max', 'href', 'class'] });
  later();
})();
