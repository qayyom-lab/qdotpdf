import { beginStageProgress, stageYield, checkStageCancel } from './stage-progress.js?v=141';
// Split PDF: click the scissors between pages (or pick a ready-made mode), review the sections, download the new PDFs.
import { resultThumbnailZoom } from './thumbnail-zoom.js';
import * as pdfjs from './vendor/pdf.min.mjs';

const vendor = new URL('./vendor/', import.meta.url);
pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdf.worker.min.mjs', vendor).href;
async function openForRender(bytes, job) {
  const loading = pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false, cMapUrl: new URL('cmaps/', vendor).href, cMapPacked: true,
    standardFontDataUrl: new URL('standard_fonts/', vendor).href });
  if (!job) return await loading.promise;
  const stop = () => { void loading.destroy().catch(() => {}); };
  job.signal.addEventListener('abort', stop, { once: true });
  try { return await loading.promise; }
  finally { job.signal.removeEventListener('abort', stop); }
}

// The small "Exit" icon comes from the shared icon set; the page still works if that file is missing.
import('./icons.js?v=stage-1-48').then(({ icon }) => { for (const node of document.querySelectorAll('[data-icon]')) node.innerHTML = icon(node.dataset.icon, Number(node.dataset.size) || 18); }).catch(() => {});
const SCISSORS = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4 8.1 15.9M14.5 14.5 20 20M8.1 8.1 12 12"/></svg>';
const PDF_ICON = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3.5h8l4 4v13H6z"/><path d="M14 3.5v4h4"/><path d="M8.5 15.5h7M8.5 12.5h4"/></svg>';
// Stage 1.51: picture cards. Teal and amber pages show which pages end up in the same file.
const sheet = (x, y, n, tone = 'a') => `<g class="sp-art-${tone}"><path d="M${x} ${y + 3}q0-3 3-3h12l7 7v18q0 3-3 3h-16q-3 0-3-3z"/><path d="M${x + 15} ${y}v7h7" fill="none"/></g>` + (n ? `<text x="${x + 11}" y="${y + 21}">${n}</text>` : '');
const art = (width, body) => `<svg viewBox="0 0 ${width} 54" aria-hidden="true" focusable="false">${body}</svg>`;
const artArrow = x => `<path class="sp-art-line" d="M${x} 27h18m-5-5 5 5-5 5"/>`;
const artDots = x => `<text class="sp-art-dots" x="${x}" y="32">…</text>`;
const artCut = x => `<path class="sp-art-cut" d="M${x} 4v46"/>`;
const PICTURES = {
  cuts: () => art(204, sheet(4, 13, 1) + sheet(30, 13, 2) + '<path class="sp-art-cut" d="M60 2v28"/><g class="sp-art-scissors" transform="translate(60 38)"><path d="M-5-12 4 3M5-12-4 3"/><circle cx="-5" cy="6" r="3"/><circle cx="5" cy="6" r="3"/></g>'
    + sheet(68, 13, 3, 'b') + artArrow(104) + sheet(134, 13) + sheet(140, 17, 2) + sheet(178, 13, 3, 'b')),
  single: () => art(190, sheet(0, 9) + sheet(4, 13) + sheet(8, 17) + artArrow(42) + sheet(74, 13, 1) + sheet(108, 13, 2, 'b') + sheet(142, 13, 3) + artDots(180)),
  // Drawn for the number that is set: 1 | 2 | 3, 1 2 | 3 4 | 5 6, 1 2 3 | 4 5 6, then 1 … N | N+1 … 2N.
  every: n => {
    let body = '', x = 0;
    const groups = n === 1 ? 4 : n === 2 ? 3 : 2;
    for (let group = 0; group < groups; group++) {
      const tone = group % 2 ? 'b' : 'a', first = group * n + 1;
      if (n < 4) for (let page = 0; page < n; page++, x += 25) body += sheet(x, 13, first + page, tone);
      else { body += sheet(x, 13, first, tone) + artDots(x + 34) + sheet(x + 46, 13, first + n - 1, tone); x += 71; }
      if (group < groups - 1) { body += artCut(x + 5); x += 13; }
    }
    return art(x, body);
  },
  oddeven: () => art(286, [1, 2, 3, 4, 5, 6].map((n, i) => sheet(i * 21, 13, n, i % 2 ? 'b' : 'a')).join('')
    + '<path class="sp-art-line" d="M134 27q8 0 8-7t8-7h4m-4-4 4 4-4 4M134 27q8 0 8 7t8 7h4m-4-4 4 4-4 4"/>'
    + [1, 3, 5].map((n, i) => sheet(164 + i * 25, -2, n)).join('') + [2, 4, 6].map((n, i) => sheet(164 + i * 25, 29, n, 'b')).join('')
    + '<text class="sp-art-label" x="244" y="16">Odd</text><text class="sp-art-label" x="244" y="47">Even</text>')
};
const MODES = ['cuts', 'single', 'every', 'oddeven'];
const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');
// The line under each card uses the opened PDF's own page count.
function modeHint(mode) {
  const n = state.count;
  if (mode === 'cuts') return 'Click the scissors to cut';
  if (mode === 'single') return plural(n, 'page') + ' → ' + plural(n, 'file') + '|, 1 page each';
  if (mode === 'oddeven') return Math.ceil(n / 2) + ' odd + ' + Math.floor(n / 2) + ' even → 2 files';
  if (state.every >= n) return 'Choose a number below ' + n;
  const last = n % state.every;
  return plural(n, 'page') + ' → ' + plural(Math.ceil(n / state.every), 'file') + (last ? ', last has ' + last : '');
}
const MODE_HELP = {
  cuts: 'Click the scissors at a page’s right edge to add or remove a cut. Click a page to name its output file.',
  every: 'The cut lines show where each new file starts. Click a scissors to adjust them yourself.',
  single: 'Cut lines are drawn after every page. Click a scissors to keep some pages together.',
  oddeven: 'Two files are made: pages 1, 3, 5… and pages 2, 4, 6…'
};

const h = (tag, attrs = {}, ...kids) => {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (key === 'class') node.className = value; else if (key === 'text') node.textContent = value; else if (key === 'html') node.innerHTML = value;
    else if (key.startsWith('on')) node[key] = value; else if (value !== false && value != null) node.setAttribute(key, value === true ? '' : value);
  }
  node.append(...kids.flat().filter(kid => kid != null));
  return node;
};
const sizeText = bytes => bytes < 1024 * 1024 ? Math.max(1, Math.round(bytes / 1024)) + ' KB' : (bytes / 1048576).toFixed(bytes < 10485760 ? 2 : 1) + ' MB';
const pagesLabel = section => (section.pages.length === 1 ? 'Page ' : 'Pages ') + section.label;
const range = (from, to) => (from === to ? String(from) : from + '–' + to);

const state = { file: null, bytes: null, count: 0, mode: 'cuts', every: 2, cuts: new Set(), names: new Map(), open: null, thumbs: [] };
let renderDoc, resultUrls = [], resultObserver, busy = false, downloaded = false;

// ---- sections ---------------------------------------------------------------------------------
function derivedCuts(mode) {
  const out = new Set();
  if (mode === 'every') for (let page = state.every; page < state.count; page += Math.max(1, state.every)) out.add(page);
  if (mode === 'single') for (let page = 1; page < state.count; page++) out.add(page);
  return out;
}
const activeCuts = () => (state.mode === 'cuts' ? state.cuts : derivedCuts(state.mode));
function sections() {
  const n = state.count;
  if (state.mode === 'oddeven') {
    const odd = [], even = [];
    for (let page = 1; page <= n; page++) (page % 2 ? odd : even).push(page);
    return [{ pages: odd, key: 'odd', label: 'Odd pages', file: 'odd' }, ...(even.length ? [{ pages: even, key: 'even', label: 'Even pages', file: 'even' }] : [])];
  }
  const cuts = [...activeCuts()].sort((a, b) => a - b);
  const result = [];
  let start = 1;
  for (const cut of [...cuts, n]) {
    if (cut < start) continue;
    const pages = []; for (let page = start; page <= cut; page++) pages.push(page);
    result.push({ pages, key: String(start), label: range(start, cut), file: range(start, cut).replace('–', '-') });
    start = cut + 1;
  }
  return result;
}
const sectionOf = page => sections().findIndex(section => section.pages.includes(page));
const cleanName = text => text.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').replace(/\.pdf$/i, '').trim().slice(0, 120);
const baseName = () => state.file.name.replace(/\.pdf$/i, '');
const defaultName = section => 'split_' + (cleanName(baseName()) || 'document') + '-' + section.file;
function fileNames(list) {
  const used = new Set();
  return list.map(section => {
    const stem = cleanName(state.names.get(section.key) || '') || defaultName(section);
    let name = stem, count = 2;
    while (used.has(name.toLowerCase())) name = stem + ' (' + count++ + ')';
    used.add(name.toLowerCase());
    return name + '.pdf';
  });
}

// ---- page ------------------------------------------------------------------------------------
const root = document.getElementById('sp-app');
const start = document.querySelector('.split-start');
const status = document.getElementById('sp-status');
const say = (text, level = '') => { status.textContent = text || ''; if (level) status.dataset.level = level; else delete status.dataset.level; };
let ui;

// A real button covers the whole card; the number box of "Split every N pages" sits above it.
function modeCard(mode) {
  const titles = { cuts: 'Manual cut points', single: 'Split every page', oddeven: 'Odd and even pages' };
  const title = h('span', { class: 'sp-mode-title', id: 'sp-title-' + mode });
  if (mode === 'every') {
    const step = (by, text, label) => h('button', { type: 'button', class: 'sp-step-button', 'aria-label': label, onclick: () => setEvery(state.every + by) }, text);
    title.append(h('span', { text: 'Split every' }), h('span', { class: 'sp-step-number', 'aria-hidden': 'true' }), h('span', { text: 'pages' }));
    title.append(h('span', { class: 'sp-step' }, step(-1, '−', 'Fewer pages per file'),
      h('input', { type: 'number', id: 'sp-n', min: 1, step: 1, value: 2, inputmode: 'numeric', 'aria-label': 'Pages per file',
        onclick: () => { if (state.mode !== 'every') setMode('every'); },
        oninput: event => { const n = parseInt(event.target.value, 10); if (n >= 1) setEvery(n, true); },
        onblur: event => { event.target.value = state.every; } }), step(1, '+', 'More pages per file')));
  } else title.append(titles[mode]);
  return h('div', { class: 'sp-mode', 'data-mode': mode },
    h('button', { type: 'button', class: 'sp-mode-pick', role: 'radio', 'aria-checked': 'false', 'aria-describedby': 'sp-hint-' + mode,
      ...(mode === 'every' ? { 'aria-label': 'Split every set number of pages' } : { 'aria-labelledby': 'sp-title-' + mode }), onclick: () => setMode(mode) }),
    h('span', { class: 'sp-mode-art' }), h('span', { class: 'sp-mode-text' }, title, h('small', { id: 'sp-hint-' + mode })));
}
function setEvery(n, typing = false) {
  state.every = Math.max(1, Math.min(n, typing ? 99999 : Math.max(1, state.count - 1)));
  if (!typing) document.getElementById('sp-n').value = state.every;
  setMode('every');
}
function modeKeys(event) {
  const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
  if (!step || !event.target.matches('.sp-mode-pick')) return;
  event.preventDefault();
  const next = MODES[(MODES.indexOf(state.mode) + step + MODES.length) % MODES.length];
  setMode(next);
  ui.modes.querySelector('[data-mode="' + next + '"] .sp-mode-pick').focus();
}

function build() {
  const pick = document.getElementById('pick');
  const changeInput = h('input', { type: 'file', accept: '.pdf,application/pdf', hidden: true, onchange: () => pickFile(changeInput) });
  ui = {
    file: h('div', { class: 'sp-fileline' }),
    controls: h('div', { class: 'sp-job-controls job-reset-group', 'aria-label': 'Current job' },
      h('button', { type: 'button', class: 'btn btn-secondary sp-reset', 'data-job-reset': '', onclick: resetSplit }, 'Reset'),
      h('button', { type: 'button', class: 'btn btn-secondary', 'data-job-start-over': '', onclick: startOverSplit }, 'Start Over')),
    modes: h('div', { class: 'sp-modes', role: 'radiogroup', 'aria-label': 'Split method', onkeydown: modeKeys }, MODES.map(modeCard)),
    help: h('p', { class: 'sp-help' }),
    zoom: h('label', { class: 'sp-zoom qdot-thumb-zoom' }, h('span', { text: 'Zoom' }), h('input', { type: 'range', min: 100, max: 300, value: matchMedia('(max-width: 560px)').matches ? 120 : 160, 'aria-label': 'Thumbnail zoom', 'aria-controls': 'sp-grid',
      oninput: event => root.style.setProperty('--sp-w', event.target.value + 'px') })),
    grid: h('div', { id: 'sp-grid', class: 'sp-grid' }),
    card: h('div', { id: 'sp-card', class: 'sp-card', role: 'dialog', 'aria-label': 'Section details', hidden: true }),
    list: h('div', { class: 'sp-list' }),
    run: h('button', { type: 'button', class: 'btn btn-primary sp-run', 'aria-describedby': 'sp-why', onclick: run }),
    why: h('p', { id: 'sp-why', class: 'sp-why', role: 'status' }),
    done: h('section', { id: 'sp-done', hidden: true })
  };
  ui.changeInput = changeInput;
  const work = h('div', { id: 'sp-work', hidden: true },
    h('div', { class: 'sp-job-top' }, ui.file, ui.controls),
    ui.modes, h('div', { class: 'sp-options' }, ui.help, ui.zoom, h('div', { class: 'sp-runbar' }, ui.why, ui.run)),
    h('div', { class: 'sp-wrap', id: 'sp-wrap' }, ui.grid, ui.card),
    h('section', { class: 'sp-summary', 'aria-label': 'Files that will be created' }, h('h2', { id: 'sp-count' }), ui.list));
  root.append(status, work, ui.done);
  ui.work = work;
  pick.disabled = false;
  pick.onchange = () => pickFile(pick);
  const drop = document.getElementById('drop');
  const dragLabel = (() => {
    const existing = drop.querySelector('.qdot-drop-title, p');
    return existing || drop.appendChild(h('p', { text: 'Drop a PDF here' }));
  })();
  const originalDropText = dragLabel.textContent;
  const highlight = on => {
    drop.classList.toggle('sp-drop-active', on);
    dragLabel.textContent = on ? 'Drop PDF here' : originalDropText;
  };
  drop.addEventListener('dragover', event => {
    if (event.dataTransfer?.types.includes('Files') && !busy) {
      event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; highlight(true);
    }
  });
  drop.addEventListener('dragleave', event => { if (!drop.contains(event.relatedTarget)) highlight(false); });
  drop.addEventListener('drop', () => highlight(false));
  for (const name of ['dragover', 'dragenter']) document.addEventListener(name, event => { if (event.dataTransfer?.types.includes('Files')) event.preventDefault(); });
  document.addEventListener('drop', event => { if (!event.dataTransfer?.files.length) return; event.preventDefault(); load(event.dataTransfer.files[0]); });
  document.addEventListener('keydown', event => { if (event.key === 'Escape' && state.open !== null) closeCard(); });
  document.addEventListener('click', event => { if (state.open !== null && !event.target.closest('#sp-card, .sp-page')) closeCard(); });
}

function pickFile(input) {
  const file = input.files[0];
  input.value = '';
  load(file);
}

function clearResult() {
  downloaded = false;
  document.body.classList.remove('qdot-job-complete');
  ui.done.hidden = true;
  resultObserver?.disconnect(); resultObserver = undefined;
  resultUrls.forEach(url => URL.revokeObjectURL(url)); resultUrls = [];
  ui.done.replaceChildren();
}
function backToSplitting() {
  clearResult();
  refresh();
  const selectedMethod = ui.modes.querySelector('[aria-checked="true"]');
  selectedMethod?.focus({ preventScroll: true });
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function editedSplit() {
  return state.mode !== 'cuts' || state.cuts.size > 0 || state.every !== 2
    || [...state.names.values()].some(name => name.trim());
}
// The Exit button (exit-button.js) asks before it leaves when there is work to lose.
addEventListener('qdot-exit', event => { if (state.file && (state.cuts.size || [...state.names.values()].some(name => name.trim()))) event.preventDefault(); });
function resetSplit() {
  if (busy || !state.file || !editedSplit()) return;
  if (!confirm('Reset the cuts, split method and output names? Your PDF will stay loaded.')) return;
  closeCard();
  Object.assign(state, { mode: 'cuts', every: 2, cuts: new Set(), names: new Map() });
  document.getElementById('sp-n').value = 2;
  setMode('cuts');
}
function startOverSplit() {
  if (busy || !state.file) return;
  if ((ui.done.hidden ? editedSplit() : !downloaded)
      && !confirm('Start over? This clears the current split job.')) return;
  clearResult();
  closeCard();
  observer?.disconnect();
  queue = [];
  const previous = renderDoc;
  renderDoc = undefined;
  previous?.destroy().catch(() => {});
  Object.assign(state, { file: null, bytes: null, count: 0, mode: 'cuts', every: 2,
    cuts: new Set(), names: new Map(), open: null, thumbs: [] });
  ui.grid.replaceChildren(); ui.list.replaceChildren(); ui.file.replaceChildren();
  document.getElementById('sp-n').value = 2;
  const zoom = ui.zoom.querySelector('input');
  zoom.value = zoom.defaultValue;
  root.style.removeProperty('--sp-w');
  ui.work.hidden = true; start.hidden = false;
  document.body.classList.remove('has-files');
  say('');
  window.scrollTo({ top: 0, behavior: 'instant' });
  document.getElementById('pick').focus({ preventScroll: true });
}
async function load(file) {
  if (!file || busy) return;
  if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') { say('Please choose a PDF file.', 'error'); return; }
  busy = true; ui.work.inert = true;
  say('Opening…');
  const job = beginStageProgress('Opening the PDF…', { cancelAction: () => {} });
  try {
    await stageYield();
    const bytes = new Uint8Array(await file.arrayBuffer());
    checkStageCancel(job);
    let doc;
    try { doc = await window.PDFLib.PDFDocument.load(bytes, { updateMetadata: false, parseSpeed: window.PDFLib.ParseSpeeds.Fast }); }
    catch (error) { throw Error(/encrypt/i.test(error.message) ? 'This PDF is password protected. Unlock it first with the Unlock PDF tool.' : 'This file could not be opened as a PDF.'); }
    checkStageCancel(job);
    if (doc.getPageCount() < 2) throw Error('This PDF has only one page, so there is nothing to split.');
    const nextRenderDoc = await openForRender(bytes, job).catch(() => null);
    if (job.signal.aborted) { void nextRenderDoc?.destroy().catch(() => {}); checkStageCancel(job); }
    job.cancelWith(null);
    const wasComplete = document.body.classList.contains('qdot-job-complete');
    clearResult();
    if (renderDoc) renderDoc.destroy().catch(() => {});
    Object.assign(state, { file, bytes, count: doc.getPageCount(), cuts: new Set(), names: new Map(), open: null, ...lastSplit() });
    if (state.every >= state.count) state.every = 1;
    document.getElementById('sp-n').value = state.every;
    renderDoc = nextRenderDoc;
    ui.file.replaceChildren(h('span', { text: 'Selected: ' }), h('strong', { text: file.name }), h('span', { class: 'sp-dim', text: ' · ' + state.count + ' pages · ' + sizeText(bytes.length) }),
      h('button', { type: 'button', class: 'btn btn-secondary sp-change-file', onclick: () => { if (!busy) window.qdotChangeFile(() => ui.changeInput.click()); } }, 'Change file'), ui.changeInput);
    start.hidden = true; ui.work.hidden = false;
    document.body.classList.add('has-files');
    say(''); buildGrid(); setMode(state.mode);
    if (wasComplete) window.scrollTo({ top: 0, behavior: 'instant' });
  } catch (error) { say(job.signal.aborted ? 'Open canceled. Your current PDF was not changed.' : error.message, job.signal.aborted ? undefined : 'error'); }
  finally { job.end(); busy = false; ui.work.inert = false; }
}

// ---- grid -----------------------------------------------------------------------------------
let observer, queue = [], rendering = false;
function buildGrid() {
  observer?.disconnect(); queue = [];
  ui.grid.replaceChildren();
  ui.grid.removeAttribute('tabindex');
  ui.grid.removeAttribute('role');
  ui.grid.removeAttribute('aria-label');
  state.thumbs = [];
  for (let page = 1; page <= state.count; page++) {
    const canvas = h('canvas', { class: 'sp-canvas', 'aria-hidden': 'true' });
    const thumb = h('div', { class: 'sp-thumb', ondblclick: event => {
      event.stopPropagation();
      previewSplitPage(page);
    } }, canvas);
    const pageBox = h('div', { class: 'sp-page', tabindex: 0, role: 'button', 'data-page': page, 'aria-label': 'Page ' + page + '. Click to name this section\'s file.',
      onclick: () => openCard(page), onkeydown: event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openCard(page); } },
      onmouseenter: () => hot(page, true), onmouseleave: () => hot(page, false), onfocus: () => hot(page, true), onblur: () => hot(page, false) },
      h('span', { class: 'sp-num', text: 'Page ' + page }), thumb, h('small', { class: 'sp-section-name' }));
    const cell = h('div', { class: 'sp-cell', 'data-page': page }, pageBox,
      h('button', { type: 'button', class: 'sp-preview-toggle', 'aria-label': 'Preview page ' + page,
        title: 'Full-page preview', onclick: () => previewSplitPage(page) }, '⌕'));
    if (page < state.count) cell.append(h('div', { class: 'sp-cut', 'data-after': page },
      h('button', { type: 'button', class: 'sp-scissors', 'aria-label': 'Cut after page ' + page, 'aria-pressed': 'false', onclick: event => { event.stopPropagation(); toggleCut(page); }, html: SCISSORS })));
    ui.grid.append(cell);
    state.thumbs.push({ page, canvas, thumb });
  }
  observer = new IntersectionObserver(entries => {
    for (const entry of entries) if (entry.isIntersecting) { observer.unobserve(entry.target); queue.push(Number(entry.target.dataset.page)); }
    pump();
  }, { rootMargin: '800px 0px' });
  ui.grid.querySelectorAll('.sp-page').forEach(node => observer.observe(node));
}
async function pump() {
  if (rendering) return;
  rendering = true;
  const stage = beginStageProgress('Rendering visible Split PDF thumbnails…', { background: true });
  let completed = 0;
  while (queue.length) {
    const page = queue.shift();
    const { canvas, thumb } = state.thumbs[page - 1] || {};
    if (!canvas || canvas.dataset.done) continue;
    try {
      stage?.set('Rendering visible Split PDF thumbnails…', completed, completed + queue.length + 1);
      await stageYield();
      const sheet = await renderDoc.getPage(page);
      const base = sheet.getViewport({ scale: 1 });
      const scale = Math.min(2.2, 460 / base.width);
      const port = sheet.getViewport({ scale });
      canvas.width = Math.ceil(port.width); canvas.height = Math.ceil(port.height);
      thumb.style.aspectRatio = base.width + ' / ' + base.height;
      await sheet.render({ canvasContext: canvas.getContext('2d'), viewport: port }).promise;
      canvas.dataset.done = '1';
    } catch { thumb.classList.add('sp-failed'); }
    finally { completed++; }
  }
  stage?.end();
  rendering = false;
}

// The split method used last time is ready for the next PDF (own cuts belong to one file only).
const LAST = 'qdotpdf-last-split';
function lastSplit() {
  try { const { mode, every } = JSON.parse(localStorage.getItem(LAST) || '{}'); return { mode: MODES.includes(mode) ? mode : 'cuts', every: Number.isInteger(every) && every > 0 ? every : 2 }; } catch { return { mode: 'cuts', every: 2 }; }
}
function setMode(mode) {
  if (mode === 'cuts' && state.mode !== 'cuts' && !state.cuts.size) state.cuts = new Set();
  state.mode = mode;
  try { localStorage.setItem(LAST, JSON.stringify({ mode, every: state.every })); } catch { /* storage blocked */ }
  closeCard();
  refresh();
}
function toggleCut(page) {
  if (state.mode !== 'cuts') { state.cuts = new Set(derivedCuts(state.mode)); state.mode = 'cuts'; }
  if (state.cuts.has(page)) state.cuts.delete(page); else state.cuts.add(page);
  refresh();
}
const hot = (page, on) => {
  const index = sectionOf(page);
  ui.grid.querySelectorAll('.sp-cell').forEach(node => node.classList.toggle('hot', on && sectionOf(Number(node.dataset.page)) === index));
};

function refresh() {
  const list = sections();
  const cuts = activeCuts();
  for (const card of ui.modes.children) {
    const mode = card.dataset.mode, on = mode === state.mode, pick = card.querySelector('.sp-mode-pick');
    card.classList.toggle('on', on);
    pick.setAttribute('aria-checked', String(on));
    pick.tabIndex = on ? 0 : -1;
    const drawing = mode === 'every' ? 'every-' + state.every : mode, box = card.querySelector('.sp-mode-art');
    if (box.dataset.drawing !== drawing) { box.innerHTML = PICTURES[mode](state.every); box.dataset.drawing = drawing; }
    const [hint, more] = modeHint(mode).split('|');
    card.querySelector('small').replaceChildren(hint, ...(more ? [h('span', { class: 'sp-hint-more', text: more })] : []));
  }
  ui.modes.querySelector('.sp-step-number').textContent = state.every;
  ui.help.textContent = MODE_HELP[state.mode];
  ui.grid.dataset.mode = state.mode;
  const tone = new Map();
  list.forEach((section, index) => section.pages.forEach(page => tone.set(page, index)));
  for (const cell of ui.grid.children) {
    const page = Number(cell.dataset.page);
    const index = tone.get(page);
    cell.className = 'sp-cell t' + (index % 3) + (cell.classList.contains('hot') ? ' hot' : '');
    cell.dataset.section = index;
    const sectionName = cell.querySelector('.sp-section-name');
    const sectionLabel = state.mode === 'oddeven' ? list[index].label : 'Output · ' + pagesLabel(list[index]);
    sectionName.textContent = sectionLabel;
    sectionName.title = sectionLabel;
    const cut = cell.querySelector('.sp-cut');
    if (cut) {
      const on = state.mode !== 'oddeven' && cuts.has(page);
      cut.classList.toggle('on', on);
      cut.firstChild.setAttribute('aria-pressed', String(on));
      cut.hidden = state.mode === 'oddeven';
    }
  }
  ui.grid.querySelectorAll('.sp-cell').forEach(node => node.classList.remove('sel'));
  document.getElementById('sp-count').textContent = 'Files (' + list.length + '):';
  ui.list.replaceChildren(...list.map((section, index) => {
    const input = h('input', { type: 'text', class: 'sp-name', 'aria-label': 'File name for pages ' + section.label, placeholder: defaultName(section), maxlength: 120, value: state.names.get(section.key) || '',
      oninput: event => { state.names.set(section.key, event.target.value); if (state.open === section.key) { const cardInput = ui.card.querySelector('input'); if (cardInput && cardInput !== event.target) cardInput.value = event.target.value; } } });
    return h('div', { class: 'sp-row t' + (index % 3) }, h('span', { class: 'sp-pdf', html: PDF_ICON }), input, h('span', { class: 'sp-pdf-ext', text: '.pdf' }),
      h('span', { class: 'sp-range', text: state.mode === 'oddeven' ? section.label : pagesLabel(section) }));
  }));
  const blocked = state.mode === 'cuts' && !state.cuts.size;
  ui.run.disabled = blocked || state.mode === 'every' && cuts.size === 0;
  ui.run.textContent = list.length > 1 ? 'Split into ' + list.length + ' PDFs' : 'Split PDF';
  // The reason sits right above the button it switches off.
  ui.why.textContent = blocked ? 'Add a cut first: click between two pages.' : ui.run.disabled ? 'Choose a number below ' + state.count + ' to split this PDF.' : '';
  say('');
}

async function previewSplitPage(number) {
  if (!renderDoc || busy) return;
  const source = renderDoc;
  closeCard();
  const canvas = h('canvas', { 'aria-label': 'Page ' + number });
  const dialog = h('dialog', { class: 'sp-full-preview', 'aria-label': 'Full-page preview' });
  const close = h('button', { type: 'button', class: 'btn btn-secondary', 'aria-label': 'Close preview', onclick: () => dialog.close() }, 'Close');
  dialog.append(h('div', { class: 'sp-full-preview-head' }, h('strong', { text: 'Page ' + number }), close), canvas);
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
  try {
    const sheet = await source.getPage(number);
    if (!dialog.open || source !== renderDoc) return;
    const base = sheet.getViewport({ scale: 1 });
    const viewport = sheet.getViewport({ scale: Math.min(1200 / base.width, 1500 / base.height) });
    canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
    await sheet.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
  } catch {
    if (dialog.open) dialog.append(h('p', { text: 'Page preview unavailable.' }));
  }
}

// ---- section card (name + page range) ---------------------------------------------------------
function openCard(page) {
  const list = sections();
  const section = list[sectionOf(page)];
  state.open = section.key;
  ui.grid.querySelectorAll('.sp-cell').forEach(node => node.classList.toggle('sel', section.pages.includes(Number(node.dataset.page))));
  const input = h('input', { type: 'text', maxlength: 120, placeholder: defaultName(section), value: state.names.get(section.key) || '', 'aria-label': 'File name (optional)',
    oninput: event => { state.names.set(section.key, event.target.value); const row = ui.list.children[list.indexOf(section)]?.querySelector('input'); if (row) row.value = event.target.value; },
    onkeydown: event => { if (event.key === 'Enter') closeCard(); } });
  ui.card.replaceChildren(h('div', { class: 'sp-card-head' }, h('strong', { text: state.mode === 'oddeven' ? section.label : 'Pages: ' + section.label }),
    h('button', { type: 'button', class: 'sp-card-x', 'aria-label': 'Close', onclick: closeCard, text: '×' })),
    h('label', {}, h('span', { text: 'Filename: (optional)' }), input));
  ui.card.hidden = false;
  const box = document.getElementById('sp-wrap').getBoundingClientRect();
  const target = ui.grid.querySelector('.sp-page[data-page="' + page + '"]').getBoundingClientRect();
  const width = Math.min(260, box.width - 16);
  ui.card.style.width = width + 'px';
  ui.card.style.left = Math.max(8, Math.min(box.width - width - 8, target.left - box.left + target.width / 2 - width / 2)) + 'px';
  ui.card.style.top = (target.bottom - box.top - 8) + 'px';
  input.focus();
}
function closeCard() { state.open = null; ui.card.hidden = true; ui.grid?.querySelectorAll('.sp-cell.sel').forEach(node => node.classList.remove('sel')); }

// ---- splitting and zip -------------------------------------------------------------------------
async function run() {
  if (busy || ui.run.disabled) return;
  busy = true; ui.work.inert = true;
  ui.run.disabled = true; clearResult(); closeCard();
  const job = beginStageProgress('Preparing split PDFs…', { cancelAction: () => {} });
  try {
    say('Splitting…');
    await stageYield();
    const list = sections(), names = fileNames(list);
    const source = await window.PDFLib.PDFDocument.load(state.bytes, { updateMetadata: false, parseSpeed: window.PDFLib.ParseSpeeds.Fast });
    const outputs = [];
    for (let index = 0; index < list.length; index++) {
      const label = 'Creating file ' + (index + 1) + ' of ' + list.length + '…';
      say(label);
      job.set(label, index, list.length);
      await stageYield();
      checkStageCancel(job);
      const doc = await window.PDFLib.PDFDocument.create();
      const pages = await doc.copyPages(source, list[index].pages.map(page => page - 1));
      pages.forEach(page => doc.addPage(page));
      const bytes = await doc.save();
      checkStageCancel(job);
      outputs.push({ name: names[index], bytes, section: list[index] });
    }
    job.cancelWith(null);
    job.set('Preparing downloads…');
    await stageYield();
    showResult(outputs); say('');
  } catch (error) {
    refresh();
    say(job.signal.aborted ? 'Split canceled. Your cut points were kept.' : error.message || 'Something went wrong while splitting.', job.signal.aborted ? undefined : 'error');
  } finally { job.end(); busy = false; ui.work.inert = false; }
}
const CRC = (() => { const table = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; table[n] = c >>> 0; } return table; })();
const crc32 = bytes => { let c = 0xffffffff; for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function makeZip(files) {
  const enc = new TextEncoder(), parts = [], central = [];
  const now = new Date();
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  let offset = 0;
  for (const file of files) {
    const name = enc.encode(file.name), crc = crc32(file.bytes);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(6, 0x0800, true); local.setUint16(8, 0, true);
    local.setUint16(10, time, true); local.setUint16(12, date, true); local.setUint32(14, crc, true); local.setUint32(18, file.bytes.length, true); local.setUint32(22, file.bytes.length, true); local.setUint16(26, name.length, true);
    parts.push(new Uint8Array(local.buffer), name, file.bytes);
    const entry = new DataView(new ArrayBuffer(46));
    entry.setUint32(0, 0x02014b50, true); entry.setUint16(4, 20, true); entry.setUint16(6, 20, true); entry.setUint16(8, 0x0800, true); entry.setUint16(10, 0, true);
    entry.setUint16(12, time, true); entry.setUint16(14, date, true); entry.setUint32(16, crc, true); entry.setUint32(20, file.bytes.length, true); entry.setUint32(24, file.bytes.length, true);
    entry.setUint16(28, name.length, true); entry.setUint32(42, offset, true);
    central.push(new Uint8Array(entry.buffer), name);
    offset += 30 + name.length + file.bytes.length;
  }
  const size = central.reduce((total, part) => total + part.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, size, true); end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, new Uint8Array(end.buffer)], { type: 'application/zip' });
}
function showResult(outputs) {
  resultObserver?.disconnect(); resultObserver = undefined;
  resultUrls.forEach(url => URL.revokeObjectURL(url)); resultUrls = [];
  const link = (href, name, text, primary) => h('a', {
    class: primary ? 'download' : 'sp-link', href, download: name, text, onclick: () => { downloaded = true; }
  });
  const rows = outputs.map(output => {
    const url = URL.createObjectURL(new Blob([output.bytes], { type: 'application/pdf' })); resultUrls.push(url);
    const strip = h('div', { class: 'sp-result-pages', tabindex: 0, role: 'region', 'aria-label': 'Pages in ' + output.name + '. Scroll horizontally to view every page.' });
    output.section.pages.forEach((sourcePage, index) => strip.append(h('figure', { class: 'sp-result-page', 'data-source-page': sourcePage },
      h('canvas', { 'aria-label': 'Output page ' + (index + 1) + ', source page ' + sourcePage }),
      h('figcaption', { text: 'Page ' + (index + 1) }))));
    const header = h('div', { class: 'sp-result-head' }, h('div', { class: 'sp-result-text' }, h('strong', { text: output.name }),
      h('small', { text: (state.mode === 'oddeven' ? output.section.label : pagesLabel(output.section)) + ' · ' + sizeText(output.bytes.length) })), link(url, output.name, 'Download'));
    return h('div', { class: 'sp-result' }, header, strip);
  });
  const heading = h('h2', { tabindex: -1, text: outputs.length > 1 ? outputs.length + ' PDFs are ready!' : 'PDF ready!' });
  const head = [h('div', { class: 'tick', 'aria-hidden': 'true', text: '✓' }), heading];
  const zipUrl = outputs.length > 1 ? URL.createObjectURL(makeZip(outputs)) : null; if (zipUrl) resultUrls.push(zipUrl);
  const resultPages = h('div', { class: 'sp-results' }, rows);
  ui.done.replaceChildren(...head,
    zipUrl ? h('div', { class: 'finish-downloads' }, link(zipUrl, 'split_' + (cleanName(baseName()) || 'document') + '.zip', 'Download all as ZIP', true)) : null,
    resultThumbnailZoom(resultPages, { initial: 112 }), resultPages,
    h('p', { class: 'done-note', text: 'Your original file was not changed. Nothing was uploaded; the PDFs were made on this device.' }),
    h('button', { type: 'button', class: 'btn btn-secondary', onclick: backToSplitting }, 'Back to splitting'),
    h('button', { type: 'button', class: 'btn btn-secondary', 'data-job-start-over': '', onclick: startOverSplit }, 'Start Over'),
    h('a', { class: 'btn btn-primary', href: '/', text: 'Back to all tools' }));
  ui.done.hidden = false;
  document.body.classList.add('qdot-job-complete');
  heading.focus({ preventScroll: true });
  window.scrollTo({ top: 0, behavior: 'instant' });
  if ('IntersectionObserver' in window && renderDoc) {
    const sourceDoc = renderDoc;
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) if (entry.isIntersecting) {
        observer.unobserve(entry.target);
        renderResultPage(entry.target, sourceDoc);
      }
    }, { rootMargin: '300px' });
    resultObserver = observer;
    ui.done.querySelectorAll('.sp-result-page').forEach(figure => observer.observe(figure));
  } else if (renderDoc) {
    ui.done.querySelectorAll('.sp-result-page').forEach(figure => renderResultPage(figure, renderDoc));
  }
}
async function renderResultPage(figure, sourceDoc) {
  const canvas = figure.querySelector('canvas');
  if (!canvas || canvas.dataset.state) return;
  canvas.dataset.state = 'loading';
  try {
    const page = await sourceDoc.getPage(Number(figure.dataset.sourcePage));
    if (sourceDoc !== renderDoc) return;
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: 112 * 2 / base.width });
    canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
    await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
    if (sourceDoc === renderDoc) canvas.dataset.state = 'rendered';
  } catch {
    if (sourceDoc !== renderDoc) return;
    canvas.dataset.state = 'error';
    canvas.setAttribute('aria-label', 'This page preview is unavailable.');
    figure.classList.add('preview-error');
  }
}
build();

if (new URLSearchParams(location.search).has('transfer')) {
  (async () => {
    try {
      const { takeSplitHandoff } = await import('./split-handoff.js?v=stage-1-52');
      const file = await takeSplitHandoff();
      if (file && !state.file && !busy) await load(file);
    } catch {
      if (!state.file && !busy) say('The PDF could not be passed to this tool. Choose your PDF to continue.', 'warn');
    }
  })();
}
