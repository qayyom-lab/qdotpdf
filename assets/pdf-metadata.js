import * as pdfjs from './vendor/pdf.min.mjs';
import { pageGallery } from './finish-refinements.js?v=stage-1-54';
import { openJobResult, closeJobResult } from './job-result.js';
import { resultThumbnailZoom } from './thumbnail-zoom.js';
import { readMetadata, writeMetadata } from './pdf-metadata-model.js?v=stage-1-55';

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
let source, output, busy = false, panel;
const pending = () => !!(output && !output.downloaded) || !!(panel && panel.signature() !== (output?.signature ?? panel.untouched));
// The Exit button (exit-button.js) asks before it leaves when there is work to lose.
addEventListener('qdot-exit', event => { if (pending()) event.preventDefault(); });

function close(which) {
  if (!which) return;
  which.gallery?.destroy();
  destroy(which.pdf);
  if (which.url) URL.revokeObjectURL(which.url);
}
function startOver() {
  if (busy || (pending() && !confirm('Start over and discard your changes or the PDF you have not downloaded?'))) return;
  close(source); close(output); source = output = panel = undefined;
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

const svg = shape => '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + shape + '</svg>';
const ICONS = {
  edit: '<path d="M4 20l1-4L16 5l3 3L8 19l-4 1zM14 7l3 3"/>',
  some: '<circle cx="10" cy="8" r="3.500"/><path d="M3.500 20c.5-4 3-6 6.500-6 1.200 0 2.300.2 3.200.7M15 18.500h6"/>',
  all: '<path d="M6 3h8l4 4v5M6 3v18h6M14 3v4h4M15.500 15.500l5 5M20.500 15.500l-5 5"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.500M12 7.500v.2"/>',
  to: '<path d="M5 12h14m-5-5 5 5-5 5"/>',
  down: '<path d="M6 9l6 6 6-6"/>'
};
const icon = (name, cls) => { const node = h('span', { class:cls }); node.innerHTML = svg(ICONS[name]); return node; };
const NEEDS = [['edit','Edit details','title, author, more'], ['some','Remove some','you pick which'], ['all','Remove all','leave it empty']];
// What "Remove some" can take out, and what is ticked at the start: what tells who made the file, how and when.
const GROUPS = [['author','Author',['Author'],true], ['programs','Programs used',['Creator','Producer'],true], ['dates','Dates',['CreationDate','ModDate'],true],
  ['title','Title',['Title'],false], ['subject','Subject and keywords',['Subject','Keywords'],false]];
const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const day = value => Number(value.slice(8,10)) + ' ' + MONTHS[value.slice(5,7) - 1] + ' ' + value.slice(0,4);
const readable = (row, value) => row.type && value ? day(value) + ', ' + value.slice(11,16) : value;
const list = words => words.length < 2 ? words.join('') : words.slice(0,-1).join(', ') + ' and ' + words.at(-1);

/** The settings on the left and the "What people will see" table. plan() is what the new PDF gets. */
function detailsPanel({ properties, others, hasXmp, xmp }) {
  // A detail that is only in the second copy counts too: other programs show it.
  const rows = properties.map(row => ({ ...row, onlyXmp: !row.value && !row.unreadable && !!xmp?.values[row.key], now: row.value || (!row.unreadable && xmp?.values[row.key]) || '' }));
  const row = key => rows.find(item => item.key === key);
  const has = item => !!item.now || !!item.unreadable;
  let want = 'edit';

  const radios = NEEDS.map(([value]) => h('input', { type:'radio', class:'oc-radio', name:'md-need', value, onchange:() => { want = value; sync(); } }));
  const group = (title, ...kids) => h('fieldset', { class:'oc-group', 'aria-label':title },
    h('div', { class:'oc-head' }, h('span', { class:'oc-step' }), h('span', { text:title })), ...kids);
  const hint = text => h('p', { class:'pp-hint', text });
  const g1 = group('What do you need?', h('div', { class:'oc-cards' }, NEEDS.map(([value, label, sub], i) =>
    h('label', { class:'oc-card' }, radios[i], icon(value, 'oc-icon'), h('b', { class:'oc-name', text:label }), h('small', { class:'oc-sub', text:sub })))));

  for (const item of rows) {
    item.control = h('input', { type:item.type || 'text', maxlength:item.type ? undefined : 2000, step:item.type ? 1 : undefined,
      id:'metadata-' + item.key, autocomplete:'off', placeholder:item.type ? undefined : 'Empty', oninput:() => sync() });
    item.control.value = item.now;
    item.initial = item.control.value;
    item.field = h('label', { class:'md-field' + (['Title','Keywords','CreationDate','ModDate'].includes(item.key) ? ' md-wide' : '') }, h('span', { text:item.label }), item.control,
      item.unreadable ? h('small', { text:'The value could not be read. It stays unless you replace or remove it.' }) : null);
  }
  const fields = keys => h('div', { class:'md-fields' }, keys.map(key => row(key).field));
  const archive = hasXmp && xmp.archive;
  const second = hasXmp ? h('input', { type:'checkbox', id:'metadata-remove-xmp', onchange:() => sync() }) : null;
  if (second) second.checked = !archive;
  const secondHint = hint('');
  const g2 = group('Type the new details', fields(['Title','Author','Subject','Keywords']), hint('Clear a box to remove that detail.'),
    h('details', { class:'md-more' }, h('summary', {}, icon('down', 'md-down'), 'Program and dates'), fields(['Creator','Producer','CreationDate','ModDate']), hint('Times are in UTC.')),
    second ? h('div', { class:'md-second' }, h('label', { class:'md-tick' }, second, h('span', { text:'Also remove the hidden second copy of these details' })), secondHint) : null);

  const line = (item, tick, text) => h(tick ? 'label' : 'div', { class:'md-row' }, tick, h('b', { text:item }), h('span', { class:'md-value', text, title:text }));
  const brief = keys => {
    const values = [...new Set(keys.map(row).filter(has).map(item => item.unreadable ? 'unreadable' : item.type ? day(item.now) : item.now))];
    return values.join(', ') || 'empty';
  };
  const groups = [...GROUPS, ...(others.length ? [['others','Other details',[],true]] : [])].map(([id, label, keys, start]) => {
    const filled = id === 'others' || keys.map(row).some(has);
    const tick = h('input', { type:'checkbox', id:'metadata-drop-' + id, disabled:!filled, onchange:() => sync() });
    tick.checked = start && filled;
    return { id, label, keys, tick, filled, start: tick.checked, node: line(label, tick, id === 'others' ? others.join(', ') : brief(keys)) };
  });
  const archiveText = 'This PDF is marked as an archive or accessible file (PDF/A or PDF/UA). Removing the hidden second copy takes that mark away.';
  const g3 = group('Tick what to remove', h('div', { class:'md-rows' }, groups.map(item => item.node)),
    hasXmp ? hint(archive ? archiveText : 'The hidden second copy of these details is removed too.') : null);
  const g4 = group('This will be removed', h('div', { class:'md-rows md-fixed' }, line('Title and author', null, brief(['Title','Author'])), line('Subject and keywords', null, brief(['Subject','Keywords'])),
    line('Programs used', null, brief(['Creator','Producer'])), line('Dates', null, brief(['CreationDate','ModDate'])),
    others.length ? line('Other details', null, others.join(', ')) : null, hasXmp ? line('Hidden second copy', null, 'found in this PDF') : null),
    archive ? hint(archiveText) : null);

  const summaryLine = h('span', { class:'oc-summary-line' }), problem = h('p', { class:'pp-problem', role:'alert', hidden:true });
  const go = h('button', { type:'submit', class:'btn btn-primary finish-run' });
  const summary = h('div', { class:'oc-summary' }, h('b', { class:'oc-summary-title', text:'Your PDF' }), summaryLine, problem, h('div', { class:'bar' }, go));
  const layout = h('div', { class:'oc-layout pp-layout' }, g1, g2, g3, g4, summary,
    h('p', { class:'fnote', text:'Your original file is not changed. Text, comments, form answers and attachments inside the PDF stay as they are.' }));

  const body = h('tbody');
  const table = h('table', { class:'md-table' }, h('caption', {}, icon('info', 'md-info'), 'Document properties'),
    h('thead', {}, h('tr', {}, h('th', { scope:'col' }, h('span', { class:'pp-said', text:'Detail' })), h('th', { scope:'col', text:'Now' }), h('th', { scope:'col', text:'In the new PDF' }))), body);

  function plan() {
    const removeAll = want === 'all', dropped = groups.filter(item => item.tick.checked);
    const stripXmp = hasXmp && (want !== 'edit' || second.checked);
    const next = {}, edits = [];
    for (const item of rows) {
      const dirty = want === 'edit' && item.control.value !== item.initial;
      const drop = want === 'some' && dropped.some(one => one.keys.includes(item.key)) && has(item);
      next[item.key] = removeAll || drop ? '' : dirty ? item.control.value : item.now;
      item.changed = removeAll || drop ? has(item) : dirty;
      item.keeps = item.unreadable && !item.changed;
      // A detail that is only in the second copy moves to the normal place when that copy goes.
      if (!removeAll && (item.changed || (item.onlyXmp && stripXmp))) edits.push([item.key, next[item.key]]);
    }
    const removeOthers = want === 'some' && dropped.some(item => item.id === 'others');
    return { want, removeAll, stripXmp, removeOthers, edits, next, dropped };
  }
  const signature = () => { const p = plan(); return JSON.stringify([p.want, p.stripXmp, p.removeOthers, p.edits]); };
  /** Nothing to do for this choice: says why above the button. */
  function missing() {
    const p = plan(), bad = rows.find(item => p.want === 'edit' && !item.control.validity.valid);
    const text = bad ? 'Check the date in "' + bad.label + '".'
      : p.removeAll ? (rows.some(has) || others.length || hasXmp ? '' : 'This PDF has no details to remove.')
      : p.want === 'some' ? (p.dropped.length ? '' : groups.some(item => item.filled) ? 'Tick at least one detail to remove.' : 'This PDF has no details to remove.')
      : p.edits.length || p.stripXmp ? '' : 'Change a detail first.';
    problem.textContent = text; problem.hidden = !text;
    if (bad) { bad.control.closest('details')?.setAttribute('open', ''); bad.control.focus(); }
    return !!text;
  }
  function sync() {
    const p = plan();
    radios.forEach(radio => { radio.checked = radio.value === want; radio.closest('label').classList.toggle('on', radio.checked); });
    g2.hidden = want !== 'edit'; g3.hidden = want !== 'some'; g4.hidden = want !== 'all';
    [g1, g2, g3, g4].filter(node => !node.hidden).forEach((node, i) => { node.querySelector('.oc-step').textContent = i + 1; });
    rows.forEach(item => item.control.classList.toggle('md-changed', want === 'edit' && item.changed));
    groups.forEach(item => item.node.classList.toggle('on', item.tick.checked));
    if (second) secondHint.textContent = archive ? archiveText : second.checked ? 'This PDF has one. If it stays, some programs may still show the old title and author.' : 'It stays, so some programs may still show the old details.';
    const count = rows.filter(item => item.changed).length;
    const kept = groups.filter(item => item.filled && !item.tick.checked).map(item => item.label.toLowerCase());
    summaryLine.textContent = p.removeAll ? 'No details left in the new PDF'
      : p.want === 'some' ? (p.dropped.length ? 'Removed: ' + list(p.dropped.map(item => item.label.toLowerCase())) + (kept.length ? ' · ' + list(kept) + (kept.length > 1 || /s$/.test(kept[0]) ? ' stay' : ' stays') : '') : 'Nothing ticked yet')
      : (count ? count + (count === 1 ? ' detail changed' : ' details changed') : 'No details changed yet') + (p.stripXmp ? ' · hidden copy removed' : '');
    go.textContent = p.removeAll ? 'Remove all details' : p.want === 'some' ? 'Remove details' : 'Save details';
    problem.hidden = true;

    const cell = (tag, text, empty) => h(tag, { class:empty ? 'md-empty' : null, text });
    const add = (label, now, next, changed) => h('tr', { class:changed ? 'md-on' : null }, h('th', { scope:'row', text:label }),
      h('td', {}, cell(changed && now ? 's' : 'span', now || 'empty', !now)),
      h('td', {}, h('span', { class:'md-new' }, icon('to', 'md-to'), next ? cell('b', next) : changed ? h('span', { class:'md-tag', text:'Removed' }) : cell('span', 'empty', true))));
    body.replaceChildren(...rows.map(item => add(item.label, item.unreadable ? 'could not be read' : readable(item, item.now), item.keeps ? 'stays as it is' : readable(item, p.next[item.key]), item.changed)),
      ...(others.length ? [add('Other details', others.join(', '), p.removeAll || p.removeOthers ? '' : others.join(', '), p.removeAll || p.removeOthers)] : []),
      ...(hasXmp ? [add('Hidden second copy', 'yes', p.stripXmp ? '' : 'yes', p.stripXmp)] : []));
  }
  function reset() {
    want = 'edit';
    rows.forEach(item => { item.control.value = item.initial; });
    groups.forEach(item => { item.tick.checked = item.start; });
    if (second) second.checked = !archive;
    sync();
  }
  sync();
  return { layout, table, go, plan, signature, missing, reset, untouched: signature() };
}

function workspace() {
  const { file, pageCount } = source;
  panel = detailsPanel(source);
  const strip = h('div', { class:'finish-gallery finish-input-gallery' });
  const note = h('span', { text:'Select a page to see it larger.' });
  const form = h('form', { class:'finish-form', novalidate:true }, panel.layout);
  form.onsubmit = event => { event.preventDefault(); save(); };
  const seen = h('section', { class:'live-preview-panel md-seen', 'aria-label':'What people will see' }, h('h2', { text:'What people will see' }),
    h('p', { class:'md-lead', text:'In the file’s Properties window. Coloured rows are the ones that change.' }), panel.table,
    h('p', { class:'md-pages-note' }, h('b', { text:'Your pages do not change.' }), ' ', note), strip);
  const reset = btn('Reset', () => {
    if (busy || panel.signature() === panel.untouched) return;
    if (confirm('Put back the original details?')) panel.reset();
  }, { 'data-job-reset': true });
  const reopen = btn('Change file', () => {
    if (!busy) window.qdotChangeFile(() => { picker.value = ''; picker.click(); });
  });
  host.replaceChildren(h('div', { class:'finish-file' }, h('strong', { text:file.name }), h('span', { text:' · ' + pageCount + (pageCount === 1 ? ' page' : ' pages') })),
    h('div', { class:'metadata-toolbar', 'aria-label':'Document job actions' }, reopen,
      h('div', { class:'job-reset-group' }, reset, btn('Start Over', startOver, { 'data-job-start-over': true }))),
    h('div', { class:'finish-workspace with-live-preview pp-workspace' }, form, seen));
  gallery(source.bytes, strip, note);
}

async function load(file) {
  if (!file || busy) return;
  if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') { say('Choose a PDF file.', true); return; }
  if (file.size > 80 * 1024 * 1024) { say('Choose a PDF under 80 MB.', true); return; }
  busy = true; say('Reading document properties…');
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const { hasXmp, xmp, properties, others, pageCount, infoCount } = await readMetadata(bytes);
    close(source); close(output); output = undefined;
    source = { file, bytes, hasXmp, xmp, properties, others, pageCount, infoCount };
    closeJobResult(result);
    host.hidden = false; guide.hidden = drop.hidden = true;
    $('finish').classList.add('has-job-file'); document.body.classList.add('has-files');
    workspace(); say('');
  } catch (error) { say(error.message || 'Could not read the PDF.', true); }
  finally { busy = false; }
}

async function save() {
  if (busy || !source || panel.missing()) return;
  const { want, edits, stripXmp, removeAll, removeOthers } = panel.plan(), signature = panel.signature(), saveButton = panel.go;
  busy = true; saveButton.disabled = true; say('Saving…');
  try {
    const bytes = await writeMetadata(source.bytes, edits, stripXmp, removeAll, removeOthers);
    const checked = await readMetadata(bytes);
    const left = edits.some(([key, value]) => { const row = checked.properties.find(item => item.key === key); return !value && (row.value || row.unreadable); });
    if (left || (removeAll && checked.infoCount !== 0) || (removeOthers && checked.others.length) || ((removeAll || stripXmp) && checked.hasXmp)) {
      throw Error('The details could not be removed safely. Your original PDF was not changed.');
    }
    close(output);
    const saved = output = { url: URL.createObjectURL(new Blob([bytes], { type:'application/pdf' })), signature, downloaded:false };
    const strip = h('div', { class:'finish-preview-strip finish-gallery' });
    const note = h('p', { class:'finish-preview-info', text: removeAll ? 'The new PDF has no title, author, programs or dates in its properties. Your original file was not changed.'
      : want === 'some' ? 'The details you ticked are gone from the new PDF. Your original file was not changed.'
      : source.hasXmp && !stripXmp ? 'The new PDF has your details. The hidden second copy was kept, so some programs may show the old ones.' : 'The new PDF has your details. Your original file was not changed.' });
    const zoom = resultThumbnailZoom(strip, { initial: matchMedia('(max-width:600px)').matches ? 125 : 170 });
    result.replaceChildren(h('div', { class:'tick', text:'✓' }), h('h2', { text: removeAll ? 'All details removed' : want === 'some' ? 'Details removed' : 'Details saved' }),
      note, zoom, strip, h('div', { class:'finish-downloads' },
        h('a', { class:'download', href:saved.url, download:(want === 'edit' ? 'metadata-edited_' : 'metadata-removed_') + safeStem(source.file.name) + '.pdf', text:'Download PDF',
          onclick: () => { saved.downloaded = true; } })),
      h('div', { class:'finish-result-actions' },
        btn('← Back to PDF Metadata', () => closeJobResult(result, saveButton)),
        h('a', { href: '/', class:'btn btn-primary', text:'Back to All Tools' }),
        btn('Start Over', startOver, { 'data-job-start-over': true })));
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
  if (busy || !result.hidden || (pending() && !confirm('Open a new PDF and discard your changes?'))) return;
  load(event.dataTransfer.files[0]);
});
picker.addEventListener('change', () => { const file = picker.files[0]; picker.value = ''; load(file); });
picker.disabled = false;
