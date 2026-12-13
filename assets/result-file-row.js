// Option A result card: wraps each finished PDF download in a file row with the
// QdotPDF file icon, the file name and its size. Non-PDF downloads (ZIP, images, text) are left as they are.
(() => {
  const css = document.createElement('link');
  css.rel = 'stylesheet'; css.href = 'assets/result-file-row.css?v=2';
  document.head.append(css);
  const sizeText = n => n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
  const plainSize = /^\s*\d+(\.\d+)?\s*(KB|MB)\s*$/i;
  const boxOf = el => el.closest('#done, #finish-done, #sp-done, .qd-fin');
  const build = (a, holder) => {
    const name = a.getAttribute('download') || 'document.pdf';
    const icon = document.createElement('img');
    icon.className = 'qd-file-icon'; icon.src = 'assets/pdf-file-icon.png?v=1';
    icon.alt = ''; icon.width = 48; icon.height = 48; icon.setAttribute('aria-hidden', 'true');
    const title = document.createElement('strong');
    title.className = 'qd-file-name'; title.textContent = name; title.title = name;
    const meta = document.createElement('span');
    meta.className = 'qd-file-meta';
    const text = document.createElement('div');
    text.className = 'qd-file-text'; text.append(title, meta);
    const row = document.createElement('div');
    row.className = 'qd-file-row';
    a.before(row); row.append(icon, text, a);
    // Size moves from the button label into the row; the button keeps its own words.
    const parts = a.textContent.split(' · ');
    let label = parts[0].trim();
    if (label === 'Download ' + name) label = 'Download PDF';
    if (label !== a.textContent.trim()) a.textContent = label;
    if (parts[1]) meta.textContent = parts[1].trim();
    else {
      const href = a.getAttribute('href') || '';
      if (href.startsWith('blob:')) fetch(href).then(r => r.blob()).then(b => {
        if (a.getAttribute('href') === href) meta.textContent = sizeText(b.size);
      }).catch(() => {});
    }
    holder.classList.add('qd-file-rows');
    const size = boxOf(holder)?.querySelector('.finish-size');
    if (size && plainSize.test(size.textContent)) size.hidden = true;
  };
  const scan = () => {
    for (const holder of document.querySelectorAll('.finish-downloads, #downloads')) {
      if (!boxOf(holder)) continue;
      for (const a of holder.querySelectorAll(':scope > a.download[download]')) {
        if (/\.pdf$/i.test(a.getAttribute('download'))) build(a, holder);
      }
    }
  };
  let queued = false;
  const later = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; scan(); }); } };
  new MutationObserver(later).observe(document.body, { subtree: true, childList: true });
  scan();
})();
