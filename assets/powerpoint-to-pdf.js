/* Stage 1.63: PowerPoint to PDF. Everything heavy (reader, fonts, PDF writer) is loaded only after a file is chosen. */
import { openJobResult, closeJobResult } from './job-result.js';
import { beginStageProgress, checkStageCancel, stageYield } from './stage-progress.js?v=141';
import { isFileDrag } from './conversion-refinements.js?v=stage-1-48';

const $ = id => document.getElementById(id);
const pick = $('pick'), drop = $('drop'), dropTitle = drop.querySelector('.qdot-drop-title'), status = $('finish-status'), filebar = $('print-filebar');
const work = $('print-workspace'), form = $('print-form'), result = $('finish-done'), run = $('print-run'), download = $('print-download'), output = $('print-output');
const canvas = $('print-preview'), stage = $('xl-stage'), strip = $('xl-strip'), previous = $('print-prev'), next = $('print-next');
const paper = $('pp-paper'), many = $('pp-many'), frame = $('pp-frame'), range = $('pp-range-text'), hiddenToo = $('pp-hidden'), outline = $('f-bookmarks');
const numbers = $('pp-numbers'), numberStyle = $('pp-number-style'), skip = $('pp-skip');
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
  const [office, open, pages, pen, pdfjs] = await Promise.all([import('./xlsx-open.js?v=stage-1-62b'), import('./pptx-open.js?v=stage-1-62b'), import('./pptx-pages.js?v=stage-1-62b'), import('./xlsx-pen.js?v=stage-1-62b'), import('./vendor/pdf.min.mjs')]);
  const vendor = new URL('./vendor/', import.meta.url);
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdf.worker.min.mjs', vendor).href;
  const view = bytes => pdfjs.getDocument({ data: bytes, isEvalSupported: false, cMapPacked: true, cMapUrl: new URL('cmaps/', vendor).href, standardFontDataUrl: new URL('standard_fonts/', vendor).href }).promise;
  return { ...open, ...pages, fileKind: office.fileKind, missing: pen.missing, Book: pen.Book, measure: pen.measure, loadFonts: pen.loadFonts, view };
})().catch(error => { kit = undefined; throw error; });

/* ---------- What the person has chosen ---------- */
// Points, width by height.
const PAPERS = { a4: [595.3, 841.9], a3: [841.9, 1190.6], a5: [419.55, 595.3], letter: [612, 792], legal: [612, 1008], tabloid: [792, 1224] }, NAMES = { a4: 'A4', a3: 'A3', a5: 'A5', letter: 'US Letter', legal: 'US Legal', tabloid: 'Tabloid' };
const zone = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { return ''; } })();
const lettersize = /-US$/i.test(navigator.language || '') && /^(America\/|Pacific\/Honolulu|US\/)/.test(zone) || /-CA$/i.test(navigator.language || '') && /^America\//.test(zone);

if (lettersize) paper.value = 'letter';

let job = null, loading = false, running = false, turn = 0, wait, url, shown, stopThumbs;
const radio = name => form.querySelector('[name=' + name + ']:checked').value;
function setRadio(name, value) {
  for (const input of form.querySelectorAll('[name=' + name + ']')) { input.checked = input.value === value; input.closest('label').classList.toggle('on', input.checked); }
}
/** The slides that go into the PDF. */
const wanted = () => { const { slides } = job.deck, total = slides.length, list = radio('pp-slides') === 'some' ? readRange(range.value, total) || [] : slides.map((_, i) => i); return hiddenToo.checked || radio('pp-slides') === 'some' ? list : list.filter(i => !slides[i].hidden); };
/** The pages of the PDF: { paper, slots: [{ slide, x, y, scale }] }. */
function plan() {
  const { deck } = job, { w, h } = deck.size, use = wanted(), layout = radio('pp-layout'), turn = radio('pp-turn');
  if (layout === 'slide') return use.map(slide => ({ paper: { w, h }, slots: [{ slide, x: 0, y: 0, scale: 1 }] }));
  const [a, b] = PAPERS[paper.value], count = layout === 'many' ? +many.value : 1, edge = count > 1 ? 34 : 20, foot = numbers.value === 'off' ? 0 : 14, gap = 16;
  // The direction and the rows that make the slides largest.
  let best = null;
  for (const [W, H] of turn === 'portrait' ? [[a, b]] : turn === 'landscape' ? [[b, a]] : [[a, b], [b, a]]) for (let cols = 1; cols <= count; cols++) {
    const rows = Math.ceil(count / cols); if (cols * rows - count >= cols) continue; const scale = Math.min((W - 2 * edge - gap * (cols - 1)) / cols / w, (H - 2 * edge - foot - gap * (rows - 1)) / rows / h), empty = cols * rows - count;
    if (!best || scale > best.scale * 1.02 || Math.abs(scale / best.scale - 1) <= .02 && empty < best.empty) best = { W, H, cols, rows, scale, empty };
  }
  const { W, H, cols, rows, scale } = best, sw = w * scale, sh = h * scale, top = numbers.value[0] === 't' ? foot : 0, gx = cols > 1 ? Math.min(40, (W - 2 * edge - cols * sw) / (cols - 1)) : 0, gy = rows > 1 ? Math.min(40, (H - 2 * edge - foot - rows * sh) / (rows - 1)) : 0, x0 = (W - cols * sw - (cols - 1) * gx) / 2, y0 = top + (H - foot - rows * sh - (rows - 1) * gy) / 2, pages = [];
  for (let i = 0; i < use.length; i += count) pages.push({ paper: { w: W, h: H }, framed: count > 1 && frame.checked, slots: use.slice(i, i + count).map((slide, n) => ({ slide, x: x0 + (n % cols) * (sw + gx), y: y0 + Math.floor(n / cols) * (sh + gy), scale })) });
  return pages;
}
/** With one slide per page the numbers are the slide's own, as in PowerPoint. A handout has page numbers. */
const bySlide = () => radio('pp-layout') !== 'many', label = (page, index, total) => bySlide() ? { word: 'Slide', number: job.deck.slides[page.slots[0].slide].number, total: job.deck.slides.at(-1).number } : { word: 'Page', number: index + 1, total };
/** Draws one page: its slides, their frames and the page number. Returns { node, jumps }. */
async function paintPage(book, page, index, total) {
  const { kit, deck } = job, pen = new kit.SlidePen(book, page.paper.w, page.paper.h), { w, h } = deck.size;
  for (const s of page.slots) { pen.push(s.scale, s.x, s.y); await kit.paintSlide(pen, deck.slides[s.slide], deck); if (page.framed) pen.stroke([['M', 0, 0], ['L', w, 0], ['L', w, h], ['L', 0, h], ['Z']], { hex: '8C969B', width: .6 / s.scale, join: 0 }); pen.pop(); }
  if (numbers.value !== 'off' && !(skip.checked && !index)) {
    const at = label(page, index, total), text = numberStyle.value.replace('Page', at.word).replace('&P', at.number).replace('&N', at.total), k = Math.max(1, Math.min(page.paper.w, page.paper.h) / 595), size = 10 * k, tw = kit.measure(text, NUMBER, size), side = 24 * k, x = { L: side, C: (page.paper.w - tw) / 2, R: page.paper.w - side - tw }[numbers.value[1]], y = numbers.value[0] === 't' ? side * .9 : page.paper.h - side * .55;
    if (radio('pp-layout') === 'slide') { pen.push(); pen.fade(.8); pen.rect(x - 4 * k, y - size * .95, tw + 8 * k, size * 1.3, 'FFFFFF'); pen.pop(); } // readable on a dark slide too
    await pen.text(text, NUMBER, x, y, { size, color: '333333' });
  }
  return { node: pen.finish(), jumps: pen.jumps };
}
const NUMBER = { name: 'Calibri', size: 10 };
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

/* ---------- The preview: the page itself, made exactly as in the final PDF ---------- */
function refresh(again = true) {
  if (!job) return;
  const layout = radio('pp-layout'), { slides } = job.deck, total = slides.length, hidden = slides.filter(s => s.hidden).length, some = radio('pp-slides') === 'some';
  $('pp-range').hidden = !some; $('pp-paper-group').hidden = $('pp-turn-group').hidden = layout === 'slide'; $('pp-many-line').hidden = $('pp-frame-line').hidden = layout !== 'many';
  $('pp-hidden-line').hidden = !hidden || some; $('pp-hidden-text').textContent = hidden === 1 ? 'Add the hidden slide' : 'Add the ' + hidden + ' hidden slides';
  const at = job.pages[job.page]?.slots[0]?.slide ?? 0; if (again) { job.pages = plan(); job.page = Math.max(0, job.pages.findIndex(p => p.slots.some(s => s.slide >= at))); listPages(); }
  const use = wanted(), { pages } = job; job.page = Math.max(0, Math.min(pages.length - 1, job.page)); range.placeholder = total > 1 ? 'for example 1-' + Math.min(3, total) : '1';
  $('pp-range-hint').textContent = !range.value.trim() ? 'This presentation has ' + plural(total, 'slide') + '.' : use.length ? plural(use.length, 'slide') + ' of ' + total + ' chosen.' : 'Type slide numbers from 1 to ' + total + ', such as 1-3, 5.';
  $('pp-bookmarks').hidden = !slides.some(s => s.title); $('pp-slides-group').hidden = total < 2; run.disabled = !use.length;
  [...form.querySelectorAll('.oc-group')].filter(g => !g.hidden).forEach((g, i) => { g.querySelector('.oc-step').textContent = i + 1; });
  const word = bySlide() ? 'Slide' : 'Page'; $('pp-numbers-title').textContent = word + ' numbers'; $('pp-numbers-group').setAttribute('aria-label', word + ' numbers'); $('pp-skip-text').textContent = 'No number on the first ' + word.toLowerCase();
  for (const option of numberStyle.options) option.textContent = option.value.replace('Page', word).replace('&P', 1).replace('&N', 9);
  const on = numbers.value !== 'off', doubled = on && layout !== 'many' && job.ownNumbers; $('xl-style').hidden = !on; $('pp-skip-line').hidden = !on || pages.length < 2;
  $('pp-numbers-hint').hidden = !doubled; $('pp-numbers-hint').textContent = doubled ? 'This file already has its own slide numbers. Choose Off to keep only those.' : '';
  $('xl-summary').textContent = !use.length ? 'Choose at least one slide' : [plural(pages.length, 'page'), sizeName(pages[0].paper), layout === 'many' ? plural(use.length, 'slide') : pages[0].paper.w > pages[0].paper.h ? 'Landscape' : 'Portrait'].join(' · ');
  showPage();
}
/** “A4”, or the measured size when the paper has no name. */
function sizeName({ w, h }) {
  const [a, b] = [Math.min(w, h), Math.max(w, h)], known = Object.keys(PAPERS).find(k => Math.abs(PAPERS[k][0] - a) < 3 && Math.abs(PAPERS[k][1] - b) < 3), show = n => lettersize ? +(n / 72).toFixed(2) : Math.round(n / 72 * 25.4);
  return radio('pp-layout') === 'slide' ? 'size of the slides' : known ? NAMES[known] : show(w) + ' × ' + show(h) + (lettersize ? ' in' : ' mm');
}
function showPage() {
  const { pages } = job, total = pages.length, version = ++turn, page = pages[job.page];
  clearTimeout(wait);
  previous.disabled = job.page <= 0; next.disabled = job.page >= total - 1;
  $('print-preview-number').textContent = total ? (at => at.word + ' ' + at.number + ' of ' + at.total)(label(page, job.page, total)) : ''; markPage();
  $('xl-scale').textContent = !total ? 'Type the slides you want.' : radio('pp-layout') === 'slide' ? 'Each page has the size of the slide, as in PowerPoint.' : 'Slides are shown at ' + Math.round(page.slots[0].scale * 100) + '% of their size.';
  stage.style.visibility = total ? '' : 'hidden'; if (!total) return;
  stage.style.setProperty('--shape', page.paper.w / page.paper.h); applyZoom();
  stage.classList.add('waiting');
  wait = setTimeout(() => void draw(page, version), 40);
}
/** Draws one page of the new PDF on `target`. False when it is no longer wanted. */
async function picture(page, scale, target, current) {
  const { kit, pages } = job, book = await kit.Book.create(); await paintPage(book, page, pages.indexOf(page), pages.length);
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
function setZoom(value) { if (!job || value === zoom) return; zoom = value; applyZoom(); clearTimeout(wait); const version = ++turn, page = job.pages[job.page]; if (page) wait = setTimeout(() => void draw(page, version), 120); }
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
  const { pages } = job, from = strip.scrollLeft; ++stripTurn;
  watcher.disconnect(); inView.clear(); strip.hidden = pages.length < 2; stage.classList.toggle('above-strip', pages.length > 1);
  if (strip.hidden) { strip.replaceChildren(); return; }
  const before = [...strip.children];
  strip.replaceChildren(...pages.map((page, i) => {
    const button = document.createElement('button'), small = document.createElement('canvas'), number = document.createElement('span');
    button.type = 'button'; button.className = 'xl-mini'; button.dataset.page = i; button.tabIndex = -1; button.style.setProperty('--shape', page.paper.w / page.paper.h);
    const at = label(page, i, pages.length); button.setAttribute('aria-label', at.word + ' ' + at.number);
    const old = before[i]?.querySelector('canvas'); small.width = small.height = 1; if (old?.width > 1) { small.width = old.width; small.height = old.height; small.getContext('2d').drawImage(old, 0, 0); } // the old picture stays until the new one is ready
    number.textContent = at.number; button.append(small, number); return button;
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
      try { if (!await picture(job.pages[button.dataset.page], w => 150 / w, button.querySelector('canvas'), () => version === stripTurn && job && !running)) delete button.dataset.done; }
      catch (error) { console.info(error); }
      await new Promise(done => setTimeout(done, 0));
    }
  } finally { painting = false; }
}
strip.addEventListener('click', event => { const button = event.target.closest('.xl-mini'); if (button && job) { job.page = +button.dataset.page; showPage(); } });
strip.addEventListener('keydown', event => {
  const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1, Home: -1e9, End: 1e9 }[event.key]; if (!step || !job) return;
  event.preventDefault(); job.page = Math.max(0, Math.min(job.pages.length - 1, job.page + step)); showPage(); strip.children[job.page]?.focus({ preventScroll: true });
});

/* ---------- Opening a file ---------- */
const HELP = {
  old: 'This is an older PowerPoint file (.ppt). Open it in PowerPoint, choose Save As, pick “PowerPoint Presentation (.pptx)” and choose the new file here.',
  locked: 'This presentation has a password. Open it in PowerPoint, go to File, Info, Protect Presentation, Encrypt with Password, empty the box, save, and choose it again.',
  pdf: 'This is a PDF already. To turn it into slides, use PDF to PowerPoint.',
  text: 'Choose a PowerPoint file (.pptx).'
};
const hasNumber = list => list.some(s => s.list ? hasNumber(s.list) : s.text?.paras.some(p => p.runs.some(r => r.field === 'number')));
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
    const deck = await tools.openPresentation(bytes, { pause: stageYield, say }); say('Loading the fonts…'); await stageYield(); const fonts = await tools.getFonts(deck); await tools.loadFonts([NUMBER]);
    const stem = file.name.replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-').trim() || 'Presentation';
    job = { file, stem, kit: tools, deck, fonts, pages: [], page: 0, ownNumbers: deck.slides.some(s => hasNumber([...s.under, ...s.list])) }; zoom = 1; range.value = ''; hiddenToo.checked = false; setRadio('pp-slides', 'all');
    clearResult(); closeJobResult(result);
    $('print-file-info').textContent = file.name + ' · ' + sizeText(file.size);
    document.body.classList.add('has-files'); $('finish').classList.add('has-job-file');
    drop.hidden = true; filebar.hidden = work.hidden = false;
    if (deck.slides.every(s => s.hidden)) hiddenToo.checked = true; refresh();
  } catch (error) { job = before; console.info(error); setStatus('Could not open “' + file.name + '”. ' + error.message, true); }
  finally { progress.end(); loading = false; work.inert = filebar.inert = false; void paintStrip(); }
}

/* ---------- Making the PDF ---------- */
const LEFT = {
  drawing: 'a drawing', smartart: 'a SmartArt drawing that the file holds only as data', object: 'an embedded object', picture: 'a picture in an old Windows format (EMF, WMF) that browsers can’t read', chart: 'a chart of a type that is not supported yet', slide: 'the content of a slide that could not be read'
};
const ENGLISH = { '微软雅黑': 'Microsoft YaHei', '宋体': 'SimSun', '黑体': 'SimHei', '等线': 'DengXian', '楷体': 'KaiTi', '仿宋': 'FangSong', '微軟正黑體': 'Microsoft JhengHei', '新細明體': 'PMingLiU', 'ＭＳ Ｐゴシック': 'MS PGothic', 'メイリオ': 'Meiryo', '游ゴシック': 'Yu Gothic', '맑은 고딕': 'Malgun Gothic', '굴림': 'Gulim' }, english = name => ENGLISH[name] || name;
/** Fonts that stand in for others, by name. */
const stood = () => job.fonts.other.filter(n => !/^(wingdings|webdings|symbol)/i.test(n));
function notes() {
  const { notes: found } = job.deck, out = [], left = Object.keys(LEFT).filter(key => found.has(key)).map(key => LEFT[key]), fonts = stood();
  if (left.length) out.push('Left out: ' + left.join('; ') + '.');
  if (fonts.length) out.push('Similar free fonts stand in for ' + fonts.slice(0, 5).map(english).join(', ') + (fonts.length > 5 ? ' and others' : '') + ', so some lines can break differently.');
  if (found.has('equation')) out.push('Equations are written on one line; check them.');
  if (found.has('warp')) out.push('Bent WordArt is written straight.');
  if (found.has('reflection')) out.push('Mirror effects under shapes are left out.');
  if (found.has('chart3d')) out.push('3D charts are drawn flat.');
  if (found.has('chartDetail')) out.push('Trend lines in charts are left out.');
  const lost = [...job.kit.missing]; if (lost.length) out.push('No font here has ' + (lost.length === 1 ? 'this character' : 'these characters') + ', shown as “?”: ' + lost.slice(0, 12).join(' ') + (lost.length > 12 ? ' …' : ''));
  return out.join(' ');
}
/** Where each slide stands: its page and the box on it. */
const places = () => new Map(job.pages.flatMap((p, page) => p.slots.map(s => [s.slide, { page, top: p.paper.h - s.y }])));
/** Links from slide to slide. */
function innerLinks(doc, made) {
  const { context } = doc, { PDFName, PDFArray } = PDFLib, at = places(), { slides } = job.deck, sheets = doc.getPages(), order = [...at.keys()];
  made.forEach(({ node, jumps }, n) => {
    for (const { to, box } of jumps) {
      const here = job.pages[n].slots[0].slide, k = order.indexOf(here), slide = to.slide ? slides.findIndex(s => s.part === to.slide) : { nextslide: order[k + 1], previousslide: order[k - 1], firstslide: order[0], lastslide: order.at(-1) }[to.jump], goal = at.get(slide); if (!goal) continue;
      let list = node.node.Annots(); if (!list) { list = PDFArray.withContext(context); node.node.set(PDFName.of('Annots'), list); }
      list.push(context.register(context.obj({ Type: 'Annot', Subtype: 'Link', Rect: box, Border: [0, 0, 0], F: 4, Dest: [sheets[goal.page].ref, 'XYZ', null, goal.top, null] })));
    }
  });
}
/** A bookmark for each slide. */
function bookmarks(doc) {
  const { context, catalog } = doc, { PDFName, PDFHexString } = PDFLib, sheets = doc.getPages(), list = [...places()].map(([slide, place]) => ({ ...place, title: (slide + 1) + '. ' + (job.deck.slides[slide].title || 'Slide ' + (slide + 1)), ref: context.nextRef() })), top = context.nextRef(); if (list.length < 2) return;
  list.forEach((b, i) => context.assign(b.ref, context.obj({ Title: PDFHexString.fromText(b.title), Parent: top, Dest: [sheets[b.page].ref, 'XYZ', null, b.top, null], ...(i ? { Prev: list[i - 1].ref } : {}), ...(list[i + 1] ? { Next: list[i + 1].ref } : {}) })));
  context.assign(top, context.obj({ Type: 'Outlines', First: list[0].ref, Last: list.at(-1).ref, Count: list.length })); catalog.set(PDFName.of('Outlines'), top);
}
function clearResult() {
  stopThumbs?.(); stopThumbs = undefined; if (shown) void shown.destroy(); shown = undefined; output.replaceChildren();
  if (url) URL.revokeObjectURL(url); url = undefined; download.removeAttribute('href');
}
async function convert() {
  if (!job || running || loading) return;
  const { pages } = job; if (!pages.length) return;
  const progress = beginStageProgress('Creating your PDF…', { cancelAction: () => {} });
  running = true; work.inert = filebar.inert = true; run.disabled = true; setStatus(); clearResult(); job.kit.missing.clear();
  try {
    const book = await job.kit.Book.create(), nodes = []; let last = performance.now();
    for (const [i, page] of pages.entries()) {
      nodes.push(await paintPage(book, page, i, pages.length));
      if (performance.now() - last > 60) { progress.set('Creating page ' + (i + 1) + ' of ' + pages.length + '…', i + 1, pages.length + 1); await (document.hidden ? stageYield() : new Promise(done => setTimeout(done, 0))); checkStageCancel(progress); last = performance.now(); }
    }
    innerLinks(book.doc, nodes); if (outline.checked) bookmarks(book.doc);
    book.doc.setTitle(job.deck.title && !/^(powerpoint presentation|presentation|slide \d+)$/i.test(job.deck.title) ? job.deck.title : job.stem, { showInWindowTitleBar: true }); book.doc.setCreator('QdotPDF'); book.doc.setProducer('QdotPDF (https://qdotpdf.com)');
    progress.set('Saving your PDF…', pages.length, pages.length + 1); await stageYield();
    const bytes = await book.doc.save({ useObjectStreams: true, updateFieldAppearances: false }); checkStageCancel(progress);
    url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' })); download.href = url; download.download = job.stem + '.pdf';
    const note = notes(), caution = $('print-result-note'); caution.textContent = note; caution.hidden = !note;
    $('print-result-info').textContent = plural(pages.length, 'page') + ' · ' + download.download;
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
  refresh(target !== outline); if (target.name === 'pp-slides' && target.value === 'some') range.focus();
});
range.addEventListener('input', () => { if (job && !loading) refresh(); });
// Enter in a box shows the change; it does not start the conversion.
range.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); event.target.blur(); } });
function reset() {
  if (running || loading) return;
  paper.value = lettersize ? 'letter' : 'a4'; many.value = '6'; frame.checked = true; hiddenToo.checked = false;
  range.value = ''; outline.checked = true; skip.checked = false; numbers.value = 'off'; numberStyle.selectedIndex = 0; setRadio('pp-slides', 'all'); setRadio('pp-layout', 'slide'); setRadio('pp-turn', 'auto');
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

const quiet = () => { drop.classList.remove('pdf-print-drop-active'); dropTitle.textContent = 'Drop your PowerPoint file here'; };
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
