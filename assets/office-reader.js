// Stage 1.53: reads PDF pages into paragraphs, tables, columns and pictures for PDF to Word and PDF to Excel.
// Everything happens on this device. Scanned pages are read with the same local English OCR engine as OCR PDF.
// All positions are in PDF points from the top left of the page as it is seen.
import * as pdfjs from './vendor/pdf.min.mjs';
import { hasRtl, readingOrder } from './text-layout.js?v=stage-1-62b';
import { correctedPage, joinedLetters, straightBrackets, UNSURE, withoutStretch } from './true-letters.js?v=stage-1-62b';
import { startOcr } from './office-ocr.js?v=stage-1-61d';
import { fontFiles, measureFont } from './office-fonts.js?v=stage-1-61d';

const { OPS, Util } = pdfjs;
const BROKEN = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFD]/g;
const BULLET = /^[\u2022\u2023\u25AA\u25AB\u25CF\u25CB\u25E6\u25A0\u25A1\u2043\u2219\u00B7\u27A2\u2713\u2714\uF0B7\uF0A7\uF0D8\uF0FC\uF076\uF0A8]\s*/;
const NUMBERED = /^(\(?(?:\d{1,3}|[a-zA-Z]|[ivxIVX]{1,5})[.)])\s+/;
const ARABIC_POINT = /^\(?[\u0621-\u064A\u0660-\u0669]{1,2}\s?[.)-]\s/;
const NUMERIC = /^[-+(]?\s*(?:[$€£¥₹]|[A-Z]{3})?\s*[-(]?\d[\d.,\s]*\)?\s*(?:%|[A-Z]{3}|CR|DR|Cr|Dr)?$/;
const median = values => { const sorted = [...values].sort((a, b) => a - b); return sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0; };
const near = (a, b, by) => Math.abs(a - b) <= by;
const hits = (a, b, pad = 0) => a.x0 < b.x1 + pad && b.x0 < a.x1 + pad && a.y0 < b.y1 + pad && b.y0 < a.y1 + pad;
const area = b => Math.max(0, b.x1 - b.x0) * Math.max(0, b.y1 - b.y0);
const overlapArea = (a, b) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));

/* ---------- fonts ---------- */
const KNOWN_FONTS = [
  [/calibri|carlito/, 'Calibri'], [/cambria|caladea/, 'Cambria'], [/arialnarrow/, 'Arial Narrow'], [/arialblack/, 'Arial Black'],
  [/arial|helvetica|liberationsans|arimo|nimbussans/, 'Arial'], [/timesnewroman|times|tinos|liberationserif|nimbusrom/, 'Times New Roman'],
  [/couriernew|courier|cousine|liberationmono/, 'Courier New'], [/verdana|dejavusans/, 'Verdana'], [/tahoma/, 'Tahoma'], [/georgia/, 'Georgia'],
  [/segoeui/, 'Segoe UI'], [/trebuchet/, 'Trebuchet MS'], [/garamond/, 'Garamond'], [/bookantiqua|palatino/, 'Book Antiqua'],
  [/centurygothic/, 'Century Gothic'], [/consolas/, 'Consolas'], [/candara/, 'Candara'], [/corbel/, 'Corbel'], [/constantia/, 'Constantia'],
  [/aptos/, 'Aptos'], [/opensans/, 'Open Sans'], [/roboto/, 'Roboto'], [/lato/, 'Lato'], [/montserrat/, 'Montserrat'], [/poppins/, 'Poppins']
];
/** Looks inside fonts whose name says nothing. The answers are kept by the font's name in the PDF. */
async function learnFonts(page, drawing, options) {
  for (const [id, glyphs] of drawing.glyphs) {
    let loaded;
    try { if (page.commonObjs.has(id)) loaded = page.commonObjs.get(id); } catch { /* not ready */ }
    if (!loaded?.name || loaded.name in options.looks) continue;
    const key = loaded.name.replace(/^[A-Z]{6}\+/, '').toLowerCase().replace(/[^a-z]/g, '');
    if (KNOWN_FONTS.some(([pattern]) => pattern.test(key))) continue;
    const look = options.looks[loaded.name] = {};
    if (/^(cidfont|tt|f|t|font|g|c)*$|^[a-z]*font[a-z]?$|^.{0,2}$/.test(key) && options.source) {
      try {
        const own = fontFiles(globalThis.PDFLib, await options.source()).get(loaded.name);
        if (own?.name) look.name = own.name;
        if (own?.weight >= 600 || own?.style & 1) look.bold = true;
        if (own?.style & 2) look.italic = true;
        if (own?.name && own.weight) continue;
      } catch { /* measured below */ }
    }
    if (!loaded.isType3Font && loaded.loadedName) try { Object.assign(look, measureFont(loaded.loadedName, glyphs)); } catch { /* the name decides */ }
  }
}
function fontOf(page, styles, name, looks = {}) {
  let loaded;
  try { if (page.commonObjs.has(name)) loaded = page.commonObjs.get(name); } catch { /* not ready */ }
  const learned = looks[loaded?.name] || {};
  const real = learned.name || String(loaded?.name || '').replace(/^[A-Z]{6}\+/, '');
  const css = String(styles?.[name]?.fontFamily || '').toLowerCase();
  const key = real.toLowerCase().replace(/[^a-z]/g, '');
  let family = KNOWN_FONTS.find(([pattern]) => pattern.test(key))?.[1];
  if (!family) family = learned.family || (/mono|consol|typewriter/.test(key + css) ? 'Courier New'
    : loaded?.isSerifFont || /serif/.test(css.replace('sans-serif', '')) || /roman|serif|cmr|minion/.test(key) && !/sans/.test(key) ? 'Times New Roman' : 'Arial');
  return {
    family, thin: /calibrilight/.test(key) ? 'Calibri Light' : /segoeuilight/.test(key) ? 'Segoe UI Light' : undefined,
    bold: Boolean(learned.bold || loaded?.bold || loaded?.black) || /bold|black|heavy|demi|medi$|[-,](bd|blk|hv|md|sb)/i.test(real),
    italic: Boolean(learned.italic || loaded?.italic) || /ital|obli|[-,](bd|b)?(it|ob|i)$/i.test(real)
  };
}

const light = color => [0, 2, 4].reduce((n, i, k) => n + parseInt(color.slice(i, i + 2), 16) * [0.3, 0.59, 0.11][k], 0);

/* ---------- what is drawn on the page: lines, boxes, colours, pictures ---------- */
const hex = (r, g, b) => [r, g, b].map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('').toUpperCase();
function colorOf(args) {
  const list = args?.length === 1 && typeof args[0] === 'object' ? args[0] : args;
  if (typeof list?.[0] === 'string' && /^#[0-9a-f]{6}$/i.test(list[0])) return list[0].slice(1).toUpperCase();
  return list?.length >= 3 ? hex(list[0], list[1], list[2]) : '000000';
}
function boxOf(matrix, x0, y0, x1, y1) {
  const points = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].map(p => Util.applyTransform(p, matrix));
  const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}
/** A blend from one colour to others in a straight line, or null. */
async function blendOf(page, id, matrix) {
  let made = null;
  try { made = await getObject(page, id); } catch { /* as a picture */ }
  if (made?.[0] !== 'RadialAxial' || made[1] !== 'axial' || made[2]) return null;
  const stops = made[3].map(([t, color]) => /^#[0-9a-f]{6}$/i.test(color) ? [t, color.slice(1).toUpperCase()] : null);
  if (stops.length < 2 || stops.includes(null)) return null;
  return { p0: Util.applyTransform(made[4], matrix), p1: Util.applyTransform(made[5], matrix), stops };
}
const channels = c => [0, 2, 4].map(i => parseInt(c.slice(i, i + 2), 16));
const colorAt = (stops, t) => {
  if (t <= stops[0][0]) return stops[0][1];
  for (let i = 1; i < stops.length; i++) if (t <= stops[i][0]) { const [a, b] = [stops[i - 1], stops[i]], k = (t - a[0]) / Math.max(1e-6, b[0] - a[0]), x = channels(a[1]), y = channels(b[1]); return hex(...x.map((v, j) => v + (y[j] - v) * k)); }
  return stops.at(-1)[1];
};
const blendAt = ({ p0, p1, stops }, x, y) => { const dx = p1[0] - p0[0], dy = p1[1] - p0[1]; return colorAt(stops, ((x - p0[0]) * dx + (y - p0[1]) * dy) / Math.max(1e-6, dx * dx + dy * dy)); };
/** A box painted with a blend, as boxes of one colour. Only a blend that jumps from colour to colour is cut. */
function bandsOf(f, blend) {
  const { p0, p1, stops } = blend, one = [{ ...f, color: blendAt(blend, (f.x0 + f.x1) / 2, (f.y0 + f.y1) / 2) }], down = Math.abs(p1[0] - p0[0]) < 0.01, long = down ? p1[1] - p0[1] : p1[0] - p0[0];
  if (!down && Math.abs(p1[1] - p0[1]) > 0.01 || !long) return one;
  const [lo, hi] = down ? ['y0', 'y1'] : ['x0', 'x1'], base = down ? p0[1] : p0[0], bands = [];
  for (let i = 0; i <= stops.length; i++) {
    const [a, b] = [stops[i - 1], stops[i]], same = !a || !b || channels(a[1]).every((v, k) => Math.abs(v - channels(b[1])[k]) < 3);
    if (!same) { if (Math.abs((b[0] - a[0]) * long) > 1.5) return one; continue; } // a soft change of colour
    const at = [a ? base + a[0] * long : long > 0 ? -Infinity : Infinity, b ? base + b[0] * long : long > 0 ? Infinity : -Infinity].sort((x, y) => x - y), from = Math.max(f[lo], at[0]), to = Math.min(f[hi], at[1]);
    if (to - from < 0.01) continue;
    const color = (a || b)[1], last = bands.find(o => o.color === color && (near(o[hi], from, 0.02) || near(o[lo], to, 0.02)));
    if (last) { last[lo] = Math.min(last[lo], from); last[hi] = Math.max(last[hi], to); } else bands.push({ ...f, color, [lo]: from, [hi]: to });
  }
  return bands.length > 1 && bands.length < 200 ? bands : one;
}
function readDrawing(page, list, base) {
  const out = { h: [], v: [], fills: [], vectors: [], images: [], inks: [], bits: [], glyphs: new Map() };
  const stack = [];
  let g = { ctm: base, fill: '000000', stroke: '000000', width: 1, font: null, size: 1, tc: 0, tw: 0, th: 1, leading: 0, rise: 0, mode: 0, alpha: 1, lineAlpha: 1, dash: false };
  const tint = (color, alpha) => alpha > 0.97 ? color : hex(...[0, 2, 4].map(i => 255 - (255 - parseInt(color.slice(i, i + 2), 16)) * alpha));
  let tm = [1, 0, 0, 1, 0, 0], lm = [1, 0, 0, 1, 0, 0], path = [], order = 0; // `order`: what is painted later lies on top
  const line = (a, b, color, thick) => {
    const dash = g.dash || undefined;
    if (near(a[1], b[1], 0.8) && Math.abs(a[0] - b[0]) >= 4) out.h.push({ y: (a[1] + b[1]) / 2, x0: Math.min(a[0], b[0]), x1: Math.max(a[0], b[0]), color, thick, dash, order });
    else if (near(a[0], b[0], 0.8) && Math.abs(a[1] - b[1]) >= 4) out.v.push({ x: (a[0] + b[0]) / 2, y0: Math.min(a[1], b[1]), y1: Math.max(a[1], b[1]), color, thick, dash, order });
    else if (Math.abs(a[0] - b[0]) < 4 && Math.abs(a[1] - b[1]) < 4 && (near(a[0], b[0], 0.3) || near(a[1], b[1], 0.3))) { out.bits.push({ x0: Math.min(a[0], b[0]), x1: Math.max(a[0], b[0]), y0: Math.min(a[1], b[1]), y1: Math.max(a[1], b[1]), color, thick }); return false; }
    else return false;
    return true;
  };
  const paint = (filled, stroked) => {
    const thick = g.width * Math.hypot(g.ctm[0], g.ctm[1]);
    for (const sub of path) {
      const xs = sub.points.map(p => p[0]), ys = sub.points.map(p => p[1]);
      if (!xs.length) continue;
      const box = { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
      const w = box.x1 - box.x0, h = box.y1 - box.y0;
      const square = !sub.curves && sub.points.every(p => (near(p[0], box.x0, 0.6) || near(p[0], box.x1, 0.6)) && (near(p[1], box.y0, 0.6) || near(p[1], box.y1, 0.6)));
      if (square && filled) {
        if (h <= 2.5 && w >= 4) out.h.push({ y: (box.y0 + box.y1) / 2, x0: box.x0, x1: box.x1, color: g.fill, thick: h, order });
        else if (w <= 2.5 && h >= 4) out.v.push({ x: (box.x0 + box.x1) / 2, y0: box.y0, y1: box.y1, color: g.fill, thick: w, order });
        else if (w <= 2.5 && h <= 4 || h <= 2.5 && w <= 4) out.bits.push({ ...box, color: g.fill, thick: Math.min(w, h), order });
        else if (w > 2.5 && h > 2.5) out.fills.push({ ...box, color: tint(g.fill, g.alpha), order, ...(g.pattern ? { pattern: g.pattern } : {}) });
      }
      if (stroked && !sub.curves) {
        let odd = false;
        for (let i = 1; i < sub.points.length; i++) if (!line(sub.points[i - 1], sub.points[i], g.stroke, thick) && Math.hypot(sub.points[i][0] - sub.points[i - 1][0], sub.points[i][1] - sub.points[i - 1][1]) > 4) odd = true;
        if (odd) out.vectors.push({ ...box, curves: 0, lines: sub.points.length });
      } else if (!square) out.vectors.push({ ...box, curves: sub.curves, lines: sub.lines, color: filled ? g.fill : g.stroke, filled });
    }
    path = [];
  };
  const addPath = ([ops, args]) => {
    let i = 0, sub;
    const at = () => Util.applyTransform([args[i++], args[i++]], g.ctm);
    const start = p => { sub = { points: p ? [p] : [], curves: 0, lines: 0 }; path.push(sub); };
    for (const op of ops) {
      if (op === OPS.rectangle) {
        const x = args[i++], y = args[i++], w = args[i++], h = args[i++];
        start();
        sub.points = [[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]].map(p => Util.applyTransform(p, g.ctm));
        sub.lines = 4;
      } else if (op === OPS.moveTo) start(at());
      else if (op === OPS.lineTo) { if (!sub) start(); sub.points.push(at()); sub.lines++; }
      else if (op === OPS.curveTo) { if (!sub) start(); at(); at(); sub.points.push(at()); sub.curves++; }
      else if (op === OPS.curveTo2 || op === OPS.curveTo3) { if (!sub) start(); at(); sub.points.push(at()); sub.curves++; }
      else if (op === OPS.closePath && sub?.points.length) sub.points.push(sub.points[0]);
    }
  };
  const nextLine = (x, y) => { lm = Util.transform(lm, [1, 0, 0, 1, x, y]); tm = lm; };
  const show = glyphs => {
    if (!Array.isArray(glyphs)) return;
    const at = Util.transform(g.ctm, Util.transform(tm, [1, 0, 0, 1, 0, g.rise]));
    let advance = 0;
    let letters = out.glyphs.get(g.font);
    if (!letters) out.glyphs.set(g.font, letters = new Map());
    let said = '', mark;
    for (const glyph of glyphs) {
      if (glyph?.unicode && glyph.fontChar && !letters.has(glyph.unicode)) letters.set(glyph.unicode, { char: glyph.fontChar, width: glyph.width });
      if (typeof glyph === 'number') {
        const before = advance;
        advance -= glyph * g.size / 1000 * g.th;
        if (glyph < -280 && !mark && /^(?:\(?(?:\d{1,3}|[a-zA-Z])[.)]|[•▪■●○])$/.test(said.trim())) mark = [said.trim(), before, advance]; // a number or bullet, then a gap
      } else if (glyph) said.length < 8 && (said += glyph.unicode || ''), advance += ((glyph.width || 0) * g.size / 1000 + g.tc + (glyph.isSpace ? g.tw : 0)) * g.th;
    }
    const end = Util.applyTransform([advance, 0], at);
    out.inks.push({ x0: Math.min(at[4], end[0]), x1: Math.max(at[4], end[0]), y: at[5], at: [at[4], at[5]], color: g.mode === 3 ? '000000' : g.mode === 1 ? g.stroke : tint(g.fill, g.alpha), hidden: g.mode === 3, pure: g.fill, alpha: g.alpha, order, pattern: g.pattern, ...(mark ? { mark: { str: mark[0], x0: Util.applyTransform([mark[1], 0], at)[0], x1: Util.applyTransform([mark[2], 0], at)[0] } } : {}) });
    tm = Util.transform(tm, [1, 0, 0, 1, advance, 0]);
  };
  const { fnArray, argsArray } = list;
  for (let n = 0; n < fnArray.length; n++) {
    const args = argsArray[n];
    order = n;
    switch (fnArray[n]) {
      case OPS.save: stack.push({ ...g }); break;
      case OPS.restore: if (stack.length) g = stack.pop(); break;
      case OPS.transform: g.ctm = Util.transform(g.ctm, args); break;
      case OPS.paintFormXObjectBegin: stack.push({ ...g }); if (args[0]) g.ctm = Util.transform(g.ctm, args[0]); break;
      case OPS.paintFormXObjectEnd: if (stack.length) g = stack.pop(); break;
      case OPS.setGState: for (const [key, value] of args[0] || []) { if (key === 'ca') g.alpha = value; if (key === 'D') g.dash = value?.[0]?.length > 0; } break;
      case OPS.setDash: g.dash = args[0]?.length > 0; break;
      case OPS.setLineWidth: g.width = args[0]; break;
      case OPS.setFillRGBColor: g.fill = colorOf(args); g.pattern = null; break;
      case OPS.setStrokeRGBColor: g.stroke = colorOf(args); break;
      case OPS.setFillColorN: g.fill = '808080'; g.pattern = args; break;
      case OPS.constructPath: addPath(args); break;
      case OPS.fill: case OPS.eoFill: paint(true, false); break;
      case OPS.stroke: case OPS.closeStroke: paint(false, true); break;
      case OPS.fillStroke: case OPS.eoFillStroke: case OPS.closeFillStroke: case OPS.closeEOFillStroke: paint(true, true); break;
      case OPS.endPath: path = []; break;
      case OPS.beginText: tm = lm = [1, 0, 0, 1, 0, 0]; break;
      case OPS.setFont: g.font = args[0]; g.size = args[1]; break;
      case OPS.setCharSpacing: g.tc = args[0]; break;
      case OPS.setWordSpacing: g.tw = args[0]; break;
      case OPS.setHScale: g.th = args[0] / 100; break;
      case OPS.setLeading: g.leading = -args[0]; break;
      case OPS.setTextRise: g.rise = args[0]; break;
      case OPS.setTextRenderingMode: g.mode = args[0] & 3; break;
      case OPS.setTextMatrix: { const m = args.length === 1 ? args[0] : args; tm = lm = [...m]; break; }
      case OPS.moveText: nextLine(args[0], args[1]); break;
      case OPS.setLeadingMoveText: g.leading = args[1]; nextLine(args[0], args[1]); break;
      case OPS.nextLine: nextLine(0, g.leading); break;
      case OPS.showText: show(args[0]); break;
      case OPS.paintImageXObject: out.images.push({ ...boxOf(g.ctm, 0, 0, 1, 1), id: args[0], ctm: g.ctm, order }); break;
      case OPS.paintInlineImageXObject: out.images.push({ ...boxOf(g.ctm, 0, 0, 1, 1), data: args[0], ctm: g.ctm, order }); break;
      case OPS.paintImageMaskXObject: case OPS.shadingFill:
        if (fnArray[n] === OPS.paintImageMaskXObject) out.vectors.push({ ...boxOf(g.ctm, 0, 0, 1, 1), curves: 9, lines: 9 }); break;
      default:
    }
  }
  chainDashes(out);
  return out;
}
/** Dotted and dashed lines are often drawn as many tiny pieces in a row: they become one line again. */
function chainDashes(out) {
  if (out.bits.length + out.h.length + out.v.length < 4 || out.bits.length > 60000) return;
  const join = (list, across, from, to, mid) => {
    const rows = new Map(), used = new Set();
    for (const b of list) { const key = Math.round(b[mid] / 0.8); for (const k of [key]) { if (!rows.has(k)) rows.set(k, []); rows.get(k).push(b); } }
    const made = [];
    for (const [key, row] of rows) {
      const all = [...row, ...(rows.get(key + 1) || []).filter(b => b[mid] - (key + 0.5) * 0.8 < 0.4)].filter(b => !used.has(b)).sort((a, b) => a[from] - b[from]);
      let chain = [];
      const close = () => {
        const gaps = chain.slice(1).filter((b, i) => b[from] - chain[i][to] > 0.35).length;
        if (chain.length >= 5 && chain.at(-1)[to] - chain[0][from] > 12) {
          chain.forEach(b => used.add(b));
          made.push({ [across]: median(chain.map(b => b[mid])), [from]: chain[0][from], [to]: Math.max(...chain.map(b => b[to])), color: chain[0].color, thick: median(chain.map(b => b.thick || 0.5)), dash: gaps > chain.length * 0.4 ? 'dot' : undefined, order: chain[0].order });
        }
        chain = [];
      };
      for (const b of all) { if (chain.length && b[from] - chain.at(-1)[to] > 6) close(); chain.push(b); }
      close();
    }
    return { made, used };
  };
  const short = (list, from, to) => list.filter(l => l[to] - l[from] < 14 && !l.dash);
  const hs = [...out.bits.filter(b => b.y1 - b.y0 <= 2.5).map(b => ({ ...b, bit: b, my: (b.y0 + b.y1) / 2 })), ...short(out.h, 'x0', 'x1').map(l => ({ ...l, line: l, my: l.y }))];
  const across = join(hs, 'y', 'x0', 'x1', 'my');
  const taken = new Set([...across.used].map(b => b.bit).filter(Boolean));
  const vs = [...out.bits.filter(b => b.x1 - b.x0 <= 2.5 && !taken.has(b)).map(b => ({ ...b, mx: (b.x0 + b.x1) / 2 })), ...short(out.v, 'y0', 'y1').map(l => ({ ...l, line: l, mx: l.x }))];
  const down = join(vs, 'x', 'y0', 'y1', 'mx');
  const goneH = new Set([...across.used].map(b => b.line)), goneV = new Set([...down.used].map(b => b.line));
  out.h = [...out.h.filter(l => !goneH.has(l)), ...across.made];
  out.v = [...out.v.filter(l => !goneV.has(l)), ...down.made];
  out.bits = [];
}

/* ---------- pictures ---------- */
const MAX_SIDE = 2200;
async function encode(canvas, photo) {
  const type = photo ? 'image/jpeg' : 'image/png';
  const blob = await new Promise((resolve, reject) => canvas.toBlob(b => b ? resolve(b) : reject(Error('A picture could not be saved.')), type, 0.9));
  const bytes = new Uint8Array(await blob.arrayBuffer());
  canvas.width = canvas.height = 0;
  return { bytes, mime: type };
}
function getObject(page, id) {
  return new Promise(resolve => {
    const store = id.startsWith('g_') ? page.commonObjs : page.objs;
    const timer = setTimeout(() => resolve(null), 8000);
    try { store.get(id, value => { clearTimeout(timer); resolve(value); }); } catch { clearTimeout(timer); resolve(null); }
  });
}
/** The picture as it appears on the page (turned the right way), without any text that lies over it. */
async function pictureOf(page, image, under = false) {
  const source = image.data || await getObject(page, image.id);
  if (!source) return null;
  const wide = source.width, high = source.height;
  if (!wide || !high) return null;
  let from = source.bitmap;
  let see = false;
  if (!from) {
    const { data, kind } = source;
    if (!data || !kind) return null;
    from = document.createElement('canvas'); from.width = wide; from.height = high;
    const context = from.getContext('2d'), pixels = context.createImageData(wide, high), to = pixels.data;
    if (kind === 3) to.set(data.subarray(0, to.length));
    else if (kind === 2) for (let i = 0, j = 0; j < to.length; i += 3, j += 4) { to[j] = data[i]; to[j + 1] = data[i + 1]; to[j + 2] = data[i + 2]; to[j + 3] = 255; }
    else { const row = (wide + 7) >> 3; for (let y = 0, j = 0; y < high; y++) for (let x = 0; x < wide; x++, j += 4) { const on = data[y * row + (x >> 3)] >> (7 - (x & 7)) & 1 ? 255 : 0; to[j] = to[j + 1] = to[j + 2] = on; to[j + 3] = 255; } }
    context.putImageData(pixels, 0, 0);
  }
  const boxW = image.x1 - image.x0, boxH = image.y1 - image.y0;
  const m = image.ctm, turned = Math.abs(m[1]) > Math.abs(m[0]);
  const scale = Math.min(1, MAX_SIDE / Math.max(wide, high));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round((turned ? high : wide) * scale)); canvas.height = Math.max(1, Math.round((turned ? wide : high) * scale));
  const context = canvas.getContext('2d');
  const kx = canvas.width / boxW, ky = canvas.height / boxH;
  // The unit square of a PDF picture runs upwards, the bitmap runs downwards.
  context.setTransform(m[0] * kx, m[1] * ky, m[2] * kx, m[3] * ky, (m[4] - image.x0) * kx, (m[5] - image.y0) * ky);
  context.transform(1 / wide, 0, 0, -1 / high, 0, 1);
  context.drawImage(from, 0, 0);
  context.setTransform(1, 0, 0, 1, 0, 0);
  const sample = context.getImageData(0, 0, canvas.width, canvas.height).data;
  const colors = new Set();
  let pale = 0, seen = 0;
  for (let i = 0, stride = Math.max(4, Math.floor(sample.length / 4 / 4000) * 4); i < sample.length; i += stride) {
    if (sample[i + 3] < 250) see = true;
    colors.add(sample[i] >> 3 << 10 | sample[i + 1] >> 3 << 5 | sample[i + 2] >> 3);
    pale += Math.min(sample[i], sample[i + 1], sample[i + 2]); seen++;
  }
  // A pale picture under the words, such as a watermark: its white becomes clear glass. It looks the same on paper,
  // and it no longer hides words and lines where an app can only show pictures on top (Excel).
  if (under && !see && pale / seen > 150) {
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height), d = pixels.data;
    for (let i = 0; i < d.length; i += 4) {
      const white = Math.min(d[i], d[i + 1], d[i + 2]), ink = 255 - white;
      if (ink < 6) { d[i] = d[i + 1] = d[i + 2] = d[i + 3] = 0; continue; }
      for (let k = 0; k < 3; k++) d[i + k] = Math.round((d[i + k] - white) * 255 / ink);
      d[i + 3] = ink;
    }
    context.putImageData(pixels, 0, 0);
    return { ...await encode(canvas, false), glass: true };
  }
  return { ...await encode(canvas, !see && colors.size > 180), ...(colors.size < 2 ? { oneColour: true } : {}) };
}
async function cropOf(page, box, sharp = 3) {
  const scale = Math.min(sharp, 1800 / Math.max(box.x1 - box.x0, box.y1 - box.y0));
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil((box.x1 - box.x0) * scale)); canvas.height = Math.max(1, Math.ceil((box.y1 - box.y0) * scale));
  await page.render({ canvasContext: canvas.getContext('2d'), viewport, transform: [1, 0, 0, 1, -box.x0 * scale, -box.y0 * scale], background: '#fff', annotationMode: 0 }).promise;
  return encode(canvas, false);
}
/** Small marks that belong to the words beside them: on the same line, and close by. */
const besideWords = (box, pieces, fits = () => true) => pieces.some(p => !p.turned && !p.hidden && box.y1 - box.y0 < 1.4 * p.size && (box.y0 + box.y1) / 2 < p.y + 0.2 * p.size && (box.y0 + box.y1) / 2 > p.y - p.size
  && Math.max(p.x0 - box.x1, box.x0 - p.x1) < 1.6 * p.size && Math.max(p.x0 - box.x1, box.x0 - p.x1) > -0.5 && fits(p.str.trim()));
/** A currency sign drawn with lines stands beside an amount; other small shapes are bullets. */
const signFor = (box, pieces) => besideWords(box, pieces, text => /^\(?-?\d[\d,. ]*[.,]\d\d\)?(\s|$)/.test(text));
/** Logos and drawings made of shapes: groups of shapes that are not simple boxes. */
function drawingsOf(drawing, items, width, height) {
  const inside = box => items.filter(i => (i.x0 + i.x1) / 2 > box.x0 && (i.x0 + i.x1) / 2 < box.x1 && i.y - i.size * 0.35 > box.y0 && i.y - i.size * 0.35 < box.y1);
  const groups = [];
  const shapes = drawing.vectors.filter(v => v.curves || v.lines > 1 || area(v) > 1);
  const crowd = shapes.length > 6 ? drawing.images.filter(i => area(i) < width * height * 0.15).map(i => ({ ...i, curves: 9, lines: 0, soft: true })) : [];
  for (const v of [...shapes, ...crowd]) {
    if (v.x1 < 0 || v.y1 < 0 || v.x0 > width || v.y0 > height) continue;
    if (area(v) > width * height * 0.5) continue;
    if (v.curves <= 8 && v.lines >= 2 && inside(v).length && shapes.filter(o => hits(o, v, 20)).length <= 4) { if (v.filled) drawing.fills.push(v); continue; } // a rounded box around words
    let box = { x0: v.x0, y0: v.y0, x1: v.x1, y1: v.y1, n: 1, soft: !!v.soft };
    for (let i = groups.length - 1; i >= 0; i--) if (hits(groups[i], box, 7)) {
      const [old] = groups.splice(i, 1);
      box = { x0: Math.min(old.x0, box.x0), y0: Math.min(old.y0, box.y0), x1: Math.max(old.x1, box.x1), y1: Math.max(old.y1, box.y1), n: old.n + box.n, soft: old.soft && box.soft };
      i = groups.length;
    }
    groups.push(box);
  }
  const pictures = [], dots = [];
  for (const box of groups) {
    if (box.soft) continue; // only photographs
    const w = box.x1 - box.x0, h = box.y1 - box.y0;
    if (w < 8 && h < 8) { if (w > 1.2 && h > 1.2) dots.push(box); continue; }
    if (w < 6 || h < 6) continue;
    for (const f of drawing.fills) if (hits(f, box) && area(f) < width * height * 0.4 && area(f) < area(box) * 4) {
      box.x0 = Math.min(box.x0, f.x0); box.y0 = Math.min(box.y0, f.y0); box.x1 = Math.max(box.x1, f.x1); box.y1 = Math.max(box.y1, f.y1);
    }
    box.x0 = Math.max(0, box.x0 - 1); box.y0 = Math.max(0, box.y0 - 1); box.x1 = Math.min(width, box.x1 + 1); box.y1 = Math.min(height, box.y1 + 1);
    const words = inside(box);
    if (words.reduce((n, i) => n + i.str.length, 0) > (box.n > 12 ? 500 : 160) || area(box) > width * height * 0.6) continue;
    pictures.push({ ...box, words });
  }
  return { pictures, dots };
}

/* ---------- text pieces and lines ---------- */
function textPieces(page, content, drawing, viewport, looks) {
  const cache = new Map();
  const pieces = [];
  for (const item of content.items) {
    if (!item.str || !item.str.trim()) continue;
    const m = Util.transform(viewport.transform, item.transform);
    const size = Math.hypot(m[2], m[3]);
    if (size < 1) continue;
    const angle = Math.atan2(m[1], m[0]) * 180 / Math.PI;
    if (Math.abs(angle) > 3) {
      const ink = drawing.inks.find(i => near(i.at[0], m[4], 2) && near(i.at[1], m[5], 2));
      const along = pieces.at(-1);
      // Letters that go on along the same slanted line are one piece of writing.
      if (along?.turned && near(along.angle, angle, 1) && near(along.size, size, 0.5)) {
        const dx = m[4] - along.at[0], dy = m[5] - along.at[1], a = angle * Math.PI / 180, forth = dx * Math.cos(a) + dy * Math.sin(a), side = dy * Math.cos(a) - dx * Math.sin(a);
        if (Math.abs(side) < 0.3 * size && forth > along.w - size && forth < along.w + 0.9 * size) { along.str += (forth - along.w > 0.15 * size ? ' ' : '') + item.str.trim(); along.w = forth + item.width; continue; }
      }
      pieces.push({ ...fontOf(page, content.styles, item.fontName, looks), turned: true, str: item.str.trim(), size, angle, at: [m[4], m[5]], y: m[5], x0: m[4], x1: m[4] + size, w: item.width, color: ink?.color || '000000', pure: ink?.pure || '000000', alpha: ink?.alpha ?? 1 });
      continue;
    }
    let str = item.str.replace(/^[\uF0B7\uF0A7\uF0A8\uF076](?=\s|$)/, '•').replace(/[\uFB50-\uFDFF\uFE70-\uFEFC]+/g, s => s.normalize('NFKC')).replace(/[\u00AD\u200B]/g, '').replace(/\u00A0/g, ' ');
    if (hasRtl(str)) str = str.replaceAll(UNSURE, '').replace(/\s+(?=[\u064B-\u065F\u0670])/g, '');
    const lead = str.length - str.trimStart().length, trail = str.length - str.trimEnd().length;
    const each = Math.min(0.3 * size, item.width / Math.max(1, str.length));
    str = str.trim();
    if (!str) continue;
    const [near0, near1] = mostlyRtl(str) ? [trail, lead] : [lead, trail]; // Arabic starts at the right
    const x0 = m[4] + near0 * each, x1 = Math.max(x0 + 0.5, m[4] + item.width - near1 * each);
    if (x1 < 0 || x0 > viewport.width || m[5] < 0 || m[5] > viewport.height + size) continue; // off the page
    if (!cache.has(item.fontName)) cache.set(item.fontName, fontOf(page, content.styles, item.fontName, looks));
    pieces.push({ str, size, x0, x1, y: m[5], ...cache.get(item.fontName), color: '000000', bare: item.width === 0, raw: [m[4], m[4] + item.width], lead: lead > 0, trail: trail > 0 });
    const made = pieces.at(-1);
    if (made.family === 'Courier New' && str.length > 2) { // typewriter fonts that are narrower than Courier New
      const k = Math.round((x1 - x0) / (str.length * 0.6 * size) * 20) * 5;
      if (k >= 60 && k <= 95) made.narrow = k;
    }
  }
  joinedLetters(pieces.filter(p => !p.turned));
  for (let i = pieces.length - 1; i >= 0; i--) if (!pieces[i].str) pieces.splice(i, 1);
  // Arabic vowel signs placed on their own join the word whose last letter they stand on.
  for (let i = pieces.length - 1; i >= 0; i--) {
    const sign = pieces[i];
    if (sign.turned || !(/^[\u064B-\u065F\u0670]+$/.test(sign.str) || sign.bare && hasRtl(sign.str) && sign.str.length < 3)) continue; // some fonts draw single letters this way too
    const home = pieces.filter(p => p !== sign && !p.turned && !p.bare && hasRtl(p.str) && near(p.y, sign.y, 0.5 * sign.size)).sort((a, b) => Math.abs(a.x0 - sign.x0) - Math.abs(b.x0 - sign.x0))[0];
    if (home && Math.abs(home.x0 - sign.x0) < 0.9 * sign.size) { home.str += sign.str; pieces.splice(i, 1); }
  }
  // Give every piece the colour it was drawn with.
  const inks = [...drawing.inks].sort((a, b) => a.y - b.y);
  for (const p of pieces) {
    if (p.turned) continue;
    let best, most = 0;
    let lo = 0, hi = inks.length;
    while (lo < hi) { const mid = lo + hi >> 1; if (inks[mid].y < p.y - 1.5) lo = mid + 1; else hi = mid; }
    for (; lo < inks.length && inks[lo].y <= p.y + 1.5; lo++) {
      const shared = Math.min(inks[lo].x1, p.x1) - Math.max(inks[lo].x0, p.x0);
      if (shared > most) { most = shared; best = inks[lo]; }
    }
    if (best) { p.color = best.color; p.hidden = best.hidden; p.ink = best; }
  }
  // The same words printed twice with a tiny shift (a fake bold or shadow) count once.
  const seen = new Map();
  return pieces.filter(p => {
    if (p.turned && !/[\p{L}\p{N}]/u.test(p.str)) return false;
    const key = p.str, list = seen.get(key) || [];
    const twin = list.find(q => near(q.x0, p.x0, 1.2) && near(q.y, p.y, 1.2));
    if (twin) { if (!p.turned) twin.bold = true; return false; }
    list.push(p); seen.set(key, list);
    return true;
  });
}
/** Lines of pieces from top to bottom. Each line holds segments: pieces with only word-sized gaps between them. */
export function makeLines(pieces) {
  const lines = [];
  for (const p of [...pieces].sort((a, b) => a.y - b.y || a.x0 - b.x0)) {
    let home;
    for (let i = lines.length - 1; i >= 0 && i > lines.length - 8; i--) {
      const l = lines[i], big = Math.max(l.size, p.size), small = Math.min(l.size, p.size);
      const reach = small < 0.78 * big ? 0.5 * big : 0.3 * big;
      if (Math.abs(l.y - p.y) < reach && (reach === 0.3 * big || l.parts.some(q => p.x0 - q.x1 < 0.4 * big && q.x0 - p.x1 < 0.4 * big))) { home = l; break; }
    }
    if (home) {
      home.parts.push(p);
      if (p.size > home.size) { home.size = p.size; home.y = p.y; }
    } else lines.push({ y: p.y, size: p.size, parts: [p] });
  }
  // Raised or lowered small characters (m², H₂O) join the line they stand in.
  for (let i = lines.length - 1; i >= 0; i--) {
    const small = lines[i];
    if (small.parts.length > 6) continue;
    const home = lines.find(l => l !== small && small.size < 0.8 * l.size && Math.abs(l.y - small.y) < 0.55 * l.size
      && small.parts.every(p => l.parts.some(q => p.x0 - q.x1 < 0.25 * l.size && p.x0 - q.x1 > -1.5)));
    if (home) { home.parts.push(...small.parts); lines.splice(i, 1); }
  }
  for (const line of lines) {
    line.parts.sort((a, b) => a.x0 - b.x0);
    line.segs = [];
    let seg;
    for (const p of line.parts) {
      const gap = seg ? p.x0 - seg.x1 : 0;
      const marker = seg?.parts.length === 1 && (seg.parts[0].str.replace(BULLET, '') === '' || NUMBERED.test(seg.parts[0].str + ' '));
      const limit = marker ? 4 * Math.max(9, line.size) : (/[:.]$/.test(seg?.parts.at(-1).str || '') ? 1.3 : 1.05) * Math.max(6, line.size);
      if (!seg || gap > limit || gap > 0.45 * line.size && p.panel !== seg.parts.at(-1).panel) { seg = { x0: p.x0, x1: p.x1, parts: [p], y: line.y, size: line.size }; line.segs.push(seg); }
      else { seg.parts.push(p); seg.x1 = Math.max(seg.x1, p.x1); }
    }
    line.x0 = line.segs[0].x0;
    line.x1 = Math.max(...line.segs.map(s => s.x1));
  }
  return lines.sort((a, b) => a.y - b.y);
}
const sameLook = (a, b) => a.family === b.family && near(a.size, b.size, 0.35) && a.bold === b.bold && a.italic === b.italic && a.color === b.color && a.underline === b.underline && a.href === b.href && a.up === b.up && a.narrow === b.narrow;
/** The larger share of the letters decides the direction, as in readingOrder. */
const mostlyRtl = text => hasRtl(text) && (text.match(/[\u0590-\u064A\u066E-\u06D3\u06FA-\u06FF\uFB1D-\uFEFC]/g)?.length || 0) >= (text.match(/\p{L}/gu)?.length || 0) / 2;
/** Styled text runs of one segment, in reading order. */
export function runsOf(seg) {
  let parts = seg.parts;
  // In justified Arabic a word's last letter can start where the rest of the line seems to start.
  for (let i = 1; i < parts.length; i++) {
    const [wide, last] = [parts[i - 1], parts[i]];
    const w = last.x1 - last.x0;
    if (hasRtl(last.str) && hasRtl(wide.str) && w < last.size && w < (wide.x1 - wide.x0) / 2 && last.x0 - wide.x0 < 0.1 * last.size) {
      parts = [...parts]; parts[i - 1] = { ...last, x0: wide.x0, x1: wide.x0 + w }; parts[i] = { ...wide, x0: wide.x0 + w };
    }
  }
  const all = parts.map(p => p.str).join(' ');
  const rtl = mostlyRtl(all);
  if (hasRtl(all) && parts.length > 1) parts = readingOrder(parts, p => p.str);
  const runs = [];
  let last;
  for (const p of parts) {
    const up = p.size < 0.8 * seg.size && seg.y - p.y > 0.14 * seg.size ? 'super' : p.size < 0.8 * seg.size && p.y - seg.y > 0.05 * seg.size ? 'sub' : undefined;
    const look = { family: p.family, size: up ? seg.size : p.size, bold: p.bold, italic: p.italic, color: p.color, underline: p.underline, href: p.href, up, narrow: p.narrow };
    const gap = last ? (rtl ? last.x0 - p.x1 : p.x0 - last.x1) : 0;
    let joined = last && Math.abs(gap) <= 0.13 * Math.max(p.size, 4);
    if (rtl && last?.raw && p.raw && hasRtl(last.str) && hasRtl(p.str)) { // joined shapes reach under the next letter
      const over = (p.raw[1] - last.raw[0]) / p.size;
      joined = last.trail || p.lead ? over > 0.42 || over > 0.2 && /ر$/.test(last.str) && /^ا(?!ل)/.test(p.str) : over > -0.07;
    }
    // A wide gap was made with several spaces.
    const text = (last && !joined ? ' '.repeat(gap > 0.62 * p.size ? Math.min(12, Math.round(gap / (0.24 * p.size))) : 1) : '') + p.str;
    const prev = runs.at(-1);
    if (prev && sameLook(prev, look)) prev.text += text;
    else {
      if (prev && text[0] === ' ' && prev.underline && !look.underline) runs.push({ ...look, text });
      else runs.push({ ...look, text });
    }
    last = p;
  }
  if (rtl || hasRtl(all)) {
    for (const run of runs) run.text = withoutStretch(run.text);
    if (runs.length === 1) runs[0].text = straightBrackets(runs[0].text);
    else { const whole = runs.map(run => run.text).join('\u0001'), fixed = straightBrackets(whole).split('\u0001'); if (fixed.length === runs.length) fixed.forEach((t, i) => { runs[i].text = t; }); }
  }
  return { runs, rtl };
}
const segText = seg => runsOf(seg).runs.map(r => r.text).join('');

/* ---------- tables drawn with lines ---------- */
function joinLines(list, across, from, to) {
  const out = [];
  for (const l of [...list].sort((a, b) => a[across] - b[across] || a[from] - b[from])) {
    const same = out.find(o => !o.dash === !l.dash && near(o[across], l[across], 1.6) && l[from] <= o[to] + 3 && l[to] >= o[from] - 3);
    if (same) { same[from] = Math.min(same[from], l[from]); same[to] = Math.max(same[to], l[to]); if (l.order > same.order) same.order = l.order; }
    else out.push({ ...l });
  }
  return out;
}
const steps = (values, by) => {
  const out = [];
  for (const v of values.sort((a, b) => a - b)) if (!out.length || v - out.at(-1) > by) out.push(v);
  return out;
};
function ruledTables(drawing, pieces, width, height) {
  const hs = joinLines(drawing.h, 'y', 'x0', 'x1').filter(l => l.x1 - l.x0 >= 8);
  const vs = joinLines(drawing.v, 'x', 'y0', 'y1').filter(l => l.y1 - l.y0 >= 6);
  const parent = [...hs, ...vs].map((_, i) => i);
  const find = i => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  hs.forEach((h, i) => vs.forEach((v, j) => {
    if (v.x >= h.x0 - 3 && v.x <= h.x1 + 3 && h.y >= v.y0 - 3 && h.y <= v.y1 + 3) parent[find(i)] = find(hs.length + j);
  }));
  const groups = new Map();
  hs.forEach((h, i) => { const k = find(i); if (!groups.has(k)) groups.set(k, { h: [], v: [] }); groups.get(k).h.push(h); });
  vs.forEach((v, j) => { const k = find(hs.length + j); if (!groups.has(k)) groups.set(k, { h: [], v: [] }); groups.get(k).v.push(v); });
  const tables = [];
  const reach = g => (Math.max(...g.h.map(l => l.x1), 0) - Math.min(...g.h.map(l => l.x0), 0)) * (Math.max(...g.v.map(l => l.y1), 0) - Math.min(...g.v.map(l => l.y0), 0));
  for (const { h, v } of [...groups.values()].sort((a, b) => reach(a) - reach(b))) { // the small ones first: a table can stand inside a cell
    if (h.length < 2 || !v.length) continue;
    const xs = steps([...v.map(l => l.x), Math.min(...h.map(l => l.x0)), Math.max(...h.map(l => l.x1))], 4);
    const ys = steps([...h.map(l => l.y), Math.min(...v.map(l => l.y0)), Math.max(...v.map(l => l.y1))], 4);
    const C = xs.length - 1, R = ys.length - 1;
    if (C < 1 || R < 1 || C * R < 2 || C > 60 || R > 400) continue;
    const vAt = (x, y) => v.some(l => near(l.x, x, 4) && l.y0 <= y && l.y1 >= y);
    const hAt = (y, x) => h.some(l => near(l.y, y, 4) && l.x0 <= x && l.x1 >= x);
    const id = Array.from({ length: R * C }, (_, i) => i);
    const root = i => { while (id[i] !== i) i = id[i]; return i; };
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
      const my = (ys[r] + ys[r + 1]) / 2, mx = (xs[c] + xs[c + 1]) / 2;
      if (c + 1 < C && !vAt(xs[c + 1], my)) id[root(r * C + c + 1)] = root(r * C + c);
      if (r + 1 < R && !hAt(ys[r + 1], mx)) id[root((r + 1) * C + c)] = root(r * C + c);
    }
    const cells = new Map();
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
      const k = root(r * C + c), cell = cells.get(k) || { r0: r, r1: r, c0: c, c1: c, n: 0 };
      cell.r0 = Math.min(cell.r0, r); cell.r1 = Math.max(cell.r1, r); cell.c0 = Math.min(cell.c0, c); cell.c1 = Math.max(cell.c1, c); cell.n++;
      cells.set(k, cell);
    }
    let list = [];
    for (const [k, cell] of cells) {
      if (cell.n === (cell.r1 - cell.r0 + 1) * (cell.c1 - cell.c0 + 1)) list.push(cell);
      else for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) if (root(r * C + c) === k) list.push({ r0: r, r1: r, c0: c, c1: c });
    }
    if (list.length < 2) continue;
    const box = { x0: xs[0], y0: ys[0], x1: xs[C], y1: ys[R] };
    const words = pieces.filter(p => !p.turned && !p.used && p.x0 >= box.x0 - 3 && (p.x0 + p.x1) / 2 < box.x1 && p.y - p.size * 0.3 > box.y0 && p.y - p.size * 0.3 < box.y1);
    if (!words.length) continue;
    for (const cell of list) {
      cell.box = { x0: xs[cell.c0], x1: xs[cell.c1 + 1], y0: ys[cell.r0], y1: ys[cell.r1 + 1] };
      cell.pieces = [];
    }
    for (const p of words) {
      const cx = Math.max(box.x0 + 0.1, Math.min((p.x0 + p.x1) / 2, p.x0 + p.size)), cy = p.y - p.size * 0.3;
      const cell = list.find(c => cx >= c.box.x0 && cx < c.box.x1 && cy >= c.box.y0 && cy < c.box.y1);
      if (cell) { cell.pieces.push(p); p.used = true; }
    }
    // Rows drawn with lines but columns without: the gaps between the words show the columns better.
    const loose = C === 1 && list.filter(c => c.pieces.length && makeLines(c.pieces).some(l => l.segs.length > 1)).length > 0.4 * list.length && list.length > 2;
    if (loose || list.filter(c => c.pieces.length).length < 2) { words.forEach(p => { p.used = false; }); continue; }
    // Each side of a cell shows the line that is really there: solid, dotted or none.
    const side = (lines, at, from, to, value, a, b) => {
      let got = 0, best;
      for (const l of lines) if (near(l[at], value, 4)) { const n = Math.min(l[to], b) - Math.max(l[from], a); if (n > 0) { got += n; if (!best || (best.dash && !l.dash) || !best.dash === !l.dash && n > best.n) best = { n, dash: l.dash, thick: l.thick, color: l.color }; } }
      return got > 0.5 * (b - a) ? best : null;
    };
    for (const cell of list) {
      const b = cell.box;
      cell.sides = { top: side(h, 'y', 'x0', 'x1', b.y0, b.x0, b.x1), left: side(v, 'x', 'y0', 'y1', b.x0, b.y0, b.y1), bottom: side(h, 'y', 'x0', 'x1', b.y1, b.x0, b.x1), right: side(v, 'x', 'y0', 'y1', b.x1, b.y0, b.y1) };
    }
    const color = h[0].color || '000000';
    tables.push({ type: 'table', ruled: true, ...box, xs, ys, cells: list, color, thick: median([...h, ...v].map(l => l.thick || 0.5)) });
  }
  // A page frame around everything is not a table when real tables sit inside it.
  const kept = tables.filter(t => { const frame = area(t) > width * height * 0.7 && t.cells.length <= 3; if (frame) t.cells.forEach(c => c.pieces.forEach(p => { p.used = false; })); return !frame; });
  return kept.map(t => {
    const home = kept.filter(o => o !== t && area(o) > area(t)).sort((a, b) => area(a) - area(b)).flatMap(o => o.cells).find(c => c.box.x0 <= t.x0 + 2 && c.box.x1 >= t.x1 - 2 && c.box.y0 <= t.y0 + 2 && c.box.y1 >= t.y1 - 2);
    if (home) { (home.inner ||= []).push(t); t.nested = true; }
    return splitRows(t);
  });
}
/** Bars of different lengths that start at one edge: a chart, not a table. */
function isChart(t, fills) {
  if (t.cells.filter(c => c.pieces.length).length > 0.4 * t.cells.length) return false;
  const bars = fills.filter(f => f.color !== 'FFFFFF' && area(f) < 0.5 * area(t) && overlapArea(f, t) > 0.9 * area(f));
  const uneven = (edge, end) => bars.some(b => steps(bars.filter(o => near(o[edge], b[edge], 1)).map(o => o[end]), 2).length >= 3);
  return uneven('x0', 'x1') || uneven('y1', 'y0');
}
/** Tables with column lines but no row lines: use the text lines as rows. */
function splitRows(table) {
  const C = table.xs.length - 1;
  if (C < 2) return table;
  for (let r = table.ys.length - 2; r >= 0; r--) {
    const cells = table.cells.filter(c => c.r0 <= r && c.r1 >= r);
    if (cells.some(c => c.r0 !== c.r1 || c.inner)) continue;
    const rows = cells.map(c => makeLines(c.pieces));
    const numeric = rows.some(lines => lines.length >= 2 && lines.every(l => NUMERIC.test(l.segs.map(segText).join(' '))));
    if (!numeric) continue;
    const marks = steps(rows.flat().map(l => l.y).filter(y => rows.filter(lines => lines.some(l => near(l.y, y, 2))).length >= 2), 3);
    if (marks.length < 2) continue;
    const cuts = marks.slice(1).map((y, i) => (y + marks[i]) / 2 - 1);
    const edges = [table.ys[r], ...cuts, table.ys[r + 1]];
    table.ys.splice(r + 1, 0, ...cuts);
    table.cells = table.cells.filter(c => !cells.includes(c));
    for (const c of table.cells) if (c.r0 > r) { c.r0 += cuts.length; c.r1 += cuts.length; }
    for (const cell of cells) for (let k = 0; k < edges.length - 1; k++) {
      table.cells.push({ r0: r + k, r1: r + k, c0: cell.c0, c1: cell.c1, box: { ...cell.box, y0: edges[k], y1: edges[k + 1] }, noTop: k > 0, noBottom: k < edges.length - 2, sides: cell.sides,
        pieces: cell.pieces.filter(p => { const y = p.y - p.size * 0.3; return y >= edges[k] - (k ? 0 : 9) && y < edges[k + 1]; }) });
    }
  }
  return table;
}

/* ---------- tables without lines ---------- */
function openTable(lines, start, hRules) {
  // Collect rows that keep the same gaps between their pieces.
  const multi = l => !l.block && l.segs.length >= 2;
  if (!multi(lines[start])) return null;
  let end = start, rows = [lines[start]];
  for (let i = start + 1; i < lines.length; i++) {
    const l = lines[i], before = lines[i - 1];
    if (l.block || l.y - before.y > 4.2 * Math.max(l.size, before.size, 8)) break;
    if (multi(l)) { rows.push(l); end = i; continue; }
    // One piece only: a wrapped cell or a section title, when the table goes on right after it.
    const next = lines[i + 1];
    if (!next || next.block || !multi(next)) { if (!next || next.block || !lines[i + 2] || lines[i + 2].block || !multi(lines[i + 2])) break; }
    if (l.x1 - l.x0 > 0.75 * (Math.max(...rows.map(r => r.x1)) - Math.min(...rows.map(r => r.x0)))) break;
    rows.push(l);
  }
  rows = lines.slice(start, end + 1);
  const full = rows.filter(multi);
  if (full.length < 2) return null;
  // Column gaps: places across the page that stay empty in nearly every row.
  const x0 = Math.min(...rows.map(r => r.x0)), x1 = Math.max(...rows.map(r => r.x1));
  const cells = Math.ceil(x1 - x0) + 1, ink = new Uint16Array(cells);
  for (const r of full) { for (const s of r.segs) for (let x = Math.max(0, Math.floor(s.x0 - x0)); x < Math.min(cells, Math.ceil(s.x1 - x0)); x++) ink[x]++; }
  const allow = full.length >= 6 ? Math.floor(full.length * 0.14) : 0;
  // A row of column titles shows every column, also one that is almost empty (few credits on a bank statement).
  const most = Math.max(...full.map(r => r.segs.length));
  const titles = most < 3 ? null : full.slice(0, 3).find(r => r.segs.length === most && !r.segs.some(s => NUMERIC.test(segText(s))));
  if (titles) for (const s of titles.segs) for (let x = Math.max(0, Math.floor(s.x0 - x0)); x < Math.min(cells, Math.ceil(s.x1 - x0)); x++) ink[x] += allow;
  const gaps = [];
  for (let x = 0, from = -1; x <= cells; x++) {
    if (x < cells && ink[x] <= allow) { if (from < 0) from = x; }
    else if (from >= 0) { if (from > 0 && x < cells && x - from >= 3) gaps.push([from + x0, x + x0]); from = -1; }
  }
  const cuts = gaps.map(([a, b]) => (a + b) / 2)
    .filter((c, i, all) => { // each column needs words in a fair share of the rows
      const left = i ? all[i - 1] : -Infinity;
      if (titles?.segs.some(s => s.x1 <= c + 1 && s.x0 >= left - 1)) return true;
      return full.filter(r => r.segs.some(s => s.x1 <= c + 1 && s.x0 >= left - 1)).length >= Math.max(2, full.length * 0.2);
    });
  const columns = cuts.length + 1;
  if (columns < 2 || (columns === 2 && full.length < 3)) return null;
  if (full.filter(r => r.segs.length >= Math.min(columns, 2)).length < 2) return null;
  const xs = [x0 - 3, ...cuts, x1 + 3];
  if (columns === 2 && full.every(l => { const t = segText(l.segs[0]) + ' '; return BULLET.test(t) || NUMBERED.test(t); })) return null;
  if (columns === 2) { // two blocks of ordinary writing side by side are not a table
    const chars = full.map(r => segText(r.segs[0]).length);
    if (median(chars) > 60) return null;
  }
  // Rows: lines that only continue the row above are joined to it.
  const pitch = median(full.slice(1).map((r, i) => r.y - full[i].y));
  const grid = [];
  const colOf = x => { let c = 0; while (c < columns - 1 && x >= cuts[c]) c++; return c; };
  const ruleBetween = (a, b) => hRules.some(h => h.y > a + 1 && h.y < b - 1 && h.x1 - h.x0 > (x1 - x0) * 0.6);
  const spaced = rows.filter((r, i) => i && ruleBetween(rows[i - 1].y, r.y)).length;
  for (const [i, line] of rows.entries()) {
    const placed = [];
    for (const s of line.segs) {
      let parts = [s];
      const a = colOf(s.x0 + 1), b = colOf(s.x1 - 1);
      if (a !== b && s.parts.length > 1) { // words that sit close together but belong to different columns
        const byCol = new Map();
        for (const p of s.parts) { const c = colOf((p.x0 + p.x1) / 2); if (!byCol.has(c)) byCol.set(c, []); byCol.get(c).push(p); }
        if (s.parts.every(p => colOf(p.x0 + 1) === colOf(p.x1 - 1))) parts = [...byCol.values()].map(ps => ({ x0: ps[0].x0, x1: ps.at(-1).x1, parts: ps }));
      }
      for (const part of parts) placed.push({ c0: colOf(part.x0 + 1), c1: Math.max(colOf(part.x0 + 1), colOf(part.x1 - 1)), pieces: part.parts });
    }
    const prev = grid.at(-1);
    const gap = i ? line.y - rows[i - 1].y : 0;
    // A new figure under a figure is a new row, also when lines are only drawn between groups of rows.
    const figures = placed.filter(p => NUMERIC.test(p.pieces.map(q => q.str).join(' '))).map(p => p.c0);
    const fresh = placed.length >= Math.max(2, columns * 0.6) && figures.some(c => prev?.figures.includes(c));
    const joins = prev && !fresh && !ruleBetween(rows[i - 1].y, line.y) && (spaced >= Math.max(2, rows.length * 0.2)
      || (placed.length === 1 && placed[0].c0 === 0 && gap < 1.45 * line.size && prev.placed.some(p => p.c0 === 0) && prev.placed.length > 1 && /^\p{Ll}/u.test(segText(line.segs[0])))
      || (placed.every(p => p.c0 > 0) && placed.length < Math.min(columns, prev.placed.length + 1) && gap < 1.45 * line.size && pitch > gap * 1.2));
    if (joins) { prev.placed.push(...placed); prev.figures.push(...figures); prev.y1 = line.y; prev.size = Math.max(prev.size, line.size); }
    else grid.push({ y: line.y, y1: line.y, size: line.size, placed, figures });
  }
  if (grid.length < 2) return null;
  const ys = grid.map((row, i) => i ? Math.max(grid[i - 1].y1 + grid[i - 1].size * 0.25, row.y - row.size * 1.05 - Math.max(0, (row.y - row.size - grid[i - 1].y1) / 2 - row.size * 0.1)) : row.y - row.size * 1.05);
  ys.push(grid.at(-1).y1 + grid.at(-1).size * 0.35);
  // Where a line is drawn between two rows, the rows meet at that line.
  const long = hRules.filter(h => h.x1 - h.x0 > (x1 - x0) * 0.6);
  ys.forEach((y, i) => {
    const from = i ? grid[i - 1].y1 : grid[0].y - grid[0].size * 2.2, to = i < grid.length ? grid[i].y - grid[i].size * 0.5 : grid.at(-1).y1 + grid.at(-1).size * 2;
    const rule = long.filter(h => h.y > from && h.y < to);
    if (rule.length) ys[i] = i ? rule[0].y : rule.at(-1).y;
  });
  const list = [];
  grid.forEach((row, r) => {
    const taken = Array(columns).fill(null);
    for (const p of row.placed) {
      const held = taken.slice(p.c0, p.c1 + 1).find(Boolean);
      if (held) { held.pieces.push(...p.pieces); for (let c = held.c1 + 1; c <= p.c1 && !taken[c]; c++) { taken[c] = held; held.c1 = c; } continue; }
      const cell = { r0: r, r1: r, c0: p.c0, c1: p.c1, pieces: [...p.pieces] };
      for (let c = p.c0; c <= p.c1; c++) taken[c] = cell;
      list.push(cell);
    }
    for (let c = 0; c < columns; c++) if (!taken[c]) list.push({ r0: r, r1: r, c0: c, c1: c, pieces: [] });
  });
  for (const cell of list) cell.box = { x0: xs[cell.c0], x1: xs[cell.c1 + 1], y0: ys[cell.r0], y1: ys[cell.r1 + 1] };
  const rules = hRules.filter(h => h.y > ys[0] - 6 && h.y < ys.at(-1) + 8 && h.x1 - h.x0 > (x1 - x0) * 0.5);
  return { end, table: { type: 'table', ruled: false, x0: xs[0], x1: xs.at(-1), y0: ys[0], y1: ys.at(-1), xs, ys, cells: list, color: rules[0]?.color, rowLines: rules.map(r => r.y) } };
}

/* ---------- columns of ordinary writing ---------- */
function findColumns(lines) {
  let best;
  const tried = new Set();
  for (const l of lines) for (const s of l.segs) {
    const x = Math.round(s.x1 + 5);
    if (tried.has(x)) continue;
    tried.add(x);
    let band = [];
    const close = () => {
      if (band.length < 5) { band = []; return; }
      const left = [], right = [];
      for (const b of band) for (const seg of b.segs) (seg.x1 <= x ? left : right).push({ seg, y: b.y });
      const L = left.filter(s => !s.seg.block), R = right.filter(s => !s.seg.block);
      if (L.length >= 4 && R.length >= 4) {
        const edgeL = Math.max(...left.map(s => s.seg.x1)), edgeR = Math.min(...right.map(s => s.seg.x0));
        const top = Math.max(L[0].y, R[0].y), bottom = Math.min(L.at(-1).y, R.at(-1).y);
        const span = Math.min(L.at(-1).y - L[0].y, R.at(-1).y - R[0].y);
        if (edgeR - edgeL >= 7 && bottom - top >= 0.5 * span) {
          const few = L.length < R.length ? L : R, many = few === L ? R : L;
          const aligned = few.filter(a => many.some(b => near(a.y, b.y, 1.5))).length / few.length;
          const chars = side => median(side.map(s => segText(s.seg).length));
          const wide = side => { const w = Math.max(...side.map(s => s.seg.x1)) - Math.min(...side.map(s => s.seg.x0)); return median(side.map(s => (s.seg.x1 - s.seg.x0) / w)); };
          const prose = chars(L) >= 20 && chars(R) >= 20 && wide(L) > 0.6 && (wide(R) > 0.6 || chars(R) > 30);
          if ((aligned < 0.5 || prose) && (!best || band.length > best.band.length)) best = { band, x: (edgeL + edgeR) / 2 };
        }
      }
      band = [];
    };
    for (const line of lines) {
      if (line.segs.some(seg => seg.x0 < x && seg.x1 > x)) close();
      else band.push(line);
    }
    close();
  }
  return best;
}

/* ---------- paragraphs ---------- */
function paragraphs(lines, L, R) {
  const out = [];
  let open;
  const width = R - L;
  const flat = lines.filter(l => !l.block);
  for (const line of flat) {
    const joined = { x0: line.x0, x1: line.x1, y: line.y, size: line.size, parts: line.parts };
    const text = line.segs.map(segText).join('\t');
    const bullet = line.dot ? { mark: '•' } : BULLET.test(text) && !/^·\d/.test(text) ? { mark: '•', strip: true } : null;
    const number = !bullet && text.match(NUMBERED);
    const seg = line.segs[0];
    const leftGap = line.x0 - L, rightGap = R - line.x1;
    const centered = line.segs.length === 1 && leftGap > 0.06 * width && near(leftGap, rightGap, Math.max(4, 0.025 * width));
    const toRight = line.segs.length === 1 && !centered && leftGap > 0.35 * width && rightGap < 0.03 * width;
    const bold = line.parts.every(p => p.bold);
    const last = open?.lines.at(-1);
    const gap = last ? line.y - last.y : 0;
    if (open?.number && last && open.lines.length === 1 && line.x0 - last.x0 < 3) open.level = true; // the text goes on under its number
    const joins = open && !bullet && !number && !/^\*+\s?\S/.test(text) && line.segs.length === 1 && !open.tabs && near(line.size, open.size, 0.12 * open.size)
      && gap > 0 && gap < 1.75 * line.size && (!open.pitch || gap < open.pitch * 1.18) && bold === open.bold
      && ((open.list || open.number) && !open.level
        ? line.x0 > open.lines[0].x0 + 3 && (open.lines.length === 1 || near(line.x0, last.x0, 3)) && (last.x1 > R - 0.3 * width || last.x1 - last.x0 > 0.6 * width)
        : open.center ? (centered || near((line.x0 + line.x1) / 2, (last.x0 + last.x1) / 2, 4)) && last.x1 - last.x0 + firstWord(line) > 0.8 * width && !(hasRtl(segText(last.seg)) !== hasRtl(text))
          : open.right ? toRight
            : mostlyRtl(text) ? !ARABIC_POINT.test(text) && near(line.x1, last.x1, 4) && last.x0 - rightWord(line) < Math.max(L, Math.min(...open.lines.map(l => l.x0), line.x0)) + 0.06 * width && (last.x1 - last.x0 > 0.45 * width || open.lines.length > 1)
            : !centeredShort(centered, line, last) && (open.lines.length === 1 ? line.x0 - last.x0 < 3 && last.x0 - line.x0 < 45 : near(line.x0, last.x0, 3))
              && last.x1 + firstWord(line) > Math.min(R, Math.max(...open.lines.map(l => l.x1), line.x1)) - 0.06 * width
              && goesOn(open, last, line, text));
    if (joins) {
      open.lines.push({ ...joined, seg });
      open.pitch = open.lines.length === 2 ? gap : (open.pitch * (open.lines.length - 2) + gap) / (open.lines.length - 1);
      continue;
    }
    open = { type: 'para', lines: [{ ...joined, seg }], size: line.size, bold, center: centered, right: toRight, list: !!bullet, strip: bullet?.strip, number: number?.[1], tabs: line.segs.length > 1 ? line.segs : null, L, R };
    out.push(open);
  }
  const done = out.map(finishParagraph);
  done.forEach((p, i) => { if (i && !p.pitch && !done[i - 1].tabs) p.tight = p.y - done[i - 1].y1; });
  // Short Arabic lines under each other that all begin at the same left edge are lined up on the left, not on the right.
  const plain = done.filter(p => p.rtl && p.align === 'right' && !p.tabs && !p.list && !p.number);
  const mates = plain.filter(p => plain.some(o => o !== p && near(o.edge0, p.edge0, 1.5) && Math.abs(o.edge - p.edge) > 6 && Math.min(Math.abs(o.y - p.y1), Math.abs(p.y - o.y1)) < 1.8 * p.size));
  for (const p of mates) p.align = 'left';
  return done;
}
// Short lines under each other (an address, a list of names) stay separate lines.
const goesOn = (open, last, line, text) => {
  const before = segText(last.seg);
  if (before.length >= 45 || /^\p{Ll}/u.test(text) || /[-,&]$/.test(before) && /^\p{L}/u.test(text) && before.length > 30) return true;
  return open.lines.length >= 2 && before.length >= 28 && near(last.x1, open.lines.at(-2).x1, 6);
};
const centeredShort = (centered, line, last) => centered && line.x0 - last.x0 > 6;
const firstWord = line => { const p = line.segs[0].parts[0]; const word = p.str.split(' ')[0]; return (p.x1 - p.x0) * word.length / Math.max(1, p.str.length); };
const rightWord = line => { const p = line.parts.at(-1); return (p.x1 - p.x0) * p.str.split(' ')[0].length / Math.max(1, p.str.length); };
let vocabulary = new Set();
function finishParagraph(p) {
  const runs = [];
  let rtl = false;
  const push = list => { for (const r of list) { const prev = runs.at(-1); if (prev && !prev.tab && sameLook(prev, r)) prev.text += r.text; else runs.push({ ...r }); } };
  if (p.tabs) p.tabs.forEach((seg, i) => {
    const read = runsOf(seg); rtl ||= read.rtl;
    if (i) runs.push({ tab: true, at: seg.x0, end: seg.x1 });
    push(read.runs);
  });
  else p.lines.forEach((line, i) => {
    const read = runsOf(line.seg); rtl ||= read.rtl;
    if (i && runs.length) {
      const prev = runs.at(-1), next = read.runs[0]?.text || '';
      const broken = prev.text.match(/(\p{L}+)-$/u), after = next.match(/^\p{Ll}+/u);
      if (broken && after) {
        const [plain, hyphened] = [broken[1] + after[0], broken[1] + '-' + after[0]].map(s => s.toLowerCase());
        if (!vocabulary.has(hyphened) || vocabulary.has(plain)) prev.text = prev.text.slice(0, -1);
      } else if (!/\S[-\u2010/]$/.test(prev.text) || !/^\p{L}/u.test(next)) prev.text += ' ';
    }
    push(read.runs);
  });
  if (p.tabs) rtl = false; // words with tabs between them are set from left to right, as they stand on the page
  if (p.strip && runs[0]) { runs[0].text = runs[0].text.replace(BULLET, ''); while (runs.length > 1 && !runs[0].text.trim() && !runs[0].tab) runs.shift(); if (runs[0].text) runs[0].text = runs[0].text.trimStart(); }
  const first = p.lines[0], rest = p.lines.slice(1);
  const left = rest.length ? median(rest.map(l => l.x0)) : first.x0;
  // Writing that is narrower than its region (a single column on a wide page) keeps its own right edge.
  const edge = Math.max(...p.lines.map(l => l.x1));
  if (p.lines.length >= 2 && !p.center && !p.right && p.R - edge > 0.06 * (p.R - p.L)) p.R = edge + 1;
  const width = p.R - p.L;
  const ends = p.lines.slice(0, -1);
  return {
    type: 'para', panel: first.seg.parts[0]?.panel, bar: first.seg.parts[0]?.bar, runs, rtl, size: p.size, bold: p.bold, x0: first.x0, left, first: first.x0 - left, L: p.L, R: p.R, edge, edge0: Math.min(...p.lines.map(l => l.x0)),
    // Where the words after a bullet or number start.
    textAt: p.number && (p.level && rest.length || !rest.length && first.seg.parts[0].str !== p.number) ? null : p.list || p.number ? (rest.length ? left : !p.strip && p.number && first.seg.parts[1] ? first.seg.parts[1].x0 : p.strip ? (first.seg.parts[1]?.x0 && first.seg.parts[0].str.length < 3 ? first.seg.parts[1].x0 : first.x0 + 14) : first.x0 + (p.list ? 0 : 18)) : null,
    align: p.center ? 'center' : p.right ? 'right' : ends.length >= 2 && ends.every(l => near(l.x1, p.R, Math.max(2, width * 0.012))) ? 'both' : rtl ? 'right' : 'left',
    list: p.list, number: p.number, y: first.y, y1: p.lines.at(-1).y, lines: p.lines.length, pitch: p.pitch || 0, tabs: !!p.tabs,
    segs: p.tabs?.map(seg => ({ x0: seg.x0, x1: seg.x1, text: segText(seg).trim() }))
  };
}

/* ---------- one region of a page ---------- */
function layout(pieces, blocks, L, R, hRules, depth = 0) {
  const lines = makeLines(pieces);
  for (const b of blocks) lines.push({ block: b, y: b.y0 + 0.01, size: 1, x0: b.x0, x1: b.x1, parts: [], segs: [{ x0: b.x0, x1: b.x1, block: true, parts: [] }] });
  lines.sort((a, b) => a.y - b.y);
  if (!lines.length) return [];
  if (depth < 4) {
    const found = findColumns(lines);
    if (found) {
      const from = lines.indexOf(found.band[0]), to = lines.indexOf(found.band.at(-1));
      const take = list => [list.flatMap(l => l.parts), list.filter(l => l.block).map(l => l.block)];
      const inBand = lines.slice(from, to + 1);
      const side = left => [inBand.flatMap(l => l.parts).filter(p => ((p.x0 + p.x1) / 2 < found.x) === left), inBand.filter(l => l.block && (l.x1 <= found.x) === left).map(l => l.block)];
      const make = left => {
        const [ps, bs] = side(left), all = [...ps, ...bs];
        const x0 = Math.min(...all.map(a => a.x0)), x1 = Math.max(...all.map(a => a.x1));
        const inner = layout(ps, bs, x0, x1, hRules.filter(h => (h.x0 + h.x1) / 2 < found.x === left), depth + 1);
        return inner.length === 1 && inner[0].type === 'columns' ? inner[0].columns : [{ x0, x1, blocks: inner }];
      };
      return [
        ...layout(...take(lines.slice(0, from)), L, R, hRules, depth + 1),
        { type: 'columns', columns: [...make(true), ...make(false)], y0: found.band[0].y, y1: found.band.at(-1).y },
        ...layout(...take(lines.slice(to + 1)), L, R, hRules, depth + 1)
      ];
    }
  }
  const out = [];
  let plain = [];
  const flush = () => { if (plain.length) out.push(...paragraphs(plain, L, R)); plain = []; };
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].block) { flush(); out.push(lines[i].block); continue; }
    const found = openTable(lines, i, hRules);
    if (found) { flush(); out.push(found.table); i = found.end; continue; }
    plain.push(lines[i]);
  }
  flush();
  return out;
}
function fillCells(table, fills) {
  for (const cell of table.cells) {
    if (cell.inner) for (const t of cell.inner) fillCells(t, fills);
    const b = cell.box;
    let fill;
    for (const f of fills) if (overlapArea(f, b) > (table.ruled ? 0.6 : 0.45) * area(b)) fill = f.color;
    if ((!fill || fill === 'FFFFFF') && !table.ruled && cell.pieces.length && cell.pieces.every(p => p.panel && p.panel === cell.pieces[0].panel) && fills.reduce((n, f) => n + (f.color === cell.pieces[0].panel ? overlapArea(f, b) : 0), 0) > 0.25 * area(b)) fill = cell.pieces[0].panel;
    cell.fill = fill && fill !== 'FFFFFF' ? fill : undefined;
    cell.paras = paragraphs(makeLines(cell.pieces), b.x0 + 2, b.x1 - 2);
    const ps = cell.paras;
    if (ps.length) {
      const x0 = Math.min(...cell.pieces.map(p => p.x0)), x1 = Math.max(...cell.pieces.map(p => p.x1));
      const leftGap = x0 - b.x0, rightGap = b.x1 - x1;
      const top = Math.min(...cell.pieces.map(p => p.y - p.size * 0.8)) - b.y0, bottom = b.y1 - Math.max(...cell.pieces.map(p => p.y + p.size * 0.2));
      cell.middle = top > 4 && near(top, bottom, 4);
      cell.gapLeft = leftGap; cell.gapRight = rightGap;
      cell.text = ps.map(p => p.runs.map(r => r.tab ? ' ' : r.text).join('').trim()).join('\n');
      cell.numeric = NUMERIC.test(cell.text);
    } else cell.text = '';
  }
  // Alignment is decided for the whole column, because one short word says little.
  const C = table.xs.length - 1;
  for (let c = 0; c < C; c++) {
    const cells = table.cells.filter(cell => cell.c0 === c && cell.c1 === c && cell.paras.length);
    const spread = values => values.length ? Math.max(...values) - Math.min(...values) : 0;
    const body = cells.length > 2 ? cells.filter(cell => cell.r0 > 0) : cells;
    const leftSpread = spread(body.map(cell => cell.gapLeft)), rightSpread = spread(body.map(cell => cell.gapRight));
    const mid = body.every(cell => near(cell.gapLeft, cell.gapRight, 4)) && (leftSpread > 3 || table.ruled) && body.some(cell => cell.gapLeft > 8);
    const align = mid ? 'center' : rightSpread < 2.5 && (leftSpread > 4 || body.every(cell => cell.numeric && cell.gapRight < cell.gapLeft)) ? 'right' : 'left';
    for (const cell of cells) {
      let own = align;
      const level = align === 'left' && leftSpread < 4 && body.some(o => near(o.gapLeft, cell.gapLeft, 2)); // starts exactly where the words under it start
      if (cell.r0 === 0 && !body.includes(cell) && !level) own = near(cell.gapLeft, cell.gapRight, 4) && cell.gapLeft > 7 ? 'center' : cell.gapRight + 4 < cell.gapLeft && cell.gapRight < 8 ? 'right' : cell.gapLeft < 9 ? 'left' : align;
      for (const p of cell.paras) p.align = own;
    }
  }
  for (const cell of table.cells) if (cell.c1 > cell.c0 && cell.paras.length) {
    const own = near(cell.gapLeft, cell.gapRight, 6) && cell.gapLeft > 8 ? 'center' : cell.gapRight < 8 && cell.gapLeft > 30 ? 'right' : 'left';
    for (const p of cell.paras) p.align = own;
  }
}

/* ---------- repeated top and bottom lines ---------- */
function findRunning(pages) {
  if (pages.length < 2) return;
  const seen = new Map();
  for (const page of pages) {
    const lines = makeLines(page.pieces.filter(p => !p.turned && !p.used));
    const zone = page.height * 0.11;
    const mark = (line, where) => {
      const text = line.segs.map(segText).join('\t');
      const key = where + '|' + text.replace(/\d+/g, '#') + '|' + Math.round(line.y / 6);
      if (!seen.has(key)) seen.set(key, []);
      seen.get(key).push({ page, line, text, where });
    };
    lines.slice(0, 3).filter(l => l.y < zone).forEach(l => mark(l, 'header'));
    lines.slice(-3).filter(l => l.y > page.height - zone).forEach(l => mark(l, 'footer'));
  }
  const need = Math.max(2, Math.ceil(pages.length * 0.6));
  const result = { header: [], footer: [], first: true }, found = [];
  for (const group of seen.values()) {
    if (group.length < need || new Set(group.map(g => g.page)).size !== group.length) continue;
    // The numbers inside must be the same everywhere, or count up with the pages.
    const numbers = group.map(g => (g.text.match(/\d+/g) || []).map(Number));
    let ok = true, count = -1, offset = 0;
    numbers[0].forEach((_, k) => {
      const values = numbers.map(n => n[k]);
      if (values.every(v => v === values[0])) return;
      const shift = values[0] - group[0].page.index;
      if (values.every((v, i) => v - group[i].page.index === shift)) { count = k; offset = shift; } else ok = false;
    });
    if (!ok) continue;
    found.push({ group, count, offset, opens: group.some(g => g.page.index === 0) });
  }
  // The first page has all of them or none: lines that begin on the second page stay in the text when others are on the first page too.
  result.first = found.some(f => f.opens);
  for (const { group, count, offset, opens } of found) {
    if (opens !== result.first) continue;
    const sample = group.at(-1);
    const [para] = paragraphs([sample.line], sample.line.x0, sample.line.x1);
    result[sample.where].push({ para, x0: sample.line.x0, x1: sample.line.x1, middle: near((sample.line.x0 + sample.line.x1) / 2, sample.page.width / 2, 5) && sample.line.segs.length === 1, number: count, shown: sample.text.match(/\d+/g)?.[count], offset });
    for (const g of group) for (const p of g.line.parts) p.used = true;
  }
  return result.header.length || result.footer.length ? result : undefined;
}

/* ---------- the pages ---------- */
async function readPage(pdf, number, index, options) {
  const page = await pdf.getPage(number);
  const viewport = page.getViewport({ scale: 1 });
  const { width, height } = viewport;
  const [list, content, annotations] = await Promise.all([options.visuals ? options.visuals.list(page) : page.getOperatorList({ annotationMode: 0 }), page.getTextContent(), page.getAnnotations().catch(() => [])]);
  const drawing = readDrawing(page, list, viewport.transform);
  if (drawing.fills.some(f => f.pattern?.[0] === 'Shading')) {
    const fills = [];
    for (const f of drawing.fills) { // painted with a blend: bands of one colour, such as table rows, become fills of their own, else the colour in the middle
      const blend = f.pattern?.[0] === 'Shading' && await blendOf(page, f.pattern[1], Util.transform(viewport.transform, f.pattern[2] || [1, 0, 0, 1, 0, 0]));
      if (blend) fills.push(...bandsOf(f, blend)); else fills.push(f);
    }
    drawing.fills = fills;
  }
  await learnFonts(page, drawing, options);
  let pieces;
  let copy;
  if (options.source && content.items.some(item => hasRtl(item.str))) { // Arabic: read the letters the font really shows
    try {
      const bytes = await correctedPage(globalThis.PDFLib, await options.source(), number - 1, { joined: true });
      if (bytes) {
        copy = await pdfjs.getDocument({ data: bytes, isEvalSupported: false, cMapUrl: new URL('./vendor/cmaps/', import.meta.url).href, cMapPacked: true, standardFontDataUrl: new URL('./vendor/standard_fonts/', import.meta.url).href }).promise;
        const better = await copy.getPage(1);
        const text = await better.getTextContent();
        await better.getOperatorList(); // loads the font names
        pieces = textPieces(better, text, drawing, viewport, options.looks);
      }
    } catch { /* the words as stored are used */ }
    await copy?.destroy().catch(() => {});
  }
  pieces ||= textPieces(page, content, drawing, viewport, options.looks);
  const letters = pieces.reduce((n, p) => n + p.str.replace(/\s/g, '').length, 0);
  const bad = pieces.reduce((n, p) => n + (p.str.match(BROKEN)?.length || 0), 0);
  const picture = drawing.images.reduce((n, i) => n + overlapArea(i, { x0: 0, y0: 0, x1: width, y1: height }), 0) / (width * height);
  const out = { number, index, width, height, pieces, pictures: [], drawing, scanned: false, unread: false };
  const wantsOcr = (letters < 8 && (picture > 0.25 || drawing.vectors.length > 40)) || (letters > 0 && bad / letters > 0.12)
    || Boolean(options.visuals && letters && picture > 0.6 && pieces.filter(p => p.hidden).length > pieces.length * 0.6);
  if (wantsOcr) {
    if (options.ocr) {
      const read = await options.ocr(page, number, index);
      out.pieces = pieces = read.pieces;
      out.pictures = read.pictures; out.paper = read.paper;
      drawing.h = read.h; drawing.v = read.v; drawing.fills = read.bands; drawing.vectors = []; drawing.images = [];
      out.scanned = true;
      if (!pieces.length) out.unread = true;
    } else { out.unread = true; out.pieces = pieces = pieces.filter(p => p.str.replace(BROKEN, '').trim()); }
  }
  for (const p of pieces) p.str = p.str.replace(BROKEN, '');
  // Answers typed into form fields and links.
  for (const a of annotations) {
    const [x0, y0, x1, y1] = a.rect || [];
    if (x0 == null) continue;
    const box = boxOf(viewport.transform, x0, y0, x1, y1);
    if (a.subtype === 'Link' && (a.url || '').match(/^(https?|mailto):/i)) {
      for (const p of pieces) if (!p.turned && hits({ x0: p.x0, x1: p.x1, y0: p.y - p.size * 0.6, y1: p.y }, box) && (p.x0 + p.x1) / 2 > box.x0 && (p.x0 + p.x1) / 2 < box.x1) p.href = a.url;
    }
    if (a.subtype !== 'Widget' || a.hidden) continue;
    const size = Math.min(11, Math.max(7, a.defaultAppearanceData?.fontSize || (box.y1 - box.y0) * 0.62));
    const say = (str, i = 0) => str && pieces.push({ str, size, x0: box.x0 + 2, x1: Math.min(box.x1, box.x0 + 2 + str.length * size * 0.5), y: a.multiLine ? box.y0 + size * (1.1 + i * 1.2) : (box.y0 + box.y1) / 2 + size * 0.35, family: 'Arial', bold: false, italic: false, color: '000000' });
    const value = Array.isArray(a.fieldValue) ? a.fieldValue.join(', ') : a.fieldValue;
    if ((a.fieldType === 'Tx' || a.fieldType === 'Ch') && !value && box.x1 - box.x0 > 12) drawing.h.push({ y: box.y1, x0: box.x0, x1: box.x1, color: '8A979D', thick: 0.5 }); // a line to write on
    if (a.fieldType === 'Tx' || a.fieldType === 'Ch') { if (typeof value === 'string') value.split(/\r\n?|\n/).forEach((s, i) => say(s.trim(), i)); }
    else if (a.fieldType === 'Btn' && !a.pushButton) say(value && value !== 'Off' && value === (a.exportValue || a.buttonValue) ? '☒' : '☐');
  }
  // Words on a coloured box stay apart from words beside it.
  const panels = drawing.fills.filter(f => area(f) < 0.4 * width * height && f.y1 - f.y0 > 6);
  for (const p of pieces) if (!p.turned) { const at = panels.findLastIndex(f => (p.x0 + p.x1) / 2 > f.x0 && (p.x0 + p.x1) / 2 < f.x1 && p.y - p.size * 0.3 > f.y0 && p.y - p.size * 0.3 < f.y1); p.panel = at < 0 || panels[at].color === 'FFFFFF' ? '' : panels[at].color; if (p.panel) p.bar = [panels[at].x0, panels[at].x1]; }
  // Underlines belong to their words.
  drawing.h = drawing.h.filter(l => {
    const over = pieces.filter(p => !p.turned && l.y - p.y > -0.5 && l.y - p.y < 0.28 * p.size && Math.min(l.x1, p.x1) - Math.max(l.x0, p.x0) > 0.7 * (p.x1 - p.x0));
    if (!over.length || (l.thick || 0) > 2.2) return true;
    const wide = Math.max(...over.map(p => p.x1)) - Math.min(...over.map(p => p.x0));
    if (l.x1 - l.x0 > wide + 6 || drawing.v.some(v => near(v.x, l.x0, 3) && v.y0 < l.y - 3)) return true;
    over.forEach(p => { p.underline = true; });
    return false;
  });
  if (options.pictures) {
    const { pictures, dots } = drawingsOf(drawing, pieces.filter(p => !p.turned), width, height);
    for (const dot of dots) { // bullets drawn as small shapes
      const y = (dot.y0 + dot.y1) / 2;
      if (dot.y1 - dot.y0 > 3 && signFor(dot, pieces)) { try { out.pictures.push({ type: 'image', x0: dot.x0, y0: dot.y0, x1: dot.x1, y1: dot.y1, sign: true, ...await cropOf(page, dot, 8) }); continue; } catch { /* as a bullet */ } }
      const owner = pieces.filter(p => !p.turned && p.x0 > dot.x1 && p.x0 - dot.x1 < 26 && y < p.y + 1 && y > p.y - p.size * 0.8).sort((a, b) => a.x0 - b.x0)[0];
      if (owner) pieces.push({ ...owner, str: '•', x0: dot.x0, x1: dot.x1, underline: false, href: undefined });
    }
    const straight = pieces.filter(p => !p.turned);
    for (const t of ruledTables(drawing, straight, width, height)) if (!t.nested && isChart(t, drawing.fills)) {
      const words = straight.filter(p => p.y > t.y0 - 4 && p.y < t.y1 + 16 && p.x1 > t.x0 - 180 && p.x0 < t.x1 + 10 && p.str.length < 45);
      const box = { x0: Math.max(0, Math.min(t.x0, ...words.map(p => p.x0)) - 3), x1: Math.min(width, Math.max(t.x1, ...words.map(p => p.x1)) + 3), y0: Math.max(0, t.y0 - 6), y1: Math.min(height, Math.max(t.y1, ...words.map(p => p.y + 3)) + 2) };
      pictures.push({ ...box, words });
      drawing.h = drawing.h.filter(h => !(h.y > box.y0 && h.y < box.y1)); drawing.v = drawing.v.filter(v => !(v.y0 > box.y0 - 2 && v.y1 < box.y1 + 2));
      drawing.fills = drawing.fills.filter(f => overlapArea(f, box) < 0.8 * area(f));
    }
    straight.forEach(p => { p.used = false; });
    const hiddenText = pieces.length && pieces.filter(p => p.hidden).length > pieces.length * 0.6;
    for (const box of pictures) {
      if (drawing.images.some(i => area(i) >= width * height * 0.15 && overlapArea(i, box) > 0.7 * area(box))) continue;
      try { out.pictures.push({ type: 'image', x0: box.x0, y0: box.y0, x1: box.x1, y1: box.y1, ...await cropOf(page, box) }); } catch { continue; }
      if (options.pictures !== 'copy') box.words.forEach(p => { p.used = true; }); // a spreadsheet keeps every word as well
    }
    for (const image of drawing.images) {
      const w = image.x1 - image.x0, h = image.y1 - image.y0;
      const sign = (w < 6 || h < 6) && w > 2.5 && h > 2.5 && near(w, h, 0.5 * Math.max(w, h)) && besideWords(image, pieces); // a small mark, such as the dirham sign before an amount
      if ((w < 6 || h < 6) && !sign || image.x1 <= 0 || image.y1 <= 0 || image.x0 >= width || image.y0 >= height) continue;
      if (hiddenText && area(image) > 0.5 * width * height) continue; // the scan behind an OCR text layer
      // Already in a drawing, or the same picture twice. A small picture on a big one, such as a signature on a watermark, is kept.
      if (out.pictures.some(o => overlapArea(o, image) > 0.85 * area(image) && (o.order == null || area(image) > 0.85 * area(o)))) continue;
      const under = pieces.some(p => !p.hidden && overlapArea({ x0: p.x0, x1: p.x1, y0: p.y - p.size * 0.7, y1: p.y }, image) > 0)
        && !drawing.fills.some(f => f.order < image.order && f.color !== 'FFFFFF' && overlapArea(f, image) > 0.03 * area(image));
      let made;
      try { made = await pictureOf(page, image, under) || await cropOf(page, image); } catch { continue; }
      if (sign && made.oneColour) continue; // a speck
      out.pictures.push({ type: 'image', x0: image.x0, y0: image.y0, x1: image.x1, y1: image.y1, order: image.order, ...(sign ? { sign } : {}), ...made });
    }
  }
  if (options.visuals) out.visuals = await options.visuals.read(page, out, list, viewport); // slides keep every shape and picture on its own
  page.cleanup();
  return out;
}
/** Pieces of lines; words on both sides of a drawn upright line stay apart. */
export function lineSegs(words, down) {
  // Words on both sides of a drawn upright line never share a text box.
  const apart = seg => {
    const parts = [[]];
    seg.parts.forEach((p, i) => {
      const before = seg.parts[i - 1];
      if (before && down.some(v => v.x > before.x1 - 1.5 && v.x < p.x0 + 1.5 && v.y0 < p.y - 0.5 * p.size && v.y1 > p.y - 0.5 * p.size)) parts.push([]);
      parts.at(-1).push(p);
    });
    return parts.length === 1 ? [seg] : parts.map(list => ({ ...seg, parts: list, x0: list[0].x0, x1: Math.max(...list.map(p => p.x1)) }));
  };
  const segs = [];
  for (const line of makeLines(words)) for (const seg of line.segs.flatMap(apart)) { // each piece of a line keeps its own height and size
    const size = Math.max(...seg.parts.map(p => p.size));
    segs.push({ ...seg, size, y: median(seg.parts.filter(p => p.size > size - 0.3).map(p => p.y)) });
  }
  return segs.sort((a, b) => a.y - b.y || a.x0 - b.x0);
}
/** Lines of words in text boxes, every line at its own place. */
function lineBoxes(words, across, down, segs = lineSegs(words, down)) {
  const boxes = [];
  for (const seg of segs) {
    const { runs, rtl } = runsOf(seg);
    if (!runs.some(r => r.text.trim())) continue;
    const one = { x0: seg.x0, x1: seg.x1, y: seg.y, size: seg.size, runs, rtl, parts: seg.parts };
    // Lines that stand under each other in the same way share one text box.
    const home = boxes.findLast(b => {
      const last = b.lines.at(-1), gap = one.y - last.y;
      if (gap < 0.8 * one.size || gap > 1.9 * one.size || !near(last.size, one.size, 0.4) || last.rtl !== rtl || b.gap && !near(b.gap, gap, 0.12 * one.size)) return false;
      const ways = [['left', near(last.x0, one.x0, 0.8)], ['right', near(last.x1, one.x1, 0.8)], ['center', near(last.x0 + last.x1, one.x0 + one.x1, 1.6)]].filter(([name, fits]) => fits && (!b.align || b.align === name));
      if (!ways.length || across.some(h => h.y > last.y + 1 && h.y < one.y - 0.7 * one.size && h.x0 < one.x1 && h.x1 > one.x0)) return false;
      b.align = (rtl && ways.find(w => w[0] === 'right') || ways[0])[0]; b.gap = gap;
      return true;
    });
    if (home) { home.lines.push(one); home.x0 = Math.min(home.x0, one.x0); home.x1 = Math.max(home.x1, one.x1); } else boxes.push({ x0: one.x0, x1: one.x1, lines: [one] });
  }
  return boxes;
}
/** "Exact look": every line of words, shape and picture at its own place, nothing re-arranged. */
function exactly(page) {
  const { width, height, drawing } = page, boxes = [];
  const covered = b => page.pictures.some(i => !i.glass && overlapArea(i, b) > 0.8 * area(b));
  const across = joinLines(drawing.h, 'y', 'x0', 'x1'), down = joinLines(drawing.v, 'x', 'y0', 'y1');
  const words = page.pieces.filter(p => !p.turned && !p.used);
  boxes.push(...lineBoxes(words, across, down));
  const shapes = [];
  for (const f of drawing.fills) {
    const b = { x0: Math.max(0, f.x0), y0: Math.max(0, f.y0), x1: Math.min(width, f.x1), y1: Math.min(height, f.y1), color: f.color, plain: true, behind: true };
    if (area(b) < 12 || covered(b) || f.color === 'FFFFFF' && !shapes.some(s => hits(s, b, -1))) continue;
    const over = words.filter(p => p.x0 > b.x0 - 1 && p.x1 < b.x1 + 1 && p.y > b.y0 && p.y - p.size * 0.5 < b.y1);
    if (over.length && Math.abs(light(over[0].color) - light(f.color)) < 85) continue;
    shapes.push(b);
  }
  for (const l of [...across.map(h => ({ ...h, y0: h.y, y1: h.y })), ...down.map(v => ({ ...v, x0: v.x, x1: v.x }))]) {
    const half = Math.max(0.4, l.thick || 0.5) / 2, flat = l.y0 === l.y1;
    const b = { x0: l.x0 - (flat ? 0 : half), x1: l.x1 + (flat ? 0 : half), y0: l.y0 - (flat ? half : 0), y1: l.y1 + (flat ? half : 0), color: l.color || '000000', dash: l.dash, plain: true, behind: true };
    if (l.color === 'FFFFFF') continue;
    // A line painted after a picture lies on top of it.
    if (covered(b)) { if (page.pictures.some(i => !i.glass && !(i.order < l.order) && overlapArea(i, b) > 0.8 * area(b))) continue; b.over = true; }
    shapes.push(b);
  }
  const under = page.pictures.map(i => ({ ...i, behind: words.some(p => overlapArea({ x0: p.x0, x1: p.x1, y0: p.y - p.size, y1: p.y }, i) > 0) }));
  return { boxes, shapes: shapes.slice(0, 2500), pictures: under };
}
function arrange(page, exact) {
  const drawn = exactly(page);
  if (exact) page.exact = drawn; else page.look = drawn; // `look` is only for the preview on the finish page
  const { width, height, drawing } = page;
  const straight = page.pieces.filter(p => !p.turned && !p.used);
  const tables = ruledTables(drawing, straight, width, height);
  const loose = straight.filter(p => !p.used);
  const outer = tables.filter(t => !t.nested);
  const free = joinLines(drawing.h, 'y', 'x0', 'x1').filter(h => !tables.some(t => h.y > t.y0 - 3 && h.y < t.y1 + 3 && h.x0 < t.x1 && h.x1 > t.x0));
  const all = [...loose, ...outer];
  if (!all.length && !page.pictures.length) { page.blocks = []; page.box = { x0: 54, y0: 54, x1: width - 54, y1: height - 54 }; }
  else {
    const inner = all.length ? all : page.pictures;
    const x0 = Math.max(0, Math.min(...inner.map(a => a.x0))), x1 = Math.min(width, Math.max(...inner.map(a => a.x1)));
    page.box = { x0, x1: Math.max(x1, width - Math.max(x0, 24)), y0: 0, y1: height };
    // Pictures with nothing beside them become part of the flow; the others keep their exact place.
    const flow = [];
    for (const image of page.pictures) {
      const beside = all.some(a => { const top = a.type ? a.y0 : a.y - a.size * 0.8, bottom = a.type ? a.y1 : a.y + a.size * 0.1; return top < image.y1 - 1 && bottom > image.y0 + 1; })
        || page.pictures.some(o => o !== image && o.y0 < image.y1 - 1 && o.y1 > image.y0 + 1);
      image.floats = beside;
      // Also when they only nearly touch: Word may set the words a few points higher or lower, and then they must stay readable.
      image.behind = beside && all.some(a => overlapArea({ x0: a.x0, x1: a.x1, y0: (a.type ? a.y0 : a.y - a.size) - 8, y1: (a.type ? a.y1 : a.y) + 8 }, image) > 0);
      if (!beside) flow.push(image);
    }
    page.blocks = layout(loose, [...outer, ...flow], x0, page.box.x1, free);
  }
  const walk = blocks => { for (const b of blocks) if (b.type === 'table') fillCells(b, drawing.fills); else if (b.type === 'columns') b.columns.forEach(c => walk(c.blocks)); };
  walk(page.blocks);
  // Coloured panels and separate lines are kept as thin coloured shapes behind the words.
  const flat = [], colours = [];
  const free2 = b => !tables.some(t => overlapArea(b, { x0: t.x0 - 2, y0: t.y0 - 2, x1: t.x1 + 2, y1: t.y1 + 2 }) > 0.7 * area(b));
  const open = [];
  const find = blocks => { for (const b of blocks) { if (b.type === 'table' && !b.ruled) open.push(b); if (b.type === 'columns') b.columns.forEach(c => find(c.blocks)); } };
  find(page.blocks);
  const covered = b => page.pictures.some(i => !i.glass && overlapArea(i, b) > 0.8 * area(b));
  // A heading bar that ends in the middle of a column: colouring whole cells would make it too short or too long, so Word draws it as it is.
  const uneven = b => {
    for (const t of open) for (const c of t.cells) {
      if (!c.pieces.length || c.fill !== b.color || c.r1 > c.r0 || Math.min(b.y1, c.box.y1) - Math.max(b.y0, c.box.y0) < 0.6 * (b.y1 - b.y0) || Math.min(b.x1, c.box.x1) - Math.max(b.x0, c.box.x0) < 20) continue;
      const row = t.cells.filter(o => o.r0 <= c.r0 && o.r1 >= c.r0 && (o.fill === b.color || Math.min(b.x1, o.box.x1) - Math.max(b.x0, o.box.x0) > 12));
      if (row.some(o => o !== c && o.pieces.length)) continue;
      const filled = row.filter(o => o.fill === b.color), x0 = Math.min(...filled.map(o => o.box.x0)), x1 = Math.max(...filled.map(o => o.box.x1));
      if (Math.abs(b.x0 - x0) > 12 || Math.abs(b.x1 - x1) > 12) return filled;
    }
    return null;
  };
  for (const f of drawing.fills) {
    const b = { x0: Math.max(0, f.x0), y0: Math.max(0, f.y0), x1: Math.min(width, f.x1), y1: Math.min(height, f.y1), color: f.color };
    const over = loose.filter(p => p.x0 > b.x0 - 1 && p.x1 < b.x1 + 1 && p.y > b.y0 && p.y - p.size * 0.5 < b.y1);
    if (over.length && Math.abs(light(over[0].color) - light(f.color)) < 85) continue; // covered by a colour blend; the words must stay readable
    if (area(b) > 60 && f.color !== 'FFFFFF' && free2(b) && !covered(b)) colours.push(b); // for spreadsheets
    const bar = area(b) > 60 && f.color !== 'FFFFFF' && b.y1 - b.y0 > 6 && free2(b) && !covered(b) && uneven(b);
    if (bar) { bar.forEach(c => { c.drawn = true; }); flat.push(b); continue; }
    if (area(b) > 60 && f.color !== 'FFFFFF' && free2(b) && !covered(b) && !open.some(t => t.cells.some(c => c.fill === b.color && (overlapArea(b, c.box) > 0.4 * area(b) || overlapArea(b, c.box) > 0.4 * area(c.box) && t.cells.length > 12)) || t.cells.filter(c => c.fill === b.color).reduce((n, c) => n + overlapArea(b, c.box), 0) > 0.5 * area(b))) flat.push(b);
  }
  if (flat.length > 120) { flat.length = 0; for (const t of open) for (const c of t.cells) c.drawn = false; }
  const rules = [...free.map(h => ({ x0: h.x0, x1: h.x1, y0: h.y - Math.max(0.5, h.thick || 0.5) / 2, y1: h.y + Math.max(0.5, h.thick || 0.5) / 2, color: h.color, dash: h.dash })),
    ...joinLines(drawing.v, 'x', 'y0', 'y1').filter(v => !tables.some(t => v.x > t.x0 - 3 && v.x < t.x1 + 3 && v.y0 < t.y1 && v.y1 > t.y0)).map(v => ({ x0: v.x - Math.max(0.5, v.thick || 0.5) / 2, x1: v.x + Math.max(0.5, v.thick || 0.5) / 2, y0: v.y0, y1: v.y1, color: v.color, dash: v.dash }))]
    .filter(b => (b.x1 - b.x0 > 20 || b.y1 - b.y0 > 20) && b.color !== 'FFFFFF' && !covered(b) && !open.some(t => t.rowLines.some(y => near(y, b.y0, 2)) && b.x0 < t.x1 && b.x1 > t.x0));
  if (rules.length <= 40) flat.push(...rules);
  page.floating = [...flat.map(b => ({ ...b, color: b.color || '000000', plain: true, behind: true })), ...page.pictures.filter(i => i.floats)];
  page.colours = colours.length > 200 ? [] : colours;
  page.turned = page.pieces.filter(p => p.turned && !p.used);
  page.shots = page.pictures;
  delete page.pieces; delete page.drawing; delete page.pictures;
  return page;
}

/** Reads the chosen pages. `step(done, total, label)` is awaited between pages and may throw to cancel. */
export async function readDocument(pdf, numbers, { ocr = true, pictures = true, running = true, exact = false, source, step, signal, visuals } = {}) {
  const pages = [], looks = {};
  let engine;
  const readScan = async (page, number, index) => {
    engine ||= await startOcr(signal, () => step(index, numbers.length, 'Page ' + number + ' is a scan. Loading the English reader…'));
    const label = 'Converting the scan on page ' + number + '…';
    await step(index + 0.04, numbers.length, label);
    return engine.read(page, visuals ? true : pictures, share => step(index + 0.04 + 0.94 * share, numbers.length, label), visuals?.paper);
  };
  try {
    for (const [index, number] of numbers.entries()) {
      await step(index, numbers.length, 'Converting page ' + (index + 1) + ' of ' + numbers.length + '…');
      pages.push(await readPage(pdf, number, index, { ocr: ocr && readScan, pictures, source, looks, visuals }));
    }
  } finally { await engine?.stop(); }
  vocabulary = new Set(pages.flatMap(p => p.pieces.flatMap(q => (q.str.toLowerCase().match(/\p{L}+(?:-\p{L}+)*/gu) || []))));
  if (visuals) return { pages };
  const repeated = running && !exact ? findRunning(pages) : undefined;
  pages.forEach(page => arrange(page, exact));
  return { pages, running: repeated };
}
export { NUMERIC, ruledTables, isChart, fillCells, paragraphs, joinLines, lineBoxes, encode, blendOf, channels, colorAt, getObject, near, area, hits, overlapArea, light };
