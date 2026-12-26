/* Exit button, the same on every tool: it closes the file and opens the All tools list.
   Edit, Sign, Fill, Flatten and Create PDF have their own Exit button and are left alone.
   It stands last in the row with Reset and Start Over. Compare and Text to PDF have no such row,
   so there it stands in the title line. */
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
  function exit() {
    // A tool with work to lose cancels this event.
    if (dispatchEvent(new CustomEvent('qdot-exit', { cancelable: true }))) leave(); else ask();
  }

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
    for (const row of document.querySelectorAll('main .job-reset-group, main .ocr-files')) {
      if (row.matches('.edit-history .job-reset-group') || row.querySelector('.tool-exit')) continue;
      const views = document.querySelector('body[data-mode="merge"] #merge-views'); // Merge: last, after Files view / Pages view
      if (!views) row.append(make());
      else if (!views.nextElementSibling?.matches('.tool-exit')) views.after(make());
    }
    if (/\/(compare-pdf|text-to-pdf)(\.html)?$/.test(location.pathname)) {
      const line = document.querySelector('.qdot-tool-heading');
      if (line && !line.querySelector('.tool-exit')) line.append(make(' tool-exit-title'));
    }
  }
  let queued = false;
  new MutationObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; place(); });
  }).observe(document.querySelector('main') || document.body, { childList: true, subtree: true });
  place();
})();
