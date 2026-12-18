// Stage 1.46: finds the boxes, table cells and blank lines drawn on a PDF page, so that
// "fill mode" can put typed text neatly inside them, the way people fill a printed form.
// Everything is measured in the page's own view at scale 1 (points, y going down, rotation applied).
import * as pdfjs from './vendor/pdf.min.mjs';

const { OPS } = pdfjs;
const STRAIGHT = 0.8; // a line counts as straight when it leans less than this many points
const multiply = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];

/** Reads the straight lines of one page (borders, cell edges, rules, underlines). */
export async function readLines(pdfPage, view) {
  const list = await pdfPage.getOperatorList({ annotationMode: pdfjs.AnnotationMode.DISABLE });
  const across = [], down = [], images = [];
  const IMAGES = new Set([OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject, OPS.paintImageXObjectRepeat]);
  let ctm = view.transform.slice();
  const stack = [];
  const add = (a, b) => {
    const [x1, y1] = apply(ctm, ...a), [x2, y2] = apply(ctm, ...b);
    if (Math.abs(y1 - y2) < STRAIGHT && Math.abs(x1 - x2) >= 2) across.push({ y: (y1 + y2) / 2, from: Math.min(x1, x2), to: Math.max(x1, x2) });
    else if (Math.abs(x1 - x2) < STRAIGHT && Math.abs(y1 - y2) >= 2) down.push({ x: (x1 + x2) / 2, from: Math.min(y1, y2), to: Math.max(y1, y2) });
  };
  // A path only becomes lines once we know how it is painted: every stroked edge counts, but a filled
  // area counts only when it is thin (that is how many PDFs draw borders). Large filled areas, such as
  // shading behind text, do not split a box.
  let pending = null;
  const STROKES = new Set([OPS.stroke, OPS.closeStroke, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);
  const FILLS = new Set([OPS.fill, OPS.eoFill]);
  for (let i = 0; i < list.fnArray.length; i++) {
    const fn = list.fnArray[i], args = list.argsArray[i];
    if (fn === OPS.save) stack.push(ctm);
    else if (fn === OPS.restore) ctm = stack.pop() || ctm;
    else if (fn === OPS.transform) ctm = multiply(ctm, args);
    else if (fn === OPS.paintFormXObjectBegin) { stack.push(ctm); if (Array.isArray(args?.[0])) ctm = multiply(ctm, args[0]); }
    else if (fn === OPS.paintFormXObjectEnd) ctm = stack.pop() || ctm;
    else if (IMAGES.has(fn)) {
      // Stage 1.46e: where pictures sit (a logo cell is not a box to fill in).
      const corners = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, y]) => apply(ctm, x, y));
      const xs = corners.map(c => c[0]), ys = corners.map(c => c[1]);
      images.push({ left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) });
    }
    else if (fn === OPS.constructPath) {
      const [ops, coords] = args;
      const parts = pending ??= [];
      let k = 0, start = null, at = null, part = null;
      const open = point => { part = { points: [point], closed: false }; parts.push(part); };
      for (const op of ops) {
        if (op === OPS.rectangle) {
          const [x, y, w, h] = coords.slice(k, k + 4); k += 4;
          parts.push({ points: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]], closed: true });
          start = at = [x, y]; part = null;
        } else if (op === OPS.moveTo) { start = at = [coords[k], coords[k + 1]]; k += 2; open(start); }
        else if (op === OPS.lineTo) { at = [coords[k], coords[k + 1]]; k += 2; if (!part) open(start || at); part.points.push(at); }
        else if (op === OPS.curveTo) { at = [coords[k + 4], coords[k + 5]]; k += 6; part = null; }
        else if (op === OPS.curveTo2 || op === OPS.curveTo3) { at = [coords[k + 2], coords[k + 3]]; k += 4; part = null; }
        else if (op === OPS.closePath) { if (part) part.closed = true; at = start; }
      }
    } else if (pending && (STROKES.has(fn) || FILLS.has(fn) || fn === OPS.endPath)) {
      if (fn !== OPS.endPath) {
        for (const part of pending) {
          const xs = part.points.map(p => p[0]), ys = part.points.map(p => p[1]);
          const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
          if (STROKES.has(fn)) {
            for (let c = 1; c < part.points.length; c++) add(part.points[c - 1], part.points[c]);
            if (part.closed && part.points.length > 2) add(part.points[part.points.length - 1], part.points[0]);
          } else if (w < 2.5 && h >= 2) add([Math.min(...xs) + w / 2, Math.min(...ys)], [Math.min(...xs) + w / 2, Math.max(...ys)]);
          else if (h < 2.5 && w >= 2) add([Math.min(...xs), Math.min(...ys) + h / 2], [Math.max(...xs), Math.min(...ys) + h / 2]);
        }
      }
      pending = null;
    }
  }
  return { across, down, images, width: view.width, height: view.height };
}

const covers = (line, value, slack = 1.5) => line.from - slack <= value && value <= line.to + slack;

/**
 * The box (or blank line) at a point: { kind: 'cell', left, top, right, bottom } or { kind: 'line', left, right, y }.
 * Returns null when the point is not inside anything that looks like a place to write.
 */
export function boxAt(lines, x, y) {
  let left = -Infinity, right = Infinity, top = -Infinity, bottom = Infinity;
  for (const line of lines.down) {
    if (!covers(line, y)) continue;
    if (line.x <= x && line.x > left) left = line.x;
    if (line.x >= x && line.x < right) right = line.x;
  }
  for (const line of lines.across) {
    if (!covers(line, x)) continue;
    if (line.y <= y && line.y > top) top = line.y;
    if (line.y >= y && line.y < bottom) bottom = line.y;
  }
  const width = right - left, height = bottom - top;
  if (Number.isFinite(width) && Number.isFinite(height) && width >= 10 && height >= 7 && height <= 160
    && width <= lines.width * 0.95) {
    return { kind: 'cell', left, top, right, bottom };
  }
  // A blank line to write on: a rule just below the click, at least 30 points long.
  let best = null;
  for (const line of lines.across) {
    if (!covers(line, x, 0) || line.to - line.from < 30) continue;
    const gap = line.y - y;
    if (gap >= -3 && gap <= 22 && (!best || line.y < best.y)) best = line;
  }
  return best && { kind: 'line', left: best.from, right: best.to, y: best.y };
}

/** Every cell on the page, in reading order (top to bottom, then left to right), for Tab. */
export function allCells(lines, step = 7) {
  const found = new Map();
  for (let y = step / 2; y < lines.height; y += step) {
    for (let x = step / 2; x < lines.width; x += step) {
      const box = boxAt(lines, x, y);
      if (box?.kind !== 'cell') continue;
      const key = [box.left, box.top, box.right, box.bottom].map(value => Math.round(value)).join(',');
      if (!found.has(key)) found.set(key, box);
    }
  }
  // Nested boxes (a shaded area inside a cell) keep only the inner one.
  const cells = [...found.values()].filter(box => ![...found.values()].some(other => other !== box
    && other.left >= box.left - 0.5 && other.right <= box.right + 0.5 && other.top >= box.top - 0.5 && other.bottom <= box.bottom + 0.5
    && (other.right - other.left) * (other.bottom - other.top) < (box.right - box.left) * (box.bottom - box.top) * 0.9));
  return cells.sort((a, b) => Math.abs(a.top - b.top) > 3 ? a.top - b.top : a.left - b.left);
}
