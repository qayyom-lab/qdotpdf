// Local conversion tools. PDF.js renders/extracts; pdf-lib creates and adjusts PDFs.
import { openJobResult, closeJobResult } from './job-result.js';
import * as pdfjs from './vendor/pdf.min.mjs';

const vendor = new URL('./vendor/', import.meta.url);
pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdf.worker.min.mjs', vendor).href;
const kind = document.body.dataset.finish;
const root = document.getElementById('finish');
const h = (tag, attrs = {}, ...kids) => {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key.startsWith('on')) node[key] = value;
    else if (value !== false && value != null) node.setAttribute(key, value === true ? '' : value);
  }
  node.append(...kids.flat().filter(Boolean));
  return node;
};
const config = {
  images: { action: 'Create PDF', ready: 'PDF created', accept: 'image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp', multiple: true },
  jpg: { action: 'Convert to JPG', ready: 'JPG files ready', accept: '.pdf,application/pdf' },
  png: { action: 'Convert to PNG', ready: 'PNG files ready', accept: '.pdf,application/pdf' },
  webp: { action: 'Convert to WebP', ready: 'WebP files ready', accept: '.pdf,application/pdf' },
  text: { action: 'Extract text', ready: 'Text extracted', accept: '.pdf,application/pdf' },
  textpdf: { action: 'Create PDF', ready: 'PDF created', accept: '.txt,text/plain' },
  crop: { action: 'Crop PDF', ready: 'PDF cropped', accept: '.pdf,application/pdf' },
  resize: { action: 'Resize PDF', ready: 'PDF resized', accept: '.pdf,application/pdf' }
}[kind];
if (!config) throw new Error('Unknown conversion tool.');
const fields = {};
const pf = (label, control, hint) => h('label', { class: 'ff' }, h('span', { text: label }), control, hint ? h('small', { text: hint }) : null);
const input = (id, attrs) => (fields[id] = h('input', { ...attrs, id: 'f-' + id }));
const select = (id, options, value) => {
  const node = (fields[id] = h('select', { id: 'f-' + id }, options.map(([v, label]) => h('option', { value: v, text: label }))));
  if (value !== undefined) node.value = value;
  return node;
};
const row = (...items) => h('div', { class: 'frow' }, items);
const note = text => h('p', { class: 'fnote', text });
const resizeDetected = kind === 'resize' ? note('Upload a PDF to detect its current first-page size.') : null;
const formContent = () => {
  if (kind === 'images') return [row(pf('Page size', select('size', [['a4', 'A4'], ['letter', 'US Letter'], ['image', 'Match each image']], 'a4')),
    pf('Orientation', select('orientation', [['portrait', 'Portrait'], ['landscape', 'Landscape']], 'portrait')),
    pf('Margin (mm)', input('margin', { type: 'number', min: 0, max: 50, step: 1, value: 10 })))];
  if (['jpg', 'png', 'webp'].includes(kind)) return [row(pf('Image quality / scale', input('scale', { type: 'number', min: 0.5, max: 4, step: 0.25, value: 1.5 }), 'Scale is applied to the PDF page size. JPG quality is set to 90%.'),
    pf('Pages', input('range', { type: 'text', placeholder: 'All pages, or e.g. 1-3, 5' }), 'Leave empty to convert every page.')),
    note('Each page is rendered locally and included in one ZIP file. Large PDFs or high scale settings need more device memory.')];
  if (kind === 'text') return [row(pf('Pages', input('range', { type: 'text', placeholder: 'All pages, or e.g. 1-3, 5' }), 'Leave empty to extract every page.')),
    note('This extracts selectable text. Scanned pages without a text layer require OCR, which is not included.')];
  if (kind === 'textpdf') return [pf('Text', fields.text = h('textarea', { id: 'f-text', rows: 10, placeholder: 'Type or paste text here…', 'aria-label': 'Text to convert' }), 'You can also choose a .txt file above. Western Latin characters are supported.'),
    row(pf('Page size', select('size', [['a4', 'A4'], ['letter', 'US Letter']], 'a4')), pf('Font size (pt)', input('fontSize', { type: 'number', min: 6, max: 48, value: 12 })), pf('Margins (mm)', input('margin', { type: 'number', min: 5, max: 50, value: 20 })))];
  if (kind === 'crop') return [row(pf('Crop setup', select('cropMode', [['shared', 'Same crop on all pages'], ['individual', 'Set crop page by page']], 'shared'))),
    note('Drag the crop box over the live page preview. The outside area is permanently removed; cropped pages become high-resolution images, so their text is no longer selectable.')];
  return [row(pf('Page size', select('size', [['a4', 'A4'], ['a3', 'A3'], ['letter', 'US Letter'], ['legal', 'US Legal'], ['original', 'Keep each page size']], 'original')),
    pf('Orientation', select('orientation', [['portrait', 'Portrait'], ['landscape', 'Landscape']], 'portrait')),
    pf('Content fit', select('fit', [['contain', 'Fit entire page'], ['cover', 'Fill page (edges may be clipped)']], 'contain'))),
    resizeDetected,
    note('“Keep each page size” preserves original dimensions. Choosing A4, A3, Letter or Legal resizes every page; text and vector artwork remain vector-based where supported.')];
};

const state = { files: [], primary: null, bytes: null, pageCount: 0, currentPage: 1, cropRects: [], sharedCrop: { x: 0, y: 0, w: 1, h: 1 } };
const pick = h('input', { type: 'file', id: 'pick', accept: config.accept, multiple: config.multiple || false, disabled: true });
const drop = h('div', { id: 'drop' }, h('label', { class: 'pick' }, kind === 'images' ? 'Choose images' : kind === 'textpdf' ? 'Choose a text file (optional)' : 'Choose PDF', pick), h('p', { text: 'or drop files here' }));
const info = h('div', { class: 'finish-file', hidden: true });
const options = h('form', { class: 'finish-form', hidden: true }, ...formContent());
const run = h('button', { type: 'submit', class: 'btn btn-primary finish-run', hidden: true }, config.action);
const status = h('p', { id: 'finish-status', role: 'status', 'aria-live': 'polite' });
const done = h('section', { id: 'finish-done', hidden: true });
const previewCanvas = ['crop', 'resize'].includes(kind) ? h('canvas', { class: 'live-preview-canvas', 'aria-label': 'Live PDF page preview' }) : null;
const cropSelection = kind === 'crop' ? h('div', { class: 'crop-selection', 'aria-label': 'Crop area' },
  ['nw','n','ne','e','se','s','sw','w'].map(pos => h('span', { class: 'crop-handle crop-handle-' + pos, 'data-handle': pos, 'aria-hidden': true }))) : null;
const previewStage = kind === 'crop' ? h('div', { class: 'crop-live-stage' }, previewCanvas, cropSelection)
  : previewCanvas;
const previewPageLabel = ['crop', 'resize'].includes(kind) ? h('span', { class: 'live-page-label', text: 'Page 1' }) : null;
const previewPrevious = ['crop', 'resize'].includes(kind) ? h('button', { type: 'button', class: 'btn btn-secondary', text: 'Previous page', disabled: true }) : null;
const previewNext = ['crop', 'resize'].includes(kind) ? h('button', { type: 'button', class: 'btn btn-secondary', text: 'Next page', disabled: true }) : null;
const resetCrop = kind === 'crop' ? h('button', { type: 'button', class: 'btn btn-secondary', text: 'Reset crop box' }) : null;
const previewStatus = ['crop', 'resize'].includes(kind) ? h('p', { class: 'live-preview-status', role: 'status', 'aria-live': 'polite' }) : null;
const cropReadout = kind === 'crop' ? h('p', { class: 'crop-readout', text: 'Drag on the page to draw a crop area. Drag the box to move it or a handle to resize it.' }) : null;
const previewPanel = ['crop', 'resize'].includes(kind) ? h('section', { class: 'live-preview-panel', 'aria-label': 'Live preview' },
  h('h2', { text: 'Live preview' }), h('div', { class: 'live-preview-nav' }, previewPrevious, previewPageLabel, previewNext, resetCrop), previewStage, cropReadout, previewStatus) : null;
const workspace = h('div', { class: previewPanel ? 'finish-workspace with-live-preview' : 'finish-workspace' }, options, previewPanel);
workspace.hidden = true;
if (kind === 'textpdf') {
  drop.append(h('button', { type: 'button', class: 'btn btn-secondary', text: 'Type or paste text', onclick: () => {
    options.hidden = run.hidden = workspace.hidden = false;
    drop.hidden = true;
    root.classList.add('has-job-file');
    document.body.classList.add('has-files');
    fields.text.focus();
  } }));
}
options.append(h('div', { class: 'bar' }, run)); root.append(drop, info, workspace, status, done);
const fail = text => { status.textContent = text; status.classList.add('error'); };
const setStatus = text => { status.textContent = text || ''; status.classList.remove('error'); };
const sizeText = bytes => bytes < 1024 * 1024 ? Math.max(1, Math.round(bytes / 1024)) + ' KB' : (bytes / 1048576).toFixed(bytes < 10485760 ? 2 : 1) + ' MB';
const baseName = file => file.name.replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|]/g, '-');
const viewPdf = bytes => pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false,
  cMapUrl: new URL('cmaps/', vendor).href, cMapPacked: true,
  standardFontDataUrl: new URL('standard_fonts/', vendor).href }).promise;
async function renderDoneThumbnails(pdf, strip) {
  const doc = pdf;
  const pages = [];
  strip.tabIndex = 0;
  strip.setAttribute('role', 'region');
  strip.setAttribute('aria-label', 'All pages in the finished PDF. Scroll horizontally to view every page.');
  for (let number = 1; number <= doc.numPages; number++) {
    const canvas = h('canvas', { 'aria-label': 'Page ' + number });
    const figure = h('figure', { 'data-page': number }, canvas, h('figcaption', { text: 'Page ' + number }));
    strip.append(figure);
    pages.push({ canvas, figure, number });
  }
  const render = async ({ canvas, figure, number }) => {
    if (canvas.dataset.state) return;
    canvas.dataset.state = 'loading';
    try {
      const page = await doc.getPage(number);
      if (doc !== doneOutputPdf) return;
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: 170 * 2 / base.width });
      canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
      await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
      if (doc === doneOutputPdf) canvas.dataset.state = 'rendered';
    } catch {
      if (doc !== doneOutputPdf) return;
      canvas.dataset.state = 'error';
      canvas.setAttribute('aria-label', 'Page ' + number + ' preview unavailable');
      figure.classList.add('preview-error');
    }
  };
  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) if (entry.isIntersecting) {
        observer.unobserve(entry.target);
        render(pages[Number(entry.target.dataset.page) - 1]);
      }
    }, { root: strip, rootMargin: '0px 600px 0px 600px' });
    donePreviewObserver = observer;
    pages.forEach(({ figure }) => observer.observe(figure));
  } else {
    for (const page of pages) await render(page);
  }
}
const pageRange = (text, count) => {
  const selected = new Set(), value = String(text || '').trim();
  if (!value || /^all$/i.test(value)) { for (let n = 1; n <= count; n++) selected.add(n); return selected; }
  for (const part of value.split(',')) {
    const match = part.trim().match(/^(\d+)\s*(?:-\s*(\d+))?$/);
    if (!match) throw Error('Pages: enter numbers such as 1-3, 5, or leave empty for all pages.');
    const from = Number(match[1]), to = Number(match[2] || match[1]);
    if (from < 1 || to < from || to > count) throw Error('Page numbers must be between 1 and ' + count + '.');
    for (let n = from; n <= to; n++) selected.add(n);
  }
  return selected;
};
const mm = value => Math.max(0, Number(value) || 0) * 72 / 25.4;
const pageSizes = { a4: [595.28, 841.89], a3: [841.89, 1190.55], letter: [612, 792], legal: [612, 1008] };

function crc32(bytes) {
  let c = -1;
  for (const b of bytes) { c ^= b; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xEDB88320 & -(c & 1)); }
  return (c ^ -1) >>> 0;
}
function zipStore(entries) {
  const enc = new TextEncoder(), local = [], central = []; let offset = 0;
  const u16 = (view, p, n) => view.setUint16(p, n, true), u32 = (view, p, n) => view.setUint32(p, n, true);
  for (const entry of entries) {
    const name = enc.encode(entry.name), data = entry.bytes, crc = crc32(data);
    const header = new Uint8Array(30 + name.length), hv = new DataView(header.buffer);
    u32(hv, 0, 0x04034b50); u16(hv, 4, 20); u16(hv, 6, 0x0800); u16(hv, 8, 0); u16(hv, 10, 0); u16(hv, 12, 0);
    u32(hv, 14, crc); u32(hv, 18, data.length); u32(hv, 22, data.length); u16(hv, 26, name.length); u16(hv, 28, 0); header.set(name, 30);
    local.push(header, data);
    const cd = new Uint8Array(46 + name.length), cv = new DataView(cd.buffer);
    u32(cv, 0, 0x02014b50); u16(cv, 4, 20); u16(cv, 6, 20); u16(cv, 8, 0x0800); u16(cv, 10, 0); u16(cv, 12, 0); u16(cv, 14, 0);
    u32(cv, 16, crc); u32(cv, 20, data.length); u32(cv, 24, data.length); u16(cv, 28, name.length); u16(cv, 30, 0); u16(cv, 32, 0); u16(cv, 34, 0); u16(cv, 36, 0); u32(cv, 38, 0); u32(cv, 42, offset); cd.set(name, 46);
    central.push(cd); offset += header.length + data.length;
  }
  const centralSize = central.reduce((n, a) => n + a.length, 0), end = new Uint8Array(22), ev = new DataView(end.buffer);
  u32(ev, 0, 0x06054b50); u16(ev, 4, 0); u16(ev, 6, 0); u16(ev, 8, entries.length); u16(ev, 10, entries.length); u32(ev, 12, centralSize); u32(ev, 16, offset); u16(ev, 20, 0);
  return new Blob([...local, ...central, end], { type: 'application/zip' });
}
function canvasBlob(canvas, type, quality) {
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(Error('This browser could not create the requested image format.')), type, quality));
}
async function imageCanvas(file) {
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement('canvas'); canvas.width = bitmap.width; canvas.height = bitmap.height;
  const ctx = canvas.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.drawImage(bitmap, 0, 0); bitmap.close();
  return canvas;
}
function fileBlob(name, blob) { return { name, blob }; }

const fullCrop = () => ({ x: 0, y: 0, w: 1, h: 1 });
let sourcePdf, resizePdf, resizeTimer, resizeToken = 0, dragCrop, drawNewCrop = true, doneOutputPdf, donePreviewObserver;
function currentCrop() {
  return fields.cropMode?.value === 'shared' ? state.sharedCrop : (state.cropRects[state.currentPage - 1] || fullCrop());
}
function cropChanged(rect) {
  const x = Math.max(0, Math.min(1, rect.x)), y = Math.max(0, Math.min(1, rect.y));
  const w = Math.max(0.025, Math.min(1 - x, rect.w)), hgt = Math.max(0.025, Math.min(1 - y, rect.h));
  const fixed = { x, y, w: Math.min(w, 1 - x), h: Math.min(hgt, 1 - y) };
  if (fields.cropMode.value === 'shared') state.sharedCrop = fixed;
  else state.cropRects[state.currentPage - 1] = fixed;
  drawCropSelection(); updateCropReadout();
}
function drawCropSelection() {
  if (!cropSelection) return;
  const rect = currentCrop();
  cropSelection.style.left = (rect.x * 100) + '%'; cropSelection.style.top = (rect.y * 100) + '%';
  cropSelection.style.width = (rect.w * 100) + '%'; cropSelection.style.height = (rect.h * 100) + '%';
  cropSelection.classList.toggle('crop-full', rect.w > 0.995 && rect.h > 0.995);
}
async function updateCropReadout() {
  if (kind !== 'crop' || !sourcePdf) return;
  const page = await sourcePdf.getPage(state.currentPage), unit = page.getViewport({ scale: 1 }), rect = currentCrop();
  const wmm = unit.width * rect.w * 25.4 / 72, hmm = unit.height * rect.h * 25.4 / 72;
  cropReadout.textContent = Math.round(wmm) + ' × ' + Math.round(hmm) + ' mm crop area. Drag inside the box to move it; drag a handle to resize.';
}
async function renderCropPreview() {
  if (!sourcePdf) return;
  const page = await sourcePdf.getPage(state.currentPage), unit = page.getViewport({ scale: 1 });
  const scale = Math.min(760 / unit.width, 900 / unit.height) * (window.devicePixelRatio || 1);
  const viewport = page.getViewport({ scale });
  previewCanvas.width = Math.ceil(viewport.width); previewCanvas.height = Math.ceil(viewport.height);
  await page.render({ canvasContext: previewCanvas.getContext('2d'), viewport, background: '#ffffff' }).promise;
  previewPageLabel.textContent = 'Page ' + state.currentPage + ' of ' + state.pageCount;
  previewPrevious.disabled = state.currentPage <= 1; previewNext.disabled = state.currentPage >= state.pageCount;
  drawCropSelection(); await updateCropReadout();
  previewStatus.textContent = fields.cropMode.value === 'shared' ? 'This crop will be used on every page.' : 'Adjust this page, then move through the document to crop other pages.';
}
async function renderResizePreview() {
  if (!state.bytes) return;
  const token = ++resizeToken;
  previewStatus.textContent = 'Updating resized preview…';
  try {
    const result = await process(window.PDFLib, state.bytes, () => {});
    if (token !== resizeToken) return;
    const doc = await viewPdf(new Uint8Array(await result.blob.arrayBuffer()));
    if (token !== resizeToken) { await doc.destroy(); return; }
    const old = resizePdf; resizePdf = doc;
    state.currentPage = Math.min(state.currentPage, doc.numPages);
    const page = await doc.getPage(state.currentPage), unit = page.getViewport({ scale: 1 });
    const scale = Math.min(620, previewCanvas.parentElement.clientWidth || 620) / unit.width * (window.devicePixelRatio || 1);
    const viewport = page.getViewport({ scale });
    previewCanvas.width = Math.ceil(viewport.width); previewCanvas.height = Math.ceil(viewport.height);
    await page.render({ canvasContext: previewCanvas.getContext('2d'), viewport }).promise;
    previewPageLabel.textContent = 'Page ' + state.currentPage + ' of ' + doc.numPages;
    previewPrevious.disabled = state.currentPage <= 1; previewNext.disabled = state.currentPage >= doc.numPages;
    previewStatus.textContent = 'Preview reflects the selected page size and fit settings.';
    if (old) await old.destroy();
  } catch (error) { previewStatus.textContent = error.message || 'Preview unavailable.'; }
}
function scheduleResizePreview() {
  if (kind !== 'resize' || !state.bytes) return;
  clearTimeout(resizeTimer); resizeTimer = setTimeout(renderResizePreview, 350);
}
function setupCropInteraction() {
  if (kind !== 'crop') return;
  const clamp = n => Math.max(0, Math.min(1, n));
  previewStage.addEventListener('pointerdown', event => {
    const bounds = previewCanvas.getBoundingClientRect();
    const x = clamp((event.clientX - bounds.left) / bounds.width), y = clamp((event.clientY - bounds.top) / bounds.height);
    const handle = event.target.closest('[data-handle]')?.dataset.handle;
    const box = currentCrop();
    const mode = handle ? 'resize' : drawNewCrop || cropSelection.classList.contains('crop-full') ? 'draw' : 'move';
    drawNewCrop = false;
    dragCrop = { mode, handle, x, y, original: { ...box }, latest: { ...box } };
    previewStage.setPointerCapture(event.pointerId); event.preventDefault();
  });
  previewStage.addEventListener('pointermove', event => {
    if (!dragCrop) return;
    const bounds = previewCanvas.getBoundingClientRect();
    const x = clamp((event.clientX - bounds.left) / bounds.width), y = clamp((event.clientY - bounds.top) / bounds.height);
    const dx = x - dragCrop.x, dy = y - dragCrop.y, b = dragCrop.original;
    let next;
    if (dragCrop.mode === 'draw') next = { x: Math.min(dragCrop.x, x), y: Math.min(dragCrop.y, y), w: Math.abs(dx), h: Math.abs(dy) };
    else if (dragCrop.mode === 'move') next = { x: clamp(b.x + dx), y: clamp(b.y + dy), w: b.w, h: b.h };
    else {
      let left = b.x, top = b.y, right = b.x + b.w, bottom = b.y + b.h;
      if (dragCrop.handle.includes('w')) left = clamp(left + dx); if (dragCrop.handle.includes('e')) right = clamp(right + dx);
      if (dragCrop.handle.includes('n')) top = clamp(top + dy); if (dragCrop.handle.includes('s')) bottom = clamp(bottom + dy);
      next = { x: Math.min(left, right), y: Math.min(top, bottom), w: Math.abs(right - left), h: Math.abs(bottom - top) };
    }
    dragCrop.latest = next; cropChanged(next);
  });
  const end = () => { if (dragCrop) cropChanged(dragCrop.latest); dragCrop = null; };
  previewStage.addEventListener('pointerup', end); previewStage.addEventListener('pointercancel', end);
  resetCrop.onclick = () => { drawNewCrop = true; cropChanged(fullCrop()); previewStatus.textContent = 'Crop box reset. Drag on the page to draw a crop area.'; };
  fields.cropMode.addEventListener('change', () => {
    if (fields.cropMode.value === 'individual') state.cropRects = Array.from({ length: state.pageCount }, () => ({ ...(state.sharedCrop || fullCrop()) }));
    else state.sharedCrop = { ...(state.cropRects[state.currentPage - 1] || fullCrop()) };
    renderCropPreview();
  });
  previewPrevious.onclick = () => { if (state.currentPage > 1) { state.currentPage--; drawNewCrop = false; renderCropPreview(); } };
  previewNext.onclick = () => { if (state.currentPage < state.pageCount) { state.currentPage++; drawNewCrop = false; renderCropPreview(); } };
}

async function process(PDFLib, bytes, setProgress) {
  if (kind === 'images') {
    const doc = await PDFLib.PDFDocument.create(), margin = mm(fields.margin.value), orientation = fields.orientation.value;
    for (let i = 0; i < state.files.length; i++) {
      setProgress('Adding image ' + (i + 1) + ' of ' + state.files.length + '.');
      const canvas = await imageCanvas(state.files[i]);
      let width, height;
      if (fields.size.value === 'image') { width = canvas.width * 0.75 + margin * 2; height = canvas.height * 0.75 + margin * 2; }
      else { [width, height] = pageSizes[fields.size.value]; if (orientation === 'landscape') [width, height] = [height, width]; }
      const page = doc.addPage([width, height]), maxW = width - 2 * margin, maxH = height - 2 * margin;
      if (maxW <= 0 || maxH <= 0) throw Error('The margin is too large for the selected page size.');
      const factor = Math.min(maxW / canvas.width, maxH / canvas.height);
      const scaledW = canvas.width * factor, scaledH = canvas.height * factor;
      const jpg = new Uint8Array(await (await canvasBlob(canvas, 'image/jpeg', 0.92)).arrayBuffer());
      const embedded = await doc.embedJpg(jpg);
      page.drawImage(embedded, { x: (width - scaledW) / 2, y: (height - scaledH) / 2, width: scaledW, height: scaledH });
    }
    return fileBlob(baseName(state.files[0]) + '-converted.pdf', new Blob([await doc.save()], { type: 'application/pdf' }));
  }
  if (kind === 'textpdf') {
    const text = fields.text.value;
    if (!text.trim()) throw Error('Type text or choose a text file first.');
    const [w, hgt] = pageSizes[fields.size.value], margin = mm(fields.margin.value), fontSize = Number(fields.fontSize.value) || 12;
    if (margin * 2 >= Math.min(w, hgt) || fontSize < 6 || fontSize > 48) throw Error('Check the page margins and font size.');
    const doc = await PDFLib.PDFDocument.create(), font = await doc.embedFont(PDFLib.StandardFonts.Helvetica), maxWidth = w - margin * 2;
    try { font.encodeText(text); } catch { throw Error('The selected standard font cannot encode some characters. Remove unsupported scripts or emoji and try again.'); }
    const lines = [];
    for (const paragraph of text.replace(/\r/g, '').split('\n')) {
      if (!paragraph) { lines.push(''); continue; }
      let line = '';
      for (const word of paragraph.split(/\s+/)) {
        if (!word) continue;
        const candidate = line ? line + ' ' + word : word;
        if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) line = candidate;
        else {
          if (line) lines.push(line);
          if (font.widthOfTextAtSize(word, fontSize) <= maxWidth) line = word;
          else { let piece = ''; for (const ch of word) { if (font.widthOfTextAtSize(piece + ch, fontSize) > maxWidth && piece) { lines.push(piece); piece = ch; } else piece += ch; } line = piece; }
        }
      }
      lines.push(line);
    }
    const lineHeight = fontSize * 1.35, perPage = Math.max(1, Math.floor((hgt - margin * 2) / lineHeight));
    for (let start = 0; start < lines.length; start += perPage) {
      const page = doc.addPage([w, hgt]);
      lines.slice(start, start + perPage).forEach((line, i) => { if (line) page.drawText(line, { x: margin, y: hgt - margin - fontSize - i * lineHeight, size: fontSize, font }); });
    }
    return fileBlob((state.primary ? baseName(state.primary) : 'text') + '-converted.pdf', new Blob([await doc.save()], { type: 'application/pdf' }));
  }
  if (kind === 'crop') {
    const source = await PDFLib.PDFDocument.load(bytes, { updateMetadata: false });
    const sourceView = await viewPdf(bytes), output = await PDFLib.PDFDocument.create();
    const sourcePages = source.getPages();
    try {
      for (let i = 0; i < sourcePages.length; i++) {
        const rect = fields.cropMode.value === 'shared' ? state.sharedCrop : (state.cropRects[i] || { x: 0, y: 0, w: 1, h: 1 });
        if (!rect || rect.w >= 0.999 && rect.h >= 0.999 && rect.x <= 0.001 && rect.y <= 0.001) {
          const [copy] = await output.copyPages(source, [i]); output.addPage(copy); continue;
        }
        if (rect.w < 0.025 || rect.h < 0.025) throw Error('The crop area on page ' + (i + 1) + ' is too small. Enlarge the crop box and try again.');
        setProgress('Permanently cropping page ' + (i + 1) + ' of ' + sourcePages.length + '.');
        const page = await sourceView.getPage(i + 1), unit = page.getViewport({ scale: 1 });
        const scale = Math.min(300 / 72, Math.sqrt(20_000_000 / (unit.width * unit.height)));
        const viewport = page.getViewport({ scale });
        const canvas = document.createElement('canvas'); canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
        const context = canvas.getContext('2d', { alpha: false }); context.fillStyle = '#fff'; context.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: context, viewport, background: '#ffffff' }).promise;
        const sx = Math.max(0, Math.floor(rect.x * canvas.width)), sy = Math.max(0, Math.floor(rect.y * canvas.height));
        const sw = Math.min(canvas.width - sx, Math.ceil(rect.w * canvas.width)), sh = Math.min(canvas.height - sy, Math.ceil(rect.h * canvas.height));
        if (sw < 2 || sh < 2) throw Error('The crop area on page ' + (i + 1) + ' is too small.');
        const cut = document.createElement('canvas'); cut.width = sw; cut.height = sh;
        cut.getContext('2d', { alpha: false }).drawImage(canvas, sx, sy, sw, sh, 0, 0, sw, sh);
        const jpg = new Uint8Array(await (await canvasBlob(cut, 'image/jpeg', 0.96)).arrayBuffer());
        const image = await output.embedJpg(jpg);
        const outPage = output.addPage([unit.width * rect.w, unit.height * rect.h]);
        outPage.drawImage(image, { x: 0, y: 0, width: unit.width * rect.w, height: unit.height * rect.h });
        canvas.width = canvas.height = cut.width = cut.height = 0;
      }
    } finally { await sourceView.destroy(); }
    return fileBlob(baseName(state.primary) + '-cropped.pdf', new Blob([await output.save()], { type: 'application/pdf' }));
  }
  if (kind === 'resize') {
    const source = await PDFLib.PDFDocument.load(bytes, { updateMetadata: false });
    const output = await PDFLib.PDFDocument.create();
    const embedded = await output.embedPages(source.getPages());
    const orientation = fields.orientation.value, fitMode = fields.fit.value, sizeKey = fields.size.value;
    for (let i = 0; i < embedded.length; i++) {
      const item = embedded[i]; let width, height;
      if (sizeKey === 'original') { width = item.width; height = item.height; }
      else { [width, height] = pageSizes[sizeKey]; if (orientation === 'landscape') [width, height] = [height, width]; }
      const scale = (fitMode === 'contain' ? Math.min : Math.max)(width / item.width, height / item.height);
      const drawW = item.width * scale, drawH = item.height * scale, page = output.addPage([width, height]);
      page.drawPage(item, { x: (width - drawW) / 2, y: (height - drawH) / 2, width: drawW, height: drawH });
    }
    return fileBlob(baseName(state.primary) + '-resized.pdf', new Blob([await output.save()], { type: 'application/pdf' }));
  }
  if (kind === 'text') {
    const pdf = await viewPdf(bytes), selected = pageRange(fields.range.value, pdf.numPages), pages = [];
    try {
      for (let n = 1; n <= pdf.numPages; n++) {
        if (!selected.has(n)) continue;
        setProgress('Extracting page ' + n + ' of ' + pdf.numPages + '.');
        const content = await (await pdf.getPage(n)).getTextContent();
        let line = '', text = '';
        for (const item of content.items) {
          if (typeof item.str !== 'string') continue;
          line += item.str;
          if (item.hasEOL) { text += line.trimEnd() + '\n'; line = ''; }
          else if (item.str && !/\s$/.test(item.str)) line += ' ';
        }
        text += line.trimEnd(); pages.push('--- Page ' + n + ' ---\n' + text.trim());
      }
    } finally { await pdf.destroy(); }
    if (!pages.length) throw Error('Choose at least one page to extract.');
    return fileBlob(baseName(state.primary) + '-text.txt', new Blob([pages.join('\n\n') + '\n'], { type: 'text/plain;charset=utf-8' }));
  }
  const pdf = await viewPdf(bytes), selected = pageRange(fields.range.value, pdf.numPages), entries = [];
  const ext = kind === 'jpg' ? 'jpg' : kind;
  const mime = kind === 'jpg' ? 'image/jpeg' : 'image/' + kind;
  const quality = kind === 'jpg' ? 0.9 : undefined;
  const scale = Number(fields.scale.value) || 1.5;
  try {
    let completed = 0;
    for (let n = 1; n <= pdf.numPages; n++) {
      if (!selected.has(n)) continue;
      setProgress('Rendering page ' + n + ' of ' + pdf.numPages + '.');
      const page = await pdf.getPage(n), viewport = page.getViewport({ scale });
      if (viewport.width * viewport.height > 100_000_000) throw Error('The selected scale is too large for this page. Reduce the image scale and try again.');
      const canvas = document.createElement('canvas'); canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
      await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
      const blob = await canvasBlob(canvas, mime, quality), data = new Uint8Array(await blob.arrayBuffer());
      entries.push({ name: baseName(state.primary) + '-page-' + String(n).padStart(3, '0') + '.' + ext, bytes: data });
      canvas.width = canvas.height = 0; completed++;
    }
    if (!completed) throw Error('Choose at least one page to convert.');
  } finally { await pdf.destroy(); }
  const archive = zipStore(entries);
  return fileBlob(baseName(state.primary) + '-' + ext + '.zip', archive);
}

async function loadFiles(files) {
  if (!files.length) return;
  const accepted = kind === 'images' ? [...files].filter(file => /^image\/(jpeg|png|webp)$/.test(file.type) || /\.(jpe?g|png|webp)$/i.test(file.name)) : [...files].slice(0, 1);
  if (!accepted.length) { fail('Choose supported image files (JPG, PNG or WebP).'); return; }
  if (kind !== 'images' && kind !== 'textpdf') {
    const file = accepted[0]; if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') { fail('Please choose a PDF file.'); return; }
    try {
      const data = new Uint8Array(await file.arrayBuffer()); const doc = await PDFLib.PDFDocument.load(data, { updateMetadata: false });
      state.bytes = data; state.primary = file; state.pageCount = doc.getPageCount();
      if (['crop', 'resize'].includes(kind)) {
        if (sourcePdf) await sourcePdf.destroy();
        sourcePdf = await viewPdf(data); state.currentPage = 1;
        if (kind === 'crop') { state.cropRects = Array.from({ length: state.pageCount }, () => fullCrop()); state.sharedCrop = fullCrop(); }
        if (kind === 'resize') {
          const page = await sourcePdf.getPage(1), viewport = page.getViewport({ scale: 1 });
          const widthMm = viewport.width * 25.4 / 72, heightMm = viewport.height * 25.4 / 72;
          const orientation = widthMm > heightMm ? 'landscape' : 'portrait';
          const short = Math.min(widthMm, heightMm), long = Math.max(widthMm, heightMm);
          const standards = [['a4', 'A4', 210, 297], ['a3', 'A3', 297, 420], ['letter', 'US Letter', 215.9, 279.4], ['legal', 'US Legal', 215.9, 355.6]];
          const match = standards.find(([, , w, h]) => Math.abs(short - w) <= 3 && Math.abs(long - h) <= 3);
          fields.size.value = match?.[0] || 'original'; fields.orientation.value = orientation;
          resizeDetected.textContent = 'Detected first page: ' + widthMm.toFixed(0) + ' × ' + heightMm.toFixed(0) + ' mm' +
            (match ? ' (' + match[1] + ', ' + orientation + ').' : ' (custom size, ' + orientation + ').') +
            ' The PDF may contain mixed page sizes.';
        }
      }
    }
    catch (error) { fail('This PDF could not be opened. If it is password protected, unlock it first. ' + error.message); return; }
  } else if (kind === 'textpdf') {
    if (!/\.txt$/i.test(accepted[0].name) && accepted[0].type !== 'text/plain') { fail('Choose a .txt file, or type or paste your text.'); return; }
    fields.text.value = await accepted[0].text(); state.primary = accepted[0]; state.bytes = null;
  } else if (kind === 'images') { state.files = accepted; state.primary = accepted[0]; }
  const label = kind === 'images' ? state.files.length + (state.files.length === 1 ? ' image' : ' images') : state.primary.name;
  info.replaceChildren(h('strong', { text: label }), h('span', { text: ' · ' + sizeText(accepted.reduce((n, file) => n + file.size, 0)) }),
    h('label', { class: 'link-button' }, 'Change file', h('input', { type: 'file', accept: config.accept, multiple: config.multiple || false, hidden: true, onchange: event => loadFiles([...event.target.files]) })));
  info.hidden = options.hidden = run.hidden = workspace.hidden = false; drop.hidden = true; done.hidden = true;
  root.classList.add('has-job-file'); document.body.classList.remove('qdot-job-complete'); document.body.classList.add('has-files'); setStatus('');
  if (kind === 'crop') renderCropPreview();
  if (kind === 'resize') scheduleResizePreview();
}
pick.onchange = () => loadFiles([...pick.files]);
for (const name of ['dragover', 'dragenter']) document.addEventListener(name, event => { if (event.dataTransfer?.types.includes('Files')) event.preventDefault(); });
document.addEventListener('drop', event => { if (!event.dataTransfer?.files.length) return; event.preventDefault(); if (run.disabled || !done.hidden) return; loadFiles([...event.dataTransfer.files]); });

if (kind === 'crop') setupCropInteraction();
if (kind === 'resize') {
  options.querySelectorAll('input,select').forEach(control => { control.addEventListener('input', scheduleResizePreview); control.addEventListener('change', scheduleResizePreview); });
  previewPrevious.onclick = () => { if (state.currentPage > 1) { state.currentPage--; scheduleResizePreview(); } };
  previewNext.onclick = () => { if (state.currentPage < state.pageCount) { state.currentPage++; scheduleResizePreview(); } };
}
let outputUrl;
options.onsubmit = async event => {
  event.preventDefault(); run.disabled = true; done.hidden = true;
  try {
    if (kind !== 'textpdf' && !state.primary) throw Error(kind === 'images' ? 'Choose one or more images first.' : 'Choose a file first.');
    if (kind === 'images' && !state.files.length) throw Error('Choose one or more images first.');
    setStatus('Working.'); const result = await process(window.PDFLib, state.bytes, setStatus);
    if (outputUrl) URL.revokeObjectURL(outputUrl);
    const url = outputUrl = URL.createObjectURL(result.blob), ext = result.name.split('.').pop();
    const preview = ext === 'pdf' ? h('div', { class: 'finish-preview-strip' }) : h('p', { class: 'fnote', text: ext === 'zip' ? 'The ZIP contains one image file for each selected page.' : 'Extracted text is ready to download.' });
    const previewInfo = ext === 'pdf' ? h('p', { class: 'finish-preview-info', text: 'Preparing page previews…' }) : document.createTextNode('');
    donePreviewObserver?.disconnect();
    donePreviewObserver = undefined;
    if (doneOutputPdf) { await doneOutputPdf.destroy(); doneOutputPdf = null; }
    done.replaceChildren(h('div', { class: 'tick', text: '✓' }), h('h2', { text: config.ready + '!' }), h('p', { class: 'finish-size', text: sizeText(result.blob.size) }), previewInfo, preview,
      h('div', { class: 'finish-downloads' }, h('a', { class: 'download', href: url, download: result.name, text: 'Download ' + ext.toUpperCase() })),
      h('p', { class: 'done-note', text: 'Your original file was not changed. Processing happened on this device; nothing was uploaded.' }),
      h('button', { type: 'button', class: 'btn btn-secondary', onclick: () => closeJobResult(done, options.querySelector('textarea, select, input, button')) }, 'Change settings'),
      h('a', { class: 'btn btn-primary', href: 'index.html', text: 'Back to all tools' }));
    setStatus(''); openJobResult(done);
    if (ext === 'pdf') try {
      doneOutputPdf = await viewPdf(new Uint8Array(await result.blob.arrayBuffer()));
      previewInfo.textContent = doneOutputPdf.numPages + ' page' + (doneOutputPdf.numPages === 1 ? '' : 's') + ' in this PDF. Scroll horizontally to view every page.';
      await renderDoneThumbnails(doneOutputPdf, preview);
    } catch { preview.remove(); previewInfo.textContent = 'Preview unavailable. You can still download the PDF.'; }
  } catch (error) { fail(error.message || 'Something went wrong.'); }
  finally { run.disabled = false; }
};
pick.disabled = false;
