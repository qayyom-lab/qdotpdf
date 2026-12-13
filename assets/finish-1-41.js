/* Stage 1.41 trial: two-panel finish page, for Merge PDF and Edit PDF only.
   It rearranges the existing finish screen (#done) without changing how the tool works:
   the same Download link, Continue button, Start Over, Back and share card are moved, not replaced.
   - Left card: YOUR FILE, the QdotPDF file icon (orange ring fills, then the icon), name, facts, Download.
   - Right card: heading, Continue menu (same tools list as before, one button), every page 5 per row.
   - Long jobs: the same layout shows the orange ring with the real page count ("Page 45 of 120").
   No fake delay: quick jobs go straight to the finish page and Download works at once. */
(() => {
  'use strict';
  const done = document.getElementById('done');
  if (!done) return;
  const $ = (id) => document.getElementById(id);
  const merge = document.body.classList.contains('merge-pilot');
  const ICON = 'assets/brand/qdotpdf-file-pdf.png';
  const C = 2 * Math.PI * 62;
  const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const make = (tag, cls, html) => { const n = document.createElement(tag); if (cls) n.className = cls; if (html != null) n.innerHTML = html; return n; };
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const sizeText = (n) => n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
  const ring = (fraction, big, small) => '<svg class="f141-ring" viewBox="0 0 150 150" aria-hidden="true" focusable="false">'
    + '<circle class="trk" cx="75" cy="75" r="62" fill="none" stroke-width="16"/>'
    + '<circle class="arc" cx="75" cy="75" r="62" fill="none" stroke-width="16" stroke-linecap="round" transform="rotate(-90 75 75)" style="--c:' + C
    + ';stroke-dasharray:' + C + ';stroke-dashoffset:' + (C * (1 - fraction)) + '"/>'
    + (big != null ? '<text x="75" y="80">' + esc(big) + '</text><text class="s" x="75" y="101">' + esc(small || '') + '</text>' : '')
    + '</svg>';

  /* ---------- finished screen ---------- */
  let gridText, left, right, icon, nameEl, subEl, facts, gridHead, cont, menu, cbtn, phoneHead, lastHref = '';
  const build = () => {
    if (done.classList.contains('f141')) return;
    done.classList.add('f141');
    done.querySelector('.qd-ring')?.remove();
    const tick = done.querySelector('.tick');
    if (tick) tick.hidden = true;
    const h2 = done.querySelector('h2');
    const preview = $('result-preview');
    const downloads = $('downloads');
    const next = done.querySelector('.next-tools');
    const note = done.querySelector('.done-note');
    const back = $('back');
    const startOver = $('merge-start-over-result');
    const allTools = done.querySelector('a.btn-primary, a[href="/"]');

    left = make('div', 'f141-card f141-left');
    phoneHead = make('div', 'f141-phead');
    icon = make('div', 'f141-icon');
    nameEl = make('p', 'f141-name');
    subEl = make('p', 'f141-sub');
    facts = make('div', 'f141-facts');
    const row = make('div', 'f141-row');
    if (allTools) { allTools.textContent = 'All tools'; allTools.className = ''; row.append(allTools); }
    if (startOver) { startOver.textContent = 'Start over'; row.append(startOver); }
    left.append(phoneHead, make('span', 'f141-tag', 'YOUR FILE'), icon, nameEl, subEl, facts);
    if (downloads) left.append(downloads);
    if (note) { note.textContent = 'Your original file was not changed. Everything happened on your device; nothing was uploaded.'; left.append(note); }
    left.append(row);

    right = make('div', 'f141-card f141-right');
    if (back) { back.className = 'f141-back'; back.textContent = merge ? '← Back to Merge PDF' : '← Back to editing'; right.append(back); }
    const top = make('div', 'f141-top');
    const titleBox = make('div');
    if (h2) titleBox.append(h2);
    titleBox.append(make('p', 'f141-lead', (merge ? 'Merged' : 'Saved') + ' on your device. Check the result before you download.'));
    cont = make('div', 'f141-cont');
    cbtn = make('button', 'f141-cbtn', 'Continue with this PDF <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>');
    cbtn.type = 'button';
    cbtn.setAttribute('aria-haspopup', 'true');
    cbtn.setAttribute('aria-expanded', 'false');
    menu = make('div', 'f141-menu');
    menu.hidden = true;
    menu.setAttribute('role', 'menu');
    cont.append(cbtn, menu);
    top.append(titleBox, cont);
    gridHead = make('div', 'f141-gridhead');
    gridText = make('span');
    const zoom = make('label', 'f141-zoom', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4M8 11h6"/></svg>'
      + '<input type="range" min="3" max="10" step="1" aria-label="Page preview size">'
      + '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4M8 11h6M11 8v6"/></svg>');
    const range = zoom.querySelector('input');
    let cols = 7;
    try { cols = Number(localStorage.getItem('qdotpdf-finish-cols')) || 7; } catch {}
    cols = Math.min(10, Math.max(3, cols));
    range.value = String(13 - cols); // right = bigger pages = fewer per row
    done.style.setProperty('--f141-cols', String(cols));
    range.addEventListener('input', () => {
      const n = 13 - Number(range.value);
      done.style.setProperty('--f141-cols', String(n));
      try { localStorage.setItem('qdotpdf-finish-cols', String(n)); } catch {}
    });
    gridHead.append(gridText, zoom);
    right.append(top, gridHead);
    if (preview) right.append(preview);
    if (next) right.append(next);

    done.prepend(left, right);
    cbtn.addEventListener('click', () => toggleMenu(menu.hidden));
    document.addEventListener('click', (e) => { if (!menu.hidden && !cont.contains(e.target)) toggleMenu(false); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !menu.hidden) { toggleMenu(false); cbtn.focus(); } });
  };
  const toggleMenu = (open) => {
    menu.hidden = !open;
    cbtn.setAttribute('aria-expanded', String(open));
    if (open) menu.querySelector('button')?.focus();
  };

  // The tools list is the same one the old dropdown had; picking one presses the old Continue button.
  const fillMenu = () => {
    const next = done.querySelector('.next-tools');
    const selects = next ? next.querySelectorAll('select') : [];
    const toolChoice = selects[selects.length - 1];
    const go = next?.querySelector('button');
    if (!toolChoice || !go) { cont.hidden = true; return; }
    cont.hidden = false;
    const key = [...toolChoice.options].map((o) => o.value).join('|');
    if (menu.dataset.key === key) return;
    menu.dataset.key = key;
    menu.replaceChildren();
    const groups = toolChoice.querySelectorAll('optgroup');
    const add = (opts, label) => {
      if (label) menu.append(make('h4', '', esc(label)));
      for (const o of opts) {
        const b = make('button');
        b.type = 'button';
        b.setAttribute('role', 'menuitem');
        b.textContent = o.textContent;
        b.addEventListener('click', () => {
          const target = PAGES[o.value];
          if (target && target !== here) { toggleMenu(false); handoff(target).catch(() => { toolChoice.value = o.value; go.click(); }); return; }
          toolChoice.value = o.value;
          toolChoice.dispatchEvent(new Event('change', { bubbles: true }));
          toggleMenu(false);
          go.click();
        });
        menu.append(b);
      }
    };
    if (groups.length) groups.forEach((g) => add(g.querySelectorAll('option'), g.label));
    else add(toolChoice.options, '');
    menu.append(make('p', '', 'Your PDF opens in the tool you pick. No new upload.'));
  };

  // Page tools open their own (current) page, the same way the other tools do, with the PDF handed over.
  const PAGES = { merge: 'merge-pdf.html', workspace: 'edit-pdf.html', organize: 'organize-pdf.html', rotate: 'rotate-pdf.html',
    delete: 'delete-pdf-pages.html', extract: 'extract-pdf-pages.html', blank: 'add-blank-page-to-pdf.html' };
  const here = location.pathname.split('/').pop() || '';
  const handoff = async (page) => {
    const next = done.querySelector('.next-tools');
    const pickSel = next?.querySelectorAll('select')[0];
    const all = [...done.querySelectorAll('#downloads a[download]')];
    const a = all[Number(pickSel?.value || 0)] || all[0];
    const blob = await (await fetch(a.href)).blob();
    const file = new File([blob], a.getAttribute('download') || 'document.pdf', { type: 'application/pdf' });
    await new Promise((resolve, reject) => {
      const open = indexedDB.open('qdotpdf-home-handoff', 1);
      open.onupgradeneeded = () => open.result.createObjectStore('handoff');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        const tx = db.transaction('handoff', 'readwrite');
        tx.objectStore('handoff').put([file], 'files');
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => { db.close(); reject(tx.error); };
      };
    });
    location.assign(page + '?from=home');
  };

  /* Edit PDF has no header Share pill (the editor needs the room); show one on its finish page. */
  let shareWrap = null;
  const headerShare = () => {
    if (document.querySelector('.qs-pill-wrap')) return; // the page already has one
    const header = document.querySelector('body > header');
    const row = done.querySelector('.qs-card:not(.f141-hold) .qs-row');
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
        if (n.tagName === 'A') { const c = n.cloneNode(true); c.removeAttribute('class'); box.append(c); }
        else {
          const c = make('button', '', n.innerHTML);
          c.type = 'button';
          c.addEventListener('click', () => { navigator.clipboard?.writeText('https://qdotpdf.com/').then(() => { const l = c.querySelector('.qs-label'); if (l) { l.textContent = 'Copied'; setTimeout(() => { l.textContent = 'Copy link'; }, 2000); } }).catch(() => {}); });
          box.append(c);
        }
      }
      pill.addEventListener('click', () => { box.hidden = !box.hidden; pill.setAttribute('aria-expanded', String(!box.hidden)); });
      document.addEventListener('click', (e) => { if (!box.hidden && !shareWrap.contains(e.target)) { box.hidden = true; pill.setAttribute('aria-expanded', 'false'); } });
      shareWrap.append(pill, box);
      const sw = header.querySelector('.theme-switch');
      if (sw) sw.after(shareWrap); else header.append(shareWrap);
    }
    shareWrap.hidden = false;
  };

  const fact = (label, value, cls) => '<div class="f141-fact ' + (cls || '') + '"><small>' + label + '</small><b>' + esc(value) + '</b></div>';
  const playIcon = () => {
    icon.classList.remove('f141-play');
    if (reduce()) { icon.innerHTML = '<img src="' + ICON + '" alt="PDF file">'; return; }
    icon.innerHTML = ring(0);
    void icon.offsetWidth;
    icon.classList.add('f141-play');
    setTimeout(() => {
      if (!done.hidden) icon.innerHTML = '<img src="' + ICON + '" alt="PDF file">';
    }, 620);
  };

  let sized = '';
  const refresh = () => {
    if (done.hidden) { if (shareWrap) shareWrap.hidden = true; return; }
    build();
    const links = [...done.querySelectorAll('#downloads a[download]')];
    const link = links[0];
    const h2 = done.querySelector('.f141-top h2');
    if (h2 && !h2.dataset.f141) {
      h2.dataset.f141 = '1';
      h2.innerHTML = '<span class="d">Done.</span> ' + (links.length > 1 ? 'Your files are ready' : 'Your PDF is ready');
      phoneHead.innerHTML = '<p class="f141-ph">' + h2.innerHTML + '</p><p class="f141-sub">Check the result before you download.</p>';
    }
    for (const a of links) {
      const want = links.length > 1 ? 'Download ' + a.getAttribute('download') : 'Download PDF';
      if (a.textContent !== want) a.textContent = want;
    }
    if (!link) return;
    const href = link.getAttribute('href') || '';
    if (href !== lastHref) {
      lastHref = href;
      const h = done.querySelector('.f141-top h2');
      if (h) delete h.dataset.f141;
      nameEl.textContent = link.getAttribute('download') || 'Your PDF';
      const m = document.body.dataset.mode || '';
      const joined = m === 'merge';
      subEl.textContent = joined ? 'Your PDFs, joined into one file' : m === 'workspace' ? 'Your edited copy' : 'Your new copy';
      const back = $('back');
      if (back) back.textContent = joined ? '← Back to Merge PDF' : m === 'workspace' ? '← Back to editing' : '← Back to the job';
      const lead = done.querySelector('.f141-lead');
      if (lead) lead.textContent = (joined ? 'Merged' : 'Made') + ' on your device. Check the result before you download.';
      menu.dataset.key = '';
      playIcon();
      refresh();
      return;
    }
    const info = done.querySelector('.preview-info')?.textContent || '';
    const pages = (info.match(/(\d+)\s+pages?/) || [])[1];
    const files = document.body.dataset.mode === 'merge' ? ((($('document-count')?.textContent || '').match(/(\d+)\s+files?/) || [])[1]) : null;
    const size = sized.startsWith(href + '#') ? sized.slice(href.length + 1) : '…';
    const html = fact('Pages', pages || '…') + fact('Format', 'PDF')
      + fact('Size', size, 'size')
      + (document.body.dataset.mode === 'merge' ? fact('Files joined', files || '…', 'extra') : fact('Uploaded', 'Nothing', 'extra'));
    if (facts.dataset.v !== html) { facts.dataset.v = html; facts.innerHTML = html; }
    const gh = pages ? '<b>All ' + pages + ' page' + (pages === '1' ? '' : 's') + '</b> · scroll to check every page' : '<b>Your pages</b>';
    if (gridText.dataset.v !== gh) { gridText.dataset.v = gh; gridText.innerHTML = gh; }
    const strip = done.querySelector('.merge-result-strip');
    if (strip && pages) strip.setAttribute('aria-label', 'All ' + pages + ' pages of the result. Scroll to check every page.');
    if (!sized.startsWith(href + '#') && href.startsWith('blob:')) {
      sized = href + '#…';
      fetch(href).then((r) => r.blob()).then((b) => { if (lastHref === href) { sized = href + '#' + sizeText(b.size); later(); } }).catch(() => {});
    }
    fillMenu();
    // share card: keep a hidden placeholder where share.js looks, show the real one in the left card.
    const card = done.querySelector(':scope > .qs-card:not(.f141-hold)');
    if (card) {
      const hold = make('div', 'qs-card f141-hold');
      hold.hidden = true;
      card.before(hold);
      const h3 = card.querySelector('h3');
      if (h3) h3.textContent = 'Saved you time? Share QdotPDF with a friend';
      left.append(card);
    }
    headerShare();
  };

  /* ---------- long jobs: the ring shows real progress in the same place ---------- */
  let busy = null;
  const busyView = () => {
    if (busy) return busy;
    busy = make('section');
    busy.id = 'f141-busy';
    busy.hidden = true;
    busy.setAttribute('aria-hidden', 'true'); // the progress panel keeps speaking to screen readers
    busy.innerHTML = '<div class="f141-card f141-left"><span class="f141-tag">YOUR FILE</span><div class="f141-icon"></div>'
      + '<p class="f141-prog"></p><p class="f141-sub">On your device · nothing is uploaded</p>'
      + '<span class="f141-wait">Your download will be ready here</span><button type="button" class="f141-cancel" hidden>Cancel</button></div>'
      + '<div class="f141-card f141-right"><div class="f141-top"><div><h2></h2><p class="f141-lead">Keep this tab open. Your pages will show here when it is done.</p></div></div>'
      + '<div class="f141-skel">' + '<i></i>'.repeat(14) + '</div></div>';
    busy.querySelector('.f141-cancel').addEventListener('click', () => document.querySelector('.stage-progress .stage-progress-cancel')?.click());
    done.before(busy);
    return busy;
  };
  const watchBusy = () => {
    const panel = document.querySelector('.stage-progress');
    const title = panel?.querySelector('.stage-progress-head strong')?.textContent || '';
    const on = !!panel && !panel.hidden && done.hidden && /processing/i.test(title);
    if (!on) {
      if (busy && !busy.hidden) { busy.hidden = true; document.body.classList.remove('f141-busy'); }
      return;
    }
    const view = busyView();
    const bar = panel.querySelector('progress');
    const max = bar && bar.hasAttribute('value') ? Number(bar.max) : 0;
    const val = max ? Number(bar.value) : 0;
    const frac = max ? Math.min(1, val / max) : 0;
    const pct = max ? Math.round(frac * 100) + '%' : '…';
    const prog = !max ? (panel.querySelector('[role=status]')?.textContent || 'Working…')
      : val >= max ? 'Saving…' : 'Page ' + Math.max(1, val) + ' of ' + max;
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
    const head = merge ? 'Merging your PDFs…' : 'Saving your PDF…';
    if (h.textContent !== head) h.textContent = head;
    view.querySelector('.f141-cancel').hidden = !!panel.querySelector('.stage-progress-cancel')?.hidden;
    if (view.hidden) { view.hidden = false; document.body.classList.add('f141-busy'); window.scrollTo({ top: 0, behavior: 'instant' }); }
  };

  let queued = false;
  const later = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; watchBusy(); refresh(); });
  };
  new MutationObserver(later).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['hidden', 'value', 'max', 'href', 'class'] });
  later();
})();
