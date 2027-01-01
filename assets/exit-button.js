/* Exit button, the same on every tool: it closes the file and opens the All tools list.
   Edit, Sign, Fill, Flatten and Create PDF have their own Exit button and are left alone.
   It stands last in the row with Reset and Start Over. Compare and Text to PDF have no such row,
   so there it stands in the title line.
   Stage 1.53: the same row also gets our file icon, and the small buttons of Edit PDF (.tb-bar in button-icons.css). */
(() => {
  const TO = '/#tools';
  const ICON = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 4H5v16h5"/><path d="M9 12h11M16.5 8.5L20 12l-3.5 3.5"/></svg>';

  // A link click, so that the page tools (Merge, Organize...) can offer to save unsaved work first.
  function leave() {
    const link = document.createElement('a');
    link.className = 'edit-exit'; link.href = TO; link.hidden = true;
    document.body.append(link); link.click(); link.remove();
  }

  let box;
  function ask() {
    if (!box) {
      box = document.createElement('dialog');
      box.className = 'tool-exit-box';
      box.setAttribute('aria-label', 'Leave this tool?');
      box.innerHTML = '<h2>Leave this tool?</h2><p>Your work here is not saved yet and will be lost. Your original file stays as it is.</p><div><button type="button" class="btn btn-secondary">Stay</button><button type="button" class="btn btn-primary">Exit</button></div>';
      const [stay, go] = box.querySelectorAll('button');
      stay.onclick = () => box.close();
      go.onclick = () => { box.close(); leave(); };
      document.body.append(box);
    }
    box.showModal();
  }
  // A tool with work to lose cancels this event.
  const nothingToLose = () => dispatchEvent(new CustomEvent('qdot-exit', { cancelable: true }));
  function exit() { if (nothingToLose()) leave(); else ask(); }

  // Stage 1.55: "Change file" on every tool asks first when there is work to lose. pick() opens the file window;
  // it runs inside the click, because browsers open that window only right after a click.
  let changeBox;
  window.qdotChangeFile = (pick, what = 'file') => {
    if (nothingToLose()) { pick(); return; }
    if (!changeBox) {
      changeBox = document.createElement('dialog');
      changeBox.className = 'tool-exit-box';
      changeBox.innerHTML = '<h2></h2><p>Your work here is not saved yet and will be lost. Your original file stays as it is.</p><div><button type="button" class="btn btn-secondary">Cancel</button><button type="button" class="btn btn-primary"></button></div>';
      document.body.append(changeBox);
    }
    const title = 'Change the ' + what + '?';
    changeBox.setAttribute('aria-label', title);
    changeBox.querySelector('h2').textContent = title;
    const [stay, go] = changeBox.querySelectorAll('button');
    go.textContent = 'Change ' + what;
    stay.onclick = () => changeBox.close();
    go.onclick = () => { changeBox.close(); pick(); };
    changeBox.showModal();
  };

  function make(extra) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn btn-secondary tool-exit' + (extra || '');
    b.title = 'Close this tool and go to All tools';
    b.setAttribute('aria-label', 'Exit to All tools');
    b.innerHTML = ICON + '<span>Exit</span>';
    b.addEventListener('click', exit);
    return b;
  }

  function place() {
    if (document.querySelector('a.edit-exit:not([hidden]), .cp-exit')) return;
    for (const row of document.querySelectorAll('main .job-reset-group')) {
      if (row.matches('.edit-shell .job-reset-group') || row.querySelector('.tool-exit')) continue;
      row.append(make());
    }
    if (/\/(compare-pdf|text-to-pdf)(\.html)?$/.test(location.pathname)) {
      const line = document.querySelector('.qdot-tool-heading');
      if (line && !line.querySelector('.tool-exit')) {
        // Start Over shows once there is something to clear (the tool sets data-job on the page).
        const again = document.createElement('button');
        again.type = 'button';
        again.className = 'btn btn-secondary tool-start-over-title';
        again.setAttribute('data-job-start-over', '');
        again.textContent = 'Start Over';
        again.addEventListener('click', () => dispatchEvent(new Event('qdot-start-over')));
        line.append(again, make(' tool-exit-title'));
      }
    }
  }

  // The file line of the tools that work on one file: our file icon, then the name, then the buttons.
  // PDF to Word, Excel and PowerPoint make their own (option-cards.js).
  const IMAGES = { 'jpg-to-pdf': 'JPG', 'png-to-pdf': 'PNG', 'webp-to-pdf': 'WEBP', 'images-to-pdf': 'IMG' };
  const page = location.pathname.split('/').pop().replace('.html', '');
  function fileLine() {
    if (/^(word|excel|powerpoint)$/.test(document.body.dataset.finish)) return;
    for (const bar of document.querySelectorAll('main :is(.conversion-toolbar, .pdf-print-filebar, .pages-per-sheet-toolbar, .ocr-files, .redact-toolbar, .finish-job-toolbar, .metadata-toolbar, .sp-job-top)')) {
      // Here the name had a row of its own above the buttons: bring it into the same row.
      const name = bar.matches('.finish-job-toolbar, .metadata-toolbar') && bar.previousElementSibling;
      if (name && name.matches('.finish-file')) bar.prepend(name);
      if (bar.querySelector('.tb-tile')) continue;
      bar.classList.add('tb-bar');
      const tile = document.createElement('div');
      tile.className = 'tb-tile';
      tile.setAttribute('aria-hidden', 'true');
      tile.innerHTML = IMAGES[page] ? '<img src="assets/brand/qdotpdf-file-blank.png" alt="" width="39" height="46"><b>' + IMAGES[page] + '</b>'
        : '<img src="assets/brand/qdotpdf-file-' + (page === 'excel-to-pdf' ? 'xlsx' : page === 'word-to-pdf' ? 'docx' : page === 'powerpoint-to-pdf' ? 'pptx' : 'pdf') + '.png" alt="" width="39" height="46">';
      bar.prepend(tile);
    }
  }
  let queued = false;
  new MutationObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; place(); fileLine(); });
  }).observe(document.querySelector('main') || document.body, { childList: true, subtree: true });
  place();
  fileLine();
})();
