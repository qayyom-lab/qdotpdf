import { beginStageProgress, stageYield, checkStageCancel } from './stage-progress.js?v=141';
import * as pdfjs from './vendor/pdf.min.mjs';

const vendor = new URL('./vendor/', import.meta.url);
pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdf.worker.min.mjs', vendor).href;
const $ = id => document.getElementById(id);
const result = document.querySelector('.compare-result');
const view = document.querySelector('.compare-view');
const prev = $('compare-prev'), next = $('compare-next'), pageInput = $('compare-page');
const highlight = $('compare-highlight'), sensitivity = $('compare-sensitivity');
const summary = $('compare-summary');
const sides = ['original', 'updated'].map((id, i) => ({
  input: $('compare-' + id), picker: $('compare-' + id + '-picker'), file: $('compare-' + id + '-file'),
  label: $('compare-' + id + '-label'), page: $('compare-' + id + '-page'),
  canvas: $('compare-' + id + '-preview'), missing: $('compare-' + id + '-missing'),
  role: i ? 'revised' : 'original', version: 0, loader: null, doc: null
}));

let position = 1, operation = 0, activeRenders = [], frame = null;
const maxPages = () => Math.max(...sides.map(side => side.doc?.numPages || 0));
function setSummary(text, type) {
  summary.textContent = text;
  summary.dataset.result = type || '';
}
function resetPreview() {
  frame = null;
  delete view.dataset.page;
  for (const side of sides) {
    side.page.textContent = '';
    side.canvas.hidden = true;
    side.canvas.width = side.canvas.height = 1;
    side.missing.hidden = true;
    side.canvas.parentElement.style.removeProperty('--compare-aspect');
  }
}
function stopDrawing() {
  ++operation;
  for (const task of activeRenders) task.cancel();
  activeRenders = [];
  resetPreview();
}
const disregard = () => {};
function destroyLoading(task) {
  if (task) void task.destroy().catch(disregard);
}
function syncNav() {
  const total = maxPages();
  position = Math.min(total, Math.max(1, position)) || 1;
  prev.disabled = position <= 1;
  next.disabled = position >= total;
  pageInput.max = total;
  pageInput.value = position;
  $('compare-total').textContent = 'of ' + total;
}
function waitingForFiles() {
  stopDrawing();
  result.hidden = true;
  view.setAttribute('aria-busy', 'false');
  setSummary('');
}
async function chooseFile(side, file) {
  if (!file) return;
  const version = ++side.version;
  document.body.dataset.job = '';
  waitingForFiles();
  destroyLoading(side.loader);
  side.loader = null;
  side.doc = null;
  side.file.dataset.state = '';
  side.file.textContent = 'Opening ' + file.name + '…';
  const instruction = 'Choose another ' + side.role + ' PDF';
  try {
    if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') throw new Error('Choose a PDF file.');
    const data = new Uint8Array(await file.arrayBuffer());
    if (side.version !== version) return;
    const loader = side.loader = pdfjs.getDocument({
      data, isEvalSupported: false,
      cMapUrl: new URL('cmaps/', vendor).href, cMapPacked: true,
      standardFontDataUrl: new URL('standard_fonts/', vendor).href
    });
    const doc = await loader.promise;
    if (side.version !== version) {
      destroyLoading(loader);
      return;
    }
    side.doc = doc;
    side.file.textContent = file.name + ' · ' + doc.numPages + (doc.numPages === 1 ? ' page' : ' pages');
    side.label.textContent = instruction;
    if (sides.every(item => item.doc)) {
      position = 1;
      result.hidden = false;
      void showPage();
    }
  } catch (error) {
    if (side.version !== version) return;
    destroyLoading(side.loader);
    side.loader = null;
    side.file.dataset.state = 'error';
    side.file.textContent = error?.name === 'PasswordException'
      ? 'This PDF is protected. Unlock it first, then choose the unlocked copy.'
      : !/\.pdf$/i.test(file.name) && file.type !== 'application/pdf'
        ? 'Choose a PDF file.'
        : 'Could not open ' + file.name + '. Check that it is a readable PDF.';
    side.label.textContent = instruction;
  }
}
for (const side of sides) {
  side.input.onchange = () => {
    const file = side.input.files[0];
    side.input.value = '';
    void chooseFile(side, file);
  };
  const isFile = event => Array.from(event.dataTransfer?.types || []).includes('Files');
  side.picker.addEventListener('dragover', event => {
    if (!isFile(event)) return;
    event.preventDefault();
    side.picker.classList.add('is-dragging');
  });
  side.picker.addEventListener('dragleave', event => {
    if (!side.picker.contains(event.relatedTarget)) side.picker.classList.remove('is-dragging');
  });
  side.picker.addEventListener('drop', event => {
    if (!event.dataTransfer?.files?.length) return;
    event.preventDefault();
    side.picker.classList.remove('is-dragging');
    void chooseFile(side, event.dataTransfer.files[0]);
  });
}

// Start Over (the button stands in the title line, see exit-button.js): both files go, the choices below stay.
const firstLabels = sides.map(side => side.label.textContent), firstFiles = sides.map(side => side.file.textContent);
addEventListener('qdot-start-over', () => {
  waitingForFiles();
  sides.forEach((side, i) => {
    ++side.version;
    destroyLoading(side.loader);
    side.loader = side.doc = null;
    side.file.dataset.state = '';
    side.file.textContent = firstFiles[i];
    side.label.textContent = firstLabels[i];
  });
  position = 1;
  delete document.body.dataset.job;
  sides[0].input.focus({ preventScroll: true });
});

function pageSize(page) {
  const v = page.getViewport({ scale: 1 });
  if (!(Number.isFinite(v.width) && Number.isFinite(v.height) && v.width > 0 && v.height > 0)) {
    throw new Error('A page has invalid dimensions.');
  }
  return { width: v.width, height: v.height };
}
function localCanvas(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}
const pageDimension = n => new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(n);
function pageMeta(size, number) {
  return 'Page ' + number + ' · ' + pageDimension(size.width) + ' × ' + pageDimension(size.height) + ' pt';
}
function countLabel(count, compared) {
  const percent = 100 * count / compared;
  return percent < .01 ? 'less than 0.01%' : percent.toLocaleString(undefined, { maximumFractionDigits: 2 }) + '%';
}
function findDifferences(rendered, threshold) {
  const [a, b] = rendered;
  const w = Math.min(a.width, b.width), h = Math.min(a.height, b.height);
  const original = a.getContext('2d').getImageData(0, 0, w, h).data;
  const updated = b.getContext('2d').getImageData(0, 0, w, h).data;
  const heat = localCanvas(w, h);
  const ctx = heat.getContext('2d');
  const pixels = ctx.createImageData(w, h);
  let count = 0;
  for (let i = 0; i < original.length; i += 4) {
    if (Math.max(Math.abs(original[i] - updated[i]), Math.abs(original[i+1] - updated[i+1]), Math.abs(original[i+2] - updated[i+2])) < threshold) continue;
    count++;
    pixels.data[i] = 255;
    pixels.data[i+1] = 28;
    pixels.data[i+2] = 112;
    pixels.data[i+3] = 148;
  }
  if (count) ctx.putImageData(pixels, 0, 0);
  return { heat, count, compared: w * h };
}
function drawCurrent(recalculate = false) {
  if (!frame) return;
  const { rendered, sizes, width, height, number } = frame;
  if (rendered.every(Boolean) && (recalculate || !frame.diff)) {
    frame.diff = findDifferences(rendered, Number(sensitivity.value));
  }
  const sizeDiffers = sizes.every(Boolean) && (Math.abs(sizes[0].width - sizes[1].width) > .01 || Math.abs(sizes[0].height - sizes[1].height) > .01);
  const both = sizes.every(Boolean);
  for (const [i, side] of sides.entries()) {
    const size = sizes[i], source = rendered[i];
    side.canvas.parentElement.style.setProperty('--compare-aspect', width + ' / ' + height);
    side.canvas.hidden = !source;
    side.missing.hidden = !!source;
    if (!source) {
      side.page.textContent = 'Missing page';
      side.missing.textContent = 'No page ' + number + ' in the ' + side.role + ' PDF.';
      continue;
    }
    side.page.textContent = pageMeta(size, number);
    side.canvas.setAttribute('aria-label', side.role + ' PDF: ' + side.page.textContent);
    side.canvas.width = width;
    side.canvas.height = height;
    const ctx = side.canvas.getContext('2d');
    ctx.drawImage(source, 0, 0);
    if (highlight.checked && frame.diff?.count) ctx.drawImage(frame.diff.heat, 0, 0);
  }
  if (!both) {
    const missing = sides[sizes[0] ? 1 : 0].role;
    setSummary('Page ' + number + ' is missing from the ' + missing + ' PDF. There is no matching page to compare.', 'missing');
  } else {
    const { count, compared } = frame.diff;
    const difference = count ? countLabel(count, compared) + ' of pixels differ in the overlapping page area.'
      : 'No visible differences detected in the overlapping page area.';
    setSummary(sizeDiffers ? 'Page sizes differ. ' + difference : difference, sizeDiffers ? 'size-different' : count ? 'changed' : 'same');
  }
  view.dataset.page = String(number);
}
async function showPage() {
  if (!sides.every(side => side.doc)) return;
  stopDrawing();
  syncNav();
  const token = operation, number = position;
  view.setAttribute('aria-busy', 'true');
  setSummary('Rendering page ' + number + '…');
  let renders = [];
  const stage = beginStageProgress('Comparing page ' + number + ' of ' + maxPages() + '…', {
    cancelAction: () => { for (const task of renders) task.cancel(); }
  });
  try {
    await stageYield();
    const pages = await Promise.all(sides.map(side => number <= side.doc.numPages ? side.doc.getPage(number) : null));
    if (token !== operation) return;
    checkStageCancel(stage);
    const sizes = pages.map(page => page ? pageSize(page) : null);
    const rawW = Math.max(...sizes.map(s => s?.width || 0)), rawH = Math.max(...sizes.map(s => s?.height || 0));
    // One common scale and origin. Never fit the pages independently or stretch to match.
    const scale = Math.min(1.7, 1360 / Math.max(rawW, rawH));
    const width = Math.max(1, Math.ceil(rawW * scale)), height = Math.max(1, Math.ceil(rawH * scale));
    const rendered = pages.map((page, i) => {
      if (!page) return null;
      const viewport = page.getViewport({ scale });
      const canvas = localCanvas(Math.max(1, Math.ceil(sizes[i].width * scale)), Math.max(1, Math.ceil(sizes[i].height * scale)));
      renders.push(page.render({ canvasContext: canvas.getContext('2d', { alpha: false, willReadFrequently: true }), viewport, background: '#ffffff' }));
      return canvas;
    });
    activeRenders = renders;
    let count = 0;
    await Promise.all(renders.map(task => task.promise.then(() => {
      stage.set('Rendering comparison pages…', ++count, renders.length);
    })));
    if (token !== operation) return;
    checkStageCancel(stage);
    stage.set('Comparing visible pixels…');
    await stageYield();
    checkStageCancel(stage);
    frame = { rendered, sizes, width, height, number };
    drawCurrent();
  } catch (error) {
    if (token !== operation) return;
    for (const task of renders) task.cancel();
    resetPreview();
    setSummary(stage.signal.aborted ? 'Comparison canceled. Press Enter in the page number to retry.'
      : 'Page ' + number + ' could not be rendered or compared. Try another page.', stage.signal.aborted ? '' : 'error');
  } finally {
    stage.end();
    if (token === operation) {
      activeRenders = [];
      view.setAttribute('aria-busy', 'false');
    }
  }
}

function goTo(value) {
  const number = Number(value);
  if (!Number.isInteger(number) || number < 1 || number > maxPages() || number === position) {
    syncNav();
    return;
  }
  position = number;
  void showPage();
}
prev.onclick = () => goTo(position - 1);
next.onclick = () => goTo(position + 1);
pageInput.onchange = () => goTo(pageInput.value);
pageInput.onkeydown = event => { if (event.key === 'Enter') { if (Number(pageInput.value) === position && !frame) void showPage(); else goTo(pageInput.value); } };
highlight.onchange = () => drawCurrent();
sensitivity.onchange = () => drawCurrent(true);
