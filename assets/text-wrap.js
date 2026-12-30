// Text that wraps inside its box in Edit PDF. A text object may have a boxWidth (in points). Its words then wrap at that
// width, and only a line break typed with Enter is kept in mark.text. The browser's own line breaking decides where
// lines end (measured once at a fixed size, so zooming never changes them) and the page, the typing box and the
// saved PDF all use that same answer.
import { previewFontFamily } from './font-catalog.js?v=stage-1-51b';
import { hasRtl, isRtlLine } from './text-layout.js?v=stage-1-51b';
import { hasSpans, segments } from './rich-text.js?v=stage-1-51b';
import { flagsOf } from './format-toggles.js';

const EM = 100, LINE = 120;
const cache = new Map();
let sheet;

export const wraps = mark => mark?.type === 'text' && mark.boxWidth > 0;
/** The width the text shows at, in points. */
export const shownWidth = mark => wraps(mark) ? mark.boxWidth : mark.textWidth || 0;

function fontsOf(mark) {
  const { bold, italic } = flagsOf(mark), family = previewFontFamily(mark.fontFamily || 'Helvetica');
  const looks = new Set([(italic ? 'italic ' : '') + (bold ? '700 ' : '400 ')]);
  if (hasSpans(mark)) for (const seg of segments(mark)) looks.add((seg.i ? 'italic ' : '') + (seg.b ? '700 ' : '400 '));
  return [...looks].map(look => look + EM + 'px ' + family);
}
/** Waits until the fonts of a text object can be measured. */
export async function fontsReady(mark) {
  if (typeof document === 'undefined' || !document.fonts?.load) return;
  await Promise.all(fontsOf(mark).map(font => document.fonts.load(font, mark.text || 'a').catch(() => null)));
}

/** Lines of one paragraph (no line breaks inside) as [start, end] pairs. */
function measureParagraph(pieces, look, width, rtl) {
  if (!sheet) {
    sheet = document.createElement('div');
    sheet.setAttribute('aria-hidden', 'true');
    sheet.style.cssText = 'all:initial;position:absolute;left:0;top:0;visibility:hidden;pointer-events:none;contain:layout style;overflow:hidden;height:0;width:0';
  }
  if (!sheet.isConnected) document.body.append(sheet);
  const box = document.createElement('div');
  Object.assign(box.style, { position: 'absolute', left: '0', top: '0', width: width + 'px', whiteSpace: 'pre-wrap',
    overflowWrap: 'anywhere', font: look.font, lineHeight: LINE + 'px', fontKerning: 'none', direction: rtl ? 'rtl' : 'ltr' });
  const nodes = [];
  let at = 0;
  for (const piece of pieces) {
    const span = document.createElement('span');
    if (piece.b !== undefined) Object.assign(span.style, { fontWeight: piece.b ? '700' : '400', fontStyle: piece.i ? 'italic' : 'normal' });
    span.textContent = piece.t;
    box.append(span);
    nodes.push({ node: span.firstChild, from: at, to: at + piece.t.length });
    at += piece.t.length;
  }
  sheet.replaceChildren(box);
  const total = at, text = pieces.map(piece => piece.t).join('');
  const lines = [];
  if (box.getBoundingClientRect().height < 1.5 * LINE) { sheet.replaceChildren(); return [[0, total]]; }
  const top = box.getBoundingClientRect().top, range = document.createRange();
  const lineAt = index => {
    let i = index;
    if (/[\uDC00-\uDFFF]/.test(text[i]) && i > 0) i--;
    const size = /[\uD800-\uDBFF]/.test(text[i]) ? 2 : 1;
    const spot = nodes.find(item => i < item.to);
    range.setStart(spot.node, i - spot.from);
    range.setEnd(spot.node, Math.min(spot.to - spot.from, i - spot.from + size));
    const rects = range.getClientRects(), rect = rects[rects.length - 1];
    return rect ? Math.max(0, Math.round((rect.top + rect.height / 2 - top) / LINE - 0.5)) : lines.length;
  };
  let start = 0;
  while (start < total) {
    // The last letter that still stands on the line of the first one.
    const line = lineAt(start);
    let low = start, high = total - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (lineAt(middle) <= line) low = middle; else high = middle - 1;
    }
    let next = low + 1;
    if (/[\uDC00-\uDFFF]/.test(text[next] || '')) next++;
    lines.push([start, next]);
    start = next;
  }
  sheet.replaceChildren();
  return lines;
}

/** Every line of a text object: { start, end, rtl } in mark.text. Spaces where a line was broken are left out. */
export function lineRanges(mark) {
  const text = String(mark.text ?? '');
  const out = [];
  if (!wraps(mark)) {
    let from = 0;
    for (const line of text.split('\n')) {
      out.push({ start: from, end: from + line.length - (line.endsWith('\r') ? 1 : 0) });
      from += line.length + 1;
    }
    return out;
  }
  const rich = hasSpans(mark), { bold, italic } = flagsOf(mark), family = previewFontFamily(mark.fontFamily || 'Helvetica');
  const width = Math.round(mark.boxWidth / mark.size * EM * 100) / 100 + 0.5;
  const segs = rich ? segments(mark) : null;
  const key = [family, bold, italic, width, text, rich ? segs.map(seg => seg.t.length + (seg.b ? 'b' : '') + (seg.i ? 'i' : '')).join() : ''].join('\u0001');
  const known = cache.get(key);
  if (known) return known;
  const look = { font: (italic ? 'italic ' : '') + (bold ? '700 ' : '400 ') + EM + 'px ' + family };
  let from = 0;
  for (const paragraph of text.split('\n')) {
    const to = from + paragraph.length, rtl = isRtlLine(paragraph);
    if (!paragraph) out.push({ start: from, end: from });
    else {
      let pieces = [{ t: paragraph }];
      if (rich) {
        pieces = [];
        let pos = 0;
        for (const seg of segs) {
          const a = Math.max(from, pos), b = Math.min(to, pos + seg.t.length);
          if (b > a) pieces.push({ t: text.slice(a, b), b: seg.b, i: seg.i });
          pos += seg.t.length;
        }
      }
      const lines = measureParagraph(pieces, look, width, rtl);
      lines.forEach(([a, b], i) => {
        let end = from + b;
        if (i < lines.length - 1) while (end > from + a && /[ \t]/.test(text[end - 1])) end--;
        out.push({ start: from + a, end, ...(rtl ? { rtl } : {}) });
      });
    }
    from = to + 1;
  }
  // A font that is still loading is measured with a stand-in, so that answer is not kept.
  if (!document.fonts?.check || fontsOf(mark).every(font => document.fonts.check(font, text))) {
    if (cache.size > 400) cache.clear();
    cache.set(key, out);
  }
  return out;
}
export const wrappedLines = mark => lineRanges(mark).map(line => String(mark.text ?? '').slice(line.start, line.end));
/** The styled pieces of every line, for text with letters of their own style. */
export function wrappedSegments(mark) {
  const segs = segments(mark);
  return lineRanges(mark).map(line => {
    const parts = [];
    let pos = 0;
    for (const seg of segs) {
      const a = Math.max(line.start, pos), b = Math.min(line.end, pos + seg.t.length);
      if (b > a) parts.push({ ...seg, t: seg.t.slice(a - pos, b - pos) });
      pos += seg.t.length;
    }
    return parts;
  });
}
export const needsDirection = mark => wraps(mark) && hasRtl(mark.text);

const LIST = /^\s*(?:[-\u2022\u25CF\u25AA\u25E6\u2013\u2014*\u00B7]\s|\(?\d{1,3}[.)]\s|\(?[a-zA-Z][.)]\s)/;
/** Pasted text: line breaks that only end a full line of a paragraph become spaces, so the words flow again. */
export function cleanPaste(raw) {
  const text = String(raw || '').replace(/\r\n?|[\u000B\u000C\u2028\u0085]/g, '\n').replace(/\u2029/g, '\n\n').replace(/\t/g, '    ')
    .replace(/[\u00AD\u200B\u2060\uFEFF]/g, '').replace(/[\u00A0\u202F]/g, ' ').replace(/[\u0000-\u0008\u000E-\u001F]/g, '')
    .replace(/ +\n/g, '\n');
  return text.split(/(\n{2,})/).map(block => /^\n/.test(block) ? block : joinLines(block)).join('');
}
function joinLines(block) {
  const lines = block.split('\n');
  const widest = Math.max(...lines.map(line => line.trim().length));
  if (lines.length < 2 || widest < 40) return block; // short lines, such as an address, stay as they are
  let out = lines[0];
  for (let i = 1; i < lines.length; i++) {
    const before = lines[i - 1].trim(), line = lines[i].trim(), word = line.split(' ')[0] || '';
    // The line was full: its next word had no more room.
    const full = before.length + 1 + word.length > 0.88 * widest;
    if (!full || !line || LIST.test(lines[i])) out += '\n' + lines[i];
    else out = out.replace(/ +$/, '') + (/\p{L}-$/u.test(before) ? '' : ' ') + line;
  }
  return out;
}
/** The text of a paragraph found in the PDF: joined where a line was simply full. */
export function joinRuns(lines) {
  let out = '';
  lines.forEach((line, i) => {
    if (i) {
      const word = (line.text.match(/^\S+/) || [''])[0];
      const share = line.text.length ? line.width * (word.length + 1) / line.text.length : 0;
      const soft = lines[i - 1].room < share * 1.05 + 0.5 && !LIST.test(line.text);
      out = soft ? out.replace(/ +$/, '') + (/\p{L}-$/u.test(out) ? '' : ' ') : out + '\n';
    }
    out += line.text || ' ';
  });
  return out;
}
