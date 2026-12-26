import * as pdfjs from './vendor/pdf.min.mjs';
import { pageGallery } from './finish-refinements.js?v=stage-1-54';
import { openJobResult, closeJobResult } from './job-result.js';
import { thumbnailZoom, resultThumbnailZoom } from './thumbnail-zoom.js';
import { readMetadata, writeMetadata } from './pdf-metadata-model.js?v=stage-1-19';

const vendor = new URL('./vendor/', import.meta.url);
pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdf.worker.min.mjs', vendor).href;
const view = bytes => pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false, enableXfa: false,
  cMapUrl: new URL('cmaps/', vendor).href, cMapPacked: true, standardFontDataUrl: new URL('standard_fonts/', vendor).href }).promise;
const $ = id => document.getElementById(id);
const host = $('metadata-workspace'), status = $('finish-status'), drop = $('drop'), picker = $('pick'), result = $('finish-done');
const guide = document.querySelector('.tool-start-guide');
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
const say = (text, error = false) => { status.textContent = text; status.classList.toggle('error', error); };
const destroy = pdf => { if (pdf) pdf.destroy().catch(() => {}); };
const safeStem = name => name.replace(/\.pdf$/i, '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim().slice(0,140) || 'document';
let source, output, busy = false;
let controls = [], removeXmp, saveButton;
const changes = () => controls.map(({ row, control, initial }) => [row.key, control.value, initial]).filter(([,v,i]) => v !== i).map(([k,v]) => [k,v]);
const signature = () => JSON.stringify([changes(), !!removeXmp?.checked]);
const pending = () => !!(output && !output.downloaded) || !!(source && signature() !== (output?.signature ?? '[[],false]'));
// The Exit button (exit-button.js) asks before it leaves when there is work to lose.
addEventListener('qdot-exit', event => { if (pending()) event.preventDefault(); });

function close(which) {
  if (!which) return;
  which.gallery?.destroy();
  destroy(which.pdf);
  if (which.url) URL.revokeObjectURL(which.url);
}
function startOver() {
  if (busy || (pending() && !confirm('Start over and discard the current metadata changes or undownloaded result?'))) return;
  close(source); close(output); source = output = undefined; controls = []; removeXmp = undefined;
  host.replaceChildren(); result.replaceChildren(); closeJobResult(result);
  host.hidden = true; drop.hidden = guide.hidden = false; picker.value = '';
  $('finish').classList.remove('has-job-file');
  document.body.classList.remove('has-files'); say(''); picker.focus({ preventScroll: true });
}

function gallery(bytes, target, report, outputMode = false, zoom = null) {
  const owner = outputMode ? output : source;
  view(bytes).then(pdf => {
    if (owner !== (outputMode ? output : source)) { destroy(pdf); return; }
    if (pdf.numPages > 600) {
      destroy(pdf); report.textContent = 'Thumbnails are not generated for documents over 600 pages.'; if (zoom) zoom.hidden = true; return;
    }
    owner.pdf = pdf;
    owner.gallery = pageGallery({ pdf, strip: target, h, output: outputMode });
  }).catch(() => {
    if (owner === (outputMode ? output : source)) { report.textContent = 'Page previews are unavailable.'; if (zoom) zoom.hidden = true; }
  });
}

const entrySummary = count => count + (count === 1 ? ' document information entry' : ' document information entries');
function showRemoveDialog(trigger) {
  if (busy || !source || (!source.infoCount && !source.hasXmp)) return;
  const dialog = h('dialog', { class:'metadata-remove-dialog', 'aria-labelledby':'metadata-remove-heading' });
  const go = btn('Create Cleaned Copy', () => {
    dialog.close();
    save(true);
  }, { class:'btn btn-primary' });
  const cancel = btn('Cancel', () => dialog.close(), { autofocus:true });
  dialog.append(h('h2', { id:'metadata-remove-heading', text:'Remove document metadata?' }),
    h('p', { text:'A new copy will remove ' + entrySummary(source.infoCount) + (source.hasXmp ? ' and the document XMP packet.' : '. There is no document XMP packet.') }),
    h('p', { class:'fnote', text:'Pending metadata edits will not be used. The original file stays unchanged. This does not remove information from pages, attachments or other objects.' }),
    h('div', { class:'metadata-export' }, cancel, go));
  dialog.addEventListener('close', () => {
    dialog.remove();
    if (!busy && trigger.isConnected) trigger.focus();
  }, { once:true });
  document.body.append(dialog); dialog.showModal();
}
function workspace() {
  const { file, hasXmp, properties, pageCount, infoCount, cleaned } = source;
  const strip = h('div', { class:'finish-gallery finish-input-gallery' });
  const note = h('p', { text:'Page contents are not edited. Select any thumbnail for a larger preview.' });
  const zoom = thumbnailZoom(strip, { initial: matchMedia('(max-width:600px)').matches ? 86 : 104 });
  const preview = h('section', { class:'finish-source-panel', 'aria-label':'Original page previews' },
    h('div', { class:'finish-source-zoom-head' }, h('h2', { text:'Original pages' }), zoom), note, strip);
  controls = properties.map(row => {
    const control = h(row.key === 'Subject' ? 'textarea' : 'input', { type:row.type || 'text', maxlength:2000,
      step:row.type === 'datetime-local' ? 1 : undefined, id:'metadata-' + row.key });
    control.value = row.value;
    return { row, control, initial:control.value };
  });
  const fields = h('div', { class:'metadata-fields' }, controls.map(({ row, control }) => h('label', {},
    h('span', { text:row.label }), control, row.unreadable ? h('small', { text:'The original value could not be displayed and is kept unless replaced or removed.' }) : null)));
  removeXmp = hasXmp ? h('input', { type:'checkbox', id:'metadata-remove-xmp' }) : undefined;
  const xmp = h('fieldset', { class:'metadata-xmp' }, h('legend', { text:'Document XMP metadata' }),
    h('p', { class:'fnote', text:hasXmp ? 'This PDF contains an XMP packet. Keeping it does not synchronize it with your edits; some apps may show the older values.' : 'No document-level XMP packet was found.' }),
    removeXmp ? h('label', {}, removeXmp, 'Remove document XMP from the edited copy') : null);
  saveButton = h('button', { type:'submit', class:'btn btn-primary finish-run', text:'Save Metadata' });
  const remove = btn('Remove Document Metadata', event => showRemoveDialog(event.currentTarget), { disabled: !infoCount && !hasXmp, 'data-job-start-over': true });
  const form = h('form', { class:'finish-form' }, h('h2', { text:'Document information' }),
    cleaned ? h('p', { class:'metadata-clean-status', text:'You’re working on the cleaned copy. To see the original metadata again, choose the original PDF.' }) : null,
    h('p', { class:'fnote', text:'Clear an existing field to remove it. Dates are interpreted in UTC.' }), fields, xmp,
    h('p', { class:'fnote metadata-limits', text:'Not a privacy sanitizer: page contents, attachments, forms, bookmarks, and metadata on individual objects remain.' }),
    h('div', { class:'metadata-export' }, saveButton, remove),
    h('p', { class:'fnote', text:'Save Metadata applies edits above. Remove Document Metadata creates a copy without the entire document Info dictionary or document-level XMP.' }));
  form.onsubmit = event => { event.preventDefault(); save(false); };
  const reset = btn('Reset', () => {
    if (busy || (!changes().length && !removeXmp?.checked)) return;
    if (confirm(cleaned ? 'Reset to the cleaned copy’s metadata?' : 'Restore the original values?')) { controls.forEach(({ control, initial }) => { control.value = initial; }); if (removeXmp) removeXmp.checked = false; }
  }, { 'data-job-reset': true });
  const reopen = btn('+ Change PDF', () => {
    if (busy || (pending() && !confirm('Choose a new PDF and discard the current metadata changes or undownloaded result?'))) return;
    picker.value = ''; picker.click();
  });
  host.replaceChildren(h('div', { class:'finish-file' }, h('strong', { text:file.name }), h('span', { text:' · ' + pageCount + (pageCount === 1 ? ' page' : ' pages') })),
    h('div', { class:'metadata-toolbar', 'aria-label':'Document job actions' }, reopen,
      h('div', { class:'job-reset-group' }, reset, btn('Start Over', startOver, { 'data-job-start-over': true }))), preview, form);
  gallery(source.bytes, strip, note, false, zoom);
}

async function load(file) {
  if (!file || busy) return;
  if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') { say('Choose a PDF file.', true); return; }
  if (file.size > 80 * 1024 * 1024) { say('Choose a PDF under 80 MB.', true); return; }
  busy = true; say('Reading document properties…');
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const { hasXmp, properties, pageCount, infoCount } = await readMetadata(bytes);
    close(source); close(output); output = undefined;
    source = { file, bytes, hasXmp, properties, pageCount, infoCount };
    closeJobResult(result);
    host.hidden = false; guide.hidden = drop.hidden = true;
    $('finish').classList.add('has-job-file'); document.body.classList.add('has-files');
    workspace(); say('');
  } catch (error) { say(error.message || 'Could not read the PDF.', true); }
  finally { busy = false; }
}

async function save(removeAll) {
  if (busy || !source) return;
  const edits = changes(), stripXmp = !!removeXmp?.checked, currentSignature = signature();
  if (!removeAll && !edits.length && !stripXmp) { say('Change a field or choose to remove metadata first.', true); return; }
  busy = true; saveButton.disabled = true; say('Saving…');
  try {
    const before = { infoCount: source.infoCount, hasXmp: source.hasXmp };
    const bytes = await writeMetadata(source.bytes, edits, stripXmp, removeAll);
    const checked = await readMetadata(bytes);
    if ((removeAll && checked.infoCount !== 0) || ((removeAll || stripXmp) && checked.hasXmp)) {
      throw Error('The requested metadata removal could not be verified. The original PDF was not changed.');
    }
    close(output);
    const saved = output = { url: URL.createObjectURL(new Blob([bytes], { type:'application/pdf' })), signature: removeAll ? '[[],false]' : currentSignature, downloaded:false };
    const strip = h('div', { class:'finish-preview-strip finish-gallery' });
    const note = h('p', { class:'finish-preview-info', text: removeAll ? 'Document information: ' + before.infoCount + ' → 0 entries. Document XMP: ' + (before.hasXmp ? 'removed' : 'not present') + '. The original file was not changed.'
      : source.hasXmp && !stripXmp ? 'Document information was updated. Existing XMP was kept, so some viewers may show older values.' : 'The new PDF has your updated document properties.' });
    const zoom = resultThumbnailZoom(strip, { initial: matchMedia('(max-width:600px)').matches ? 125 : 170 });
    result.replaceChildren(h('div', { class:'tick', text:'✓' }), h('h2', { text: removeAll ? 'Document metadata removed' : 'PDF metadata saved' }),
      note, zoom, strip, h('div', { class:'finish-downloads' },
        h('a', { class:'download', href:saved.url, download:(removeAll ? 'metadata-removed_' : 'metadata-edited_') + safeStem(source.file.name) + '.pdf', text:'Download PDF',
          onclick: () => { saved.downloaded = true; } })),
      h('div', { class:'finish-result-actions' },
        btn('← Back to PDF Metadata', () => closeJobResult(result, saveButton)),
        h('a', { href: '/', class:'btn btn-primary', text:'Back to All Tools' }),
        btn('Start Over', startOver, { 'data-job-start-over': true })));
    if (removeAll) {
      const originalFile = source.file;
      close(source);
      source = { file: originalFile, bytes, hasXmp: false, properties: checked.properties, pageCount: checked.pageCount, infoCount: 0, cleaned: true };
      workspace();
    }
    openJobResult(result); say('');
    const previewState = h('p', { class:'fnote', role:'status' });
    strip.after(previewState);
    gallery(bytes, strip, previewState, true, zoom);
  } catch (error) { say(error.message || 'Could not save the PDF safely.', true); }
  finally { busy = false; saveButton.disabled = false; }
}

const fileDrag = event => event.dataTransfer?.types.includes('Files');
const highlight = on => drop.classList.toggle('metadata-drop-active', on);
for (const event of ['dragover','dragenter']) document.addEventListener(event, e => {
  if (!fileDrag(e)) return;
  e.preventDefault();
  if (!busy && result.hidden && !drop.hidden) { e.dataTransfer.dropEffect = 'copy'; highlight(true); }
});
document.addEventListener('dragleave', event => { if (!event.relatedTarget) highlight(false); });
document.addEventListener('drop', event => {
  if (!event.dataTransfer?.files.length) return;
  event.preventDefault(); highlight(false);
  if (busy || !result.hidden || (pending() && !confirm('Choose a new PDF and discard the current changes?'))) return;
  load(event.dataTransfer.files[0]);
});
picker.addEventListener('change', () => { const file = picker.files[0]; picker.value = ''; load(file); });
picker.disabled = false;
