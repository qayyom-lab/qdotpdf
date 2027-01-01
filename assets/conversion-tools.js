import { beginStageProgress, stageYield, checkStageCancel } from './stage-progress.js?v=141';
// Local conversion tools. PDF.js renders/extracts; pdf-lib creates and adjusts PDFs.
import { thumbnailZoom, resultThumbnailZoom } from './thumbnail-zoom.js';
import { openJobResult, closeJobResult } from './job-result.js';
import * as pdfjs from './vendor/pdf.min.mjs';
import { isFileDrag, emphasizeDrop, paintPdfPage, lazyPaint, showConversionPreview, rangeText } from './conversion-refinements.js?v=stage-1-54j';
import { lookAtPages, cuts } from './crop-check.js?v=stage-1-55';

const vendor = new URL('./vendor/', import.meta.url);
pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdf.worker.min.mjs', vendor).href;
const kind = document.body.dataset.finish;
const root = document.getElementById('finish');
const h = (tag, attrs = {}, ...kids) => {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key === 'svg') node.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + value + '</svg>';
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
  word: { action: 'Convert to Word', ready: 'Word document ready', accept: '.pdf,application/pdf' },
  powerpoint: { action: 'Convert to PowerPoint', ready: 'Presentation ready', accept: '.pdf,application/pdf' },
  excel: { action: 'Convert to Excel', ready: 'Spreadsheet ready', accept: '.pdf,application/pdf' },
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
  if (kind === 'images') return [row(pf('Page size', select('size', [['a4', 'A4'], ['a3', 'A3'], ['letter', 'US Letter'], ['image', 'Match each image']], 'a4')),
    pf('Orientation', select('orientation', [['portrait', 'Portrait'], ['landscape', 'Landscape']], 'portrait')),
    pf('Margin (mm)', input('margin', { type: 'number', min: 0, max: 50, step: 1, value: 10 })))];
  if (['jpg', 'png', 'webp'].includes(kind)) return [row(pf('Image quality / scale', input('scale', { type: 'number', min: 0.5, max: 4, step: 0.25, value: 1.5 }), 'Scale is applied to the PDF page size. JPG quality is set to 90%.'),
    pf('Pages', input('range', { type: 'text', placeholder: 'All pages, or e.g. 1-3, 5' }), 'Leave empty to convert every page.')),
    note('Each page is rendered locally. One page downloads as a single image; several pages come together in one ZIP file. Large PDFs or high scale settings need more device memory.')];
  if (kind === 'text') return [row(pf('Pages', input('range', { type: 'text', placeholder: 'All pages, or e.g. 1-3, 5' }), 'Leave empty to extract every page.')),
    note('This extracts selectable text. Scanned pages without a text layer require OCR, which is not included.')];
  const scans = () => pf('Scanned pages', select('scans', [['read', 'Read them (English)'], ['skip', 'Skip them']], 'read'), 'Only used for pages that are pictures. About 10 to 20 seconds a page.');
  const pages = () => pf('Pages', input('range', { type: 'text', placeholder: 'All pages, or e.g. 1-3, 5' }), 'Leave empty to convert every page.');
  // The visual cards for these settings are in option-cards.js.
  if (kind === 'word') return [row(pages(), pf('Result', select('look', [['exact', 'Exact look'], ['edit', 'Easy to edit']], 'exact')), pf('Pictures', select('pictures', [['yes', 'Keep pictures and logos'], ['no', 'Text and tables only']], 'yes')), scans()),
    note('Exact look keeps every line where it is in the PDF, in text boxes. Easy to edit makes normal paragraphs and tables, best for letters and reports you want to rewrite.')];
  if (kind === 'powerpoint') return [row(pages(), pf('Result', select('look', [['exact', 'Exact look'], ['edit', 'Easy to edit']], 'exact')), pf('Pictures', select('pictures', [['yes', 'Keep pictures and logos'], ['no', 'Leave them out']], 'yes')), scans()),
    note('Exact look keeps every line where it is in the PDF. Easy to edit joins lines into paragraphs, lists and tables. Every page becomes one slide.')];
  if (kind === 'excel') return [row(pages(), pf('What you get', select('content', [['same', 'Same as the PDF'], ['tables', 'Tables only']], 'same')),
    pf('Save as', select('format', [['xlsx', 'Excel (.xlsx)'], ['csv', 'CSV (.csv)']], 'xlsx')),
    pf('Sheets', select('sheets', [['join', 'Join long lists'], ['pages', 'One sheet per page'], ['single', 'All on one sheet']], 'join')),
    pf('Pictures', select('pictures', [['yes', 'Keep pictures and logos'], ['no', 'Leave them out']], 'yes')), scans()),
    note('Same as the PDF keeps the columns, fonts, colours and borders of the page. Tables only gives clean rows for sorting and sums. Check the totals before you rely on the figures.')];
  if (kind === 'textpdf') return [pf('Text', fields.text = h('textarea', { id: 'f-text', rows: 10, placeholder: 'Type or paste text here…', 'aria-label': 'Text to convert' }), 'You can also choose a .txt file above. Western Latin characters are supported.'),
    row(pf('Page size', select('size', [['a4', 'A4'], ['letter', 'US Letter']], 'a4')), pf('Font size (pt)', input('fontSize', { type: 'number', min: 6, max: 48, value: 12 })), pf('Margins (mm)', input('margin', { type: 'number', min: 5, max: 50, value: 20 })))];
  // The cards for these settings, and what they do, are in option-cards.js.
  if (kind === 'crop') return [row(pf('Crop', select('cropMode', [['shared', 'Same crop on all pages'], ['auto', 'Auto-fit content'], ['individual', 'Page by page'], ['pages', 'Selected pages']], 'shared')),
    pf('Auto-fit', select('cropFit', [['same', 'Same size'], ['each', 'Each page']], 'same')), pf('Pages', input('cropPages', { type: 'text', placeholder: 'e.g. 1, 3-4, 8-10', autocomplete: 'off' })),
    pf('Outside part', select('cropSave', [['text', 'Hide, keep text'], ['remove', 'Remove for good']], 'text')), pf('Unit', select('cropUnit', [['mm', 'mm'], ['inch', 'inch']], 'mm')))];
  return [row(pf('Page size', select('size', [['a4', 'A4'], ['a3', 'A3'], ['letter', 'US Letter'], ['legal', 'US Legal'], ['original', 'Keep each page size']], 'original')),
    pf('Orientation', select('orientation', [['portrait', 'Portrait'], ['landscape', 'Landscape']], 'portrait')),
    pf('Content fit', select('fit', [['contain', 'Fit entire page'], ['cover', 'Fill page (edges may be clipped)']], 'contain'))),
    resizeDetected,
    note('“Keep each page size” preserves original dimensions. Choosing A4, A3, Letter or Legal resizes every page; text and vector artwork remain vector-based where supported.')];
};

const live = ['crop', 'resize'].includes(kind); // the page itself is shown beside the settings
const state = { files: [], primary: null, bytes: null, pageCount: 0, currentPage: 1, cropRects: [], sharedCrop: { x: 0, y: 0, w: 1, h: 1 } };
const pick = h('input', { type: 'file', id: 'pick', accept: config.accept, multiple: config.multiple || false, disabled: true });
const drop = h('div', { id: 'drop' }, h('label', { class: 'pick' }, kind === 'images' ? 'Choose images' : kind === 'textpdf' ? 'Choose a text file (optional)' : 'Choose PDF', pick), h('p', { text: 'or drop files here' }));
const info = h('div', { class: 'finish-file conversion-toolbar', hidden: true });
const makeButton = (text, onClick, attrs = {}) => h('button', { type: 'button', class: 'btn btn-secondary', text, onclick: onClick, ...attrs });
const changePick = h('input', { type: 'file', accept: config.accept, multiple: config.multiple || false, hidden: true });
const addPick = h('input', { type: 'file', accept: config.accept, multiple: true, hidden: true });
const thumbTitle = h('h2', { text: live ? 'Pages' : kind === 'images' ? 'Image order' : kind === 'textpdf' ? 'PDF preview' : ['word', 'excel', 'powerpoint'].includes(kind) ? 'Document preview' : 'Page thumbnails' });
const thumbStatus = h('p', { role: 'status' });
const thumbGrid = h('div', { class: live ? 'conversion-strip' : 'conversion-grid', 'aria-label': 'Thumbnails' });
if (thumbGrid.classList.contains('conversion-strip')) thumbGrid.tabIndex = 0;
const thumbPanel = h('section', { class: 'conversion-thumb-panel', hidden: true, 'aria-label': 'Conversion thumbnails' });
const thumbHead = h('div', { class: 'conversion-thumb-head' }, thumbTitle);
const options = h('form', { class: 'finish-form', hidden: true }, ...formContent());
const imageSelection = new Set();
const hasSelectionTools = !!fields.range || kind === 'images';
const rangeMaster = hasSelectionTools ? h('input', { type: 'checkbox', 'aria-label': kind === 'images' ? 'Select all images' : 'Select all pages' }) : null;
const rangeCount = hasSelectionTools ? h('span', { role: 'status', class: 'conversion-selection-count' }) : null;
const rangeClear = hasSelectionTools ? makeButton('Clear', () => {
  setSelectionAll(false);
  rangeMaster.focus();
}, { class: 'conversion-selection-clear' }) : null;
if (rangeMaster) rangeMaster.onchange = () => setSelectionAll(rangeMaster.checked);
function setSelectionAll(selectAll) {
  if (kind === 'images') {
    imageSelection.clear();
    if (selectAll) state.files.forEach(file => imageSelection.add(file));
    syncImageChecks();
    return;
  }
  fields.range.value = selectAll ? '' : 'none';
  syncRangeChecks();
}
thumbPanel.append(thumbHead, thumbStatus, thumbGrid);
const run = h('button', { type: 'submit', class: 'btn btn-primary finish-run', hidden: true }, config.action);
const status = h('p', { id: 'finish-status', role: 'status', 'aria-live': 'polite' });
const done = h('section', { id: 'finish-done', hidden: true });
const previewCanvas = live ? h('canvas', { class: 'live-preview-canvas', 'aria-label': 'Live PDF page preview' }) : null;
const cropSelection = kind === 'crop' ? h('div', { class: 'crop-selection', 'aria-label': 'Crop area' },
  ['nw','n','ne','e','se','s','sw','w'].map(pos => h('span', { class: 'crop-handle crop-handle-' + pos, 'data-handle': pos, 'aria-hidden': true }))) : null;
const cropTogether = kind === 'crop' ? h('canvas', { class: 'crop-together', hidden: true, 'aria-hidden': 'true' }) : null;
const cropShade = kind === 'crop' ? h('div', { class: 'crop-shade', 'aria-hidden': 'true' }) : null;
const previewStage = live ? h('div', { class: kind === 'crop' ? 'live-preview-stage crop-live-stage' : 'live-preview-stage' }, previewCanvas, cropTogether, cropShade, cropSelection) : null;
const previewPageLabel = live ? h('span', { class: 'live-page-label', text: 'Page 1' }) : null;
const stepButton = (label, shape) => live ? h('button', { type: 'button', class: 'live-step', 'aria-label': label, title: label, disabled: true, svg: shape }) : null;
const previewPrevious = stepButton('Previous page', '<path d="M15 5l-7 7 7 7"/>'), previewNext = stepButton('Next page', '<path d="M9 5l7 7-7 7"/>');
const zoomOut = stepButton('Smaller', '<path d="M5 12h14"/>'), zoomIn = stepButton('Larger', '<path d="M5 12h14M12 5v14"/>');
const zoomLabel = live ? h('button', { type: 'button', class: 'live-zoom-label', title: 'Back to 100%', text: '100%' }) : null;
const previewStatus = live ? h('p', { class: 'live-preview-status', role: 'status', 'aria-live': 'polite' }) : null;
// option-cards.js moves these into the settings row.
const resetCrop = kind === 'crop' ? h('button', { type: 'button', class: 'crop-reset', text: 'Reset', title: 'Back to the whole page' }) : null;
const cropReadout = kind === 'crop' ? h('span', { class: 'crop-readout', text: 'Whole page' }) : null;
const CHOOSE_PAGES = 'Crop only these, keep the rest';
const cropPagesNote = kind === 'crop' ? h('small', { class: 'crop-pages-note', 'aria-live': 'polite', text: CHOOSE_PAGES }) : null;
const cropSides = kind === 'crop' ? ['Top', 'Bottom', 'Left', 'Right'].map(side => h('input', { type: 'number', class: 'crop-side', min: 0, step: 'any', inputmode: 'decimal', 'data-side': side, 'aria-label': side + ' margin to cut' })) : [];
const togetherBox = kind === 'crop' ? h('input', { type: 'checkbox' }) : null;
const togetherSwitch = kind === 'crop' ? h('label', { class: 'crop-all', title: 'The other pages show in a light shade behind this one' }, togetherBox, document.createTextNode('All pages together')) : null;
const cropCheck = kind === 'crop' ? h('div', { class: 'crop-check', role: 'status', 'aria-live': 'polite' }) : null;
const previewPanel = live ? h('section', { class: 'live-preview-panel', 'aria-label': 'Live preview' },
  h('div', { class: 'live-preview-nav' }, h('span', { class: 'live-pages' }, previewPrevious, previewPageLabel, previewNext), h('span', { class: 'live-zoom' }, zoomOut, zoomLabel, zoomIn)),
  cropCheck, h('div', { class: 'live-preview-scroll' }, previewStage), cropReadout, resetCrop, togetherSwitch, cropPagesNote, ...cropSides, previewStatus) : null;
const workspace = h('div', { class: live ? 'finish-workspace mark-workspace' : 'finish-workspace' }, options, previewPanel);
workspace.hidden = true;
if (kind === 'textpdf') {
  drop.append(makeButton('Type or paste text', () => {
    showInput();
    fields.text.focus();
  }));
}
options.append(h('div', { class: 'bar' }, run));
if (kind === 'textpdf') thumbHead.append(makeButton('Preview PDF', refreshTextPreview));
if (rangeMaster) {
  thumbHead.prepend(h('div', { class: 'conversion-selection-tools' },
    h('label', { class: 'conversion-master-label' }, rangeMaster, document.createTextNode('Select all')),
    rangeCount, rangeClear));
}
const inputZoomDefault = thumbGrid.classList.contains('conversion-strip') ? 112 : matchMedia('(pointer: coarse)').matches ? 116 : 102;
if (!live) thumbHead.append(thumbnailZoom(thumbGrid, { initial: inputZoomDefault, min: 88 }));
// Stage 1.44: the page HTML already shows a matching drop box so nothing jumps while scripts load; swap it for the live one.
{ const stale = document.getElementById('drop'); const cap = stale?.querySelector('.tool-cap'); if (cap) drop.append(cap); stale?.remove(); }
root.append(drop, info, workspace, thumbPanel, status, done);
if (live) previewPanel.before(thumbPanel);
emphasizeDrop(drop, kind === 'images' ? 'Drop images here' : kind === 'textpdf' ? 'Drop a text file here' : 'Drop PDF here');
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
  if (/^none$/i.test(value)) return selected;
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
async function canvasBlob(canvas, type, quality) {
  const blob = await browserBlob(canvas, type, quality);
  // Stage 1.52: Safari can't make WebP and quietly returns a PNG, so our own encoder makes the WebP there.
  if (type !== 'image/webp' || blob.type === type) return blob;
  const { encodeWebp } = await import('./webp-encode.js?v=stage-1-52');
  return encodeWebp(canvas);
}
function browserBlob(canvas, type, quality) {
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
let sourcePdf, resizeTimer, resizeToken = 0, cropToken = 0, dragCrop, drawNewCrop = true, doneOutputPdf, donePreviewObserver;
let clearThumbnailObserver = () => {}, textPreviewPdf, textPreviewToken = 0, imageStartOrder = [], imagesAppended = false, startSettings = {};
let resultUrls = [], imageUrls = new Map(), working = false, fileToken = 0, thumbEpoch = 0;
/** The typed pages of "Selected pages", with a reason when they cannot be used. */
function chosenPages() {
  const text = fields.cropPages.value.trim();
  if (!text) return { pages: new Set(), problem: 'Type the pages to crop, for example 1, 3-4.' };
  try { return { pages: pageRange(text, state.pageCount), problem: '' }; } catch (error) { return { pages: new Set(), problem: error.message.replace(/^Pages: e/, 'E').replace(/, or leave.*$/, '.') }; }
}
/** Which crop belongs to which page: one box for all (or for the chosen pages), or a box for each page. */
const cropRule = () => {
  const mode = fields.cropMode.value;
  return { mode, own: mode === 'individual' || mode === 'auto' && fields.cropFit.value === 'each', pages: mode === 'pages' ? chosenPages().pages : null };
};
const cropOf = (index, rule = cropRule()) => rule.own ? state.cropRects[index] || fullCrop() : rule.pages && !rule.pages.has(index + 1) ? fullCrop() : state.sharedCrop;
const currentCrop = () => cropOf(state.currentPage - 1);
/** With "Selected pages", a page outside the list stays whole. */
const pageStays = () => fields.cropMode.value === 'pages' && !chosenPages().pages.has(state.currentPage);
const isFull = rect => rect.w > 0.995 && rect.h > 0.995;
let look, lookDone = 0, checkQueued = false;
/** Starts looking at all pages, once for each file. Answers true when every page was looked at. */
function lookAtAll() {
  if (!look) {
    lookDone = 0;
    look = lookAtPages(sourcePdf, cropTogether, number => { lookDone = number; showCheck(); });
  }
  return look.finished;
}
function forgetLook() { look?.stop(); look = undefined; lookDone = 0; if (cropTogether) cropTogether.width = cropTogether.height = 0; }
/** Says which pages lose something with this crop. */
function showCheck() {
  if (checkQueued) return;
  checkQueued = true;
  setTimeout(() => {
    checkQueued = false;
    const rule = cropRule(), oneBox = !rule.own && !rule.pages;
    cropTogether.hidden = !togetherBox.checked || !lookDone || !oneBox;
    (togetherSwitch.closest('.os-set') || togetherSwitch).hidden = !oneBox || state.pageCount < 2;
    const total = state.pageCount, any = look && Array.from({ length: total }, (_, i) => cropOf(i, rule)).some(rect => !isFull(rect));
    const busy = look && lookDone < total ? 'Looking at page ' + (lookDone + 1) + ' of ' + total + '…' : '';
    cropCheck.classList.remove('cut');
    if (!any) { cropCheck.textContent = busy && (togetherBox.checked || autoBusy) ? busy : ''; return; }
    const cut = look.boxes.flatMap((box, i) => cuts(box, cropOf(i, rule)) ? [i + 1] : []);
    if (!cut.length) { cropCheck.textContent = busy || (total > 1 ? 'Nothing is cut on any page.' : 'Nothing is cut.'); return; }
    cropCheck.classList.add('cut');
    if (total === 1) { cropCheck.textContent = 'This crop cuts off some of the content.'; return; }
    const shown = cut.slice(0, 8), parts = [cut.length === total ? 'This crop cuts something on every page:' : cut.length === 1 ? 'This crop cuts something on page' : 'This crop cuts something on pages'];
    for (const number of shown) parts.push(h('button', { type: 'button', text: number, 'aria-label': 'Go to page ' + number, onclick: () => jumpToSourcePage(number) }));
    if (cut.length > shown.length) parts.push('and ' + (cut.length - shown.length) + ' more');
    if (busy) parts.push('· ' + busy);
    cropCheck.replaceChildren(...parts.map(part => typeof part === 'string' ? h('span', { text: part }) : part));
  }, 60);
}
const CLEAR = 3 * 72 / 25.4; // Auto-fit leaves 3 mm around the content
let autoToken = 0, autoBusy = false, autoJob, autoSays = '';
function stopAutoFit() { ++autoToken; autoBusy = false; }
async function autoFit() {
  if (!sourcePdf) return;
  const token = ++autoToken, pdf = sourcePdf, { own } = cropRule();
  autoBusy = true; autoSays = 'Looking for the empty margins…'; sayCrop();
  try {
    const ready = lookAtAll(); showCheck();
    if (!await ready || token !== autoToken || pdf !== sourcePdf) return;
    const roomy = [];
    for (const [i, box] of look.boxes.entries()) {
      if (!box) { roomy.push(null); continue; }
      const { width, height } = (await pdf.getPage(i + 1)).getViewport({ scale: 1 }), dx = CLEAR / width, dy = CLEAR / height;
      const x = Math.max(0, box.x - dx), y = Math.max(0, box.y - dy);
      roomy.push({ x, y, w: Math.min(1, box.x + box.w + dx) - x, h: Math.min(1, box.y + box.h + dy) - y });
    }
    if (token !== autoToken || pdf !== sourcePdf) return;
    const found = roomy.filter(Boolean);
    drawNewCrop = false;
    if (!found.some(rect => !isFull(rect))) {
      state.sharedCrop = fullCrop(); state.cropRects = roomy.map(fullCrop);
      cropChanged(fullCrop());
      autoSays = found.length ? 'No empty margins found: the content reaches the edges of the page.' : 'The pages are empty.';
    } else if (!own) {
      const x = Math.min(...found.map(r => r.x)), y = Math.min(...found.map(r => r.y));
      const rect = { x, y, w: Math.max(...found.map(r => r.x + r.w)) - x, h: Math.max(...found.map(r => r.y + r.h)) - y };
      cropChanged(rect);
      autoSays = isFull(rect) ? 'Together the pages fill the whole sheet. Try “Each page”.' : 'The empty margins are cut, the same on every page. You can still move the edges.';
    } else {
      state.cropRects = roomy.map(rect => rect || fullCrop());
      cropChanged(currentCrop());
      autoSays = 'Every page is cut to its own content. You can still move the edges.';
    }
    sayCrop();
  } finally { if (token === autoToken) { autoBusy = false; showCheck(); } }
}
let ruleBefore = null;
/** Another card was chosen. The crop made so far goes along. */
function cropModeChanged() {
  if (!sourcePdf) return;
  if (fields.cropMode.value === 'pages' && !fields.cropPages.value.trim()) fields.cropPages.value = String(state.currentPage);
  const rule = cropRule(), before = ruleBefore || rule;
  if (rule.own && !before.own) state.cropRects = Array.from({ length: state.pageCount }, (_, i) => ({ ...cropOf(i, before) }));
  if (!rule.own && before.own) {
    const from = rule.pages?.size && !rule.pages.has(state.currentPage) ? Math.min(...rule.pages) : state.currentPage;
    state.sharedCrop = { ...(state.cropRects[from - 1] || fullCrop()) };
  }
  ruleBefore = rule;
  stopAutoFit();
  showCrop();
  if (rule.mode === 'auto') autoJob = autoFit();
}
function cropPagesTyped() {
  if (!sourcePdf || fields.cropMode.value !== 'pages') return;
  ruleBefore = cropRule();
  showCrop();
}
/** Brings the box, the list of pages and the words in line with the chosen card. */
function showCrop() {
  drawCropSelection(); void updateCropReadout(); sayCrop(); showCheck();
  const typed = fields.cropMode.value === 'pages' ? chosenPages() : null, wrong = !!typed?.problem && !!fields.cropPages.value.trim();
  if (wrong) fields.cropPages.setAttribute('aria-invalid', 'true'); else fields.cropPages.removeAttribute('aria-invalid');
  cropPagesNote.classList.toggle('wrong', wrong);
  cropPagesNote.textContent = wrong ? typed.problem : typed?.pages.size ? 'Crop ' + typed.pages.size + ' of ' + state.pageCount + (state.pageCount === 1 ? ' page' : ' pages, keep the rest') : CHOOSE_PAGES;
  for (const card of thumbGrid.children) card.classList.toggle('crop-stays', !!typed && !typed.pages.has(Number(card.dataset.page)));
}
/** A new file, Reset or Start Over: the whole page again. */
function clearCrop() {
  stopAutoFit(); autoSays = '';
  state.sharedCrop = fullCrop(); state.cropRects = Array.from({ length: state.pageCount }, fullCrop);
  drawNewCrop = true; togetherBox.checked = false; ruleBefore = null;
}
/** The four boxes with the width of the part that is cut at each side. */
const cropUnits = () => fields.cropUnit.value === 'inch' ? { points: 72, digits: 2 } : { points: 72 / 25.4, digits: 0 };
let cropPage; // size in points of the page on show
function showSides() {
  if (!cropPage) return;
  const rect = currentCrop(), { points, digits } = cropUnits();
  const cut = { Top: rect.y * cropPage.height, Bottom: (1 - rect.y - rect.h) * cropPage.height, Left: rect.x * cropPage.width, Right: (1 - rect.x - rect.w) * cropPage.width };
  for (const input of cropSides) input.step = digits ? 0.05 : 1; // one press of an arrow
  for (const input of cropSides) if (input !== document.activeElement) input.value = String(Number(Math.max(0, cut[input.dataset.side] / points).toFixed(digits)));
}
function typeSide(input) {
  if (!cropPage || input.value === '' || pageStays()) return;
  stopAutoFit();
  const { points } = cropUnits(), side = input.dataset.side, tall = side === 'Top' || side === 'Bottom';
  const share = Math.max(0, Number(input.value) || 0) * points / (tall ? cropPage.height : cropPage.width), rect = { ...currentCrop() };
  const [at, size] = tall ? ['y', 'h'] : ['x', 'w'], end = rect[at] + rect[size];
  if (side === 'Top' || side === 'Left') { rect[at] = Math.min(share, end - 0.025); rect[size] = end - rect[at]; }
  else rect[size] = Math.max(0.025, 1 - share - rect[at]);
  drawNewCrop = false;
  cropChanged(rect);
}
function cropChanged(rect) {
  const x = Math.max(0, Math.min(1, rect.x)), y = Math.max(0, Math.min(1, rect.y));
  const w = Math.max(0.025, Math.min(1 - x, rect.w)), hgt = Math.max(0.025, Math.min(1 - y, rect.h));
  const fixed = { x, y, w: Math.min(w, 1 - x), h: Math.min(hgt, 1 - y) };
  if (cropRule().own) state.cropRects[state.currentPage - 1] = fixed;
  else state.sharedCrop = fixed;
  drawCropSelection(); updateCropReadout();
  if (!isFull(fixed) && !dragCrop) void lookAtAll();
  showCheck();
}
function drawCropSelection() {
  if (!cropSelection) return;
  const rect = currentCrop();
  cropSelection.style.left = (rect.x * 100) + '%'; cropSelection.style.top = (rect.y * 100) + '%';
  cropSelection.style.width = (rect.w * 100) + '%'; cropSelection.style.height = (rect.h * 100) + '%';
  cropSelection.classList.toggle('crop-full', isFull(rect));
  previewStage.classList.toggle('crop-stays', pageStays());
  const [l, t, r, b] = [rect.x, rect.y, rect.x + rect.w, rect.y + rect.h].map(n => n * 100 + '%');
  cropShade.style.clipPath = `polygon(evenodd,0 0,100% 0,100% 100%,0 100%,0 0,${l} ${t},${r} ${t},${r} ${b},${l} ${b},${l} ${t})`;
}
async function updateCropReadout() {
  if (kind !== 'crop' || !sourcePdf) return;
  const pdf = sourcePdf, number = state.currentPage;
  const page = await pdf.getPage(number), unit = page.getViewport({ scale: 1 }), rect = currentCrop();
  if (pdf !== sourcePdf || number !== state.currentPage) return;
  const { points, digits } = cropUnits(), size = share => (share / points).toFixed(digits);
  cropPage = unit;
  cropReadout.textContent = size(unit.width * rect.w) + ' × ' + size(unit.height * rect.h) + ' ' + fields.cropUnit.value;
  const stays = pageStays();
  resetCrop.disabled = stays || isFull(rect) && fields.cropMode.value !== 'auto';
  for (const input of cropSides) input.disabled = stays;
  showSides();
}
function sayCrop() {
  const mode = fields.cropMode.value, problem = mode === 'pages' && chosenPages().problem;
  previewStatus.textContent = mode === 'shared' ? 'Drag on the page to mark the part to keep. Every page is cropped the same way.'
    : mode === 'auto' ? autoSays
    : mode === 'pages' ? problem || (pageStays() ? 'Page ' + state.currentPage + ' is not in your list, so it stays as it is.' : 'Drag on the page to mark the part to keep. Only the pages you typed are cropped.')
    : 'Drag on the page to mark the part to keep, then go to the next page.';
}
async function renderCropPreview() {
  if (!sourcePdf) return;
  const token = ++cropToken, pdf = sourcePdf, number = state.currentPage;
  const canvas = document.createElement('canvas');
  try {
    const width = previewDots();
    await paintPdfPage(pdf, number, canvas, width, width * 1.5);
    if (token !== cropToken || pdf !== sourcePdf) return;
    commitLiveCanvas(canvas, number, pdf.numPages);
    drawCropSelection();
    await updateCropReadout();
    if (token !== cropToken) return;
    sayCrop();
  } catch (error) { if (token === cropToken) previewStatus.textContent = error.message || 'Preview unavailable.'; }
}
/** Dots across the page picture: sharp on this screen, at the zoom in use. */
const previewDots = () => Math.min(2600, Math.max(620, previewStage.clientWidth) * Math.min(window.devicePixelRatio || 1, 2));
const ZOOMS = [50, 75, 100, 125, 150, 200, 300];
let zoom = 100, sharpenTimer;
function setZoom(value) {
  zoom = value;
  previewStage.style.setProperty('--zoom', zoom / 100);
  zoomLabel.textContent = zoom + '%';
  zoomOut.disabled = zoom === ZOOMS[0]; zoomIn.disabled = zoom === ZOOMS.at(-1);
}
function sharpen() {
  clearTimeout(sharpenTimer);
  sharpenTimer = setTimeout(() => { if (sourcePdf && previewCanvas.width && previewDots() > previewCanvas.width * 1.1) kind === 'crop' ? void renderCropPreview() : scheduleResizePreview(); }, 200);
}
function setupZoom() {
  if (!live) return;
  zoomOut.onclick = () => setZoom(ZOOMS[ZOOMS.indexOf(zoom) - 1]);
  zoomIn.onclick = () => setZoom(ZOOMS[ZOOMS.indexOf(zoom) + 1]);
  zoomLabel.onclick = () => setZoom(100);
  setZoom(100);
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(sharpen).observe(previewStage);
}
function commitLiveCanvas(canvas, number, count) {
  previewStage.style.setProperty('--shape', (canvas.width / canvas.height).toFixed(4));
  previewCanvas.width = canvas.width; previewCanvas.height = canvas.height;
  previewCanvas.getContext('2d').drawImage(canvas, 0, 0);
  previewPageLabel.textContent = 'Page ' + number + ' of ' + count;
  previewPrevious.disabled = number <= 1; previewNext.disabled = number >= count;
  syncCurrentPage();
}
/** The page on show as a PDF of its own, so a changed setting does not rebuild the whole document for the preview. */
let single = {};
function singlePage(number) {
  if (single.of !== state.bytes || single.number !== number) single = { of: state.bytes, number, bytes: (async (bytes) => {
    const [source, doc] = await Promise.all([window.PDFLib.PDFDocument.load(bytes, { updateMetadata: false }), window.PDFLib.PDFDocument.create()]);
    doc.addPage((await doc.copyPages(source, [number - 1]))[0]);
    return doc.save();
  })(state.bytes) };
  return single.bytes;
}
async function renderResizePreview() {
  if (!state.bytes) return;
  const token = ++resizeToken, number = state.currentPage;
  let doc;
  try {
    const one = await singlePage(number);
    if (token !== resizeToken) return;
    const result = await process(window.PDFLib, one, () => {});
    if (token !== resizeToken) return;
    doc = await viewPdf(new Uint8Array(await result.blob.arrayBuffer()));
    if (token !== resizeToken) return;
    const canvas = document.createElement('canvas');
    const size = previewDots();
    await paintPdfPage(doc, 1, canvas, size, size * 1.7);
    if (token !== resizeToken) return;
    commitLiveCanvas(canvas, number, state.pageCount);
    previewStatus.textContent = 'The page shows the result as it will be saved.';
  } catch (error) { if (token === resizeToken) previewStatus.textContent = error.message || 'Preview unavailable.'; }
  finally { await doc?.destroy().catch(() => {}); }
}
function scheduleResizePreview() {
  if (kind !== 'resize' || !state.bytes) return;
  ++resizeToken; clearTimeout(resizeTimer); resizeTimer = setTimeout(renderResizePreview, 140);
}
function setupCropInteraction() {
  if (kind !== 'crop') return;
  const clamp = n => Math.max(0, Math.min(1, n));
  previewStage.addEventListener('pointerdown', event => {
    if (pageStays()) return;
    stopAutoFit();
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
  const end = () => { if (dragCrop) cropChanged(dragCrop.latest); if (dragCrop && !isFull(currentCrop())) void lookAtAll(); dragCrop = null; showCheck(); };
  previewStage.addEventListener('pointerup', end); previewStage.addEventListener('pointercancel', end);
  resetCrop.onclick = () => {
    if (fields.cropMode.value === 'auto') { autoJob = autoFit(); return; } // back to the margins that were found
    drawNewCrop = true; cropChanged(fullCrop()); sayCrop();
  };
  fields.cropMode.addEventListener('change', cropModeChanged);
  fields.cropFit.addEventListener('change', () => { if (fields.cropMode.value === 'auto') cropModeChanged(); });
  fields.cropPages.addEventListener('input', cropPagesTyped);
  fields.cropPages.addEventListener('change', () => { // done typing: show a page that is cropped
    const { pages } = chosenPages();
    if (sourcePdf && fields.cropMode.value === 'pages' && pages.size && !pages.has(state.currentPage)) jumpToSourcePage(Math.min(...pages));
  });
  options.noValidate = true; // a typed margin need not fit the step of the arrows
  fields.cropUnit.addEventListener('change', () => void updateCropReadout());
  togetherBox.onchange = () => { if (togetherBox.checked && sourcePdf) void lookAtAll(); showCheck(); };
  for (const input of [...cropSides, fields.cropPages]) {
    if (input !== fields.cropPages) { input.addEventListener('input', () => typeSide(input)); input.addEventListener('blur', () => setTimeout(showSides)); }
    input.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); input.blur(); } }); // Enter takes what was typed, it does not start the job
  }
  previewPrevious.onclick = () => { if (state.currentPage > 1) { state.currentPage--; drawNewCrop = false; renderCropPreview(); } };
  previewNext.onclick = () => { if (state.currentPage < state.pageCount) { state.currentPage++; drawNewCrop = false; renderCropPreview(); } };
}

async function process(PDFLib, bytes, setProgress, job) {
  const step = async (label, done, total) => {
    setProgress(label);
    job?.set(label, done, total);
    await stageYield();
    checkStageCancel(job);
  };
  if (kind === 'images') {
    const files = state.files.filter(file => imageSelection.has(file));
    if (!files.length) throw Error('Choose at least one image to convert.');
    const doc = await PDFLib.PDFDocument.create(), margin = mm(fields.margin.value), orientation = fields.orientation.value;
    for (let i = 0; i < files.length; i++) {
      await step('Adding image ' + (i + 1) + ' of ' + files.length + '…', i, files.length);
      const canvas = await imageCanvas(files[i]);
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
    return fileBlob('converted_' + baseName(state.primary || files[0]) + '.pdf', new Blob([await doc.save()], { type: 'application/pdf' }));
  }
  if (kind === 'textpdf') {
    const text = fields.text.value;
    if (!text.trim()) throw Error('Type text or choose a text file first.');
    const [w, hgt] = pageSizes[fields.size.value], margin = mm(fields.margin.value), fontSize = Number(fields.fontSize.value) || 12;
    if (margin * 2 >= Math.min(w, hgt) || fontSize < 6 || fontSize > 48) throw Error('Check the page margins and font size.');
    const doc = await PDFLib.PDFDocument.create(), font = await doc.embedFont(PDFLib.StandardFonts.Helvetica), maxWidth = w - margin * 2;
    try { font.encodeText(text.replace(/[\r\n\t]/g, ' ')); } catch { throw Error('The selected standard font cannot encode some characters. Remove unsupported scripts or emoji and try again.'); }
    const lines = [];
    let paragraphsSeen = 0;
    for (const paragraph of text.replace(/\r/g, '').split('\n')) {
      if (++paragraphsSeen % 24 === 0) { await stageYield(); checkStageCancel(job); }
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
      const currentPage = Math.floor(start / perPage), total = Math.ceil(lines.length / perPage);
      await step('Writing page ' + (currentPage + 1) + ' of ' + total + '…', currentPage, total);
      const page = doc.addPage([w, hgt]);
      lines.slice(start, start + perPage).forEach((line, i) => { if (line) page.drawText(line, { x: margin, y: hgt - margin - fontSize - i * lineHeight, size: fontSize, font }); });
    }
    return fileBlob('converted_' + (state.primary ? baseName(state.primary) : 'text') + '.pdf', new Blob([await doc.save()], { type: 'application/pdf' }));
  }
  if (kind === 'crop') {
    if (fields.cropMode.value === 'pages' && chosenPages().problem) throw Error(chosenPages().problem);
    if (autoBusy) { await step('Looking for the empty margins…', 0, state.pageCount); await autoJob; checkStageCancel(job); }
  }
  if (kind === 'crop' && fields.cropSave.value === 'text') {
    // The pages keep their text, links and pictures: only the visible part becomes smaller.
    const source = await PDFLib.PDFDocument.load(bytes, { updateMetadata: false }), sourceView = await viewPdf(bytes);
    try {
      for (const [i, page] of source.getPages().entries()) {
        if (i % 20 === 0) await step('Cropping page ' + (i + 1) + ' of ' + state.pageCount + '…', i, state.pageCount);
        const rect = cropOf(i);
        if (rect.w >= 0.999 && rect.h >= 0.999) continue;
        const view = (await sourceView.getPage(i + 1)).getViewport({ scale: 1 }); // knows about turned and already cropped pages
        const [ax, ay] = view.convertToPdfPoint(rect.x * view.width, rect.y * view.height), [bx, by] = view.convertToPdfPoint((rect.x + rect.w) * view.width, (rect.y + rect.h) * view.height);
        const box = [Math.min(ax, bx), Math.min(ay, by), Math.abs(bx - ax), Math.abs(by - ay)];
        for (const name of ['TrimBox', 'BleedBox', 'ArtBox']) page.node.delete(PDFLib.PDFName.of(name));
        page.setMediaBox(...box); page.setCropBox(...box); // both, so every program shows the same page
      }
    } finally { await sourceView.destroy(); }
    return fileBlob('cropped_' + baseName(state.primary) + '.pdf', new Blob([await source.save()], { type: 'application/pdf' }));
  }
  if (kind === 'crop') {
    const source = await PDFLib.PDFDocument.load(bytes, { updateMetadata: false });
    const sourceView = await viewPdf(bytes), output = await PDFLib.PDFDocument.create();
    const sourcePages = source.getPages();
    try {
      for (let i = 0; i < sourcePages.length; i++) {
        await step('Cropping page ' + (i + 1) + ' of ' + sourcePages.length + '…', i, sourcePages.length);
        const rect = cropOf(i);
        if (!rect || rect.w >= 0.999 && rect.h >= 0.999 && rect.x <= 0.001 && rect.y <= 0.001) {
          const [copy] = await output.copyPages(source, [i]); output.addPage(copy); continue;
        }
        if (rect.w < 0.025 || rect.h < 0.025) throw Error('The crop area on page ' + (i + 1) + ' is too small. Enlarge the crop box and try again.');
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
    return fileBlob('cropped_' + baseName(state.primary) + '.pdf', new Blob([await output.save()], { type: 'application/pdf' }));
  }
  if (kind === 'resize') {
    const source = await PDFLib.PDFDocument.load(bytes, { updateMetadata: false });
    const output = await PDFLib.PDFDocument.create();
    const embedded = await output.embedPages(source.getPages());
    const orientation = fields.orientation.value, fitMode = fields.fit.value, sizeKey = fields.size.value;
    for (let i = 0; i < embedded.length; i++) {
      await step('Resizing page ' + (i + 1) + ' of ' + embedded.length + '…', i, embedded.length);
      const item = embedded[i]; let width, height;
      if (sizeKey === 'original') { width = item.width; height = item.height; }
      else { [width, height] = pageSizes[sizeKey]; if (orientation === 'landscape') [width, height] = [height, width]; }
      const scale = (fitMode === 'contain' ? Math.min : Math.max)(width / item.width, height / item.height);
      const drawW = item.width * scale, drawH = item.height * scale, page = output.addPage([width, height]);
      page.drawPage(item, { x: (width - drawW) / 2, y: (height - drawH) / 2, width: drawW, height: drawH });
    }
    return fileBlob('resized_' + baseName(state.primary) + '.pdf', new Blob([await output.save()], { type: 'application/pdf' }));
  }
  if (['word', 'excel', 'powerpoint'].includes(kind)) {
    const selected = [...pageRange(fields.range.value, state.pageCount)].sort((a, b) => a - b);
    if (!selected.length) throw Error('Choose at least one page to convert.');
    const [{ readDocument }, files, views] = await Promise.all([import('./office-reader.js?v=stage-1-62b'), import('./office-files.js?v=stage-1-62b'), import('./office-view.js?v=stage-1-61d')]);
    const slides = kind === 'powerpoint' && await Promise.all([import('./slide-reader.js?v=stage-1-62b'), import('./slide-files.js?v=stage-1-62b')]);
    const word = kind === 'word', csv = !word && !slides && fields.format.value === 'csv', same = !word && !slides && !csv && fields.content.value === 'same', pdf = await viewPdf(bytes);
    let doc, source;
    try {
      const more = {
        ocr: fields.scans.value === 'read', signal: job?.signal, source: () => source ||= PDFLib.PDFDocument.load(bytes, { updateMetadata: false }),
        step: (done, total, label) => step(label, done, total)
      };
      doc = slides ? await slides[0].readSlides(pdf, selected, { ...more, easy: fields.look.value === 'edit', pictures: fields.pictures.value === 'yes' }) : await readDocument(pdf, selected, {
        ...more, pictures: fields.pictures.value === 'yes' && (word || same || !csv && 'copy'), running: word, exact: word && fields.look.value === 'exact'
      });
    } finally { await pdf.destroy(); }
    await step(slides ? 'Writing the presentation…' : word ? 'Writing the Word document…' : 'Writing the spreadsheet…', selected.length, selected.length);
    views.clearViews();
    if (slides) doc.pages = doc.slides;
    const skipped = doc.pages.filter(p => p.unread).map(p => p.number), scanned = doc.pages.filter(p => p.scanned && !p.unread).map(p => p.number);
    const list = numbers => (numbers.length === 1 ? 'page ' : 'pages ') + rangeText(new Set(numbers));
    const notes = [];
    const caution = scanned.length ? (scanned.length === 1 ? 'Page ' + scanned[0] + ' is a scan.' : 'Scans: ' + list(scanned) + '.') + ' If a scan is not clear, a few letters or numbers can be read wrongly. Please check names, dates and amounts with the PDF.' : '';
    if (scanned.length) notes.push((fields.pictures.value === 'yes' && !csv && doc.pages.some(p => scanned.includes(p.number) && (p.shots?.length || p.items?.some(i => i.type === 'picture'))) ? 'What could not be read as text, such as handwriting, stamps or Arabic, stays in its place as a picture.' : ''));
    const garbled = slides ? [] : skipped.filter(n => doc.pages.find(p => p.number === n).blocks.some(b => b.type !== 'image'));
    if (slides) {
      if (skipped.length) notes.push('No text could be read on ' + list(skipped) + ', so the page is kept as a picture.' + (fields.scans.value === 'skip' ? ' To read scans, go back and choose “Run OCR”.' : ''));
    } else if (garbled.length) notes.push('Some letters on ' + list(garbled) + ' are not stored properly in this PDF. Go back and choose “Run OCR” to read the page as a picture.');
    else if (skipped.length) notes.push('No text found on ' + list(skipped) + (fields.scans.value === 'skip' ? '. To read scans, go back and choose “Run OCR”.' : '.'));
    if (!slides && doc.pages.every(p => !p.blocks.length && !p.floating?.length)) throw Error(fields.scans.value === 'skip' ? 'These pages have no selectable text. Set “OCR (Scanned)” to “Run OCR” and try again.' : 'No text was found on these pages, so there is nothing to convert.');
    if (slides ? slides[1].slidesHaveArabic(doc) : files.hasArabic(doc)) notes.push('Arabic text: please compare it with the PDF, as single letters can be wrong.');
    const name = 'converted_' + baseName(state.primary);
    if (slides) {
      const blob = await slides[1].makeSlides(doc, baseName(state.primary));
      notes.push('Open it in PowerPoint, Google Slides or LibreOffice. Animations and speaker notes are not stored in a PDF. Fonts you don’t have are replaced with similar ones.');
      return { ...fileBlob(name + '.pptx', blob), caution, notes, part: async i => slides[1].makeSlides({ slides: [doc.slides[i]] }, baseName(state.primary)), wide: doc.slides[0].width > doc.slides[0].height * 1.2, figures: views.viewStrip(slides[1].slideViews(doc, views.pictureUrl)), count: ['Slides', doc.slides.length] };
    }
    if (word) {
      const blob = await files.makeWord(doc, baseName(state.primary));
      notes.push((fields.look.value === 'exact' ? 'Open it in Word or LibreOffice; the text stands in text boxes.' : 'Open it in Word, Google Docs or LibreOffice to edit.') + ' Fonts you don’t have are replaced with similar ones.');
      return { ...fileBlob(name + '.docx', blob), caution, notes, part: async i => files.makeWord({ pages: [doc.pages[i]], running: doc.running, at: i }, baseName(state.primary)), figures: views.viewStrip(views.pageViews(doc)), count: ['Pages', doc.pages.length] };
    }
    const options = { single: csv || fields.sheets.value === 'single', join: fields.sheets.value === 'join' };
    let made = files.makeSheets(doc, same ? { ...options, same } : options);
    if (!same && !made.tables) {
      made = files.makeSheets(doc, csv ? { ...options, everything: true } : { ...options, same: true });
      notes.unshift('No clear table was found, so everything on the page was taken instead.');
    }
    const blob = csv ? files.makeCsv(made.sheets) : await files.makeExcel(made.sheets, baseName(state.primary));
    if (made.dates === 'unsure') notes.push('Dates such as 05/06/2026 are written as text, because this PDF does not show if the day or the month comes first.');
    notes.push('Check the totals before you rely on the figures.');
    const seen = made.sheets[0]?.exact && views.sheetViews(made.sheets);
    return { ...fileBlob(name + (csv ? '.csv' : '.xlsx'), blob), caution, notes, ...(seen ? { figures: views.viewStrip(seen), part: async i => files.makeExcel([seen[i].part()], baseName(state.primary)) } : { quick: files.quickSheets(made.sheets) }), count: made.tables ? ['Tables', made.tables] : ['Sheets', made.sheets.length] };
  }
  if (kind === 'text') {
    const selected = pageRange(fields.range.value, state.pageCount);
    const pdf = await viewPdf(bytes), pages = [];
    try {
      for (let n = 1; n <= pdf.numPages; n++) {
        if (!selected.has(n)) continue;
        await step('Extracting page ' + n + ' of ' + pdf.numPages + '…', pages.length, selected.size);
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
    return fileBlob('extracted_' + baseName(state.primary) + '.txt', new Blob([pages.join('\n\n') + '\n'], { type: 'text/plain;charset=utf-8' }));
  }
  const selected = pageRange(fields.range.value, state.pageCount);
  const pdf = await viewPdf(bytes), entries = [], thumbs = [];
  const ext = kind === 'jpg' ? 'jpg' : kind;
  const mime = kind === 'jpg' ? 'image/jpeg' : 'image/' + kind;
  const quality = kind === 'jpg' ? 0.9 : undefined;
  const scale = Number(fields.scale.value) || 1.5;
  try {
    let completed = 0;
    for (let n = 1; n <= pdf.numPages; n++) {
      if (!selected.has(n)) continue;
      await step('Rendering page ' + n + ' of ' + pdf.numPages + '…', completed, selected.size);
      const page = await pdf.getPage(n), viewport = page.getViewport({ scale });
      if (viewport.width * viewport.height > 100_000_000) throw Error('The selected scale is too large for this page. Reduce the image scale and try again.');
      const canvas = document.createElement('canvas'); canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
      await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
      const blob = await canvasBlob(canvas, mime, quality), data = new Uint8Array(await blob.arrayBuffer());
      entries.push({ name: ext + '_' + baseName(state.primary) + '-page-' + String(n).padStart(3, '0') + '.' + ext, bytes: data });
      const thumb = document.createElement('canvas'), thumbScale = Math.min(160 / canvas.width, 210 / canvas.height, 1);
      thumb.width = Math.max(1, Math.round(canvas.width * thumbScale)); thumb.height = Math.max(1, Math.round(canvas.height * thumbScale));
      thumb.getContext('2d').drawImage(canvas, 0, 0, thumb.width, thumb.height);
      try { thumbs.push({ page: n, blob: await canvasBlob(thumb, 'image/jpeg', .8) }); } catch { /* Preview is optional. */ }
      thumb.width = thumb.height = canvas.width = canvas.height = 0;
      completed++;
    }
    if (!completed) throw Error('Choose at least one page to convert.');
  } finally { await pdf.destroy(); }
  checkStageCancel(job);
  // One page: give the plain image, not a ZIP with one image inside.
  if (entries.length === 1) return { ...fileBlob(entries[0].name, new Blob([entries[0].bytes], { type: mime })), thumbs };
  job?.set('Writing the ZIP file…');
  await stageYield();
  checkStageCancel(job);
  const archive = zipStore(entries);
  return { ...fileBlob(ext + '_' + baseName(state.primary) + '.zip', archive), thumbs };
}

function syncRangeChecks() {
  if (!fields.range || !state.pageCount) return;
  try {
    const selected = pageRange(fields.range.value, state.pageCount);
    fields.range.removeAttribute('aria-invalid');
    for (const box of thumbGrid.querySelectorAll('input[data-page]')) box.checked = selected.has(Number(box.dataset.page));
    rangeMaster.checked = selected.size === state.pageCount;
    rangeMaster.indeterminate = selected.size > 0 && !rangeMaster.checked;
    rangeClear.disabled = !selected.size;
    rangeCount.textContent = selected.size + ' of ' + state.pageCount + ' pages selected';
    thumbStatus.textContent = '';
  } catch (error) {
    fields.range.setAttribute('aria-invalid', 'true');
    rangeClear.disabled = false;
    thumbStatus.textContent = error.message;
  }
}
fields.range?.addEventListener('input', syncRangeChecks);
fields.range?.addEventListener('change', syncRangeChecks);

function syncCurrentPage() {
  if (!live) return;
  for (const card of thumbGrid.children) {
    const current = Number(card.dataset.page) === state.currentPage;
    card.toggleAttribute('data-is-current', current);
    const button = card.querySelector('.conversion-thumb-button');
    if (current) {
      button.setAttribute('aria-current', 'page');
      const box = card.getBoundingClientRect(), list = thumbGrid.getBoundingClientRect(); // only the list moves, never the page
      if (box.top < list.top || box.bottom > list.bottom) thumbGrid.scrollTop += box.top - list.top - (list.height - box.height) / 2;
      if (box.left < list.left || box.right > list.right) thumbGrid.scrollLeft += box.left - list.left - (list.width - box.width) / 2;
    }
    else button.removeAttribute('aria-current');
  }
}

function jumpToSourcePage(number) {
  if (number === state.currentPage) return;
  state.currentPage = number;
  drawNewCrop = false;
  syncCurrentPage();
  if (kind === 'crop') void renderCropPreview();
  else scheduleResizePreview();
}

function pdfThumbCards(pdf, { allowSelection = false, navigate = false } = {}) {
  clearThumbnailObserver();
  thumbGrid.replaceChildren();
  const epoch = ++thumbEpoch;
  const cards = document.createDocumentFragment(), entries = [];
  for (let page = 1; page <= pdf.numPages; page++) {
    const canvas = h('canvas', { width: 0, height: 0, 'aria-hidden': 'true' });
    const inspect = () => {
      const full = h('canvas', { 'aria-label': 'Page ' + page });
      showConversionPreview('Page ' + page, full, () => paintPdfPage(pdf, page, full, 1250, 1550));
    };
    const button = makeButton('', navigate ? () => jumpToSourcePage(page) : inspect, {
      class: 'conversion-thumb-button', 'aria-label': (navigate ? 'Go to page ' : 'Preview page ') + page, ondblclick: navigate ? inspect : undefined
    });
    button.append(canvas);
    const check = allowSelection ? h('input', { type: 'checkbox', 'data-page': page, 'aria-label': 'Include page ' + page }) : null;
    if (check) check.onchange = () => {
      let selected;
      try { selected = pageRange(fields.range.value, state.pageCount); }
      catch { selected = new Set([...thumbGrid.querySelectorAll('input[data-page]:checked')].map(item => Number(item.dataset.page))); }
      if (check.checked) selected.add(page); else selected.delete(page);
      fields.range.value = selected.size === state.pageCount ? '' : selected.size ? rangeText(selected) : 'none';
      syncRangeChecks();
    };
    const chip = allowSelection ? h('label', { class: 'conversion-checkbox' }, check, document.createTextNode('Page ' + page))
      : h('span', { class: 'conversion-caption', text: 'Page ' + page });
    const card = h('article', { class: 'conversion-card', 'data-page': page }, chip, button);
    cards.append(card);
    entries.push({ card, canvas, page });
  }
  thumbGrid.append(cards);
  thumbPanel.hidden = false;
  thumbStatus.textContent = pdf.numPages + (pdf.numPages === 1 ? ' page' : ' pages') + (navigate ? ' · select a thumbnail to jump to that page' : '');
  clearThumbnailObserver = lazyPaint(thumbGrid, pdf, entries, { visible: () => epoch === thumbEpoch });
  if (allowSelection) syncRangeChecks();
  if (navigate) syncCurrentPage();
}

function imageUrl(file) {
  if (!imageUrls.has(file)) imageUrls.set(file, URL.createObjectURL(file));
  return imageUrls.get(file);
}

const imageDragType = 'application/x-qdot-image-order';
let imageDrag;

function startImageDrag(event, card, index) {
  if (working || event.target.closest('.conversion-card-actions, .conversion-checkbox')) { event.preventDefault(); return; }
  stopImageDrag();
  const cards = [...thumbGrid.querySelectorAll(':scope > .conversion-card')];
  const gridRect = thumbGrid.getBoundingClientRect();
  const slots = cards.map(element => {
    const rect = element.getBoundingClientRect();
    return { left: rect.left - gridRect.left, top: rect.top - gridRect.top, width: rect.width, height: rect.height };
  });
  const marker = h('span', { class: 'conversion-insertion-gap', 'aria-hidden': 'true' });
  thumbGrid.append(marker);
  imageDrag = { cards, slots, marker, from: index, target: index };
  const active = imageDrag;
  event.dataTransfer.setData(imageDragType, String(index));
  event.dataTransfer.effectAllowed = 'move';
  // Leave the native drag image intact; hide the source card after its snapshot.
  requestAnimationFrame(() => {
    if (imageDrag !== active) return;
    card.dataset.imageDragSource = '';
    placeImageGap(active.target);
  });
}

function placeImageGap(index) {
  if (!imageDrag) return;
  const slot = imageDrag.slots[index];
  Object.assign(imageDrag.marker.style, {
    left: slot.left + 'px', top: slot.top + 'px', width: slot.width + 'px', height: slot.height + 'px'
  });
  imageDrag.marker.dataset.visible = '';
}

function stopImageDrag() {
  if (!imageDrag) return;
  const { marker, cards } = imageDrag;
  imageDrag = undefined;
  marker.remove();
  for (const card of cards) {
    card.removeAttribute('data-image-drag-source');
    card.removeAttribute('data-image-shift');
    card.style.removeProperty('translate');
  }
}

function hoverImageSlot(event) {
  const drag = imageDrag;
  if (!drag || !Array.from(event.dataTransfer.types).includes(imageDragType)) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = 'move';
  const rect = thumbGrid.getBoundingClientRect();
  const x = event.clientX - rect.left, y = event.clientY - rect.top;
  const dist = slot => Math.max(slot.top - y, y - (slot.top + slot.height), 0) * (rect.width + 1)
    + Math.abs(slot.left + slot.width / 2 - x);
  // Hit-test the original positions, not the shifted cards, to avoid oscillation.
  const target = event.target.closest('.conversion-add-tile') ? drag.slots.length - 1
    : drag.slots.reduce((best, slot, index) => dist(slot) + 6 < dist(drag.slots[best]) ? index : best, drag.target);
  if (target === drag.target) return;
  drag.target = target;
  for (const [index, card] of drag.cards.entries()) {
    if (index === drag.from) continue;
    const destination = drag.from < target && index > drag.from && index <= target ? index - 1
      : drag.from > target && index >= target && index < drag.from ? index + 1 : index;
    const start = drag.slots[index], end = drag.slots[destination];
    if (destination === index && !card.hasAttribute('data-image-shift')) continue;
    card.dataset.imageShift = '';
    card.style.translate = (end.left - start.left) + 'px ' + (end.top - start.top) + 'px';
  }
  placeImageGap(target);
}

if (kind === 'images') {
  thumbGrid.addEventListener('dragover', hoverImageSlot);
  thumbGrid.addEventListener('drop', event => {
    if (!imageDrag || !Array.from(event.dataTransfer.types).includes(imageDragType)) return;
    event.preventDefault(); event.stopPropagation();
    hoverImageSlot(event);
    const { from, target } = imageDrag;
    stopImageDrag();
    moveImage(from, target);
  });
  window.addEventListener('resize', stopImageDrag);
  document.addEventListener('keydown', event => { if (event.key === 'Escape') stopImageDrag(); }, true);
}

function moveImage(from, to, direction) {
  if (working || from === to || from < 0 || to < 0 || from >= state.files.length || to >= state.files.length) return;
  const [image] = state.files.splice(from, 1);
  state.files.splice(to, 0, image);
  renderImageThumbs();
  if (direction) thumbGrid.querySelector('[data-index="' + to + '"] [data-direction="' + direction + '"]')?.focus();
}

function removeImage(index) {
  if (working) return;
  const [removed] = state.files.splice(index, 1);
  imageSelection.delete(removed);
  renderImageThumbs();
  (thumbGrid.querySelector('[data-index="' + index + '"] .conversion-thumb-button') || thumbGrid.querySelector('.conversion-add-tile'))?.focus();
}

function syncImageChecks() {
  const total = state.files.length;
  let selected = 0;
  for (const [index, file] of state.files.entries()) {
    const card = thumbGrid.children[index], include = imageSelection.has(file);
    if (include) selected++;
    card.querySelector('input[data-image-index]').checked = include;
    card.querySelector('[data-output-page]').textContent = include ? 'Page ' + selected : 'Not included';
    card.toggleAttribute('data-image-excluded', !include);
  }
  rangeMaster.checked = total > 0 && selected === total;
  rangeMaster.indeterminate = selected > 0 && selected < total;
  rangeMaster.disabled = !total;
  rangeClear.disabled = !selected;
  rangeCount.textContent = selected + ' of ' + total + ' images selected · ' + selected + (selected === 1 ? ' PDF page' : ' PDF pages');
  thumbStatus.textContent = '';
}
function renderImageThumbs() {
  stopImageDrag();
  clearThumbnailObserver();
  thumbGrid.replaceChildren();
  ++thumbEpoch;
  const present = new Set(state.files);
  for (const [file, url] of imageUrls) {
    if (!present.has(file)) { URL.revokeObjectURL(url); imageUrls.delete(file); }
  }
  for (const [index, file] of state.files.entries()) {
    const src = imageUrl(file);
    const view = () => showConversionPreview(file.name, h('img', { src, alt: file.name }));
    const thumbnail = makeButton('', null, { class: 'conversion-thumb-button', 'aria-label': 'Image ' + (index + 1) + ': ' + file.name, ondblclick: view, onkeydown: event => {
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); view(); }
    } });
    thumbnail.append(h('img', { src, alt: '', loading: 'lazy', draggable: 'false' }));
    thumbnail.draggable = false;
    const actions = h('div', { class: 'conversion-card-actions' },
      makeButton('⌕', view, { 'aria-label': 'Preview image ' + (index + 1) }),
      makeButton('←', () => moveImage(index, index - 1, 'previous'), { 'aria-label': 'Move image ' + (index + 1) + ' earlier', 'data-direction': 'previous', disabled: index === 0 }),
      makeButton('→', () => moveImage(index, index + 1, 'next'), { 'aria-label': 'Move image ' + (index + 1) + ' later', 'data-direction': 'next', disabled: index === state.files.length - 1 }),
      makeButton('×', () => removeImage(index), { 'aria-label': 'Remove image ' + (index + 1) }));
    const check = h('input', { type: 'checkbox', 'data-image-index': index, 'aria-label': 'Include image ' + (index + 1) + ': ' + file.name });
    check.onchange = () => {
      if (check.checked) imageSelection.add(file); else imageSelection.delete(file);
      syncImageChecks();
    };
    const card = h('article', { class: 'conversion-card', draggable: 'true', 'data-index': index },
      h('label', { class: 'conversion-checkbox' }, check, h('span', { 'data-output-page': true })), thumbnail,
      h('span', { class: 'conversion-caption', title: file.name, text: file.name }), actions);
    card.ondragstart = event => startImageDrag(event, card, index);
    card.ondragend = stopImageDrag;
    thumbGrid.append(card);
  }
  const tile = makeButton('', () => addPick.click(), { class: 'conversion-add-tile' });
  tile.innerHTML = '<svg viewBox="0 0 44 44" fill="none" aria-hidden="true"><path d="M8 9a3 3 0 0 1 3-3h12l8 8v6m-8-14v9h8M8 9v24a3 3 0 0 0 3 3h11M5 13a2 2 0 0 0-2 2v21a4 4 0 0 0 4 4h15" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/><circle cx="32" cy="30" r="9" stroke="currentColor" stroke-width="2.1"/><path d="M32 25v10m-5-5h10" stroke="#ed9100" stroke-width="2.3" stroke-linecap="round"/></svg><strong data-conversion-drop-label>Add More Images</strong><small>Click or drop images</small>';
  emphasizeDrop(tile, 'Drop images here');
  tile.addEventListener('drop', event => {
    if (!isFileDrag(event)) return;
    event.preventDefault(); event.stopPropagation();
    if (!working) void loadFiles([...event.dataTransfer.files], true);
  });
  thumbGrid.append(tile);
  thumbPanel.hidden = false;
  const n = state.files.length;
  syncImageChecks();
  run.disabled = !n;
  syncInfo();
}

function releaseTextPreview() {
  ++textPreviewToken;
  const previous = textPreviewPdf; textPreviewPdf = undefined;
  if (previous) void previous.destroy().catch(() => {});
}

async function refreshTextPreview() {
  if (working) return;
  releaseTextPreview();
  clearThumbnailObserver();
  thumbGrid.replaceChildren();
  thumbStatus.textContent = 'Preparing preview…';
  const token = textPreviewToken;
  const job = beginStageProgress('Preparing the text preview…', { cancelAction: () => {} });
  let pdf;
  try {
    const preview = await process(window.PDFLib, null, () => {}, job);
    checkStageCancel(job);
    if (token !== textPreviewToken) return;
    pdf = await viewPdf(new Uint8Array(await preview.blob.arrayBuffer()));
    if (token !== textPreviewToken) { await pdf.destroy(); return; }
    textPreviewPdf = pdf;
    pdfThumbCards(pdf);
  } catch (error) {
    if (token === textPreviewToken) thumbStatus.textContent = job.signal.aborted ? 'Preview canceled.' : error.message;
  } finally { job.end(); }
}

function markTextPreviewStale() {
  if (kind !== 'textpdf') return;
  releaseTextPreview();
  ++thumbEpoch;
  clearThumbnailObserver();
  thumbGrid.replaceChildren();
  thumbStatus.textContent = 'Use Preview PDF to see exactly how this text will paginate.';
}
if (kind === 'textpdf') options.addEventListener('input', markTextPreviewStale);

function syncInfo() {
  const meta = info.querySelector('.conversion-meta');
  if (!meta) return;
  if (kind === 'images') {
    const n = state.files.length;
    meta.textContent = n + (n === 1 ? ' image' : ' images') + (n ? ' · ' + sizeText(state.files.reduce((sum, file) => sum + file.size, 0)) : '');
  } else {
    meta.textContent = state.primary ? state.primary.name + ' · ' + sizeText(state.primary.size) : 'Pasted text';
  }
}

function resetSettings() {
  if (working) return;
  for (const [key, value] of Object.entries(startSettings)) if (key !== 'text') fields[key].value = value;
  if (fields.range) syncRangeChecks();
  if (kind === 'crop') {
    clearCrop(); state.currentPage = 1; showCrop();
    void renderCropPreview();
  }
  if (kind === 'resize') { state.currentPage = 1; scheduleResizePreview(); }
  if (kind === 'images') {
    state.files = [...imageStartOrder];
    imageSelection.clear();
    state.files.forEach(file => imageSelection.add(file));
    renderImageThumbs();
  }
  if (kind === 'textpdf') markTextPreviewStale();
  setStatus('Settings reset. Your input is still loaded.');
}

// Exit and Change file (exit-button.js) ask first when a crop, or images that were added or put in order, would be lost.
addEventListener('qdot-exit', event => {
  const lost = kind === 'crop' ? Array.from({ length: state.pageCount }, (_, i) => cropOf(i)).some(rect => !isFull(rect))
    : kind === 'images' && (imagesAppended || state.files.length !== imageStartOrder.length || state.files.some((file, i) => file !== imageStartOrder[i]));
  if (lost) event.preventDefault();
});
function startOver() {
  if (working) return;
  if (!confirm('Clear this job and start over? Download any results you want to keep first.')) return;
  ++fileToken; ++cropToken; ++resizeToken; ++thumbEpoch;
  clearTimeout(resizeTimer);
  clearThumbnailObserver(); donePreviewObserver?.disconnect(); donePreviewObserver = undefined;
  releaseTextPreview();
  if (sourcePdf) void sourcePdf.destroy().catch(() => {});
  if (doneOutputPdf) void doneOutputPdf.destroy().catch(() => {});
  sourcePdf = doneOutputPdf = undefined;
  for (const url of imageUrls.values()) URL.revokeObjectURL(url);
  imageUrls.clear();
  resultUrls.forEach(URL.revokeObjectURL); resultUrls = [];
  if (outputUrl) URL.revokeObjectURL(outputUrl);
  outputUrl = undefined;
  if (live) setZoom(100);
  Object.assign(state, { files: [], primary: null, bytes: null, pageCount: 0, currentPage: 1, cropRects: [], sharedCrop: fullCrop() });
  imageStartOrder = []; imagesAppended = false;
  imageSelection.clear();
  dragCrop = null; drawNewCrop = true;
  for (const [key, value] of Object.entries(defaultSettings)) fields[key].value = value;
  if (kind === 'crop') { forgetLook(); clearCrop(); showCheck(); }
  fields.range?.removeAttribute('aria-invalid');
  if (previewCanvas) previewCanvas.width = previewCanvas.height = 0;
  thumbGrid.replaceChildren(); thumbPanel.hidden = true;
  info.hidden = options.hidden = run.hidden = workspace.hidden = true;
  run.disabled = false;
  pick.value = changePick.value = addPick.value = '';
  done.replaceChildren();
  closeJobResult(done);
  drop.hidden = false;
  root.classList.remove('has-job-file'); document.body.classList.remove('has-files');
  setStatus('');
  pick.closest('label')?.focus();
}

function showInput() {
  info.hidden = options.hidden = workspace.hidden = run.hidden = false;
  drop.hidden = true; done.hidden = true;
  root.classList.add('has-job-file'); document.body.classList.remove('qdot-job-complete'); document.body.classList.add('has-files');
  startSettings = Object.fromEntries(Object.entries(fields).map(([key, field]) => [key, field.value]));
  info.replaceChildren(...[h('strong', { class: 'conversion-meta' }),
    makeButton(kind === 'images' ? 'Change images' : 'Change file', () => window.qdotChangeFile(() => changePick.click(), kind === 'images' ? 'images' : 'file')),
    kind === 'images' ? makeButton('+ Add images', () => addPick.click()) : null,
    h('div', { class: 'job-reset-group conversion-reset-group' },
      makeButton('Reset', resetSettings, { 'data-job-reset': true }),
      makeButton('Start Over', startOver, { 'data-job-start-over': true })),
    changePick, addPick].filter(Boolean));
  syncInfo(); setStatus('');
  if (kind === 'textpdf') { thumbPanel.hidden = false; markTextPreviewStale(); }
}

async function loadFiles(files, append = false) {
  if (!files.length || working) return;
  const token = ++fileToken;
  const accepted = kind === 'images' ? [...files].filter(file => /^image\/(jpeg|png|webp)$/.test(file.type) || /\.(jpe?g|png|webp)$/i.test(file.name)) : [...files].slice(0, 1);
  if (!accepted.length) { fail('Choose supported image files (JPG, PNG or WebP).'); return; }
  if (kind !== 'images' && kind !== 'textpdf') {
    const file = accepted[0];
    if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') { fail('Please choose a PDF file.'); return; }
    let pdf;
    const job = beginStageProgress('Opening ' + file.name + '…', { cancelAction: () => {} });
    try {
      await stageYield();
      const data = new Uint8Array(await file.arrayBuffer());
      checkStageCancel(job);
      const doc = await PDFLib.PDFDocument.load(data, { updateMetadata: false, parseSpeed: PDFLib.ParseSpeeds.Fast });
      checkStageCancel(job);
      pdf = await viewPdf(data);
      checkStageCancel(job);
      if (token !== fileToken) { await pdf.destroy(); return; }
      let detected;
      if (kind === 'resize') {
        const page = await pdf.getPage(1), viewport = page.getViewport({ scale: 1 });
        const widthMm = viewport.width * 25.4 / 72, heightMm = viewport.height * 25.4 / 72;
        const orientation = widthMm > heightMm ? 'landscape' : 'portrait';
        const short = Math.min(widthMm, heightMm), long = Math.max(widthMm, heightMm);
        const standards = [['a4', 'A4', 210, 297], ['a3', 'A3', 297, 420], ['letter', 'US Letter', 215.9, 279.4], ['legal', 'Legal', 215.9, 355.6]];
        const match = standards.find(([, , w, h]) => Math.abs(short - w) <= 3 && Math.abs(long - h) <= 3);
        detected = { size: match?.[0] || 'original', orientation,
          description: 'Detected first page: ' + widthMm.toFixed(0) + ' × ' + heightMm.toFixed(0) + ' mm' + (match ? ' (' + match[1] + ', ' + orientation + ').' : ' (custom size, ' + orientation + ').') + ' The PDF may contain mixed page sizes.' };
      }
      if (token !== fileToken) { await pdf.destroy(); return; }
      checkStageCancel(job);
      job.end();
      ++cropToken; ++resizeToken;
      state.bytes = data; state.primary = file; state.pageCount = doc.getPageCount(); state.currentPage = 1;
      clearThumbnailObserver(); ++thumbEpoch;
      const previous = sourcePdf; sourcePdf = pdf;
      if (previous) void previous.destroy().catch(() => {});
      if (fields.range && token === 1) fields.range.value = '';
      if (kind === 'crop') {
        fields.cropMode.value = 'shared'; fields.cropPages.value = ''; // a new file starts whole, with nothing cut
        forgetLook(); clearCrop(); showCrop();
      }
      if (detected) {
        fields.size.value = detected.size; fields.orientation.value = detected.orientation;
        resizeDetected.textContent = detected.description;
      }
      showInput();
      pdfThumbCards(pdf, { allowSelection: !!fields.range, navigate: !!previewPanel });
      if (kind === 'crop') void renderCropPreview();
      if (kind === 'resize') scheduleResizePreview();
    } catch (error) {
      if (pdf && pdf !== sourcePdf) void pdf.destroy().catch(() => {});
      if (token === fileToken) {
        if (job.signal.aborted) setStatus('Open canceled. Your previous selection was kept.');
        else fail('This PDF could not be opened. If it is password protected, unlock it first. ' + error.message);
      }
    } finally { job.end(); }
    return;
  }
  if (kind === 'textpdf') {
    if (!/\.txt$/i.test(accepted[0].name) && accepted[0].type !== 'text/plain') { fail('Choose a .txt file, or type or paste your text.'); return; }
    const job = beginStageProgress('Reading the text file…', { cancelAction: () => {} });
    let text;
    try {
      text = await accepted[0].text();
      checkStageCancel(job);
    } catch (error) {
      if (token === fileToken) setStatus(job.signal.aborted ? 'Open canceled.' : 'The text file could not be read.');
      return;
    } finally { job.end(); }
    if (token !== fileToken) return;
    fields.text.value = text; state.primary = accepted[0]; state.bytes = null;
    showInput(); void refreshTextPreview();
  } else {
    if (append) {
      state.files.push(...accepted); imageStartOrder.push(...accepted); imagesAppended = true;
    } else {
      state.files = accepted; state.primary = accepted[0]; imageStartOrder = [...accepted]; imagesAppended = false;
      imageSelection.clear();
      showInput();
    }
    accepted.forEach(file => imageSelection.add(file));
    renderImageThumbs();
  }
}
const defaultSettings = Object.fromEntries(Object.entries(fields).map(([key, field]) => [key, field.value]));
function pickFiles(input, append = false) {
  const files = [...input.files]; input.value = '';
  void loadFiles(files, append);
}
pick.onchange = () => pickFiles(pick);
changePick.onchange = () => pickFiles(changePick);
addPick.onchange = () => pickFiles(addPick, true);
for (const name of ['dragover', 'dragenter']) document.addEventListener(name, event => { if (isFileDrag(event)) event.preventDefault(); });
document.addEventListener('drop', event => {
  if (!event.dataTransfer?.files.length) return;
  event.preventDefault();
  if (working || !done.hidden) return;
  void loadFiles([...event.dataTransfer.files]);
});

setupZoom();
if (kind === 'crop') setupCropInteraction();
if (kind === 'resize') {
  options.querySelectorAll('input,select').forEach(control => { control.addEventListener('input', scheduleResizePreview); control.addEventListener('change', scheduleResizePreview); });
  previewPrevious.onclick = () => { if (state.currentPage > 1) { state.currentPage--; scheduleResizePreview(); } };
  previewNext.onclick = () => { if (state.currentPage < state.pageCount) { state.currentPage++; scheduleResizePreview(); } };
}
let outputUrl;
options.onsubmit = async event => {
  event.preventDefault();
  if (working) return;
  working = true; run.disabled = true; done.hidden = true;
  workspace.inert = info.inert = thumbPanel.inert = true;
  const job = beginStageProgress('Preparing your download…', { cancelAction: () => {} });
  try {
    if (kind !== 'textpdf' && !state.primary) throw Error(kind === 'images' ? 'Choose one or more images first.' : 'Choose a file first.');
    if (kind === 'images' && !state.files.length) throw Error('Choose one or more images first.');
    setStatus('Working.');
    await stageYield();
    const result = await process(window.PDFLib, state.bytes, setStatus, job);
    checkStageCancel(job);
    job.cancelWith(null);
    if (outputUrl) URL.revokeObjectURL(outputUrl);
    const url = outputUrl = URL.createObjectURL(result.blob), ext = result.name.split('.').pop();
    resultUrls.forEach(URL.revokeObjectURL); resultUrls = [];
    const images = (ext === 'zip' || /^(jpg|png|webp)$/.test(ext)) && result.thumbs?.length;
    const preview = result.quick ? h('div', { class: 'office-look', tabindex: 0, role: 'region', 'aria-label': 'Quick look at the result' }, result.quick) : result.figures ? h('div', { class: 'finish-preview-strip office-strip' + (result.figures.length < 3 ? ' office-few' : result.wide ? ' office-slides' : ''), tabindex: 0 }, ...result.figures) : ext === 'pdf' ? h('div', { class: 'finish-preview-strip' })
      : images ? h('div', { class: 'finish-preview-strip conversion-strip conversion-image-results', tabindex: 0, 'aria-label': 'Scroll horizontally to preview converted images' })
      : document.createTextNode('');
    if (images) {
      for (const entry of result.thumbs) {
        const thumbUrl = URL.createObjectURL(entry.blob); resultUrls.push(thumbUrl);
        preview.append(h('figure', { class: 'conversion-card' }, h('div', { class: 'conversion-thumb-button' }, h('img', { alt: '', src: thumbUrl, loading: 'lazy' })), h('figcaption', { text: 'Page ' + entry.page })));
      }
    }
    const previewZoom = preview.nodeType === 1 && !result.quick && !result.figures ? resultThumbnailZoom(preview, { initial: ext === 'pdf' ? 170 : 112 }) : null;
    if (previewZoom && ext === 'pdf') previewZoom.hidden = true;
    const previewInfo = h('p', { class: 'finish-preview-info', text: result.notes ? result.notes.filter(Boolean).join(' ') : ext === 'pdf' ? 'Preparing page previews…' : ext === 'zip' ? 'The ZIP contains one image for each selected page.' : images ? 'One image, made from page ' + result.thumbs[0].page + '.' : 'Extracted text is ready to download.' });
    donePreviewObserver?.disconnect();
    donePreviewObserver = undefined;
    if (doneOutputPdf) { await doneOutputPdf.destroy(); doneOutputPdf = null; }
    if (result.count) { previewInfo.classList.add('office-notes'); previewInfo.dataset.count = result.count.join('|'); }
    done.qdotPart = result.part ? { href: url, make: result.part } : null; // one page as a file of its own, for the page tiles
    done.qdotSource = ['word', 'excel', 'powerpoint'].includes(kind) ? state.primary : null; // the finish page can go on with the original PDF
    done.replaceChildren(h('div', { class: 'tick', text: '✓' }), h('h2', { text: config.ready + '!' }), h('p', { class: 'finish-size', text: sizeText(result.blob.size) }), ...(result.caution ? [h('p', { class: 'scan-note', text: result.caution })] : []), previewInfo, ...(previewZoom ? [previewZoom] : []), preview,
      h('div', { class: 'finish-downloads' }, h('a', { class: 'download', href: url, download: result.name, text: 'Download ' + ext.toUpperCase() })),
      h('p', { class: 'done-note', text: 'Your original file was not changed. Processing happened on this device; nothing was uploaded.' }),
      h('div', { class: 'conversion-result-actions' },
        makeButton(kind === 'crop' ? '← Back to Crop PDF' : kind === 'resize' ? '← Back to Resize PDF' : '← Back to Conversion', () => closeJobResult(done, options.querySelector('textarea, select, input, button'))),
        h('a', { class: 'btn btn-primary', href: '/', text: 'Back to All Tools' }),
        makeButton('Start Over', startOver, { 'data-job-start-over': true })));
    setStatus(''); openJobResult(done);
    if (ext === 'pdf') try {
      doneOutputPdf = await viewPdf(new Uint8Array(await result.blob.arrayBuffer()));
      previewInfo.textContent = doneOutputPdf.numPages + ' page' + (doneOutputPdf.numPages === 1 ? '' : 's') + ' in this PDF. Scroll horizontally to view every page.';
      await renderDoneThumbnails(doneOutputPdf, preview);
      previewZoom.hidden = false;
    } catch { previewZoom?.remove(); preview.remove(); previewInfo.textContent = 'Preview unavailable. You can still download the PDF.'; }
  } catch (error) {
    if (job.signal.aborted) setStatus('Export canceled. Your input and settings were kept.');
    else fail(error.message || 'Something went wrong.');
  }
  finally { job.end(); working = false; workspace.inert = info.inert = thumbPanel.inert = false; run.disabled = kind === 'images' && !state.files.length; }
};
pick.disabled = false;
