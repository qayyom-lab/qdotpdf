import * as pdfjs from './vendor/pdf.min.mjs';
import { openJobResult, closeJobResult } from './job-result.js';
import { pageGallery } from './finish-refinements.js?v=stage-1-54';
import { thumbnailZoom, resultThumbnailZoom } from './thumbnail-zoom.js';

const vendor = new URL('./vendor/', import.meta.url);
const vendorOcr = new URL('./ocr/', vendor);
pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdf.worker.min.mjs', vendor).href;
const viewingOptions = {
  cMapUrl: new URL('cmaps/', vendor).href, cMapPacked: true,
  standardFontDataUrl: new URL('standard_fonts/', vendor).href,
  isEvalSupported: false, enableXfa: false
};
const viewPdf = bytes => pdfjs.getDocument({ ...viewingOptions, data: bytes.slice() }).promise;
const $ = id => document.getElementById(id);
const pick = $('pick'), drop = $('drop'), guide = document.querySelector('.tool-start-guide');
const workspace = $('ocr-workspace'), result = $('finish-done'), status = $('finish-status');
const progress = $('ocr-progress'), progressLabel = $('ocr-progress-label'), progressPanel = $('ocr-progress-panel');
const sourceStrip = $('ocr-source-strip'), resultStrip = $('ocr-result-strip');
const sourceZoom = thumbnailZoom(sourceStrip, { initial: matchMedia('(max-width:760px)').matches ? 86 : 104 });
const resultZoom = resultThumbnailZoom(resultStrip, { initial: matchMedia('(max-width:760px)').matches ? 125 : 170 });
$('ocr-source-head').append(sourceZoom);
resultStrip.before(resultZoom);
let job, output, loading = false, active, workPage = 0;
const h = (tag, attrs = {}, ...children) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'text') el.textContent = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v != null && v !== false) el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat().filter(x => x != null));
  return el;
};
const WARN_PAGES = 60;
const WARN_BYTES = 60 * 1024 * 1024;
const say = (text, error = false) => { status.textContent = text; status.classList.toggle('error', error); };
const cleanupPdf = pdf => pdf?.destroy().catch(() => {});
const abortError = () => new DOMException('OCR canceled', 'AbortError');
const cspError = () => new Error('Local OCR could not start. Check that the entire QdotPDF package was extracted.');
function withLimit(promise, signal, ms, message) {
  if (signal.aborted) return Promise.reject(abortError());
  return new Promise((resolve, reject) => {
    const finish = (complete, value) => {
      clearTimeout(timer);
      signal.removeEventListener('abort', cancel);
      complete(value);
    };
    const cancel = () => finish(reject, abortError());
    const timer = setTimeout(() => finish(reject, new Error(message)), ms);
    signal.addEventListener('abort', cancel, { once: true });
    promise.then(value => finish(resolve, value), error => finish(reject, error));
  });
}
function closeOutput() {
  output?.gallery?.destroy();
  cleanupPdf(output?.pdf);
  if (output?.url) URL.revokeObjectURL(output.url);
  output = undefined;
  resultStrip.replaceChildren();
  $('ocr-download').removeAttribute('href');
}
// Stage 1.40: a PDF whose every page already has real text needs no OCR. Say so clearly, up front.
let alreadyNote;
function showAlready(on) {
  if (!alreadyNote) {
    const css = document.createElement('style');
    css.textContent = '.ocr-already{margin:0 0 14px;padding:14px 16px;border:1px solid #bfe6e2;border-left:4px solid #0a979f;border-radius:12px;background:#eef9f8;color:#102b3d}'
      + '.ocr-already strong{display:block;font-size:17px;color:#087b82;margin-bottom:4px}.ocr-already p{margin:0 0 8px}'
      + '.ocr-already-links{display:flex;flex-wrap:wrap;gap:8px;margin:0!important}.ocr-already-links a{padding:7px 14px;border-radius:999px;border:1.5px solid #0a979f;color:#087b82;font-weight:700;text-decoration:none}'
      + '[data-theme=dark] .ocr-already{background:#143441;border-color:#2b5866;color:#e6f0f4}[data-theme=dark] .ocr-already strong,[data-theme=dark] .ocr-already-links a{color:#4fd0cc}';
    document.head.append(css);
    alreadyNote = h('div', { class:'ocr-already', role:'status' });
    alreadyNote.innerHTML = '<strong>This PDF is already searchable</strong><p>Every page already has real text you can select and search, so OCR has nothing to add.</p>'
      + '<p class="ocr-already-links"><a href="compress-pdf.html">Compress PDF</a><a href="edit-pdf.html">Edit PDF</a><a href="/">All tools</a></p>';
    $('ocr-form').prepend(alreadyNote);
  }
  alreadyNote.hidden = !on;
  if (job) job.already = !!on;
  $('ocr-run').disabled = !!on;
  if (on) say('');
}
async function precheck(current) {
  try {
    for (let n = 1; n <= current.view.numPages; n++) {
      if (job !== current) return;
      const pg = await current.view.getPage(n);
      const text = await pg.getTextContent();
      pg.cleanup();
      if (!text.items.some(item => typeof item.str === 'string' && /\S/u.test(item.str))) return;
      if (n % 20 === 0) await new Promise(r => setTimeout(r, 0));
    }
    if (job === current && !active) showAlready(true);
  } catch { /* the full check still runs when OCR starts */ }
}
function closeJob() {
  showAlready(false);
  job?.gallery?.destroy();
  cleanupPdf(job?.view);
  job = undefined;
  sourceStrip.replaceChildren();
}
function showOpening() {
  closeJobResult(result);
  workspace.hidden = true;
  drop.hidden = guide.hidden = false;
  document.body.classList.remove('has-files');
}
// The Exit button (exit-button.js) asks before it leaves when there is work to lose.
addEventListener('qdot-exit', event => { if (active || (output && !output.downloaded)) event.preventDefault(); });
function startOver() {
  if (loading || active) return;
  if (output && !output.downloaded && !confirm('Start over and discard the undownloaded PDF?')) return;
  closeOutput(); closeJob(); showOpening(); say('');
  pick.focus();
}
function checkPdf(doc) {
  const { PDFName, PDFDict, PDFSignature, PDFNull } = PDFLib;
  const key = s => PDFName.of(s);
  const rawForm = doc.catalog.lookupMaybe(key('AcroForm'), PDFDict);
  if (rawForm?.has(key('XFA'))) throw Error('XFA PDFs are not supported by this OCR tool.');
  if (doc.catalog.has(key('Perms')) || (rawForm && doc.getForm().getFields().some(field =>
    field instanceof PDFSignature && field.acroField.dict.get(key('V')) && field.acroField.dict.get(key('V')) !== PDFNull))) {
    throw Error('This PDF appears digitally signed or certified. OCR would invalidate the signature, so it was not changed.');
  }
  if (!doc.getPageCount()) throw Error('This PDF has no pages.');
}
async function load(file) {
  if (!file || active || loading || (!result.hidden && job)) return;
  if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') { say('Choose a PDF file.', true); return; }
  if (output && !output.downloaded && !changeAgreed && !confirm('Change the file and discard the undownloaded PDF?')) return;
  changeAgreed = false;
  loading = true; say(file.size > WARN_BYTES ? 'Opening a large PDF. This may take a while…' : 'Opening PDF…');
  let view;
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    checkPdf(await PDFLib.PDFDocument.load(bytes, { updateMetadata:false }));
    view = await viewPdf(bytes);
    closeOutput(); closeJob();
    job = { file, bytes, view };
    job.gallery = pageGallery({ pdf:view, strip:sourceStrip, h });
    $('ocr-filename').textContent = file.name + ' · ' + view.numPages + (view.numPages === 1 ? ' page' : ' pages');
    const largeNote = $('ocr-large-note');
    largeNote.hidden = view.numPages < WARN_PAGES && file.size <= WARN_BYTES;
    largeNote.textContent = largeNote.hidden ? '' : 'Large PDF: ' + view.numPages + (view.numPages === 1 ? ' page, ' : ' pages, ') + (file.size / (1024 * 1024)).toFixed(1) +
      ' MB. OCR can take several minutes and use more memory, especially on phones. If needed, cancel to download completed pages, or split the original before trying again.';
    drop.hidden = guide.hidden = true; workspace.hidden = false;
    document.body.classList.add('has-files');
    say('');
    $('ocr-run').focus();
    void precheck(job);
  } catch (error) {
    cleanupPdf(view);
    say(/encrypted|password/i.test(error.message) ? 'Unlock this PDF before running OCR.' : error.message || 'This PDF could not be opened.', true);
  } finally { loading = false; }
}
function progressAt(label, amount) {
  if (progressLabel.textContent !== label) progressLabel.textContent = label;
  progress.value = amount;
}
function wordsOf(result) {
  return (result.blocks ?? []).flatMap(block =>
    block.paragraphs.flatMap(paragraph => paragraph.lines.flatMap(line => line.words)));
}
function encodeWord(font, text) {
  let safe = '';
  for (const c of text.normalize('NFKC').replace(/[\u00ad\u200b]/g, '').trim()) {
    try { font.encodeText(c); safe += c; } catch { /* Non-Latin OCR artifacts do not have an English glyph. */ }
  }
  return safe && { plain: safe, encoded: font.encodeText(safe) };
}
async function writeLayer(doc, page, font, viewport, words) {
  const { pushGraphicsState, popGraphicsState, beginText, endText, setTextRenderingMode,
    TextRenderingMode, setFontAndSize, setTextMatrix, showText } = PDFLib;
  const key = page.node.newFontDictionary(font.name, font.ref);
  const layer = [pushGraphicsState(), beginText(), setTextRenderingMode(TextRenderingMode.Invisible), setFontAndSize(key, 1)];
  let count = 0;
  for (const { text, bbox: b } of words) {
    if (!b || !text || b.x1 <= b.x0 || b.y1 <= b.y0) continue;
    const word = encodeWord(font, text);
    if (!word) continue;
    const nominalWidth = font.widthOfTextAtSize(word.plain, 1);
    if (!nominalWidth || !Number.isFinite(nominalWidth)) continue;
    const baseline = b.y1 - (b.y1 - b.y0) * .12;
    const [x,y] = viewport.convertToPdfPoint(b.x0, baseline);
    const [xr,yr] = viewport.convertToPdfPoint(b.x1, baseline);
    const [xt,yt] = viewport.convertToPdfPoint(b.x0, baseline - (b.y1 - b.y0) * 1.15);
    const matrix = [(xr-x)/nominalWidth,(yr-y)/nominalWidth,xt-x,yt-y,x,y];
    if (!matrix.every(Number.isFinite)) continue;
    layer.push(setTextMatrix(...matrix), showText(word.encoded));
    count++;
  }
  if (count) page.pushOperators(...layer, endText(), popGraphicsState());
  return count;
}
async function buildWorker(signal, report) {
  if (!globalThis.Tesseract || typeof WebAssembly === 'undefined') throw cspError();
  let worker;
  let failed;
  const fatal = new Promise((_, reject) => { failed = err => reject(Error(String(err || 'OCR worker failed.'))); });
  const asset = name => new URL(name, vendorOcr).href;
  const starting = Tesseract.createWorker('eng', Tesseract.OEM.LSTM_ONLY, {
    workerPath: asset('worker.min.js'), corePath: vendorOcr.href, langPath: vendorOcr.href.replace(/\/$/, ''),
    legacyCore: false, legacyLang: false, workerBlobURL: false, cacheMethod: 'none',
    logger: report, errorHandler: failed
  });
  try {
    worker = await withLimit(Promise.race([starting, fatal]), signal, 50000, 'The local OCR engine did not start.');
    return { worker, fatal };
  } catch (error) {
    starting.then(engine => engine.terminate(), () => {}).catch(() => {});
    throw error;
  }
}
async function presentPdf(bytes, counts, partial) {
  const { total, completed, already, pagesRead, wordsFound } = counts;
  const outputView = await viewPdf(bytes);
  closeOutput();
  output = { pdf:outputView, url:URL.createObjectURL(new Blob([bytes],{type:'application/pdf'})), downloaded:false };
  output.gallery = pageGallery({ pdf:outputView, strip:resultStrip, h, output:true });
  const noText = completed - already - pagesRead;
  const summary = [
    partial ? 'OCR stopped after ' + completed + ' of ' + total + ' pages.' : '',
    wordsFound + (wordsFound === 1 ? ' word added on ' : ' words added on ') +
      pagesRead + (pagesRead === 1 ? ' page.' : ' pages.'),
    already ? already + (already === 1 ? ' page already had text.' : ' pages already had text.') : '',
    noText ? 'No readable text on ' + noText + (noText === 1 ? ' page.' : ' pages.') : ''
  ].filter(Boolean).join(' ');
  $('ocr-result-heading').textContent = partial ? 'Partial OCR PDF ready!' : 'Searchable PDF ready!';
  $('ocr-summary').textContent = summary;
  $('ocr-scan-note').hidden = !pagesRead;
  $('ocr-result-note').textContent = partial
    ? (completed === 1 ? 'Only completed page 1 is included.' : 'Only completed pages 1–' + completed + ' are included.') + ' Your original PDF is unchanged.'
    : 'Your original file was not changed. Processing happened on this device; nothing was uploaded.';
  const stem = job.file.name.replace(/\.pdf$/i,'').replace(/[\\/:*?"<>|\u0000-\u001f]/g,'_').trim().slice(0,140) || 'document';
  const link = $('ocr-download');
  link.href = output.url;
  link.download = (partial ? 'ocr_partial_' : 'ocr_') + stem + '.pdf';
  link.textContent = partial ? 'Download Completed Pages' : 'Download PDF';
  openJobResult(result);
}

async function run() {
  if (!job || loading || active) return;
  if (output && !output.downloaded && !confirm('Replace the undownloaded OCR result?')) return;
  const controller = new AbortController();
  const signal = controller.signal;
  active = controller; workPage = 0;
  const originals = $('ocr-originals');
  job.gallery?.destroy();
  job.gallery = undefined;
  originals.hidden = true; // Avoid parallel thumbnail rendering during OCR.
  $('ocr-run').disabled = $('ocr-change').disabled = $('ocr-reset').disabled = true;
  $('ocr-cancel').hidden = false;
  $('ocr-cancel').disabled = false;
  $('ocr-cancel').focus({ preventScroll:true });
  progressPanel.hidden = false;
  const counts = { total:job.view.numPages, completed:0, pagesRead:0, already:0, wordsFound:0 };
  progressAt('Preparing OCR · Page 0 of ' + counts.total, 0);
  say('');
  let worker, paintTask, doc;
  let fatal;
  const stopPaint = () => paintTask?.cancel();
  signal.addEventListener('abort', stopPaint, { once:true });
  const stopWorker = async () => {
    const prior = worker;
    worker = undefined;
    if (prior) await prior.terminate().catch(() => {});
  };
  try {
    await job.view.cleanup().catch(() => {});
    signal.throwIfAborted();
    doc = await PDFLib.PDFDocument.load(job.bytes, { updateMetadata:false });
    const { total } = counts;
    let font;
    for (let number = 1; number <= total; number++) {
      signal.throwIfAborted();
      workPage = number;
      const prefix = 'Page ' + number + ' of ' + total;
      progressAt(prefix + ' · checking existing text…', (number-1)/total);
      let pg, canvas;
      try {
        pg = await withLimit(job.view.getPage(number),signal,45000,'The PDF page could not be opened in time.');
        const originalText = await withLimit(pg.getTextContent(),signal,45000,'The page text could not be checked in time.');
        if (originalText.items.some(item => typeof item.str === 'string' && /\S/u.test(item.str))) {
          counts.already++;
        } else {
          if (!worker) {
            progressAt(prefix + ' · loading the offline English engine…', (number-1)/total);
            ({ worker, fatal } = await buildWorker(signal, message => {
              if (signal.aborted || !worker || message.status !== 'recognizing text') return;
              progressAt('Page ' + workPage + ' of ' + total + ' · recognizing text…', (workPage - 1 + Math.min(1, Math.max(0, message.progress))) / total);
            }));
            await withLimit(Promise.race([worker.setParameters({ tessedit_pageseg_mode:Tesseract.PSM.AUTO, user_defined_dpi:'216' }),fatal]), signal, 15000, 'The OCR engine did not respond.');
          }
          const unit = pg.getViewport({scale:1});
          const scale = Math.min(3, 2400 / Math.max(unit.width, unit.height), Math.sqrt(4_200_000 / (unit.width * unit.height)));
          if (!Number.isFinite(scale) || scale <= 0) throw Error('Page ' + number + ' has an invalid size.');
          const viewport = pg.getViewport({ scale });
          canvas = document.createElement('canvas');
          canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
          progressAt(prefix + ' · rendering…', (number-1)/total);
          paintTask = pg.render({ canvasContext:canvas.getContext('2d'), viewport, background:'#fff', annotationMode:pdfjs.AnnotationMode.DISABLE });
          await withLimit(paintTask.promise,signal,45000,'The scanned page could not be rendered in time.');
          paintTask = undefined;
          progressAt(prefix + ' · recognizing text…', (number-1)/total);
          const recognized = worker.recognize(canvas, { rotateAuto:false }, {blocks:true});
          const read = await withLimit(Promise.race([recognized,fatal]),signal,120000,'Recognition took too long. Try splitting this PDF into smaller sections.');
          const words = wordsOf(read.data);
          if (words.length) {
            font ??= await doc.embedFont(PDFLib.StandardFonts.Helvetica);
            const wordCount = await writeLayer(doc,doc.getPage(number-1),font,viewport,words);
            if (wordCount) { counts.pagesRead++; counts.wordsFound += wordCount; }
          }
        }
        counts.completed = number;
        progressAt(prefix + ' · complete', number/total);
      } finally {
        if (paintTask) { const rendering = paintTask; paintTask = undefined; rendering.cancel(); await rendering.promise.catch(() => {}); }
        if (canvas) { canvas.width = 0; canvas.height = 0; }
        pg?.cleanup();
      }
      if (number % 12 === 0) await job.view.cleanup().catch(() => {});
    }
    signal.throwIfAborted();
    if (!counts.pagesRead) {
      if (counts.already === counts.total) showAlready(true);
      else say('No new English text was found. Check that the scans are upright and readable.');
      return;
    }
    $('ocr-cancel').disabled = true;
    await stopWorker();
    progressAt('Page ' + counts.total + ' of ' + counts.total + ' · saving searchable PDF…',1);
    await presentPdf(await doc.save({updateFieldAppearances:false}), counts, false);
  } catch(error) {
    if (signal.aborted && counts.completed && doc) {
      try {
        await stopWorker();
        progressAt('Saving ' + counts.completed + ' completed pages…', counts.completed / counts.total);
        const partial = await PDFLib.PDFDocument.create();
        const copied = await partial.copyPages(doc, Array.from({length:counts.completed}, (_,i) => i));
        copied.forEach(page => partial.addPage(page));
        await presentPdf(await partial.save({updateFieldAppearances:false}), counts, true);
      } catch {
        say('OCR stopped, but the completed pages could not be saved. Your original PDF is unchanged.', true);
      }
    } else {
      say(signal.aborted ? 'OCR canceled before the first page finished. Your original PDF is still loaded.'
        : error.message || 'OCR could not be completed.', !signal.aborted);
    }
  } finally {
    signal.removeEventListener('abort', stopPaint);
    await stopWorker();
    await job.view.cleanup().catch(() => {});
    originals.hidden = false;
    job.gallery = pageGallery({ pdf:job.view, strip:sourceStrip, h });
    active = undefined;
    $('ocr-run').disabled = $('ocr-change').disabled = $('ocr-reset').disabled = false;
    if (job?.already) $('ocr-run').disabled = true;
    $('ocr-cancel').hidden = true; progressPanel.hidden = true;
    if (result.hidden) $('ocr-run').focus({ preventScroll:true });
  }
}

$('ocr-form').addEventListener('submit', e => { e.preventDefault(); void run(); });
$('ocr-cancel').onclick = () => {
  if (!active) return;
  $('ocr-cancel').disabled = true;
  progressLabel.textContent = 'Canceling OCR…';
  active.abort(abortError());
};
let changeAgreed = false;
$('ocr-change').onclick = () => { if (!active && !loading) window.qdotChangeFile(() => { changeAgreed = true; pick.click(); }); };
pick.addEventListener('cancel', () => { changeAgreed = false; });
// Reset puts the page previews back to their normal size: this tool has no other setting.
const zoomSlider = sourceZoom.querySelector('input'), resetView = $('ocr-reset-view');
const syncReset = () => { resetView.disabled = zoomSlider.value === zoomSlider.defaultValue; };
zoomSlider.addEventListener('input', syncReset);
resetView.onclick = () => {
  if (active || loading) return;
  zoomSlider.value = zoomSlider.defaultValue;
  zoomSlider.dispatchEvent(new Event('input')); zoomSlider.dispatchEvent(new Event('change'));
};
syncReset();
$('ocr-back').onclick = () => closeJobResult(result, $('ocr-run'));
$('ocr-reset').onclick = $('ocr-result-reset').onclick = startOver;
$('ocr-download').onclick = () => { if (output) output.downloaded = true; };
pick.onchange = () => { const file = pick.files[0]; pick.value = ''; void load(file); };
const dragFeedback = on => {
  drop.classList.toggle('ocr-drag-active',on);
  $('ocr-drop-title').textContent = on ? 'Drop PDF here' : 'Drop your PDF here';
};
for (const type of ['dragenter','dragover']) document.addEventListener(type, e => {
  if (!e.dataTransfer?.types.includes('Files')) return;
  e.preventDefault();
  if (!active && !loading && result.hidden) { e.dataTransfer.dropEffect = 'copy'; if (!drop.hidden) dragFeedback(true); }
});
document.addEventListener('dragleave', e => { if (!e.relatedTarget) dragFeedback(false); });
document.addEventListener('drop', e => {
  if (!e.dataTransfer?.files.length) return;
  e.preventDefault(); dragFeedback(false); void load(e.dataTransfer.files[0]);
});
pick.disabled = false;
