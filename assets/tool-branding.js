(() => {
  const body = document.body;
  const mode = body.dataset.mode || '';
  const finish = body.dataset.finish || '';
  const modeIcons = {
    merge: 'merge',
    split: 'split',
    workspace: 'edit',
    rotate: 'rotate',
    extract: 'extract',
    organize: 'organize',
    delete: 'delete',
    blank: 'blank'
  };
  const finishIcons = {
    compress: 'compress',
    crop: 'crop',
    images: 'imagesToPdf',
    jpg: 'pdfToImages',
    png: 'pdfToPng',
    text: 'pdfToText',
    word: 'pdfToWord',
    excel: 'pdfToExcel',
    powerpoint: 'pdfToPowerPoint',
    webp: 'pdfToWebp',
    numbers: 'pageNumbers',
    watermark: 'watermark',
    protect: 'protect',
    unlock: 'unlock',
    resize: 'resize',
    textpdf: 'textToPdf',
    createpdf: 'createPdf'
  };
  const iconKey = mode === 'finish' ? finishIcons[finish] : modeIcons[mode];
  const heading = document.querySelector('main > h1');

  if (heading && iconKey && window.qdotHomeIcon) {
    let iconHost = heading.querySelector('[data-home-icon]');
    if (!iconHost && !heading.querySelector('.tool-page-icon')) {
      const tile = document.createElement('span');
      tile.className = 'tool-page-icon';
      iconHost = document.createElement('span');
      iconHost.dataset.homeIcon = iconKey;
      tile.append(iconHost);
      heading.prepend(tile);
    }
    if (iconHost) iconHost.innerHTML = window.qdotHomeIcon(iconKey);
    heading.classList.add('tool-page-heading');
  }

  const addDropMark = () => {
    const drop = document.getElementById('drop');
    if (!drop || drop.querySelector('.tool-drop-mark, .merge-drop-mark')) return;
    const mark = document.createElement('img');
    mark.className = 'tool-drop-mark';
    mark.src = 'assets/brand/qdotpdf-mark.svg?v=3';
    mark.alt = '';
    mark.setAttribute('aria-hidden', 'true');
    drop.prepend(mark);
  };

  // Add the approved opening copy without replacing the picker or its accepted file types.
  const addDropCopy = () => {
    const drop = document.querySelector(':is(.tool-start-screen, #finish) > #drop');
    const picker = drop?.querySelector(':scope > .pick');
    const hint = drop?.querySelector(':scope > p');
    // Stage 1.44: Merge has its own title and subtitle; adding the general copy there showed the subtitle twice.
    if (!picker || !hint || drop.querySelector('.qdot-drop-title, .merge-drop-title')) return;
    const input = picker.querySelector('input[type="file"]');
    if (!input) return;
    // Stage 1.48: page tools work on one PDF (extra files only add pages), so they say "PDF", not "PDFs".
    const many = input.multiple && !['workspace', 'rotate', 'extract', 'organize', 'delete', 'blank'].includes(body.dataset.mode);
    const title = document.createElement('h2');
    title.className = 'qdot-drop-title';
    title.textContent = finish === 'images' ? 'Drop your images here'
      : finish === 'textpdf' ? 'Drop your text file here'
      : many ? 'Drop your PDFs here' : 'Drop your PDF here';
    hint.textContent = many
      ? 'or click below to select files from your device'
      : 'or click below to select a file from your device';
    drop.insertBefore(title, picker);
    drop.insertBefore(hint, picker);
  };

  const jobNames = {
    merge: 'Merge PDF', split: 'Split PDF', workspace: 'Edit PDF',
    rotate: 'Rotate PDF Pages', extract: 'Extract PDF Pages', organize: 'Organize PDF',
    delete: 'Delete PDF Pages', blank: 'Add Blank Pages to PDF'
  };
  const finishNames = {
    crop: 'Crop PDF', resize: 'Resize PDF', compress: 'Compress PDF',
    numbers: 'Add Page Numbers to PDF', watermark: 'Watermark PDF',
    protect: 'Protect PDF', unlock: 'Unlock PDF',
    images: 'Conversion', jpg: 'Conversion', png: 'Conversion',
    text: 'Conversion', webp: 'Conversion', textpdf: 'Text to PDF', createpdf: 'Create PDF'
  };
  const setLabel = (node, label) => {
    if (node && node.textContent.trim() !== label) node.textContent = label;
  };
  const labelResultNavigation = () => {
    const result = document.querySelector('#done, #finish-done, #sp-done');
    if (!result) return;
    const name = body.dataset.mode === 'finish' ? finishNames[finish] : jobNames[body.dataset.mode];
    if (name) setLabel(result.querySelector(':scope > #back, :scope > button.btn-secondary'), '← Back to ' + name);
    setLabel(result.querySelector(':scope > a[href="/"]'), 'Back to All Tools');
  };
  const refresh = () => {
    addDropMark();
    addDropCopy();
    labelResultNavigation();
  };

  refresh();
  const observer = new MutationObserver(refresh);
  observer.observe(body, { childList: true, subtree: true });
  new MutationObserver(labelResultNavigation).observe(body, { attributes: true, attributeFilter: ['data-mode'] });
})();
