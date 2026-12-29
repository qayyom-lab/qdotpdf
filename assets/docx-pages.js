// Word to PDF: puts the paragraphs, tables and pictures of a Word file on pages, the way Word does, and draws the pages.
// Points everywhere, y goes down. A page is a list of things to draw; the preview and the PDF use the same list.
import bidiFactory from './vendor/bidi.min.mjs';
import { Book, face, hasRtl, loadFonts, measure, readable } from './xlsx-pen.js?v=stage-1-59z3';
import { drawArt } from './xlsx-drawing.js?v=stage-1-59z3';
import { countAs } from './docx-open.js?v=stage-1-59z3';
import { arabicWidth, latinWidth, realFont } from './docx-widths.js?v=stage-1-59z3';

const EPS = .02, SPACE = /[ \u2000-\u200a\u3000]/, RTL_CHAR = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/;
const CJK = /[\u2e80-\u303e\u3041-\u33ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef]/;
let bidi;

/* ---------- Letters ---------- */
const wides = new Map();
/** Width of a text in Word: the real font's numbers where they are known, else those of its stand-in. */
function wide(text, f) {
  if (!text) return 0;
  const real = realFont(f.name, f.bold)?.widths;
  if (hasRtl(text)) { const w = arabicWidth(text, f.name, f.bold, c => wide(c, f) / f.size); return w === null ? measure(text, f) : w * f.size; }
  if (!real) { const w = latinWidth(text, f.name, t => measure(t, f) / f.size); return w === null ? measure(text, f) : w * f.size; }
  let w = 0; for (const c of text) { const i = c.charCodeAt(0) - 32; w += i >= 0 && i < 95 ? real[i] * f.size : i === 128 ? real[0] * f.size : i === 0x2019 - 32 || i === 0x2018 - 32 ? real[12] * f.size : i === 0x2013 - 32 ? real[16] * f.size : measure(c, f); }
  return w;
}
/** How much closer the letters of a word stand when a Word file asks for kerning or for joined letters (fi, ti, tt). */
const kerned = new Map();
function kerning(text, f, kern, liga) {
  if (text.length < 2 || realFont(f.name, f.bold)?.widths || hasRtl(text)) return 0; const { real, key } = face(f).main, id = key + (kern ? 'k' : '') + (liga ? 'l' : '') + text; let k = kerned.get(id);
  if (k === undefined) { try { k = real.layout(text, { kern, liga, clig: liga, calt: false }).advanceWidth; for (const g of real.glyphsForString(text)) k -= g.advanceWidth; k /= real.unitsPerEm; } catch { k = 0; } if (kerned.size > 60000) kerned.clear(); kerned.set(id, k); }
  return k * f.size;
}
/** Arabic letters of Word's fonts are smaller than those of our Arabic font: draw ours a little smaller, the same for every word, instead of only narrower. */
const sizes = new Map(), SAMPLE = 'السادة شركة المثال للتجارة العامة';
function smaller(f) { const id = f.name + (f.bold ? '|b' : ''); if (!sizes.has(id)) sizes.set(id, Math.min(1.12, Math.max(.7, Math.sqrt(wide(SAMPLE, f) / measure(SAMPLE, f))))); return sizes.get(id); }
/** Height above and below the baseline of one line of a font, with the gap that Word adds. */
function lineOf(f) {
  let v = wides.get(f); if (v) return v;
  const real = realFont(f.name, f.bold); let up, down, gap;
  if (real) { if (real.useTypo) [up, down, gap] = real.typo; else { [up, down] = real.win; gap = Math.max(0, real.hhea[2] - (up + down - real.hhea[0] - real.hhea[1])); } }
  else { const one = face(f).main, font = one.real, em = font.unitsPerEm, o = font['OS/2'], h = font.hhea, typo = o?.fsSelection?.useTypoMetrics; if (typo) { up = o.typoAscender / em; down = -o.typoDescender / em; gap = o.typoLineGap / em; } else { up = one.up; down = one.down; gap = Math.max(0, (h?.lineGap || 0) / em - (up + down - (h.ascent - h.descent) / em)); } }
  v = { up: up * f.size, down: down * f.size, gap: gap * f.size }; wides.set(f, v); return v;
}

/** The text of a line for putting right-to-left words in order: a slash between two numbers counts as a plain sign, as in Word. */
const turned = list => { const all = list.map(l => l[0]).join(''), own = list.flatMap(([t, rtl]) => Array(t.length).fill(rtl)); return all.replace(/\//g, (c, i) => own[i] && /\d/.test(all[i - 1] || '') && /\d/.test(all[i + 1] || '') ? '|' : c); };
/** Right-to-left text in pieces: numbers take the font of Latin text in Word, except those that belong to Latin words (QP-2026). */
function digits(t) {
  const out = []; let latin = false;
  for (const part of t.match(/\d+(?:[.,:]\d+)*|\D+/g) || []) { const number = /\d/.test(part[0]); if (number) { out.push([part, !latin]); continue; } const strong = part.match(/[A-Za-z\u00c0-\u024f]|[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/g); if (strong) latin = !hasRtl(strong[strong.length - 1]); out.push([part, false]); }
  return out;
}
/* ---------- A paragraph cut into words, gaps, tabs and pictures ---------- */
const atomsOf = new WeakMap();
function cut(par, book) {
  if (atomsOf.has(par)) return atomsOf.get(par);
  const out = []; let open = true; // may the line break before the next word?
  const word = (t, r, f) => { const w = (wide(t, f) + (r.kern || r.liga && !r.gap ? kerning(t, f, r.kern, r.liga && !r.gap) : 0)) * r.wide + r.gap * [...t].length; out.push({ k: 'w', t, r, f, w, brk: open }); open = false; };
  const text = (t, r, f) => {
    for (const part of t.match(/[ \u2000-\u200a\u3000]+|[^ \u2000-\u200a\u3000]+/g) || []) {
      if (SPACE.test(part[0])) { out.push({ k: 's', t: part, r, f, w: wide(part, f) * r.wide + r.gap * part.length }); open = true; continue; }
      for (const bit of part.match(/\u200b|[\u2e80-\u303e\u3041-\u33ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff00-\uffef]|[-\u2013\u2014]*[^-\u2013\u2014\u200b\u2e80-\u303e\u3041-\u33ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff00-\uffef]*[-\u2013\u2014]*/g) || []) {
        if (!bit) continue; if (bit === '\u200b') { open = true; continue; }
        const east = CJK.test(bit) && bit.length <= 2; if (east) open = !/[、。，．）」』】！？：；]/.test(bit);
        word(bit, r, f); open = east || /[^-\u2013\u2014][-\u2013\u2014]+$/.test(bit);
      }
    }
  };
  for (const it of par.items) {
    if (it.k === 't') {
      const { r } = it; let t = readable(it.t, r.f.name); if (r.caps) t = t.toUpperCase();
      const parts = r.complex ? r.fd ? digits(t).map(([x, own]) => [x, own ? r.fd : r.fc]) : [[t, r.fc]] : hasRtl(t) ? (t.match(/[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]+(?:[\s\u0660-\u0669]+(?=[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]))*|[^\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]+/g) || []).map(x => [x, RTL_CHAR.test(x) ? r.fc : r.f]) : [[t, r.f]];
      for (const [x, f] of parts) {
        if (r.small) { const low = book.fontOf(f.name, f.size * .8, f.bold, f.italic); for (const y of x.match(/[\p{Ll}]+|[^\p{Ll}]+/gu) || []) text(y.toUpperCase(), r, /\p{Ll}/u.test(y) ? low : f); }
        else text(x, r, f);
      }
    } else if (it.k === 'tab') { out.push({ ...it, w: 0 }); open = true; }
    else if (it.k === 'br') { out.push({ ...it, w: 0 }); open = true; }
    else if (it.k === 'art') { if (it.art.inline) { const e = it.art.edge; out.push({ ...it, w: it.art.w + (e ? e.l + e.r : 0), brk: true }); open = true; } else out.push({ ...it, k: 'float', w: 0 }); }
    else if (it.k === 'note' && it.quiet) out.push({ ...it, w: 0 });
    else if (it.k === 'field' || it.k === 'note' || it.k === 'noteNo') { out.push({ ...it, f: it.r.f, w: 0, brk: false, live: true }); open = false; }
    else out.push({ ...it, w: 0 }); // bookmark, old page break
  }
  atomsOf.set(par, out); return out;
}
const DASHES = { dotted: [1, 1], dashed: [4, 3], dashSmallGap: [4, 1.5], dotDash: [4, 2, 1, 2], dotDotDash: [4, 2, 1, 2, 1, 2] };
const move = (list, dx, dy) => { for (const i of list) { i.x += dx; i.y += dy; if (i.x2 !== undefined) { i.x2 += dx; i.y2 += dy; } } return list; };
const sameLines = (a, b) => JSON.stringify([a.lines && Object.entries(a.lines), a.left, a.right]) === JSON.stringify([b.lines && Object.entries(b.lines), b.left, b.right]);
const visible = l => l && !l.none ? l : null;

/* ---------- Pages ---------- */
export function plan(book, choice = {}) {
  if (!choice.fit) return layAll(book, choice);
  // The pages stay as they are in Word; each one is made smaller or larger until it fits the chosen paper.
  const made = layAll(book, {});
  for (const page of made.pages) {
    const { w, h } = page.paper, wide = choice.turn ? choice.turn === 'landscape' : w > h, sheet = choice.paper || [w, h], a = Math.min(...sheet), b = Math.max(...sheet), k = Math.min((wide ? b : a) / w, (wide ? a : b) / h);
    page.base = page.paper; page.paper = { w: wide ? b : a, h: wide ? a : b }; page.scale = [k, (page.paper.w - w * k) / 2, (page.paper.h - h * k) / 2];
  }
  return made;
}
/** Where a height on the page of the document is in the PDF, counted from the bottom as in a PDF. */
export const heightOf = (page, y) => page.paper.h - (page.scale ? page.scale[2] + y * page.scale[0] : y);
/** Does the document print page numbers of its own? */
export function ownNumbers(book) {
  const look = list => (list || []).some(b => b.kind === 'p' ? b.items.some(i => i.k === 'field' && i.name === 'PAGE' || i.k === 'art' && art(i.art?.item)) : b.rows?.some(r => r.cells.some(c => look(c.blocks)))), art = d => !!d && (look(d.box?.blocks) || (d.parts || []).some(art));
  return book.sections.some(s => [...Object.values(s.head), ...Object.values(s.foot)].some(b => look(b?.blocks || b)));
}
function layAll(book, choice) {
  let total = book.pagesInWord || 1, early = new Map(), known = new Map(), numbers = [], made;
  for (let turn = 0; turn < 4; turn++) {
    made = lay(book, choice, total, early, known, numbers);
    const again = made.again, off = made.pages.length !== total; total = made.pages.length; early = made.early;
    const now = made.pages.map(p => countAs(p.number, p.env.numberFmt || 'decimal')), moved = made.usesMarks && (now.join() !== numbers.join() || [...made.marks].some(([k, v]) => known.get(k)?.page !== v.page)); known = made.marks; numbers = now;
    if (!again && !(off && made.usesTotal) && !moved) break;
  }
  return made;
}
function lay(book, choice, total, early, known, pages_) {
  const pages = [], marks = new Map(), heads = [], later = new Map(), state = { usesTotal: false, again: false };
  for (const [k, v] of early) later.set(k, v);

  /* ---- Lines ---- */
  const liveText = (a, env) => {
    if (a.k === 'note') { const n = noteNumber(a); return n; }
    if (a.k === 'noteNo') return env.noteNo || '';
    if (a.name === 'PAGE') return countAs(env.number ?? 1, ({ roman: 'lowerRoman', ROMAN: 'upperRoman', alphabetic: 'lowerLetter', ALPHABETIC: 'upperLetter' })[a.fmt] || env.numberFmt || 'decimal');
    if (a.name === 'NUMPAGES') { state.usesTotal = true; return countAs(total, ({ roman: 'lowerRoman', ROMAN: 'upperRoman' })[a.fmt] || 'decimal'); }
    if (a.name === 'SECTIONPAGES') { state.usesTotal = true; return String(env.sectionPages ? env.sectionPages() : total); }
    if (a.name === 'PAGEREF') { state.usesMarks = true; const at = marks.get(a.to) || known.get(a.to); return at && pages_[at.page] !== undefined ? pages_[at.page] : a.was || '1'; }
    if (a.name === 'SECTION') return String((env.section ?? 0) + 1);
    return '';
  };
  const { numbers } = book, noteNumber = a => numbers.get(a.id + (a.end ? 'e' : 'f')) || '';
  const nextStop = (p, at, label) => {
    const own = p.tabs?.find(t => t.at > at + .05 && t.kind !== 'bar' && (label || t.kind !== 'num')), hang = p.left > at + .05 && p.first < 0 ? { at: p.left, kind: 'left' } : null;
    if (own && (!hang || own.at <= hang.at)) return own; if (hang) return hang;
    return { at: (Math.floor(at / book.tab + 1e-3) + 1) * book.tab, kind: 'left', auto: true };
  };
  /** Fills one line between lo and hi (points from the side where the paragraph starts). */
  function fill(par, st, lo, hi, env) {
    const atoms = cut(par, book), { p } = par, placed = [], squeeze = /^(both|distribute)$/.test(p.align) && book.mode >= 15; let gaps = 0, cur = lo, pend = null, good = null, i = st.i, kind = 'end', body = false;
    const close = () => { if (!pend) return; const want = pend.kind === 'right' || pend.kind === 'end' ? pend.at - pend.w : pend.kind === 'center' ? pend.at - pend.w / 2 : pend.at - (pend.dot ?? pend.w), off = Math.max(0, want - pend.from); for (let k = pend.n; k < placed.length; k++) placed[k].x += off; placed[pend.n - 1].w += off; cur += off; pend = null; };
    const endOf = w => { if (!pend) return cur + w; const all = pend.w + w; return Math.max(pend.from + all, pend.kind === 'center' ? pend.at + all / 2 : pend.kind === 'decimal' && pend.dot !== undefined ? pend.at + all - pend.dot : pend.at); };
    const put = (a, w) => { placed.push({ a, x: cur, w }); cur += w; if (pend) { if (pend.kind === 'decimal' && pend.dot === undefined && a.k === 'w' && /[.,]\d*$/.test(a.t)) pend.dot = pend.w + wide(a.t.slice(0, Math.max(a.t.lastIndexOf('.'), a.t.lastIndexOf('.') < 0 ? a.t.lastIndexOf(',') : -1)), a.f); pend.w += w; } };
    const tab = a => {
      close(); gaps = 0; let stop;
      if (a.to) { stop = { at: a.to === 'left' ? cur : a.to === 'center' ? (0 + env.width) / 2 : env.width, kind: a.to === 'left' ? 'left' : a.to, lead: a.lead }; } else stop = nextStop(p, cur);
      if (stop.kind === 'left' && stop.at > hi + EPS && body) return false;
      const w = stop.kind === 'left' ? stop.at - cur : 0; placed.push({ a: { ...a, lead: stop.lead }, x: cur, w }); cur += w;
      if (stop.kind !== 'left') { pend = { kind: stop.kind, at: stop.at, from: cur, n: placed.length, w: 0 }; }
      return true;
    };
    if (st.first && par.label) {
      const l = par.label, t = readable(l.look.caps ? l.text.toUpperCase() : l.text, l.look.f.name), f = hasRtl(t) || l.look.complex ? l.look.fc : l.look.f, w = wide(t, f) * l.look.wide;
      if (l.align === 'right' || l.align === 'end') cur -= w; else if (l.align === 'center') cur -= w / 2;
      if (t) { placed.push({ a: { k: 'w', t, r: l.look, f }, x: cur, w }); cur += w; }
      if (l.after === 'tab') { const s = nextStop(p, cur, true), w2 = s.at - cur; placed.push({ a: { k: 's', t: '', r: l.look, f }, x: cur, w: w2, fixed: true }); cur += w2; }
      else if (l.after === 'space') { const w2 = wide(' ', f); placed.push({ a: { k: 's', t: ' ', r: l.look, f }, x: cur, w: w2, fixed: true }); cur += w2; }
    }
    const least = placed.length;
    for (; i < atoms.length; i++) {
      const a = atoms[i];
      if (a.k === 'w' || a.k === 'field' || a.k === 'note' || a.k === 'noteNo' || a.k === 'art') {
        let w = a.w; if (a.live) { a.now = liveText(a, env); w = wide(a.now, a.f) * a.r.wide; }
        if (a.k === 'art') w = Math.min(w, Math.max(hi - lo, 1e3)); if (a.k === 'art' && a.art.item.rule && !a.w) w = hi - lo;
        if (a.brk && body) good = { n: placed.length, i, cur, pend: pend && { ...pend } };
        if (endOf(w) - (squeeze ? gaps * .171 : 0) > Math.max(hi, pend && pend.kind !== 'left' ? pend.at : 0) + EPS) {
          if (good) { placed.length = good.n; i = good.i; cur = good.cur; pend = good.pend; kind = 'wrap'; break; }
          if (a.k === 'w' && [...a.t].length > 1) { // one long word: cut between letters
            const chars = [...a.t]; let n = 0, sum = 0; for (; n < chars.length; n++) { const one = wide(chars[n], a.f) * a.r.wide + a.r.gap; if (endOf(sum + one) > hi + EPS) break; sum += one; }
            n = Math.max(n, body ? 0 : 1); if (n > 0 && n < chars.length) { const head = { ...a, t: chars.slice(0, n).join(''), w: sum }, rest = { ...a, t: chars.slice(n).join(''), brk: true }; head.w = wide(head.t, a.f) * a.r.wide + a.r.gap * n; rest.w = wide(rest.t, a.f) * a.r.wide + a.r.gap * (chars.length - n); atoms.splice(i, 1, head, rest); put(head, head.w); i++; kind = 'wrap'; break; }
          }
          if (body) { kind = 'wrap'; break; }
        }
        put(a, w); body = true; continue;
      }
      if (a.k === 's') { put(a, a.w); gaps += a.w; body = true; continue; }
      if (a.k === 'tab') { if (!tab(a)) { kind = 'wrap'; break; } body = true; continue; }
      if (a.k === 'br') { placed.push({ a, x: cur, w: 0 }); i++; kind = a.kind; break; }
      placed.push({ a, x: cur, w: 0 });
    }
    close();
    return { par, placed, from: st.i, to: i, kind: i >= atoms.length && kind === 'end' ? 'end' : kind, lo, hi, least, last: i >= atoms.length };
  }
  /** Height of a filled line and where its baseline is. */
  function high(par, segs, env) {
    const { p, end } = par; let up = 0, down = 0, any = false, artUp = 0;
    const add = (f, rise = 0) => { const v = lineOf(f); up = Math.max(up, v.up + v.gap + rise); down = Math.max(down, v.down - rise); any = true; };
    for (const s of segs) for (const { a } of s.placed) {
      if (a.k === 'art') { const e = a.art.edge, h = a.art.h + (e ? e.t + e.b : 0); artUp = Math.max(artUp, h + a.r.rise); any = true; }
      else if (a.r && (a.k !== 'br' || !any)) { if (a.k === 'w' && !a.t) continue; add(a.r.script ? a.r.big : a.f || a.r.f, a.r.script ? 0 : a.r.rise); }
    }
    if (!any) add(end.f); // the paragraph mark counts only on an empty line
    const natural = up + down; let h, base;
    if (p.rule === 'exact') { h = p.line; base = h * .8; }
    else {
      // More than single: the room is added below. Less than single: above and below shrink. "At least": the room is added above.
      const k = p.rule === 'auto' ? p.line : 1; h = natural * k; base = k < 1 ? up * k : up;
      if (env.grid && p.snapToGrid !== false && p.rule === 'auto') { const g = Math.ceil(natural / env.grid - .01) * env.grid; base = up + (g - natural) / 2; h = g * k; }
      if (p.rule === 'atLeast' && h < p.line) { base += p.line - h; h = p.line; }
      if (artUp > base) { h += artUp - base; base = artUp; }
    }
    return { h, base, up, down };
  }

  /* ---- Things that float beside the text ---- */
  const holes = (S, y, h, x0, x1) => {
    let free = [[x0, x1]], down = Infinity;
    for (const f of S.floats) {
      if (f.y1 <= y + .01 || f.y0 >= y + h - .01 || f.x1 <= x0 || f.x0 >= x1 && !f.rows) continue;
      down = Math.min(down, f.y1); if (f.rows) { free = []; continue; }
      const next = []; for (const [a, b] of free) { if (f.x1 <= a || f.x0 >= b) { next.push([a, b]); continue; } const l = [a, f.x0], r = [f.x1, b], big = f.x0 - x0 >= x1 - f.x1; if (f.side !== 'right' && (f.side !== 'largest' || big) && l[1] - l[0] > 0) next.push(l); if (f.side !== 'left' && (f.side !== 'largest' || !big) && r[1] - r[0] > 0) next.push(r); }
      free = next;
    }
    const enough = down === Infinity ? free : free.filter(([a, b]) => b - a >= (book.mode >= 15 ? 15 : 56.7) || b - a >= (x1 - x0) * .6); return { free: enough, down };
  };
  const place = (S, art, x0, w, y, lineX) => { // where an anchored drawing stands
    const g = S.geo, H = { page: [0, g.w], margin: [g.left, g.w - g.left - g.right], column: [x0, w], character: [lineX, 0], leftMargin: [0, g.left], insideMargin: [0, g.left], rightMargin: [g.w - g.right, g.right], outsideMargin: [g.w - g.right, g.right] }, V = { page: [0, g.h], margin: [g.top, g.h - g.top - g.bottom], paragraph: [y, 0], line: [y, 0], topMargin: [0, g.top], insideMargin: [0, g.top], bottomMargin: [g.h - g.bottom, g.bottom], outsideMargin: [g.h - g.bottom, g.bottom] };
    if (S.cell && art.inCell !== false) { H.page = H.margin = H.column = [x0, w]; V.page = V.margin = [0, 0]; }
    const aw = art.relW ? art.relW.k * (H[art.relW.from] || H.margin)[1] || art.w : art.w, ah = art.relH ? art.relH.k * (V[art.relH.from] || V.margin)[1] || art.h : art.h;
    const [hx, hw] = H[art.x.from] || H.column, [vy, vh] = V[art.y.from] || V.paragraph;
    const x = art.x.align ? hx + ({ center: (hw - aw) / 2, right: hw - aw, outside: hw - aw })[art.x.align] || (art.x.align === 'center' || art.x.align === 'right' ? hx + (art.x.align === 'center' ? (hw - aw) / 2 : hw - aw) : hx) : art.x.pct !== null && art.x.pct !== undefined ? hx + art.x.pct * hw : hx + art.x.at;
    const py = art.y.align ? vy + ({ center: (vh - ah) / 2, bottom: vh - ah, outside: vh - ah }[art.y.align] || 0) : art.y.pct !== null && art.y.pct !== undefined ? vy + art.y.pct * vh : vy + art.y.at;
    return { x, y: py, w: aw, h: ah };
  };
  const fixedY = art => !/^(paragraph|line)$/.test(art.y.from);
  function float(S, art, x0, w, y, lineX) {
    const at = place(S, art, x0, w, y, lineX), item = { k: 'art', z: art.behind ? -2 : 3, order: art.order || 0, art, ...at };
    if (S.page && !fixedY(art) && at.y + at.h > S.geo.h - 4 && at.h < S.geo.h) item.y = at.y = Math.max(0, S.geo.h - at.h - 4); // stays on its page
    const known = S.page && (later.get(S.page.index) || []).find(f => f.art === art); if (known) { item.x = at.x = known.x0 + art.dist.l; item.y = at.y = known.y0 + art.dist.t; } // Word leaves it there, also when the text then moves down
    const hole = art.wrap === 'none' ? null : { x0: at.x - art.dist.l, x1: at.x + at.w + art.dist.r, y0: at.y - art.dist.t, y1: at.y + at.h + art.dist.b, rows: art.wrap === 'rows', side: art.side, art };
    if (hole && !S.floats.some(f => f.art === art)) {
      S.floats.push(hole);
      // Text that already stands where this drawing goes has to move: the pages are made once more, knowing it from the start.
      if (S.page && S.lines.some(l => l.y < hole.y1 && l.y + l.h > hole.y0 && l.x < hole.x1 && l.x + l.w > hole.x0) && !(later.get(S.page.index) || []).some(f => f.art === art)) { if (!later.has(S.page.index)) later.set(S.page.index, []); later.get(S.page.index).push(hole); state.again = true; }
    }
    return item;
  }

  /* ---- A paragraph on a surface (page column, cell, header, text box) ---- */
  const gapBetween = (a, b) => { // space between two paragraphs
    if (!b) return 0; const p = b.p, before = p.beforeAuto ? (a ? 14 : 0) : p.before; if (!a) return before;
    if (a.kind !== 'p') return before; const q = a.p, same = q.style === p.style, after = q.afterAuto ? 14 : q.after;
    const x = q.contextualSpacing && same ? 0 : after, y = p.contextualSpacing && same ? 0 : before;
    return p.beforeAuto || q.afterAuto || !book.addSpaces ? Math.max(x, y) : x + y; // Word takes the larger one, as web pages do
  };
  const firstOf = b => { while (b?.kind === 'table') b = b.rows[0]?.cells[0]?.blocks[0]; return b; };
  /** Space between a paragraph and the table below it. */
  const spaceUnder = (a, t) => a.p.contextualSpacing && firstOf(t)?.p?.style === a.p.style ? 0 : a.p.afterAuto ? 14 : a.p.after;
  /** Width of the next word: a gap beside a picture that is narrower stays empty. */
  const firstWord = (par, st, env) => { let w = st.first && par.label ? wide(readable(par.label.text, par.label.look.f.name), par.label.look.f) : 0, any = false; for (const a of cut(par, book).slice(st.i, st.i + 40)) { if (a.k === 's' || a.k === 'tab' || a.k === 'br') { if (any) break; continue; } if (a.k === 'float' || a.k === 'mark' || a.k === 'was') continue; if (any && a.brk) break; any = true; w += a.live ? wide(liveText(a, env), a.f) : a.w; } return w; };
  /** One row of text at y: usually one stretch, more when a picture stands in the middle. */
  function rowAt(S, par, st, y, x0, w, env) {
    const { p } = par, edge = p.lines, l = visible(edge?.left), r = visible(edge?.right); void l; void r;
    const guess = st.guess || lineOf(par.end.f).up + lineOf(par.end.f).down, first = st.first ? p.first : 0, from = p.left + first, to = w - p.right; let free, start = y;
    for (let n = 0; n < 60; n++) {
      const v0 = p.bidi ? x0 + w - to : x0 + Math.min(from, p.left), v1 = p.bidi ? x0 + w - Math.min(from, p.left) : x0 + to, hole = S.floats.length ? holes(S, y, guess, v0, Math.max(v1, v0 + 1)) : { free: [[v0, v1]] };
      const fits = hole.down === Infinity ? hole.free : hole.free.filter(([a, b]) => b - a >= Math.min(firstWord(par, st, env), v1 - v0)); if (fits.length) { free = fits; break; } y = hole.down;
    }
    free ||= [[x0 + p.left, x0 + to]];
    const segs = []; let now = st;
    for (const [a, b] of p.bidi ? free.slice().reverse() : free) {
      const lo = p.bidi ? x0 + w - b : a - x0, hi = p.bidi ? x0 + w - a : b - x0, touches = lo <= Math.min(from, p.left) + .5;
      if (segs.length && firstWord(par, now, env) > hi - lo) continue; // the next word is too long for this gap
      const seg = fill(par, now, touches ? from : lo + (now.first ? Math.max(0, first) : 0), Math.max(hi, (touches ? from : lo) + 1), env); segs.push(seg); now = { i: seg.to, first: false };
      if (seg.last || ['line', 'page', 'column'].includes(seg.kind)) break;
    }
    const m = high(par, segs, env), last = segs[segs.length - 1];
    return { par, segs, y, skipped: y - start, h: m.h, base: m.base, up: m.up, down: m.down, next: { i: last.to, first: false, guess: st.guess }, done: last.last, kind: last.kind, start: st };
  }
  /** Turns a row into things to draw. */
  function drawRow(S, row, x0, w, env) {
    const { par, segs, y, base } = row, { p } = par, items = [], bl = y + base;
    for (const seg of segs) {
      let { placed } = seg, tail = placed.length; while (tail > seg.least && ['s', 'mark', 'was', 'br', 'float'].includes(placed[tail - 1].a.k) && !(placed[tail - 1].a.k === 's' && placed[tail - 1].a.r.u && seg.last)) tail--;
      const body = placed.slice(0, tail), end = body.length ? body[body.length - 1].x + body[body.length - 1].w : seg.lo, room = seg.hi - end; let shift = 0, extra = 0;
      const both = /^(both|distribute|thaiDistribute|(low|medium|high)Kashida)$/.test(p.align), stretch = both && (room < -EPS || room > 0 && (seg.kind === 'wrap' || seg.kind === 'line' && !book.keepShift || p.align === 'distribute'));
      if (p.align === 'center') shift = room / 2; else if (p.align === 'right' || p.align === 'end') shift = room;
      let firstWord = seg.least; for (let k = body.length - 1; k >= 0; k--) if (body[k].a.k === 'tab') { firstWord = Math.max(firstWord, k + 1); break; }
      if (stretch) { let n = 0; for (let k = firstWord; k < body.length; k++) if (body[k].a.k === 's') n += body[k].a.t.length; if (n) { extra = room / n; let add = 0; for (let k = firstWord; k < body.length; k++) { body[k].x += add; if (body[k].a.k === 's') { const more = extra * body[k].a.t.length; body[k].w += more; add += more; } } } }
      const at = q => p.bidi ? x0 + w - q.x - q.w - shift : x0 + q.x + shift;
      for (const q of placed) { const { a } = q; if (a.k === 'mark') { if (S.page && !marks.has(a.name)) marks.set(a.name, { page: S.page.index, y }); } }
      // Groups between tabs; inside a group right-to-left and left-to-right words are put in their order on paper.
      let group = []; const flush = () => { if (group.length) order(group, p, items, at, bl, row, extra, env); group = []; };
      for (const q of body) { if (q.a.k === 'tab' || q.fixed) { flush(); if (q.a.k === 'tab' && (q.a.lead && q.a.lead !== 'none' || q.a.r.u || q.a.r.strike || q.a.r.back)) items.push({ k: 'lead', z: 1, x: at(q), y: bl, w: q.w, lead: q.a.lead, r: q.a.r, f: q.a.r.f }); } else if (q.a.k !== 'mark' && q.a.k !== 'was' && q.a.k !== 'br' && q.a.k !== 'float') group.push(q); } flush();
    }
    return items;
  }
  function order(group, p, items, at, bl, row, extra, env) {
    const text = q => q.a.live ? q.a.now : q.a.k === 'art' ? '\ufffc' : q.a.t, rtl = p.bidi || group.some(q => q.a.r?.rtl || hasRtl(text(q)));
    const push = (q, t, x, w, level) => {
      const { a } = q;
      if (a.k === 'art') { const e = a.art.edge || { l: 0, t: 0 }, h = a.art.h, aw = a.art.item.rule && !a.art.w ? w : a.art.w; items.push({ k: 'art', z: 1, art: a.art, x: x + e.l, y: bl - a.r.rise - h - (e.b || 0), w: aw, h }); return; }
      const last = items[items.length - 1], own = a.r, f = a.f;
      if (last?.k === 'text' && last.r === own && last.f === f && !(level & 1) && !(last.level & 1) && !last.rtl && Math.abs(last.x + last.w - x) < .05) { last.t += t; last.w += w; if (a.k === 's') last.space = extra; return; }
      items.push({ k: 'text', z: 1, t, f, r: own, x, y: bl - own.rise, w, level, rtl: hasRtl(t), space: a.k === 's' ? extra : 0, line: row, gapOnly: a.k === 's', to: own.link });
    };
    if (!rtl) { for (const q of group) push(q, text(q), at(q), q.w, 0); return; }
    bidi ??= bidiFactory();
    const all = turned(group.map(q => [text(q), !!q.a.r?.rtl])) /* Word turns 28/12/2026 round in right-to-left text */, { levels } = bidi.getEmbeddingLevels(all, p.bidi ? 'rtl' : 'ltr'), bits = []; let c = 0;
    for (const q of group) {
      const t = text(q); let from = 0; 
      for (let k = 1; k <= t.length; k++) if (k === t.length || levels[c + k] !== levels[c + from]) { const s = t.slice(from, k); bits.push({ q, t: s, level: levels[c + from], w: t.length === s.length ? q.w : wide(s, q.a.f) * q.a.r.wide }); from = k; }
      c += t.length;
    }
    const top = Math.max(...bits.map(b => b.level)); for (let level = top; level > 0; level--) for (let i = 0; i < bits.length; i++) { if (bits[i].level < level) continue; let e = i; while (e + 1 < bits.length && bits[e + 1].level >= level) e++; bits.splice(i, e - i + 1, ...bits.slice(i, e + 1).reverse()); i = e; }
    let x = Math.min(...group.map(at)); void env; for (const b of bits) { push(b.q, b.level & 1 && !hasRtl(b.t) ? [...b.t].reverse().map(ch => bidi.getMirroredCharacter(ch) || ch).join('') : b.t, x, b.w, b.level); x += b.w; }
  }
  /** Color behind and lines around a paragraph, line by line; neighbours with the same lines share one box. */
  function dress(par, x0, w, y, h, isFirst, isLast, joinsUp, joinsDown, up, down) {
    const { p } = par, e = p.lines || {}, out = [], L = visible(e.left), R = visible(e.right), T = visible(e.top), B = visible(e.bottom), M = visible(e.between); if (!p.shade && !L && !R && !T && !B && !M) return out;
    const a = Math.min(p.left, p.left + p.first), l = p.bidi ? x0 + p.right : x0 + a, r = p.bidi ? x0 + w - a : x0 + w - p.right, x1 = l - 1.44 - (L ? L.space + L.width : 0), x2 = r + 1.44 + (R ? R.space + R.width : 0), y1 = isFirst ? y - up : y, y2 = isLast ? y + h + down : y + h;
    if (p.shade) out.push({ k: 'rect', z: 0, x: x1, y: y1, w: x2 - x1, h: y2 - y1, color: p.shade });
    const line = (l_, ax, ay, bx, by) => out.push({ k: 'edge', z: 1, x: ax, y: ay, x2: bx, y2: by, line: l_ });
    if (L) line(L, x1 + L.width / 2, y1, x1 + L.width / 2, y2); if (R) line(R, x2 - R.width / 2, y1, x2 - R.width / 2, y2);
    if (isFirst && !joinsUp && T) line(T, x1, y1 + T.width / 2, x2, y1 + T.width / 2); if (isFirst && joinsUp && M) line(M, x1, y1 + M.width / 2, x2, y1 + M.width / 2);
    if (isLast && !joinsDown && B) line(B, x1, y2 - B.width / 2, x2, y2 - B.width / 2);
    return out;
  }
  const boxed = p => p.lines && ['top', 'left', 'bottom', 'right', 'between'].some(k => visible(p.lines[k]));
  const joins = (a, b) => a?.kind === 'p' && b?.kind === 'p' && !a.p.frame && !b.p.frame && boxed(a.p) && boxed(b.p) && sameLines(a.p, b.p);
  const edgeUp = (par, joined) => { const l = visible(par.p.lines?.[joined ? 'between' : 'top']); return l ? l.width + l.space : 0; }, edgeDown = (par, joined) => { const l = !joined && visible(par.p.lines?.bottom); return l ? l.width + l.space : 0; };

  /** Lays blocks one below the other without page breaks: cells, headers, notes, text boxes. */
  function stack(blocks, x0, w, y0, geo, env, cell) {
    const S = { geo, floats: [], lines: [], cell, page: env.page || null }, pieces = []; let y = y0, prev = null;
    if (env.page) S.lines = [];
    for (let b = 0; b < blocks.length; b++) {
      const par = blocks[b], next = blocks[b + 1];
      if (par.kind === 'table') {
        if (par.t.float) { const g = tableSize(par, w, env), rows = tableRows(par, g, env), H = rows.reduce((n, r) => n + r.h, 0), f = par.t.float, art = tableArt(f, g.w, H), at = place(S, art, x0, w, y, x0); S.floats.push({ x0: at.x - f.left, x1: at.x + g.w + f.right, y0: at.y - f.top, y1: at.y + H + f.bottom }); let ty = at.y; const items = []; rows.forEach((r, i) => { items.push(...drawTableRow(par, g, rows, i, at.x, ty, r.h, r.cells.map(c => c.pieces), true, i === rows.length - 1)); ty += r.h; }); pieces.push({ y: at.y, h: 0, items }); continue; }
        if (prev?.kind === 'p') y += spaceUnder(prev, par);
        const g = tableSize(par, w, env), rows = tableRows(par, g, env); rows.forEach((r, i) => { pieces.push({ y, h: r.h, items: drawTableRow(par, g, rows, i, x0 + g.x, y, r.h, r.cells.map(c => c.pieces), i === 0, i === rows.length - 1) }); y += r.h; }); prev = par; continue;
      }
      if (par.p.frame && par.p.frame.wrap !== 'none' || par.p.frame?.drop) { const got = framed(S, blocks, b, x0, w, y + gapBetween(prev, par), env); pieces.push({ y, h: 0, items: got.items }); b += got.n - 1; continue; }
      const up = joins(prev, par), dn = joins(par, next), gap = gapBetween(prev, par), top = y + gap; if (up && par.p.shade && gap) pieces.push({ y, h: 0, items: dress(par, x0, w, y, gap, false, false, true, true, 0, 0) }); y = top + edgeUp(par, up);
      let st = { i: 0, first: true }, n = 0; const extra = floatsIn(S, par, 0, x0, w, top);
      for (;;) { const row = rowAt(S, par, st, y, x0, w, env), last = row.done; y = row.y; const items = [...(n ? [] : extra), ...dress(par, x0, w, y, row.h, n === 0, last, up, dn, edgeUp(par, up), edgeDown(par, dn)), ...drawRow(S, row, x0, w, env)]; pieces.push({ y, h: row.h, items, notes: notesOf(row), ends: last }); S.lines.push({ x: x0, w, y, h: row.h }); y += row.h; st = row.next; n++; if (last || n > 5000) break; }
      y += edgeDown(par, dn); prev = par;
    }
    if (prev?.kind === 'p') y += cell ? (prev.p.afterAuto ? 0 : prev.p.after) : prev.p.afterAuto ? 14 : prev.p.after;
    return { pieces, h: y - y0, bottom: Math.max(y, ...(cell ? S.floats.map(f => f.y1) : [y])), floats: S.floats };
  }
  const tableArt = (f, w, h) => ({ w, h, inCell: true, x: { from: { text: 'column', page: 'page', margin: 'margin' }[f.hAnchor], align: f.xAlign, at: f.x }, y: { from: { text: 'paragraph', page: 'page', margin: 'margin' }[f.vAnchor], align: f.yAlign === 'inline' ? null : f.yAlign, at: f.y } });
  const floatsIn = (S, par, from, x0, w, y) => { const out = []; for (const a of cut(par, book)) if (a.k === 'float') out.push(float(S, a.art, x0, w, y, x0 + par.p.left)); return out; };
  /** Paragraphs in a frame: big first letters and older "framed" text. */
  function framed(S, blocks, b, x0, w, y, env) {
    const f = blocks[b].p.frame, key = JSON.stringify(f), list = []; while (blocks[b + list.length]?.kind === 'p' && JSON.stringify(blocks[b + list.length].p.frame) === key) list.push(blocks[b + list.length]);
    const plain = list.map(q => ({ ...q, p: { ...q.p, frame: null } })), wd = Math.min(w, f.w || Math.max(...plain.map(q => widths(q).most - cut(q, book).reduce((n, a) => n + (a.live ? wide('00', a.f) - wide(liveText(a, env), a.f) : 0), 0))) + .05), got = stack(plain, 0, wd, 0, S.geo, env, true); let x, top, h = f.hRule === 'exact' && f.h ? f.h : Math.max(got.h, f.h || 0);
    if (f.drop) { const host = blocks[b + list.length], one = host?.kind === 'p' ? high(host, [{ placed: [], last: true, kind: 'end' }], env).h : 14; h = plain[0].p.rule === 'exact' ? got.h : Math.max(1, f.lines) * one; x = f.drop === 'margin' ? x0 - wd : x0; top = y; move(got.pieces.flatMap(q => q.items), 0, 0); }
    else { const at = place(S, tableArt({ hAnchor: f.hAnchor, vAnchor: f.vAnchor, x: f.x, y: f.y, xAlign: f.xAlign, yAlign: f.yAlign }, wd, h), x0, w, y, x0); x = at.x; top = at.y; }
    const items = move(got.pieces.flatMap(q => q.items), x, top); if (f.drop !== 'margin') S.floats.push({ x0: x - f.hSpace, x1: x + wd + f.hSpace, y0: top - f.vSpace, y1: top + h - (f.drop ? 1 : 0) + f.vSpace, side: 'bothSides' });
    return { items, n: list.length };
  }
  const notesOf = row => row.segs.flatMap(s => s.placed).filter(q => q.a.k === 'note' && !q.a.end).map(q => q.a);
  /** The widest line and the widest word of a block. */
  const sizes = new WeakMap();
  function widths(b) {
    if (sizes.has(b)) return sizes.get(b); let most = 0, least = 0;
    if (b.kind === 'p') { let cur = 0, word = 0; const { p } = b, side = Math.max(0, p.left) + Math.max(0, p.right); cur = Math.max(0, p.first); if (b.label) cur += wide(readable(b.label.text, b.label.look.f.name), b.label.look.f) + (p.first < 0 ? 0 : 18);
      for (const a of cut(b, book)) { const w = a.live ? wide('00', a.f) : a.w; if (a.k === 'br') { most = Math.max(most, cur + side); cur = 0; word = 0; continue; } if (a.k === 'tab') { cur = nextStop(p, cur).at; word = 0; continue; } if (a.k === 's') { word = 0; cur += w; continue; } if (a.brk) word = 0; word += w; cur += w; least = Math.max(least, word + side); most = Math.max(most, cur + side); }
    } else { const n = b.cols, l = Array(n).fill(0), m = Array(n).fill(0); columnNeeds(b, l, m); least = l.reduce((x, y) => x + y, 0); most = m.reduce((x, y) => x + y, 0); }
    const out = { least, most }; sizes.set(b, out); return out;
  }

  /* ---- Tables ---- */
  const padOf = (t, c) => ({ top: 0, bottom: 0, left: 5.4, right: 5.4, ...t.t.pad, ...c.pad });
  function columnNeeds(t, least, most) {
    const wideCells = [];
    for (const r of t.rows) for (const c of r.cells) { if (c.merge === 'continue') continue; const pad = padOf(t, c), v = c.turn && c.turn !== 'lrTb' ? { least: 14, most: 14 } : c.blocks.reduce((o, b) => { const q = widths(b); return { least: Math.max(o.least, q.least), most: Math.max(o.most, q.most) }; }, { least: 0, most: 0 }), side = pad.left + pad.right; v.least += side; v.most += side; if (c.noWrap) v.least = v.most; if (c.span === 1) { least[c.at] = Math.max(least[c.at], v.least); most[c.at] = Math.max(most[c.at], v.most); } else wideCells.push([c, v]); }
    for (const [c, v] of wideCells) for (const [list, need] of [[least, v.least], [most, v.most]]) { let sum = 0; for (let i = c.at; i < c.at + c.span; i++) sum += list[i]; if (sum < need) for (let i = c.at; i < c.at + c.span; i++) list[i] += (need - sum) / c.span; }
  }
  /** Column widths and the place of a table in a column of width w. */
  const tableCache = new Map();
  function tableSize(t, w, env) {
    const key = t, saved = tableCache.get(key); if (saved?.room === w) return saved; void env;
    const n = t.cols, want = Array(n).fill(null), tt = t.t, pad = padOf(t, {}), told = tt.width?.w || (tt.width?.pct ? tt.width.pct * (w + (tt.width.pct >= .999 && book.mode < 15 ? pad.left + pad.right : 0)) : null); let cols = t.grid.slice();
    for (const r of t.rows) for (const c of r.cells) if (c.span === 1 && c.width) { const v = c.width.w || (c.width.pct ? c.width.pct * (told || w) : 0); if (v) want[c.at] = Math.max(want[c.at] || 0, v); }
    const gridOk = cols.every(v => v > 1);
    if (tt.fixed) { cols = cols.map((v, i) => want[i] || v || (told || w) / n); }
    else {
      const least = Array(n).fill(0), most = Array(n).fill(0); columnNeeds(t, least, most);
      const known = want.some(v => v) || t.rows.some(r => r.cells.some(c => c.width));
      if (known) cols = cols.map((v, i) => want[i] || (gridOk ? v : 0) || most[i]); else if (!told) { // nothing said: as wide as the text, at most the page
        const all = most.reduce((a, b) => a + b, 0), min = least.reduce((a, b) => a + b, 0); cols = all <= w ? most.slice() : min >= w ? least.slice() : least.map((v, i) => v + (most[i] - v) * (w - min) / (all - min));
      } else if (!gridOk) cols = most.slice();
      const goal = told || Math.max(cols.reduce((a, b) => a + b, 0), 1), sum = cols.reduce((a, b) => a + b, 0) || 1; if (told || known) cols = cols.map(v => v * goal / sum);
      // A column never gets narrower than its longest word; the others give the room.
      let lack = 0, spare = 0; cols.forEach((v, i) => { if (v < least[i] - .1) lack += least[i] - v; else spare += v - least[i]; });
      if (lack > 0) { const k = spare > 0 ? Math.min(1, lack / spare) : 0; cols = cols.map((v, i) => v < least[i] ? least[i] : v - (v - least[i]) * k); }
    }
    const wide_ = cols.reduce((a, b) => a + b, 0), x = [0]; cols.forEach(v => x.push(x[x.length - 1] + v));
    const align = tt.align, place_ = align === 'center' ? (w - wide_) / 2 : align === 'right' || align === 'end' ? w - wide_ : (tt.indent || 0) - (book.mode < 15 ? pad.left : 0) + (visible(edgeOf(t, 0, t.rows[0].cells[0] || { at: 0, span: 1 }, 'left'))?.width || 0) / 2, rtl = !!tt.bidi, out = { room: w, cols, x, w: wide_, rtl, x0: 0, bidi: rtl };
    out.x = x; out.at = rtl && !align ? w - wide_ - place_ : place_; out.x0 = out.at; const g = { ...out, edges: x, x: out.at }; tableCache.set(key, g); return g;
  }
  const edgeOf = (t, r, c, side) => { // the line one cell asks for on one side
    const row = t.rows[r], first = side === 'top' ? r === 0 : side === 'left' ? c.at === 0 : side === 'bottom' ? r + 1 >= t.rows.length : c.at + c.span >= t.cols, name = first ? side : side === 'top' || side === 'bottom' ? 'insideH' : 'insideV';
    return c.own?.[side] ?? row.lines?.[name] ?? t.t.own?.[name] ?? c.lines?.[side] ?? t.t.lines?.[name] ?? null;
  };
  const stronger = (a, b) => { a = visible(a); b = visible(b); if (!a || !b) return a || b; return b.width > a.width || b.width === a.width && b.kind !== 'single' && a.kind === 'single' ? b : a; };
  const cellAt = (t, r, i) => t.rows[r]?.cells.find(c => i >= c.at && i < c.at + c.span);
  /** Heights of all rows, with the text of every cell laid out. */
  const rowCache = new Map(); book.lowRows = false;
  function tableRows(t, g, env) {
    const saved = rowCache.get(t); if (saved?.g === g && (env.page || saved.env === env)) return saved.rows; // a header is made again for every page: its page number changes
    const rows = t.rows.map((r, ri) => {
      const cells = r.cells.map(c => {
        const pad = padOf(t, c), cw = g.edges[c.at + c.span] - g.edges[c.at], topLine = stronger(edgeOf(t, ri, c, 'top'), ri ? edgeOf(t, ri - 1, cellAt(t, ri - 1, c.at) || c, 'bottom') : null), line = topLine ? topLine.width : 0;
        const x = g.rtl ? g.w - g.edges[c.at + c.span] : g.edges[c.at], turned = /^(btLr|tbRl|tbRlV|tbLrV)$/.test(c.turn || ''), inner = Math.max(1, cw - pad.left - pad.right);
        if (c.merge === 'continue') return { c, x, w: cw, pad, line, pieces: [], h: 0 };
        if (turned) { const long = r.height?.h ? r.height.h - pad.top - pad.bottom : Math.min(400, Math.max(...c.blocks.map(b => widths(b).most)) + 2), got = stack(c.blocks, 0, long, 0, env.geo, env, true); return { c, x, w: cw, pad, line, turned, long, got, pieces: [], h: r.height ? 0 : long + pad.top + pad.bottom }; }
        const got = stack(c.blocks, 0, inner, 0, env.geo, env, true); return { c, x, w: cw, pad, line, pieces: got.pieces, text: got.h, tail: got.pieces.length ? Math.max(0, got.h - got.pieces.at(-1).y - got.pieces.at(-1).h) : 0, h: got.bottom + pad.top + pad.bottom };
      });
      for (const c of cells) c.words = wordsTo(c); // a fixed row height that would cut words off grows with them
      const line = Math.max(0, ...cells.map(c => c.line)), need = Math.max(0, ...cells.filter(c => c.c.merge !== 'restart').map(c => c.h)), told = r.height; let h = need; if (told) h = told.rule === 'exact' ? Math.max(told.h, ...cells.filter(c => c.c.merge !== 'restart' && c.words.ink > told.h).map(c => c.words.room)) : Math.max(need, told.h); const grown = told?.rule === 'exact' && h > told.h; if (grown) book.lowRows = true; h += line; const under = ri === t.rows.length - 1 ? Math.max(0, ...r.cells.map(c => visible(edgeOf(t, ri, c, 'bottom'))?.width || 0)) : 0;
      return { r, cells, h: h + under, line, under, exact: told?.rule === 'exact' && !grown };
    });
    // Cells joined downwards: the last row grows when their text needs more.
    rows.forEach((row, i) => { for (const c of row.cells) if (c.c.merge === 'restart') { let e = i; while (e + 1 < rows.length && rows[e + 1].cells.some(o => o.c.at === c.c.at && o.c.merge === 'continue')) e++; c.until = e; let sum = 0; for (let k = i; k <= e; k++) sum += rows[k].h; const want = !rows[e].exact ? c.h : c.words.ink + row.line > sum ? c.words.room : 0; if (want + row.line > sum + .01) { rows[e].h += want + row.line - sum; if (rows[e].exact) { rows[e].exact = false; book.lowRows = true; } } } });
    rowCache.set(t, { g, rows, env }); return rows;
  }
  // How far down the words of a cell reach: ink = the letters of the last line, room = that line with its cell margins.
  function wordsTo(cell) {
    let ink = 0, room = 0;
    for (const q of cell.pieces) for (const i of q.items) if (i.k === 'text' && i.t.trim()) { ink = Math.max(ink, cell.pad.top + i.y + i.f.size * .2); room = Math.max(room, cell.pad.top + q.y + q.h + cell.pad.bottom); }
    return { ink, room };
  }
  /** Word counts a picture in front of the text, tied to a paragraph of the cell, when it puts the cell's contents in the middle or at the bottom. */
  const artEnd = list => book.mode < 15 ? 0 : Math.max(0, ...list.flatMap(q => q.items).map(i => i.k === 'art' && i.art?.wrap === 'none' && !i.art.behind && i.art.inCell !== false && !fixedY(i.art) ? i.y + i.h + (i.art.under || 0) : 0));
  function drawTableRow(t, g, rows, i, x0, y, h, texts, top, bottom, spanRoom, above = i - 1) {
    const row = rows[i], out = [], last = i === rows.length - 1;
    for (const [k, cell] of row.cells.entries()) {
      const { c, x, w, pad } = cell, shadeH = h;
      if (c.shade) out.push({ k: 'rect', z: 0, x: x0 + x, y, w, h: shadeH, color: c.shade });
      let room = h - (last ? row.under : 0); if (c.merge === 'restart' && cell.until > i) for (let n = i + 1; n <= cell.until; n++) room += rows[n].h; if (spanRoom && c.merge === 'restart') room = Math.min(room, spanRoom);
      if (cell.turned) { out.push({ k: 'turned', z: 1, x: x0 + x, y, w, h: room, turn: /^btLr/.test(c.turn) ? -90 : 90, items: move(cell.got.pieces.flatMap(q => q.items), 0, 0), long: cell.long, text: cell.got.h, pad, align: c.align }); }
      const list = texts[k]; if (list?.length) {
        const textH = list[list.length - 1].y + list[list.length - 1].h, line = row.line, free = room - line - pad.top - pad.bottom - Math.max(textH, texts === undefined ? 0 : cell.pieces === list ? Math.max(cell.text, artEnd(list)) : textH), off = c.align === 'center' ? Math.max(0, free / 2) : c.align === 'bottom' ? Math.max(0, free) : 0;
        const items = (row.exact ? list.filter(q => q.y < room - pad.top - 1) : list).flatMap(q => q.items); out.push(...move(copy(items), x0 + x + pad.left, y + line + pad.top + off));
      }
    }
    // Lines: every edge once. Left and right of each cell, then above and below.
    const right = x => g.rtl ? g.w - x : x, vert = new Map();
    for (const { c } of row.cells) { for (const [side, at] of [['left', c.at], ['right', c.at + c.span]]) vert.set(at, stronger(vert.get(at), edgeOf(t, i, c, side))); for (const [d, a, b] of [['tl2br', 0, 1], ['tr2bl', 1, 0]]) { const l = visible(c.own?.[d] ?? c.lines?.[d]); if (l) { const xa = right(g.edges[c.at + (a ? c.span : 0)]), xb = right(g.edges[c.at + (b ? c.span : 0)]); out.push({ k: 'edge', z: 1, x: x0 + xa, y, x2: x0 + xb, y2: y + h, line: l }); } } }
    for (const [at, l] of vert) if (visible(l)) { const cx = x0 + right(g.edges[at]); out.push({ k: 'edge', z: 1, x: cx, y, x2: cx, y2: y + h, line: l }); }
    const across = (ry, a, b) => { // the line between row a (above) and row b (below)
      let run = null; const flush = () => { if (run) { const p = right(g.edges[run.from]), q = right(g.edges[run.to]); out.push({ k: 'edge', z: 1, x: x0 + Math.min(p, q), y: ry + run.l.width / 2, x2: x0 + Math.max(p, q), y2: ry + run.l.width / 2, line: run.l, flat: true }); } run = null; };
      for (let n = 0; n < t.cols; n++) { const over = a >= 0 ? cellAt(t, a, n) : null, under = b < t.rows.length ? cellAt(t, b, n) : null, joined = over && under && under.merge === 'continue' && (over.merge === 'restart' || over.merge === 'continue'), l = joined ? null : stronger(over && edgeOf(t, a, over, 'bottom'), under && edgeOf(t, b, under, 'top')); if (run && l && run.l.width === l.width && run.l.kind === l.kind && run.l.color === l.color) run.to = n + 1; else { flush(); if (l) run = { from: n, to: n + 1, l }; } }
      flush();
    };
    across(y, above, i); if (bottom || last) across(y + h - (last ? row.under : 0), i, i + 1); void top;
    return out;
  }
  const copy = list => list.map(i => ({ ...i }));

  /* ---- The pages themselves ---- */
  let page = null, sec = null, secIndex = -1, number = 0, y = 0, col = 0, atTop = true, hardTop = true, limit = null;
  const geoOf = s => {
    const m = s.m, paper = choice.paper, own = s.w > s.h, turned = choice.turn === 'landscape' || choice.turn !== 'portrait' && own; let { w, h } = s; if (paper) { [w, h] = turned ? [Math.max(...paper), Math.min(...paper)] : [Math.min(...paper), Math.max(...paper)]; } else if (turned !== own) [w, h] = [h, w];
    const mm = choice.margins ? { ...choice.margins } : turned === own ? m : turned ? { left: m.top, right: m.bottom, top: m.right, bottom: m.left } : { left: m.bottom, right: m.top, top: m.left, bottom: m.right }; // Word turns the margins with the page
    return { w, h, left: mm.left + (choice.margins ? 0 : m.gutter || 0), right: mm.right, top: mm.top, bottom: mm.bottom, header: choice.margins ? Math.min(m.header, mm.top / 2) : m.header, footer: choice.margins ? Math.min(m.footer, mm.bottom / 2) : m.footer };
  };
  const colsOf = (s, g) => { const w = g.w - g.left - g.right, { n, gap, list } = s.cols; if (list?.length > 1) { const all = list.reduce((a, c, i) => a + c.w + (i < list.length - 1 ? c.gap : 0), 0), k = w / all, out = []; let x = g.left; for (const c of list) { out.push({ x, w: c.w * k }); x += (c.w + c.gap) * k; } return out; } if (n < 2) return [{ x: g.left, w }]; const cw = (w - gap * (n - 1)) / n, out = Array.from({ length: n }, (_, i) => ({ x: g.left + i * (cw + gap), w: cw })); return s.bidi ? out.reverse() : out; };
  const headOf = (s, first, n) => { const k = s.title && first ? 'first' : book.evenOdd && n % 2 === 0 ? 'even' : 'default'; return { head: s.head[k] || null, foot: s.foot[k] || null }; };
  function newPage() {
    const first = !page || page.sec !== sec; if (sec.start !== null && first) number = sec.start; else number++;
    const g = geoOf(sec), swap = book.mirror && number % 2 === 0 && !choice.margins; if (swap) [g.left, g.right] = [g.right, g.left];
    page = { index: pages.length, sec, secIndex, first, number, geo: g, paper: { w: g.w, h: g.h }, items: [], floats: [...(later.get(pages.length) || [])], lines: [], notes: [], noteH: 0, maxY: 0 }; pages.push(page);
    Object.assign(page, headOf(sec, first, number)); page.env = { geo: g, number, numberFmt: sec.fmt, section: secIndex, width: g.w - g.left - g.right, grid: sec.grid, page, sectionPages: ((s) => () => pages.filter(p => p.sec === s).length)(sec) };
    const w = g.w - g.left - g.right; let top = g.top, bottom = g.h - g.bottom;
    if (page.head) { const got = stack(page.head.blocks, g.left, w, g.header, g, { ...page.env, page: null }); if (!sec.fixed?.top) top = Math.max(top, got.bottom, ...got.floats.filter(f => f.rows || f.y1 < g.h / 3 && f.x1 - f.x0 > w * .3 && f.y0 < got.bottom).map(f => f.rows ? f.y1 : 0)); }
    if (page.foot) { const got = stack(page.foot.blocks, g.left, w, 0, g, { ...page.env, page: null }); page.footH = got.h; if (!sec.fixed?.bottom) bottom = Math.min(bottom, g.h - g.footer - got.h); }
    page.top = page.colTop = top; page.bottom = bottom; page.cols = colsOf(sec, g); col = 0; y = top; atTop = hardTop = true; page.maxY = top;
  }
  const S = () => ({ geo: page.geo, floats: page.floats, lines: page.lines, page }), column = () => page.cols[col], floor = () => { const b = page.bottom - page.noteH; return limit && limit.page === page.index ? Math.min(b, page.colTop + limit.h) : b; };
  function nextColumn(hard) { page.maxY = Math.max(page.maxY, y); if (col + 1 < page.cols.length) { col++; y = page.colTop; atTop = true; hardTop = !!hard; } else { newPage(); hardTop = !!hard; } }
  const breakPage = () => { page.maxY = Math.max(page.maxY, y); newPage(); };

  const noteCache = new Map();
  function noteSize(id) { if (!noteCache.has(id)) { const n = book.footnotes.get(id); noteCache.set(id, n ? stack(n.blocks, 0, page.geo.w - page.geo.left - page.geo.right, 0, page.geo, { ...page.env, page: null, noteNo: noteNumber({ id }) }).h : 0); } return noteCache.get(id); }
  const SEP = 13.4; // the short line above footnotes stands on a line of its own
  const extraNotes = list => { const fresh = list.filter(a => !page.notes.some(n => n.id === a.id)); return fresh.length ? fresh.reduce((n, a) => n + noteSize(a.id), 0) + (page.notes.length ? 0 : SEP) : 0; };
  const takeNotes = list => { for (const a of list) if (!page.notes.some(n => n.id === a.id)) { page.noteH += extraNotes([a]); page.notes.push(a); } };

  /** The room a block needs to start: itself when it must stay with the next one, and the first lines of that one. */
  function startNeed(blocks, i, depth = 0) {
    const b = blocks[i]; if (!b || depth > 30) return 0; const { w } = column();
    if (b.kind === 'table') { const g = tableSize(b, w, page.env), rows = tableRows(b, g, page.env); let n = 0, k = 0; for (; k < rows.length; k++) { n += rows[k].h; if (!(rows[k].r.header || rows[k].r.cells.some(c => c.blocks[0]?.kind === 'p' && c.blocks[0].p.keepNext))) break; } return n; }
    if (b.p.frame) return 0;
    const key = b, all = heightsOf(b, w), keep = b.p.keepNext && blocks[i + 1] && !b.section, own = all.sum; void key;
    if (keep) return own + gapBetween(b, blocks[i + 1].kind === 'p' ? blocks[i + 1] : null) + (blocks[i + 1].kind === 'p' && blocks[i + 1].p.pageBreakBefore ? 0 : startNeed(blocks, i + 1, depth + 1));
    if (b.p.keepLines) return own; const { list } = all; return list.length <= (b.p.widowControl ? 3 : 1) ? own - (list.length === 3 ? 0 : 0) : list.slice(0, b.p.widowControl ? 2 : 1).reduce((x, v) => x + v, 0);
  }
  const heightCache = new WeakMap();
  function heightsOf(par, w) { const saved = heightCache.get(par); if (saved?.w === w) return saved; const list = [], U = { floats: [], geo: page.geo, lines: [] }; let st = { i: 0, first: true }; for (let n = 0; n < 5000; n++) { const row = rowAt(U, par, st, 0, 0, w, page.env); list.push(row.h); st = row.next; if (row.done || row.kind === 'page') break; } const out = { w, list, sum: list.reduce((a, b) => a + b, 0) + edgeUp(par) + edgeDown(par) }; heightCache.set(par, out); return out; }

  function putParagraph(blocks, i, prev) {
    const par = blocks[i], { p } = par, next = blocks[i + 1];
    if (p.pageBreakBefore && !(atTop && hardTop && page.items.length === 0 && page.lines.length === 0)) { breakPage(); prev = null; }
    if (p.frame && (p.frame.drop || p.frame.wrap !== 'none')) { const got = framed(S(), blocks, i, column().x, column().w, y + gapBetween(prev, par), page.env); page.items.push(...got.items); return got.n; }
    if (atTop && !hardTop) prev = null;
    const up = joins(prev, par), dn = joins(par, next); let gap = atTop ? hardTop ? (p.beforeAuto || p.pageBreakBefore && page.index ? 0 : Math.max(0, p.before - (book.addSpaces ? 0 : over))) : topGap(p) : gapBetween(prev, par);
    if (p.keepNext && !atTop && next) { const need = gap + startNeed(blocks, i); if (y + need > floor() + .1 && need < page.bottom - page.colTop) { nextColumn(); gap = topGap(p); } }
    let st = { i: 0, first: true }, part = 0;
    for (;;) {
      const { x, w } = column(), s = S(), top = y + (part ? 0 : gap), rows = []; let ry = top + (part ? 0 : edgeUp(par, up)), kept = { items: page.items.length, floats: page.floats.length, y, again: state.again };
      const extra = part ? [] : floatsIn(s, par, 0, x, w, top), at = st; let now = st;
      const bottomLine = edgeDown(par, dn);
      for (let n = 0; n < 5000; n++) { const row = rowAt(s, par, now, ry, x, w, page.env); rows.push(row); ry = row.y + row.h; now = row.next; if (row.done || row.kind === 'page' || row.kind === 'column') break; if (row.y > page.geo.h * 1.5 && rows.length > 6) break; }
      // How many of these lines fit, with their footnotes
      let fit = 0, notes = [], want = 0; const low = floor(); for (; fit < rows.length; fit++) { const r = rows[fit], mine = notesOf(r), more = extraNotes([...notes, ...mine]); if (r.y + r.h + (r.done ? bottomLine : 0) + more > low + .1) break; notes.push(...mine); want = more; } void want;
      if (fit < rows.length) {
        const whole = rows[rows.length - 1].done || rows[rows.length - 1].kind !== 'wrap', left = rows.length - fit;
        if (p.keepLines && !part) fit = 0; else if (p.widowControl) { if (left === 1 && whole && fit > 0) fit--; if (fit === 1 && !part && rows.length > 1) fit = 0; }
        if (fit === 0 && atTop) fit = Math.max(1, countFit(rows, low));
        if (fit === 0) { page.items.length = kept.items; page.floats.length = kept.floats; for (const f of extra) if (later.get(page.index)) later.set(page.index, later.get(page.index).filter(v => v.art !== f.art)); state.again = kept.again && state.again; nextColumn(); if (!part) gap = topGap(p); st = at; continue; }
      }
      page.items.push(...extra); if (up && !part && gap && p.shade) page.items.push(...dress(par, x, w, y, gap, false, false, true, true, 0, 0));
      for (let n = 0; n < fit; n++) {
        const r = rows[n], isFirst = !part && n === 0, isLast = r.done; page.items.push(...dress(par, x, w, r.y, r.h, isFirst, isLast, up, dn, edgeUp(par, up), bottomLine), ...drawRow(s, r, x, w, page.env)); page.lines.push({ x, w, y: r.y, h: r.h }); takeNotes(notesOf(r)); y = r.y + r.h; atTop = false;
        if (isFirst && (p.outline < 9 || /^heading [1-9]$/.test(par.name))) { const title = par.items.filter(q => q.k === 't' || q.k === 'tab' || q.k === 'br').map(q => q.k === 't' ? q.t : ' ').join('').replace(/\s+/g, ' ').trim(); if (title) heads.push({ title: (par.label?.text && !/^[^\p{L}\p{N}]+$/u.test(par.label.text) ? par.label.text + ' ' : '') + title, level: p.outline < 9 ? p.outline : +par.name.slice(8) - 1, page: page.index, y: r.y }); }
      }
      const lastRow = rows[fit - 1]; page.maxY = Math.max(page.maxY, y);
      if (lastRow.done && lastRow.kind !== 'page' && lastRow.kind !== 'column') { y += bottomLine; page.maxY = Math.max(page.maxY, y); break; }
      if (lastRow.kind === 'page') { breakPage(); if (lastRow.done) return 1; } else nextColumn(lastRow.kind === 'column'); if (lastRow.kind === 'column' && lastRow.done) return 1;
      st = lastRow.next; part++; gap = 0;
    }
    return 1;
  }
  const countFit = (rows, low) => { let n = 0; for (const r of rows) if (r.y + r.h <= low + .1) n++; else break; return n; };
  const topGap = () => 0; // Word leaves out the space above a paragraph that starts a new page by itself

  function putTable(blocks, i, prev) {
    const t = blocks[i], env = page.env;
    if (prev?.kind === 'p' && !atTop) y += spaceUnder(prev, t);
    if (t.t.float) {
      const { x, w } = column(), g = tableSize(t, w, env), rows = tableRows(t, g, env), H = rows.reduce((n, r) => n + r.h, 0), f = t.t.float;
      if (H < page.bottom - page.top) { let at = place(S(), tableArt(f, g.w, H), x, w, y, x); if (f.vAnchor === 'text' && at.y + H > floor() && !atTop) { nextColumn(); at = place(S(), tableArt(f, g.w, H), column().x, w, y, x); }
        page.floats.push({ x0: at.x - f.left, x1: at.x + g.w + f.right, y0: at.y - f.top, y1: at.y + H + f.bottom, side: 'bothSides' }); let ty = at.y; rows.forEach((r, k) => { page.items.push(...drawTableRow(t, g, rows, k, at.x, ty, r.h, r.cells.map(c => c.pieces), k === 0, k === rows.length - 1)); ty += r.h; }); return; }
    }
    let { x, w } = column(), g = tableSize(t, w, env), rows = tableRows(t, g, env); const headN = (() => { let n = 0; while (n < rows.length && rows[n].r.header) n++; return n < rows.length ? n : 0; })();
    if (page.floats.length) { const first = rows[0]?.h || 12; for (let n = 0; n < 20; n++) { const hole = holes(S(), y, first, x + g.x, x + g.x + g.w); if (hole.free.some(([a, b]) => b - a >= g.w - 1)) break; if (hole.down === Infinity) break; y = hole.down; } }
    const top = rows.slice(0, headN).map(r => r.cells.map(c => copyPieces(c.pieces))); // kept aside, because drawing a row moves its lines to their place
    const headH = rows.slice(0, headN).reduce((n, r) => n + r.h, 0);
    const again = () => { nextColumn(); ({ x, w } = column()); if (headN) for (let k = 0; k < headN; k++) { page.items.push(...drawTableRow(t, g, rows, k, x + g.x, y, rows[k].h, top[k].map(copyPieces), k === 0, false)); y += rows[k].h; } fresh = true; if (headN) lift = true; };
    let fresh = atTop, lift = false;
    /** The first row under repeated header rows starts below their bottom line, which can be thicker than its own top line. */
    const under = (k, h) => { if (!lift) return [rows, h, undefined]; lift = false; const row = rows[k], line = Math.max(0, ...row.cells.map(c => stronger(edgeOf(t, headN - 1, cellAt(t, headN - 1, c.c.at) || c.c, 'bottom'), edgeOf(t, k, c.c, 'top'))?.width || 0)), more = Math.max(0, line - row.line), list = rows.slice(); list[k] = { ...row, line: row.line + more, h: row.h + more }; return [list, h + more, headN - 1]; };
    for (let k = 0; k < rows.length; k++) {
      const row = rows[k], kept = row.r.cells.some(c => c.blocks[0]?.kind === 'p' && c.blocks[0].p.keepNext && c.blocks.every(b => b.kind === 'p')); let h = row.h, texts = row.cells.map(c => c.pieces), notes = texts.flat().flatMap(q => q.notes || []);
      let need = h + extraNotes(notes); if ((kept || k < headN) && k + 1 < rows.length) { let n = k; let sum = 0; while (n < rows.length && n < k + 30 && (n < headN || rows[n].r.cells.some(c => c.blocks[0]?.kind === 'p' && c.blocks[0].p.keepNext))) sum += rows[n++].h; if (n < rows.length) sum += rows[n].h; if (sum < page.bottom - page.colTop - headH) need = Math.max(need, sum); }
      if (y + need > floor() + .1) {
        const fits = y + h + extraNotes(notes) <= floor() + .1, canCut = !row.r.whole && !row.exact && k >= headN && !kept && !fits;
        let parts = canCut ? cutRow(row, floor() - y) : null;
        if (!parts && !fresh) { again(); if (y + h > floor() + .1 && !row.exact) parts = cutRow(row, floor() - y); }
        while (parts) {
          { const [list, tall, above] = under(k, parts.h); parts.h = tall; page.items.push(...drawTableRow(t, g, list, k, x + g.x, y, parts.h, parts.head, false, true, parts.h, above)); } takeNotes(parts.head.flat().flatMap(q => q.notes || [])); y += parts.h; page.lines.push({ x, w, y: y - parts.h, h: parts.h }); atTop = false; again();
          texts = parts.rest; h = parts.restH; parts = y + h > floor() + .1 ? cutRow({ ...row, cells: row.cells.map((c, n) => ({ ...c, pieces: texts[n] })) }, floor() - y) : null;
        }
      }
      notes = texts.flat().flatMap(q => q.notes || []); takeNotes(notes);
      const [list, tall, above] = under(k, h); h = tall; page.items.push(...drawTableRow(t, g, list, k, x + g.x, y, h, texts, false, k === rows.length - 1 || nextBreaks(rows, k, y + h), undefined, above)); page.lines.push({ x, w, y, h }); y += h; atTop = false; fresh = false; page.maxY = Math.max(page.maxY, y);
    }
  }
  const nextBreaks = (rows, k, at) => at + rows[k + 1].h > floor() + .1;
  const copyPieces = list => list.map(q => ({ ...q, items: copy(q.items) }));
  /** The lines of a row that still fit in `room`, and the rest for the next page. */
  function cutRow(row, room) {
    const head = [], rest = []; let h = 0, restH = 0, any = false, stuck = false;
    for (const c of row.cells) {
      const free = room - row.line - c.pad.top - c.pad.bottom; let n = 0; while (n < c.pieces.length && c.pieces[n].y + c.pieces[n].h <= free + .1) n++;
      const real = c.pieces.filter(q => q.h > 0).length; if (n === 0 && real) stuck = true; if (n > 0 && n < c.pieces.length) { if (c.pieces.length - n === 1 && n > 1 && !c.pieces[n - 1].ends) n--; if (n === 1 && c.pieces.length > 2 && !c.pieces[0].ends) { n = 0; stuck = true; } }
      const a = c.pieces.slice(0, n), b = c.pieces.slice(n), from = b[0]?.y || 0; if (b.length) any = true; head.push(a); rest.push(b.map(q => ({ ...q, y: q.y - from, items: move(copy(q.items), 0, -from) })));
      if (a.length) h = Math.max(h, a[a.length - 1].y + a[a.length - 1].h + c.pad.top + c.pad.bottom); if (b.length) { const e = b[b.length - 1]; restH = Math.max(restH, e.y + e.h - from + (c.tail || 0) + c.pad.top + c.pad.bottom); }
    }
    if (stuck || !any || h <= 0) return null; return { head, rest, h: Math.min(room, h + row.line), restH: restH + row.line };
  }

  function putBlocks(blocks) {
    let prev = null; for (let i = 0; i < blocks.length;) { const b = blocks[i]; if (b.kind === 'table') { putTable(blocks, i, prev); prev = b; i++; continue; }
      const only = b.section && b.items.length === 0 && i === blocks.length - 1 && blocks.length > 1; if (only) { i++; continue; } // the empty line that only carries a section break takes no room
      const n = putParagraph(blocks, i, prev); prev = b.p.frame ? prev : blocks[i + n - 1]; i += n; }
    return prev;
  }
  const snap = () => ({ n: pages.length, page, items: page.items.length, floats: page.floats.length, lines: page.lines.length, notes: page.notes.length, noteH: page.noteH, maxY: page.maxY, y, col, atTop, hardTop, number, marks: new Map(marks), heads: heads.length, colTop: page.colTop });
  const back = s => { pages.length = s.n; page = s.page; page.items.length = s.items; page.floats.length = s.floats; page.lines.length = s.lines; page.notes.length = s.notes; ({ y, col, atTop, hardTop, number } = s); page.noteH = s.noteH; page.maxY = s.maxY; page.colTop = s.colTop; marks.clear(); for (const [k, v] of s.marks) marks.set(k, v); heads.length = s.heads; for (const m of [rowCache]) m.clear(); };
  let before = null, over = 0; // over: the space under the last paragraph of the section before
  book.sections.forEach((s, index) => {
    const old = sec; sec = s; secIndex = index;
    const same = old && old.w === s.w && old.h === s.h, flow = s.type === 'continuous' && page && (same || choice.paper || choice.turn);
    if (!flow) { newPage(); if ((s.type === 'oddPage' && number % 2 === 0 || s.type === 'evenPage' && number % 2 === 1) && s.start === null) { page.blank = true; page.sec = old || s; newPage(); page.first = true; Object.assign(page, headOf(s, true, number)); } }
    else { if (before?.kind === 'p' && !atTop) page.maxY = Math.max(page.maxY, y); y = page.maxY = Math.max(page.maxY, y); if (before?.kind === 'p' && !atTop) y += before.p.after; page.colTop = y; page.cols = colsOf(s, page.geo); col = 0; page.sec = page.first && page.items.length === 0 ? s : page.sec; if (s.start !== null && atTop) page.number = number = s.start; }
    over = before?.kind === 'p' ? before.p.after || 0 : 0; const next = book.sections[index + 1], start = snap(); before = putBlocks(s.blocks);
    if (s.cols.n > 1 && next?.type === 'continuous' && page.cols.length > 1) { // columns of equal height before the text goes on below
      const last = page.index, top = page.colTop; let lowH = 10, highH = page.bottom - top; const most = highH;
      for (let n = 0; n < 9; n++) { const mid = (lowH + highH) / 2; back(start); limit = { page: last, h: mid }; before = putBlocks(s.blocks); if (page.index > last) lowH = mid; else highH = mid; }
      back(start); limit = highH < most ? { page: last, h: highH + .2 } : null; before = putBlocks(s.blocks); limit = null; page.maxY = Math.max(page.maxY, y); y = page.maxY; col = 0;
    }
    if (s.cols.line && s.cols.n > 1) for (const pg of pages.slice(start.n - 1)) if (pg.cols.length > 1) for (let c = 1; c < pg.cols.length; c++) { if (!pg.lines.some(l => l.y >= pg.colTop - .1 && l.x >= pg.cols[c].x - .1)) break; const cx = (pg.cols[c - 1].x + pg.cols[c - 1].w + pg.cols[c].x) / 2; pg.items.push({ k: 'edge', z: 1, x: cx, y: pg.colTop, x2: cx, y2: pg.maxY, line: { kind: 'single', width: .5, color: '000000' } }); }
  });
  // Endnotes stand after the text.
  const ends = book.order.filter(a => a.end && book.endnotes.has(a.id)); if (ends.length) { if (y + 30 > floor()) nextColumn(); else y += (before?.p?.after || 0) + 8; page.items.push({ k: 'rect', z: 1, x: column().x, y: y - 3, w: 144, h: .5, color: '000000' }); for (const a of ends) { const env = page.env; page.env = { ...env, noteNo: noteNumber(a) }; const keep = page; putBlocks(book.endnotes.get(a.id).blocks.map(b => b)); keep.env = env; } }

  // Headers, footers, footnotes and page lines, now that every page knows its number.
  for (const pg of pages) {
    const { geo: g } = pg, w = g.w - g.left - g.right, env = { ...pg.env, page: null }; pg.under = []; let headY, footY; // a page border goes around the header and footer too, unless the file says otherwise
    if (pg.sec.valign !== 'top' && pg.maxY < pg.bottom) { const off = pg.bottom - pg.maxY; if (pg.sec.valign === 'center' || pg.sec.valign === 'bottom') move(pg.items.filter(i => i.k !== 'art' || i.z === 1), 0, pg.sec.valign === 'center' ? off / 2 : off); }
    if (pg.head && !pg.blank && !book.edgeIn.head) headY = Math.min(g.header, pg.top);
    if (pg.head && !pg.blank) pg.under.push(...stack(pg.head.blocks, g.left, w, g.header, g, env).pieces.flatMap(q => q.items));
    if (pg.foot && !pg.blank) { const h = stack(pg.foot.blocks, g.left, w, 0, g, env).h; if (!book.edgeIn.foot) footY = Math.max(pg.bottom, g.h - g.footer); pg.under.push(...stack(pg.foot.blocks, g.left, w, g.h - g.footer - h, g, env).pieces.flatMap(q => q.items)); }
    if (pg.notes.length) { let ny = pg.bottom - pg.noteH; pg.items.push({ k: 'rect', z: 1, x: g.left, y: ny + SEP * .55, w: Math.min(144, w), h: .5, color: '000000' }); ny += SEP; for (const a of pg.notes) { const n = book.footnotes.get(a.id); if (!n) continue; const got = stack(n.blocks, g.left, w, ny, g, { ...env, noteNo: noteNumber(a) }); pg.items.push(...got.pieces.flatMap(q => q.items)); ny += got.h; } }
    const e = pg.sec.edge; if (e && (e.on === 'allPages' || e.on === 'firstPage' && pg.first || e.on === 'notFirstPage' && !pg.first)) {
      const s = k => e[k]?.space || 0, box = e.from === 'page' ? [s('left'), s('top'), g.w - s('right'), g.h - s('bottom')] : [g.left - s('left'), (headY ?? pg.top) - s('top'), g.w - g.right + s('right'), (footY ?? pg.bottom) + s('bottom')], line = (l, x, y_, x2, y2) => visible(l) && pg.under.push({ k: 'edge', z: 1, x, y: y_, x2, y2, line: l });
      line(e.top, box[0], box[1], box[2], box[1]); line(e.bottom, box[0], box[3], box[2], box[3]); line(e.left, box[0], box[1], box[0], box[3]); line(e.right, box[2], box[1], box[2], box[3]);
    }
  }
  return { pages, marks, heads, early: later, again: state.again, usesTotal: state.usesTotal, usesMarks: state.usesMarks, stack };
}

/* ---------- Drawing one page ---------- */
const inkOf = c => c && c !== 'auto' ? c : '000000';
function edge(pen, i) {
  const { line: l } = i, c = inkOf(l.color), w = l.width, flat = Math.abs(i.y - i.y2) < .01, upright = Math.abs(i.x - i.x2) < .01;
  const rect = (off, t) => { if (flat) pen.rect(i.x - (i.flat ? w / 2 : 0), i.y + off - t / 2, i.x2 - i.x + (i.flat ? w : 0), t, c); else if (upright) pen.rect(i.x + off - t / 2, i.y, t, i.y2 - i.y, c); else pen.path([['M', i.x, i.y], ['L', i.x2, i.y2]], { stroke: c, width: t }); };
  if (/double|triple|thinThick|thickThin/i.test(l.kind)) { const t = Math.max(.4, w), gap = /triple/i.test(l.kind) ? 2 * t : t; rect(-gap, t); rect(gap, t); if (/triple/i.test(l.kind)) rect(0, t); }
  else if (/wave/i.test(l.kind)) { const list = [['M', i.x, i.y]], n = Math.max(2, Math.round(Math.hypot(i.x2 - i.x, i.y2 - i.y) / 3)); for (let k = 1; k <= n; k++) list.push(['L', i.x + (i.x2 - i.x) * k / n + (upright ? (k % 2 ? 1 : -1) : 0), i.y + (i.y2 - i.y) * k / n + (flat ? (k % 2 ? 1 : -1) : 0)]); pen.path(list, { stroke: c, width: w }); }
  else if (DASHES[l.kind]) pen.path([['M', i.x, i.y], ['L', i.x2, i.y2]], { stroke: c, width: w, dash: DASHES[l.kind].map(v => v * Math.max(.75, w)) });
  else rect(0, w);
}
function under(pen, kind, x, y, w, f, color) {
  const t = Math.max(.4, f.size * .055) * (f.bold ? 1.35 : 1), at = y + f.size * .115;
  if (/^(double|wavyDouble)$/i.test(kind)) { pen.rect(x, at - t * .3, w, t * .7, color); pen.rect(x, at + t * 1.2, w, t * .7, color); }
  else if (/wav/i.test(kind)) { const list = [['M', x, at]]; const n = Math.max(2, Math.round(w / 1.8)); for (let k = 1; k <= n; k++) list.push(['L', x + w * k / n, at + (k % 2 ? 1.1 : 0)]); pen.path(list, { stroke: color, width: t * .7 }); }
  else if (/dot|dash/i.test(kind)) pen.path([['M', x, at + t / 2], ['L', x + w, at + t / 2]], { stroke: color, width: t, dash: (/dotted/i.test(kind) ? [1, 1.4] : /long/i.test(kind) ? [6, 3] : /dotdot/i.test(kind) ? [4, 1.5, 1, 1.5, 1, 1.5] : /dotdash|dashdot/i.test(kind) ? [4, 1.5, 1, 1.5] : [3, 1.6]).map(v => v * Math.max(.8, t)) });
  else pen.rect(x, at, w, /thick|heavy/i.test(kind) ? t * 2 : t, color);
}
async function draw(pen, items, ctx) {
  const list = items.map((i, n) => [i, n]).sort(([a, n], [b, m]) => a.z - b.z || (a.order || 0) - (b.order || 0) || n - m).map(v => v[0]);
  for (const i of list) {
    if (i.k === 'rect') pen.rect(i.x, i.y, i.w, i.h, i.color);
    else if (i.k === 'edge') edge(pen, i);
    else if (i.k === 'text' && i.t === '•' && /^symbol$/i.test(i.f.name)) await pen.text('•', i.f, i.x, i.y + i.f.size * .1, { color: i.r.color, size: i.f.size * 1.3 }); // a larger dot than in other fonts
    else if (i.k === 'text') {
      const { r, f } = i, natural = measure(i.t, f) + 0, spaces = i.space ? (i.t.match(/ /g) || []).length : 0, letters = r.gap && !i.rtl ? [...i.t].length : 0, target = i.w - i.space * spaces - letters * r.gap, color = r.color;
      if (r.back) { const v = lineOf(f); pen.rect(i.x, i.y - v.up, i.w, v.up + v.down, r.back); }
      if (!(i.gapOnly && !i.t.trim() && !r.u && !r.strike && i.rtl) && natural > 0) { const small = i.rtl ? smaller(f) : 1, full = target / natural / small, stretch = i.rtl && !i.gapOnly ? Math.min(1.18, full) : full; /* a word is not drawn much wider than its letters: it stands in the middle of its place */ await pen.text(i.t, f, i.x + (full - stretch) * natural * small / 2, i.y, { color, size: f.size * small, stretch, base: i.level & 1 ? true : undefined, space: i.space, gap: r.gap && !i.rtl ? r.gap : 0, edge: r.edge }); }
      if (r.u && !(r.u === 'words' && !i.t.trim())) under(pen, r.u, i.x, i.y, i.w, r.f, inkOf(r.uColor || color));
      if (r.strike) { const t = Math.max(.4, f.size * .05); if (r.strike === 1) pen.rect(i.x, i.y - f.size * .27, i.w, t, color); else { pen.rect(i.x, i.y - f.size * .31, i.w, t, color); pen.rect(i.x, i.y - f.size * .21, i.w, t, color); } }
      if (r.box) { const v = lineOf(f); for (const e of [[i.x, i.y - v.up, i.x + i.w, i.y - v.up], [i.x, i.y + v.down, i.x + i.w, i.y + v.down], [i.x, i.y - v.up, i.x, i.y + v.down], [i.x + i.w, i.y - v.up, i.x + i.w, i.y + v.down]]) edge(pen, { x: e[0], y: e[1], x2: e[2], y2: e[3], line: r.box }); }
      if (r.link) ctx.link(r.link, i.x, i.y - f.size * .8, i.w, f.size * 1.05);
    } else if (i.k === 'lead') {
      const color = i.r.color; if (i.r.back) { const v = lineOf(i.f); pen.rect(i.x, i.y - v.up, i.w, v.up + v.down, i.r.back); }
      if (i.lead === 'underscore' || i.lead === 'heavy') pen.rect(i.x, i.y + i.f.size * .1, i.w, i.lead === 'heavy' ? 1 : .5, color);
      else if (i.lead && i.lead !== 'none') { const c = i.lead === 'hyphen' ? '-' : i.lead === 'middleDot' ? '·' : '.', one = wide(c, i.f), n = Math.floor(i.w / one - .7); if (n > 0) await pen.text(c.repeat(n), i.f, i.x + i.w - (n + .5) * one, i.y, { color, stretch: one / measure(c, i.f) }); }
      if (i.r.u) under(pen, i.r.u, i.x, i.y, i.w, i.f, inkOf(i.r.uColor || color));
      if (i.r.link) ctx.link(i.r.link, i.x, i.y - i.f.size * .8, i.w, i.f.size * 1.05);
    } else if (i.k === 'art') {
      const { item } = i.art; if (item.type === 'blank') continue;
      if (item.type === 'wordart') await wordart(pen, item, i); else if (item.rule) pen.rect(i.x, i.y, i.w, i.h, item.fill?.hex || 'A0A0A0'); else await drawArt(pen, item, i.x, i.y, i.w, i.h, ctx.s);
      if (i.art.url || i.art.to) ctx.link(i.art.url ? { url: i.art.url } : { to: i.art.to }, i.x, i.y, i.w, i.h);
    } else if (i.k === 'turned') {
      const { pad, turn } = i, free = Math.max(0, i.w - i.text - pad.left - pad.right), off = i.align === 'center' ? free / 2 : i.align === 'bottom' ? free : 0;
      if (turn > 0) { pen.turn(90, i.x + i.w - pad.right - off, i.y + pad.top); } else pen.turn(-90, i.x + pad.left + off, i.y + i.h - pad.bottom);
      await draw(pen, i.items, { ...ctx, link: () => {} }); pen.pop();
    }
  }
}
/** Letters pulled to the size of a box: the "DRAFT" across a page. */
async function wordart(pen, d, i) {
  const f = { ...d.font }; await loadFonts([f]); const { real } = face(f).main, v = lineOf(f); let ink = null, first = 0; try { const b = real.layout(d.text).bbox, em = real.unitsPerEm / f.size; if (b.maxX > b.minX && b.maxY > b.minY) { first = b.minX / em * face(f).stretch; if (d.trim) ink = { l: first, r: b.maxX / em * face(f).stretch, up: b.maxY / em, down: -b.minY / em }; } } catch { /* the whole line then */ }
  const o = real['OS/2'], size = f.size / real.unitsPerEm; ink ||= { l: first, r: first + measure(d.text, f), up: (o?.typoAscender * size || v.up) + f.size * .046, down: (-o?.typoDescender * size || v.down) - f.size * .046 }; // without "trim" the box holds the font's whole height, not only these letters (measured in Word)
  const sx = i.w / (ink.r - ink.l), sy = i.h / (ink.up + ink.down); if (!(sx > 0 && sy > 0)) return;
  pen.turn(d.turn || 0, i.x + i.w / 2, i.y + i.h / 2); pen.push(); pen.fade(d.alpha ?? 1); await pen.text(d.text, f, -i.w / 2 - ink.l * sx, i.h / 2 - ink.down * sy, { size: f.size * sy, color: d.color, stretch: sx / sy, edge: d.line ? { color: d.line.hex, width: d.line.width } : null }); pen.pop(); pen.pop();
}
/** A page number in the margin; `at` counts the pages of the PDF from 1. */
async function pageNumber(pen, page, { top, side, text, skip, at, total }) {
  if (skip && at === 1) return; const f = { name: 'Calibri', size: 10, bold: false, italic: false }, t = text.replace('&P', at).replace('&N', total), { w, h } = page.paper, k = page.scale?.[0] || 1; await loadFonts([f]);
  const l = Math.max(24, Math.min(page.geo.left * k + (page.scale?.[1] || 0), w / 4)), r = Math.max(24, Math.min(page.geo.right * k + (page.scale?.[1] || 0), w / 4)), wide = measure(t, f);
  await pen.text(t, f, side === 'L' ? l : side === 'R' ? w - r - wide : (w - wide) / 2, top ? 24 : h - 18, { color: '000000' });
}
export async function paintPage(out, page, info) {
  const pen = out.page(page.paper.w, page.paper.h), { made, book } = info, inner = [];
  if (page.scale) pen.push(...page.scale); const [k, dx] = page.scale || [1, 0];
  const link = (l, x, y, w, h) => { if (l.url) pen.link(l.url, x, y, w, h); else if (made.marks.has(l.to)) inner.push({ to: made.marks.get(l.to), box: [dx + x * k, heightOf(page, y + h), dx + (x + w) * k, heightOf(page, y)] }); };
  const s = { options: {}, calc: { list: () => [] }, sheet: null, paintBox: async (p, box, x, y, w, h) => {
    let turned = false; if (/^vert/.test(box.turn || '') ) { p.turn(box.turn === 'vert270' ? -90 : 90, x + w / 2, y + h / 2); [w, h] = [h, w]; x = -w / 2; y = -h / 2; turned = true; }
    const room = Math.max(4, w - box.l - box.r), got = made.stack(box.blocks, 0, room, 0, page.geo, { ...page.env, page: null, width: room }, true), free = h - box.t - box.b - got.h, off = box.anchor === 'ctr' ? free / 2 : box.anchor === 'b' ? free : 0;
    await draw(p, move(got.pieces.flatMap(q => q.items), x + box.l, y + box.t + Math.max(off, box.anchor === 't' ? 0 : off)), { s, link: turned ? () => {} : link }); if (turned) p.pop();
  } };
  await draw(pen, page.under, { s, link }); await draw(pen, page.items, { s, link });
  if (page.scale) pen.pop(); if (info.numbers) await pageNumber(pen, page, info.numbers);
  const node = pen.finish(); node.innerLinks = inner; void book; return node;
}

/* ---------- Before the first layout ---------- */
export async function prepare(book, { say = () => {} } = {}) {
  // Numbers of the footnotes and endnotes, in reading order
  const order = [], walk = list => { for (const b of list) if (b.kind === 'p') { for (const i of b.items) if (i.k === 'note' && !order.some(o => o.id === i.id && o.end === i.end)) order.push(i); } else for (const r of b.rows) for (const c of r.cells) walk(c.blocks); };
  book.sections.forEach(s => walk(s.blocks)); book.order = order; book.numbers = new Map(); const n = { f: book.notePr.foot.start || 1, e: book.notePr.end.start || 1 };
  for (const a of order) { const k = a.end ? 'e' : 'f'; if (!a.quiet) book.numbers.set(a.id + k, countAs(n[k]++, book.notePr[a.end ? 'end' : 'foot'].fmt)); }
  // Which letters are needed: Arabic and rare signs have fonts of their own.
  let arabic = false, signs = false; const look = list => { for (const b of list) if (b.kind === 'p') { for (const i of [...b.items, ...(b.label ? [{ k: 't', t: b.label.text, r: b.label.look }] : [])]) if (i.k === 't') { if (hasRtl(i.t)) arabic = true; if (/[^\u0000-\u024f\u2010-\u2026\u20ac]/.test(i.t) || /^(symbol|wingdings|webdings)/i.test(i.r.f.name)) signs = true; } else if (i.k === 'art') art(i.art.item); } else for (const r of b.rows) for (const c of r.cells) look(c.blocks); };
  const art = d => { if (!d) return; if (d.box) look(d.box.blocks); for (const p of d.parts || []) art(p); if (d.text?.list) for (const p of d.text.list) for (const r of p.runs) { if (hasRtl(r.t)) arabic = true; if (/[^\u0000-\u024f\u2010-\u2026]/.test(r.t)) signs = true; } if (d.type === 'chart' || d.text?.list?.some(p => p.bullet)) signs = true; };
  for (const s of book.sections) { look(s.blocks); for (const h of [...Object.values(s.head), ...Object.values(s.foot)]) if (h) look(h.blocks); } for (const m of [book.footnotes, book.endnotes]) for (const x of m.values()) look(x.blocks);
  say('Loading fonts…'); await loadFonts([...book.fonts, ...book.artFonts], arabic ? 'arabic' : signs || undefined);
  return book;
}
export { Book };
