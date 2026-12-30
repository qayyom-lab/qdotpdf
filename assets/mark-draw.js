import { objectFont, isBox, isLine, markAlpha, LINE_HEIGHT } from './object-editor.js?v=stage-1-60-turn';
import { fontsReady, lineRanges, wrappedLines, wrappedSegments, wraps } from './text-wrap.js?v=stage-1-60-turn';
import { hasSpans, pieceFont } from './rich-text.js?v=stage-1-51b';
import { drawOriginal, isOriginal } from './text-lift.js?v=stage-1-60-turn';
import { embedBlur } from './edit-blur.js?v=stage-1-23b';
import { embedPdfFont } from './font-catalog.js?v=stage-1-51b';
import { drawPiece, layoutLine } from './text-layout.js?v=stage-1-51b';

// Stage 1.44: characters the font lacks use the fallback font. Stage 1.51: right-to-left text is put in its
// visual order and each right-to-left line stands at the right side of the text box, as on screen.

/** Writes one edit-layer object into a PDF page. Coordinates are PDF points; rotation turns about the object's origin. */
export async function drawMark(document, target, mark, fonts, getBlurSource, letters) {
  if (isOriginal(mark)) { await drawOriginal(PDFLib, document, target, mark, letters); return; } // Stage 1.50
  if (mark.type === 'link') return; // Stage 1.46: links are written as link annotations, not drawn
  if ((mark.type === 'text' || mark.type === 'stamp') && mark.textScaleX && mark.textScaleX !== 1) {
    const r = mark.rotation * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
    target.pushOperators(PDFLib.pushGraphicsState(), PDFLib.concatTransformationMatrix(
      c * mark.textScaleX, s * mark.textScaleX, -s, c, mark.x, mark.y));
    try {
      await drawMark(document, target, { ...mark, x: 0, y: 0, rotation: 0, textScaleX: 1 }, fonts);
    } finally { target.pushOperators(PDFLib.popGraphicsState()); }
    return;
  }
  const color = PDFLib.rgb(...mark.color);
  const rotate = PDFLib.degrees(mark.rotation);
  const radians = mark.rotation * Math.PI / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const at = (dx, dy) => ({ x: mark.x + dx * cos - dy * sin, y: mark.y + dx * sin + dy * cos });
  const { x, y, size } = mark;
  const alpha = markAlpha(mark);
  if (mark.type === 'text' || mark.type === 'stamp') {
    const name = objectFont(mark);
    const get = async key => { if (!fonts.has(key)) fonts.set(key, await embedPdfFont(document, key)); return fonts.get(key); };
    if (mark.type === 'stamp') {
      const line = await layoutLine([{ t: mark.text, name }], get);
      target.drawRectangle({ x, y, width: line.width * size + size * 0.6, height: size * 1.4,
        borderColor: color, borderWidth: Math.max(0.5, size * 0.07), rotate });
      let along = size * 0.3;
      for (const piece of line.pieces) {
        drawPiece(target, piece, { ...at(along, size * 0.3), size, color, rotate });
        along += piece.width * size;
      }
      return;
    }
    // Stage 1.45: letters with their own bold, italic, underline, strikethrough or colour are written piece by piece.
    if (wraps(mark)) await fontsReady(mark);
    const ranges = lineRanges(mark);
    const rows = hasSpans(mark)
      ? wrappedSegments(mark).map(line => line.map(piece => ({ t: piece.t, name: pieceFont(mark, piece), ink: PDFLib.rgb(...piece.c), u: piece.u, s: piece.s })))
      : wrappedLines(mark).map(line => line ? [{ t: line, name, ink: color, u: mark.underline, s: mark.strike }] : []);
    const lines = [];
    for (const [i, parts] of rows.entries()) lines.push(await layoutLine(parts, get, undefined, wraps(mark) && ranges[i].rtl ? true : undefined));
    const box = wraps(mark) ? mark.boxWidth : Math.max(...lines.map(line => line.width)) * size;
    for (const [index, line] of lines.entries()) {
      const row = -index * size * LINE_HEIGHT;
      let along = line.rtl ? box - line.width * size : 0;
      const strokes = [];
      for (const piece of line.pieces) {
        const width = piece.width * size;
        drawPiece(target, piece, { ...at(along, row), size, color: piece.part.ink, rotate });
        for (const [wanted, rise] of [[piece.part.u, -0.12], [piece.part.s, 0.3]]) {
          if (!wanted) continue;
          const last = strokes.find(stroke => stroke.rise === rise && stroke.part === piece.part && Math.abs(stroke.to - along) < 0.01);
          if (last) last.to = along + width; else strokes.push({ rise, part: piece.part, from: along, to: along + width });
        }
        along += width;
      }
      for (const { rise, part, from, to } of strokes) {
        target.drawLine({ start: at(from, row + rise * size), end: at(to, row + rise * size), thickness: Math.max(0.5, size / 16), color: part.ink });
      }
    }
  } else if (mark.type === 'image' || mark.type === 'signature') {
    const image = mark.png ? await document.embedPng(mark.bytes) : await document.embedJpg(mark.bytes);
    target.drawImage(image, { x, y, width: size, height: size * (mark.ratio || image.height / image.width), rotate });
  } else if (mark.type === 'blur') {
    const { canvas, view } = await getBlurSource();
    const image = await embedBlur(document, mark, canvas, view);
    target.drawImage(image, { x, y, width: mark.width, height: size, rotate });
  } else if (isBox(mark)) {
    const width = mark.width ?? size * 4;
    const filled = mark.fill !== false || mark.type === 'whiteout' || mark.type === 'highlight';
    const paint = filled ? { color, opacity: alpha }
      : { borderColor: color, borderWidth: mark.stroke ?? 1.5, borderOpacity: alpha };
    if (mark.type === 'ellipse') {
      const centre = at(width / 2, size / 2);
      target.drawEllipse({ x: centre.x, y: centre.y, xScale: width / 2, yScale: size / 2, rotate, ...paint });
    } else target.drawRectangle({ x, y, width, height: size, rotate, ...paint });
  } else if (isLine(mark)) {
    const end = at(mark.width ?? size * 8, 0);
    const stroke = { thickness: size, color, opacity: alpha, lineCap: PDFLib.LineCapStyle.Round };
    target.drawLine({ start: { x, y }, end, ...stroke });
    if (mark.type === 'arrow') {
      const head = Math.max(8, size * 4);
      for (const side of [-1, 1]) {
        const angle = radians + Math.PI + side * 28 * Math.PI / 180;
        target.drawLine({ start: end, end: { x: end.x + head * Math.cos(angle), y: end.y + head * Math.sin(angle) }, ...stroke });
      }
    }
  }
}
