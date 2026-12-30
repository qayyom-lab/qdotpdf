/* Stage 1.55: every page on the finish page can be opened large and downloaded on its own, the same way in all tools.
   Used by finish-1-41.js. It works on the page tiles each tool already draws:
   - a click or double-click on a page (or its magnifier) opens it large, with arrows, zoom and Download;
   - the arrow button on a page downloads only that page: as a PDF from PDF results, as the full-size picture from image results,
     as a Word or Excel file from PDF to Word and PDF to Excel. */
import { dropUnreferenced } from './pdf-clean.js';

const vendor = new URL('./vendor/', import.meta.url);
const make = (tag, cls, attrs = {}) => { const n = document.createElement(tag); if (cls) n.className = cls; for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); return n; };
const svg = paths => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + paths + '</svg>';
const LOOK = svg('<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2M8.5 11h5M11 8.5v5"/>');
const SAVE = svg('<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>');
const extOf = name => ((name || '').match(/\.([a-z0-9]+)$/i) || [])[1]?.toLowerCase() || '';

/* ---------- which file a page tile belongs to ---------- */
const captionOf = figure => (figure.querySelector('figcaption')?.textContent || figure.querySelector('.finish-gallery-page>span:last-child')?.textContent || '').trim();
function sourceOf(done, figure) {
  const part = figure.closest('.sp-result');
  const strip = part || figure.closest('.merge-result-strip, .preview-strip, .finish-preview-strip');
  if (!strip) return null;
  const links = part ? [...part.querySelectorAll('a[download]')] : [...done.querySelectorAll('.f141-dl a[download]')];
  const chosen = links.length > 1 ? Number(done.querySelector('.f141-preview select')?.value) || 0 : 0;
  const link = links[chosen];
  if (!link) return null;
  const name = link.getAttribute('download') || 'document.pdf', ext = extOf(name);
  return { done, figures: [...strip.querySelectorAll('figure')], href: link.href, name,
    kind: strip.classList.contains('office-strip') ? 'office' : ext === 'pdf' ? 'pdf' : 'image' };
}
const labelOf = (source, index) => captionOf(source.figures[index]) || 'Page ' + (index + 1);
function titleOf(source, index) {
  const label = labelOf(source, index), total = source.figures.length;
  return Number((label.match(/(\d+)$/) || [])[1]) === index + 1 ? label + ' of ' + total : label + ' · ' + (index + 1) + ' of ' + total;
}

/* ---------- the finished file, read once and let go when the result changes ---------- */
let open = null;
function fileOf(source) {
  if (open?.href === source.href) return open;
  forget();
  const own = source.done.qdotPages?.href === source.href ? source.done.qdotPages : null; // Protect PDF: the page before it was locked
  const blob = own ? null : fetch(source.href).then(r => r.blob());
  open = { href: source.href, own, blob, bytes: async () => own ? own.bytes : new Uint8Array(await (await blob).arrayBuffer()) };
  return open;
}
export function forget() {
  const old = open;
  open = null;
  old?.view?.then(pdf => pdf.destroy()).catch(() => {});
}
function viewOf(source) {
  const file = fileOf(source);
  return file.view ||= (async () => {
    const pdfjs = await import('./vendor/pdf.min.mjs');
    if (!pdfjs.GlobalWorkerOptions.workerSrc) pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdf.worker.min.mjs', vendor).href;
    return pdfjs.getDocument({ data: (await file.bytes()).slice(), isEvalSupported: false, enableXfa: false, cMapUrl: new URL('cmaps/', vendor).href, cMapPacked: true,
      standardFontDataUrl: new URL('standard_fonts/', vendor).href }).promise;
  })();
}

/* ---------- one page as its own PDF ---------- */
async function pdfLib() {
  if (!window.PDFLib) await new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = new URL('pdf-lib.min.js', vendor).href;
    script.onload = resolve; script.onerror = () => reject(Error('The page could not be prepared.'));
    document.head.append(script);
  });
  return window.PDFLib;
}
/** Copies one page into a new PDF. Form fields stay fillable, hidden layers stay hidden, and nothing of the other pages comes along. */
export async function singlePage(PDFLib, source, index) {
  const { PDFName, PDFDict, PDFArray, PDFRef, PDFDocument, PDFPage, PDFObjectCopier } = PDFLib;
  const N = key => PDFName.of(key), undo = [];
  const change = (dict, key, value) => { // on the loaded file, put back afterwards
    const before = dict.get(N(key));
    undo.push(() => before === undefined ? dict.delete(N(key)) : dict.set(N(key), before));
    if (value === undefined) dict.delete(N(key)); else dict.set(N(key), value);
  };
  const page = source.getPage(index).node, context = source.context;
  const output = await PDFDocument.create({ updateMetadata: false });
  const fields = new Set();
  try {
    change(page, 'B', undefined);
    const annots = page.lookupMaybe(N('Annots'), PDFArray);
    const keep = [], kids = new Map();
    for (let i = 0; i < (annots?.size() || 0); i++) {
      const ref = annots.get(i), annot = annots.lookup(i);
      if (!(annot instanceof PDFDict)) continue;
      const type = annot.lookup(N('Subtype'))?.toString();
      if (type === '/Link') { // a link to another page has nowhere to go in a one-page file
        const action = annot.lookup(N('A'));
        if (annot.has(N('Dest')) || (action instanceof PDFDict && action.lookup(N('S'))?.toString() === '/GoTo')) continue;
      }
      keep.push(ref);
      if (annot.has(N('P'))) change(annot, 'P', undefined);
      if (type !== '/Widget' || !(ref instanceof PDFRef)) continue;
      // Walk up to the field, remembering only the branches that lead to this page.
      let at = ref, dict = annot, signed = false;
      for (let depth = 0; depth < 32; depth++) {
        if (dict.lookup(N('FT'))?.toString() === '/Sig') signed = true;
        const up = dict.get(N('Parent')), parent = dict.lookup(N('Parent'));
        if (!(up instanceof PDFRef) || !(parent instanceof PDFDict)) break;
        if (!kids.has(parent)) kids.set(parent, new Set());
        kids.get(parent).add(at);
        at = up; dict = parent;
      }
      if (signed) { if (annot.has(N('V'))) change(annot, 'V', undefined); if (dict !== annot && dict.has(N('V'))) change(dict, 'V', undefined); } // a digital signature is not valid for a part of the file
      else fields.add(at);
    }
    for (const [parent, set] of kids) change(parent, 'Kids', context.obj([...set]));
    if (annots) change(page, 'Annots', context.obj(keep));

    const copier = PDFObjectCopier.for(context, output.context);
    const node = copier.copy(page), ref = output.context.register(node);
    output.addPage(PDFPage.of(node, ref, output));
    const layers = source.catalog.lookup(N('OCProperties'));
    if (layers instanceof PDFDict) output.catalog.set(N('OCProperties'), copier.copy(layers));
    const language = source.catalog.lookup(N('Lang'));
    if (language) output.catalog.set(N('Lang'), copier.copy(language));
    const form = source.catalog.lookup(N('AcroForm'));
    if (fields.size && form instanceof PDFDict) {
      const made = output.context.obj({ Fields: [...fields].map(field => copier.copy(field)) });
      for (const key of ['DR', 'DA', 'Q', 'NeedAppearances']) { const value = form.get(N(key)); if (value) made.set(N(key), copier.copy(value)); }
      output.catalog.set(N('AcroForm'), made);
    }
    // Anything that still leads to another page is cut, so its content never travels along.
    for (const [other, object] of [...output.context.enumerateIndirectObjects()]) {
      if (other !== ref && object instanceof PDFDict && object.lookup(N('Type'))?.toString() === '/Page') output.context.delete(other);
    }
    dropUnreferenced(PDFLib, output);
    return output;
  } finally { while (undo.length) undo.pop()(); }
}

/* ---------- the pictures inside an image result ---------- */
function zipEntries(bytes) { // our own ZIP files store every picture as it is
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), out = [];
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw Error('The pictures could not be read.');
  let at = view.getUint32(end + 16, true);
  for (let left = view.getUint16(end + 10, true); left; left--) {
    const size = view.getUint32(at + 20, true), named = view.getUint16(at + 28, true), local = view.getUint32(at + 42, true);
    if (view.getUint16(at + 10, true) !== 0) throw Error('The pictures could not be read.');
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    out.push({ name: new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + named)), start, size });
    at += 46 + named + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return out;
}
async function imageOf(source, index) {
  const file = fileOf(source), blob = await file.blob;
  if (extOf(source.name) !== 'zip') return { name: source.name, blob };
  const entry = (await (file.entries ||= file.bytes().then(zipEntries)))[index];
  if (!entry) throw Error('The picture could not be read.');
  const ext = extOf(entry.name);
  return { name: entry.name.split('/').pop(), blob: blob.slice(entry.start, entry.start + entry.size, 'image/' + (ext === 'jpg' ? 'jpeg' : ext)) };
}

/* ---------- download ---------- */
async function pageFile(source, index) {
  if (source.kind === 'image') return imageOf(source, index);
  if (source.kind === 'office') {
    const ext = extOf(source.name), whole = source.figures.length === 1;
    return whole ? { name: source.name, blob: await (await fetch(source.href)).blob() } : { name: source.name.slice(0, -ext.length - 1) + (ext === 'pptx' ? '-slide-' : '-page-') + (index + 1) + '.' + ext, blob: await source.done.qdotPart.make(index) };
  }
  const file = fileOf(source);
  const label = labelOf(source, index).toLowerCase().match(/^([a-z]+(?: [a-z]+)?) (\d+)$/);
  const name = source.name.replace(/\.pdf$/i, '') + '-' + (label ? label[1].replace(' ', '-') : 'page') + '-' + (index + 1) + '.pdf';
  if (source.figures.length === 1) return { name: source.name, blob: file.own ? await (await fetch(source.href)).blob() : await file.blob }; // one page: that is the whole file
  const PDFLib = await pdfLib();
  const loaded = await (file.lib ||= file.bytes().then(bytes => PDFLib.PDFDocument.load(bytes, { updateMetadata: false, parseSpeed: PDFLib.ParseSpeeds.Fast })));
  const made = await singlePage(PDFLib, loaded, index);
  const bytes = file.own ? await file.own.finish(made) : await made.save({ updateFieldAppearances: false });
  return { name, blob: new Blob([bytes], { type: 'application/pdf' }) };
}
let saving = false;
async function download(source, index, button, say) {
  if (saving) return;
  saving = true;
  button.setAttribute('aria-busy', 'true');
  say('Preparing ' + labelOf(source, index).toLowerCase() + '…');
  await new Promise(resolve => setTimeout(resolve, 30)); // let the busy look show first
  try {
    const { name, blob } = await pageFile(source, index);
    const url = URL.createObjectURL(blob), link = make('a', '', { href: url, download: name });
    link.hidden = true;
    document.body.append(link);
    link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    say('Downloaded ' + name, 'done');
  } catch (error) {
    console.error(error);
    say('This page could not be downloaded on its own. Please use the main Download button.', 'error');
  } finally { saving = false; button.removeAttribute('aria-busy'); }
}

/* ---------- short message at the bottom (the tile buttons have no room for words) ---------- */
let toast, toastTimer;
function tell(text, state) {
  if (!toast) { toast = make('div', 'fp-toast', { role: 'status' }); }
  if (!toast.isConnected) document.body.append(toast);
  toast.textContent = text; toast.dataset.state = state || ''; toast.dataset.on = '';
  clearTimeout(toastTimer);
  if (state) toastTimer = setTimeout(() => { delete toast.dataset.on; }, state === 'error' ? 7000 : 3000);
}

/* ---------- the large view ---------- */
let viewer = null;
const ZOOMS = [.5, .75, 1, 1.25, 1.5, 2, 3];
function buildViewer() {
  const dialog = make('dialog', 'fp-view', { 'aria-label': 'Page in large view' });
  const button = (cls, label, html, run) => { const b = make('button', cls, { type: 'button', 'aria-label': label, title: label }); b.innerHTML = html; b.addEventListener('click', run); return b; };
  const v = { dialog, zoom: 2, token: 0, openedAt: 0 };
  v.title = make('h2', 'fp-title', { 'aria-live': 'polite' });
  v.previous = button('fp-btn', 'Previous page', svg('<path d="M15 5l-7 7 7 7"/>'), () => show(v.index - 1));
  v.next = button('fp-btn', 'Next page', svg('<path d="M9 5l7 7-7 7"/>'), () => show(v.index + 1));
  v.out = button('fp-btn', 'Zoom out', svg('<path d="M5 12h14"/>'), () => zoomTo(v.zoom - 1));
  v.in = button('fp-btn', 'Zoom in', svg('<path d="M5 12h14M12 5v14"/>'), () => zoomTo(v.zoom + 1));
  v.level = make('span', 'fp-level');
  v.save = button('fp-save', 'Download this page', SAVE + '<span>Download</span><span class="fp-what"></span>', () => download(v.source, v.index, v.save, note));
  const close = button('fp-btn', 'Close', svg('<path d="M6 6l12 12M18 6L6 18"/>'), () => dialog.close());
  const bar = make('div', 'fp-bar'), pages = make('div', 'fp-group'), zoom = make('div', 'fp-group fp-zoom'), end = make('div', 'fp-group fp-end');
  pages.append(v.previous, v.next); zoom.append(v.out, v.level, v.in); end.append(v.save, close);
  bar.append(v.title, pages, zoom, end);
  v.note = make('p', 'fp-note', { role: 'status' }); v.note.hidden = true;
  v.stage = make('div', 'fp-stage', { tabindex: '0', role: 'region', 'aria-label': 'Page. Scroll to see all of it.' });
  dialog.append(bar, v.note, v.stage);
  // The second click of a double-click must not press whatever now lies under the pointer.
  dialog.addEventListener('click', event => {
    if (event.detail > 1 && performance.now() - v.openedAt < 600) { event.stopPropagation(); event.preventDefault(); }
  }, true);
  dialog.addEventListener('click', event => { if (event.target === dialog || event.target === v.stage) dialog.close(); });
  dialog.addEventListener('keydown', event => {
    if (event.key === 'Tab') delete v.stage.dataset.quiet;
    if (event.key === 'ArrowLeft') show(v.index - 1);
    else if (event.key === 'ArrowRight') show(v.index + 1);
    else if (event.key === '+' || event.key === '=') zoomTo(v.zoom + 1);
    else if (event.key === '-') zoomTo(v.zoom - 1);
    else return;
    event.preventDefault();
  });
  dialog.addEventListener('close', () => {
    v.token++; v.task?.cancel(); v.stage.replaceChildren();
    if (v.image) { URL.revokeObjectURL(v.image); v.image = null; }
    dialog.remove();
    const figure = v.source?.figures[v.index];
    if (figure?.isConnected) (figure.querySelector('.fp-look') || figure).focus({ preventScroll: true });
  });
  let resized;
  addEventListener('resize', () => { if (dialog.open) { clearTimeout(resized); resized = setTimeout(() => draw(), 150); } });
  return v;
}
const note = (text, state) => { viewer.note.textContent = text; viewer.note.dataset.state = state || ''; viewer.note.hidden = !text; };
function openViewer(source, index) {
  viewer ||= buildViewer();
  Object.assign(viewer, { source, index: -1, zoom: 2, openedAt: performance.now() });
  viewer.save.hidden = source.kind === 'office' && source.done.qdotPart?.href !== source.href;
  viewer.save.lastElementChild.textContent = source.kind === 'image' ? 'this image' : 'this page';
  viewer.save.title = 'Download ' + viewer.save.lastElementChild.textContent; viewer.save.setAttribute('aria-label', viewer.save.title);
  if (!viewer.dialog.isConnected) document.body.append(viewer.dialog);
  if (!viewer.dialog.open) viewer.dialog.showModal();
  show(index);
  viewer.stage.dataset.quiet = ''; // no focus frame around the page just because it opened
  viewer.stage.focus({ preventScroll: true });
}
function show(index) {
  const v = viewer, count = v.source.figures.length;
  if (index < 0 || index >= count || index === v.index) return;
  v.index = index;
  note('');
  v.title.textContent = titleOf(v.source, index);
  v.previous.disabled = index === 0; v.next.disabled = index === count - 1;
  v.previous.parentNode.hidden = count === 1;
  v.source.figures[index].scrollIntoView({ block: 'nearest', inline: 'nearest' });
  v.stage.replaceChildren(Object.assign(make('p', 'fp-wait'), { textContent: 'Opening the page…' }));
  v.stage.scrollTop = v.stage.scrollLeft = 0;
  draw();
}
function zoomTo(step) {
  if (step < 0 || step >= ZOOMS.length) return;
  viewer.zoom = step;
  draw();
}
/* 100% fills the window's width, up to a comfortable reading width. */
async function draw() {
  const v = viewer, { source, index } = v, token = ++v.token;
  const alive = () => token === v.token && v.dialog.open;
  v.out.disabled = v.zoom === 0; v.in.disabled = v.zoom === ZOOMS.length - 1;
  v.level.textContent = Math.round(ZOOMS[v.zoom] * 100) + '%';
  const room = Math.max(200, v.stage.clientWidth - 32);
  const widthFor = ratio => Math.round(Math.min(room, ratio > 1 ? 1300 : 900) * ZOOMS[v.zoom]);
  const place = (node, ratio) => { node.style.width = widthFor(ratio) + 'px'; node.style.aspectRatio = String(ratio); node.classList.add('fp-sheet'); if (node.parentNode !== v.stage) v.stage.replaceChildren(node); };
  v.task?.cancel(); v.task = null;
  try {
    if (source.kind === 'pdf') {
      const page = await (await viewOf(source)).getPage(index + 1);
      if (!alive()) return;
      const base = page.getViewport({ scale: 1 }), ratio = base.width / base.height, width = widthFor(ratio);
      const old = v.stage.querySelector('canvas');
      if (old) place(old, ratio); // the size changes at once; the sharp picture follows
      // One drawn dot for every dot of the screen, so the words are as sharp as in a PDF reader (phones refuse larger canvases).
      const canvas = make('canvas', '', { role: 'img', 'aria-label': titleOf(source, index) });
      canvas.width = Math.round(Math.min(width * Math.min(devicePixelRatio || 1, 3), Math.sqrt(16e6 * ratio)));
      const viewport = page.getViewport({ scale: canvas.width / base.width });
      canvas.height = Math.round(viewport.height);
      const task = v.task = page.render({ canvasContext: canvas.getContext('2d'), viewport, background: '#fff' });
      await task.promise;
      if (alive()) place(canvas, ratio);
    } else if (source.kind === 'image') {
      const shown = v.stage.querySelector('img');
      if (shown) { place(shown, shown.naturalWidth / shown.naturalHeight); return; }
      const { blob } = await imageOf(source, index);
      if (!alive()) return;
      const image = new Image(), url = URL.createObjectURL(blob);
      image.alt = titleOf(source, index); image.src = url;
      try { await image.decode(); } catch (error) { URL.revokeObjectURL(url); throw error; }
      if (!alive()) { URL.revokeObjectURL(url); return; }
      if (v.image) URL.revokeObjectURL(v.image);
      v.image = url;
      place(image, image.naturalWidth / image.naturalHeight);
    } else {
      const small = source.figures[index].querySelector('svg.office-page');
      for (let wait = 0; small && !small.childElementCount && wait < 40; wait++) await new Promise(resolve => setTimeout(resolve, 50)); // drawn as it scrolls into view
      if (!alive()) return;
      if (!small?.childElementCount) throw Error('No preview');
      const copy = small.cloneNode(true), box = small.viewBox.baseVal;
      copy.removeAttribute('class');
      place(copy, box.width / box.height);
    }
  } catch (error) {
    if (!alive() || error?.name === 'RenderingCancelledException') return;
    v.stage.replaceChildren(Object.assign(make('p', 'fp-wait'), { textContent: 'This page cannot be shown here. You can still download it.' }));
  }
}

/* ---------- sharp tiles ---------- */
// Some tools draw small previews, which look soft when the tiles are larger or the screen is fine. Others draw large ones,
// and the browser drops parts of small letters when it squeezes those into a tile.
// A tile on show gets a second picture at the exact size of the screen; it goes again when the tile scrolls away.
const tiles = new Map(); // figure -> { done, near, busy, node, base }
let queue = Promise.resolve();
const near = new IntersectionObserver(entries => {
  for (const entry of entries) {
    const tile = tiles.get(entry.target);
    if (!tile) continue;
    tile.near = entry.isIntersecting;
    if (tile.near) sharpen(entry.target); else plain(tile);
  }
}, { rootMargin: '100px' });
const plain = tile => {
  tile.node?.remove(); tile.node = null;
  tile.base?.classList.remove('fp-under'); tile.base = null;
};
function sharpen(figure) {
  const tile = tiles.get(figure);
  if (!tile || tile.busy) return;
  tile.busy = true;
  queue = queue.then(async () => {
    try {
      let base;
      for (let wait = 0; wait < 60 && tile.near && figure.isConnected; wait++) { // the tool's own picture comes first
        base = figure.querySelector('canvas:not(.fp-sharp), img:not(.fp-sharp)');
        if (base && (base.width > 20 && base.isConnected) && (base.tagName !== 'IMG' || base.complete) && base.dataset.state !== 'loading') break;
        base = null;
        await new Promise(resolve => setTimeout(resolve, 50));
      }
      if (!base || !tile.near) return;
      if (tile.node && !tile.node.isConnected) plain(tile);
      const dots = devicePixelRatio || 1, shown = (tile.node || base).getBoundingClientRect(); // twice the dots on a plain screen: small words come out smoother
      const need = Math.round(shown.width * Math.min(dots < 1.5 ? dots * 2 : dots, 3)), have = tile.node ? tile.need : base.naturalWidth || base.width;
      if (!need || have === need || (!tile.node && have > need && have < need * 1.3)) return;
      const ready = have > need && !tile.node && (base.tagName === 'IMG' || base.dataset.state === 'rendered' || figure.dataset.number || base.closest('.finish-gallery-stage'));
      const source = sourceOf(tile.done, figure), index = source ? source.figures.indexOf(figure) : -1;
      if (!source || source.kind === 'office') return;
      let node;
      const shrink = (picture, width, height) => {
        node = make('canvas', 'fp-sharp', { 'aria-hidden': 'true' });
        node.width = need; node.height = Math.round(need * height / width);
        const pen = node.getContext('2d');
        pen.imageSmoothingQuality = 'high';
        pen.drawImage(picture, 0, 0, node.width, node.height);
      };
      if (ready) shrink(base, base.naturalWidth || base.width, base.naturalHeight || base.height); // the finished picture only has to be made smaller
      else if (source.kind === 'pdf') {
        const page = await (await viewOf(source)).getPage(index + 1), unit = page.getViewport({ scale: 1 });
        node = make('canvas', 'fp-sharp', { 'aria-hidden': 'true' });
        node.width = need; node.height = Math.round(need * unit.height / unit.width);
        await page.render({ canvasContext: node.getContext('2d'), viewport: page.getViewport({ scale: need / unit.width }), background: '#fff' }).promise;
      } else {
        const { blob } = await imageOf(source, index);
        const url = URL.createObjectURL(blob), image = new Image();
        image.src = url;
        try { await image.decode(); } finally { URL.revokeObjectURL(url); }
        shrink(image, image.naturalWidth, image.naturalHeight);
      }
      if (!tile.near || !base.isConnected) return;
      plain(tile);
      base.after(node); base.classList.add('fp-under');
      Object.assign(tile, { node, base, need });
    } catch { /* the tool's own picture stays */ }
    finally { tile.busy = false; }
  });
}
const again = () => { for (const [figure, tile] of tiles) if (tile.near) sharpen(figure); };
let resharpen;
const soon = () => { clearTimeout(resharpen); resharpen = setTimeout(again, 250); };
addEventListener('resize', soon);
document.addEventListener('input', event => { if (event.target.closest?.('.f141-zoom')) soon(); });

/* ---------- the page tiles ---------- */
const wired = new WeakSet();
export function prepare(done, preview) {
  if (open && ![...done.querySelectorAll('a[download]')].some(link => link.href === open.href)) forget();
  for (const figure of preview.querySelectorAll('figure:not([data-fp])')) {
    figure.dataset.fp = '';
    const label = captionOf(figure) || 'Page';
    const tools = make('span', 'fp-tools');
    const look = make('button', 'fp-look', { type: 'button', title: 'Open large', 'aria-label': 'Open ' + label + ' large' });
    look.innerHTML = LOOK;
    tools.append(look);
    if (!figure.closest('.office-strip') || done.qdotPart) {
      const save = make('button', 'fp-get', { type: 'button', title: 'Download only this page', 'aria-label': 'Download only ' + label });
      save.innerHTML = SAVE;
      tools.append(save);
    }
    figure.append(tools);
    if (!figure.closest('.office-strip')) { tiles.set(figure, { done }); near.observe(figure); }
  }
  for (const [figure, tile] of tiles) if (!figure.isConnected) { near.unobserve(figure); tiles.delete(figure); }
  if (wired.has(preview)) return;
  wired.add(preview);
  // Safari does not work out a tile's width from its height and shape, so a landscape page stood small in a portrait tile.
  const widen = () => { for (const tile of preview.querySelectorAll('.merge-result-page')) {
    const [wide, high] = tile.style.aspectRatio.split('/').map(Number), ratio = wide && high ? (wide / high).toFixed(4) : '';
    if (ratio && tile.style.getPropertyValue('--wide') !== ratio) tile.style.setProperty('--wide', ratio);
  } };
  new MutationObserver(widen).observe(preview, { subtree: true, childList: true, attributes: true, attributeFilter: ['style'] });
  widen();
  // Before the tile's own click, so every tool opens the same large view.
  preview.addEventListener('click', event => {
    const figure = event.target.closest('figure[data-fp]');
    if (!figure) return;
    event.stopPropagation(); event.preventDefault();
    const source = sourceOf(done, figure);
    if (!source) return;
    const index = source.figures.indexOf(figure), save = event.target.closest('.fp-get');
    if (save) download(source, index, save, tell); else openViewer(source, index);
  }, true);
}

/** For results without a preview of their own (Redact PDF): draws the finished pages. */
export async function drawPages(done, preview) {
  const link = done.querySelector('.f141-dl a[download]');
  if (!link) return;
  const strip = make('div', 'finish-preview-strip', { tabindex: '0', role: 'region' });
  const source = { done, href: link.href, name: link.download };
  const pdf = await viewOf(source), first = (await pdf.getPage(1)).getViewport({ scale: 1 });
  if (!link.isConnected || link.href !== source.href) return;
  const watch = new IntersectionObserver(entries => {
    for (const entry of entries) if (entry.isIntersecting) { watch.unobserve(entry.target); paint(entry.target); }
  }, { root: strip, rootMargin: '300px' });
  const paint = async figure => {
    try {
      const page = await pdf.getPage(Number(figure.dataset.page)), base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: 340 / Math.max(base.width, base.height * .75) }), canvas = figure.firstChild;
      canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
      await page.render({ canvasContext: canvas.getContext('2d'), viewport, background: '#fff' }).promise;
    } catch { figure.classList.add('preview-error'); }
  };
  for (let n = 1; n <= pdf.numPages; n++) {
    const figure = make('figure', '', { 'data-page': n }), canvas = make('canvas', '', { 'aria-label': 'Page ' + n });
    canvas.width = Math.round(first.width / 4); canvas.height = Math.round(first.height / 4); // the usual shape until it is drawn
    const caption = make('figcaption'); caption.textContent = 'Page ' + n;
    figure.append(canvas, caption); strip.append(figure);
  }
  preview.append(strip);
  for (const figure of strip.children) watch.observe(figure);
}
