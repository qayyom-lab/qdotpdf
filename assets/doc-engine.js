// Stage 1.47c: the shared engine behind Text to PDF and Create PDF.
// The document is ordinary HTML on a paper the exact size of the PDF page. To make the PDF, the paper is
// laid out once more off screen and every word is written where the browser placed it, so the file
// matches the screen (same fonts, same line breaks). Lines are moved to the next page as whole lines.
import { FONT_FAMILIES, fontNameFor, embedPdfFont, arabicFamilyFor, previewFontFamily } from './font-catalog.js?v=stage-1-62b';
import { drawPiece, hasRtl, isRtlLine, layoutLine } from './text-layout.js?v=stage-1-62b';

export const PAGE_SIZES = { a4: [595.28, 841.89], letter: [612, 792], legal: [612, 1008] };
export const PAGE_LABELS = { a4: 'A4', letter: 'Letter', legal: 'Legal' };
const MM = 72 / 25.4;
export const MARGIN_PRESETS = { narrow: 12.7 * MM, normal: 20 * MM, wide: 30 * MM };
/** Families the editor offers: every bundled font that has real files (the 3 PDF standard fonts have none). */
export const DOC_FONTS = FONT_FAMILIES.filter(f => !['Helvetica', 'Times', 'Courier'].includes(f));
export const DEFAULT_SETTINGS = Object.freeze({
  size: 'a4', orientation: 'portrait', margins: 'normal',
  marginTop: MARGIN_PRESETS.normal, marginRight: MARGIN_PRESETS.normal, marginBottom: MARGIN_PRESETS.normal, marginLeft: MARGIN_PRESETS.normal,
  font: 'Liberation Sans', fontSize: 11, pageNumbers: false, watermark: false, watermarkText: 'DRAFT'
});

export function pageBox(settings) {
  const [w, h] = PAGE_SIZES[settings.size] || PAGE_SIZES.a4;
  return settings.orientation === 'landscape' ? [h, w] : [w, h];
}

export function cssFamily(family) {
  const serif = ['PT Serif', 'Tinos', 'Noto Serif', 'Caladea', 'Merriweather', 'Playfair Display'].includes(family);
  // Stage 1.51: Arabic letters come from the matching Arabic font (it holds Arabic only), everything else from the chosen one.
  if (family === 'DejaVu Sans') return previewFontFamily(family);
  return `"${arabicFamilyFor(family)}", "${family}", ${family === 'Cousine' ? 'monospace' : serif ? 'serif' : 'sans-serif'}`;
}

/** Gives a paper element (live or the off-screen copy) the page size, margins and base font. */
export function stylePaper(paper, settings) {
  const [w, h] = pageBox(settings);
  Object.assign(paper.style, {
    width: w + 'pt', minHeight: h + 'pt',
    padding: `${settings.marginTop}pt ${settings.marginRight}pt ${settings.marginBottom}pt ${settings.marginLeft}pt`,
    fontFamily: cssFamily(settings.font), fontSize: settings.fontSize + 'pt'
  });
}

/** Stage 1.51: paragraphs, list items and cells that start with Arabic (or Hebrew) run from right to left. */
export function setDirections(root) {
  for (const el of root.querySelectorAll('p, h1, h2, h3, li, blockquote, td, th, ul, ol')) {
    const list = /^(UL|OL)$/.test(el.tagName);
    const rtl = isRtlLine(list ? el.querySelector('li')?.textContent : el.textContent);
    if (rtl) { if (el.dir !== 'rtl') el.dir = 'rtl'; } else if (el.hasAttribute('dir')) el.removeAttribute('dir');
  }
}

// ---------------------------------------------------------------- cleaning pasted or loaded content
const BLOCKS = new Set(['P', 'H1', 'H2', 'H3', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'HR', 'BR', 'IMG']);
const INLINE = { B: 'b', STRONG: 'b', I: 'i', EM: 'i', U: 'u', INS: 'u', S: 's', STRIKE: 's', DEL: 's', A: 'a', SPAN: 'span', FONT: 'span', SUB: 'span', SUP: 'span', CODE: 'span', MARK: 'span', SMALL: 'span', BIG: 'span' };
const SKIP = new Set(['SCRIPT', 'STYLE', 'META', 'LINK', 'TITLE', 'HEAD', 'NOSCRIPT', 'TEMPLATE', 'SVG', 'CANVAS', 'IFRAME', 'OBJECT', 'BUTTON', 'INPUT', 'SELECT', 'TEXTAREA']);
const familyLookup = new Map(DOC_FONTS.map(f => [f.toLowerCase(), f]));
Object.entries({ arial: 'Liberation Sans', helvetica: 'Liberation Sans', calibri: 'Carlito', 'times new roman': 'Tinos', times: 'Tinos', 'courier new': 'Cousine', courier: 'Cousine', cambria: 'Caladea', verdana: 'DejaVu Sans', georgia: 'PT Serif', 'segoe ui': 'Open Sans' })
  .forEach(([k, v]) => familyLookup.set(k, v));
function mapFamily(value) {
  for (const part of String(value || '').split(',')) {
    const hit = familyLookup.get(part.trim().replace(/^['"]|['"]$/g, '').toLowerCase());
    if (hit) return hit;
  }
  return '';
}
function sizeToPt(value) {
  const m = /^([\d.]+)(pt|px|em|rem|%)?$/.exec(String(value).trim());
  if (!m) return 0;
  const n = parseFloat(m[1]);
  const pt = m[2] === 'px' ? n * 0.75 : m[2] === 'em' || m[2] === 'rem' ? n * 11 : m[2] === '%' ? n / 100 * 11 : n;
  return Math.max(6, Math.min(96, Math.round(pt * 2) / 2));
}
function cleanStyle(source, block) {
  const out = [];
  const s = source.style;
  if (s.color && !/^(windowtext|inherit|initial)$/i.test(s.color)) out.push('color:' + s.color);
  const bg = s.backgroundColor || (source.tagName === 'MARK' ? '#fff59d' : '');
  if (bg && !/transparent|inherit|initial|rgba\(0, 0, 0, 0\)/.test(bg) && !block) out.push('background-color:' + bg);
  if (/bold|[6-9]00/.test(s.fontWeight)) out.push('font-weight:700');
  if (s.fontStyle === 'italic') out.push('font-style:italic');
  if (/underline/.test(s.textDecoration || s.textDecorationLine)) out.push('text-decoration:underline');
  else if (/line-through/.test(s.textDecoration || s.textDecorationLine)) out.push('text-decoration:line-through');
  if (s.fontSize) { const pt = sizeToPt(s.fontSize); if (pt) out.push('font-size:' + pt + 'pt'); }
  const fam = mapFamily(s.fontFamily || source.getAttribute?.('face'));
  if (fam) out.push(`font-family:${cssFamily(fam)}`);
  if (source.tagName === 'FONT' && source.getAttribute('color')) out.push('color:' + source.getAttribute('color'));
  if (source.tagName === 'CODE') out.push(`font-family:${cssFamily('Cousine')}`);
  if (block && /^(left|right|center|justify)$/.test(s.textAlign)) out.push('text-align:' + s.textAlign);
  return out.join(';');
}

/** Turns any pasted HTML (Word, Google Docs, a website) into the small set of tags the engine draws. */
export function cleanHtml(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const out = document.createElement('div');
  let para = null;
  const ensurePara = parent => {
    if (parent !== out) return parent;
    if (!para) { para = document.createElement('p'); out.append(para); }
    return para;
  };
  // Stage 1.60a: a drawn diagram (SVG) can't be pasted, only its labels. They are left out when the picture of
  // the diagram stands right before or after it, and otherwise kept with spaces between them.
  const isPicture = n => n.nodeName === 'IMG' && /^data:image\/(png|jpe?g|gif|webp);/i.test(n.getAttribute('src') || '');
  const pictureBeside = svg => ['nextNode', 'previousNode'].some(step => {
    const w = doc.createTreeWalker(doc.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    w.currentNode = svg;
    for (let n = w[step](); n; n = w[step]()) {
      if (svg.contains(n)) continue;
      if (isPicture(n)) return true;
      if (n.nodeName.toLowerCase() === 'svg' || n.nodeType === 3 && n.textContent.trim()) return false;
    }
    return false;
  });
  const walk = (node, parent) => {
    for (const child of [...node.childNodes]) {
      if (child.nodeName.toLowerCase() === 'svg') {
        const labels = [...child.querySelectorAll('text, foreignObject')].map(t => t.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean);
        if (labels.length && !pictureBeside(child)) ensurePara(parent).append(' ' + labels.join(' ') + ' ');
        continue;
      }
      if (child.nodeType === 3) {
        const text = child.textContent.replace(/[\r\n\t]+/g, ' ');
        if (!text.trim() && parent === out) continue;
        ensurePara(parent).append(text);
        continue;
      }
      if (child.nodeType !== 1 || SKIP.has(child.tagName)) continue;
      const tag = child.tagName;
      const inCell = parent !== out && parent.closest('td, th');
      if (inCell && /^(P|DIV|H[1-6]|LI|UL|OL|BLOCKQUOTE|PRE|DT|DD|DL|SECTION|ARTICLE|HEADER|FOOTER|CENTER|FIGCAPTION|ADDRESS|TABLE|TBODY|THEAD|TFOOT|TR|TD|TH|HR)$/.test(tag)) {
        // Inside a table cell, blocks become lines of the cell.
        if (tag === 'HR') continue;
        if (/^(P|DIV|H[1-6]|LI|PRE|DT|DD|TD|TH|CENTER|ADDRESS|BLOCKQUOTE|FIGCAPTION|TR)$/.test(tag) && (inCell.textContent.trim() || inCell.querySelector('img')) && inCell.lastChild?.nodeName !== 'BR') inCell.append(document.createElement('br'));
        walk(child, parent);
        continue;
      }
      if (tag === 'TABLE') { para = null; const t = buildTable(child); if (t) out.append(t); para = null; continue; }
      if (tag === 'BR') { ensurePara(parent).append(document.createElement('br')); continue; }
      if (tag === 'HR') { para = null; const hr = document.createElement('hr'); hr.className = child.classList.contains('doc-break') ? 'doc-break' : 'doc-line'; (parent === out ? out : parent).append(hr); continue; }
      if (tag === 'IMG') {
        const src = child.getAttribute('src') || '';
        if (!/^data:image\/(png|jpe?g|gif|webp);/i.test(src)) continue;
        const img = document.createElement('img');
        img.src = src;
        if (child.style.width) img.style.width = child.style.width;
        ensurePara(parent).append(img);
        continue;
      }
      if (tag === 'TR') { const row = h1el('p'); para = null; (parent === out ? out : parent).append(row); walk(child, row); row.lastChild?.nodeType === 3 && (row.lastChild.textContent = row.lastChild.textContent.replace(/\u2003$/, '')); para = null; continue; }
      if (tag === 'TD' || tag === 'TH') { walk(child, parent); ensurePara(parent).append('\u2003'); continue; }
      if (/^(P|DIV|H[1-6]|LI|BLOCKQUOTE|PRE|DT|DD|SECTION|ARTICLE|HEADER|FOOTER|CENTER|FIGCAPTION|ADDRESS|TD|TH)$/.test(tag)) {
        const isList = tag === 'LI' && /^(UL|OL)$/.test(parent.tagName);
        const name = /^H[1-3]$/.test(tag) ? tag.toLowerCase() : /^H[4-6]$/.test(tag) ? 'h3' : isList ? 'li' : tag === 'BLOCKQUOTE' ? 'blockquote' : 'p';
        if (name === 'p' && parent !== out && parent.tagName !== 'BLOCKQUOTE' && parent.tagName !== 'LI') { walk(child, parent); continue; }
        const el = document.createElement(name);
        const style = cleanStyle(child, true);
        if (style) el.setAttribute('style', style.split(';').filter(r => /^text-align|^color|^font-family|^font-size/.test(r)).join(';'));
        if (tag === 'CENTER') el.style.textAlign = 'center';
        para = null;
        (isList || parent.tagName === 'BLOCKQUOTE' || parent.tagName === 'LI' && name !== 'li' ? parent : out).append(el);
        if (tag === 'PRE') el.style.fontFamily = cssFamily('Cousine');
        walk(child, el);
        if (tag === 'PRE') el.innerHTML = el.innerHTML.replace(/\n/g, '<br>');
        para = null;
        continue;
      }
      if (tag === 'UL' || tag === 'OL') {
        const el = document.createElement(tag.toLowerCase());
        if (tag === 'OL' && child.getAttribute('start')) el.setAttribute('start', child.getAttribute('start'));
        para = null;
        (parent.tagName === 'LI' || parent.tagName === 'UL' || parent.tagName === 'OL' || parent.tagName === 'BLOCKQUOTE' ? parent : out).append(el);
        walk(child, el);
        para = null;
        continue;
      }
      if (tag === 'TABLE' || tag === 'TBODY' || tag === 'THEAD' || tag === 'TFOOT' || tag === 'DL' || tag === 'FORM' || tag === 'MAIN' || tag === 'NAV' || tag === 'ASIDE' || tag === 'FIGURE' || tag === 'BODY' || tag === 'HTML') { walk(child, parent); continue; }
      const mapped = INLINE[tag] || 'span';
      const el = document.createElement(mapped);
      if (mapped === 'a') {
        const href = child.getAttribute('href') || '';
        if (/^(https?:|mailto:)/i.test(href)) el.setAttribute('href', href); else { walk(child, parent); continue; }
      }
      const style = cleanStyle(child, false);
      if (style) el.setAttribute('style', style);
      if (mapped === 'span' && !style) { walk(child, parent); continue; }
      ensurePara(parent).append(el);
      walk(child, el);
    }
  };
  // Tables keep their rows and columns (merged cells come later: their text goes in the first cell).
  const buildTable = src => {
    const srcRows = [...src.querySelectorAll('tr')].filter(tr => tr.closest('table') === src);
    const grid = srcRows.map(tr => [...tr.children].filter(c => c.tagName === 'TD' || c.tagName === 'TH')).filter(r => r.length);
    if (!grid.length) return null;
    const cols = Math.min(12, Math.max(...grid.map(r => r.reduce((n, c) => n + Math.max(1, Number(c.colSpan) || 1), 0))));
    const table = document.createElement('table');
    table.className = 'doc-table';
    if (grid[0].every(c => c.tagName === 'TH') || grid[0][0].closest('thead')) table.classList.add('doc-head');
    const body = document.createElement('tbody');
    table.append(body);
    for (const cells of grid) {
      const tr = document.createElement('tr');
      body.append(tr);
      let n = 0;
      for (const c of cells) {
        if (n >= cols) break;
        const td = document.createElement('td');
        tr.append(td); n++;
        para = null; walk(c, td); para = null;
        for (let i = 1; i < Math.max(1, Number(c.colSpan) || 1) && n < cols; i++) { tr.append(document.createElement('td')); n++; }
      }
      while (n < cols) { tr.append(document.createElement('td')); n++; }
    }
    table.querySelectorAll('td').forEach(td => {
      while (td.lastChild?.nodeName === 'BR' && td.childNodes.length > 1) td.lastChild.remove();
      if (!td.textContent.trim() && !td.querySelector('img')) td.replaceChildren(document.createElement('br'));
    });
    return table;
  };
  walk(doc.body, out);
  // Lists may only hold list items; stray content goes into one.
  out.querySelectorAll('ul, ol').forEach(list => [...list.childNodes].forEach(n => {
    if (n.nodeType === 1 && (n.tagName === 'LI' || n.tagName === 'UL' || n.tagName === 'OL')) return;
    if (n.nodeType === 3 && !n.textContent.trim()) { n.remove(); return; }
    const li = document.createElement('li'); n.replaceWith(li); li.append(n);
  }));
  out.querySelectorAll('p, h1, h2, h3, li').forEach(el => { if (!el.textContent.trim() && !el.querySelector('img, br')) el.append(document.createElement('br')); });
  return out.innerHTML;
}

const h1el = tag => document.createElement(tag);
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** Plain text: lines in one paragraph stay together; an empty line starts a new paragraph. */
export function textToHtml(text) {
  const paras = text.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split(/\n{2,}/);
  return paras.map(p => '<p>' + (p.split('\n').map(line => esc(line).replace(/ {2,}/g, m => ' ' + '\u00a0'.repeat(m.length - 1))).join('<br>') || '<br>') + '</p>').join('');
}

function inlineMd(text) {
  return esc(text)
    .replace(/`([^`]+)`/g, (m, c) => `<span style="font-family:${esc(cssFamily('Cousine'))}">${c}</span>`)
    .replace(/\*\*([^*]+)\*\*|__([^_]+)__/g, (m, a, b) => `<b>${a || b}</b>`)
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<i>$2</i>').replace(/(^|\W)_([^_\s][^_]*)_(?=\W|$)/g, '$1<i>$2</i>')
    .replace(/~~([^~]+)~~/g, '<s>$1</s>')
    .replace(/\[([^\]]+)\]\(((?:https?:|mailto:)[^)\s]+)\)/g, '<a href="$2">$1</a>');
}
/** A light Markdown reader: headings, bold, italic, links, lists, quotes, code, rules. */
export function markdownToHtml(md) {
  const lines = md.replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let para = [], list = null, code = null;
  const flush = () => { if (para.length) out.push('<p>' + para.map(inlineMd).join('<br>') + '</p>'); para = []; };
  const closeList = () => { if (list) { out.push(`</${list}>`); list = null; } };
  for (const raw of lines) {
    if (code !== null) {
      if (/^```/.test(raw)) { out.push(`<p style="font-family:${esc(cssFamily('Cousine'))}">${code.map(esc).join('<br>') || '<br>'}</p>`); code = null; } else code.push(raw);
      continue;
    }
    if (/^```/.test(raw)) { flush(); closeList(); code = []; continue; }
    const line = raw.trimEnd();
    let m;
    if (!line.trim()) { flush(); closeList(); continue; }
    if ((m = /^(#{1,6})\s+(.*)$/.exec(line))) { flush(); closeList(); const n = Math.min(3, m[1].length); out.push(`<h${n}>${inlineMd(m[2])}</h${n}>`); continue; }
    if (/^(\*\s*\*\s*\*|-\s*-\s*-|_\s*_\s*_)[\s*_-]*$/.test(line)) { flush(); closeList(); out.push('<hr class="doc-line">'); continue; }
    if ((m = /^\s*([-*+]|\d+[.)])\s+(.*)$/.exec(line))) {
      flush();
      const kind = /\d/.test(m[1]) ? 'ol' : 'ul';
      if (list !== kind) { closeList(); out.push(`<${kind}>`); list = kind; }
      out.push(`<li>${inlineMd(m[2].replace(/^\[[ xX]\]\s*/, s => (/x/i.test(s) ? '☑ ' : '☐ ')))}</li>`);
      continue;
    }
    if ((m = /^>\s?(.*)$/.exec(line))) { flush(); closeList(); out.push(`<blockquote><p>${inlineMd(m[1])}</p></blockquote>`); continue; }
    closeList();
    para.push(line);
  }
  if (code) out.push(`<p>${code.map(esc).join('<br>')}</p>`);
  flush(); closeList();
  return out.join('') || '<p><br></p>';
}

// ---------------------------------------------------------------- measuring the laid-out paper
const PX_PER_PT = 96 / 72;
const parseColor = value => {
  const m = /rgba?\(([^)]+)\)/.exec(value || '');
  if (!m) return null;
  const [r, g, b, a = 1] = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
  return a === 0 ? null : { r: r / 255, g: g / 255, b: b / 255, a };
};
const firstFamily = value => {
  for (const part of String(value).split(',')) {
    const name = part.trim().replace(/^['"]|['"]$/g, '');
    if (DOC_FONTS.includes(name)) return name;
  }
  return 'Liberation Sans';
};
const isBlock = el => /^(P|H1|H2|H3|LI|BLOCKQUOTE|UL|OL|DIV|TD|TH|TR|TABLE|TBODY|THEAD|TFOOT)$/.test(el.tagName) || el.classList?.contains('doc-paper');

/** Builds the off-screen copy of the paper used for measuring and pagination. */
function makeMeasureHost(html, settings) {
  const host = document.createElement('div');
  host.className = 'doc-paper doc-measure';
  host.setAttribute('aria-hidden', 'true');
  stylePaper(host, settings);
  Object.assign(host.style, { position: 'fixed', left: '-30000px', top: '0', visibility: 'hidden', pointerEvents: 'none', minHeight: '0', boxShadow: 'none', zoom: '1', transform: 'none' });
  host.innerHTML = html;
  setDirections(host);
  document.body.append(host);
  return host;
}

async function ready(host) {
  const wanted = new Set();
  const walker = document.createTreeWalker(host, NodeFilter.SHOW_ELEMENT);
  for (let el = host; el; el = walker.nextNode()) {
    const cs = getComputedStyle(el);
    const fam = firstFamily(cs.fontFamily);
    wanted.add(`${cs.fontStyle === 'italic' ? 'italic ' : ''}${Number(cs.fontWeight) >= 600 ? 700 : 400} 12px "${fam}"`);
  }
  await Promise.all([...wanted].map(f => document.fonts.load(f).catch(() => {})));
  await Promise.all([...host.querySelectorAll('img')].map(img => img.decode?.().catch(() => {})));
  await document.fonts.ready;
}

const metricCanvas = typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null;
const ascentCache = new Map();
function ascentOf(family, bold, italic, sizePx) {
  const key = family + bold + italic;
  let per = ascentCache.get(key);
  if (per === undefined) {
    metricCanvas.font = `${italic ? 'italic ' : ''}${bold ? 700 : 400} 100px "${family}"`;
    const m = metricCanvas.measureText('Hg');
    per = (m.fontBoundingBoxAscent ?? 80) / 100;
    ascentCache.set(key, per);
  }
  return per * sizePx;
}

// One letter's box, without the empty box Safari adds where the text direction changes.
const letterBox = range => [...range.getClientRects()].find(r => r.width > 0) || range.getBoundingClientRect();
/**
 * Lays the paper out and returns everything to draw, in points from the paper's top-left:
 * { words, boxes, images, rules, links, markers, bands, breaks }.
 */
function measure(host) {
  const origin = host.getBoundingClientRect();
  const k = origin.width / parseFloat(host.style.width) || PX_PER_PT; // px per pt
  const P = (x, y) => [(x - origin.left) / k, (y - origin.top) / k];
  const styleCache = new Map();
  const styleFor = el => {
    let s = styleCache.get(el);
    if (s) return s;
    const cs = getComputedStyle(el);
    let underline = null, strike = null, highlight = null;
    for (let a = el; a && a !== host; a = a.parentElement) {
      const as = a === el ? cs : getComputedStyle(a);
      const line = as.textDecorationLine || '';
      if (!underline && line.includes('underline')) underline = { el: a, color: parseColor(as.textDecorationColor) || parseColor(as.color) };
      if (!strike && line.includes('line-through')) strike = { el: a, color: parseColor(as.textDecorationColor) || parseColor(as.color) };
      if (!highlight && !isBlock(a)) { const bg = parseColor(as.backgroundColor); if (bg) highlight = { el: a, color: bg }; }
      if (isBlock(a)) break;
    }
    const family = firstFamily(cs.fontFamily), bold = Number(cs.fontWeight) >= 600, italic = cs.fontStyle === 'italic';
    const sizePx = parseFloat(cs.fontSize);
    s = { family, bold, italic, size: sizePx / k, ascent: ascentOf(family, bold, italic, sizePx) / k, color: parseColor(cs.color) || { r: 0, g: 0, b: 0, a: 1 },
      underline, strike, highlight, link: el.closest('a[href]'), rtl: cs.direction === 'rtl' };
    styleCache.set(el, s);
    return s;
  };
  const words = [], images = [], rules = [], markers = [], breaks = [], rows = [];
  const range = document.createRange();
  const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
  const blockOf = el => { while (el !== host && !isBlock(el)) el = el.parentElement; return el; };
  let before = null; // Stage 1.51: the last word and its block, to keep Arabic letters joined over a style change
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent;
    if (!text.trim()) { if (text) before = null; continue; }
    const style = styleFor(node.parentElement);
    const li = node.parentElement.closest('li');
    const re = /\S+/g;
    let m;
    while ((m = re.exec(text))) {
      range.setStart(node, m.index); range.setEnd(node, m.index + m[0].length);
      // Stage 1.52: Safari also reports an empty (0 wide) box where the text direction changes. It is not part of the word.
      const all = [...range.getClientRects()].filter(r => r.width > 0 || r.height > 0), wide = all.filter(r => r.width > 0);
      const rects = wide.length ? wide : all;
      if (!rects.length) continue;
      const spaceAfter = /\s/.test(text[m.index + m[0].length] || '');
      if (style.rtl || hasRtl(m[0])) {
        // One word can have several boxes here (letters and numbers run in different directions).
        const lines = [];
        const add = (r, t) => {
          const [x, y] = P(r.left, r.top), last = lines.find(line => Math.abs(line.y - y) < 1);
          if (last) { last.t += t; last.x2 = Math.max(last.x2, x + r.width / k); last.x = Math.min(last.x, x); }
          else lines.push({ t, x, y, x2: x + r.width / k, h: r.height / k });
        };
        for (const r of rects) add(r, '');
        if (lines.length === 1) lines[0].t = m[0];
        else {
          lines.length = 0;
          for (let i = 0; i < m[0].length; i++) {
            range.setStart(node, m.index + i); range.setEnd(node, m.index + i + 1);
            add(letterBox(range), m[0][i]);
          }
        }
        const block = blockOf(node.parentElement);
        lines.forEach((line, i) => {
          const word = { t: line.t, x: line.x, y: line.y, w: line.x2 - line.x, h: line.h, s: style, space: false, rtl: true, _li: li };
          if (i === 0 && m.index === 0 && before?.block === block && Math.abs(before.word.y - word.y) < 1) { word.joinBefore = before.word.t; before.word.joinAfter = word.t; }
          words.push(word);
          before = spaceAfter ? null : { word, block };
        });
        continue;
      }
      before = null;
      if (rects.length === 1) {
        const r = rects[0], [x, y] = P(r.left, r.top);
        words.push({ t: m[0], x, y, w: r.width / k, h: r.height / k, s: style, space: spaceAfter, _li: li });
        continue;
      }
      // A word broken over lines: split it by the line each letter sits on.
      let piece = null;
      for (let i = 0; i < m[0].length; i++) {
        range.setStart(node, m.index + i); range.setEnd(node, m.index + i + 1);
        const r = letterBox(range), [x, y] = P(r.left, r.top);
        if (piece && Math.abs(piece.y - y) < 1) { piece.t += m[0][i]; piece.w = x + r.width / k - piece.x; }
        else { piece = { t: m[0][i], x, y, w: r.width / k, h: r.height / k, s: style, space: false, _li: li }; words.push(piece); }
      }
      piece.space = spaceAfter;
    }
  }
  for (const img of host.querySelectorAll('img')) {
    const r = img.getBoundingClientRect(), [x, y] = P(r.left, r.top);
    if (r.width && r.height) images.push({ el: img, x, y, w: r.width / k, h: r.height / k });
  }
  for (const hr of host.querySelectorAll('hr')) {
    const r = hr.getBoundingClientRect(), [x, y] = P(r.left, r.top);
    if (hr.classList.contains('doc-break')) breaks.push({ y, h: r.height / k });
    else rules.push({ x, y, w: r.width / k, h: Math.max(r.height / k, 0.75), color: parseColor(getComputedStyle(hr).borderTopColor) || { r: .6, g: .65, b: .68, a: 1 } });
  }
  // Table rows: cell shading and borders. A row never splits over two pages.
  for (const table of host.querySelectorAll('table')) {
    let above = null;
    for (const tr of table.rows) {
      const cells = [];
      let top = Infinity, bottom = -Infinity;
      for (const cell of tr.cells) {
        const r = cell.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        const [x, y] = P(r.left, r.top), cs = getComputedStyle(cell);
        const side = name => {
          const w = parseFloat(cs[`border${name}Width`]) || 0, st = cs[`border${name}Style`];
          return w > 0 && st !== 'none' && st !== 'hidden' ? { w: w / k, color: parseColor(cs[`border${name}Color`]) || { r: 0, g: 0, b: 0, a: 1 } } : null;
        };
        cells.push({ x, y, w: r.width / k, h: r.height / k, bg: parseColor(cs.backgroundColor), t: side('Top'), r: side('Right'), b: side('Bottom'), l: side('Left') });
        top = Math.min(top, y); bottom = Math.max(bottom, y + r.height / k);
      }
      // When a row starts a new page, it gets the line the row above had at its bottom.
      if (above) cells.forEach((c, i) => { c.tAlt = above[i]?.b || null; });
      if (cells.length) { rows.push({ y: top, h: bottom - top, cells }); above = cells; }
    }
  }
  // List bullets and numbers, placed beside the first line of each item.
  for (const li of host.querySelectorAll('li')) {
    const list = li.parentElement;
    if (!list || !/^(UL|OL)$/.test(list.tagName)) continue;
    const cs = getComputedStyle(li);
    if (cs.listStyleType === 'none') continue;
    const lr = li.getBoundingClientRect(), [lx, ly] = P(lr.left, lr.top);
    const style = styleFor(li);
    const baseline = ly + style.ascent;
    let text;
    if (list.tagName === 'OL') {
      const items = [...list.children].filter(c => c.tagName === 'LI');
      text = (Number(list.getAttribute('start')) || 1) + items.indexOf(li) + '.';
    } else {
      let depth = 0;
      for (let a = list.parentElement; a && a !== host; a = a.parentElement) if (a.tagName === 'UL' || a.tagName === 'OL') depth++;
      text = ['•', '◦', '▪'][depth % 3];
    }
    if (cs.direction === 'rtl') {
      markers.push({ t: text, left: P(lr.right, lr.top)[0] + style.size * (list.tagName === 'OL' ? 0.35 : 0.55), baseline, s: style, ol: list.tagName === 'OL' });
      continue;
    }
    markers.push({ t: text, right: lx - style.size * (list.tagName === 'OL' ? 0.35 : 0.55), baseline, s: style, ol: list.tagName === 'OL' });
  }
  return { words, images, rules, markers, breaks, rows, height: host.getBoundingClientRect().height / k };
}
/** Splits laid-out items into pages. Whole lines move; a page break starts a new page. */
function paginate(items, settings) {
  const [, pageH] = pageBox(settings);
  const top = settings.marginTop, contentH = pageH - settings.marginTop - settings.marginBottom;
  const all = [];
  for (const w of items.words) all.push({ top: w.y, bottom: w.y + w.h, kind: 'w', ref: w });
  for (const im of items.images) all.push({ top: im.y, bottom: im.y + im.h, kind: 'i', ref: im });
  for (const r of items.rules) all.push({ top: r.y, bottom: r.y + r.h, kind: 'r', ref: r });
  for (const m of items.markers) all.push({ top: m.baseline - m.s.ascent, bottom: m.baseline - m.s.ascent + m.s.size * 1.1, kind: 'm', ref: m });
  for (const b of items.breaks) all.push({ top: b.y, bottom: b.y + b.h, kind: 'b', ref: b });
  for (const r of items.rows) all.push({ top: r.y, bottom: r.y + r.h, kind: 't', ref: r });
  all.sort((a, b) => a.top - b.top || (a.kind === 't' ? -1 : b.kind === 't' ? 1 : 0));
  const bands = [];
  for (const it of all) {
    const last = bands[bands.length - 1];
    if (last && it.top < last.bottom - Math.min(2, (last.bottom - last.top) * 0.3) && it.kind !== 'b' && !last.forced) { last.bottom = Math.max(last.bottom, it.bottom); last.items.push(it); }
    else bands.push({ top: it.top, bottom: it.bottom, items: [it], forced: it.kind === 'b' });
  }
  const pages = [{ start: top, bands: [] }];
  let breakNext = false, breakAt = null;
  for (const band of bands) {
    let page = pages[pages.length - 1];
    if (band.forced) { if (!breakNext) breakAt = (band.top + band.bottom) / 2; breakNext = true; continue; }
    if (breakNext || (band.bottom - page.start > contentH + 0.5 && page.bands.length)) {
      const prevBands = page.bands;
      page = { start: band.top, bands: [], prev: prevBands.length ? prevBands[prevBands.length - 1].bottom : band.top - 6, breakAt: breakNext ? breakAt : null };
      pages.push(page);
      breakNext = false;
    }
    page.bands.push(band);
  }
  if (breakNext) pages.push({ start: Infinity, bands: [], breakAt });
  return pages.map(p => ({ ...p, offset: (Number.isFinite(p.start) ? p.start : 0) - top }));
}

/** Where each page starts on the paper (points), for the dividers on screen. */
export async function layoutPages(html, settings) {
  const host = makeMeasureHost(html, settings);
  try {
    await ready(host);
    const items = measure(host);
    fixMarkerBaselines(host, items);
    const pages = paginate(items, settings);
    return { pages: pages.map((p, i) => ({ index: i, start: i === 0 ? 0 : Number.isFinite(p.start) ? p.start : p.breakAt + 12, prev: p.prev, breakAt: p.breakAt })), height: items.height };
  } finally { host.remove(); }
}

// ---------------------------------------------------------------- writing the PDF
async function imageBytes(img) {
  const src = img.currentSrc || img.src;
  if (/^data:image\/(png|jpe?g);/i.test(src)) {
    const bytes = new Uint8Array(await (await fetch(src)).arrayBuffer());
    return { bytes, png: /^data:image\/png/i.test(src) };
  }
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth; canvas.height = img.naturalHeight;
  canvas.getContext('2d').drawImage(img, 0, 0);
  const blob = await new Promise(r => canvas.toBlob(r, 'image/png'));
  return { bytes: new Uint8Array(await blob.arrayBuffer()), png: true };
}

/**
 * Makes the PDF. Returns { bytes, pages, missing } where missing lists characters no bundled font can show.
 */
export async function makePdf(html, settings, { title = 'Document', onProgress } = {}) {
  const PDFLib = globalThis.PDFLib;
  if (!PDFLib) throw Error('The PDF library is still loading. Try again in a moment.');
  const { PDFDocument, rgb, degrees, PDFName, PDFString } = PDFLib;
  const host = makeMeasureHost(html, settings);
  try {
    await ready(host);
    const items = measure(host);
    fixMarkerBaselines(host, items);
    const pages = paginate(items, settings);
    const [pageW, pageH] = pageBox(settings);
    const doc = await PDFDocument.create();
    doc.setTitle(title); doc.setCreator('QdotPDF'); doc.setProducer('QdotPDF (qdotpdf.com)');
    const fonts = new Map();
    const fontFor = async (family, bold, italic) => {
      const style = bold && italic ? 'boldItalic' : bold ? 'bold' : italic ? 'italic' : 'regular';
      return get(fontNameFor(family, style));
    };
    const get = name => {
      if (!fonts.has(name)) fonts.set(name, embedPdfFont(doc, name));
      return fonts.get(name);
    };
    const nameOf = (family, bold, italic) => fontNameFor(family, bold && italic ? 'boldItalic' : bold ? 'bold' : italic ? 'italic' : 'regular');
    const missing = new Set();
    const imageCache = new Map();
    const pdfPages = [];
    let done = 0;
    const total = pages.reduce((n, p) => n + p.bands.length, 0) || 1;
    for (const [index, page] of pages.entries()) {
      const pdfPage = doc.addPage([pageW, pageH]);
      pdfPages.push(pdfPage);
      const Y = y => pageH - (y - page.offset);
      const bandItems = page.bands.flatMap(b => b.items);
      // 0. table cells: shading, then borders
      let firstRow = true;
      for (const it of bandItems) {
        if (it.kind !== 't') continue;
        const pageTop = firstRow && index > 0 && page.bands[0].items.includes(it);
        firstRow = false;
        if (pageTop) for (const c of it.ref.cells) if (!c.t && c.tAlt) c.t = c.tAlt;
        for (const c of it.ref.cells) {
          if (c.bg) pdfPage.drawRectangle({ x: c.x, y: Y(c.y + c.h), width: c.w, height: c.h, color: rgb(c.bg.r, c.bg.g, c.bg.b), opacity: c.bg.a });
        }
        for (const c of it.ref.cells) {
          const line = (b, x, y, w, hh) => b && pdfPage.drawRectangle({ x, y: Y(y + hh), width: w, height: hh, color: rgb(b.color.r, b.color.g, b.color.b), opacity: b.color.a });
          line(c.t, c.x, c.y, c.w, c.t?.w); line(c.b, c.x, c.y + c.h - (c.b?.w || 0), c.w, c.b?.w);
          line(c.l, c.x, c.y, c.l?.w, c.h); line(c.r, c.x + c.w - (c.r?.w || 0), c.y, c.r?.w, c.h);
        }
      }
      // 1. highlights behind the text
      const words = bandItems.filter(i => i.kind === 'w').map(i => i.ref);
      for (const [i, w] of words.entries()) {
        const next = words[i + 1];
        const joined = (key) => next && w.s[key] && next.s[key] && w.s[key].el === next.s[key].el && Math.abs(next.y - w.y) < 1 && next.x > w.x;
        w.extend = key => (joined(key) ? next.x - w.x : w.w);
        // Stage 1.51: the box of a line under, through or behind a word, up to the next word on either side.
        w.reach = key => {
          const left = next && w.s[key] && next.s[key] && w.s[key].el === next.s[key].el && Math.abs(next.y - w.y) < 1 && next.x < w.x
            && w.x - next.x - next.w < w.s.size ? Math.min(w.x, next.x + next.w) : w.x;
          return left < w.x ? { x: left, width: w.x + w.w - left } : { x: w.x, width: w.extend(key) };
        };
        if (w.s.highlight) {
          const c = w.s.highlight.color;
          pdfPage.drawRectangle({ ...w.reach('highlight'), y: Y(w.y + w.h), height: w.h, color: rgb(c.r, c.g, c.b), opacity: c.a });
        }
      }
      // 2. images and lines
      for (const it of bandItems) {
        if (it.kind === 'i') {
          const im = it.ref;
          let embedded = imageCache.get(im.el.src);
          if (!embedded) {
            const { bytes, png } = await imageBytes(im.el);
            embedded = png ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
            imageCache.set(im.el.src, embedded);
          }
          pdfPage.drawImage(embedded, { x: im.x, y: Y(im.y + im.h), width: im.w, height: im.h });
        } else if (it.kind === 'r') {
          const r = it.ref, c = r.color;
          pdfPage.drawRectangle({ x: r.x, y: Y(r.y + r.h), width: r.w, height: r.h, color: rgb(c.r, c.g, c.b) });
        }
      }
      // 3. text, bullets, underline and strike lines
      for (const it of bandItems) {
        if (it.kind === 'm') {
          const m = it.ref;
          const line = await layoutLine([{ t: m.t, name: nameOf(m.s.family, m.ol ? m.s.bold : false, false) }], get, missing, m.left !== undefined || undefined);
          let x = m.left ?? m.right - line.width * m.s.size;
          for (const p of line.pieces) { drawPiece(pdfPage, p, { x, y: Y(m.baseline), size: m.s.size, color: rgb(m.s.color.r, m.s.color.g, m.s.color.b) }); x += p.width * m.s.size; }
          continue;
        }
        if (it.kind !== 'w') continue;
        const w = it.ref, s = w.s;
        const base = Y(w.y + s.ascent), color = rgb(s.color.r, s.color.g, s.color.b);
        const text = w.t + (w.space ? ' ' : '');
        const line = await layoutLine([{ t: text, name: nameOf(s.family, s.bold, s.italic) }], get, missing, w.rtl ? s.rtl : undefined, { before: w.joinBefore, after: w.joinAfter });
        let x = w.x;
        for (const p of line.pieces) {
          drawPiece(pdfPage, p, { x, y: base, size: s.size, color, opacity: s.color.a });
          x += p.width * s.size;
        }
        if (s.underline) { const c = s.underline.color || s.color; pdfPage.drawRectangle({ ...w.reach('underline'), y: base - s.size * 0.12, height: Math.max(0.5, s.size * 0.06), color: rgb(c.r, c.g, c.b) }); }
        if (s.strike) { const c = s.strike.color || s.color; pdfPage.drawRectangle({ ...w.reach('strike'), y: base + s.size * 0.28, height: Math.max(0.5, s.size * 0.06), color: rgb(c.r, c.g, c.b) }); }
        if (++done % 400 === 0) { onProgress?.(done / total); await new Promise(r => setTimeout(r)); }
      }
      // 4. links over their words
      const linkBoxes = new Map();
      for (const w of words) {
        if (!w.s.link) continue;
        const box = linkBoxes.get(w.s.link) || [];
        const last = box[box.length - 1];
        const reach = w.reach('link'), x2 = reach.x + reach.width;
        if (last && Math.abs(last.y - w.y) < 1) { last.x = Math.min(last.x, reach.x); last.x2 = Math.max(last.x2, x2); last.h = Math.max(last.h, w.h); }
        else box.push({ x: reach.x, x2, y: w.y, h: w.h });
        linkBoxes.set(w.s.link, box);
      }
      for (const [a, boxes] of linkBoxes) {
        const href = a.getAttribute('href');
        for (const b of boxes) {
          const annot = doc.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [b.x, Y(b.y + b.h), b.x2, Y(b.y)], Border: [0, 0, 0], F: 4,
            A: doc.context.obj({ Type: 'Action', S: 'URI', URI: PDFString.of(href) }) });
          pdfPage.node.addAnnot(doc.context.register(annot));
        }
      }
      void PDFName;
    }
    // Page numbers and watermark
    if (settings.pageNumbers || (settings.watermark && settings.watermarkText?.trim())) {
      const font = await fontFor(settings.font, false, false);
      const mark = settings.watermark && settings.watermarkText?.trim().slice(0, 40);
      const markLine = mark ? await layoutLine([{ t: mark, name: nameOf(settings.font, true, false) }], get, missing) : null;
      for (const [i, p] of pdfPages.entries()) {
        if (markLine) {
          const size = Math.min(110, (Math.hypot(pageW, pageH) * 0.7) / Math.max(1, markLine.width));
          const angle = Math.atan2(pageH, pageW), tw = markLine.width * size;
          let along = -tw / 2;
          for (const piece of markLine.pieces) {
            drawPiece(p, piece, { x: pageW / 2 + Math.cos(angle) * along + Math.sin(angle) * size * 0.35, y: pageH / 2 + Math.sin(angle) * along - Math.cos(angle) * size * 0.35,
              size, color: rgb(0.55, 0.6, 0.63), opacity: 0.16, rotate: degrees(angle * 180 / Math.PI) });
            along += piece.width * size;
          }
        }
        if (settings.pageNumbers) {
          const t = `Page ${i + 1} of ${pdfPages.length}`, size = 9;
          p.drawText(t, { x: (pageW - font.widthOfTextAtSize(t, size)) / 2, y: Math.max(14, settings.marginBottom / 2 - 3), size, font, color: rgb(0.4, 0.45, 0.48) });
        }
      }
    }
    const bytes = await doc.save();
    return { bytes, pages: pdfPages.length, missing: [...missing] };
  } finally { host.remove(); }
}

function fixMarkerBaselines(host, items) {
  const byLi = new Map();
  for (const w of items.words) if (w._li && !byLi.has(w._li)) byLi.set(w._li, w);
  const lis = [...host.querySelectorAll('li')].filter(li => /^(UL|OL)$/.test(li.parentElement?.tagName) && getComputedStyle(li).listStyleType !== 'none');
  lis.forEach((li, i) => {
    const m = items.markers[i], w = byLi.get(li);
    if (m && w) m.baseline = w.y + w.s.ascent;
  });
}

/** Counts words in the document (for the status bar). */
export const countWords = text => (text.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || []).length;
