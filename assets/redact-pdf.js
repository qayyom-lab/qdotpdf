import * as pdfjs from './vendor/pdf.min.mjs';
import { prepareUnmarked, appendUnmarked } from './redact-pdf-preserve.js?v=1';
import { closeJobResult, openJobResult } from './job-result.js';

const $ = id => document.getElementById(id);
const pick = $('pick'), drop = $('drop'), work = $('redact-work'), done = $('finish-done');
const stage = $('redact-stage'), preview = $('redact-preview'), overlay = $('redact-overlay');
const dialog = $('redact-review-dialog'), confirmReview = $('redact-confirm'), exportButton = $('redact-export');
const status = $('finish-status'), previewStatus = $('redact-preview-status');
const guide = document.querySelector('.tool-start-guide');
const vendor = new URL('./vendor/', import.meta.url);
pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdf.worker.min.mjs', vendor).href;
const maxInput = 80 * 1024 ** 2, maxPngBytes = 120 * 1024 ** 2;
const maxPixels = 9_000_000, maxTotalPixels = 220_000_000;
const masks = new Map();
let doc, file, pageNo = 1, previewTask, currentTask, url, drag, history = [];
let drawing = false, pageReady = false, token = 0, loading = false, job;

function message(text = '', error = false) {
  status.textContent = text;
  status.classList.toggle('error', error);
}
const safeStem = name => name.replace(/\.pdf$/i, '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim().slice(0, 130) || 'document';
const destroy = target => target?.destroy().catch(() => {});
const pageMarks = () => masks.get(pageNo) || [];
const count = () => [...masks.values()].reduce((sum, group) => sum + group.length, 0);
const clamp = n => Math.min(1, Math.max(0, n));

function releaseOutput() {
  if (url) URL.revokeObjectURL(url);
  url = null;
  $('redact-download').removeAttribute('href');
}
function setDrawing(value) {
  drawing = value;
  stage.classList.toggle('is-drawing', value);
  const control = $('redact-draw');
  control.setAttribute('aria-pressed', String(value));
  control.textContent = value ? 'Drawing On' : 'Draw on Page';
  if (!value) { drag = null; paintMarks(); }
}
function stateUI() {
  $('redact-page').value = pageNo;
  $('redact-prev').disabled = pageNo <= 1;
  $('redact-next').disabled = !doc || pageNo >= doc.numPages;
  $('redact-draw').disabled = !pageReady;
  $('redact-add').disabled = !pageReady;
  $('redact-review').disabled = !count() || !pageReady || !!job;
  $('redact-undo').disabled = !history.length;
  $('redact-reset').disabled = !count();
  const total = count(), pageCount = masks.size;
  $('redact-count').textContent = total ? `${total} ${total === 1 ? 'mark' : 'marks'} across ${pageCount} ${pageCount === 1 ? 'page' : 'pages'}. ${pageMarks().length} on this page.` : 'No marked areas yet.';
  $('redact-marks').replaceChildren(...pageMarks().map((mark, i) => {
    const li = document.createElement('li'), remove = document.createElement('button');
    li.append(`Area ${i + 1} · ${Math.round(mark.x * 100)}% left, ${Math.round(mark.y * 100)}% top`);
    remove.type = 'button'; remove.className = 'btn btn-secondary';
    remove.textContent = 'Remove'; remove.setAttribute('aria-label', 'Remove area ' + (i + 1));
    remove.addEventListener('click', () => {
      updateMasks(pageNo, pageMarks().filter((_, index) => index !== i));
      ($('redact-marks').querySelector('button') || $('redact-undo')).focus();
    });
    li.append(remove);
    return li;
  }));
}
function setMasks(n, marks) {
  if (marks.length) masks.set(n, marks);
  else masks.delete(n);
}
function updateMasks(n, marks) {
  if (job) return;
  history.push([[n, masks.get(n) || []]]);
  setMasks(n, marks);
  paintMarks();
  stateUI();
}
function clearMarks() {
  if (!count() || job || !window.confirm('Clear all redaction marks? You can undo this.')) return;
  history.push([...masks.entries()]);
  masks.clear(); paintMarks(); stateUI();
}
function undo() {
  const previous = history.pop();
  if (!previous || job) return;
  previous.forEach(([n, marks]) => setMasks(n, marks));
  if (previous.length === 1 && pageNo !== previous[0][0]) jump(previous[0][0]);
  else { paintMarks(); stateUI(); }
}

// Mark positions are normalized against the shown raster, including its page
// rotation and crop. Snap outward so no fractional boundary leaks through.
function paintMask(ctx, mark, w, h, guard) {
  const x = Math.max(0, Math.floor(mark.x * w) - guard);
  const y = Math.max(0, Math.floor(mark.y * h) - guard);
  const right = Math.min(w, Math.ceil((mark.x + mark.w) * w) + guard);
  const bottom = Math.min(h, Math.ceil((mark.y + mark.h) * h) + guard);
  ctx.fillRect(x, y, right - x, bottom - y);
}
function paintMarks() {
  if (!overlay.width || !overlay.height) return;
  const ctx = overlay.getContext('2d');
  ctx.clearRect(0, 0, overlay.width, overlay.height);
  ctx.fillStyle = '#000';
  for (const mark of pageMarks()) paintMask(ctx, mark, overlay.width, overlay.height, 0);
  if (drag) {
    const mark = rect(drag.origin, drag.at);
    ctx.fillStyle = '#141414ae';
    paintMask(ctx, mark, overlay.width, overlay.height, 0);
    ctx.setLineDash([6, 4]); ctx.lineWidth = 2; ctx.strokeStyle = '#f7cb45';
    ctx.strokeRect(mark.x * overlay.width, mark.y * overlay.height, mark.w * overlay.width, mark.h * overlay.height);
    ctx.setLineDash([]);
  }
}
function point(event) {
  const bounds = stage.getBoundingClientRect();
  return { x: clamp((event.clientX - bounds.left) / bounds.width), y: clamp((event.clientY - bounds.top) / bounds.height) };
}
function rect(start, end) {
  return { x: Math.min(start.x, end.x), y: Math.min(start.y, end.y), w: Math.abs(start.x - end.x), h: Math.abs(start.y - end.y) };
}
stage.addEventListener('pointerdown', event => {
  if (!drawing || !pageReady || job || drag || event.button !== 0) return;
  event.preventDefault();
  const p = point(event);
  drag = { id: event.pointerId, origin: p, at: p };
  stage.setPointerCapture(event.pointerId);
  paintMarks();
});
stage.addEventListener('pointermove', event => {
  if (event.pointerId !== drag?.id) return;
  drag.at = point(event);
  paintMarks();
});
stage.addEventListener('pointerup', event => {
  if (event.pointerId !== drag?.id) return;
  const mark = rect(drag.origin, point(event)), box = stage.getBoundingClientRect();
  drag = null;
  if (mark.w * box.width >= 4 && mark.h * box.height >= 4) updateMasks(pageNo, [...pageMarks(), mark]);
  else paintMarks();
});
for (const event of ['pointercancel', 'lostpointercapture']) stage.addEventListener(event, e => {
  if (drag?.id === e.pointerId) { drag = null; paintMarks(); }
});
$('redact-rect-form').addEventListener('submit', event => {
  event.preventDefault();
  if (!pageReady || job) return;
  const [x, y, w, h] = ['left', 'top', 'width', 'height'].map(key => Number($('redact-' + key).value) / 100);
  if (![x,y,w,h].every(Number.isFinite) || x < 0 || y < 0 || w <= 0 || h <= 0 || x + w > 1 + 1e-10 || y + h > 1 + 1e-10) {
    message('The rectangle must fit inside the page. Check its position and dimensions.', true);
    return;
  }
  message();
  updateMasks(pageNo, [...pageMarks(), { x, y, w: Math.min(w, 1 - x), h: Math.min(h, 1 - y) }]);
});
function pageSize(page) {
  const unit = page.getViewport({ scale: 1 });
  if (!Number.isFinite(unit.width) || !Number.isFinite(unit.height) || unit.width < 1 || unit.height < 1 || unit.width > 14_400 || unit.height > 14_400) {
    throw Error('An unsupported PDF page size was found.');
  }
  return unit;
}
function beginRender(page, canvas, scale) {
  const view = page.getViewport({ scale });
  canvas.width = Math.ceil(view.width);
  canvas.height = Math.ceil(view.height);
  const context = canvas.getContext('2d', { alpha: false });
  if (!context || !canvas.width || !canvas.height) throw Error('Could not allocate a page image.');
  // Match the backing pixel rectangle exactly at every preview/export resolution.
  // Both paths then use the same fractional coordinates even on cropped pages.
  const transform = [canvas.width / view.width, 0, 0, canvas.height / view.height, 0, 0];
  const task = page.render({ canvasContext: context, viewport: view, transform, background: '#fff', annotationMode: pdfjs.AnnotationMode.DISABLE });
  return { task, context };
}
async function jump(value) {
  if (!doc || job) return;
  const n = Math.max(1, Math.min(doc.numPages, value || pageNo));
  const renderDoc = doc, epoch = ++token;
  previewTask?.cancel();
  const scratch = document.createElement('canvas');
  stage.hidden = true;
  drag = null; pageReady = false; pageNo = n;
  stateUI(); previewStatus.textContent = 'Rendering page…';
  try {
    const page = await renderDoc.getPage(n);
    if (epoch !== token) return;
    const size = pageSize(page);
    const { task } = beginRender(page, scratch, Math.min(2, 1450 / Math.max(size.width, size.height)));
    previewTask = task;
    await task.promise;
    if (epoch !== token) return;
    preview.width = overlay.width = scratch.width;
    preview.height = overlay.height = scratch.height;
    preview.getContext('2d', { alpha: false }).drawImage(scratch, 0, 0);
    // Keep tall pages scrollable and landscape pages fully visible on phones.
    stage.style.width = Math.min(760, 1020 * size.width / size.height) + 'px';
    stage.hidden = false; pageReady = true;
    previewStatus.textContent = '';
    paintMarks(); stateUI();
  } catch {
    if (epoch === token) previewStatus.textContent = 'This page preview could not be rendered. No export was made.';
  } finally {
    if (epoch === token) previewTask = null;
    scratch.width = scratch.height = 0;
  }
}
function shouldDiscard() {
  return !count() || window.confirm('Discard the current redaction marks?');
}
function showOpening() {
  closeJobResult(done);
  work.hidden = true;
  drop.hidden = guide.hidden = false;
  document.body.classList.remove('has-files');
}
function clearJob() {
  ++token;
  previewTask?.cancel();
  previewTask = null;
  destroy(doc); doc = null; file = null;
  history = []; masks.clear();
  preview.width = preview.height = overlay.width = overlay.height = 0;
  pageReady = false; pageNo = 1;
  setDrawing(false); releaseOutput();
  pick.value = '';
}
function startOver() {
  if (loading || job || !shouldDiscard()) return;
  clearJob(); showOpening(); message(); pick.focus();
}
async function load(inputFile) {
  if (!inputFile || job || loading) return;
  if (!inputFile.size || inputFile.size >= maxInput) { message('Choose a PDF smaller than 80 MB.', true); return; }
  loading = true;
  work.inert = true;
  message('Opening PDF…');
  let next;
  try {
    const task = pdfjs.getDocument({
      data: new Uint8Array(await inputFile.arrayBuffer()), isEvalSupported: false,
      enableXfa: false, stopAtErrors: true, cMapUrl: new URL('cmaps/', vendor).href,
      cMapPacked: true, standardFontDataUrl: new URL('standard_fonts/', vendor).href, useWasm: false
    });
    // Unlike getDocument's optional password callback, the rejection fails closed.
    try { next = await task.promise; } catch (error) { void destroy(task); throw error; }
    if (!next.numPages || next.numPages > 120) throw Error('Use a PDF with 1 to 120 pages.');
    pageSize(await next.getPage(1));
    clearJob();
    doc = next; next = null; file = inputFile;
    $('redact-file').textContent = `${file.name} · ${doc.numPages} ${doc.numPages === 1 ? 'page' : 'pages'}`;
    $('redact-page').max = doc.numPages;
    $('redact-total').textContent = ' of ' + doc.numPages;
    drop.hidden = guide.hidden = true; work.hidden = false;
    document.body.classList.add('has-files');
    message();
    await jump(1);
  } catch (error) {
    destroy(next);
    message(error?.name === 'PasswordException' ? 'This PDF is locked. Use Unlock PDF first, then open the unlocked copy.' : (error.message || 'Could not open this PDF.'), true);
  } finally { loading = false; work.inert = false; }
}

function openReview() {
  if (!count() || !pageReady || loading || job || !doc) return;
  $('redact-review-summary').textContent = `${count()} ${count() === 1 ? 'mark' : 'marks'} across ${masks.size} of ${doc.numPages} ${doc.numPages === 1 ? 'page' : 'pages'}.`;
  $('redact-review-pages').replaceChildren(...[...masks].sort(([a], [b]) => a - b).map(([n, marks]) => {
    const item = document.createElement('li'), button = document.createElement('button');
    button.type = 'button'; button.className = 'btn btn-secondary';
    button.textContent = `Review page ${n} (${marks.length} ${marks.length === 1 ? 'mark' : 'marks'})`;
    button.onclick = () => { dialog.close(); jump(n); $('redact-page').focus(); };
    item.append(button);
    return item;
  }));
  confirmReview.checked = false; exportButton.disabled = true;
  dialog.showModal();
}
function pngBytes(canvas) {
  return new Promise((resolve,reject) => canvas.toBlob(blob => blob
    ? resolve(blob) : reject(Error('Could not encode a page. No PDF was generated.')), 'image/png'));
}
async function save() {
  if (!doc || !count() || !dialog.open || !confirmReview.checked || job || loading) return;
  dialog.close(); releaseOutput();
  const state = job = { canceled: false }, source = doc, original = file;
  work.inert = true; stage.classList.remove('is-drawing'); setDrawing(false);
  $('redact-cancel-export').hidden = false;
  const canvas = document.createElement('canvas'), masked = document.createElement('canvas');
  const marked = new Map(masks);
  const check = () => { if (state.canceled) throw Error('Canceled'); };
  try {
    message('Checking which unmarked pages can safely stay selectable…');
    const keep = marked.size < source.numPages
      ? await prepareUnmarked(new Uint8Array(await original.arrayBuffer()), source, marked, check,
        n => message(`Checking unmarked page ${n} of ${source.numPages}…`))
      : new Map();
    check();
    const result = await PDFLib.PDFDocument.create({ updateMetadata: false });
    const dpi = Number($('redact-dpi').value);
    let renderedPixels = 0, imageBytes = 0;
    for (let n = 1; n <= source.numPages; n++) {
      check(); message(`Creating redacted PDF · page ${n} of ${source.numPages}…`);
      if (keep.has(n)) { appendUnmarked(result, keep.get(n)); continue; }
      if (!marked.has(n)) throw Error('An unmarked page was not verified. No file was created.');
      const originalPage = await source.getPage(n);
      check();
      const size = pageSize(originalPage);
      const scale = Math.min(dpi / 72, 4095 / Math.max(size.width, size.height), Math.sqrt(maxPixels / size.width / size.height));
      const pixels = Math.ceil(size.width * scale) * Math.ceil(size.height * scale);
      renderedPixels += pixels;
      if (renderedPixels > maxTotalPixels) throw Error('This export is too large for local processing. Choose a lower image quality or split the source PDF first.');
      const { task } = beginRender(originalPage, canvas, scale);
      currentTask = task; await task.promise; currentTask = null; check();
      // Do not embed the original PDF page or draw an overlay in the new PDF.
      // Overwrite pixels with opaque black before making any PDF image.
      masked.width = canvas.width;
      masked.height = canvas.height;
      const imageContext = masked.getContext('2d', { alpha: false });
      if (!imageContext) throw Error('Could not allocate the masked page image.');
      imageContext.drawImage(canvas, 0, 0);
      canvas.width = canvas.height = 0;
      imageContext.fillStyle = '#000';
      for (const mark of marked.get(n) || []) paintMask(imageContext, mark, masked.width, masked.height, 1);
      const png = await pngBytes(masked); check();
      masked.width = masked.height = 0;
      imageBytes += png.size;
      if (imageBytes > maxPngBytes) throw Error('This export exceeds the local image limit. Choose a lower image quality or split the source PDF.');
      const image = await result.embedPng(await png.arrayBuffer()); check();
      const page = result.addPage([size.width, size.height]);
      page.drawImage(image, { x: 0, y: 0, width: size.width, height: size.height });
      // pdf-lib may initialize an empty annotations array when drawing.
      page.node.delete(PDFLib.PDFName.of('Annots'));
      canvas.width = canvas.height = 0;
      originalPage.cleanup();
    }
    const bytes = await result.save({ updateFieldAppearances: false }); check();
    url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
    $('redact-download').href = url;
    $('redact-download').download = 'redacted_' + safeStem(original.name) + '.pdf';
    $('redact-result-info').textContent = `${marked.size} rasterized · ${keep.size} kept as vector/text · ${count()} ${count() === 1 ? 'mark applied' : 'marks applied'}`;
    message(); openJobResult(done);
  } catch (error) {
    releaseOutput();
    message(state.canceled ? 'Export canceled. Your redaction marks are still available.' : (error?.message || 'Could not finish the export. No file was generated.'), !state.canceled);
  } finally {
    canvas.width = canvas.height = masked.width = masked.height = 0;
    work.inert = false; currentTask = null; job = null;
    $('redact-cancel-export').hidden = true;
    stateUI();
  }
}
$('redact-draw').onclick = () => setDrawing(!drawing);
$('redact-prev').onclick = () => jump(pageNo - 1);
$('redact-next').onclick = () => jump(pageNo + 1);
$('redact-page').onchange = event => jump(Math.floor(Number(event.target.value)));
$('redact-undo').onclick = undo;
$('redact-reset').onclick = clearMarks;
$('redact-start-over').onclick = $('redact-result-reset').onclick = startOver;
$('redact-review').onclick = openReview;
$('redact-review-cancel').onclick = () => dialog.close();
confirmReview.onchange = () => { exportButton.disabled = !confirmReview.checked; };
exportButton.onclick = save;
$('redact-cancel-export').onclick = () => { if (job) { job.canceled = true; currentTask?.cancel(); } };
$('redact-back').onclick = () => { releaseOutput(); closeJobResult(done, $('redact-review')); };
$('redact-change').onclick = () => { if (!loading && !job) window.qdotChangeFile(() => pick.click()); };
// Exit and Change file (exit-button.js) ask first when there are marks to lose.
addEventListener('qdot-exit', event => { if (count() || job) event.preventDefault(); });
pick.onchange = () => { const selected = pick.files[0]; pick.value = ''; load(selected); };
function dragFiles(event) { return event.dataTransfer?.types.includes('Files'); }
for (const name of ['dragenter', 'dragover']) document.addEventListener(name, event => {
  if (!dragFiles(event)) return;
  event.preventDefault();
  if (!loading && !job && done.hidden && !dialog.open) {
    drop.classList.add('redact-drag-over');
    event.dataTransfer.dropEffect = 'copy';
  }
});
document.addEventListener('dragleave', event => { if (!event.relatedTarget) drop.classList.remove('redact-drag-over'); });
document.addEventListener('drop', event => {
  if (!event.dataTransfer?.files.length) return;
  event.preventDefault(); drop.classList.remove('redact-drag-over');
  if (!loading && !job && done.hidden && !dialog.open && shouldDiscard()) load(event.dataTransfer.files[0]);
});
window.addEventListener('beforeunload', event => {
  if (job || (!url && count())) { event.preventDefault(); event.returnValue = ''; }
});
pick.disabled = false;
