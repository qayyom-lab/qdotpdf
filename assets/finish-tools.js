// Page numbers, watermark, compress, protect and unlock. One simple page each: choose a PDF, set options, download.
import { thumbnailZoom, resultThumbnailZoom } from './thumbnail-zoom.js';
import { pageGallery } from './finish-refinements.js';
import { openJobResult, closeJobResult } from './job-result.js';
import * as pdfjs from './vendor/pdf.min.mjs';
import { icon } from './icons.js';
import { dropUnreferenced } from './pdf-clean.js';
import { FONT_FAMILIES, fontNameFor, embedPdfFont } from './font-catalog.js';
import { protectDocument, unlockDocument, isEncrypted, PERMISSIONS } from './pdf-crypto.js';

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

const FONTS = FONT_FAMILIES.map(font => [font, font]);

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
    async run(PDFLib, bytes, setStatus) {
      const doc = await PDFLib.PDFDocument.load(bytes, { updateMetadata: false });
      const count = doc.getPageCount();
      const wanted = parseRange(fields.range.value, count);
      if (fields.skipFirst.checked) wanted.delete(1);
      if (!wanted.size) throw Error('No pages to number.');
      const font = await embedPdfFont(doc, fontNameFor(fields.font.value, 'regular'));
      const size = Number(fields.size.value) || 11, margin = Number(fields.margin.value) || 28, start = Number(fields.start.value) || 1;
      const [r, g, b] = hexRgb(fields.color.value);
      const total = start + count - 1;
      const pages = doc.getPages();
      pages.forEach((page, index) => {
        if (!wanted.has(index + 1)) return;
        const number = start + index;
        const label = { n: String(number), pn: 'Page ' + number, of: number + ' / ' + total, pof: 'Page ' + number + ' of ' + total }[fields.format.value];
        placeText(PDFLib, page, label, font, size, margin, fields.position.value, { color: PDFLib.rgb(r, g, b) });
      });
      return doc.save();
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
    async run(PDFLib, bytes) {
      const doc = await PDFLib.PDFDocument.load(bytes, { updateMetadata: false });
      const wanted = parseRange(fields.range.value, doc.getPageCount());
      const opacity = Math.min(1, Math.max(0.05, Number(fields.opacity.value) / 100 || 0.25));
      const angle = Number(fields.angle.value) || 0;
      const useImage = fields.type.value === 'image';
      let font, image;
      if (useImage) {
        const file = fields.image.files[0];
        if (!file) throw Error('Choose a picture for the watermark.');
        const data = new Uint8Array(await file.arrayBuffer());
        image = /png/i.test(file.type) ? await doc.embedPng(data) : await doc.embedJpg(data);
      } else {
        if (!fields.text.value.trim()) throw Error('Type the watermark text.');
        font = await embedPdfFont(doc, fontNameFor(fields.font.value, 'bold'));
      }
      const colourValue = PDFLib.rgb(...hexRgb(fields.color.value));
      doc.getPages().forEach((page, index) => {
        if (!wanted.has(index + 1)) return;
        const { w, h: ph, toRaw, rotation } = visibleBox(PDFLib, page);
        let width, height, draw;
        if (useImage) {
          width = w * (Number(fields.imageWidth.value) || 50) / 100; height = width * image.height / image.width;
          draw = (cx, cy) => {
            const { x, y, turn } = toRaw(cx, cy);
            const total = angle + turn, rad = total * Math.PI / 180;
            page.drawImage(image, { x: x - (width / 2) * Math.cos(rad) + (height / 2) * Math.sin(rad), y: y - (width / 2) * Math.sin(rad) - (height / 2) * Math.cos(rad), width, height, rotate: PDFLib.degrees(total), opacity });
          };
        } else {
          const size = Number(fields.size.value) || 64;
          width = font.widthOfTextAtSize(fields.text.value, size); height = size;
          draw = (cx, cy) => {
            const { x, y, turn } = toRaw(cx, cy);
            const total = angle + turn, rad = total * Math.PI / 180;
            page.drawText(fields.text.value, { x: x - (width / 2) * Math.cos(rad) + (height * 0.35) * Math.sin(rad), y: y - (width / 2) * Math.sin(rad) - (height * 0.35) * Math.cos(rad), size, font, color: colourValue, opacity, rotate: PDFLib.degrees(total) });
          };
        }
        if (fields.where.value === 'tile') {
          const stepX = Math.max(width, height) * 1.6, stepY = Math.max(width, height) * 1.1;
          for (let cy = stepY / 2; cy < ph + stepY; cy += stepY) for (let cx = stepX / 2 + ((Math.round(cy / stepY) % 2) * stepX) / 2; cx < w + stepX; cx += stepX) if (cx < w + width / 2) draw(cx, cy);
        } else {
          const x = Math.max(0.03, Math.min(0.97, Number(fields.wmX.value) || 0.5));
          const y = Math.max(0.03, Math.min(0.97, Number(fields.wmY.value) || 0.5));
          draw(w * x, ph * (1 - y));
        }
      });
      return doc.save();
    }
  },
  compress: {
    action: 'Compress PDF', ready: 'PDF compressed',
    form: () => [
      row(pf('Compression level', select('level', [['low', 'Light – best quality'], ['mid', 'Recommended – balanced'], ['high', 'Strong – smallest file']], 'mid'),
        'Pictures are re-saved at a lower quality and size. Text stays sharp and selectable.'))
    ],
    async run(PDFLib, bytes, setStatus) { return compressPdf(PDFLib, bytes, fields.level.value, setStatus); }
  },
  protect: {
    action: 'Protect PDF', ready: 'PDF protected',
    form: () => [
      row(pf('Password to open the file', input('user', { type: 'password', autocomplete: 'new-password' }), 'Leave empty if the file should open without a password.'),
        pf('Owner password (for the limits below)', input('owner', { type: 'password', autocomplete: 'new-password' }), 'Needed to lift the limits later.')),
      h('fieldset', { class: 'fperm' }, h('legend', { text: 'Allow people to' }), PERMISSIONS.map(([id, label]) => check('allow-' + id, label))),
      h('p', { class: 'fnote', text: 'Uses AES-256 encryption. Keep the password safe: it cannot be recovered. The limits are enforced by PDF programs that respect them.' })
    ],
    async run(PDFLib, bytes) {
      let doc;
      try { doc = await PDFLib.PDFDocument.load(bytes, { updateMetadata: false }); }
      catch (error) { throw Error(/encrypt/i.test(error.message) ? 'This PDF is already protected. Unlock it first.' : error.message); }
      const allow = Object.fromEntries(PERMISSIONS.map(([id]) => [id, fields['allow-' + id].checked]));
      const out = await protectDocument(PDFLib, doc, { userPassword: fields.user.value, ownerPassword: fields.owner.value, allow });
      state.openPassword = fields.user.value;
      return out;
    }
  },
  unlock: {
    action: 'Unlock PDF', ready: 'PDF unlocked',
    form: () => [
      row(pf('Password', input('password', { type: 'password', autocomplete: 'off' }), 'Leave empty if the file only has editing or printing limits.')),
      h('p', { class: 'fnote', text: 'Only use this on files you are allowed to open. The password is checked on your device and never sent anywhere.' })
    ],
    async run(PDFLib, bytes) { return unlockDocument(PDFLib, bytes, fields.password.value); }
  }
}[kind];

// Visible page box: width, height (after the page rotation) and a mapper from visible to raw page coordinates.
function visibleBox(PDFLib, page) {
  const box = page.getMediaBox();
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
  const vx = position[1] === 'l' ? margin : position[1] === 'r' ? w - margin - width : (w - width) / 2;
  const vy = position[0] === 'b' ? margin : ph - margin - size * 0.72;
  const { x, y, turn } = toRaw(vx, vy);
  // On rotated pages the text is turned too, so the number always reads upright.
  page.drawText(label, { x, y, size, font, rotate: PDFLib.degrees(turn), ...options });
}

// ----- compress -----
async function compressPdf(PDFLib, bytes, level, setStatus) {
  const { quality, longest } = { low: { quality: 0.8, longest: 2600 }, mid: { quality: 0.65, longest: 1700 }, high: { quality: 0.5, longest: 1100 } }[level];
  const { PDFName, PDFRawStream, PDFRef, PDFArray, PDFNumber } = PDFLib;
  const doc = await PDFLib.PDFDocument.load(bytes, { updateMetadata: false });
  const context = doc.context;
  const images = [...context.enumerateIndirectObjects()].filter(([, object]) => object instanceof PDFRawStream && object.dict.get(PDFName.of('Subtype')) === PDFName.of('Image'));
  let done = 0;
  const num = (dict, key) => { const v = dict.lookup(PDFName.of(key)); return v instanceof PDFNumber ? v.asNumber() : undefined; };
  for (const [ref, stream] of images) {
    setStatus('Compressing pictures ' + (++done) + ' of ' + images.length + '…');
    try {
      const dict = stream.dict;
      const width = num(dict, 'Width'), height = num(dict, 'Height');
      if (!width || !height || width * height < 40000) continue;
      if (dict.lookup(PDFName.of('ImageMask')) === PDFLib.PDFBool.True || dict.has(PDFName.of('Mask')) || dict.has(PDFName.of('Decode'))) continue;
      let filter = dict.lookup(PDFName.of('Filter'));
      if (filter instanceof PDFArray) filter = filter.size() === 1 ? filter.lookup(0) : null;
      const filterName = filter ? filter.toString() : '';
      let colourSpace = dict.lookup(PDFName.of('ColorSpace'));
      let components;
      if (colourSpace instanceof PDFArray && colourSpace.lookup(0)?.toString() === '/ICCBased') components = context.lookup(colourSpace.get(1))?.dict?.lookup(PDFName.of('N'))?.asNumber?.();
      else if (colourSpace?.toString() === '/DeviceRGB') components = 3; else if (colourSpace?.toString() === '/DeviceGray') components = 1;
      const canvas = document.createElement('canvas');
      const scale = Math.min(1, longest / Math.max(width, height));
      canvas.width = Math.max(1, Math.round(width * scale)); canvas.height = Math.max(1, Math.round(height * scale));
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      if (filterName === '/DCTDecode') {
        const bitmap = await createImageBitmap(new Blob([stream.contents], { type: 'image/jpeg' }));
        ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height); bitmap.close();
      } else if ((filterName === '/FlateDecode' || !filterName) && (components === 3 || components === 1) && num(dict, 'BitsPerComponent') === 8) {
        const raw = filterName ? PDFLib.decodePDFRawStream(stream).decode() : stream.contents;
        if (raw.length < width * height * components) continue;
        const data = new ImageData(width, height);
        for (let i = 0, j = 0; i < width * height; i++) {
          if (components === 3) { data.data[j++] = raw[i * 3]; data.data[j++] = raw[i * 3 + 1]; data.data[j++] = raw[i * 3 + 2]; } else { const v = raw[i]; data.data[j++] = v; data.data[j++] = v; data.data[j++] = v; }
          data.data[j++] = 255;
        }
        const full = document.createElement('canvas'); full.width = width; full.height = height;
        full.getContext('2d').putImageData(data, 0, 0);
        ctx.drawImage(full, 0, 0, canvas.width, canvas.height);
      } else continue;
      const blob = await new Promise(done => canvas.toBlob(done, 'image/jpeg', quality));
      const jpeg = new Uint8Array(await blob.arrayBuffer());
      if (jpeg.length > stream.contents.length * 0.9) continue;
      const next = context.obj({});
      for (const [key, value] of dict.entries()) {
        const name = key.toString();
        if (!['/Filter', '/DecodeParms', '/ColorSpace', '/Width', '/Height', '/BitsPerComponent', '/Length', '/Intent', '/Interpolate'].includes(name)) next.set(key, value);
      }
      for (const [key, value] of [['Type', PDFName.of('XObject')], ['Subtype', PDFName.of('Image')], ['Filter', PDFName.of('DCTDecode')], ['ColorSpace', PDFName.of('DeviceRGB')],
        ['Width', PDFNumber.of(canvas.width)], ['Height', PDFNumber.of(canvas.height)], ['BitsPerComponent', PDFNumber.of(8)], ['Length', PDFNumber.of(jpeg.length)]]) next.set(PDFName.of(key), value);
      context.assign(ref, PDFRawStream.of(next, jpeg));
    } catch { /* keep the original picture if anything about it is unusual */ }
  }
  setStatus('Saving…');
  dropUnreferenced(PDFLib, doc);
  return doc.save({ useObjectStreams: true });
}

// ----- page -----
const state = { file: null, bytes: null, pages: 0, openPassword: '' };
let resultUrl;
function build() {
  const pick = h('input', { type: 'file', id: 'pick', accept: '.pdf,application/pdf', disabled: true });
  const drop = h('div', { id: 'drop' }, h('label', { class: 'pick' }, 'Choose PDF files', pick), h('p', { text: 'or drop PDF files here' }));
  const info = h('div', { class: 'finish-file', hidden: true });
  const sourceStrip = h('div', { class: 'finish-gallery finish-input-gallery' });
  const sourceStatus = h('p', { text: '' });
  const sourcePanel = h('section', { class: 'finish-source-panel', hidden: true, 'aria-label': 'Original PDF pages' },
    h('div', { class: 'finish-source-zoom-head' }, h('h2', { text: 'Original pages' }),
      thumbnailZoom(sourceStrip, { initial: matchMedia('(max-width: 760px)').matches ? 86 : 104 })),
    sourceStatus, sourceStrip);
  const controls = h('div', { class: 'finish-job-toolbar', hidden: true, 'aria-label': 'File and settings actions' });
  const changeFile = h('button', { type: 'button', class: 'btn btn-secondary', onclick: () => pick.click(), text: '+ Change PDF' });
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
  const liveStage = config.livePreview ? h('div', { class: 'live-preview-stage' }, liveCanvas, watermarkOverlay) : null;
  const liveStatus = config.livePreview ? h('p', { class: 'live-preview-status', role: 'status', 'aria-live': 'polite', text: 'Choose a PDF to preview.' }) : null;
  const livePageLabel = config.livePreview ? h('span', { class: 'live-page-label', text: 'Page 1' }) : null;
  const livePrevious = config.livePreview ? h('button', { type: 'button', class: 'btn btn-secondary', text: 'Previous page', disabled: true }) : null;
  const liveNext = config.livePreview ? h('button', { type: 'button', class: 'btn btn-secondary', text: 'Next page', disabled: true }) : null;
  const livePanel = config.livePreview ? h('section', { class: 'live-preview-panel', 'aria-label': 'Live preview' },
    h('h2', { text: 'Live preview' }), h('div', { class: 'live-preview-nav' }, livePrevious, livePageLabel, liveNext), liveStage, liveStatus) : null;
  const workspace = h('div', { class: config.livePreview ? 'finish-workspace with-live-preview' : 'finish-workspace' }, options, livePanel);
  workspace.hidden = true;
  options.append(h('div', { class: 'bar' }, run));
  root.append(drop, info, controls, sourcePanel, workspace, status, done);
  config.wire?.();
  const setStatus = text => { status.textContent = text || ''; status.classList.remove('error'); };
  const fail = text => { status.textContent = text; status.classList.add('error'); };
  let liveTimer, liveToken = 0, livePdf, livePage = 1, watermarkDrag;
  let donePdf, sourcePdf, sourceGallery, resultGallery;
  let loadToken = 0, pageToken = 0, loading = false;
  let outputAccessed = false;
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
    if (state.bytes && config.livePreview) { livePage = 1; sourceGallery?.choose(1); scheduleLivePreview(); }
  }
  const safelyDestroy = doc => { if (doc) Promise.resolve(doc.destroy()).catch(() => {}); };
  function closeSource() {
    sourceGallery?.destroy();
    sourceGallery = undefined;
    safelyDestroy(sourcePdf);
    sourcePdf = undefined;
    sourcePanel.hidden = true;
    sourceStatus.textContent = '';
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
    liveToken++;
    clearTimeout(liveTimer);
    safelyDestroy(livePdf);
    livePdf = undefined;
    closeSource();
    closeResult();
    Object.assign(state, { file: null, bytes: null, pages: 0, openPassword: '' });
    pick.value = '';
    watermarkDrag = undefined;
    if (watermarkOverlay) { watermarkOverlay.hidden = true; watermarkOverlay.querySelector('.watermark-preview-text').textContent = ''; }
    if (liveCanvas) {
      liveCanvas.width = 1; liveCanvas.height = 1;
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
    if (!livePdf) { scheduleLivePreview(); return; }
    try {
      if (await paintPreview(livePdf, number, liveCanvas, livePageLabel, livePrevious, liveNext)) await syncWatermarkOverlay();
    } catch (error) {
      if (livePage === number && state.bytes) liveStatus.textContent = error.message || 'Preview unavailable.';
    }
  }
  async function paintPreview(pdf, pageNumber, canvas, label, previous, next) {
    const token = ++pageToken;
    const page = await pdf.getPage(pageNumber);
    if (token !== pageToken || pdf !== livePdf) return false;
    const unit = page.getViewport({ scale: 1 });
    const scale = Math.min(560, canvas.parentElement.clientWidth || 560) / unit.width * Math.min(2, (window.devicePixelRatio || 1));
    const viewport = page.getViewport({ scale });
    const buffer = document.createElement('canvas');
    buffer.width = Math.ceil(viewport.width); buffer.height = Math.ceil(viewport.height);
    await page.render({ canvasContext: buffer.getContext('2d'), viewport }).promise;
    if (token !== pageToken || pdf !== livePdf) return false;
    canvas.width = buffer.width; canvas.height = buffer.height;
    canvas.getContext('2d').drawImage(buffer, 0, 0);
    label.textContent = 'Page ' + pageNumber + ' of ' + pdf.numPages;
    previous.disabled = pageNumber <= 1; next.disabled = pageNumber >= pdf.numPages;
    return true;
  }
  const syncWatermarkOverlay = async () => {
    if (!watermarkOverlay) return;
    const visible = fields.type.value === 'text' && fields.where.value === 'center' && !!livePdf;
    watermarkOverlay.hidden = !visible;
    if (!visible) return;
    const text = watermarkOverlay.querySelector('.watermark-preview-text');
    const pdf = livePdf, currentPage = livePage;
    const page = await pdf.getPage(currentPage).catch(() => null);
    if (!page || livePdf !== pdf || livePage !== currentPage) return;
    const unit = page.getViewport({ scale: 1 });
    const size = Math.max(8, Number(fields.size.value) || 64);
    text.textContent = fields.text.value || 'CONFIDENTIAL';
    text.style.left = (Number(fields.wmX.value) * 100) + '%';
    text.style.top = (Number(fields.wmY.value) * 100) + '%';
    text.style.fontSize = Math.max(8, size * liveStage.clientWidth / unit.width) + 'px';
    text.style.color = fields.color.value || '#c92a2a';
    text.style.opacity = String(Math.max(0.05, Math.min(1, Number(fields.opacity.value) / 100 || 0.25)));
    text.style.fontFamily = fields.font.value === 'TimesRoman' ? 'Georgia,serif' : fields.font.value === 'Courier' ? 'monospace' : 'Arial,sans-serif';
    text.style.transform = 'translate(-50%,-50%) rotate(' + (-(Number(fields.angle.value) || 0)) + 'deg)';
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
  };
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
      syncWatermarkOverlay();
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
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(syncWatermarkOverlay).observe(liveStage);
    textHandle.addEventListener('keydown', event => {
      const step = event.shiftKey ? 0.05 : 0.01, delta = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key];
      if (!delta) return;
      event.preventDefault(); fields.wmX.value = clamp(Number(fields.wmX.value) + delta[0]); fields.wmY.value = clamp(Number(fields.wmY.value) + delta[1]); syncWatermarkOverlay();
    });
    rotateHandle.addEventListener('click', event => { if (rotateHandle.dataset.dragged) { delete rotateHandle.dataset.dragged; if (event.detail) return; } fields.angle.value = ((Number(fields.angle.value) || 0) + 5 + 180) % 360 - 180; syncWatermarkOverlay(); });
    for (const id of ['text','font','size','color','opacity','angle','type','where']) fields[id].addEventListener('input', syncWatermarkOverlay);
    fields.type.addEventListener('change', syncWatermarkOverlay);
    fields.where.addEventListener('change', syncWatermarkOverlay);
  }
  const scheduleLivePreview = () => {
    if (!config.livePreview || !state.bytes) return;
    clearTimeout(liveTimer);
    const token = ++liveToken;
    liveStatus.textContent = 'Updating preview…';
    liveTimer = setTimeout(async () => {
      try {
        const watermarkTextPreview = kind === 'watermark' && fields.type.value === 'text' && fields.where.value === 'center';
        const out = watermarkTextPreview ? state.bytes : await config.run(window.PDFLib, state.bytes, () => {});
        if (token !== liveToken) return;
        const doc = await view(out, kind === 'protect' ? state.openPassword || undefined : undefined);
        if (token !== liveToken) { await doc.destroy(); return; }
        const old = livePdf; livePdf = doc;
        livePage = Math.min(livePage, doc.numPages);
        await paintPreview(doc, livePage, liveCanvas, livePageLabel, livePrevious, liveNext);
        safelyDestroy(old);
        if (token !== liveToken) return;
        await syncWatermarkOverlay();
        if (token !== liveToken) return;
        liveStatus.textContent = watermarkTextPreview
          ? 'Drag the text to move it. Drag the round handle to rotate it. The original is unchanged.'
          : 'Preview reflects your current settings. The original file is unchanged.';
      } catch (error) { if (token === liveToken) liveStatus.textContent = error.message || 'Preview is unavailable with these settings.'; }
    }, 350);
  };
  if (config.livePreview) {
    options.querySelectorAll('input, select, textarea').forEach(control => {
      control.addEventListener('input', scheduleLivePreview);
      control.addEventListener('change', scheduleLivePreview);
    });
    livePrevious.onclick = () => { if (livePage > 1) navigateLive(livePage - 1); };
    liveNext.onclick = () => { if (livePage < state.pages) navigateLive(livePage + 1); };
  }
  const load = async file => {
    if (!file || run.disabled || loading) return;
    if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') { fail('Please choose a PDF file.'); return; }
    loading = true;
    const token = ++loadToken;
    setStatus('Opening…');
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const encrypted = await isEncrypted(window.PDFLib, bytes);
      let pageCount = 0;
      if (kind === 'unlock') {
        if (!encrypted) { fail('This PDF is not password protected, so there is nothing to unlock.'); return; }
      } else if (encrypted) { fail(kind === 'protect' ? 'This PDF is already protected. Unlock it first.' : 'This PDF is protected. Unlock it first with the Unlock PDF tool.'); return; }
      else pageCount = (await window.PDFLib.PDFDocument.load(bytes, { updateMetadata: false })).getPageCount();
      closeSource();
      closeResult();
      closeJobResult(done);
      liveToken++; pageToken++; clearTimeout(liveTimer); safelyDestroy(livePdf); livePdf = undefined;
      if (liveCanvas) { liveCanvas.width = 1; liveCanvas.height = 1; }
      for (const control of Object.values(fields)) if (control.type === 'password') control.value = '';
      Object.assign(state, { file, bytes, pages: pageCount, openPassword: '' });
      info.replaceChildren(h('strong', { text: file.name }), h('span', { text: ' · ' + (state.pages ? state.pages + (state.pages === 1 ? ' page · ' : ' pages · ') : '') + sizeText(bytes.length) }));
      info.hidden = options.hidden = controls.hidden = run.hidden = workspace.hidden = false;
      drop.hidden = true;
      root.classList.add('has-job-file'); document.body.classList.add('has-files'); setStatus('');
      if (config.livePreview) { livePage = 1; scheduleLivePreview(); }
      if (kind !== 'unlock') {
        sourcePanel.hidden = false;
        sourceStatus.textContent = 'Loading original pages…';
        view(bytes).then(doc => {
          if (loadToken !== token || state.file !== file) { safelyDestroy(doc); return; }
          sourcePdf = doc;
          sourceStatus.textContent = config.livePreview ? 'Select a page to jump to it, or use the magnifier to enlarge the original.' : 'Select a thumbnail to enlarge it.';
          sourceGallery = pageGallery({ pdf: doc, strip: sourceStrip, h, jump: config.livePreview ? navigateLive : undefined });
          sourceGallery.choose(livePage);
        }).catch(() => {
          if (loadToken === token && state.file === file) sourceStatus.textContent = 'Page previews are unavailable. You can still use this tool.';
        });
      }
    } catch (error) { fail('This file could not be opened: ' + error.message); }
    finally { loading = false; }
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
    if (loading || run.disabled || !state.bytes) return;
    run.disabled = true; done.hidden = true;
    try {
      setStatus('Working…');
      const out = await config.run(window.PDFLib, state.bytes, setStatus);
      await showResult(out);
      setStatus('');
    } catch (error) { fail(error.message || 'Something went wrong.'); }
    finally { run.disabled = false; }
  };
  async function showResult(out) {
    closeResult();
    resultUrl = URL.createObjectURL(new Blob([out], { type: 'application/pdf' }));
    const base = state.file.name.replace(/\.pdf$/i, '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_');
    const prefix = { numbers: 'numbered', watermark: 'watermarked', compress: 'compressed', protect: 'protected', unlock: 'unlocked' }[kind];
    const toolName = { numbers: 'Add Page Numbers to PDF', watermark: 'Watermark PDF', compress: 'Compress PDF', protect: 'Protect PDF', unlock: 'Unlock PDF' }[kind];
    const download = h('a', { class: 'download', href: resultUrl, download: prefix + '_' + base + '.pdf', text: 'Download PDF' });
    download.addEventListener('click', () => { outputAccessed = true; });
    const preview = h('div', { class: 'finish-preview-strip finish-gallery' });
    const previewZoom = resultThumbnailZoom(preview, { initial: matchMedia('(max-width: 760px)').matches ? 125 : 170 });
    previewZoom.hidden = true;
    const previewInfo = h('p', { class: 'finish-preview-info', text: 'Check every page before downloading. Scroll horizontally to view the full PDF.' });
    let message = '';
    if (kind === 'compress') {
      const saved = Math.round((1 - out.length / state.bytes.length) * 100);
      message = out.length < state.bytes.length ? sizeText(state.bytes.length) + ' → ' + sizeText(out.length) + ' (' + saved + '% smaller)'
        : 'This PDF is already well optimised. The result is ' + sizeText(out.length) + ' (original ' + sizeText(state.bytes.length) + ').';
    } else message = sizeText(out.length);
    done.replaceChildren(...[h('div', { class: 'tick', text: '✓' }), h('h2', { text: config.ready + '!' }), h('p', { class: 'finish-size', text: message }),
      previewInfo, previewZoom, preview,
      h('div', { class: 'finish-downloads' }, download),
      kind === 'compress' && out.length >= state.bytes.length ? h('p', { class: 'done-note', text: 'You can keep your original file; nothing was gained by compressing it.' }) : null,
      h('p', { class: 'done-note', text: 'Your original file was not changed. Nothing was uploaded; the PDF was made on this device.' }),
      h('div', { class: 'finish-result-actions' },
        h('button', { type: 'button', class: 'btn btn-secondary', onclick: () => closeJobResult(done, options.querySelector('textarea, select, input, button')) }, '← Back to ' + toolName),
        h('button', { type: 'button', class: 'btn btn-secondary', 'data-job-start-over': '', onclick: startOver, text: 'Start Over' }),
        h('a', { class: 'btn btn-primary', href: 'index.html', text: 'Back to All Tools' }))].filter(Boolean));
    openJobResult(done);
    try {
      donePdf = await view(out, kind === 'protect' ? state.openPassword || undefined : undefined);
      const pageCount = donePdf.numPages;
      resultGallery = pageGallery({ pdf: donePdf, strip: preview, h, output: true });
      previewZoom.hidden = false;
      previewInfo.textContent = pageCount + ' page' + (pageCount === 1 ? '' : 's') + ' in this PDF. Scroll horizontally to view every page.';
    } catch { previewZoom.remove(); preview.remove(); previewInfo.textContent = 'Preview unavailable. You can still download the PDF.'; }
  }
  pick.disabled = false;
}
build();
