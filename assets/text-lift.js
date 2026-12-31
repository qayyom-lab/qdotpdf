// Stage 1.50: moves text that is already in the PDF without retyping it. The moved object keeps the PDF's own
// letters (font, colour, spacing): they are taken from the page's drawing instructions and written again in the new
// place. Only when the text, font, style or colour is changed does it become ordinary text in a bundled font.
import { captureTextInRegions } from './text-removal.js?v=stage-1-50c';

const UP = 1.15, DOWN = 0.45, SIDE = 0.4; // room around the letters, in font sizes
const number = value => String(Number(value.toFixed(6)));
const matrix = values => values.map(number).join(' ');
const lookOf = mark => JSON.stringify([mark.text, mark.fontFamily || '', mark.fontStyle || 'regular', !!mark.underline, !!mark.strike,
  (mark.color || []).map(value => Math.round(value * 255)), mark.spans?.length ? mark.spans : null, mark.opacity ?? 1]);

/** True while a moved line still looks as it did in the PDF (it may be moved, turned or scaled). */
export const isOriginal = mark => Boolean(mark.moved?.shot) && (mark.textScaleX || 1) === 1 && sameBox(mark) && lookOf(mark) === mark.moved.look;
// The box of a paragraph may grow with its letters, but a box made wider or narrower wraps the words again.
const sameBox = mark => Math.abs((mark.boxWidth || 0) / mark.size - (mark.moved.box || 0)) < 0.002;

/** A point given along and above the text's own direction, in PDF points. */
function pointAlong(origin, rotation, u, v) {
  const r = rotation * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
  return [origin.x + u * c - v * s, origin.y + u * s + v * c];
}
/** The same point seen from the text: how far along it and how far above its first baseline. */
export function alongText(origin, rotation, x, y) {
  const r = rotation * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
  return [(x - origin.x) * c + (y - origin.y) * s, -(x - origin.x) * s + (y - origin.y) * c];
}

/** Where a line, or the lines of a paragraph (top one first), sit together. */
export function measure(runs) {
  const first = runs[0], rotation = first.rotation;
  const spots = runs.map(run => ({ run, at: alongText(first, rotation, run.x, run.y) }));
  const left = Math.min(...spots.map(({ at }) => at[0]));
  const right = Math.max(...spots.map(({ at, run }) => at[0] + run.width));
  const last = Math.min(...spots.map(({ at }) => at[1]));
  const [x, y] = pointAlong(first, rotation, left, 0);
  return { x, y, rotation, size: first.size, tall: Math.max(...runs.map(run => run.size)), width: right - left, height: 1.2 * first.size - last, last };
}

/** The other lines of the paragraph a line belongs to, top one first (only the line itself when it stands alone). */
export function paragraphOf(runs, run) {
  const near = [];
  for (const other of runs) {
    if (other === run || Math.abs(other.size - run.size) > 0.08 * run.size || other.rotation !== run.rotation) continue;
    const [u, v] = alongText(run, run.rotation, other.x, other.y);
    near.push({ run: other, left: u, right: u + other.width, v });
  }
  const start = { run, left: 0, right: run.width, v: 0 };
  const found = [start];
  let step;
  for (const way of [1, -1]) {
    let edge = start;
    for (;;) {
      const next = near.filter(item => (item.v - edge.v) * way > 0.5 * run.size && Math.min(item.right, edge.right) > Math.max(item.left, edge.left))
        .sort((a, b) => (a.v - b.v) * way)[0];
      if (!next) break;
      const gap = Math.abs(next.v - edge.v);
      const lined = Math.abs(next.left - edge.left) < 2.5 * run.size || Math.abs(next.right - edge.right) < run.size
        || Math.abs(next.left + next.right - edge.left - edge.right) < run.size;
      if (gap > 1.9 * run.size || !lined || (step && Math.abs(gap - step) > 0.15 * step)) break;
      step ??= gap;
      found.push(next);
      edge = next;
    }
  }
  return found.sort((a, b) => b.v - a.v).map(item => item.run);
}

/** Picked lines in reading order: top to bottom, then along the line. */
export function inOrder(runs) {
  const spot = run => alongText(runs[0], runs[0].rotation, run.x, run.y);
  return [...runs].sort((a, b) => {
    const [au, av] = spot(a), [bu, bv] = spot(b);
    return Math.abs(av - bv) > 0.3 * Math.max(a.size, b.size) ? bv - av : au - bu;
  });
}
export const regionsOf = runs => runs.map(run => ({ x: run.x, y: run.y, width: run.width, size: run.size, rotation: run.rotation }));
const asRegion = item => ({ x: item.x, y: item.y, width: item.width, size: item.size, angle: item.rotation });
/** The letters of a moved object, read from the page they were taken from. */
export const lettersOf = (PDFLib, doc, page, moved, fontCache = new Map()) =>
  captureTextInRegions({ doc, page, regions: moved.regions.map(asRegion), fontCache }, PDFLib);

/** PDF instructions that write the letters (and their underlines) again, moved by the matrix. */
function drawing(pieces, moved, place) {
  const out = [matrix(place) + ' cm'];
  for (const p of pieces) {
    out.push('q ' + matrix(p.ctm) + ' cm', p.lineWidth, ...p.looks, p.fillSpace, p.fill, p.strokeSpace, p.stroke,
      'BT /' + p.font + ' ' + number(p.fs) + ' Tf ' + number(p.tc) + ' Tc ' + number(p.tw) + ' Tw ' + number(p.th * 100) + ' Tz '
      + number(p.rise) + ' Ts ' + (p.mode & 3) + ' Tr ' + matrix(p.tm) + ' Tm [' + p.items.join(' ') + '] TJ ET Q');
  }
  for (const rule of moved.rules || []) {
    const [ax, ay] = pointAlong(moved, moved.rotation, rule.from, rule.v), [bx, by] = pointAlong(moved, moved.rotation, rule.to, rule.v);
    out.push('q ' + rule.color.map(number).join(' ') + ' RG ' + number(rule.thick) + ' w ' + matrix([ax, ay]) + ' m ' + matrix([bx, by]) + ' l S Q');
  }
  return out.filter(Boolean).join('\n');
}
/** Matrix that takes the text from its old place to (x, y), turned and scaled about its start. */
function placing(moved, x, y, turn, scale) {
  const r = turn * Math.PI / 180, c = Math.cos(r) * scale, s = Math.sin(r) * scale;
  return [c, s, -s, c, x - moved.x * c + moved.y * s, y - moved.x * s - moved.y * c];
}

/**
 * Letters repeated on another page need the fonts and colours of the page they come from. They get names of their own
 * in the other page's resource list, so nothing already there changes. Returns the letters with those names.
 */
export function lendLetters(PDFLib, doc, home, target, pieces) {
  const from = inheritedResources(PDFLib, home.node);
  if (!from) throw Error('No fonts to lend.');
  const { PDFName, PDFDict } = PDFLib, name = text => PDFName.of(text);
  const own = (inheritedResources(PDFLib, target.node) || doc.context.obj({})).clone(doc.context);
  const lists = {};
  const lend = (kind, key) => {
    const value = from.lookup(name(kind))?.get?.(name(key));
    if (!value) return key; // a built-in name, such as DeviceRGB
    if (!lists[kind]) {
      const now = own.lookup(name(kind));
      lists[kind] = now instanceof PDFDict ? now.clone(doc.context) : doc.context.obj({});
      own.set(name(kind), lists[kind]);
    }
    const list = lists[kind], base = 'Qd' + key;
    for (let i = 0; ; i++) {
      const next = base + (i || '');
      const there = list.get(name(next));
      if (there && there !== value) continue;
      list.set(name(next), value);
      return next;
    }
  };
  const swap = (raw, pattern, kind) => raw.replace(pattern, (all, key) => all.replace('/' + key, '/' + lend(kind, key)));
  const out = pieces.map(p => ({ ...p, font: lend('Font', p.font), looks: p.looks.map(raw => swap(raw, /\/(\S+)\s+gs/, 'ExtGState')),
    fillSpace: swap(p.fillSpace, /\/(\S+)\s+cs/, 'ColorSpace'), strokeSpace: swap(p.strokeSpace, /\/(\S+)\s+CS/, 'ColorSpace'),
    fill: swap(p.fill, /\/(\S+)\s+scn/, 'Pattern'), stroke: swap(p.stroke, /\/(\S+)\s+SCN/, 'Pattern') }));
  target.node.set(name('Resources'), own);
  return out;
}

export async function drawOriginal(PDFLib, document, target, mark, letters) {
  const { moved } = mark;
  const scale = mark.size / moved.size;
  // Letters that could not be lifted as text (a scan, or a rare font type) are drawn from their picture.
  if (moved.picture || !letters?.length) {
    const image = await document.embedPng(moved.shot.bytes);
    const [x, y] = pointAlong(mark, mark.rotation, moved.shot.left * scale, (moved.shot.up - moved.shot.height) * scale);
    target.drawImage(image, { x, y, width: moved.shot.width * scale, height: moved.shot.height * scale, rotate: PDFLib.degrees(mark.rotation) });
  }
  // The hidden words of a scanned page (added by OCR) move along with their picture, so they stay searchable.
  const write = moved.picture ? (letters || []).filter(piece => (piece.mode & 3) === 3) : letters || [];
  if (!write.length) return;
  const code = drawing(write, moved.picture ? { ...moved, rules: [] } : moved, placing(moved, mark.x, mark.y, mark.rotation - moved.rotation, scale));
  target.pushOperators(PDFLib.PDFOperator.of('Q', ['q\n' + code + '\n']));
}

function inheritedResources(PDFLib, node) {
  for (let i = 0; node && i < 12; i++) {
    const value = node.lookup(PDFLib.PDFName.of('Resources'));
    if (value instanceof PDFLib.PDFDict) return value;
    node = node.lookup(PDFLib.PDFName.of('Parent'));
    if (!(node instanceof PDFLib.PDFDict)) return undefined;
  }
}
/** Draws only the letters on a clear sheet, so the screen shows exactly what the saved file will show. */
async function letterSheet(PDFLib, openPdf, page, moved, frame, scale) {
  const doc = await PDFLib.PDFDocument.create();
  const pieces = await lettersOf(PDFLib, doc, page, moved);
  if (!pieces.length) return null;
  const sheet = doc.addPage([frame.width, frame.height]);
  const resources = inheritedResources(PDFLib, page.node);
  const own = doc.context.obj({});
  if (resources) {
    const copier = PDFLib.PDFObjectCopier.for(resources.context, doc.context);
    for (const name of ['Font', 'ExtGState', 'ColorSpace', 'Pattern', 'Shading']) {
      const value = resources.lookup(PDFLib.PDFName.of(name));
      if (value) own.set(PDFLib.PDFName.of(name), copier.copy(value));
    }
  }
  sheet.node.set(PDFLib.PDFName.of('Resources'), own);
  const code = drawing(pieces, moved, placing(moved, -frame.left, frame.height - frame.up, -moved.rotation, 1));
  sheet.node.set(PDFLib.PDFName.of('Contents'), doc.context.register(doc.context.stream(code)));
  const pdf = await openPdf(await doc.save({ updateFieldAppearances: false }));
  try {
    const shown = await pdf.getPage(1);
    const canvas = newCanvas(frame, scale);
    await shown.render({ canvasContext: canvas.getContext('2d', { willReadFrequently: true }), viewport: shown.getViewport({ scale }), background: 'rgba(0,0,0,0)' }).promise;
    return canvas;
  } finally { await pdf.destroy(); }
}
function newCanvas(frame, scale) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(frame.width * scale));
  canvas.height = Math.max(1, Math.round(frame.height * scale));
  return canvas;
}
/** Turns the background colour of a picture clear, keeping the letters' own colours. */
export function clearBackground(canvas, bg) {
  const context = canvas.getContext('2d', { willReadFrequently: true });
  const image = context.getImageData(0, 0, canvas.width, canvas.height), { data } = image;
  const back = bg.map(value => value * 255);
  for (let i = 0; i < data.length; i += 4) {
    if (!data[i + 3]) continue;
    let alpha = 0;
    for (let c = 0; c < 3; c++) {
      const d = data[i + c] - back[c];
      alpha = Math.max(alpha, d > 0 ? d / Math.max(1, 255 - back[c]) : -d / Math.max(1, back[c]));
    }
    alpha = alpha < 0.06 ? 0 : Math.min(1, alpha);
    if (alpha) for (let c = 0; c < 3; c++) data[i + c] = (data[i + c] - back[c]) / alpha + back[c];
    data[i + 3] = alpha * 255;
  }
  context.putImageData(image, 0, 0);
}
/** True when the lifted letters cover the ink the page shows there (false for scans and partly unreadable fonts). */
function sameInk(page, letters, bg) {
  const { width, height } = page;
  const a = page.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, width, height).data;
  const b = letters.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, width, height).data;
  const back = bg.map(value => value * 255);
  let ink = 0, found = 0;
  for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) {
    const i = (y * width + x) * 4;
    if (!a[i + 3] || Math.abs(a[i] - back[0]) + Math.abs(a[i + 1] - back[1]) + Math.abs(a[i + 2] - back[2]) < 150) continue;
    ink++;
    if (b[i + 3] > 60 || b[i - 1] > 60 || b[i + 7] > 60 || b[i + 3 - width * 4] > 60 || b[i + 3 + width * 4] > 60) found++;
  }
  return found > 0 && found >= 0.75 * ink;
}

/**
 * Everything a moved object needs to keep its look. mark is the text object (before it moves), sheet the pdf.js page,
 * page the same page in pdf-lib, bg the colour behind the text.
 */
export async function liftText({ PDFLib, openPdf, page, sheet, mark, runs, rules, bg, pageRotation }) {
  const box = measure(runs), size = box.tall;
  const moved = { x: box.x, y: box.y, rotation: box.rotation, size: mark.size, width: box.width, height: box.height,
    regions: regionsOf(runs), rules, look: lookOf(mark), ...(mark.boxWidth ? { box: mark.boxWidth / mark.size } : {}) };
  const frame = { left: -SIDE * size, up: UP * size, width: box.width + 2 * SIDE * size, height: (UP + DOWN) * size - box.last };
  const scale = Math.min(6, Math.max(2, 60 / size), 4000 / frame.width, 4000 / frame.height);
  // The same place on the page as it is now, with everything outside the lines themselves left clear.
  const flat = sheet.getViewport({ scale, rotation: pageRotation });
  const [ax, ay] = flat.convertToViewportPoint(box.x, box.y);
  const seen = newCanvas(frame, scale);
  await sheet.render({ canvasContext: seen.getContext('2d', { willReadFrequently: true }),
    viewport: sheet.getViewport({ scale, rotation: pageRotation, offsetX: -ax - frame.left * scale, offsetY: -ay + frame.up * scale }) }).promise;
  const only = newCanvas(frame, scale), pen = only.getContext('2d', { willReadFrequently: true });
  pen.beginPath();
  for (const run of runs) {
    const [u, v] = alongText(box, box.rotation, run.x, run.y);
    pen.rect((u - 0.06 * size - frame.left) * scale, (frame.up - v - 0.95 * run.size) * scale, (run.width + 0.12 * size) * scale, 1.2 * run.size * scale);
  }
  pen.clip();
  pen.drawImage(seen, 0, 0);
  let canvas = null;
  try { canvas = await letterSheet(PDFLib, openPdf, page, moved, frame, scale); } catch { canvas = null; }
  if (!canvas || !sameInk(only, canvas, bg)) {
    clearBackground(only, bg);
    canvas = only;
    moved.picture = true;
  }
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw Error('This text could not be moved.');
  moved.shot = { bytes: new Uint8Array(await blob.arrayBuffer()), left: frame.left, up: frame.up, width: frame.width, height: frame.height };
  return moved;
}
