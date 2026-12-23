// Stage 1.45: bold, italic, underline, strikethrough and colour on only the selected letters of a text box.
// A text object keeps its whole-box style (fontStyle, underline, strike, color) as before. Letters that differ
// from it are listed in mark.spans: [{ t: 'text', b, i, u, s, c }], holding only what differs from the box.
// The spans always add up to mark.text; if they do not, they are ignored and the box style is used.
import { flagsOf, styleOf } from './format-toggles.js';
import { fontNameFor } from './font-catalog.js?v=stage-1-51b';

const FLAGS = ['b', 'i', 'u', 's'];
const sameColor = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length
  && a.every((value, i) => Math.abs(value - b[i]) < 1 / 512);
const sameStyle = (a, b) => FLAGS.every(key => a[key] === b[key]) && sameColor(a.c, b.c);

/** The whole-box style of a text object, in the short form used by the spans. */
export function boxOf(mark) {
  const flags = flagsOf(mark);
  return { b: flags.bold, i: flags.italic, u: flags.underline, s: flags.strike, c: mark.color || [0, 0, 0] };
}
export const hasSpans = mark => mark?.type === 'text' && Array.isArray(mark.spans) && mark.spans.length > 0
  && mark.spans.map(span => span.t).join('') === String(mark.text ?? '');

/** Every piece of the text with its full style (box style plus the piece's own changes). */
export function segments(mark) {
  const box = boxOf(mark);
  if (!hasSpans(mark)) return [{ t: String(mark.text ?? ''), ...box }];
  return mark.spans.filter(span => span.t).map(span => {
    const seg = { t: span.t };
    for (const key of FLAGS) seg[key] = span[key] ?? box[key];
    seg.c = Array.isArray(span.c) ? span.c : box.c;
    return seg;
  });
}
/** Joins neighbours that look the same and drops empty pieces. */
export function tidy(segs) {
  const out = [];
  for (const seg of segs) {
    if (!seg.t) continue;
    const last = out[out.length - 1];
    if (last && sameStyle(last, seg)) last.t += seg.t;
    else out.push({ ...seg });
  }
  return out;
}
/** The spans to store for these pieces, measured against the object's box style. Undefined when all match the box. */
export function compact(segs, mark) {
  const box = boxOf(mark);
  const spans = [];
  let differs = false;
  for (const seg of tidy(segs)) {
    const span = { t: seg.t };
    for (const key of FLAGS) if (Boolean(seg[key]) !== Boolean(box[key])) span[key] = Boolean(seg[key]);
    if (!sameColor(seg.c, box.c)) span.c = seg.c.slice();
    if (Object.keys(span).length > 1) differs = true;
    const last = spans[spans.length - 1];
    if (last && FLAGS.every(key => last[key] === span[key]) && sameColor(last.c ?? box.c, span.c ?? box.c)) last.t += span.t;
    else spans.push(span);
  }
  return differs ? spans : undefined;
}
/** Splits the pieces into lines, for drawing and measuring. */
export function segmentLines(mark) {
  const lines = [[]];
  for (const seg of segments(mark)) {
    const parts = seg.t.split(/\r?\n/);
    parts.forEach((part, index) => {
      if (index) lines.push([]);
      if (part) lines[lines.length - 1].push({ ...seg, t: part });
    });
  }
  return lines;
}
export const pieceFont = (mark, seg) => fontNameFor(mark.fontFamily || 'Helvetica', styleOf({ bold: seg.b, italic: seg.i }));

/** Cuts the pieces at a character offset so that a range can be styled on its own. */
function cut(segs, at) {
  const out = [];
  let pos = 0;
  for (const seg of segs) {
    const end = pos + seg.t.length;
    if (at > pos && at < end) out.push({ ...seg, t: seg.t.slice(0, at - pos) }, { ...seg, t: seg.t.slice(at - pos) });
    else out.push(seg);
    pos = end;
  }
  return out;
}
/** Applies a style change (b, i, u, s or c) to the letters from start to end. */
export function applyRange(segs, start, end, patch) {
  let pos = 0;
  const out = cut(cut(segs, start), end).map(seg => {
    const from = pos;
    pos += seg.t.length;
    return from >= start && pos <= end ? { ...seg, ...patch } : seg;
  });
  return tidy(out);
}
/** Puts text in at a range (replacing what was there). New letters take the style of the letter before them. */
export function insertText(segs, start, end, text, fallback) {
  const before = [], after = [];
  let pos = 0, style;
  for (const seg of segs) {
    const from = pos, to = pos + seg.t.length;
    pos = to;
    if (from < start) { before.push({ ...seg, t: seg.t.slice(0, Math.min(seg.t.length, start - from)) }); style = seg; }
    if (to > end) after.push({ ...seg, t: seg.t.slice(Math.max(0, end - from)) });
  }
  style = style || segs.find(seg => seg.t) || fallback;
  return tidy([...before, { ...fallback, ...style, t: text }, ...after]);
}
/** What the letters in a range share: true only when every letter has it. */
export function rangeStyle(segs, start, end) {
  let pos = 0;
  const picked = [];
  for (const seg of segs) {
    const from = pos, to = pos + seg.t.length;
    pos = to;
    if (to > start && from < end) picked.push(seg);
  }
  if (!picked.length) return undefined;
  const result = { c: picked[0].c };
  for (const key of FLAGS) result[key] = picked.every(seg => seg[key]);
  return result;
}
/** After the text changed somewhere else (for example in Properties), keep the styles of the parts that did not change. */
export function retext(mark, text) {
  if (!hasSpans(mark)) return undefined;
  const old = String(mark.text ?? '');
  let head = 0;
  while (head < old.length && head < text.length && old[head] === text[head]) head++;
  let tail = 0;
  while (tail < old.length - head && tail < text.length - head && old[old.length - 1 - tail] === text[text.length - 1 - tail]) tail++;
  const segs = insertText(segments(mark), head, old.length - tail, text.slice(head, text.length - tail), boxOf(mark));
  return compact(segs, { ...mark, text });
}
/**
 * When the whole box changes (style, colour or text), the letters follow it: a change to the box's bold,
 * italic, underline, strikethrough or colour clears that one setting from the letters, as in Word when all
 * the text is selected. Other settings of the letters stay.
 */
export function followBox(previous, next) {
  if (next?.type !== 'text' || !hasSpans(previous) || next.spans !== previous.spans) return next;
  const before = boxOf(previous), after = boxOf(next);
  const changed = FLAGS.filter(key => before[key] !== after[key]);
  const colour = !sameColor(before.c, after.c);
  const spans = previous.spans.map(span => {
    const copy = { ...span };
    for (const key of changed) delete copy[key];
    if (colour) delete copy.c;
    return copy;
  });
  // The letters' own changes are read against the new box, so a cleared setting now follows the box.
  const candidate = { ...next, text: previous.text, spans };
  const text = String(next.text ?? '');
  const stored = text === String(previous.text ?? '') ? compact(segments(candidate), next) : retext(candidate, text);
  const result = { ...next };
  if (stored) result.spans = stored; else delete result.spans;
  return result;
}
/** Moves letter styles that were stored against one box style onto another object's box style. */
export function rebase(spans, fromBox, text, toMark) {
  if (!Array.isArray(spans)) return undefined;
  return compact(segments({ type: 'text', ...fromBox, text, spans }), { ...toMark, text });
}
