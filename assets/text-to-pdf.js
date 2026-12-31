// Stage 1.47c: Text to PDF. Paste or open a .txt/.md file, light formatting above the box, Convert to PDF.
// "Open in Create PDF" opens the same text in Create PDF (full editor). Both use doc-engine.js.
import { createDocEditor, fileToHtml, icon, h } from './doc-editor.js?v=stage-1-60e';
import { makePdf, cleanHtml, textToHtml } from './doc-engine.js?v=stage-1-60e';
import { showDone, safeName } from './doc-finish.js?v=stage-1-60e';
import { beginStageProgress, stageYield } from './stage-progress.js?v=141';

const root = document.getElementById('finish');
const HANDOFF = 'qdotpdf-create-handoff';
root.querySelector('#drop')?.remove();
root.querySelector('.tool-start-guide')?.remove();

const toolbarMount = h('div', { class: 't2p-toolbar' });
const box = h('div', { class: 't2p-box' });
const status = h('p', { class: 't2p-status', role: 'status', 'aria-live': 'polite' });
const pick = h('input', { type: 'file', id: 'pick', class: 't2p-hidden-pick', accept: '.txt,.md,.markdown,text/plain,text/markdown', 'aria-label': 'Open a text file', tabindex: '-1' });
let fileName = '';
const more = h('a', { class: 't2p-more', href: 'create-pdf.html?from=text', title: 'Open this text in the full Create PDF editor', onclick: e => { e.preventDefault(); toCreate(); } },
  h('span', { text: 'Open in Create PDF' }), icon('more'));
const editor = createDocEditor({ mount: box, toolbarMount, mode: 'light', extraTools: [more], onFile: file => loadFile(file), onChange: () => { status.textContent = ''; markEmpty(); } });
const paste = h('button', { type: 'button', class: 'btn btn-secondary', text: 'Paste', onclick: pasteClipboard });
const open = h('button', { type: 'button', class: 'btn btn-secondary', text: 'Open a .txt or .md file', onclick: () => pick.click() });
box.append(h('div', { class: 't2p-actions' }, paste, open));
const convert = h('button', { type: 'button', class: 'btn btn-primary finish-run', text: 'Convert to PDF', onclick: run });
const card = h('section', { class: 't2p-card', 'aria-label': 'Text to PDF' }, toolbarMount, box,
  h('div', { class: 't2p-foot' }, h('p', { text: '"Open in Create PDF" moves your text into the full editor: headings, colours, pictures, page numbers and more.' }), convert), status, pick);
const done = h('section', { id: 'finish-done', hidden: true });
// Stage 1.59: how-to video card. It goes away together with the text box.
const video = h('div', { class: 'cp-video' });
video.innerHTML = '<button type="button" class="howto-watch hv2" data-video="assets/video/text-to-pdf.webm" data-poster="assets/video/text-to-pdf.jpg" data-title="How to turn text into a PDF" aria-label="Watch how it works: 28-second video, no sound"><span class="hv2-thumb"><img src="assets/video/text-to-pdf-thumb.jpg" alt="" width="128" height="72" decoding="async"><span class="hv2-play"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5v15l12-7.5z"/></svg></span><span class="hv2-time">0:28</span></span><span class="hv2-text"><strong>Watch how it works</strong><small>28-second video, no sound</small></span><span class="hv2-arrow" aria-hidden="true">→</span></button>';
card.append(video);
root.append(card, done);
document.body.classList.add('t2p-ready');

// The Exit button (exit-button.js) asks before it leaves when there is work to lose.
addEventListener('qdot-exit', event => { if (!editor.isEmpty()) event.preventDefault(); });
function markEmpty() {
  editor.paper.classList.toggle('doc-empty', editor.isEmpty());
  document.body.toggleAttribute('data-job', !editor.isEmpty() && !card.hidden);
}
function startOver() {
  if (!editor.isEmpty() && !confirm('Clear this text and start over?')) return false;
  editor.setHtml(''); fileName = ''; setStatus(''); markEmpty(); editor.focus();
  return true;
}
addEventListener('qdot-start-over', () => { if (!card.hidden && !convert.disabled) startOver(); });
markEmpty();

async function loadFile(file) {
  if (!/\.(txt|md|markdown|text|csv|log)$/i.test(file.name) && !/^text\//.test(file.type)) { fail('Choose a .txt or .md file. For Word or other documents, copy the text and paste it here.'); return; }
  if (file.size > 8e6) { fail('This text file is very large. Split it into smaller files.'); return; }
  editor.setHtml(await fileToHtml(file));
  fileName = file.name.replace(/\.[^.]+$/, '');
  markEmpty();
  setStatus('Opened ' + file.name + '. Format it here, or press Convert to PDF.');
}
pick.addEventListener('change', () => { if (pick.files[0]) loadFile(pick.files[0]); pick.value = ''; });

async function pasteClipboard() {
  try {
    if (navigator.clipboard?.read) {
      const items = await navigator.clipboard.read();
      for (const item of items) {
        if (item.types.includes('text/html')) { const html = await (await item.getType('text/html')).text(); insert(cleanHtml(html)); return; }
        if (item.types.includes('text/plain')) { const text = await (await item.getType('text/plain')).text(); insert(textToHtml(text)); return; }
      }
    }
    const text = await navigator.clipboard.readText();
    if (text) { insert(textToHtml(text)); return; }
    setStatus('The clipboard is empty.');
  } catch {
    editor.focus();
    setStatus('Your browser asks you to paste yourself: press Ctrl+V (or ⌘V on a Mac) in the box.');
  }
}
function insert(html) {
  if (editor.isEmpty()) editor.setHtml(html); else editor.insertHtml(html);
  markEmpty();
}

function toCreate() {
  // Stage 1.60: Create PDF keeps one draft only, so ask here, where nothing is lost by saying no.
  let draft = null;
  try { draft = JSON.parse(localStorage.getItem('qdotpdf-create-doc') || 'null'); } catch {}
  if (draft?.html && draft.touched !== false && (/<(img|table|hr)\b/i.test(draft.html) || draft.html.replace(/<[^>]*>|&nbsp;|\s/g, ''))
    && !confirm('Create PDF has your saved draft “' + (draft.name || 'Untitled document') + '”. Only one draft is kept, so opening this text there will replace it. Go on?')) return;
  try { localStorage.setItem(HANDOFF, JSON.stringify({ html: editor.isEmpty() ? '' : editor.getHtml(), settings: editor.settings, name: fileName || '' })); } catch {}
  location.href = 'create-pdf.html?from=text';
}

const fail = text => { status.textContent = text; status.classList.add('error'); };
const setStatus = text => { status.textContent = text; status.classList.remove('error'); };

async function run() {
  if (editor.isEmpty()) { fail('Type, paste or open some text first.'); editor.focus(); return; }
  convert.disabled = true;
  const job = beginStageProgress('Creating your PDF…', { cancelAction: () => {} });
  try {
    await stageYield();
    const result = await makePdf(editor.getHtml(), editor.settings, { title: fileName || 'Text to PDF' });
    job.end();
    card.hidden = true; markEmpty();
    setStatus('');
    await showDone(done, { ...result, name: safeName(fileName, 'text'), backLabel: '← Back to Text to PDF', back: () => { card.hidden = false; markEmpty(); editor.focus(); },
      startOver: () => { card.hidden = false; if (!startOver()) markEmpty(); } });
  } catch (error) {
    job.end();
    fail(error.message || 'Something went wrong.');
  } finally { convert.disabled = false; }
}
