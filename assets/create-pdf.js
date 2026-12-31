// Stage 1.47c: Create PDF. Start from a blank page or a simple template, write and format on a real page
// (rulers, page setup, pages rail), then Finish & Download. Kept on this device as you type.
import { createDocEditor, icon, h } from './doc-editor.js?v=stage-1-60e';
import { makePdf, pageBox, PAGE_LABELS, DEFAULT_SETTINGS } from './doc-engine.js?v=stage-1-60e';
import { showDone, drawThumbs, pdfjs, safeName } from './doc-finish.js?v=stage-1-60e';
import { beginStageProgress, stageYield } from './stage-progress.js?v=141';

const SAVE_KEY = 'qdotpdf-create-doc';
const HANDOFF = 'qdotpdf-create-handoff';
const RULERS_KEY = 'qdotpdf-create-rulers';
const root = document.getElementById('finish');
root.querySelector('#drop')?.remove();
root.querySelector('.tool-start-guide')?.remove();

const today = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
const TEMPLATES = [
  { id: 'blank', name: 'Blank page', note: 'A4, normal margins', html: '<p><br></p>' },
  { id: 'letter', name: 'Letter', note: 'Address, date, sign-off', font: 'Tinos', fontSize: 12, html:
    `<p style="text-align:right"><b>Your Company Name</b><br>Street, City<br>Phone · email@example.com</p><p style="text-align:right">${today}</p><p>Recipient Name<br>Company<br>Street, City</p><p><b>Subject: Your subject here</b></p><p>Dear Recipient Name,</p><p>Write the first paragraph of your letter here. Say why you are writing in one or two sentences.</p><p>Add the details in the next paragraph. Keep it short and clear, and use a list if there are several points.</p><p>Thank you for your time. Please contact me if you have any questions.</p><p>Kind regards,</p><p><br></p><p><b>Your Name</b><br>Your title</p>` },
  { id: 'cover', name: 'Cover letter', note: 'For a job application', font: 'Tinos', fontSize: 12, html:
    `<p><b style="font-size:16pt">Your Full Name</b><br>City, Country · +971 00 000 0000 · you@example.com</p><hr class="doc-line"><p>${today}</p><p>Hiring Manager<br>Company Name<br>City</p><p><b>Application for the position of Job Title</b></p><p>Dear Hiring Manager,</p><p>I am writing to apply for the Job Title role at Company Name. In one or two sentences, say where you saw the job and why it interests you.</p><p>In my current role as Your Title at Current Company, I have <b>one key achievement with a number</b>. Add a second example that matches what the job asks for.</p><p>I would welcome the chance to discuss how I can help your team. Thank you for your time and consideration.</p><p>Yours sincerely,</p><p><br></p><p><b>Your Full Name</b></p>` },
  { id: 'memo', name: 'Memo', note: 'To, From, Subject', html:
    `<h1 style="color:#0b4f5c">Memo</h1><p><b>To:</b> All staff<br><b>From:</b> Your name<br><b>Date:</b> ${today}<br><b>Subject:</b> Your subject</p><hr class="doc-line"><p>Start with the main message in one or two sentences.</p><h3>Details</h3><ul><li>First point</li><li>Second point</li><li>Third point</li></ul><p>Please reply by <b>the date</b> if you have any questions.</p>` },
  { id: 'notice', name: 'Notice', note: 'Big title, short text', fontSize: 14, html:
    `<h1 style="text-align:center;color:#0b4f5c;font-size:40pt">NOTICE</h1><p style="text-align:center"><span style="background-color:#c62828;color:#ffffff;font-size:18pt"><b>&nbsp;Important information&nbsp;</b></span></p><p><br></p><p style="text-align:center;font-size:18pt">Write the notice here in a few short lines so it can be read from a distance.</p><p><br></p><p style="text-align:center"><b>Date:</b> ${today}<br><b>Contact:</b> name, phone</p>` },
  { id: 'receipt', name: 'Receipt', note: 'Paid items and total', html:
    `<h1 style="color:#0b4f5c">Receipt</h1><p><b>Your Business Name</b><br>Street, City · Phone · email@example.com</p><p><b>Receipt no.:</b> 0001<br><b>Date:</b> ${today}<br><b>Received from:</b> Customer name</p><hr class="doc-line"><p><b>Items</b></p><ul><li>Item or service: 1 × AED 100.00 = <b>AED 100.00</b></li><li>Item or service: 2 × AED 25.00 = <b>AED 50.00</b></li></ul><hr class="doc-line"><p style="text-align:right">Subtotal: AED 150.00<br>VAT 5%: AED 7.50<br><b style="font-size:14pt">Total paid: AED 157.50</b></p><p><b>Paid by:</b> Cash / Card / Bank transfer</p><p><br></p><p style="text-align:center;color:#4b5563">Thank you for your business.</p>` },
  { id: 'invoice', name: 'Invoice', note: 'Items table, VAT and total', html:
    `<table class="doc-table" data-borders="none"><colgroup><col style="width:55%"><col style="width:45%"></colgroup><tbody><tr><td><b style="font-size:16pt;color:#0b4f5c">Your Business Name</b><br>Street, City, Country<br>Phone · email@example.com<br>TRN: 000000000000000</td><td style="text-align:right"><b style="font-size:24pt;color:#0b4f5c">INVOICE</b><br><b>Invoice no.:</b> INV-0001<br><b>Date:</b> ${today}<br><b>Due date:</b> within 30 days</td></tr></tbody></table><p><b>Bill to</b><br>Customer name<br>Company<br>Street, City</p><table class="doc-table doc-head"><colgroup><col style="width:52%"><col style="width:10%"><col style="width:19%"><col style="width:19%"></colgroup><tbody><tr><td>Description</td><td style="text-align:right">Qty</td><td style="text-align:right">Unit price (AED)</td><td style="text-align:right">Amount (AED)</td></tr><tr><td>Item or service</td><td style="text-align:right">1</td><td style="text-align:right">250.00</td><td style="text-align:right">250.00</td></tr><tr><td>Item or service</td><td style="text-align:right">2</td><td style="text-align:right">50.00</td><td style="text-align:right">100.00</td></tr><tr><td>Item or service</td><td style="text-align:right">1</td><td style="text-align:right">50.00</td><td style="text-align:right">50.00</td></tr></tbody></table><table class="doc-table" data-borders="none"><colgroup><col style="width:55%"><col style="width:25%"><col style="width:20%"></colgroup><tbody><tr><td><br></td><td style="text-align:right">Subtotal</td><td style="text-align:right">400.00</td></tr><tr><td><br></td><td style="text-align:right">VAT 5%</td><td style="text-align:right">20.00</td></tr><tr><td><br></td><td style="text-align:right;background:#dff0ee"><b>Total due</b></td><td style="text-align:right;background:#dff0ee"><b>AED 420.00</b></td></tr></tbody></table><p><b>Payment details</b><br>Bank name · Account name<br>IBAN: AE00 0000 0000 0000 0000 000</p><p>Thank you for your business.</p>` },
  { id: 'quote', name: 'Quotation', note: 'Prices, terms, sign to accept', html:
    `<table class="doc-table" data-borders="none"><colgroup><col style="width:55%"><col style="width:45%"></colgroup><tbody><tr><td><b style="font-size:16pt;color:#0b4f5c">Your Business Name</b><br>Street, City, Country<br>Phone · email@example.com<br>TRN: 000000000000000</td><td style="text-align:right"><b style="font-size:24pt;color:#0b4f5c">QUOTATION</b><br><b>Quote no.:</b> Q-0001<br><b>Date:</b> ${today}<br><b>Valid until:</b> 30 days from the date</td></tr></tbody></table><p><b>Prepared for</b><br>Customer name<br>Company<br>Street, City</p><table class="doc-table doc-head"><colgroup><col style="width:52%"><col style="width:10%"><col style="width:19%"><col style="width:19%"></colgroup><tbody><tr><td>Description</td><td style="text-align:right">Qty</td><td style="text-align:right">Unit price (AED)</td><td style="text-align:right">Amount (AED)</td></tr><tr><td>Item or service</td><td style="text-align:right">1</td><td style="text-align:right">250.00</td><td style="text-align:right">250.00</td></tr><tr><td>Item or service</td><td style="text-align:right">2</td><td style="text-align:right">50.00</td><td style="text-align:right">100.00</td></tr><tr><td>Item or service</td><td style="text-align:right">1</td><td style="text-align:right">50.00</td><td style="text-align:right">50.00</td></tr></tbody></table><table class="doc-table" data-borders="none"><colgroup><col style="width:55%"><col style="width:25%"><col style="width:20%"></colgroup><tbody><tr><td><br></td><td style="text-align:right">Subtotal</td><td style="text-align:right">400.00</td></tr><tr><td><br></td><td style="text-align:right">VAT 5%</td><td style="text-align:right">20.00</td></tr><tr><td><br></td><td style="text-align:right;background:#dff0ee"><b>Total</b></td><td style="text-align:right;background:#dff0ee"><b>AED 420.00</b></td></tr></tbody></table><p><b>Terms</b></p><ul><li>Prices are in AED and include VAT as shown.</li><li>Delivery within 7 working days of order.</li><li>Payment: 50% with order, 50% on delivery.</li></ul><p><br></p><table class="doc-table" data-borders="none"><colgroup><col style="width:50%"><col style="width:50%"></colgroup><tbody><tr><td><b>Accepted by:</b> ____________________</td><td><b>Date:</b> ____________________</td></tr></tbody></table>` },
  { id: 'resume', name: 'Resume (CV)', note: 'Profile, experience, skills', html:
    `<p style="text-align:center"><b style="font-size:24pt;color:#0b4f5c">Your Full Name</b><br>Job title you want</p><p style="text-align:center;font-size:10pt">City, Country · +971 00 000 0000 · you@example.com · linkedin.com/in/yourname</p><hr class="doc-line"><h2 style="color:#0b4f5c">Profile</h2><p>Two or three sentences about who you are, your main skills and the kind of role you are looking for.</p><h2 style="color:#0b4f5c">Experience</h2><table class="doc-table" data-borders="none"><colgroup><col style="width:24%"><col style="width:76%"></colgroup><tbody><tr><td style="color:#4b5563">2022 to now</td><td><b>Job title</b>, Company name · City<br>What you did and what you achieved, with a number if you can (for example, cut costs by 10%).</td></tr><tr><td style="color:#4b5563">2019 to 2022</td><td><b>Job title</b>, Company name · City<br>Your main tasks and one result you are proud of.</td></tr></tbody></table><h2 style="color:#0b4f5c">Education</h2><table class="doc-table" data-borders="none"><colgroup><col style="width:24%"><col style="width:76%"></colgroup><tbody><tr><td style="color:#4b5563">2015 to 2019</td><td><b>Degree or course</b>, University or school · City</td></tr></tbody></table><h2 style="color:#0b4f5c">Skills</h2><table class="doc-table" data-borders="none"><colgroup><col style="width:50%"><col style="width:50%"></colgroup><tbody><tr><td>• Skill one<br>• Skill two<br>• Skill three</td><td>• Languages: English, Arabic<br>• Software you use<br>• Driving licence</td></tr></tbody></table>` },
  { id: 'prices', name: 'Price list', note: 'Items and prices', html:
    `<h1 style="color:#0b4f5c">Price list</h1><p>Prices valid from ${today}. All prices include VAT.</p><h2>Category one</h2><ul><li>Item name: <b>AED 25.00</b></li><li>Item name: <b>AED 40.00</b></li><li>Item name: <b>AED 55.00</b></li></ul><h2>Category two</h2><ul><li>Item name: <b>AED 15.00</b></li><li>Item name: <b>AED 30.00</b></li></ul><hr class="doc-line"><p style="font-size:9pt;color:#4b5563">Prices may change without notice. Contact us for bulk orders.</p>` },
  { id: 'meeting', name: 'Meeting minutes', note: 'Attendees, decisions, actions', html:
    `<h1 style="color:#0b4f5c">Minutes of meeting</h1><p><b>Meeting:</b> Name of meeting<br><b>Date and time:</b> ${today}, 10:00 to 11:00<br><b>Place:</b> Meeting room or online<br><b>Chair:</b> Name · <b>Minutes by:</b> Name</p><p><b>Present:</b> Names<br><b>Apologies:</b> Names</p><h2>1. Previous minutes</h2><p>The minutes of the last meeting were agreed.</p><h2>2. Topic</h2><p>Short summary of the discussion.</p><p><b>Decision:</b> What was agreed.</p><h2>3. Any other business</h2><p>None.</p><h2>Actions</h2><ul><li>☐ Action · <i>owner</i> · due date</li><li>☐ Action · <i>owner</i> · due date</li></ul><p><b>Next meeting:</b> date, time and place.</p>` }
];

// ------------------------------------------------------------ start screen
const saved = (() => { try { return JSON.parse(localStorage.getItem(SAVE_KEY) || 'null'); } catch { return null; } })();
const start = h('section', { class: 'cp-start', 'aria-label': 'Start a document' });
function renderStart() {
  const last = (() => { try { return JSON.parse(localStorage.getItem(SAVE_KEY) || 'null'); } catch { return null; } })();
  const cards = TEMPLATES.map(t => h('button', { type: 'button', class: 'cp-template' + (t.id === 'blank' ? ' blank' : ''), 'data-template': t.id, onclick: () => askReplace(() => openDoc(t)) },
    h('span', { class: 'cp-thumb cp-thumb-' + t.id, 'aria-hidden': 'true' }, t.id === 'blank' ? h('b', { text: '+' }) : [h('i'), h('i'), h('i'), h('i'), h('i'), h('i')]),
    h('strong', { text: t.name }), h('small', { text: t.note })));
  start.replaceChildren(...[
    last?.html && last.touched !== false ? h('div', { class: 'cp-continue' }, h('div', {}, h('strong', { text: 'Continue where you left off' }),
      h('span', { text: (last.name || 'Untitled document') + ' · saved on this device ' + when(last.saved) })),
    h('div', { class: 'cp-continue-actions' }, h('button', { type: 'button', class: 'btn btn-secondary', text: 'Delete it', onclick: () => { if (confirm('Delete the saved document from this device?')) { localStorage.removeItem(SAVE_KEY); renderStart(); } } }),
      h('button', { type: 'button', class: 'btn btn-primary', text: 'Continue', onclick: () => openDoc(null, last) }))) : null,
    h('div', { class: 'cp-start-head' }, h('h2', { text: 'Start with' }), h('a', { href: 'text-to-pdf.html', text: 'Already have text? Text to PDF →' })),
    h('div', { class: 'cp-templates' }, cards),
    h('ul', { class: 'cp-checks' }, ['22 fonts', 'Tables, lists, links, pictures', 'Saved on this device as you type', 'Real, searchable text in the PDF'].map(t => h('li', { text: t }))),
    videoCard()].filter(Boolean));
}
function videoCard() {
  const box = document.createElement('div');
  box.className = 'cp-video';
  box.innerHTML = '<button type="button" class="howto-watch hv2" data-video="assets/video/create-pdf.webm?v=2" data-poster="assets/video/create-pdf.jpg?v=2" data-title="How to create a PDF" aria-label="Watch how it works: 39-second video, no sound"><span class="hv2-thumb"><img src="assets/video/create-pdf-thumb.jpg?v=2" alt="" width="128" height="72" decoding="async"><span class="hv2-play"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5v15l12-7.5z"/></svg></span><span class="hv2-time">0:39</span></span><span class="hv2-text"><strong>Watch how it works</strong><small>39-second video, no sound</small></span><span class="hv2-arrow" aria-hidden="true">→</span></button>';
  return box;
}
const when = t => {
  if (!t) return '';
  const mins = Math.round((Date.now() - t) / 60000);
  return mins < 1 ? 'just now' : mins < 60 ? mins + ' min ago' : mins < 1440 ? Math.round(mins / 60) + ' h ago' : new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
};
const done = h('section', { id: 'finish-done', hidden: true });
root.append(start, done);
renderStart();

// ------------------------------------------------------------ workspace
let editor = null, work = null, docName = 'Untitled document', saveTimer = 0, thumbTimer = 0, thumbToken = 0, railPdf = null;
const els = {};

function buildWorkspace() {
  const nameInput = h('input', { class: 'cp-name', type: 'text', value: docName, 'aria-label': 'Document name', maxlength: 80, spellcheck: 'false',
    oninput: () => { docName = nameInput.value.trim() || 'Untitled document'; queueSave(); } });
  const savedNote = h('span', { class: 'cp-saved', role: 'status' }, h('i'), h('span', { text: 'Saved on this device' }));
  const finish = h('button', { type: 'button', class: 'btn btn-primary cp-finish', onclick: finishDoc }, icon('check'), h('span', { text: 'Finish & Download' }));
  const setupToggle = h('button', { type: 'button', class: 'btn btn-secondary cp-setup-toggle', text: 'Page setup', 'aria-expanded': 'false', onclick: () => {
    const open = !work.classList.contains('cp-setup-open'); work.classList.toggle('cp-setup-open', open); setupToggle.setAttribute('aria-expanded', String(open)); } });
  const exit = h('button', { type: 'button', class: 'btn btn-secondary cp-exit', title: 'Close the editor. Your document stays saved on this device.', onclick: () => askExit(closeDoc) }, icon('exit'), h('span', { text: 'Exit' }));
  const startOver = h('button', { type: 'button', class: 'cp-startover', title: 'Delete this document and start a new one', onmousedown: e => e.preventDefault(), onclick: startOverDoc }, icon('start-over'), h('span', { text: 'Start Over' }));
  const logo = document.querySelector('header .brand')?.cloneNode(true) || h('a', { href: '/', text: 'QdotPDF' });
  logo.classList.add('cp-logo'); logo.querySelector('.qd-tag')?.remove();
  const head = h('div', { class: 'cp-head' }, logo, h('span', { class: 'cp-div' }), h('span', { class: 'edit-mode-tag cp-pill', text: 'Create PDF' }), nameInput,
    h('span', { class: 'doc-spacer' }), savedNote, setupToggle, startOver, finish, exit);
  const toolsBar = h('div', { class: 'cp-tools' });
  const rulersBtn = h('button', { type: 'button', class: 'doc-tool cp-rulers-btn', 'aria-pressed': 'true', title: 'Show or hide the rulers', onmousedown: e => e.preventDefault(), onclick: () => setRulers(rulersBtn.getAttribute('aria-pressed') !== 'true') },
    h('span', { text: 'Rulers' }), icon('ruler'));
  const rail = h('aside', { class: 'cp-pages', 'aria-label': 'Pages' }, h('h2', { text: 'Pages' }), h('div', { class: 'cp-thumbs' }));
  const column = h('div', { class: 'cp-column' });
  const stage = h('div', { class: 'cp-stage' }, column);
  const setup = buildSetup();
  const words = h('span'), pageOf = h('span');
  const bar = h('div', { class: 'cp-status' }, h('span', { class: 'cp-local' }, h('i'), document.createTextNode('Local processing')), words, pageOf,
    h('span', { class: 'doc-spacer' }), h('span', { class: 'cp-hint', text: 'Paste from Word or a website keeps bold, lists and links' }));
  work = h('div', { class: 'cp-work', role: 'application', 'aria-label': 'Create PDF editor' }, head, toolsBar, h('div', { class: 'cp-main' }, rail, stage, setup), bar);
  document.body.append(work);
  stage.addEventListener('scroll', () => requestAnimationFrame(showPage), { passive: true });
  Object.assign(els, { nameInput, savedNote, rail, stage, column, words, pageOf, rulersBtn, toolsBar, startOver });
  return { toolsBar, column, rulersBtn };
}

function buildSetup() {
  const seg = (key, options, label) => {
    const group = h('div', { class: 'cp-seg', role: 'radiogroup', 'aria-label': label },
      options.map(([v, t]) => h('button', { type: 'button', role: 'radio', 'data-v': v, text: t, onclick: () => { editor.setSettings({ [key]: v }); syncSetup(); fit(); } })));
    group.dataset.key = key;
    return group;
  };
  const toggle = (key, label, extra) => {
    const input = h('input', { type: 'checkbox', role: 'switch', onchange: () => { editor.setSettings({ [key]: input.checked }); syncSetup(); queueThumbs(); } });
    input.dataset.key = key;
    return h('label', { class: 'cp-switch' }, h('span', { text: label }), input, h('i', { 'aria-hidden': 'true' }), extra || null);
  };
  const wmText = h('input', { type: 'text', class: 'cp-wm-text', maxlength: 40, 'aria-label': 'Watermark text', oninput: () => { editor.setSettings({ watermarkText: wmText.value }); queueThumbs(); } });
  els.wmText = wmText;
  return h('aside', { class: 'cp-setup', 'aria-label': 'Page setup' }, h('h2', { text: 'Page setup' }),
    h('p', { class: 'cp-label', text: 'Page size' }), seg('size', Object.entries(PAGE_LABELS), 'Page size'),
    h('p', { class: 'cp-label', text: 'Orientation' }), seg('orientation', [['portrait', 'Portrait'], ['landscape', 'Landscape']], 'Orientation'),
    h('p', { class: 'cp-label', text: 'Margins' }), seg('margins', [['narrow', 'Narrow'], ['normal', 'Normal'], ['wide', 'Wide']], 'Margins'),
    h('p', { class: 'cp-custom-note', hidden: true, text: 'Custom margins (set on the rulers).' }),
    toggle('pageNumbers', 'Page numbers'), toggle('watermark', 'Watermark text'), h('div', { class: 'cp-wm-row', hidden: true }, wmText));
}
function syncSetup() {
  const s = editor.settings;
  work.querySelectorAll('.cp-seg').forEach(g => g.querySelectorAll('button').forEach(b => { const on = s[g.dataset.key] === b.dataset.v; b.setAttribute('aria-checked', String(on)); b.classList.toggle('on', on); }));
  work.querySelectorAll('.cp-switch input').forEach(i => { i.checked = !!s[i.dataset.key]; });
  work.querySelector('.cp-custom-note').hidden = s.margins !== 'custom';
  work.querySelector('.cp-wm-row').hidden = !s.watermark;
  els.wmText.value = s.watermarkText || '';
}

// Stage 1.60a: the counter names the page in the middle of the screen, not the one with the text cursor.
function showPage() {
  if (!editor?.pages) return;
  const r = els.stage.getBoundingClientRect();
  els.pageOf.textContent = 'Page ' + editor.pageAt(r.top + r.height / 2) + ' of ' + editor.pages.length;
}

function setRulers(on) {
  els.rulersBtn.setAttribute('aria-pressed', String(on));
  editor.wrap.classList.toggle('cp-no-rulers', !on);
  try { localStorage.setItem(RULERS_KEY, on ? '1' : '0'); } catch {}
  fit();
}

function fit() {
  if (!editor) return;
  const [w] = pageBox(editor.settings);
  const px = w * 96 / 72 + (editor.wrap.classList.contains('cp-no-rulers') ? 0 : 26);
  const avail = els.stage.clientWidth - 40;
  const z = Math.max(0.35, Math.min(1.25, avail / px, 1));
  els.column.style.zoom = String(z);
  editor.setZoom(z);
  editor.rulers?.draw();
}

function openDoc(template, savedDoc) {
  document.body.classList.add('cp-editing');
  if (!work) buildWorkspace();
  const base = savedDoc ? { ...DEFAULT_SETTINGS, ...savedDoc.settings } : { ...DEFAULT_SETTINGS, ...(template?.font ? { font: template.font } : {}), ...(template?.fontSize ? { fontSize: template.fontSize } : {}) };
  docName = savedDoc?.name || (template && template.id !== 'blank' ? template.name : 'Untitled document');
  els.nameInput.value = docName;
  els.column.replaceChildren();
  els.toolsBar.replaceChildren();
  editor = createDocEditor({ mount: els.column, toolbarMount: els.toolsBar, mode: 'full', settings: base, html: savedDoc?.html || template?.html || '<p><br></p>',
    extraTools: [els.rulersBtn], onChange: () => { queueSave(); queueThumbs(); },
    onStatus: ({ words }) => { els.words.textContent = words + (words === 1 ? ' word' : ' words'); showPage(); } });
  showPage();
  const rulersOn = (() => { try { return localStorage.getItem(RULERS_KEY) !== '0'; } catch { return true; } })();
  openedAs = docKey(); touched = savedDoc ? savedDoc.touched !== false : false;
  setRulers(rulersOn);
  syncSetup();
  requestAnimationFrame(() => { fit(); editor.focus(); els.stage.scrollTop = 0; });
  queueSave(); queueThumbs(200);
}

function closeDoc() {
  saveNow();
  document.body.classList.remove('cp-editing');
  work?.remove(); work = null; editor = null;
  renderStart();
  window.scrollTo({ top: 0, behavior: 'instant' });
}

// Exit guard: the document is always kept on this device, but say so and offer the PDF before leaving.
let exitBox = null;
// Stage 1.60: only one document is kept, so ask before a new one takes the place of a draft someone worked on.
let openedAs = '', touched = false, replaceBox = null;
const docKey = () => JSON.stringify([editor.getHtml(), editor.settings, docName]);
function askReplace(start, back) {
  let last = null;
  try { last = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null'); } catch {}
  // An untouched template or an empty page is nothing to lose. Drafts from before this stage have no mark, so they count.
  const kept = last?.html && last.touched !== false && (/<(img|table|hr)\b/i.test(last.html) || last.html.replace(/<[^>]*>|&nbsp;|\s/g, ''));
  if (!kept) { start(); return; }
  if (!replaceBox) {
    replaceBox = h('dialog', { class: 'cp-exit-box', 'aria-labelledby': 'cp-replace-title' });
    document.body.append(replaceBox);
  }
  const leave = then => { replaceBox.oncancel = null; replaceBox.close(); then?.(); };
  const mine = h('button', { type: 'button', class: 'btn btn-primary', text: 'Continue my draft', onclick: () => leave(() => openDoc(null, last)) });
  const fresh = h('button', { type: 'button', class: 'btn btn-secondary', text: 'Replace it', onclick: () => leave(start) });
  const cancel = h('button', { type: 'button', class: 'btn btn-secondary', text: 'Cancel', onclick: () => leave(back) });
  replaceBox.replaceChildren(h('h2', { id: 'cp-replace-title', text: 'Replace your saved draft?' }),
    h('p', { text: `“${last.name || 'Untitled document'}” (saved ${when(last.saved)}) is still on this device. Only one draft is kept, so a new document will replace it. If you need it, continue it and download the PDF first.` }),
    h('div', { class: 'cp-exit-actions' }, mine, fresh, cancel));
  replaceBox.oncancel = e => { e.preventDefault(); leave(back); };
  replaceBox.showModal();
  mine.focus();
}
function askExit(leave) {
  if (!editor) { leave(); return; }
  saveNow();
  if (!touched) { leave(); return; } // nothing written, nothing to lose
  if (!exitBox) {
    exitBox = h('dialog', { class: 'cp-exit-box', 'aria-labelledby': 'cp-exit-title' });
    document.body.append(exitBox);
  }
  const go = h('button', { type: 'button', class: 'btn btn-secondary', text: 'Exit', onclick: () => { exitBox.close(); leave(); } });
  const pdf = h('button', { type: 'button', class: 'btn btn-primary', text: 'Download PDF first', onclick: () => { exitBox.close(); finishDoc(); } });
  const stay = h('button', { type: 'button', class: 'btn btn-secondary', text: 'Stay', onclick: () => exitBox.close() });
  exitBox.replaceChildren(h('h2', { id: 'cp-exit-title', text: 'Leave the editor?' }),
    h('p', { text: `“${docName}” is saved on this device, so you can continue it later from Create PDF. If you need the PDF now, download it first.` }),
    h('div', { class: 'cp-exit-actions' }, pdf, go, stay));
  exitBox.showModal();
  stay.focus();
}
// Links that leave the page (logo, header links) get the same guard while the editor is open.
document.addEventListener('click', e => {
  const a = e.target.closest?.('a[href]');
  if (!a || !editor || !work?.contains(a) || e.defaultPrevented || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || a.target === '_blank') return;
  e.preventDefault();
  askExit(() => { saveNow(); location.assign(a.href); });
});

function startOverDoc() {
  if (!confirm('Start a new document? The one you are working on will be deleted from this device.')) return;
  clearTimeout(saveTimer);
  try { localStorage.removeItem(SAVE_KEY); } catch {}
  document.body.classList.remove('cp-editing');
  work?.remove(); work = null; editor = null;
  renderStart();
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function queueSave() {
  clearTimeout(saveTimer);
  els.savedNote.classList.add('saving'); els.savedNote.lastChild.textContent = 'Saving…';
  saveTimer = setTimeout(saveNow, 600);
}
function saveNow() {
  clearTimeout(saveTimer);
  if (!editor) return;
  touched ||= docKey() !== openedAs;
  // A template nobody changed is not a draft: keep nothing, so an earlier draft also stays until the first change.
  if (!touched) { els.savedNote.classList.remove('saving', 'error'); els.savedNote.lastChild.textContent = 'Saved as you type'; return; }
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify({ html: editor.getHtml(), settings: editor.settings, name: docName, saved: Date.now(), touched }));
    els.savedNote.classList.remove('saving', 'error'); els.savedNote.lastChild.textContent = 'Saved on this device';
  } catch {
    els.savedNote.classList.add('error'); els.savedNote.lastChild.textContent = 'Too big to keep on this device (pictures). Download before closing.';
  }
}

function queueThumbs(delay = 1400) {
  clearTimeout(thumbTimer);
  thumbTimer = setTimeout(renderThumbs, delay);
}
async function renderThumbs() {
  if (!editor) return;
  const token = ++thumbToken;
  try {
    const { bytes } = await makePdf(editor.getHtml(), editor.settings, { title: docName });
    if (token !== thumbToken || !editor) return;
    const pdf = await pdfjs.getDocument({ data: bytes }).promise;
    if (token !== thumbToken) { pdf.destroy(); return; }
    const box = h('div', { class: 'cp-thumbs' });
    await drawThumbs(pdf, box, 110, { onPick: goToPage });
    if (token !== thumbToken) { pdf.destroy(); return; }
    railPdf?.destroy().catch(() => {});
    railPdf = pdf;
    els.rail.querySelector('.cp-thumbs').replaceWith(box);
  } catch (error) { console.warn('Page previews failed', error); }
}
function goToPage(n) {
  const p = editor.pages[n - 1];
  if (!p) return;
  const z = Number(els.column.style.zoom) || 1;
  const y = (p.start || 0) * 96 / 72 * z;
  const paperTop = editor.paper.getBoundingClientRect().top - els.stage.getBoundingClientRect().top + els.stage.scrollTop;
  els.stage.scrollTo({ top: Math.max(0, paperTop + y - 30), behavior: 'smooth' });
}
addEventListener('resize', () => { if (editor) fit(); });
addEventListener('beforeunload', () => { if (editor) saveNow(); });

async function finishDoc() {
  if (!editor) return;
  if (editor.isEmpty()) { editor.focus(); return; }
  saveNow();
  const job = beginStageProgress('Creating your PDF…', { cancelAction: () => {} });
  try {
    await stageYield();
    const result = await makePdf(editor.getHtml(), editor.settings, { title: docName });
    job.end();
    work.hidden = true;
    document.body.classList.remove('cp-editing');
    start.hidden = true;
    await showDone(done, { ...result, name: safeName(docName), backLabel: '← Back to Create PDF', back: () => { start.hidden = false; work.hidden = false; document.body.classList.add('cp-editing'); fit(); editor.focus(); },
      // Start over: back to the templates. The document stays saved, so the Continue card can still open it.
      startOver: () => { saveNow(); work?.remove(); work = null; editor = null; start.hidden = false; renderStart(); window.scrollTo({ top: 0, behavior: 'instant' }); } });
  } catch (error) {
    job.end();
    alertBar(error.message || 'Something went wrong.');
  }
}
function alertBar(text) {
  els.savedNote.classList.add('error'); els.savedNote.lastChild.textContent = text;
}

// Text to PDF "More tools" and restored documents
const params = new URLSearchParams(location.search);
if (params.get('from') === 'text') {
  let hand = null;
  try { hand = JSON.parse(localStorage.getItem(HANDOFF) || 'null'); localStorage.removeItem(HANDOFF); } catch {}
  if (hand) openDoc(null, { html: hand.html || '<p><br></p>', settings: { ...DEFAULT_SETTINGS, ...(hand.settings || {}), margins: 'normal' }, name: hand.name || 'Untitled document' });
  history.replaceState(null, '', location.pathname);
}
void saved;
