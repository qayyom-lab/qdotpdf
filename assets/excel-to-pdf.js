/* Stage 1.57: Excel to PDF. Everything heavy (reader, fonts, PDF writer) is loaded only after a file is chosen. */
import { openJobResult, closeJobResult } from './job-result.js';
import { beginStageProgress, checkStageCancel, stageYield } from './stage-progress.js?v=141';
import { isFileDrag } from './conversion-refinements.js?v=stage-1-48';

const $ = id => document.getElementById(id);
const pick = $('pick'), drop = $('drop'), dropTitle = drop.querySelector('.qdot-drop-title'), status = $('finish-status'), filebar = $('print-filebar');
const work = $('print-workspace'), form = $('print-form'), result = $('finish-done'), run = $('print-run'), download = $('print-download'), output = $('print-output');
const canvas = $('print-preview'), stage = $('xl-stage'), tabs = $('xl-tabs'), list = $('xl-sheets'), previous = $('print-prev'), next = $('print-next');
const paper = $('f-paper'), margins = $('f-margins'), dates = $('f-dates'), grid = $('xl-grid');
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
  const [open, pages, pen, pdfjs] = await Promise.all([import('./xlsx-open.js?v=stage-1-57'), import('./xlsx-pages.js?v=stage-1-57'), import('./xlsx-pen.js?v=stage-1-57'), import('./vendor/pdf.min.mjs')]);
  const vendor = new URL('./vendor/', import.meta.url);
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdf.worker.min.mjs', vendor).href;
  const view = bytes => pdfjs.getDocument({ data: bytes, isEvalSupported: false, cMapPacked: true, cMapUrl: new URL('cmaps/', vendor).href, standardFontDataUrl: new URL('standard_fonts/', vendor).href }).promise;
  return { ...open, ...pages, missing: pen.missing, view };
})().catch(error => { kit = undefined; throw error; });

/* ---------- What the person has chosen ---------- */
// Dates and paper follow the country: month first and Letter in the United States, day first and A4 elsewhere.
const zone = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { return ''; } })();
const american = /-US$/i.test(navigator.language || '') && /^(America\/|Pacific\/Honolulu|US\/)/.test(zone);
const lettersize = american || /-CA$/i.test(navigator.language || '') && /^America\//.test(zone);
if (american) for (const option of dates.options) option.defaultSelected = option.value === 'month';

let job = null, loading = false, running = false, turn = 0, wait, url, shown, stopThumbs;
const radio = name => form.querySelector('[name=' + name + ']:checked').value;
function setRadio(name, value) {
  for (const input of form.querySelectorAll('[name=' + name + ']')) { input.checked = input.value === value; input.closest('label').classList.toggle('on', input.checked); }
}
const chosen = () => [...list.querySelectorAll('input:not(#xl-all):checked')].map(input => +input.value);
const dayFirst = () => dates.value !== 'month';
const settings = () => ({ size: radio('xl-size'), turn: radio('xl-turn'), paper: paper.value, margins: margins.value, fallbackPaper: lettersize ? 1 : 9 });
/** The number Excel uses for this moment, for a date in the header or footer. */
const now = () => { const d = new Date(); return (Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()) - Date.UTC(1899, 11, 30)) / 864e5; };
const info = total => ({ total, now: now(), file: job.file.name, options: { dayFirst: dayFirst() }, grid: grid.checked });

/* ---------- The preview: the page itself, made exactly as in the final PDF ---------- */
function refresh() {
  if (!job) return;
  const sheets = chosen(), made = job.made = job.kit.plan(job.ready, sheets, settings()), total = made.pages.length;
  job.page = Math.max(0, Math.min(total - 1, job.page));
  for (const row of list.querySelectorAll('.oc-row')) {
    const input = row.querySelector('input'); if (input.id === 'xl-all') continue;
    const part = made.parts.find(p => p.index === +input.value), sheet = job.book.sheets[input.value];
    row.classList.toggle('on', input.checked);
    row.querySelector('.oc-sub').textContent = part ? part.count ? plural(part.count, 'page') : 'empty' : sheet.state === 'visible' ? '' : 'hidden in Excel';
  }
  const all = $('xl-all'); if (all) { const boxes = list.querySelectorAll('input:not(#xl-all)'); all.checked = sheets.length === boxes.length; all.indeterminate = sheets.length > 0 && !all.checked; }
  const used = made.parts.filter(p => p.count), sizes = new Set(used.map(p => job.kit.PAPER_NAMES[p.paper])), turns = new Set(used.map(p => p.landscape));
  run.disabled = !total;
  $('xl-summary').textContent = !sheets.length ? 'Choose at least one sheet' : !total ? 'Nothing to print on ' + (sheets.length === 1 ? 'this sheet' : 'these sheets')
    : [used.length > 1 && plural(used.length, 'sheet'), plural(total, 'page'), sizes.size === 1 ? [...sizes][0] : 'mixed sizes', turns.size === 1 ? used[0].landscape ? 'Landscape' : 'Portrait' : 'mixed'].filter(Boolean).join(' · ');
  tabs.hidden = used.length < 2;
  tabs.replaceChildren(...used.map(p => { const b = document.createElement('button'); b.type = 'button'; b.className = 'xl-tab'; b.textContent = p.name; b.dataset.from = p.from; b.onclick = () => { job.page = p.from; showPage(); }; return b; }));
  showPage();
}
function showPage() {
  const { made } = job, total = made.pages.length, version = ++turn;
  clearTimeout(wait);
  previous.disabled = job.page <= 0; next.disabled = job.page >= total - 1;
  $('print-preview-number').textContent = total ? 'Page ' + (job.page + 1) + ' of ' + total : '';
  const empty = $('xl-empty'); empty.hidden = !!total; canvas.hidden = !total;
  if (!total) { empty.textContent = chosen().length ? 'There is nothing on the chosen sheets.' : 'Choose a sheet to see its pages.'; $('xl-scale').textContent = ''; stage.classList.remove('waiting'); return; }
  const page = made.pages[job.page], part = made.parts.find(p => job.page >= p.from && job.page < p.from + p.count);
  for (const tab of tabs.children) { const on = +tab.dataset.from === part.from; if (on) { tab.setAttribute('aria-current', 'true'); tabs.scrollLeft = Math.max(0, tab.offsetLeft - tabs.offsetLeft - 40); } else tab.removeAttribute('aria-current'); }
  $('xl-scale').textContent = advice(part, page);
  stage.style.setProperty('--shape', page.paper.w / page.paper.h);
  stage.classList.add('waiting');
  wait = setTimeout(() => void draw(page, version), 40);
}
function advice(part, page) {
  const percent = Math.round(part.scale * 100), size = radio('xl-size'), text = percent === 100 ? job.book.csv ? '' : 'Shown at the same size as in Excel.' : job.book.csv ? 'The table is reduced to ' + percent + '% to fit.' : 'The sheet is ' + (percent < 100 ? 'reduced' : 'enlarged') + ' to ' + percent + '% of its size in Excel.';
  if (percent >= 55) return size === 'excel' && page.cols[0] > page.s.areas?.[0]?.c1 ? text + ' Some columns are on this extra page: choose “Fit to width” to keep them together.' : text;
  const tips = [];
  if (size === 'sheet') tips.push('“Fit to width”'); else if (!part.landscape) tips.push('Landscape');
  if (part.paper !== 8 && part.paper !== 3) tips.push('a larger paper such as A3');
  if (margins.value !== 'narrow') tips.push('narrow margins');
  return text + ' For larger text, try ' + tips.join(' or ') + '.';
}
async function draw(page, version) {
  const current = () => version === turn && job;
  try {
    const book = await job.kit.Book.create(), total = job.made.pages.length;
    await job.kit.paintPage(book, page, info(total));
    if (!current()) return;
    const pdf = await job.kit.view(await book.doc.save({ useObjectStreams: false, updateFieldAppearances: false }));
    try {
      const source = await pdf.getPage(1), base = source.getViewport({ scale: 1 }), wide = stage.clientWidth * Math.min(devicePixelRatio || 1, 2);
      const viewport = source.getViewport({ scale: Math.min(Math.max(wide, 900) / base.width, Math.sqrt(9e6 / (base.width * base.height))) }), sheet = document.createElement('canvas');
      sheet.width = Math.round(viewport.width); sheet.height = Math.round(viewport.height);
      await source.render({ canvasContext: sheet.getContext('2d'), viewport, background: '#fff' }).promise;
      if (!current()) return;
      canvas.width = sheet.width; canvas.height = sheet.height; canvas.getContext('2d').drawImage(sheet, 0, 0); sheet.width = sheet.height = 0;
      canvas.setAttribute('aria-label', 'Page ' + (job.page + 1) + ' of the new PDF');
      stage.classList.remove('waiting');
    } finally { void pdf.destroy(); }
  } catch (error) { if (current()) { stage.classList.remove('waiting'); console.error(error); setStatus('This page can’t be previewed. ' + error.message, true); } }
}

/* ---------- Opening a file ---------- */
const HELP = {
  old: 'This is an older Excel file (.xls). Open it in Excel, choose Save As, pick “Excel Workbook (.xlsx)” and choose the new file here.',
  locked: 'This workbook has a password. Open it in Excel, go to File, Info, Protect Workbook, Encrypt with Password, empty the box, save, and choose it again.',
  pdf: 'This is a PDF already. To turn it into Excel, use PDF to Excel.'
};
function sheetRow(sheet, index) {
  const row = document.createElement('label'), input = document.createElement('input'), name = document.createElement('span'), sub = document.createElement('small');
  row.className = 'oc-row'; input.type = 'checkbox'; input.value = index; input.checked = job.start.includes(index);
  name.className = 'xl-name'; name.textContent = name.title = sheet.name; sub.className = 'oc-sub';
  row.append(input, name, sub); return row;
}
function listSheets() {
  const { sheets } = job.book, some = sheets.map((sheet, i) => [sheet, i]).filter(([sheet]) => sheet.state !== 'veryHidden'), rows = some.map(([sheet, i]) => sheetRow(sheet, i));
  if (rows.length > 3) {
    const row = document.createElement('label'), input = document.createElement('input'), name = document.createElement('span'), sub = document.createElement('small');
    row.className = 'oc-row xl-all'; input.type = 'checkbox'; input.id = 'xl-all'; input.value = -1; name.className = 'xl-name'; name.textContent = 'All sheets'; sub.className = 'oc-sub'; sub.textContent = '';
    input.onchange = event => { event.stopPropagation(); for (const box of list.querySelectorAll('input:not(#xl-all)')) box.checked = input.checked && job.book.sheets[box.value].state === 'visible'; job.page = 0; refresh(); };
    row.append(input, name, sub); rows.unshift(row);
  }
  list.replaceChildren(...rows);
  $('xl-sheet-group').hidden = some.length < 2;
  [...form.querySelectorAll('.oc-group:not([hidden]) .oc-step')].forEach((step, i) => { step.textContent = i + 1; });
}
/** The settings a file starts with: its own print setup when it has one, else every column on the page. */
function defaults() {
  const { book } = job, sheets = job.start.map(i => book.sheets[i]);
  setRadio('xl-size', !book.csv && sheets.length && sheets.every(job.kit.hasPrintSetup) ? 'excel' : 'width');
  setRadio('xl-turn', 'auto');
  grid.checked = false;
}
async function measure(say) {
  job.ready = await job.kit.prepare(job.book, { dayFirst: dayFirst() }, { pause: stageYield, say });
}
async function load(file) {
  if (!file || running || loading) return;
  loading = true; work.inert = filebar.inert = true; setStatus();
  const progress = beginStageProgress('Opening your file…');
  const before = job;
  try {
    const [tools, buffer] = await Promise.all([loadKit(), file.arrayBuffer()]), bytes = new Uint8Array(buffer), kind = tools.fileKind(bytes), say = (text, done, total) => progress.set(text, done, total);
    if (HELP[kind]) throw Error(HELP[kind]);
    if (kind === 'text' && !/\.(csv|tsv|txt|tab)$/i.test(file.name)) throw Error('Choose an Excel (.xlsx) or CSV file.');
    if (!bytes.length) throw Error('This file is empty.');
    tools.missing.clear();
    const stem = file.name.replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').trim() || 'Workbook';
    const book = kind === 'zip' ? await tools.openWorkbook(bytes, { pause: stageYield, say }) : tools.csvWorkbook(tools.decodeText(bytes), stem);
    const visible = book.sheets.map((sheet, i) => i).filter(i => book.sheets[i].state === 'visible');
    job = { file, stem, kit: tools, book, start: visible.length ? visible : [0], page: 0 };
    await measure(say);
    clearResult(); closeJobResult(result);
    const hidden = book.sheets.filter(sheet => sheet.state !== 'visible').length;
    $('print-file-info').textContent = file.name + (book.csv ? '' : ' · ' + plural(book.sheets.length, 'sheet')) + ' · ' + sizeText(file.size);
    $('xl-hidden').hidden = !hidden || !visible.length; $('xl-hidden').textContent = hidden === 1 ? 'One hidden sheet is left out. Tick it to include it.' : 'Hidden sheets are left out. Tick them to include them.';
    if (!book.sheets.some(sheet => sheet.state === 'hidden')) $('xl-hidden').hidden = true;
    form.querySelector('[name=xl-size][value=excel]').closest('label').hidden = !!book.csv;
    $('xl-dates').hidden = !!book.csv || !tools.usesShortDates(book);
    grid.closest('label').hidden = !!book.csv;
    paper.options[0].textContent = book.csv ? 'Automatic (' + (lettersize ? 'US Letter' : 'A4') + ')' : 'As in the file'; margins.options[0].textContent = book.csv ? 'Normal' : 'As in the file';
    listSheets(); defaults();
    document.body.classList.add('has-files'); $('finish').classList.add('has-job-file');
    drop.hidden = true; filebar.hidden = work.hidden = false;
    const tile = filebar.querySelector('.tb-tile b'); if (tile) tile.textContent = book.csv ? 'CSV' : 'XLSX';
    refresh();
  } catch (error) { job = before; console.info(error); setStatus('Could not open “' + file.name + '”. ' + error.message, true); }
  finally { progress.end(); loading = false; work.inert = filebar.inert = false; }
}

/* ---------- Making the PDF ---------- */
const SAY = {
  drawing: 'a drawing or SmartArt', control: 'buttons, form boxes or embedded objects', headerPicture: 'the picture in the header or footer', picture: 'a picture in a format browsers can’t read',
  chart: 'a chart of a type that is not supported yet'
};
function notes(parts) {
  const { sheets } = job.book, used = parts.filter(p => p.count).map(p => sheets[p.index]), out = [];
  const where = key => { const names = used.filter(sheet => sheet.notes.has(key)).map(sheet => '“' + sheet.name + '”'); return names.length ? names.length > 3 ? names.length + ' sheets' : names.join(', ').replace(/, ([^,]+)$/, ' and $1') : ''; };
  const left = Object.keys(SAY).filter(where).map(key => SAY[key] + ' (' + where(key) + ')');
  if (left.length) out.push('Left out: ' + left.join('; ') + '.');
  if (where('chart3d')) out.push('3D charts are drawn flat.');
  if (where('chartDetail')) out.push('Trend lines in charts are left out.');
  if (where('condition')) out.push('Some highlighting rules could not be worked out (' + where('condition') + ').');
  const { size } = job.ready.calc.failed;
  if (size) out.push(plural(size, 'formula') + (size === 1 ? ' has' : ' have') + ' no saved result in this file and could not be worked out here, so ' + (size === 1 ? 'its cell is' : 'their cells are') + ' empty. Open the file in Excel, save it and convert it again.');
  const lost = [...job.kit.missing]; if (lost.length) out.push('No font here has ' + (lost.length === 1 ? 'this character' : 'these characters') + ', shown as “?”: ' + lost.slice(0, 12).join(' ') + (lost.length > 12 ? ' …' : ''));
  return out.join(' ');
}
/** One bookmark per sheet. */
function bookmarks(doc, parts) {
  const used = parts.filter(p => p.count); if (used.length < 2) return;
  const { context, catalog } = doc, pages = doc.getPages(), top = context.nextRef(), refs = used.map(() => context.nextRef());
  used.forEach((p, i) => context.assign(refs[i], context.obj({ Title: PDFLib.PDFHexString.fromText(p.name), Parent: top, Dest: [pages[p.from].ref, 'Fit'], ...(i ? { Prev: refs[i - 1] } : {}), ...(refs[i + 1] ? { Next: refs[i + 1] } : {}) })));
  context.assign(top, context.obj({ Type: 'Outlines', First: refs[0], Last: refs.at(-1), Count: refs.length }));
  catalog.set(PDFLib.PDFName.of('Outlines'), top); catalog.set(PDFLib.PDFName.of('PageMode'), PDFLib.PDFName.of('UseOutlines'));
}
function clearResult() {
  stopThumbs?.(); stopThumbs = undefined; if (shown) void shown.destroy(); shown = undefined; output.replaceChildren();
  if (url) URL.revokeObjectURL(url); url = undefined; download.removeAttribute('href');
}
async function convert() {
  if (!job || running || loading) return;
  const progress = beginStageProgress('Creating your PDF…', { cancelAction: () => {} }), { pages, parts } = job.made, about = info(pages.length);
  if (!pages.length) { progress.end(); return; }
  running = true; work.inert = filebar.inert = true; run.disabled = true; setStatus(); clearResult(); job.kit.missing.clear();
  try {
    const book = await job.kit.Book.create(); let last = performance.now();
    for (const [i, page] of pages.entries()) {
      await job.kit.paintPage(book, page, about);
      if (performance.now() - last > 60) { progress.set('Creating page ' + (i + 1) + ' of ' + pages.length + '…', i + 1, pages.length + 1); await new Promise(done => setTimeout(done, 0)); checkStageCancel(progress); last = performance.now(); }
    }
    bookmarks(book.doc, parts);
    book.doc.setTitle(job.stem, { showInWindowTitleBar: true }); book.doc.setCreator('QdotPDF'); book.doc.setProducer('QdotPDF (https://qdotpdf.com)');
    progress.set('Saving your PDF…', pages.length, pages.length + 1); await stageYield();
    const bytes = await book.doc.save({ useObjectStreams: true, updateFieldAppearances: false }); checkStageCancel(progress);
    url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' })); download.href = url; download.download = job.stem + '.pdf';
    const note = notes(parts), caution = $('print-result-note'); caution.textContent = note; caution.hidden = !note;
    $('print-result-info').textContent = pages.length + (pages.length === 1 ? ' page · ' : ' pages · ') + download.download;
    progress.end(); openJobResult(result);
    shown = await job.kit.view(bytes.slice()).catch(() => undefined);
    if (shown) stopThumbs = thumbs(shown);
  } catch (error) { clearResult(); if (error.name === 'AbortError') setStatus('Canceled. Your file is still loaded.'); else { console.error(error); setStatus('Could not create the PDF. ' + error.message, true); } }
  finally { progress.end(); running = false; work.inert = filebar.inert = false; run.disabled = false; }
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
form.addEventListener('change', async event => {
  const { target } = event;
  if (target.type === 'radio') setRadio(target.name, target.value);
  if (!job || loading) return;
  if (target === dates) {
    loading = true; const progress = beginStageProgress('Reading dates…');
    try { await measure((text, done, total) => progress.set(text, done, total)); } finally { progress.end(); loading = false; }
  }
  if (target.closest('#xl-sheets')) job.page = job.made.parts.find(p => p.index === +target.value)?.from || 0;
  refresh();
});
function reset() {
  if (running || loading) return;
  for (const select of [paper, margins, dates]) select.value = [...select.options].find(o => o.defaultSelected)?.value || select.options[0].value;
  if (job) { job.page = 0; listSheets(); defaults(); refresh(); setStatus('Settings reset. Your file is still loaded.'); }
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
let resized; addEventListener('resize', () => { clearTimeout(resized); resized = setTimeout(() => { if (job && !work.hidden && result.hidden && canvas.width < stage.clientWidth * Math.min(devicePixelRatio || 1, 2) - 20) showPage(); }, 200); });

const quiet = () => { drop.classList.remove('pdf-print-drop-active'); dropTitle.textContent = 'Drop your Excel file here'; };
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
