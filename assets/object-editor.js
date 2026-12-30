import { icon } from './icons.js?v=stage-1-60-turn';
import { blurWarning, DEFAULT_BLUR, paintBlur } from './edit-blur.js?v=stage-1-23b';
import { createFormatToggles, styleOf, flagsOf } from './format-toggles.js';
import { FONT_FAMILIES, fontLabel, fontNameFor, previewFontFamily } from './font-catalog.js?v=stage-1-51b';
import { followBox, hasSpans, retext, segments } from './rich-text.js?v=stage-1-51b';
import { isOriginal } from './text-lift.js?v=stage-1-60-turn';
import { fontsReady, lineRanges, needsDirection, shownWidth, wrappedLines, wrappedSegments, wraps } from './text-wrap.js?v=stage-1-60-turn';

// Stage 1.23: the editor toolbar listens for this and uses the same style for the next object.
// Stage 1.33: text formatting is remembered as a whole, so the next text matches this one.
const textStyleOf = mark => ({ size: mark.size, fontFamily: mark.fontFamily, fontStyle: mark.fontStyle || 'regular',
  underline: Boolean(mark.underline), strike: Boolean(mark.strike) });
function rememberStyle(type, patch) {
  const detail = { type };
  for (const key of ['color', 'fill', 'opacity', 'stroke', 'size', 'fontFamily', 'fontStyle', 'underline', 'strike']) if (key in patch) detail[key] = patch[key];
  if (Object.keys(detail).length > 1) document.dispatchEvent(new CustomEvent('qdot-style', { detail }));
}
function fillIcon(shape, filled) {
  const body = shape === 'ellipse' ? '<ellipse cx="10" cy="10" rx="7.5" ry="5.5"' : '<rect x="3" y="5" width="14" height="10" rx="1.5"';
  return '<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">' + body +
    ' fill="' + (filled ? 'currentColor' : 'none') + '" stroke="currentColor" stroke-width="1.6"/></svg>';
}
export const LINE_HEIGHT = 1.2;
// Stage 1.46: the PDF writes each line's baseline 0.95 × size below the box top and the next line 1.2 × size lower.
// A browser puts the baseline where the font's own ascent says, so this returns how far (in em) the text must move
// for the screen to match the saved file exactly, whatever font is used.
export const BASELINE = 0.95;
const baselineCache = new Map();
let metricsContext;
export function baselineShift(family, weight = '400', style = 'normal') {
  const key = style + ' ' + weight + ' 100px ' + family;
  if (baselineCache.has(key)) return baselineCache.get(key);
  metricsContext ??= document.createElement('canvas').getContext('2d');
  metricsContext.font = key;
  const metrics = metricsContext.measureText('Hg');
  const ascent = metrics.fontBoundingBoxAscent, descent = metrics.fontBoundingBoxDescent;
  if (!Number.isFinite(ascent) || !Number.isFinite(descent)) return 0;
  const shift = BASELINE - ((LINE_HEIGHT * 100 - ascent - descent) / 2 + ascent) / 100;
  // A web font that is still loading is measured with its fallback, so only keep the answer once it is ready.
  if (!document.fonts || document.fonts.check(key)) baselineCache.set(key, shift);
  return shift;
}
const BOX = new Set(['rectangle', 'highlight', 'whiteout', 'ellipse', 'blur', 'link']);
const LINE = new Set(['line', 'arrow']);
export const isBox = mark => BOX.has(mark.type);
export const isLine = mark => LINE.has(mark.type);
export const hasText = mark => mark.type === 'text' || mark.type === 'stamp';
export const textLines = wrappedLines;
export const markAlpha = mark => Math.min(1, Math.max(0.05, mark.opacity ??
  (mark.type === 'highlight' ? 0.35 : 1)));
export function objectFont(mark) {
  return fontNameFor(mark.fontFamily || 'Helvetica', mark.fontStyle || 'regular');
}
function previewFont(mark) {
  return previewFontFamily(mark.fontFamily);
}
const typeNames = {
  text: 'Text', stamp: 'Stamp', image: 'Image', signature: 'Signature', rectangle: 'Rectangle',
  highlight: 'Highlight', whiteout: 'Whiteout', blur: 'Blur', ellipse: 'Ellipse', line: 'Line', arrow: 'Arrow', link: 'Link'
};
export const markName = mark => hasText(mark)
  ? (String(mark.text ?? '').split(/\r?\n/)[0] || typeNames[mark.type]) : mark.label || typeNames[mark.type] || mark.type;
const resizeHandles = [
  ['nw', -1, -1, 'top left'], ['n', 0, -1, 'top'], ['ne', 1, -1, 'top right'],
  ['e', 1, 0, 'right'], ['se', 1, 1, 'bottom right'], ['s', 0, 1, 'bottom'],
  ['sw', -1, 1, 'bottom left'], ['w', -1, 0, 'left']
];
export const TOO_LOW = 'This text runs past the bottom of the page. Make the box wider, the letters smaller, or move it up.';
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
// Stage 1.37: position and size can be shown in inches, centimetres, millimetres or points (the PDF's own unit).
const UNITS = { in: [72, 'in', 'Inches'], cm: [72 / 2.54, 'cm', 'Centimetres'], mm: [72 / 25.4, 'mm', 'Millimetres'], pt: [1, 'pt', 'Points'] };
const UNIT_KEY = 'qdotpdf-edit-unit';
function unitName() {
  try { const saved = localStorage.getItem(UNIT_KEY); if (saved in UNITS) return saved; } catch { /* storage blocked */ }
  return 'in';
}
const unitFactor = () => document.body.hasAttribute('data-edit-refined') ? UNITS[unitName()][0] : 1;
const unitLabel = () => document.body.hasAttribute('data-edit-refined') ? UNITS[unitName()][1] : 'pt';
const toUnit = pt => Math.round(pt / unitFactor() * (unitName() === 'pt' ? 100 : 1000)) / (unitName() === 'pt' ? 100 : 1000);
// Stage 1.27: text never stretches (4 corners scale it evenly). Images and signatures keep their aspect ratio
// unless it is unlocked in Properties; then all 8 handles return. Shapes always have 8 handles.
const pictureMark = mark => mark.type === 'image' || mark.type === 'signature';
export const ratioLocked = mark => hasText(mark) || (pictureMark(mark) && !mark.ratioFree);
const CORNERS = new Set(['nw', 'ne', 'se', 'sw']);
const SIDES = new Set(['e', 'w']);
// Text wraps inside its box: the side handles set the width, the corners set the letter size.
const flows = mark => mark.type === 'text' && mark.kind !== 'signature';
export const EDGE_GAP = 18; // text stops a quarter inch before the page edge
export const NO_REPEAT = 'Repeat on pages needs a PDF with 2 or more pages';
const svgNS = 'http://www.w3.org/2000/svg';

export function createObjectEditor({ layer, panel, formatBar, header, canvas, guides, getState, commit, validateText, readImage, report, editText, deleteSelection }) {
  const imageUrls = new WeakMap();
  const context = document.createElement('canvas').getContext('2d');
  let gesture;
  function control(label, handler) {
    const item = document.createElement('button');
    item.type = 'button';
    item.textContent = label;
    item.onclick = handler;
    return item;
  }
  function imageUrl(mark) {
    if (!imageUrls.has(mark.bytes)) {
      const url = URL.createObjectURL(new Blob([mark.bytes], { type: mark.png ? 'image/png' : 'image/jpeg' }));
      imageUrls.set(mark.bytes, url);
      imageCleanup.register(mark.bytes, url);
    }
    return imageUrls.get(mark.bytes);
  }
  const imageCleanup = new FinalizationRegistry(url => URL.revokeObjectURL(url));
  const normalize = angle => ((angle + 180) % 360 + 360) % 360 - 180;
  const rgba = (mark, alpha = 1) => 'rgba(' + mark.color.map(value => Math.round(value * 255)).join(',') + ',' + alpha + ')';
  function geometry(mark) {
    const { view, page } = getState();
    const scale = view.scale * canvas.clientWidth / view.width;
    const [x, y] = screen(mark.x, mark.y);
    const angle = page.rotation - mark.rotation;
    let width = mark.size;
    let height = mark.size;
    if (mark.type === 'text' || mark.type === 'stamp') {
      const family = previewFont(mark);
      context.font = (mark.fontStyle?.includes('italic') || mark.fontStyle === 'boldItalic' ? 'italic ' : '') +
        (mark.fontStyle === 'bold' || mark.fontStyle === 'boldItalic' ? 'bold ' : '') + mark.size + 'px ' + family;
      width = shownWidth(mark) || Math.max(...textLines(mark).map(line => context.measureText(line).width));
      // Stage 1.50: moved text that keeps its own letters is as wide and tall as it was on the page.
      const own = isOriginal(mark) ? mark.size / mark.moved.size : 0;
      if (own) { width = mark.moved.width * own; height = mark.moved.height * own; }
      else if (mark.type === 'stamp') { width += mark.size * 0.6; height *= 1.4; }
      else height = mark.size * LINE_HEIGHT * textLines(mark).length;
      width *= mark.textScaleX || 1;
    } else if (mark.type === 'image' || mark.type === 'signature') {
      height *= mark.ratio || 1;
    } else if (isLine(mark)) width = mark.width ?? mark.size * 8;
    else width = mark.width ?? mark.size * 4;
    return { x, y, angle, scale, width: Math.max(1, width) * scale, height: height * scale };
  }
  function screen(x, y) {
    const { view } = getState();
    const [left, top] = view.convertToViewportPoint(x, y);
    return [left * canvas.clientWidth / view.width, top * canvas.clientHeight / view.height];
  }
  function documentPoint(x, y) {
    const { view } = getState();
    return view.convertToPdfPoint(x * view.width / canvas.clientWidth, y * view.height / canvas.clientHeight);
  }
  /** How far text may run from its start (or, with back, from its right end to the left) before the page edge, in points. */
  function room(mark, back = false) {
    const g = geometry(mark), gap = EDGE_GAP * g.scale, r = g.angle * Math.PI / 180, sign = back ? -1 : 1;
    const dir = [Math.cos(r) * sign, Math.sin(r) * sign];
    const from = back ? [g.x + g.width * Math.cos(r), g.y + g.width * Math.sin(r)] : [g.x, g.y];
    const size = [canvas.clientWidth, canvas.clientHeight];
    let far = Infinity;
    for (const axis of [0, 1]) {
      if (Math.abs(dir[axis]) < 0.02) continue;
      far = Math.min(far, ((dir[axis] > 0 ? size[axis] - gap : gap) - from[axis]) / dir[axis]);
    }
    if (!Number.isFinite(far)) far = size[0];
    return Math.max(far / g.scale / (mark.textScaleX || 1), Math.min(3 * mark.size, 60));
  }
  /** Text wider than the space up to the page edge gets a box that ends there, so its words wrap. */
  function fit(mark) {
    if (!flows(mark) || wraps(mark) || isOriginal(mark)) return mark;
    const most = room(mark);
    return shownWidth(mark) > most + 0.5 ? { ...mark, boxWidth: most } : mark;
  }
  /** True when the box runs past the bottom of the page. */
  function tooLow(mark) {
    const box = mark.type === 'text' && boxOf(mark);
    return Boolean(box) && box.bottom > canvas.clientHeight + 2;
  }
  const lookKey = mark => isOriginal(mark) ? 'pdf' : lineRanges(mark).map(line => line.start + '-' + line.end).join() + (mark.text || '');
  /** Puts the letters of a text object into its element: the PDF's own letters, or lines wrapped to the box. */
  function paintText(item, mark) {
    const key = lookKey(mark);
    if (item.dataset.look === key) return;
    item.dataset.look = key;
    item.querySelector('.moved-text, .object-text-content')?.remove();
    if (isOriginal(mark)) {
      // Stage 1.50: moved text shows the PDF's own letters. Sizes are in em, so they follow the object's size.
      const image = new Image(), { shot, size } = mark.moved;
      image.alt = '';
      image.draggable = false;
      image.className = 'moved-text';
      image.src = imageUrl({ bytes: shot.bytes, png: true });
      Object.assign(image.style, { left: shot.left / size + 'em', top: 0.95 - shot.up / size + 'em',
        width: shot.width / size + 'em', height: shot.height / size + 'em' });
      item.prepend(image);
      return;
    }
    const text = document.createElement('span');
    text.className = 'object-text-content';
    const ranges = lineRanges(mark), byLine = needsDirection(mark), rich = hasSpans(mark);
    const lines = rich ? wrappedSegments(mark) : wrappedLines(mark);
    lines.forEach((line, i) => {
      let into = text;
      if (byLine) {
        into = document.createElement('span');
        into.className = 'text-line';
        into.dir = ranges[i].rtl ? 'rtl' : 'ltr';
        text.append(into);
      } else if (i) text.append('\n');
      if (!rich) { into.append(line || (byLine ? '\u200b' : '')); return; }
      if (!line.length && byLine) into.append('\u200b');
      // Stage 1.45: every piece carries its own look, so a box-wide underline cannot leak onto other letters.
      for (const seg of line) {
        const piece = document.createElement('span');
        piece.textContent = seg.t;
        Object.assign(piece.style, {
          display: 'inline', whiteSpace: 'pre', fontWeight: seg.b ? 'bold' : 'normal', fontStyle: seg.i ? 'italic' : 'normal',
          color: 'rgb(' + seg.c.map(value => Math.round(value * 255)).join(',') + ')',
          textDecorationLine: [seg.u && 'underline', seg.s && 'line-through'].filter(Boolean).join(' ') || 'none'
        });
        into.append(piece);
      }
    });
    item.prepend(text);
  }
  function drawLine(element, mark, width, thick, scale) {
    const svg = element.querySelector('svg');
    if (!svg) return;
    const box = Math.max(thick, 12);
    svg.setAttribute('width', width);
    svg.setAttribute('height', box);
    svg.setAttribute('viewBox', '0 0 ' + width + ' ' + box);
    const mid = box / 2;
    const parts = svg.children;
    parts[0].setAttribute('d', 'M0 ' + mid + 'H' + width);
    parts[0].setAttribute('stroke-width', thick);
    const head = mark.type === 'arrow' ? Math.max(8, mark.size * 4) * scale : 0;
    const spread = 28 * Math.PI / 180;
    const a = Math.PI - spread;
    const b = Math.PI + spread;
    parts[1].setAttribute('d', head ? 'M' + (width + head * Math.cos(a)) + ' ' + (mid + head * Math.sin(a)) +
      'L' + width + ' ' + mid + 'L' + (width + head * Math.cos(b)) + ' ' + (mid + head * Math.sin(b)) : '');
    parts[1].setAttribute('stroke-width', thick);
  }
  function position(element, mark) {
    const { x, y, angle, scale, width, height } = geometry(mark);
    const line = isLine(mark);
    const boxHeight = line ? Math.max(height, 12) : height;
    const lift = mark.type === 'text' ? mark.size * scale * 0.95 : line ? boxHeight / 2 : height;
    Object.assign(element.style, {
      left: x + 'px', top: y + 'px', width: Math.max(1, width) + 'px', height: Math.max(1, boxHeight) + 'px',
      fontSize: mark.size * scale + 'px', transform: 'rotate(' + angle + 'deg) translateY(-' + lift + 'px)',
      color: line ? rgba(mark, markAlpha(mark)) : rgba(mark)
    });
    if (mark.type === 'blur') {
      const patch = element.querySelector('canvas');
      if (patch) paintBlur(patch, mark, canvas, getState().view);
    } else if (isBox(mark)) {
      const filled = mark.fill !== false || mark.type === 'whiteout' || mark.type === 'highlight';
      const alpha = markAlpha(mark);
      Object.assign(element.style, filled
        ? { background: rgba(mark, alpha), border: '0' }
        : { background: 'transparent', border: Math.max(1, (mark.stroke ?? 1.5) * scale) + 'px solid ' + rgba(mark, alpha) });
      element.style.borderRadius = mark.type === 'ellipse' ? '50%' : '0';
    }
    if (mark.type === 'text') {
      if (mark.text) paintText(element, mark);
      element.classList.toggle('slim', height < 30);
    }
    if (hasText(mark)) {
      const content = element.querySelector('.object-text-content');
      const stretch = mark.textScaleX || 1;
      if (content) {
        content.style.width = width / stretch + 'px';
        content.style.transform = stretch === 1 ? '' : 'scaleX(' + stretch + ')';
      }
    }
    // Keep corner and edge hit areas distinct even for thin marks or a page zoomed out.
    element.style.setProperty('--resize-out-x', Math.max(0, (24 - width) / 2) + 'px');
    element.style.setProperty('--resize-out-y', Math.max(0, (24 - height) / 2) + 'px');
    for (const handle of element.querySelectorAll('[data-handle]')) {
      const key = handle.dataset.handle;
      const direction = resizeHandles.find(([name]) => name === key);
      if (!direction) continue;
      const cursorAngle = Math.atan2(direction[2], direction[1]) * 180 / Math.PI + angle;
      const octant = ((Math.round(cursorAngle / 45) % 4) + 4) % 4;
      handle.style.cursor = ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'][octant];
    }
    if (line) drawLine(element, mark, Math.max(1, width), Math.max(1, height), scale);
    if (mark.text) Object.assign(element.style, {
      fontFamily: previewFont(mark),
      fontWeight: mark.fontStyle === 'bold' || mark.fontStyle === 'boldItalic' ? 'bold' : 'normal',
      fontStyle: mark.fontStyle === 'italic' || mark.fontStyle === 'boldItalic' ? 'italic' : 'normal',
      textDecoration: hasSpans(mark) ? 'none' : [mark.underline && 'underline', mark.strike && 'line-through'].filter(Boolean).join(' ') || 'none'
    });
    if (mark.type === 'text') {
      const bold = mark.fontStyle === 'bold' || mark.fontStyle === 'boldItalic';
      const italic = mark.fontStyle === 'italic' || mark.fontStyle === 'boldItalic';
      element.style.setProperty('--baseline-shift', baselineShift(previewFont(mark), bold ? '700' : '400', italic ? 'italic' : 'normal') + 'em');
    }
  }
  // Stage 1.47a: smart alignment guides (PowerPoint style). While an object is dragged, its left edge, centre and
  // right edge (and top, middle and bottom) snap to the page edges and centre, the text margins of the page,
  // other objects, and the text and drawn lines already in the PDF. Even gaps between objects are matched too.
  // Thin orange lines show what it lines up with; holding Alt moves it freely.
  const SNAP = 6; // pixels on screen
  function showGuides(x, y, extra = []) {
    guides.replaceChildren();
    guides.hidden = x === undefined && y === undefined && !extra.length;
    guides.style.setProperty('--guide-x', x === undefined ? '-10px' : x + 'px');
    guides.style.setProperty('--guide-y', y === undefined ? '-10px' : y + 'px');
    for (const item of extra) {
      const line = document.createElement('div');
      line.className = 'snap-guide ' + item.kind;
      if (item.kind === 'v') Object.assign(line.style, { left: item.at + 'px', top: item.from + 'px', height: Math.max(1, item.to - item.from) + 'px' });
      else if (item.kind === 'h') Object.assign(line.style, { top: item.at + 'px', left: item.from + 'px', width: Math.max(1, item.to - item.from) + 'px' });
      else if (item.kind === 'gap-x') Object.assign(line.style, { top: item.at + 'px', left: item.from + 'px', width: Math.max(1, item.to - item.from) + 'px' });
      else Object.assign(line.style, { left: item.at + 'px', top: item.from + 'px', height: Math.max(1, item.to - item.from) + 'px' });
      guides.append(line);
    }
  }
  const TURN_SNAP = 3; // degrees
  /** While turning: the angle next to the turn dot and, at every 45 degrees, a line along the object through its middle. */
  function showTurn(mark, angle) {
    showGuides(undefined, undefined, []);
    guides.hidden = false;
    const [cx, cy] = middle(mark), straight = angle % 45 === 0;
    if (straight) {
      const line = document.createElement('div'), length = 2 * Math.hypot(canvas.clientWidth, canvas.clientHeight);
      line.className = 'snap-guide turn';
      Object.assign(line.style, { left: cx - length / 2 + 'px', top: cy + 'px', width: length + 'px', transform: 'rotate(' + angle + 'deg)' });
      guides.append(line);
    }
    const note = document.createElement('div');
    note.className = 'turn-note' + (straight ? ' held' : '');
    note.textContent = (angle === -180 ? 180 : Math.round(angle * 10) / 10) + '\u00b0';
    guides.append(note);
    // Just outside the turn dot, away from the object, and always inside the page.
    const g = geometry(mark), r = (g.angle + 90) * Math.PI / 180, reach = (isLine(mark) ? Math.max(g.height, 12) : g.height) / 2 + 48;
    const w = note.offsetWidth, h = note.offsetHeight, x = cx + Math.cos(r) * reach, y = cy + Math.sin(r) * reach;
    Object.assign(note.style, { left: clamp(x - w / 2, 4, canvas.clientWidth - w - 4) + 'px', top: clamp(y - h / 2, 4, canvas.clientHeight - h - 4) + 'px' });
  }
  /** The upright screen box of an object, or null when it is turned (turned objects snap by their anchor only). */
  function boxOf(mark) {
    const g = geometry(mark);
    if (Math.abs(normalize(g.angle)) > 0.5) return null;
    const line = isLine(mark);
    const tall = line ? Math.max(g.height, 12) : g.height;
    const lift = mark.type === 'text' ? mark.size * g.scale * 0.95 : line ? tall / 2 : g.height;
    const top = g.y - lift;
    return { left: g.x, top, right: g.x + g.width, bottom: top + tall };
  }
  function snapTargets(marks, index) {
    const width = canvas.clientWidth, height = canvas.clientHeight;
    const xs = [], ys = [], boxes = [];
    // A small handicap makes text-box edges lose a tie to page lines, objects and baselines.
    const add = (list, at, from, to, handicap = 0) => list.push({ at, from, to, handicap });
    add(xs, 0, 0, height); add(xs, width / 2, 0, height); add(xs, width, 0, height);
    add(ys, 0, 0, width); add(ys, height / 2, 0, width); add(ys, height, 0, width);
    marks.forEach((item, i) => {
      if (i === index) return;
      const box = boxOf(item);
      if (!box) { const [x, y] = screen(item.x, item.y); add(xs, x, y - 4, y + 4); add(ys, y, x - 4, x + 4); return; }
      boxes.push(box);
      for (const x of [box.left, (box.left + box.right) / 2, box.right]) add(xs, x, box.top, box.bottom);
      for (const y of [box.top, (box.top + box.bottom) / 2, box.bottom]) add(ys, y, box.left, box.right);
    });
    const page = getState().snapTargets?.();
    if (page && page.width) {
      const k = width / page.width;
      let marginLeft = Infinity, marginRight = -Infinity;
      for (const text of page.texts) {
        const left = text.left * k, right = text.right * k, top = text.top * k, bottom = text.bottom * k;
        marginLeft = Math.min(marginLeft, left); marginRight = Math.max(marginRight, right);
        add(xs, left, top, bottom); add(xs, right, top, bottom, 1);
        if (text.base !== undefined) add(ys, text.base * k, left, right);
        add(ys, top, left, right, 2); add(ys, bottom, left, right, 2);
      }
      if (marginLeft < marginRight) { add(xs, marginLeft, 0, height); add(xs, marginRight, 0, height); }
      for (const line of page.across) add(ys, line.y * k, line.from * k, line.to * k);
      for (const line of page.down) add(xs, line.x * k, line.from * k, line.to * k);
      for (const line of page.across) { add(xs, line.from * k, line.y * k - 3, line.y * k + 3); add(xs, line.to * k, line.y * k - 3, line.y * k + 3); }
    }
    return { xs, ys, boxes };
  }
  /** Best move along one axis: the smallest shift (within SNAP) that puts an edge or centre on a target. */
  function bestShift(edges, targets) {
    let best = null;
    for (const edge of edges) for (const target of targets) {
      const shift = target.at - edge;
      const cost = Math.abs(shift) + target.handicap;
      if (Math.abs(shift) <= SNAP && (!best || cost < best.cost - 0.01)) best = { shift, at: target.at, cost };
    }
    if (!best) return null;
    best.hits = targets.filter(target => Math.abs(target.at - best.at) < 0.5);
    return best;
  }
  /** Even spacing: the object sits between two neighbours with equal gaps, or one gap further along a row. */
  function gapShift(box, boxes, horizontal) {
    const [lo, hi, a, b] = horizontal ? ['left', 'right', 'top', 'bottom'] : ['top', 'bottom', 'left', 'right'];
    const overlapping = boxes.filter(other => other[b] > box[a] && other[a] < box[b]);
    const before = overlapping.filter(other => other[hi] <= box[lo] + SNAP).sort((p, q) => q[hi] - p[hi]);
    const after = overlapping.filter(other => other[lo] >= box[hi] - SNAP).sort((p, q) => p[lo] - q[lo]);
    const options = [];
    if (before[0] && after[0]) {
      const free = after[0][lo] - before[0][hi] - (box[hi] - box[lo]);
      if (free > 0) options.push({ shift: before[0][hi] + free / 2 - box[lo], gap: free / 2, pairs: [[before[0][hi], before[0][hi] + free / 2], [after[0][lo] - free / 2, after[0][lo]]] });
    }
    if (before[0] && before[1] && before[1][hi] < before[0][lo]) {
      const gap = before[0][lo] - before[1][hi];
      options.push({ shift: before[0][hi] + gap - box[lo], gap, pairs: [[before[1][hi], before[0][lo]], [before[0][hi], before[0][hi] + gap]] });
    }
    if (after[0] && after[1] && after[0][hi] < after[1][lo]) {
      const gap = after[1][lo] - after[0][hi];
      options.push({ shift: after[0][lo] - gap - box[hi], gap, pairs: [[after[0][lo] - gap, after[0][lo]], [after[0][hi], after[1][lo]]] });
    }
    const best = options.filter(option => Math.abs(option.shift) <= SNAP).sort((p, q) => Math.abs(p.shift) - Math.abs(q.shift))[0];
    if (!best) return null;
    best.across = (Math.max(box[a], ...overlapping.map(other => other[a])) + Math.min(box[b], ...overlapping.map(other => other[b]))) / 2;
    return best;
  }
  function snap(mark, marks, index, useGrid, free) {
    if (useGrid) {
      const step = getState().gridStep || 5;
      mark.x = Math.round(mark.x / step) * step;
      mark.y = Math.round(mark.y / step) * step;
    }
    if (free) { showGuides(); return mark; }
    const point = screen(mark.x, mark.y);
    const box = boxOf(mark);
    const { xs, ys, boxes } = snapTargets(marks, index);
    const edges = box ? [[box.left, (box.left + box.right) / 2, box.right], [box.top, (box.top + box.bottom) / 2, box.bottom]]
      : [[point[0]], [point[1]]];
    let sx = bestShift(edges[0], xs), sy = bestShift(edges[1], ys);
    let gx = null, gy = null;
    if (box) {
      gx = gapShift(box, boxes, true); gy = gapShift(box, boxes, false);
      // Even gaps win when closer; when both land on the same spot, both are shown.
      const pick = (line, gap) => !gap ? [line, null] : !line ? [null, gap] : Math.abs(gap.shift - line.shift) < 0.5 ? [line, gap]
        : Math.abs(gap.shift) < Math.abs(line.shift) ? [null, gap] : [line, null];
      [sx, gx] = pick(sx, gx);
      [sy, gy] = pick(sy, gy);
    }
    const dx = sx?.shift ?? gx?.shift ?? 0, dy = sy?.shift ?? gy?.shift ?? 0;
    const extra = [];
    const moved = box && { left: box.left + dx, right: box.right + dx, top: box.top + dy, bottom: box.bottom + dy };
    const span = (hits, lo, hi) => [Math.min(lo, ...hits.map(hit => hit.from)) - 8, Math.max(hi, ...hits.map(hit => hit.to)) + 8];
    if (sx) { const [from, to] = span(sx.hits, moved ? moved.top : point[1] + dy, moved ? moved.bottom : point[1] + dy); extra.push({ kind: 'v', at: sx.at, from, to }); }
    if (sy) { const [from, to] = span(sy.hits, moved ? moved.left : point[0] + dx, moved ? moved.right : point[0] + dx); extra.push({ kind: 'h', at: sy.at, from, to }); }
    if (gx) for (const [from, to] of gx.pairs) extra.push({ kind: 'gap-x', at: gx.across + dy, from, to });
    if (gy) for (const [from, to] of gy.pairs) extra.push({ kind: 'gap-y', at: gy.across + dx, from, to });
    showGuides(undefined, undefined, extra);
    [mark.x, mark.y] = documentPoint(point[0] + dx, point[1] + dy);
    return mark;
  }
  function select(index) {
    getState().select(index);
    for (const [i, element] of [...layer.querySelectorAll('.edit-object')].entries()) {
      element.classList.toggle('object-selected', i === index);
      element.classList.toggle('object-multiselected', i !== index && !!getState().isSelected?.(i));
      element.setAttribute('aria-pressed', String(i === index || !!getState().isSelected?.(i)));
    }
    placeActions();
    renderProperties();
  }
  function syncSizeFields(mark) {
    const g = geometry(mark);
    for (const [key, value] of Object.entries({ width: g.width / g.scale, height: g.height / g.scale, font: mark.size })) {
      const input = panel.querySelector('[data-object-dimension="' + key + '"]')
        || formatBar?.querySelector('[data-object-dimension="' + key + '"]');
      if (input) input.value = input.dataset.unit ? toUnit(value) : Math.round(value * 100) / 100;
    }
  }

  function resizeObject(g, mark, dx, dy, event, useGrid) {
    const { angle, width, height, scale } = g.bounds;
    const [, sideX, sideY] = resizeHandles.find(([name]) => name === g.kind);
    const rad = angle * Math.PI / 180;
    const c = Math.cos(rad), s = Math.sin(rad);
    const rotate = (x, y) => [x * c - y * s, x * s + y * c];
    const lift = mark.type === 'text' ? mark.size * scale * 0.95 : height;
    const image = mark.type === 'image' || mark.type === 'signature';
    const typedSignature = hasText(mark) && mark.kind === 'signature';
    const lockRatio = sideX && sideY && (hasText(mark) || (image && (mark.ratioFree ? event.shiftKey : !event.shiftKey)));
    const [hx, hy] = rotate((sideX + 1) * width / 2, (sideY + 1) * height / 2 - lift);
    if (useGrid && !event.altKey) {
      const step = getState().gridStep || 5;
      const start = documentPoint(g.x + hx, g.y + hy);
      const raw = documentPoint(g.x + hx + dx, g.y + hy + dy);
      const gridRound = value => Math.round(value / step) * step;
      if (lockRatio || !sideX || !sideY) {
        // A side (or a proportional corner) travels on a single vector. Snap to
        // the nearest intersection of that vector and a grid line, rather than
        // snapping both axes and making the opposite edge drift.
        const direction = lockRatio ? rotate(width * sideX, height * sideY)
          : rotate(sideX, sideY);
        const target = documentPoint(g.x + hx + direction[0], g.y + hy + direction[1]);
        const vector = target.map((value, axis) => value - start[axis]);
        const length = Math.hypot(...vector);
        const unit = vector.map(value => value / length);
        const travel = unit.reduce((sum, value, axis) => sum + value * (raw[axis] - start[axis]), 0);
        const snappedTravel = unit.map((value, axis) => {
          if (Math.abs(value) < 1e-8) return Infinity;
          return (gridRound(start[axis] + travel * value) - start[axis]) / value;
        }).reduce((best, value) => Math.abs(value - travel) < Math.abs(best - travel) ? value : best, Infinity);
        raw.splice(0, 2, ...start.map((value, axis) => value + snappedTravel * unit[axis]));
      } else raw.splice(0, 2, ...raw.map(gridRound));
      const snapped = screen(...raw);
      dx = snapped[0] - g.x - hx;
      dy = snapped[1] - g.y - hy;
    }
    const [localX, localY] = [dx * c + dy * s, -dx * s + dy * c];
    let nextW = width + localX * sideX, nextH = height + localY * sideY;
    if (lockRatio) {
      const textLike = typedSignature || hasText(mark);
      const factor = clamp((nextW * width + nextH * height) / (width * width + height * height),
        textLike ? 1 / mark.size : scale / Math.min(width, height),
        textLike ? 500 / mark.size : Math.max(500 * scale / width, 1));
      nextW = width * factor;
      nextH = height * factor;
    } else {
      if (sideX) nextW = clamp(nextW, scale, Math.max(width, (isBox(mark) || hasText(mark) ? 2000 : 500) * scale));
      if (sideY) {
        const minSize = hasText(mark) ? height / mark.size : scale;
        const maxSize = hasText(mark) ? height * 500 / mark.size : 2000 * scale;
        nextH = clamp(nextH, minSize, Math.max(height, isBox(mark) ? 500 * scale : maxSize));
      }
    }
    const growthY = nextH / height;
    if (isBox(mark)) {
      mark.width = nextW / scale;
      mark.size = nextH / scale;
    } else if (image) {
      mark.size = nextW / scale;
      mark.ratio = nextH / nextW;
    } else if (flows(mark)) {
      const back = sideX < 0;
      if (sideY) {
        // Corners: letters and box grow together. At the page edge the box stops and the words wrap.
        let size = mark.size * growthY;
        if (!event.altKey) size = Math.max(1, Math.round(size * 2) / 2);
        const by = size / mark.size;
        mark.size = size;
        if (mark.textWidth) mark.textWidth *= by;
        if (mark.boxWidth) mark.boxWidth *= by;
        const most = room(g.mark, back);
        if (shownWidth(mark) > most) mark.boxWidth = most;
      } else {
        const stretch = mark.textScaleX || 1;
        mark.boxWidth = clamp(nextW / scale / stretch, Math.min(1.5 * mark.size, room(g.mark, back)), room(g.mark, back));
      }
      const after = geometry(mark);
      nextW = after.width;
      nextH = after.height;
      const [px, py] = rotate(back ? width - nextW : 0, (sideY < 0 ? height - nextH : 0) + mark.size * scale * 0.95 - lift);
      [mark.x, mark.y] = documentPoint(g.x + px, g.y + py);
      return;
    } else if (hasText(mark)) {
      mark.size *= growthY;
      if (g.mark.textWidth) mark.textWidth = g.mark.textWidth * growthY;
      mark.textScaleX = (g.mark.textScaleX || 1) * nextW / width / growthY;
    }
    const nextLift = mark.type === 'text' ? lift * growthY : nextH;
    const shiftX = sideX < 0 ? width - nextW : 0;
    const shiftY = (sideY < 0 ? height - nextH : 0) + nextLift - lift;
    const [x, y] = rotate(shiftX, shiftY);
    [mark.x, mark.y] = documentPoint(g.x + x, g.y + y);
  }
  function begin(event, element, index) {
    if (event.button !== 0) return;
    const state = getState();
    if (state.placing) return;
    select(index);
    const mark = state.page.marks[index];
    if (mark.locked) return;
    event.preventDefault();
    layer.querySelector('.object-actions')?.remove();
    element.focus({ preventScroll: true });
    const [x, y] = screen(mark.x, mark.y), [mx, my] = middle(mark);
    const rect = canvas.getBoundingClientRect();
    gesture = {
      index, mark, element, id: event.pointerId, x, y, bounds: geometry(mark),
      startX: event.clientX, startY: event.clientY,
      middle: [rect.left + mx, rect.top + my], kind: event.target.closest('[data-handle]')?.dataset.handle || 'move'
    };
    element.setPointerCapture(event.pointerId);
  }
  function update(event) {
    if (!gesture || event.pointerId !== gesture.id) return;
    const g = gesture;
    const { page, useGrid } = getState();
    const dx = event.clientX - g.startX;
    const dy = event.clientY - g.startY;
    if (!g.next && Math.hypot(dx, dy) < 3) return;
    const mark = { ...g.mark };
    if (g.kind === 'move') {
      [mark.x, mark.y] = documentPoint(g.x + dx, g.y + dy);
      snap(mark, page.marks, g.index, useGrid && !event.altKey, event.altKey);
    } else if (g.kind === 'resize') {
      // Lines keep their existing length-only handle.
      const { angle, width, scale } = g.bounds;
      const rad = angle * Math.PI / 180;
      mark.width = clamp((width + dx * Math.cos(rad) + dy * Math.sin(rad)) / scale, 2, 3000);
    } else if (g.kind !== 'rotate') {
      resizeObject(g, mark, dx, dy, event, useGrid);
    } else {
      const [x, y] = g.middle;
      const start = Math.atan2(g.startY - y, g.startX - x);
      const now = Math.atan2(event.clientY - y, event.clientX - x);
      const angle = g.mark.rotation - (now - start) * 180 / Math.PI;
      // The angle as people read it: 0 is straight, clockwise counts up. Every 45 degrees holds gently.
      const seen = normalize(page.rotation - angle), near = Math.round(seen / 45) * 45;
      const stop = !event.altKey && (event.shiftKey ? Math.round(seen / 15) * 15 : Math.abs(seen - near) <= TURN_SNAP ? near : Math.round(seen));
      const shown = event.altKey ? Math.round(seen * 10) / 10 : stop;
      Object.assign(mark, turnTo(g.mark, page.rotation - shown));
      showTurn(mark, normalize(shown));
    }
    g.next = mark;
    position(g.element, mark);
    if (flows(mark) && CORNERS.has(g.kind)) {
      const handle = g.element.querySelector('[data-handle="' + g.kind + '"]');
      handle.classList.add('scaling');
      handle.dataset.size = Math.round(mark.size * 10) / 10 + ' pt';
    }
    if (g.kind !== 'move' && g.kind !== 'rotate') syncSizeFields(mark);
  }
  function finish(event) {
    if (!gesture || event.pointerId !== gesture.id) return;
    const { index, next, element, mark } = gesture;
    gesture = undefined;
    showGuides();
    if (next && event.type === 'pointerup') replace(index, next);
    else {
      element.querySelector('.scaling')?.classList.remove('scaling');
      position(element, mark);
      syncSizeFields(mark);
    }
    if (next && event.type === 'pointerup' && tooLow(next)) report(TOO_LOW);
  }
  function replace(index, mark, keepProperties = false) {
    const { page } = getState();
    // Stage 1.45: a change to the whole box (style, colour or text) carries over to its single-letter styles.
    const before = page.marks[index];
    mark = followBox(before, mark);
    // Changed words, letters or sizes may need more room than the page has. Moving never changes the box.
    if (mark.type === 'text' && ['text', 'size', 'fontFamily', 'fontStyle', 'textWidth'].some(key => mark[key] !== before[key])) mark = fit(mark);
    commit(page.marks.map((item, i) => i === index ? mark : item), index, keepProperties);
  }
  function action(name) {
    const { index, page } = getState();
    const mark = page?.marks[index];
    if (!mark || (mark.locked && name !== 'lock')) return;
    if (name === 'lock') { replace(index, { ...mark, locked: !mark.locked }); return; }
    if (name === 'rotate') { replace(index, quarterTurn(mark)); return; }
    if (name === 'rotate-left') { replace(index, quarterTurn(mark, -1)); return; }
    if (name === 'repeat') { getState().repeat?.(index); return; }
    if (name === 'link') { getState().linkFor?.(index); return; }
    const marks = page.marks.slice();
    if (name === 'delete') { marks.splice(index, 1); commit(marks, -1); return; }
    if (name === 'duplicate') {
      marks.splice(index + 1, 0, { ...mark, x: mark.x + 8, y: mark.y - 8, repeat: undefined });
      commit(marks, index + 1);
      return;
    }
    const target = index + (name === 'forward' ? 1 : -1);
    if (target < 0 || target >= marks.length) return;
    [marks[index], marks[target]] = [marks[target], marks[index]];
    commit(marks, target);
  }
  // Turn an object 90° clockwise (or, with direction -1, anticlockwise) about its centre.
  /** From an object's own point to the middle of its box, on screen, when it stands at this angle. */
  function toMiddle(mark, g, degrees) {
    const line = isLine(mark), boxHeight = line ? Math.max(g.height, 12) : g.height;
    const lift = mark.type === 'text' ? mark.size * g.scale * 0.95 : line ? boxHeight / 2 : g.height;
    const r = degrees * Math.PI / 180, c = Math.cos(r), s = Math.sin(r), x = g.width / 2, y = boxHeight / 2 - lift;
    return [x * c - y * s, x * s + y * c];
  }
  /** The middle of an object on screen. */
  function middle(mark, g = geometry(mark)) {
    const [dx, dy] = toMiddle(mark, g, g.angle);
    return [g.x + dx, g.y + dy];
  }
  /** Turns an object to an angle in place: its middle stays where it is. */
  function turnTo(mark, rotation) {
    const g = geometry(mark), [cx, cy] = middle(mark, g);
    const next = { ...mark, rotation: normalize(rotation) };
    const [nx, ny] = toMiddle(mark, g, getState().page.rotation - next.rotation);
    [next.x, next.y] = documentPoint(cx - nx, cy - ny);
    return next;
  }
  const quarterTurn = (mark, direction = 1) => turnTo(mark, mark.rotation - 90 * direction);
  function placeActions() {
    layer.querySelector('.object-actions')?.remove();
    const { page, index, placing } = getState();
    const mark = page?.marks[index];
    const item = layer.children[index];
    if (!mark || !item || placing || !item.classList.contains('edit-object')) return;
    const bar = document.createElement('div');
    bar.className = 'object-actions';
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', 'Object actions');
    const last = index === page.marks.length - 1;
    for (const [name, label, glyph, disabled] of [
      ['duplicate', 'Duplicate', 'duplicate', false], ['forward', 'Bring forward', 'forward', last],
      ['backward', 'Send backward', 'backward', index === 0],
      // Stage 1.46: put the same object in the same place on other pages (logos, headers, footers).
      ...(getState().repeat ? [['repeat', mark.repeat ? 'Repeated on other pages. Click to change' : 'Repeat on pages', 'repeat', false]] : []),
      ...(getState().linkFor && !['whiteout', 'blur', 'highlight'].includes(mark.type) ? [['link', mark.type === 'link' ? 'Change link' : 'Add a link here', 'link', false]] : []),
      (document.body.hasAttribute('data-edit-refined')
        ? ['lock', mark.locked ? 'Locked. Click to unlock' : 'Lock', mark.locked ? 'lock' : 'unlock', false]
        : ['lock', mark.locked ? 'Locked. Click to unlock' : 'Click to lock', mark.locked ? 'lock' : 'unlock', false]),
      ['delete', 'Delete', 'delete', false]
    ]) {
      const button = document.createElement('button');
      button.type = 'button';
      button.title = label;
      button.setAttribute('aria-label', label);
      button.innerHTML = icon(glyph, 16);
      button.disabled = disabled || (mark.locked && name !== 'lock');
      if (name === 'delete') button.className = 'danger';
      if (name === 'lock') { button.setAttribute('aria-pressed', String(Boolean(mark.locked))); if (mark.locked) button.classList.add('active'); }
      if (name === 'repeat' && mark.repeat) button.classList.add('active');
      if (name === 'repeat' && getState().repeatOff) { button.setAttribute('aria-disabled', 'true'); button.title = NO_REPEAT; }
      button.onpointerdown = event => event.stopPropagation();
      button.onclick = event => { event.stopPropagation(); action(name); };
      bar.append(button);
    }
    layer.append(bar);
    const box = layer.getBoundingClientRect(), target = item.getBoundingClientRect();
    const w = bar.offsetWidth, h = bar.offsetHeight;
    let top = target.top - box.top - h - 10;
    if (top < 2) top = Math.min(box.height - h - 2, target.bottom - box.top + (document.body.hasAttribute('data-edit-refined') ? 38 : 10)); // clear of the rotate dot
    const left = Math.min(Math.max(2, target.left - box.left + (target.width - w) / 2), Math.max(2, box.width - w - 2));
    bar.style.left = left + 'px';
    bar.style.top = top + 'px';
  }
  function keyboard(event, index) {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const { page } = getState();
    const mark = page.marks[index];
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      select(index);
      if (event.key === 'Enter' && !mark.locked) {
        if (hasText(mark) && editText) editText(index);
        else panel.querySelector('[data-text-field], input[type="number"]')?.focus();
      }
      return;
    }
    if (mark.locked) return;
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      if (!deleteSelection?.()) action('delete');
      return;
    }
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    const [x, y] = screen(mark.x, mark.y);
    const step = geometry(mark).scale * (event.shiftKey ? 10 : 1);
    const [left, top] = documentPoint(x + (event.key === 'ArrowRight' ? step : event.key === 'ArrowLeft' ? -step : 0),
      y + (event.key === 'ArrowDown' ? step : event.key === 'ArrowUp' ? -step : 0));
    replace(index, { ...mark, x: left, y: top });
  }
  function render(keepProperties = false) {
    const { page, index } = getState();
    const restoreFocus = layer.contains(document.activeElement);
    layer.replaceChildren();
    if (!page) return;
    for (const [i, mark] of page.marks.entries()) {
      const item = document.createElement('div');
      item.className = 'edit-object ' + mark.type;
      item.classList.toggle('object-selected', i === index);
      item.classList.toggle('object-multiselected', i !== index && !!getState().isSelected?.(i));
      item.classList.toggle('object-locked', Boolean(mark.locked));
      item.classList.toggle('removed-picture', Boolean(mark.removeImage));
      item.tabIndex = 0;
      item.setAttribute('role', 'button');
      item.setAttribute('aria-pressed', String(i === index || !!getState().isSelected?.(i)));
      item.setAttribute('aria-label', markName(mark) + ' object');
      if (mark.type === 'blur') {
        const patch = document.createElement('canvas');
        patch.setAttribute('aria-hidden', 'true');
        item.append(patch);
      } else if (mark.type === 'image' || mark.type === 'signature') {
        const image = new Image();
        image.alt = '';
        image.draggable = false;
        image.src = imageUrl(mark);
        item.append(image);
      } else if (mark.type !== 'text' && mark.text) {
        const text = document.createElement('span');
        text.className = 'object-text-content';
        text.textContent = mark.text;
        item.append(text);
      } else if (isLine(mark)) {
        const svg = document.createElementNS(svgNS, 'svg');
        svg.setAttribute('aria-hidden', 'true');
        for (let part = 0; part < 2; part++) {
          const path = document.createElementNS(svgNS, 'path');
          path.setAttribute('fill', 'none');
          path.setAttribute('stroke', 'currentColor');
          path.setAttribute('stroke-linecap', 'round');
          path.setAttribute('stroke-linejoin', 'round');
          svg.append(path);
        }
        item.append(svg);
      }
      const handles = isLine(mark) ? [['Resize object', 'resize']]
        : resizeHandles.filter(([kind]) => !ratioLocked(mark) || CORNERS.has(kind) || (flows(mark) && SIDES.has(kind)))
          .map(([kind, , , name]) => [!flows(mark) ? 'Resize from ' + name : SIDES.has(kind) ? 'Box width' : 'Text size', kind]);
      for (const [label, kind] of [...handles, ['Turn. Shift: steps of 15°. Alt: any angle', 'rotate']]) {
        const handle = document.createElement('span');
        handle.dataset.handle = kind;
        handle.title = label;
        handle.setAttribute('aria-hidden', 'true');
        item.append(handle);
      }
      position(item, mark);
      item.onfocus = () => { if (getState().index !== i) select(i); };
      item.onclick = () => select(i);
      item.ondblclick = () => {
        if (!mark.locked && hasText(mark)) editText ? editText(i) : panel.querySelector('[data-text-field]')?.focus();
      };
      item.onpointerdown = event => begin(event, item, i);
      item.onpointermove = update;
      item.onpointerup = item.onpointercancel = finish;
      item.onkeydown = event => keyboard(event, i);
      layer.append(item);
    }
    placeActions();
    if (!keepProperties) renderProperties();
    if (restoreFocus) layer.children[index]?.focus({ preventScroll: true });
  }
  function renderProperties() {
    const { page, index, tool } = getState();
    panel.replaceChildren();
    formatBar.replaceChildren();
    if (header) panel.append(header);
    const mark = page?.marks[index];
    if (tool === 'blur' && mark?.type !== 'blur') panel.append(blurWarning());
    const objectList = document.body.hasAttribute('data-object-list');
    if (page?.marks.length && !objectList) {
      const choices = document.createElement('select');
      choices.className = 'object-choice';
      choices.setAttribute('aria-label', 'Select object');
      choices.add(new Option('Select an object', -1));
      page.marks.forEach((item, i) => choices.add(new Option((i + 1) + '. ' + markName(item), i)));
      choices.value = index;
      choices.onchange = () => select(Number(choices.value));
      panel.append(choices);
    }
    if (!mark) {
      const note = document.createElement('p');
      note.textContent = page?.marks.length
        ? (objectList ? 'Select an object on the page or in the Objects list above to edit it.'
          : 'Select an object on the page, or choose one from the list, to edit it.')
        : 'Nothing added to this page yet. Choose a tool above, then click or drag on the page.';
      panel.append(note);
      return;
    }
    let section = panel;
    const refined = document.body.hasAttribute('data-edit-refined');
    // Stage 1.27b: formatting and Arrange sit in the top bar; Properties keeps position and size only.
    const docked = ['Appearance', 'Arrange', 'Cosmetic Blur'];
    function group(title) {
      section = document.createElement('section');
      section.className = 'prop-group';
      const label = document.createElement('h4');
      label.textContent = title;
      section.append(label);
      if (refined && formatBar && docked.includes(title)) {
        section.classList.add('format-group');
        section.dataset.group = title.toLowerCase().replace(/\s+/g, '-');
        formatBar.append(section);
      } else panel.append(section);
      // Text is edited on the page and an image is replaced from the top bar, so their Content boxes stay hidden.
      if (refined && title === 'Content') section.hidden = true;
    }
    function grid(kind) {
      const row = document.createElement('div');
      row.className = 'pgrid ' + kind;
      section.append(row);
      return row;
    }
    function field(label, type, value, apply, limits = {}, container) {
      container ??= section;
      // Fields marked _unit show their value in the chosen unit; the apply functions still work in points.
      const { _unit: unit, ...rest } = limits;
      limits = rest;
      if (unit) {
        const factor = unitFactor();
        label = label.replace('(pt)', '(' + unitLabel() + ')');
        value = toUnit(Number(value));
        for (const key of ['min', 'max']) if (limits[key] !== undefined) limits = { ...limits, [key]: Math.round(limits[key] / factor * 1000) / 1000 };
        const applyPoints = apply;
        apply = (input, current) => applyPoints({ value: String(Number(input.value) * factor), files: input.files }, current);
      }
      const wrapper = document.createElement('label');
      wrapper.className = 'pf' + (type === 'color' ? ' pf-colour' : '') + (type === 'file' ? ' pf-file' : '');
      const input = document.createElement(type === 'textarea' ? 'textarea' : 'input');
      if (type === 'textarea') input.rows = 3; else input.type = type;
      if (type === 'textarea' || type === 'text') input.dir = 'auto';
      if (type !== 'file') input.value = value;
      input.disabled = Boolean(mark.locked);
      Object.assign(input, limits);
      if (unit) input.dataset.unit = '1';
      input.onchange = async () => {
        if (!input.checkValidity() || (type === 'number' && !input.value.trim())) { input.value = value; return; }
        const state = getState();
        const current = state.page?.marks[index];
        if (!current || state.index !== index || current.locked) return;
        try {
          const patch = await apply(input, current);
          const latest = getState();
          if (!patch || latest.page?.id !== state.page.id || latest.page.marks[index] !== current) return;
          replace(index, { ...current, ...patch }, true);
          rememberStyle(current.type, current.type === 'text' && 'size' in patch ? { ...patch, ...textStyleOf({ ...current, ...patch }) } : patch);
          if (hasText(current) || pictureMark(current)) syncSizeFields({ ...current, ...patch });
          if (patch.text) {
            const option = panel.querySelector('select.object-choice')?.options[index + 1];
            if (option) option.textContent = (index + 1) + '. ' + markName({ ...current, ...patch });
          }
        }
        catch (error) { report(error.message); if (type !== 'file') input.value = value; }
      };
      const caption = document.createElement('span');
      caption.textContent = label;
      if (type === 'color') { wrapper.title = label; input.setAttribute('aria-label', label); wrapper.append(input, caption); }
      else if (type === 'file') {
        const button = document.createElement('span');
        button.className = 'file-button';
        button.innerHTML = icon('upload', 16) + '<span>Choose File</span>';
        const name = document.createElement('span');
        name.className = 'file-name';
        name.textContent = 'No file chosen';
        input.classList.add('visually-hidden');
        input.addEventListener('change', () => { name.textContent = input.files[0]?.name || 'No file chosen'; });
        wrapper.append(caption, button, name, input);
      } else wrapper.append(caption, input);
      container.append(wrapper);
      return input;
    }
    function choice(label, key, options, fallback, container, validate = false) {
      const wrapper = document.createElement('label');
      wrapper.className = 'pf';
      const select = document.createElement('select');
      select.setAttribute('aria-label', label);
      for (const [value, name] of options) select.add(new Option(name, value));
      select.value = String(mark[key] ?? fallback);
      select.disabled = Boolean(mark.locked);
      select.onchange = async () => {
        const current = getState().page?.marks[index];
        if (!current || current.locked) return;
        const raw = select.value;
        const next = { ...current, [key]: raw === 'true' ? true : raw === 'false' ? false : raw };
        try {
          if (validate) next.textWidth = await validateText(next.text, next.size, objectFont(next), next);
          const latest = getState();
          if (latest.page?.marks[index] !== current || latest.index !== index) return;
          replace(index, next, true);
          if (key === 'fontFamily') rememberStyle(current.type, textStyleOf(next));
          if (hasText(current)) syncSizeFields(next);
        } catch (error) {
          report(error.message);
          select.value = String(current[key] ?? fallback);
        }
      };
      const caption = document.createElement('span');
      caption.textContent = label;
      wrapper.append(caption, select);
      (container ?? section).append(wrapper);
    }
    const number = (label, key, limits, container, fallback) => field(label, 'number',
      Math.round((mark[key] ?? fallback ?? mark.size * 4) * 100) / 100, (input, current) => {
        const value = Number(input.value);
        const patch = { [key]: value };
        if (key === 'size' && current.textWidth) patch.textWidth = current.textWidth * value / current.size;
        return patch;
      }, { step: 'any', ...limits }, container);
    const box = isBox(mark), line = isLine(mark);

    if (hasText(mark)) {
      group('Content');
      const input = field('Text', mark.type === 'text' ? 'textarea' : 'text', mark.text, async (field, current) => {
        const text = field.value;
        const spans = retext(current, text);
        const textWidth = await validateText(text, current.size, objectFont(current), { ...current, text, spans });
        return { text, textWidth, spans };
      });
      input.dataset.textField = '';
      if (mark.type === 'text') editHint(section);
    }
    // Stage 1.47a: a link shows where it goes, with a button to change it.
    if (mark.type === 'link' && getState().linkFor) {
      group('Link');
      const where = document.createElement('p');
      where.className = 'link-target';
      const to = mark.link;
      where.textContent = !to ? 'No address yet.' : to.kind === 'email' ? 'Email: ' + to.email
        : to.kind === 'page' ? 'Goes to ' + (getState().pageLabel?.(to.pageId) || 'a page of this PDF') : 'Opens: ' + to.url;
      const change = control(to ? 'Change link' : 'Add the address', () => getState().linkFor(index));
      change.className = 'link-change';
      section.append(where, change);
    }
    if (mark.type === 'image') {
      group('Content');
      field('Replace image', 'file', '', input => input.files[0] && readImage(input.files[0]), { accept: 'image/png,image/jpeg' });
    }

    group('Position & size');
    if (refined) {
      const units = document.createElement('label');
      units.className = 'pf unit-choice';
      const caption = document.createElement('span');
      caption.textContent = 'Units';
      const select = document.createElement('select');
      select.setAttribute('aria-label', 'Units for position and size');
      for (const [key, [, short, name]] of Object.entries(UNITS)) select.add(new Option(name + ' (' + short + ')', key));
      select.value = unitName();
      select.onchange = () => {
        try { localStorage.setItem(UNIT_KEY, select.value); } catch { /* storage blocked */ }
        renderProperties();
        panel.querySelector('.unit-choice select')?.focus();
      };
      units.append(caption, select);
      section.append(units);
    }
    const where = grid('three');
    const xField = number('X (pt)', 'x', { _unit: true }, where), yField = number('Y (pt)', 'y', { _unit: true }, where);
    field('∠ (°)', 'number', Math.round(normalize(page.rotation - mark.rotation) * 100) / 100,
      input => {
        const { x, y, rotation } = turnTo(getState().page?.marks[index] || mark, page.rotation - Number(input.value));
        xField.value = toUnit(x);
        yField.value = toUnit(y);
        return { x, y, rotation };
      }, { step: 'any' }, where);
    const dims = grid('two');
    let widthField, heightField;
    if (box) {
      widthField = number('W (pt)', 'width', { min: 1, max: 2000, _unit: true }, dims);
      heightField = number('H (pt)', 'size', { min: 1, max: 500, _unit: true }, dims);
    } else if (line) {
      widthField = number('Length (pt)', 'width', { min: 2, max: 3000, _unit: true }, dims, mark.size * 8);
      heightField = number('Thickness (pt)', 'size', { min: 0.25, max: 500 }, dims);
    } else if (hasText(mark)) {
      const current = geometry(mark);
      const value = n => Math.round(n * 100) / 100;
      widthField = field('W (pt)', 'number', value(current.width / current.scale), (input, live) => {
        const g = geometry(live);
        if (flows(live)) return { boxWidth: clamp(Number(input.value) / (live.textScaleX || 1), Math.min(1.5 * live.size, room(live)), room(live)) };
        return { textScaleX: (live.textScaleX || 1) * Number(input.value) * g.scale / g.width };
      }, { step: 'any', min: 1, max: Math.max(2000, Math.ceil(current.width / current.scale)), _unit: true }, dims);
      heightField = field('H (pt)', 'number', value(current.height / current.scale), (input, live) => {
        const g = geometry(live);
        const size = clamp(live.size * Number(input.value) * g.scale / g.height, 1, 500);
        if (flows(live)) return { size, textWidth: live.textWidth && live.textWidth * size / live.size,
          ...(live.boxWidth ? { boxWidth: Math.min(live.boxWidth * size / live.size, room(live)) } : {}) };
        return { size, textWidth: live.textWidth && live.textWidth * size / live.size,
          textScaleX: (live.textScaleX || 1) * live.size / size };
      }, { step: 'any', min: 1, _unit: true }, dims);
    } else {
      // Locked aspect ratio: changing W also changes H (and the other way round), as in Office.
      widthField = field('W (pt)', 'number', Math.round(mark.size * 100) / 100,
        (input, current) => current.ratioFree
          ? { size: Number(input.value), ratio: current.size * (current.ratio || 1) / Number(input.value) }
          : { size: Number(input.value) },
        { step: 'any', min: 1, max: Math.max(500, Math.ceil(mark.size)), _unit: true }, dims);
      if (pictureMark(mark)) {
        dims.classList.add('with-ratio-lock');
        const lock = document.createElement('button');
        lock.type = 'button';
        lock.className = 'ratio-lock';
        const locked = !mark.ratioFree;
        lock.innerHTML = icon(locked ? 'ratio-lock' : 'ratio-unlock', 16);
        lock.setAttribute('aria-pressed', String(locked));
        lock.setAttribute('aria-label', 'Keep aspect ratio');
        lock.dataset.tip = locked ? 'Aspect ratio: kept' : 'Aspect ratio: free';
        lock.disabled = Boolean(mark.locked);
        lock.onclick = () => {
          const current = getState().page?.marks[index];
          if (!current || current.locked) return;
          const next = { ...current };
          if (current.ratioFree) delete next.ratioFree; else next.ratioFree = true;
          replace(index, next);
          panel.querySelector('.ratio-lock')?.focus();
        };
        dims.append(lock);
      }
      heightField = field('H (pt)', 'number', Math.round(mark.size * (mark.ratio || 1) * 100) / 100,
        (input, current) => current.ratioFree || !pictureMark(current)
          ? { ratio: Number(input.value) / current.size }
          : { size: Number(input.value) / (current.ratio || 1) }, { step: 'any', min: 1, _unit: true }, dims);
      if (pictureMark(mark)) {
        const note = document.createElement('small');
        note.className = 'prop-hint ratio-note';
        note.textContent = mark.ratioFree ? 'Width and height change separately. Click the chain to link them.'
          : 'Width and height change together. Click the chain to unlink them.';
        section.append(note);
      }
    }
    widthField.dataset.objectDimension = 'width';
    heightField.dataset.objectDimension = 'height';

    const colourLabel = mark.type === 'whiteout' ? 'Cover colour' : 'Colour';
    const colourValue = '#' + mark.color.map(value => Math.round(value * 255).toString(16).padStart(2, '0')).join('');
    const applyColour = input => ({ color: [1, 3, 5].map(i => parseInt(input.value.slice(i, i + 2), 16) / 255) });
    const hasColour = !['image', 'signature', 'blur'].includes(mark.type);
    if (mark.type === 'blur') {
      group('Cosmetic Blur');
      const label = document.createElement('label');
      label.className = 'pf-range';
      const caption = document.createElement('span');
      caption.textContent = 'Blur strength';
      const readout = document.createElement('output');
      const input = document.createElement('input');
      input.type = 'range';
      input.min = 5; input.max = 100; input.step = 5; input.value = mark.strength ?? DEFAULT_BLUR;
      input.disabled = Boolean(mark.locked);
      input.setAttribute('aria-label', 'Blur strength (%)');
      const showStrength = () => { readout.textContent = input.value + '%'; };
      showStrength();
      input.oninput = () => {
        showStrength();
        const patch = layer.children[index]?.querySelector('canvas');
        const current = getState().page?.marks[index];
        if (patch && current?.type === 'blur') paintBlur(patch, { ...current, strength: Number(input.value) }, canvas, getState().view);
      };
      input.onchange = () => {
        const state = getState(), current = state.page?.marks[index];
        if (state.index === index && current?.type === 'blur' && !current.locked) {
          replace(index, { ...current, strength: Number(input.value) }, true);
        }
      };
      label.append(caption, readout, input);
      section.append(label);
      (refined ? panel : section).append(blurWarning());
    }
    if (mark.text || hasColour || mark.type === 'rectangle' || mark.type === 'ellipse') group('Appearance');
    if (mark.text) {
      choice('Font', 'fontFamily', FONT_FAMILIES.map(font => [font, fontLabel(font)]), 'Helvetica', undefined, true);
      const format = grid('format');
      number('Size (pt)', 'size', { min: 1, max: 500 }, format).dataset.objectDimension = 'font';
      const toggles = createFormatToggles({
        get: () => flagsOf(getState().page?.marks[index] || mark),
        set: async change => {
          const current = getState().page?.marks[index];
          if (!current || current.locked) return;
          const flags = { ...flagsOf(current), ...change };
          const next = followBox(current, { ...current, fontStyle: styleOf(flags), underline: flags.underline, strike: flags.strike });
          try {
            next.textWidth = await validateText(next.text, next.size, objectFont(next), next);
            if (getState().page?.marks[index] === current && getState().index === index) {
              replace(index, next, true);
              rememberStyle(current.type, textStyleOf(next));
              syncSizeFields(next);
            }
          } catch (error) { report(error.message); }
        }
      });
      toggles.refresh(Boolean(mark.locked));
      format.append(toggles.element);
      field(colourLabel, 'color', colourValue, applyColour, {}, format);
    } else if (hasColour) {
      if (mark.type === 'rectangle' || mark.type === 'ellipse') {
        fillToggle();
        if (mark.fill === false) number('Outline (pt)', 'stroke', { min: 0.25, max: 40 }, undefined, 1.5);
      }
      const row = grid('colour-row');
      const caption = document.createElement('span');
      caption.className = 'colour-caption';
      caption.textContent = colourLabel;
      row.append(caption);
      field(colourLabel, 'color', colourValue, applyColour, {}, row);
      if (mark.type !== 'whiteout') opacitySlider();
    }

    group('Arrange');
    const row = document.createElement('div');
    row.className = 'object-commands';
    if (refined) row.classList.add('icon-commands');
    for (const [label, name, glyph, disabled, tone] of [
      ['Bring forward', 'forward', 'forward', index === page.marks.length - 1, 'primary'],
      ['Send backward', 'backward', 'backward', index === 0, ''], ['Duplicate', 'duplicate', 'duplicate', false, ''],
      ...(getState().repeat ? [['Repeat on pages', 'repeat', 'repeat', false, mark.repeat ? 'active' : '']] : []),
      ...(refined ? [['Rotate left 90°', 'rotate-left', 'rotate-ccw', false, ''], ['Rotate right 90°', 'rotate', 'rotate-cw', false, '']] : []),
      refined ? [mark.locked ? 'Unlock' : 'Lock', 'lock', mark.locked ? 'lock' : 'unlock', false, mark.locked ? 'active' : '']
        : ['Lock', 'lock', mark.locked ? 'lock' : 'unlock', false, mark.locked ? 'active' : ''],
      ['Delete', 'delete', 'delete', false, 'danger']
    ]) {
      const item = control('', () => action(name));
      item.innerHTML = icon(glyph, 16) + '<span>' + label + '</span>';
      if (tone && !(refined && tone === 'primary')) item.classList.add(tone);
      if (refined) { item.setAttribute('aria-label', label); item.dataset.tip = label; }
      if (name === 'lock' && refined) {
        item.setAttribute('aria-pressed', String(Boolean(mark.locked)));
        item.dataset.tip = mark.locked ? 'Locked: it cannot be moved or changed. Click to unlock' : 'Lock (stop it moving or changing)';
        item.removeAttribute('title');
      } else if (name === 'lock') { item.setAttribute('aria-pressed', String(Boolean(mark.locked))); item.title = mark.locked ? 'Locked. Click to unlock' : 'Click to lock'; }
      item.disabled = disabled || (mark.locked && name !== 'lock');
      if (name === 'repeat' && getState().repeatOff) { item.setAttribute('aria-disabled', 'true'); item.dataset.tip = NO_REPEAT; }
      row.append(item);
    }
    section.append(row);
    function fillToggle() {
      const wrapper = document.createElement('div');
      wrapper.className = 'fill-toggle';
      wrapper.setAttribute('role', 'group');
      wrapper.setAttribute('aria-label', 'Fill style');
      const caption = document.createElement('span');
      caption.textContent = 'Style';
      wrapper.append(caption);
      const shape = mark.type === 'ellipse' ? 'ellipse' : 'rect';
      for (const [filled, label] of [[true, 'Filled'], [false, 'Outline only']]) {
        const item = document.createElement('button');
        item.type = 'button';
        item.className = 'fill-choice';
        item.title = label;
        item.setAttribute('aria-label', label);
        item.setAttribute('aria-pressed', String((mark.fill !== false) === filled));
        item.disabled = Boolean(mark.locked);
        item.innerHTML = fillIcon(shape, filled) + '<span>' + (filled ? 'Filled' : 'Outline') + '</span>';
        item.onclick = () => {
          const current = getState().page?.marks[index];
          if (!current || current.locked || (current.fill !== false) === filled) return;
          replace(index, { ...current, fill: filled, stroke: current.stroke ?? 1.5 });
          rememberStyle(current.type, { fill: filled });
        };
        wrapper.append(item);
      }
      section.append(wrapper);
    }
    function opacitySlider() {
      const wrapper = document.createElement('label');
      wrapper.className = 'pf-range';
      const caption = document.createElement('span');
      const value = Math.round(markAlpha(mark) * 100);
      caption.textContent = 'Opacity';
      const readout = document.createElement('output');
      readout.textContent = value + '%';
      const input = document.createElement('input');
      input.type = 'range';
      input.min = 5; input.max = 100; input.step = 5; input.value = value;
      input.disabled = Boolean(mark.locked);
      input.setAttribute('aria-label', 'Opacity (%)');
      input.oninput = () => { readout.textContent = input.value + '%'; };
      input.onchange = () => {
        const current = getState().page?.marks[index];
        if (!current || current.locked) return;
        const patch = { opacity: Number(input.value) / 100 };
        replace(index, { ...current, ...patch }, true);
        rememberStyle(current.type, patch);
      };
      wrapper.append(caption, readout, input);
      section.append(wrapper);
    }
    function editHint(container) {
      const note = document.createElement('small');
      note.className = 'prop-hint';
      note.textContent = 'Double-click the text on the page to edit it in place. Press Enter for a new line in this box.';
      container.append(note);
    }
  }
  function reposition() {
    const { page } = getState();
    if (page) [...layer.children].forEach((element, i) => {
      if (page.marks[i] && element.classList.contains('edit-object')) position(element, page.marks[i]);
    });
    placeActions();
  }
  // Stage 1.46: a font that finishes loading changes where its letters sit, so line the text up again.
  document.fonts?.addEventListener('loadingdone', () => reposition());
  // Stage 1.50: text dragged straight off the page lines up with the same guides as any other object.
  function guideMark(mark, free, moving = []) {
    const { page, useGrid } = getState();
    return snap(mark, page.marks.filter(item => !moving.includes(item)), -1, useGrid && !free, free);
  }
  return { render, select, reposition, geometry, screen, documentPoint, middle, guideMark, hideGuides: () => showGuides(), room, fit, tooLow };
}
