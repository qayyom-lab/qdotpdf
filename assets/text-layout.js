// Stage 1.51: right-to-left writing (Arabic, also Hebrew) in saved PDFs.
// A PDF stores letters at fixed places and knows nothing about reading direction, so every line is put into
// its visual order here (Unicode bidirectional algorithm, bidi-js), Arabic letters are joined and placed by
// the font itself (fontkit), and the result is written letter by letter. Lines without right-to-left
// letters take the same path as before.
import bidiFactory from './vendor/bidi.min.mjs';
import { arabicFontName, embedPdfFont, fallbackFontName, fontCanShow, splitByFont } from './font-catalog.js?v=stage-1-51b';

const RTL = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/;
const ARABIC = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFC]/;
const RTL_LETTER = /[\u05D0-\u05F2\u0620-\u064A\u066E-\u06D3\u06D5\u06EE\u06EF\u06FA-\u06FF\u0750-\u077F\u08A0-\u08C9\uFB1D-\uFDFF\uFE70-\uFEFC]/;
const MARK = /\p{M}/u;
const JOINER = /[\u200C\u200D]/;
const DIRECTION_SIGN = /[\u200E\u200F\u061C\u202A-\u202E\u2066-\u2069]/;
let bidi;

export const hasRtl = text => RTL.test(text || '');
/** True when the line reads from right to left: its first letter decides, as in browsers and Word. */
export function isRtlLine(text) {
  const first = /\p{L}/u.exec(text || '');
  return Boolean(first) && RTL.test(first[0]);
}
/** Puts pieces of a line that were found from left to right on a page into reading order. */
export function readingOrder(parts, textOf) {
  let right = 0, left = 0;
  for (const part of parts) for (const char of textOf(part)) {
    if (RTL_LETTER.test(char)) right++; else if (/\p{L}/u.test(char)) left++;
  }
  if (!right) return parts;
  const base = right >= left;
  // Neighbours that read the other way keep their own order inside the line.
  const groups = [];
  for (const part of parts) {
    const text = textOf(part), rtl = RTL_LETTER.test(text) || (base && !/[\p{L}\p{N}]/u.test(text));
    const last = groups[groups.length - 1];
    if (last && last.rtl === rtl) last.parts.push(part); else groups.push({ rtl, parts: [part] });
  }
  for (const group of groups) if (group.rtl) group.parts.reverse();
  if (base) groups.reverse();
  return groups.flatMap(group => group.parts);
}

/** Letters of one stretch (Arabic numbers run from left to right), joined and placed by the font, in points at size 1. */
function shape(text, font, direction, before, after) {
  const real = font.embedder?.font;
  if (!real?.layout) return null;
  // A colour or bold change inside a word must not break the joining: a hidden joiner stands in for the neighbour.
  const source = (before ? '\u200D' : '') + text + (after ? '\u200D' : '');
  const run = real.layout(source, undefined, ARABIC.test(text) ? 'arab' : 'hebr', undefined, direction);
  const em = real.unitsPerEm, glyphs = [];
  let width = 0;
  run.glyphs.forEach((glyph, i) => {
    if (glyph.codePoints.length && glyph.codePoints.every(code => code === 0x200C || code === 0x200D)) return;
    const place = run.positions[i];
    glyphs.push({ glyph, x: width + place.xOffset / em, y: place.yOffset / em });
    width += place.xAdvance / em;
  });
  return { glyphs, width };
}

/**
 * Lays out one line. parts: [{ t, name, ...anything }] in typing order; get(name) returns the embedded font.
 * baseRtl sets the line's direction (by default its first letter decides); around.before and around.after are text
 * touching the line, so an Arabic word split over two calls stays joined.
 * Returns { pieces: [{ t, font, part, width, glyphs? }], width, rtl } in the order they stand on the page,
 * with widths at size 1.
 */
export async function layoutLine(parts, get, missing, baseRtl, around = {}) {
  const text = parts.map(part => part.t).join('');
  const pieces = [];
  if (!hasRtl(text) && !baseRtl || !text) {
    for (const part of parts) {
      for (const piece of await splitByFont(part.t, await get(part.name), () => get(fallbackFontName(part.name)).catch(() => null), missing)) {
        pieces.push({ t: piece.t, font: piece.font, part });
      }
    }
    return finish(pieces, false);
  }
  bidi ??= bidiFactory();
  const { levels, paragraphs } = bidi.getEmbeddingLevels(text, baseRtl === undefined ? 'auto' : baseRtl ? 'rtl' : 'ltr');
  const runs = [];
  let at = 0;
  for (const part of parts) {
    const own = await get(part.name);
    let last;
    for (const char of part.t) {
      const level = levels[at], index = at;
      at += char.length;
      if (DIRECTION_SIGN.test(char)) continue;
      let font = own, shown = char;
      if ((MARK.test(char) || JOINER.test(char)) && last) font = last;
      else if (JOINER.test(char)) continue;
      else if (ARABIC.test(char)) {
        font = await get(arabicFontName(part.name));
        if (!fontCanShow(font, char)) font = await get(fallbackFontName(part.name));
      } else if (!fontCanShow(own, char)) font = await get(fallbackFontName(part.name)).catch(() => own);
      if (!JOINER.test(char) && !fontCanShow(font, char)) { missing?.add(char); font = own; shown = '?'; }
      last = font;
      if (level & 1) shown = bidi.getMirroredCharacter(shown) || shown;
      const run = runs[runs.length - 1];
      if (run && run.level === level && run.part === part && run.font === font) run.t += shown;
      else runs.push({ t: shown, level, part, font, start: index });
      runs[runs.length - 1].end = at;
    }
  }
  // Which stretches continue the same word of the one before or after.
  const outside = text => text && { t: text };
  const joins = (a, b) => a && b && (a.level ?? b.level) === (b.level ?? a.level) && RTL_LETTER.test(a.t.replace(/\p{M}+$/u, '').slice(-1)) && RTL_LETTER.test(b.t[0]) && ARABIC.test(a.t) && ARABIC.test(b.t);
  runs.forEach((run, i) => {
    const piece = { font: run.font, part: run.part, level: run.level, t: run.t };
    if (run.level & 1) {
      if (RTL_LETTER.test(run.t)) Object.assign(piece, shape(run.t, run.font, 'rtl', joins(runs[i - 1] || outside(around.before), run), joins(run, runs[i + 1] || outside(around.after))) || {});
      if (!piece.glyphs) piece.t = [...run.t].reverse().join('');
    } else if (ARABIC.test(run.t)) Object.assign(piece, shape(run.t, run.font, 'ltr') || {});
    pieces.push(piece);
  });
  // Rule L2: from the highest level down to the lowest odd one, turn each stretch round.
  const top = Math.max(0, ...pieces.map(piece => piece.level));
  for (let level = top; level > 0; level--) {
    for (let i = 0; i < pieces.length; i++) {
      if (pieces[i].level < level) continue;
      let end = i;
      while (end + 1 < pieces.length && pieces[end + 1].level >= level) end++;
      pieces.splice(i, end - i + 1, ...pieces.slice(i, end + 1).reverse());
      i = end;
    }
  }
  return finish(pieces, Boolean((paragraphs[0]?.level ?? 0) & 1));
}
function finish(pieces, rtl) {
  let width = 0;
  for (const piece of pieces) {
    piece.width ??= piece.font.widthOfTextAtSize(piece.t, 1);
    width += piece.width;
  }
  return { pieces, width, rtl };
}

/** Writes one piece on a page; x and y are where its left end stands on the baseline. */
export function drawPiece(page, piece, { x, y, size, color, rotate, opacity }) {
  if (!piece.glyphs) {
    page.drawText(piece.t, { x, y, size, font: piece.font, color, rotate, opacity });
    return;
  }
  const { PDFOperator, PDFHexString, PDFNumber, pushGraphicsState, popGraphicsState, beginText, endText, setFillingColor,
    setFontAndSize, setTextMatrix, setTextRise, setGraphicsState, concatTransformationMatrix, drawObject } = globalThis.PDFLib;
  const { font, glyphs } = piece, embedder = font.embedder, context = page.doc.context;
  // Joined letters overlap a little. When they are see-through they are drawn as one picture, so the overlaps do not show darker.
  const faint = opacity !== undefined && opacity < 1;
  let key = 'F1';
  if (!faint) {
    const before = page.font, beforeKey = page.fontKey;
    page.setFont(font);
    key = page.fontKey;
    page.font = before; page.fontKey = beforeKey;
  }
  const turn = (rotate?.angle || 0) * Math.PI / 180, cos = Math.cos(turn), sin = Math.sin(turn);
  const operators = faint ? [] : [pushGraphicsState()];
  operators.push(beginText(), setFillingColor(color), setFontAndSize(key, size), faint ? setTextMatrix(1, 0, 0, 1, 0, 0) : setTextMatrix(cos, sin, -sin, cos, x, y));
  let pen = 0, rise = 0, list = context.obj([]);
  const show = () => { if (list.size()) operators.push(PDFOperator.of('TJ', [list])); list = context.obj([]); };
  for (const { glyph, x: gx, y: gy } of glyphs) {
    const id = embedder.subset.includeGlyph(glyph);
    // PDF readers turn right-to-left text round letter by letter when it is copied or searched, so the letters
    // of a joined shape (such as lam-alef) are listed in the order they are seen.
    embedder.glyphs[id - 1] = piece.level & 1 && glyph.codePoints.length > 1
      ? Object.create(glyph, { codePoints: { value: [...glyph.codePoints].reverse() } }) : glyph;
    embedder.glyphIdMap.set(glyph.id, id);
    if (Math.abs(gy - rise) > 1e-4) { show(); operators.push(setTextRise(gy * size)); rise = gy; }
    if (Math.abs(gx - pen) > 1e-4) list.push(PDFNumber.of(Math.round((pen - gx) * 100000) / 100));
    list.push(PDFHexString.of(id.toString(16).toUpperCase().padStart(4, '0')));
    pen = gx + glyph.advanceWidth * embedder.scale / 1000;
  }
  show();
  embedder.glyphCache.invalidate();
  font.modified = true;
  operators.push(endText());
  if (!faint) { page.pushOperators(...operators, popGraphicsState()); return; }
  const group = context.formXObject(operators, { BBox: context.obj([-size, -size * 1.5, piece.width * size + size, size * 2]),
    Group: context.obj({ S: 'Transparency' }), Resources: context.obj({ Font: { F1: font.ref } }) });
  page.pushOperators(pushGraphicsState(), setGraphicsState(page.node.newExtGState('GS', context.obj({ Type: 'ExtGState', ca: opacity }))),
    concatTransformationMatrix(cos, sin, -sin, cos, x, y), drawObject(page.node.newXObject('Words', context.register(group))), popGraphicsState());
}

/** Lays out and draws one line of a single font; returns its width. */
export async function drawLine(document, page, fonts, name, text, { x, y, size, rotate, ...look }) {
  const get = async key => { if (!fonts.has(key)) fonts.set(key, await embedPdfFont(document, key)); return fonts.get(key); };
  const line = await layoutLine([{ t: text, name }], get);
  const turn = (rotate?.angle || 0) * Math.PI / 180;
  let along = 0;
  for (const piece of line.pieces) {
    drawPiece(page, piece, { x: x + along * Math.cos(turn), y: y + along * Math.sin(turn), size, rotate, ...look });
    along += piece.width * size;
  }
  return along;
}
