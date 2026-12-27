import { beginStageProgress, stageYield, checkStageCancel } from './stage-progress.js?v=141';
// Page numbers, watermark, compress, protect and unlock. One simple page each: choose a PDF, set options, download.
import { thumbnailZoom, resultThumbnailZoom } from './thumbnail-zoom.js';
import { pageGallery } from './finish-refinements.js?v=stage-1-54i';
import { openJobResult, closeJobResult } from './job-result.js';
import * as pdfjs from './vendor/pdf.min.mjs';
import { icon } from './icons.js?v=stage-1-48';
import { FONT_FAMILIES, fontNameFor, embedPdfFont, previewFontFamily } from './font-catalog.js?v=stage-1-51b';
import { drawPiece, hasRtl, isRtlLine, layoutLine } from './text-layout.js?v=stage-1-51b';
import { protectDocument, unlockDocument, isEncrypted } from './pdf-crypto.js?v=stage-1-55q';
import { protectForm, protectResult, showTick } from './protect-form.js?v=stage-1-55a';

const vendor = new URL('./vendor/', import.meta.url);
pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdf.worker.min.mjs', vendor).href;
const view = (bytes, password) => pdfjs.getDocument({ data: bytes.slice(), password, isEvalSupported: false,
  cMapUrl: new URL('cmaps/', vendor).href, cMapPacked: true, standardFontDataUrl: new URL('standard_fonts/', vendor).href }).promise;

const kind = document.body.dataset.finish;
const root = document.getElementById('finish');
const h = (tag, attrs = {}, ...kids) => {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (key === 'class') node.className = value; else if (key === 'text') node.textContent = value;
    else if (key === 'html') node.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + value + '</svg>';
    else if (key.startsWith('on')) node[key] = value; else if (value !== false && value != null) node.setAttribute(key, value === true ? '' : value);
  }
  node.append(...kids.flat().filter(kid => kid != null));
  return node;
};
const sizeText = bytes => bytes < 1024 * 1024 ? Math.max(1, Math.round(bytes / 1024)) + ' KB' : (bytes / 1048576).toFixed(bytes < 10485760 ? 2 : 1) + ' MB';
const hexRgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
function parseRange(text, count) {
  const wanted = new Set();
  const value = String(text || '').trim();
  if (!value || /^all$/i.test(value)) { for (let i = 1; i <= count; i++) wanted.add(i); return wanted; }
  for (const part of value.split(',')) {
    const match = part.trim().match(/^(\d+)\s*(?:-\s*(\d+))?$/);
    if (!match) throw Error('Pages: use numbers like 1-3, 5, 8-10 (or leave empty for all pages).');
    const from = Number(match[1]), to = Number(match[2] || match[1]);
    if (from < 1 || to < from || to > count) throw Error('Pages must be between 1 and ' + count + '.');
    for (let i = from; i <= to; i++) wanted.add(i);
  }
  return wanted;
}

// ----- form helpers -----
const fields = {};
const pf = (label, control, hint) => h('label', { class: 'ff' }, h('span', { text: label }), control, hint ? h('small', { text: hint }) : null);
const input = (id, attrs) => (fields[id] = h('input', { ...attrs, id: 'f-' + id }));
const select = (id, options, value) => {
  const node = (fields[id] = h('select', { id: 'f-' + id }, options.map(([v, t]) => h('option', { value: v, text: t }))));
  if (value !== undefined) node.value = value;
  return node;
};
const colour = (id, value) => (fields[id] = h('input', { type: 'color', id: 'f-' + id, value }));
const check = (id, label, checked = true) => h('label', { class: 'fcheck' }, (fields[id] = h('input', { type: 'checkbox', id: 'f-' + id, checked })), ' ' + label);
const row = (...items) => h('div', { class: 'frow' }, items);

let protect, unlockTick;
const FONTS = FONT_FAMILIES.map(font => [font, font]);

// ----- used by both the saved PDF and the live preview, so the two always agree -----
const numberSettings = () => ({ size: Number(fields.size.value) || 11, margin: Number(fields.margin.value) || 28, start: Number(fields.start.value) || 1 });
const numberLabel = (number, total) => ({ n: String(number), pn: 'Page ' + number, of: number + ' / ' + total, pof: 'Page ' + number + ' of ' + total })[fields.format.value];
function numberedPages(count) {
  const wanted = parseRange(fields.range.value, count);
  if (fields.skipFirst.checked) wanted.delete(1);
  if (!wanted.size) throw Error('No pages to number.');
  return wanted;
}
/** Where a text starts on a w by h page: distance from the left, and height of its baseline above the bottom. */
const textSpot = (w, h, width, size, margin, position) => [
  position[1] === 'l' ? margin : position[1] === 'r' ? w - margin - width : (w - width) / 2,
  position[0] === 'b' ? margin : h - margin - size * 0.72
];
const watermarkSettings = () => ({
  image: fields.type.value === 'image', tile: fields.where.value === 'tile', angle: Number(fields.angle.value) || 0,
  opacity: Math.min(1, Math.max(0.05, Number(fields.opacity.value) / 100 || 0.25)),
  size: Number(fields.size.value) || 64, share: (Number(fields.imageWidth.value) || 50) / 100
});
/** Centre of every copy of a watermark on a w by h page, measured from the bottom left corner. */
function watermarkSpots(w, h, width, height, tile) {
  if (!tile) {
    const place = field => Math.max(0.03, Math.min(0.97, Number(field.value) || 0.5));
    return [[w * place(fields.wmX), h * (1 - place(fields.wmY))]];
  }
  const spots = [], stepX = Math.max(width, height) * 1.6, stepY = Math.max(width, height) * 1.1;
  for (let cy = stepY / 2; cy < h + stepY; cy += stepY) for (let cx = stepX / 2 + ((Math.round(cy / stepY) % 2) * stepX) / 2; cx < w + stepX; cx += stepX) if (cx < w + width / 2) spots.push([cx, cy]);
  return spots;
}
/** How a phone photo is turned (1 = upright): the number is in the EXIF part of the JPEG. */
function photoTurn(bytes) {
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  try {
    for (let at = 2; data.getUint8(at) === 0xFF && data.getUint8(at + 1) !== 0xDA; at += 2 + data.getUint16(at + 2)) {
      if (data.getUint16(at) !== 0xFFE1 || data.getUint32(at + 4) !== 0x45786966) continue;
      const tiff = at + 10, little = data.getUint16(tiff) === 0x4949, dir = tiff + data.getUint32(tiff + 4, little);
      for (let i = 0; i < data.getUint16(dir, little); i++) if (data.getUint16(dir + 2 + i * 12, little) === 0x0112) return data.getUint16(dir + 10 + i * 12, little);
    }
  } catch { /* cut short or damaged: treat it as upright */ }
  return 1;
}
let pictureFile, pictureReady;
/** The chosen picture, for the PDF (bytes) and for the screen (shown). It is read once per file. */
function watermarkPicture() {
  const file = fields.image.files[0];
  if (!file) return Promise.reject(Error('Choose a picture for the watermark.'));
  if (file === pictureFile) return pictureReady;
  pictureFile = file;
  return pictureReady = (async () => {
    let bytes = new Uint8Array(await file.arrayBuffer());
    const png = /png/i.test(file.type), shown = new Image(), url = URL.createObjectURL(file);
    try { shown.src = url; await shown.decode(); } catch { throw Error('This picture could not be read. Choose a PNG or JPG file.'); } finally { URL.revokeObjectURL(url); }
    if (!png && photoTurn(bytes) > 1) { // a PDF ignores the turn of a phone photo, so it is made upright first
      const canvas = h('canvas', { width: shown.naturalWidth, height: shown.naturalHeight });
      canvas.getContext('2d').drawImage(shown, 0, 0);
      bytes = new Uint8Array(await (await new Promise(done => canvas.toBlob(done, 'image/jpeg', 0.95))).arrayBuffer());
    }
    return { png, bytes, shown };
  })();
}
/** Sets the screen font for a preview. Returns a promise when that font is still loading. */
const fontsAsked = new Set();
function screenFont(ctx, text, size, family, weight) {
  ctx.font = weight + ' ' + size + 'px ' + previewFontFamily(family);
  ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
  ctx.direction = isRtlLine(text) ? 'rtl' : 'ltr';
  if ('fontKerning' in ctx) ctx.fontKerning = hasRtl(text) ? 'auto' : 'none';
  const key = weight + family + (hasRtl(text) ? 'a' : '');
  if (fontsAsked.has(key) || !document.fonts?.load) return null;
  fontsAsked.add(key);
  return document.fonts.load(weight + ' 20px ' + previewFontFamily(family), text).catch(() => {});
}

const config = {
  numbers: {
    action: 'Add page numbers', ready: 'Page numbers added', livePreview: true,
    form: () => [
      row(pf('Position', select('position', [['bc', 'Bottom centre'], ['br', 'Bottom right'], ['bl', 'Bottom left'], ['tc', 'Top centre'], ['tr', 'Top right'], ['tl', 'Top left']], 'bc')),
        pf('Format', select('format', [['n', '1, 2, 3'], ['pn', 'Page 1'], ['of', '1 / 10'], ['pof', 'Page 1 of 10']], 'n'))),
      row(pf('First number', input('start', { type: 'number', value: 1, min: 0, max: 9999 })),
        pf('Font size', input('size', { type: 'number', value: 11, min: 6, max: 48 })),
        pf('Font', select('font', FONTS, 'Helvetica')), pf('Colour', colour('color', '#222222'))),
      row(pf('Pages to number', input('range', { type: 'text', placeholder: 'All pages, or e.g. 2-10' }), 'Leave empty for all pages.'),
        pf('Margin (pt)', input('margin', { type: 'number', value: 28, min: 6, max: 200 }))),
      check('skipFirst', 'Do not number the first page', false)
    ],
    async run(PDFLib, bytes, setStatus, job) {
      const doc = await PDFLib.PDFDocument.load(bytes, { updateMetadata: false, ...(job ? { parseSpeed: PDFLib.ParseSpeeds.Fast } : {}) });
      const count = doc.getPageCount();
      const wanted = numberedPages(count);
      const font = await embedPdfFont(doc, fontNameFor(fields.font.value, 'regular'));
      const { size, margin, start } = numberSettings();
      const [r, g, b] = hexRgb(fields.color.value);
      const total = start + count - 1;
      const pages = doc.getPages();
      let done = 0;
      for (const [index, page] of pages.entries()) {
        if (!wanted.has(index + 1)) continue;
        if (job) {
          job.set('Numbering page ' + (index + 1) + ' of ' + pages.length + '…', done++, wanted.size);
          await stageYield();
          checkStageCancel(job);
        }
        const number = start + index;
        placeText(PDFLib, page, numberLabel(number, total), font, size, margin, fields.position.value, { color: PDFLib.rgb(r, g, b) });
      }
      checkStageCancel(job);
      job?.set('Writing the PDF file…');
      return doc.save();
    },
    // Draws the number of one page on the screen; ctx measures in points from the top left corner of the page.
    paint(ctx, { w, h: ph, number, count, again }) {
      if (!numberedPages(count).has(number)) return { note: 'Page ' + number + ' gets no number with these settings.' };
      const { size, margin, start } = numberSettings();
      const label = numberLabel(start + number - 1, start + count - 1);
      screenFont(ctx, label, size, fields.font.value, 400)?.then(again);
      const [x, y] = textSpot(w, ph, ctx.measureText(label).width, size, margin, fields.position.value);
      ctx.fillStyle = fields.color.value;
      ctx.fillText(label, x, ph - y);
      return {};
    }
  },
  watermark: {
    action: 'Add watermark', ready: 'Watermark added', livePreview: true,
    form: () => [
      row(pf('Watermark type', select('type', [['text', 'Text'], ['image', 'Picture']], 'text'))),
      h('div', { id: 'wm-text' }, row(pf('Text', input('text', { type: 'text', value: 'CONFIDENTIAL', maxlength: 80 })),
        pf('Font', select('font', FONTS, 'Helvetica')), pf('Size', input('size', { type: 'number', value: 64, min: 8, max: 300 })), pf('Colour', colour('color', '#c92a2a'))),
        input('wmX', { type: 'hidden', value: 0.5 }), input('wmY', { type: 'hidden', value: 0.5 })),
      h('p', { class: 'fnote', text: 'In the live preview, drag the text to position it. Use the round handle to rotate it.' }),

      h('div', { id: 'wm-image', hidden: true }, row(pf('Picture (PNG or JPG)', input('image', { type: 'file', accept: 'image/png,image/jpeg' })),
        pf('Width (% of page)', input('imageWidth', { type: 'number', value: 50, min: 5, max: 100 })))),
      row(pf('Position', select('where', [['center', 'Centre'], ['tile', 'Repeated across the page']], 'center')),
        pf('Angle', input('angle', { type: 'number', value: 45, min: -180, max: 180 })), pf('Opacity (%)', input('opacity', { type: 'number', value: 25, min: 5, max: 100, step: 5 }))),
      row(pf('Pages', input('range', { type: 'text', placeholder: 'All pages, or e.g. 1-3, 5' }), 'Leave empty for all pages.'))
    ],
    wire() {
      const sync = () => { const image = fields.type.value === 'image'; document.getElementById('wm-text').hidden = image; document.getElementById('wm-image').hidden = !image; };
      fields.type.onchange = sync;
    },
    async run(PDFLib, bytes, setStatus, job) {
      const doc = await PDFLib.PDFDocument.load(bytes, { updateMetadata: false, ...(job ? { parseSpeed: PDFLib.ParseSpeeds.Fast } : {}) });
      const wanted = parseRange(fields.range.value, doc.getPageCount());
      const { image: useImage, tile, angle, opacity, size, share } = watermarkSettings();
      let words, image;
      if (useImage) {
        const picture = await watermarkPicture();
        image = picture.png ? await doc.embedPng(picture.bytes) : await doc.embedJpg(picture.bytes);
      } else {
        if (!fields.text.value.trim()) throw Error('Type the watermark text.');
        // Stage 1.51: Arabic is written in its own order and font; a missing character uses the wider fallback font.
        const fonts = new Map();
        const get = async name => { if (!fonts.has(name)) fonts.set(name, await embedPdfFont(doc, name)); return fonts.get(name); };
        words = await layoutLine([{ t: fields.text.value, name: fontNameFor(fields.font.value, 'bold') }], get);
      }
      const colourValue = PDFLib.rgb(...hexRgb(fields.color.value));
      let done = 0;
      for (const [index, page] of doc.getPages().entries()) {
        if (!wanted.has(index + 1)) continue;
        if (job) {
          job.set('Adding the watermark to page ' + (index + 1) + ' of ' + doc.getPageCount() + '…', done++, wanted.size);
          await stageYield();
          checkStageCancel(job);
        }
        const { w, h: ph, toRaw } = visibleBox(PDFLib, page);
        let width, height, draw;
        if (useImage) {
          width = w * share; height = width * image.height / image.width;
          draw = (cx, cy) => {
            const { x, y, turn } = toRaw(cx, cy);
            const total = angle + turn, rad = total * Math.PI / 180;
            page.drawImage(image, { x: x - (width / 2) * Math.cos(rad) + (height / 2) * Math.sin(rad), y: y - (width / 2) * Math.sin(rad) - (height / 2) * Math.cos(rad), width, height, rotate: PDFLib.degrees(total), opacity });
          };
        } else {
          width = words.width * size; height = size;
          draw = (cx, cy) => {
            const { x, y, turn } = toRaw(cx, cy);
            const total = angle + turn, rad = total * Math.PI / 180;
            let along = -width / 2;
            for (const piece of words.pieces) {
              drawPiece(page, piece, { x: x + along * Math.cos(rad) + (height * 0.35) * Math.sin(rad), y: y + along * Math.sin(rad) - (height * 0.35) * Math.cos(rad), size, color: colourValue, opacity, rotate: PDFLib.degrees(total) });
              along += piece.width * size;
            }
          };
        }
        for (const [cx, cy] of watermarkSpots(w, ph, width, height, tile)) draw(cx, cy);
      }
      checkStageCancel(job);
      job?.set('Writing the PDF file…');
      return doc.save();
    },
    // Draws the watermark of one page on the screen; ctx measures in points from the top left corner of the page.
    async paint(ctx, { w, h: ph, number, count, again }) {
      const { image, tile, angle, opacity, size, share } = watermarkSettings();
      const wanted = parseRange(fields.range.value, count), text = fields.text.value;
      if (!image && !text.trim()) throw Error('Type the watermark text.');
      const picture = image ? await watermarkPicture() : null;
      if (!wanted.has(number)) return { note: 'Page ' + number + ' gets no watermark with these settings.' };
      let width, height, draw;
      if (image) {
        width = w * share; height = width * picture.shown.naturalHeight / picture.shown.naturalWidth;
        draw = () => ctx.drawImage(picture.shown, -width / 2, -height / 2, width, height);
      } else {
        screenFont(ctx, text, size, fields.font.value, 700)?.then(again);
        width = ctx.measureText(text).width; height = size;
        draw = () => ctx.fillText(text, -width / 2, size * 0.35);
      }
      ctx.globalAlpha = opacity; ctx.fillStyle = fields.color.value;
      for (const [cx, cy] of watermarkSpots(w, ph, width, height, tile)) {
        ctx.save(); ctx.translate(cx, ph - cy); ctx.rotate(-angle * Math.PI / 180); draw(); ctx.restore();
      }
      return tile ? {} : { width, height, angle, note: 'Drag the ' + (image ? 'picture' : 'text') + ' to move it. Drag the round handle to rotate it. The original is unchanged.' };
    }
  },
  compress: {
    action: 'Compress PDF', ready: 'PDF compressed',
    form: () => [
      row(pf('Compression level', select('level', [['low', 'Low'], ['mid', 'Medium'], ['high', 'High']], 'mid'),
        'Low: up to 2500 px, JPEG quality 86%; Medium: up to 1700 px, 70%; High: up to 1100 px, 52%. Pictures that cannot be safely optimized are kept. Text stays selectable.'))
    ],
    async run(PDFLib, bytes, setStatus) {
      const { compressPdf } = await import('./compress-optimizer.js');
      const result = await compressPdf(PDFLib, bytes, fields.level.value, setStatus);
      state.compressDetails = result;
      return result.bytes;
    }
  },
  protect: {
    action: 'Protect PDF', ready: 'PDF protected',
    sidePreview: true,
    form: () => { protect = protectForm({ h, fields, input, select }); return protect.nodes; },
    missing: () => protect.missing(), sync: () => protect.sync(), forget: () => protect.forget(),
    async run(PDFLib, bytes) {
      let doc;
      try { doc = await PDFLib.PDFDocument.load(bytes, { updateMetadata: false }); }
      catch (error) { throw Error(/encrypt/i.test(error.message) ? 'This PDF is already protected. Unlock it first.' : error.message); }
      const values = protect.values();
      const out = await protectDocument(PDFLib, doc, values);
      state.result = protectResult({ h, values, pages: doc.getPageCount() });
      state.pageCount = doc.getPageCount();
      state.lock = page => protectDocument(PDFLib, page, values); // a page downloaded on its own gets the same passwords and limits
      return out;
    }
  },
  unlock: {
    action: 'Unlock PDF', ready: 'PDF unlocked',
    form: () => [
      row(pf('Password', input('password', { type: 'password', autocomplete: 'off', spellcheck: 'false', autocapitalize: 'off' }), 'Leave empty if the file only has editing or printing limits.')),
      (unlockTick = showTick(h, fields.password)).node,
      h('p', { class: 'fnote', text: 'Only use this on files you are allowed to open. The password is checked on your device and never sent anywhere.' })
    ],
    forget() { fields.password.value = ''; unlockTick.show(false); },
    async run(PDFLib, bytes) { return unlockDocument(PDFLib, bytes, fields.password.value); }
  }
}[kind];

// Visible page box: width, height (after the page rotation) and a mapper from visible to raw page coordinates.
function visibleBox(PDFLib, page) {
  // PDF programs show the crop box, as far as it lies on the paper.
  const paper = page.getMediaBox(), crop = page.getCropBox();
  const left = Math.max(paper.x, crop.x), bottom = Math.max(paper.y, crop.y);
  const right = Math.min(paper.x + paper.width, crop.x + crop.width), top = Math.min(paper.y + paper.height, crop.y + crop.height);
  const box = right > left && top > bottom ? { x: left, y: bottom, width: right - left, height: top - bottom } : paper;
  const rotation = ((page.getRotation().angle % 360) + 360) % 360;
  const raw = { w: box.width, h: box.height };
  const swapped = rotation === 90 || rotation === 270;
  const w = swapped ? raw.h : raw.w, h = swapped ? raw.w : raw.h;
  const toRaw = (vx, vy) => {
    let x, y;
    if (rotation === 0) { x = vx; y = vy; } else if (rotation === 90) { x = raw.w - vy; y = vx; }
    else if (rotation === 180) { x = raw.w - vx; y = raw.h - vy; } else { x = vy; y = raw.h - vx; }
    return { x: x + box.x, y: y + box.y, turn: rotation };
  };
  return { w, h, toRaw, rotation };
}
function placeText(PDFLib, page, label, font, size, margin, position, options) {
  const { w, h: ph, toRaw } = visibleBox(PDFLib, page);
  const width = font.widthOfTextAtSize(label, size);
  const { x, y, turn } = toRaw(...textSpot(w, ph, width, size, margin, position));
  // On rotated pages the text is turned too, so the number always reads upright.
  page.drawText(label, { x, y, size, font, rotate: PDFLib.degrees(turn), ...options });
}

// ----- page -----
const state = { file: null, bytes: null, pages: 0 };
let resultUrl;
function build() {
  const pick = h('input', { type: 'file', id: 'pick', accept: '.pdf,application/pdf', disabled: true });
  const drop = h('div', { id: 'drop' }, h('label', { class: 'pick' }, 'Choose PDF', pick), h('p', { text: 'or drop your PDF here' }));
  const info = h('div', { class: 'finish-file', hidden: true });
  const sourceStrip = h('div', { class: 'finish-gallery finish-input-gallery' });
  const sourceStatus = h('p', { text: '' });
  const sourcePanel = config.livePreview ? h('section', { class: 'finish-source-panel', hidden: true, 'aria-label': 'Pages' }, h('h2', { text: 'Pages' }), sourceStatus, sourceStrip)
    : h('section', { class: 'finish-source-panel', hidden: true, 'aria-label': 'Original PDF pages' },
    h('div', { class: 'finish-source-zoom-head' }, h('h2', { text: 'Original pages' }),
      thumbnailZoom(sourceStrip, { initial: matchMedia('(max-width: 760px)').matches ? 86 : 104 })),
    sourceStatus, sourceStrip);
  const controls = h('div', { class: 'finish-job-toolbar', hidden: true, 'aria-label': 'File and settings actions' });
  const changeFile = h('button', { type: 'button', class: 'btn btn-secondary', onclick: () => window.qdotChangeFile(() => pick.click()), text: 'Change file' });
  const reset = h('button', { type: 'button', class: 'btn btn-secondary', 'data-job-reset': '', onclick: resetSettings, text: 'Reset' });
  const restart = h('button', { type: 'button', class: 'btn btn-secondary', 'data-job-start-over': '', onclick: startOver, text: 'Start Over' });
  controls.append(changeFile, h('div', { class: 'job-reset-group' }, reset, restart));
  const options = h('form', { class: 'finish-form', hidden: true }, ...config.form());
  const run = h('button', { type: 'submit', class: 'btn btn-primary finish-run', hidden: true }, config.action);
  const status = h('p', { id: 'finish-status', role: 'status', 'aria-live': 'polite' });
  const done = h('section', { id: 'finish-done', hidden: true });
  const liveCanvas = config.livePreview ? h('canvas', { class: 'live-preview-canvas', 'aria-label': 'Live PDF preview' }) : null;
  const watermarkOverlay = kind === 'watermark' ? h('div', { class: 'watermark-preview-overlay', hidden: true },
    h('div', { class: 'watermark-preview-text', role: 'group', tabindex: 0, 'aria-label': 'Drag to position the watermark; use arrow keys to move it' }),
    h('button', { type: 'button', class: 'watermark-rotate-handle', 'aria-label': 'Drag to rotate the watermark', title: 'Drag to rotate, or tap to turn 5 degrees', text: '↻' })) : null;
  const marksCanvas = config.livePreview ? h('canvas', { class: 'live-preview-marks', 'aria-hidden': 'true' }) : null;
  const liveStage = config.livePreview ? h('div', { class: 'live-preview-stage' }, liveCanvas, marksCanvas, watermarkOverlay) : null;
  const liveStatus = config.livePreview ? h('p', { class: 'live-preview-status', role: 'status', 'aria-live': 'polite', text: 'Choose a PDF to preview.' }) : null;
  const livePageLabel = config.livePreview ? h('span', { class: 'live-page-label', text: 'Page 1' }) : null;
  const small = (label, shape) => config.livePreview ? h('button', { type: 'button', class: 'live-step', 'aria-label': label, title: label, disabled: true, html: shape }) : null;
  const livePrevious = small('Previous page', '<path d="M15 5l-7 7 7 7"/>'), liveNext = small('Next page', '<path d="M9 5l7 7-7 7"/>');
  const zoomOut = small('Smaller', '<path d="M5 12h14"/>'), zoomIn = small('Larger', '<path d="M5 12h14M12 5v14"/>');
  const zoomLabel = config.livePreview ? h('button', { type: 'button', class: 'live-zoom-label', title: 'Back to 100%', text: '100%' }) : null;
  const liveScroll = config.livePreview ? h('div', { class: 'live-preview-scroll' }, liveStage) : null;
  const livePanel = config.livePreview ? h('section', { class: 'live-preview-panel', 'aria-label': 'Live preview' },
    h('div', { class: 'live-preview-nav' }, h('span', { class: 'live-pages' }, livePrevious, livePageLabel, liveNext), h('span', { class: 'live-zoom' }, zoomOut, zoomLabel, zoomIn)), liveScroll, liveStatus) : null;
  // Protect PDF: the settings on the left, the page on the right.
  const side = config.sidePreview ? { canvas: h('canvas', { class: 'live-preview-canvas', role: 'img', 'aria-label': 'Page preview' }), label: h('span', { class: 'live-page-label', 'aria-live': 'polite' }),
    previous: h('button', { type: 'button', class: 'live-step', 'aria-label': 'Previous page', title: 'Previous page', html: '<path d="M15 5l-7 7 7 7"/>' }),
    next: h('button', { type: 'button', class: 'live-step', 'aria-label': 'Next page', title: 'Next page', html: '<path d="M9 5l7 7-7 7"/>' }), note: h('p', { class: 'live-preview-status', role: 'status' }), page: 1, token: 0 } : null;
  const sidePanel = side ? h('section', { class: 'live-preview-panel pp-pages', 'aria-label': 'Your pages' }, h('h2', { text: 'Your pages' }),
    h('div', { class: 'live-preview-nav' }, side.previous, side.label, side.next), side.canvas, side.note) : null;
  async function showSide(number) {
    const pdf = sourcePdf, token = ++side.token;
    if (!pdf) return;
    side.page = number;
    side.label.textContent = 'Page ' + number + ' of ' + pdf.numPages;
    side.previous.disabled = number <= 1; side.next.disabled = number >= pdf.numPages;
    try {
      const page = await pdf.getPage(number), unit = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: Math.min(1600 / Math.max(unit.width, unit.height), 3) });
      const sheet = document.createElement('canvas');
      sheet.width = Math.ceil(viewport.width); sheet.height = Math.ceil(viewport.height);
      await page.render({ canvasContext: sheet.getContext('2d'), viewport }).promise;
      if (token !== side.token || pdf !== sourcePdf) return;
      side.canvas.width = sheet.width; side.canvas.height = sheet.height;
      side.canvas.getContext('2d').drawImage(sheet, 0, 0);
      side.canvas.hidden = false; side.note.textContent = '';
    } catch { if (token === side.token) { side.canvas.hidden = true; side.note.textContent = 'This page has no preview. You can still protect the PDF.'; } }
  }
  if (side) { side.previous.onclick = () => showSide(side.page - 1); side.next.onclick = () => showSide(side.page + 1); }
  const workspace = h('div', { class: side ? 'finish-workspace with-live-preview pp-workspace' : config.livePreview ? 'finish-workspace mark-workspace' : 'finish-workspace' }, options, config.livePreview ? sourcePanel : null, livePanel || sidePanel);
  workspace.hidden = true;
  (options.querySelector('.oc-summary') || options).append(h('div', { class: 'bar' }, run));
  // Stage 1.44: the page HTML already shows a matching drop box so nothing jumps while scripts load; swap it for the live one.
  { const stale = document.getElementById('drop'); const cap = stale?.querySelector('.tool-cap'); if (cap) drop.append(cap); stale?.remove(); }
  root.append(...[drop, info, controls, workspace, status, config.livePreview || side ? null : sourcePanel, done].filter(Boolean));
  config.wire?.();
  const setStatus = text => { status.textContent = text || ''; status.classList.remove('error'); };
  const fail = text => { status.textContent = text; status.classList.add('error'); };
  let livePdf, livePage = 1, shownPage, marksToken = 0, marksQueued = false, watermarkDrag;
  let donePdf, sourcePdf, sourceGallery, resultGallery;
  let loadToken = 0, pageToken = 0, loading = false;
  let outputAccessed = false;
  // Exit and Change file (exit-button.js) ask first when a finished PDF was not downloaded yet.
  addEventListener('qdot-exit', event => { if (resultUrl && !outputAccessed) event.preventDefault(); });
  const defaults = new Map(Object.values(fields).map(control => [control,
    control.type === 'checkbox' ? control.checked : control.value]));
  const settingsDirty = () => [...defaults].some(([control, value]) =>
    (control.type === 'checkbox' ? control.checked : control.value) !== value);
  function resetSettings() {
    if (run.disabled || loading) return;
    for (const [control, value] of defaults) {
      if (control.type === 'checkbox') control.checked = value;
      else control.value = value;
    }
    // Reapply the text/image watermark field visibility and repaint the existing preview.
    fields.type?.dispatchEvent(new Event('change'));
    config.forget?.(); config.sync?.();
    if (state.bytes && config.livePreview) { navigateLive(1); drawMarks(); }
  }
  const safelyDestroy = doc => { if (doc) Promise.resolve(doc.destroy()).catch(() => {}); };
  function closeSource() {
    sourceGallery?.destroy();
    sourceGallery = undefined;
    safelyDestroy(sourcePdf);
    sourcePdf = undefined;
    sourcePanel.hidden = true;
    sourceStatus.textContent = '';
    if (side) { side.token++; side.canvas.hidden = true; side.label.textContent = side.note.textContent = ''; side.previous.disabled = side.next.disabled = true; }
  }
  function closeResult() {
    resultGallery?.destroy();
    resultGallery = undefined;
    safelyDestroy(donePdf);
    donePdf = undefined;
    if (resultUrl) URL.revokeObjectURL(resultUrl);
    resultUrl = undefined;
    outputAccessed = false;
    done.replaceChildren();
  }
  function startOver() {
    if (loading || run.disabled) return;
    const pendingResult = Boolean(resultUrl) && !outputAccessed;
    if ((pendingResult || (done.hidden && settingsDirty())) && !window.confirm('Start over and discard the current ' + (pendingResult ? 'result' : 'settings') + '?')) return;
    loadToken++;
    pageToken++;
    livePdf = shownPage = undefined;
    closeSource();
    closeResult();
    Object.assign(state, { file: null, bytes: null, pages: 0 });
    pick.value = '';
    watermarkDrag = undefined;
    if (watermarkOverlay) watermarkOverlay.hidden = true;
    if (liveCanvas) {
      liveCanvas.width = liveCanvas.height = marksCanvas.width = marksCanvas.height = 1;
      livePage = 1;
      liveStatus.textContent = 'Choose a PDF to preview.';
    }
    resetSettings();
    closeJobResult(done);
    info.replaceChildren();
    info.hidden = options.hidden = controls.hidden = run.hidden = workspace.hidden = true;
    drop.hidden = false;
    root.classList.remove('has-job-file');
    document.body.classList.remove('has-files');
    drop.classList.remove('finish-drag-active'); info.classList.remove('finish-drag-active');
    setStatus('');
    pick.focus({ preventScroll: true });
  }
  async function navigateLive(number) {
    if (!state.bytes) return;
    livePage = number;
    sourceGallery?.choose(number);
    if (!livePdf || shownPage?.number === number) return;
    try { await paintPage(number); }
    catch (error) { if (livePage === number && state.bytes) liveStatus.textContent = error.message || 'Preview unavailable.'; }
  }
  /** Draws the page itself. This happens once per page: a changed setting only redraws the marks on top of it. */
  async function paintPage(number) {
    const pdf = livePdf, token = ++pageToken;
    const page = await pdf.getPage(number);
    if (token !== pageToken || pdf !== livePdf) return;
    const [x1, y1, x2, y2] = page.view, side = page.rotate % 180 !== 0;
    const size = { w: side ? y2 - y1 : x2 - x1, h: side ? x2 - x1 : y2 - y1 };
    // A wide page may take more room than a tall one; both keep their whole height in view where possible.
    const before = liveStage.style.getPropertyValue('--shape');
    liveStage.style.setProperty('--shape', (size.w / size.h).toFixed(4));
    const wide = liveStage.clientWidth;
    if (before) liveStage.style.setProperty('--shape', before); // the old page keeps its shape until the new one is ready
    const unit = page.getViewport({ scale: 1 });
    const scale = dotsFor(wide) / unit.width;
    const viewport = page.getViewport({ scale });
    const buffer = document.createElement('canvas');
    buffer.width = Math.ceil(viewport.width); buffer.height = Math.ceil(viewport.height);
    await page.render({ canvasContext: buffer.getContext('2d'), viewport }).promise;
    if (token !== pageToken || pdf !== livePdf) return;
    liveStage.style.setProperty('--shape', (size.w / size.h).toFixed(4));
    liveCanvas.width = buffer.width; liveCanvas.height = buffer.height;
    liveCanvas.getContext('2d').drawImage(buffer, 0, 0);
    shownPage = { number, ...size, sharp: scale * unit.width };
    livePageLabel.textContent = 'Page ' + number + ' of ' + pdf.numPages;
    livePrevious.disabled = number <= 1; liveNext.disabled = number >= pdf.numPages;
    await paintMarks();
  }
  const dotsFor = wide => Math.min(1600, wide || 560) * Math.min(2, window.devicePixelRatio || 1);
  /** A larger page is drawn again, so it stays sharp. */
  let sharpenTimer;
  function sharpen() {
    clearTimeout(sharpenTimer);
    sharpenTimer = setTimeout(() => { if (shownPage?.number === livePage && dotsFor(liveStage.clientWidth) > shownPage.sharp * 1.1) paintPage(livePage).catch(() => {}); }, 200);
  }
  const ZOOMS = [50, 75, 100, 125, 150, 200, 300];
  let zoom = 100;
  function setZoom(value) {
    zoom = value;
    liveStage.style.setProperty('--zoom', zoom / 100);
    zoomLabel.textContent = zoom + '%';
    zoomOut.disabled = zoom === ZOOMS[0]; zoomIn.disabled = zoom === ZOOMS.at(-1);
    liveScroll.scrollLeft = (liveScroll.scrollWidth - liveScroll.clientWidth) / 2;
  }
  /** At most one redraw per screen frame, however fast a slider or the mouse moves. */
  function drawMarks() {
    if (marksQueued || !shownPage) return;
    marksQueued = true;
    requestAnimationFrame(() => { marksQueued = false; paintMarks(); });
  }
  async function paintMarks() {
    if (!shownPage) return;
    const token = ++marksToken, page = shownPage, width = liveStage.clientWidth;
    if (!width) return;
    const sheet = document.createElement('canvas'), dots = Math.min(2, window.devicePixelRatio || 1), scale = width / page.w;
    sheet.width = Math.round(width * dots); sheet.height = Math.round(page.h * scale * dots);
    const ctx = sheet.getContext('2d');
    ctx.scale(scale * dots, scale * dots);
    let mark = {}, problem;
    try { mark = await config.paint(ctx, { ...page, count: state.pages, again: drawMarks }); }
    catch (error) { problem = error.message || 'Preview is unavailable with these settings.'; }
    if (token !== marksToken || page !== shownPage) return;
    if (marksCanvas.width !== sheet.width) marksCanvas.width = sheet.width;
    if (marksCanvas.height !== sheet.height) marksCanvas.height = sheet.height;
    const marks = marksCanvas.getContext('2d');
    marks.clearRect(0, 0, sheet.width, sheet.height);
    if (!problem) marks.drawImage(sheet, 0, 0);
    placeHandles(problem ? {} : mark, scale);
    const note = problem || mark.note || 'Preview reflects your current settings. The original file is unchanged.';
    if (liveStatus.textContent !== note) liveStatus.textContent = note;
  }
  /** The dashed box and the round handle around a single watermark. */
  function placeHandles(mark, scale) {
    if (!watermarkOverlay) return;
    watermarkOverlay.hidden = !mark.width;
    if (!mark.width) return;
    const text = watermarkOverlay.querySelector('.watermark-preview-text');
    text.style.width = mark.width * scale + 14 + 'px';
    text.style.height = mark.height * scale * (fields.type.value === 'image' ? 1 : 1.1) + 6 + 'px';
    text.style.left = (Number(fields.wmX.value) * 100) + '%';
    text.style.top = (Number(fields.wmY.value) * 100) + '%';
    text.style.transform = 'translate(-50%,-50%) rotate(' + -mark.angle + 'deg)';
    const rotate = watermarkOverlay.querySelector('.watermark-rotate-handle');
    const stage = liveStage.getBoundingClientRect(), bounds = text.getBoundingClientRect();
    const radius = rotate.offsetWidth / 2, gap = 7;
    const limit = (n, min, max) => Math.max(min, Math.min(n, max));
    // Put the handle outside the right edge of the rotated text. If there is
    // no room there, keep it reachable at the preview's right edge.
    const right = bounds.right - stage.left + radius + gap;
    const top = (bounds.top + bounds.bottom) / 2 - stage.top;
    const above = bounds.top - stage.top - radius - gap;
    const below = bounds.bottom - stage.top + radius + gap;
    const edgeY = above >= radius ? above : below;
    rotate.style.left = limit(right, radius, stage.width - radius) + 'px';
    rotate.style.top = limit(right <= stage.width - radius ? top : edgeY, radius, stage.height - radius) + 'px';
  }
  if (watermarkOverlay) {
    const textHandle = watermarkOverlay.querySelector('.watermark-preview-text');
    const rotateHandle = watermarkOverlay.querySelector('.watermark-rotate-handle');
    const clamp = value => Math.max(0.03, Math.min(0.97, value));
    const point = event => { const box = liveStage.getBoundingClientRect(); return { x: clamp((event.clientX - box.left) / box.width), y: clamp((event.clientY - box.top) / box.height) }; };
    const pointerAngle = (event, x, y) => {
      const box = liveStage.getBoundingClientRect();
      return Math.atan2(event.clientY - (box.top + y * box.height), event.clientX - (box.left + x * box.width));
    };
    const begin = (event, mode) => {
      if (event.button !== 0 || watermarkDrag) return;
      event.preventDefault();
      const x = Number(fields.wmX.value), y = Number(fields.wmY.value);
      watermarkDrag = { mode, pointerId: event.pointerId, x, y, angle: Number(fields.angle.value) || 0,
        clientX: event.clientX, clientY: event.clientY, startAngle: pointerAngle(event, x, y) };
      delete rotateHandle.dataset.dragged;
      event.currentTarget.setPointerCapture(event.pointerId);
    };
    textHandle.addEventListener('pointerdown', event => begin(event, 'move'));
    rotateHandle.addEventListener('pointerdown', event => begin(event, 'rotate'));
    liveStage.addEventListener('pointermove', event => {
      const drag = watermarkDrag;
      if (!drag || drag.pointerId !== event.pointerId) return;
      if (drag.mode === 'move') {
        const p = point(event);
        fields.wmX.value = p.x; fields.wmY.value = p.y;
      } else {
        if (!drag.moved && Math.hypot(event.clientX - drag.clientX, event.clientY - drag.clientY) < 3) return;
        drag.moved = true;
        // CSS grows clockwise and PDF angles grow counterclockwise. Use screen
        // pixels (not separately normalized axes) so the handle follows the gesture.
        const angle = drag.angle - (pointerAngle(event, drag.x, drag.y) - drag.startAngle) * 180 / Math.PI;
        fields.angle.value = ((Math.round(angle) + 540) % 360) - 180;
      }
      drawMarks();
    });
    const endWatermarkDrag = event => {
      if (watermarkDrag?.pointerId !== event.pointerId) return;
      if (event.type === 'pointerup' && watermarkDrag.mode === 'rotate' && watermarkDrag.moved) {
        rotateHandle.dataset.dragged = 'true';
      }
      watermarkDrag = null;
    };
    liveStage.addEventListener('pointerup', endWatermarkDrag);
    liveStage.addEventListener('pointercancel', endWatermarkDrag);
    liveStage.addEventListener('lostpointercapture', endWatermarkDrag);
    textHandle.addEventListener('keydown', event => {
      const step = event.shiftKey ? 0.05 : 0.01, delta = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key];
      if (!delta) return;
      event.preventDefault(); fields.wmX.value = clamp(Number(fields.wmX.value) + delta[0]); fields.wmY.value = clamp(Number(fields.wmY.value) + delta[1]); drawMarks();
    });
    rotateHandle.addEventListener('click', event => { if (rotateHandle.dataset.dragged) { delete rotateHandle.dataset.dragged; if (event.detail) return; } fields.angle.value = ((Number(fields.angle.value) || 0) + 5 + 180) % 360 - 180; drawMarks(); });
  }
  if (config.livePreview) {
    options.querySelectorAll('input, select, textarea').forEach(control => {
      control.addEventListener('input', drawMarks);
      control.addEventListener('change', drawMarks);
    });
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => { drawMarks(); sharpen(); }).observe(liveStage);
    zoomOut.onclick = () => setZoom(ZOOMS[ZOOMS.indexOf(zoom) - 1]);
    zoomIn.onclick = () => setZoom(ZOOMS[ZOOMS.indexOf(zoom) + 1]);
    zoomLabel.onclick = () => setZoom(100);
    setZoom(100);
    livePrevious.onclick = () => { if (livePage > 1) navigateLive(livePage - 1); };
    liveNext.onclick = () => { if (livePage < state.pages) navigateLive(livePage + 1); };
  }
  const load = async file => {
    if (!file || run.disabled || loading) return;
    if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') { fail('Please choose a PDF file.'); return; }
    loading = true;
    const token = ++loadToken;
    setStatus('Opening…');
    const job = beginStageProgress('Opening ' + file.name + '…', { cancelAction: () => {} });
    try {
      await stageYield();
      const bytes = new Uint8Array(await file.arrayBuffer());
      checkStageCancel(job);
      const encrypted = await isEncrypted(window.PDFLib, bytes);
      let pageCount = 0;
      if (kind === 'unlock') {
        if (!encrypted) { fail('This PDF is not password protected, so there is nothing to unlock.'); return; }
      } else if (encrypted) { fail(kind === 'protect' ? 'This PDF is already protected. Unlock it first.' : 'This PDF is protected. Unlock it first with the Unlock PDF tool.'); return; }
      else pageCount = (await window.PDFLib.PDFDocument.load(bytes, { updateMetadata: false, parseSpeed: window.PDFLib.ParseSpeeds.Fast })).getPageCount();
      checkStageCancel(job);
      job.end();
      closeSource();
      closeResult();
      closeJobResult(done);
      pageToken++; marksToken++; livePdf = shownPage = undefined;
      if (liveCanvas) { liveCanvas.width = liveCanvas.height = marksCanvas.width = marksCanvas.height = 1; watermarkOverlay && (watermarkOverlay.hidden = true); }
      config.forget?.();
      Object.assign(state, { file, bytes, pages: pageCount });
      info.replaceChildren(h('strong', { text: file.name }), h('span', { text: ' · ' + (state.pages ? state.pages + (state.pages === 1 ? ' page · ' : ' pages · ') : '') + sizeText(bytes.length) }));
      info.hidden = options.hidden = controls.hidden = run.hidden = workspace.hidden = false;
      drop.hidden = true;
      root.classList.add('has-job-file'); document.body.classList.add('has-files'); setStatus('');
      if (config.livePreview) { livePage = 1; setZoom(100); liveStatus.textContent = 'Opening the preview…'; }
      if (side) {
        side.note.textContent = 'Opening the preview…';
        view(bytes).then(doc => {
          if (loadToken !== token || state.file !== file) { safelyDestroy(doc); return; }
          sourcePdf = doc;
          showSide(1);
        }).catch(() => { if (loadToken === token) side.note.textContent = 'Preview unavailable. You can still protect the PDF.'; });
      } else if (kind !== 'unlock') {
        sourcePanel.hidden = false;
        sourceStatus.textContent = config.livePreview ? '' : 'Loading original pages…';
        view(bytes).then(doc => {
          if (loadToken !== token || state.file !== file) { safelyDestroy(doc); return; }
          sourcePdf = doc;
          sourceStatus.textContent = config.livePreview ? '' : 'Select a thumbnail to enlarge it.';
          sourceGallery = pageGallery({ pdf: doc, strip: sourceStrip, h, jump: config.livePreview ? navigateLive : undefined });
          sourceGallery.choose(livePage);
          if (config.livePreview) { livePdf = doc; navigateLive(livePage); }
        }).catch(() => {
          if (config.livePreview && loadToken === token) liveStatus.textContent = 'Preview unavailable. You can still use this tool.';
          if (loadToken === token && state.file === file) sourceStatus.textContent = 'Page previews are unavailable. You can still use this tool.';
        });
      }
    } catch (error) {
      if (job.signal.aborted) setStatus('Open canceled. Your previous PDF was kept.');
      else fail('This file could not be opened: ' + error.message);
    } finally { job.end(); loading = false; }
  };
  pick.onchange = () => { const file = pick.files[0]; pick.value = ''; load(file); };
  const highlightDrop = active => {
    [drop, info].forEach(zone => zone.classList.toggle('finish-drag-active', active));
  };
  const hasFiles = event => event.dataTransfer?.types.includes('Files');
  for (const name of ['dragover', 'dragenter']) document.addEventListener(name, event => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    if (!done.hidden || run.disabled || loading) return;
    event.dataTransfer.dropEffect = 'copy';
    highlightDrop(true);
  });
  document.addEventListener('dragleave', event => { if (!event.relatedTarget) highlightDrop(false); });
  document.addEventListener('dragend', () => highlightDrop(false));
  document.addEventListener('drop', event => {
    highlightDrop(false);
    if (!event.dataTransfer?.files.length) return;
    event.preventDefault();
    if (run.disabled || loading || !done.hidden) return;
    load(event.dataTransfer.files[0]);
  });
  options.onsubmit = async event => {
    event.preventDefault();
    if (loading || run.disabled || !state.bytes || config.missing?.()) return;
    run.disabled = true; done.hidden = true;
    workspace.inert = controls.inert = true;
    const job = kind === 'compress' ? null : beginStageProgress('Preparing your PDF…', {
      cancelAction: ['numbers', 'watermark'].includes(kind) ? () => {} : null
    });
    try {
      setStatus('Working…');
      await stageYield();
      const out = await config.run(window.PDFLib, state.bytes, setStatus, job);
      checkStageCancel(job);
      job?.cancelWith(null);
      job?.set('Preparing the result preview…');
      await showResult(out);
      setStatus('');
    } catch (error) {
      if (error.name === 'AbortError') setStatus('Canceled. Your PDF is still loaded.');
      else fail(error.message || 'Something went wrong.');
    } finally { job?.end(); workspace.inert = controls.inert = false; run.disabled = false; }
  };
  async function showResult(out) {
    closeResult();
    resultUrl = URL.createObjectURL(new Blob([out], { type: 'application/pdf' }));
    const own = done.qdotResult = kind === 'protect' ? state.result : null; // Protect says what the file allows, and shows no page of a locked file
    done.qdotPages = own && !own.locked ? { href: resultUrl, bytes: state.bytes, finish: state.lock } : null;
    const base = state.file.name.replace(/\.pdf$/i, '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_');
    const prefix = { numbers: 'numbered', watermark: 'watermarked', compress: 'compressed', protect: 'protected', unlock: 'unlocked' }[kind];
    const toolName = { numbers: 'Add Page Numbers to PDF', watermark: 'Watermark PDF', compress: 'Compress PDF', protect: 'Protect PDF', unlock: 'Unlock PDF' }[kind];
    const kept = kind === 'compress' && state.compressDetails?.original;
    const download = h('a', { class: 'download', href: resultUrl, download: kept ? base + '.pdf' : prefix + '_' + base + '.pdf', text: kept ? 'Download Original PDF' : 'Download PDF' });
    download.addEventListener('click', () => { outputAccessed = true; });
    const preview = h('div', { class: 'finish-preview-strip finish-gallery' });
    const previewZoom = resultThumbnailZoom(preview, { initial: matchMedia('(max-width: 760px)').matches ? 125 : 170 });
    previewZoom.hidden = true;
    const previewInfo = h('p', { class: 'finish-preview-info', text: 'Check every page before downloading. Scroll horizontally to view the full PDF.' });
    let message = '';
    if (kind === 'compress') {
      const saved = ((1 - out.length / state.bytes.length) * 100).toFixed(1);
      message = kept ? sizeText(state.bytes.length) + ' · Original kept'
        : sizeText(state.bytes.length) + ' → ' + sizeText(out.length) + ' (' + saved + '% smaller)';
    } else message = sizeText(out.length);
    done.replaceChildren(...[h('div', { class: 'tick', text: '✓' }), h('h2', { text: kept ? 'No smaller PDF created' : config.ready + '!' }), h('p', { class: 'finish-size', text: message }),
      previewInfo, own?.locked ? null : previewZoom, own?.locked ? null : preview, own?.node,
      h('div', { class: 'finish-downloads' }, download),
      kept ? h('p', { class: 'done-note', text: state.compressDetails.reason }) : null,
      h('p', { class: 'done-note', text: 'Your original file was not changed. Nothing was uploaded; the PDF was made on this device.' }),
      h('div', { class: 'finish-result-actions' },
        h('button', { type: 'button', class: 'btn btn-secondary', onclick: () => closeJobResult(done, options.querySelector('textarea, select, input, button')) }, '← Back to ' + toolName),
        h('button', { type: 'button', class: 'btn btn-secondary', 'data-job-start-over': '', onclick: startOver, text: 'Start Over' }),
        h('a', { class: 'btn btn-primary', href: '/', text: 'Back to All Tools' }))].filter(Boolean));
    openJobResult(done);
    if (own?.locked) { previewInfo.textContent = state.pageCount + ' page' + (state.pageCount === 1 ? '' : 's') + ' in this PDF.'; return; }
    try {
      donePdf = await view(out);
      const pageCount = donePdf.numPages;
      resultGallery = pageGallery({ pdf: donePdf, strip: preview, h, output: true });
      previewZoom.hidden = false;
      previewInfo.textContent = pageCount + ' page' + (pageCount === 1 ? '' : 's') + ' in this PDF. Scroll horizontally to view every page.';
    } catch { previewZoom.remove(); preview.remove(); previewInfo.textContent = 'Preview unavailable. You can still download the PDF.'; }
  }
  pick.disabled = false;
}
build();
