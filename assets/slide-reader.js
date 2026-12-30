// Stage 1.61: reads PDF pages into slides for PDF to PowerPoint. Everything happens on this device.
// Words and tables come from office-reader.js. This file adds what presentations are made of: shapes, colour blends,
// cut pictures and see-through parts, in the order they are painted. All positions are in points from the top left.
import * as pdfjs from './vendor/pdf.min.mjs';
import { readDocument, makeLines, lineSegs, lineBoxes, ruledTables, isChart, fillCells, paragraphs, joinLines, encode, blendOf, channels, colorAt, getObject, near, area, hits, overlapArea } from './office-reader.js?v=stage-1-61c';

const { OPS, Util } = pdfjs;
const hex = (r, g, b) => [r, g, b].map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('').toUpperCase();
const colorOf = args => typeof args?.[0] === 'string' ? args[0].slice(1).toUpperCase() : args?.length >= 3 ? hex(args[0], args[1], args[2]) : '000000';
const meet = (a, b) => ({ x0: Math.max(a.x0, b.x0), y0: Math.max(a.y0, b.y0), x1: Math.min(a.x1, b.x1), y1: Math.min(a.y1, b.y1) });
const join2 = (a, b) => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) });
const holds = (a, b, pad = 0) => b.x0 >= a.x0 - pad && b.y0 >= a.y0 - pad && b.x1 <= a.x1 + pad && b.y1 <= a.y1 + pad;
const wide = b => b.x1 - b.x0, high = b => b.y1 - b.y0;

/* ---------- paths ---------- */
const boxOfPath = path => {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const dot = (x, y) => { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; };
  let px = 0, py = 0;
  for (const c of path) {
    if (c[0] === 'C') { // the real edge of a curve, not its handles
      for (let t = 0.125; t < 1; t += 0.125) { const u = 1 - t, a = u * u * u, b = 3 * u * u * t, d = 3 * u * t * t, e = t * t * t; dot(a * px + b * c[1] + d * c[3] + e * c[5], a * py + b * c[2] + d * c[4] + e * c[6]); }
    }
    if (c.length > 1) { px = c.at(-2); py = c.at(-1); dot(px, py); }
  }
  return { x0, y0, x1, y1 };
};
/** An upright box, also when it is drawn with lines. */
export const isBox = path => {
  const points = path.filter(c => c.length > 1);
  if (points.length < 4 || points.length > 5 || points.some((c, i) => c[0] !== (i ? 'L' : 'M'))) return false;
  if (points.length === 5 && !(near(points[4][1], points[0][1], 0.1) && near(points[4][2], points[0][2], 0.1))) return false;
  return points.slice(0, 4).every((c, i) => { const n = points[(i + 1) % 4], a = near(c[1], n[1], 0.05), b = near(c[2], n[2], 0.05), m = points[(i + 2) % 4]; return a !== b && !(near(c[1], m[1], 0.05) || near(c[2], m[2], 0.05)); });
};
const boxPath = b => [['M', b.x0, b.y0], ['L', b.x1, b.y0], ['L', b.x1, b.y1], ['L', b.x0, b.y1], ['Z']];
export const pathText = path => path.map(c => c[0] + c.slice(1).map(v => Math.round(v * 100) / 100).join(' ')).join('');

/* ---------- what is painted ---------- */
/** The page's list of paint steps, as the renderer itself uses it, so single steps can be painted on their own later. */
async function stepsOf(page) {
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 8;
  await page.render({ canvasContext: canvas.getContext('2d'), viewport: page.getViewport({ scale: 8 / Math.max(page.view[2] - page.view[0], page.view[3] - page.view[1]) }), annotationMode: 0 }).promise;
  for (const state of page._intentStates.values()) if (state.operatorList?.lastChunk && state.displayReadyCapability) return state.operatorList;
  return page.getOperatorList({ annotationMode: 0 });
}
const PATHS = new Set([OPS.fill, OPS.eoFill, OPS.stroke, OPS.closeStroke, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);
const TEXTS = new Set([OPS.showText, OPS.showSpacedText, OPS.nextLineShowText, OPS.nextLineSetSpacingShowText]);
const IMAGES = new Set([OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject, OPS.paintImageMaskXObjectGroup, OPS.paintImageMaskXObjectRepeat, OPS.paintImageXObjectRepeat, OPS.paintInlineImageXObjectGroup, OPS.paintSolidColorImageMask]);

/** Paints only the given steps, with nothing behind them. */
async function only(page, list, steps, box, sharp = 3) {
  const keep = new Set(steps), all = list.fnArray, scale = Math.min(sharp, 2200 / Math.max(wide(box), high(box), 1));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(wide(box) * scale)); canvas.height = Math.max(1, Math.ceil(high(box) * scale));
  list.fnArray = all.map((op, i) => keep.has(i) ? op : PATHS.has(op) ? OPS.endPath : TEXTS.has(op) || IMAGES.has(op) || op === OPS.shadingFill ? OPS.markPoint : op);
  try {
    await page.render({ canvasContext: canvas.getContext('2d', { willReadFrequently: true }), viewport: page.getViewport({ scale }), transform: [1, 0, 0, 1, -box.x0 * scale, -box.y0 * scale], background: 'rgba(0,0,0,0)', annotationMode: 0 }).promise;
  } finally { list.fnArray = all; }
  return canvas;
}
const isEmpty = canvas => { const d = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data; for (let i = 3; i < d.length; i += 4) if (d[i] > 4) return false; return true; };

/** Every painted thing of the page in its order, with the frames that cut it. */
function walk(list, base, width, height) {
  const out = [], sheet = { x0: 0, y0: 0, x1: width, y1: height };
  const stack = [];
  let g = { ctm: base, fill: '000000', stroke: '000000', fillBy: null, strokeBy: null, lw: 1, dash: [], cap: 0, join: 0, fa: 1, sa: 1, ga: 1, mask: false, blend: false, cuts: [] };
  let path = [], cut = false;
  const cutBy = p => { if (p.length) g.cuts = [...g.cuts, { path: p, box: boxOfPath(p), square: isBox(p) }]; };
  const add = (type, step, more) => out.push({ type, steps: [step], order: step, cuts: g.cuts, alpha: g.fa * g.ga, hard: g.mask || g.blend, ...more });
  const paint = (step, filled, stroked) => {
    const force = Math.sqrt(Math.abs(g.ctm[0] * g.ctm[3] - g.ctm[1] * g.ctm[2]));
    if (path.length && (filled || stroked)) add('path', step, { path, fill: filled ? g.fill : null, fillBy: filled ? g.fillBy : null, stroke: stroked ? g.stroke : null, strokeBy: stroked ? g.strokeBy : null, lw: Math.max(0.25, g.lw * force), dash: g.dash.map(v => v * force), cap: g.cap, join: g.join, lineAlpha: g.sa * g.ga });
  };
  const close = () => { const last = path.at(-1); if (last && last[0] !== 'Z') path = [...path, ['Z']]; };
  const finish = () => { if (cut) cutBy(path); cut = false; path = []; };
  const at = (x, y) => Util.applyTransform([x, y], g.ctm);
  const rect = (x0, y0, x1, y1) => [['M', ...at(x0, y0)], ['L', ...at(x1, y0)], ['L', ...at(x1, y1)], ['L', ...at(x0, y1)], ['Z']];
  const build = ([ops, args]) => {
    let i = 0, here = [0, 0];
    const next = () => (here = at(args[i++], args[i++]));
    for (const op of ops) {
      if (op === OPS.rectangle) { const x = args[i++], y = args[i++], w = args[i++], h = args[i++]; path.push(...rect(x, y, x + w, y + h)); here = at(x, y); }
      else if (op === OPS.moveTo) path.push(['M', ...next()]);
      else if (op === OPS.lineTo) path.push(['L', ...next()]);
      else if (op === OPS.curveTo) path.push(['C', ...next(), ...next(), ...next()]);
      else if (op === OPS.curveTo2) path.push(['C', ...here, ...next(), ...next()]);
      else if (op === OPS.curveTo3) { const a = next(), b = next(); path.push(['C', ...a, ...b, ...b]); }
      else if (op === OPS.closePath) path.push(['Z']);
    }
  };
  const { fnArray, argsArray } = list;
  for (let n = 0; n < fnArray.length; n++) {
    const args = argsArray[n], op = fnArray[n];
    switch (op) {
      case OPS.save: stack.push({ ...g }); break;
      case OPS.restore: if (stack.length) g = stack.pop(); break;
      case OPS.transform: g.ctm = Util.transform(g.ctm, args); break;
      case OPS.paintFormXObjectBegin: stack.push({ ...g }); if (args[0]) g.ctm = Util.transform(g.ctm, args[0]); if (args[1]) cutBy(rect(...args[1])); break;
      case OPS.paintFormXObjectEnd: if (stack.length) g = stack.pop(); break;
      case OPS.beginGroup: stack.push({ ...g }); g.ga *= g.fa; g.fa = g.sa = 1; if (args[0].smask) g.hidden = true; break; // a mask is not painted itself
      case OPS.endGroup: if (stack.length) g = stack.pop(); break;
      case OPS.setGState: for (const [key, value] of args[0] || []) {
        if (key === 'ca') g.fa = value; else if (key === 'CA') g.sa = value; else if (key === 'LW') g.lw = value; else if (key === 'LC') g.cap = value; else if (key === 'LJ') g.join = value;
        else if (key === 'D') g.dash = value?.[0] || []; else if (key === 'SMask') g.mask = Boolean(value); else if (key === 'BM') g.blend = !['source-over', 'Normal', 'normal'].includes(value);
      } break;
      case OPS.setLineWidth: g.lw = args[0]; break;
      case OPS.setLineCap: g.cap = args[0]; break;
      case OPS.setLineJoin: g.join = args[0]; break;
      case OPS.setDash: g.dash = args[0] || []; break;
      case OPS.setFillRGBColor: g.fill = colorOf(args); g.fillBy = null; break;
      case OPS.setStrokeRGBColor: g.stroke = colorOf(args); g.strokeBy = null; break;
      case OPS.setFillColorN: g.fillBy = args; break;
      case OPS.setStrokeColorN: g.strokeBy = args; break;
      case OPS.constructPath: build(args); break;
      case OPS.clip: case OPS.eoClip: cut = true; break;
      case OPS.fill: case OPS.eoFill: if (!g.hidden) paint(n, true, false); finish(); break;
      case OPS.closeStroke: close(); // falls through
      case OPS.stroke: if (!g.hidden) paint(n, false, true); finish(); break;
      case OPS.closeFillStroke: case OPS.closeEOFillStroke: close(); // falls through
      case OPS.fillStroke: case OPS.eoFillStroke: if (!g.hidden) paint(n, true, true); finish(); break;
      case OPS.endPath: finish(); break;
      case OPS.shadingFill: if (!g.hidden) add('blend', n, { by: args[0], ctm: g.ctm, box: sheet }); break;
      case OPS.paintImageXObject: case OPS.paintInlineImageXObject: if (!g.hidden) { const path = rect(0, 0, 1, 1); add('picture', n, { id: op === OPS.paintImageXObject ? args[0] : null, data: op === OPS.paintInlineImageXObject ? args[0] : null, ctm: g.ctm, path, box: boxOfPath(path) }); } break;
      case OPS.paintImageMaskXObject: if (!g.hidden) add('picture', n, { hard: true, ctm: g.ctm, box: boxOfPath(rect(0, 0, 1, 1)) }); break;
      case OPS.paintImageMaskXObjectGroup: case OPS.paintImageMaskXObjectRepeat: case OPS.paintImageXObjectRepeat: case OPS.paintInlineImageXObjectGroup: case OPS.paintSolidColorImageMask:
        if (!g.hidden) add('picture', n, { hard: true, ctm: g.ctm, box: sheet, loose: true }); break;
      default:
    }
  }
  for (const e of out) if (e.type === 'path') { e.box = boxOfPath(e.path); const half = e.stroke ? e.lw / 2 : 0; e.reach = { x0: e.box.x0 - half, y0: e.box.y0 - half, x1: e.box.x1 + half, y1: e.box.y1 + half }; } else e.reach = e.box;
  return out;
}

/** A blend that was cut into boxes under or beside each other: one box with one blend again. */
function layers(run) {
  if (run.some(e => !isBox(e.path) || e.alpha !== run[0].alpha)) return null;
  for (const [lo, hi, a0, a1, angle] of [['y0', 'y1', 'x0', 'x1', 90], ['x0', 'x1', 'y0', 'y1', 0]]) {
    const list = [...run].sort((a, b) => a.box[lo] - b.box[lo]), first = list[0].box, last = list.at(-1).box, long = last[hi] - first[lo];
    if (long < 5 || list.some((e, i) => !near(e.box[a0], first[a0], 0.5) || !near(e.box[a1], first[a1], 0.5) || i && !near(e.box[lo], list[i - 1].box[hi], 0.4))) continue;
    const all = [[0, list[0].fill], ...list.map(e => [((e.box[lo] + e.box[hi]) / 2 - first[lo]) / long, e.fill]), [1, list.at(-1).fill]], keep = new Set([0, all.length - 1]);
    const need = (i, j) => { // only the colours between which the others follow by themselves
      let worst = 3, at = -1;
      for (let n = i + 1; n < j; n++) { const own = channels(all[n][1]), off = Math.max(...channels(colorAt([all[i], all[j]], all[n][0])).map((v, c) => Math.abs(v - own[c]))); if (off > worst) { worst = off; at = n; } }
      if (at > 0) { keep.add(at); need(i, at); need(at, j); }
    };
    need(0, all.length - 1);
    const box = run.map(e => e.box).reduce(join2);
    return { ...run[0], steps: run.flatMap(e => e.steps), order: run.at(-1).order, cuts: bites(run[0]), fill: null, blend: { angle, stops: all.filter((_, i) => keep.has(i)) }, path: boxPath(box), box, reach: box, view: run.map(e => e.view).reduce(join2) };
  }
  return null;
}
/** The frames that really cut it. */
const bites = e => e.cuts.filter(c => !(c.square && holds(c.box, e.reach, 0.6)));

/** The same blend, counted from edge to edge of the shape as PowerPoint does. */
function fitBlend(blend, box) {
  const dx = blend.p1[0] - blend.p0[0], dy = blend.p1[1] - blend.p0[1], long = Math.hypot(dx, dy);
  if (long < 0.01) return null;
  const ux = dx / long, uy = dy / long, half = (Math.abs(wide(box) * ux) + Math.abs(high(box) * uy)) / 2;
  const mid = ((box.x0 + box.x1) / 2 - blend.p0[0]) * ux + ((box.y0 + box.y1) / 2 - blend.p0[1]) * uy, from = (mid - half) / long, to = (mid + half) / long;
  const places = [from, ...blend.stops.map(s => s[0]).filter(t => t > from + 1e-3 && t < to - 1e-3), to];
  let stops = places.map(t => [(t - from) / (to - from), colorAt(blend.stops, t)]);
  for (let i = stops.length - 2; i > 0; i--) { // stops that add nothing
    const between = channels(colorAt([stops[i - 1], stops[i + 1]], stops[i][0])), own = channels(stops[i][1]);
    if (own.every((v, k) => Math.abs(v - between[k]) < 4)) stops.splice(i, 1);
  }
  return { angle: (Math.atan2(dy, dx) * 180 / Math.PI + 360) % 360, stops };
}

let pen;
const inPath = (path, x, y) => { pen ||= document.createElement('canvas').getContext('2d'); return pen.isPointInPath(new Path2D(pathText(path)), x, y); };
const insideOf = (path, b) => [[b.x0, b.y0], [b.x1, b.y0], [b.x0, b.y1], [b.x1, b.y1], [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2]].every(([x, y]) => inPath(path, x + (x === b.x0 ? 0.6 : x === b.x1 ? -0.6 : 0), y + (y === b.y0 ? 0.6 : y === b.y1 ? -0.6 : 0)));

/** The picture, cut to the part that is seen. */
async function pictureIn(page, e, box) {
  const source = e.data || await getObject(page, e.id);
  if (!source?.width || !source.height) return null;
  let from = source.bitmap;
  const w = source.width, h = source.height, m = e.ctm;
  if (!from) {
    const { data, kind } = source;
    if (!data || !kind) return null;
    from = document.createElement('canvas'); from.width = w; from.height = h;
    const context = from.getContext('2d'), pixels = context.createImageData(w, h), to = pixels.data;
    if (kind === 3) to.set(data.subarray(0, to.length));
    else if (kind === 2) for (let i = 0, j = 0; j < to.length; i += 3, j += 4) { to[j] = data[i]; to[j + 1] = data[i + 1]; to[j + 2] = data[i + 2]; to[j + 3] = 255; }
    else { const row = (w + 7) >> 3; for (let y = 0, j = 0; y < h; y++) for (let x = 0; x < w; x++, j += 4) { to[j] = to[j + 1] = to[j + 2] = data[y * row + (x >> 3)] >> (7 - (x & 7)) & 1 ? 255 : 0; to[j + 3] = 255; } }
    context.putImageData(pixels, 0, 0);
  }
  const dense = Math.max(w / Math.max(0.1, Math.hypot(m[0], m[1])), h / Math.max(0.1, Math.hypot(m[2], m[3]))); // dots for each point of the page
  const scale = Math.min(Math.max(dense, 1), 2400 / Math.max(wide(box), high(box)), 12);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(wide(box) * scale)); canvas.height = Math.max(1, Math.round(high(box) * scale));
  const kx = canvas.width / wide(box), ky = canvas.height / high(box), context = canvas.getContext('2d', { willReadFrequently: true });
  context.imageSmoothingQuality = 'high';
  context.setTransform(m[0] * kx, m[1] * ky, m[2] * kx, m[3] * ky, (m[4] - box.x0) * kx, (m[5] - box.y0) * ky);
  context.transform(1 / w, 0, 0, -1 / h, 0, 1);
  context.drawImage(from, 0, 0);
  const d = context.getImageData(0, 0, canvas.width, canvas.height).data, colors = new Set();
  let see = false;
  const W = canvas.width, H = canvas.height;
  for (let i = 0, stride = Math.max(4, Math.floor(d.length / 4 / 6000) * 4); i < d.length; i += stride) { const n = i / 4, x = n % W, y = (n - x) / W; if (d[i + 3] < 250 && x > 1 && y > 1 && x < W - 2 && y < H - 2) see = true; colors.add(d[i] >> 3 << 10 | d[i + 1] >> 3 << 5 | d[i + 2] >> 3); }
  if (see && isEmpty(canvas)) return { none: true };
  return { ...await encode(canvas, !see && colors.size > 180), see };
}

const sameCuts = (a, b) => a.cuts.length === b.cuts.length && a.cuts.every((c, i) => c === b.cuts[i]);
/** Makes the painted things into shapes, blends and pictures that PowerPoint knows. */
async function itemsOf(page, list, viewport, pictures) {
  const { width, height } = viewport, sheet = { x0: 0, y0: 0, x1: width, y1: height };
  const seen = [];
  for (const e of walk(list, viewport.transform, width, height)) {
    let frame = e.cuts.reduce((b, c) => meet(b, c.box), sheet);
    const view = meet(e.reach, frame);
    if (wide(view) < 0.01 && high(view) < 0.01 || wide(view) < -0.01 || high(view) < -0.01) continue;
    if ((e.type === 'path' ? Math.max(e.fill || e.fillBy ? e.alpha : 0, e.stroke || e.strokeBy ? e.lineAlpha : 0) : e.alpha) < 0.01) continue;
    if (!pictures && e.type === 'picture') continue;
    e.view = view; e.frame = frame;
    // The outline of the shape before it: one shape with a fill and a line.
    const last = seen.at(-1);
    if (last && e.type === 'path' && last.type === 'path' && e.stroke && !e.fill && last.fill && !last.stroke && !e.strokeBy && !e.hard && !last.hard && sameCuts(e, last) && e.path.length === last.path.length && holds(e.box, last.box, 0.4) && holds(last.box, e.box, 0.4)) {
      Object.assign(last, { stroke: e.stroke, lw: e.lw, dash: e.dash, cap: e.cap, join: e.join, lineAlpha: e.lineAlpha, reach: e.reach, view: e.view }); last.steps.push(...e.steps); continue;
    }
    seen.push(e);
  }
  // Blends that were cut into many thin strips, and pictures cut into slices, are one picture again.
  const strip = (a, b) => a.type === 'path' && b.type === 'path' && a.fill && b.fill && !a.fillBy && !b.fillBy && !a.stroke && !b.stroke && (sameCuts(a, b) || sameCuts({ cuts: bites(a) }, { cuts: bites(b) })) && hits(a.view, b.view, 0.3) && channels(a.fill).every((v, i) => Math.abs(v - channels(b.fill)[i]) < 14);
  const slice = (a, b) => a.type === 'picture' && b.type === 'picture' && !a.loose && !b.loose && (near(a.box.x0, b.box.x0, 0.6) && near(a.box.x1, b.box.x1, 0.6) && near(a.box.y1, b.box.y0, 0.8) || near(a.box.y0, b.box.y0, 0.6) && near(a.box.y1, b.box.y1, 0.6) && near(a.box.x1, b.box.x0, 0.8));
  const list2 = [];
  const melt = run => { const one = { ...run[0], type: 'picture', hard: true, steps: run.flatMap(e => e.steps), order: run.at(-1).order, view: run.map(e => e.view).reduce(join2) }; return one; };
  for (let i = 0; i < seen.length;) {
    let j = i + 1;
    const test = seen[j] && (strip(seen[i], seen[j]) ? strip : slice(seen[i], seen[j]) ? slice : null);
    while (test && j < seen.length && test(seen[j - 1], seen[j])) j++;
    if (test === strip ? new Set(seen.slice(i, j).map(e => e.fill)).size >= 8 : j - i >= 2) { const run = seen.slice(i, j); list2.push(test === strip && layers(run) || melt(run)); i = j; } else list2.push(seen[i++]);
  }
  // Too many small parts, such as a map: neighbours in painting order become one picture, the most detailed first.
  const weight = e => e.type === 'path' ? e.path.length : 0;
  let parts = list2.map(e => weight(e) > 4000 ? { ...e, type: 'picture', hard: true } : e), total = parts.reduce((n, e) => n + weight(e), 0);
  if (parts.length > 900 || total > 14000) {
    const runs = [];
    for (const e of parts) {
      const run = runs.at(-1);
      if (run && e.type === 'path' && run[0].type === 'path' && area(e.view) < 0.5 * width * height && hits(run.box, e.view, 12)) { run.push(e); run.box = join2(run.box, e.view); } else { runs.push([e]); runs.at(-1).box = area(e.view) < 0.5 * width * height ? e.view : { x0: 0, y0: 0, x1: 0, y1: 0 }; }
    }
    let count = parts.length;
    const gone = new Set();
    for (const run of [...runs].filter(r => r.length > 5).sort((a, b) => b.reduce((n, e) => n + weight(e), 0) + 20 * b.length - a.reduce((n, e) => n + weight(e), 0) - 20 * a.length)) {
      if (count <= 900 && total <= 14000) break;
      gone.add(run); count -= run.length - 1; total -= run.reduce((n, e) => n + weight(e), 0);
    }
    parts = runs.flatMap(run => gone.has(run) ? [melt(run)] : run);
  }

  const items = [];
  for (const e of parts) {
    const picture = async (steps = e.steps) => {
      const box = meet(e.view, sheet);
      if (wide(box) < 0.2 || high(box) < 0.2) return;
      let b = { x0: Math.floor(box.x0), y0: Math.floor(box.y0), x1: Math.ceil(box.x1), y1: Math.ceil(box.y1) };
      const canvas = await only(page, list, steps, b);
      if (isEmpty(canvas)) return;
      items.push({ type: 'picture', box: b, order: e.order, see: true, ...await encode(canvas, false) });
    };
    if (e.hard) { await picture(); continue; }
    const cutters = e.cuts.filter(c => !(c.square ? holds(c.box, e.reach, 0.6) : holds(c.box, e.reach, 0.6) && insideOf(c.path, e.reach))), forms = cutters.filter(c => !c.square), frame = meet(e.frame, sheet);
    if (e.type === 'picture') {
      const cutBox = meet(e.box, cutters.reduce((b, c) => meet(b, c.box), e.box));
      if (forms.length > 1 || forms.length === 1 && !holds(cutBox, forms[0].box, 1.5)) { await picture(); continue; }
      if (wide(cutBox) < 0.3 || high(cutBox) < 0.3) continue;
      let made;
      try { made = await pictureIn(page, e, cutBox); } catch { /* painted below */ }
      if (made?.none) continue;
      if (made) items.push({ type: 'picture', box: cutBox, order: e.order, alpha: e.alpha, ...(forms.length ? { path: forms[0].path } : {}), ...made }); else await picture();
      continue;
    }
    if (e.type === 'blend') {
      const blend = await blendOf(page, e.by, e.ctm), box = frame, fit = blend && fitBlend(blend, box);
      if (!fit || forms.length > 1) { await picture(); continue; }
      items.push({ type: 'path', box, path: forms.length ? forms[0].path : boxPath(box), order: e.order, blend: fit, alpha: e.alpha });
      continue;
    }
    let { path, box } = e;
    const square = isBox(path);
    if (cutters.length) {
      const flat = !e.fill && !e.fillBy && path.length === 2 && (near(path[0][1], path[1][1], 0.1) || near(path[0][2], path[1][2], 0.1));
      if (forms.length === 1 && square && !e.stroke && holds(box, meet(forms[0].box, frame), 0.6) && holds(frame, forms[0].box, 0.6)) { path = forms[0].path; box = forms[0].box; }
      else if (!forms.length && (square && !e.stroke || flat)) { box = meet(box, frame); path = flat ? [['M', box.x0, box.y0], ['L', box.x1, box.y1]] : boxPath(box); }
      else { await picture(); continue; }
    }
    let blend = e.blend || null;
    if (e.fillBy) {
      const by = e.fillBy[0] === 'Shading' ? await blendOf(page, e.fillBy[1], Util.transform(viewport.transform, e.fillBy[2] || [1, 0, 0, 1, 0, 0])) : null;
      blend = by && fitBlend(by, box);
      if (!blend) { await picture(); continue; }
    }
    if (e.strokeBy) { await picture(); continue; }
    items.push({ type: 'path', box, path, order: e.order, fill: blend ? null : e.fill, blend, alpha: e.alpha, ...(e.stroke ? { stroke: e.stroke, lw: e.lw, dash: e.dash, cap: e.cap, join: e.join, lineAlpha: e.lineAlpha } : {}) });
  }
  return items;
}

/* ---------- one slide ---------- */
const covers = (item, b, pad = 0.5) => holds(item.box, b, pad) && (item.type === 'picture' ? !item.see && !item.path && !(item.alpha < 0.98) : (item.fill || item.blend) && item.alpha > 0.98 && isBox(item.path));
const tone = p => { const ink = p.ink; if (!ink) return p.color; const pure = ink.hidden ? p.color : ink.pure || p.color; return ink.alpha < 0.98 && !ink.hidden ? pure + Math.max(1, Math.round(ink.alpha * 255)).toString(16).padStart(2, '0').toUpperCase() : pure; };

/** Lines of words; small writing beside a big number or title is writing of its own. */
function segsOf(words, down) {
  return lineSegs(words, down).flatMap(seg => {
    const small = seg.parts.filter(p => p.size < 0.62 * seg.size);
    if (small.reduce((n, p) => n + p.str.length, 0) < 7) return [seg];
    return [...segsOf(seg.parts.filter(p => !small.includes(p)), down), ...segsOf(small, down)];
  }).sort((a, b) => a.y - b.y || a.x0 - b.x0);
}

function slideOf(page, easy) {
  const { width, height, drawing } = page, sheet = { x0: 0, y0: 0, x1: width, y1: height };
  let { items } = page.visuals, backdrop = null;
  // What fills the whole page is the background of the slide.
  const full = items.findLastIndex(i => covers(i, sheet, 1));
  if (full >= 0) {
    const item = items[full];
    backdrop = item; items = items.slice(full + 1);
  }
  // Words that something was painted over later are not seen.
  const lid = items.filter(i => area(i.box) > 40);
  let pieces = page.pieces.filter(p => !(p.ink && !p.turned && lid.some(i => i.order > p.ink.order && covers(i, { x0: p.x0, x1: p.x1, y0: p.y - p.size * 0.7, y1: p.y }, 0.5))) && !(backdrop && p.ink && p.ink.order < backdrop.order));
  for (const p of pieces) if (!p.turned) p.color = tone(p); else p.color = p.alpha < 0.98 ? p.pure + Math.max(1, Math.round(p.alpha * 255)).toString(16).padStart(2, '0').toUpperCase() : p.pure || p.color;
  if (page.scanned) for (const p of pieces) if (/^[*«»¢]$/.test(p.str) && pieces.some(q => q !== p && near(q.y, p.y, 0.4 * q.size) && q.x0 > p.x1 && q.x0 - p.x1 < 2.5 * q.size)) p.str = '•'; // a bullet read as a star
  for (const p of pieces) if (/^[•▪■●○]$/.test(p.str.trim()) && p.family === 'Courier New') p.family = 'Arial'; // a bullet from a font of signs
  for (const p of pieces) if (p.thin) p.family = p.thin; // Calibri Light and the like are fonts of their own in PowerPoint
  // PowerPoint draws the line under underlined words and links itself.
  const lined = pieces.filter(p => !p.turned && (p.underline || p.href));
  if (lined.length) items = items.filter(i => {
    const b = i.box, over = i.type === 'path' && high(b) < 2.2 && wide(b) > 3 ? lined.filter(p => near((b.y0 + b.y1) / 2, p.y + 0.14 * p.size, 0.16 * p.size) && b.x0 < p.x1 && b.x1 > p.x0) : [];
    return !over.length || b.x0 < Math.min(...over.map(p => p.x0)) - 3 || b.x1 > Math.max(...over.map(p => p.x1)) + 3;
  });
  pieces = pieces.flatMap(p => { // "1. Words" written in one go: the number and the words are two parts
    const m = !p.turned && !p.hidden && p.ink?.mark;
    return m && p.str.startsWith(m.str + ' ') && m.x1 < p.x1 && m.x0 > p.x0 ? [{ ...p, str: m.str, x1: m.x0 }, { ...p, str: p.str.slice(m.str.length).trimStart(), x0: m.x1 }] : [p];
  });
  const turned = pieces.filter(p => p.turned);
  let words = pieces.filter(p => !p.turned && p.str.trim() && !(p.hidden && !page.scanned));
  const slide = { number: page.number, index: page.index, width, height, backdrop, turned, tables: [], texts: [], scanned: page.scanned, unread: page.unread };
  if (easy) {
    for (const p of words) p.used = false;
    const found = ruledTables(drawing, words, width, height);
    for (const t of found) {
      const filled = t.cells.filter(c => c.pieces.length).length;
      if (t.nested || t.xs.length < 3 || t.ys.length < 3 || filled < 0.4 * t.cells.length || isChart(t, drawing.fills)) { t.cells.forEach(c => c.pieces.forEach(p => { p.used = false; })); continue; }
      if (t.cells.some(c => c.inner)) { t.cells.forEach(c => c.inner?.forEach(o => o.cells.forEach(q => q.pieces.forEach(p => { p.used = true; c.pieces.push(p); })))); }
      fillCells(t, drawing.fills);
      for (const c of t.cells) if (c.pieces.length) c.most = mostOf(makeLines(c.pieces), c.paras, Math.min(...c.pieces.map(p => p.x0)));
      slide.tables.push(t);
      // Its lines and colours are now part of the table.
      items = items.filter(i => i.type !== 'path' || i.path.some(c => c[0] === 'C') || !holds(t, i.box, 3) || !(isBox(i.path) || i.path.every(c => c[0] !== 'C') && (wide(i.box) < 3 || high(i.box) < 3 || !i.fill)));
    }
    words = words.filter(p => !p.used);
    // Bullets that are drawn as small shapes become part of the list.
    const small = items.filter(i => i.type === 'path' && i.fill && wide(i.box) <= 9 && high(i.box) <= 9);
    items = items.filter(i => {
      const w = wide(i.box), h = high(i.box), y = (i.box.y0 + i.box.y1) / 2;
      if (i.type !== 'path' || !i.fill || w > 9 || h > 9 || w < 1.2 || h < 1.2 || w / h > 1.6 || h / w > 1.6) return true;
      const owner = words.filter(p => p.x0 > i.box.x1 && p.x0 - i.box.x1 < 2.2 * p.size && y < p.y && y > p.y - 0.8 * p.size && w < 0.6 * p.size).sort((a, b) => a.x0 - b.x0)[0];
      if (!owner || words.some(p => p !== owner && near(p.y, owner.y, 1) && p.x1 < i.box.x1 && i.box.x0 - p.x1 < 60)) return true;
      const mates = small.filter(o => o !== i && Math.abs(o.box.y0 - i.box.y0) > 4 && near(o.box.x0, i.box.x0, 1.5) && near(wide(o.box), w, 1)); // the coloured squares of a legend are no bullets
      if (!mates.length || mates.some(o => o.fill !== i.fill)) return true;
      words.push({ ...owner, str: '•', x0: i.box.x0, x1: i.box.x1, color: i.fill, bold: false, underline: false, href: undefined });
      return false;
    });
  }
  const across = joinLines(drawing.h, 'y', 'x0', 'x1'), down = joinLines(drawing.v, 'x', 'y0', 'y1');
  slide.items = items;
  slide.texts = easy ? textBlocks(words, across, down, items, width) : lineBoxes(words, across, down, segsOf(words, down));
  const shown = pieces.filter(p => !p.turned && p.str.trim() && !(p.hidden && !page.scanned));
  slide.look = easy ? lineBoxes(shown, across, down, segsOf(shown, down)) : slide.texts; // for the preview
  if (easy) {
    const top = slide.texts.filter(t => t.y0 < 0.4 * height && t.lines <= 3 && t.size >= 14).sort((a, b) => b.size - a.size || a.y0 - b.y0)[0];
    if (top && top.size >= Math.max(...slide.texts.map(t => t.size)) - 0.5) top.title = true;
  }
  return slide;
}

/** The widest box in which the lines still break where they did. `left`: where the box begins, or null. */
function mostOf(lines, paras, left) {
  let most = Infinity;
  for (let i = 1; i < lines.length; i++) if (paras.some(p => p.lines > 1 && lines[i].y > p.y + 1 && lines[i].y <= p.y1 + 1)) { const q = lines[i].segs[0].parts[0], word = (q.x1 - q.x0) * q.str.split(' ')[0].length / Math.max(1, q.str.length); most = Math.min(most, lines[i - 1].x1 - (left ?? lines[i - 1].x0) + word + 0.22 * q.size); }
  return most;
}

/** Lines that belong together: one text box with paragraphs that can be edited. */
function textBlocks(words, across, down, items, width) {
  const blocks = [];
  const panels = items.filter(i => i.type === 'path' && (i.fill || i.blend || i.stroke) && wide(i.box) > 12 && high(i.box) > 8);
  const homeOf = s => { let best = null; for (const i of panels) if (holds(i.box, { x0: s.x0, x1: s.x1, y0: s.y - 0.6 * s.size, y1: s.y }, 2) && (!best || area(i.box) <= area(best.box))) best = i; return best; };
  for (const seg of segsOf(words, down)) {
    const panel = homeOf(seg);
    let home, room = Infinity;
    for (const b of blocks) {
      const last = b.segs.at(-1), gap = seg.y - last.y;
      if (b.panel !== panel || gap < 0.75 * seg.size || gap > 2.3 * Math.max(seg.size, last.size) || Math.max(seg.size, last.size) > 1.3 * Math.min(seg.size, last.size)) continue;
      const left = near(seg.x0, b.x0, 3) || seg.x0 > b.x0 - 3 && seg.x0 - b.x0 < 4 * seg.size && seg.x0 < b.x1, right = near(seg.x1, b.x1, 3), mid = near(seg.x0 + seg.x1, last.x0 + last.x1, 5);
      if (!left && !right && (!mid || gap > 1.8 * Math.max(seg.size, last.size)) || Math.min(seg.x1, b.x1) - Math.max(seg.x0, b.x0) < Math.min(8, 0.3 * wide(seg))) continue;
      if (across.some(h => h.y > last.y + 1 && h.y < seg.y - 0.7 * seg.size && h.x0 < seg.x1 && h.x1 > seg.x0)) continue;
      if (blocks.some(o => o !== b && o.segs.some(s => near(s.y, seg.y, 0.4 * seg.size) && s.x0 < b.x1 && s.x1 > b.x0 && !hits({ x0: s.x0, x1: s.x1, y0: 0, y1: 1 }, { x0: seg.x0, x1: seg.x1, y0: 0, y1: 1 })))) continue; // this line stands beside another one: a row of labels
      if (gap < room) { room = gap; home = b; }
    }
    if (home) { home.segs.push(seg); home.x0 = Math.min(home.x0, seg.x0); home.x1 = Math.max(home.x1, seg.x1); } else blocks.push({ segs: [seg], x0: seg.x0, x1: seg.x1, panel });
  }
  return blocks.map(b => {
    const { segs, panel } = b, spread = f => Math.max(...segs.map(f)) - Math.min(...segs.map(f));
    let align = 'left';
    if (segs.length > 1) { const l = spread(s => s.x0), r = spread(s => s.x1), m = spread(s => (s.x0 + s.x1) / 2); if (l > 3 && m < 2.5 && m < r) align = 'center'; else if (l > 3 && r < 1.5) align = 'right'; }
    else {
      const s = segs[0], home = panel && wide(panel.box) < 0.9 * width ? panel.box : { x0: 0, x1: width }, off = Math.abs(s.x0 - home.x0 - (home.x1 - s.x1));
      if (off < (panel && home === panel.box ? 3 : 1.5) && s.x0 - home.x0 > 4) align = 'center';
    }
    const w = Math.max(20, b.x1 - b.x0);
    const L = align === 'center' ? b.x0 - 0.1 * w : b.x0, R = align === 'center' ? b.x1 + 0.1 * w : b.x1;
    const paras = paragraphs(makeLines(segs.flatMap(s => s.parts)), L, R);
    for (const p of paras) if (!p.tabs && !p.list && !p.number && (align !== 'left' || p.align !== 'both') && !(p.rtl && align === 'left')) p.align = align;
    const lines = makeLines(segs.flatMap(s => s.parts)), most = mostOf(lines, paras, align === 'left' ? b.x0 : null);
    for (const p of paras) if (p.list) { // the colour of the bullet, and where Arabic words begin after it
      const parts = lines.find(l => near(l.y, p.y, 1))?.parts || [], dot = parts.find(q => /^[^\p{L}\p{N}]$/u.test(q.str.trim())), rest = parts.filter(q => q !== dot && q.str.trim());
      if (dot && rest.length) { p.dot = dot.color; if (p.rtl) p.textEdge = Math.max(...rest.map(q => q.x1)); }
    }
    return { x0: b.x0, x1: b.x1, y0: segs[0].y - segs[0].size, y1: segs.at(-1).y, size: Math.max(...segs.map(s => s.size)), lines: segs.length, align, most, paras };
  });
}

/** Takes the words that were read off the scanned page, so they are not seen twice. */
function wipe(canvas, pieces, width) {
  const context = canvas.getContext('2d', { willReadFrequently: true }), k = canvas.width / width;
  for (const p of pieces) {
    const pad = Math.max(1.5, 0.07 * p.size * k), top = Math.min(p.top ?? Infinity, p.y - 0.74 * p.size), bottom = Math.max(p.bottom ?? 0, p.y + (/[gjpqy,;()Q]/.test(p.str) ? 0.24 : 0.03) * p.size);
    const x0 = Math.max(0, Math.floor(p.x0 * k - pad)), x1 = Math.min(canvas.width, Math.ceil(p.x1 * k + pad)), y0 = Math.max(0, Math.floor(top * k - pad)), y1 = Math.min(canvas.height, Math.ceil(bottom * k + pad)), w = x1 - x0, h = y1 - y0;
    if (w < 2 || h < 2) continue;
    const cut = context.getImageData(x0, y0, w, h), d = cut.data, ring = [[], [], []], at = (x, y) => (y * w + x) * 4;
    for (let x = 0; x < w; x++) for (const y of [0, h - 1]) for (let c = 0; c < 3; c++) ring[c].push(d[at(x, y) + c]);
    for (let y = 0; y < h; y++) for (const x of [0, w - 1]) for (let c = 0; c < 3; c++) ring[c].push(d[at(x, y) + c]);
    const paper = ring.map(list => list.sort((a, b) => a - b)[list.length >> 1]), calm = ring.every((list, c) => list.filter(v => Math.abs(v - paper[c]) < 16).length > 0.7 * list.length);
    if (calm) { context.fillStyle = 'rgb(' + paper.join() + ')'; context.fillRect(x0, y0, w, h); continue; }
    for (let x = 0; x < w; x++) { // on a photo or a blend: from the colour above to the colour below
      const a = at(x, 0), b = at(x, h - 1), from = [d[a], d[a + 1], d[a + 2]], to = [d[b], d[b + 1], d[b + 2]];
      for (let y = 0; y < h; y++) { const i = at(x, y), t = y / (h - 1); for (let c = 0; c < 3; c++) d[i + c] = from[c] + (to[c] - from[c]) * t; }
    }
    context.putImageData(cut, x0, y0);
  }
  return canvas;
}

/** Reads the chosen pages as slides. */
export async function readSlides(pdf, numbers, { easy = false, pictures = true, ...options } = {}) {
  const visuals = {
    list: stepsOf,
    paper: !easy && pictures, // "Exact look" keeps a scanned page as the background of its slide
    async read(page, out, list, viewport) {
      if (out.unread) { // a scan that is not read: the whole page is the slide's picture
        const { width, height } = out, scale = Math.min(3, 2200 / Math.max(width, height)), canvas = document.createElement('canvas');
        canvas.width = Math.round(width * scale); canvas.height = Math.round(height * scale);
        await page.render({ canvasContext: canvas.getContext('2d'), viewport: page.getViewport({ scale }), annotationMode: 0 }).promise;
        out.pieces = [];
        return { items: [{ type: 'picture', box: { x0: 0, y0: 0, x1: width, y1: height }, order: 0, ...await encode(canvas, true) }] };
      }
      if (out.scanned && out.paper) {
        const { width, height } = out, bytes = await encode(wipe(out.paper, out.pieces.filter(p => !p.turned), width), true);
        delete out.paper;
        return { items: [{ type: 'picture', box: { x0: 0, y0: 0, x1: width, y1: height }, order: -2, ...bytes }] };
      }
      if (out.scanned) {
        const flat = (b, color) => ({ type: 'path', box: b, path: boxPath(b), fill: color || '000000', alpha: 1, order: -1 }), d = out.drawing;
        return { items: [...d.fills.map(f => flat({ x0: f.x0, y0: f.y0, x1: f.x1, y1: f.y1 }, f.color)),
          ...d.h.map(l => flat({ x0: l.x0, x1: l.x1, y0: l.y - Math.max(0.4, l.thick || 0.5) / 2, y1: l.y + Math.max(0.4, l.thick || 0.5) / 2 }, l.color)), ...d.v.map(l => flat({ y0: l.y0, y1: l.y1, x0: l.x - Math.max(0.4, l.thick || 0.5) / 2, x1: l.x + Math.max(0.4, l.thick || 0.5) / 2 }, l.color)),
          ...(pictures ? out.pictures.map(p => ({ type: 'picture', box: { x0: p.x0, y0: p.y0, x1: p.x1, y1: p.y1 }, bytes: p.bytes, mime: p.mime, see: true, order: -1 })) : [])] };
      }
      return { items: await itemsOf(page, list, viewport, pictures) };
    }
  };
  const doc = await readDocument(pdf, numbers, { ...options, pictures: false, running: false, visuals });
  return { slides: doc.pages.map(page => slideOf(page, easy)) };
}
