import * as pdfjs from './vendor/pdf.min.mjs';
import { openJobResult, closeJobResult } from './job-result.js';
import { pageGallery } from './finish-refinements.js?v=stage-1-54';
import { thumbnailZoom, resultThumbnailZoom } from './thumbnail-zoom.js';
import { inspectForm, exportForm, flattenForm } from './fill-forms-model.js?v=stage-1-62b';
import { sendToTool } from './continue-handoff.js?v=stage-1-61d';

const vendor = new URL('./vendor/', import.meta.url);
pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdf.worker.min.mjs', vendor).href;
const view = bytes => pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false, enableXfa: false,
  cMapUrl: new URL('cmaps/', vendor).href, cMapPacked: true, standardFontDataUrl: new URL('standard_fonts/', vendor).href }).promise;
const $ = id => document.getElementById(id);
const host = $('fill-workspace'), status = $('finish-status'), drop = $('drop'), input = $('pick'), result = $('finish-done');
const startGuide = document.querySelector('.tool-start-guide');
const h = (tag, attrs = {}, ...children) => {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (name === 'text') node.textContent = value;
    else if (name.startsWith('on')) node.addEventListener(name.slice(2), value);
    else if (value !== undefined && value !== null && value !== false) node.setAttribute(name, value === true ? '' : value);
  }
  node.append(...children.flat().filter(child => child != null));
  return node;
};
const btn = (text, onclick, attrs = {}) => h('button', { type: 'button', class: 'btn btn-secondary', text, onclick, ...attrs });
const statusTo = (text, error = false) => { status.textContent = text; status.classList.toggle('error', error); };
const revoke = url => { if (url) URL.revokeObjectURL(url); };
const destroy = doc => { if (doc) doc.destroy().catch(() => {}); };
const safeStem = name => name.replace(/\.pdf$/i, '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim().slice(0,140) || 'document';
const keyOf = value => JSON.stringify(value);
let source;
let output;
let busy = false;
let epoch = 0;
let controls = [];
let saveButton;
const changes = () => controls
  .map(field => ({ model: field.model, value: field.get() }))
  .filter(({ model, value }) => keyOf(value) !== keyOf(model.initial));
const signature = () => keyOf(changes().map(({ model, value }) => [model.name, value]));
function pending() { return (output && !output.downloaded) || !!(source && signature() !== (output?.signature ?? '[]')); }

function closeSource() {
  source?.gallery?.destroy();
  destroy(source?.pdf);
  source = undefined;
  host.replaceChildren();
}
function closeOutput() {
  output?.gallery?.destroy();
  destroy(output?.pdf);
  revoke(output?.url);
  revoke(output?.flattenedUrl);
  output = undefined;
  result.replaceChildren();
}
function showStart() {
  closeJobResult(result);
  document.body.classList.remove('has-files');
  $('finish').classList.remove('has-job-file');
  host.hidden = true;
  drop.hidden = startGuide.hidden = false;
}
// Exit and Change file (exit-button.js) ask first when there is work to lose.
addEventListener('qdot-exit', event => { if (pending()) event.preventDefault(); });
function startOver() {
  if (busy) return;
  if (pending() && !confirm('Start over and discard the current form or undownloaded result?')) return;
  epoch++;
  closeOutput(); closeSource(); controls = [];
  input.value = '';
  showStart();
  statusTo('');
  input.focus({ preventScroll: true });
}

function pageText(pages) {
  if (!pages.length) return 'Page not identified';
  return pages.length === 1 ? 'Page ' + pages[0] : 'Pages ' + pages.join(', ');
}

function makeField(model, index) {
  const id = 'fill-field-' + index;
  const description = id + '-note';
  const name = model.label + (model.required ? ' (required)' : '');
  const note = h('small', { id: description, class: 'fill-field-note', text: pageText(model.pages) });
  const attrs = { id, 'aria-describedby': description };
  let field, get, reset, update = value => { field.value = value; }, read = () => field.value;
  const plain = model.type === 'check' || !['multi','radio'].includes(model.type);
  const wrapper = h(plain ? 'div' : 'fieldset', { class: 'fill-field' });
  if (model.type === 'text' || model.type === 'textarea') {
    field = h(model.type === 'text' ? 'input' : 'textarea', { ...attrs, type: model.type === 'text' ? 'text' : undefined,
      rows: model.type === 'textarea' ? 4 : undefined, maxlength: model.maxLength, autocomplete: 'off' });
  } else if (model.type === 'check') {
    field = h('input', { ...attrs, type: 'checkbox' });
    read = () => field.checked;
    update = value => { field.checked = value; };
  } else if (model.type === 'select') {
    field = h('select', attrs, h('option', { value: '', text: '— None —' }),
      model.options.map(option => h('option', { value: option.value, text: option.label })));
  } else if (model.type === 'combo') {
    const list = h('datalist', { id: id + '-choices' }, model.options.map(option => h('option', { value: option.label })));
    field = h('input', { ...attrs, type: 'text', list: id + '-choices', autocomplete:'off' });
    wrapper.append(list);
    read = () => model.options.find(option => option.label === field.value)?.value ?? field.value;
    update = value => { field.value = model.options.find(option => option.value === value)?.label ?? value; };
  } else {
    const choices = model.options.map(({ value, label }, choiceIndex) => {
      const control = h('input', { type: model.type === 'multi' ? 'checkbox' : 'radio', name: id, value, id: id + '-' + choiceIndex, 'aria-describedby': description });
      return { control, row: h('label', { class: 'fill-field-choice' }, control, label) };
    });
    read = () => {
      const checked = choices.filter(item => item.control.checked).map(item => item.control.value);
      return model.type === 'multi' ? checked : checked[0] ?? '';
    };
    update = value => choices.forEach(({ control }) => { control.checked = model.type === 'multi' ? value.includes(control.value) : value === control.value; });
    if (model.type === 'multi') model.initial = model.options.filter(option => model.initial.includes(option.value)).map(option => option.value);
    wrapper.append(h('legend', { text: name }), h('div', { class: 'fill-field-choices' }, choices.map(item => item.row)));
    if (model.type === 'radio' && model.canClear) {
      wrapper.append(btn('Clear selection', () => update(''), { class: 'fill-clear-choice' }));
    }
  }
  if (plain && model.type === 'check') wrapper.append(h('label', { class: 'fill-field-choice', for: id }, field, name));
  else if (plain) wrapper.append(h('label', { for: id, text: name }), field);
  wrapper.append(note);
  get = read;
  reset = () => update(model.initial);
  reset();
  return { model, wrapper, get, reset };
}

function buildWorkspace() {
  const { file, model } = source;
  const strip = h('div', { class: 'finish-gallery finish-input-gallery' });
  const previewNote = h('p', { text: 'Preview of the original file. Choose any thumbnail to see the full page.' });
  const preview = h('section', { class: 'finish-source-panel fill-source-preview', 'aria-label': 'Original page previews' },
    h('div', { class: 'finish-source-zoom-head' }, h('h2', { text: 'Original pages' }), thumbnailZoom(strip, { initial: matchMedia('(max-width:600px)').matches ? 86 : 104 })), previewNote, strip);
  controls = model.editable.map(makeField);
  const pageFilter = h('select', { id: 'fill-page-filter' }, h('option', { value: '', text: 'All pages' }),
    Array.from({ length: model.pageCount }, (_, index) => h('option', { value: String(index + 1), text: 'Page ' + (index + 1) })));
  const empty = h('p', { class:'fnote', hidden: true, text:'No editable fields were found on this page.' });
  pageFilter.addEventListener('change', () => {
    let shown = 0;
    for (const field of controls) {
      field.wrapper.hidden = !!pageFilter.value && !field.model.pages.includes(Number(pageFilter.value));
      if (!field.wrapper.hidden) shown++;
    }
    empty.hidden = !!shown;
  });
  const reopen = btn('Change file', () => {
    if (!busy) window.qdotChangeFile(() => { input.value = ''; input.click(); });
  });
  const reset = btn('Reset', () => {
    if (busy || (!changes().length) || !confirm('Restore the values from the original PDF?')) return;
    controls.forEach(field => field.reset());
    closeOutput();
    statusTo('Original field values restored.');
  }, { 'data-job-reset': true });
  const toolbar = h('div', { class: 'fill-toolbar', 'aria-label': 'Form job actions' }, reopen,
    h('div', { class: 'job-reset-group' }, reset, btn('Start Over', startOver, { 'data-job-start-over': true })));
  const readOnly = model.readOnly.length ? h('details', { class: 'fill-readonly' },
    h('summary', { text: model.readOnly.length + ' read-only or unsupported ' + (model.readOnly.length === 1 ? 'field' : 'fields') + ' left unchanged' }),
    h('ul', {}, model.readOnly.map(item => h('li', { text: item.label + ': ' + item.reason })))) : null;
  const form = h('form', { class: 'finish-form fill-field-panel' },
    h('div', { class: 'fill-panel-head' }, h('h2', { text: 'Form fields' }), h('label', { for: pageFilter.id }, 'Show fields on ', pageFilter)),
    h('p', { class: 'fnote', text: 'You can save a partially filled form. The original is unchanged. Scripts and calculations do not run here.' }),
    h('div', { class: 'fill-fields' }, controls.map(field => field.wrapper)), empty, readOnly);
  saveButton = h('button', { type: 'submit', class: 'btn btn-primary finish-run', text: 'Save Filled PDF' });
  form.append(h('div', { class: 'bar' }, saveButton));
  form.onsubmit = event => { event.preventDefault(); saveForm(); };
  host.replaceChildren(h('div', { class: 'finish-file' }, h('strong', { text: file.name }),
    h('span', { text: ' · ' + model.pageCount + (model.pageCount === 1 ? ' page' : ' pages') + ' · ' + model.editable.length + (model.editable.length === 1 ? ' editable field' : ' editable fields') })),
  toolbar, preview, form);
  return { strip, previewNote };
}

async function load(file) {
  if (!file || busy) return;
  if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') {
    statusTo('Choose a PDF file.', true);
    return;
  }
  if (file.size > 80 * 1024 * 1024) { statusTo('Choose a PDF under 80 MB.', true); return; }
  busy = true;
  statusTo('Opening form…');
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const model = await inspectForm(bytes);
    // Stage 1.46f: forms with real fill-in fields open in the same Fill PDF Forms screen as other PDFs:
    // the page with the fields to type into, and the list of fields beside it. This page stays as a fallback.
    if (/fill-pdf-forms(\.html)?$/.test(location.pathname)) {
      statusTo('Opening the form…');
      try { await sendToTool(file, 'edit-pdf.html', 'fill=1'); return; } catch { /* fall back to the list below */ }
    }
    const token = ++epoch;
    closeOutput(); closeSource();
    closeJobResult(result);
    source = { bytes, model, file };
    const { strip, previewNote } = buildWorkspace();
    drop.hidden = startGuide.hidden = true;
    host.hidden = false;
    document.body.classList.add('has-files');
    $('finish').classList.add('has-job-file');
    statusTo('The form is ready to fill.');
    view(bytes).then(pdf => {
      if (token !== epoch) { destroy(pdf); return; }
      source.pdf = pdf;
      source.gallery = pageGallery({ pdf, strip, h });
    }).catch(() => {
      if (token === epoch) previewNote.textContent = 'Preview unavailable. You can still fill the listed form fields.';
    });
  } catch (error) {
    if (error.noFields) {
      // Stage 1.46: no fill-in fields, so fill it on the page instead (type in the boxes, tick, sign).
      statusTo('This PDF has no fill-in fields, so it is opening in fill mode, where you type straight onto the page…');
      try { await sendToTool(file, 'edit-pdf.html', 'fill=1'); return; }
      catch { statusTo('This PDF has no fill-in fields. Open it in Edit PDF to type on the page.', true); }
    } else statusTo(error.message || 'The PDF could not be opened.', true);
  }
  finally { busy = false; }
}

async function saveForm() {
  if (busy || !source) return;
  busy = true;
  const edits = changes(), savedSignature = signature();
  saveButton.disabled = true;
  statusTo('Saving…');
  try {
    const bytes = await exportForm(source.bytes, edits);
    closeOutput();
    const saved = output = { url: URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' })), signature: savedSignature, downloaded: false };
    const strip = h('div', { class: 'finish-preview-strip finish-gallery' });
    const previewNote = h('p', { class:'finish-preview-info', text: 'Check the saved pages before downloading. Your fields remain editable.' });
    const zoom = resultThumbnailZoom(strip, { initial: matchMedia('(max-width:600px)').matches ? 125 : 170 });
    const download = h('a', { class: 'download', href: saved.url, download: 'filled_' + safeStem(source.file.name) + '.pdf', text: 'Download PDF',
      onclick: () => { saved.downloaded = true; } });
    const flatFeedback = h('p', { class:'fnote', role:'status' });
    const flat = btn('Download Flattened Copy', async () => {
      if (busy || output !== saved) return;
      flat.disabled = true;
      flatFeedback.textContent = 'Preparing a non-editable copy…';
      try {
        if (!saved.flattenedUrl) {
          const flattened = await flattenForm(bytes);
          if (output !== saved) return;
          saved.flattenedUrl = URL.createObjectURL(new Blob([flattened], { type:'application/pdf' }));
        }
        const link = h('a', { href:saved.flattenedUrl, download:'flattened_' + safeStem(source.file.name) + '.pdf' });
        document.body.append(link); link.click(); link.remove();
        saved.downloaded = true;
        flatFeedback.textContent = 'Flattened copy downloaded. The editable download is still available.';
      } catch (error) { flatFeedback.textContent = error.message || 'A flattened copy could not be created safely.'; }
      finally { flat.disabled = false; }
    });
    result.replaceChildren(h('div', { class:'tick', text:'✓' }), h('h2', { text:'Filled PDF ready!' }),
      previewNote, zoom, strip, h('div', { class:'finish-downloads fill-download-actions' }, download, flat),
      h('p', { class:'fnote', text:'The optional flattened copy turns supported visible fields into page content. Those fields will no longer be editable.' }), flatFeedback,
      h('p', { class: 'done-note', text: 'No file was uploaded. Review your completed copy before sharing or submitting it.' }),
      h('div', { class: 'finish-result-actions' },
        btn('← Back to Fill PDF Forms', () => closeJobResult(result, saveButton)),
        h('a', { href: '/', class:'btn btn-primary', text:'Back to All Tools' }),
        btn('Start Over', startOver, { 'data-job-start-over': true })));
    openJobResult(result);
    statusTo('');
    view(bytes).then(pdf => {
      if (output !== saved) { destroy(pdf); return; }
      saved.pdf = pdf;
      saved.gallery = pageGallery({ pdf, strip, h, output: true });
    }).catch(() => { if (output === saved) { previewNote.textContent = 'Preview unavailable. You can still download the editable PDF.'; zoom.hidden = true; } });
  } catch (error) { statusTo(error.message || 'Unable to save this PDF.', true); }
  finally { busy = false; saveButton.disabled = false; }
}

const fileDrag = event => event.dataTransfer?.types.includes('Files');
const highlight = active => drop.classList.toggle('fill-drop-active', active);
for (const event of ['dragover','dragenter']) document.addEventListener(event, e => {
  if (!fileDrag(e)) return;
  e.preventDefault();
  if (!busy && result.hidden && !drop.hidden) { e.dataTransfer.dropEffect = 'copy'; highlight(true); }
});
document.addEventListener('dragleave', event => { if (!event.relatedTarget) highlight(false); });
document.addEventListener('drop', event => {
  if (!event.dataTransfer?.files.length) return;
  event.preventDefault(); highlight(false);
  if (busy || !result.hidden) return;
  if (pending() && !confirm('Open a new PDF and discard the current edits or undownloaded result?')) return;
  load(event.dataTransfer.files[0]);
});
input.addEventListener('change', () => { const file = input.files[0]; input.value = ''; load(file); });
input.disabled = false;
