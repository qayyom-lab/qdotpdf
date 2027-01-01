/* Stage 1.57: Excel to PDF. Everything heavy (reader, fonts, PDF writer) is loaded only after a file is chosen. */
import { openJobResult, closeJobResult } from './job-result.js';
import { beginStageProgress, checkStageCancel, stageYield } from './stage-progress.js?v=141';
import { isFileDrag } from './conversion-refinements.js?v=stage-1-48';

const $ = id => document.getElementById(id);
const pick = $('pick'), drop = $('drop'), dropTitle = drop.querySelector('.qdot-drop-title'), status = $('finish-status'), filebar = $('print-filebar');
const work = $('print-workspace'), form = $('print-form'), result = $('finish-done'), run = $('print-run'), download = $('print-download'), output = $('print-output');
const canvas = $('print-preview'), stage = $('xl-stage'), tabs = $('xl-tabs'), tabBar = $('xl-tabbar'), list = $('xl-sheets'), previous = $('print-prev'), next = $('print-next');
const paper = $('f-paper'), margins = $('f-margins'), grid = $('xl-grid'), sides = $('xl-sides'), strip = $('xl-strip');
const titles = $('f-titles'), rowFrom = $('xl-row-from'), rowTo = $('xl-row-to'), numbers = $('f-numbers'), numberStyle = $('f-number-style');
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
  const [open, pages, pen, pdfjs] = await Promise.all([import('./xlsx-open.js?v=stage-1-62b'), import('./xlsx-pages.js?v=stage-1-62b'), import('./xlsx-pen.js?v=stage-1-62b'), import('./vendor/pdf.min.mjs')]);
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
// Dates look as the file says. Only Excel's own short date leaves its look to each computer: it follows the language and country of the browser.
const shortDate = (() => {
  const usual = american ? 'm/d/yyyy' : 'dd/mm/yyyy', language = navigator.language || '';
  if (/^en(-US)?$/i.test(language)) return usual; // many people outside the United States have a browser in American English
  try {
    const parts = new Intl.DateTimeFormat(language + '-u-ca-gregory-nu-latn', { dateStyle: 'short' }).formatToParts(new Date(2026, 0, 2)), sign = parts.find(p => p.type === 'literal')?.value.trim();
    const look = parts.filter(p => /^(day|month|year)$/.test(p.type)).map(p => p.type === 'year' ? 'yyyy' : p.type[0].repeat(p.value.length)).join(/^[/.-]$/.test(sign) ? sign : '/');
    return /^(?=.*d)(?=.*m)(?=.*yyyy)/.test(look) ? look : usual;
  } catch { return usual; }
})();

// Margins in points. The labels and the four boxes use inches where paper is Letter, millimeters elsewhere.
const MARGINS = { normal: { left: 50.4, right: 50.4, top: 54, bottom: 54 }, moderate: { left: 36, right: 36, top: 36, bottom: 36 }, narrow: 'narrow', wide: { left: 72, right: 72, top: 72, bottom: 72 } };
const unit = lettersize ? 72 : 72 / 25.4, SIDES = ['top', 'bottom', 'left', 'right'], sideBox = side => $('f-margin-' + side);
for (const [value, text] of Object.entries(lettersize ? { normal: '0.7 in', moderate: '0.5 in', narrow: '0.25 in', wide: '1 in' } : { normal: '18 mm', moderate: '13 mm', narrow: '6 mm', wide: '25 mm' })) { const option = [...margins.options].find(o => o.value === value); option.textContent += ' (' + text + ')'; }
if (lettersize) { $('xl-unit').textContent = 'in inches'; for (const side of SIDES) Object.assign(sideBox(side), { max: '2.4', step: '0.05', defaultValue: '0.6' }); }
let marginsWere = 'file';
/** What is in a margin box; an empty or impossible number goes back to the last good one. */
function sideValue(side) {
  const box = sideBox(side), n = Number(box.value), good = box.value.trim() !== '' && Number.isFinite(n) ? Math.max(0, Math.min(+box.max, n)) : Number(box.dataset.last ?? box.defaultValue);
  if (box.value === '' || good !== n) box.value = good; box.dataset.last = good; return good * unit;
}
const marginChoice = () => margins.value === 'custom' ? { ...Object.fromEntries(SIDES.map(side => [side, sideValue(side)])), exact: true } : MARGINS[margins.value] || 'file';
/** Custom starts from the margins that were on the page. */
function fillSides() {
  const page = job?.made?.pages[job.page]; if (!page) return;
  for (const side of SIDES) { const box = sideBox(side), n = page.m[side] / unit; box.value = Math.min(+box.max, lettersize ? Math.round(n * 100) / 100 : Math.round(n)); box.dataset.last = box.value; }
}

let job = null, loading = false, running = false, turn = 0, wait, url, shown, stopThumbs;
const radio = name => form.querySelector('[name=' + name + ']:checked').value;
function setRadio(name, value) {
  for (const input of form.querySelectorAll('[name=' + name + ']')) { input.checked = input.value === value; input.closest('label').classList.toggle('on', input.checked); }
}
const chosen = () => [...list.querySelectorAll('input:not(#xl-all):checked')].map(input => +input.value);
const settings = () => ({ size: radio('xl-size'), turn: radio('xl-turn'), paper: paper.value, margins: marginChoice(), titles: titles.value === 'rows' ? job.titles : titles.value, numbers: numberChoice(), fallbackPaper: lettersize ? 1 : 9 });
const numberChoice = () => numbers.value === 'off' ? null : { top: numbers.value[0] === 't', side: numbers.value[1], text: numberStyle.value };
/** The number Excel uses for this moment, for a date in the header or footer. */
const now = () => { const d = new Date(); return (Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()) - Date.UTC(1899, 11, 30)) / 864e5; };
const info = total => ({ total, now: now(), file: job.file.name, options: { date: shortDate }, grid: grid.checked, numbers: numberChoice() });

/* ---------- The preview: the page itself, made exactly as in the final PDF ---------- */
function refresh() {
  if (!job) return;
  sides.hidden = margins.value !== 'custom'; marginsWere = margins.value;
  const sheets = chosen(), made = job.made = job.kit.plan(job.ready, sheets, settings()), total = made.pages.length;
  job.page = Math.max(0, Math.min(total - 1, job.page));
  for (const row of list.querySelectorAll('.oc-row')) {
    const input = row.querySelector('input'); if (input.id === 'xl-all') continue;
    const part = made.parts.find(p => p.index === +input.value), sheet = job.book.sheets[input.value];
    row.classList.toggle('on', input.checked);
    row.querySelector('.oc-sub').textContent = part ? part.count ? plural(part.count, 'page') : 'empty' : sheet.state === 'visible' ? '' : 'hidden in Excel';
  }
  const all = $('xl-all'); if (all) { all.checked = job.book.sheets.every((sheet, i) => sheet.state !== 'visible' || sheets.includes(i)); all.indeterminate = sheets.length > 0 && !all.checked; }
  const used = made.parts.filter(p => p.count), sizes = new Set(used.map(p => job.kit.PAPER_NAMES[p.paper])), turns = new Set(used.map(p => p.landscape));
  run.disabled = !total;
  $('xl-summary').textContent = !sheets.length ? 'Choose at least one sheet' : !total ? 'Nothing to print on ' + (sheets.length === 1 ? 'this sheet' : 'these sheets')
    : [used.length > 1 && plural(used.length, 'sheet'), plural(total, 'page'), sizes.size === 1 ? [...sizes][0] : 'different paper sizes', turns.size === 1 ? used[0].landscape ? 'Landscape' : 'Portrait' : 'Portrait and Landscape'].filter(Boolean).join(' · ');
  listTabs();
  $('xl-style').hidden = numbers.value === 'off';
  const doubled = numbers.value !== 'off' && used.some(p => Object.values(job.book.sheets[p.index].hf || {}).some(t => typeof t === 'string' && /&P/.test(t)));
  $('xl-numbers-hint').hidden = !doubled; $('xl-numbers-hint').textContent = doubled ? 'This file also has its own page numbers. Choose the same place to replace them, or Off to keep only those.' : '';
  listPages();
  showPage();
}
/** Which rows are repeated on the sheet in the preview, in words and in the two boxes. */
function showTitles(part) {
  $('xl-rows').hidden = titles.value !== 'rows' || !part; const hint = $('xl-titles-hint'); hint.classList.toggle('xl-under', titles.value === 'rows'); if (!part || titles.value === 'off') { hint.textContent = ''; return; }
  const s = job.ready.sheets[part.index], found = job.kit.repeated(s, settings(), part.index), many = job.made.parts.filter(p => p.count).length > 1, rows = found && (found.r1 === found.r2 ? 'row ' + found.r1 : 'rows ' + found.r1 + ' to ' + found.r2);
  if (document.activeElement !== rowFrom) rowFrom.value = found?.r1 ?? ''; if (document.activeElement !== rowTo) rowTo.value = found?.r2 ?? '';
  const guess = !found && job.kit.repeated(s, { titles: 'auto', size: 'width' }, part.index);
  const words = []; if (found) for (let c = 1; c <= 60 && words.length < 4; c++) { const look = s.look(found.r2, c), text = s.show(found.r2, c, look)?.text?.trim(); if (text) words.push(text.replace(/\s+/g, ' ')); }
  const on = many ? 'On “' + part.name + '”: ' : '';
  hint.textContent = found ? on + rows + (words.length ? ' (' + words.slice(0, 3).join(', ').slice(0, 60) + (words.length > 3 ? '…' : '') + ')' : '') + (part.count < 2 ? '. This sheet has only one page.' : '')
    : titles.value === 'rows' ? on + 'type the rows to repeat, for example 1 to 1.' : on + (radio('xl-size') === 'excel' ? 'not set in your Excel file. “Choose rows” ' + (guess ? 'suggests ' + (guess.r1 === guess.r2 ? 'row ' + guess.r1 : 'rows ' + guess.r1 + ' to ' + guess.r2) + '.' : 'lets you add them.') : 'no header row was found. Use “Choose rows” to set it.');
  hint.textContent = hint.textContent.replace(/^./, c => c.toUpperCase());
}
function rowsChanged(target) {
  const part = job.made.parts.find(p => job.page >= p.from && job.page < p.from + p.count); if (!part) return;
  const last = job.ready.sheets[part.index].areas.at(-1)?.r2 || 1, clean = box => Math.max(1, Math.min(last, Math.round(Number(box.value)) || 0));
  if (!rowFrom.value.trim() && !rowTo.value.trim()) { delete job.titles[part.index]; return; }
  let from = clean(rowFrom.value.trim() ? rowFrom : rowTo), to = clean(rowTo.value.trim() ? rowTo : rowFrom);
  if (from > to) { if (target === rowFrom) to = from; else from = to; }
  if (to - from > 19) { if (target === rowFrom) to = from + 19; else from = to - 19; }
  rowFrom.value = from; rowTo.value = to; job.titles[part.index] = { r1: from, r2: to };
}
/** Sheet tabs as in Excel, under the page. A grey one has no page in the PDF: it is empty or not ticked. */
function listTabs() {
  const { sheets } = job.book, { parts } = job.made, ticked = chosen(), shown = sheets.map((sheet, i) => i).filter(i => sheets[i].state === 'visible' || ticked.includes(i));
  tabBar.hidden = shown.length < 2;
  tabs.replaceChildren(...shown.map(i => {
    const part = parts.find(p => p.index === i), tab = document.createElement('button'), why = part ? 'empty' : 'not in the PDF';
    tab.type = 'button'; tab.className = 'xl-tab'; tab.textContent = sheets[i].name; tab.title = sheets[i].name; tab.dataset.sheet = i;
    if (!part?.count) { tab.classList.add('off'); tab.title += ' (' + why + ')'; tab.setAttribute('aria-label', sheets[i].name + ', ' + why); }
    return tab;
  }));
  if (job.blank !== undefined && !shown.includes(job.blank)) job.blank = undefined;
  const part = parts.find(p => p.index === job.blank); if (part?.count) { job.page = part.from; job.blank = undefined; }
}
/** The sheet whose tab is open, and the arrows when the tabs need more room than there is. */
function markTab(index) {
  for (const tab of tabs.children) if (+tab.dataset.sheet === index) tab.setAttribute('aria-current', 'true'); else tab.removeAttribute('aria-current');
  fitTabs();
  const now = tabs.querySelector('[aria-current]'); if (!now || job.tab === index) return; job.tab = index;
  const left = now.offsetLeft - tabs.offsetLeft, right = left + now.offsetWidth; if (left < tabs.scrollLeft || right > tabs.scrollLeft + tabs.clientWidth) tabs.scrollLeft = left - 40;
}
function fitTabs() {
  const arrows = $('xl-tab-arrows'); if (tabBar.hidden) return;
  arrows.hidden = true; arrows.hidden = tabs.scrollWidth <= tabs.clientWidth + 1; tabEnds();
}
function tabEnds() { $('xl-tabs-left').disabled = tabs.scrollLeft < 2; $('xl-tabs-right').disabled = tabs.scrollLeft + tabs.clientWidth > tabs.scrollWidth - 2; }
function moveTabs(way) { tabs.scrollBy({ left: way * Math.max(120, tabs.clientWidth * .7), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }
$('xl-tabs-left').onclick = () => moveTabs(-1); $('xl-tabs-right').onclick = () => moveTabs(1);
tabs.addEventListener('scroll', tabEnds, { passive: true });
new ResizeObserver(() => { if (job?.made) fitTabs(); }).observe(tabBar);
tabs.addEventListener('click', event => {
  const index = +event.target.closest('.xl-tab')?.dataset.sheet; if (!job || !Number.isInteger(index)) return;
  const part = job.made.parts.find(p => p.index === index);
  if (part?.count) goTo(part.from); else { job.blank = index; showPage(); }
});
function goTo(page) { job.blank = undefined; job.page = page; showPage(); }
/** A grey tab is open: its name and why it has no page. The arrows go to the pages before and after it. */
function showBlank() {
  const { made, book, blank } = job, name = '“' + book.sheets[blank].name + '”', from = made.parts.filter(p => p.index < blank).reduce((n, p) => n + p.count, 0), empty = $('xl-empty');
  job.page = Math.min(from, Math.max(0, made.pages.length - 1)); job.before = from - 1; job.after = from;
  previous.disabled = from < 1; next.disabled = from >= made.pages.length; $('print-preview-number').textContent = made.parts.some(p => p.index === blank) ? 'Empty sheet' : 'Not in the PDF';
  empty.textContent = made.parts.some(p => p.index === blank) ? name + ' is empty, so it has no page in the PDF.' : name + ' is not in the PDF. Tick it in the list of sheets to add it.';
  empty.hidden = false; canvas.hidden = true; $('xl-scale').textContent = ''; showTitles(null); markPage(); markTab(blank); applyZoom(); stage.classList.remove('waiting'); void paintStrip();
}
function showPage() {
  const { made } = job, total = made.pages.length, version = ++turn;
  clearTimeout(wait);
  if (job.blank !== undefined) return showBlank();
  previous.disabled = job.page <= 0; next.disabled = job.page >= total - 1;
  $('print-preview-number').textContent = total ? 'Page ' + (job.page + 1) + ' of ' + total : '';
  const empty = $('xl-empty'); empty.hidden = !!total; canvas.hidden = !total;
  markPage();
  if (!total) { empty.textContent = chosen().length ? 'There is nothing on the chosen sheets.' : 'Choose a sheet to see its pages.'; $('xl-scale').textContent = ''; showTitles(null); markTab(-1); stage.classList.remove('waiting'); return; }
  const page = made.pages[job.page], part = made.parts.find(p => job.page >= p.from && job.page < p.from + p.count);
  markTab(part.index);
  $('xl-scale').textContent = advice(part, page); showTitles(part);
  stage.style.setProperty('--shape', page.paper.w / page.paper.h); applyZoom();
  stage.classList.add('waiting');
  wait = setTimeout(() => void draw(page, version), 40);
}
function advice(part, page) {
  const percent = Math.round(part.scale * 100), size = radio('xl-size'), text = percent === 100 ? job.book.csv ? '' : 'Shown at the same size as in Excel.' : job.book.csv ? 'The table is reduced to ' + percent + '% to fit.' : 'The sheet is ' + (percent < 100 ? 'reduced' : 'enlarged') + ' to ' + percent + '% of its size in Excel.';
  if (percent >= 55) return size === 'excel' && page.cols[0] > page.s.areas?.[0]?.c1 ? text + ' Some columns are on this extra page: choose “Fit to width” to keep them together.' : text;
  const tips = [];
  if (size === 'sheet') tips.push('“Fit to width”'); else if (!part.landscape) tips.push('Landscape');
  if (part.paper !== 8 && part.paper !== 3) tips.push('a larger paper such as A3');
  if (margins.value !== 'narrow' && margins.value !== 'custom') tips.push('narrow margins');
  return text + ' For larger text, try ' + tips.join(' or ') + '.';
}
/** Draws one page of the new PDF on `target`. False when it is no longer wanted. */
async function picture(page, scale, target, current) {
  const { kit, made } = job, book = await kit.Book.create();
  await kit.paintPage(book, page, info(made.pages.length));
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
function setZoom(value) { if (!job || value === zoom) return; zoom = value; applyZoom(); clearTimeout(wait); const version = ++turn, page = job.blank === undefined && job.made.pages[job.page]; if (page) wait = setTimeout(() => void draw(page, version), 120); }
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
  const { pages, parts } = job.made, from = strip.scrollLeft; ++stripTurn;
  watcher.disconnect(); inView.clear(); strip.hidden = pages.length < 2; stage.classList.toggle('above-strip', pages.length > 1);
  if (strip.hidden) { strip.replaceChildren(); return; }
  const names = parts.filter(p => p.count).length > 1, before = [...strip.children];
  strip.replaceChildren(...pages.map((page, i) => {
    const button = document.createElement('button'), small = document.createElement('canvas'), number = document.createElement('span');
    button.type = 'button'; button.className = 'xl-mini'; button.dataset.page = i; button.tabIndex = -1; button.style.setProperty('--shape', page.paper.w / page.paper.h);
    const name = names && parts.find(p => i >= p.from && i < p.from + p.count)?.name; button.setAttribute('aria-label', 'Page ' + (i + 1) + (name ? ', ' + name : '')); if (name) button.title = name;
    const old = before[i]?.querySelector('canvas'); small.width = small.height = 1; if (old?.width > 1) { small.width = old.width; small.height = old.height; small.getContext('2d').drawImage(old, 0, 0); } // the old picture stays until the new one is ready
    number.textContent = i + 1; button.append(small, number); return button;
  }));
  strip.scrollLeft = from; for (const button of strip.children) watcher.observe(button);
}
function markPage() {
  const old = strip.querySelector('[aria-current]'), now = job.blank === undefined ? strip.children[job.page] : undefined; if (old && old !== now) { old.removeAttribute('aria-current'); old.tabIndex = -1; }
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
strip.addEventListener('click', event => { const button = event.target.closest('.xl-mini'); if (button && job) goTo(+button.dataset.page); });
strip.addEventListener('keydown', event => {
  const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1, Home: -1e9, End: 1e9 }[event.key]; if (!step || !job) return;
  event.preventDefault(); goTo(Math.max(0, Math.min(job.made.pages.length - 1, job.page + step))); strip.children[job.page]?.focus({ preventScroll: true });
});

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
    input.onchange = event => { event.stopPropagation(); for (const box of list.querySelectorAll('input:not(#xl-all)')) box.checked = input.checked && job.book.sheets[box.value].state === 'visible'; job.page = 0; job.blank = undefined; refresh(); };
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
  job.ready = await job.kit.prepare(job.book, { date: shortDate }, { pause: stageYield, say });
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
    job = { file, stem, kit: tools, book, start: visible.length ? visible : [0], page: 0, titles: {} }; zoom = 1;
    await measure(say);
    clearResult(); closeJobResult(result);
    const hidden = book.sheets.filter(sheet => sheet.state !== 'visible').length;
    $('print-file-info').textContent = file.name + (book.csv ? '' : ' · ' + plural(book.sheets.length, 'sheet')) + ' · ' + sizeText(file.size);
    $('xl-hidden').hidden = !hidden || !visible.length; $('xl-hidden').textContent = hidden === 1 ? 'One hidden sheet is left out. Tick it to include it.' : 'Hidden sheets are left out. Tick them to include them.';
    if (!book.sheets.some(sheet => sheet.state === 'hidden')) $('xl-hidden').hidden = true;
    form.querySelector('[name=xl-size][value=excel]').closest('label').hidden = !!book.csv;
    grid.closest('label').hidden = !!book.csv;
    paper.options[0].textContent = book.csv ? 'Automatic (' + (lettersize ? 'US Letter' : 'A4') + ')' : 'As in the file'; margins.options[0].textContent = book.csv ? 'Automatic' : 'As in the file';
    listSheets(); defaults();
    document.body.classList.add('has-files'); $('finish').classList.add('has-job-file');
    drop.hidden = true; filebar.hidden = work.hidden = false;
    const tile = filebar.querySelector('.tb-tile img'); if (tile) tile.src = 'assets/brand/qdotpdf-file-' + (book.csv ? 'csv' : 'xlsx') + '.png';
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
  if (target === rowFrom || target === rowTo) rowsChanged(target);
  if (target.closest('#xl-sheets')) job.blank = undefined, job.page = job.made.parts.find(p => p.index === +target.value)?.from || 0;
  refresh();
});
// Enter in a margin box shows the new margin; it does not start the conversion.
for (const boxes of [sides, $('xl-rows')]) boxes.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); event.target.blur(); } });
function reset() {
  if (running || loading) return;
  for (const select of [paper, margins, titles, numbers, numberStyle]) select.value = [...select.options].find(o => o.defaultSelected)?.value || select.options[0].value;
  for (const side of SIDES) { sideBox(side).value = sideBox(side).defaultValue; delete sideBox(side).dataset.last; }
  if (job) { job.page = 0; job.blank = job.tab = undefined; job.titles = {}; zoom = 1; listSheets(); defaults(); refresh(); setStatus('Settings reset. Your file is still loaded.'); }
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
previous.onclick = () => goTo(job.blank === undefined ? job.page - 1 : job.before);
next.onclick = () => goTo(job.blank === undefined ? job.page + 1 : job.after);
let resized; addEventListener('resize', () => { clearTimeout(resized); resized = setTimeout(() => { if (job && !work.hidden && result.hidden && (zoom > 1 || canvas.width < stage.clientWidth * Math.min(devicePixelRatio || 1, 2) - 20)) showPage(); }, 200); });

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
