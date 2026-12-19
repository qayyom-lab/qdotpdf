// Stage 1.47c: the finished-PDF view shared by Text to PDF and Create PDF (same look as the other tools).
import * as pdfjs from './vendor/pdf.min.mjs';
import { openJobResult, closeJobResult } from './job-result.js';
import { h } from './doc-editor.js?v=stage-1-47c4';

pdfjs.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdf.worker.min.mjs', import.meta.url).href;
export { pdfjs };

const sizeText = bytes => bytes < 1048576 ? Math.max(1, Math.round(bytes / 1024)) + ' KB' : (bytes / 1048576).toFixed(2) + ' MB';
let url = '', shownPdf = null;

/** Draws small page pictures of a PDF into a container, one figure per page. */
export async function drawThumbs(pdf, strip, width = 170, { caption = n => 'Page ' + n, onPick } = {}) {
  for (let n = 1; n <= pdf.numPages; n++) {
    const canvas = h('canvas', { 'aria-label': 'Page ' + n });
    const fig = h('figure', { 'data-page': n }, h('div', { class: 'merge-result-page' }, canvas), h('figcaption', { text: caption(n) }));
    if (onPick) { fig.tabIndex = 0; fig.onclick = () => onPick(n); fig.onkeydown = e => { if (e.key === 'Enter') onPick(n); }; }
    strip.append(fig);
    try {
      const page = await pdf.getPage(n);
      const base = page.getViewport({ scale: 1 });
      fig.querySelector('.merge-result-page').style.aspectRatio = base.width + ' / ' + base.height;
      const vp = page.getViewport({ scale: width * 2 / base.width });
      canvas.width = Math.ceil(vp.width); canvas.height = Math.ceil(vp.height);
      await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
    } catch { fig.classList.add('preview-error'); }
  }
}

/**
 * Shows the "PDF created" view. done is the result section; back() returns to the editor.
 */
export async function showDone(done, { bytes, name, pages, missing = [], backLabel, back, startOver }) {
  if (url) URL.revokeObjectURL(url);
  if (shownPdf) { shownPdf.destroy().catch(() => {}); shownPdf = null; }
  const blob = new Blob([bytes], { type: 'application/pdf' });
  url = URL.createObjectURL(blob);
  const strip = h('div', { class: 'finish-preview-strip' });
  const info = h('p', { class: 'finish-preview-info', text: pages + ' page' + (pages === 1 ? '' : 's') + ' in this PDF.' });
  done.replaceChildren(
    h('div', { class: 'tick', text: '✓' }), h('h2', { text: 'PDF created!' }), h('p', { class: 'finish-size', text: sizeText(blob.size) }),
    info, missing.length ? h('p', { class: 'doc-missing-note', text: 'A few characters are not in any bundled font and show as "?": ' + missing.slice(0, 12).join(' ') }) : null, strip,
    h('div', { class: 'finish-downloads' }, h('a', { class: 'download', href: url, download: name, text: 'Download PDF' })),
    h('p', { class: 'done-note', text: 'Made on this device; nothing was uploaded. The text in the PDF is real text you can search and copy.' }),
    h('div', { class: 'conversion-result-actions' },
      h('button', { type: 'button', class: 'btn btn-secondary', text: backLabel, onclick: () => { closeJobResult(done); back(); } }),
      h('a', { class: 'btn btn-primary', href: '/', text: 'Back to All Tools' }),
      startOver ? h('button', { type: 'button', class: 'btn btn-secondary', 'data-job-start-over': true, text: 'Start Over', onclick: () => { closeJobResult(done); startOver(); } }) : null));
  openJobResult(done);
  try {
    shownPdf = await pdfjs.getDocument({ data: bytes.slice(0) }).promise;
    await drawThumbs(shownPdf, strip, 170);
  } catch { strip.remove(); info.textContent = 'Preview unavailable. You can still download the PDF.'; }
}

export const safeName = (name, fallback = 'document') => (String(name || '').trim().replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').slice(0, 80) || fallback) + '.pdf';
