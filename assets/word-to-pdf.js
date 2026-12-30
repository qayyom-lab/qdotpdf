/* Stage 1.59: Word to PDF. Everything heavy (reader, fonts, PDF writer) is loaded only after a file is chosen. */
import { openJobResult, closeJobResult } from './job-result.js';
import { beginStageProgress, checkStageCancel, stageYield } from './stage-progress.js?v=141';
import { isFileDrag } from './conversion-refinements.js?v=stage-1-48';

const $ = id => document.getElementById(id);
const pick = $('pick'), drop = $('drop'), dropTitle = drop.querySelector('.qdot-drop-title'), status = $('finish-status'), filebar = $('print-filebar');
const work = $('print-workspace'), form = $('print-form'), result = $('finish-done'), run = $('print-run'), download = $('print-download'), output = $('print-output');
const canvas = $('print-preview'), stage = $('xl-stage'), strip = $('xl-strip'), previous = $('print-prev'), next = $('print-next');
const paper = $('dx-paper'), margins = $('dx-margins'), sides = $('xl-sides'), range = $('dx-range-text'), outline = $('f-bookmarks');
const numbers = $('dx-numbers'), numberStyle = $('dx-number-style'), skip = $('dx-skip');
const plural = (n, one) => n.toLocaleString('en') + ' ' + one + (n === 1 ? '' : 's');
const sizeText = n => n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
const setStatus = (text = '', error = false) => { status.textContent = text; status.classList.toggle('error', error); };

/* ---------- Loaded with the first file ---------- */
let kit;
function script(src) {
  return new Promise((resolve, reject) => {
    const tag = document.createElement('script');
    tag.src = src; tag.onload = resolve; tag.onerror = () => { tag.remove(); reject(Error('A part of this tool could not be loaded. Check your connection and try again.')); };
    document.head.append(tag);
  });
}
const loadKit = () => kit ||= (async () => {
  if (!window.PDFLib) await script('assets/vendor/pdf-lib.min.js');
  const [office, open, pages, pen, pdfjs] = await Promise.all([import('./xlsx-open.js?v=stage-1-59z3'), import('./docx-open.js?v=stage-1-59z3'), import('./docx-pages.js?v=stage-1-59z3'), import('./xlsx-pen.js?v=stage-1-59z3'), import('./vendor/pdf.min.mjs')]);
  const vendor = new URL('./vendor/', import.meta.url);
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdf.worker.min.mjs', vendor).href;
  const view = bytes => pdfjs.getDocument({ data: bytes, isEvalSupported: false, cMapPacked: true, cMapUrl: new URL('cmaps/', vendor).href, standardFontDataUrl: new URL('standard_fonts/', vendor).href }).promise;
  return { ...open, ...pages, fileKind: office.fileKind, missing: pen.missing, view };
})().catch(error => { kit = undefined; throw error; });

/* ---------- What the person has chosen ---------- */
// Points, width by height. The page keeps the direction it has in the file.
const PAPERS = { a4: [595.3, 841.9], a3: [841.9, 1190.6], a5: [419.55, 595.3], letter: [612, 792], legal: [612, 1008], tabloid: [792, 1224] }, NAMES = { a4: 'A4', a3: 'A3', a5: 'A5', letter: 'US Letter', legal: 'US Legal', tabloid: 'Tabloid' };
const zone = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { return ''; } })();
const lettersize = /-US$/i.test(navigator.language || '') && /^(America\/|Pacific\/Honolulu|US\/)/.test(zone) || /-CA$/i.test(navigator.language || '') && /^America\//.test(zone);

// The same margins as in Word's own Margins list, in points. The labels and the four boxes use inches where paper is Letter, millimeters elsewhere.
const all = n => ({ left: n, right: n, top: n, bottom: n }), MARGINS = { normal: all(72), moderate: { left: 54, right: 54, top: 72, bottom: 72 }, narrow: all(36), wide: { left: 144, right: 144, top: 72, bottom: 72 } };
const unit = lettersize ? 72 : 72 / 25.4, SIDES = ['top', 'bottom', 'left', 'right'], sideBox = side => $('dx-margin-' + side);
for (const [value, text] of Object.entries(lettersize ? { normal: '1 in', moderate: '1 and 0.75 in', narrow: '0.5 in', wide: '1 and 2 in' } : { normal: '25 mm', moderate: '25 and 19 mm', narrow: '13 mm', wide: '25 and 51 mm' })) [...margins.options].find(o => o.value === value).textContent += ' (' + text + ')';
if (lettersize) { $('xl-unit').textContent = 'in inches'; for (const side of SIDES) Object.assign(sideBox(side), { max: '3', step: '0.05', defaultValue: '1' }); }
let marginsWere = 'file';
/** What is in a margin box; an empty or impossible number goes back to the last good one. */
function sideValue(side) {
  const box = sideBox(side), n = Number(box.value), good = box.value.trim() !== '' && Number.isFinite(n) ? Math.max(0, Math.min(+box.max, n)) : Number(box.dataset.last ?? box.defaultValue);
  if (box.value === '' || good !== n) box.value = good; box.dataset.last = good; return good * unit;
}
const marginChoice = () => margins.value === 'custom' ? Object.fromEntries(SIDES.map(side => [side, sideValue(side)])) : MARGINS[margins.value];
/** Custom starts from the margins that were on the page. */
function fillSides() {
  const page = job?.made?.pages[job.page]; if (!page) return;
  for (const side of SIDES) { const box = sideBox(side), n = page.geo[side] / unit; box.value = Math.min(+box.max, lettersize ? Math.round(n * 100) / 100 : Math.round(n)); box.dataset.last = box.value; }
}

let job = null, loading = false, running = false, turn = 0, wait, url, shown, stopThumbs;
const radio = name => form.querySelector('[name=' + name + ']:checked').value;
function setRadio(name, value) {
  for (const input of form.querySelectorAll('[name=' + name + ']')) { input.checked = input.value === value; input.closest('label').classList.toggle('on', input.checked); }
}
const settings = () => { const fit = radio('dx-fit'), turn = radio('dx-turn'); return fit === 'word' ? {} : { fit: fit === 'page', paper: PAPERS[paper.value], margins: marginChoice(), turn: turn === 'auto' ? null : turn }; };
const numberChoice = use => numbers.value === 'off' ? null : n => ({ top: numbers.value[0] === 't', side: numbers.value[1], text: numberStyle.value, skip: skip.checked, at: use.indexOf(n) + 1, total: use.length });
/** “As in Word” leaves everything as it is in the file; another paper, direction or margin needs a new layout. */
function matchFit(target) {
  if (target.name === 'dx-fit') { if (target.value === 'word') { paper.value = margins.value = 'file'; setRadio('dx-turn', 'auto'); } else if (target.value === 'page') margins.value = 'file'; }
  else if (target === margins && margins.value !== 'file' || sides.contains(target)) setRadio('dx-fit', 'width');
  else if ((target === paper || target.name === 'dx-turn') && radio('dx-fit') === 'word') setRadio('dx-fit', 'width');
}
/** Text or table lines that would stand outside the new paper. */
const tooWide = page => page.items.some(i => (i.k === 'text' || i.k === 'edge') && Math.max(i.x2 ?? 0, i.x + (i.w || 0)) > (page.base || page.paper).w + 2);
/** The pages in the box, such as “1-3, 5”, counted from 0. Null when it can't be read. */
function readRange(text, total) {
  const found = new Set(); if (!text.trim()) return null;
  for (const part of text.replace(/\s*[-–]\s*/g, '-').split(/[\s,;]+/)) {
    if (!part) continue; const m = /^(\d+)(?:-(\d*))?$/.exec(part); if (!m) return null;
    let from = +m[1], to = m[2] === undefined ? from : m[2] === '' ? total : +m[2]; if (from > to) [from, to] = [to, from]; if (from < 1) return null;
    for (let i = from; i <= Math.min(to, total); i++) found.add(i - 1);
  }
  return found.size ? [...found].sort((a, b) => a - b) : null;
}
/** The numbers of the pages that go into the PDF, counted from 0. */
const wanted = () => { const total = job.made.pages.length; return radio('dx-pages') === 'some' ? readRange(range.value, total) || [] : Array.from({ length: total }, (_, i) => i); };

/* ---------- The preview: the page itself, made exactly as in the final PDF ---------- */
function refresh(again = true) {
  if (!job) return;
  sides.hidden = margins.value !== 'custom'; marginsWere = margins.value; $('dx-range').hidden = radio('dx-pages') !== 'some';
  if (again) { job.made = job.kit.plan(job.book, settings()); listPages(); }
  const { made } = job, total = made.pages.length, use = wanted(), kept = new Set(use), heads = made.heads.filter(h => kept.has(h.page)).length;
  job.page = Math.max(0, Math.min(total - 1, job.page)); range.placeholder = total > 1 ? 'for example 1-' + Math.min(3, total) : '1';
  const hint = $('dx-range-hint'); hint.textContent = !range.value.trim() ? 'This document has ' + plural(total, 'page') + '.' : use.length ? plural(use.length, 'page') + ' of ' + total + ' chosen.' : 'Type page numbers from 1 to ' + total + ', such as 1-3, 5.';
  [...strip.children].forEach((button, i) => button.classList.toggle('dx-out', !kept.has(i)));
  $('dx-bookmarks').hidden = !made.heads.length; $('dx-bookmarks-hint').textContent = heads ? plural(heads, 'heading') + ' found.' : 'No heading on the chosen pages.';
  const sizes = new Set(use.map(i => sizeName(made.pages[i].paper))), turns = new Set(use.map(i => made.pages[i].paper.w > made.pages[i].paper.h));
  run.disabled = !use.length;
  $('dx-pages-group').hidden = total < 2; [...form.querySelectorAll('.oc-group')].filter(g => !g.hidden).forEach((g, i) => { g.querySelector('.oc-step').textContent = i + 1; });
  const fit = radio('dx-fit'), changed = paper.value !== 'file' || margins.value !== 'file' || radio('dx-turn') !== 'auto', wideOne = fit === 'width' && changed ? made.pages.findIndex(tooWide) : -1;
  $('dx-fit-hint').textContent = fit === 'word' ? '' : !changed ? 'Now choose the orientation or paper below.' : fit === 'page' ? 'Every page keeps its layout and is made to fit the new page.' : wideOne >= 0 ? 'Page ' + (wideOne + 1) + ' has a table or text that is too wide for this page. Fit to page shows all of it.' : 'The text keeps its size, so the number of pages can change.'; $('dx-fit-hint').hidden = !$('dx-fit-hint').textContent;
  const on = numbers.value !== 'off', doubled = on && (job.ownNumbers ??= job.kit.ownNumbers(job.book)); $('xl-style').hidden = !on; $('dx-skip-line').hidden = !on || use.length < 2;
  $('dx-numbers-hint').hidden = !doubled; $('dx-numbers-hint').textContent = doubled ? 'This file already has its own page numbers. Choose Off to keep only those.' : '';
  $('xl-summary').textContent = !use.length ? 'Choose at least one page' : [plural(use.length, 'page'), sizes.size === 1 ? [...sizes][0] : 'different paper sizes', turns.size === 1 ? [...turns][0] ? 'Landscape' : 'Portrait' : 'Portrait and Landscape'].join(' · ');
  showPage();
}
/** “A4”, or the measured size when the paper has no name. */
function sizeName({ w, h }) {
  const [a, b] = [Math.min(w, h), Math.max(w, h)], known = Object.keys(PAPERS).find(k => Math.abs(PAPERS[k][0] - a) < 3 && Math.abs(PAPERS[k][1] - b) < 3), show = n => lettersize ? +(n / 72).toFixed(2) : Math.round(n / 72 * 25.4);
  return known ? NAMES[known] : show(w) + ' × ' + show(h) + (lettersize ? ' in' : ' mm');
}
function showPage() {
  const { made } = job, total = made.pages.length, version = ++turn, page = made.pages[job.page];
  clearTimeout(wait);
  previous.disabled = job.page <= 0; next.disabled = job.page >= total - 1;
  $('print-preview-number').textContent = 'Page ' + (job.page + 1) + ' of ' + total; markPage();
  const use = wanted(); $('xl-scale').textContent = !use.length ? 'Type the pages you want.' : !use.includes(job.page) ? 'This page is not in your PDF.' : radio('dx-fit') === 'page' && page.scale ? 'Page size: ' + Math.round(page.scale[0] * 100) + '% of the Word page.' : paper.value === 'file' && margins.value === 'file' && radio('dx-turn') === 'auto' ? 'Paper and margins as in your Word file.' : 'The text is laid out again for the new page.';
  stage.style.setProperty('--shape', page.paper.w / page.paper.h); applyZoom();
  stage.classList.add('waiting');
  wait = setTimeout(() => void draw(page, version), 40);
}
/** Draws one page of the new PDF on `target`. False when it is no longer wanted. */
async function picture(page, scale, target, current) {
  const { kit, made } = job, book = await kit.Book.create();
  const use = wanted(), n = made.pages.indexOf(page); await kit.paintPage(book, page, { made, book: job.book, numbers: use.includes(n) ? numberChoice(use)?.(n) : null });
  if (!current()) return false;
  const pdf = await kit.view(await book.doc.save({ useObjectStreams: false, updateFieldAppearances: false }));
  try {
    const source = await pdf.getPage(1), base = source.getViewport({ scale: 1 }), viewport = source.getViewport({ scale: scale(base.width, base.height) }), sheet = document.createElement('canvas');
    sheet.width = Math.round(viewport.width); sheet.height = Math.round(viewport.height);
    await source.render({ canvasContext: sheet.getContext('2d'), viewport, background: '#fff' }).promise;
    if (!current()) return false;
    target.width = sheet.width; target.height = sheet.height; target.getContext('2d').drawImage(sheet, 0, 0); sheet.width = sheet.height = 0;
    return true;
  } finally { void pdf.destroy(); }
}
async function draw(page, version) {
  const current = () => version === turn && job;
  try {
    const wide = canvas.clientWidth * Math.min(devicePixelRatio || 1, 2), done = await picture(page, (w, h) => Math.min(Math.max(wide, 900) / w, Math.sqrt(16e6 / (w * h))), canvas, current);
    if (!done) return;
    canvas.setAttribute('aria-label', 'Page ' + (job.page + 1) + ' of the new PDF');
    stage.classList.remove('waiting'); void paintStrip();
  } catch (error) { if (current()) { stage.classList.remove('waiting'); console.error(error); setStatus('This page can’t be previewed. ' + error.message, true); } }
}

/* ---------- Zoom ---------- */
const ZOOMS = [1, 1.25, 1.5, 2, 2.5, 3, 4]; let zoom = 1;
/** At 100% the whole page is visible. Closer than that, the frame takes the full width and the page can be moved around in it. */
function applyZoom() {
  const x = (stage.scrollLeft + stage.clientWidth / 2) / (stage.scrollWidth || 1), y = (stage.scrollTop + stage.clientHeight / 2) / (stage.scrollHeight || 1), was = stage.classList.contains('zoomed'), top = stage.scrollTop < 2 || stage.page !== job.page; stage.page = job.page; // a new page starts at its top
  stage.classList.remove('zoomed'); stage.style.height = canvas.style.width = canvas.style.height = '';
  $('xl-fit').textContent = Math.round(zoom * 100) + '%'; $('xl-out').disabled = zoom <= 1; $('xl-in').disabled = zoom >= ZOOMS.at(-1);
  if (zoom <= 1) { stage.tabIndex = -1; stage.scrollTop = stage.scrollLeft = 0; return; }
  const w = stage.clientWidth, h = stage.clientHeight; stage.classList.add('zoomed'); stage.style.height = h + 'px'; canvas.style.width = Math.round(w * zoom) + 'px'; canvas.style.height = Math.round(h * zoom) + 'px'; stage.tabIndex = 0;
  stage.scrollLeft = (was ? x : .5) * stage.scrollWidth - stage.clientWidth / 2; stage.scrollTop = was && !top ? y * stage.scrollHeight - stage.clientHeight / 2 : 0;
}
function setZoom(value) { if (!job || value === zoom) return; zoom = value; applyZoom(); clearTimeout(wait); const version = ++turn, page = job.made.pages[job.page]; if (page) wait = setTimeout(() => void draw(page, version), 120); }
$('xl-in').onclick = () => setZoom(ZOOMS.find(z => z > zoom) || zoom);
$('xl-out').onclick = () => setZoom(ZOOMS.filter(z => z < zoom).at(-1) || 1);
$('xl-fit').onclick = () => setZoom(1);
stage.addEventListener('dblclick', () => setZoom(zoom > 1 ? 1 : 2));
let grip; // with a mouse the page is moved by dragging; a finger scrolls it anyway
stage.addEventListener('pointerdown', event => { if (zoom <= 1 || event.pointerType !== 'mouse' || event.button || event.target !== canvas) return; grip = { x: event.clientX + stage.scrollLeft, y: event.clientY + stage.scrollTop }; stage.setPointerCapture(event.pointerId); stage.classList.add('held'); event.preventDefault(); stage.focus({ preventScroll: true }); });
stage.addEventListener('pointermove', event => { if (!grip) return; stage.scrollLeft = grip.x - event.clientX; stage.scrollTop = grip.y - event.clientY; });
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) stage.addEventListener(type, () => { grip = undefined; stage.classList.remove('held'); });

/* ---------- Small pictures of all pages, drawn only when they come into view ---------- */
const inView = new Set(); let stripTurn = 0, painting = false;
const watcher = new IntersectionObserver(items => { for (const item of items) if (item.isIntersecting) inView.add(item.target); else inView.delete(item.target); void paintStrip(); }, { root: strip, rootMargin: '0px 160px' });
function listPages() {
  const { pages } = job.made, from = strip.scrollLeft; ++stripTurn;
  watcher.disconnect(); inView.clear(); strip.hidden = pages.length < 2; stage.classList.toggle('above-strip', pages.length > 1);
  if (strip.hidden) { strip.replaceChildren(); return; }
  const before = [...strip.children];
  strip.replaceChildren(...pages.map((page, i) => {
    const button = document.createElement('button'), small = document.createElement('canvas'), number = document.createElement('span');
    button.type = 'button'; button.className = 'xl-mini'; button.dataset.page = i; button.tabIndex = -1; button.style.setProperty('--shape', page.paper.w / page.paper.h);
    button.setAttribute('aria-label', 'Page ' + (i + 1));
    const old = before[i]?.querySelector('canvas'); small.width = small.height = 1; if (old?.width > 1) { small.width = old.width; small.height = old.height; small.getContext('2d').drawImage(old, 0, 0); } // the old picture stays until the new one is ready
    number.textContent = i + 1; button.append(small, number); return button;
  }));
  strip.scrollLeft = from; for (const button of strip.children) watcher.observe(button);
}
function markPage() {
  const old = strip.querySelector('[aria-current]'), now = strip.children[job.page]; if (old && old !== now) { old.removeAttribute('aria-current'); old.tabIndex = -1; }
  if (!now) return; now.setAttribute('aria-current', 'true'); now.tabIndex = 0;
  const left = now.offsetLeft - strip.offsetLeft, right = left + now.offsetWidth; if (left < strip.scrollLeft + 30 || right > strip.scrollLeft + strip.clientWidth - 30) strip.scrollLeft = left - (strip.clientWidth - now.offsetWidth) / 2;
}
async function paintStrip() {
  if (painting) return; painting = true;
  try {
    while (job && !running && !loading && !stage.classList.contains('waiting')) { // the large page always goes first
      const button = [...inView].filter(b => !b.dataset.done).sort((a, b) => a.dataset.page - b.dataset.page)[0]; if (!button) break;
      const version = stripTurn; button.dataset.done = 'true';
      try { if (!await picture(job.made.pages[button.dataset.page], w => 150 / w, button.querySelector('canvas'), () => version === stripTurn && job && !running)) delete button.dataset.done; }
      catch (error) { console.info(error); }
      await new Promise(done => setTimeout(done, 0));
    }
  } finally { painting = false; }
}
strip.addEventListener('click', event => { const button = event.target.closest('.xl-mini'); if (button && job) { job.page = +button.dataset.page; showPage(); } });
strip.addEventListener('keydown', event => {
  const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1, Home: -1e9, End: 1e9 }[event.key]; if (!step || !job) return;
  event.preventDefault(); job.page = Math.max(0, Math.min(job.made.pages.length - 1, job.page + step)); showPage(); strip.children[job.page]?.focus({ preventScroll: true });
});

/* ---------- Opening a file ---------- */
const HELP = {
  old: 'This is an older Word file (.doc). Open it in Word, choose Save As, pick “Word Document (.docx)” and choose the new file here.',
  locked: 'This document has a password. Open it in Word, go to File, Info, Protect Document, Encrypt with Password, empty the box, save, and choose it again.',
  pdf: 'This is a PDF already. To turn it into Word, use PDF to Word.',
  text: 'Choose a Word file (.docx). For plain text, use Text to PDF.'
};
async function load(file) {
  if (!file || running || loading) return;
  loading = true; work.inert = filebar.inert = true; setStatus();
  const progress = beginStageProgress('Opening your file…');
  const before = job;
  try {
    const [tools, buffer] = await Promise.all([loadKit(), file.arrayBuffer()]), bytes = new Uint8Array(buffer), say = (text, done, total) => progress.set(text, done, total);
    if (!bytes.length) throw Error('This file is empty.');
    const kind = tools.fileKind(bytes); if (HELP[kind]) throw Error(HELP[kind]);
    tools.missing.clear();
    const book = await tools.openDocument(bytes, { pause: stageYield, say }); await tools.prepare(book, { say }); say('Laying out the pages…'); await stageYield();
    const stem = file.name.replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').trim() || 'Document';
    const made = tools.plan(book, settings()); // a document that can't be laid out must not replace the one that is open
    job = { file, stem, kit: tools, book, made, page: 0 }; zoom = 1; range.value = ''; setRadio('dx-pages', 'all');
    clearResult(); closeJobResult(result);
    $('print-file-info').textContent = file.name + ' · ' + sizeText(file.size);
    document.body.classList.add('has-files'); $('finish').classList.add('has-job-file');
    drop.hidden = true; filebar.hidden = work.hidden = false;
    listPages(); refresh(false);
  } catch (error) { job = before; console.info(error); setStatus('Could not open “' + file.name + '”. ' + error.message, true); }
  finally { progress.end(); loading = false; work.inert = filebar.inert = false; void paintStrip(); }
}

/* ---------- Making the PDF ---------- */
const LEFT = {
  drawing: 'a drawing', control: 'form buttons', picture: 'a picture in an old Windows format (EMF, WMF) that browsers can’t read',
  chart: 'a chart of a type that is not supported yet', chunk: 'text inserted from another file'
};
function notes() {
  const { notes: found } = job.book, out = [], left = Object.keys(LEFT).filter(key => found.has(key)).map(key => LEFT[key]);
  if (left.length) out.push('Left out: ' + left.join('; ') + '.');
  if (found.has('changes')) out.push('Tracked changes are shown as accepted.');
  if (found.has('comments')) out.push('Comments are not in the PDF.');
  if (found.has('equation')) out.push('Equations are written on one line; check them.');
  if (found.has('hyphenation')) out.push('Words are not split at the end of a line, so some lines can break differently than in Word.');
  if (job.book.lowRows) out.push('Some table rows had a fixed height that was too low for their text. They are taller here, so that no text is cut off.');
  if (found.has('lineNumbers')) out.push('Line numbers in the margin are left out.');
  if (found.has('chart3d')) out.push('3D charts are drawn flat.');
  if (found.has('chartDetail')) out.push('Trend lines in charts are left out.');
  const lost = [...job.kit.missing]; if (lost.length) out.push('No font here has ' + (lost.length === 1 ? 'this character' : 'these characters') + ', shown as “?”: ' + lost.slice(0, 12).join(' ') + (lost.length > 12 ? ' …' : ''));
  return out.join(' ');
}
/** Links inside the document, such as a table of contents, lead to their page. */
function innerLinks(doc, nodes, use) {
  const { context } = doc, at = new Map(use.map((n, i) => [n, i])), { PDFName, PDFArray } = PDFLib, { pages } = job.made;
  for (const page of nodes) for (const { to, box } of page.innerLinks || []) {
    const node = page.node || page;
    const i = at.get(to.page); if (i === undefined) continue;
    let list = node.Annots(); if (!list) { list = PDFArray.withContext(context); node.set(PDFName.of('Annots'), list); }
    list.push(context.register(context.obj({ Type: 'Annot', Subtype: 'Link', Rect: box, Border: [0, 0, 0], F: 4, Dest: [doc.getPages()[i].ref, 'XYZ', null, job.kit.heightOf(pages[to.page], to.y - 6), null] })));
  }
}
/** A bookmark for each heading, one inside the other as in the document. */
function bookmarks(doc, use) {
  const at = new Map(use.map((n, i) => [n, i])), heads = job.made.heads.filter(h => at.has(h.page)); if (!heads.length) return;
  const { context, catalog } = doc, { PDFName, PDFHexString } = PDFLib, sheets = doc.getPages(), top = { level: -1, ref: context.nextRef(), kids: [] }, open = [top];
  for (const h of heads) {
    while (open.length > 1 && open.at(-1).level >= h.level) open.pop();
    const entry = { ...h, ref: context.nextRef(), kids: [], parent: open.at(-1) }; entry.parent.kids.push(entry); open.push(entry);
  }
  const deep = entry => entry.kids.reduce((n, kid) => n + 1 + deep(kid), 0), shape = entry => entry.kids.length ? { First: entry.kids[0].ref, Last: entry.kids.at(-1).ref, Count: entry === top ? entry.kids.length : -deep(entry) } : {};
  const write = entry => entry.kids.forEach((kid, i) => {
    context.assign(kid.ref, context.obj({ Title: PDFHexString.fromText(kid.title), Parent: entry.ref, Dest: [sheets[at.get(kid.page)].ref, 'XYZ', null, job.kit.heightOf(job.made.pages[kid.page], kid.y - 6), null], ...(i ? { Prev: entry.kids[i - 1].ref } : {}), ...(entry.kids[i + 1] ? { Next: entry.kids[i + 1].ref } : {}), ...shape(kid) })); write(kid);
  });
  write(top); context.assign(top.ref, context.obj({ Type: 'Outlines', ...shape(top) }));
  catalog.set(PDFName.of('Outlines'), top.ref); if (heads.length > 1) catalog.set(PDFName.of('PageMode'), PDFName.of('UseOutlines'));
}
function clearResult() {
  stopThumbs?.(); stopThumbs = undefined; if (shown) void shown.destroy(); shown = undefined; output.replaceChildren();
  if (url) URL.revokeObjectURL(url); url = undefined; download.removeAttribute('href');
}
async function convert() {
  if (!job || running || loading) return;
  const use = wanted(); if (!use.length) return;
  const { made } = job, info = { made, book: job.book }, progress = beginStageProgress('Creating your PDF…', { cancelAction: () => {} });
  running = true; work.inert = filebar.inert = true; run.disabled = true; setStatus(); clearResult(); job.kit.missing.clear();
  try {
    const book = await job.kit.Book.create(), nodes = []; let last = performance.now();
    for (const [i, n] of use.entries()) {
      nodes.push(await job.kit.paintPage(book, made.pages[n], { ...info, numbers: numberChoice(use)?.(n) }));
      if (performance.now() - last > 60) { progress.set('Creating page ' + (i + 1) + ' of ' + use.length + '…', i + 1, use.length + 1); await new Promise(done => setTimeout(done, 0)); checkStageCancel(progress); last = performance.now(); }
    }
    innerLinks(book.doc, nodes, use); if (outline.checked) bookmarks(book.doc, use);
    book.doc.setTitle(job.book.title || job.stem, { showInWindowTitleBar: true }); book.doc.setCreator('QdotPDF'); book.doc.setProducer('QdotPDF (https://qdotpdf.com)');
    progress.set('Saving your PDF…', use.length, use.length + 1); await stageYield();
    const bytes = await book.doc.save({ useObjectStreams: true, updateFieldAppearances: false }); checkStageCancel(progress);
    url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' })); download.href = url; download.download = job.stem + '.pdf';
    const note = notes(), caution = $('print-result-note'); caution.textContent = note; caution.hidden = !note;
    $('print-result-info').textContent = use.length + (use.length === 1 ? ' page · ' : ' pages · ') + download.download;
    progress.end(); openJobResult(result);
    shown = await job.kit.view(bytes.slice()).catch(() => undefined);
    if (shown) stopThumbs = thumbs(shown);
  } catch (error) { clearResult(); if (error.name === 'AbortError') setStatus('Canceled. Your file is still loaded.'); else { console.error(error); setStatus('Could not create the PDF. ' + error.message, true); } }
  finally { progress.end(); running = false; work.inert = filebar.inert = false; run.disabled = false; void paintStrip(); }
}
function thumbs(pdf) {
  let active = true; const cards = new Map();
  const paint = async (card, number) => {
    try {
      const page = await pdf.getPage(number), base = page.getViewport({ scale: 1 }), viewport = page.getViewport({ scale: Math.min(320 / base.width, 420 / base.height) }), target = card.querySelector('canvas');
      if (!active) return;
      target.width = Math.ceil(viewport.width); target.height = Math.ceil(viewport.height);
      await page.render({ canvasContext: target.getContext('2d'), viewport, background: '#fff' }).promise;
    } catch { if (active) card.dataset.failed = 'true'; }
  };
  const seen = new IntersectionObserver(items => { for (const item of items) if (item.isIntersecting) { seen.unobserve(item.target); void paint(item.target, cards.get(item.target)); } }, { rootMargin: '200px' });
  const made = Array.from({ length: pdf.numPages }, (_, i) => {
    const card = document.createElement('figure'), box = document.createElement('div'), picture = document.createElement('canvas'), caption = document.createElement('figcaption');
    card.className = 'pdf-print-thumb'; box.className = 'pdf-print-thumb-image'; picture.width = picture.height = 0; caption.textContent = 'Page ' + (i + 1);
    box.append(picture); card.append(box, caption); cards.set(card, i + 1); return card;
  });
  output.replaceChildren(...made); for (const card of made) seen.observe(card);
  return () => { active = false; seen.disconnect(); };
}

/* ---------- Buttons ---------- */
form.addEventListener('submit', event => { event.preventDefault(); void convert(); });
form.addEventListener('change', event => {
  const { target } = event;
  if (target.type === 'radio') setRadio(target.name, target.value);
  if (!job || loading) return;
  if (target === margins && margins.value === 'custom' && marginsWere !== 'custom') fillSides();
  matchFit(target); const count = [numbers, numberStyle, skip].includes(target), pagesOnly = count || target === range || target === outline || target.name === 'dx-pages'; if (count || numbers.value !== 'off') { ++stripTurn; for (const b of strip.children) delete b.dataset.done; }
  if (target === range || target.name === 'dx-pages') { const use = wanted(); if (use.length && !use.includes(job.page)) job.page = use[0]; }
  refresh(!pagesOnly); if (target.name === 'dx-pages' && target.value === 'some') range.focus();
});
range.addEventListener('input', () => { if (job && !loading) refresh(false); });
// Enter in a box shows the change; it does not start the conversion.
for (const box of [sides, range]) box.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); event.target.blur(); } });
function reset() {
  if (running || loading) return;
  for (const select of [paper, margins]) select.value = 'file';
  for (const side of SIDES) { sideBox(side).value = sideBox(side).defaultValue; delete sideBox(side).dataset.last; }
  range.value = ''; outline.checked = true; skip.checked = false; numbers.value = 'off'; numberStyle.selectedIndex = 0; setRadio('dx-pages', 'all'); setRadio('dx-fit', 'word'); setRadio('dx-turn', 'auto');
  if (job) { job.page = 0; zoom = 1; refresh(); setStatus('Settings reset. Your file is still loaded.'); }
}
function startOver() {
  if (running || loading || !confirm('Clear this job and start over? Download any results you want to keep first.')) return;
  job = null; ++turn; clearTimeout(wait); clearResult(); reset(); setStatus();
  closeJobResult(result); document.body.classList.remove('has-files'); $('finish').classList.remove('has-job-file');
  work.hidden = filebar.hidden = true; drop.hidden = false; canvas.width = canvas.height = 0; pick.focus();
}
pick.onchange = () => { const file = pick.files[0]; pick.value = ''; void load(file); };
$('print-change').onclick = () => window.qdotChangeFile(() => pick.click());
$('print-reset').onclick = reset;
$('print-start').onclick = $('print-result-start').onclick = startOver;
$('print-back').onclick = () => { closeJobResult(result, run); showPage(); };
previous.onclick = () => { job.page--; showPage(); };
next.onclick = () => { job.page++; showPage(); };
let resized; addEventListener('resize', () => { clearTimeout(resized); resized = setTimeout(() => { if (job && !work.hidden && result.hidden && (zoom > 1 || canvas.width < stage.clientWidth * Math.min(devicePixelRatio || 1, 2) - 20)) showPage(); }, 200); });

const quiet = () => { drop.classList.remove('pdf-print-drop-active'); dropTitle.textContent = 'Drop your Word file here'; };
for (const type of ['dragenter', 'dragover']) document.addEventListener(type, event => {
  if (!isFileDrag(event)) return;
  event.preventDefault();
  if (drop.contains(event.target)) { event.dataTransfer.dropEffect = 'copy'; drop.classList.add('pdf-print-drop-active'); dropTitle.textContent = 'Drop it here'; }
});
drop.addEventListener('dragleave', event => { if (!event.relatedTarget || !drop.contains(event.relatedTarget)) quiet(); });
document.addEventListener('drop', event => { if (!isFileDrag(event)) return; event.preventDefault(); quiet(); if (result.hidden) void load(event.dataTransfer.files[0]); });
pick.disabled = false;
const icon = $('print-heading-icon'); if (icon && window.qdotHomeIcon) { // as a picture, so the letters in the icon are not read as part of the page title
  const picture = new Image(); picture.alt = '';
  const svg = window.qdotHomeIcon(document.body.dataset.printIcon);
  picture.src = 'data:image/svg+xml,' + encodeURIComponent(/xmlns=/.test(svg) ? svg : svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"')); icon.append(picture);
}
