import { beginStageProgress, stageYield } from './stage-progress.js?v=141';
export const isFileDrag = event => Array.from(event.dataTransfer?.types || []).includes('Files');

export function emphasizeDrop(zone, activeLabel) {
  const label = () => zone.querySelector('[data-conversion-drop-label], .qdot-drop-title') || zone.querySelector('p');
  let resting;
  const clear = () => {
    const target = label();
    if (zone.classList.contains('conversion-drop-active') && target && resting !== undefined) target.textContent = resting;
    zone.classList.remove('conversion-drop-active');
  };
  const highlight = event => {
    if (!isFileDrag(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    const target = label();
    if (!zone.classList.contains('conversion-drop-active')) resting = target?.textContent;
    zone.classList.add('conversion-drop-active');
    if (target) target.textContent = activeLabel;
  };
  zone.addEventListener('dragenter', highlight);
  zone.addEventListener('dragover', highlight);
  zone.addEventListener('dragleave', event => { if (!event.relatedTarget || !zone.contains(event.relatedTarget)) clear(); });
  zone.addEventListener('drop', clear);
}

export async function paintPdfPage(pdf, number, canvas, maxWidth, maxHeight) {
  const page = await pdf.getPage(number), base = page.getViewport({ scale: 1 });
  const view = page.getViewport({ scale: Math.min(maxWidth / base.width, maxHeight / base.height) });
  canvas.width = Math.ceil(view.width);
  canvas.height = Math.ceil(view.height);
  await page.render({ canvasContext: canvas.getContext('2d'), viewport: view, background: '#fff' }).promise;
}

export function lazyPaint(grid, pdf, entries, { edge = 170, visible = () => true } = {}) {
  const render = async ({ card, canvas, page }) => {
    try {
      if (visible()) await paintPdfPage(pdf, page, canvas, edge, edge * 1.5);
    } catch {
      if (visible()) card.dataset.previewFailed = 'true';
    }
  };
  let stopped = false, job, active = 0, finished = 0;
  const queue = [];
  const drain = () => {
    if (stopped) return;
    while (active < 3 && queue.length) {
      const entry = queue.shift();
      active++;
      stageYield().then(() => { if (!stopped) return render(entry); }).finally(() => {
        active--;
        finished++;
        drain();
      });
    }
    if (!active && !queue.length) { job?.end(); job = undefined; finished = 0; return; }
    if (!job?.active) job = beginStageProgress('Rendering page previews…', { background: true });
    job?.set('Rendering page previews…', finished, finished + active + queue.length);
  };
  const pending = new Map(entries.map(entry => [entry.card, entry]));
  const observer = 'IntersectionObserver' in window ? new IntersectionObserver(items => {
    for (const item of items) {
      if (!item.isIntersecting) continue;
      observer.unobserve(item.target);
      const entry = pending.get(item.target);
      pending.delete(item.target);
      if (entry) queue.push(entry);
    }
    drain();
  }, { root: grid.classList.contains('conversion-strip') ? grid : null, rootMargin: '260px 200px' }) : null;
  if (observer) for (const card of pending.keys()) observer.observe(card);
  else { queue.push(...entries); drain(); }
  return () => { stopped = true; observer?.disconnect(); pending.clear(); queue.length = 0; job?.end(); };
}

export function showConversionPreview(title, content, paint) {
  const dialog = document.createElement('dialog');
  dialog.className = 'conversion-preview-dialog';
  dialog.setAttribute('aria-label', title);
  const header = document.createElement('div');
  header.className = 'conversion-preview-header';
  const heading = document.createElement('h2');
  heading.textContent = title;
  const close = document.createElement('button');
  close.type = 'button';
  close.textContent = '×';
  close.setAttribute('aria-label', 'Close preview');
  close.onclick = () => dialog.close();
  header.append(heading, close);
  dialog.append(header, content);
  dialog.onclick = event => { if (event.target === dialog) dialog.close(); };
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
  if (paint) void paint().catch(() => {
    if (!dialog.isConnected) return;
    const error = document.createElement('p');
    error.textContent = 'Preview unavailable.';
    content.replaceWith(error);
  });
}

export function rangeText(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const parts = [];
  for (let i = 0; i < sorted.length; i++) {
    const start = sorted[i];
    let end = start;
    while (sorted[i + 1] === end + 1) end = sorted[++i];
    parts.push(start === end ? String(start) : start + '–' + end);
  }
  return parts.join(', ').replaceAll('–', '-');
}
