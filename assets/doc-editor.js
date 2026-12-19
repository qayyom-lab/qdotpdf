// Stage 1.47c: the page editor shared by Text to PDF (light toolbar) and Create PDF (full toolbar).
import { DOC_FONTS, PAGE_LABELS, MARGIN_PRESETS, DEFAULT_SETTINGS, pageBox, stylePaper, cssFamily, cleanHtml, textToHtml, markdownToHtml, layoutPages, countWords } from './doc-engine.js?v=stage-1-47c';
import { fontLabel } from './font-catalog.js?v=stage-1-44';

const NS = 'http://www.w3.org/2000/svg';
const ICON = {
  undo: '<path d="M9 7 4 12l5 5"/><path d="M4 12h10a6 6 0 0 1 0 12h-3" transform="translate(0 -5)"/>',
  redo: '<path d="m15 7 5 5-5 5"/><path d="M20 12H10a6 6 0 0 0 0 12h3" transform="translate(0 -5)"/>',
  bold: '<path d="M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z" stroke-width="2.4"/>',
  italic: '<path d="M14 5h-4M14 19h-4M13.5 5l-3 14"/>',
  underline: '<path d="M7 4v7a5 5 0 0 0 10 0V4M5 20h14"/>',
  strike: '<path d="M5 12h14M16 6.5C15 5 13.6 4.5 12 4.5 9.5 4.5 8 5.8 8 7.6c0 4 8 2.5 8 7.3 0 2-1.8 3.6-4.3 3.6-2 0-3.6-.8-4.4-2.3"/>',
  color: '<path d="m7 16 5-12 5 12M8.7 12h6.6"/>',
  highlight: '<path d="m9 15 7.5-7.5a2 2 0 0 0-3-3L6 12l-1 4zM4 20h7"/>',
  left: '<path d="M4 6h16M4 10h10M4 14h16M4 18h10"/>',
  center: '<path d="M4 6h16M7 10h10M4 14h16M7 18h10"/>',
  right: '<path d="M4 6h16M10 10h10M4 14h16M10 18h10"/>',
  justify: '<path d="M4 6h16M4 10h16M4 14h16M4 18h16"/>',
  ul: '<circle cx="5" cy="7" r="1.2" fill="currentColor"/><circle cx="5" cy="12" r="1.2" fill="currentColor"/><circle cx="5" cy="17" r="1.2" fill="currentColor"/><path d="M9 7h11M9 12h11M9 17h11"/>',
  ol: '<path d="M9 7h11M9 12h11M9 17h11M4 5.5l1.5-1V9M3.8 14.2c.3-.8 2.4-.9 2.2.4-.1.8-2.2 1.6-2.2 2.4H6.3"/>',
  outdent: '<path d="M4 6h16M11 10h9M11 14h9M4 18h16M8 9.5 5 12l3 2.5"/>',
  indent: '<path d="M4 6h16M11 10h9M11 14h9M4 18h16M5 9.5 8 12l-3 2.5"/>',
  spacing: '<path d="M11 6h9M11 12h9M11 18h9M6 4v16M3.5 6.5 6 4l2.5 2.5M3.5 17.5 6 20l2.5-2.5"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  image: '<rect x="3.5" y="5" width="17" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="m4 17 5-5 4 4 2.5-2.5L20 18"/>',
  pagebreak: '<path d="M6 3v5h12V3M6 21v-5h12v5M3 12h2.5M8 12h3M13 12h3M18.5 12H21"/>',
  line: '<path d="M4 12h16"/>',
  ruler: '<rect x="2.5" y="8" width="19" height="8" rx="1.5"/><path d="M6 8v3M9.5 8v4.5M13 8v3M16.5 8v4.5"/>',
  more: '<path d="M5 19h4l10-10-4-4L5 15z"/>'
};
export function icon(name) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('fill', 'none'); svg.setAttribute('stroke', 'currentColor'); svg.setAttribute('stroke-width', '1.9');
  svg.setAttribute('stroke-linecap', 'round'); svg.setAttribute('stroke-linejoin', 'round');
  svg.innerHTML = ICON[name] || '';
  return svg;
}
export const h = (tag, attrs = {}, ...kids) => {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key.startsWith('on')) node[key] = value;
    else if (value !== false && value != null) node.setAttribute(key, value === true ? '' : value);
  }
  node.append(...kids.flat().filter(k => k != null && k !== false));
  return node;
};

const COLOURS = ['#111827', '#4b5563', '#9ca3af', '#c62828', '#e65100', '#f08a1c', '#2e7d32', '#087f7b', '#1565c0', '#0b4f5c', '#6a1b9a', '#ad1457'];
const HIGHLIGHTS = ['#fff59d', '#ffe0b2', '#c8e6c9', '#b2ebf2', '#bbdefb', '#f8bbd0', 'transparent'];
const SPACINGS = [['1', 'Single'], ['1.15', '1.15'], ['1.4', 'Normal (1.4)'], ['1.5', '1.5'], ['2', 'Double']];
const UNIT_KEY = 'qdotpdf-create-unit';
const UNITS = { mm: 72 / 25.4, cm: 72 / 2.54, in: 72, pt: 1 };

/**
 * mode 'light': Text to PDF box (page size, orientation, font, size, B/I/U, colour, alignment, lists).
 * mode 'full': Create PDF (everything, plus rulers and page dividers).
 */
export function createDocEditor({ mount, toolbarMount, mode = 'full', settings = {}, html = '', extraTools = [], onChange, onFile, onStatus }) {
  const full = mode === 'full';
  const state = { settings: { ...DEFAULT_SETTINGS, ...settings }, pages: [{ start: 0 }], zoom: 1 };
  const paper = h('div', { class: 'doc-paper' + (full ? '' : ' doc-flow'), contenteditable: 'true', spellcheck: 'true', role: 'textbox', 'aria-multiline': 'true', 'aria-label': 'Document text' });
  paper.innerHTML = html || '<p><br></p>';
  const marks = h('div', { class: 'doc-page-marks', 'aria-hidden': 'true' });
  const wrap = h('div', { class: 'doc-paper-wrap' }, paper, marks);
  mount.append(wrap);

  // ------------------------------------------------------------ selection memory and history
  let savedRange = null;
  const inPaper = node => node && (node === paper || paper.contains(node));
  document.addEventListener('selectionchange', () => {
    const sel = getSelection();
    if (sel.rangeCount && inPaper(sel.anchorNode)) { savedRange = sel.getRangeAt(0).cloneRange(); syncToolbar(); }
  });
  const restoreRange = () => {
    if (!savedRange || !inPaper(savedRange.startContainer)) { placeCaretAtEnd(); return; }
    paper.focus({ preventScroll: true });
    const sel = getSelection(); sel.removeAllRanges(); sel.addRange(savedRange);
  };
  function placeCaretAtEnd() {
    paper.focus({ preventScroll: true });
    const r = document.createRange(); r.selectNodeContents(paper); r.collapse(false);
    const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
  }
  const textOffset = (node, offset) => {
    const r = document.createRange(); r.setStart(paper, 0);
    try { r.setEnd(node, offset); } catch { return 0; }
    return r.toString().length;
  };
  const pointAt = target => {
    const walker = document.createTreeWalker(paper, NodeFilter.SHOW_TEXT);
    let seen = 0, last = null;
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (seen + n.length >= target) return [n, target - seen];
      seen += n.length; last = n;
    }
    return last ? [last, last.length] : [paper, paper.childNodes.length];
  };
  const snap = () => {
    const sel = getSelection();
    let selInfo = null;
    if (sel.rangeCount && inPaper(sel.anchorNode)) { const r = sel.getRangeAt(0); selInfo = [textOffset(r.startContainer, r.startOffset), textOffset(r.endContainer, r.endOffset)]; }
    return { html: paper.innerHTML, sel: selInfo };
  };
  let history = [snap()], pos = 0, pending = 0;
  const commit = () => {
    clearTimeout(pending); pending = 0;
    const s = snap();
    if (s.html === history[pos].html) { history[pos].sel = s.sel; return; }
    history.splice(pos + 1); history.push(s); if (history.length > 200) history.shift(); pos = history.length - 1;
  };
  const restore = s => {
    paper.innerHTML = s.html;
    if (s.sel) {
      paper.focus({ preventScroll: true });
      const [a, ao] = pointAt(s.sel[0]), [b, bo] = pointAt(s.sel[1]);
      const r = document.createRange(); r.setStart(a, ao); r.setEnd(b, bo);
      const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
    }
    changed(false);
  };
  const undo = () => { commit(); if (pos > 0) restore(history[--pos]); };
  const redo = () => { commit(); if (pos < history.length - 1) restore(history[++pos]); };

  // ------------------------------------------------------------ changes, pages and status
  let layoutTimer = 0, layoutToken = 0;
  function changed(record = true) {
    if (record) { clearTimeout(pending); pending = setTimeout(commit, 450); }
    normalise();
    onChange?.();
    clearTimeout(layoutTimer);
    layoutTimer = setTimeout(relayout, full ? 350 : 900);
    status();
  }
  function tidy() {
    // Chrome adds "inherit" and transparent styles when it inserts HTML; they change nothing, so drop them.
    for (const el of paper.querySelectorAll('[style]')) {
      const kept = el.getAttribute('style').split(';').map(r => r.trim()).filter(r => r && !/:\s*inherit$/.test(r) && !/^background-color:\s*(transparent|rgba\(0, 0, 0, 0\))$/.test(r));
      if (kept.length) el.setAttribute('style', kept.join('; ')); else el.removeAttribute('style');
    }
    for (const span of paper.querySelectorAll('span:not([style]):not([class])')) span.replaceWith(...span.childNodes);
  }
  function normalise() {
    if (!paper.firstElementChild && !paper.textContent.trim()) paper.innerHTML = '<p><br></p>';
    // Loose text typed straight into the paper goes into a paragraph.
    for (const n of [...paper.childNodes]) {
      if (n.nodeType === 3 && n.textContent.trim()) { const p = h('p'); n.replaceWith(p); p.append(n); }
      else if (n.nodeType === 1 && n.tagName === 'DIV') { const p = h('p'); p.innerHTML = n.innerHTML; for (const a of n.attributes) p.setAttribute(a.name, a.value); n.replaceWith(p); }
      else if (n.nodeType === 1 && n.tagName === 'P' && n.querySelector(':scope > ul, :scope > ol')) n.replaceWith(...[...n.childNodes].filter(c => c.nodeType === 1 || c.textContent.trim()).map(c => c.nodeType === 1 ? c : Object.assign(h('p'), { textContent: c.textContent })));
      else if (n.nodeType === 1 && n.tagName === 'FONT') { const s = h('span'); s.innerHTML = n.innerHTML; n.replaceWith(s); }
    }
  }
  async function relayout() {
    const token = ++layoutToken;
    try {
      const result = await layoutPages(paper.innerHTML, state.settings);
      if (token !== layoutToken) return;
      state.pages = result.pages;
      drawMarks();
      status();
    } catch (error) { console.warn('Page layout failed', error); }
  }
  function drawMarks() {
    const [, pageH] = pageBox(state.settings);
    marks.replaceChildren();
    Object.assign(marks.style, { top: paper.offsetTop + 'px', left: paper.offsetLeft + 'px', width: paper.offsetWidth + 'px' });
    const s = state.settings;
    state.pages.forEach((p, i) => {
      if (i === 0 || p.start == null) return;
      const y = p.prev != null && p.prev < p.start ? (p.prev + p.start) / 2 : p.start - 3;
      marks.append(h('div', { class: 'doc-page-mark', style: `top:${y}pt` }, h('span', { text: 'Page ' + (i + 1) })));
    });
    if (full) {
      const last = state.pages[state.pages.length - 1];
      const lastStart = last.start == null ? 0 : last.start;
      paper.style.minHeight = Math.max(pageH, (state.pages.length > 1 ? lastStart - s.marginTop : 0) + pageH) + 'pt';
    }
  }
  function caretPage() {
    const sel = getSelection();
    if (!sel.rangeCount || !inPaper(sel.anchorNode)) return 1;
    const r = sel.getRangeAt(0).getClientRects()[0] || sel.anchorNode.parentElement?.getBoundingClientRect?.();
    if (!r) return 1;
    const top = paper.getBoundingClientRect();
    const k = top.width / pageBox(state.settings)[0];
    const y = (r.top - top.top) / k;
    let page = 1;
    state.pages.forEach((p, i) => { if (p.start != null && i > 0 && y >= p.start - 2) page = i + 1; });
    return page;
  }
  function status() {
    onStatus?.({ words: countWords(paper.innerText || ''), page: caretPage(), pages: state.pages.length });
  }

  // ------------------------------------------------------------ commands
  const exec = (cmd, value = null, css = false) => {
    restoreRange();
    commit();
    document.execCommand('styleWithCSS', false, css);
    document.execCommand(cmd, false, value);
    { const sel = getSelection(); if (sel.rangeCount && inPaper(sel.anchorNode)) savedRange = sel.getRangeAt(0).cloneRange(); }
    changed();
    commit();
    syncToolbar();
  };
  const collapsed = () => !savedRange || savedRange.collapsed || !inPaper(savedRange.startContainer);
  const blocksInSelection = () => {
    const r = savedRange && inPaper(savedRange.startContainer) ? savedRange : null;
    const all = [...paper.querySelectorAll('p, h1, h2, h3, li, blockquote')].filter(b => !b.querySelector('p, h1, h2, h3, li'));
    if (!r) return all.slice(-1);
    return all.filter(b => r.intersectsNode(b));
  };
  function setFont(family) {
    if (collapsed()) { setSettings({ font: family }); return; }
    exec('fontName', family, true);
  }
  function setSize(pt) {
    pt = Math.max(6, Math.min(96, Number(pt) || 11));
    if (collapsed()) { setSettings({ fontSize: pt }); return; }
    exec('fontSize', '7', true);
    paper.querySelectorAll('[style*="xxx-large"], font[size="7"]').forEach(el => {
      if (el.tagName === 'FONT') { const s = h('span'); s.innerHTML = el.innerHTML; el.replaceWith(s); s.style.fontSize = pt + 'pt'; }
      else el.style.fontSize = pt + 'pt';
    });
    changed(); commit();
    sizeInput.value = pt;
  }
  function setBlock(tag) { exec('formatBlock', '<' + tag + '>'); }
  function setSpacing(value) {
    commit();
    for (const b of blocksInSelection()) b.style.lineHeight = value;
    changed(); commit();
  }
  function applyColour(value) { exec('foreColor', value, true); }
  function applyHighlight(value) { exec('hiliteColor', value, true); }

  // ------------------------------------------------------------ toolbar
  const tools = {};
  const btn = (name, label, onclick, opts = {}) => {
    const b = h('button', { type: 'button', class: 'doc-tool' + (opts.wide ? ' wide' : ''), 'data-doc-tool': name, title: label, 'aria-label': label, 'aria-pressed': opts.toggle ? 'false' : null,
      onmousedown: e => e.preventDefault(), onclick }, icon(opts.icon || name), opts.text ? h('span', { text: opts.text }) : null);
    tools[name] = b;
    return b;
  };
  const sep = () => h('span', { class: 'doc-sep', 'aria-hidden': 'true' });
  const selectBox = (name, label, options, onchange, cls = '') => {
    const s = h('select', { class: 'doc-select ' + cls, 'aria-label': label, title: label, 'data-doc-tool': name, onchange: () => onchange(s.value) },
      options.map(([v, t]) => h('option', { value: v, text: t })));
    tools[name] = s;
    return s;
  };
  const fontSelect = selectBox('font', 'Font', DOC_FONTS.map(f => [f, fontLabel(f).replace(/ \(.*\)$/, '')]), v => setFont(v), 'doc-font');
  [...fontSelect.options].forEach(o => { o.style.fontFamily = cssFamily(o.value); });
  // One number box with up/down arrows, the same as Edit PDF's text size box.
  // Typing a size and then clicking in the text applies the size and puts the caret where the click was.
  let clickedAt = null;
  document.addEventListener('pointerdown', e => {
    clickedAt = null;
    if (document.activeElement !== sizeInput || !inPaper(e.target)) return;
    const p = document.caretPositionFromPoint?.(e.clientX, e.clientY);
    if (p) { clickedAt = document.createRange(); clickedAt.setStart(p.offsetNode, p.offset); }
    else clickedAt = document.caretRangeFromPoint?.(e.clientX, e.clientY) || null;
    if (clickedAt && !inPaper(clickedAt.startContainer)) clickedAt = null;
  }, true);
  function applySizeBox() {
    const stay = document.activeElement === sizeInput, caret = clickedAt;
    clickedAt = null;
    setSize(sizeInput.value);
    if (stay) sizeInput.focus({ preventScroll: true });
    else if (caret) setTimeout(() => {
      if (!inPaper(caret.startContainer)) return;
      paper.focus({ preventScroll: true });
      const sel = getSelection(); sel.removeAllRanges(); sel.addRange(caret);
    });
  }
  const sizeInput = h('input', { class: 'doc-size-input', type: 'number', min: 6, max: 96, step: 'any', 'aria-label': 'Font size', title: 'Font size',
    onchange: () => applySizeBox(), onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); setSize(sizeInput.value); } } });
  const sizeBox = h('span', { class: 'doc-size' }, sizeInput);
  const palette = (name, label, colours, apply) => {
    const pop = h('div', { class: 'doc-pop doc-swatches', role: 'menu', hidden: true },
      colours.map(c => h('button', { type: 'button', class: 'doc-swatch' + (c === 'transparent' ? ' none' : ''), style: `--c:${c}`, title: c === 'transparent' ? 'No highlight' : c, 'aria-label': c === 'transparent' ? 'No highlight' : 'Colour ' + c,
        onmousedown: e => e.preventDefault(), onclick: () => { pop.hidden = true; apply(c); bar.style.setProperty('--c', c === 'transparent' ? '#fff59d' : c); } })),
      h('label', { class: 'doc-custom' }, h('span', { text: 'Other' }), h('input', { type: 'color', onchange: e => { pop.hidden = true; apply(e.target.value); bar.style.setProperty('--c', e.target.value); } })));
    const bar = btn(name, label, () => { closePops(pop); pop.hidden = !pop.hidden; }, { icon: name });
    bar.classList.add('doc-colour-tool');
    bar.style.setProperty('--c', name === 'color' ? '#c62828' : '#fff59d');
    return h('span', { class: 'doc-pop-wrap' }, bar, pop);
  };
  const spacingPop = h('div', { class: 'doc-pop doc-menu', role: 'menu', hidden: true },
    SPACINGS.map(([v, t]) => h('button', { type: 'button', role: 'menuitem', text: t, onmousedown: e => e.preventDefault(), onclick: () => { spacingPop.hidden = true; setSpacing(v); } })));
  const closePops = keep => toolbar.querySelectorAll('.doc-pop').forEach(p => { if (p !== keep) p.hidden = true; });
  document.addEventListener('pointerdown', e => { if (!e.target.closest?.('.doc-pop-wrap, .doc-link-pop')) closePops(); });

  // Link editor
  const linkInput = h('input', { type: 'text', placeholder: 'https://example.com or name@email.com', 'aria-label': 'Link address' });
  const linkPop = h('form', { class: 'doc-pop doc-link-pop', hidden: true, onsubmit: e => { e.preventDefault(); applyLink(); } },
    h('label', { text: 'Link address' }), linkInput,
    h('div', { class: 'doc-link-actions' }, h('button', { type: 'submit', class: 'btn btn-primary', text: 'Apply' }),
      h('button', { type: 'button', class: 'btn btn-secondary', text: 'Remove link', onclick: () => { linkPop.hidden = true; exec('unlink'); } })));
  function openLink() {
    closePops(linkPop);
    const a = savedRange && (savedRange.startContainer.nodeType === 1 ? savedRange.startContainer : savedRange.startContainer.parentElement)?.closest?.('a[href]');
    linkInput.value = a && inPaper(a) ? a.getAttribute('href') : '';
    linkPop.hidden = false; linkInput.focus(); linkInput.select();
  }
  function applyLink() {
    let url = linkInput.value.trim();
    linkPop.hidden = true;
    if (!url) return;
    if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(url)) url = 'mailto:' + url;
    else if (!/^(https?:|mailto:)/i.test(url)) url = 'https://' + url.replace(/^\/+/, '');
    if (collapsed()) {
      restoreRange(); commit();
      const a = h('a', { href: url, text: url.replace(/^mailto:|^https?:\/\//, '') });
      const r = getSelection().getRangeAt(0); r.insertNode(a); r.setStartAfter(a); r.collapse(true);
      changed(); commit();
    } else exec('createLink', url);
  }

  // Pictures
  const imagePick = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif', hidden: true, onchange: () => { if (imagePick.files[0]) insertImage(imagePick.files[0]); imagePick.value = ''; } });
  async function insertImage(file) {
    const url = await shrinkImage(file);
    restoreRange();
    exec('insertHTML', `<img src="${url}" alt="" style="width:${full ? 50 : 40}%">`);
  }

  const items = [];
  if (full) items.push(btn('undo', 'Undo (Ctrl+Z)', undo), btn('redo', 'Redo (Ctrl+Y)', redo), sep(),
    selectBox('block', 'Paragraph style', [['p', 'Normal text'], ['h1', 'Heading 1'], ['h2', 'Heading 2'], ['h3', 'Heading 3']], setBlock, 'doc-block'));
  else items.push(
    selectBox('size', 'Page size', Object.entries(PAGE_LABELS), v => setSettings({ size: v }), 'doc-small'),
    selectBox('orientation', 'Orientation', [['portrait', 'Portrait'], ['landscape', 'Landscape']], v => setSettings({ orientation: v }), 'doc-small'), sep());
  items.push(fontSelect, sizeBox, sep(),
    btn('bold', 'Bold (Ctrl+B)', () => exec('bold'), { toggle: true }), btn('italic', 'Italic (Ctrl+I)', () => exec('italic'), { toggle: true }),
    btn('underline', 'Underline (Ctrl+U)', () => exec('underline'), { toggle: true }));
  if (full) items.push(btn('strike', 'Strikethrough', () => exec('strikeThrough'), { toggle: true }));
  items.push(palette('color', 'Text colour', COLOURS, applyColour));
  if (full) items.push(palette('highlight', 'Highlight', HIGHLIGHTS, applyHighlight));
  items.push(sep(), btn('left', 'Align left', () => exec('justifyLeft'), { toggle: true }), btn('center', 'Centre', () => exec('justifyCenter'), { toggle: true }),
    btn('right', 'Align right', () => exec('justifyRight'), { toggle: true }), btn('justify', 'Justify', () => exec('justifyFull'), { toggle: true }), sep(),
    btn('ul', 'Bulleted list', () => exec('insertUnorderedList'), { toggle: true }), btn('ol', 'Numbered list', () => exec('insertOrderedList'), { toggle: true }));
  if (full) items.push(btn('outdent', 'Decrease indent', () => exec('outdent')), btn('indent', 'Increase indent', () => exec('indent')),
    h('span', { class: 'doc-pop-wrap' }, btn('spacing', 'Line spacing', () => { closePops(spacingPop); spacingPop.hidden = !spacingPop.hidden; }), spacingPop), sep(),
    h('span', { class: 'doc-pop-wrap' }, btn('link', 'Add a link (Ctrl+K)', openLink), linkPop), btn('image', 'Add a picture', () => imagePick.click()),
    btn('pagebreak', 'Page break', () => exec('insertHTML', '<hr class="doc-break"><p><br></p>')), btn('line', 'Horizontal line', () => exec('insertHTML', '<hr class="doc-line"><p><br></p>')), imagePick);
  items.push(h('span', { class: 'doc-spacer' }), ...extraTools);
  const toolbar = h('div', { class: 'doc-toolbar' + (full ? ' full' : ' light'), role: 'toolbar', 'aria-label': 'Formatting' }, items);
  (toolbarMount || mount).prepend(toolbar);

  function syncToolbar() {
    const q = c => { try { return document.queryCommandState(c); } catch { return false; } };
    const set = (name, on) => tools[name]?.setAttribute('aria-pressed', String(!!on));
    set('bold', q('bold')); set('italic', q('italic')); set('underline', q('underline')); set('strike', q('strikeThrough'));
    set('ul', q('insertUnorderedList')); set('ol', q('insertOrderedList'));
    const node = savedRange?.startContainer;
    const el = node && (node.nodeType === 1 ? node : node.parentElement);
    if (!el || !inPaper(el)) return;
    const cs = getComputedStyle(el);
    const fam = cs.fontFamily.split(',')[0].trim().replace(/^['"]|['"]$/g, '');
    if (DOC_FONTS.includes(fam)) fontSelect.value = fam;
    if (document.activeElement !== sizeInput) sizeInput.value = String(Math.round(parseFloat(cs.fontSize) * 0.75 * 2) / 2);
    const block = el.closest('p, h1, h2, h3, li, blockquote');
    const align = block ? getComputedStyle(block).textAlign : 'left';
    ['left', 'center', 'right', 'justify'].forEach(a => set(a, align === a || (a === 'left' && (align === 'start' || align === 'left'))));
    if (tools.block) tools.block.value = block && /^H[1-3]$/.test(block.tagName) ? block.tagName.toLowerCase() : 'p';
  }

  // ------------------------------------------------------------ typing, paste, drop
  paper.addEventListener('input', () => changed());
  paper.addEventListener('beforeinput', e => {
    if (e.inputType === 'historyUndo') { e.preventDefault(); undo(); }
    if (e.inputType === 'historyRedo') { e.preventDefault(); redo(); }
  });
  paper.addEventListener('keydown', e => {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && !e.altKey && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
    else if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
    else if (mod && e.key.toLowerCase() === 'k' && full) { e.preventDefault(); openLink(); }
    else if (e.key === 'Tab') {
      e.preventDefault();
      const inList = getSelection().anchorNode?.parentElement?.closest?.('li');
      if (inList) exec(e.shiftKey ? 'outdent' : 'indent');
      else if (!e.shiftKey) exec('insertText', '\u00a0\u00a0\u00a0\u00a0');
    }
  });
  paper.addEventListener('paste', e => {
    const data = e.clipboardData;
    if (!data) return;
    const file = [...data.files].find(f => /^image\//.test(f.type));
    e.preventDefault();
    if (file) { insertImage(file); return; }
    const html = data.getData('text/html');
    const text = data.getData('text/plain');
    const clean = html ? cleanHtml(html) : textToHtml(text);
    exec('insertHTML', clean);
    tidy(); commit();
  });
  paper.addEventListener('dragover', e => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); paper.classList.add('doc-drop'); } });
  paper.addEventListener('dragleave', () => paper.classList.remove('doc-drop'));
  paper.addEventListener('drop', e => {
    paper.classList.remove('doc-drop');
    const file = e.dataTransfer.files[0];
    if (!file) return;
    e.preventDefault();
    if (/^image\//.test(file.type)) { if (full) insertImage(file); else onFile?.(file); return; }
    onFile?.(file);
  });

  // Picture size bar
  const imgBar = h('div', { class: 'doc-img-bar', hidden: true, role: 'toolbar', 'aria-label': 'Picture size' },
    ...[25, 50, 75, 100].map(n => h('button', { type: 'button', text: n + '%', title: `Picture ${n}% of the text width`, onmousedown: e => e.preventDefault(), onclick: () => sizeImage(n) })),
    h('button', { type: 'button', class: 'danger', text: 'Remove', onmousedown: e => e.preventDefault(), onclick: () => { commit(); picked?.remove(); pickImage(null); changed(); commit(); } }));
  wrap.append(imgBar);
  let picked = null;
  function pickImage(img) {
    paper.querySelectorAll('img.doc-img-picked').forEach(i => i.classList.remove('doc-img-picked'));
    picked = img;
    imgBar.hidden = !img;
    if (!img) return;
    img.classList.add('doc-img-picked');
    placeImgBar();
  }
  function placeImgBar() {
    if (!picked) return;
    const w = wrap.getBoundingClientRect(), r = picked.getBoundingClientRect();
    const z = state.zoom || 1;
    imgBar.style.left = (r.left - w.left) / z + 'px';
    imgBar.style.top = Math.max(0, (r.top - w.top) / z - 40) + 'px';
  }
  function sizeImage(n) { if (!picked) return; commit(); picked.style.width = n + '%'; changed(); commit(); placeImgBar(); }
  paper.addEventListener('click', e => pickImage(e.target.tagName === 'IMG' ? e.target : null));
  paper.addEventListener('keydown', e => { if (picked && /^(Delete|Backspace)$/.test(e.key)) { e.preventDefault(); commit(); picked.remove(); pickImage(null); changed(); commit(); } else if (picked) pickImage(null); }, true);

  // ------------------------------------------------------------ settings
  function setSettings(patch, { silent = false } = {}) {
    Object.assign(state.settings, patch);
    if (patch.margins && MARGIN_PRESETS[patch.margins]) {
      const m = MARGIN_PRESETS[patch.margins];
      Object.assign(state.settings, { marginTop: m, marginRight: m, marginBottom: m, marginLeft: m });
    }
    applySettings();
    if (!silent) changed(false);
  }
  function applySettings() {
    const s = state.settings;
    if (full) stylePaper(paper, s);
    else Object.assign(paper.style, { fontFamily: cssFamily(s.font), fontSize: s.fontSize + 'pt' });
    if (tools.size) tools.size.value = s.size;
    if (tools.orientation) tools.orientation.value = s.orientation;
    fontSelect.value = s.font;
    sizeInput.value = s.fontSize;
    rulers?.draw();
  }

  // ------------------------------------------------------------ rulers (Create PDF)
  const rulers = full ? makeRulers() : null;
  function makeRulers() {
    const top = h('div', { class: 'doc-hruler', 'aria-hidden': 'true' });
    const side = h('div', { class: 'doc-vruler', 'aria-hidden': 'true' });
    const unitLabel = h('button', { type: 'button', class: 'doc-ruler-unit', title: 'Change ruler unit', onclick: () => {
      const keys = Object.keys(UNITS); unit = keys[(keys.indexOf(unit) + 1) % keys.length];
      try { localStorage.setItem(UNIT_KEY, unit); } catch {}
      draw();
    } });
    let unit = (() => { try { return localStorage.getItem(UNIT_KEY) || 'mm'; } catch { return 'mm'; } })();
    if (!UNITS[unit]) unit = 'mm';
    wrap.prepend(top, side, unitLabel);
    const tip = h('div', { class: 'doc-ruler-tip', hidden: true });
    wrap.append(tip);
    function ticks(el, lengthPt, vertical) {
      el.querySelectorAll('.t, .n').forEach(n => n.remove());
      const step = UNITS[unit];
      const minor = unit === 'mm' ? 1 : unit === 'cm' ? 0.1 : unit === 'in' ? 0.125 : 6;
      const label = unit === 'mm' ? 10 : unit === 'cm' ? 1 : unit === 'in' ? 1 : 72;
      const mid = unit === 'mm' ? 5 : unit === 'cm' ? 0.5 : unit === 'in' ? 0.5 : 36;
      const frag = document.createDocumentFragment();
      for (let v = 0; v * step <= lengthPt + 0.01; v = Math.round((v + minor) * 1000) / 1000) {
        const posPt = v * step;
        const isLabel = Math.abs(v / label - Math.round(v / label)) < 1e-6;
        const isMid = Math.abs(v / mid - Math.round(v / mid)) < 1e-6;
        if (unit === 'mm' && !isMid && !isLabel && state.zoom < 0.8) continue;
        frag.append(h('i', { class: 't' + (isLabel ? ' l' : isMid ? ' m' : ''), style: `${vertical ? 'top' : 'left'}:${posPt}pt` }));
        if (isLabel && v > 0) frag.append(h('b', { class: 'n', text: String(Math.round(v * 100) / 100), style: `${vertical ? 'top' : 'left'}:${posPt}pt` }));
      }
      el.append(frag);
    }
    const handle = (cls, title) => h('span', { class: 'doc-ruler-h ' + cls, title, role: 'slider', 'aria-label': title });
    const hLeft = handle('ml', 'Left margin'), hRight = handle('mr', 'Right margin'), hFirst = handle('fi', 'First line indent'), hIndent = handle('li', 'Left indent');
    const vTop = handle('mt', 'Top margin'), vBottom = handle('mb', 'Bottom margin');
    top.append(h('span', { class: 'doc-ruler-margin a' }), h('span', { class: 'doc-ruler-margin b' }), hLeft, hRight, hFirst, hIndent);
    side.append(h('span', { class: 'doc-ruler-margin a' }), h('span', { class: 'doc-ruler-margin b' }), vTop, vBottom);
    function currentBlock() {
      const node = savedRange?.startContainer;
      const el = node && (node.nodeType === 1 ? node : node.parentElement);
      return el && inPaper(el) ? el.closest('p, h1, h2, h3, li, blockquote') : null;
    }
    function draw() {
      const s = state.settings, [w, hgt] = pageBox(s);
      top.style.width = w + 'pt'; side.style.height = hgt + 'pt';
      ticks(top, w, false); ticks(side, hgt, true);
      unitLabel.textContent = unit;
      top.querySelector('.a').style.width = s.marginLeft + 'pt';
      top.querySelector('.b').style.width = s.marginRight + 'pt';
      side.querySelector('.a').style.height = s.marginTop + 'pt';
      side.querySelector('.b').style.height = s.marginBottom + 'pt';
      hLeft.style.left = s.marginLeft + 'pt'; hRight.style.left = (w - s.marginRight) + 'pt';
      vTop.style.top = s.marginTop + 'pt'; vBottom.style.top = (hgt - s.marginBottom) + 'pt';
      const b = currentBlock();
      const cs = b ? getComputedStyle(b) : null;
      const pr = paper.getBoundingClientRect(), k = pr.width / w || 1;
      const left = b ? (b.getBoundingClientRect().left - pr.left) / k : s.marginLeft;
      const indent = cs ? parseFloat(cs.textIndent) * 0.75 : 0;
      hIndent.style.left = left + 'pt'; hFirst.style.left = left + indent + 'pt';
    }
    function drag(el, axis, onMove, label) {
      el.addEventListener('pointerdown', e => {
        e.preventDefault(); el.setPointerCapture(e.pointerId); commit();
        const origin = (axis === 'x' ? top : side).getBoundingClientRect();
        const k = (axis === 'x' ? origin.width / pageBox(state.settings)[0] : origin.height / pageBox(state.settings)[1]) || 1;
        tip.hidden = false;
        const move = ev => {
          const pt = ((axis === 'x' ? ev.clientX - origin.left : ev.clientY - origin.top) / k);
          const shown = onMove(Math.round(pt * 2) / 2);
          tip.textContent = label + ': ' + (Math.round(shown / UNITS[unit] * 10) / 10) + ' ' + unit;
          const wr = wrap.getBoundingClientRect(), z = state.zoom || 1;
          tip.style.left = (ev.clientX - wr.left) / z + 12 + 'px'; tip.style.top = (ev.clientY - wr.top) / z + 14 + 'px';
          draw();
        };
        const up = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); tip.hidden = true; changed(false); commit(); onSettings?.(); };
        el.addEventListener('pointermove', move); el.addEventListener('pointerup', up);
      });
    }
    const clampM = v => Math.max(0, Math.min(v, 200));
    const custom = patch => { Object.assign(state.settings, patch, { margins: 'custom' }); applySettings(); };
    drag(hLeft, 'x', pt => { const v = clampM(pt); custom({ marginLeft: v }); return v; }, 'Left margin');
    drag(hRight, 'x', pt => { const v = clampM(pageBox(state.settings)[0] - pt); custom({ marginRight: v }); return v; }, 'Right margin');
    drag(vTop, 'y', pt => { const v = clampM(pt); custom({ marginTop: v }); return v; }, 'Top margin');
    drag(vBottom, 'y', pt => { const v = clampM(pageBox(state.settings)[1] - pt); custom({ marginBottom: v }); return v; }, 'Bottom margin');
    drag(hIndent, 'x', pt => {
      const v = Math.max(0, pt - state.settings.marginLeft);
      for (const b of blocksInSelection()) b.style.marginLeft = (b.tagName === 'LI' ? 0 : v) + 'pt';
      return v;
    }, 'Left indent');
    drag(hFirst, 'x', pt => {
      const blocks = blocksInSelection();
      const pr = paper.getBoundingClientRect(), k = pr.width / pageBox(state.settings)[0];
      const base = blocks[0] ? (blocks[0].getBoundingClientRect().left - pr.left) / k : state.settings.marginLeft;
      const v = Math.round((pt - base) * 2) / 2;
      for (const b of blocks) b.style.textIndent = v + 'pt';
      return v;
    }, 'First line indent');
    document.addEventListener('selectionchange', () => { if (!top.hidden) requestAnimationFrame(draw); });
    let onSettings = null;
    return { draw, top, side, unitLabel, set onSettings(f) { onSettings = f; } };
  }

  // ------------------------------------------------------------ public
  applySettings();
  normalise();
  history = [snap()]; pos = 0;
  setTimeout(relayout, 50);
  return {
    paper, toolbar, wrap, rulers,
    get settings() { return state.settings; },
    get pages() { return state.pages; },
    setSettings,
    getHtml: () => paper.innerHTML,
    setHtml(value) { commit(); paper.innerHTML = value || '<p><br></p>'; normalise(); changed(false); commit(); },
    insertHtml(value) { exec('insertHTML', value); tidy(); commit(); },
    isEmpty: () => !paper.innerText.trim() && !paper.querySelector('img'),
    focus: placeCaretAtEnd,
    setZoom(z) { state.zoom = z; placeImgBar(); },
    relayout, undo, redo, status,
    fromText: textToHtml, fromMarkdown: markdownToHtml
  };
}

/** Large photos are scaled down (longest side 1800 px) so the document stays light. */
export async function shrinkImage(file) {
  const url = await new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = reject; r.readAsDataURL(file); });
  const img = new Image();
  img.src = url;
  try { await img.decode(); } catch { return url; }
  const max = 1800, big = Math.max(img.naturalWidth, img.naturalHeight);
  if (big <= max && /^data:image\/(png|jpeg)/.test(url) && file.size < 1.5e6) return url;
  const k = Math.min(1, max / big);
  const c = document.createElement('canvas');
  c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  const png = /png|gif|webp/.test(file.type) && file.size < 600000;
  return c.toDataURL(png ? 'image/png' : 'image/jpeg', 0.88);
}

/** Reads a .txt or .md file into document HTML. */
export async function fileToHtml(file) {
  const text = await file.text();
  return /\.(md|markdown)$/i.test(file.name) || file.type === 'text/markdown' ? markdownToHtml(text) : textToHtml(text);
}
