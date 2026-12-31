import * as pdfjs from './vendor/pdf.min.mjs';
import { beginStageProgress, stageYield, checkStageCancel } from './stage-progress.js?v=141';
import { createObjectEditor, EDGE_GAP, NO_REPEAT, objectFont, textLines, TOO_LOW } from './object-editor.js?v=stage-1-60-turn';
import { FONT_FAMILIES, embedPdfFont, fontLabel, fontNameFor } from './font-catalog.js?v=stage-1-51b';
import { hasRtl, isRtlLine, layoutLine } from './text-layout.js?v=stage-1-51b';
import { sendToSplit } from './split-handoff.js?v=stage-1-52';
import { moreTools, sendToTool } from './continue-handoff.js?v=stage-1-61c';
import { createWorkLayout, sideResizer } from './work-layout.js?v=stage-1-60-turn';
import { createRulers } from './edit-rulers.js?v=stage-1-47b';
import { resultThumbnailZoom } from './thumbnail-zoom.js';
import { correctedPage } from './true-letters.js?v=stage-1-51b';
import { readRuns, coverFor, runBox, sampleColors } from './text-runs.js?v=stage-1-60-turn';
import { readLineFromPage } from './line-reader.js?v=stage-1-60-turn';
import { drawMark } from './mark-draw.js?v=stage-1-60-turn';
import { blurWarning, DEFAULT_BLUR } from './edit-blur.js?v=stage-1-23b';
import { createMediaPanel } from './media-panel.js?v=stage-1-60-turn';
import { clipboardImage, editorClipboard } from './edit-clipboard.js?v=stage-1-48';
import { alongText, clearBackground, inOrder, isOriginal, lendLetters, lettersOf, liftText, measure, paragraphOf, regionsOf } from './text-lift.js?v=stage-1-60-turn';
import { removeTextInRegions, textRemains, removeImagesInRegions } from './text-removal.js?v=stage-1-50c';
import { readImages, imagePng } from './page-images.js?v=stage-1-60-turn';
import { dropUnreferenced } from './pdf-clean.js';
import './color-picker.js';
import { createFormatToggles, styleOf } from './format-toggles.js';
import { createInlineTextFormat } from './inline-text-format.js?v=stage-1-60-turn';
import { createRichEntry } from './rich-entry.js?v=stage-1-60-turn';
import { cleanPaste, fontsReady, joinRuns, shownWidth, wraps } from './text-wrap.js?v=stage-1-60-turn';
import { hasSpans, segmentLines, pieceFont, rebase } from './rich-text.js?v=stage-1-51b';
import { icon, iconPath } from './icons.js?v=stage-1-60-turn';
import { attachPen } from './pen-stroke.js?v=stage-1-37';
import { readLines, boxAt, allCells } from './page-boxes.js?v=stage-1-46e';
import { createFillPanel } from './fill-panel.js?v=stage-1-60-turn';
import * as formModel from './fill-forms-model.js?v=stage-1-51b';
import { addLinkAnnot, remapLinks, linkUrl } from './link-annots.js?v=stage-1-46';
import { saveSession, loadSession, clearSession, sessionMeta } from './session.js';

const $ = id => document.getElementById(id);
const vendor = new URL('./vendor/', import.meta.url);
pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdf.worker.min.mjs', vendor).href;

const tools = {
  merge: ['Merge PDF', 'merged'], split: ['Split PDF', 'split'],
  workspace: ['Edit PDF', 'edited', 'Save Changes'],
  organize: ['Organize PDF', 'organized', 'Save Changes'], rotate: ['Rotate Pages', 'rotated'],
  delete: ['Delete pages', 'deleted'], extract: ['Extract pages', 'extracted'],
  blank: ['Add blank pages', 'blank', 'Save Changes']
};

const initialMode = document.body.dataset.mode;
let mode = initialMode;
const mergeRefinements = () => mode === 'merge' && document.body.hasAttribute('data-merge-refinements');
const toolRefinements = () => document.body.hasAttribute('data-visual-refinements') || mergeRefinements();
let pages = [], selection = new Set(), active, firstName;
let past = [], future = [], serial = 0, revision = 0, saved = 0, nextRevision = 0;
let busy = false, filesView = mode === 'merge';
// Files view: files whose pages are shown one by one (Show pages), keyed by source.
const expandedFiles = new Set();
let startingPages, insertAfter;
let listView = false, selectionAnchor;
let armed = false, viewport, drag, leaving = false, guard = false;
let selectedObject = -1;
let editTool = 'select';
const fillMode = document.body.hasAttribute('data-edit-refined') && new URLSearchParams(location.search).has('fill');
let pendingSymbol = ''; // Stage 1.46: tick, cross or dot waiting for a page click
let fillTarget; // Stage 1.46: the box being typed into in fill mode
let fillActiveKey = '', pendingFillKey = '';
let formState = null; // Stage 1.46f: the real form fields of the PDF opened in fill mode // Stage 1.46e: which listed box the open text box belongs to
if (fillMode) document.body.dataset.fillMode = '';
// Stage 1.27 Edit PDF refinements (edit-pdf.html only).
const refined = document.body.hasAttribute('data-edit-refined');
let sourceCount = 0;
const runCache = new WeakMap();
const toolColors = { text: '#111827', stamp: '#c92a2a', rectangle: '#2563eb', ellipse: '#2563eb', line: '#e03131', arrow: '#e03131', highlight: '#ffe14d', whiteout: '#ffffff' };
const userColors = {};
// Stage 1.23: last colour, fill, opacity and line thickness per tool, kept for later objects, pages and visits.
// Stage 1.33: Edit PDF text size and style for the current document (see openNewText).
const DEFAULT_TEXT_SIZE = 11;
const TEXT_KEYS = ['size', 'fontFamily', 'fontStyle', 'underline', 'strike'];
let docText, stampSize = 20;
const STYLE_KEY = 'qdotpdf-edit-style';
const userStyle = (() => {
  try { return JSON.parse(localStorage.getItem(STYLE_KEY)) || {}; } catch { return {}; }
})();
for (const [tool, style] of Object.entries(userStyle)) if (/^#[0-9a-f]{6}$/i.test(style?.color || '')) userColors[tool] = style.color;
function saveStyle(tool, patch) {
  if (!tool || tool === 'select' || tool === 'existing-text') return;
  userStyle[tool] = { ...userStyle[tool], ...patch };
  if (patch.color) userColors[tool] = patch.color;
  try { localStorage.setItem(STYLE_KEY, JSON.stringify(userStyle)); } catch { /* storage blocked */ }
}
const sourceColors = [[209, 45], [168, 37], [278, 39], [31, 67], [334, 47], [105, 36], [232, 46], [47, 65]];
let focusAfterTask;
let results = [], downloads = [], mergeOutputDownloaded = false;
const thumbnails = new WeakMap();
let previewGeneration = 0, previewNote, pagePen;
const status = (message, important = false) => {
  $('status').textContent = message;
  $('status').dataset.important = String(important);
  $('status').title = message;
};
// Colour every message by how serious it is: red = problem, amber = needs your action, green = done.
const levelOf = message => {
  if (/could not|cannot|can't|failed|incorrect|wrong|error|not supported|unable|invalid|too large|unusual/i.test(message)) return 'error';
  if (/\bfirst\b|no pages|add at least|no selectable|saved as a picture|select (one|at least)|choose |nothing to/i.test(message)) return 'warn';
  if (/^(added|text replaced|text removed|moved to|\d+ pages loaded|\d+ pdf file|selected pages are ready)/i.test(message)) return 'ok';
  return '';
};
for (const id of ['status', 'editor-hint', 'hint']) {
  const node = $(id);
  const mark = () => { const level = levelOf(node.textContent || ''); if (level) node.dataset.level = level; else delete node.dataset.level; };
  new MutationObserver(mark).observe(node, { childList: true, characterData: true, subtree: true });
}
const overflow = $('overflow');
const visibleActions = $('toolbar-actions');
const hiddenActions = $('overflow-actions');
const toolbarActions = [...visibleActions.children].filter(control => control.id !== 'switch-tool');
let lastToolbarFit;
function fitToolbar() {
  if (!$('work').getClientRects().length || document.body.dataset.layout === 'editor') return;
  const focused = document.activeElement;
  const actions = toolbarActions.filter(action => !action.hidden);
  if (toolRefinements()) {
    const host = visibleActions.closest('.toolbar');
    if (!host.clientWidth) return;
    const ordered = ['add-pages', 'undo', 'redo', 'blank', 'left', 'right', 'remove', 'remove-blank-pages', 'dup']
      .map($).filter(action => actions.includes(action));
    const key = [mode, host.clientWidth, document.body.dataset.layout, ...ordered.map(action => action.id)].join('|');
    if (key === lastToolbarFit) return;
    lastToolbarFit = key;

    // Measure the actual toolbar using the actual buttons and then reserve space for More only when it is needed.
    visibleActions.append(...ordered);
    overflow.hidden = true;
    if (visibleActions.scrollWidth > visibleActions.clientWidth + 1) {
      overflow.hidden = false;
      for (const control of [...ordered].reverse()) {
        if (visibleActions.scrollWidth <= visibleActions.clientWidth + 1) break;
        hiddenActions.prepend(control);
      }
    }
    if (!hiddenActions.childElementCount) overflow.hidden = true;
    if (overflow.hidden) overflow.open = false;
    if (toolbarActions.includes(focused) && focused !== document.activeElement) {
      if (hiddenActions.contains(focused) && !overflow.open) overflow.firstElementChild.focus({ preventScroll: true });
      else if (!focused.hidden) focused.focus({ preventScroll: true });
    }
    return;
  }
  visibleActions.append(...actions);
  overflow.hidden = true;
  if (visibleActions.scrollWidth > visibleActions.clientWidth) {
    overflow.hidden = false;
    hiddenActions.append(...actions);
    for (const action of actions) {
      const following = action.nextSibling;
      visibleActions.append(action);
      if (visibleActions.scrollWidth > visibleActions.clientWidth) {
        hiddenActions.insertBefore(action, following);
      }
    }
  }
  if (overflow.hidden) overflow.open = false;
  if (toolbarActions.includes(focused)) {
    if (hiddenActions.contains(focused) && !overflow.open) overflow.firstElementChild.focus();
    else focused.focus();
  }
}
new ResizeObserver(fitToolbar).observe(visibleActions.closest('.toolbar'));
document.fonts?.ready.then(() => { lastToolbarFit = undefined; fitToolbar(); });
document.addEventListener('click', event => {
  if (!overflow.contains(event.target) || event.target.closest('#overflow-actions button')) {
    const returnFocus = overflow.open && hiddenActions.contains(document.activeElement);
    overflow.open = false;
    if (returnFocus) overflow.firstElementChild.focus();
  }
}, true);
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || !overflow.open) return;
  event.preventDefault();
  overflow.open = false;
  overflow.firstElementChild.focus();
});
let formRevision = 0, formSaved = 0; // Stage 1.46f: answers typed into real form fields
const dirty = () => revision !== saved || formRevision !== formSaved;
const selectedPages = () => pages.filter(page => selection.has(page.id));
const snapshot = () => ({ pages, selection: new Set(selection), active, firstName, revision });
function restore(state) {
  ({ pages, selection, active, firstName, revision } = state);
}
function change(next) {
  past.push(snapshot());
  future = [];
  pages = next;
  revision = ++nextRevision;
  if (!guard) {
    history.pushState(null, '');
    guard = true;
  }
}
function newPage(source, index) {
  return {
    id: ++serial, source, index, group: serial, marks: [],
    rotation: source ? source.doc.getPage(index).getRotation().angle : 0
  };
}
function requireSelection() {
  if (!selectedPages().length) throw Error('Select one or more page thumbnails first.');
}
function button(label, handler) {
  const element = document.createElement('button');
  element.type = 'button';
  element.textContent = label;
  element.onclick = handler;
  return element;
}
let toolStage;
function toolProgress(message, done, total) {
  if (!busy) return null;
  if (!toolStage?.active) toolStage = beginStageProgress(message);
  toolStage.set(message, done, total);
  return toolStage;
}
async function task(handler) {
  if (busy) return;
  busy = true;
  $('work').inert = true;
  $('done').inert = true;
  try {
    await handler();
  } catch (error) {
    status(error.message || 'The operation failed.', error.name !== 'AbortError');
  } finally {
    toolStage?.end();
    toolStage = undefined;
    busy = false;
    $('work').inert = false;
    $('done').inert = false;
    focusAfterTask?.focus({ preventScroll: focusAfterTask.closest('#done') != null });
    focusAfterTask = undefined;
  }
}
async function pdfView(bytes, job) {
  const loading = pdfjs.getDocument({
    data: bytes.slice(), isEvalSupported: false,
    cMapUrl: new URL('cmaps/', vendor).href, cMapPacked: true,
    standardFontDataUrl: new URL('standard_fonts/', vendor).href
  });
  if (!job) return loading.promise;
  const stop = () => { void loading.destroy().catch(() => {}); };
  job.signal.addEventListener('abort', stop, { once: true });
  try { return await loading.promise; }
  finally { job.signal.removeEventListener('abort', stop); }
}
// Stage 1.44: a password-protected PDF gets a plain explanation instead of the PDF library's technical error.
const isLockedPdfError = error => error?.name === 'EncryptedPDFError' || /is encrypted|PasswordException|password/i.test(String(error?.message || error?.name || ''));
const lockedMessage = names => (names.length === 1 ? '"' + names[0] + '" is password-protected' : names.length + ' files are password-protected')
  + '. If you know the password, unlock it first with Unlock PDF, then add the unlocked copy here.';
function showLockedFiles(names, skippedOthers) {
  const dialog = document.createElement('dialog');
  dialog.className = 'action-dialog locked-pdf-dialog';
  dialog.setAttribute('aria-labelledby', 'locked-pdf-title');
  const title = document.createElement('h2');
  title.id = 'locked-pdf-title';
  title.textContent = names.length === 1 ? 'This PDF has a password' : 'These PDFs have a password';
  const list = document.createElement('ul');
  for (const name of names) {
    const item = document.createElement('li');
    item.textContent = name;
    list.append(item);
  }
  const text = document.createElement('p');
  text.textContent = 'A password-protected PDF can’t be used here until it is unlocked. If you know the password, unlock it first with Unlock PDF, then add the unlocked copy here.';
  const note = document.createElement('p');
  note.className = 'locked-pdf-note';
  note.textContent = skippedOthers ? 'Your other files were added as usual.' : 'Unlock PDF opens in a new tab, so nothing here is lost.';
  const unlock = button('Open Unlock PDF', () => { window.open('unlock-pdf.html', '_blank', 'noopener'); dialog.close(); });
  unlock.className = 'primary';
  const actions = document.createElement('div');
  actions.className = 'locked-pdf-actions';
  actions.append(unlock, button('OK', () => dialog.close()));
  dialog.append(title, list, text, note, actions);
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
  unlock.focus();
}
async function loadFiles(files, firstSource = sourceCount) {
  if (!pages.length) resetDocText();
  const incoming = [];
  const opened = [];
  const locked = [];
  let name;
  const documents = files.filter(file => /\.pdf$/i.test(file.name) || file.type === 'application/pdf');
  const job = toolProgress('Opening your PDF…');
  job?.cancelWith(() => {}); // Stop between reads, or destroy an active PDF.js loading task.
  try {
    for (const [fileIndex, file] of documents.entries()) {
      const phrase = documents.length > 1 ? 'Opening PDF ' + (fileIndex + 1) + ' of ' + documents.length + '…' : 'Opening ' + file.name + '…';
      status(phrase);
      job?.set(phrase, documents.length > 1 ? fileIndex : undefined, documents.length > 1 ? documents.length : undefined);
      checkStageCancel(job);
      await stageYield();
      const bytes = new Uint8Array(await file.arrayBuffer());
      checkStageCancel(job);
      let doc;
      try {
        doc = await PDFLib.PDFDocument.load(bytes, { updateMetadata: false, parseSpeed: PDFLib.ParseSpeeds.Fast });
      } catch (error) {
        if (!isLockedPdfError(error)) throw error;
        locked.push(file.name);
        continue;
      }
      checkStageCancel(job);
      const pdf = await pdfView(bytes, job);
      const source = { doc, pdf, bytes, name: file.name, number: firstSource + opened.length + 1 };
      opened.push(source);
      checkStageCancel(job);
      name ??= file.name;
      for (let index = 0; index < doc.getPageCount(); index++) {
        incoming.push(newPage(source, index));
        if ((index + 1) % 24 === 0) {
          await stageYield();
          checkStageCancel(job);
        }
      }
    }
    if (locked.length) showLockedFiles(locked, incoming.length > 0);
    if (!incoming.length) throw Error(locked.length ? lockedMessage(locked) : 'Choose a PDF with at least one page.');
  } catch (error) {
    await Promise.allSettled(opened.map(source => source.pdf.destroy()));
    checkStageCancel(job);
    throw error;
  } finally {
    // After source pages are handed to the workspace they are no longer an open that can be canceled.
    job?.cancelWith(null);
  }
  sourceCount = firstSource + opened.length;
  return { incoming, name };
}
async function add(files, after) {
  const { incoming, name } = await loadFiles(files);
  await place(incoming, name, after);
}
async function place(incoming, name, after) {
  const next = pages.slice();
  const anchor = pages.findIndex(page => page.id === after);
  const index = anchor < 0 ? pages.length : anchor + 1;
  next.splice(index, 0, ...incoming);
  change(next);
  firstName ??= name;
  active ??= incoming[0].id;
  if (toolRefinements() && startingPages) {
    startingPages = { ...startingPages, pages: [...startingPages.pages, ...incoming] };
  } else rememberStart();
  await render();
  status(pages.length + ' pages loaded.');
  // Stage 1.46: opened from Fill PDF Forms (no fill-in fields): start ready to type into the boxes.
  if (fillMode && !fillStarted && mode === 'workspace') {
    fillStarted = true;
    if (await loadFormFields(pages[0]?.source)) { delete paper.dataset.page; await render(); fillPanel?.refresh(); }
    if (editTool !== 'text') chooseEditTool('text');
    $('editor-hint').textContent = 'Fill mode: this PDF has no fill-in fields, so click inside any box or on a line to type. Tab moves to the next empty box.';
    status('Fill mode: click inside any box or on a line to type.', true);
  }
}
let fillStarted = false;
function rememberStart() {
  startingPages ??= { pages, firstName, active };
}
function addBlank(after) {
  const next = pages.slice();
  const index = pages.findIndex(page => page.id === after);
  const blank = newPage(null, 0);
  next.splice(index < 0 ? pages.length : index + 1, 0, blank);
  change(next);
  active = blank.id;
  rememberStart();
}
function showAddPages(after) {
  const dialog = document.createElement('dialog');
  const label = mergeRefinements() ? 'Add Files' : 'Add Pages';
  dialog.setAttribute('aria-label', after === undefined ? label : label + ' After');
  const title = document.createElement('h2');
  title.textContent = dialog.getAttribute('aria-label');
  dialog.append(title, button('Choose PDF files', () => {
    dialog.close();
    insertAfter = after;
    $('pick').click();
  }), button('Add blank page', () => {
    dialog.close();
    task(async () => { addBlank(after); await render(); });
  }), button('Cancel', () => dialog.close()));
  dialog.className = 'action-dialog';
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
}
async function output(list, options = {}) {
  const job = options.job;
  checkStageCancel(job);
  const original = list[0]?.source;
  const preserve = original && list.length === original.doc.getPageCount()
    && list.every((page, i) => page.source === original && page.index === i);
  const document = preserve
    ? await PDFLib.PDFDocument.load(await original.doc.save(), { updateMetadata: false })
    : await PDFLib.PDFDocument.create();
  const copies = new Map();
  // Stage 1.46f: answers typed into real form fields go into those fields. When the pages are kept as they
  // are, the fields stay fillable (unless "lock answers" is on); otherwise the answers are fixed onto the page.
  const edits = formEdits();
  const formSource = edits.length && list.some(page => page.source === formState.source) ? formState.source : null;
  let filledDoc;
  if (formSource && preserve) {
    await formModel.applyEdits(document, edits);
    if (formState.flatten) document.getForm().flatten({ updateFieldAppearances: false });
  } else if (formSource) {
    filledDoc = await filledFormCopy(edits);
  }
  if (!preserve) {
    const bySource = new Map();
    for (const page of list) {
      if (!page.source) continue;
      if (!bySource.has(page.source)) bySource.set(page.source, []);
      bySource.get(page.source).push(page);
    }
    let copied = 0;
    for (const [source, group] of bySource) {
      // Same source page substructures (fonts and images) should remain shared. PDF-lib
      // already yields during source flush; avoid splitting copies into separate copiers.
      if (job) {
        job.set('Copying ' + group.length + (group.length === 1 ? ' page…' : ' pages…'), options.prior + copied, options.total);
        await stageYield();
        checkStageCancel(job);
      }
      const imported = await document.copyPages(source === formSource ? filledDoc : source.doc, group.map(page => page.index));
      group.forEach((page, index) => copies.set(page, imported[index]));
      copied += group.length;
      checkStageCancel(job);
    }
  }
  const fonts = new Map();
  const targets = [];
  for (const [index, page] of list.entries()) {
    let target;
    if (preserve) target = document.getPage(index);
    else if (page.source) target = document.addPage(copies.get(page));
    else target = document.addPage([595.28, 841.89]);
    target.setRotation(PDFLib.degrees(page.rotation));
    targets.push(target);
  }
  // Stage 1.50: text moved without a change is written again with its own letters, read before the originals go.
  const letters = new Map();
  const letterFonts = new Map(), homes = new Map();
  let lentPages = false;
  for (const [index, page] of list.entries()) {
    for (const mark of page.marks) {
      if (!isOriginal(mark)) continue;
      try {
        const { home } = mark.moved;
        const away = home && !(page.source?.number === home.number && page.index === home.index);
        if (!away) { letters.set(mark, await lettersOf(PDFLib, document, targets[index], mark.moved, letterFonts)); continue; }
        // Text repeated from another page: its letters and fonts are read from that page.
        const key = home.number + ':' + home.index;
        if (!homes.has(key)) {
          const at = list.findIndex(item => item.source?.number === home.number && item.index === home.index);
          const from = pages.find(item => item.source?.number === home.number)?.source;
          if (at === -1 && from) lentPages = true;
          homes.set(key, at !== -1 ? targets[at] : from ? (await document.copyPages(from.doc, [home.index]))[0] : null);
        }
        const sheet = homes.get(key);
        if (sheet) letters.set(mark, lendLetters(PDFLib, document, sheet, targets[index], await lettersOf(PDFLib, document, sheet, mark.moved, letterFonts)));
      } catch { /* its picture is used */ }
    }
  }
  // Remove the original text that "Replace" covered, then check with a text reader that it is really gone.
  const regionsByPage = new Map();
  if (options.removal) {
    const fontCache = new Map();
    for (const [index, page] of list.entries()) {
      const regions = page.marks.filter(mark => mark.removeText).flatMap(mark => mark.removeText).map(item => ({
        x: item.x, y: item.y, width: item.width, size: item.size, angle: item.rotation
      }));
      if (!regions.length) continue;
      regionsByPage.set(index, regions);
      try {
        await removeTextInRegions({ doc: document, page: targets[index], regions, fontCache }, PDFLib);
      } catch { /* the check below decides whether this page needs the fallback */ }
    }
  }
  // Stage 1.47b: pictures from the PDF that were deleted, moved or replaced are taken out of the page.
  for (const [index, page] of list.entries()) {
    const regions = page.marks.filter(mark => mark.removeImage).map(mark => mark.removeImage);
    if (!regions.length) continue;
    try { removeImagesInRegions({ doc: document, page: targets[index], regions }, PDFLib); } catch { /* the cover still hides it */ }
  }
  const flatten = new Set();
  if (regionsByPage.size) {
    let check;
    try {
      check = await pdfView(await document.save());
      for (const [index, regions] of regionsByPage) {
        if (await textRemains(await check.getPage(index + 1), regions)) flatten.add(index);
      }
    } catch {
      for (const index of regionsByPage.keys()) flatten.add(index);
    } finally {
      if (check) await check.destroy();
    }
  }
  for (const [index, page] of list.entries()) {
    if (job) {
      const completed = options.prior + index;
      job.set('Saving page ' + (completed + 1) + ' of ' + options.total + '…', completed, options.total);
      if (index % 4 === 0) await stageYield();
      checkStageCancel(job);
    }
    if (flatten.has(index)) continue;
    const target = targets[index];
    if (page.marks.length) {
      // Some PDFs share an indirect content array between pages.
      const content = target.node.Contents();
      if (content instanceof PDFLib.PDFArray) {
        target.node.set(PDFLib.PDFName.of('Contents'), content.clone());
      }
    }
    let blurSource;
    const getBlurSource = async () => {
      if (!blurSource) {
        const canvas = window.document.createElement('canvas');
        const view = await paint({ ...page, marks: [] }, canvas, 1500);
        blurSource = { canvas, view };
      }
      return blurSource;
    };
    for (const mark of page.marks) await drawMark(document, target, mark, fonts, getBlurSource, letters.get(mark));
  }
  // Stage 1.46: links made in Edit PDF become real PDF links; "go to page" links follow their page.
  const outputRef = new Map(list.map((page, index) => [page.id, targets[index].ref]));
  for (const [index, page] of list.entries()) {
    if (flatten.has(index)) continue;
    for (const mark of page.marks) if (mark.type === 'link') addLinkAnnot(PDFLib, document, targets[index], mark, id => outputRef.get(id));
  }
  // Links that were already in the PDF keep pointing at the right page after pages move or are removed.
  let relinked = false;
  if (!preserve) {
    try {
      const entries = list.map((page, index) => page.source && !flatten.has(index)
        ? { sourceDoc: page.source === formSource ? filledDoc : page.source.doc, sourcePage: (page.source === formSource ? filledDoc : page.source.doc).getPage(page.index), target: targets[index], doc: document } : null).filter(Boolean);
      const ids = new Map();
      relinked = remapLinks(PDFLib, entries, (doc, ref) => { if (!ids.has(doc)) ids.set(doc, ids.size); return ids.get(doc) + ':' + ref.toString(); });
    } catch { /* links stay as they were copied */ }
  }
  if (flatten.size) {
    const pages = [...flatten].map(index => index + 1).join(', ');
    const message = flatten.size === 1
      ? 'Page ' + pages + ' in this download will be saved as an image to preserve its appearance.'
      : 'Pages ' + pages + ' in this download will be saved as images to preserve their appearance.';
    if (!window.confirm(message + ' Text there will no longer be searchable. Continue?')) {
      throw new DOMException('Export canceled.', 'AbortError');
    }
  }
  // Render affected pages as pictures after the user accepts the change.
  for (const index of flatten) {
    checkStageCancel(job);
    if (job) {
      job.set('Rendering affected page ' + (options.prior + index + 1) + ' of ' + options.total + '…', options.prior + index, options.total);
      await stageYield();
    }
    let temp;
    try {
      temp = await pdfView(await output([list[index]]));
      const sheet = await temp.getPage(1);
      const view = sheet.getViewport({ scale: 3, rotation: 0 });
      const canvas = window.document.createElement('canvas');
      canvas.width = Math.ceil(view.width);
      canvas.height = Math.ceil(view.height);
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await sheet.render({ canvasContext: ctx, viewport: view }).promise;
      const blob = await new Promise(done => canvas.toBlob(done, 'image/jpeg', 0.92));
      const image = await document.embedJpg(new Uint8Array(await blob.arrayBuffer()));
      const target = targets[index];
      const box = target.getCropBox();
      target.node.delete(PDFLib.PDFName.of('Annots'));
      target.node.set(PDFLib.PDFName.of('Contents'), document.context.obj([]));
      target.node.set(PDFLib.PDFName.of('Resources'), document.context.obj({ Font: {}, XObject: {}, ExtGState: {} }));
      target.drawImage(image, { x: box.x, y: box.y, width: box.width, height: box.height });
    } finally {
      if (temp) await temp.destroy();
    }
  }
  // Replaced or flattened content must not stay in the file as an unused object.
  if (options.removal || relinked || lentPages) dropUnreferenced(PDFLib, document);
  checkStageCancel(job);
  job?.set('Writing the PDF file…');
  // Untouched form fields keep their own look (pdf-lib would otherwise redraw every field).
  return document.save({ updateFieldAppearances: false });
}
async function paint(page, canvas, width) {
  let temp;
  try {
    let sheet;
    if (!page.source || page.marks.length) {
      temp = await pdfView(await output([page]));
      sheet = await temp.getPage(1);
    } else sheet = await page.source.pdf.getPage(page.index + 1);
    const options = { rotation: page.rotation, scale: 1 };
    const dimensions = sheet.getViewport(options);
    options.scale = Math.min(width / dimensions.width, width * 2 / dimensions.height);
    const view = sheet.getViewport(options);
    canvas.width = Math.ceil(view.width);
    canvas.height = Math.ceil(view.height);
    await sheet.render({ canvasContext: canvas.getContext('2d'), viewport: view }).promise;
    return view;
  } finally {
    if (temp) await temp.destroy();
  }
}
function blocks() {
  if (!filesView) return pages.map(page => [page]);
  const groups = new Map();
  for (const page of pages) {
    const key = page.source || page;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(page);
  }
  return [...groups.entries()].flatMap(([key, group]) => expandedFiles.has(key) ? group.map(page => [page]) : [group]);
}
function selectBlock(block, event, fromCheckbox = false) {
  const groups = blocks();
  const index = groups.findIndex(group => group[0].id === block[0].id);
  const anchor = groups.findIndex(group => group.some(page => page.id === selectionAnchor));
  if (event.shiftKey && anchor >= 0) {
    if (!event.ctrlKey && !event.metaKey) selection.clear();
    for (const group of groups.slice(Math.min(index, anchor), Math.max(index, anchor) + 1)) {
      for (const page of group) selection.add(page.id);
    }
  } else {
    const toggle = fromCheckbox || event.ctrlKey || event.metaKey;
    const remove = toggle && block.every(page => selection.has(page.id));
    if (!toggle) selection.clear();
    for (const page of block) {
      if (remove) selection.delete(page.id);
      else selection.add(page.id);
    }
    selectionAnchor = block[0].id;
  }
  refreshSelection();
}
function refreshSelection() {
  const groups = blocks();
  const selected = groups.filter(group => group.some(page => selection.has(page.id))).length;
  const complete = filesView ? groups.filter(group => group.every(page => selection.has(page.id))).length : 0;
  const master = $('master-selection');
  master.checked = pages.length > 0 && pages.every(page => selection.has(page.id));
  master.indeterminate = selected > 0 && !master.checked;
  master.disabled = !pages.length;
  $('clear-selection').disabled = !selected;
  document.body.classList.toggle('has-files', pages.length > 0);
  $('selection-count').textContent = filesView && expandedFiles.size
    ? [...selection].length + ' of ' + pages.length + ' pages selected'
    : filesView
    ? complete + ' of ' + groups.length + ' files selected' + (selected > complete ? ' · ' + (selected - complete) + ' partial' : '')
    : selection.size + ' of ' + groups.length + ' selected';
  $('document-count').textContent = mode === 'merge' && pages.length
    ? new Set(pages.map(page => page.source || page)).size + ' files · ' + pages.length + ' pages' : '';
  const byId = new Set([...selection].map(String));
  for (const card of $('pages').querySelectorAll(':scope > .thumb')) {
    const ids = card.dataset.pages.split(',');
    const count = ids.filter(id => byId.has(id)).length;
    const check = card.querySelector('input');
    check.checked = count === ids.length;
    check.indeterminate = count > 0 && !check.checked;
    card.classList.toggle('selected', count > 0);
  }
  groupSelected.disabled = selection.size < 2;
  splitAfter.disabled = !selection.size;
  extractSelected.disabled = !selection.size;
}
async function preview(page) {
  const dialog = document.createElement('dialog');
  const close = button('×', () => dialog.close());
  close.className = 'preview-close';
  close.setAttribute('aria-label', 'Close preview');
  const canvas = document.createElement('canvas');
  const save = button('Download Page as PDF', async () => {
    save.disabled = true;
    try {
      const bytes = await output([page], { removal: true });
      const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
      const link = document.createElement('a');
      link.href = url;
      const source = page.source?.name || firstName || 'untitled';
      const number = pages.indexOf(page) + 1;
      link.download = toolRefinements() ? 'page_' + fileStem(source) + '-' + number + '.pdf'
        : 'qdotpdf-page-' + number + '_' + fileStem(source) + '.pdf';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      message.textContent = error.name === 'AbortError' ? error.message : 'Download failed. ' + error.message;
    } finally {
      save.disabled = false;
    }
  });
  const message = document.createElement('small');
  message.setAttribute('role', 'status');
  save.disabled = true;
  dialog.className = 'pdf-preview';
  dialog.setAttribute('aria-label', 'Full-page preview');
  dialog.append(close, canvas, save, message);
  dialog.onclick = event => { if (event.target === dialog) dialog.close(); };
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
  try { await paint(page, canvas, 1000); save.disabled = false; }
  catch (error) { dialog.close(); status('Preview failed. ' + error.message); }
}
function scrollEditor() {
  $('editor').scrollIntoView({ block: 'nearest' });
}
// Only the Edit PDF entry-point opts in; other workspace tools keep their current rail.
const editPageRail = () => mode === 'workspace' && document.body.hasAttribute('data-editor-page-rail');
let editorRailDrag;
function editorRailThumb(id) {
  return $('pages').querySelector('[data-pages="' + id + '"] .thumbnail-preview');
}
function revealEditorRailPage(id) {
  if (continuousEditor && id != null) jumpContinuousPage(id);
  else if (id != null) scrollEditor();
}
function moveEditorRailPage(id, position) {
  if (!editPageRail() || busy || !$('inline-text').hidden) return;
  const from = pages.findIndex(page => page.id === id);
  const to = Math.max(0, Math.min(pages.length - 1, position));
  if (from < 0 || from === to) return;
  void task(async () => {
    const next = pages.slice();
    const [page] = next.splice(from, 1);
    next.splice(to, 0, page);
    // Keep the same page record, including its marks and source, when changing order.
    change(next);
    await render();
    revealEditorRailPage(active);
    focusAfterTask = editorRailThumb(id);
    $('editor-hint').textContent = 'Page moved to position ' + (to + 1) + '.';
  });
}
function editorPageDialog(name, parts) {
  const dialog = document.createElement('dialog');
  dialog.className = 'action-dialog edit-rail-dialog';
  const heading = document.createElement('h2');
  heading.textContent = name;
  dialog.setAttribute('aria-label', name);
  dialog.append(heading, ...parts(dialog));
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}
function deleteEditorRailPage(page) {
  if (!editPageRail() || busy || !$('inline-text').hidden) return;
  const index = pages.indexOf(page);
  if (index < 0) return;
  const remove = () => void task(async () => {
    if (pages[index]?.id !== page.id) return;
    const wasActive = active === page.id;
    removePages(new Set([page.id]));
    if (wasActive) {
      active = pages[Math.min(index, pages.length - 1)]?.id;
      selectedObject = -1;
    }
    await render();
    revealEditorRailPage(active);
    focusAfterTask = editorRailThumb(active) || $('undo');
    status('Deleted page ' + (index + 1) + '. Use Undo to restore it.', true);
  });
  if (!page.marks.length) { remove(); return; }
  editorPageDialog('Delete page ' + (index + 1) + '?', dialog => {
    const body = document.createElement('p');
    body.textContent = 'This page contains ' + page.marks.length + ' added ' +
      (page.marks.length === 1 ? 'object. It' : 'objects. They') +
      ' will be removed with the page. You can restore the page and its content with Undo.';
    const cancel = button('Cancel', () => dialog.close());
    cancel.autofocus = true;
    return [body, cancel, button('Delete Page', () => { dialog.close(); remove(); })];
  });
}
function editorRailControls(page, number, previewButton) {
  const wrapper = document.createElement('div');
  wrapper.className = 'edit-rail-actions';
  const direct = document.createElement('div');
  direct.className = 'edit-rail-direct';
  const available = () => editPageRail() && !busy && $('inline-text').hidden;
  const add = () => {
    if (!available()) return;
    void task(async () => {
      addBlank(page.id);
      selectedObject = -1;
      armed = false;
      await render();
      revealEditorRailPage(active);
      focusAfterTask = editorRailThumb(active);
      $('editor-hint').textContent = 'Blank page added.';
    });
  };
  const insert = () => {
    if (!available()) return;
    insertAfter = page.id;
    $('pick').click();
  };
  const remove = () => deleteEditorRailPage(page);
  const commands = [
    ['Add blank page after', 'blank', add], ['Insert PDF after', 'upload', insert], ['Delete page', 'delete', remove],
    ['Preview page', '', () => { if (available()) void preview(page); }]
  ];
  const nameFor = label => label + (label.endsWith('page') ? ' ' : ' page ') + number;
  for (const [label, image, handler] of commands) {
    const control = iconButton(nameFor(label), '', handler);
    control.innerHTML = image ? icon(image, 14) : '⌕';
    direct.append(control);
  }
  const menu = iconButton('Actions for page ' + number, '⋯', () => {
    if (!available()) return;
    editorPageDialog('Page ' + number + ' actions', dialog => {
      const entries = commands.map(([label, , action]) => button(nameFor(label), () => {
        dialog.close();
        action();
      }));
      const index = pages.findIndex(item => item.id === page.id);
      const up = button('Move page earlier', () => { dialog.close(); moveEditorRailPage(page.id, index - 1); });
      up.disabled = index <= 0;
      const down = button('Move page later', () => { dialog.close(); moveEditorRailPage(page.id, index + 1); });
      down.disabled = index >= pages.length - 1;
      return [...entries, up, down, button('Close', () => dialog.close())];
    });
  });
  menu.className = 'edit-rail-menu';
  menu.setAttribute('aria-haspopup', 'dialog');
  wrapper.append(direct, menu);
  previewButton.setAttribute('aria-keyshortcuts', 'Alt+ArrowUp Alt+ArrowDown');
  previewButton.title = 'Open page ' + number + '. Alt + Up or Down to move it.';
  previewButton.onkeydown = event => {
    if (!event.altKey || !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    const index = pages.findIndex(item => item.id === page.id);
    if (index >= 0) moveEditorRailPage(page.id, index + (event.key === 'ArrowUp' ? -1 : 1));
  };
  return wrapper;
}
function clearEditorRailMarker() {
  if (!editorRailDrag?.marker) return;
  editorRailDrag.marker.classList.remove('edit-rail-insert-before', 'edit-rail-insert-after');
  editorRailDrag.marker = null;
}
function clearEditorRailDrag() {
  if (!editorRailDrag) return;
  clearEditorRailMarker();
  editorRailDrag.card.classList.remove('edit-rail-dragging');
  editorRailDrag = undefined;
}
function beginEditorRailDrag(event, card, page) {
  if (busy || !$('inline-text').hidden || event.target.closest('.edit-rail-actions')) { event.preventDefault(); return; }
  clearEditorRailDrag();
  editorRailDrag = { id: page.id, card, marker: null, position: null };
  event.dataTransfer.effectAllowed = 'move';
  event.dataTransfer.setData('text/plain', String(page.id));
  event.dataTransfer.setDragImage(card, Math.floor(card.offsetWidth / 2), Math.floor(card.offsetHeight / 2));
  requestAnimationFrame(() => { if (editorRailDrag?.card === card) card.classList.add('edit-rail-dragging'); });
}
function markEditorRailDrop(event) {
  if (!editPageRail()) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = 'move';
  const all = [...$('pages').querySelectorAll(':scope > .thumb')];
  const candidate = event.target.closest('.thumb');
  const card = all.includes(candidate) ? candidate : all.at(-1);
  if (!card) return;
  const rect = card.getBoundingClientRect();
  const boundary = all.indexOf(card) + (event.clientY >= rect.top + rect.height / 2 ? 1 : 0);
  const source = pages.findIndex(page => page.id === editorRailDrag.id);
  const position = Math.max(0, Math.min(pages.length - 1, boundary - Number(source < boundary)));
  clearEditorRailMarker();
  editorRailDrag.position = position;
  if (source < 0 || source === position) return;
  const before = boundary < all.length;
  const marker = before ? all[boundary] : all.at(-1);
  marker.classList.add(before ? 'edit-rail-insert-before' : 'edit-rail-insert-after');
  editorRailDrag.marker = marker;
}
function createCard(block, number) {
  const first = block[0];
  const sourceKey = first.source || first;
  const expandedPage = filesView && expandedFiles.has(sourceKey);
  const fileCard = filesView && !expandedPage;
  const card = document.createElement('article');
  card.className = 'thumb';
  card.classList.toggle('current', mode === 'workspace' && first.id === active);
  card.dataset.pages = block.map(page => page.id).join(',');
  const sourceNumber = first.source?.number;
  if (sourceNumber) {
    const [hue, saturation] = sourceColors[(sourceNumber - 1) % sourceColors.length];
    card.classList.add('source-card');
    card.style.setProperty('--source-fill', 'hsl(' + hue + ' ' + saturation + '% 95%)');
    card.style.setProperty('--source-edge', 'hsl(' + hue + ' ' + saturation + '% 63%)');
    card.style.setProperty('--source-ink', 'hsl(' + hue + ' ' + saturation + '% 27%)');
  }
  card.draggable = mode !== 'workspace' || editPageRail();
  const label = document.createElement('label');
  const check = document.createElement('input');
  check.type = 'checkbox';
  check.checked = block.every(page => selection.has(page.id));
  check.indeterminate = !check.checked && block.some(page => selection.has(page.id));
  card.classList.toggle('selected', check.checked);
  check.onclick = event => selectBlock(block, event, true);
  card.onclick = event => {
    if (mode !== 'workspace' && !event.target.closest('button, input, label')) selectBlock(block, event);
  };
  const source = first.source?.name || 'Blank A4';
  const pageInFile = expandedPage ? pages.filter(page => (page.source || page) === sourceKey).indexOf(first) + 1 : 0;
  label.append(check, fileCard ? ' File ' + (expandedFiles.size ? sourceNumber ?? number : number) : expandedPage ? ' Page ' + pageInFile : ' Page ' + number);
  if (expandedPage) card.classList.add('expanded-page');
  if (fileCard) check.setAttribute('aria-label', 'Select ' + source);
  const open = button('', event => {
    if (mode !== 'workspace') {
      selectBlock(block, event);
      return;
    }
    task(async () => {
      $('inline-text').hidden = true;
      active = first.id;
      selectedObject = -1;
      armed = false;
      document.querySelector('.thumb.current')?.classList.remove('current');
      card.classList.add('current');
      await renderEditor(true);
      if (!continuousEditor) scrollEditor();
    });
  });
  open.className = 'thumbnail-preview';
  open.draggable = editPageRail();
  open.setAttribute('aria-label', mode === 'workspace' ? 'Open page ' + number
    : fileCard ? 'Select ' + source : 'Select page ' + number);
  const canvas = document.createElement('canvas');
  open.append(canvas);
  if (toolRefinements()) open.ondblclick = event => {
    event.preventDefault();
    if (!busy && !drag) void preview(first);
  };
  const caption = document.createElement('small');
  caption.className = 'file-caption';
  caption.textContent = source;
  caption.title = source;
  caption.tabIndex = 0;
  const captionWrap = document.createElement('div');
  captionWrap.className = 'file-name';
  captionWrap.dataset.name = source;
  captionWrap.append(caption);
  if (sourceNumber && mode !== 'workspace') {
    const badge = document.createElement('span');
    badge.className = 'source-badge';
    badge.textContent = 'F' + sourceNumber;
    badge.title = source;
    badge.setAttribute('aria-label', 'Source file ' + sourceNumber + ', ' + source);
    label.append(badge);
  }
  const actions = document.createElement('div');
  actions.className = 'card-actions';
  if ((!fileCard || mergeRefinements()) && !editPageRail()) actions.append(iconButton('Preview', '⌕', () => preview(first)));
  if (fileCard) actions.append(iconButton('Show pages of ' + source, '▤', () => task(async () => {
    expandedFiles.add(sourceKey);
    await render();
    $('pages').querySelector('[data-pages="' + first.id + '"]')?.scrollIntoView({ block: 'nearest' });
  })));
  if (expandedPage && first === pages.find(page => (page.source || page) === sourceKey)) {
    actions.append(iconButton('Hide pages of ' + source, '▣', () => task(async () => {
      expandedFiles.delete(sourceKey);
      await render();
      $('pages').querySelector('[data-pages^="' + first.id + '"]')?.scrollIntoView({ block: 'nearest' });
    })));
  }
  if (mode !== 'workspace') actions.append(iconButton('Rotate clockwise', '↻', () => task(async () => {
    const ids = new Set(block.map(page => page.id));
    change(pages.map(page => ids.has(page.id)
      ? { ...page, rotation: (page.rotation + 90) % 360 } : page));
    await render();
  })));
  if (mode === 'merge' || mode === 'organize') {
    actions.append(iconButton(mergeRefinements() ? 'Add Files After' : 'Add Pages After', '+', () => showAddPages(block.at(-1).id)));
  }
  if (mode !== 'workspace') actions.append(iconButton('Move to position', '⠿', () => choosePosition(block)),
    iconButton(fileCard ? 'Delete file' : 'Delete page', '×', () => task(async () => {
      removePages(new Set(block.map(page => page.id)));
      await render();
    })));
  if (fileCard) {
    const count = document.createElement('small');
    count.textContent = block.length + (block.length === 1 ? ' page' : ' pages');
    const positions = block.map(page => pages.indexOf(page) + 1);
    if (positions.at(-1) - positions[0] + 1 !== block.length) {
      count.title = 'Positions: ' + positions.join(', ');
      count.textContent += ' · interleaved';
    }
    card.append(label, open, captionWrap, count, actions);
  }
  if (!fileCard && mode === 'split') {
    const group = document.createElement('small');
    const index = [...new Set(pages.map(page => page.group))].indexOf(first.group);
    group.textContent = 'Output ' + (index + 1);
    card.dataset.group = String(index % 4);
    actions.append(button('Separate', () => task(async () => {
      change(pages.map(page => page === first ? { ...page, group: ++serial } : page));
      await render();
    })));
    card.append(label, open, captionWrap, group, actions);
  } else if (!fileCard) card.append(label, open, captionWrap, actions);
  if (editPageRail()) card.append(editorRailControls(first, number, open));
  card.ondragstart = event => {
    if (editPageRail()) { beginEditorRailDrag(event, card, first); return; }
    if (busy || mode === 'workspace') { event.preventDefault(); return; }
    const cards = [...$('pages').querySelectorAll(':scope > .thumb')];
    const picked = card.classList.contains('selected') ? cards.filter(item => item.classList.contains('selected')) : [];
    const group = picked.length > 1 ? picked : [card];
    drag = {
      card, cards, order: cards, index: cards.indexOf(card), group,
      held: group.indexOf(card),
      slots: cards.map(item => ({
        left: item.offsetLeft, x: item.offsetLeft + item.offsetWidth / 2,
        top: item.offsetTop, bottom: item.offsetTop + item.offsetHeight
      }))
    };
    event.dataTransfer.setData('text/plain', card.dataset.pages);
    event.dataTransfer.effectAllowed = 'move';
    const rect = card.getBoundingClientRect();
    if (group.length > 1) {
      // A small stack with a count, so it is clear that all the selected pages travel together.
      const ghost = card.cloneNode(true);
      const source = card.querySelectorAll('canvas');
      ghost.querySelectorAll('canvas').forEach((copy, i) => { copy.getContext('2d').drawImage(source[i], 0, 0); });
      const badge = document.createElement('span');
      badge.className = 'drag-count';
      badge.textContent = group.length + ' pages';
      ghost.classList.add('drag-ghost');
      ghost.style.cssText = 'position:fixed;left:-9999px;top:0;width:' + rect.width + 'px;pointer-events:none';
      ghost.append(badge);
      document.body.append(ghost);
      event.dataTransfer.setDragImage(ghost, event.clientX - rect.left, event.clientY - rect.top);
      setTimeout(() => ghost.remove(), 0);
    } else event.dataTransfer.setDragImage(card, event.clientX - rect.left, event.clientY - rect.top);
    requestAnimationFrame(() => { if (drag?.card === card) group.forEach(item => item.classList.add('dragging')); });
  };
  card.ondragend = () => { clearEditorRailDrag(); resetDrag(); };
  return { card, canvas, page: first };
}
function iconButton(label, icon, handler) {
  const control = button(icon, handler);
  control.setAttribute('aria-label', label);
  control.title = label;
  return control;
}
function resetDrag() {
  if (!drag) return;
  drag.card.classList.remove('dragging');
  for (const card of drag.cards) {
    card.classList.remove('dragging');
    card.classList.remove('drag-shift');
    card.style.removeProperty('translate');
  }
  drag = undefined;
}
$('pages').ondragover = event => {
  if (editorRailDrag) { markEditorRailDrop(event); return; }
  if (!drag) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = 'move';
  const grid = $('pages');
  const rect = grid.getBoundingClientRect();
  const x = event.clientX - rect.left;
  const y = event.clientY - rect.top;
  const distance = slot => {
    const vertical = Math.max(slot.top - y, y - slot.bottom, 0);
    return vertical * (rect.width + 1) + Math.abs(slot.x - x);
  };
  const index = drag.slots.reduce((best, slot, i) =>
    distance(slot) + 6 < distance(drag.slots[best]) ? i : best, drag.index);
  if (index === drag.index) return;
  const rest = drag.cards.filter(card => !drag.group.includes(card));
  const order = rest.slice();
  order.splice(Math.max(0, Math.min(rest.length, index - drag.held)), 0, ...drag.group);
  drag.order = order;
  drag.index = index;
  const destinations = new Map(order.map((card, i) => [card, drag.slots[i]]));
  drag.cards.forEach((card, i) => {
    const origin = drag.slots[i];
    const target = destinations.get(card);
    card.classList.toggle('drag-shift', !drag.group.includes(card));
    card.style.translate = (target.left - origin.left) + 'px ' + (target.top - origin.top) + 'px';
  });
};
$('pages').addEventListener('dragleave', event => {
  if (!editorRailDrag || $('pages').contains(event.relatedTarget)) return;
  clearEditorRailMarker();
  editorRailDrag.position = null;
});
$('pages').ondrop = event => {
  if (editorRailDrag) {
    if (!editPageRail()) { clearEditorRailDrag(); return; }
    event.preventDefault();
    // Some browsers emit dragleave before drop, so compute the insertion on the actual drop as well.
    markEditorRailDrop(event);
    const { id, position } = editorRailDrag;
    clearEditorRailDrag();
    if (position !== null) moveEditorRailPage(id, position);
    return;
  }
  if (!drag) return;
  event.preventDefault();
  const order = drag.order;
  const changed = order.some((card, index) => card !== drag.cards[index]);
  const byId = new Map(pages.map(page => [String(page.id), page]));
  const next = order.flatMap(card => card.dataset.pages.split(',').map(id => byId.get(id)));
  resetDrag();
  if (changed) {
    change(next);
    task(render);
  }
};
function choosePosition(block) {
  const order = blocks();
  const index = order.findIndex(group => group[0] === block[0]);
  const dialog = document.createElement('dialog');
  dialog.className = 'action-dialog';
  dialog.setAttribute('aria-label', 'Move to position');
  const label = document.createElement('label');
  const position = document.createElement('select');
  for (let i = 0; i < order.length; i++) position.add(new Option(String(i + 1), String(i)));
  position.value = String(index);
  label.append('New position ', position);
  dialog.append(label, button('Move', () => {
    dialog.close();
    const target = Number(position.value);
    if (target === index) return;
    order.splice(index, 1);
    order.splice(target, 0, block);
    change(order.flat());
    task(async () => {
      await render();
      focusAfterTask = $('pages').querySelector('[data-pages="' +
        block.map(page => page.id).join(',') + '"] [aria-label="Move to position"]');
      status('Moved to position ' + (target + 1) + '.');
    });
  }), button('Cancel', () => dialog.close()));
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
}
function removePages(ids) {
  change(pages.filter(page => !ids.has(page.id)));
  selection.clear();
  armed = false;
}
const blankPagesButton = $('remove-blank-pages');
if (blankPagesButton) blankPagesButton.onclick = () => task(async () => {
  if (mode !== 'delete' || pages.length < 2) return;
  const { reviewBlankPages } = await import('./blank-pages-review.js?v=1');
  const ids = await reviewBlankPages({ pages, paint, ops: pdfjs.OPS });
  focusAfterTask = hiddenActions.contains(blankPagesButton)
    ? overflow.querySelector('summary') : blankPagesButton;
  if (!ids?.size) return;
  // The regular Delete workflow creates a download and records Undo history.
  if (pages.every(page => ids.has(page.id))) throw Error('At least one page must remain.');
  await runJob(ids);
});
const splitActions = document.createElement('div');
splitActions.className = 'bar';
const groupSelected = button('Group selected pages', () => task(async () => {
  requireSelection();
  const group = ++serial;
  change(pages.map(page => selection.has(page.id) ? { ...page, group } : page));
  await render();
}));
const splitAfter = button('Split after selected pages', () => task(async () => {
  requireSelection();
  let group = ++serial;
  change(pages.map(page => {
    const next = { ...page, group };
    if (selection.has(page.id)) group = ++serial;
    return next;
  }));
  await render();
}));
splitActions.append(groupSelected, splitAfter);
$('groups').append(splitActions);
const extractSelected = button('Extract selected pages', () => task(async () => {
  requireSelection();
  results = await generate(selectedPages(), false, 'extracted');
  showResults();
  status('Selected pages are ready to download.');
}));
$('groups').append(extractSelected);
function alreadyAtStart() {
  if (!startingPages || pages === startingPages.pages) return true;
  return toolRefinements() && pages.length === startingPages.pages.length
    && pages.every((page, i) => page === startingPages.pages[i]);
}
function refreshControls() {
  syncWorkLayout();
  document.body.classList.toggle('multiple-sources', sourceCount > 1);
  $('undo').disabled = !past.length;
  $('redo').disabled = !future.length;
  $('reset').disabled = alreadyAtStart();
  $('run').disabled = !pages.length;
  if (refined && mode === 'workspace') {
    if ($('run').dataset.label !== 'finish') {
      $('run').innerHTML = icon('check', 16) + '<span>Finish &amp; Download</span>';
      $('run').dataset.label = 'finish';
      $('run').title = 'Finish editing and go to the download page';
    }
  } else {
    $('run').textContent = tools[mode][2] || tools[mode][0];
    delete $('run').dataset.label;
  }
  $('switch-tool').hidden = mode !== 'workspace' && mode !== 'organize';
  const destination = mode === 'workspace' ? 'Organize PDF' : 'Edit PDF';
  if (refined && mode === 'workspace') {
    if ($('switch-tool').dataset.label !== 'icon') {
      $('switch-tool').innerHTML = icon('organize', 18);
      $('switch-tool').dataset.label = 'icon';
      $('switch-tool').dataset.tip = 'Open in Organize PDF';
    }
  } else {
    $('switch-tool').textContent = destination + ' →';
    delete $('switch-tool').dataset.label;
    delete $('switch-tool').dataset.tip;
  }
  if ($('switch-tool').dataset.tip) $('switch-tool').removeAttribute('title');
  else $('switch-tool').title = 'Open in ' + destination;
  $('switch-tool').setAttribute('aria-label', 'Open in ' + destination);
  $('merge-views').hidden = mode !== 'merge';
  $('page-heading').hidden = mode !== 'merge';
  $('selection-bar').hidden = mode === 'workspace' || !pages.length;
  $('files-view').setAttribute('aria-pressed', filesView);
  $('pages-view').setAttribute('aria-pressed', !filesView);
  $('list-view').setAttribute('aria-pressed', listView);
  $('thumbnails-view').setAttribute('aria-pressed', !listView);
  $('pages').classList.toggle('list-view', listView && mode !== 'workspace');
  $('pages').classList.toggle('files-view', filesView);
  const actionsByTool = {
    merge: ['blank', 'left', 'right', 'remove', 'dup'],
    organize: ['add-pages', 'blank', 'left', 'right', 'remove', 'dup'],
    rotate: ['add-pages', 'left', 'right'],
    extract: ['add-pages'],
    delete: ['add-pages', 'remove'],
    blank: ['add-pages', 'blank'],
    workspace: pages.length ? [] : ['add-pages']
  };
  const jobActions = ['add-pages', 'blank', 'left', 'right', 'remove', 'dup'];
  for (const id of jobActions) {
    $(id).hidden = toolRefinements() ? !(actionsByTool[mode] ?? jobActions).includes(id)
      : mode === 'workspace' && (id !== 'add-pages' || pages.length > 0);
  }
  const blankReview = $('remove-blank-pages');
  if (blankReview) {
    blankReview.hidden = mode !== 'delete' || pages.length < 2;
    blankReview.disabled = pages.length < 2;
  }
  $('merge-start-over')?.toggleAttribute('hidden', !toolRefinements() || !pages.length || mode === 'workspace');
  $('editor-start-over')?.toggleAttribute('hidden', !toolRefinements() || !pages.length || mode !== 'workspace');
  $('hint').textContent = !pages.length ? 'No pages. Add a PDF or a blank page to start, or undo the last change.'
    : mode === 'split' ? 'Select thumbnails to group pages or split after them. Drag pages to change output order.'
    : filesView ? 'Drag files to move them as groups. Moving a file gathers its pages together. Open a file to see its pages.'
    : mode === 'workspace' ? '' : 'Drag pages to reorder, or use Move to position.';
  $('hint').hidden = mode === 'workspace' && pages.length > 0;
  splitActions.hidden = mode !== 'split' || !pages.length;
  extractSelected.hidden = mode !== 'organize' || !pages.length;
  refreshSelection();
  fitToolbar();
}
async function render() {
  $('inline-text').hidden = true;
  ++previewGeneration;
  refreshControls();
  if (mode === 'workspace' && !pages.some(page => page.id === active)) active = pages[0]?.id;
  const groups = blocks();
  const cards = groups.map((block, index) => createCard(block, index + 1));
  const elements = cards.map(item => item.card);
  if (toolRefinements() && pages.length) elements.push(addMoreFilesTile());
  $('pages').replaceChildren(...elements);
  refreshSelection();
  let failures = 0;
  if (mode === 'workspace' && cards.length) {
    toolProgress('Reading the first visible page…', 0, cards.length);
    await stageYield();
    await renderEditor();
  }
  // Paint the editor's active page before its thumbnail backlog; batch the rail
  // afterwards so the browser can report and draw each phase while staying responsive.
  const batch = 4;
  const paintCard = async ({ page, card, canvas }) => {
    try {
      if (!thumbnails.has(page)) {
        const thumbnail = document.createElement('canvas');
        await paint(page, thumbnail, 180);
        thumbnails.set(page, thumbnail);
      }
      const thumbnail = thumbnails.get(page);
      canvas.width = thumbnail.width;
      canvas.height = thumbnail.height;
      canvas.closest('.thumbnail-preview')?.style.setProperty('--ar', thumbnail.width + ' / ' + thumbnail.height);
      canvas.getContext('2d').drawImage(thumbnail, 0, 0);
    } catch {
      card.classList.add('preview-error');
      failures++;
    }
    canvas.closest('.thumbnail-preview')?.classList.remove('preview-pending');
  };
  // Stage 1.37 (Edit PDF): editing starts as soon as the first page shows. The page list fills in
  // behind it, with a small note in the corner, so a big file never locks the page.
  if (refined && mode === 'workspace' && cards.length) {
    const ready = cards.filter(item => thumbnails.has(item.page));
    for (const item of ready) await paintCard(item);
    const waiting = cards.filter(item => !thumbnails.has(item.page));
    const generation = previewGeneration;
    if (waiting.length) {
      for (const item of waiting) item.canvas.closest('.thumbnail-preview')?.classList.add('preview-pending');
      void fillPreviews(waiting, generation, paintCard, cards.length, ready.length);
    } else backgroundNote();
    return;
  }
  backgroundNote();
  lazyPreviews?.disconnect(); lazyPreviews = undefined;
  // Stage 1.40: page tools (Merge, Organize, Rotate, Delete, Extract, Add blank) draw the first screen of
  // previews now and the rest only as they scroll into view, so big files never lock the page.
  // A page that takes too long to draw, such as a big technical drawing, says “Loading…” until its picture is there and never holds up the others.
  const timed = item => Promise.race([paintCard(item), new Promise(resolve => setTimeout(() => {
    if (!thumbnails.has(item.page) && !item.card.classList.contains('preview-error')) item.canvas.closest('.thumbnail-preview')?.classList.add('preview-pending');
    resolve();
  }, 8000))]);
  let lazy = mode !== 'workspace' && cards.length > 24, stopped = false;
  const now = lazy ? cards.filter((item, index) => index < 24 || thumbnails.has(item.page)) : cards;
  const drawn = new Set();
  for (let offset = 0; offset < now.length && !stopped; offset += batch) {
    const job = toolProgress('Reading page ' + (offset + 1) + ' of ' + (lazy ? cards.length : now.length) + '…', offset, now.length);
    // Cancel stops drawing previews here; the files stay loaded and the rest draw as they scroll into view.
    if (mode !== 'workspace') job?.cancelWith(() => { stopped = true; });
    await stageYield();
    if (stopped) break;
    const slice = now.slice(offset, offset + batch);
    await Promise.all(slice.map(timed));
    slice.forEach(item => drawn.add(item));
  }
  if (stopped) { lazy = true; status('Page previews paused. The rest appear as you scroll; your files are still loaded.'); }
  if (lazy) {
    const waiting = new Map(cards.filter(item => !drawn.has(item)).map(item => [item.card, item]));
    for (const item of waiting.values()) item.canvas.closest('.thumbnail-preview')?.classList.add('preview-pending');
    const queue = [];
    let running = 0;
    const generation = ++previewGeneration;
    const pump = () => {
      while (running < 2 && queue.length) {
        const item = queue.shift();
        if (generation !== previewGeneration || !item.card.isConnected) continue;
        running++;
        timed(item).finally(() => { running--; pump(); });
      }
    };
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const item = waiting.get(entry.target);
        if (!item) continue;
        waiting.delete(entry.target); observer.unobserve(entry.target); queue.push(item);
      }
      pump();
    }, { rootMargin: '600px 0px' });
    for (const card of waiting.keys()) observer.observe(card);
    lazyPreviews = observer;
  }
  if (mode !== 'workspace' || !cards.length) await renderEditor();
  if (failures) status(failures + ' thumbnails could not be rendered.');
}
// (previewGeneration and previewNote are declared near the top.)
let lazyPreviews;
// The corner note for page previews still loading. With no arguments it is removed.
function backgroundNote(done, total) {
  if (done === undefined || done >= total) { previewNote?.remove(); previewNote = undefined; return; }
  if (!previewNote) {
    previewNote = document.createElement('section');
    previewNote.className = 'preview-loading-note';
    previewNote.setAttribute('aria-label', 'Page previews loading');
    previewNote.innerHTML = '<strong>Loading page previews</strong><p role="status"><span></span> <b>You can start editing now.</b></p><progress></progress>';
    document.body.append(previewNote);
  }
  previewNote.querySelector('span').textContent = 'Page ' + Math.max(1, done) + ' of ' + total + '.';
  const bar = previewNote.querySelector('progress');
  bar.max = total; bar.value = done;
}
async function fillPreviews(waiting, generation, paintCard, total, start) {
  let done = start;
  // Only show the note when the wait is long enough to notice.
  const showNote = waiting.length > 8;
  for (let offset = 0; offset < waiting.length; offset += 4) {
    if (generation !== previewGeneration) return;
    if (showNote) backgroundNote(done, total);
    await new Promise(resolve => setTimeout(resolve, 0));
    if (generation !== previewGeneration) return;
    await Promise.all(waiting.slice(offset, offset + 4).map(paintCard));
    done += Math.min(4, waiting.length - offset);
  }
  if (generation === previewGeneration) backgroundNote();
}
function action(id, handler) {
  $(id).onclick = () => task(async () => {
    await handler();
    await render();
  });
}
$('pick').onchange = event => {
  const files = [...event.target.files];
  const after = insertAfter;
  insertAfter = undefined;
  event.target.value = '';
  if (files.length) task(() => add(files, after));
};
$('pick').addEventListener('cancel', () => { insertAfter = undefined; });
$('pick').closest('label').addEventListener('click', event => {
  if (event.target !== $('pick')) insertAfter = undefined;
});
$('add-pages').onclick = () => showAddPages();

function setupMergeDrop(zone, activeLabel) {
  const label = zone.querySelector('[data-merge-drop-label]') ?? zone.querySelector('.qdot-drop-title, .merge-drop-title, :scope > p');
  if (!label) return;
  const restingLabel = label.textContent;
  const isFileDrag = event => Array.from(event.dataTransfer?.types ?? []).includes('Files');
  const highlight = enabled => {
    zone.classList.toggle('merge-drop-active', enabled);
    label.textContent = enabled ? activeLabel : restingLabel;
  };
  zone.addEventListener('dragover', event => {
    if (!toolRefinements() || busy || !isFileDrag(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    highlight(true);
  });
  zone.addEventListener('dragleave', event => {
    if (!event.relatedTarget || !zone.contains(event.relatedTarget)) highlight(false);
  });
  zone.addEventListener('drop', event => {
    if (isFileDrag(event)) highlight(false);
    // The existing work area owns the file loading; let this event bubble to it.
  });
}

function addMoreFilesTile() {
  const tile = button('', () => {
    insertAfter = undefined;
    $('pick').click();
  });
  tile.className = 'merge-add-tile';
  tile.innerHTML = '<svg viewBox="0 0 48 48" fill="none" aria-hidden="true"><path d="M31 15h-7V8M31 15l-7-7H11a3 3 0 0 0-3 3v25a3 3 0 0 0 3 3h13M31 15v7M6 15H5a3 3 0 0 0-3 3v21a4 4 0 0 0 4 4h17" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/><circle cx="34" cy="32" r="10" fill="var(--surface)" stroke="currentColor" stroke-width="2.4"/><path d="M34 27v10M29 32h10" stroke="#ed9100" stroke-width="2.8" stroke-linecap="round"/></svg><strong data-merge-drop-label>Add More Files</strong><small>Click or drop PDFs</small>';
  setupMergeDrop(tile, 'Drop PDFs here');
  return tile;
}
if (toolRefinements()) {
  const drop = $('drop');
  const label = drop.querySelector('.qdot-drop-title') ?? drop.querySelector('[data-merge-drop-label], .merge-drop-title') ?? drop.querySelector(':scope > p');
  drop.querySelectorAll('[data-merge-drop-label]').forEach(old => old.removeAttribute('data-merge-drop-label'));
  label?.setAttribute('data-merge-drop-label', '');
  setupMergeDrop(drop, 'Drop PDFs here');
}
$('work').ondragover = event => {
  if (event.dataTransfer.types.includes('Files')) event.preventDefault();
};
$('work').ondrop = event => {
  if (!event.dataTransfer.files.length) return;
  event.preventDefault();
  task(() => add([...event.dataTransfer.files]));
};
$('zoom').oninput = event => {
  const grid = $('pages'), slider = event.target, size = Number(slider.value);
  grid.style.setProperty('--thumb', size + 'px');
  const delta = (size - Number(slider.defaultValue)) * .28;
  const listWidth = Math.round(Math.max(28, 50 + delta - (matchMedia('(max-width: 545px)').matches ? 12 : 0)));
  grid.style.setProperty('--qdot-list-thumb', listWidth + 'px');
  grid.style.setProperty('--qdot-list-thumb-height', Math.round(Math.max(40, 58 + delta)) + 'px');
};
$('zoom').setAttribute('aria-label', 'Thumbnail zoom');
$('zoom').setAttribute('aria-controls', 'pages');
action('files-view', () => { filesView = true; expandedFiles.clear(); });
action('pages-view', () => { filesView = false; });
action('list-view', () => { listView = true; });
action('thumbnails-view', () => { listView = false; });
$('master-selection').onchange = event => {
  selection = new Set(event.target.checked ? pages.map(page => page.id) : []);
  selectionAnchor = undefined;
  refreshSelection();
};
$('clear-selection').onclick = () => {
  selection.clear();
  selectionAnchor = undefined;
  refreshSelection();
};
for (const [id, angle] of [['left', 270], ['right', 90]]) {
  action(id, () => {
    requireSelection();
    change(pages.map(page => selection.has(page.id)
      ? { ...page, rotation: (page.rotation + angle) % 360 } : page));
  });
}
action('dup', () => {
  requireSelection();
  change(pages.flatMap(page => selection.has(page.id) ? [page, { ...page, id: ++serial }] : [page]));
});
action('remove', () => { requireSelection(); removePages(selection); });
action('blank', () => {
  addBlank(pages.findLast(page => selection.has(page.id) || page.id === active)?.id);
});
action('reset', async () => {
  if (alreadyAtStart()) return;
  const added = pages.some(page => !startingPages.pages.some(original => original.id === page.id));
  const message = 'Restore the original page order, rotation, and content?'
    + (toolRefinements() ? ' Your loaded PDF files will be kept.'
      : added ? ' Pages added after the initial load will be removed.' : '')
    + ' You can undo this reset.';
  if (refined ? !(await askToConfirm({ title: 'Reset all changes?',
    message: 'This removes every edit you made and restores the original pages. You can still press Undo straight after.',
    confirm: 'Yes, reset' })) : !confirm(message)) return;
  change(startingPages.pages);
  ({ firstName, active } = startingPages);
  selection.clear();
  armed = false;
  status('Job reset. Undo is available.');
});
action('undo', () => {
  if (!past.length) return;
  future.push(snapshot());
  restore(past.pop());
  armed = false;
});
action('redo', () => {
  if (!future.length) return;
  past.push(snapshot());
  restore(future.pop());
  armed = false;
});
let modeReady = false;
function setMode(next) {
  const changed = modeReady && next !== mode;
  modeReady = true;
  mode = next;
  document.body.dataset.mode = next;
  if (changed) {
    document.querySelector('h1').textContent = tools[next][0];
    document.title = tools[next][0] + ' | QdotPDF';
  }
  filesView = next === 'merge';
  selectedObject = -1;
  editTool = 'select';
  armed = false;
  editorFields();
}
action('switch-tool', async () => {
  // Stage 1.37: "Edit PDF →" from another tool opens the real Edit PDF page with this document, not an older built-in editor.
  if (mode !== 'workspace' && !refined && pages.length) {
    const [file] = await generate(pages, false);
    await sendToTool(file, 'edit-pdf.html');
    return;
  }
  setMode(mode === 'workspace' ? 'organize' : 'workspace');
  status('Working with the same document.');
});

const paper = $('paper');
const paperFrame = paper.closest('.paper-wrap');
const textLayer = document.createElement('div');
textLayer.className = 'existing-text-targets';
paper.after(textLayer);
function positionTextTargets() {
  if (!viewport || !paper.clientWidth) return;
  for (const control of textLayer.children) {
    const box = runBox(control.run, viewport, 1);
    control.style.left = box.left / viewport.width * 100 + '%';
    control.style.top = box.top / viewport.height * 100 + '%';
    control.style.width = Math.max(1, box.right - box.left) / viewport.width * 100 + '%';
    control.style.height = Math.max(1, box.bottom - box.top) / viewport.height * 100 + '%';
  }
}
async function correctLetters(source, index) {
  if (!source.doc) return null;
  const bytes = await correctedPage(PDFLib, source.doc, index);
  return bytes && pdfView(bytes);
}
function pageRuns(page) {
  if (!runCache.has(page.source)) runCache.set(page.source, new Map());
  const cache = runCache.get(page.source);
  const key = page.index + ':' + page.rotation;
  if (!cache.has(key)) cache.set(key, readRuns(page.source, page.index, page.rotation, correctLetters));
  return cache.get(key);
}
/** Lines of the page that were already replaced, moved or removed (a moved paragraph takes several lines). */
const replacedText = page => new Set(page.marks.flatMap(mark => mark.fromAll || mark.from || []));
const textTools = () => editTool === 'existing-text' || editTool === 'text';
async function updateTextTargets() {
  textLayer.replaceChildren();
  textLayer.dataset.mode = editTool;
  if (!textTools()) return;
  const page = activePage();
  if (!page?.source) {
    if (editTool === 'existing-text') $('editor-hint').textContent = 'This is a blank page. Use Add Text to write on it.';
    return;
  }
  try {
    const runs = await pageRuns(page);
    if (activePage() !== page || mode !== 'workspace' || !textTools()) return;
    textLayer.replaceChildren();
    const replaced = replacedText(page);
    for (const run of runs) {
      if (replaced.has(run.key)) continue;
      const control = button('', () => editRun(page, run));
      control.run = run;
      control.title = 'Edit “' + run.text + '”';
      control.setAttribute('aria-label', control.title);
      textLayer.append(control);
    }
    if (editTool === 'existing-text') $('editor-hint').textContent = runs.length
      ? 'Click any text on the page to change it. Each click edits one line.'
      : 'No selectable text on this page. Scanned pages need OCR first.';
    positionTextTargets();
  } catch {
    if (activePage() === page && editTool === 'existing-text') $('editor-hint').textContent = 'The text on this page could not be read.';
  }
}
// Stage 1.51: our Arabic letters can be wider than the PDF's own, so a line starts at the size that keeps its width.
async function arabicSize(run, size) {
  try {
    const width = await validateText(run.text, size, fontNameFor(FONT_FAMILIES.includes(run.family) ? run.family : 'Helvetica', run.style));
    return width > run.width ? Math.max(0.8 * size, Math.floor(size * run.width / width * 10) / 10) : size;
  } catch { return size; }
}
// Cover the original line with its own background colour and write the new text in its place.
async function editRun(page, run) {
  const full = Math.round(run.size * 10) / 10;
  const size = refined && hasRtl(run.text) ? await arabicSize(run, full) : full;
  if (activePage() !== page || busy) return;
  const box = runBox(run, viewport, 1);
  const scale = paper.clientWidth / viewport.width;
  // Stage 1.27b: the line's font, size and colour show in the top bar and can be changed there.
  const sampled = refined ? sampleColors(paper, viewport, run) : undefined;
  const format = refined ? { type: 'text', size, color: sampled.ink,
    fontFamily: FONT_FAMILIES.includes(run.family) ? run.family : 'Helvetica', fontStyle: run.style || 'regular' } : undefined;
  inlineRun = refined ? { page, run, ink: sampled.ink } : undefined;
  openInline({
    left: box.left * scale, top: box.top * scale, width: (box.right - box.left) * scale,
    height: (box.bottom - box.top) * scale, value: run.broken ? '' : run.text, title: 'Replace', format,
    locate: format ? () => ({ left: box.left * scale, top: box.top * scale, width: (box.right - box.left) * scale }) : undefined,
    handler: async (value, style) => {
      const current = pages.find(item => item.id === page.id);
      if (!current) return;
      const { bg, ink } = sampleColors(paper, viewport, run);
      const cover = coverFor(run);
      const marks = [...current.marks, {
        type: 'whiteout', x: cover.x, y: cover.y, width: cover.width, size: cover.height,
        rotation: current.rotation, color: bg, from: run.key,
        removeText: { x: run.x, y: run.y, width: run.width, size: run.size, rotation: run.rotation }
      }];
      let wrapped = false;
      if (value.trim()) {
        const mark = {
          type: 'text', x: run.x, y: run.y, size, rotation: current.rotation,
          color: ink, text: value, fontFamily: run.family, fontStyle: run.style, from: run.key
        };
        if (style && format) {
          // Only what the person changed in the top bar is applied, so an untouched line keeps its own font.
          for (const key of ['size', 'fontFamily', 'fontStyle', 'underline', 'strike']) {
            if (style[key] !== undefined && style[key] !== format[key]) mark[key] = style[key];
          }
          if (style.color && style.color.some((channel, i) => channel !== format.color[i])) mark.color = style.color;
          const spans = rebase(style.spans, style, value, mark);
          if (spans) mark.spans = spans;
        }
        mark.textWidth = await validateText(value, mark.size, objectFont(mark), mark);
        const { boxWidth } = objectEditor.fit(mark);
        if (boxWidth) mark.boxWidth = boxWidth;
        if (isRtlLine(value)) shiftAlong(mark, run.width - shownWidth(mark)); // Stage 1.51: Arabic keeps its right edge
        marks.push(mark);
        wrapped = Boolean(boxWidth);
      }
      change(pages.map(item => item === current ? { ...current, marks } : item));
      selectedObject = marks.length - 1;
      chooseEditTool('select');
      $('editor-hint').textContent = wrapped ? 'Text replaced. It now takes more than one line, so check that it does not cover the line below.'
        : value.trim() ? 'Text replaced. Double-click it to edit again.' : 'Text removed.';
      await render();
    }
  });
  if (run.broken) readBrokenLine(page, run);
  else if (run.unsure) {
    textError.classList.add('line-read-note');
    textError.textContent = 'This PDF doesn’t store all of this line’s letters correctly. Please check the words before saving.';
  }
}
// Stage 1.44: this PDF stores wrong letters for the line, so its words are read from the page picture.
async function readBrokenLine(page, run) {
  const stillOpen = () => !inlineText.hidden && inlineTitle === 'Replace' && (!inlineRun || inlineRun.run === run);
  const CHECK = 'This PDF doesn’t store its letters correctly, so this line was read from the page. Please check it before saving.';
  textError.classList.add('line-read-note');
  textError.textContent = 'This PDF doesn’t store this line’s letters correctly. Reading it from the page…';
  let text = '';
  try {
    const pdfPage = await page.source.pdf.getPage(page.index + 1);
    text = await readLineFromPage(pdfPage, run, page.rotation);
  } catch { text = ''; }
  if (!stillOpen()) return;
  if (text && !textEntry.value.trim()) {
    textEntry.value = text;
    autosize();
    textError.textContent = CHECK;
  } else if (!text) {
    textError.textContent = 'This PDF doesn’t store this line’s letters correctly, and the line could not be read. Type the new text.';
  } else textError.textContent = CHECK;
  textEntry.focus?.();
}
/** Moves a text object along its own writing direction. */
function shiftAlong(mark, distance) {
  const turn = (mark.rotation || 0) * Math.PI / 180;
  mark.x += distance * Math.cos(turn);
  mark.y += distance * Math.sin(turn);
}
function editAddedText(index) {
  const page = activePage();
  const mark = page?.marks[index];
  if (!mark || mark.locked) return;
  const { x, y, scale, width, height } = objectEditor.geometry(mark);
  // While typing, a box that wraps keeps its width; letters made larger or smaller wrap again inside it.
  const box = wraps(mark) ? () => mark.boxWidth * (mark.textScaleX || 1) : undefined;
  openInline({ box,
    left: x, top: mark.type === 'text' ? y - mark.size * scale * 0.95 : y - height, width, value: mark.text, title: 'Apply',
    format: mark,
    locate: () => {
      const item = $('object-layer').children[index];
      if (!item?.classList.contains('edit-object') || activePage()?.marks[index] !== mark) return;
      const box = item.getBoundingClientRect(), sheet = paper.getBoundingClientRect();
      return { left: box.left - sheet.left, top: box.top - sheet.top, width: box.width };
    },
    handler: async (value, style) => {
      const text = mark.type === 'stamp' ? value.replace(/\s*\n\s*/g, ' ').trim() : value;
      const formatted = { ...mark, ...style, text };
      if (mark.type !== 'text') delete formatted.spans;
      formatted.textWidth = await validateText(text, formatted.size, objectFont(formatted), formatted);
      const { boxWidth } = objectEditor.fit(formatted);
      if (boxWidth) formatted.boxWidth = boxWidth;
      const current = activePage();
      if (!current || current.marks[index] !== mark) return;
      if (mark.type === 'text' && isRtlLine(text)) shiftAlong(formatted, objectEditor.geometry(mark).width / scale - shownWidth(formatted) * (mark.textScaleX || 1));
      change(pages.map(item => item === current
        ? { ...current, marks: current.marks.map((entry, i) => i === index ? formatted : entry) } : item));
      if (style && style.color.some((channel, i) => channel !== mark.color[i])) {
        document.dispatchEvent(new CustomEvent('qdot-style', { detail: { type: mark.type, color: style.color } }));
      }
      if (style && mark.type === 'text' && TEXT_KEYS.some(key => (style[key] ?? false) !== (mark[key] ?? false))) rememberDocText(style);
      selectedObject = index;
      await render();
      if (refined) $('editor-hint').textContent = 'Text changed. Double-click it to edit again.';
      warnLow();
      focusAfterTask = $('object-layer').children[index];
    }
  });
}
const documentScroll = paper.closest('.document-scroll');
const continuousEditor = document.body.hasAttribute('data-continuous-editor');
let continuousPages = new Map();
let continuousActiveId;
let scrollTimer;
let continuousJumpTop;
let previewFrame;
let previewQueue = Promise.resolve();

function editorPageSize(page) {
  const original = page.source?.doc.getPage(page.index);
  const media = original?.getMediaBox() ?? { x: 0, y: 0, width: 595.28, height: 841.89 };
  const crop = original?.getCropBox() ?? media;
  let width = Math.min(media.x + media.width, crop.x + crop.width) - Math.max(media.x, crop.x);
  let height = Math.min(media.y + media.height, crop.y + crop.height) - Math.max(media.y, crop.y);
  if (!(width > 0 && height > 0)) ({ width, height } = media);
  return Math.abs(page.rotation % 180) === 90 ? [height, width] : [width, height];
}

function continuousWidth(width, height) {
  const zoom = $('page-zoom').value;
  const available = Math.min(1150, Math.max(100, documentScroll.clientWidth - 36));
  return zoom === 'fit' ? available : zoom === 'fit-page'
    ? Math.min(available, Math.max(85, documentScroll.clientHeight - 32) * width / height)
    : width * Number(zoom) * 96 / 72;
}

function syncContinuousPages(current) {
  if (!continuousEditor) return;
  const old = [...continuousPages.values()];
  const sameOrder = old.length === pages.length && pages.every((page, i) => old[i].page.id === page.id);
  if (!sameOrder) {
    const previousScroll = documentScroll.scrollTop;
    const next = new Map();
    const fragment = document.createDocumentFragment();
    for (const [index, page] of pages.entries()) {
      const slot = document.createElement('section');
      slot.className = 'continuous-page';
      slot.setAttribute('aria-label', 'PDF page ' + (index + 1));
      const preview = document.createElement('canvas');
      preview.width = preview.height = 0;
      preview.className = 'continuous-preview';
      preview.setAttribute('aria-hidden', 'true');
      slot.append(preview);
      slot.onclick = event => {
        if (event.target !== preview && event.target !== slot) return;
        if (active !== page.id) openContinuousPage(page.id);
      };
      next.set(page.id, { slot, preview, page });
      fragment.append(slot);
    }
    next.get(current.id).slot.append(paperFrame);
    documentScroll.replaceChildren(fragment);
    continuousPages = next;
    layoutContinuousPages();
    documentScroll.scrollTop = previousScroll;
  } else {
    for (const page of pages) {
      const entry = continuousPages.get(page.id);
      if (entry.page !== page) {
        entry.page = page;
        entry.rendered = null;
      }
    }
    continuousPages.get(current.id).slot.append(paperFrame);
  }
  for (const [id, entry] of continuousPages) {
    entry.slot.toggleAttribute('data-current-page', id === current.id);
  }
  layoutContinuousPages();
  scheduleContinuousPreviews();
}

function layoutContinuousPages() {
  if (!continuousEditor || !documentScroll.clientWidth) return;
  for (const entry of continuousPages.values()) {
    const page = entry.page;
    const [width, height] = editorPageSize(page);
    entry.slot.style.width = continuousWidth(width, height) + 'px';
    entry.slot.style.aspectRatio = width + ' / ' + height;
  }
}

function nearestContinuousPage(x) {
  let lo = 0, hi = documentScroll.children.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (documentScroll.children[mid].getBoundingClientRect().bottom < x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function scheduleContinuousPreviews() {
  if (!continuousEditor) return;
  cancelAnimationFrame(previewFrame);
  previewFrame = requestAnimationFrame(() => {
    if (mode !== 'workspace' || $('editor').hidden || !documentScroll.clientHeight) return;
    const rect = documentScroll.getBoundingClientRect();
    const near = new Set();
    const slots = documentScroll.children;
    for (let i = nearestContinuousPage(rect.top - rect.height); i < slots.length; i++) {
      if (slots[i].getBoundingClientRect().top > rect.bottom + rect.height) break;
      near.add(slots[i]);
    }
    for (const [id, entry] of continuousPages) {
      entry.near = near.has(entry.slot);
      if (!entry.near) {
        if (entry.rendered) { entry.preview.width = 0; entry.preview.height = 0; entry.rendered = null; }
        continue;
      }
      if (id === active || entry.rendered === entry.page || entry.queued) continue;
      const model = entry.page;
      const thumb = thumbnails.get(model);
      if (thumb && !entry.preview.width) {
        entry.preview.width = thumb.width;
        entry.preview.height = thumb.height;
        entry.preview.getContext('2d').drawImage(thumb, 0, 0);
      }
      entry.queued = true;
      previewQueue = previewQueue.then(async () => {
        try {
          if (!entry.near || entry.page !== model || id === active || !entry.slot.isConnected) return;
          const canvas = document.createElement('canvas');
          await paint(model, canvas, Math.max(360, Math.min(1100, entry.slot.clientWidth)));
          if (!entry.near || entry.page !== model || id === active || !entry.slot.isConnected) return;
          entry.preview.width = canvas.width;
          entry.preview.height = canvas.height;
          entry.preview.getContext('2d').drawImage(canvas, 0, 0);
          entry.rendered = model;
        } catch { /* The existing page thumbnail remains available if the larger preview fails. */ }
        finally {
          entry.queued = false;
          if (entry.near && entry.page !== model) scheduleContinuousPreviews();
        }
      });
    }
  });
}

function jumpContinuousPage(id) {
  const entry = continuousPages.get(id);
  if (!entry) return;
  const rect = documentScroll.getBoundingClientRect();
  documentScroll.scrollTop += entry.slot.getBoundingClientRect().top - rect.top - 8;
  continuousJumpTop = documentScroll.scrollTop;
  clearTimeout(scrollTimer);
  scheduleContinuousPreviews();
}

function openContinuousPage(id) {
  if (busy || mode !== 'workspace' || !$('inline-text').hidden || sketch) return;
  task(async () => {
    active = id;
    selectedObject = -1;
    await renderEditor();
  });
}

if (continuousEditor) documentScroll.addEventListener('scroll', () => {
  scheduleContinuousPreviews();
  clearTimeout(scrollTimer);
  if (documentScroll.scrollTop === continuousJumpTop) return;
  continuousJumpTop = undefined;
  scrollTimer = setTimeout(() => {
    if (busy || mode !== 'workspace' || $('editor').hidden || !documentScroll.clientHeight) return;
    const rect = documentScroll.getBoundingClientRect();
    const slots = documentScroll.children;
    const slot = slots[Math.min(slots.length - 1, nearestContinuousPage(rect.top + rect.height * .42))];
    if (!slot || slot.hasAttribute('data-current-page')) return;
    for (const [id, entry] of continuousPages) {
      if (entry.slot === slot) { openContinuousPage(id); break; }
    }
  }, 120);
}, { passive: true });
const formatBar = document.createElement('div');
formatBar.className = 'bar object-format';
formatBar.setAttribute('aria-label', 'Selected object formatting');
$('editor-hint').before(formatBar);
const propHeader = document.createElement('div');
propHeader.className = 'prop-header';
{
  const title = document.createElement('h3');
  title.textContent = 'Properties';
  propHeader.append(title);
}
const workLayout = createWorkLayout({ get: $, makeButton: button, chooseTool: chooseEditTool, setZoom: stepZoom });
// Sign PDF shares the editor but keeps its own save controls.
// Stage 1.33: Edit PDF keeps only Finish & Download ("Back to Edit PDF" on the download page continues editing).
const quickSave = location.pathname.split('/').pop() === 'sign-pdf.html' || refined
  ? null : button('Save & Continue', () => task(saveAndContinue));
if (quickSave) {
  quickSave.id = 'edit-save-continue';
  quickSave.className = 'btn btn-secondary';
  quickSave.title = 'Download a PDF and keep editing';
  if (refined) {
    quickSave.innerHTML = icon('save', 16) + '<span>Quick save</span>';
    quickSave.title = 'Quick save: download a copy and keep editing';
  }
}
let resetGroup, editResetGroup;
if (document.body.hasAttribute('data-visual-toolbar')) {
  resetGroup = document.createElement('div');
  resetGroup.className = 'job-reset-group';
  const start = $('merge-start-over');
  const zoom = start.closest('.toolbar').querySelector('.zoom');
  const selectionBar = $('selection-bar');
  const thumbnailZoom = zoom || selectionBar.querySelector('.zoom');
  if (thumbnailZoom) {
    selectionBar.classList.add('has-thumbnail-zoom');
    selectionBar.append(thumbnailZoom);
  }
  start.before(resetGroup);
  resetGroup.append(start);
  if (initialMode === 'merge') $('merge-views').after(resetGroup); // Merge: after Files view / Pages view
  const editStart = button('Start Over', startOverJob);
  editStart.id = 'editor-start-over';
  editStart.setAttribute('data-job-start-over', '');
  editResetGroup = document.createElement('div');
  editResetGroup.className = 'job-reset-group';
  editResetGroup.append(editStart);
  if (refined) {
    editStart.innerHTML = icon('start-over', 16) + '<span>Start Over</span>';
    editStart.title = 'Start over with a new file';
    document.querySelector('.edit-title-actions').append(editResetGroup);
  } else document.querySelector('.edit-title-actions').append(editResetGroup);
  $('reset').setAttribute('data-job-reset', '');
  start.setAttribute('data-job-start-over', '');
  $('merge-start-over-result').setAttribute('data-job-start-over', '');
}
// Stage 1.55: "Change file", as on the other tools. Merge takes many files and has Add Files instead.
let changeButton;
if (resetGroup && initialMode !== 'merge') {
  const input = document.createElement('input');
  input.type = 'file'; input.id = 'change-pick'; input.accept = '.pdf,application/pdf'; input.hidden = true;
  input.setAttribute('aria-label', 'Change file');
  changeButton = button('Change file', async () => {
    if (busy || !await agreeToLose({ title: 'Change the file?', confirm: 'Change file' }) || busy) return;
    input.click();
  });
  changeButton.id = 'change-file';
  changeButton.classList.add('btn');
  changeButton.title = 'Change file';
  changeButton.setAttribute('aria-label', 'Change file');
  input.onchange = () => {
    const file = input.files[0];
    input.value = '';
    if (file) task(() => changeFile(file));
  };
  resetGroup.prepend(changeButton);
  document.body.append(input);
}
function syncWorkLayout() {
  const kind = pages.length && !$('work').hidden
    ? { workspace: 'editor', merge: 'merge', organize: 'organize' }[mode] : undefined;
  workLayout.sync(kind || 'default', firstName);
  if (quickSave) {
    if (kind === 'editor' && refined) { if (quickSave.nextElementSibling !== $('run')) $('run').before(quickSave); }
    else if (kind === 'editor' && quickSave.previousElementSibling !== $('run')) $('run').after(quickSave);
    else if (kind !== 'editor') quickSave.remove();
  }
  if (!resetGroup) return;
  const editor = kind === 'editor';
  const group = editor ? editResetGroup : resetGroup;
  if ($('reset').parentElement !== group) {
    group.prepend($('reset'));
  }
  if (changeButton) {
    if (!editor) group.prepend(changeButton);
    else if (changeButton.nextElementSibling !== group) group.before(changeButton);
    changeButton.hidden = !pages.length;
  }
  resetGroup.hidden = editor || !pages.length;
  editResetGroup.hidden = !editor;
}
// Stage 1.36: in Edit PDF, a double-click on the page edits existing text or starts new text there.
const selectHint = () => refined
  ? 'Double-click any text to edit it, or a blank spot to add text. Click an object to select it.'
  : 'Select an object to edit it, or choose a tool above.';
let quickText = false;
// Stage 1.47a: Link pressed while typing: the click applies the text first (the toolbar waits meanwhile),
// then the link window opens for the new text.
let linkWaiting = false;
function openLinkWhenTextLands() {
  if (linkWaiting) return;
  linkWaiting = true;
  const started = Date.now();
  const wait = () => {
    if (Date.now() - started > 3000) { linkWaiting = false; return; }
    if (busy || !inlineText.hidden) { setTimeout(wait, 60); return; }
    linkWaiting = false;
    if (selectedObject !== -1 && activePage()?.marks[selectedObject]) linkFor(selectedObject);
  };
  setTimeout(wait, 60);
}
function chooseEditTool(tool) {
  // Stage 1.47a: with an object already selected, the toolbar Link opens the link window for it straight away.
  if (refined && tool === 'link' && mode === 'workspace' && !busy && inlineText.hidden && selectedObject !== -1 && activePage()?.marks[selectedObject]) {
    linkFor(selectedObject);
    return;
  }
  if (refined && tool === 'link' && mode === 'workspace' && (busy || !inlineText.hidden)) { openLinkWhenTextLands(); return; }
  quickText = false;
  if (pendingSymbol && !(tool === 'text' && editTool !== 'text')) { pendingSymbol = ''; showSymbol(); }
  if (pagePen) pagePen.cancel();
  const changingBlur = tool === 'blur' || editTool === 'blur';
  $('status').dataset.important = 'false';
  if (tool === editTool && tool !== 'select') tool = 'select';
  editTool = tool;
  if (tool !== 'select' && tool !== 'existing-text') $('tool').value = tool;
  const remembered = userColors[tool] ?? toolColors[tool];
  if (remembered) $('color').value = remembered;
  const style = userStyle[tool] || {};
  $('opacity').value = style.opacity ?? (tool === 'highlight' ? 35 : 100);
  if (style.fill !== undefined) $('shape-fill').value = style.fill ? 'fill' : 'outline';
  if (style.stroke) $('stroke').value = style.stroke;
  $('opacity').dispatchEvent(new Event('input'));
  if (refined && tool === 'stamp') $('size').value = String(stampSize);
  else if (refined && tool === 'text') showDocText();
  syncFillButtons();
  armed = tool !== 'select';
  $('inline-text').hidden = true;
  paper.classList.toggle('armed', armed);
  $('object-layer').classList.toggle('placing', armed);
  editorFields();
  if (changingBlur) objectEditor.render();
  updateTextTargets();
}
function stepZoom(direction) {
  const control = $('page-zoom');
  const currentScale = viewport && paper.clientWidth / (viewport.width / viewport.scale * 96 / 72);
  const values = [...control.options].map(option => Number(option.value)).filter(Number.isFinite);
  const next = direction > 0 ? values.find(value => value > currentScale + .01)
    : values.findLast(value => value < currentScale - .01);
  if (next !== undefined) control.value = String(next);
  else if (direction < 0 && control.value !== 'fit-page') control.value = 'fit-page';
  updateZoom();
}
// Bold / italic / underline / strikethrough for the next text, stamp or signature that is added.
const setupToggles = createFormatToggles({
  get: () => ({ bold: /bold/i.test($('font-style').value), italic: /italic/i.test($('font-style').value),
    underline: $('font-underline').checked, strike: $('font-strike').checked }),
  set: change => {
    const now = setupToggles.state();
    const next = { ...now, ...change };
    $('font-style').value = styleOf(next);
    $('font-underline').checked = next.underline;
    $('font-strike').checked = next.strike;
    if (editTool === 'text') rememberDocText(textFields());
  }
});
setupToggles.state = () => ({ bold: /bold/i.test($('font-style').value), italic: /italic/i.test($('font-style').value),
  underline: $('font-underline').checked, strike: $('font-strike').checked });
$('fmt-buttons').replaceWith(setupToggles.element);

// Stage 1.46: quick symbols for ticking boxes on forms. Pick one, then click the page as often as needed.
const SYMBOLS = [['✓', 'Tick'], ['✕', 'Cross'], ['●', 'Dot']];
const symbolPicks = document.createElement('span');
symbolPicks.className = 'fmt-group symbol-picks';
symbolPicks.setAttribute('role', 'group');
symbolPicks.setAttribute('aria-label', 'Symbols');
function showSymbol() {
  // While a symbol is picked, a click on existing words places the symbol instead of opening that line for editing.
  textLayer.classList.toggle('symbol-on', Boolean(pendingSymbol));
  for (const pick of symbolPicks.querySelectorAll('button')) pick.setAttribute('aria-pressed', String(pick.dataset.symbol === pendingSymbol));
  datePick?.setAttribute('aria-pressed', String(pendingSymbol === DATE_PICK));
  if (pendingSymbol === DATE_PICK) $('editor-hint').textContent = fillMode ? 'Click inside a box (or anywhere on the page) to put the date there.' : 'Click the page to put the date there.';
  else if (pendingSymbol) $('editor-hint').textContent = 'Click the page to place the symbol. Click it again in the bar to stop.';
}
for (const [symbol, name] of SYMBOLS) {
  const pick = document.createElement('button');
  pick.type = 'button';
  pick.className = 'fmt-toggle';
  pick.dataset.symbol = symbol;
  pick.textContent = symbol;
  pick.title = name + ': pick it, then click the page';
  pick.setAttribute('aria-label', name);
  pick.onclick = () => {
    pendingSymbol = pendingSymbol === symbol ? '' : symbol;
    if (pendingSymbol && editTool !== 'text') chooseEditTool('text');
    showSymbol();
  };
  symbolPicks.append(pick);
}
if (refined) $('font-fields').append(symbolPicks);

// Stage 1.46e: Date. Puts today's date as plain text (no border, unlike a stamp) that can be moved and edited.
// Day-month-year with dashes by default; the small menu offers other ways to write it and remembers the choice.
const DATE_PICK = '\u0000date';
const DATE_KEY = 'qdotpdf-date-format';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DATE_FORMATS = {
  'dd-mm-yyyy': (d, m, y) => d + '-' + m + '-' + y,
  'dd/mm/yyyy': (d, m, y) => d + '/' + m + '/' + y,
  'd mon yyyy': (d, m, y) => Number(d) + ' ' + MONTHS[m - 1] + ' ' + y,
  'yyyy-mm-dd': (d, m, y) => y + '-' + m + '-' + d
};
let dateFormat = 'dd-mm-yyyy';
try { if (DATE_FORMATS[localStorage.getItem(DATE_KEY)]) dateFormat = localStorage.getItem(DATE_KEY); } catch {}
function todayText(format = dateFormat) {
  const now = new Date();
  return DATE_FORMATS[format](String(now.getDate()).padStart(2, '0'), String(now.getMonth() + 1).padStart(2, '0'), now.getFullYear());
}
let datePick;
if (refined) {
  const group = document.createElement('span');
  group.className = 'date-pick-group';
  datePick = document.createElement('button');
  datePick.type = 'button';
  datePick.className = 'date-pick';
  datePick.title = "Today's date: pick it, then click the page or a box";
  const label = () => { datePick.innerHTML = icon('calendar', 16) + '<span>Date: ' + todayText() + '</span>'; };
  label();
  datePick.onclick = () => {
    pendingSymbol = pendingSymbol === DATE_PICK ? '' : DATE_PICK;
    if (pendingSymbol && editTool !== 'text') chooseEditTool('text');
    showSymbol();
  };
  const more = document.createElement('button');
  more.type = 'button';
  more.className = 'date-more';
  more.setAttribute('aria-label', 'Date style');
  more.setAttribute('aria-haspopup', 'menu');
  more.setAttribute('aria-expanded', 'false');
  more.title = 'How the date is written';
  const menu = document.createElement('div');
  menu.className = 'date-menu';
  menu.setAttribute('role', 'menu');
  menu.hidden = true;
  const close = () => { menu.hidden = true; more.setAttribute('aria-expanded', 'false'); };
  for (const format of Object.keys(DATE_FORMATS)) {
    const option = document.createElement('button');
    option.type = 'button';
    option.setAttribute('role', 'menuitemradio');
    option.dataset.format = format;
    option.textContent = todayText(format);
    option.onclick = () => {
      dateFormat = format;
      try { localStorage.setItem(DATE_KEY, format); } catch {}
      label();
      close();
      for (const item of menu.children) item.setAttribute('aria-checked', String(item.dataset.format === dateFormat));
      pendingSymbol = DATE_PICK;
      if (editTool !== 'text') chooseEditTool('text');
      showSymbol();
    };
    option.setAttribute('aria-checked', String(format === dateFormat));
    menu.append(option);
  }
  more.onclick = () => {
    menu.hidden = !menu.hidden;
    more.setAttribute('aria-expanded', String(!menu.hidden));
    if (!menu.hidden) for (const option of menu.children) option.textContent = todayText(option.dataset.format);
  };
  document.addEventListener('pointerdown', event => { if (!menu.hidden && !group.contains(event.target)) close(); });
  menu.addEventListener('keydown', event => { if (event.key === 'Escape') { close(); more.focus(); } });
  group.append(datePick, more, menu);
  symbolPicks.after(group);
}
showSymbol();

// Gridlines: Off / Fine / Medium / Large. Showing the lines also turns snapping on.
const gridlines = document.createElement('div');
gridlines.className = 'gridlines';
gridlines.setAttribute('role', 'group');
gridlines.setAttribute('aria-label', 'Gridlines');
for (const [value, name, symbol] of [['10', 'Gridlines: fine', 'gridFine'], ['20', 'Gridlines: medium', 'gridMedium'], ['40', 'Gridlines: large', 'gridLarge']]) {
  const choice = button('', () => {
    // Clicking the size that is already selected turns the gridlines off.
    const on = !($('show-grid').checked && $('grid-size').value === value);
    $('show-grid').checked = on;
    $('snap-grid').checked = on;
    if (on) $('grid-size').value = value;
    syncGridlines();
    updateGrid();
  });
  choice.innerHTML = icon(symbol, 18);
  choice.title = name;
  choice.setAttribute('aria-label', name);
  choice.dataset.grid = value;
  gridlines.append(choice);
}
function syncGridlines() {
  const current = $('show-grid').checked ? $('grid-size').value : 'off';
  for (const choice of gridlines.children) choice.setAttribute('aria-pressed', String(choice.dataset.grid === current));
}
const gridlinesLabel = document.createElement('span');
gridlinesLabel.className = 'gridlines-label';
gridlinesLabel.textContent = 'Gridlines';
document.querySelector('.grid-options').append(gridlinesLabel, gridlines);
syncGridlines();
// Stage 1.47a: page rulers (Edit PDF, Sign PDF, Fill PDF Forms).
if (refined) createRulers({ host: document.querySelector('.grid-options'), scrollBox: paper.closest('.document-scroll'), paper,
  layer: $('object-layer'), getView: () => viewport, isOpen: () => mode === 'workspace' && !$('editor').hidden && !$('work').hidden });
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || $('work').hidden || event.defaultPrevented) return;
  if (editTool === 'select' && selectedObject === -1) return;
  if (event.target.closest('input, textarea, select, [contenteditable], dialog')) return;
  if (selectedObject !== -1) { objectEditor.select(-1); return; }
  chooseEditTool(editTool);
});
function updateGrid() {
  const overlay = $('object-layer');
  if (!viewport || !paper.clientWidth || !$('show-grid').checked) { overlay.style.backgroundImage = ''; return; }
  const step = Number($('grid-size').value) || 20;
  const unit = viewport.scale * paper.clientWidth / viewport.width * step;
  const [left, top] = viewport.convertToViewportPoint(0, 0).map((value, i) => value * paper.clientWidth / viewport.width);
  const line = 'rgba(31, 41, 55, .16)';
  overlay.style.backgroundImage = 'linear-gradient(to right, ' + line + ' 1px, transparent 1px), linear-gradient(to bottom, ' + line + ' 1px, transparent 1px)';
  overlay.style.backgroundSize = unit + 'px ' + unit + 'px';
  overlay.style.backgroundPosition = left + 'px ' + top + 'px';
}
window.addEventListener('resize', updateGrid);
let thumbnailUpdate;
function activePage() { return pages.find(page => page.id === active); }
// The object browser is opt-in on the Edit PDF entry point.
let editObjectList, objectPickAnchor, objectEntries = new Map(), objectPicks = new Set();
const objectKey = (id, index) => id + ':' + index;
function currentObjectKey(index = selectedObject) {
  return index < 0 || active == null ? null : objectKey(active, index);
}
function syncObjectList() {
  if (!editObjectList) return;
  const primary = currentObjectKey();
  const records = pages.flatMap((page, p) => page.marks.map((mark, index) => ({
    key: objectKey(page.id,index), pageId: page.id, pageNumber: p + 1, index, mark
  })));
  const next = new Map(records.map(record => [record.key,record]));
  objectPicks = new Set([...objectPicks].filter(key => next.has(key) && (key === primary || objectEntries.get(key)?.mark === next.get(key).mark)));
  if (next.has(primary)) objectPicks.add(primary);
  objectEntries = next;
  editObjectList.update(records, objectPicks, primary);
}
async function navigateObject(entry) {
  if (!entry || busy || mode !== 'workspace') return false;
  return task(async () => {
    const page = pages.find(page => page.id === entry.pageId);
    if (!page || page.marks[entry.index] !== entry.mark) return;
    active = page.id;
    selectedObject = entry.index;
    chooseEditTool('select');
    await renderEditor(true);
    const target = $('object-layer').children[entry.index];
    if (target) {
      const rect = documentScroll.getBoundingClientRect(), mark = target.getBoundingClientRect();
      if (mark.top < rect.top + 10 || mark.bottom > rect.bottom - 10) {
        documentScroll.scrollTop += mark.top + mark.height / 2 - (rect.top + rect.height / 2);
        continuousJumpTop = documentScroll.scrollTop;
      }
    }
  }).then(() => active === entry.pageId && selectedObject === entry.index);
}
function selectListedObject(entry, options) {
  if (!entry || busy || mode !== 'workspace') return;
  if (options.range && objectEntries.has(objectPickAnchor)) {
    const order = [...objectEntries.keys()];
    const a = order.indexOf(objectPickAnchor), b = order.indexOf(entry.key);
    objectPicks = new Set(order.slice(Math.min(a,b),Math.max(a,b)+1));
  } else {
    objectPickAnchor = entry.key;
    if (options.toggle) {
      if (objectPicks.has(entry.key)) {
        objectPicks.delete(entry.key);
        if (currentObjectKey() === entry.key) selectedObject = -1;
        syncObjectList();
        objectEditor.render();
        return;
      }
      objectPicks.add(entry.key);
    } else objectPicks = new Set([entry.key]);
  }
  if (options.navigate) void navigateObject(entry);
  else { syncObjectList(); objectEditor.render(); }
}
function removeListedObjects(keys = objectPicks) {
  if (busy || mode !== 'workspace') return;
  const store = new Map();
  [...keys].forEach(key => {
    const entry = objectEntries.get(key);
    if (!entry || entry.mark.locked) return;
    if (!store.has(entry.pageId)) store.set(entry.pageId,new Set());
    store.get(entry.pageId).add(entry.index);
  });
  if (!store.size) return;
  void task(async () => {
    const count = [...store.values()].reduce((sum, indices) => sum + indices.size, 0);
    change(pages.map(page => !store.has(page.id) ? page : {
      ...page, marks:page.marks.filter((_, index) => !store.get(page.id).has(index))
    }));
    selectedObject = -1;
    objectPicks.clear();
    objectPickAnchor = null;
    await render();
    $('editor-hint').textContent = count + (count === 1 ? ' object deleted. Use Undo to restore.' : ' objects deleted. Use Undo to restore.');
  });
}
async function listedObjectAction(action, entry) {
  if (!entry || entry.mark.locked || busy || mode !== 'workspace') return;
  if (action === 'delete') { removeListedObjects(new Set([entry.key])); return; }
  if (action === 'duplicate') {
    void task(async () => {
      const page = pages.find(page => page.id === entry.pageId);
      if (!page || page.marks[entry.index] !== entry.mark) return;
      const marks = page.marks.slice();
      marks.splice(entry.index + 1,0,{...entry.mark,x:entry.mark.x+8,y:entry.mark.y-8,repeat:undefined});
      change(pages.map(item => item === page ? {...item,marks} : item));
      objectPicks.clear();
      objectPickAnchor = null;
      active = page.id;
      selectedObject = entry.index + 1;
      chooseEditTool('select');
      await render();
      if (continuousEditor) jumpContinuousPage(page.id);
      $('editor-hint').textContent = 'Object duplicated.';
    });
    return;
  }
  objectPicks = new Set([entry.key]);
  if (!await navigateObject(entry)) return;
  if (typeof entry.mark.text === 'string') editAddedText(entry.index);
  else ($('properties').querySelector('input,textarea,select:not([aria-label="Select object"])'))?.focus();
}
const objectEditor = createObjectEditor({
  layer: $('object-layer'), panel: $('properties'), formatBar, header: propHeader, canvas: paper, guides: $('alignment-guides'),
  getState: () => ({ page: activePage(), view: viewport, index: selectedObject, tool: editTool,
    isSelected: index => objectPicks.has(currentObjectKey(index)),
    select: index => {
      if (index !== -1 && refined) clearPick();
      selectedObject = index;
      const key = currentObjectKey(index);
      objectPicks = key ? new Set([key]) : new Set();
      objectPickAnchor = key;
      syncObjectList();
      workLayout.tool(editTool, index !== -1);
      if (activePage()?.marks[index]?.type === 'blur') $('editor-hint').replaceChildren(blurWarning());
      else if (editTool !== 'blur' && $('editor-hint').querySelector('.edit-blur-warning')) {
        $('editor-hint').textContent = selectHint();
      }
    // Stage 1.37: with Sign, Stamp, Image or Add Text on, objects already on the page can still be moved and resized.
    }, repeat: pages.length > 1 || refined ? index => openRepeat(index) : undefined, repeatOff: pages.length < 2,
    linkFor: refined ? index => linkFor(index) : undefined,
    snapTargets: () => snapTargetsFor(activePage()),
    pageLabel: id => { const at = pages.findIndex(item => item.id === id); return at < 0 ? '' : 'page ' + (at + 1); },
    placing: armed && !(refined && ['signature', 'stamp', 'image', 'text'].includes(editTool)), useGrid: $('snap-grid').checked, gridStep: Number($('grid-size').value) || 20 }),
  commit(marks, index, keepProperties) {
    if (busy || mode !== 'workspace') return;
    const page = activePage();
    if (!page) return;
    const updated = { ...page, marks };
    const before = page.marks[index], after = marks[index];
    if (before && after && before.type === after.type && after.kind && before.size !== after.size
      && (after.type === 'image' || after.type === 'signature')) lastSize[after.kind] = after.size;
    change(pages.map(item => item === page ? updated : item));
    selectedObject = index;
    workLayout.tool(editTool, index !== -1);
    syncObjectList();
    objectEditor.render(keepProperties);
    refreshControls();
    const card = $('pages').querySelector('[data-pages="' + page.id + '"] canvas');
    if (!card) return;
    clearTimeout(thumbnailUpdate);
    thumbnailUpdate = setTimeout(async () => {
      if (activePage() !== updated || !card.isConnected) return;
      const preview = document.createElement('canvas');
      try {
        await paint(updated, preview, 180);
        if (activePage() !== updated || !card.isConnected) return;
        thumbnails.set(updated, preview);
        card.width = preview.width;
        card.height = preview.height;
        card.getContext('2d').drawImage(preview, 0, 0);
      } catch (error) { status(error.message); }
    }, 120);
  },
  deleteSelection: () => {
    if (!editObjectList || objectPicks.size < 2) return false;
    removeListedObjects(); return true;
  },
  validateText, readImage, editText: index => editAddedText(index), report: message => { $('editor-hint').textContent = message; }
});
function updateZoom() {
  if (!viewport || $('editor').hidden) return;
  layoutContinuousPages();
  scheduleContinuousPreviews();
  const zoom = $('page-zoom').value;
  const available = Math.min(1150, Math.max(100, documentScroll.clientWidth - 36));
  const width = zoom === 'fit' ? available : zoom === 'fit-page'
    ? Math.min(available, Math.max(85, documentScroll.clientHeight - 32) * viewport.width / viewport.height)
    : viewport.width / viewport.scale * Number(zoom) * 96 / 72;
  paperFrame.style.width = width + 'px';
  updateGrid();
  objectEditor.reposition();
  inlineFormatting.update();
  positionTextTargets();
  sharpen();
}
// Draw the page with as many pixels as the screen really shows (zoom x display scaling), so text stays crisp at any zoom.
let sharpenTimer;
function sharpen() {
  clearTimeout(sharpenTimer);
  sharpenTimer = setTimeout(async () => {
    const page = activePage();
    if (!page || !viewport || $('editor').hidden || !paperFrame.clientWidth) return;
    const key = paper.dataset.page;
    const ratio = viewport.height / viewport.width;
    const want = Math.min(Math.ceil(paperFrame.clientWidth * Math.max(1, window.devicePixelRatio || 1)), Math.floor(Math.sqrt(30e6 / ratio)), 8000);
    if (want <= paper.width * 1.04 || key !== page.id + ':' + page.rotation) return;
    if (!continuousEditor) {
      const view = await paint({ ...page, marks: [] }, paper, want);
      if (paper.dataset.page === key) { viewport = view; updateZoom(); }
      return;
    }
    const sharper = document.createElement('canvas');
    try {
      const view = await paint({ ...page, marks: [] }, sharper, want);
      if (activePage()?.id !== page.id || paper.dataset.page !== key || sharper.width <= paper.width) return;
      paper.width = sharper.width;
      paper.height = sharper.height;
      paper.getContext('2d').drawImage(sharper, 0, 0);
      viewport = view;
      updateZoom();
    } catch { /* Retain the current canvas if sharpening fails. */ }
  }, 180);
}
$('page-zoom').onchange = () => { updateZoom(); sharpen(); };
// Drag a recent image / signature / stamp from the panel and drop it exactly where it should go on the page.
const RECENT_TYPE = 'application/x-qpdf-recent';
paperFrame.addEventListener('dragover', event => {
  if (!event.dataTransfer.types.includes(RECENT_TYPE)) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = 'copy';
});
paperFrame.addEventListener('drop', event => {
  if (!event.dataTransfer.types.includes(RECENT_TYPE) || !viewport) return;
  event.preventDefault();
  event.stopPropagation();
  let info;
  try { info = JSON.parse(event.dataTransfer.getData(RECENT_TYPE)); } catch { return; }
  const sheet = paper.getBoundingClientRect();
  const point = viewport.convertToPdfPoint((event.clientX - sheet.left) / sheet.width * viewport.width, (event.clientY - sheet.top) / sheet.height * viewport.height);
  task(async () => {
    const payload = await mediaPanel.recentPayload(info.kind, info.id);
    if (payload) await insertPayload(payload, point);
  });
});
new ResizeObserver(() => { updateZoom(); sharpen(); }).observe(documentScroll);
window.addEventListener('resize', sharpen);
async function renderEditor(jump = false) {
  const page = activePage() || pages[0];
  $('editor').hidden = mode !== 'workspace' || !page;
  if ($('editor').hidden) {
    if (continuousEditor && !pages.length) {
      documentScroll.replaceChildren(paperFrame);
      continuousPages.clear();
      continuousActiveId = undefined;
      delete paper.dataset.page;
    }
    return;
  }
  if (!editObjectList && document.body.hasAttribute('data-object-list')) {
    try {
      const { createEditObjectList } = await import('./edit-object-list.js?v=stage-1-27');
      editObjectList = createEditObjectList($('properties'),{
        select:selectListedObject, action:listedObjectAction, remove:removeListedObjects
      });
    } catch { /* Existing canvas and property controls remain usable. */ }
    const sidebar = $('properties').parentElement;
    if (refined && sidebar?.classList.contains('edit-object-sidebar')) sidebar.prepend(sideResizer($('editor').querySelector('.editor-body'), fillMode));
    startFillPanel();
  }
  const changedPage = page.id !== continuousActiveId;
  if (changedPage) $('inline-text').hidden = true;
  continuousActiveId = page.id;
  syncContinuousPages(page);
  if (continuousEditor) {
    $('pages').querySelector('.thumb.current')?.classList.remove('current');
    $('pages').querySelector('[data-pages="' + page.id + '"]')?.classList.add('current');
  }
  if (!armed && editTool !== 'select') chooseEditTool('select');
  active = page.id;
  if (selectedObject >= page.marks.length) selectedObject = -1;
  const index = pages.indexOf(page);
  $('edit-page-number').textContent = 'Page ' + (index + 1) + ' of ' + pages.length;
  $('previous-page').disabled = index === 0;
  $('next-page').disabled = index + 1 === pages.length;
  paper.classList.toggle('armed', armed);
  $('object-layer').classList.toggle('placing', armed);
  const key = page.id + ':' + page.rotation;
  if (paper.dataset.page !== key) {
    viewport = await paint({ ...page, marks: [] }, paper, Math.round(1100 * Math.min(2, window.devicePixelRatio || 1)));
    updateGrid();
    paper.dataset.page = key;
  }
  updateZoom();
  sharpen();
  workLayout.tool(editTool, selectedObject !== -1);
  syncObjectList();
  objectEditor.render();
  snapTargetsFor(page); // Stage 1.47a: read the page's lines early, ready for alignment guides
  picturesFor(page); runsFor(page); // Stage 1.47b: find the page's pictures and text early
  if (picked) showPick();
  updateTextTargets();
  if (continuousEditor && (jump || changedPage && !documentScroll.scrollTop)) jumpContinuousPage(page.id);
}
for (const [buttonId, delta] of [['previous-page', -1], ['next-page', 1]]) {
  $(buttonId).onclick = () => task(async () => {
    const page = pages[pages.indexOf(activePage()) + delta];
    if (!page) return;
    active = page.id;
    selectedObject = -1;
    armed = false;
    if (continuousEditor) await renderEditor(true);
    else await render();
    focusAfterTask = $(buttonId);
  });
}
document.addEventListener('keydown', event => {
  if (mode !== 'workspace' || $('work').hidden || event.target.closest('input, textarea, select, [contenteditable], dialog')) return;
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
  const key = event.key.toLowerCase();
  if (key !== 'z' && key !== 'y') return;
  event.preventDefault();
  $(key === 'y' || event.shiftKey ? 'redo' : 'undo').click();
});
let dockedImagePane;
const mediaPanel = createMediaPanel({
  colorInput: $('color'), hint: message => { $('editor-hint').textContent = message; },
  place: payload => task(() => insertPayload(payload)),
  signOnPage: refined ? (color, onEnd) => startPagePen(color, onEnd) : undefined,
  // Stage 1.27: Upload image and Replace selected image sit in the top bar, so the page never jumps down.
  dockImage: refined ? pane => {
    dockedImagePane = pane;
    const replaceImage = document.createElement('button');
    replaceImage.type = 'button';
    replaceImage.className = 'media-replace';
    replaceImage.innerHTML = icon('reset', 16) + '<span>Replace selected image</span>';
    replaceImage.title = 'Swap the selected image for another picture, keeping its place and size';
    replaceImage.onclick = () => $('properties').querySelector('.pf-file input[type="file"]')?.click();
    $('editor').querySelector('.edit-options').prepend(pane, replaceImage);
  } : undefined
});
if (refined) {
  // Show Upload image and Replace selected image whenever an image is selected, whatever tool is active.
  const syncTool = workLayout.tool;
  workLayout.tool = (active, selected) => {
    syncTool(active, selected);
    const options = $('editor').querySelector('.edit-options');
    const imageSelected = activePage()?.marks[selectedObject]?.type === 'image';
    options.dataset.imageSelected = String(imageSelected);
    if (dockedImagePane) dockedImagePane.hidden = !(active === 'image' || imageSelected);
  };
}
$('editor').querySelector('.edit-options').after(mediaPanel.root);
$('font-family').replaceChildren(...FONT_FAMILIES.map(font => new Option(fontLabel(font), font)));
$('font-family').after($('size-field'));
$('size-field').after(setupToggles.element);
const inList = (type, ...list) => list.includes(type);
function editorFields() {
  const type = editTool;
  $('inline-text').hidden = true;
  mediaPanel.show(type);
  $('size-field').hidden = !inList(type, 'text', 'stamp');
  setupToggles.element.hidden = type === 'stamp';
  $('font-fields').hidden = !inList(type, 'text', 'stamp');
  $('fill-field').hidden = !inList(type, 'rectangle', 'ellipse');
  $('stroke-field').hidden = !(inList(type, 'line', 'arrow') || (inList(type, 'rectangle', 'ellipse') && $('shape-fill').value === 'outline'));
  $('opacity-field').hidden = !inList(type, 'rectangle', 'ellipse', 'line', 'arrow', 'highlight');
  $('color').hidden = inList(type, 'image', 'signature', 'blur', 'link');
  $('arm').textContent = type === 'text' ? 'Add text on page' : 'Place on page';
  $('editor-hint').textContent = {
    select: selectHint(),
    'existing-text': 'Click any text on the page to change it.',
    text: 'Click the page to type. Hover over existing text to edit it instead.',
    image: refined ? 'Upload an image, or click the page to choose one and place it there.' : 'Upload an image. It appears at its original size.',
    signature: refined ? 'Draw, upload or type, then click the page. Or use Sign on the page.' : 'Draw, upload or type, then press Insert.',
    stamp: refined ? 'Pick a stamp, type your own or upload one, then click the page.' : 'Pick a stamp, then press Insert.',
    highlight: 'Drag across text to highlight it.',
    whiteout: 'Drag over anything you want to hide.',
    rectangle: 'Drag to draw a rectangle.',
    ellipse: 'Drag to draw an ellipse.',
    line: 'Drag to draw a line. Hold Shift on the object to snap its angle.',
    arrow: 'Drag from the tail to the point of the arrow.',
    link: 'Drag over the words or area that should open the link.'
  }[type] || 'Click the page to place the object.';
  if (type === 'blur') $('editor-hint').replaceChildren('Drag a rectangle to blur an area.', blurWarning());
  document.body.dataset.editTool = editTool;
  workLayout.tool(editTool, selectedObject !== -1);
}
$('shape-fill').onchange = () => {
  saveStyle(editTool, { fill: $('shape-fill').value !== 'outline' });
  syncFillButtons();
  editorFields();
};
$('color').oninput = () => saveStyle(editTool, { color: $('color').value });
$('opacity').addEventListener('change', () => saveStyle(editTool, { opacity: Number($('opacity').value) }));
$('stroke').addEventListener('change', () => { if (Number($('stroke').value) > 0) saveStyle(editTool, { stroke: Number($('stroke').value) }); });
// Changes made in Properties become the style of the next object of that kind.
if (refined) {
  $('size').addEventListener('change', () => {
    const value = Number($('size').value);
    if (!(value >= 1 && value <= 500)) return;
    if (editTool === 'stamp') stampSize = value;
    else if (editTool === 'text') rememberDocText({ size: value });
  });
  $('font-family').addEventListener('change', () => { if (editTool === 'text') rememberDocText({ fontFamily: $('font-family').value }); });
}
document.addEventListener('qdot-style', event => {
  const { type, color, fill, opacity, stroke } = event.detail || {};
  if (type === 'text' && TEXT_KEYS.some(key => event.detail[key] !== undefined)) rememberDocText(event.detail);
  if (type === 'stamp' && event.detail.size >= 1) stampSize = event.detail.size;
  const patch = {};
  if (Array.isArray(color)) patch.color = '#' + color.map(value => Math.round(value * 255).toString(16).padStart(2, '0')).join('');
  if (typeof fill === 'boolean') patch.fill = fill;
  if (typeof opacity === 'number') patch.opacity = Math.round(opacity * 100);
  if (typeof stroke === 'number' && stroke > 0) patch.stroke = stroke;
  saveStyle(type, patch);
});
$('tool').onchange = () => {
  chooseEditTool($('tool').value);
};
// Stage 1.23: Filled / Outline as icon buttons, and opacity as a slider.
function syncFillButtons() {
  for (const item of document.querySelectorAll('#fill-field .fill-choice')) {
    item.setAttribute('aria-pressed', String(item.dataset.value === $('shape-fill').value));
  }
}
{
  const shapeFill = $('shape-fill');
  shapeFill.classList.add('visually-hidden');
  shapeFill.tabIndex = -1;
  for (const [value, label, filled] of [['fill', 'Filled', true], ['outline', 'Outline only', false]]) {
    const item = button('', () => {
      if (shapeFill.value === value) return;
      shapeFill.value = value;
      shapeFill.dispatchEvent(new Event('change'));
    });
    item.className = 'fill-choice';
    item.dataset.value = value;
    item.title = label;
    item.setAttribute('aria-label', label);
    item.innerHTML = '<svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true"><rect x="3" y="5" width="14" height="10" rx="1.5" fill="' +
      (filled ? 'currentColor' : 'none') + '" stroke="currentColor" stroke-width="1.6"/></svg>';
    $('fill-field').append(item);
  }
  syncFillButtons();
  const opacity = $('opacity');
  opacity.type = 'range';
  const readout = document.createElement('output');
  readout.className = 'opacity-readout';
  const showOpacity = () => { readout.textContent = opacity.value + '%'; };
  opacity.addEventListener('input', showOpacity);
  showOpacity();
  const field = $('opacity-field');
  for (const node of [...field.childNodes]) if (node.nodeType === Node.TEXT_NODE) node.remove();
  field.append(readout);
}
editorFields();

$('arm').onclick = () => {
  armed = true;
  $('paper').classList.add('armed');
  $('object-layer').classList.add('placing');
  $('editor-hint').textContent = 'Click the page where the element should appear.';
};
const parseColor = hex => [1, 3, 5].map(i => Number.parseInt(hex.slice(i, i + 2), 16) / 255);
async function validateText(text, size, fontName = PDFLib.StandardFonts.Helvetica, mark) {
  if (!text.trim()) throw Error('Enter text first.');
  const probe = await PDFLib.PDFDocument.create();
  const fonts = new Map();
  const fontFor = async name => { if (!fonts.has(name)) fonts.set(name, await embedPdfFont(probe, name)); return fonts.get(name); };
  // Stage 1.44: characters the font lacks are measured (and later written) with the fallback font,
  // so the edit is never blocked. Only characters no bundled font has become "?".
  const missing = new Set();
  const measure = async parts => (await layoutLine(parts, fontFor, missing)).width * size;
  let widest = 0;
  // Stage 1.45: letters in their own bold or italic are measured with their own font.
  if (mark && hasSpans({ ...mark, text })) {
    for (const line of segmentLines({ ...mark, text })) {
      widest = Math.max(widest, await measure(line.map(piece => ({ t: piece.t, name: pieceFont(mark, piece) }))));
    }
  } else {
    for (const line of text.split(/\r?\n/)) widest = Math.max(widest, await measure([{ t: line, name: fontName }]));
  }
  const hint = $('editor-hint');
  if (missing.size && hint) hint.textContent = 'Some characters (' + [...missing].slice(0, 6).join(' ') + ') are not in any bundled font, so they will show as "?" in the saved PDF.';
  return widest;
}
const inlineText = $('inline-text');
// Stage 1.45: Edit PDF types into a box that can style single letters; other tools keep the plain box.
const textEntry = refined ? createRichEntry(inlineText.querySelector('textarea')) : inlineText.querySelector('textarea');
const textError = inlineText.querySelector('small');
const inlineFormatting = createInlineTextFormat({ form: inlineText, entry: textEntry, scroller: documentScroll,
  dock: refined ? $('editor').querySelector('.edit-options') : undefined });
let inlineHandler, inlineReturnFocus, inlineOriginal, inlineTitle, inlineStyleStart, inlineRun, inlineBox, inlineMinWidth = 0, suppressClick = false, sketch;
function autosize() {
  if (refined) {
    // Grow the box with the text, like typing straight onto the page.
    // Text wraps at the box the object has, or a quarter inch before the page edge.
    const scale = viewport ? viewport.scale * paper.clientWidth / viewport.width : 1;
    const edge = paper.clientWidth - (parseFloat(inlineText.style.left) || 0) - EDGE_GAP * scale + 3;
    const room = inlineBox ? inlineBox() * scale + 6 : Math.max(48, edge);
    textEntry.style.whiteSpace = 'pre';
    textEntry.style.width = '0px';
    const natural = textEntry.scrollWidth;
    const needed = inlineBox ? room : Math.max(48, inlineMinWidth, natural + 8);
    if (inlineBox || natural > room + 1) textEntry.style.whiteSpace = 'pre-wrap';
    // Stage 1.51: a line that starts with Arabic keeps its right edge, so the box grows to the left.
    const back = inlineMinWidth && isRtlLine(textEntry.value) ? Math.min(needed - Math.max(48, inlineMinWidth), parseFloat(inlineText.style.left) || 0) : 0;
    textEntry.style.width = Math.min(room + back, needed) + 'px';
    textEntry.style.marginLeft = back > 0 ? -back + 'px' : '';
  }
  textEntry.style.height = 'auto';
  textEntry.style.height = Math.min(refined ? 20000 : 220, textEntry.scrollHeight + 2) + 'px';
  if (refined && !textError.classList.contains('line-read-note')) {
    const low = (parseFloat(inlineText.style.top) || 0) + textEntry.offsetHeight > paper.clientHeight + 4;
    if (low) textError.textContent = TOO_LOW;
    else if (textError.textContent === TOO_LOW) textError.textContent = '';
  }
}
textEntry.oninput = autosize;
if (refined) {
  inlineText.onlayout = autosize;
  // Stage 1.51: the Arabic letters arrive a moment after the box opens; then it is measured again.
  document.fonts?.addEventListener?.('loadingdone', () => { if (!inlineText.hidden && hasRtl(textEntry.value)) autosize(); });
  inlineText.classList.add('inline-clean');
  const tip = inlineText.querySelector('.inline-actions span');
  if (tip) tip.textContent = 'Select words to style just them · Enter for a new line · Click outside or Ctrl+Enter to apply · Esc to cancel';
}
function openInline({ left, top, width = 0, height = 0, value = '', title = 'Apply', handler, format, locate, box }) {
  inlineBox = refined ? box : undefined;
  fillActiveKey = pendingFillKey;
  pendingFillKey = '';
  inlineHandler = handler;
  inlineOriginal = value;
  inlineTitle = title;
  // When replacing a line, cover the whole original line.
  inlineMinWidth = refined && (title === 'Replace' || (title === 'Apply' && isRtlLine(value))) ? width + 8 : 0;
  inlineReturnFocus = document.activeElement;
  const rect = paper.getBoundingClientRect();
  const boxWidth = Math.min(rect.width, Math.max(250, width + 24));
  Object.assign(inlineText.style, {
    width: boxWidth + 'px',
    left: Math.max(0, Math.min(left - (refined ? 3 : 6), rect.width - boxWidth)) + 'px',
    top: Math.max(0, Math.min(top - (refined ? 1 : 6), rect.height - (refined ? 20 : 110))) + 'px'
  });
  $('inline-apply').textContent = title;
  textEntry.value = value;
  textError.textContent = '';
  textError.classList.remove('line-read-note');
  inlineText.hidden = false;
  inlineFormatting.open(format, () => {
    if (!viewport) return;
    const { left: originX, top: originY, width: pageWidth, height: pageHeight } = paper.getBoundingClientRect();
    return { ...(locate?.() || { left, top, width }), originX, originY, pageWidth, pageHeight,
      scale: viewport.scale * pageWidth / viewport.width };
  });
  if (refined && !format && height) textEntry.style.fontSize = Math.min(120, Math.max(12, height * 0.85)) + 'px';
  inlineStyleStart = JSON.stringify(inlineFormatting.styling() ?? null);
  if (runActions) {
    runActions.hidden = !(title === 'Replace' && inlineRun);
    if (title !== 'Replace') inlineRun = undefined;
  }
  autosize();
  textEntry.focus({ preventScroll: true });
  textEntry.select();
}
paper.onclick = event => {
  if (suppressClick) { suppressClick = false; return; }
  if (editTool === 'existing-text') return;
  if (!armed) { objectEditor.select(-1); if (refined) pickPictureAt(event); return; }
  if (!viewport || !inlineText.hidden) return;
  const rect = paper.getBoundingClientRect();
  const left = (event.clientX - rect.left) / rect.width;
  const top = (event.clientY - rect.top) / rect.height;
  const point = viewport.convertToPdfPoint(left * viewport.width, top * viewport.height);
  if ($('tool').value === 'text') {
    if (refined && pendingSymbol === DATE_PICK) { task(() => placeDate(point)); return; }
    if (refined && pendingSymbol) { task(() => placeSymbol(point, pendingSymbol)); return; }
    if (refined && fillMode) { openFillText(left, top, rect, point); return; }
    if (refined) { openNewText(left, top, rect, point); return; }
    openInline({
      left: left * rect.width, top: top * rect.height, title: 'Add',
      format: { ...newTextStyle(), size: Number($('size').value) || 20, color: parseColor($('color').value), type: 'text' },
      locate: () => {
        const [x, y] = viewport.convertToViewportPoint(...point);
        // The click marks where the text line sits, so show the typing box exactly where the text will land.
        const lift = refined ? (inlineFormatting.styling()?.size || 20) * viewport.scale * paper.clientWidth / viewport.width * 0.95 : 0;
        return { left: x * paper.clientWidth / viewport.width, top: y * paper.clientHeight / viewport.height - lift, width: 0 };
      },
      handler: (value, style) => placeMark(point, value, style)
    });
    return;
  }
  // Stage 1.37: no picture chosen yet, so open the file picker and put the picture where the person clicked.
  if (refined && $('tool').value === 'image' && !mediaPanel.hasImage()) {
    mediaPanel.pickImage().then(payload => { if (payload) task(() => insertPayload(payload, point)); });
    return;
  }
  task(() => placeMark(point));
};
function runAt(runs, [px, py]) {
  let best, distance = Infinity;
  for (const run of runs) {
    const radians = (run.rotation || 0) * Math.PI / 180, c = Math.cos(radians), s = Math.sin(radians);
    const along = (px - run.x) * c + (py - run.y) * s, up = -(px - run.x) * s + (py - run.y) * c;
    if (along < -2 || along > run.width + 2 || up < -0.3 * run.size || up > run.size) continue;
    const d = Math.abs(up - run.size * 0.35);
    if (d < distance) { distance = d; best = run; }
  }
  return best;
}
if (refined) paper.addEventListener('dblclick', event => {
  if (busy || !viewport || mode !== 'workspace' || editTool !== 'select' || !inlineText.hidden) return;
  const page = activePage();
  if (!page) return;
  event.preventDefault();
  const rect = paper.getBoundingClientRect();
  const left = (event.clientX - rect.left) / rect.width;
  const top = (event.clientY - rect.top) / rect.height;
  const point = viewport.convertToPdfPoint(left * viewport.width, top * viewport.height);
  // Not run as a task: a task locks the page while it runs, and the typing box must take focus at the end.
  (async () => {
    let run;
    if (page.source) {
      try {
        const replaced = replacedText(page);
        run = runAt((await pageRuns(page)).filter(item => !replaced.has(item.key)), point);
      } catch { run = undefined; }
    }
    if (activePage() !== page || editTool !== 'select' || !inlineText.hidden) return;
    clearPick();
    if (run) { editRun(page, run); return; }
    chooseEditTool('text');
    quickText = true;
    await openNewText(left, top, paper.getBoundingClientRect(), point);
  })().catch(() => {});
});
// Stage 1.33 (Edit PDF): new text starts at the size of the nearest line on the page, or 11 pt.
// Once the person changes the size, font or style, that choice is used for the rest of this document.
// A new file starts fresh. Stamps keep their own size.
function textFields() {
  return { ...newTextStyle(), size: Number($('size').value) || DEFAULT_TEXT_SIZE };
}
function rememberDocText(patch) {
  if (!refined) return;
  const next = { ...(docText || textFields()) };
  for (const key of TEXT_KEYS) if (patch[key] !== undefined) next[key] = patch[key];
  docText = next;
  if (editTool === 'text') showDocText();
}
function showDocText() {
  const style = docText || { size: DEFAULT_TEXT_SIZE, fontFamily: 'Helvetica', fontStyle: 'regular', underline: false, strike: false };
  $('size').value = String(style.size);
  if (FONT_FAMILIES.includes(style.fontFamily)) $('font-family').value = style.fontFamily;
  $('font-style').value = style.fontStyle || 'regular';
  $('font-underline').checked = Boolean(style.underline);
  $('font-strike').checked = Boolean(style.strike);
  setupToggles.refresh();
}
function resetDocText() {
  if (!refined) return;
  docText = undefined;
  stampSize = 20;
  if (editTool === 'stamp') $('size').value = String(stampSize); else showDocText();
}
async function nearbyTextSize(page, [x, y]) {
  if (!page?.source) return;
  try {
    const runs = await pageRuns(page);
    let best, distance = Infinity;
    for (const run of runs) {
      if (!(run.size > 0)) continue;
      const radians = (run.rotation || 0) * Math.PI / 180, c = Math.cos(radians), s = Math.sin(radians);
      // Distance from the click to the line, measured along and across the line's own direction.
      const along = (x - run.x) * c + (y - run.y) * s, across = -(x - run.x) * s + (y - run.y) * c;
      const outside = along < 0 ? -along : along > run.width ? along - run.width : 0;
      const d = Math.hypot(outside, across - run.size * 0.35);
      if (d < distance) { distance = d; best = run; }
    }
    return best && Math.min(72, Math.max(4, Math.round(best.size * 2) / 2));
  } catch { return undefined; }
}
async function openNewText(left, top, rect, point) {
  const page = activePage();
  const size = docText?.size ?? (await nearbyTextSize(page, point)) ?? DEFAULT_TEXT_SIZE;
  if (activePage() !== page || !inlineText.hidden || mode !== 'workspace' || $('tool').value !== 'text') return;
  const start = { ...textFields(), ...(docText || {}), size };
  openInline({
    left: left * rect.width, top: top * rect.height, title: 'Add',
    format: { ...start, color: parseColor($('color').value), type: 'text' },
    locate: () => {
      const [x, y] = viewport.convertToViewportPoint(...point);
      // The click marks where the text line sits, so show the typing box exactly where the text will land.
      const lift = (inlineFormatting.styling()?.size || size) * viewport.scale * paper.clientWidth / viewport.width * 0.95;
      return { left: x * paper.clientWidth / viewport.width, top: y * paper.clientHeight / viewport.height - lift, width: 0 };
    },
    handler: async (value, style) => {
      if (style && TEXT_KEYS.some(key => (style[key] ?? false) !== (start[key] ?? false))) rememberDocText(style);
      await placeMark(point, value, style);
    }
  });
}
function cancelInlineText() {
  inlineText.hidden = true;
  fillTarget = undefined;
  // A double-click that ends with nothing typed leaves nothing behind and goes back to normal mode.
  if (quickText) chooseEditTool('select');
  const tool = document.querySelector('.edit-tool-row button[aria-pressed="true"]');
  const target = inlineReturnFocus?.isConnected && inlineReturnFocus !== document.body
    && inlineReturnFocus !== documentScroll ? inlineReturnFocus : tool || documentScroll;
  target.focus({ preventScroll: true });
}
$('cancel-text').onclick = cancelInlineText;
// Stage 1.27: clicking anywhere outside the text box applies it, as in other editors. Esc still cancels.
function finishInlineText() {
  if (inlineText.hidden || busy) return;
  const value = textEntry.value;
  if (!value.trim() && inlineTitle !== 'Replace') { cancelInlineText(); return; }
  if (inlineTitle === 'Replace' && value === inlineOriginal && !inlineStyleChanged()) { cancelInlineText(); return; }
  inlineText.requestSubmit();
}
const inlineStyleChanged = () => JSON.stringify(inlineFormatting.styling() ?? null) !== inlineStyleStart;
// Stage 1.27b: a line already in the PDF gets the same small floating bar as other objects.
// Duplicate and Delete work; forward, back and pin do not apply to text that is part of the page.
let runActions;
if (refined) {
  runActions = document.createElement('div');
  runActions.className = 'object-actions inline-run-actions';
  runActions.setAttribute('role', 'toolbar');
  runActions.setAttribute('aria-label', 'Line actions');
  runActions.hidden = true;
  for (const [name, label, glyph] of [['duplicate', 'Duplicate line', 'duplicate'], ['forward', 'Bring forward', 'forward'],
    ['backward', 'Send backward', 'backward'], ['lock', 'Lock', 'unlock'], ['delete', 'Delete line', 'delete']]) {
    const item = document.createElement('button');
    item.type = 'button';
    item.innerHTML = icon(glyph, 16);
    item.setAttribute('aria-label', label);
    item.title = ['duplicate', 'delete'].includes(name) ? label : label + ' (not available for text that is part of the page)';
    item.disabled = !['duplicate', 'delete'].includes(name);
    if (name === 'delete') item.className = 'danger';
    item.onmousedown = event => event.preventDefault();
    item.onclick = () => name === 'delete' ? deleteRun() : duplicateRun();
    runActions.append(item);
  }
  inlineText.append(runActions);
}
function deleteRun() {
  if (inlineText.hidden || busy || !inlineRun) return;
  const handler = inlineHandler;
  task(() => handler('', undefined));
}
function duplicateRun() {
  if (inlineText.hidden || busy || !inlineRun) return;
  const { page, run, ink } = inlineRun;
  const value = textEntry.value, style = inlineFormatting.styling();
  const changed = value !== inlineOriginal || inlineStyleChanged();
  const handler = inlineHandler;
  let copyIndex;
  task(async () => {
    if (changed && value.trim()) await handler(value, style);
    else cancelInlineText();
    const current = pages.find(item => item.id === page.id);
    if (!current) return;
    const size = Math.round((style?.size ?? run.size) * 10) / 10;
    // Place the copy one line below the original, along the line's own direction.
    const gap = size * 1.3, radians = (run.rotation || 0) * Math.PI / 180;
    const copy = {
      type: 'text', x: run.x + Math.sin(radians) * gap, y: run.y - Math.cos(radians) * gap, size, rotation: current.rotation,
      color: style?.color ?? ink, text: value.trim() ? value : run.text,
      fontFamily: style?.fontFamily ?? run.family, fontStyle: style?.fontStyle ?? run.style,
      ...(style?.underline ? { underline: true } : {}), ...(style?.strike ? { strike: true } : {})
    };
    const spans = value.trim() && style ? rebase(style.spans, style, copy.text, copy) : undefined;
    if (spans) copy.spans = spans;
    copy.textWidth = await validateText(copy.text, copy.size, objectFont(copy), copy);
    const marks = [...current.marks, objectEditor.fit(copy)];
    change(pages.map(item => item === current ? { ...current, marks } : item));
    selectedObject = marks.length - 1;
    if (editTool !== 'select') chooseEditTool('select');
    $('editor-hint').textContent = 'Line duplicated below. Type to change it, then click outside to apply.';
    await render();
    copyIndex = selectedObject;
  }).then(() => { if (copyIndex !== undefined && activePage()?.marks[copyIndex]) editAddedText(copyIndex); });
}
if (refined) {
  let swallowClick = false;
  document.addEventListener('pointerdown', event => {
    if (inlineText.hidden || event.button > 0) return;
    const target = event.target;
    if (!(target instanceof Element) || inlineText.contains(target)
      || target.closest('.inline-text-format, .palette, dialog, .fill-panel')) return;
    if (refined && target.closest('[data-edit-tool="link"]')) openLinkWhenTextLands();
    // A click on the page only applies the text; it does not also start a new text box.
    if (target.closest('.document-scroll') && !target.closest('.fill-fields')) {
      event.preventDefault();
      event.stopPropagation();
      swallowClick = true;
    }
    finishInlineText();
  }, true);
  document.addEventListener('pointerup', () => { if (swallowClick) setTimeout(() => { swallowClick = false; }, 0); }, true);
  document.addEventListener('click', event => {
    if (!swallowClick) return;
    swallowClick = false;
    event.preventDefault();
    event.stopPropagation();
  }, true);
}
inlineText.onkeydown = event => {
  // Stage 1.46 fill mode: Tab applies this box and moves to the next empty one.
  if (event.key === 'Tab' && !event.shiftKey && fillTarget && event.target === textEntry) {
    event.preventDefault();
    fillTarget.next = true;
    if (textEntry.value.trim()) inlineText.requestSubmit();
    else { const from = fillTarget; cancelInlineText(); openNextCell(from); }
    return;
  }
  if (event.key === 'Escape') {
    event.preventDefault();
    cancelInlineText();
  } else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && event.target === textEntry) {
    // Stage 1.46: plain Enter makes a new line; Ctrl+Enter (Cmd+Enter on a Mac) or a click outside applies.
    event.preventDefault();
    inlineText.requestSubmit();
  }
};
inlineText.onsubmit = event => {
  event.preventDefault();
  task(async () => {
    try { await inlineHandler(textEntry.value, inlineFormatting.styling()); }
    catch (error) {
      textError.classList.remove('line-read-note'); textError.textContent = error.message;
      focusAfterTask = textEntry;
    }
  });
};
async function readImage(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const png = bytes[0] === 137 && bytes[1] === 80;
  const probe = await PDFLib.PDFDocument.create();
  const img = await (png ? probe.embedPng(bytes) : probe.embedJpg(bytes));
  return { bytes, png, ratio: img.height / img.width, pxWidth: img.width };
}
const drawTools = ['highlight', 'rectangle', 'whiteout', 'ellipse', 'line', 'arrow', 'blur', 'link'];
const shapeSizes = { rectangle: [120, 60], ellipse: [120, 60], highlight: [150, 16], whiteout: [120, 24], line: [120, 0], arrow: [120, 0], link: [140, 18] };
const LINK_TINT = [0.098, 0.443, 0.761];
function styled(type, page) {
  const mark = { type, rotation: page.rotation, color: parseColor($('color').value) };
  const stroke = Number($('stroke').value) || 2;
  if (type === 'rectangle' || type === 'ellipse') Object.assign(mark, { fill: $('shape-fill').value !== 'outline', stroke });
  if (type === 'line' || type === 'arrow') mark.size = stroke;
  if (type === 'blur') mark.strength = DEFAULT_BLUR;
  // Stage 1.46: a link is an invisible clickable area in the PDF; in the editor it shows as a pale blue box.
  if (type === 'link') return { ...mark, color: LINK_TINT, opacity: 0.16, fill: true };
  if (type !== 'whiteout' && type !== 'blur') mark.opacity = Math.min(1, Math.max(0.05, Number($('opacity').value) / 100 || 1));
  return mark;
}
function clickShape(type, [x, y], page) {
  const [width, height] = shapeSizes[type];
  const radians = page.rotation * Math.PI / 180;
  const mark = styled(type, page);
  if (type === 'line' || type === 'arrow') {
    return { ...mark, x: x - width / 2 * Math.cos(radians), y: y - width / 2 * Math.sin(radians), width };
  }
  return {
    ...mark, width, size: height,
    x: x - (width / 2 * Math.cos(radians) - height / 2 * Math.sin(radians)),
    y: y - (width / 2 * Math.sin(radians) + height / 2 * Math.cos(radians))
  };
}
function dragShape(type, from, to, page) {
  const unit = ([x, y]) => {
    const horizontal = x * viewport.width / paper.clientWidth, vertical = y * viewport.height / paper.clientHeight;
    return type === 'blur'
      ? [Math.max(0, Math.min(viewport.width, horizontal)), Math.max(0, Math.min(viewport.height, vertical))]
      : [horizontal, vertical];
  };
  const [ax, ay] = unit(from);
  const [bx, by] = unit(to);
  const mark = styled(type, page);
  if (type === 'line' || type === 'arrow') {
    const [x0, y0] = viewport.convertToPdfPoint(ax, ay);
    const [x1, y1] = viewport.convertToPdfPoint(bx, by);
    return { ...mark, x: x0, y: y0, width: Math.hypot(x1 - x0, y1 - y0), rotation: Math.atan2(y1 - y0, x1 - x0) * 180 / Math.PI };
  }
  const left = Math.min(ax, bx), right = Math.max(ax, bx), top = Math.min(ay, by), bottom = Math.max(ay, by);
  const [x, y] = viewport.convertToPdfPoint(left, bottom);
  return { ...mark, x, y, width: (right - left) / viewport.scale, size: (bottom - top) / viewport.scale };
}
const pointer = event => {
  const rect = paper.getBoundingClientRect();
  return [event.clientX - rect.left, event.clientY - rect.top];
};
function drawGhost() {
  const [ax, ay] = sketch.from;
  const [bx, by] = sketch.to;
  const style = sketch.ghost.style;
  if (sketch.type === 'line' || sketch.type === 'arrow') {
    Object.assign(style, { left: ax + 'px', top: ay + 'px', width: Math.hypot(bx - ax, by - ay) + 'px', height: '0',
      transformOrigin: '0 0', transform: 'rotate(' + Math.atan2(by - ay, bx - ax) + 'rad)' });
  } else {
    Object.assign(style, { left: Math.min(ax, bx) + 'px', top: Math.min(ay, by) + 'px',
      width: Math.abs(bx - ax) + 'px', height: Math.abs(by - ay) + 'px' });
  }
}
paper.addEventListener('pointerdown', event => {
  if (event.button !== 0 || !armed || busy || !viewport || !drawTools.includes($('tool').value) || editTool === 'existing-text') return;
  event.preventDefault();
  paper.setPointerCapture(event.pointerId);
  const ghost = document.createElement('div');
  ghost.className = 'draw-ghost ' + $('tool').value;
  $('object-layer').append(ghost);
  sketch = { id: event.pointerId, from: pointer(event), to: pointer(event), ghost, type: $('tool').value };
});
paper.addEventListener('pointermove', event => {
  if (!sketch || event.pointerId !== sketch.id) return;
  sketch.to = pointer(event);
  drawGhost();
});
function endSketch(event, finished) {
  if (!sketch || event.pointerId !== sketch.id) return;
  const done = sketch;
  sketch = undefined;
  done.ghost.remove();
  done.to = pointer(event);
  if (!finished || Math.hypot(done.to[0] - done.from[0], done.to[1] - done.from[1]) < 5) return;
  suppressClick = true;
  setTimeout(() => { suppressClick = false; }, 60);
  const page = activePage();
  if (page) {
    const mark = dragShape(done.type, done.from, done.to, page);
    if (mark.type === 'blur' && (mark.width < 1 || mark.size < 1)) return;
    task(() => addMark(page, mark));
  }
}
paper.addEventListener('pointerup', event => endSketch(event, true));
paper.addEventListener('pointercancel', event => endSketch(event, false));
async function addMark(page, mark) {
  const current = pages.find(item => item.id === page.id) || page;
  const marks = [...current.marks, mark];
  change(pages.map(item => item === current ? { ...current, marks } : item));
  selectedObject = marks.length - 1;
  // Stage 1.47a: only the newest object is ticked in the Objects list.
  objectPickAnchor = currentObjectKey(selectedObject);
  objectPicks = objectPickAnchor ? new Set([objectPickAnchor]) : new Set();
  chooseEditTool('select');
  if (mark.type === 'blur') $('editor-hint').replaceChildren(refined ? 'Blur added. Adjust the strength in the bar above the page.' : 'Blur added. Adjust the strength in Properties.', blurWarning());
  else $('editor-hint').textContent = refined ? 'Added. Drag it, use the handles, or change its look in the bar above the page.'
    : 'Added. Drag it, use the handles, or edit it in Properties.';
  await render();
  focusAfterTask = $('object-layer').children[selectedObject];
  if (mark.type === 'link' && !mark.link) { const at = selectedObject; setTimeout(() => openLinkDialog(at, true), 0); }
}
/** Says so when the text just placed or changed runs past the bottom of the page. */
function warnLow() {
  const mark = activePage()?.marks[selectedObject];
  if (refined && mark && objectEditor.tooLow(mark)) $('editor-hint').textContent = TOO_LOW;
}
function newTextStyle() {
  return { fontFamily: $('font-family').value, fontStyle: $('font-style').value,
    underline: $('font-underline').checked, strike: $('font-strike').checked };
}
async function placeMark([x, y], text, style) {
  const page = activePage();
  if (!page) return;
  const type = $('tool').value;
  if (type === 'blur') return;
  if (drawTools.includes(type)) { await addMark(page, clickShape(type, [x, y], page)); return; }
  if (inList(type, 'image', 'signature', 'stamp')) { await insertPayload(await mediaPanel.getPayload(type), [x, y]); return; }
  const size = style?.size ?? Number($('size').value);
  if (!(size >= 1 && size <= 500)) throw Error('Enter a size between 1 and 500 points.');
  const originalColor = parseColor($('color').value);
  const mark = { x, y, type, rotation: page.rotation, ...newTextStyle(), ...style, size, color: style?.color ?? originalColor, text };
  if (type !== 'text' || !mark.spans) delete mark.spans;
  mark.textWidth = await validateText(mark.text, size, objectFont(mark), mark);
  if (style && style.color.some((channel, i) => channel !== originalColor[i])) {
    document.dispatchEvent(new CustomEvent('qdot-style', { detail: { type, color: style.color } }));
  }
  await addMark(page, objectEditor.fit(mark));
  warnLow();
}
// Stage 1.46: a tick, cross or dot is centred on the click, in a font that has these shapes, at the current text size and colour.
async function placeSymbol([x, y], symbol, fixedSize) {
  const page = activePage();
  if (!page) return;
  const size = fixedSize || Number($('size').value) || DEFAULT_TEXT_SIZE;
  const mark = { type: 'text', x, y, rotation: page.rotation, fontFamily: 'DejaVu Sans', fontStyle: 'regular',
    underline: false, strike: false, size, color: parseColor($('color').value), text: symbol };
  mark.textWidth = await validateText(symbol, size, objectFont(mark), mark);
  const turn = mark.rotation * Math.PI / 180, dx = mark.textWidth / 2, dy = size * 0.36;
  mark.x = x - (dx * Math.cos(turn) - dy * Math.sin(turn));
  mark.y = y - (dx * Math.sin(turn) + dy * Math.cos(turn));
  // Unlike other objects, the symbol stays picked, so several boxes can be ticked one after another.
  const current = pages.find(item => item.id === page.id) || page;
  change(pages.map(item => item === current ? { ...current, marks: [...current.marks, mark] } : item));
  selectedObject = -1;
  await render();
  showSymbol();
}

// Stage 1.46: fill mode (from Fill PDF Forms, for PDFs with no form fields). A click inside a drawn box,
// table cell or on a blank line puts the text neatly inside it: left edge with a small margin, centred top
// to bottom, and made smaller if it would not fit. Tab moves on to the next empty box.
const lineCache = new Map();
async function pageLines(page) {
  if (!page.source) return null;
  const key = page.source.number + ':' + page.index + ':' + page.rotation;
  if (!lineCache.has(key)) {
    lineCache.set(key, (async () => {
      const sheet = await page.source.pdf.getPage(page.index + 1);
      return readLines(sheet, sheet.getViewport({ scale: 1, rotation: page.rotation }));
    })().catch(() => null));
  }
  return lineCache.get(key);
}
const cellPad = box => Math.min(4, Math.max(1.5, (box.right - box.left) * 0.04));
// Stage 1.47a: what a dragged object can line up with on the page: its text lines (edges and baselines) and
// drawn lines (signature lines, table rules), in page points at scale 1. Read once per page, in the background.
const snapCache = new Map();
function snapTargetsFor(page) {
  if (!page?.source) return null;
  const key = page.source.number + ':' + page.index + ':' + page.rotation;
  if (!snapCache.has(key)) {
    const entry = { ready: false };
    snapCache.set(key, entry);
    (async () => {
      const view = await baseView(page);
      const [runs, lines] = await Promise.all([pageRuns(page).catch(() => []), pageLines(page)]);
      entry.texts = (runs || []).filter(run => run.text && run.width > 1).map(run => {
        const box = runBox(run, view, 0);
        const upright = Math.abs(((run.rotation || 0) % 360 + 360) % 360) < 0.5 && !page.rotation;
        return { ...box, key: run.key, base: upright ? view.convertToViewportPoint(run.x, run.y)[1] : undefined };
      });
      entry.across = lines?.across || [];
      entry.down = lines?.down || [];
      entry.width = view.width;
      entry.ready = true;
    })().catch(() => { entry.texts = []; entry.across = []; entry.down = []; });
  }
  const entry = snapCache.get(key);
  if (!entry.ready) return null;
  // Stage 1.50: text that was moved or replaced no longer holds other objects (or itself) at its old place.
  const gone = replacedText(page);
  for (const run of textDrag?.runs || []) gone.add(run.key);
  return gone.size ? { ...entry, texts: entry.texts.filter(text => !gone.has(text.key)) } : entry;
}
async function openFillText(left, top, rect, point) {
  const page = activePage();
  if (!page || !inlineText.hidden) return;
  const view = await baseView(page);
  const lines = await pageLines(page);
  const [vx, vy] = view.convertToViewportPoint(...point);
  const box = lines && boxAt(lines, vx, vy);
  if (activePage() !== page || !inlineText.hidden) return;
  if (!box) { openNewText(left, top, rect, point); return; }
  await openFillBox(page, view, box, vx);
}
async function openFillBox(page, view, box, clickX) {
  const preferred = docText?.size ?? (await nearbyTextSize(page, view.convertToPdfPoint((box.left + (box.right ?? box.left)) / 2, box.top ?? box.y))) ?? DEFAULT_TEXT_SIZE;
  let size = preferred, x, y;
  if (box.kind === 'cell') {
    const height = box.bottom - box.top;
    size = Math.max(4, Math.min(preferred, (height - 2) / 0.95));
    x = box.left + cellPad(box);
    y = box.top + height / 2 + size * 0.35;
  } else {
    x = clickX - box.left < 20 ? box.left + 2 : clickX;
    y = box.y - Math.max(2, size * 0.22);
  }
  const point = view.convertToPdfPoint(x, y);
  const start = { ...textFields(), ...(docText || {}), size };
  fillTarget = { page, box, view };
  const target = fillTarget;
  if (box.kind === 'cell') pendingFillKey = boxKey(box);
  const current = viewport.convertToViewportPoint(...point);
  openInline({
    left: current[0] * paper.clientWidth / viewport.width, top: current[1] * paper.clientHeight / viewport.height, title: 'Add',
    format: { ...start, color: parseColor($('color').value), type: 'text' },
    locate: () => {
      const [px, py] = viewport.convertToViewportPoint(...point);
      const lift = (inlineFormatting.styling()?.size || size) * viewport.scale * paper.clientWidth / viewport.width * 0.95;
      return { left: px * paper.clientWidth / viewport.width, top: py * paper.clientHeight / viewport.height - lift, width: 0 };
    },
    handler: async (value, style) => {
      // The look (font, bold, colour) is remembered for the next box; the size that was squeezed to fit is not.
      if (style) rememberDocText({ ...style, size: undefined });
      await placeInBox(target, point, value, style, size);
      if (target.next) setTimeout(() => openNextCell(target), 0);
    }
  });
  $('editor-hint').textContent = box.kind === 'cell'
    ? 'Type, then click outside or press Tab for the next box. Long text gets smaller to fit the box.'
    : 'Type on the line, then click outside or press Tab for the next box.';
}
async function placeInBox(target, point, text, style, size) {
  const { page, box, view } = target;
  const current = pages.find(item => item.id === page.id);
  if (!current) return;
  const chosen = style?.size ?? size;
  const mark = { x: point[0], y: point[1], type: 'text', rotation: current.rotation, ...newTextStyle(), ...style,
    size: chosen, color: style?.color ?? parseColor($('color').value), text };
  if (!mark.spans) delete mark.spans;
  let width = await validateText(text, chosen, objectFont(mark), mark);
  let count = String(text).split(/\r?\n/).length;
  let final = chosen, x, y;
  if (box.kind === 'cell') {
    const pad = cellPad(box), roomX = box.right - box.left - pad * 2, roomY = box.bottom - box.top - 2;
    const fits = (lines, wide, at) => wide * at <= roomX + 0.01 && (0.95 + (lines - 1) * 1.2) * at <= roomY + 0.01;
    if (!fits(count, width / chosen, chosen)) {
      // Too big for the box: first try wrapping onto more lines (plain text only), then make the letters smaller.
      const wrapped = mark.spans ? null : await wrapToFit(text, objectFont(mark), chosen, roomX, roomY);
      if (wrapped) { mark.text = text = wrapped.text; final = wrapped.size; width = wrapped.width * final; count = wrapped.lines; }
      else {
        if (width > roomX) final = final * roomX / width;
        if ((0.95 + (count - 1) * 1.2) * final > roomY) final = roomY / (0.95 + (count - 1) * 1.2);
        width = width * final / chosen;
      }
      final = Math.max(4, Math.floor(final * 10) / 10);
      width = Math.min(width, roomX);
    }
    const block = (0.7 + (count - 1) * 1.2) * final;
    // Stage 1.51: Arabic starts at the right side of the box.
    x = isRtlLine(mark.text) ? Math.max(box.left + pad, box.right - pad - (await validateText(mark.text, final, objectFont(mark), mark))) : box.left + pad;
    y = box.top + (box.bottom - box.top - block) / 2 + 0.7 * final;
  } else {
    [x, y] = view.convertToViewportPoint(...point);
  }
  mark.size = final;
  mark.textWidth = box.kind === 'cell' ? await validateText(mark.text, final, objectFont(mark), mark) : width;
  [mark.x, mark.y] = view.convertToPdfPoint(x, y);
  inlineText.hidden = true;
  change(pages.map(item => item === current ? { ...current, marks: [...current.marks, mark] } : item));
  selectedObject = -1;
  await render();
  if (final < chosen - 0.05) $('editor-hint').textContent = 'Made smaller (' + final + ' pt) to fit the box.';
}
// Finds the largest size (down to 5 pt) at which the words, wrapped onto lines, fit the box.
async function wrapToFit(text, fontName, start, roomX, roomY) {
  const probe = await PDFLib.PDFDocument.create();
  const fonts = new Map();
  const fontFor = async name => { if (!fonts.has(name)) fonts.set(name, await embedPdfFont(probe, name)); return fonts.get(name); };
  const measured = new Map();
  const unit = async piece => {
    if (!measured.has(piece)) {
      measured.set(piece, (await layoutLine([{ t: piece, name: fontName }], fontFor)).width);
    }
    return measured.get(piece);
  };
  const paragraphs = String(text).split(/\r?\n/);
  for (let size = start; size >= 5; size = Math.round((size - 0.25) * 100) / 100) {
    const lines = [];
    let widest = 0, ok = true;
    for (const paragraph of paragraphs) {
      let line = '';
      for (const word of paragraph.split(/ +/)) {
        const tryLine = line ? line + ' ' + word : word;
        if (!line || (await unit(tryLine)) * size <= roomX) { line = tryLine; continue; }
        lines.push(line); line = word;
      }
      lines.push(line);
    }
    for (const line of lines) { const w = await unit(line); widest = Math.max(widest, w); if (w * size > roomX + 0.01) ok = false; }
    if (ok && (0.95 + (lines.length - 1) * 1.2) * size <= roomY + 0.01) return { text: lines.join('\n'), size, width: widest, lines: lines.length };
  }
  return null;
}
async function openNextCell(from) {
  const page = activePage();
  if (!page || page.id !== from.page.id || !inlineText.hidden || mode !== 'workspace') return;
  const lines = await pageLines(page);
  if (!lines) return;
  const cells = allCells(lines);
  const view = from.view;
  const runs = await pageRuns(page).catch(() => []);
  const filled = cell => runs.some(run => {
    const b = runBox(run, view, 0), cx = (b.left + b.right) / 2, cy = (b.top + b.bottom) / 2;
    return cx > cell.left && cx < cell.right && cy > cell.top && cy < cell.bottom;
  }) || (activePage()?.marks || []).some(mark => {
    const [mx, my] = view.convertToViewportPoint(mark.x, mark.y);
    return mx >= cell.left - 1 && mx < cell.right && my > cell.top && my <= cell.bottom + 1;
  });
  const fromTop = from.box.top ?? from.box.y, fromLeft = from.box.left;
  // The box straight below comes first (forms are usually filled down a column), then reading order.
  const box = from.box, fromRight = box.right ?? box.left, fromBottom = box.bottom ?? box.y;
  const overlap = cell => Math.min(cell.right, fromRight) - Math.max(cell.left, fromLeft);
  const below = cells.filter(cell => cell.top >= fromBottom - 4 && cell.top <= fromBottom + 30
    && overlap(cell) > 0.5 * Math.min(cell.right - cell.left, fromRight - fromLeft) && !filled(cell))
    .sort((a, b) => a.top - b.top)[0];
  const after = cells.filter(cell => Math.abs(cell.top - fromTop) > 3 ? cell.top > fromTop : cell.left > fromLeft + 1);
  const next = below || after.find(cell => !filled(cell));
  if (!next) { $('editor-hint').textContent = 'No more empty boxes on this page.'; return; }
  await openFillBox(page, view, next, next.left);
}

// Stage 1.46f: real form fields (a PDF made as a fillable form). They are typed into on the page and in the list.
async function loadFormFields(source) {
  formState = null;
  if (!source?.bytes) return false;
  try {
    const info = await formModel.inspectForm(source.bytes);
    formState = { source, flatten: false, models: new Map(info.editable.map(model => [model.name, model])),
      values: new Map(info.editable.map(model => [model.name, model.initial])) };
    fillCache.clear();
    return true;
  } catch { return false; }
}
const sameValue = (a, b) => JSON.stringify(a ?? '') === JSON.stringify(b ?? '');
function formEdits() {
  if (!formState) return [];
  return [...formState.models.values()].map(model => ({ model, value: formState.values.get(model.name) }))
    .filter(({ model, value }) => !sameValue(value, model.initial));
}
let filledCopy;
// When pages are moved or removed, the form cannot travel with them, so the answers are fixed onto the pages.
async function filledFormCopy(edits) {
  const signature = JSON.stringify(edits.map(({ model, value }) => [model.name, value]));
  if (filledCopy?.signature !== signature) {
    const doc = await PDFLib.PDFDocument.load(formState.source.bytes, { updateMetadata: false });
    await formModel.applyEdits(doc, edits);
    doc.getForm().flatten({ updateFieldAppearances: false });
    filledCopy = { signature, doc };
  }
  return filledCopy.doc;
}
function setFormValue(name, value) {
  if (!formState?.models.has(name)) return;
  if (sameValue(formState.values.get(name), value)) return;
  formState.values.set(name, value);
  formRevision++;
}
const humanName = name => String(name).split('.').pop().replace(/[_-]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/\s+/g, ' ').trim()
  .replace(/^./, letter => letter.toUpperCase());

// Stage 1.46e: the Form boxes column, and Date. A box on the list is known by its edges (rounded points).
const boxKey = box => [box.left, box.top, box.right, box.bottom].map(value => Math.round(value)).join(',');
const fillCache = new Map();
// The empty boxes of a page (cells with no printed words or pictures inside), each named after the words beside it.
const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/;
function fillCells(page) {
  if (!page?.source) return Promise.resolve(null);
  const key = page.source.number + ':' + page.index + ':' + page.rotation;
  if (!fillCache.has(key)) {
    fillCache.set(key, (async () => {
      const view = await baseView(page);
      const lines = await pageLines(page);
      if (!lines) return { view, cells: [] };
      const sheet = await page.source.pdf.getPage(page.index + 1);
      const content = await sheet.getTextContent();
      const items = content.items.filter(item => item.str && item.str.trim()).map(item => {
        const [a, b, c, d, e, f] = item.transform, size = Math.hypot(c, d) || Math.hypot(a, b) || 10;
        const width = item.width || 0, ux = a / (Math.hypot(a, b) || 1), uy = b / (Math.hypot(a, b) || 1);
        const corners = [[e, f], [e + ux * width, f + uy * width], [e - uy * size * 0.8, f + ux * size * 0.8],
          [e + ux * width - uy * size * 0.8, f + uy * width + ux * size * 0.8]].map(([x, y]) => view.convertToViewportPoint(x, y));
        const xs = corners.map(p => p[0]), ys = corners.map(p => p[1]);
        const box = { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
        return { text: item.str, size, b: box, cx: (box.left + box.right) / 2, cy: (box.top + box.bottom) / 2 };
      });
      const overlap = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
      const inside = (cell, item) => item.cx > cell.left && item.cx < cell.right && item.cy > cell.top && item.cy < cell.bottom
        || overlap(cell, item.b) > 0.4 * Math.max(1, (item.b.right - item.b.left) * (item.b.bottom - item.b.top));
      // Words of one cell in reading order: line by line, right to left for Arabic and Hebrew.
      const words = list => {
        const rows = [];
        for (const item of [...list].sort((a, b) => a.cy - b.cy)) {
          const row = rows.find(r => Math.abs(r.cy - item.cy) < Math.max(3, item.size * 0.4));
          if (row) row.items.push(item); else rows.push({ cy: item.cy, items: [item] });
        }
        return rows.map(row => {
          const rtl = row.items.some(item => RTL.test(item.text));
          const ordered = row.items.sort((a, b) => rtl ? b.cx - a.cx : a.cx - b.cx);
          let text = '';
          ordered.forEach((item, i) => {
            const before = ordered[i - 1];
            const gap = before ? (rtl ? before.b.left - item.b.right : item.b.left - before.b.right) : 0;
            // Right-to-left pieces often carry stray spaces at the wrong end, so spaces come only from the gaps.
            const piece = rtl ? item.text.trim() : item.text;
            text += before && gap > item.size * 0.18 && !/\s$/.test(text) && !/^\s/.test(piece) ? ' ' + piece : piece;
          });
          return text;
        }).join(' ');
      };
      const tidy = text => { const plain = text.replace(/\s+/g, ' ').replace(/[\s:：.]+$/, '').trim(); return plain.length > 48 ? plain.slice(0, 46).trim() + '…' : plain; };
      const pictures = lines.images || [];
      // Stage 1.46f: the real fields on this page, with their places on the page.
      const fields = [];
      if (formState?.source === page.source) {
        const byName = new Map();
        for (const note of await sheet.getAnnotations({ intent: 'display' }).catch(() => [])) {
          const model = note.subtype === 'Widget' && !note.hidden && formState.models.get(note.fieldName);
          if (!model) continue;
          const [x1, y1, x2, y2] = view.convertToViewportRectangle(note.rect);
          const box = { left: Math.min(x1, x2), right: Math.max(x1, x2), top: Math.min(y1, y2), bottom: Math.max(y1, y2) };
          if (!byName.has(model.name)) byName.set(model.name, { model, widgets: [] });
          byName.get(model.name).widgets.push({ box, button: note.buttonValue ?? note.exportValue, fontSize: note.defaultAppearanceData?.fontSize || 0,
            multiLine: Boolean(note.multiLine), align: note.textAlignment || 0, comb: Boolean(note.comb), maxLen: note.maxLen || 0 });
        }
        fields.push(...byName.values());
      }
      const underField = cell => fields.some(field => field.widgets.some(widget => overlap(cell, widget.box) > 0.3 * (widget.box.right - widget.box.left) * (widget.box.bottom - widget.box.top)));
      const cells = allCells(lines).filter(cell => cell.bottom - cell.top >= 9
        && !items.some(item => inside(cell, item))
        && !pictures.some(picture => overlap(cell, picture) > 0.3 * (cell.right - cell.left) * (cell.bottom - cell.top))
        && !underField(cell));
      // The name beside a box: the nearest words on the same row, left or right.
      const besideWords = box => {
        let best = null, gap = Infinity;
        for (const item of items) {
          if (item.cy < box.top - 2 || item.cy > box.bottom + 2) continue;
          const away = item.b.right <= box.left + 2 ? box.left - item.b.right : item.b.left >= box.right - 2 ? item.b.left - box.right : Infinity;
          if (away < gap) { gap = away; best = item; }
        }
        if (!best || gap > 260) return '';
        const home = boxAt(lines, best.cx, best.cy);
        const separate = home?.kind === 'cell' && home.bottom - home.top < 60 && (home.right <= box.left + 2 || home.left >= box.right - 2);
        if (separate) return tidy(words(items.filter(item => inside(home, item))));
        const leftSide = best.b.right <= box.left + 2;
        return tidy(words(items.filter(item => Math.abs(item.cy - best.cy) < 3
          && (leftSide ? item.b.right <= box.left + 2 && box.left - item.b.right < 160 : item.b.left >= box.right - 2 && item.b.left - box.right < 160))));
      };
      const fieldEntries = fields.map(({ model, widgets }) => {
        const top = widgets.reduce((a, b) => a.box.top <= b.box.top ? a : b);
        const custom = model.label && model.label !== model.name;
        let label = custom ? tidy(model.label) : '';
        if (!label && model.type !== 'radio') label = besideWords(top.box);
        if (!label && model.type === 'radio') {
          // A choice group is named by the words in front of its first button, not by one option's own label.
          const left = widgets.reduce((a, b) => a.box.left <= b.box.left ? a : b).box;
          const before = items.filter(item => item.cy > left.top - 3 && item.cy < left.bottom + 3 && item.b.right <= left.left + 2).sort((a, b) => b.b.right - a.b.right);
          if (before.length) label = tidy(words(before.slice(0, 4).filter(item => left.left - item.b.right < 220)));
        }
        return { kind: 'field', key: 'f:' + model.name, name: model.name, model, widgets, label: label || humanName(model.name),
          box: { left: Math.min(...widgets.map(w => w.box.left)), top: Math.min(...widgets.map(w => w.box.top)),
            right: Math.max(...widgets.map(w => w.box.right)), bottom: Math.max(...widgets.map(w => w.box.bottom)) } };
      }).sort((a, b) => Math.abs(a.box.top - b.box.top) > 3 ? a.box.top - b.box.top : a.box.left - b.box.left);
      const named = cells.map((cell, i) => {
        // The nearest words on the same row, left or right; otherwise the words just above.
        let best = null, gap = Infinity;
        for (const item of items) {
          if (item.cy < cell.top || item.cy > cell.bottom) continue;
          const away = item.b.right <= cell.left + 2 ? cell.left - item.b.right : item.b.left >= cell.right - 2 ? item.b.left - cell.right : Infinity;
          if (away < gap) { gap = away; best = item; }
        }
        let label = '', beside = Boolean(best && gap < 260);
        if (beside) {
          const home = boxAt(lines, best.cx, best.cy);
          label = tidy(home?.kind === 'cell' && home.bottom - home.top < 60 ? words(items.filter(item => inside(home, item))) : best.text);
        }
        if (!label) {
          const above = items.filter(item => item.cx > cell.left && item.cx < cell.right && item.b.bottom <= cell.top + 2 && item.b.bottom >= cell.top - 24)
            .sort((a, b) => b.b.bottom - a.b.bottom);
          if (above.length) label = tidy(words(above.filter(item => Math.abs(item.cy - above[0].cy) < 3)));
        }
        return { key: boxKey(cell), box: cell, label, beside };
      // A thin strip with nothing written beside it is a gap between two tables, not a box to fill.
      }).filter(entry => entry.beside || entry.box.bottom - entry.box.top >= 16);
      return { view, fields: fieldEntries, cells: named.map((entry, i) => ({ ...entry, named: Boolean(entry.label), label: entry.label || 'Box ' + (i + 1) })) };
    })().catch(() => null));
  }
  return fillCache.get(key);
}
function marksInBox(page, view, box) {
  const found = [];
  (page.marks || []).forEach((mark, index) => {
    if (mark.type !== 'text') return;
    const [mx, my] = view.convertToViewportPoint(mark.x, mark.y);
    if (mx >= box.left - 1 && mx < box.right && my > box.top && my <= box.bottom + 1) found.push({ ...mark, index });
  });
  return found;
}
async function fillBoxes(page) {
  const found = await fillCells(page);
  const current = pages.find(item => item.id === page.id) || page;
  if (!found) return null;
  return { view: found.view, boxes: [
    ...(found.fields || []).map(field => ({ ...field, value: formState?.values.get(field.name), marks: [] })),
    ...found.cells.map(cell => ({ ...cell, marks: marksInBox(current, found.view, cell.box) }))] };
}
async function fillOpen(page, view, box, key) {
  if (mode !== 'workspace' || activePage()?.id !== page.id || !inlineText.hidden) return;
  if (editTool !== 'text') chooseEditTool('text');
  const words = marksInBox(activePage(), view, box).find(mark => !/^[✓✕●]$/.test(mark.text));
  if (words) { pendingFillKey = key; editAddedText(words.index); return; }
  await openFillBox(activePage(), view, box, box.left);
}
function fillMirror(value) {
  if (inlineText.hidden) return;
  textEntry.value = value;
  autosize();
}
// ✓ ✕ ● from the list go in the middle of the box; pressing the same one again takes it away.
async function boxSymbol(page, view, box, symbol) {
  const current = pages.find(item => item.id === page.id);
  if (!current || activePage()?.id !== current.id) return;
  const same = marksInBox(current, view, box).filter(mark => mark.text === symbol).map(mark => mark.index);
  if (same.length) {
    change(pages.map(item => item === current ? { ...current, marks: current.marks.filter((_, i) => !same.includes(i)) } : item));
    selectedObject = -1;
    await render();
    return;
  }
  const height = box.bottom - box.top, width = box.right - box.left;
  const size = Math.max(5, Math.min(docText?.size ?? DEFAULT_TEXT_SIZE, height * 0.72, width * 0.8));
  await placeSymbol(view.convertToPdfPoint((box.left + box.right) / 2, (box.top + box.bottom) / 2), symbol, size);
  if (!pendingSymbol) showSymbol();
}
async function boxDate(page, view, box) {
  const current = pages.find(item => item.id === page.id);
  if (!current || activePage()?.id !== current.id) return;
  const preferred = docText?.size ?? (await nearbyTextSize(current, view.convertToPdfPoint((box.left + box.right) / 2, box.top))) ?? DEFAULT_TEXT_SIZE;
  const size = Math.max(4, Math.min(preferred, (box.bottom - box.top - 2) / 0.95));
  await placeInBox({ page: current, box, view }, view.convertToPdfPoint(box.left, box.bottom), todayText(), undefined, size);
}
// The toolbar Date: inside a box in fill mode it sits neatly in the box; elsewhere it starts at the click.
async function placeDate(point) {
  const page = activePage();
  if (!page) return;
  pendingSymbol = '';
  showSymbol();
  if (fillMode && page.source) {
    const view = await baseView(page);
    const lines = await pageLines(page);
    const [vx, vy] = view.convertToViewportPoint(...point);
    const box = lines && boxAt(lines, vx, vy);
    if (box?.kind === 'cell') { await boxDate(page, view, box); return; }
  }
  const size = docText?.size ?? (Number($('size').value) || DEFAULT_TEXT_SIZE);
  const mark = { x: point[0], y: point[1], type: 'text', rotation: page.rotation, ...newTextStyle(), ...(docText || {}),
    size, color: parseColor($('color').value), text: todayText() };
  delete mark.spans;
  const turn = mark.rotation * Math.PI / 180, dy = size * 0.35;
  mark.x = point[0] + dy * Math.sin(turn);
  mark.y = point[1] - dy * Math.cos(turn);
  mark.textWidth = await validateText(mark.text, size, objectFont(mark), mark);
  await addMark(page, mark);
  $('editor-hint').textContent = 'Date added. Drag it to move it, or double-click it to change it.';
}
let fillPanel;
function startFillPanel() {
  if (fillPanel || !fillMode) return;
  const sidebar = $('properties').parentElement;
  if (!sidebar?.classList.contains('edit-object-sidebar')) return;
  fillPanel = createFillPanel({
    frame: paperFrame, objects: $('object-layer'), inline: inlineText, entry: textEntry,
    page: activePage, boxes: fillBoxes, open: fillOpen, mirror: fillMirror,
    symbol: boxSymbol, date: boxDate, finish: finishInlineText, cancel: cancelInlineText,
    activeKey: () => fillActiveKey, busy: () => busy, task: job => task(job),
    setField: setFormValue, today: () => todayText(),
    lockAnswers: value => { if (formState) { if (value !== undefined) { formState.flatten = value; formRevision++; } return formState.flatten; } }
  });
  sidebar.querySelector('.edit-object-sheet-toggle')?.after(fillPanel.element);
  // ✓ ✕ ● and Date stay in the top bar whatever tool is picked, and also while typing.
  const options = $('editor').querySelector('.edit-options');
  if (options && !options.querySelector('.fill-marks')) {
    const marks = document.createElement('div');
    marks.className = 'fill-marks';
    marks.append(symbolPicks, ...(datePick ? [datePick.parentElement] : []));
    options.insertBefore(marks, options.querySelector('.grid-options'));
  }
  sidebar.classList.add('with-fill-panel');
  // The objects list starts folded so the boxes have the room; it opens with one click.
  const fold = sidebar.querySelector('.edit-object-fold');
  if (fold?.getAttribute('aria-expanded') === 'true') fold.click();
  new MutationObserver(fillPanel.refresh).observe($('edit-page-number'), { childList: true, characterData: true, subtree: true });
  fillPanel.refresh();
}

// Stage 1.46: links. A link is a clickable area (drawn with the Link tool, or put over an object) that opens
// a web address, starts an email, or jumps to a page of this PDF.
if (refined && ![...$('tool').options].some(option => option.value === 'link')) $('tool').add(new Option('Link', 'link'));
function linkFor(index) {
  const page = activePage();
  const mark = page?.marks[index];
  if (!mark) return;
  if (mark.type === 'link') { openLinkDialog(index, false); return; }
  // Cover the selected object with a new link area of the same size.
  const item = $('object-layer').children[index];
  if (!item) return;
  // Stage 1.47a: the link takes the exact size of the text, picture or shape (not its outer frame).
  const sheet = paper.getBoundingClientRect();
  const outer = item.getBoundingClientRect();
  const inner = item.querySelector('.object-text-content, img, canvas, svg')?.getBoundingClientRect();
  const box = inner && inner.width > 2 && inner.height > 2 ? {
    left: Math.max(outer.left, inner.left), top: Math.max(outer.top, inner.top),
    right: Math.min(outer.right, inner.right), bottom: Math.min(outer.bottom, inner.bottom) } : outer;
  const link = dragShape('link', [box.left - sheet.left, box.top - sheet.top], [box.right - sheet.left, box.bottom - sheet.top], page);
  void task(() => addMark(page, link));
}
function openLinkDialog(index, isNew) {
  const page = activePage();
  const mark = page?.marks[index];
  if (!mark || mark.type !== 'link' || mode !== 'workspace') return;
  const link = mark.link || { kind: 'url' };
  const pageNumber = Math.max(1, pages.findIndex(item => item.id === link.pageId) + 1) || 1;
  const dialog = document.createElement('dialog');
  dialog.className = 'repeat-dialog link-dialog';
  dialog.setAttribute('aria-labelledby', 'link-title');
  const form = document.createElement('form');
  form.method = 'dialog';
  const esc = text => String(text ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  form.innerHTML = '<h2 id="link-title">' + (isNew ? 'Add a link' : 'Change link') + '</h2>'
    + '<p>Clicking this area in the PDF will:</p><fieldset><legend>Open</legend>'
    // Stage 1.47a: the three choices line up in two columns; the page is picked from a list of this PDF's pages.
    + '<div class="link-rows">'
    + '<label class="link-choice"><input type="radio" name="kind" value="url"> A web page</label><input type="text" name="url" inputmode="url" placeholder="e.g. qdotpdf.com" aria-label="Web address">'
    + '<label class="link-choice"><input type="radio" name="kind" value="email"> An email to</label><input type="text" name="email" inputmode="email" placeholder="name@example.com" aria-label="Email address">'
    + '<label class="link-choice"><input type="radio" name="kind" value="page"> Page</label><span class="link-page"><select name="page" aria-label="Page number">'
    + pages.map((_, i) => '<option value="' + (i + 1) + '">' + (i + 1) + '</option>').join('') + '</select> of ' + pages.length + '</span>'
    + '</div>'
    + '</fieldset><p class="repeat-note">The link area is invisible in the saved PDF. Readers see a hand pointer over it.</p>'
    + '<small class="repeat-error" role="alert"></small>'
    + '<div class="repeat-buttons">' + (isNew ? '' : '<button type="button" class="repeat-remove">Remove link</button>')
    + '<span></span><button type="button" class="repeat-cancel">Cancel</button><button type="submit" class="primary">' + (isNew ? 'Add link' : 'Save') + '</button></div>';
  dialog.append(form);
  form.elements.url.value = link.url || '';
  form.elements.email.value = link.email || '';
  form.elements.page.value = String(pageNumber);
  form.querySelector('input[value="' + link.kind + '"]').checked = true;
  for (const name of ['url', 'email', 'page']) for (const type of ['focus', 'change']) form.elements[name].addEventListener(type, () => { form.querySelector('input[value="' + name + '"]').checked = true; });
  let saved = false;
  const dropNew = () => {
    if (!isNew || saved) return;
    const current = activePage();
    if (current?.marks[index]?.type === 'link' && !current.marks[index].link) {
      change(pages.map(item => item === current ? { ...current, marks: current.marks.filter((_, i) => i !== index) } : item));
      selectedObject = -1;
      void render();
    }
  };
  form.querySelector('.repeat-cancel').onclick = () => dialog.close();
  const remove = form.querySelector('.repeat-remove');
  if (remove) remove.onclick = () => {
    saved = true;
    dialog.close();
    const current = activePage();
    change(pages.map(item => item === current ? { ...current, marks: current.marks.filter((_, i) => i !== index) } : item));
    selectedObject = -1;
    void render();
    $('editor-hint').textContent = 'Link removed. Use Undo to bring it back.';
  };
  form.onsubmit = event => {
    event.preventDefault();
    const kind = form.elements.kind.value;
    const error = message => { form.querySelector('.repeat-error').textContent = message; form.elements[kind].focus(); };
    let next;
    if (kind === 'url') {
      const url = form.elements.url.value.trim();
      if (!/^([a-z][a-z0-9+.-]*:\/\/)?[^\s/$.?#][^\s]*\.[^\s]{2,}/i.test(url) && !/^(https?|mailto|tel):/i.test(url)) { error('Write a web address, for example qdotpdf.com.'); return; }
      next = { kind, url };
    } else if (kind === 'email') {
      const email = form.elements.email.value.trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { error('Write an email address, for example name@example.com.'); return; }
      next = { kind, email };
    } else {
      const number = Number(form.elements.page.value);
      if (!Number.isInteger(number) || number < 1 || number > pages.length) { error('Choose a page from 1 to ' + pages.length + '.'); return; }
      next = { kind, pageId: pages[number - 1].id };
    }
    saved = true;
    dialog.close();
    const current = activePage();
    const label = 'Link: ' + (kind === 'page' ? 'page ' + form.elements.page.value : kind === 'email' ? next.email : next.url.replace(/^https?:\/\//i, ''));
    change(pages.map(item => item === current
      ? { ...current, marks: current.marks.map((other, i) => i === index ? { ...other, link: next, label } : other) } : item));
    selectedObject = index;
    void render();
    $('editor-hint').textContent = 'Link saved. It works in the downloaded PDF.';
  };
  dialog.onclose = () => { dropNew(); dialog.remove(); };
  document.body.append(dialog);
  dialog.showModal();
  (form.elements[link.kind] || form.elements.url).focus();
}

// ---- Stage 1.47b: pick up the pictures (and point out the text) already in the PDF -------------------------
// Point at a picture of the page: a teal outline. Click it: a small bar offers Move & resize, Replace,
// Save image, Copy and Delete. Moving, replacing or deleting covers the original and takes it out of the saved
// file. Text already in the PDF gets a dashed outline with a reminder that a double-click edits it.
const pictureCache = new Map();
// Signing should never shift the words of a document by accident, so Sign PDF leaves its text in place.
const canDragText = refined && !/sign-pdf/.test(location.pathname);
let textDrag;
const runsReady = new Map();
function pageKey(page) { return page.source ? page.source.number + ':' + page.index : ''; }
function picturesFor(page) {
  if (!refined || !page?.source) return null;
  const key = pageKey(page);
  if (!pictureCache.has(key)) {
    const entry = { list: null };
    pictureCache.set(key, entry);
    entry.ready = (async () => {
      const sheet = await page.source.pdf.getPage(page.index + 1);
      entry.sheet = sheet;
      entry.list = await readImages(sheet);
    })().catch(() => { entry.list = []; });
  }
  const entry = pictureCache.get(key);
  const removed = page.marks.filter(mark => mark.removeImage).map(mark => mark.removeImage);
  return entry.list ? { sheet: entry.sheet, list: entry.list.filter(item => !removed.some(r =>
    Math.abs(r.left - item.left) < 1 && Math.abs(r.bottom - item.bottom) < 1 && Math.abs(r.right - item.right) < 1 && Math.abs(r.top - item.top) < 1)) } : null;
}
function runsFor(page) {
  if (!page?.source) return null;
  const key = pageKey(page) + ':' + page.rotation;
  if (!runsReady.has(key)) { runsReady.set(key, null); pageRuns(page).then(runs => runsReady.set(key, runs || []), () => runsReady.set(key, [])); }
  return runsReady.get(key);
}
const pickLayer = document.createElement('div');
pickLayer.className = 'pdf-pick-layer';
pickLayer.setAttribute('aria-hidden', 'true');
textLayer.after(pickLayer);
const hoverBox = document.createElement('div');
hoverBox.className = 'pdf-pick-hover';
hoverBox.hidden = true;
const hoverTag = document.createElement('span');
hoverTag.className = 'pdf-pick-tag';
hoverBox.append(hoverTag);
const pickedBox = document.createElement('div');
pickedBox.className = 'pdf-pick-selected';
pickedBox.hidden = true;
const pickedTag = document.createElement('span');
pickedTag.className = 'pdf-pick-tag solid';
pickedTag.textContent = 'Picture from the PDF';
pickedBox.append(pickedTag);
const pickBar = document.createElement('div');
pickBar.className = 'pdf-pick-bar';
pickBar.hidden = true;
pickLayer.append(hoverBox, pickedBox);
paperFrame.append(pickBar);
let picked = null; // a picture { pageId, item, sheet } or text { pageId, runs, paragraph }
const PICK_ACTIONS = [
  ['move', 'Move & resize', '<path d="M12 3v18M3 12h18M12 3 9.5 5.5M12 3l2.5 2.5M12 21l-2.5-2.5M12 21l2.5-2.5M3 12l2.5-2.5M3 12l2.5 2.5M21 12l-2.5-2.5M21 12l-2.5 2.5"/>'],
  ['replace', 'Replace', '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m7 16 4-4 3 3 2-2 3 3"/><circle cx="9" cy="9" r="1.5"/>'],
  ['save', 'Save image', '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>'],
  ['copy', 'Copy', '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>'],
  ['repeat', 'Repeat on pages', iconPath('repeat')],
  ['delete', 'Delete', '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>']
];
for (const [name, label, path] of PICK_ACTIONS) {
  const action = document.createElement('button');
  action.type = 'button';
  action.dataset.pick = name;
  action.dataset.tip = label;
  action.setAttribute('aria-label', label);
  action.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + path + '</svg>';
  if (name === 'delete') action.classList.add('danger');
  action.onclick = event => { event.stopPropagation(); void pictureAction(name); };
  pickBar.append(action);
}
const textBar = document.createElement('div');
textBar.className = 'pdf-pick-bar pdf-text-bar';
textBar.hidden = true;
textBar.setAttribute('role', 'toolbar');
textBar.setAttribute('aria-label', 'Text from the PDF');
for (const [name, label, path] of [
  ['move', 'Move', PICK_ACTIONS[0][2]],
  ['edit', 'Edit words', '<path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4"/>'],
  ['paragraph', 'Whole paragraph', '<path d="M4 6h16M4 10h16M4 14h16M4 18h10"/>'],
  PICK_ACTIONS[3], PICK_ACTIONS[4], PICK_ACTIONS[5]
]) {
  const action = document.createElement('button');
  action.type = 'button';
  action.dataset.pick = name;
  action.dataset.tip = label;
  action.title = label;
  action.setAttribute('aria-label', label);
  action.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + path + '</svg>';
  if (name === 'paragraph') action.classList.add('tinted');
  if (name === 'delete') action.classList.add('danger');
  action.onclick = event => { event.stopPropagation(); void textAction(name); };
  textBar.append(action);
}
paperFrame.append(textBar);
const replacePicker = document.createElement('input');
replacePicker.type = 'file';
replacePicker.accept = 'image/png,image/jpeg';
replacePicker.hidden = true;
paperFrame.append(replacePicker);
/** Screen box (in pixels inside the page) of a box given in page space. */
function screenBox(item) {
  const k = paper.clientWidth / viewport.width;
  const corners = [[item.left, item.bottom], [item.right, item.bottom], [item.left, item.top], [item.right, item.top]]
    .map(([x, y]) => viewport.convertToViewportPoint(x, y));
  const xs = corners.map(c => c[0] * k), ys = corners.map(c => c[1] * k);
  return { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) };
}
function placeBox(node, box) {
  Object.assign(node.style, { left: box.left + 'px', top: box.top + 'px', width: (box.right - box.left) + 'px', height: (box.bottom - box.top) + 'px' });
}
function pointOnPage(event) {
  const rect = paper.getBoundingClientRect();
  const x = event.clientX - rect.left, y = event.clientY - rect.top;
  return { x, y, pdf: viewport.convertToPdfPoint(x * viewport.width / rect.width, y * viewport.height / rect.height) };
}
function pictureAt(page, [px, py]) {
  const found = picturesFor(page);
  if (!found) return null;
  const hits = found.list.filter(item => px >= item.left && px <= item.right && py >= item.bottom && py <= item.top);
  // Words on top of a stamp or header picture stay easy to pick.
  if (hits.some(item => item.inForm)) {
    const [vx, vy] = viewport.convertToViewportPoint(px, py), k = paper.clientWidth / viewport.width;
    if (textAt(page, { x: vx * k, y: vy * k })) return null;
  }
  hits.sort((a, b) => (a.right - a.left) * (a.top - a.bottom) - (b.right - b.left) * (b.top - b.bottom));
  return hits[0] ? { item: hits[0], sheet: found.sheet } : null;
}
function canPick() {
  return refined && mode === 'workspace' && !busy && !armed && editTool === 'select' && viewport && inlineText.hidden && !document.querySelector('dialog[open]');
}
function clearPick() {
  picked = null;
  pickedBox.hidden = true;
  pickBar.hidden = true;
  textBar.hidden = true;
  showEachBox([]);
}
function showPick() {
  const page = activePage();
  if (!picked || !page || page.id !== picked.pageId || !viewport) { clearPick(); return; }
  const words = picked.runs, marks = picked.marks || [];
  if (marks.some(mark => !page.marks.includes(mark))) { clearPick(); return; } // undone or changed meanwhile
  const bar = words ? textBar : pickBar;
  // Things picked one by one each get their own outline: lines in between that are not picked stay put.
  const boxes = !words ? [screenBox(picked.item)] : [...(picked.whole ? [runsBox(words)] : words.map(run => runsBox([run]))), ...marks.map(mark => markBox(page, mark))];
  const box = { left: Math.min(...boxes.map(b => b.left)), top: Math.min(...boxes.map(b => b.top)),
    right: Math.max(...boxes.map(b => b.right)), bottom: Math.max(...boxes.map(b => b.bottom)) };
  placeBox(pickedBox, boxes[0]);
  showEachBox(boxes.slice(1));
  pickedBox.hidden = false;
  const count = words ? words.length + marks.length : 1;
  pickedTag.textContent = !words ? 'Picture from the PDF' : marks.length ? count + (count > 1 ? ' items picked' : ' item picked')
    : picked.whole ? 'Paragraph from the PDF' : count > 1 ? count + ' lines picked' : 'Text from the PDF';
  pickBar.hidden = Boolean(words);
  textBar.hidden = !words;
  if (!words) for (const action of pickBar.children) action.hidden = Boolean(picked.item.inForm) && ['move', 'replace', 'delete'].includes(action.dataset.pick);
  const repeat = bar.querySelector('[data-pick="repeat"]'), single = pages.length < 2;
  repeat.setAttribute('aria-disabled', String(single));
  repeat.dataset.tip = single ? NO_REPEAT : 'Repeat on pages';
  repeat.setAttribute('aria-label', repeat.dataset.tip);
  repeat.removeAttribute('title');
  if (words) for (const action of textBar.children) {
    const name = action.dataset.pick;
    // With other objects in the pick, everything is moved by dragging; only Delete makes sense for all of them.
    action.hidden = name === 'paragraph' ? count > 1 || picked.paragraph.length < 2 : name !== 'delete' && (marks.length > 0 || (['edit', 'repeat'].includes(name) && blocksOf(words).length > 1));
  }
  const width = bar.offsetWidth || 200;
  const left = Math.min(Math.max(0, box.right + 10), paper.clientWidth - width);
  const below = left < box.right && box.right + 10 + width > paper.clientWidth;
  Object.assign(bar.style, below
    ? { left: Math.max(0, Math.min(box.left, paper.clientWidth - width)) + 'px', top: (box.top > (words ? 72 : 48) ? box.top - (words ? 68 : 44) : box.bottom + 8) + 'px' }
    : { left: left + 'px', top: Math.max(0, (box.top + box.bottom) / 2 - 18) + 'px' });
}
paper.addEventListener('pointermove', event => {
  if (!canPick() || sketch || textDrag) { hoverBox.hidden = true; return; }
  const page = activePage();
  if (!page) return;
  const at = pointOnPage(event);
  const picture = pictureAt(page, at.pdf);
  if (picture && !(picked && picked.item === picture.item)) {
    placeBox(hoverBox, screenBox(picture.item));
    hoverBox.className = 'pdf-pick-hover picture';
    hoverTag.textContent = 'Picture from the PDF · click to pick it';
    hoverBox.hidden = false;
    paper.style.cursor = 'pointer';
    return;
  }
  paper.style.cursor = '';
  const runs = runsFor(page);
  const gone = replacedText(page);
  const run = !picture && runs?.find(item => {
    if (gone.has(item.key)) return false;
    const box = runBox(item, viewport, 1);
    const k = viewport.width / paper.clientWidth;
    return at.x * k >= box.left && at.x * k <= box.right && at.y * k >= box.top && at.y * k <= box.bottom;
  });
  if (run && !replacedText(page).has(run.key)) {
    const k = paper.clientWidth / viewport.width;
    const box = runBox(run, viewport, 1);
    placeBox(hoverBox, { left: box.left * k, top: box.top * k, right: box.right * k, bottom: box.bottom * k });
    hoverBox.className = 'pdf-pick-hover text';
    hoverTag.textContent = canDragText ? 'Text from the PDF · drag to move · double-click to edit' : 'Text from the PDF · double-click to edit';
    hoverBox.hidden = Boolean(picked?.runs?.includes(run));
    if (canDragText) paper.style.cursor = 'move';
    return;
  }
  hoverBox.hidden = true;
});
paper.addEventListener('pointerleave', () => { hoverBox.hidden = true; paper.style.cursor = ''; });
function pickPictureAt(event) {
  if (!canPick()) { clearPick(); return; }
  const page = activePage();
  const picture = page && pictureAt(page, pointOnPage(event).pdf);
  if (!picture) { if (!pickTextAt(event)) clearPick(); return; }
  picked = { pageId: page.id, item: picture.item, sheet: picture.sheet };
  hoverBox.hidden = true;
  showPick();
  $('editor-hint').textContent = picture.item.inForm ? 'This picture is part of a stamp or header, so it stays where it is. You can save, copy or repeat it with the small bar.'
    : 'Picture picked. Move it, replace it, save it, copy it, repeat it or delete it with the small bar. Double-click to move it straight away.';
}
// A double-click on a picture picks it up to move and resize at once (before the text double-click runs).
paper.addEventListener('dblclick', event => {
  if (!canPick()) return;
  const page = activePage();
  const picture = page && pictureAt(page, pointOnPage(event).pdf);
  if (!picture) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  if (picture.item.inForm) { pickPictureAt(event); return; }
  picked = { pageId: page.id, item: picture.item, sheet: picture.sheet };
  void pictureAction('move');
}, true);
document.addEventListener('keydown', event => {
  if (!picked || event.defaultPrevented || event.target.closest('input, textarea, select, [contenteditable], dialog')) return;
  if (event.key === 'Escape') { clearPick(); return; }
  if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); if (picked.item?.inForm) return; void (picked.runs ? textAction('delete') : pictureAction('delete')); }
});

// ---- Stage 1.50: move text that is already in the PDF, without editing it ---------------------------------
// Drag a line straight away, or click it for a small bar: Move, Edit, Whole paragraph, Copy, Delete. On a touch
// screen a drag scrolls the page, so there the bar is the way in.
/** Screen box around lines of the page. */
function runsBox(runs) {
  const k = paper.clientWidth / viewport.width;
  const boxes = runs.map(run => runBox(run, viewport, 1));
  return { left: Math.min(...boxes.map(b => b.left)) * k, top: Math.min(...boxes.map(b => b.top)) * k,
    right: Math.max(...boxes.map(b => b.right)) * k, bottom: Math.max(...boxes.map(b => b.bottom)) * k };
}
function freeRuns(page) {
  const gone = replacedText(page);
  return (runsFor(page) || []).filter(run => !gone.has(run.key));
}
function textAt(page, at) {
  const k = viewport.width / paper.clientWidth;
  return freeRuns(page).find(run => {
    const box = runBox(run, viewport, 1);
    return at.x * k >= box.left && at.x * k <= box.right && at.y * k >= box.top && at.y * k <= box.bottom;
  });
}
function pickTextAt(event) {
  const page = canDragText && activePage();
  const run = page && textAt(page, pointOnPage(event));
  if (!run) return false;
  if (event.shiftKey || event.ctrlKey || event.metaKey) {
    // Ctrl+click adds a line to the pick, or takes it out again.
    const { runs, marks } = pickSoFar(page);
    setPick(page, runs.includes(run) ? runs.filter(item => item !== run) : [...runs, run], marks);
    return true;
  }
  picked = { pageId: page.id, runs: [run], paragraph: paragraphOf(freeRuns(page), run) };
  hoverBox.hidden = true;
  showPick();
  $('editor-hint').textContent = 'Text picked. Drag it to move it, or use the small bar. Ctrl+click adds more. Double-click to edit the words.';
  return true;
}
/** What is picked on this page now; a selected object counts, so Ctrl+click can add to it. */
function pickSoFar(page) {
  if (picked?.runs && picked.pageId === page.id) return { runs: picked.runs, marks: picked.marks || [] };
  const mark = page.marks[selectedObject];
  return { runs: [], marks: mark && canGroup(mark) ? [mark] : [] };
}
const canGroup = mark => !mark.locked && !mark.removeText && !mark.removeImage;
function setPick(page, runs, marks = []) {
  if (!runs.length && !marks.length) { clearPick(); return; }
  if (selectedObject !== -1) objectEditor.select(-1);
  runs = runs.length ? inOrder(runs) : runs;
  const paragraph = runs.length ? paragraphOf(freeRuns(page), runs[0]) : [];
  const whole = !marks.length && runs.length > 1 && runs.length === paragraph.length && paragraph.every(run => runs.includes(run));
  picked = { pageId: page.id, runs, marks, paragraph, whole };
  hoverBox.hidden = true;
  showPick();
  const count = runs.length + marks.length;
  $('editor-hint').textContent = count > 1 ? count + ' picked. Drag any of them to move them together. Ctrl+click adds or removes one.'
    : 'One picked. Ctrl+click adds more.';
}
/** Screen box of an object that was added to the page. */
function markBox(page, mark) {
  const item = $('object-layer').children[page.marks.indexOf(mark)];
  const box = item.getBoundingClientRect(), sheet = paper.getBoundingClientRect();
  return { left: box.left - sheet.left, top: box.top - sheet.top, right: box.right - sheet.left, bottom: box.bottom - sheet.top };
}
/** Moves objects by a distance on screen (pixels). */
function shifted(marks, group, [dx, dy]) {
  return marks.map(mark => {
    if (!group.includes(mark)) return mark;
    const [x, y] = objectEditor.screen(mark.x, mark.y);
    const [px, py] = objectEditor.documentPoint(x + dx, y + dy);
    return { ...mark, x: px, y: py };
  });
}
/** Puts everything that is picked in its new place, as one step for Undo, and keeps it picked. */
async function dropGroup(page, { runs, marks }, by) {
  if (runs.length) { await liftRuns(page, runs, { group: marks, by }); return; }
  const current = pages.find(other => other.id === page.id);
  if (!current) return;
  const next = { ...current, marks: shifted(current.marks, marks, by) };
  change(pages.map(other => other === current ? next : other));
  await render();
  setPick(next, [], next.marks.filter((_, i) => marks.includes(current.marks[i])));
}
async function textAction(name) {
  if (!picked?.runs || busy) return;
  const page = activePage();
  if (!page || page.id !== picked.pageId) { clearPick(); return; }
  const { runs, paragraph } = picked;
  if (name === 'paragraph') {
    picked = { ...picked, runs: paragraph, whole: true };
    showPick();
    $('editor-hint').textContent = 'The whole paragraph is picked. Drag it to move it, or use the small bar.';
    return;
  }
  if (name === 'repeat') { repeatPickedText(page, runs); return; }
  if (name === 'edit' && runs.length === 1) { clearPick(); editRun(page, runs[0]); return; }
  const group = picked.marks || [];
  if (name === 'delete' && !runs.length) {
    await task(async () => {
      change(pages.map(other => other === page ? { ...page, marks: page.marks.filter(mark => !group.includes(mark)) } : other));
      clearPick();
      await render();
      $('editor-hint').textContent = 'Deleted. Use Undo to bring it back.';
    });
    return;
  }
  await task(() => liftRuns(page, runs, { group, copy: name === 'copy', remove: name === 'delete' }));
  if (name === 'edit') editAddedText(selectedObject);
}
const sameRow = (a, b) => Math.abs(alongText(a, a.rotation, b.x, b.y)[1]) < 0.3 * Math.max(a.size, b.size);
/** Outlines for the second and further things in a pick. */
function showEachBox(boxes) {
  for (const box of pickLayer.querySelectorAll('.each-line')) box.remove();
  for (const place of boxes) {
    const box = document.createElement('div');
    box.className = 'pdf-pick-selected each-line';
    placeBox(box, place);
    pickLayer.append(box);
  }
}
/** The text object a line or paragraph becomes, still in its old place. */
function markForRuns(page, runs) {
  const place = measure(runs), first = runs[0];
  return { type: 'text', x: place.x, y: place.y, size: Math.round(first.size * 10) / 10, rotation: page.rotation,
    color: sampleColors(paper, viewport, first).ink, ...wordsOf(runs, place), fontFamily: first.family, fontStyle: first.style };
}
/** The words of the lines. The lines of a paragraph are joined and get the paragraph's own width as their box. */
function wordsOf(runs, place) {
  const lines = [];
  for (const run of runs) {
    const last = lines[lines.length - 1];
    if (last && sameRow(last.run, run)) { last.text += '  ' + run.text; last.mixed = true; last.room = 0; continue; }
    const [u] = alongText(place, place.rotation, run.x, run.y);
    lines.push({ run, text: run.text || ' ', width: run.width, room: hasRtl(run.text) ? place.width - run.width : place.width - u - run.width });
  }
  if (lines.length < 2 || lines.some(line => line.mixed)) return { text: lines.map(line => line.text).join('\n') };
  return { text: joinRuns(lines), boxWidth: place.width + 0.02 * place.size };
}
/** Underlines and strike-through lines drawn with the text: they move along with it. */
async function rulesFor(page, runs) {
  const lines = await pageLines(page);
  if (!lines) return [];
  const view = await baseView(page), origin = measure(runs), found = [];
  for (const line of lines.across) {
    const [ax, ay] = view.convertToPdfPoint(line.from, line.y), [bx, by] = view.convertToPdfPoint(line.to, line.y);
    const [from, v] = alongText(origin, origin.rotation, ax, ay), [to] = alongText(origin, origin.rotation, bx, by);
    const owner = runs.find(run => {
      const [u, up] = alongText(origin, origin.rotation, run.x, run.y);
      const spare = Math.max(2, 0.35 * run.size); // an underline is often drawn a little longer than its words
      return from >= u - spare && to <= u + run.width + spare && v - up <= 0.4 * run.size && v - up >= -0.21 * run.size;
    });
    if (!owner || to - from < 2) continue;
    if (found.some(rule => Math.abs(rule.v - v) < 0.6 && Math.abs(rule.from - from) < 2)) continue;
    const [px, py] = viewport.convertToViewportPoint((ax + bx) / 2, (ay + by) / 2);
    const ink = paper.getContext('2d', { willReadFrequently: true }).getImageData(Math.round(px), Math.round(py), 1, 1).data;
    found.push({ from, to, v, thick: Math.max(0.4, owner.size / 18), color: [ink[0] / 255, ink[1] / 255, ink[2] / 255] });
  }
  return found;
}
/** Picked lines as separate blocks: lines that follow each other in a paragraph stay together. */
function blocksOf(runs) {
  const left = [...runs], blocks = [];
  while (left.length) {
    const block = paragraphOf(left, left[0]);
    blocks.push(block);
    for (const run of block) left.splice(left.indexOf(run), 1);
  }
  return blocks;
}
/** The text object with the PDF's own letters that stands exactly where the lines are now. */
async function liftedText(page, block, rules, bg) {
  const mark = markForRuns(page, block);
  // Should the words be edited later, a full underline or strike-through carries on as normal text formatting.
  if (block.length === 1) for (const rule of rules) if (rule.to - rule.from > 0.8 * block[0].width) mark[rule.v < 0 ? 'underline' : 'strike'] = true;
  mark.moved = await liftText({ PDFLib, openPdf: pdfView, page: page.source.doc.getPage(page.index),
    sheet: await page.source.pdf.getPage(page.index + 1), mark, runs: block, rules, bg, pageRotation: page.rotation });
  return mark;
}
/** Lifts text off the page: by moves it (pixels on screen), copy leaves the original, remove only takes it out. */
async function liftRuns(page, runs, { by, copy, remove, group = [] } = {}) {
  const current = pages.find(other => other.id === page.id);
  if (!current) return;
  // Objects picked together with the text move, or go, with it.
  const moving = by ? shifted(current.marks, group, by) : current.marks;
  const marks = remove ? moving.filter(mark => !group.includes(mark)) : [...moving];
  const partners = by ? moving.filter((_, i) => group.includes(current.marks[i])) : [];
  const lifted = [];
  for (const block of blocksOf(runs)) {
    const { bg } = sampleColors(paper, viewport, block[0]);
    const keys = block.map(run => run.key);
    const rules = await rulesFor(current, block);
    if (!copy) {
      // The cover goes under everything else, so it never hides an object that was moved here earlier.
      const place = measure(block);
      const radians = place.rotation * Math.PI / 180;
      const from = Math.min(0, ...rules.map(rule => rule.from)), to = Math.max(place.width, ...rules.map(rule => rule.to));
      const cover = coverFor({ ...block[0], x: place.x + from * Math.cos(radians), y: place.y + from * Math.sin(radians), width: to - from, size: place.tall });
      const drop = -place.last + (rules.length ? 0.12 * place.tall : 0); // an underline is hidden in full
      marks.unshift({ type: 'whiteout', x: cover.x + drop * Math.sin(radians), y: cover.y - drop * Math.cos(radians), width: cover.width,
        size: cover.height + drop, rotation: place.rotation, color: bg, label: remove ? 'Removed text' : 'Moved text (old place)',
        from: keys[0], fromAll: keys, removeText: regionsOf(block) });
    }
    if (remove) continue;
    const mark = await liftedText(current, block, rules, bg);
    if (!copy && hasRepeats(textGroup(current, block))) mark.repeat = textGroup(current, block);
    const [dx, dy] = by || (copy ? [12, 12] : [0, 0]);
    const [x, y] = objectEditor.screen(mark.x, mark.y);
    if (dx || dy) [mark.x, mark.y] = objectEditor.documentPoint(x + dx, y + dy);
    if (!copy) Object.assign(mark, { from: keys[0], fromAll: keys });
    lifted.push(mark);
  }
  marks.push(...lifted);
  if (pages.find(other => other.id === page.id) !== current) return;
  const next = { ...current, marks };
  change(pages.map(other => other === current ? next : other));
  const several = partners.length + lifted.length > 1;
  selectedObject = remove || several ? -1 : marks.length - 1;
  objectPickAnchor = selectedObject === -1 ? undefined : currentObjectKey(selectedObject);
  objectPicks = objectPickAnchor ? new Set([objectPickAnchor]) : new Set();
  clearPick();
  await render();
  if (several) { setPick(next, [], [...partners, ...lifted]); return; }
  if (!remove) focusAfterTask = $('object-layer').children[selectedObject];
  $('editor-hint').textContent = remove ? 'Text deleted. It is taken out of the saved PDF. Use Undo to bring it back.'
    : copy ? 'Copy added. Drag it into place.'
    : by ? 'Text moved, with its own font and colour. Drag it again or use the arrow keys for small steps.'
    : 'Ready to move. Drag the text, or use the arrow keys for small steps. It keeps its own font and colour.';
}
function startTextDrag(drag) {
  const page = activePage();
  drag.live = true;
  drag.items = drag.marks.map(mark => $('object-layer').children[page.marks.indexOf(mark)]);
  hoverBox.hidden = true;
  if (!drag.runs.length) {
    drag.mark = { ...(drag.grabbed || drag.marks[0]) };
    drag.from = objectEditor.screen(drag.mark.x, drag.mark.y);
    clearPick();
    return;
  }
  drag.mark = markForRuns(page, drag.runs);
  drag.from = objectEditor.screen(drag.mark.x, drag.mark.y);
  // While dragging, the words are copied from the page on screen; the real letters are lifted on release.
  const place = measure(drag.runs);
  Object.assign(drag.mark, { moved: { look: '', size: drag.mark.size, width: place.width, height: place.height }, textWidth: place.width });
  const box = runsBox(drag.runs), k = paper.width / paper.clientWidth;
  const { bg } = sampleColors(paper, viewport, drag.runs[0]);
  drag.patches = blocksOf(drag.runs).map(group => {
    const patch = document.createElement('div');
    patch.className = 'text-drag-patch';
    patch.style.background = 'rgb(' + sampleColors(paper, viewport, group[0]).bg.map(value => Math.round(value * 255)).join(',') + ')';
    placeBox(patch, runsBox(group));
    return patch;
  });
  drag.ghost = document.createElement('canvas');
  drag.ghost.className = 'text-drag-ghost';
  drag.ghost.width = Math.max(1, Math.round((box.right - box.left) * k));
  drag.ghost.height = Math.max(1, Math.round((box.bottom - box.top) * k));
  const pen = drag.ghost.getContext('2d', { willReadFrequently: true });
  for (const run of drag.runs) {
    const line = runsBox([run]);
    pen.rect((line.left - box.left) * k, (line.top - box.top) * k, (line.right - line.left) * k, (line.bottom - line.top) * k);
  }
  pen.clip();
  pen.drawImage(paper, -Math.round(box.left * k), -Math.round(box.top * k));
  clearBackground(drag.ghost, bg);
  placeBox(drag.ghost, box);
  pickLayer.append(...drag.patches, drag.ghost);
  clearPick();
}
function endTextDrag() {
  for (const item of textDrag?.items || []) item.style.translate = '';
  textDrag?.frame?.remove();
  for (const patch of textDrag?.patches || []) patch.remove();
  textDrag?.ghost?.remove();
  textDrag = undefined;
  objectEditor.hideGuides();
}
/** Everything the selection box touches: text lines by their middle, added objects by their centre. */
function insideFrame(page, frame) {
  const runs = freeRuns(page).filter(run => {
    const box = runsBox([run]), middle = (box.top + box.bottom) / 2;
    return middle >= frame.top && middle <= frame.bottom && box.right > frame.left && box.left < frame.right;
  });
  const marks = page.marks.filter(canGroup).filter(mark => {
    const box = markBox(page, mark), x = (box.left + box.right) / 2, y = (box.top + box.bottom) / 2;
    return x >= frame.left && x <= frame.right && y >= frame.top && y <= frame.bottom;
  });
  return { runs, marks };
}
if (canDragText) {
  const adding = event => event.shiftKey || event.ctrlKey || event.metaKey;
  const grab = (event, more) => {
    textDrag = { id: event.pointerId, page: activePage(), x: event.clientX, y: event.clientY, runs: [], marks: [], ...more };
    paper.setPointerCapture(event.pointerId);
  };
  paper.addEventListener('pointerdown', event => {
    if (event.button !== 0 || event.pointerType === 'touch' || textDrag || !canPick()) return;
    const page = activePage();
    if (!page) return;
    const at = pointOnPage(event);
    const run = !adding(event) && !pictureAt(page, at.pdf) && textAt(page, at);
    if (run) {
      // Any line of a pick drags everything that is picked.
      const mine = picked?.runs?.includes(run) && picked.pageId === page.id;
      grab(event, mine ? { runs: picked.runs, marks: picked.marks || [] } : { runs: [run] });
    } else if (adding(event) || !pictureAt(page, at.pdf)) {
      // Stage 1.50c: a drag from an empty spot draws a selection box, as in PowerPoint.
      grab(event, { box: true, start: [at.x, at.y], keep: adding(event) ? pickSoFar(page) : { runs: [], marks: [] } });
    }
  });
  // Objects that are part of a pick move with it; Ctrl+click adds one or takes it out.
  const layer = $('object-layer');
  const objectUnder = event => {
    const item = event.target.closest('.edit-object');
    return item && canPick() ? activePage()?.marks[[...layer.children].indexOf(item)] : undefined;
  };
  const inPick = mark => Boolean(mark && picked?.runs && picked.pageId === active && picked.marks?.includes(mark));
  layer.addEventListener('pointerdown', event => {
    const mark = event.button === 0 && event.pointerType !== 'touch' && !textDrag && !event.target.closest('[data-handle]') && objectUnder(event);
    if (!mark) return;
    if (adding(event)) {
      event.stopPropagation();
      if (!canGroup(mark)) return;
      const page = activePage(), { runs, marks } = pickSoFar(page);
      setPick(page, runs, marks.includes(mark) ? marks.filter(item => item !== mark) : [...marks, mark]);
    } else if (inPick(mark)) {
      event.stopPropagation();
      grab(event, { runs: picked.runs, marks: picked.marks, grabbed: mark });
    }
  }, true);
  layer.addEventListener('mousedown', event => { if ((adding(event) || textDrag) && event.target.closest('.edit-object')) event.preventDefault(); }, true);
  layer.addEventListener('click', event => { if (adding(event) && event.target.closest('.edit-object')) event.stopPropagation(); }, true);
  paper.addEventListener('pointermove', event => {
    const drag = textDrag;
    if (!drag || drag.done || event.pointerId !== drag.id) return;
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
    if (!drag.live) {
      if (Math.hypot(dx, dy) < 4) return;
      if (activePage() !== drag.page) { endTextDrag(); return; }
      if (selectedObject !== -1) objectEditor.select(-1);
      if (drag.box) {
        drag.live = true;
        hoverBox.hidden = true;
        drag.frame = document.createElement('div');
        drag.frame.className = 'pick-frame';
        pickLayer.append(drag.frame);
      } else startTextDrag(drag);
    }
    if (drag.box) {
      const [x, y] = drag.start, clip = (value, max) => Math.max(0, Math.min(max, value));
      const x2 = clip(x + dx, paper.clientWidth), y2 = clip(y + dy, paper.clientHeight);
      drag.area = { left: Math.min(x, x2), top: Math.min(y, y2), right: Math.max(x, x2), bottom: Math.max(y, y2) };
      placeBox(drag.frame, drag.area);
      return;
    }
    [drag.mark.x, drag.mark.y] = objectEditor.documentPoint(drag.from[0] + dx, drag.from[1] + dy);
    objectEditor.guideMark(drag.mark, event.altKey, drag.marks);
    const [x, y] = objectEditor.screen(drag.mark.x, drag.mark.y);
    drag.by = [x - drag.from[0], y - drag.from[1]];
    const shift = drag.by.map(value => value + 'px');
    if (drag.ghost) drag.ghost.style.translate = shift.join(' ');
    for (const item of drag.items) item.style.translate = shift.join(' ');
  });
  paper.addEventListener('pointerup', event => {
    const drag = textDrag;
    if (!drag || drag.done || event.pointerId !== drag.id) return;
    const quiet = () => { suppressClick = true; setTimeout(() => { suppressClick = false; }, 60); };
    if (!drag.live) {
      endTextDrag();
      // A plain click on one object of a pick selects just that object.
      if (drag.grabbed) { quiet(); clearPick(); objectEditor.select(drag.page.marks.indexOf(drag.grabbed)); }
      return;
    }
    quiet();
    if (drag.box) {
      endTextDrag();
      const found = insideFrame(drag.page, drag.area), { runs, marks } = drag.keep;
      setPick(drag.page, [...new Set([...runs, ...found.runs])], [...new Set([...marks, ...found.marks])]);
      return;
    }
    drag.done = true;
    objectEditor.hideGuides();
    void task(() => dropGroup(drag.page, drag, drag.by)).finally(endTextDrag);
  });
  paper.addEventListener('pointercancel', () => { if (textDrag && !textDrag.done) endTextDrag(); });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && textDrag?.live && !textDrag.done) {
      event.preventDefault();
      endTextDrag();
      suppressClick = true;
      return;
    }
    // Arrow keys move whatever is picked in small steps.
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (!step || !picked?.runs || textDrag || !canPick() || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.target.closest('input, textarea, select, [contenteditable], dialog')) return;
    event.preventDefault();
    const size = viewport.scale * paper.clientWidth / viewport.width * (event.shiftKey ? 10 : 1);
    const { runs, marks = [] } = picked;
    void task(() => dropGroup(activePage(), { runs, marks }, step.map(value => value * size)));
  });
}
/** The page-space box as an editor mark position: bottom-left corner as seen on screen, size in points. */
function markPlace(page, item) {
  const corners = [[item.left, item.bottom], [item.right, item.bottom], [item.left, item.top], [item.right, item.top]]
    .map(([x, y]) => viewport.convertToViewportPoint(x, y));
  const xs = corners.map(c => c[0]), ys = corners.map(c => c[1]);
  const [x, y] = viewport.convertToPdfPoint(Math.min(...xs), Math.max(...ys));
  return { x, y, width: (Math.max(...xs) - Math.min(...xs)) / viewport.scale, height: (Math.max(...ys) - Math.min(...ys)) / viewport.scale };
}
const picturePlace = item => ({ x: item.x, y: item.y, width: item.width, height: item.height, rotation: item.angle });
/** Background colour just outside the picture, to cover the original while editing. */
function backgroundAround(item) {
  const box = screenBox(item);
  const k = paper.width / paper.clientWidth;
  const g = paper.getContext('2d', { willReadFrequently: true });
  const samples = [];
  const take = (x, y) => {
    const px = Math.round(x * k), py = Math.round(y * k);
    if (px < 0 || py < 0 || px >= paper.width || py >= paper.height) return;
    const [r, gg, b] = g.getImageData(px, py, 1, 1).data;
    samples.push([r, gg, b]);
  };
  for (let i = 0; i <= 12; i++) {
    const fx = box.left + (box.right - box.left) * i / 12, fy = box.top + (box.bottom - box.top) * i / 12;
    take(fx, box.top - 3); take(fx, box.bottom + 3); take(box.left - 3, fy); take(box.right + 3, fy);
  }
  if (!samples.length) return [1, 1, 1];
  const mid = channel => samples.map(sample => sample[channel]).sort((a, b) => a - b)[Math.floor(samples.length / 2)] / 255;
  return [mid(0), mid(1), mid(2)];
}
async function pictureAction(name) {
  if (!picked || busy) return;
  const page = activePage();
  if (!page || page.id !== picked.pageId || picked.runs) { clearPick(); return; }
  const { item, sheet } = picked;
  if (name === 'save') {
    try {
      const blob = await imagePng(sheet, item.objId);
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = 'picture-page-' + (pages.indexOf(page) + 1) + '.png';
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 4000);
      $('editor-hint').textContent = 'Picture saved as a PNG file. The PDF is unchanged.';
    } catch (error) { $('editor-hint').textContent = error.message; }
    return;
  }
  if (name === 'replace') {
    replacePicker.value = '';
    replacePicker.onchange = () => { const file = replacePicker.files[0]; if (file) void liftPicture(page, item, sheet, { replacement: file }); };
    replacePicker.click();
    return;
  }
  if (name === 'repeat') { repeatPickedPicture(page, item, sheet); return; }
  if (name === 'copy') { await liftPicture(page, item, sheet, { keepOriginal: true }); return; }
  if (name === 'delete') { await liftPicture(page, item, sheet, { deleteOnly: true }); return; }
  await liftPicture(page, item, sheet, {});
}
async function liftPicture(page, item, sheet, { replacement, keepOriginal, deleteOnly }) {
  await task(async () => {
    const current = pages.find(other => other.id === page.id);
    if (!current) return;
    // The box exactly as the PDF draws it. A replacement on a turned page is placed the way the reader sees the page.
    const place = replacement && item.angle % 90 === 0 ? { ...markPlace(current, item), rotation: current.rotation } : picturePlace(item);
    const marks = [...current.marks];
    if (!keepOriginal) marks.push({
      type: 'whiteout', x: place.x, y: place.y, width: place.width, size: place.height, rotation: place.rotation,
      color: backgroundAround(item), label: 'Removed picture', from: 'picture:' + item.objId,
      removeImage: { left: item.left, bottom: item.bottom, right: item.right, top: item.top }
    });
    if (!deleteOnly) {
      const info = await readImage(replacement || await imagePng(sheet, item.objId, item.alpha));
      const shift = keepOriginal ? 12 : 0;
      const radians = place.rotation * Math.PI / 180;
      const mark = { type: 'image', kind: 'image', label: replacement ? 'Picture' : 'Picture from the PDF', rotation: place.rotation, color: [0, 0, 0],
        ...info, size: place.width, x: place.x + shift * (Math.cos(radians) + Math.sin(radians)), y: place.y + shift * (Math.sin(radians) - Math.cos(radians)) };
      // A lifted picture keeps exactly its shape on the page; a replacement keeps its own shape, centred in the old box.
      if (!replacement) mark.ratio = place.height / place.width;
      else if (mark.ratio * place.width > place.height) {
        mark.size = place.height / mark.ratio;
        mark.x += (place.width - mark.size) / 2 * Math.cos(radians);
        mark.y += (place.width - mark.size) / 2 * Math.sin(radians);
      }
      const group = pictureGroup(current, item);
      if (!keepOriginal && hasRepeats(group)) mark.repeat = group; // its copies stay linked to it
      marks.push(mark);
    }
    change(pages.map(other => other === current ? { ...current, marks } : other));
    selectedObject = deleteOnly ? -1 : marks.length - 1;
    objectPickAnchor = deleteOnly ? undefined : currentObjectKey(selectedObject);
    objectPicks = objectPickAnchor ? new Set([objectPickAnchor]) : new Set();
    clearPick();
    await render();
    $('editor-hint').textContent = deleteOnly ? 'Picture deleted. It is taken out of the saved PDF. Use Undo to bring it back.'
      : keepOriginal ? 'Copy added. Drag it into place.'
      : replacement ? 'Picture replaced. The old one is taken out of the saved PDF.'
      : 'Picture picked up. Drag it or use the handles; the original is taken out of the saved PDF.';
  });
}

// Stage 1.46: repeat an object (a logo, header, footer, initials) in the same place on other pages.
// Each copy keeps its distance from the nearest page edges, so it lines up even on pages of another size.
const BLANK_BOX = [0, 0, 595.28, 841.89];
async function baseView(page) {
  if (!page.source) return new pdfjs.PageViewport({ viewBox: BLANK_BOX, scale: 1, rotation: page.rotation, offsetX: 0, offsetY: 0 });
  return (await page.source.pdf.getPage(page.index + 1)).getViewport({ scale: 1, rotation: page.rotation });
}
function pageNumbersFrom(text, count) {
  const wanted = new Set();
  for (const part of String(text).split(/[,;\s]+/).filter(Boolean)) {
    const range = part.match(/^(\d+)(?:\s*[-–]\s*(\d+))?$/);
    if (!range) throw Error('Write pages like 2-5, 8.');
    let [from, to] = [Number(range[1]), Number(range[2] ?? range[1])];
    if (from > to) [from, to] = [to, from];
    if (from < 1 || to > count) throw Error('This document has pages 1 to ' + count + '.');
    for (let n = from; n <= to; n++) wanted.add(n);
  }
  if (!wanted.size) throw Error('Write the pages, for example 2-5, 8.');
  return wanted;
}
// What is part of the PDF itself can be repeated too. The original stays as it is; its copies carry a name made from
// the place of the original, so repeating it again replaces them instead of adding a second set.
const pictureGroup = (page, item) => ['pdf-picture', pageKey(page), item.objId, Math.round(item.left), Math.round(item.bottom)].join(':');
const textGroup = (page, runs) => ['pdf-text', pageKey(page), runs[0].key, runs.length].join(':');
const hasRepeats = group => pages.some(page => page.marks.some(mark => mark.repeat === group));
function repeatPickedPicture(page, item, sheet) {
  openRepeat({ page, group: pictureGroup(page, item), kind: 'picture', make: async () => ({
    type: 'image', kind: 'image', label: 'Picture from the PDF', color: [0, 0, 0], ...await readImage(await imagePng(sheet, item.objId, item.alpha)),
    rotation: item.angle, x: item.x, y: item.y, size: item.width, ratio: item.height / item.width }) });
}
function repeatPickedText(page, runs) {
  openRepeat({ page, group: textGroup(page, runs), kind: 'text',
    make: async () => liftedText(page, runs, await rulesFor(page, runs), sampleColors(paper, viewport, runs[0]).bg) });
}
/** A tiny version of a picture, to see whether two pictures are the same one. */
async function tinyPicture(blob) {
  const bitmap = await createImageBitmap(blob), canvas = document.createElement('canvas');
  canvas.width = canvas.height = 24;
  const pen = canvas.getContext('2d', { willReadFrequently: true });
  pen.fillStyle = '#fff';
  pen.fillRect(0, 0, 24, 24);
  pen.imageSmoothingQuality = 'high';
  pen.drawImage(bitmap, 0, 0, 24, 24);
  bitmap.close();
  return pen.getImageData(0, 0, 24, 24).data;
}
const alikePictures = (a, b) => a.reduce((sum, value, i) => sum + Math.abs(value - b[i]), 0) / (24 * 24 * 3) < 7;
const plainWords = text => String(text || '').replace(/\s+/g, '').normalize('NFKC');
/** The box of a picture mark in page space (its turned corners). */
function pictureBox(mark) {
  const r = mark.rotation * Math.PI / 180, c = Math.cos(r), s = Math.sin(r), w = mark.size, h = mark.size * mark.ratio;
  const xs = [0, w * c, -h * s, w * c - h * s], ys = [0, w * s, h * c, w * s + h * c];
  return { left: mark.x + Math.min(...xs), right: mark.x + Math.max(...xs), bottom: mark.y + Math.min(...ys), top: mark.y + Math.max(...ys) };
}
function sharePlace(a, b) {
  const w = Math.min(a.right, b.right) - Math.max(a.left, b.left), h = Math.min(a.top, b.top) - Math.max(a.bottom, b.bottom);
  const area = box => (box.right - box.left) * (box.top - box.bottom);
  return w > 0 && h > 0 && w * h > 0.6 * Math.max(area(a), area(b));
}
/** True when a page already shows this very picture or text in that place, so a copy would only be stacked on it. */
async function alreadyThere(page, marks, copy, tiny) {
  const sameWay = (a, b) => Math.abs(((a - b) % 360 + 540) % 360 - 180) < 1; // the same way round
  if (copy.type === 'image' && copy.ratio) {
    const box = pictureBox(copy);
    for (const other of marks) {
      if (other.type === 'image' && other.ratio && sameWay(other.rotation, copy.rotation) && sharePlace(box, pictureBox(other))
        && alikePictures(tiny, await tinyPicture(new Blob([other.bytes])))) return true;
    }
    if (!refined || !page.source) return false;
    picturesFor(page);
    await pictureCache.get(pageKey(page)).ready;
    const found = picturesFor(page);
    for (const item of found?.list || []) {
      if (!sameWay(item.angle, copy.rotation) || !sharePlace(box, item)) continue;
      try { if (alikePictures(tiny, await tinyPicture(await imagePng(found.sheet, item.objId, item.alpha)))) return true; } catch { /* not readable: not the same */ }
    }
  } else if (copy.type === 'text') {
    const words = plainWords(copy.text);
    if (marks.some(other => other.type === 'text' && plainWords(other.text) === words && sameWay(other.rotation, copy.rotation)
      && Math.hypot(other.x - copy.x, other.y - copy.y) < 0.6 * copy.size)) return true;
    if (!page.source || !words) return false;
    const gone = replacedText(page), width = shownWidth(copy) || copy.moved?.width || 0;
    const tall = (copy.moved?.height || copy.size * 1.2 * textLines(copy).length);
    let near = [];
    try {
      near = (await pageRuns(page)).filter(run => {
        if (gone.has(run.key) || !sameWay(run.rotation, copy.rotation) || Math.abs(run.size - copy.size) > 0.15 * copy.size) return false;
        const [u, v] = alongText(copy, copy.rotation, run.x, run.y);
        return u > -0.6 * copy.size && u + run.width < width + 0.8 * copy.size && v < 0.6 * copy.size && v > -tall + 0.5 * copy.size;
      });
    } catch { return false; }
    return near.length > 0 && plainWords(inOrder(near).map(run => run.text).join('')) === words;
  }
  return false;
}
/** what: the index of an object on this page, or something of the PDF itself: { page, group, kind, make }. */
async function repeatMark(what, choice, rangeText) {
  const own = typeof what === 'number', page = own ? activePage() : pages.find(item => item.id === what.page.id);
  let mark = own ? page?.marks[what] : page && await what.make();
  if (!mark) return;
  const index = own ? what : -1;
  if (mark.moved && !isOriginal(mark)) mark = { ...mark, moved: undefined };
  // Copies are written with the PDF's own letters, read from the page they come from.
  if (mark.moved && !mark.moved.home && page.source) mark = { ...mark, moved: { ...mark.moved, home: { number: page.source.number, index: page.index } } };
  const tiny = mark.type === 'image' && mark.ratio ? await tinyPicture(new Blob([mark.bytes])) : undefined;
  const count = pages.length;
  const numbers = choice === 'range' ? pageNumbersFrom(rangeText, count) : null;
  const group = what.group || mark.repeat || 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const fromView = await baseView(page);
  const [vx, vy] = fromView.convertToViewportPoint(mark.x, mark.y);
  const { width: fromW, height: fromH } = fromView;
  // Which edges a turned object keeps its distance from follows from its middle, not from its first corner.
  const middle = Math.abs((page.rotation - mark.rotation) % 360) > 0.01 ? objectEditor.middle(mark).map(value => value / objectEditor.geometry(mark).scale) : [vx, vy];
  let placed = 0, there = 0;
  // Objects above this one that were repeated as well stay above it on the other pages.
  const above = new Set(own ? page.marks.slice(index + 1).map(other => other.repeat).filter(Boolean) : []);
  const next = [];
  for (const [i, item] of pages.entries()) {
    const number = i + 1;
    // Copies made earlier for this object are replaced, so changing the choice never leaves stray copies.
    const kept = item.marks.filter(other => !(other.repeat === group && item !== page));
    const wanted = item !== page && (choice === 'all' || (choice === 'odd' && number % 2 === 1)
      || (choice === 'even' && number % 2 === 0) || (choice === 'range' && numbers.has(number)));
    if (!wanted) { next.push(kept.length === item.marks.length ? item : { ...item, marks: kept }); continue; }
    const toView = await baseView(item);
    const x = middle[0] <= fromW / 2 ? vx : toView.width - (fromW - vx);
    const y = middle[1] <= fromH / 2 ? vy : toView.height - (fromH - vy);
    const [px, py] = toView.convertToPdfPoint(x, y);
    const copy = { ...mark, x: px, y: py, repeat: group, locked: false, rotation: mark.rotation + (item.rotation - page.rotation) };
    delete copy.from; // a copy never replaces text on its own page
    delete copy.removeText;
    delete copy.fromAll;
    if (await alreadyThere(item, kept, copy, tiny)) {
      there++;
      next.push(kept.length === item.marks.length ? item : { ...item, marks: kept });
      continue;
    }
    // A copy made earlier is replaced in its own layer.
    const before = item.marks.findIndex(other => other.repeat === group);
    let at = before !== -1 ? before : kept.findIndex(other => above.has(other.repeat));
    if (at === -1) at = kept.length;
    next.push({ ...item, marks: [...kept.slice(0, at), copy, ...kept.slice(at)] });
    placed++;
  }
  const withOriginal = !own ? next : next.map(item => item.id !== page.id ? item
    : { ...item, marks: item.marks.map((other, i) => i === index ? { ...other, repeat: placed ? group : undefined } : other) });
  if (!own) clearPick();
  if (own || withOriginal.some((item, i) => item !== pages[i])) change(withOriginal);
  selectedObject = index;
  await render();
  const left = there ? (there === 1 ? '1 page already has it in the same place, so it was left as it is.' : there + ' pages already have it in the same place, so they were left as they are.') : '';
  $('editor-hint').textContent = placed
    ? 'Repeated on ' + placed + (placed === 1 ? ' other page' : ' other pages') + '. ' + (left ? left + ' ' : '') + 'Each copy can still be moved or deleted on its own. Use Undo to take them all back.'
    : left || 'No other pages matched, so nothing was repeated.';
}
function removeRepeats(what) {
  const own = typeof what === 'number', page = activePage(), index = own ? what : -1;
  const mark = own ? page?.marks[index] : { repeat: what.group };
  if (!mark?.repeat) return 0;
  let removed = 0;
  change(pages.map(item => {
    if (own && item === page) return { ...item, marks: item.marks.map((other, i) => i === index ? { ...other, repeat: undefined } : other) };
    const kept = item.marks.filter(other => other.repeat !== mark.repeat);
    removed += item.marks.length - kept.length;
    return kept.length === item.marks.length ? item : { ...item, marks: kept };
  }));
  return removed;
}
function openRepeat(what) {
  const own = typeof what === 'number', index = own ? what : -1, page = activePage();
  const mark = own ? page?.marks[index] : { type: what.kind === 'picture' ? 'image' : 'text', repeat: hasRepeats(what.group) && what.group };
  if (!mark || busy || mode !== 'workspace') return;
  if (pages.length < 2) { $('editor-hint').textContent = NO_REPEAT + '.'; return; }
  const dialog = document.createElement('dialog');
  dialog.className = 'repeat-dialog';
  dialog.setAttribute('aria-labelledby', 'repeat-title');
  const form = document.createElement('form');
  form.method = 'dialog';
  const current = pages.indexOf(page) + 1;
  form.innerHTML = '<h2 id="repeat-title">Repeat on pages</h2>'
    + '<p>Put this ' + ({ text: 'text', image: 'picture', signature: 'signature', stamp: 'stamp' }[mark.type] || 'object') + ' in the same place on other pages, for example a logo, header, footer or your initials.</p>'
    + '<fieldset><legend>Pages</legend>'
    + '<label><input type="radio" name="which" value="all" checked> All pages</label>'
    + '<label><input type="radio" name="which" value="odd"> Odd pages (1, 3, 5…)</label>'
    + '<label><input type="radio" name="which" value="even"> Even pages (2, 4, 6…)</label>'
    + '<label class="repeat-range"><input type="radio" name="which" value="range"> Pages <input type="text" name="range" inputmode="numeric" placeholder="e.g. 2-5, 8" aria-label="Page numbers"></label>'
    + '</fieldset><p class="repeat-note">This page (' + current + ') keeps the original. Copies keep the same distance from the page edges.</p>'
    + '<small class="repeat-error" role="alert"></small>'
    + '<div class="repeat-buttons">' + (mark.repeat ? '<button type="button" class="repeat-remove">Remove copies</button>' : '')
    + '<span></span><button type="button" value="cancel" class="repeat-cancel">Cancel</button><button type="submit" value="ok" class="primary">Repeat</button></div>';
  dialog.append(form);
  const range = form.elements.range;
  range.addEventListener('focus', () => { form.querySelector('input[value="range"]').checked = true; });
  form.querySelector('.repeat-cancel').onclick = () => dialog.close();
  const remove = form.querySelector('.repeat-remove');
  if (remove) remove.onclick = () => {
    dialog.close();
    void task(async () => {
      const removed = removeRepeats(what);
      selectedObject = index;
      await render();
      $('editor-hint').textContent = removed + (removed === 1 ? ' copy removed.' : ' copies removed.') + ' Use Undo to bring them back.';
    });
  };
  form.onsubmit = event => {
    event.preventDefault();
    const choice = form.elements.which.value;
    try { if (choice === 'range') pageNumbersFrom(range.value, pages.length); }
    catch (error) { form.querySelector('.repeat-error').textContent = error.message; range.focus(); return; }
    dialog.close();
    void task(() => repeatMark(what, choice, range.value));
  };
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
}

// Pictures, signatures and stamps: placed at their natural size, centred on the click or in view.
const lastSize = {};
function visibleCenter() {
  const sheet = paper.getBoundingClientRect(), view = documentScroll.getBoundingClientRect();
  const cx = (Math.max(sheet.left, view.left) + Math.min(sheet.right, view.right)) / 2;
  const cy = (Math.max(sheet.top, view.top) + Math.min(sheet.bottom, view.bottom)) / 2;
  return viewport.convertToPdfPoint((cx - sheet.left) / sheet.width * viewport.width, (cy - sheet.top) / sheet.height * viewport.height);
}
function mediaWidth(kind, info) {
  if (lastSize[kind]) return lastSize[kind];
  const natural = (info.pxWidth || 200) * 0.75;
  const cap = { image: viewport.width / viewport.scale * 0.8, signature: 180, stamp: 150 }[kind] ?? 200;
  return Math.max(24, Math.min(natural, cap));
}
// Stage 1.37: sign straight onto the page with a mouse, pen or finger, as well as in the signature box.
function startPagePen(color, onEnd) {
  if (pagePen || busy || !viewport || !activePage()) { onEnd?.(); return; }
  const ratio = Math.max(2, window.devicePixelRatio || 1);
  const canvas = document.createElement('canvas');
  canvas.className = 'page-pen-layer';
  canvas.width = Math.round(paper.clientWidth * ratio);
  canvas.height = Math.round(paper.clientHeight * ratio);
  Object.assign(canvas.style, { left: paper.offsetLeft + 'px', top: paper.offsetTop + 'px',
    width: paper.clientWidth + 'px', height: paper.clientHeight + 'px' });
  canvas.setAttribute('aria-label', 'Draw your signature on the page');
  paperFrame.append(canvas);
  const cssPerPoint = paper.clientWidth / (viewport.width / viewport.scale);
  const bar = document.createElement('div');
  bar.className = 'page-pen-bar';
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-label', 'Sign on the page');
  const note = document.createElement('span');
  note.textContent = 'Sign on the page: draw with your mouse, pen or finger.';
  const make = (label, cls, handler) => {
    const item = document.createElement('button');
    item.type = 'button';
    item.textContent = label;
    if (cls) item.className = cls;
    item.onclick = handler;
    return item;
  };
  const done = make('Done', 'btn btn-primary', () => finish());
  done.disabled = true;
  const control = attachPen(canvas, {
    point: event => {
      const rect = canvas.getBoundingClientRect();
      return [(event.clientX - rect.left) * canvas.width / rect.width, (event.clientY - rect.top) * canvas.height / rect.height];
    },
    color: () => color, width: () => Math.max(2, 1.4 * cssPerPoint) * ratio, scale: ratio,
    onChange: count => { done.disabled = !count; }
  });
  bar.append(note, make('Undo line', '', () => control.undo()), make('Clear', '', () => control.clear()),
    make('Cancel', '', () => end()), done);
  const area = documentScroll.getBoundingClientRect();
  Object.assign(bar.style, { top: Math.max(8, area.top + 10) + 'px', left: area.left + area.width / 2 + 'px' });
  document.body.append(bar);
  const keys = event => { if (event.key === 'Escape') { event.preventDefault(); end(); } };
  document.addEventListener('keydown', keys);
  document.body.dataset.pagePen = 'on';
  $('editor-hint').textContent = 'Draw your signature on the page, then press Done.';
  function end() {
    canvas.remove();
    bar.remove();
    document.removeEventListener('keydown', keys);
    delete document.body.dataset.pagePen;
    pagePen = undefined;
    onEnd?.();
  }
  async function finish() {
    const context = canvas.getContext('2d', { willReadFrequently: true });
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    let x0 = canvas.width, y0 = canvas.height, x1 = -1, y1 = -1;
    for (let y = 0; y < canvas.height; y++) for (let x = 0; x < canvas.width; x++) {
      if (data[(y * canvas.width + x) * 4 + 3] > 16) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
    if (x1 < 0) { end(); return; }
    const pad = Math.round(2 * ratio);
    x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad);
    x1 = Math.min(canvas.width - 1, x1 + pad); y1 = Math.min(canvas.height - 1, y1 + pad);
    const out = document.createElement('canvas');
    out.width = x1 - x0 + 1; out.height = y1 - y0 + 1;
    out.getContext('2d').drawImage(canvas, x0, y0, out.width, out.height, 0, 0, out.width, out.height);
    const blob = await new Promise(resolve => out.toBlob(resolve, 'image/png'));
    // Where the drawing sits on the page, so the signature lands exactly where it was drawn.
    const centre = viewport.convertToPdfPoint((x0 + out.width / 2) * viewport.width / canvas.width,
      (y0 + out.height / 2) * viewport.height / canvas.height);
    const width = out.width * viewport.width / canvas.width / viewport.scale;
    end();
    if (blob) task(() => insertPayload({ type: 'image', kind: 'signature', blob, label: 'Signature' }, centre, width));
  }
  pagePen = { cancel: end };
}
async function insertPayload(payload, centre, fixedWidth) {
  const page = activePage();
  if (!page || !viewport) return;
  const [cx, cy] = centre || visibleCenter();
  let mark, width, height;
  if (payload.type === 'image') {
    const info = await readImage(payload.blob);
    const size = fixedWidth || mediaWidth(payload.kind, info);
    mark = { type: payload.kind === 'signature' ? 'signature' : 'image', kind: payload.kind, label: payload.label,
      rotation: page.rotation, color: [0, 0, 0], ...info, size };
    width = size;
    height = size * info.ratio;
  } else {
    const size = payload.type === 'stamp' ? Number($('size').value) || 20 : payload.size;
    if (!(size >= 1 && size <= 500)) throw Error('Enter a size between 1 and 500 points.');
    mark = { type: payload.type, kind: payload.kind, label: payload.label, rotation: page.rotation, color: payload.color,
      text: payload.text, size, fontFamily: payload.fontFamily || $('font-family').value,
      fontStyle: payload.type === 'stamp' ? 'bold' : payload.fontStyle };
    mark.textWidth = await validateText(mark.text, size, objectFont(mark));
    width = mark.textWidth + (payload.type === 'stamp' ? size * 0.6 : 0);
    height = payload.type === 'stamp' ? size * 1.4 : size * 1.2;
  }
  const radians = page.rotation * Math.PI / 180;
  mark.x = cx - (width / 2 * Math.cos(radians) - height / 2 * Math.sin(radians));
  mark.y = cy - (width / 2 * Math.sin(radians) + height / 2 * Math.cos(radians));
  await addMark(page, mark);
  mediaPanel.remember(payload);
}

// Native paste is scoped to the Edit PDF entry point and leaves text inputs untouched.
if (document.body.hasAttribute('data-editor-clipboard')) {
  const canPaste = () => mode === 'workspace' && !busy && !$('work').hidden &&
    $('done').hidden && !$('editor').hidden && !!viewport && !!activePage() && !sketch &&
    inlineText.hidden && !document.querySelector('dialog[open]');
  const hint = message => { $('editor-hint').textContent = message; status(message, true); };
  function visibleBounds() {
    const sheet = paper.getBoundingClientRect(), view = documentScroll.getBoundingClientRect();
    if (!sheet.width || !sheet.height) return null;
    const left = Math.max(sheet.left, view.left), right = Math.min(sheet.right, view.right);
    const top = Math.max(sheet.top, view.top), bottom = Math.min(sheet.bottom, view.bottom);
    if (right - left < 2 || bottom - top < 2) return null;
    const sx = viewport.width / sheet.width, sy = viewport.height / sheet.height;
    return { x: ((left + right) / 2 - sheet.left) * sx, y: ((top + bottom) / 2 - sheet.top) * sy,
      width: (right - left) * sx, height: (bottom - top) * sy };
  }

  async function applyPaste(payload, at) {
    if (!canPaste()) return;
    if (at !== active) { hint('The page changed while reading the clipboard. Paste again on the page you want.'); return; }
    await task(async () => {
      let page = activePage(), bounds = visibleBounds();
      // A paste can arrive before continuous scrolling updates the active page.
      if (!bounds && continuousEditor) {
        const scroller = documentScroll.getBoundingClientRect();
        const index = nearestContinuousPage(scroller.top + scroller.height / 2);
        const next = pages[index];
        if (next) {
          active = next.id;
          selectedObject = -1;
          await renderEditor();
          page = activePage();
          bounds = visibleBounds();
        }
      }
      if (!page || !bounds) { hint('Scroll the page into view before pasting.'); return; }
      const scale = viewport.scale;
      let mark;
      if (payload.kind === 'object') {
        const source = payload.value;
        const { from, fromAll, removeText, moved, ...editable } = source.mark;
        if (moved && source.pageId === page.id) editable.moved = moved;
        mark = { ...editable, locked: false, rotation: editable.rotation + page.rotation - source.pageRotation };
        if (source.pageId === page.id) {
          const [x, y] = viewport.convertToViewportPoint(mark.x, mark.y);
          [mark.x, mark.y] = viewport.convertToPdfPoint(x + 8 * scale, y + 8 * scale);
        } else {
          const box = objectEditor.geometry(mark);
          const viewScale = viewport.width / paper.clientWidth;
          [mark.x, mark.y] = viewport.convertToPdfPoint(bounds.x - box.width * viewScale / 2 + 8 * scale,
            bounds.y + box.height * viewScale / 2 + 8 * scale);
        }
      } else if (payload.kind === 'image') {
        const image = await readImage(await clipboardImage(payload.value));
        const cap = .85 * Math.min(bounds.width / scale, bounds.height / scale / image.ratio);
        const size = Math.min(image.pxWidth * .75, cap);
        if (!(size >= 1)) throw Error('Zoom out or scroll the page into view before pasting an image.');
        const [x, y] = viewport.convertToPdfPoint(bounds.x - size * scale / 2, bounds.y + size * image.ratio * scale / 2);
        mark = { type: 'image', kind: 'image', label: 'Pasted image', color:[0,0,0], rotation:page.rotation, ...image, size, x, y };
      } else {
        const text = cleanPaste(payload.value);
        if (text.length > 12000 || text.split('\n').length > 150) throw Error('This clipboard text is too long for one object. Paste it in smaller sections.');
        const size = refined ? docText?.size ?? DEFAULT_TEXT_SIZE : Number($('size').value);
        if (!(size >= 1 && size <= 500)) throw Error('Enter a size between 1 and 500 points.');
        mark = { type:'text', text, size, rotation:page.rotation, fontFamily:$('font-family').value,
          fontStyle:$('font-style').value, underline:$('font-underline').checked, strike:$('font-strike').checked,
          color:parseColor(editTool === 'text' ? $('color').value : userColors.text ?? toolColors.text) };
        mark.textWidth = await validateText(text, size, objectFont(mark));
        // A pasted paragraph gets a comfortable box: at most the page inside its quarter-inch edges.
        const most = Math.max(60, paper.clientWidth / scale - 2 * Math.max(EDGE_GAP, paper.clientWidth / scale * .1));
        if (mark.textWidth > most) mark.boxWidth = most;
        await fontsReady(mark);
        const height = size * 1.2 * textLines(mark).length;
        const [x, y] = viewport.convertToPdfPoint(
          Math.max((mark.boxWidth ? EDGE_GAP : 2) * scale, Math.min(bounds.x - shownWidth(mark) * scale / 2, paper.clientWidth - (EDGE_GAP + shownWidth(mark)) * scale)),
          Math.max(size * .95 * scale + 2 * scale, bounds.y - (height / 2 - size * .95) * scale));
        Object.assign(mark, { x, y });
      }
      objectPicks.clear();
      objectPickAnchor = null;
      await addMark(page, mark);
      hint(payload.kind === 'object' ? 'Object pasted.' : payload.kind === 'image' ? 'Image pasted.' : 'Text pasted.');
    });
  }

  const bridge = editorClipboard({
    available: canPaste, target: () => active, hint, apply: applyPaste,
    selected: () => {
      const page = activePage(), mark = page?.marks[selectedObject];
      return mark && { mark: { ...mark, repeat: undefined }, pageId:page.id, pageRotation:page.rotation };
    }
  });
  const paste = button('', bridge.pasteButton);
  paste.id = 'edit-paste';
  paste.title = 'Paste (Ctrl+V or Cmd+V)';
  paste.setAttribute('aria-label', 'Paste');
  paste.innerHTML = '<svg class="ico" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 5H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"/><rect x="8" y="3" width="8" height="4" rx="1"/><path d="M8 12h8m-8 4h6"/></svg><span>Paste</span>';
  $('editor').querySelector('[data-edit-tool="image"]').before(paste);
}

function fileStem(name) {
  return name.replace(/\.pdf$/i, '').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_');
}
// Sign PDF and Fill PDF Forms share Edit PDF's editor (mode 'workspace'), so name their downloads after the page.
function outputPrefix() {
  if (mode === 'workspace') {
    if (/(?:^|\/)sign-pdf\.html$/.test(location.pathname)) return 'signed';
    if (fillMode) return 'filled';
  }
  return tools[mode][1];
}
function filename(index, count, prefix = outputPrefix()) {
  const stem = fileStem(firstName || 'untitled');
  return (toolRefinements() ? '' : 'qdotpdf-') + prefix + '_' + stem + (count > 1 ? '-' + (index + 1) : '') + '.pdf';
}
async function generate(list, split = mode === 'split', prefix) {
  if (!list.length) throw Error('Add at least one page to save a PDF.');
  const groups = new Map();
  for (const page of list) {
    const group = split ? page.group : 0;
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push(page);
  }
  const ready = [];
  let prior = 0;
  const job = toolProgress('Preparing the download…', 0, list.length);
  job?.cancelWith(() => {}); // An incomplete export is discarded before exposing any download.
  try {
    for (const group of groups.values()) {
      status('Preparing PDF ' + (ready.length + 1) + ' of ' + groups.size + '…');
      const name = filename(ready.length, groups.size, prefix);
      checkStageCancel(job);
      await stageYield();
      const bytes = await output(group, { removal: true, job, prior, total: list.length });
      checkStageCancel(job);
      ready.push(new File([bytes], name, { type: 'application/pdf' }));
      prior += group.length;
    }
    return ready;
  } finally { job?.cancelWith(null); }
}
function links(files) {
  downloads.forEach(url => URL.revokeObjectURL(url));
  downloads = files.map(file => URL.createObjectURL(file));
  return files.map((file, index) => {
    const link = document.createElement('a');
    link.href = downloads[index];
    link.download = file.name;
    if (toolRefinements()) link.addEventListener('click', () => { mergeOutputDownloaded = true; });
    const size = file.size > 1048576 ? (file.size / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(file.size / 1024)) + ' KB';
    link.textContent = (files.length === 1 ? 'Download PDF' : 'Download ' + file.name) + ' · ' + size;
    link.className = 'download';
    return link;
  });
}
const next = document.createElement('div');
next.className = 'bar next-tools';
$('downloads').after(next);
function showResults() {
  mergeOutputDownloaded = false;
  $('merge-start-over-result')?.toggleAttribute('hidden', !toolRefinements());
  $('result-preview').hidden = false;
  showPreview(0);
  $('downloads').replaceChildren(...links(results));
  next.replaceChildren();
  const fileChoice = document.createElement('select');
  fileChoice.setAttribute('aria-label', 'Output to continue with');
  for (const [index, result] of results.entries()) fileChoice.add(new Option(result.name, index));
  fileChoice.hidden = results.length === 1;
  const toolChoice = document.createElement('select');
  toolChoice.setAttribute('aria-label', 'Next tool');
  const pageTools = document.createElement('optgroup');
  pageTools.label = 'Pages and editing';
  for (const [id, config] of Object.entries(tools)) pageTools.append(new Option(config[0], id));
  const otherTools = document.createElement('optgroup');
  otherTools.label = 'More tools';
  for (const [page, name] of moreTools) otherTools.append(new Option(name, page));
  toolChoice.append(pageTools, otherTools);
  toolChoice.value = 'workspace';
  next.append(fileChoice, toolChoice, button('Continue with this PDF', () => task(async () => {
    const output = results[Number(fileChoice.value)];
    if (toolChoice.value === 'split') { await sendToSplit(output); return; }
    if (toolChoice.value.endsWith('.html')) { await sendToTool(output, toolChoice.value); return; }
    // Stage 1.37: from any other tool, Edit PDF opens on its own page (only that page has the current editor).
    // Stage 1.47a: Sign PDF shares this editor, but "Edit PDF" still opens the Edit PDF page.
    if (toolChoice.value === 'workspace' && (!refined || /(?:^|\/)sign-pdf\.html$/.test(location.pathname))) { await sendToTool(output, 'edit-pdf.html'); return; }
    const { incoming, name } = await loadFiles([output], 0);
    setMode(toolChoice.value);
    pages = incoming;
    firstName = name;
    active = pages[0].id;
    selection = new Set();
    past = [];
    future = [];
    revision = saved = ++nextRevision;
    startingPages = undefined;
    rememberStart();
    showWork();
    await render();
    status('Opened ' + name + '.');
  })));
  $('work').hidden = true;
  $('done').hidden = false;
  $('done').querySelector('.tick')?.setAttribute('aria-hidden', 'true');
  syncWorkLayout();
  window.scrollTo({ top: 0, behavior: 'instant' });
  focusAfterTask = $('downloads').firstElementChild;
}
function showWork() {
  $('done').hidden = true;
  $('work').hidden = false;
  syncWorkLayout();
  fitToolbar();
}
$('back').onclick = () => { showWork(); status('Returned to the current job.'); };
// Change file asks only when there is work to lose. This window is our own, because the file window
// must open right after a click.
async function agreeToLose({ title, confirm: label }) {
  const untouched = !dirty() || onlyOpened() || (mode === 'workspace' && !restored && formRevision === formSaved && alreadyAtStart());
  if (untouched && !(results.length && !mergeOutputDownloaded)) return true;
  return askToConfirm({ title, message: 'This closes the current PDF and discards any edits you have not saved.', confirm: label });
}
async function startOverJob() {
  if (!toolRefinements() || busy) return;
  if (dirty() || (results.length && !mergeOutputDownloaded)) {
    const agreed = refined && mode === 'workspace'
      ? await askToConfirm({ title: 'Start over with a new file?',
        message: 'This closes the current PDF and discards any edits you have not saved.', confirm: 'Yes, start over' })
      : confirm('Start over? This clears the current job and discards any unsaved work.');
    if (!agreed || busy) return;
  }
  task(async () => {
    const closeOld = clearWork();
    showWork();
    await render();
    status('');
    window.scrollTo(0, 0);
    focusAfterTask = $('pick');
    await closeOld();
  });
}
// The new PDF is opened first, so a file that can't be opened leaves the current work as it is.
async function changeFile(file) {
  const { incoming, name } = await loadFiles([file], 0);
  const closeOld = clearWork();
  sourceCount = 1;
  resetDocText();
  fillStarted = false;
  showWork();
  await place(incoming, name);
  window.scrollTo(0, 0);
  focusAfterTask = changeButton;
  await closeOld();
}
// Forget the current job. The returned function closes its PDFs, once the page no longer shows them.
function clearWork() {
  const retained = [pages, startingPages?.pages ?? [], ...past.map(state => state.pages), ...future.map(state => state.pages)];
  const sources = new Set(retained.flatMap(list => list.map(page => page.source?.pdf).filter(Boolean)));
  pages = []; selection = new Set(); past = []; future = [];
  active = firstName = startingPages = insertAfter = selectionAnchor = undefined;
  results = []; downloads.forEach(url => URL.revokeObjectURL(url)); downloads = [];
  const clearPreview = releasePreview();
  $('result-preview').replaceChildren();
  $('downloads').replaceChildren(); next.replaceChildren();
  $('overflow').open = false;
  $('pick').value = '';
  sourceCount = 0;
  persisted = 0; restored = false; revision = saved = ++nextRevision; clearSession();
  formState = null; formSaved = formRevision;
  $('work').previousElementSibling?.matches('.restore-banner') && $('work').previousElementSibling.remove();
  setMode(initialMode);
  listView = false;
  $('page-zoom').value = 'fit';
  $('zoom').value = $('zoom').defaultValue;
  $('zoom').oninput({ target: $('zoom') });
  return () => Promise.allSettled([clearPreview, ...[...sources].map(pdf => pdf.destroy())]);
}
if (toolRefinements()) {
  $('merge-start-over').onclick = startOverJob;
  $('merge-start-over-result').onclick = startOverJob;
}
async function saveAndContinue() {
  if (mode !== 'workspace' || !pages.length || $('work').hidden) return;
  focusAfterTask = quickSave;
  if (!inlineText.hidden) {
    textError.textContent = 'Apply or cancel this text first, then save.';
    focusAfterTask = textEntry;
    return;
  }
  const exportedRevision = revision;
  const [file] = await generate(pages, false);
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = file.name;
  link.hidden = true;
  document.body.append(link);
  try { link.click(); }
  finally {
    link.remove();
    // Let the browser finish opening the Blob URL before releasing it.
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
  saved = exportedRevision;
  persisted = 0;
  mergeOutputDownloaded = true;
  clearSession();
  status('Download started. You can keep editing.', true);
}

$('run').onclick = () => task(runJob);
async function runJob(reviewedBlankPages) {
  let list = pages;
  if (mode === 'extract' || mode === 'delete') {
    // Pages already taken out with × or “Delete selected”: the button then makes the PDF from what is left.
    const taken = mode === 'delete' && pages.length > 0 && !!startingPages?.pages.some(page => !pages.includes(page));
    if (!reviewedBlankPages && !taken) requireSelection();
    const chosen = reviewedBlankPages ?? selection;
    list = pages.filter(page => chosen.has(page.id) === (mode === 'extract'));
  }
  if (mode === 'delete' && !list.length) {
    removePages(selection);
    await render();
    status('All pages removed. Add a PDF or undo.');
    return;
  }
  results = await generate(list);
  if (mode === 'delete') {
    change(list);
    selection.clear();
    await render();
  }
  // Extraction produces a subset. Keep the working document dirty if it has changes.
  if (mode !== 'extract' || list.length === pages.length) { saved = revision; formSaved = formRevision; persisted = 0; clearSession(); }
  status(results.length + ' PDF file(s) ready.');
  showResults();
}

// A clear warning before an action that removes work (Stage 1.27). Cancel is the default choice.
let confirmBox;
function askToConfirm({ title, message, confirm: confirmLabel }) {
  if (!confirmBox) {
    confirmBox = document.createElement('dialog');
    confirmBox.className = 'qdot-confirm';
    confirmBox.innerHTML = '<div class="qdot-confirm-body"><span class="qdot-confirm-icon" aria-hidden="true">'
      + '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.5 2.5 20h19z"/><path d="M12 10v4.5M12 17.2h.01"/></svg>'
      + '</span><div><h2></h2><p></p></div></div><div class="qdot-confirm-actions">'
      + '<button type="button" class="qdot-confirm-cancel">Cancel</button><button type="button" class="qdot-confirm-ok"></button></div>';
    document.body.append(confirmBox);
  }
  confirmBox.querySelector('h2').textContent = title;
  confirmBox.querySelector('p').textContent = message;
  const ok = confirmBox.querySelector('.qdot-confirm-ok');
  const cancel = confirmBox.querySelector('.qdot-confirm-cancel');
  ok.textContent = confirmLabel;
  confirmBox.setAttribute('aria-label', title);
  return new Promise(resolve => {
    let answer = false;
    ok.onclick = () => { answer = true; confirmBox.close(); };
    cancel.onclick = () => confirmBox.close();
    confirmBox.onclose = () => resolve(answer);
    confirmBox.showModal();
    cancel.focus();
  });
}
const exitDialog = document.createElement('dialog');
exitDialog.setAttribute('aria-label', 'Unsaved changes');
const title = document.createElement('h2');
title.textContent = 'Save your changes?';
const choices = document.createElement('div');
choices.className = 'bar';
let exit;
const saveExit = button('Save and Exit', () => task(async () => {
  status('Saving the working document…');
  try {
    const [link] = links(await generate(pages, false));
    document.body.append(link);
    link.click();
    link.remove();
    saved = revision; formSaved = formRevision;
    persisted = 0; clearSession();
    exitDialog.close();
    leave();
  } catch (error) {
    exitMessage.textContent = error.message;
  }
}));
const discard = button('Exit Without Saving', () => { exitDialog.close(); leave(); });
const stay = button('Stay', () => exitDialog.close());
const exitMessage = document.createElement('p');
exitMessage.setAttribute('role', 'status');
// Only the safe choice stands out.
saveExit.className = 'btn btn-primary'; discard.className = stay.className = 'btn btn-secondary';
choices.append(saveExit, discard, stay);
exitDialog.append(title, choices, exitMessage);
document.body.append(exitDialog);
function leave() {
  leaving = true;
  clearSession();
  exit();
}
// Merge, Organize, Rotate...: the files were only opened. Every file and page is there, in its place, not turned and without
// marks, so there is nothing to save. Edit PDF and Sign PDF, and work that was restored, always go by dirty().
function onlyOpened() {
  if (mode === 'workspace' || restored || formRevision !== formSaved || (results.length && !mergeOutputDownloaded)
    || new Set(pages.map(page => page.source)).size !== sourceCount) return false;
  for (let i = 0; i < pages.length;) {
    const { source } = pages[i];
    if (!source) return false;
    for (let index = 0; index < source.doc.getPageCount(); index++, i++) {
      const page = pages[i];
      if (page?.source !== source || page.index !== index || page.marks.length || (i && page.id < pages[i - 1].id)
        || page.rotation !== source.doc.getPage(index).getRotation().angle) return false;
    }
  }
  return pages.length > 0;
}
function askExit(callback) {
  exit = callback;
  if (!dirty() || onlyOpened()) { leave(); return; }
  saveExit.disabled = !pages.length;
  exitMessage.textContent = pages.length ? '' : 'There are no pages to save. Stay to undo or add pages.';
  if (!exitDialog.open) exitDialog.showModal();
}
// The editor's Exit link is mounted only after a PDF opens.
document.addEventListener('click', event => {
  const link = event.target.closest?.('a[href="/"], a[href="index.html"], a.edit-exit');
  if (!link || event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  askExit(() => location.assign(link.href));
});
window.addEventListener('popstate', () => {
  if (!guard || leaving) return;
  history.pushState(null, '');
  askExit(() => history.go(-2));
});
window.addEventListener('beforeunload', event => {
  if (!dirty() || leaving) return;
  event.preventDefault();
  event.returnValue = '';
});

// ---- Restore unsaved work after an accidental close -------------------------------------------------------
let persisted = 0, restored = false;
// Stage 1.40: unsaved work belongs to the tool page that made it. It is offered only there, and a restore
// never switches this page into another tool (that showed the old built-in editor layout).
const thisPage = location.pathname.split('/').pop() || '';
const modePages = { workspace: 'edit-pdf.html', merge: 'merge-pdf.html', organize: 'organize-pdf.html', rotate: 'rotate-pdf.html',
  delete: 'delete-pdf-pages.html', extract: 'extract-pdf-pages.html', blank: 'add-blank-page-to-pdf.html' };
const workBelongsHere = meta => !!meta && (meta.page ? meta.page === thisPage : meta.tool === tools[initialMode]?.[0]);
function sessionRecord() {
  const sources = new Map();
  for (const page of pages) if (page.source) sources.set(page.source.number, { number: page.source.number, name: page.source.name, bytes: page.source.bytes });
  return { mode, firstName, active: pages.findIndex(page => page.id === active), sources: [...sources.values()],
    pages: pages.map(page => ({ ...page, source: page.source ? page.source.number : 0 })) };
}
setInterval(async () => {
  if (leaving || busy) return;
  // Nothing unsaved any more (saved, or undone back to the start): remove any recovery copy, even one made before a restore.
  if (pages.length && !dirty()) { if (persisted || sessionMeta()) { persisted = 0; clearSession(); } return; }
  if (!pages.length) return;
  if (persisted === revision) return;
  const target = revision;
  try {
    await saveSession(sessionRecord(), { name: firstName, tool: tools[mode][0], page: thisPage, mode, pages: pages.length,
      edits: pages.reduce((total, page) => total + page.marks.length, 0), time: Date.now() });
    persisted = target;
    if (!dirty() || leaving) { persisted = 0; clearSession(); }
  } catch { /* saving a copy is a convenience only */ }
}, 3000);
async function restoreSession() {
  const record = await loadSession();
  if (!record || !record.pages?.length) throw Error('The saved work could not be found.');
  if (record.mode !== initialMode) {
    const target = modePages[record.mode];
    if (target && target !== thisPage) { leaving = true; location.assign(target); return; }
    throw Error('This saved work belongs to another tool.');
  }
  const sources = new Map();
  for (const item of record.sources) {
    const doc = await PDFLib.PDFDocument.load(item.bytes, { updateMetadata: false });
    sources.set(item.number, { doc, pdf: await pdfView(item.bytes), bytes: item.bytes, name: item.name, number: item.number });
  }
  const groups = new Map();
  pages = record.pages.map(page => {
    const id = ++serial;
    if (!groups.has(page.group)) groups.set(page.group, id);
    return { ...page, id, source: page.source ? sources.get(page.source) : null, group: groups.get(page.group) };
  });
  sourceCount = Math.max(sourceCount, ...record.sources.map(item => item.number));
  firstName = record.firstName;
  setMode(record.mode);
  active = pages[Math.max(0, record.active)].id;
  selection = new Set();
  past = []; future = [];
  revision = ++nextRevision;
  saved = 0; restored = true;
  startingPages = undefined;
  rememberStart();
  if (!guard) { history.pushState(null, ''); guard = true; }
  showWork();
  await render();
  status('Your unsaved work was restored.');
}
const lastWork = sessionMeta();
if (workBelongsHere(lastWork)) {
  const banner = document.createElement('div');
  banner.className = 'restore-banner';
  banner.setAttribute('role', 'status');
  const when = new Date(lastWork.time).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
  const text = document.createElement('span');
  text.textContent = 'Unsaved work found: ' + (lastWork.name || 'PDF') + ' (' + lastWork.tool + ', ' + lastWork.pages + ' page'
    + (lastWork.pages === 1 ? '' : 's') + ', ' + lastWork.edits + ' edit' + (lastWork.edits === 1 ? '' : 's') + ', ' + when + '). It is kept only on this computer.';
  const restore = button('Restore it', () => task(async () => { await restoreSession(); banner.remove(); }));
  restore.className = 'btn btn-primary';
  const discard = button('Discard', () => { clearSession(); banner.remove(); });
  discard.className = 'link-button';
  banner.append(text, restore, discard);
  $('work').before(banner);
}

// ---- Keyboard shortcut help --------------------------------------------------------------------------------
const shortcuts = document.createElement('dialog');
shortcuts.setAttribute('aria-label', 'Keyboard shortcuts');
shortcuts.className = 'shortcuts';
{
  const heading = document.createElement('h2');
  heading.textContent = 'Keyboard shortcuts';
  const list = document.createElement('dl');
  for (const [keys, what] of [
    ['Ctrl + Z', 'Undo'], ['Ctrl + Y  or  Ctrl + Shift + Z', 'Redo'],
    ['Delete', 'Delete the selected object'], ['Arrow keys', 'Move the selected object a little'],
    ['Ctrl + click', 'Pick several lines or objects, then drag them together'], ['Drag on an empty spot', 'Draw a box to pick everything inside it'],
    ['Shift + Arrow keys', 'Move it ten times further'], ['Enter', 'Edit the selected text or its properties'],
    ['Alt while dragging', 'Ignore the grid for this move'], ['Shift while drawing a line', 'Keep the line straight at 15° steps'],
    ['?', 'Show this list'], ['Esc', 'Close a window']
  ]) {
    const term = document.createElement('dt'), detail = document.createElement('dd');
    term.textContent = keys; detail.textContent = what;
    list.append(term, detail);
  }
  shortcuts.append(heading, list, button('Close', () => shortcuts.close()));
  document.body.append(shortcuts);
}
const shortcutButton = button('?', () => shortcuts.showModal());
shortcutButton.className = 'shortcut-button';
shortcutButton.title = 'Keyboard shortcuts (?)';
shortcutButton.setAttribute('aria-label', 'Keyboard shortcuts');
propHeader.append(shortcutButton);
document.addEventListener('keydown', event => {
  if (event.key !== '?' || mode !== 'workspace' || event.target.closest('input, textarea, select, [contenteditable], dialog')) return;
  event.preventDefault();
  shortcuts.showModal();
});

// ---- Preview of the finished PDF ---------------------------------------------------------------------------
let previewDoc, mergePreviewObserver, mergePreviewEpoch = 0;

async function releasePreview() {
  mergePreviewEpoch++;
  mergePreviewObserver?.disconnect();
  mergePreviewObserver = undefined;
  const previous = previewDoc;
  previewDoc = undefined;
  try { await previous?.destroy(); } catch { /* already gone */ }
}

function mergeResultStrip(pdf, box) {
  const strip = document.createElement('div');
  strip.className = 'preview-strip merge-result-strip';
  strip.tabIndex = 0;
  strip.setAttribute('aria-label', 'Scroll horizontally to preview all ' + pdf.numPages + ' pages');
  mergePreviewObserver = new IntersectionObserver(entries => {
    for (const entry of entries) {
      const figure = entry.target;
      figure.toggleAttribute('data-near', entry.isIntersecting);
      if (!entry.isIntersecting) { figure.firstChild.replaceChildren(); continue; }
      if (figure.dataset.loading || figure.querySelector('canvas')) continue;
      figure.dataset.loading = 'true';
      (async () => {
        try {
          const sheet = await pdf.getPage(Number(figure.dataset.number));
          if (!strip.isConnected || previewDoc !== pdf) return;
          const base = sheet.getViewport({ scale: 1 });
          // keep the tile's real shape even after its picture is unloaded (stops the tile resizing in a loop)
          figure.firstChild.style.aspectRatio = base.width + ' / ' + base.height;
          const view = sheet.getViewport({ scale: Math.min(340 / base.width, 440 / base.height) });
          const canvas = document.createElement('canvas');
          canvas.width = Math.ceil(view.width); canvas.height = Math.ceil(view.height);
          canvas.setAttribute('aria-label', 'Page ' + figure.dataset.number);
          await sheet.render({ canvasContext: canvas.getContext('2d'), viewport: view }).promise;
          if (strip.isConnected && previewDoc === pdf && figure.hasAttribute('data-near')) figure.firstChild.append(canvas);
        } catch {
          if (strip.isConnected && previewDoc === pdf && figure.hasAttribute('data-near')) figure.firstChild.textContent = 'Preview unavailable';
        } finally { delete figure.dataset.loading; }
      })();
    }
  }, { root: strip, rootMargin: '0px 190px' });
  const figures = document.createDocumentFragment();
  for (let number = 1; number <= pdf.numPages; number++) {
    const figure = document.createElement('figure');
    figure.dataset.number = String(number);
    const placeholder = document.createElement('div');
    placeholder.className = 'merge-result-page';
    const caption = document.createElement('figcaption');
    caption.textContent = 'Page ' + number;
    figure.append(placeholder, caption);
    figures.append(figure);
    mergePreviewObserver.observe(figure);
  }
  strip.append(figures);
  // read every page's shape up front, so tiles have their final size before pictures load
  (async () => {
    const tiles = strip.querySelectorAll('.merge-result-page');
    for (let number = 1; number <= pdf.numPages; number++) {
      if (!strip.isConnected || previewDoc !== pdf) return;
      try {
        const base = (await pdf.getPage(number)).getViewport({ scale: 1 });
        if (!tiles[number - 1].style.aspectRatio) tiles[number - 1].style.aspectRatio = base.width + ' / ' + base.height;
      } catch { return; }
    }
  })();
  const initial = Math.min(170, Math.max(108, window.innerWidth * .18));
  box.append(resultThumbnailZoom(strip, { initial }), strip);
}

async function showPreview(index) {
  const box = $('result-preview');
  box.replaceChildren();
  const released = releasePreview();
  const epoch = mergePreviewEpoch;
  await released;
  if (epoch !== mergePreviewEpoch) return;
  const file = results[index];
  if (!file) return;
  const heading = document.createElement('p');
  heading.className = 'preview-title';
  heading.textContent = 'Check the result before you download';
  box.append(heading);
  if (results.length > 1) {
    const choice = document.createElement('select');
    choice.setAttribute('aria-label', 'File to preview');
    results.forEach((result, i) => choice.add(new Option(result.name, i)));
    choice.value = String(index);
    choice.onchange = () => showPreview(Number(choice.value));
    box.append(choice);
  }
  try {
    const pdf = await pdfView(new Uint8Array(await file.arrayBuffer()));
    if (epoch !== mergePreviewEpoch) { await pdf.destroy(); return; }
    previewDoc = pdf;
    if (toolRefinements()) {
      mergeResultStrip(pdf, box);
      const info = document.createElement('p');
      info.className = 'preview-info';
      info.textContent = file.name + ' · ' + pdf.numPages + (pdf.numPages === 1 ? ' page' : ' pages');
      box.append(info);
      return;
    }
    const strip = document.createElement('div');
    strip.className = 'preview-strip';
    const shown = Math.min(previewDoc.numPages, 6);
    for (let number = 1; number <= shown; number++) {
      const sheet = await previewDoc.getPage(number);
      const base = sheet.getViewport({ scale: 1 });
      const view = sheet.getViewport({ scale: 170 * 2 / base.width });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(view.width); canvas.height = Math.ceil(view.height);
      canvas.setAttribute('aria-label', 'Page ' + number);
      const figure = document.createElement('figure');
      const caption = document.createElement('figcaption');
      caption.textContent = 'Page ' + number;
      figure.append(canvas, caption);
      strip.append(figure);
      await sheet.render({ canvasContext: canvas.getContext('2d'), viewport: view }).promise;
    }
    const info = document.createElement('p');
    info.className = 'preview-info';
    info.textContent = file.name + ' · ' + previewDoc.numPages + ' page' + (previewDoc.numPages === 1 ? '' : 's')
      + (previewDoc.numPages > shown ? ' (first ' + shown + ' shown)' : '');
    box.append(resultThumbnailZoom(strip, { initial: 170 }), strip, info);
  } catch {
    if (epoch === mergePreviewEpoch) box.hidden = true;
  }
}
setMode(mode);
task(render);

pick.disabled = false;

