/* Homepage extras (Stage 1.40): drop a file anywhere, recent tools, "/" to search, typing hint.
   Files never leave the device: a dropped file is handed to the chosen tool through this browser's own storage. */
(() => {
  'use strict';
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const coarse = matchMedia('(pointer: coarse)').matches;
  const $ = (s, r = document) => r.querySelector(s);
  const toolLink = (href) => document.querySelector(`#tools a.tool-link[href="${href}"]`);
  const nameOf = (href) => { const a = toolLink(href); return a ? a.querySelector('strong').textContent : href; };
  const iconOf = (href) => { const a = toolLink(href); const i = a && a.querySelector('.tool-icon'); return i ? i.outerHTML : ''; };

  /* ---------- Recent tools (kept only in this browser) ---------- */
  const KEY = 'qdotpdf-recent';
  const readRecent = () => { try { return JSON.parse(localStorage.getItem(KEY) || '[]').filter((h) => toolLink(h)); } catch (e) { return []; } };
  const remember = (href) => {
    try { const l = readRecent().filter((h) => h !== href); l.unshift(href); localStorage.setItem(KEY, JSON.stringify(l.slice(0, 4))); } catch (e) {}
  };
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[href$=".html"]');
    if (a && toolLink(a.getAttribute('href'))) remember(a.getAttribute('href'));
  });
  const popular = $('#popular');
  const drawRecent = () => {
    const list = readRecent();
    let row = $('#recent-tools');
    if (!list.length || !popular) { if (row) row.remove(); return; }
    if (!row) { row = document.createElement('section'); row.id = 'recent-tools'; row.className = 'recent-tools'; row.setAttribute('aria-label', 'Your recent tools'); popular.before(row); }
    row.innerHTML = '<span class="rt-title">Your recent tools</span>'
      + list.map((h) => `<a class="rt-link" href="${h}">${iconOf(h)}<strong>${nameOf(h)}</strong></a>`).join('')
      + '<button type="button" class="rt-clear">Clear</button>';
    row.querySelector('.rt-clear').addEventListener('click', () => { try { localStorage.removeItem(KEY); } catch (e) {} row.remove(); });
  };
  if (popular) drawRecent();

  /* ---------- Find a tool: "/" shortcut + typing hint ---------- */
  const input = $('#find-tool-query');
  if (input) {
    const field = input.closest('.find-tool-field') || input.parentElement;
    document.addEventListener('keydown', (e) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target; if (t.closest && t.closest('input, textarea, select, [contenteditable]')) return;
      e.preventDefault(); input.focus(); input.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' });
    });
    const base = 'Search tools or drop a file here';
    if (!reduce) {
      const words = ['merge invoices', 'compress for email', '\u0000or drop a file here', 'sign a contract', 'jpg to pdf', '\u0000or drop a file here', 'remove a page'];
      let w = 0, c = 0, dir = 1, stop = false, timer = 0;
      const tick = () => {
        if (stop) return;
        const word = words[w];
        c += dir;
        const drop = word[0] === '\u0000', txt = drop ? word.slice(1) : word;
        if (c > txt.length) c = txt.length;
        input.setAttribute('placeholder', drop ? txt.slice(0, c).replace(/^or/, 'Or') : 'Try “' + txt.slice(0, c) + '”');
        let wait = dir > 0 ? 70 : 30;
        if (c >= (word[0] === '\u0000' ? word.length - 1 : word.length)) { dir = -1; wait = 1600; }
        else if (c <= 0) { dir = 1; w = (w + 1) % words.length; wait = 400; }
        timer = setTimeout(tick, wait);
      };
      const halt = () => { stop = true; clearTimeout(timer); input.setAttribute('placeholder', base); };
      input.addEventListener('focus', halt);
      // Stage 1.48: also stop at once if "reduce motion" is switched on while the page is open.
      const rm = matchMedia('(prefers-reduced-motion: reduce)');
      if (rm.addEventListener) rm.addEventListener('change', e => { if (e.matches) halt(); });
      timer = setTimeout(tick, 1200);
    }
  }

  /* ---------- Drop a file anywhere on the homepage ---------- */
  const PDF_TOOLS = ['edit-pdf.html', 'compress-pdf.html', 'sign-pdf.html', 'split-pdf.html', 'organize-pdf.html', 'rotate-pdf.html', 'protect-pdf.html', 'pdf-to-jpg.html', 'pdf-to-word.html', 'pdf-to-excel.html', 'pdf-to-powerpoint.html'];
  const IMG_TOOLS = ['images-to-pdf.html', 'jpg-to-pdf.html', 'png-to-pdf.html', 'webp-to-pdf.html'];
  const isPdf = (f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
  const isImg = (f) => /^image\/(jpeg|png|webp)$/.test(f.type) || /\.(jpe?g|png|webp)$/i.test(f.name);
  const isXls = (f) => /\.(xlsx|xlsm|csv)$/i.test(f.name);
  const isDoc = (f) => /\.(docx|docm|dotx|dotm)$/i.test(f.name);
  const isPpt = (f) => /\.(pptx|pptm|ppsx|ppsm|potx|potm)$/i.test(f.name);
  const isTxt = (f) => f.type === 'text/plain' || /\.txt$/i.test(f.name);
  // Which of the held files a tool can really take: Merge takes every PDF, image tools take every image,
  // Text to PDF and the one-PDF tools take a single file.
  const filesFor = (href, list) => {
    const pdfs = list.filter(isPdf), imgs = list.filter(isImg), txts = list.filter(isTxt);
    if (href === 'word-to-pdf.html') return list.filter(isDoc).slice(0, 1);
    if (href === 'powerpoint-to-pdf.html') return list.filter(isPpt).slice(0, 1);
    if (href === 'excel-to-pdf.html') return list.filter(isXls).slice(0, 1);
    if (href === 'merge-pdf.html') return pdfs;
    if (IMG_TOOLS.includes(href)) return imgs;
    if (href === 'text-to-pdf.html') return txts.slice(0, 1);
    return pdfs.slice(0, 1);
  };
  const hasFiles = (e) => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
  const veil = document.createElement('div');
  veil.className = 'dz-veil'; veil.hidden = true;
  veil.innerHTML = '<div class="dz-veil-box"><img src="assets/brand/qdotpdf-mark-2x.png" alt="" width="56" height="56"><strong>Drop your file to pick a tool</strong><span>It stays on your device.</span></div>';
  const panel = document.createElement('div');
  panel.className = 'dz-panel'; panel.hidden = true; panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-modal', 'true'); panel.setAttribute('aria-labelledby', 'dz-title');
  document.body.append(veil, panel);
  let depth = 0, files = [], lastLead = '', held = null;
  const lead = () => lastLead;
  const showVeil = (v) => { veil.hidden = !v; const f = document.querySelector('.find-tool-field'); if (f) f.classList.toggle('ft-drop', v); };
  window.addEventListener('dragenter', (e) => { if (!hasFiles(e) || e.target.closest?.('#drop')) return; depth++; showVeil(true); });
  window.addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
  window.addEventListener('dragleave', () => { depth = Math.max(0, depth - 1); if (!depth) showVeil(false); });
  window.addEventListener('drop', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault(); depth = 0; showVeil(false);
    files = [...e.dataTransfer.files]; if (files.length) openPanel();
  });
  const size = (n) => n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
  const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);
  const openPanel = () => {
    const pdfs = files.filter(isPdf), imgs = files.filter((f) => !isPdf(f) && isImg(f)), xls = files.filter(isXls), docs = files.filter(isDoc), ppts = files.filter(isPpt), txts = files.filter((f) => !isPdf(f) && !isImg(f) && !isXls(f) && isTxt(f));
    const other = files.filter((f) => !isPdf(f) && !isImg(f) && !isXls(f) && !isDoc(f) && !isPpt(f) && !isTxt(f));
    const groups = [];
    if (pdfs.length === 1) groups.push({ title: 'For your PDF', tools: PDF_TOOLS });
    if (pdfs.length > 1) groups.push({ title: 'For your ' + pdfs.length + ' PDFs', tools: ['merge-pdf.html'], note: 'Other tools work on one PDF at a time. Drop a single PDF to see them.' });
    if (imgs.length) groups.push({ title: imgs.length > 1 ? 'For your ' + imgs.length + ' images' : 'For your image', tools: ['images-to-pdf.html'] });
    if (txts.length) groups.push({ title: 'For your text file', tools: ['text-to-pdf.html'], note: txts.length > 1 ? 'Text to PDF uses one file at a time, so it will use ' + txts[0].name + '.' : '' });
    if (docs.length) groups.push({ title: 'For your Word file', tools: ['word-to-pdf.html'], note: docs.length > 1 ? 'Word to PDF uses one file at a time, so it will use ' + docs[0].name + '.' : '' });
    if (ppts.length) groups.push({ title: 'For your presentation', tools: ['powerpoint-to-pdf.html'], note: ppts.length > 1 ? 'PowerPoint to PDF uses one file at a time, so it will use ' + ppts[0].name + '.' : '' });
    if (xls.length) groups.push({ title: 'For your spreadsheet', tools: ['excel-to-pdf.html'], note: xls.length > 1 ? 'Excel to PDF uses one file at a time, so it will use ' + xls[0].name + '.' : '' });
    const kinds = [...new Set(other.map((f) => ((f.name.match(/\.([a-z0-9]+)$/i) || [])[1] || 'These').toUpperCase()))];
    const skipped = other.length ? (groups.length ? plural(other.length, 'file', 'files') + ' skipped: ' : '') + kinds.join(', ') + ' files aren’t supported yet.' : '';
    const supported = pdfs.length + imgs.length + txts.length + xls.length + docs.length + ppts.length;
    const one = groups.length === 1;
    lastLead = !supported ? '' : one ? (pdfs.length > 1 ? pdfs.length + ' PDFs' : imgs.length > 1 ? imgs.length + ' images' : (pdfs[0] || imgs[0] || docs[0] || ppts[0] || xls[0] || txts[0]).name) : plural(supported, 'file', 'files');
    const total = files.reduce((t, f) => t + f.size, 0);
    if (!supported) { showUnsupported(other); return; }
    const btn = (h) => `<button type="button" class="dz-tool" data-href="${h}">${iconOf(h)}<strong>${nameOf(h)}</strong></button>`;
    panel.innerHTML = `<div class="dz-card"><button type="button" class="dz-x" aria-label="Close">×</button>
      <h2 id="dz-title">What do you want to do?</h2>
      <p class="dz-file">${supported ? `<b></b> · ${size(total)} · stays on your device` : 'This file type isn’t supported yet. Try a PDF, an image (JPG, PNG, WebP), a Word, Excel, PowerPoint or CSV file, or a text file.'}</p>
      ${groups.map((g) => `${one ? '' : `<h3 class="dz-group">${g.title}</h3>`}<div class="dz-grid">${g.tools.map(btn).join('')}</div>${g.note ? `<p class="dz-note">${g.note.replace(/[<&]/g, (c) => c === '<' ? '&lt;' : '&amp;')}</p>` : ''}`).join('')}
      ${skipped && supported ? `<p class="dz-note dz-skip">${skipped}</p>` : ''}
      ${supported ? '<button type="button" class="dz-all">Or choose a tool manually</button>' : ''}<p class="dz-msg" role="status"></p></div>`;
    const b = panel.querySelector('.dz-file b'); if (b) b.textContent = lastLead;
    files = [...pdfs, ...imgs, ...docs, ...ppts, ...xls, ...txts];
    panel.hidden = false;
    (panel.querySelector('.dz-tool') || panel.querySelector('.dz-x')).focus();
    if (pdfs.length === 1 && one) offerFill(pdfs[0]);
  };
  // Stage 1.46: a PDF with real form fields gets Fill PDF Forms first. Checked on the device, after the pop-up shows.
  let pdfLib = null;
  const loadPdfLib = () => pdfLib || (pdfLib = window.PDFLib ? Promise.resolve(window.PDFLib) : new Promise((ok, bad) => {
    const s = document.createElement('script');
    s.src = 'assets/vendor/pdf-lib.min.js';
    s.onload = () => ok(window.PDFLib); s.onerror = () => { pdfLib = null; bad(Error('pdf-lib')); };
    document.head.append(s);
  }));
  const countFields = async (file) => {
    if (file.size > 80 * 1048576) return 0;
    const bytes = new Uint8Array(await file.arrayBuffer());
    // No AcroForm and no compressed objects in the file: it cannot have fields, so skip loading the PDF library.
    const text = new TextDecoder('latin1').decode(bytes);
    if (!/AcroForm|ObjStm/.test(text)) return 0;
    const lib = await loadPdfLib();
    const doc = await lib.PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
    if (doc.isEncrypted) return 0;
    return doc.getForm().getFields().filter((f) => !(f instanceof lib.PDFSignature) && !(f instanceof lib.PDFButton && !(f instanceof lib.PDFCheckBox) && !(f instanceof lib.PDFRadioGroup))).length;
  };
  const offerFill = async (file) => {
    let n = 0;
    try { n = await countFields(file); } catch (err) { return; }
    if (!n || panel.hidden || files[0] !== file || panel.querySelector('.dz-form')) return;
    const grid = panel.querySelector('.dz-grid'); if (!grid) return;
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'dz-tool dz-form'; b.dataset.href = 'fill-pdf-forms.html';
    b.innerHTML = iconOf('fill-pdf-forms.html') + '<span class="dz-form-text"><strong></strong><small></small></span>';
    b.querySelector('strong').textContent = nameOf('fill-pdf-forms.html');
    b.querySelector('small').textContent = n + (n === 1 ? ' form field found' : ' form fields found');
    const focused = document.activeElement === grid.firstElementChild;
    grid.prepend(b);
    if (focused) b.focus();
  };
  const KIND = { DOC: 'Word document', DOCX: 'Word document', XLS: 'Excel spreadsheet', XLSX: 'Excel spreadsheet', PPT: 'PowerPoint file', PPTX: 'PowerPoint file', ODT: 'OpenDocument text', RTF: 'Rich text file', HEIC: 'HEIC photo', GIF: 'GIF image', ZIP: 'ZIP archive' };
  const showUnsupported = (list) => {
    const f = list[0] || { name: 'This file' };
    const ext = ((f.name.match(/\.([a-z0-9]+)$/i) || [])[1] || '').toUpperCase();
    const kind = KIND[ext] || (ext ? ext + ' file' : 'Unknown file type');
    panel.innerHTML = `<div class="dz-card dz-bad"><button type="button" class="dz-x" aria-label="Close">×</button>
      <h2 id="dz-title"><span class="dz-warn" aria-hidden="true">!</span>This file isn’t supported yet</h2>
      <div class="dz-badbox"><p><b></b> · ${kind}</p><p class="dz-badline">QdotPDF opens PDFs, images (JPG, PNG, WebP), Word (.docx), Excel (.xlsx), PowerPoint (.pptx), CSV and text files.${ext === 'DOC' ? ' Save this file as .docx in Word first.' : ''}${ext === 'XLS' ? ' Save this file as .xlsx in Excel first.' : ''}${ext === 'PPT' ? ' Save this file as .pptx in PowerPoint first.' : ''}</p></div>
      <button type="button" class="dz-again">Choose another file</button></div>`;
    panel.querySelector('.dz-badbox b').textContent = f.name + (list.length > 1 ? ' and ' + (list.length - 1) + ' more' : '');
    files = []; panel.hidden = false;
    panel.querySelector('.dz-again').focus();
  };
  const closePanel = () => { panel.hidden = true; files = []; };
  const handoff = async (href, list) => {
    remember(href);
    try {
      // Stage 1.52: stored as plain bytes, because Safari's Private Browsing can't store File objects.
      const packed = await Promise.all([...list].map(async f => ({ name: f.name, type: f.type, lastModified: f.lastModified, bytes: await f.arrayBuffer() })));
      await new Promise((ok, bad) => {
        const open = indexedDB.open('qdotpdf-home-handoff', 1);
        open.onupgradeneeded = () => open.result.createObjectStore('handoff');
        open.onerror = () => bad(open.error);
        open.onsuccess = () => { const db = open.result, tx = db.transaction('handoff', 'readwrite'); tx.objectStore('handoff').put(packed, 'files'); tx.oncomplete = () => { db.close(); ok(); }; tx.onerror = () => bad(tx.error); };
      });
      location.assign(href + '?from=home');
    } catch (err) { location.assign(href); }
  };
  // "Choose a tool manually": the file waits in this page; the next tool card clicked opens with it.
  const bar = document.createElement('div');
  bar.className = 'dz-hold'; bar.hidden = true; bar.setAttribute('role', 'status');
  document.body.appendChild(bar);
  const hold = (list, name) => {
    held = list;
    const pdfN = list.filter(isPdf).length, kinds = (pdfN ? 1 : 0) + (list.some((f) => !isPdf(f) && isImg(f)) ? 1 : 0) + (list.some((f) => !isPdf(f) && !isImg(f) && isTxt(f)) ? 1 : 0) + (list.some(isXls) ? 1 : 0);
    const text = list.length === 1 ? ' is ready. Pick any tool below and it opens with your file.'
      : kinds > 1 ? ' are ready. Pick any tool below and it opens with the files that suit it.'
      : pdfN > 1 ? ' are ready. Merge PDF uses all of them; other tools use the first one.'
      : ' are ready. Pick any tool below and it opens with them.';
    bar.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/></svg><span><b></b>' + text + '</span><span class="dz-hold-msg" role="status"></span><button type="button" class="dz-hold-x" aria-label="Forget this file">×</button>';
    bar.querySelector('b').textContent = name;
    bar.hidden = false;
    bar.querySelector('.dz-hold-x').addEventListener('click', () => { held = null; bar.hidden = true; });
    const t = document.querySelector('#popular'); if (t) t.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  };
  document.addEventListener('click', async (e) => {
    if (!held) return;
    const a = e.target.closest('a[href$=".html"]'); if (!a || !toolLink(a.getAttribute('href'))) return;
    const href = a.getAttribute('href');
    if (href === 'compare-pdf.html') return; // two pickers: the person chooses both files there
    e.preventDefault();
    const fit = filesFor(href, held);
    if (!fit.length) { bar.querySelector('.dz-hold-msg').textContent = nameOf(href) + ' can’t open this file. Pick another tool, or press × to forget it.'; return; }
    handoff(href, fit);
  }, true);
  // The search box also takes files: a "Choose file" button inside it, and it lights up while a file is dragged over the page.
  const field = document.querySelector('.find-tool-field');
  const label = document.querySelector('label[for="find-tool-query"]');
  if (label) label.textContent = 'Find a tool, or drop a file';
  if (input) input.setAttribute('placeholder', 'Search tools or drop a file here');
  if (field) {
    const pick = document.createElement('label');
    pick.className = 'ft-file'; pick.title = coarse ? 'Add a file' : 'Drop a file here, or click to choose one';
    pick.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle class="ft-disc" cx="12" cy="12" r="10.6" fill="#fff2dd" stroke="none"/><path d="M12 7v10M7 12h10" stroke="#ff9100" stroke-width="2.6"/></svg><span>' + (coarse ? 'Add file' : 'Drop file') + '</span><input type="file" multiple accept=".pdf,application/pdf,image/jpeg,image/png,image/webp,.txt,text/plain,.xlsx,.xlsm,.csv,.docx,.docm,.dotx,.dotm,.pptx,.pptm,.ppsx,.ppsm,.potx,.potm" aria-label="Choose a file to see the right tools" hidden>';
    field.appendChild(pick);
    const fi = pick.querySelector('input');
    fi.addEventListener('change', () => { files = [...fi.files]; fi.value = ''; if (files.length) openPanel(); });
  }
  panel.addEventListener('click', async (e) => {
    if (e.target === panel || e.target.closest('.dz-x')) return closePanel();
    if (e.target.closest('.dz-again')) { closePanel(); document.querySelector('.ft-file input')?.click(); return; }
    if (e.target.closest('.dz-all')) { hold(files, lead()); panel.hidden = true; return; }
    const t = e.target.closest('.dz-tool'); if (!t) return;
    handoff(t.dataset.href, filesFor(t.dataset.href, files));
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !panel.hidden) closePanel(); });
})();
