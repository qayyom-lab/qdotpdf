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
    webp: 'pdfToWebp',
    numbers: 'pageNumbers',
    watermark: 'watermark',
    protect: 'protect',
    unlock: 'unlock',
    resize: 'resize',
    textpdf: 'textToPdf'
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
    mark.src = 'assets/brand/qdotpdf-mark.svg';
    mark.alt = '';
    mark.setAttribute('aria-hidden', 'true');
    drop.prepend(mark);
  };

  addDropMark();
  new MutationObserver(addDropMark).observe(document.body, { childList: true, subtree: true });
})();
