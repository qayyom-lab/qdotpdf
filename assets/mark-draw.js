import { objectFont, isBox, isLine, textLines, markAlpha, LINE_HEIGHT } from './object-editor.js?v=stage-1-44';
import { hasSpans, segmentLines, pieceFont } from './rich-text.js?v=stage-1-44';
import { embedBlur } from './edit-blur.js?v=stage-1-23b';
import { embedPdfFont } from './font-catalog.js?v=stage-1-44';

/** Writes one edit-layer object into a PDF page. Coordinates are PDF points; rotation turns about the object's origin. */
export async function drawMark(document, target, mark, fonts, getBlurSource) {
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
    if (!fonts.has(name)) fonts.set(name, await embedPdfFont(document, name));
    const font = fonts.get(name);
    if (mark.type === 'stamp') {
      const width = font.widthOfTextAtSize(mark.text, size);
      target.drawRectangle({ x, y, width: width + size * 0.6, height: size * 1.4,
        borderColor: color, borderWidth: Math.max(0.5, size * 0.07), rotate });
      const start = at(size * 0.3, size * 0.3);
      target.drawText(mark.text, { x: start.x, y: start.y, size, font, color, rotate });
      return;
    }
    // Stage 1.45: letters with their own bold, italic, underline, strikethrough or colour are written piece by piece.
    if (hasSpans(mark)) {
      for (const [index, line] of segmentLines(mark).entries()) {
        let along = 0;
        for (const piece of line) {
          const name = pieceFont(mark, piece);
          if (!fonts.has(name)) fonts.set(name, await embedPdfFont(document, name));
          const pieceFontRef = fonts.get(name);
          const ink = PDFLib.rgb(...piece.c);
          const start = at(along, -index * size * LINE_HEIGHT);
          target.drawText(piece.t, { x: start.x, y: start.y, size, font: pieceFontRef, color: ink, rotate });
          const width = pieceFontRef.widthOfTextAtSize(piece.t, size);
          for (const [wanted, rise] of [[piece.u, -0.12], [piece.s, 0.3]]) {
            if (!wanted) continue;
            const row = -index * size * LINE_HEIGHT + rise * size;
            target.drawLine({ start: at(along, row), end: at(along + width, row), thickness: Math.max(0.5, size / 16), color: ink });
          }
          along += width;
        }
      }
      return;
    }
    for (const [index, line] of textLines(mark).entries()) {
      if (!line) continue;
      const start = at(0, -index * size * LINE_HEIGHT);
      target.drawText(line, { x: start.x, y: start.y, size, font, color, rotate });
      const lineWidth = font.widthOfTextAtSize(line, size);
      for (const [wanted, rise] of [[mark.underline, -0.12], [mark.strike, 0.3]]) {
        if (!wanted) continue;
        const row = -index * size * LINE_HEIGHT + rise * size;
        target.drawLine({ start: at(0, row), end: at(lineWidth, row), thickness: Math.max(0.5, size / 16), color });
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
