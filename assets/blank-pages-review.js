// Blank detection is deliberately conservative. A white-looking thumbnail is not enough.
const stateOnlyNames = [
  'save', 'restore', 'transform', 'dependency', 'setLineWidth', 'setLineCap', 'setLineJoin',
  'setMiterLimit', 'setDash', 'setRenderingIntent', 'setFlatness',
  'setStrokeColorSpace', 'setFillColorSpace', 'setStrokeColor', 'setFillColor',
  'setStrokeRGBColor', 'setFillRGBColor', 'setStrokeGray', 'setFillGray',
  'setStrokeCMYKColor', 'setFillCMYKColor', 'beginText', 'endText',
  'setCharSpacing', 'setWordSpacing', 'setHScale', 'setLeading',
  'setFont', 'setTextRenderingMode', 'setTextRise', 'moveText',
  'setLeadingMoveText', 'setTextMatrix', 'nextLine', 'endPath'
];

function node(tag, text, attrs = {}) {
  const item = document.createElement(tag);
  if (text) item.textContent = text;
  for (const [k, v] of Object.entries(attrs)) item.setAttribute(k, v);
  return item;
}
function control(text, onClick) {
  const item = node('button', text, { type: 'button', class: 'btn btn-secondary' });
  item.onclick = onClick;
  return item;
}

async function isBlank(page, paint, benignOps, signal) {
  if (page.marks.length) return false;
  if (page.source) {
    const original = page.source.doc.getPage(page.index);
    // Even a hidden or unsupported annotation may contain content worth preserving.
    const annotations = original.node.Annots();
    if (annotations && annotations.size() > 0) return false;
    const renderedPage = await page.source.pdf.getPage(page.index + 1);
    if (signal.aborted) return false;
    if ((await renderedPage.getAnnotations({ intent: 'any' })).length) return false;
    if (signal.aborted) return false;
    if ((await renderedPage.getTextContent()).items.some(item => typeof item.str === 'string' && item.str.length)) return false;
    if (signal.aborted) return false;
    const { fnArray } = await renderedPage.getOperatorList();
    if (signal.aborted) return false;
    // Images, paths, shadings, form objects, text drawing, and unknown operations are not safe to remove.
    if (fnArray.some(op => !benignOps.has(op))) return false;
  }
  const canvas = document.createElement('canvas');
  try {
    await paint(page, canvas, 560);
    if (signal.aborted || !canvas.width || !canvas.height) return false;
    const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
    // Treat anything other than completely opaque white as uncertain, never as blank.
    for (let i = 0; i < data.length; i++) if (data[i] !== 255) return false;
    return true;
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

export function reviewBlankPages({ pages, paint, ops }) {
  const abort = new AbortController();
  const title = node('h2', 'Review Blank Pages', { id: 'blank-review-title', tabindex: '-1' });
  const dialog = node('dialog', null, { class: 'blank-review', 'aria-labelledby': title.id, 'aria-describedby': 'blank-review-help' });
  const desc = node('p', 'Looking for completely blank pages. Pages with content or uncertain results will stay in the PDF.', { id: 'blank-review-help' });
  const progress = node('p', '', { class: 'blank-review-progress', role: 'status' });
  const list = node('ul', null, { class: 'blank-review-list', 'aria-label': 'Blank page candidates' });
  const preview = node('section', null, { class: 'blank-review-preview', 'aria-label': 'Blank page preview' });
  const review = node('div', null, { class: 'blank-review-body' });
  const formActions = node('div', null, { class: 'blank-review-actions' });
  let choices = [];
  let result = null;
  let previewVersion = 0;
  const cancel = control('Cancel', () => dialog.close());
  const confirm = control('Remove Selected Pages', () => {
    const ids = choices.filter(item => item.check.checked).map(item => item.id);
    if (!ids.length || ids.length >= pages.length) return;
    result = new Set(ids);
    dialog.close();
  });
  confirm.className = 'btn btn-primary';
  confirm.disabled = true;
  confirm.hidden = true;
  formActions.append(cancel, confirm);
  review.append(list, preview);
  dialog.append(title, desc, progress, review, formActions);
  document.body.append(dialog);

  function update() {
    const checked = choices.filter(item => item.check.checked).length;
    progress.textContent = checked === 0 ? 'Select a page to remove.'
      : checked >= pages.length ? 'At least one page must remain. Uncheck a page to keep it.'
      : checked + ' ' + (checked === 1 ? 'page selected for removal.' : 'pages selected for removal.');
    confirm.disabled = !checked || checked >= pages.length;
  }

  async function inspect(page, position) {
    const version = ++previewVersion;
    const label = node('h3', 'Page ' + position + ' preview');
    const canvas = node('canvas', null, { 'aria-label': 'Rendered page ' + position });
    const wait = node('p', 'Rendering preview…');
    preview.replaceChildren(label, wait);
    preview.hidden = false;
    try {
      await paint(page, canvas, 750);
      if (!abort.signal.aborted && version === previewVersion) wait.replaceWith(canvas);
    } catch {
      if (!abort.signal.aborted && version === previewVersion) wait.textContent = 'This preview could not be rendered. Uncheck the page to keep it.';
    }
  }

  return new Promise(resolve => {
    dialog.addEventListener('close', () => {
      abort.abort();
      dialog.remove();
      resolve(result);
    }, { once: true });
    try {
      dialog.showModal();
      title.focus();
    } catch {
      dialog.remove();
      resolve(null);
      return;
    }
    preview.hidden = true;
    (async () => {
      const candidates = [];
      let unavailable = 0;
      const benignOps = new Set(stateOnlyNames.map(name => ops?.[name]).filter(Number.isFinite));
      for (const [i, page] of pages.entries()) {
        if (abort.signal.aborted) return;
        progress.textContent = 'Checking page ' + (i + 1) + ' of ' + pages.length + '…';
        try {
          if (await isBlank(page, paint, benignOps, abort.signal)) candidates.push({ page, position: i + 1 });
        } catch { unavailable++; }
      }
      if (abort.signal.aborted) return;
      const failureNote = unavailable ? ' ' + unavailable + ' ' + (unavailable === 1 ? 'page could not be verified and was kept.' : 'pages could not be verified and were kept.') : '';
      if (!candidates.length) {
        desc.textContent = 'No confirmed blank pages were found.' + failureNote;
        progress.textContent = '';
        cancel.textContent = 'Close';
        return;
      }
      desc.textContent = candidates.length + ' ' + (candidates.length === 1 ? 'blank-page candidate found.' : 'blank-page candidates found.')
        + ' Preview any candidate and uncheck pages you want to keep.' + failureNote;
      choices = candidates.map(({ page, position }) => {
        const check = node('input', null, { type: 'checkbox' });
        check.checked = true;
        check.onchange = update;
        const label = node('label');
        label.append(check, ' Page ' + position);
        const previewButton = control('Preview', () => void inspect(page, position));
        previewButton.setAttribute('aria-label', 'Preview page ' + position);
        const row = node('li');
        row.append(label, previewButton);
        list.append(row);
        return { id: page.id, check };
      });
      confirm.hidden = false;
      update();
    })().catch(() => {
      if (!abort.signal.aborted) {
        desc.textContent = 'The blank-page review could not be completed. No pages were removed.';
        progress.textContent = '';
        cancel.textContent = 'Close';
        confirm.hidden = true;
      }
    });
  });
}
