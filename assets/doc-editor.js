// Stage 1.47c: the page editor shared by Text to PDF (light toolbar) and Create PDF (full toolbar).
import { DOC_FONTS, PAGE_LABELS, MARGIN_PRESETS, DEFAULT_SETTINGS, pageBox, stylePaper, cssFamily, setDirections, cleanHtml, textToHtml, markdownToHtml, layoutPages, countWords } from './doc-engine.js?v=stage-1-62b';
import { fontLabel } from './font-catalog.js?v=stage-1-62b';

const NS = 'http://www.w3.org/2000/svg';
const ICON = {
  undo: '<path d="M9 7L4.5 11.5 9 16"/><path d="M5 11.5h8.5a5 5 0 010 10"/>',
  redo: '<path d="M15 7l4.5 4.5L15 16"/><path d="M19 11.5h-8.5a5 5 0 000 10"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  exit: '<path d="M10 4H5v16h5"/><path d="M9 12h11M16.5 8.5L20 12l-3.5 3.5"/>',
  'start-over': '<path d="M6 3.5h8l4 4v13H6z"/><path d="M14 3.5v4h4M12 11v6M9 14h6"/>',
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
  table: '<rect x="3.5" y="4.5" width="17" height="15" rx="1.5"/><path d="M3.5 9.5h17M3.5 14.5h17M9.5 4.5v15M15 4.5v15"/>',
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
      if (n.nodeType === 3 && n.textContent.trim()) {
        // Stage 1.52: moving the text would leave the cursor behind, so put it back where it was.
        const sel = getSelection(), at = sel.anchorNode === n && sel.isCollapsed ? sel.anchorOffset : -1;
        const p = h('p'); n.replaceWith(p); p.append(n);
        if (at >= 0) sel.collapse(n, at);
      }
      else if (n.nodeType === 1 && n.tagName === 'DIV') { const p = h('p'); p.innerHTML = n.innerHTML; for (const a of n.attributes) p.setAttribute(a.name, a.value); n.replaceWith(p); }
      else if (n.nodeType === 1 && n.tagName === 'P' && n.querySelector(':scope > ul, :scope > ol')) n.replaceWith(...[...n.childNodes].filter(c => c.nodeType === 1 || c.textContent.trim()).map(c => c.nodeType === 1 ? c : Object.assign(h('p'), { textContent: c.textContent })));
      else if (n.nodeType === 1 && n.tagName === 'FONT') { const s = h('span'); s.innerHTML = n.innerHTML; n.replaceWith(s); }
    }
    setDirections(paper);
  }
  async function relayout() {
    const token = ++layoutToken, laidTop = state.settings.marginTop;
    try {
      const result = await layoutPages(paper.innerHTML, state.settings);
      if (token !== layoutToken) return;
      state.pages = result.pages;
      state.laidTop = laidTop;
      drawMarks();
      rulers?.draw();
      status();
    } catch (error) { console.warn('Page layout failed', error); }
  }
  // Where each page starts on the screen: "top" is the dashed line, "paperTop" the top edge of the printed page.
  // The line stands at a manual page break, or else halfway between the texts. After empty lines that is too high:
  // then it moves down to the top edge of the new page. "skip" is a stretch of empty lines the PDF leaves out.
  function pageBands() {
    const bands = [], marginTop = state.laidTop ?? state.settings.marginTop, [, pageH] = pageBox(state.settings);
    state.pages.forEach((p, i) => {
      if (p.start == null) return;
      if (i === 0) { bands.push({ page: 0, top: 0, paperTop: 0 }); return; }
      const paperTop = p.start - marginTop, prevEnd = bands[bands.length - 1].paperTop + pageH;
      const middle = p.prev != null && p.prev < p.start ? (p.prev + p.start) / 2 : p.start - 3;
      const top = p.breakAt ?? Math.max(middle, paperTop);
      const from = Math.min(top, prevEnd), to = Math.max(top, paperTop);
      bands.push({ page: i, top, paperTop, skip: to - from > 2 ? [from, to] : null });
    });
    return bands;
  }
  function drawMarks() {
    const [, pageH] = pageBox(state.settings);
    marks.replaceChildren();
    Object.assign(marks.style, { top: paper.offsetTop + 'px', left: paper.offsetLeft + 'px', width: paper.offsetWidth + 'px' });
    const s = state.settings, bands = pageBands();
    for (const b of bands) if (b.skip) marks.append(h('div', { class: 'doc-page-skip', style: `top:${b.skip[0]}pt;height:${b.skip[1] - b.skip[0]}pt` }, h('span', { text: 'Empty lines here are left out of the PDF' })));
    for (const b of bands) if (b.page > 0) marks.append(h('div', { class: 'doc-page-mark', style: `top:${b.top}pt` }, h('span', { text: 'Page ' + (b.page + 1) })));
    if (full) {
      const last = state.pages[state.pages.length - 1];
      const lastStart = last.start == null ? 0 : last.start;
      paper.style.minHeight = Math.max(pageH, (state.pages.length > 1 ? lastStart - s.marginTop : 0) + pageH) + 'pt';
      drawOverlay(bands);
    }
  }
  // Stage 1.53: the watermark and page numbers, shown on the page as makePdf() writes them.
  // The editor runs the pages together, so each page has a band between two dashed lines.
  const svg = (tag, attrs, text) => {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    if (text) el.textContent = text;
    return el;
  };
  const pen = document.createElement('canvas').getContext('2d');
  const fontsAsked = new Set();
  function drawOverlay(bands) {
    const s = state.settings, [pageW, pageH] = pageBox(s), family = cssFamily(s.font);
    const text = s.watermark ? (s.watermarkText || '').trim().slice(0, 40) : '';
    if (!text && !s.pageNumbers) return;
    let size = 0;
    const angle = Math.atan2(pageH, pageW);
    if (text) {
      pen.font = `700 100px ${family}`;
      const asked = pen.font + text;
      if (!fontsAsked.has(asked)) { // the bold font may still be loading: measure again once it is here
        fontsAsked.add(asked);
        document.fonts?.load(pen.font, text).then(() => { if (state.settings.watermark) drawMarks(); }).catch(() => {});
      }
      size = Math.min(110, Math.hypot(pageW, pageH) * 0.7 / Math.max(1, pen.measureText(text).width / 100));
    }
    bands.forEach((band, i) => {
      const last = i === bands.length - 1, paperEnd = band.paperTop + pageH;
      const end = last ? paperEnd : bands[i + 1].top, height = end - band.top;
      const number = `Page ${band.page + 1} of ${state.pages.length}`;
      if (height > 0) {
        const art = svg('svg', { class: 'doc-page-art', viewBox: `0 ${band.top} ${pageW} ${height}`, preserveAspectRatio: 'none' });
        Object.assign(art.style, { top: band.top + 'pt', width: pageW + 'pt', height: height + 'pt' });
        if (text) {
          const mid = last ? band.paperTop + pageH / 2 : band.top + height / 2;
          // A short page (before a page break) shows the whole word smaller instead of cutting it off.
          const tall = Math.sin(angle) * size * pen.measureText(text).width / 100 + Math.cos(angle) * size, fit = size * Math.min(1, height / tall);
          art.append(svg('text', { class: 'doc-page-watermark', transform: `translate(${pageW / 2} ${mid}) rotate(${-angle * 180 / Math.PI})`, y: fit * 0.35, 'font-size': fit, 'font-family': family }, text));
        }
        if (last && s.pageNumbers) art.append(svg('text', { class: 'doc-page-number', x: pageW / 2, y: paperEnd - Math.max(14, s.marginBottom / 2 - 3), 'font-size': 9, 'font-family': family }, number));
        marks.prepend(art);
      }
      // Between two pages there is no bottom margin to write in, so the number stands in the side margin, just above the dashed line.
      if (!last && s.pageNumbers) marks.append(h('div', { class: 'doc-page-number-side', style: `top:${end}pt;font-family:${family.replace(/"/g, "'")}` }, number));
    });
  }
  /** The page at a height on the screen (clientY), counted from 1. */
  function pageAt(clientY) {
    const r = paper.getBoundingClientRect(), y = (clientY - r.top) / (r.width / pageBox(state.settings)[0] || 1);
    let page = 1;
    for (const b of pageBands()) if (y >= b.top) page = b.page + 1;
    return page;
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

  // Tables (Stage 1.49)
  const GRID = 8;
  const gridSize = h('div', { class: 'doc-table-size', text: 'Pick the size' });
  const gridCells = [];
  const grid = h('div', { class: 'doc-table-grid' });
  for (let r = 1; r <= GRID; r++) for (let c = 1; c <= GRID; c++) {
    const b = h('button', { type: 'button', 'aria-label': `${r} rows by ${c} columns`, onmousedown: e => e.preventDefault(),
      onmouseenter: () => markGrid(r, c), onfocus: () => markGrid(r, c), onclick: () => { tablePop.hidden = true; insertTable(r, c); } });
    b.dataset.r = r; b.dataset.c = c; gridCells.push(b); grid.append(b);
  }
  function markGrid(r, c) {
    for (const b of gridCells) b.classList.toggle('on', b.dataset.r <= r && b.dataset.c <= c);
    gridSize.textContent = r && c ? `${r} × ${c} table` : 'Pick the size';
  }
  const tablePop = h('div', { class: 'doc-pop doc-table-pop', role: 'dialog', 'aria-label': 'Table size', hidden: true }, grid, gridSize);
  const tbl = tableTools();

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
    btn('pagebreak', 'Page break', () => exec('insertHTML', '<hr class="doc-break"><p><br></p>')), btn('line', 'Horizontal line', () => exec('insertHTML', '<hr class="doc-line"><p><br></p>')),
    h('span', { class: 'doc-pop-wrap' }, btn('table', 'Insert a table', () => { closePops(tablePop); tablePop.hidden = !tablePop.hidden; markGrid(0, 0); }), tablePop), imagePick);
  items.push(h('span', { class: 'doc-spacer' }), ...extraTools);
  const toolbar = h('div', { class: 'doc-toolbar' + (full ? ' full' : ' light'), role: 'toolbar', 'aria-label': 'Formatting' }, items);
  (toolbarMount || mount).prepend(toolbar);

  /** How a paragraph is lined up; without a choice, Arabic stands at the right and other text at the left. */
  function alignOf(block) {
    if (!block) return 'left';
    const cs = getComputedStyle(block);
    return cs.textAlign === 'start' ? (cs.direction === 'rtl' ? 'right' : 'left') : cs.textAlign;
  }
  function syncToolbar() {
    const q = c => { try { return document.queryCommandState(c); } catch { return false; } };
    const set = (name, on) => tools[name]?.setAttribute('aria-pressed', String(!!on));
    set('bold', q('bold')); set('italic', q('italic')); set('underline', q('underline')); set('strike', q('strikeThrough'));
    set('ul', q('insertUnorderedList')); set('ol', q('insertOrderedList'));
    const node = savedRange?.startContainer;
    const el = node && (node.nodeType === 1 ? node : node.parentElement);
    if (!el || !inPaper(el)) return;
    const cs = getComputedStyle(el);
    const fam = cs.fontFamily.split(',').map(part => part.trim().replace(/^['"]|['"]$/g, '')).find(name => DOC_FONTS.includes(name));
    if (fam) fontSelect.value = fam;
    if (document.activeElement !== sizeInput) sizeInput.value = String(Math.round(parseFloat(cs.fontSize) * 0.75 * 2) / 2);
    const block = el.closest('p, h1, h2, h3, li, blockquote');
    const align = alignOf(block);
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
    else if (e.key === 'Tab' && tbl.cellAtCaret()) { e.preventDefault(); tbl.tab(e.shiftKey); }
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
    h('i'),
    ...[['left', 'Left'], ['center', 'Centre'], ['right', 'Right']].map(([v, t]) => h('button', { type: 'button', text: t, 'data-align': v, title: `Line the picture up on the ${t.toLowerCase()} (moves the whole line)`, onmousedown: e => e.preventDefault(), onclick: () => alignImage(v) })),
    h('i'),
    h('button', { type: 'button', class: 'danger', text: 'Remove', onmousedown: e => e.preventDefault(), onclick: () => { commit(); picked?.remove(); pickImage(null); changed(); commit(); } }));
  // Corner handle: drag to make the picture bigger or smaller.
  const imgGrip = h('span', { class: 'doc-img-grip', hidden: true, title: 'Drag to resize the picture', 'aria-hidden': 'true' });
  // Where a dragged picture will land.
  const dropMark = h('span', { class: 'doc-img-dropmark', hidden: true, 'aria-hidden': 'true' });
  wrap.append(imgBar, imgGrip, dropMark);
  let picked = null;
  function pickImage(img) {
    paper.querySelectorAll('img.doc-img-picked').forEach(i => i.classList.remove('doc-img-picked'));
    picked = img;
    imgBar.hidden = !img;
    imgGrip.hidden = !img;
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
    imgGrip.style.left = (r.right - w.left) / z - 7 + 'px';
    imgGrip.style.top = (r.bottom - w.top) / z - 7 + 'px';
    const block = picked.closest('p, h1, h2, h3, li, td, th, blockquote');
    const align = alignOf(block);
    imgBar.querySelectorAll('[data-align]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.align === align || (b.dataset.align === 'left' && /^(start|left|justify)$/.test(align)))));
  }
  function alignImage(v) {
    const block = picked?.closest('p, h1, h2, h3, li, td, th, blockquote');
    if (!block) return;
    commit(); block.style.textAlign = v === 'left' ? '' : v; if (!block.getAttribute('style')) block.removeAttribute('style');
    changed(); commit(); placeImgBar();
  }
  // Drag a picture to another place in the text, or its corner to resize it.
  let imgDrag = null;
  const caretAt = (x, y) => {
    const p = document.caretPositionFromPoint?.(x, y);
    let r = null;
    if (p) { r = document.createRange(); r.setStart(p.offsetNode, p.offset); }
    else r = document.caretRangeFromPoint?.(x, y) || null;
    return r && inPaper(r.startContainer) ? r : null;
  };
  paper.addEventListener('dragstart', e => { if (e.target.tagName === 'IMG') e.preventDefault(); });
  paper.addEventListener('pointerdown', e => {
    if (e.target.tagName !== 'IMG' || e.button !== 0 || !inPaper(e.target)) return;
    e.preventDefault();
    imgDrag = { img: e.target, x: e.clientX, y: e.clientY, moving: false, id: e.pointerId };
  });
  imgGrip.addEventListener('pointerdown', e => {
    if (!picked || e.button !== 0) return;
    e.preventDefault(); e.stopPropagation();
    const box = picked.parentElement.getBoundingClientRect(), r = picked.getBoundingClientRect();
    const cs = getComputedStyle(picked.parentElement);
    const inner = box.width - (parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight)) * (box.width / picked.parentElement.offsetWidth || 1);
    imgDrag = { grip: true, img: picked, x: e.clientX, w: r.width, inner: inner || box.width };
    imgGrip.setPointerCapture(e.pointerId);
    commit();
  });
  const imgMove = e => {
    if (!imgDrag) return;
    if (imgDrag.grip) {
      const pct = Math.max(5, Math.min(100, (imgDrag.w + e.clientX - imgDrag.x) / imgDrag.inner * 100));
      imgDrag.img.style.width = Math.round(pct) + '%';
      placeImgBar();
      return;
    }
    if (!imgDrag.moving && Math.hypot(e.clientX - imgDrag.x, e.clientY - imgDrag.y) < 6) return;
    if (!imgDrag.moving) { imgDrag.moving = true; imgDrag.img.classList.add('doc-img-moving'); paper.setPointerCapture?.(imgDrag.id); pickImage(null); }
    imgDrag.img.style.pointerEvents = 'none';
    const r = caretAt(e.clientX, e.clientY);
    imgDrag.img.style.pointerEvents = '';
    imgDrag.to = r && !imgDrag.img.contains(r.startContainer) ? r : null;
    const rect = imgDrag.to?.getClientRects()[0] || imgDrag.to?.startContainer.parentElement?.getBoundingClientRect?.();
    dropMark.hidden = !rect;
    if (rect) {
      const w = wrap.getBoundingClientRect(), z = state.zoom || 1;
      Object.assign(dropMark.style, { left: (rect.left - w.left) / z - 1 + 'px', top: (rect.top - w.top) / z + 'px', height: Math.max(14, rect.height) / z + 'px' });
    }
  };
  const imgUp = () => {
    if (!imgDrag) return;
    const d = imgDrag; imgDrag = null;
    dropMark.hidden = true;
    if (d.grip) { changed(); commit(); placeImgBar(); return; }
    if (!d.moving) return; // a plain click picks the picture (click handler)
    d.img.classList.remove('doc-img-moving');
    if (d.to) {
      commit();
      const from = d.img.parentElement;
      d.to.insertNode(d.img);
      if (from && from !== paper && !from.textContent.trim() && !from.querySelector('img, br')) from.append(h('br'));
      changed(); commit();
    }
    pickImage(d.img);
    skipClick = true; setTimeout(() => { skipClick = false; });
  };
  let skipClick = false;
  paper.addEventListener('pointermove', imgMove);
  imgGrip.addEventListener('pointermove', imgMove);
  paper.addEventListener('pointerup', imgUp);
  imgGrip.addEventListener('pointerup', imgUp);
  paper.addEventListener('pointercancel', imgUp);
  function sizeImage(n) { if (!picked) return; commit(); picked.style.width = n + '%'; changed(); commit(); placeImgBar(); }
  paper.addEventListener('click', e => { if (!skipClick) pickImage(e.target.tagName === 'IMG' ? e.target : null); });
  paper.addEventListener('keydown', e => { if (picked && /^(Delete|Backspace)$/.test(e.key)) { e.preventDefault(); commit(); picked.remove(); pickImage(null); changed(); commit(); } else if (picked) pickImage(null); }, true);

  // ------------------------------------------------------------ tables
  function insertTable(rows, cols) {
    restoreRange(); commit();
    const sel = getSelection();
    let node = sel.rangeCount ? sel.getRangeAt(0).startContainer : null;
    if (!inPaper(node)) node = paper.lastChild;
    // The table goes after the top-level block holding the caret (never inside another table).
    let block = node && (node.nodeType === 1 ? node : node.parentElement);
    while (block && block.parentElement !== paper && block !== paper) block = block.parentElement;
    const table = h('table', { class: 'doc-table doc-head' });
    const colgroup = h('colgroup');
    for (let c = 0; c < cols; c++) colgroup.append(h('col', { style: `width:${(100 / cols).toFixed(3)}%` }));
    const body = h('tbody');
    for (let r = 0; r < rows; r++) { const tr = h('tr'); for (let c = 0; c < cols; c++) tr.append(h('td', {}, h('br'))); body.append(tr); }
    table.append(colgroup, body);
    const after = h('p', {}, h('br'));
    if (!block || block === paper) paper.append(table, after);
    else if (/^P$/.test(block.tagName) && !block.textContent.trim() && !block.querySelector('img')) block.replaceWith(table, after);
    else block.after(table, after);
    tbl.place(table.rows[0].cells[0]);
    changed(); commit();
  }
  function tableTools() {
    const bar = h('div', { class: 'doc-table-bar', hidden: true, role: 'toolbar', 'aria-label': 'Table' });
    const b = (text, title, fn, cls) => h('button', { type: 'button', text, title, class: cls || null, onmousedown: e => e.preventDefault(), onclick: () => run(fn) });
    const headBtn = b('Header', 'Shade the first row as a header', t => t.classList.toggle('doc-head'));
    headBtn.setAttribute('aria-pressed', 'true');
    const BORDERS = [['', 'All borders'], ['outer', 'Outside only'], ['none', 'No borders']];
    const borderBtn = b('All borders', 'Change the borders', t => {
      const now = t.dataset.borders || '';
      const next = BORDERS[(BORDERS.findIndex(x => x[0] === now) + 1) % BORDERS.length][0];
      if (next) t.dataset.borders = next; else delete t.dataset.borders;
    });
    // Table width and place on the page (Stage 1.49): width and left gap in % of the text width.
    const boxOf = t => ({ w: parseFloat(t.style.width) || 100, ml: parseFloat(t.style.marginLeft) || 0 });
    const setBox = (t, w, ml) => {
      if (w >= 99.5) { t.style.removeProperty('width'); t.style.removeProperty('margin-left'); }
      else { t.style.width = w.toFixed(2) + '%'; t.style.marginLeft = Math.max(0, ml).toFixed(2) + '%'; }
      if (!t.getAttribute('style')) t.removeAttribute('style');
    };
    const placeOf = t => { const { w, ml } = boxOf(t); return w >= 99.5 ? 'Full width' : ml < 0.5 ? 'Left' : Math.abs(ml - (100 - w) / 2) < 0.5 ? 'Centre' : ml > 100 - w - 0.5 ? 'Right' : 'Custom'; };
    const placeBtn = b('Full width', 'Make the table narrower, or move it left, centre or right', t => {
      const now = placeOf(t), { w } = boxOf(t);
      if (now === 'Full width') setBox(t, 60, 20);
      else if (now === 'Centre') setBox(t, w, 100 - w);
      else if (now === 'Right') setBox(t, w, 0);
      else if (now === 'Left') setBox(t, 100, 0);
      else setBox(t, w, (100 - w) / 2);
    });
    bar.append(
      b('+ Row above', 'Add a row above', (t, cell) => addRow(cell, false)), b('+ Row below', 'Add a row below', (t, cell) => addRow(cell, true)),
      b('+ Column left', 'Add a column on the left', (t, cell) => addCol(t, cell, false)), b('+ Column right', 'Add a column on the right', (t, cell) => addCol(t, cell, true)), h('i'),
      b('Delete row', 'Delete this row', (t, cell) => delRow(t, cell)), b('Delete column', 'Delete this column', (t, cell) => delCol(t, cell)), h('i'),
      borderBtn, headBtn, placeBtn,
      b('Delete table', 'Delete the whole table', t => { const next = t.nextElementSibling; t.remove(); place(next || paper.lastElementChild); }, 'danger'));
    // Move handle at the table's top-left corner: drag the whole table left or right.
    const mover = h('button', { type: 'button', class: 'doc-table-move', hidden: true, title: 'Drag to move the table left or right', 'aria-label': 'Move table',
      onmousedown: e => e.preventDefault() });
    mover.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 12h17M7 8.5 3.5 12 7 15.5M17 8.5l3.5 3.5-3.5 3.5"/></svg>';
    wrap.append(bar, mover);
    mover.addEventListener('pointerdown', e => {
      const t = current?.closest('table');
      if (!t || e.button !== 0) return;
      e.preventDefault();
      commit();
      let { w, ml } = boxOf(t);
      if (w >= 99.5) { w = 60; ml = 20; setBox(t, w, ml); }
      const full = t.getBoundingClientRect().width / (w / 100), x = e.clientX;
      mover.setPointerCapture(e.pointerId);
      const move = ev => { setBox(t, w, Math.max(0, Math.min(100 - w, ml + (ev.clientX - x) / full * 100))); update(); };
      const up = () => { mover.removeEventListener('pointermove', move); mover.removeEventListener('pointerup', up); mover.removeEventListener('pointercancel', up); changed(); commit(); update(); };
      mover.addEventListener('pointermove', move); mover.addEventListener('pointerup', up); mover.addEventListener('pointercancel', up);
    });
    let current = null;
    const cellOf = n => { const el = n && (n.nodeType === 1 ? n : n.parentElement); const c = el?.closest?.('td, th'); return c && inPaper(c) && c.closest('table.doc-table') ? c : null; };
    const cellAtCaret = () => { const sel = getSelection(); return sel.rangeCount ? cellOf(sel.anchorNode) : null; };
    function run(fn) {
      const cell = current && current.isConnected ? current : cellOf(savedRange?.startContainer);
      if (!cell) return;
      commit();
      fn(cell.closest('table'), cell);
      changed(); commit();
      update();
    }
    function place(target) {
      if (!target) return;
      paper.focus({ preventScroll: true });
      const r = document.createRange(); r.selectNodeContents(target); r.collapse(true);
      const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
      savedRange = r.cloneRange();
    }
    function ensureCols(t) {
      const n = Math.max(...[...t.rows].map(r => r.cells.length));
      let cg = t.querySelector(':scope > colgroup');
      const cols = cg ? [...cg.children] : [];
      if (cols.length === n && cols.every(c => /%$/.test(c.style.width))) return cols;
      // Take today's widths from the first row.
      const first = [...t.rows].find(r => r.cells.length === n) || t.rows[0];
      const total = t.getBoundingClientRect().width || 1;
      const widths = first ? [...first.cells].map(c => c.getBoundingClientRect().width / total * 100) : [];
      cg?.remove(); cg = h('colgroup'); t.prepend(cg);
      for (let i = 0; i < n; i++) cg.append(h('col', { style: `width:${(widths[i] || 100 / n).toFixed(3)}%` }));
      return [...cg.children];
    }
    function setWidths(t, widths) {
      const sum = widths.reduce((a, v) => a + v, 0) || 1;
      const cg = h('colgroup');
      widths.forEach(w => cg.append(h('col', { style: `width:${(w / sum * 100).toFixed(3)}%` })));
      t.querySelector(':scope > colgroup')?.remove(); t.prepend(cg);
    }
    const widthsOf = t => ensureCols(t).map(c => parseFloat(c.style.width) || 0);
    function addRow(cell, below) {
      const tr = cell.parentElement, n = Math.max(...[...tr.closest('table').rows].map(r => r.cells.length));
      const row = h('tr'); for (let i = 0; i < n; i++) row.append(h('td', {}, h('br')));
      below ? tr.after(row) : tr.before(row);
      place(row.cells[Math.min(cell.cellIndex, n - 1)]);
    }
    function addCol(t, cell, right) {
      const w = widthsOf(t), i = cell.cellIndex, at = right ? i + 1 : i;
      if (w.length >= 12) return;
      const share = w[i] / 2; w[i] = share; w.splice(at, 0, share);
      for (const r of t.rows) { const ref = r.cells[at] || null; const td = h('td', {}, h('br')); r.insertBefore(td, ref); }
      setWidths(t, w);
      place(cell.parentElement.cells[at]);
    }
    function delRow(t, cell) {
      const tr = cell.parentElement, rows = [...t.rows];
      if (rows.length === 1) { const next = t.nextElementSibling; t.remove(); place(next); return; }
      const near = rows[rows.indexOf(tr) + 1] || rows[rows.indexOf(tr) - 1];
      tr.remove();
      place(near.cells[Math.min(cell.cellIndex, near.cells.length - 1)]);
    }
    function delCol(t, cell) {
      const w = widthsOf(t), i = cell.cellIndex;
      if (w.length <= 1) { const next = t.nextElementSibling; t.remove(); place(next); return; }
      const tr = cell.parentElement;
      for (const r of t.rows) r.cells[i]?.remove();
      w.splice(i, 1); setWidths(t, w);
      place(tr.cells[Math.min(i, tr.cells.length - 1)]);
    }
    function tab(back) {
      const cell = cellAtCaret(), t = cell.closest('table');
      const all = [...t.querySelectorAll('td, th')].filter(c => c.closest('table') === t);
      const i = all.indexOf(cell);
      if (!back && i === all.length - 1) { commit(); addRow(cell, true); place(t.rows[t.rows.length - 1].cells[0]); changed(); commit(); return; }
      const next = all[back ? Math.max(0, i - 1) : i + 1];
      const r = document.createRange(); r.selectNodeContents(next);
      const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
    }
    function update() {
      const cell = cellAtCaret() || (document.activeElement && bar.contains(document.activeElement) ? current : null);
      current = cell;
      bar.hidden = !cell;
      mover.hidden = !cell;
      if (!cell) return;
      const t = cell.closest('table');
      headBtn.setAttribute('aria-pressed', String(t.classList.contains('doc-head')));
      placeBtn.textContent = placeOf(t);
      borderBtn.textContent = (BORDERS.find(x => x[0] === (t.dataset.borders || '')) || BORDERS[0])[1];
      const wr = wrap.getBoundingClientRect(), r = t.getBoundingClientRect(), z = state.zoom || 1;
      const pr = paper.getBoundingClientRect();
      bar.style.maxWidth = pr.width / z + 'px';
      const left = Math.max(pr.left, Math.min(r.left, pr.right - bar.offsetWidth * z));
      bar.style.left = Math.max(0, (left - wr.left) / z) + 'px';
      bar.style.top = Math.max(0, (r.top - wr.top) / z - bar.offsetHeight - 6) + 'px';
      mover.style.left = (r.left - wr.left) / z - 22 + 'px';
      mover.style.top = (r.top - wr.top) / z + 'px';
    }
    document.addEventListener('selectionchange', () => requestAnimationFrame(update));
    // Drag a column edge to change its width, or a row's bottom edge to change its height.
    const EDGE = 4;
    let drag = null;
    const edgeAt = e => {
      const cell = e.target.closest?.('td, th');
      if (!cell || !inPaper(cell) || !cell.closest('table.doc-table')) return null;
      const r = cell.getBoundingClientRect();
      if (Math.abs(e.clientX - r.right) <= EDGE && cell.nextElementSibling) return { cell, i: cell.cellIndex };
      if (Math.abs(e.clientX - r.left) <= EDGE && cell.previousElementSibling) return { cell: cell.previousElementSibling, i: cell.cellIndex - 1 };
      if (Math.abs(e.clientX - r.right) <= EDGE) return { outer: 'r', t: cell.closest('table') };
      if (Math.abs(e.clientX - r.left) <= EDGE) return { outer: 'l', t: cell.closest('table') };
      if (Math.abs(e.clientY - r.bottom) <= EDGE) return { row: cell.parentElement };
      const prev = cell.parentElement.previousElementSibling;
      if (Math.abs(e.clientY - r.top) <= EDGE && prev) return { row: prev };
      return null;
    };
    paper.addEventListener('pointermove', e => {
      if (drag) return;
      const hit = edgeAt(e);
      paper.classList.toggle('doc-col-resize', !!hit && !hit.row);
      paper.classList.toggle('doc-row-resize', !!hit?.row);
    });
    paper.addEventListener('pointerdown', e => {
      const hit = edgeAt(e);
      if (!hit || e.button !== 0) return;
      e.preventDefault();
      commit();
      if (hit.outer) {
        const { w, ml } = boxOf(hit.t);
        drag = { outer: hit.outer, t: hit.t, w, ml, x: e.clientX, full: hit.t.getBoundingClientRect().width / (w / 100) };
        paper.setPointerCapture(e.pointerId);
        paper.classList.add('doc-col-resize');
        return;
      }
      if (hit.row) {
        const k = paper.getBoundingClientRect().width / pageBox(state.settings)[0] || 1;
        const tr = hit.row, set = tr.style.height;
        tr.style.height = '';
        const natural = tr.getBoundingClientRect().height / k;
        tr.style.height = set;
        drag = { tr, k, natural, start: tr.getBoundingClientRect().height / k, y: e.clientY };
        paper.setPointerCapture(e.pointerId);
        paper.classList.add('doc-row-resize');
        return;
      }
      const t = hit.cell.closest('table');
      const w = widthsOf(t), total = t.getBoundingClientRect().width || 1;
      drag = { t, i: hit.i, w, x: e.clientX, total, pair: w[hit.i] + w[hit.i + 1] };
      paper.setPointerCapture(e.pointerId);
      paper.classList.add('doc-col-resize');
    });
    paper.addEventListener('pointermove', e => {
      if (!drag) return;
      if (drag.outer) {
        const d = (e.clientX - drag.x) / drag.full * 100;
        if (drag.outer === 'r') setBox(drag.t, Math.max(15, Math.min(100 - drag.ml, drag.w + d)), drag.ml);
        else { const ml = Math.max(0, Math.min(drag.ml + drag.w - 15, drag.ml + d)); setBox(drag.t, drag.w - (ml - drag.ml), ml); }
        update();
        return;
      }
      if (drag.tr) {
        const pt = Math.max(drag.natural, drag.start + (e.clientY - drag.y) / drag.k);
        drag.tr.style.height = pt - drag.natural < 0.5 ? '' : Math.round(pt * 2) / 2 + 'pt';
        return;
      }
      const d = (e.clientX - drag.x) / drag.total * 100;
      const a = Math.max(5, Math.min(drag.pair - 5, drag.w[drag.i] + d));
      const w = drag.w.slice(); w[drag.i] = a; w[drag.i + 1] = drag.pair - a;
      const cols = [...drag.t.querySelector(':scope > colgroup').children];
      cols.forEach((c, k) => { c.style.width = w[k].toFixed(3) + '%'; });
    });
    const endDrag = e => {
      if (!drag) return;
      drag = null;
      try { paper.releasePointerCapture(e.pointerId); } catch {}
      paper.classList.remove('doc-col-resize', 'doc-row-resize');
      changed(); commit(); update();
    };
    paper.addEventListener('pointerup', endDrag);
    paper.addEventListener('pointercancel', endDrag);
    return { cellAtCaret, tab, place, update };
  }

  // ------------------------------------------------------------ settings
  function setSettings(patch, { silent = false } = {}) {
    Object.assign(state.settings, patch);
    if (patch.margins && MARGIN_PRESETS[patch.margins]) {
      const m = MARGIN_PRESETS[patch.margins];
      Object.assign(state.settings, { marginTop: m, marginRight: m, marginBottom: m, marginLeft: m });
    }
    applySettings();
    if (full && ('watermark' in patch || 'watermarkText' in patch || 'pageNumbers' in patch)) drawMarks();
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
    const side = h('div', { class: 'doc-vrulers', 'aria-hidden': 'true' });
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
    top.append(h('span', { class: 'doc-ruler-margin a' }), h('span', { class: 'doc-ruler-margin b' }), hLeft, hRight, hFirst, hIndent);
    // Stage 1.60a: one side ruler per page. Each measures from the top edge of its own printed page and shows
    // only the part that is on the screen (the editor closes up the empty space between two pages).
    const strips = [];
    function makeStrip() {
      const scale = h('div', { class: 'doc-vruler-scale' });
      const vTop = handle('mt', 'Top margin'), vBottom = handle('mb', 'Bottom margin');
      const a = h('span', { class: 'doc-ruler-margin a' }), b = h('span', { class: 'doc-ruler-margin b' });
      scale.append(a, b, vTop, vBottom);
      const el = h('div', { class: 'doc-vruler' }, scale);
      side.append(el);
      drag(vTop, 'y', pt => { const v = clampM(pt); custom({ marginTop: v }); return v; }, 'Top margin', scale);
      drag(vBottom, 'y', pt => { const v = clampM(pageBox(state.settings)[1] - pt); custom({ marginBottom: v }); return v; }, 'Bottom margin', scale);
      return { el, scale, a, b, vTop, vBottom, key: '' };
    }
    function drawSide(s, hgt) {
      const bands = pageBands();
      while (strips.length > bands.length) strips.pop().el.remove();
      const key = [unit, hgt, state.zoom < 0.8].join();
      bands.forEach((band, i) => {
        const strip = strips[i] || (strips[i] = makeStrip());
        const from = Math.max(band.top, band.paperTop);
        const to = Math.min(i < bands.length - 1 ? bands[i + 1].top : Infinity, band.paperTop + hgt);
        strip.el.style.top = from + 'pt';
        strip.el.style.height = Math.max(0, to - from) + 'pt';
        strip.scale.style.top = band.paperTop - from + 'pt';
        strip.scale.style.height = hgt + 'pt';
        if (strip.key !== key) { ticks(strip.scale, hgt, true); strip.key = key; } // typing only moves the strips
        strip.a.style.height = strip.vTop.style.top = s.marginTop + 'pt';
        strip.b.style.height = s.marginBottom + 'pt';
        strip.vBottom.style.top = (hgt - s.marginBottom) + 'pt';
      });
    }
    function currentBlock() {
      const node = savedRange?.startContainer;
      const el = node && (node.nodeType === 1 ? node : node.parentElement);
      return el && inPaper(el) ? el.closest('p, h1, h2, h3, li, blockquote') : null;
    }
    function draw() {
      const s = state.settings, [w, hgt] = pageBox(s);
      top.style.width = w + 'pt';
      ticks(top, w, false); drawSide(s, hgt);
      unitLabel.textContent = unit;
      top.querySelector('.a').style.width = s.marginLeft + 'pt';
      top.querySelector('.b').style.width = s.marginRight + 'pt';
      hLeft.style.left = s.marginLeft + 'pt'; hRight.style.left = (w - s.marginRight) + 'pt';
      const b = currentBlock();
      const cs = b ? getComputedStyle(b) : null;
      const pr = paper.getBoundingClientRect(), k = pr.width / w || 1;
      const left = b ? (b.getBoundingClientRect().left - pr.left) / k : s.marginLeft;
      const indent = cs ? parseFloat(cs.textIndent) * 0.75 : 0;
      hIndent.style.left = left + 'pt'; hFirst.style.left = left + indent + 'pt';
    }
    function drag(el, axis, onMove, label, scale = top) {
      el.addEventListener('pointerdown', e => {
        e.preventDefault(); el.setPointerCapture(e.pointerId); commit();
        const origin = scale.getBoundingClientRect();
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
    relayout, undo, redo, status, pageAt,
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
