import { beginStageProgress, stageYield, checkStageCancel } from './stage-progress.js?v=141';
import { openJobResult, closeJobResult } from './job-result.js';
import * as pdfjs from './vendor/pdf.min.mjs';
import { isFileDrag, paintPdfPage } from './conversion-refinements.js?v=stage-1-48';

const $ = id => document.getElementById(id);
const vendor = new URL('./vendor/', import.meta.url);
pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdf.worker.min.mjs', vendor).href;
const viewPdf = bytes => pdfjs.getDocument({
  data: bytes.slice(), isEvalSupported: false, cMapPacked: true,
  cMapUrl: new URL('cmaps/', vendor).href, standardFontDataUrl: new URL('standard_fonts/', vendor).href
}).promise;
const dispose = pdf => { if (pdf) void pdf.destroy().catch(() => {}); };
const status = $('finish-status'), pick = $('pick'), done = $('finish-done'), form = $('sheet-form'),
  run = $('sheet-run'), workspace = $('sheet-workspace'), fileBar = $('sheet-file-bar'), drop = $('drop'),
  dropLabel = drop.querySelector('[data-pages-per-sheet-drop-label]'), download = $('sheet-download');
const thumbnails = $('sheet-thumbnails'), resultStrip = $('sheet-result-strip'), previewCanvas = $('sheet-canvas');
const grid = { 2:[1,2], 4:[2,2], 6:[2,3], 9:[3,3], 12:[3,4], 16:[4,4] };
const paper = { a4:[595.28,841.89], a3:[841.89,1190.55], letter:[612,792] };
const margin = 8 * 72 / 25.4, gutter = 3 * 72 / 25.4;
let job, currentSheet = 1, inputTicket = 0, paintTicket = 0, resultTicket = 0, loading = false, running = false;
let sourceWatch, outputWatch, resultPdf, downloadUrl, previewTimer;
const defaults = { 'sheet-count':'4', 'sheet-paper':'a4', 'sheet-orientation':'portrait', 'sheet-order':'row-ltr', 'sheet-thumb-zoom':'108' };
function setStatus(message = '', error = false) {
  status.textContent = message;
  status.classList.toggle('error', error);
}
function lockInputs(locked) {
  form.inert = fileBar.inert = thumbnails.inert = locked;
  run.disabled = locked;
}
function readSetup() {
  const per = Number($('sheet-count').value), order = $('sheet-order').value, landscape = $('sheet-orientation').value === 'landscape';
  const dims = paper[$('sheet-paper').value];
  if (!grid[per] || !dims || !['row-ltr','row-rtl','col-ltr','col-rtl'].includes(order)) throw new Error('Choose a valid sheet layout.');
  const [width,height] = landscape ? [...dims].reverse() : dims;
  const [cols,rows] = landscape ? [...grid[per]].reverse() : grid[per];
  return { per, order, width, height, cols, rows,
    cellWidth: (width - margin * 2 - gutter * (cols - 1)) / cols,
    cellHeight: (height - margin * 2 - gutter * (rows - 1)) / rows,
    border: $('sheet-border').checked };
}
function fitCell(layout, slot, pageWidth, pageHeight) {
  let col, row;
  if (layout.order.startsWith('row')) { col = slot % layout.cols; row = Math.floor(slot / layout.cols); }
  else { col = Math.floor(slot / layout.rows); row = slot % layout.rows; }
  if (layout.order.endsWith('rtl')) col = layout.cols - 1 - col;
  const cellX = margin + col * (layout.cellWidth + gutter);
  const cellY = layout.height - margin - layout.cellHeight - row * (layout.cellHeight + gutter);
  const scale = Math.min(layout.cellWidth / pageWidth, layout.cellHeight / pageHeight);
  return { cellX, cellY, scale,
    x: cellX + (layout.cellWidth - pageWidth * scale) / 2,
    y: cellY + (layout.cellHeight - pageHeight * scale) / 2 };
}
function visibleBox(page) {
  const media = page.getMediaBox(), crop = page.getCropBox();
  let left = Math.max(media.x, crop.x), bottom = Math.max(media.y, crop.y),
    right = Math.min(media.x + media.width, crop.x + crop.width),
    top = Math.min(media.y + media.height, crop.y + crop.height);
  if (!(right > left && top > bottom)) {
    left = media.x; bottom = media.y; right = media.x + media.width; top = media.y + media.height;
  }
  if (!(right > left && top > bottom)) throw new Error('A source page has invalid dimensions.');
  return { left,bottom,right,top };
}
function sheetCount() { return job ? Math.ceil(job.doc.getPageCount() / readSetup().per) : 1; }
function updateCounter() {
  const sheets = sheetCount();
  currentSheet = Math.max(1, Math.min(sheets, currentSheet));
  $('sheet-number').textContent = 'Sheet ' + currentSheet + ' of ' + sheets;
  $('sheet-previous').disabled = currentSheet === 1;
  $('sheet-next').disabled = currentSheet === sheets;
}
async function renderSheetPreview(ticket) {
  const active = job;
  if (!active) return;
  const layout = readSetup(), first = (currentSheet - 1) * layout.per;
  const sheet = document.createElement('canvas'), dpr = Math.min(window.devicePixelRatio || 1, 2);
  const px = (Math.min(620, previewCanvas.parentElement.clientWidth || 620) * dpr) / layout.width;
  sheet.width = Math.ceil(layout.width * px); sheet.height = Math.ceil(layout.height * px);
  const ctx = sheet.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, sheet.width, sheet.height);
  try {
    for (let slot = 0; slot < layout.per && first + slot < active.pdf.numPages; slot++) {
      if (active !== job || ticket !== paintTicket) return;
      const page = await active.pdf.getPage(first + slot + 1);
      const size = page.getViewport({ scale: 1 });
      const frame = fitCell(layout, slot, size.width, size.height), actual = page.getViewport({ scale: frame.scale * px });
      const piece = document.createElement('canvas');
      piece.width = Math.ceil(actual.width); piece.height = Math.ceil(actual.height);
      await page.render({ canvasContext: piece.getContext('2d'), viewport: actual, background:'#fff', annotationMode: pdfjs.AnnotationMode.DISABLE }).promise;
      if (active !== job || ticket !== paintTicket) return;
      ctx.drawImage(piece, frame.x * px, (layout.height - frame.y - size.height * frame.scale) * px, actual.width, actual.height);
      if (layout.border) {
        ctx.strokeStyle = '#707a86'; ctx.lineWidth = Math.max(.5, .5 * px);
        ctx.strokeRect(frame.cellX * px, (layout.height - frame.cellY - layout.cellHeight) * px, layout.cellWidth * px, layout.cellHeight * px);
      }
    }
    if (active !== job || ticket !== paintTicket) return;
    previewCanvas.width = sheet.width; previewCanvas.height = sheet.height;
    previewCanvas.getContext('2d').drawImage(sheet, 0, 0);
    previewCanvas.dataset.previewReady = 'true';
  } catch (error) {
    if (active === job && ticket === paintTicket) setStatus('The sheet preview could not be rendered: ' + error.message, true);
  }
}
function schedulePreview() {
  if (!job) return;
  updateCounter();
  clearTimeout(previewTimer);
  delete previewCanvas.dataset.previewReady;
  const ticket = ++paintTicket;
  previewTimer = setTimeout(() => { void renderSheetPreview(ticket); }, 60);
}
function thumbCards(container, doc, type, onOpen) {
  container.replaceChildren();
  const records = [];
  for (let page = 1; page <= doc.numPages; page++) {
    const card = document.createElement(onOpen ? 'button' : 'figure');
    card.className = 'pages-per-sheet-thumb'; card.dataset.page = String(page);
    if (onOpen) {
      card.type = 'button';
      card.setAttribute('aria-label','Preview ' + type.toLowerCase() + ' ' + page);
      card.onclick = () => onOpen(page);
    }
    const media = document.createElement('div'); media.className = 'pages-per-sheet-media';
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 0;
    canvas.setAttribute('aria-hidden','true'); media.append(canvas);
    const caption = document.createElement(onOpen ? 'span' : 'figcaption'); caption.textContent = type + ' ' + page;
    card.append(media,caption);
    container.append(card);
    records.push({ card,canvas,page });
  }
  let active = true;
  const paint = async ({card,canvas,page}) => {
    if (!active) return;
    try { await paintPdfPage(doc,page,canvas,160,215); }
    catch { if (active) card.dataset.previewFailed = 'true'; }
  };
  let observer;
  if ('IntersectionObserver' in window) {
    observer = new IntersectionObserver(entries => {
      for (const entry of entries) if (entry.isIntersecting) {
        observer.unobserve(entry.target);
        void paint(records[Number(entry.target.dataset.page)-1]);
      }
    }, { root: onOpen ? null : container, rootMargin: '150px' });
    records.forEach(({card}) => observer.observe(card));
  } else void (async () => { for (const item of records) await paint(item); })();
  return () => { active = false; observer?.disconnect(); };
}
function showSource(page) {
  const doc = job?.pdf;
  if (!doc) return;
  const canvas = document.createElement('canvas');
  const dialog = document.createElement('dialog');
  dialog.className = 'pages-per-sheet-preview-dialog';
  dialog.setAttribute('aria-label','Source page ' + page);
  const bar = document.createElement('div'); bar.className = 'bar';
  const title = document.createElement('h2'); title.textContent = 'Source page ' + page;
  const close = document.createElement('button'); close.type = 'button';
  close.textContent = '×'; close.setAttribute('aria-label','Close preview');
  close.onclick = () => dialog.close();
  bar.append(title,close); dialog.append(bar,canvas);
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog); dialog.showModal();
  paintPdfPage(doc,page,canvas,1180,1480).catch(() => {
    const message = document.createElement('p'); message.textContent = 'Preview unavailable.';
    canvas.replaceWith(message);
  });
}
function releaseResult() {
  ++resultTicket;
  outputWatch?.(); outputWatch = undefined;
  dispose(resultPdf); resultPdf = undefined;
  if (downloadUrl) URL.revokeObjectURL(downloadUrl);
  downloadUrl = undefined; download.removeAttribute('href');
  resultStrip.replaceChildren();
  $('sheet-result-zoom').value = '150'; zoomResultThumbnails();
}
function resetSettings() {
  if (running || loading) return;
  for (const [id,value] of Object.entries(defaults)) $(id).value = value;
  $('sheet-border').checked = false;
  zoomThumbnails();
  currentSheet = 1; setStatus('Settings reset. Your PDF is still loaded.'); schedulePreview();
}
function clearJob() {
  if (running || loading) return;
  if (!confirm('Clear this job and start over? Download any results you want to keep first.')) return;
  ++inputTicket; ++paintTicket;
  clearTimeout(previewTimer); sourceWatch?.(); sourceWatch = undefined; thumbnails.replaceChildren();
  dispose(job?.pdf); job = undefined;
  releaseResult(); resetSettings();
  closeJobResult(done);
  document.body.classList.remove('has-files');
  $('finish').classList.remove('has-job-file');
  workspace.hidden = fileBar.hidden = true; drop.hidden = false;
  previewCanvas.width = previewCanvas.height = 0;
  delete previewCanvas.dataset.previewReady;
  setStatus(''); pick.focus();
}
async function loadFile(file) {
  if (!file || running) return;
  if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') { setStatus('Choose a PDF file.', true); return; }
  const ticket = ++inputTicket;
  loading = true; lockInputs(true); setStatus('Opening PDF…');
  const progress = beginStageProgress('Opening the source PDF…', { cancelAction: () => {} });
  let pdf;
  try {
    await stageYield();
    const bytes = new Uint8Array(await file.arrayBuffer());
    checkStageCancel(progress);
    const doc = await PDFLib.PDFDocument.load(bytes, { updateMetadata:false, parseSpeed: PDFLib.ParseSpeeds.Fast });
    if (!doc.getPageCount()) throw new Error('This PDF does not contain pages.');
    checkStageCancel(progress);
    pdf = await viewPdf(bytes);
    checkStageCancel(progress);
    progress.end();
    if (ticket !== inputTicket) { dispose(pdf); return; }
    ++paintTicket; sourceWatch?.(); dispose(job?.pdf); releaseResult();
    job = { file,doc,pdf };
    currentSheet = 1;
    $('sheet-file-info').textContent = file.name + ' · ' + doc.getPageCount() + (doc.getPageCount() === 1 ? ' page' : ' pages');
    closeJobResult(done);
    document.body.classList.add('has-files');
    $('finish').classList.add('has-job-file');
    drop.hidden = true;
    fileBar.hidden = workspace.hidden = false;
    sourceWatch = thumbCards(thumbnails,pdf,'Page',showSource);
    setStatus(); schedulePreview();
  } catch (error) {
    dispose(pdf);
    if (ticket === inputTicket) {
      if (progress.signal.aborted) setStatus('Open canceled. Your previous selection was kept.');
      else setStatus('Cannot open this PDF. If it is password protected, unlock it first. ' + error.message, true);
    }
  } finally {
    progress.end();
    if (ticket === inputTicket) { loading = false; lockInputs(false); }
  }
}
function zoomThumbnails() { thumbnails.style.setProperty('--sheet-thumb-width', $('sheet-thumb-zoom').value + 'px'); }
function zoomResultThumbnails() { resultStrip.style.setProperty('--sheet-result-thumb-width',$('sheet-result-zoom').value + 'px'); }
function sourceName(file) { return file.name.replace(/\.pdf$/i,'').replace(/[\\/:*?"<>|\u0000-\u001f]/g,'-').trim() || 'Document'; }

async function impose(active, layout, progress) {
  const out = await PDFLib.PDFDocument.create();
  const pages = active.doc.getPages(), total = Math.ceil(pages.length / layout.per);
  for (let first = 0; first < pages.length; first += layout.per) {
    const current = Math.floor(first / layout.per);
    const label = 'Preparing sheet ' + (current + 1) + ' of ' + total + '…';
    setStatus(label);
    progress.set(label, current, total);
    await stageYield();
    checkStageCancel(progress);
    const sheet = out.addPage([layout.width,layout.height]);
    const count = Math.min(layout.per,pages.length-first);
    for (let slot = 0; slot < count; slot++) {
      const page = pages[first+slot], box = visibleBox(page);
      const rawWidth = box.right-box.left, rawHeight = box.top-box.bottom;
      const rotate = ((page.getRotation().angle % 360) + 360) % 360;
      if (![0,90,180,270].includes(rotate)) throw new Error('Page ' + (first+slot+1) + ' uses unsupported rotation.');
      const swapped = rotate === 90 || rotate === 270;
      const frame = fitCell(layout,slot,swapped ? rawHeight : rawWidth,swapped ? rawWidth : rawHeight);
      const width = rawWidth * frame.scale, height = rawHeight * frame.scale;
      const contents = page.node.Contents();
      if (contents && (!(contents instanceof PDFLib.PDFArray) || contents.size())) {
        const embedded = await out.embedPage(page,box);
        // In PDF coordinates /Rotate is clockwise, while drawPage's rotation is counterclockwise.
        const x = frame.x + (rotate === 180 ? width : rotate === 270 ? height : 0);
        const y = frame.y + (rotate === 90 ? width : rotate === 180 ? height : 0);
        sheet.drawPage(embedded,{x,y,width,height,rotate:PDFLib.degrees(-rotate)});
      }
      if (layout.border) sheet.drawRectangle({ x:frame.cellX,y:frame.cellY,width:layout.cellWidth,height:layout.cellHeight,
        borderColor:PDFLib.rgb(.44,.48,.53),borderWidth:.5 });
    }
  }
  progress.set('Writing the PDF file…');
  await stageYield();
  checkStageCancel(progress);
  return { bytes:await out.save(), sheets:out.getPageCount() };
}
form.addEventListener('submit',async event => {
  event.preventDefault();
  if (!job || loading || running) return;
  running = true; lockInputs(true); setStatus('Preparing your PDF…'); releaseResult();
  const progress = beginStageProgress('Preparing your PDF…', { cancelAction: () => {} });
  try {
    const active = job, result = await impose(active,readSetup(),progress);
    checkStageCancel(progress);
    progress.cancelWith(null);
    progress.set('Preparing the result preview…');
    downloadUrl = URL.createObjectURL(new Blob([result.bytes],{type:'application/pdf'}));
    download.href = downloadUrl; download.download = 'n-up_' + sourceName(active.file) + '.pdf';
    $('sheet-result-label').textContent = result.sheets + (result.sheets === 1 ? ' sheet · ' : ' sheets · ') + download.download;
    setStatus(); openJobResult(done);
    const ticket = resultTicket;
    try {
      const pdf = await viewPdf(result.bytes);
      if (ticket !== resultTicket) dispose(pdf);
      else { resultPdf = pdf; outputWatch = thumbCards(resultStrip,pdf,'Sheet'); }
    } catch { if (ticket === resultTicket) $('sheet-result-label').textContent += ' · Preview unavailable; the PDF is ready to download.'; }
  } catch (error) {
    releaseResult();
    if (progress.signal.aborted) setStatus('Export canceled. Your PDF and settings were kept.');
    else setStatus('Could not create the sheets: ' + error.message,true);
  } finally { progress.end(); running = false; lockInputs(false); }
});
pick.addEventListener('change',() => {
  const file = pick.files[0]; pick.value = '';
  void loadFile(file);
});
$('sheet-change-file').addEventListener('click',() => window.qdotChangeFile(() => pick.click()));
$('sheet-reset').addEventListener('click',resetSettings);
$('sheet-start-over').addEventListener('click',clearJob);
$('sheet-result-start-over').addEventListener('click',clearJob);
$('sheet-back').addEventListener('click',() => { closeJobResult(done,$('sheet-count')); schedulePreview(); });
$('sheet-previous').addEventListener('click',() => { currentSheet--; schedulePreview(); });
$('sheet-next').addEventListener('click',() => { currentSheet++; schedulePreview(); });
$('sheet-thumb-zoom').addEventListener('input',zoomThumbnails);
$('sheet-result-zoom').addEventListener('input',zoomResultThumbnails);
form.addEventListener('change',() => { currentSheet = 1; schedulePreview(); });
window.addEventListener('resize',() => { if (done.hidden) schedulePreview(); });
const clearDrop = () => {
  drop.classList.remove('pages-per-sheet-drop-active'); dropLabel.textContent = 'Drop your PDF here';
};
for (const name of ['dragover','dragenter']) document.addEventListener(name,event => {
  if (!isFileDrag(event)) return;
  event.preventDefault();
  if (drop.contains(event.target) && done.hidden) {
    event.dataTransfer.dropEffect = 'copy'; drop.classList.add('pages-per-sheet-drop-active'); dropLabel.textContent = 'Drop PDF here';
  }
});
drop.addEventListener('dragleave',event => { if (!event.relatedTarget || !drop.contains(event.relatedTarget)) clearDrop(); });
document.addEventListener('drop',event => {
  if (!isFileDrag(event)) return;
  event.preventDefault(); clearDrop();
  if (done.hidden && !running) void loadFile(event.dataTransfer.files[0]);
});
pick.disabled = false;
