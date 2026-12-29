// Stage 1.59: Flatten PDF page. Settings on the left; on the right the page with a frame around everything that gets locked.
import { startPrintTool, fileStem } from './booklet-pdf-job.js?v=stage-1-56';
import { beginStageProgress, checkStageCancel, stageYield } from './stage-progress.js?v=141';
import { sendToTool } from './continue-handoff.js?v=stage-1-53';
import { inspect, flatten } from './flatten-pdf-model.js?v=stage-1-59';
import * as pdfjs from './vendor/pdf.min.mjs';

const $ = id => document.getElementById(id);
const frame = $('fl-page'), canvas = $('print-preview'), marks = $('fl-marks'), strip = $('gs-strip'), status = $('finish-status');
const vendor = new URL('./vendor/', import.meta.url);
const viewing = { isEvalSupported: false, cMapPacked: true, cMapUrl: new URL('cmaps/', vendor).href, standardFontDataUrl: new URL('standard_fonts/', vendor).href };
const many = (n, one, more = one + 's') => n + ' ' + (n === 1 ? one : more);
const withComments = () => $('f-what').value !== 'fields';
let open = null; // the PDF on show and what was found on its pages

const wanted = item => !item.hidden && (item.kind !== 'comment' || withComments());
const count = (items, kind) => items.filter(item => item.kind === kind).length;
function sum(items) {
  const parts = [];
  if (count(items, 'field')) parts.push(many(count(items, 'field'), 'form field'));
  if (count(items, 'signature')) parts.push(many(count(items, 'signature'), 'signature box', 'signature boxes'));
  if (count(items, 'comment')) parts.push(many(count(items, 'comment'), 'comment or mark', 'comments and marks'));
  return parts.length > 1 ? parts.slice(0, -1).join(', ') + ' and ' + parts.at(-1) : parts[0] || '';
}
function words() {
  if (!open) return;
  const all = open.found.flat(), now = all.filter(wanted), other = all.filter(item => item.kind === 'comment' && !item.hidden).length;
  $('fl-found').textContent = sum(all.filter(item => !item.hidden)) || 'No form fields or comments in this PDF.';
  $('fl-summary').textContent = now.length ? sum(now) + ' will become part of the page' : all.length && other ? 'No form fields here. Pick “Everything” to lock the comments' : 'Nothing to flatten: your PDF stays as it is';
  $('fl-fill').hidden = !count(all, 'field');
  $('fl-hint').textContent = now.length ? 'The framed parts get locked. The page looks the same.' : 'Nothing on these pages can be changed as a form.';
}
function mark(number) {
  marks.replaceChildren();
  const job = open; if (!job?.sheet || job.sheet.number !== number) return;
  const { view } = job.sheet;
  for (const item of job.found[number - 1].filter(wanted)) {
    const [x1, y1, x2, y2] = view.convertToViewportRectangle(item.rect), box = document.createElement('i');
    box.className = item.kind;
    box.style.cssText = `left:${Math.min(x1, x2) / view.width * 100}%;top:${Math.min(y1, y2) / view.height * 100}%;width:${Math.abs(x2 - x1) / view.width * 100}%;height:${Math.abs(y2 - y1) / view.height * 100}%`;
    marks.append(box);
  }
}
async function draw(page, scale, target) {
  const view = page.getViewport({ scale });
  target.width = Math.max(1, Math.ceil(view.width)); target.height = Math.max(1, Math.ceil(view.height));
  await page.render({ canvasContext: target.getContext('2d', { alpha: false, willReadFrequently: true }), viewport: view, background: '#fff' }).promise;
  return target;
}
async function showPage(job, number) {
  const turn = ++job.turn, current = () => job === open && turn === job.turn;
  frame.classList.add('waiting');
  try {
    const page = await job.pdf.getPage(number); if (!current()) return;
    const base = page.getViewport({ scale: 1 });
    frame.style.setProperty('--shape', base.width / base.height);
    const scale = Math.min(frame.clientWidth * Math.min(devicePixelRatio || 1, 2) / base.width, Math.sqrt(6e6 / (base.width * base.height)));
    const fresh = await draw(page, scale, document.createElement('canvas')); if (!current()) return;
    canvas.width = fresh.width; canvas.height = fresh.height; canvas.getContext('2d').drawImage(fresh, 0, 0);
    job.sheet = { number, view: base }; mark(number);
  } catch (error) { if (current()) { status.textContent = 'Preview unavailable. ' + error.message; status.classList.add('error'); } }
  finally { if (current()) frame.classList.remove('waiting'); }
}
function tags() {
  for (const [i, tile] of open.tiles.entries()) {
    const n = open.found[i].filter(wanted).length;
    tile.tag.textContent = n ? many(n, 'item') : 'No change'; tile.tag.classList.toggle('chg', !!n);
    tile.button.setAttribute('aria-label', 'Page ' + (i + 1) + ', ' + tile.tag.textContent.toLowerCase());
  }
}
const view = {
  open(active, go) {
    const { pages: found, xfaOnly } = inspect(active.doc);
    if (xfaOnly) throw Error('This is an XFA form, which only Adobe Acrobat can show. Print it to PDF there first.');
    const tiles = found.map((_, i) => {
      const button = document.createElement('button'), box = document.createElement('span'), small = document.createElement('canvas'), label = document.createElement('b'), tag = document.createElement('span');
      button.type = 'button'; button.className = 'gs-page'; box.className = 'gs-thumb'; small.width = small.height = 0; label.textContent = i + 1;
      box.append(small); button.append(box, label, tag); button.onclick = () => go(i + 1);
      return { button, small, tag };
    });
    const job = open = { pdf: active.pdf, file: active.file, found, tiles, turn: 0, number: 1, sheet: null };
    strip.replaceChildren(...tiles.map(tile => tile.button)); strip.hidden = tiles.length === 1; strip.scrollTop = 0;
    const lookup = new Map(tiles.map((tile, i) => [tile.button, i]));
    const watcher = new IntersectionObserver(items => items.forEach(async item => {
      if (!item.isIntersecting) return;
      watcher.unobserve(item.target);
      const i = lookup.get(item.target);
      try { const page = await job.pdf.getPage(i + 1), base = page.getViewport({ scale: 1 }); if (job === open) await draw(page, Math.min(124 / base.width, 168 / base.height), tiles[i].small); } catch { /* the tile keeps its number */ }
    }), { rootMargin: '160px' });
    if (tiles.length > 1) tiles.forEach(tile => watcher.observe(tile.button));
    tags(); words();
    return () => { watcher.disconnect(); if (open !== job) return; open = null; strip.replaceChildren(); marks.replaceChildren(); canvas.width = canvas.height = 0; };
  },
  show(number) {
    const job = open; if (!job) return;
    words(); tags();
    job.tiles.forEach((tile, i) => { if (i + 1 === number) tile.button.setAttribute('aria-current', 'true'); else tile.button.removeAttribute('aria-current'); });
    const button = job.tiles[number - 1].button, top = button.offsetTop - strip.offsetTop;
    if (top < strip.scrollTop || top + button.offsetHeight > strip.scrollTop + strip.clientHeight) strip.scrollTop = top - 6;
    if (job.sheet?.number === number && job.width === frame.clientWidth) mark(number);
    else { job.width = frame.clientWidth; void showPage(job, number); }
  }
};

/** The same small areas of both pages must be equally light. */
function alike(one, two) {
  if (one.width !== two.width || one.height !== two.height) return false;
  const a = one.getContext('2d').getImageData(0, 0, one.width, one.height).data, b = two.getContext('2d').getImageData(0, 0, two.width, two.height).data;
  const block = 10; let far = 0;
  for (let y = 0; y < one.height; y += block) for (let x = 0; x < one.width; x += block) {
    let off = 0, n = 0;
    for (let v = y; v < Math.min(one.height, y + block); v++) for (let u = x; u < Math.min(one.width, x + block); u++) { const k = (v * one.width + u) * 4; off += a[k] + a[k + 1] + a[k + 2] - b[k] - b[k + 1] - b[k + 2]; n += 3; }
    if (Math.abs(off / n) > 30) far++;
  }
  return far <= 1;
}
const listPages = list => (list.length === 1 ? 'page ' : 'pages ') + (list.length > 12 ? list.slice(0, 12).join(', ') + '…' : list.join(', ').replace(/, (\d+)$/, ' and $1'));
async function build(job, setup, progress) {
  const total = job.pdf.numPages, stage = beginStageProgress('Preparing pages…', { cancelAction: () => {} });
  const say = (text, n) => { progress(text); stage.set(text, n, total); };
  try {
    const step = async i => { if (i % 5 === 0) { say('Preparing page ' + (i + 1) + ' of ' + total + '…', i * .6); await stageYield(); checkStageCancel(stage); } };
    const original = new Uint8Array(await job.file.arrayBuffer());
    const { bytes, count: n, changed } = await flatten(original, { comments: setup.what !== 'fields', step });
    const heading = $('finish-done').querySelector('h2'), save = $('print-download');
    heading.textContent = bytes ? 'PDF ready!' : 'No change needed';
    save.textContent = bytes ? 'Download PDF' : 'Download Original PDF';
    if (!bytes) return { bytes: original, pages: total, fixed: 0, name: job.file.name, note: 'There was nothing to flatten, so your file was kept as it was.' };
    const task = pdfjs.getDocument({ data: bytes.slice(), ...viewing }), different = [];
    try {
      const fresh = await task.promise, a = document.createElement('canvas'), b = document.createElement('canvas');
      for (const [i, number] of changed.entries()) {
        say('Checking page ' + number + ' against your original…', total * (.6 + .4 * i / changed.length));
        await stageYield(); checkStageCancel(stage);
        const page = await job.pdf.getPage(number), base = page.getViewport({ scale: 1 }), scale = Math.min(1.5, Math.sqrt(1.2e6 / (base.width * base.height)));
        if (!alike(await draw(page, scale, a), await draw(await fresh.getPage(number), scale, b))) different.push(number);
      }
    } finally { void task.destroy(); }
    const notes = [];
    if (different.length) notes.push('Please look at ' + listPages(different) + ': a field looks a little different there than before.');
    if (n.signature) notes.push('The signature is now a picture on the page. It can no longer be checked as a digital signature.');
    if (n.note) notes.push('Of a pop-up note only the small icon stays. The words inside the note are gone.');
    if (n.kept) notes.push(many(n.kept, 'item') + ' could not be locked into the page and stayed as ' + (n.kept === 1 ? 'it was.' : 'they were.'));
    if (n.hidden) notes.push(many(n.hidden, 'hidden item') + (n.hidden === 1 ? ' was' : ' were') + ' taken out.');
    return { bytes, pages: total, fixed: n.field + n.signature + n.comment, note: notes.join(' ') };
  } finally { stage.end(); }
}

// The cards set the list behind them, which "Reset" and "settings used last time" also use.
$('print-form').addEventListener('change', event => { if (event.target.name === 'fl-pick') $('f-what').value = event.target.value; }, true);
$('fl-fill').addEventListener('click', async () => {
  if (!open) return;
  try { await sendToTool(open.file, 'edit-pdf.html', 'fill=1'); }
  catch { status.textContent = 'The form could not be opened there. Choose it in Fill PDF Forms instead.'; status.classList.add('error'); }
});
startPrintTool({
  view, build, countPreview: job => job.pdf.numPages, resultLabel: 'Page',
  filename: file => 'flattened_' + fileStem(file) + '.pdf',
  countResultLabel: out => many(out.pages, 'page') + (out.fixed ? ' · ' + many(out.fixed, 'item') + ' locked into the page' : ''),
  describe: (_job, _setup, index, total) => ({ label: 'Page ' + index + ' of ' + total })
});
