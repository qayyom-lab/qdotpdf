// Excel to PDF: draws on PDF pages. Everything is given in points with y going down, like on a sheet.
// Fonts: Excel files name their fonts but do not carry them. The free fonts of this site stand in; Calibri, Arial,
// Times New Roman, Cambria and Courier New have twins with exactly the same letter widths.
import { arabicFontName, embedPdfFont, fallbackFontName, FONT_FAMILIES } from './font-catalog.js?v=stage-1-51b';
import { hasRtl, isRtlLine, layoutLine } from './text-layout.js?v=stage-1-51b';
import { FILL, gapChar } from './xlsx-format.js?v=stage-1-61d';

const TWIN = { 'quattrocento sans': ['Quattrocento Sans'], liter: ['Liter'], oranienbaum: ['Oranienbaum'], calibri: ['Carlito'], 'calibri light': ['Carlito'], carlito: ['Carlito'], arial: ['Liberation Sans'], helvetica: ['Liberation Sans'], 'arial black': ['Montserrat', 1, true], 'arial narrow': ['Liberation Sans', .82], 'times new roman': ['Tinos'], times: ['Tinos'], cambria: ['Caladea'], 'courier new': ['Cousine'], courier: ['Cousine'],
  verdana: ['DejaVu Sans'], tahoma: ['Noto Sans', .955], 'segoe ui': ['Open Sans', .945], 'segoe ui light': ['Open Sans', .92], 'segoe ui semibold': ['Open Sans', .96, true], aptos: ['Open Sans', .97], 'aptos narrow': ['Carlito'], 'aptos display': ['Open Sans', .95], consolas: ['Cousine', .916], 'lucida console': ['Cousine'], 'trebuchet ms': ['Fira Sans', .96], 'century gothic': ['Poppins', .93],
  georgia: ['PT Serif', 1.02], garamond: ['PT Serif', .86], 'book antiqua': ['PT Serif'], 'palatino linotype': ['PT Serif'], 'century': ['Noto Serif', .97], impact: ['Oswald', 1.05, true], 'franklin gothic book': ['Source Sans 3', 1.04], 'franklin gothic medium': ['Source Sans 3', 1.06, true], 'gill sans mt': ['Lato', .95], candara: ['Lato', .94], corbel: ['Lato', .94], constantia: ['Caladea'], 'comic sans ms': ['Nunito', 1.02], 'ms sans serif': ['Liberation Sans'], 'microsoft sans serif': ['Liberation Sans'], 'sakkal majalla': ['Tinos', .85], 'traditional arabic': ['Tinos'], 'arabic typesetting': ['Tinos', .8], 'simplified arabic': ['Tinos'], 'arabic transparent': ['Liberation Sans'], 'dubai': ['Open Sans', .95], 'dubai light': ['Open Sans', .93], 'google sans': ['Open Sans', .97], proxima: ['Montserrat', .9], 'microsoft yahei': ['Open Sans', 1.05], '微软雅黑': ['Open Sans', 1.05], 'microsoft yahei ui': ['Open Sans', 1.02], 'microsoft jhenghei': ['Open Sans', 1.02], '等线': ['Carlito'], dengxian: ['Carlito'], '宋体': ['Tinos'], simsun: ['Tinos'] };
const EXACT = new Set(['quattrocento sans', 'liter', 'oranienbaum', 'calibri', 'calibri light', 'carlito', 'arial', 'helvetica', 'times new roman', 'times', 'cambria', 'courier new', 'courier', 'verdana', 'arial narrow', 'liberation sans', 'tinos', 'cousine', 'caladea']);
const known = new Map(FONT_FAMILIES.filter(f => !['Helvetica', 'Times', 'Courier'].includes(f)).map(f => [f.toLowerCase(), f]));
const own = new Map(), light = name => /^calibri light$/i.test((name || '').trim());
/** Fonts inside the file itself: [[name, family of font-catalog]]. Replaces those of the file before. */
export function useOwnFonts(list) { own.clear(); for (const [name, family] of list) own.set(name.toLowerCase().trim(), [family]); }
function twin(name) {
  const key = (name || 'Calibri').toLowerCase().trim();
  if (own.has(key)) return own.get(key);
  if (TWIN[key]) return TWIN[key];
  if (known.has(key)) return [known.get(key)];
  const start = [...known.keys()].find(k => key.startsWith(k));
  if (start) return [known.get(start)];
  return /serif(?! sans)|roman|garamond|book|bodoni|baskerville/.test(key) && !/sans/.test(key) ? ['Tinos'] : /mono|code|console/.test(key) ? ['Cousine'] : ['Liberation Sans'];
}
export const isExactFont = name => own.has((name || '').toLowerCase().trim()) || EXACT.has((name || 'Calibri').toLowerCase().trim()) || known.has((name || '').toLowerCase().trim());

// Symbol fonts keep pictures behind ordinary letters. The usual ones, as the real signs.
const SIGNS = {
  wingdings: { 'ü': '✓', 'û': '✗', 'þ': '☑', 'ý': '☒', '¨': '☐', 'o': '☐', 'q': '❑', 'x': '☒', 'l': '●', 'n': '■', '§': '▪', 'Ÿ': '•', 'à': '→', 'ß': '←', 'á': '↑', 'â': '↓', 'è': '➔', 'é': '↑', 'ê': '↓', 'ð': '⇨', 'Ø': '➢', 'v': '❖', 'J': '☺', 'K': '😐', 'L': '☹', 'u': '◆', 'm': '❍', '(': '☎', '*': '✉', '«': '★', 'E': '☜', 'F': '☞' },
  'wingdings 2': { 'P': '✓', 'O': '✗', 'R': '☑', 'T': '☒', '£': '☐', 'S': '☒', '—': '●', '¢': '■' },
  'wingdings 3': { 'p': '▲', 'q': '▼', 't': '◄', 'u': '►', 'g': '→', 'f': '←', 'h': '↑', 'i': '↓' },
  webdings: { 'a': '✓', 'r': '✗', 'c': '□', 'g': '■', 'n': '●', '5': '▲', '6': '▼', '3': '◄', '4': '►' },
  symbol: { 'a': 'α', 'b': 'β', 'g': 'γ', 'd': 'δ', 'p': 'π', 'm': 'μ', 's': 'σ', 'S': 'Σ', 'D': 'Δ', 'W': 'Ω', 'w': 'ω', 'q': 'θ', 'l': 'λ', '·': '•', '³': '≥', '£': '≤', '¹': '≠', '±': '±', '°': '°', '®': '→', 'Ö': '√', '¥': '∞' }
};
export function readable(text, name) {
  const map = SIGNS[(name || '').toLowerCase()];
  return map ? [...text].map(c => { const code = c.charCodeAt(0), base = code >= 0xf020 && code <= 0xf0ff ? String.fromCharCode(code - 0xf000) : c; return map[base] || (code >= 0xf000 ? '▪' : base); }).join('') : text;
}

/* ---------- Fonts for measuring: loaded once, used for every file ---------- */
let scratch; const loaded = new Map(), waiting = new Map();
export const missing = new Set();
export async function loadFont(key) {
  if (loaded.has(key)) return loaded.get(key);
  if (!waiting.has(key)) waiting.set(key, (async () => {
    scratch ||= PDFLib.PDFDocument.create();
    const font = await embedPdfFont(await scratch, key), real = font.embedder.font, os2 = real['OS/2'], em = real.unitsPerEm;
    const one = { key, font, real, wide: new Map(), up: (os2?.winAscent || real.ascent) / em, down: Math.abs(os2?.winDescent || real.descent) / em };
    loaded.set(key, one); return one;
  })().catch(error => { waiting.delete(key); throw error; }));
  return waiting.get(key);
}
const keyOf = f => { const [name, , heavy] = twin(f.name), family = f.thin && light(f.name) ? 'Qdot Calm Light' : name; return '@embedded:' + family + ':' + (f.bold || heavy ? f.italic ? 'boldItalic' : 'bold' : f.italic ? 'italic' : 'regular'); };
const keys = new WeakMap();
/** What a style font is drawn with: { main, back (for signs the main font lacks), stretch }. Must be loaded before (loadFonts). */
export function face(f) {
  let v = keys.get(f);
  if (!v) { const key = keyOf(f), main = loaded.get(key), back = loaded.get(fallbackFontName(key)); if (!main) return null; keys.set(f, v = { main, back, stretch: twin(f.name)[1] || 1 }); }
  return v;
}
export async function loadFonts(fonts, texts) {
  const wanted = new Set();
  for (const f of fonts) wanted.add(keyOf(f));
  if (texts) for (const key of [...wanted]) wanted.add(fallbackFontName(key));
  if (texts === 'arabic') for (const key of [...wanted]) wanted.add(arabicFontName(key));
  await Promise.all([...wanted].map(loadFont));
}
function advance(one, char) {
  let w = one.wide.get(char);
  if (w === undefined) { const cp = char.codePointAt(0); w = one.real.hasGlyphForCodePoint(cp) ? one.real.glyphForCodePoint(cp).advanceWidth / one.real.unitsPerEm : -1; one.wide.set(char, w); }
  return w;
}
// Joined Arabic letters are narrower than single ones, so their width comes from the font's own joining.
const joined = new Map();
function arabicWidth(text, key) {
  const one = loaded.get(arabicFontName(key)); if (!one) return null;
  const name = one.key + text; let w = joined.get(name);
  if (w === undefined) { w = one.real.layout(text, undefined, 'arab', undefined, 'rtl').advanceWidth / one.real.unitsPerEm; if (joined.size > 60000) joined.clear(); joined.set(name, w); }
  return w;
}
/** Width of a text in points. */
export function measure(text, f, size = f.size) {
  const v = face(f); let w = 0;
  if (hasRtl(text)) {
    text = text.replace(/[\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff\ufb50-\ufdff\ufe70-\ufefc]+/g, part => { const a = arabicWidth(part, v.main.key); if (a === null) return part; w += a; return ''; });
  }
  for (const c of text) {
    const gap = gapChar(c.charCodeAt(0)), char = gap || c;
    let a = advance(v.main, char);
    if (a < 0 && v.back) a = Math.max(0, advance(v.back, char)) || (/\p{M}/u.test(char) ? 0 : .5);
    w += Math.max(0, a);
  }
  return w * size * v.stretch;
}
export const lineHeight = f => { const v = face(f); return (v.main.up + v.main.down) * f.size; };
/** How much wider a column is on Excel's paper than on its screen: the printer's digit is not rounded to screen pixels. */
export const printWidth = f => { const v = face(f); let w = 0; for (const d of '0123456789') w = Math.max(w, advance(v.main, d)); return Math.round(w * v.stretch * Math.round(f.size * 600 / 72)) * 72 / 600 / (digitWidth(f) * .75); };
/** The same for rows. `screen` is the height of a normal row in the file. */
export const printHeight = (f, screen) => {
  const { up, down, real } = face(f).main, size = Math.round(f.size * 600 / 72), aptos = /^aptos/i.test(f.name || ''), gap = real.hhea ? Math.max(0, real.hhea.lineGap / real.unitsPerEm - (up + down - (real.hhea.ascent - real.hhea.descent) / real.unitsPerEm)) : 0;
  const paper = (aptos ? Math.round(1.293 * size) : Math.round(up * size) + Math.round(down * size) + Math.floor(gap * size)) + 8, k = paper * 72 / 600 / screen;
  return k > .93 && k < 1.07 ? k : .98;
};
export const digitWidth = f => { const v = face(f); let w = 0; for (const d of '0123456789') w = Math.max(w, advance(v.main, d)); return Math.max(4, Math.round(w * v.stretch * f.size * 96 / 72)); };

/* ---------- Drawing ---------- */
/** A web address that is safe inside a PDF. */
const address = url => url.replace(/[^\x21-\x7e]+|[()\\<>"]/g, c => /^[\x20-\x7e]+$/.test(c) ? [...c].map(x => '%' + x.charCodeAt(0).toString(16).padStart(2, '0')).join('') : encodeURIComponent(c));
const n2 = v => { const t = v.toFixed(3); return t.includes('.') ? t.replace(/\.?0+$/, '') || '0' : t; };
export class Book { // one PDF being written
  constructor(doc) { this.doc = doc; this.fonts = new Map(); this.names = new Map(); this.images = new Map(); this.fades = new Map(); this.codes = new Map(); }
  static async create() { const doc = await PDFLib.PDFDocument.create(); return new Book(doc); }
  async font(key) {
    let f = this.fonts.get(key);
    if (!f) { f = await embedPdfFont(this.doc, key); this.fonts.set(key, f); this.names.set(key, 'F' + this.fonts.size); this.codes.set(key, new Map()); }
    return f;
  }
  async picture(image) {
    if (!this.images.has(image)) this.images.set(image, (async () => { const p = image.kind === 'jpg' ? await this.doc.embedJpg(image.bytes) : await this.doc.embedPng(image.bytes); return { ref: p.ref, name: 'I' + (this.images.size + 1) }; })());
    return this.images.get(image);
  }
  page(width, height) { return new Pen(this, width, height); }
}
export class Pen {
  constructor(book, width, height) { Object.assign(this, { book, width, height, out: [], links: [], used: { Font: new Map(), XObject: new Map(), ExtGState: new Map(), Shading: new Map() }, fill: '', line: '', depth: 0 }); this.out.push('1 0 0 -1 0 ' + n2(height) + ' cm'); this.at = [1, 0, 0]; }
  /** Everything after this is moved and scaled, until restore(). */
  push(scale = 1, x = 0, y = 0) { this.stack ||= []; this.stack.push(this.at); this.out.push('q ' + [scale, 0, 0, scale, x, y].map(n2).join(' ') + ' cm'); this.at = [this.at[0] * scale, this.at[1] + x * this.at[0], this.at[2] + y * this.at[0]]; this.fill = this.line = ''; }
  turn(degrees, x, y) { const a = degrees * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); this.stack ||= []; this.stack.push(this.at); this.out.push('q 1 0 0 1 ' + n2(x) + ' ' + n2(y) + ' cm ' + [c, s, -s, c, 0, 0].map(v => v.toFixed(5)).join(' ') + ' cm'); this.fill = this.line = ''; }
  clip(x, y, w, h) { this.stack ||= []; this.stack.push(this.at); this.out.push('q ' + [x, y, w, h].map(n2).join(' ') + ' re W n'); this.fill = this.line = ''; }
  pop() { this.at = this.stack.pop(); this.out.push('Q'); this.fill = this.line = ''; }
  color(hex, stroke) { const key = stroke ? 'line' : 'fill'; if (this[key] === hex) return; this[key] = hex; this.out.push([0, 2, 4].map(i => n2(parseInt(hex.slice(i, i + 2), 16) / 255)).join(' ') + (stroke ? ' RG' : ' rg')); }
  rect(x, y, w, h, color) { this.color(color); this.out.push([x, y, w, h].map(n2).join(' ') + ' re f'); }
  static shape(list) { return list.map(([op, ...p]) => p.map(n2).join(' ') + ' ' + { M: 'm', L: 'l', C: 'c', Z: 'h' }[op]).join(' '); }
  path(list, { fill, stroke, width = .75, dash, even, cap } = {}) {
    if (!fill && !stroke) return;
    if (fill) this.color(fill); if (stroke) { this.color(stroke, true); this.out.push(n2(width) + ' w [' + (dash || []).map(n2).join(' ') + '] 0 d ' + (cap || 0) + ' J 1 j'); }
    this.out.push(Pen.shape(list) + ' ' + (fill && stroke ? 'B' : fill ? 'f' : 'S') + (even && fill ? '*' : ''));
  }
  /** Opacity for what follows (inside push/pop). */
  fade(value) { if (value >= 1) return; const key = 'G' + Math.round(value * 100); if (!this.book.fades.has(key)) this.book.fades.set(key, this.book.doc.context.register(this.book.doc.context.obj({ Type: 'ExtGState', ca: value, CA: value }))); this.used.ExtGState.set(key, this.book.fades.get(key)); this.out.push('/' + key + ' gs'); }
  /** Color flowing from one side to another inside a shape. */
  gradient(list, x, y, w, h, stops, degrees, round) {
    const { context } = this.book.doc, rgb = hex => [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
    const steps = stops.slice().sort((a, b) => a[0] - b[0]); if (steps[0][0] > 0) steps.unshift([0, steps[0][1]]); if (steps[steps.length - 1][0] < 1) steps.push([1, steps[steps.length - 1][1]]);
    const parts = steps.slice(1).map((s, i) => context.obj({ FunctionType: 2, Domain: [0, 1], C0: rgb(steps[i][1]), C1: rgb(s[1]), N: 1 }));
    const fn = context.obj({ FunctionType: 3, Domain: [0, 1], Functions: parts, Bounds: steps.slice(1, -1).map(s => s[0]), Encode: parts.flatMap(() => [0, 1]) });
    const a = degrees * Math.PI / 180, cx = x + w / 2, cy = y + h / 2, reach = (Math.abs(Math.cos(a)) * w + Math.abs(Math.sin(a)) * h) / 2;
    const Coords = round ? [cx, cy, 0, cx, cy, Math.hypot(w, h) / 2] : [cx - Math.cos(a) * reach, cy - Math.sin(a) * reach, cx + Math.cos(a) * reach, cy + Math.sin(a) * reach];
    const name = 'S' + (this.used.Shading.size + 1);
    this.used.Shading.set(name, context.register(context.obj({ ShadingType: round ? 3 : 2, ColorSpace: 'DeviceRGB', Coords, Function: fn, Extend: [true, true] })));
    this.out.push('q ' + Pen.shape(list) + ' W n /' + name + ' sh Q');
  }
  async image(image, x, y, w, h, { crop, turn, flipX, flipY, fade } = {}) {
    const { ref, name } = await this.book.picture(image); this.used.XObject.set(name, ref);
    this.push(1, x + w / 2, y + h / 2); if (turn) { this.turn(turn, 0, 0); }
    if (fade !== undefined) this.fade(fade);
    this.out.push('q ' + n2(flipX ? -1 : 1) + ' 0 0 ' + n2(flipY ? -1 : 1) + ' 0 0 cm ' + [-w / 2, -h / 2, w, h].map(n2).join(' ') + ' re W n');
    const c = crop || { l: 0, t: 0, r: 0, b: 0 }, fw = w / Math.max(.001, 1 - c.l - c.r), fh = h / Math.max(.001, 1 - c.t - c.b);
    this.out.push([fw, 0, 0, -fh, -w / 2 - c.l * fw, -h / 2 - c.t * fh + fh].map(n2).join(' ') + ' cm /' + name + ' Do Q');
    if (turn) this.pop(); this.pop();
  }
  /** One stretch of text with one look; x, y = left end on the baseline. Returns its width. rtl: the direction of the line. */
  async text(text, f, x, y, { size = f.size, color = '000000', stretch = 1, rtl, base, space = 0, gap: letter = 0, edge = null } = {}) {
    if (!text) return 0;
    const v = face(f), wide = v.stretch * stretch, out = this.out;
    this.color(color);
    const start = (key) => { this.used.Font.set(this.book.names.get(key), this.book.fonts.get(key)); return '/' + this.book.names.get(key) + ' ' + n2(size) + ' Tf'; };
    if (edge) { this.color(edge.color, true); out.push(n2(edge.width) + ' w 2 Tr'); }
    const open = 'BT ' + n2(wide * 100) + ' Tz 1 0 0 -1 ' + n2(x) + ' ' + n2(y) + ' Tm ';
    if (hasRtl(text)) {
      const line = await layoutLine([{ t: text, name: v.main.key }], async key => (await loadFont(key)).font, missing, base);
      let at = 0, made = open;
      for (const piece of line.pieces) {
        const key = [...loaded.values()].find(o => o.font === piece.font).key, font = await this.book.font(key);
        made += '1 0 0 -1 ' + n2(x + at * size * wide) + ' ' + n2(y) + ' Tm ' + start(key) + ' ';
        if (piece.glyphs) {
          const e = font.embedder; let pen = 0, rise = 0, list = '';
          for (const { glyph, x: gx, y: gy } of piece.glyphs) {
            const id = e.subset.includeGlyph(glyph);
            // Readers turn right-to-left text round letter by letter, so joined shapes list their letters as they are seen.
            e.glyphs[id - 1] = piece.level & 1 && glyph.codePoints.length > 1 ? Object.create(glyph, { codePoints: { value: [...glyph.codePoints].reverse() } }) : glyph; e.glyphIdMap.set(glyph.id, id);
            if (Math.abs(gy - rise) > 1e-4) { made += (list ? '[' + list + '] TJ ' : '') + n2(gy * size) + ' Ts '; list = ''; rise = gy; }
            if (Math.abs(gx - pen) > 1e-4) list += n2((pen - gx) * 1000) + ' ';
            list += '<' + id.toString(16).padStart(4, '0') + '>'; pen = gx + glyph.advanceWidth / loaded.get(key).real.unitsPerEm;
          }
          made += '[' + list + '] TJ ' + (rise ? '0 Ts ' : ''); e.glyphCache.invalidate(); font.modified = true;
        } else made += '<' + this.hex(piece.t, key, font) + '> Tj ';
        at += piece.width;
      }
      out.push(made + (edge ? '0 Tr ' : '') + 'ET');
      return at * size * wide;
    }
    // Ordinary text: signs that the font lacks come from the wide fallback font.
    let made = open, at = 0, run = '', key = null, list = '';
    const flush = async () => { if (!key) return; const font = await this.book.font(key); made += start(key) + ' [' + list + (run ? '<' + this.hex(run, key, font) + '>' : '') + '] TJ '; run = list = ''; };
    for (const c of text) {
      const gap = gapChar(c.charCodeAt(0)), char = gap || c;
      let one = v.main, a = advance(one, char), shown = char;
      if (a < 0 && v.back) { one = v.back; a = advance(one, char); }
      if (a < 0) { if (/[\p{M}\u200b-\u200f\ufe0e\ufe0f\u2028-\u202e]/u.test(char)) continue; missing.add(char); one = v.main; shown = '?'; a = advance(one, '?'); }
      if (one.key !== key) { await flush(); key = one.key; }
      if (gap) { list += (run ? '<' + this.hex(run, key, await this.book.font(key)) + '>' : '') + n2(-a * 1000) + ' '; run = ''; } else run += shown;
      const more = (char === ' ' ? space : 0) + letter; // wider gaps between words or letters, in points
      if (more) { list += '<' + this.hex(run, key, await this.book.font(key)) + '>' + n2(-more / size / wide * 1000) + ' '; run = ''; a += more / size / wide; }
      at += a;
    }
    await flush();
    out.push(made + (edge ? '0 Tr ' : '') + 'ET');
    return at * size * wide;
  }
  hex(text, key, font) {
    const codes = this.book.codes.get(key); let out = '';
    for (const c of text) { let h = codes.get(c); if (h === undefined) { h = font.encodeText(c).toString().slice(1, -1); codes.set(c, h); } out += h; }
    return out;
  }
  /** A link area; x and y in the coordinates in use now. */
  link(url, x, y, w, h) { const [s, dx, dy] = this.at; this.links.push({ url, box: [dx + x * s, this.height - (dy + (y + h) * s), dx + (x + w) * s, this.height - (dy + y * s)] }); }
  finish() {
    const { doc } = this.book, { context } = doc, { PDFName, PDFString, PDFArray } = PDFLib, page = doc.addPage([this.width, this.height]);
    const named = (map, ref) => { const dict = context.obj({}); for (const [k, v] of map) dict.set(PDFName.of(k), ref(v)); return dict; };
    const resources = context.obj({});
    for (const [kind, map] of Object.entries(this.used)) if (map.size) resources.set(PDFName.of(kind), named(map, v => kind === 'Font' ? v.ref : v));
    page.node.set(PDFName.of('Resources'), resources);
    page.node.set(PDFName.of('Contents'), context.register(context.flateStream(this.out.join('\n'))));
    if (this.links.length) page.node.set(PDFName.of('Annots'), context.obj(this.links.map(l => context.register(context.obj({ Type: 'Annot', Subtype: 'Link', Rect: l.box, Border: [0, 0, 0], A: context.obj({ Type: 'Action', S: 'URI', URI: PDFString.of(address(l.url)) }) })))));
    this.out = null;
    return page;
  }
}
export { FILL, isRtlLine, hasRtl };
