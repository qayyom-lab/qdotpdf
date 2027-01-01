// PowerPoint to PDF: puts the words of every box in lines the way PowerPoint does and draws the slides.
import bidiFactory from './vendor/bidi.min.mjs';
import { Book, face, hasRtl, isExactFont, loadFont, loadFonts, measure, readable, useOwnFonts } from './xlsx-pen.js?v=stage-1-61d';
import { addOwnFont, slideFont } from './font-catalog.js?v=stage-1-51b';
import { drawArt } from './xlsx-drawing.js?v=stage-1-61d';
import { arabicWidth, latinWidth, realFont } from './docx-widths.js?v=stage-1-61d';
import { rectList, SlidePen } from './pptx-pen.js?v=stage-1-63a';
import { outline } from './pptx-geometry.js?v=stage-1-63a';
import { looked, softShape } from './pptx-pictures.js?v=stage-1-63a';

/* ---------- Letters ---------- */
const faces = new Map(), EAST = /[\u1100-\u11ff\u2e80-\u9fff\ua960-\ua97f\uac00-\ud7ff\uf900-\ufaff\ufe30-\ufe4f\uff00-\uffef]|[\ud840-\ud87f][\udc00-\udfff]/;
/** One object per font, size 1; the size is given where it is used. */
function fontOf(name, bold, italic) { const id = name + '|' + !!bold + !!italic; if (!faces.has(id)) faces.set(id, { name, bold: !!bold, italic: !!italic, size: 1, thin: true }); return faces.get(id); }
/** A font without a bold file of its own: PowerPoint makes its letters thicker. */
const carried = new Map(), thin = name => { if (/^calibri light$/i.test(name || '')) return true; if (carried.has((name || '').toLowerCase())) return !carried.get(name.toLowerCase()).bold; const own = Object.entries(FAMILY).find(([k]) => k === (name || '').toLowerCase()); return !!own && !slideFont(own[1])?.bold; }, FAMILY = { liter: 'Liter', oranienbaum: 'Oranienbaum' };
const nameOf = (face, theme, other = 'Calibri') => { if (!face) return other; if (face[0] === '+') return theme.faces[face] || (/-(ea|cs)$/.test(face) ? theme.faces[face.slice(0, 4) + 'lt'] : '') || other; return face; };
const kerned = new Map();
function kerning(text, f) { if (text.length < 2 || hasRtl(text)) return 0; const v = face(f), id = v.main.key + '|' + text; let k = kerned.get(id); if (k === undefined) { try { const { real } = v.main; k = real.layout(text, { kern: true, liga: false, clig: false, calt: false }).advanceWidth; for (const g of real.glyphsForString(text)) k -= g.advanceWidth; k /= real.unitsPerEm; } catch { k = 0; } if (kerned.size > 60000) kerned.clear(); kerned.set(id, k); } return k * v.stretch; }
/** Width for size 1: the real font's numbers where they are known, else those of its stand-in. */
const wide = (text, f) => letters1(text, f) * (f.bold && thin(f.name) ? .984 : 1); // made-up bold is a little narrower in PowerPoint
function letters1(text, f) {
  if (!text) return 0; const real = realFont(f.name, f.bold)?.widths;
  if (hasRtl(text)) return arabicWidth(text, f.name, f.bold, c => wide(c, f)) ?? measure(text, f, 1);
  if (!real) return latinWidth(text, f.name, t => measure(t, f, 1)) ?? measure(text, f, 1);
  let w = 0; for (const c of text) { const i = c.charCodeAt(0) - 32; w += i >= 0 && i < 95 ? real[i] : i === 128 ? real[0] : i === 0x2019 - 32 || i === 0x2018 - 32 ? real[12] : i === 0x2013 - 32 ? real[16] : measure(c, f, 1); } return w;
}
/** PowerPoint gives every font a line of 1.2 times its size; where the baseline stands in it follows from the font. */
function rise(f) { if (f.rise === undefined) { const real = realFont(f.name, f.bold)?.win, one = face(f).main, [up, down] = real || [one.up, one.down]; f.rise = 1.2 * up / (up + down); } return f.rise; }
function lineMark(size, F, space, less) {
  let p = space?.pct ?? 1; if (space?.pts) p = space.pts / (1.2 * size); else p = Math.max(.1, p - less);
  const share = F < .88 ? .8885 : .9, up = space?.pts && p >= 1 ? .75 * space.pts / size : Math.max(F - 1.2 * Math.max(0, 1 - p), share * p); return { up: up * size, down: (1.2 * p - up) * size, rest: (1.2 - F) * size };
}

/* ---------- Words into lines ---------- */
const scaled = (size, k) => k < 1 ? Math.max(1, Math.round(size * k)) : size * k; // shrunk text gets whole sizes in PowerPoint
let bidi;
const ROMAN = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
function counted(type, v) {
  const core = /^alphaLc/.test(type) ? letters(v) : /^alphaUc/.test(type) ? letters(v).toUpperCase() : /^romanLc/.test(type) ? roman(v) : /^romanUc/.test(type) ? roman(v).toUpperCase() : /^circleNum/.test(type) && v < 21 ? String.fromCharCode(0x245f + v) : /^arabic(1|2)Minus/.test(type) ? 'أبتثجحخدذرزسشصضطظعغفقكلمنهوي'[(v - 1) % 28] : String(v);
  return /ParenBoth$/.test(type) ? '(' + core + ')' : /ParenR$/.test(type) ? core + ')' : /Period$/.test(type) ? core + '.' : /Minus$/.test(type) ? core + '-' : core;
}
const letters = v => String.fromCharCode(97 + (v - 1) % 26).repeat(Math.ceil(v / 26)), roman = v => { let out = ''; for (const [n, t] of ROMAN) while (v >= n) { out += t; v -= n; } return out; };
/** The font a sign is drawn with, by its script. */
const script = c => EAST.test(c) ? 'ea' : hasRtl(c) ? 'cs' : 'latin';
function bits(par, k, env) {
  const out = []; let soft = null;
  for (const r of par.runs) {
    const o = r.look, size = scaled(o.size || 18, k), rised = o.rise ? size * 2 / 3 : size; let text = r.field === 'number' ? String(env.number) : r.t; if (o.caps) text = text.toLocaleUpperCase?.() ?? text; text = text.replace(/\u3000/g, '  ');
    const small = o.caps === 'small', main = nameOf(o.latin, env.theme, env.theme.faces['+mn-lt'] || 'Calibri'), signs = /^(wingdings|webdings|symbol)/i.test(main);
    const add = (t, kind, name = main) => { if (signs && kind === 'w') { t = readable(t, main); name = 'Calibri'; } const f = fontOf(name, o.bold, o.italic), s = small ? rised * .8 : rised, letter = o.spc || 0, kern = o.kern > 0 && size >= o.kern && !/^(quattrocento sans|liter)$/i.test(name); if (kind === 'w' && /[\u2190-\u2195\u21a8]/.test(t) && !/^arial$/i.test(name) && !face(f)?.main.real.hasGlyphForCodePoint(t.match(/[\u2190-\u2195\u21a8]/)[0].codePointAt(0)) && face(fontOf('Arial', o.bold, o.italic))) { for (const bit of t.match(/[\u2190-\u2195\u21a8]+|[^\u2190-\u2195\u21a8]+/g)) add(bit, kind, /[\u2190-\u2195\u21a8]/.test(bit) ? 'Arial' : name); return; } out.push({ kind, t, f, size: s, full: size, o, letter, up: o.rise ? o.rise * size : 0, w: kind === 'br' || kind === 'tab' ? 0 : (wide(t, f) + (kern ? kerning(t, f) : 0)) * s + letter * [...t].length, soft }); soft = null; };
    for (const part of text.match(/\v|\t| +|[^\v\t ]+/g) || []) {
      if (part === '\v') add('', 'br'); else if (part === '\t') add('', 'tab'); else if (part[0] === ' ') add(part, 's');
      else for (const word of part.match(/[^-\u2013\u2014\u00ad\u200b]+[-\u2013\u2014\u00ad\u200b]*|[-\u2013\u2014\u00ad\u200b]+/g)) { let run = '', was = null; const WIDE = /[\uff01-\uff5e]/; if (WIDE.test(word)) { for (const bit of word.match(/[\uff01-\uff5e]|[^\uff01-\uff5e]+/g)) { const sign = WIDE.test(bit), t = sign ? String.fromCharCode(bit.charCodeAt(0) - 0xfee0) : bit, blank = () => { const lw = out[out.length - 1].w; out.push({ ...out[out.length - 1], t: '\u2009', kind: 's', plain: true, w: 0 }); return lw; }; if (!sign) { add(t, 'w'); continue; } add(t, 'w'); blank(); const one = out[out.length - 2], gap = out[out.length - 1]; gap.w = Math.max(0, one.size - one.w); if (/[([{]/.test(t)) out.splice(-2, 2, { ...gap, soft: one.soft }, { ...one, soft: null }); } soft = true; continue; } const flush = () => { if (run) add(run.replace(/[\u00ad\u200b]/g, ''), 'w', was === 'latin' ? main : nameOf(o[was], env.theme, main)); run = ''; }; for (const c of word) { const now = script(c); if (now !== was || now === 'ea') flush(); if (now === 'ea' || was === 'ea') soft = true; was = now; run += c; } flush(); soft = true; }
    }
    if (/ $/.test(text)) soft = true; if (!/[-\u2013\u2014\u00ad\u200b]$/.test(text) && !/ $/.test(text)) soft = null;
  }
  return out;
}
/** Breaks a word that is wider than the whole line. */
function cut(b, room) { const chars = [...b.t]; let n = 1, w = 0; for (; n <= chars.length; n++) { w = (wide(chars.slice(0, n).join(''), b.f)) * b.size + b.letter * n; if (w > room && n > 1) break; } n = Math.max(1, n - 1); const t = chars.slice(0, n).join(''), rest = chars.slice(n).join(''), size = x => wide(x, b.f) * b.size + b.letter * [...x].length; return [{ ...b, t, w: size(t) }, rest ? { ...b, t: rest, w: size(rest), soft: true } : null]; }
/** All paragraphs of a text as lines: [{ items, up, down, before, x, par }]. width = room for the words. */
function setLines(text, width, env) {
  const { box } = text, k = box.scale || 1, less = box.less || 0, lines = [], counts = [], wrap = box.wrap !== 'none';
  for (const [index, par] of text.paras.entries()) {
    const all = bits(par, k, env), first = all.find(b => b.kind !== 'br') || null, end = par.end, endSize = (all.length ? all[all.length - 1].full : scaled(end.size || 18, k)), endFont = all.length ? all[all.length - 1].f : fontOf(nameOf(end.latin, env.theme), end.bold, end.italic);
    let mark = null; const lv = par.level, empty = !all.some(b => b.kind !== 'br');
    for (let i = lv + 1; i < 9; i++) counts[i] = null;
    if (par.bullet && !empty) {
      let t = par.bullet.char; if (par.bullet.auto) { const c = counts[lv]; counts[lv] = c && c.type === par.bullet.auto && c.start === par.bullet.start ? { ...c, at: c.at + 1 } : { type: par.bullet.auto, start: par.bullet.start, at: par.bullet.start }; t = counted(par.bullet.auto, counts[lv].at); } else counts[lv] = null;
      const size = par.bulletSize?.pts ? par.bulletSize.pts * k : first.full * (par.bulletSize?.pct || 1), name = nameOf(par.bulletFont, env.theme, first.f.name), signs = /^(wingdings|webdings|symbol)/i.test(name), f = fontOf(signs ? 'Calibri' : name, first.o.bold && !signs, first.o.italic && !signs); if (signs) t = readable(t, name);
      mark = { kind: 'mark', t, f, size, full: size, o: { ...first.o, fill: par.bulletColor || first.o.fill, underline: null, strike: null, mark: null, link: null }, letter: 0, up: 0, picture: par.bullet.picture, w: par.bullet.picture ? size : wide(t, f) * size };
    } else if (!empty || !par.bullet) { if (!empty) counts[lv] = null; }
    const left = par.left, hang = par.left + par.indent, stops = par.tabs || [], lead = mark ? (hang + mark.w > left + .01 ? null : left) : hang; let line = null, x = 0, started = false;
    const open = () => { const firstLine = !started; line = { items: [], par, first: firstLine, x0: firstLine ? Math.max(0, mark ? hang : hang) : left, soft: 0 }; x = firstLine ? mark ? hang : hang : left; if (firstLine && mark) { line.items.push({ ...mark, x: hang }); x = lead ?? next(hang + mark.w, stops, par, left).at; } line.start = x; started = true; };
    const close = hard => {
      const real = line.items.filter(i => i.kind !== 'br'); let up = 0, down = 0, rest = 0;
      for (const i of real.length ? real.filter(i => i.kind !== 'mark' || real.length === 1) : [{ full: endSize, f: endFont }]) { const m = lineMark(i.full, rise(i.f), par.line, less); up = Math.max(up, m.up); down = Math.max(down, m.down); rest = Math.max(rest, m.rest); }
      let last = line.items.length; while (last && line.items[last - 1].kind === 's') last--; line.trail = line.items.slice(last); line.body = line.items.slice(0, last); line.end = line.body.reduce((a, i) => Math.max(a, i.x + i.w), line.start); line.hard = hard; line.up = up; line.down = down; line.rest = rest; lines.push(line); line = null;
    };
    const room = width - par.right; open();
    for (let i = 0; i < all.length; i++) {
      let b = all[i];
      if (b.kind === 'br') { line.items.push({ ...b, x, w: 0 }); close(true); open(); if (i === all.length - 1) { close(true); } continue; }
      if (b.kind === 'tab') { const t = next(x, stops, par, left); let after = 0; if (t.align !== 'l') for (let j = i + 1; j < all.length && all[j].kind !== 'tab' && all[j].kind !== 'br'; j++) after += all[j].w; const w = Math.max(0, t.at - x - (t.align === 'ctr' ? after / 2 : after)); line.items.push({ ...b, x, w, stop: t }); x += w; continue; }
      if (b.kind === 'w') {
        // Everything up to the next place where a line may end belongs together.
        let w = b.w, j = i + 1; while (j < all.length && all[j].kind === 'w' && !all[j].soft) w += all[j++].w;
        const held = line.items.findLast?.(q => q.kind === 'tab') || line.items.slice().reverse().find(q => q.kind === 'tab'), pull = held && held.stop.align !== 'l' ? 0 : w;
        const started2 = line.items.some(q => q.kind === 'w' || q.kind === 'tab');
        if (wrap && x + pull > room + .02 && started2 && !(i && !b.soft && all[i - 1].kind === 'w')) { close(false); open(); }
        if (wrap && x + b.w > room + .02 && !line.items.some(q => q.kind === 'w')) { const [a, rest] = cut(b, room - x); if (rest) { line.items.push({ ...a, x }); x += a.w; close(false); open(); all.splice(i + 1, 0, rest); continue; } }
      }
      line.items.push({ ...b, x }); x += b.w;
    }
    if (line && (line.items.length || !lines.length || lines[lines.length - 1].par !== par)) close(true); else if (line && !all.length) close(true);
    const own = lines.filter(l => l.par === par), gap = s => !s ? 0 : s.pct !== undefined ? 1.2 * s.pct * (first?.full || endSize) : s.pts * (k < 1 ? 1 - less : 1); if (own.length) { own[0].before = index ? gap(par.before) : 0; own[own.length - 1].after = gap(par.after); own[own.length - 1].last = true; }
  }
  if (lines.length) { const end = lines[lines.length - 1]; end.down = Math.min(end.down, end.rest); } return lines; // below the last line PowerPoint adds no extra room
}
function next(x, stops, par, left) { const s = stops.find(t => t.at > x + .01); if (par.indent < 0 && left > x + .01 && (!s || s.at >= left)) return { at: left, align: 'l' }; if (s) return s; const d = par.tab || 72; return { at: (Math.floor(x / d + .0001) + 1) * d, align: 'l' }; }
/** Places for the words of one line, from left to right on paper. */
function arranged(line, width) {
  const { par } = line, items = line.body.filter(i => i.kind !== 'br'), used = line.end - line.start, room = width - par.right; let shift = 0, stretch = 0; const align = par.align;
  const mirrored = !!par.rtl; if (align === 'ctr') shift = (room - line.start - used) / 2; else if (align === 'r') shift = room - line.start - used; else if (/^(just|dist|thai|justLow)/.test(align) && (!line.hard || align === 'dist')) { const gaps = items.filter(i => i.kind === 's').length; if (gaps) stretch = Math.max(0, room - line.end) / gaps; }
  if (mirrored) { const indent = align === 'r' || align === 'just' ? line.start : align === 'ctr' ? line.start / 2 : 0; shift = align === 'ctr' ? (room - used) / 2 - line.start : align === 'r' || align === 'just' ? room - used - 2 * line.start : -line.start; void indent; if (shift + line.start < 0 && align !== 'ctr') shift = -line.start; }
  let add = 0; const placed = items.map(i => { const p = { ...i, x: i.x + shift + (i.kind === 'mark' ? 0 : add) }; if (i.kind === 's' && stretch) { p.plain = true; p.w += stretch; add += stretch; } return p; });
  const marks = placed.filter(i => i.kind === 'mark'), words = placed.filter(i => i.kind !== 'mark'); if (mirrored) for (const m of marks) { const end = Math.max(...words.map(w => w.x + w.w), 0); m.x = align === 'ctr' ? end + 4 : width - (line.par.left + line.par.indent) - m.w; }
  if (!mirrored && !words.some(w => hasRtl(w.t))) return placed;
  bidi ??= bidiFactory(); const out = [...marks]; let group = [];
  const flush = () => {
    if (!group.length) return; const all = group.map(g => g.t).join(''), { levels } = bidi.getEmbeddingLevels(all, mirrored ? 'rtl' : 'ltr'), list = []; let c = 0;
    for (const g of group) { let from = 0; const t = g.t; for (let k = 1; k <= t.length; k++) if (k === t.length || levels[c + k] !== levels[c + from]) { const s = t.slice(from, k); list.push({ ...g, t: s, level: levels[c + from], w: s.length === t.length ? g.w : wide(s, g.f) * g.size + g.letter * s.length }); from = k; } c += t.length; }
    const top = Math.max(...list.map(b => b.level)); for (let level = top; level > 0; level--) for (let i = 0; i < list.length; i++) { if (list[i].level < level) continue; let e = i; while (e + 1 < list.length && list[e + 1].level >= level) e++; list.splice(i, e - i + 1, ...list.slice(i, e + 1).reverse()); i = e; }
    let x = Math.min(...group.map(g => g.x)); for (const b of list) { out.push({ ...b, x, t: b.level & 1 && !hasRtl(b.t) ? [...b.t].reverse().map(ch => bidi.getMirroredCharacter(ch) || ch).join('') : b.t }); x += b.w; } group = [];
  };
  for (const w of words) { if (w.kind === 'tab') { flush(); out.push(w); } else group.push(w); } flush(); return out;
}
/** Lines with their height: { lines, h, w }. */
function laid(text, width, env) { const lines = setLines(text, width, env); let y = 0, w = 0; for (const l of lines) { y += l.before || 0; l.y = y + l.up; y += l.up + l.down; w = Math.max(w, l.end + l.par.right); if (l.after) y += l.after; } const last = lines[lines.length - 1]; return { lines, h: y - (last?.after || 0), w }; }

/* ---------- Painting ---------- */
const mixed = (hex, to, share) => [0, 2, 4].map(i => Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - share) + to * share).toString(16).padStart(2, '0')).join('').toUpperCase(), SHADES = { l: [255, .4], k: [255, .2], d: [0, .4], e: [0, .2] };
const shaded = (f, how) => { const s = SHADES[how]; if (!s || !f) return f; const v = { ...f }; if (v.hex) v.hex = mixed(v.hex, ...s); if (v.stops) v.stops = v.stops.map(([p, c, a]) => [p, mixed(c, ...s), a]); return v; };
const solidOf = f => f && !f.none && (f.hex || f.stops || f.pattern || f.blip || f.behind || f.group);
async function paintFill(pen, list, f, box, env) {
  if (!solidOf(f)) return;
  if (f.group) { if (env.groupFill) await paintFill(pen, list, env.groupFill.fill, env.groupFill.box(box), { ...env, groupFill: null }); return; }
  if (f.behind) { const { slide, at } = env; if (at) { pen.inside(list); pen.push(1, -at.x, -at.y); await paintFill(pen, rectList(0, 0, slide.w, slide.h), env.back || { hex: 'FFFFFF', alpha: 1 }, { x: 0, y: 0, w: slide.w, h: slide.h }, env); pen.pop(); pen.pop(); } return; }
  if (f.blip) { await paintBlip(pen, list, f.blip, box); return; }
  if (f.pattern) { pen.pattern(list, f); return; }
  if (f.stops) { pen.flow(list, f, box); return; }
  const clear = f.alpha < 1; if (clear) { if (!f.alpha) return; pen.push(); pen.fade(f.alpha); } pen.solid(list, f.hex); if (clear) pen.pop();
}
async function paintBlip(pen, list, b, { x, y, w, h }) {
  const image = await looked(b.image, b.looks); pen.inside(list); if (b.fade < 1) pen.fade(b.fade);
  const c = b.crop || { l: 0, t: 0, r: 0, b: 0 };
  if (b.tile) { const tw = Math.max(2, image.w * .75 * b.tile.sx), th = Math.max(2, image.h * .75 * b.tile.sy), { algn } = b.tile, ox = x + b.tile.x + (/r$/.test(algn) ? w - tw : /^(t|ctr|b)$/.test(algn) ? (w - tw) / 2 : 0), oy = y + b.tile.y + (/^b/.test(algn) ? h - th : /^(l|ctr|r)$/.test(algn) ? (h - th) / 2 : 0); let count = 0; for (let Y = oy - Math.ceil((oy - y) / th) * th; Y < y + h; Y += th) for (let X = ox - Math.ceil((ox - x) / tw) * tw; X < x + w && count++ < 3000; X += tw) await pen.pictureIn(image, X, Y, tw, th); }
  else { const p = b.place || { l: 0, t: 0, r: 0, b: 0 }, X = x + p.l * w, Y = y + p.t * h, W = w * (1 - p.l - p.r), H = h * (1 - p.t - p.b), fw = W / Math.max(.001, 1 - c.l - c.r), fh = H / Math.max(.001, 1 - c.t - c.b); if (b.place) pen.inside(rectList(X, Y, W, H)); await pen.pictureIn(image, X - c.l * fw, Y - c.t * fh, fw, fh); if (b.place) pen.pop(); }
  pen.pop();
}
/** Ends of a line: arrow heads, dots, diamonds. Returns the line, shortened where a head covers it. */
function ends(list, line) {
  const heads = [], out = list.map(q => q.slice()), size = v => ({ sm: 2, med: 3, lg: 5 })[v] || 3, w = line.width, unit = Math.max(w, 2);
  const one = (e, tip, back, set) => {
    if (!e || e.type === 'none') return; const a = Math.atan2(tip[1] - back[1], tip[0] - back[0]), L = size(e.len) * unit, W = size(e.w) * unit / 2, at = (d, s) => [tip[0] - d * Math.cos(a) - s * Math.sin(a), tip[1] - d * Math.sin(a) + s * Math.cos(a)], c = .5523;
    if (e.type === 'triangle') { heads.push({ list: [['M', ...tip], ['L', ...at(L, W)], ['L', ...at(L, -W)], ['Z']] }); set(at(Math.min(L * .9, far(tip, back)), 0)); }
    else if (e.type === 'stealth') { heads.push({ list: [['M', ...tip], ['L', ...at(L, W)], ['L', ...at(L * .65, 0)], ['L', ...at(L, -W)], ['Z']] }); set(at(Math.min(L * .6, far(tip, back)), 0)); }
    else if (e.type === 'diamond') heads.push({ list: [['M', ...at(-L / 2, 0)], ['L', ...at(0, W)], ['L', ...at(L / 2, 0)], ['L', ...at(0, -W)], ['Z']] });
    else if (e.type === 'oval') { const p = (d, s) => at(d * L / 2, s * W); heads.push({ list: [['M', ...p(-1, 0)], ['C', ...p(-1, c), ...p(-c, 1), ...p(0, 1)], ['C', ...p(c, 1), ...p(1, c), ...p(1, 0)], ['C', ...p(1, -c), ...p(c, -1), ...p(0, -1)], ['C', ...p(-c, -1), ...p(-1, -c), ...p(-1, 0)], ['Z']] }); }
    else { const u = Math.max(w, 1.4), deep = ({ sm: 2, med: 3.05, lg: 5.5 }[e.len] || 3.05) * u, half = ({ sm: 1.15, med: 1.75, lg: 3 }[e.w] || 1.75) * u, tipIn = w / 2 / Math.sin(Math.atan(half / deep)); heads.push({ list: [['M', ...at(tipIn + deep, half)], ['L', ...at(tipIn, 0)], ['L', ...at(tipIn + deep, -half)]], open: true }); set(at(Math.min(tipIn, far(tip, back)), 0)); }
  }, far = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]), steps = out.filter(q => q[0] !== 'Z'); if (steps.length < 2) return { list: out, heads };
  const a = steps[0], b = steps[1], y = steps[steps.length - 2], z = steps[steps.length - 1], before = z[0] === 'C' ? far(z.slice(3, 5), z.slice(5)) > .01 ? z.slice(3, 5) : z.slice(1, 3) : y.slice(-2), after = b[0] === 'C' && far(b.slice(1, 3), a.slice(1)) < .01 ? b.slice(3, 5) : b.slice(1, 3);
  one(line.tail, z.slice(-2), before, p => z.splice(-2, 2, ...p)); one(line.head, a.slice(1), after, p => a.splice(1, 2, ...p)); return { list: out, heads };
}
function paintLine(pen, paths, line, box) {
  const f = line?.fill; if (!f || f.none || !(f.hex || f.stops) || line.width === undefined && !f) return; const hex = f.hex, width = Math.max(line.width || .01, .01), alpha = f.stops ? f.stops.reduce((a, s) => a + s[2], 0) / f.stops.length : f.alpha; if (!alpha) return;
  if (alpha < 1) { pen.push(); pen.fade(alpha); } const look = { hex, width, dash: line.dash?.map(v => Math.max(.01, v * width)), cap: line.cap || 0, join: line.join ?? 1, blend: f.stops && !(box.w < .1 && box.h < .1) ? f : null, box };
  for (const p of paths) { const { list, heads } = p.open ? ends(p.list, { ...line, width }) : { list: p.list, heads: [] }; if (line.cmpd === 'dbl' && width > 2) { pen.stroke(list, look); pen.stroke(list, { ...look, hex: 'FFFFFF', width: width / 3, blend: null }); } else pen.stroke(list, look); for (const h of heads) if (h.open) pen.stroke(h.list, { ...look, dash: null, cap: 1, join: 0 }); else pen.solid(h.list, hex); }
  if (alpha < 1) pen.pop();
}
async function paintEffects(pen, s, paths, box, line) {
  const e = s.effects; if (!e || !e.shadow && !e.glow) return; const filled = paths.filter(p => p.fill !== false), body = solidOf(s.fill), lists = (body && filled.length ? filled : paths).map(p => p.list), edge = line?.fill && !line.fill.none && (line.fill.hex || line.fill.stops) ? line.width || .75 : 0; if (!body && !edge) return;
  const look = { lists, stroke: body ? 0 : edge, dash: body ? null : line?.dash?.map(v => Math.max(.01, v * (line.width || .75))), cap: line?.cap, w: box.w, h: box.h, picture: s.picture && s.fill.blip.image.kind === 'png' && s.fill.blip.image.clear && !s.fill.blip.crop ? await looked(s.fill.blip.image, s.fill.blip.looks) : null };
  if (e.glow) { const p = await softShape({ ...look, hex: e.glow.hex, alpha: e.glow.alpha, blur: e.glow.r * .525, grow: e.glow.r * .45 }); await pen.pictureIn(p.image, p.x, p.y, p.w, p.h); }
  if (e.shadow) { const d = e.shadow, see = body && s.fill.stops?.some(q => q[2] < 1) ? { ...s.fill, box: around(lists) || box } : null, k = body && s.fill.hex && !s.fill.stops ? s.fill.alpha ?? 1 : 1, p = await softShape({ ...look, hex: d.hex, alpha: d.alpha * k, blur: d.blur, see }); if (!p) return; const a = (d.dir - (d.turns ? 0 : s.turn || 0)) * Math.PI / 180, dx = d.dist * Math.cos(a), dy = d.dist * Math.sin(a), ax = /l$/.test(d.algn) ? 0 : /r$/.test(d.algn) ? 1 : .5, ay = /^t/.test(d.algn) ? 0 : /^b/.test(d.algn) ? 1 : .5; await pen.pictureIn(p.image, box.w * ax * (1 - d.sx) + p.x * d.sx + dx, box.h * ay * (1 - d.sy) + p.y * d.sy + dy, p.w * d.sx, p.h * d.sy); }
}
/** The outlines of a word, from its left end and one size above its baseline. Null for joined letters. */
function lettersOf(i) {
  if (hasRtl(i.t)) return null; const v = face(i.f), out = [], body = i.w - i.letter * [...i.t].length, plain = measure(i.t, i.f, i.size), wide = plain > 0 && body > 0 ? body / plain * v.stretch : v.stretch; let at = 0;
  for (const c of i.t) { const cp = c.codePointAt(0), one = v.main.real.hasGlyphForCodePoint(cp) || !v.back ? v.main : v.back, g = one.real.glyphForCodePoint(cp), k = i.size / one.real.unitsPerEm, X = n => at + n * k * wide, Y = n => i.size - n * k; let x = 0, y = 0; for (const { command, args: q } of g.path.commands) { if (command === 'moveTo') { out.push(['M', X(q[0]), Y(q[1])]); [x, y] = q; } else if (command === 'lineTo') { out.push(['L', X(q[0]), Y(q[1])]); [x, y] = q; } else if (command === 'quadraticCurveTo') { out.push(['C', X(x + (q[0] - x) * 2 / 3), Y(y + (q[1] - y) * 2 / 3), X(q[2] + (q[0] - q[2]) * 2 / 3), Y(q[3] + (q[1] - q[3]) * 2 / 3), X(q[2]), Y(q[3])]); x = q[2]; y = q[3]; } else if (command === 'bezierCurveTo') { out.push(['C', X(q[0]), Y(q[1]), X(q[2]), Y(q[3]), X(q[4]), Y(q[5])]); x = q[4]; y = q[5]; } else out.push(['Z']); } at += g.advanceWidth * k * wide + i.letter; }
  return out;
}
/** One line of words. x, y = left end and baseline. */
async function paintWords(pen, items, x0, y, line, env, whole) {
  // Neighbours with one look are written together.
  const list = []; for (const i of items) { const last = list[list.length - 1]; if (last && i.kind !== 'tab' && i.kind !== 'mark' && last.o === i.o && last.f === i.f && last.size === i.size && last.kind !== 'mark' && last.kind !== 'tab' && !last.plain && !hasRtl(last.t + i.t) && Math.abs(last.x + last.w - i.x) < .02 && !(i.kind === 's' && i.plain)) { last.t += i.t; last.w += i.w; } else list.push({ ...i }); }
  for (const i of list) if (i.o.mark && i.w > 0) { const m = lineMark(i.full, rise(i.f), { pct: 1 }, 0), c = i.o.mark; await paintFill(pen, rectList(x0 + i.x, y - m.up, i.w, m.up + m.down), c, null, env); }
  for (const i of list) {
    const x = x0 + i.x, yb = y - i.up, o = i.o; let f = o.fill; if (i.picture) { await paintBlip(pen, rectList(x, yb - i.size * .8, i.size, i.size), { ...i.picture, tile: null }, { x, y: yb - i.size * .8, w: i.size, h: i.size }); continue; }
    if (i.w <= 0 && i.kind !== 'w') continue; const edge = o.edge?.fill && !o.edge.fill.none && o.edge.fill.hex ? { color: o.edge.fill.hex, width: o.edge.width || .75 } : i.f.bold && thin(i.f.name) ? 'bold' : null, see = f?.none ? 0 : f?.stops ? 1 : f?.alpha ?? 1, hex = f?.hex || '000000';
    const write = async (color, dx = 0, dy = 0) => { if (i.kind === 'tab' || !i.t.trim()) return; const plain = measure(i.t, i.f, i.size), n = [...i.t].length, body = i.w - i.letter * n, stretch = plain > 0 && body > 0 ? body / plain : 1; const arrows = /^[\u2190\u2192\u2194]$/.test(i.t) && /^arial$/i.test(i.f.name) ? 1.45 : 1; await pen.text(i.t, i.f, x + dx - (arrows - 1) * i.w / 2, yb + dy, { size: i.size, color, stretch: arrows > 1 ? arrows : Math.abs(stretch - 1) < .0005 ? 1 : stretch, gap: i.letter, rtl: !!line.par.rtl, edge: edge === 'bold' ? { color, width: i.size * .032 } : edge, base: i.level === undefined ? undefined : !!(i.level & 1) }); };
    const sh = o.effects?.shadow || env.wordShadow, glow = o.effects?.glow, letters = (sh?.blur > .4 || glow) && i.t.trim() && i.kind !== 'tab' ? lettersOf(i) : null, soft = async q => { const p = await softShape({ lists: [letters], full: true, w: i.w, h: i.size * 1.3, ...q }); return p; };
    if (letters && glow) { const p = await soft({ hex: glow.hex, alpha: glow.alpha, blur: glow.r * .525, grow: glow.r * .45 }); await pen.pictureIn(p.image, x + p.x, yb - i.size + p.y, p.w, p.h); }
    if (letters && sh) { const a = sh.dir * Math.PI / 180, p = await soft({ hex: sh.hex, alpha: sh.alpha * (see || 1), blur: sh.blur }); await pen.pictureIn(p.image, x + p.x + sh.dist * Math.cos(a), yb - i.size + p.y + sh.dist * Math.sin(a), p.w, p.h); }
    else if (sh && i.t.trim()) { const a = sh.dir * Math.PI / 180; pen.push(); pen.fade(sh.alpha * (sh.blur > 2 ? .6 : 1) * (see || 1)); await write(sh.hex, sh.dist * Math.cos(a), sh.dist * Math.sin(a)); pen.pop(); }
    if (see || edge) { const clear = see > 0 && see < 1; if (clear) { pen.push(); pen.fade(see); } if (f?.stops) { pen.push(); pen.blendColor(f, whole || { x, y: yb - i.size, w: i.w, h: i.size * 1.2 }, false, hex); await write(hex); pen.pop(); } else await write(hex);
      const real = face(i.f).main.real, em = real.unitsPerEm, bar = (at, t, double) => { const c = at === 'u' && o.underFill?.hex || hex, pos = at === 'u' ? -(real.underlinePosition || -.1 * em) / em : -.25, low = at === 'u' ? double ? 0 : .07 : .033, h = Math.max(.02, (real.underlineThickness || .05 * em) / em) * i.size * (/heavy/i.test(t) ? 1.4 : double ? .41 : .7), Y = yb + (pos + low) * i.size; if (/dash|dot/i.test(t)) pen.stroke([['M', x, Y + h / 2], ['L', x + i.w, Y + h / 2]], { hex: c, width: h, dash: /dash/i.test(t) ? [4 * h, 3 * h] : [h, h] }); else { pen.rect(x, Y - (at === 'u' ? 0 : h / 2), i.w, h, c); if (double) pen.rect(x, Y + 2.7 * h, i.w, h, c); } };
      if (o.underline && i.kind !== 'mark') bar('u', o.underline, /dbl/i.test(o.underline)); if (o.strike && i.kind !== 'mark') bar('s', o.strike, /dbl/i.test(o.strike)); if (clear) pen.pop(); }
    if (o.link && i.w > 0) pen.link(o.link, x, yb - i.size * .95, i.w, i.size * 1.2);
  }
}
/** One letter below the other, in columns. */
async function stacked(pen, text, w, h, env) {
  const { box } = text, room = h - box.t - box.b, k = box.scale || 1, columns = []; let col = null, y = 0; const open = () => { columns.push(col = { items: [], wide: 0 }); y = 0; };
  for (const par of text.paras) { open(); for (const b of bits(par, k, env)) { if (b.kind === 'br') { open(); continue; } const step = b.full * 1.417, signs = [...b.t]; col.wide = Math.max(col.wide, b.full * 1.46); if (b.kind === 's' || b.kind === 'tab') { if (y) y += step * signs.length; continue; } if (y && y + step * signs.length > room + .1) { open(); col.wide = b.full * 1.46; } for (const t of signs) { if (y + step > room + .1 && y) { open(); col.wide = b.full * 1.46; } col.items.push({ b, t, y, par }); y += step; } } if (!col.wide) col.wide = (par.end.size || 18) * k * 1.2; }
  const all = columns.reduce((n, c) => n + c.wide, 0), W = w - box.l - box.r, back = /Rtl$/.test(box.vert); let x = box.l + (box.anchor === 'ctr' ? (W - all) / 2 : (box.anchor === 'b') !== back ? W - all : 0);
  for (const c of back ? columns.reverse() : columns) { for (const { b, t, y: at, par } of c.items) { const lw = wide(t, b.f) * b.size; await paintWords(pen, [{ ...b, t, w: lw, letter: 0, x: (c.wide - lw) / 2 }], x, box.t + at + (rise(b.f) + .17) * b.full, { par }, env); } x += c.wide; } return h;
}
/** Text in a box of w x h points (corner 0, 0). */
async function paintText(pen, text, w, h, env) {
  if (/^wordArtVert/.test(text.box.vert) && !text.paras.some(p => p.runs.some(r => hasRtl(r.t)))) return stacked(pen, text, w, h, env);
  if (/^wordArtVert/.test(text.box.vert)) text = { ...text, box: { ...text.box, vert: 'horz' }, paras: text.paras.map(p => ({ ...p, align: 'ctr', runs: p.runs.map(r => ({ ...r, t: [...r.t].join('\v') })) })) }; // one letter below the other
  const { box } = text, way = /^(vert|eaVert|wordArtVert|wordArtVertRtl|mongolianVert)$/.test(box.vert) ? 90 : box.vert === 'vert270' ? 270 : 0; if (way) { pen.place({ x: 0, y: 0, w, h }, 0); pen.turn(way, w / 2, h / 2); pen.push(1, -h / 2, -w / 2); [w, h] = [h, w]; }
  const cols = Math.max(1, +box.numCol || 1), gap = (+box.spcCol || 0) / 12700, turned = way === 90 ? { l: box.t, r: box.b, t: box.r, b: box.l } : way ? { l: box.b, r: box.t, t: box.l, b: box.r } : box, W = Math.max(1, (w - turned.l - turned.r - gap * (cols - 1)) / cols), H = h - turned.t - turned.b, all = laid(text, W, env), groups = [];
  if (cols > 1) { let list = [], from = 0; for (const l of all.lines) { if (list.length && l.y + l.down - from > H + .1 && groups.length < cols - 1) { groups.push({ list, from }); list = []; from = l.y - l.up; } list.push(l); } groups.push({ list, from }); } else groups.push({ list: all.lines, from: 0 });
  const tall = cols > 1 ? Math.max(...groups.map(g => { const l = g.list[g.list.length - 1]; return l ? l.y + l.down - g.from : 0; })) : all.h, top = turned.t + (box.anchor === 'ctr' ? (H - tall) / 2 : box.anchor === 'b' ? H - tall : 0);
  // Without line breaks the words may stand wider than their box.
  const free = box.wrap === 'none', mid = box.anchorCtr === '1' || box.anchorCtr === 'true';
  for (const [n, g] of groups.entries()) for (const l of g.list) { const room = free && mid ? all.w : W, x = turned.l + n * (W + gap) + (mid ? (W - Math.min(all.w, free ? all.w : W)) / 2 * (l.par.align === 'l' || free ? 1 : 0) : 0), y = top + l.y - g.from; await paintWords(pen, arranged(l, room), x, y, l, env, { x: turned.l, y: top, w: W, h: tall }); }
  if (way) { pen.pop(); pen.pop(); pen.pop(); } return tall;
}
/** The box that outlines really fill. */
function around(lists) {
  let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity; const put = (x, y) => { l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); b = Math.max(b, y); };
  for (const list of lists) { let x = 0, y = 0; for (const [op, ...q] of list) { if (op === 'C') for (let i = 1; i < 12; i++) { const k = i / 12, m = 1 - k, mix = j => m * m * m * (j ? y : x) + 3 * m * m * k * q[j] + 3 * m * k * k * q[2 + j] + k * k * k * q[4 + j]; put(mix(0), mix(1)); } if (q.length) { [x, y] = q.slice(-2); put(x, y); } } }
  return r > l && b > t ? { x: l, y: t, w: r - l, h: b - t } : null;
}
async function paintShape(pen, s, env) {
  const r = s.rect, box = { x: 0, y: 0, w: r.w, h: r.h }, made = outline(s.geom, r.w, r.h); env = { ...env, at: r, groupFill: env.groupFill && { ...env.groupFill, box: () => ({ x: env.groupFill.r.x - r.x, y: env.groupFill.r.y - r.y, w: env.groupFill.r.w, h: env.groupFill.r.h }) } };
  const seen = s.fill?.stops ? around(made.paths.filter(p => p.fill).map(p => p.list)) || box : box; pen.place(r, s.turn, s.flipX, s.flipY); await paintEffects(pen, s, made.paths, box, s.line); if (s.back) for (const p of made.paths) if (p.fill) await paintFill(pen, p.list, s.back, box, env);
  for (const p of made.paths) { if (p.fill && !p.open | p.list.length > 2 && p.fill) await paintFill(pen, p.list, shaded(s.fill, p.fill), seen, env); if (p.stroke) paintLine(pen, [p], s.line, box); }
  if (s.link) pen.link(s.link, 0, 0, r.w, r.h); pen.pop();
  if (s.text) { const t = s.textRect || made.text, own = s.textRect?.turn || 0, spin = (numeric(s.text.box.rot) / 6e4) + (s.flipY ? 180 : 0) + own; let { x } = t; const { y } = t; if (!s.textRect && !!s.flipX !== !!s.flipY) x = r.w - t.x - t.w; pen.place(r, s.turn); if (spin) { pen.turn(spin, r.w / 2, r.h / 2); pen.push(1, -r.w / 2, -r.h / 2); } pen.push(1, x, y); const bare = s.effects?.shadow && !solidOf(s.fill) && !(s.line?.fill && !s.line.fill.none && (s.line.fill.hex || s.line.fill.stops)); await paintText(pen, s.text, t.w, t.h, bare ? { ...env, wordShadow: s.effects.shadow } : env); pen.pop(); if (spin) { pen.pop(); pen.pop(); } pen.pop(); }
}
const numeric = v => Number.isFinite(+v) ? +v : 0;
async function paintTable(pen, s, env) {
  const { cols, rows, rtl } = s.table, xs = [0]; for (const c of cols) xs.push(xs[xs.length - 1] + c); const heights = rows.map(r => r.h), cells = [];
  for (const [r, row] of rows.entries()) { let c = 0; for (const cell of row.cells) { const at = c++; if (cell.skip) continue; const w = xs[Math.min(cols.length, at + cell.span)] - xs[at], b = cell.box, up = /vert/.test(b.vert) && b.vert !== 'horz', need = up || !cell.text ? 0 : laid({ ...cell.text, box: { ...cell.text.box, wrap: 'square' } }, Math.max(1, w - b.l - b.r), env).h + b.t + b.b; cells.push({ r, c: at, cell, w, need }); } }
  for (const { r, cell, need } of cells) if (cell.down === 1) heights[r] = Math.max(heights[r], need); for (const { r, cell, need } of cells) if (cell.down > 1) { const have = heights.slice(r, r + cell.down).reduce((a, b) => a + b, 0); if (need > have) heights[Math.min(rows.length, r + cell.down) - 1] += need - have; }
  const ys = [0]; for (const h of heights) ys.push(ys[ys.length - 1] + h); const X = (c, span) => rtl ? xs[cols.length] - xs[Math.min(cols.length, c + span)] : xs[c]; pen.push(1, s.rect.x, s.rect.y);
  if (s.table.back) await paintFill(pen, rectList(0, 0, xs[cols.length], ys[rows.length]), s.table.back, { x: 0, y: 0, w: xs[cols.length], h: ys[rows.length] }, env);
  const H = new Map(), V = new Map(), put = (map, k, line, own) => { if (!line) return; const old = map.get(k); if (!old || own && !old.own || own === old.own && (own || (line.width || 0) >= (old.line.width || 0) && !line.fill?.none)) map.set(k, { line, own }); };
  for (const { r, c, cell, w } of cells) {
    const x = X(c, cell.span), y = ys[r], end = Math.min(rows.length, r + cell.down), h = ys[end] - y; cell.at = { x, y, w, h }; if (solidOf(cell.fill)) await paintFill(pen, rectList(x, y, w, h), cell.fill, { x, y, w, h }, env);
    const e = cell.edges, o = cell.own; for (let i = 0; i < cell.span; i++) { put(H, r + '|' + (c + i), e.t, o.t); put(H, end + '|' + (c + i), e.b, o.b); } for (let i = r; i < end; i++) { put(V, i + '|' + c, e.l, o.l); put(V, i + '|' + Math.min(cols.length, c + cell.span), e.r, o.r); }
  }
  const draw = (line, a, b) => paintLine(pen, [{ list: [['M', ...a], ['L', ...b]] }], line, { x: a[0], y: a[1], w: b[0] - a[0], h: b[1] - a[1] }), same = (a, b) => JSON.stringify(a) === JSON.stringify(b), px = c => rtl ? xs[cols.length] - xs[c] : xs[c];
  for (let r = 0; r <= rows.length; r++) for (let c = 0; c < cols.length; c++) { const l = H.get(r + '|' + c)?.line; if (!l) continue; let e = c + 1; while (e < cols.length && same(H.get(r + '|' + e)?.line, l)) e++; draw(l, [px(c), ys[r]], [px(e), ys[r]]); c = e - 1; }
  for (let c = 0; c <= cols.length; c++) for (let r = 0; r < rows.length; r++) { const l = V.get(r + '|' + c)?.line; if (!l) continue; let e = r + 1; while (e < rows.length && same(V.get(e + '|' + c)?.line, l)) e++; draw(l, [px(c), ys[r]], [px(c), ys[e]]); r = e - 1; }
  for (const { cell } of cells) { const { x, y, w, h } = cell.at; if (cell.edges.down) draw(cell.edges.down, [x, y], [x + w, y + h]); if (cell.edges.up) draw(cell.edges.up, [x, y + h], [x + w, y]); if (cell.text?.filled) { pen.push(1, x, y); await paintText(pen, { ...cell.text, box: { ...cell.text.box, ...cell.box } }, w, h, env); pen.pop(); } }
  pen.pop();
}
/** A shape of a group at its place on the slide. Words and lines keep their size, as in PowerPoint. */
function moved(s, g, kx, ky) {
  const side = Math.abs(((s.turn % 180) + 180) % 180 - 90) < 45, sx = side ? ky : kx, sy = side ? kx : ky, r = s.rect, cx = g.rect.x + (r.x + r.w / 2 - g.inner.x) * kx, cy = g.rect.y + (r.y + r.h / 2 - g.inner.y) * ky, w = r.w * sx, h = r.h * sy, mx = g.rect.x + g.rect.w / 2, my = g.rect.y + g.rect.h / 2; let dx = cx - mx, dy = cy - my, { turn, flipX, flipY } = s;
  if (g.flipX) { dx = -dx; turn = -turn; flipX = !flipX; } if (g.flipY) { dy = -dy; turn = -turn; flipY = !flipY; } if (g.turn) { const a = g.turn * Math.PI / 180; [dx, dy] = [dx * Math.cos(a) - dy * Math.sin(a), dx * Math.sin(a) + dy * Math.cos(a)]; turn += g.turn; }
  return { ...s, rect: { x: mx + dx - w / 2, y: my + dy - h / 2, w, h }, turn, flipX, flipY, textRect: s.textRect && { ...s.textRect, x: s.textRect.x * sx, y: s.textRect.y * sy, w: s.textRect.w * sx, h: s.textRect.h * sy } };
}
async function paintAll(pen, list, env) {
  for (const s of list) {
    if (s.type === 'group') { if (!s.list) continue; const kx = s.rect.w / (s.inner.w || s.rect.w || 1), ky = s.rect.h / (s.inner.h || s.rect.h || 1), fill = s.fill && !s.fill.group ? { fill: s.fill, r: s.rect } : env.groupFill; await paintAll(pen, s.list.map(c => moved(c, s, kx, ky)), { ...env, groupFill: fill }); if (s.link) pen.link(s.link, s.rect.x, s.rect.y, s.rect.w, s.rect.h); }
    else if (s.type === 'table') await paintTable(pen, s, env);
    else if (s.type === 'chart') { pen.place(s.rect, s.turn); await drawArt(pen, s, 0, 0, s.rect.w, s.rect.h, { options: {}, calc: { list: () => [] }, sheet: null }); pen.pop(); }
    else if (s.type === 'shape') await paintShape(pen, s, env);
  }
}
/** Fonts that the presentation carries inside itself and that the site does not have. */
async function unpack(deck, seen) {
  const names = []; for (const e of deck.embedded || []) {
    const files = {}; if (!e.name || !seen.has(e.name) || isExactFont(e.name)) continue;
    for (const [style, part] of Object.entries(e.files)) try { const { eotToTtf, parseEotMetadata } = await import('./vendor/mtx/mtx-decompressor.mjs'), bytes = await deck.zip.read(part); if ((parseEotMetadata(bytes).permissions & 15) !== 2) files[style] = eotToTtf(bytes); } catch (error) { console.warn('font in the file', error); }
    if (Object.keys(files).length) { const family = addOwnFont(files); try { for (const style of Object.keys(files)) await loadFont('@embedded:' + family + ':' + style); names.push([e.name, family]); carried.set(e.name.toLowerCase(), files); } catch { /* not usable */ } }
  } useOwnFonts(names);
}
/** Every font of the slides, loaded before anything is measured. */
export async function getFonts(deck) {
  faces.clear(); carried.clear(); useOwnFonts([]);
  const fonts = new Set(), seen = new Set(); let odd = false, arabic = false; const theme = { current: null };
  const look = (o, t = '') => { const main = nameOf(o.latin, theme.current, theme.current.faces['+mn-lt'] || 'Calibri'); for (const n of new Set([/^(wingdings|webdings|symbol)/i.test(main) ? 'Calibri' : main, EAST.test(t) && nameOf(o.ea, theme.current, main), hasRtl(t) && nameOf(o.cs, theme.current, main)])) if (n) { fonts.add(fontOf(n, o.bold, o.italic)); if (t.trim() && (n !== main || [...t].some(c => c.trim() && script(c) === 'latin'))) seen.add(n); } if (/[^\x20-\x7e\u00a0-\u017f\u2013\u2014\u2018-\u201d\u2022\u2026\v\t]/.test(t)) odd = true; if (/[\u2190-\u2195\u21a8]/.test(t)) fonts.add(fontOf('Arial', o.bold, o.italic)); if (hasRtl(t)) arabic = true; };
  const words = t => { for (const p of t?.paras || []) { look(p.end); for (const r of p.runs) look(r.look, r.t); if (p.bullet) { odd = true; const o = p.runs[0]?.look || p.end, n = nameOf(p.bulletFont, theme.current, nameOf(o.latin, theme.current)); fonts.add(fontOf(/^(wingdings|webdings|symbol)/i.test(n) ? 'Calibri' : n, false, false)); fonts.add(fontOf(n, o.bold, o.italic)); } } };
  const walk = list => { for (const s of list) { if (s.list) walk(s.list); if (s.text) words(s.text); if (s.table) for (const r of s.table.rows) for (const c of r.cells) words(c.text); } };
  for (const s of deck.slides) { if (!s.theme) continue; theme.current = s.theme; fonts.add(fontOf('Calibri')); walk(s.under); walk(s.list); }
  await unpack(deck, seen); await loadFonts(fonts, arabic ? 'arabic' : odd ? 'odd' : false); if (deck.artFonts.length) await loadFonts(deck.artFonts, true);
  return { names: [...seen], other: [...seen].filter(n => !isExactFont(n)) };
}
/** One slide on the pen, whose place and scale are set already. */
export async function paintSlide(pen, slide, deck) {
  const env = { slide: deck.size, theme: slide.theme, number: slide.number, back: slide.back }, whole = { x: 0, y: 0, ...deck.size }; if (!slide.theme) return; pen.clip(0, 0, whole.w, whole.h);
  if (slide.back && !slide.back.none) await paintFill(pen, rectList(0, 0, whole.w, whole.h), slide.back, whole, env); await paintAll(pen, slide.under, env); await paintAll(pen, slide.list, env); pen.pop();
}
export { Book };
export const newBook = async () => Book.create();
export { SlidePen };
