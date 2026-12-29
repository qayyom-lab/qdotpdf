// Excel to PDF: opens an .xlsx/.xlsm file (a ZIP with XML inside) and reads everything that can be seen on paper.
// Own code, no library: nothing here leaves the browser.
import { tableStyle } from './xlsx-table-styles.js?v=stage-1-59z2';

/* ---------- ZIP ---------- */
const MAX_PART = 700e6;
/** Plain inflate for browsers without DecompressionStream('deflate-raw'). */
function inflate(src, size) {
  const base = [3,4,5,6,7,8,9,10,11,13,15,17,19,23,27,31,35,43,51,59,67,83,99,115,131,163,195,227,258], extra = [0,0,0,0,0,0,0,0,1,1,1,1,2,2,2,2,3,3,3,3,4,4,4,4,5,5,5,5,0];
  const dbase = [1,2,3,4,5,7,9,13,17,25,33,49,65,97,129,193,257,385,513,769,1025,1537,2049,3073,4097,6145,8193,12289,16385,24577], dextra = [0,0,0,0,1,1,2,2,3,3,4,4,5,5,6,6,7,7,8,8,9,9,10,10,11,11,12,12,13,13];
  const out = new Uint8Array(size);
  let at = 0, bits = 0, held = 0, pos = 0;
  const need = n => { while (held < n) { bits |= (src[pos++] || 0) << held; held += 8; } const v = bits & ((1 << n) - 1); bits >>>= n; held -= n; return v; };
  const tree = lengths => {
    const count = new Uint16Array(16), first = new Uint16Array(16), symbols = new Uint16Array(lengths.length);
    for (const l of lengths) if (l) count[l]++;
    for (let i = 1; i < 16; i++) first[i] = first[i - 1] + count[i - 1];
    lengths.forEach((l, i) => { if (l) symbols[first[l]++] = i; });
    return { count, symbols };
  };
  const next = ({ count, symbols }) => {
    let code = 0, start = 0, index = 0;
    for (let l = 1; l < 16; l++) { code |= need(1); const n = count[l]; if (code - n < start) return symbols[index + code - start]; index += n; start = (start + n) << 1; code <<= 1; }
    throw Error('This file is damaged.');
  };
  const fixedL = tree([...Array(288)].map((_, i) => i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8)), fixedD = tree(Array(30).fill(5));
  for (let last = 0; !last;) {
    last = need(1);
    const type = need(2);
    if (type === 0) { bits = held = 0; const n = src[pos] | src[pos + 1] << 8; pos += 4; out.set(src.subarray(pos, pos + n), at); at += n; pos += n; continue; }
    let L = fixedL, D = fixedD;
    if (type === 2) {
      const nl = need(5) + 257, nd = need(5) + 1, nc = need(4) + 4, cl = Array(19).fill(0), all = [];
      [16,17,18,0,8,7,9,6,10,5,11,4,12,3,13,2,14,1,15].slice(0, nc).forEach(i => { cl[i] = need(3); });
      const C = tree(cl);
      while (all.length < nl + nd) {
        const s = next(C);
        if (s < 16) all.push(s);
        else { const v = s === 16 ? all[all.length - 1] : 0; let n = s === 16 ? 3 + need(2) : s === 17 ? 3 + need(3) : 11 + need(7); while (n--) all.push(v); }
      }
      L = tree(all.slice(0, nl)); D = tree(all.slice(nl));
    } else if (type === 3) throw Error('This file is damaged.');
    for (;;) {
      const s = next(L);
      if (s < 256) { out[at++] = s; continue; }
      if (s === 256) break;
      let n = base[s - 257] + need(extra[s - 257]);
      const d = next(D), back = dbase[d] + need(dextra[d]);
      while (n--) { out[at] = out[at - back]; at++; }
    }
  }
  return out.subarray(0, at);
}
export class Zip {
  constructor(bytes) {
    this.bytes = bytes; this.entries = new Map();
    const v = this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let end = bytes.length - 22;
    while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
    if (end < 0) throw Error('This file is damaged or is not an Excel file.');
    let at = v.getUint32(end + 16, true);
    const total = v.getUint16(end + 10, true), names = new TextDecoder();
    for (let i = 0; i < total && at + 46 <= bytes.length && v.getUint32(at, true) === 0x02014b50; i++) {
      const n = v.getUint16(at + 28, true), name = names.decode(bytes.subarray(at + 46, at + 46 + n)).replace(/\\/g, '/').replace(/^\//, '');
      this.entries.set(name.toLowerCase(), { method: v.getUint16(at + 10, true), packed: v.getUint32(at + 20, true), size: v.getUint32(at + 24, true), start: v.getUint32(at + 42, true) });
      at += 46 + n + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
    }
  }
  has(name) { return this.entries.has(name.toLowerCase()); }
  async read(name) {
    const entry = this.entries.get(name.toLowerCase());
    if (!entry) return null;
    if (entry.size > MAX_PART) throw Error('This workbook is too large for the browser.');
    const from = entry.start + 30 + this.view.getUint16(entry.start + 26, true) + this.view.getUint16(entry.start + 28, true);
    const data = this.bytes.subarray(from, from + entry.packed);
    if (entry.method === 0) return data.slice();
    if (entry.method !== 8) throw Error('This file is packed in a way that can’t be read here.');
    try {
      const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      return new Uint8Array(await new Response(stream).arrayBuffer());
    } catch { return inflate(data, entry.size); }
  }
  async text(name) {
    const data = await this.read(name);
    if (!data) return '';
    const kind = data[0] === 0xff && data[1] === 0xfe ? 'utf-16le' : data[0] === 0xfe && data[1] === 0xff ? 'utf-16be' : 'utf-8';
    return new TextDecoder(kind).decode(data);
  }
  async xml(name) { const text = await this.text(name); return text ? parseXml(text) : null; }
}

/* ---------- XML ---------- */
export function parseXml(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw Error('A part of this workbook is damaged.');
  return doc.documentElement;
}
/** Children with a name; "a/b" goes down one level at a time and takes the first of each. AlternateContent is looked through. */
export function kids(node, name) {
  const out = [];
  if (node) for (const child of node.children) {
    if (child.localName === 'AlternateContent') {
      const pick = [...child.children].find(c => c.localName === 'Choice') || child.firstElementChild;
      const found = kids(pick, name);
      out.push(...(found.length ? found : kids([...child.children].find(c => c.localName === 'Fallback'), name)));
    } else if (!name || child.localName === name) out.push(child);
  }
  return out;
}
export const kid = (node, path) => { for (const name of path.split('/')) { node = kids(node, name)[0]; if (!node) return null; } return node; };
export const attr = (node, name) => node?.getAttribute(name) ?? null;
export const numAttr = (node, name, other = null) => { const v = attr(node, name); return v === null || v === '' || !Number.isFinite(+v) ? other : +v; };
export const onAttr = (node, name, other = false) => { const v = attr(node, name); return v === null ? other : v === '1' || v === 'true' || v === 'on'; };
export const val = (node, path, name = 'val') => attr(kid(node, path), name);
const relAttr = (node, name) => { for (const a of node?.attributes || []) if (a.localName === name && a.name.includes(':')) return a.value; return null; };
export { relAttr };
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const plain = text => (text.includes('&') ? text.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) => hex ? String.fromCodePoint(parseInt(hex, 16)) : dec ? String.fromCodePoint(+dec) : ENT[name] ?? all) : text)
  .replace(/_x([0-9A-F]{4})_/gi, (_, hex) => { const c = parseInt(hex, 16); return c === 10 || c >= 32 ? String.fromCharCode(c) : c === 9 ? '\t' : ''; }).replace(/\r\n?/g, '\n');
function pathOf(from, target) {
  if (target.startsWith('/')) return target.slice(1);
  const parts = from.split('/').slice(0, -1);
  for (const part of target.split('/')) if (part === '..') parts.pop(); else if (part !== '.') parts.push(part);
  return parts.join('/');
}
export async function relations(zip, part) {
  const cut = part.lastIndexOf('/') + 1, out = new Map();
  const root = await zip.xml(part.slice(0, cut) + '_rels/' + part.slice(cut) + '.rels');
  for (const rel of kids(root, 'Relationship')) {
    const target = attr(rel, 'Target') || '', external = attr(rel, 'TargetMode') === 'External';
    out.set(attr(rel, 'Id'), { type: (attr(rel, 'Type') || '').split('/').pop(), target: external ? target : pathOf(part, target), external });
  }
  return out;
}

/* ---------- Addresses ---------- */
export function colNumber(letters) { let n = 0; for (const c of letters) n = n * 26 + (c.charCodeAt(0) & 31); return n; }
export function colName(n) { let s = ''; while (n > 0) { s = String.fromCharCode(65 + (n - 1) % 26) + s; n = Math.floor((n - 1) / 26); } return s; }
export const MAX_ROW = 1048576, MAX_COL = 16384;
/** "B2:D9", "A:C", "1:3" or "B2" as { r1, c1, r2, c2 }. */
export function range(text) {
  const [a, b = a] = String(text || '').replace(/\$/g, '').split(':');
  const one = /^([A-Z]{1,3})?(\d+)?$/i, m = one.exec(a), n = one.exec(b);
  if (!m || !n || !(m[1] || m[2])) return null;
  const c1 = m[1] ? colNumber(m[1].toUpperCase()) : 1, c2 = n[1] ? colNumber(n[1].toUpperCase()) : MAX_COL, r1 = m[2] ? +m[2] : 1, r2 = n[2] ? +n[2] : MAX_ROW;
  return { r1: Math.min(r1, r2), c1: Math.min(c1, c2), r2: Math.max(r1, r2), c2: Math.max(c1, c2) };
}
const ranges = text => String(text || '').trim().split(/\s+/).map(range).filter(Boolean);

/* ---------- Colors ---------- */
const INDEXED = '000000 FFFFFF FF0000 00FF00 0000FF FFFF00 FF00FF 00FFFF 000000 FFFFFF FF0000 00FF00 0000FF FFFF00 FF00FF 00FFFF 800000 008000 000080 808000 800080 008080 C0C0C0 808080 9999FF 993366 FFFFCC CCFFFF 660066 FF8080 0066CC CCCCFF 000080 FF00FF FFFF00 00FFFF 800080 800000 008080 0000FF 00CCFF CCFFFF CCFFCC FFFF99 99CCFF FF99CC CC99FF FFCC99 3366FF 33CCCC 99CC00 FFCC00 FF9900 FF6600 666699 969696 003366 339966 003300 333300 993300 993366 333399 333333'.split(' ');
const hex2 = n => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
export const rgbOf = hex => [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16));
export const hexOf = rgb => rgb.map(hex2).join('').toUpperCase();
export function toHsl([r, g, b]) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min, l = (max + min) / 2;
  if (!d) return [0, 0, l];
  const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, d / (1 - Math.abs(2 * l - 1)), l];
}
export function fromHsl([h, s, l]) {
  const f = n => { const k = (n + h * 12) % 12; return 255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))); };
  return [f(0), f(8), f(4)];
}
export function tinted(hex, tint) {
  if (!tint) return hex;
  const hsl = toHsl(rgbOf(hex));
  hsl[2] = tint < 0 ? hsl[2] * (1 + tint) : hsl[2] * (1 - tint) + tint;
  return hexOf(fromHsl(hsl));
}
const THEME = { dk1: '000000', lt1: 'FFFFFF', dk2: '44546A', lt2: 'E7E6E6', accent1: '4472C4', accent2: 'ED7D31', accent3: 'A5A5A5', accent4: 'FFC000', accent5: '5B9BD5', accent6: '70AD47', hlink: '0563C1', folHlink: '954F72' };
const ORDER = ['lt1', 'dk1', 'lt2', 'dk2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink'];
export async function readTheme(zip, part) {
  const theme = { colors: { ...THEME }, minor: 'Calibri', major: 'Calibri Light' };
  const root = part && await zip.xml(part).catch(() => null);
  for (const node of kids(kid(root, 'themeElements/clrScheme'))) {
    const c = node.firstElementChild, hex = attr(c, 'lastClr') || attr(c, 'val');
    if (/^[0-9a-f]{6}$/i.test(hex || '')) theme.colors[node.localName] = hex.toUpperCase();
  }
  theme.minor = val(root, 'themeElements/fontScheme/minorFont/latin', 'typeface') || theme.minor;
  theme.major = val(root, 'themeElements/fontScheme/majorFont/latin', 'typeface') || theme.major;
  theme.lines = kids(kid(root, 'themeElements/fmtScheme/lnStyleLst'), 'ln').map(n => numAttr(n, 'w', 6350) / 12700);
  return theme;
}

/* ---------- Styles ---------- */
const BUILTIN = { 0: 'General', 1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00', 5: '"$"#,##0_);\\("$"#,##0\\)', 6: '"$"#,##0_);[Red]\\("$"#,##0\\)', 7: '"$"#,##0.00_);\\("$"#,##0.00\\)', 8: '"$"#,##0.00_);[Red]\\("$"#,##0.00\\)',
  9: '0%', 10: '0.00%', 11: '0.00E+00', 12: '# ?/?', 13: '# ??/??', 14: 'SHORTDATE', 15: 'd-mmm-yy', 16: 'd-mmm', 17: 'mmm-yy', 18: 'h:mm AM/PM', 19: 'h:mm:ss AM/PM', 20: 'h:mm', 21: 'h:mm:ss', 22: 'SHORTDATE h:mm',
  37: '#,##0_);(#,##0)', 38: '#,##0_);[Red](#,##0)', 39: '#,##0.00_);(#,##0.00)', 40: '#,##0.00_);[Red](#,##0.00)',
  41: '_(* #,##0_);_(* \\(#,##0\\);_(* "-"_);_(@_)', 42: '_("$"* #,##0_);_("$"* \\(#,##0\\);_("$"* "-"_);_(@_)', 43: '_(* #,##0.00_);_(* \\(#,##0.00\\);_(* "-"??_);_(@_)', 44: '_("$"* #,##0.00_);_("$"* \\(#,##0.00\\);_("$"* "-"??_);_(@_)',
  45: 'mm:ss', 46: '[h]:mm:ss', 47: 'mm:ss.0', 48: '##0.0E+0', 49: '@' };
const flag = (node, name) => { const n = kid(node, name); return n ? onAttr(n, 'val', true) : undefined; };
function readStyles(root, theme) {
  const indexed = kids(kid(root, 'colors/indexedColors'), 'rgbColor').map(n => (attr(n, 'rgb') || '').slice(-6));
  const color = node => {
    if (!node || onAttr(node, 'auto')) return null;
    const tint = numAttr(node, 'tint', 0), rgb = attr(node, 'rgb'), t = numAttr(node, 'theme'), i = numAttr(node, 'indexed');
    if (rgb) return tinted(rgb.slice(-6).padStart(6, '0').toUpperCase(), tint);
    if (t !== null) return tinted(theme.colors[ORDER[t]] || '000000', tint);
    if (i !== null) return i >= 64 ? null : tinted((indexed[i] || INDEXED[i] || '000000').toUpperCase(), tint);
    return null;
  };
  const font = node => {
    const out = {}, name = val(node, 'name') || val(node, 'rFont'), scheme = val(node, 'scheme'), u = kid(node, 'u');
    if (name) out.name = name;
    if (scheme === 'minor' && !name) out.name = theme.minor;
    if (scheme === 'major' && !name) out.name = theme.major;
    const size = numAttr(kid(node, 'sz'), 'val'); if (size) out.size = size;
    for (const [key, tag] of [['bold', 'b'], ['italic', 'i'], ['strike', 'strike']]) { const v = flag(node, tag); if (v !== undefined) out[key] = v; }
    if (u) { const kind = attr(u, 'val') || 'single'; out.underline = kind === 'none' ? '' : /double/i.test(kind) ? 'double' : 'single'; }
    const c = kid(node, 'color'); if (c) out.color = color(c);
    const v = val(node, 'vertAlign'); if (v) out.vert = v;
    return out;
  };
  const fill = (node, dxf) => {
    const p = kid(node, 'patternFill'), g = kid(node, 'gradientFill');
    if (g) return { stops: kids(g, 'stop').map(s => [numAttr(s, 'position', 0), color(kid(s, 'color')) || 'FFFFFF']), angle: numAttr(g, 'degree', 0), path: attr(g, 'type') === 'path' };
    if (!p) return null;
    const kind = attr(p, 'patternType'), fg = color(kid(p, 'fgColor')), bg = color(kid(p, 'bgColor'));
    if (dxf) { const c = !kind || kind === 'solid' ? bg || fg : fg; return kind === 'none' ? null : c ? { color: c } : null; } // in conditional formats the background is the visible color
    if (!kind || kind === 'none') return null;
    if (kind === 'solid') return { color: fg || '000000' };
    return { color: bg || 'FFFFFF', pattern: kind, ink: fg || '000000' };
  };
  const border = node => {
    const out = {};
    for (const [side, names] of [['left', ['left', 'start']], ['right', ['right', 'end']], ['top', ['top']], ['bottom', ['bottom']], ['diagonal', ['diagonal']], ['horizontal', ['horizontal']], ['vertical', ['vertical']]]) {
      const n = names.map(name => kid(node, name)).find(Boolean), style = attr(n, 'style');
      if (style && style !== 'none') out[side] = { style, color: color(kid(n, 'color')) || '000000' };
    }
    if (out.diagonal) { out.up = onAttr(node, 'diagonalUp'); out.down = onAttr(node, 'diagonalDown'); }
    return out;
  };
  const codes = new Map(Object.entries(BUILTIN).map(([k, v]) => [+k, v]));
  for (const n of kids(kid(root, 'numFmts'), 'numFmt')) codes.set(numAttr(n, 'numFmtId'), attr(n, 'formatCode') || 'General');
  const align = node => node ? { h: attr(node, 'horizontal') || 'general', v: attr(node, 'vertical') || 'bottom', wrap: onAttr(node, 'wrapText'), shrink: onAttr(node, 'shrinkToFit'), indent: numAttr(node, 'indent', 0), turn: numAttr(node, 'textRotation', 0), order: numAttr(node, 'readingOrder', 0) } : { h: 'general', v: 'bottom', indent: 0, turn: 0, order: 0 };
  const plainFont = { name: theme.minor, size: 11, color: null };
  const fonts = kids(kid(root, 'fonts'), 'font').map(n => ({ ...plainFont, ...font(n) }));
  const fills = kids(kid(root, 'fills'), 'fill').map(n => fill(n)), borders = kids(kid(root, 'borders'), 'border').map(border);
  const xfs = kids(kid(root, 'cellXfs'), 'xf').map(n => ({
    font: fonts[numAttr(n, 'fontId', 0)] || fonts[0] || plainFont, fill: fills[numAttr(n, 'fillId', 0)] || null, border: borders[numAttr(n, 'borderId', 0)] || {},
    code: codes.get(numAttr(n, 'numFmtId', 0)) || 'General', align: align(kid(n, 'alignment'))
  }));
  if (!xfs.length) xfs.push({ font: fonts[0] || plainFont, fill: null, border: {}, code: 'General', align: align(null) });
  const dxf = n => {
    const f = kid(n, 'font'), b = kid(n, 'border'), nf = kid(n, 'numFmt');
    return { font: f ? font(f) : null, fill: fill(kid(n, 'fill'), true), border: b ? border(b) : null, code: nf ? attr(nf, 'formatCode') : null };
  };
  const dxfs = kids(kid(root, 'dxfs'), 'dxf').map(dxf);
  const tables = new Map(kids(kid(root, 'tableStyles'), 'tableStyle').map(n => [attr(n, 'name'), Object.fromEntries(kids(n, 'tableStyleElement').map(e => [attr(e, 'type'), { ...dxfs[numAttr(e, 'dxfId', -1)], size: numAttr(e, 'size', 1) }]))]));
  const normal = numAttr(kids(kid(root, 'cellStyles'), 'cellStyle').find(n => attr(n, 'builtinId') === '0'), 'xfId', 0);
  const base = kids(kid(root, 'cellStyleXfs'), 'xf')[normal];
  return { xfs, dxfs, dxf, tables, color, font, normal: fonts[numAttr(base, 'fontId', 0)] || fonts[0] || plainFont };
}

/* ---------- Strings and cells ---------- */
function richText(node, styles) {
  const runs = kids(node, 'r');
  if (!runs.length) return { text: plainNode(kid(node, 't')) };
  const parts = runs.map(r => ({ t: plainNode(kid(r, 't')), font: kid(r, 'rPr') ? styles.font(kid(r, 'rPr')) : null })).filter(p => p.t);
  return { text: parts.map(p => p.t).join(''), runs: parts.some(p => p.font) ? parts : undefined };
}
const plainNode = node => (node?.textContent || '').replace(/_x([0-9A-F]{4})_/gi, (_, hex) => { const c = parseInt(hex, 16); return c === 10 || c >= 32 ? String.fromCharCode(c) : ''; }).replace(/\r\n?/g, '\n');
const ATTR = /([\w:]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
function attrs(text) { const out = {}; for (const m of text.matchAll(ATTR)) out[m[1]] = m[2] ?? m[3]; return out; }
/** Large sheets have millions of cells, so the cells are read straight from the text instead of a full XML tree. */
async function readRows(text, strings, styles, sheet, pause) {
  const ROW = /<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g, CELL = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
  let r = 0, seen = 0;
  for (let m; (m = ROW.exec(text));) {
    const a = attrs(m[1]);
    r = +a.r || r + 1;
    const row = { ht: a.ht !== undefined ? +a.ht : null, hidden: a.hidden === '1' || a.hidden === 'true', style: a.customFormat === '1' || a.customFormat === 'true' ? +a.s || 0 : null, cells: new Map() };
    sheet.rows.set(r, row);
    if (!m[2]) continue;
    let c = 0;
    for (const cell of m[2].matchAll(CELL)) {
      const b = attrs(cell[1]), at = /^([A-Z]+)/.exec(b.r || '');
      c = at ? colNumber(at[1]) : c + 1;
      const out = { s: +b.s || 0 }, body = cell[2] || '';
      if (body) {
        const v = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(body), f = /<f\b([^>]*?)(?:\/>|>([\s\S]*?)<\/f>)/.exec(body);
        if (f) {
          const fa = attrs(f[1]);
          if (fa.t === 'shared' && fa.si !== undefined) { if (f[2]) sheet.shared.set(fa.si, { text: plain(f[2]), r, c }); out.shared = fa.si; }
          else if (f[2]) out.f = plain(f[2]);
        }
        if (b.t === 'inlineStr') { const is = /<is\b[^>]*>([\s\S]*)<\/is>/.exec(body); if (is) { const t = richText(parseXml('<is xmlns:xml="http://www.w3.org/XML/1998/namespace">' + is[1] + '</is>'), styles); out.v = t.text; if (t.runs) out.runs = t.runs; } }
        else if (v) {
          if (b.t === 's') { const t = strings[+v[1]]; if (t) { out.v = t.text; if (t.runs) out.runs = t.runs; } }
          else if (b.t === 'str') out.v = plain(v[1]);
          else if (b.t === 'b') out.v = v[1].trim() === '1' || v[1].trim() === 'true';
          else if (b.t === 'e') { out.v = plain(v[1]); out.error = true; }
          else if (b.t === 'd') { const d = Date.parse(v[1] + (/Z$/.test(v[1]) ? '' : /T/.test(v[1]) ? 'Z' : 'T00:00:00Z')); out.v = Number.isFinite(d) ? d / 864e5 + 25569 : plain(v[1]); }
          else if (v[1] !== '') out.v = +v[1];
        }
        if (out.v === '' && !out.f) delete out.v;
      }
      row.cells.set(c, out);
      if (++seen % 40000 === 0) await pause();
    }
  }
  return seen;
}

/* ---------- One sheet ---------- */
async function readSheet(zip, part, info, book, pause) {
  let text = await zip.text(part);
  const prefix = /<([a-z]\w*):worksheet\b/i.exec(text.slice(0, 4000))?.[1];
  if (prefix) text = text.replace(new RegExp('<(/?)' + prefix + ':', 'g'), '<$1');
  const from = text.search(/<sheetData\b/), close = text.lastIndexOf('</sheetData>');
  const data = from >= 0 && close > from ? text.slice(from, close) : '';
  const rest = data ? text.slice(0, from) + text.slice(close + 12) : text;
  text = '';
  const root = parseXml(rest), rels = await relations(zip, part);
  const sheet = { ...info, rows: new Map(), shared: new Map(), cols: [], merges: [], links: [], tables: [], cf: [], drawings: [], notes: new Set() };
  const view = kid(root, 'sheetViews/sheetView'), format = kid(root, 'sheetFormatPr');
  sheet.rtl = onAttr(view, 'rightToLeft'); sheet.zeros = onAttr(view, 'showZeros', true); sheet.showFormulas = onAttr(view, 'showFormulas');
  const pane = kid(view, 'pane'); sheet.frozen = pane && /^frozen/i.test(attr(pane, 'state') || '') ? numAttr(pane, 'ySplit', 0) : 0; sheet.filter = range(attr(kid(root, 'autoFilter'), 'ref'));
  sheet.defaultHeight = numAttr(format, 'defaultRowHeight', null); sheet.defaultCustom = onAttr(format, 'customHeight'); sheet.zeroHeight = onAttr(format, 'zeroHeight');
  sheet.defaultWidth = numAttr(format, 'defaultColWidth', null); sheet.baseWidth = numAttr(format, 'baseColWidth', 8);
  for (const c of kids(kid(root, 'cols'), 'col')) sheet.cols.push({ min: numAttr(c, 'min', 1), max: numAttr(c, 'max', 1), width: numAttr(c, 'width'), hidden: onAttr(c, 'hidden'), style: numAttr(c, 'style') });
  sheet.cellCount = data ? await readRows(data, book.strings, book.styles, sheet, pause) : 0;
  sheet.merges = kids(kid(root, 'mergeCells'), 'mergeCell').map(n => range(attr(n, 'ref'))).filter(Boolean);
  const m = kid(root, 'pageMargins'), setup = kid(root, 'pageSetup'), options = kid(root, 'printOptions');
  sheet.margins = Object.fromEntries([['left', .7], ['right', .7], ['top', .75], ['bottom', .75], ['header', .3], ['footer', .3]].map(([k, d]) => [k, numAttr(m, k, d) * 72]));
  sheet.setup = { paper: numAttr(setup, 'paperSize'), landscape: attr(setup, 'orientation') === 'landscape', orientation: attr(setup, 'orientation'), scale: numAttr(setup, 'scale', 100), fit: onAttr(kid(root, 'sheetPr/pageSetUpPr'), 'fitToPage'),
    wide: numAttr(setup, 'fitToWidth', 1), tall: numAttr(setup, 'fitToHeight', 1), across: attr(setup, 'pageOrder') === 'overThenDown', first: onAttr(setup, 'useFirstPageNumber') ? numAttr(setup, 'firstPageNumber') : null, gray: onAttr(setup, 'blackAndWhite'), errors: attr(setup, 'errors') };
  sheet.print = { grid: onAttr(options, 'gridLines'), headings: onAttr(options, 'headings'), centerX: onAttr(options, 'horizontalCentered'), centerY: onAttr(options, 'verticalCentered') };
  const breaks = name => kids(kid(root, name), 'brk').filter(n => onAttr(n, 'man', false) || !attr(n, 'pt')).map(n => numAttr(n, 'id', 0)).filter(Boolean);
  sheet.rowBreaks = breaks('rowBreaks'); sheet.colBreaks = breaks('colBreaks');
  const hf = kid(root, 'headerFooter');
  if (hf) sheet.hf = { ...Object.fromEntries(['oddHeader', 'oddFooter', 'evenHeader', 'evenFooter', 'firstHeader', 'firstFooter'].map(k => [k, kid(hf, k)?.textContent || ''])), even: onAttr(hf, 'differentOddEven'), first: onAttr(hf, 'differentFirst'), scale: onAttr(hf, 'scaleWithDoc', true), align: onAttr(hf, 'alignWithMargins', true) };
  for (const n of kids(kid(root, 'hyperlinks'), 'hyperlink')) { const rel = rels.get(relAttr(n, 'id')), at = range(attr(n, 'ref')); if (rel?.external && at && /^(https?|mailto):/i.test(rel.target)) sheet.links.push({ ...at, url: rel.target + (attr(n, 'location') ? '#' + attr(n, 'location') : '') }); }
  for (const n of kids(root, 'conditionalFormatting')) {
    const at = ranges(attr(n, 'sqref'));
    for (const rule of kids(n, 'cfRule')) sheet.cf.push(readRule(rule, at, book));
  }
  for (const n of [...root.getElementsByTagName('*')].filter(x => x.localName === 'conditionalFormatting' && x.namespaceURI?.includes('/2009/9/main'))) {
    const at = ranges(kids(n, 'sqref')[0]?.textContent);
    for (const rule of kids(n, 'cfRule')) if (['iconSet', 'expression', 'cellIs', 'containsText', 'beginsWith', 'endsWith', 'notContainsText'].includes(attr(rule, 'type'))) sheet.cf.push(readRule(rule, at, book));
  }
  sheet.cf.sort((a, b) => a.priority - b.priority);
  if ([...root.getElementsByTagName('*')].some(x => x.localName === 'sparklineGroup')) sheet.sparks = readSparks(root, book);
  for (const n of kids(kid(root, 'tableParts'), 'tablePart')) {
    const rel = rels.get(relAttr(n, 'id')), t = rel && await zip.xml(rel.target).catch(() => null), at = t && range(attr(t, 'ref'));
    if (!at) continue;
    const look = kid(t, 'tableStyleInfo'), name = attr(look, 'name');
    sheet.tables.push({ ...at, name: attr(t, 'displayName') || attr(t, 'name'), columns: kids(kid(t, 'tableColumns'), 'tableColumn').map(c => plain(attr(c, 'name') || '')), header: numAttr(t, 'headerRowCount', 1), total: numAttr(t, 'totalsRowCount', 0), rowStripes: onAttr(look, 'showRowStripes'), colStripes: onAttr(look, 'showColumnStripes'),
      firstCol: onAttr(look, 'showFirstColumn'), lastCol: onAttr(look, 'showLastColumn'), style: name ? book.styles.tables.get(name) || tableStyle(name, book.theme.colors) : null });
  }
  const art = rels.get(relAttr(kid(root, 'drawing'), 'id'));
  if (art) {
    const { readDrawing } = await import('./xlsx-drawing.js?v=stage-1-59z2');
    sheet.drawings = await readDrawing(zip, art.target, book, sheet).catch(error => { console.info('Drawings: ' + error.message); sheet.notes.add('drawing'); return []; });
  }
  if (kid(root, 'controls') || kid(root, 'oleObjects')) sheet.notes.add('control');
  if (kid(root, 'legacyDrawingHF')) sheet.notes.add('headerPicture');
  return sheet;
}
function readRule(node, at, book) {
  const type = attr(node, 'type'), rule = { type, at, priority: numAttr(node, 'priority', 1e9), stop: onAttr(node, 'stopIfTrue'), op: attr(node, 'operator'), text: attr(node, 'text'), formulas: kids(node).filter(n => n.localName === 'formula' || n.localName === 'f').map(n => n.textContent) };
  const own = kid(node, 'dxf'); // newer rules carry their look with them
  rule.look = own ? book.styles.dxf(own) : book.styles.dxfs[numAttr(node, 'dxfId', -1)] || null;
  const marks = parent => kids(parent, 'cfvo').map(n => ({ type: attr(n, 'type'), val: attr(n, 'val') ?? kid(n, 'f')?.textContent ?? null, gte: onAttr(n, 'gte', true) }));
  if (type === 'colorScale') { const n = kid(node, 'colorScale'); rule.marks = marks(n); rule.colors = kids(n, 'color').map(c => book.styles.color(c) || 'FFFFFF'); }
  if (type === 'dataBar') { const n = kid(node, 'dataBar'); rule.marks = marks(n); rule.color = book.styles.color(kid(n, 'color')) || '638EC6'; rule.value = onAttr(n, 'showValue', true); rule.least = numAttr(n, 'minLength', 10); rule.most = numAttr(n, 'maxLength', 90);
    const id = [...node.getElementsByTagName('*')].find(x => x.localName === 'id' && /\{/.test(x.textContent))?.textContent.trim(); // newer settings stand in a second rule at the end of the sheet
    const more = id && [...node.ownerDocument.documentElement.getElementsByTagName('*')].find(x => x.localName === 'cfRule' && attr(x, 'id') === id), bar = more && [...more.children].find(x => x.localName === 'dataBar');
    if (bar) { rule.solid = attr(bar, 'gradient') === '0'; rule.axis = attr(bar, 'axisPosition') !== 'none'; rule.least = numAttr(bar, 'minLength', 10); rule.most = numAttr(bar, 'maxLength', 90); rule.negative = onAttr(bar, 'negativeBarColorSameAsPositive') ? rule.color : book.styles.color([...bar.children].find(x => x.localName === 'negativeFillColor')) || 'FF0000'; } }
  if (type === 'iconSet') { const n = kid(node, 'iconSet'); rule.marks = marks(n); rule.set = attr(n, 'iconSet') || '3TrafficLights1'; rule.value = onAttr(n, 'showValue', true); rule.reverse = onAttr(n, 'reverse'); }
  if (type === 'top10') { rule.rank = numAttr(node, 'rank', 10); rule.percent = onAttr(node, 'percent'); rule.bottom = onAttr(node, 'bottom'); }
  if (type === 'aboveAverage') { rule.above = onAttr(node, 'aboveAverage', true); rule.equal = onAttr(node, 'equalAverage'); rule.dev = numAttr(node, 'stdDev', 0); }
  if (type === 'timePeriod') rule.period = attr(node, 'timePeriod');
  return rule;
}
function readSparks(root, book) {
  const out = [];
  for (const group of [...root.getElementsByTagName('*')].filter(x => x.localName === 'sparklineGroup')) {
    const color = name => book.styles.color(kid(group, name));
    for (const s of kids(kid(group, 'sparklines'), 'sparkline')) {
      const at = range(kid(s, 'sqref')?.textContent), from = kid(s, 'f')?.textContent;
      if (at && from) out.push({ r: at.r1, c: at.c1, from, type: attr(group, 'type') || 'line', color: color('colorSeries') || '376092', negative: onAttr(group, 'negative') ? color('colorNegative') : null, high: onAttr(group, 'high') ? color('colorHigh') : null, low: onAttr(group, 'low') ? color('colorLow') : null, last: onAttr(group, 'last') ? color('colorLast') : null, first: onAttr(group, 'first') ? color('colorFirst') : null, markers: onAttr(group, 'markers') ? color('colorMarkers') : null, weight: numAttr(group, 'lineWeight', .75) });
    }
  }
  return out;
}

/* ---------- The workbook ---------- */
/** What a file really is, from its first bytes. */
export function fileKind(bytes) {
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) return 'zip';
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0) {
    const mark = [...'EncryptedPackage'].flatMap(c => [c.charCodeAt(0), 0]);
    search: for (let i = 512; i < bytes.length - 40; i += 2) { if (bytes[i] !== 69) continue; for (let k = 0; k < mark.length; k++) if (bytes[i + k] !== mark[k]) continue search; return 'locked'; }
    return 'old';
  }
  if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) return 'pdf';
  return 'text';
}
export async function openWorkbook(bytes, { pause = async () => {}, say = () => {} } = {}) {
  const zip = new Zip(bytes);
  const top = await relations(zip, 'x').then(async () => { const map = new Map(); const root = await zip.xml('_rels/.rels'); for (const rel of kids(root, 'Relationship')) map.set((attr(rel, 'Type') || '').split('/').pop(), (attr(rel, 'Target') || '').replace(/^\//, '')); return map; });
  const main = top.get('officeDocument') || 'xl/workbook.xml';
  if (/\.bin$/i.test(main)) throw Error('This is an .xlsb file. Open it in Excel, choose Save As, pick “Excel Workbook (.xlsx)” and try again.');
  const root = zip.has(main) && await zip.xml(main);
  if (!root || root.localName !== 'workbook') throw Error('This is not an Excel workbook.');
  const rels = await relations(zip, main), partOf = type => [...rels.values()].find(rel => rel.type === type)?.target;
  const book = { sheets: [], names: new Map(), date1904: onAttr(kid(root, 'workbookPr'), 'date1904'), recalc: onAttr(kid(root, 'calcPr'), 'fullCalcOnLoad') };
  book.theme = await readTheme(zip, partOf('theme'));
  const styleRoot = partOf('styles') && await zip.xml(partOf('styles'));
  book.styles = readStyles(styleRoot, book.theme);
  const table = partOf('sharedStrings') && await zip.xml(partOf('sharedStrings'));
  book.strings = [];
  if (table) for (const node of table.children) { if (node.localName === 'si') book.strings.push(richText(node, book.styles)); if (book.strings.length % 20000 === 19999) await pause(); }
  const list = kids(kid(root, 'sheets'), 'sheet').map(n => ({ name: plain(attr(n, 'name') || 'Sheet'), state: attr(n, 'state') || 'visible', rel: rels.get(relAttr(n, 'id')) }));
  for (const n of kids(kid(root, 'definedNames'), 'definedName')) {
    const name = attr(n, 'name'), local = numAttr(n, 'localSheetId');
    if (local !== null && list[local] && /^_xlnm\.Print_(Area|Titles)$/i.test(name)) (list[local].defined ||= {})[/Area/i.test(name) ? 'area' : 'titles'] = n.textContent;
    else book.names.set((local === null ? '' : list[local]?.name + '!') + name.toUpperCase(), n.textContent);
  }
  for (const [i, info] of list.entries()) {
    say('Reading “' + info.name + '”…', i, list.length);
    await pause();
    if (info.rel?.type === 'worksheet') book.sheets.push(await readSheet(zip, info.rel.target, { name: info.name, state: info.state, defined: info.defined }, book, pause));
    else if (info.rel?.type === 'chartsheet') {
      const { readDrawing } = await import('./xlsx-drawing.js?v=stage-1-59z2'), page = await zip.xml(info.rel.target), inner = await relations(zip, info.rel.target), art = inner.get(relAttr(kid(page, 'drawing'), 'id'));
      const setup = kid(page, 'pageSetup');
      const sheet = { name: info.name, state: info.state, chartSheet: true, rows: new Map(), shared: new Map(), cols: [], merges: [], links: [], tables: [], cf: [], notes: new Set(), rowBreaks: [], colBreaks: [], print: {}, zeros: true, cellCount: 0,
        margins: { left: 36, right: 36, top: 36, bottom: 36, header: 20, footer: 20 }, setup: { paper: numAttr(setup, 'paperSize'), landscape: attr(setup, 'orientation') !== 'portrait', orientation: 'landscape', scale: 100, fit: false, wide: 1, tall: 1 } };
      sheet.drawings = art ? await readDrawing(zip, art.target, book, sheet).catch(() => []) : [];
      book.sheets.push(sheet);
    }
  }
  book.strings = null;
  if (!book.sheets.length) throw Error('No sheets were found in this workbook.');
  return book;
}
/** The parts of "Sheet1!$A$1:$C$9,Sheet1!$E$1:$F$9". */
export function areas(text) {
  const out = [];
  for (const m of String(text || '').matchAll(/(?:'(?:[^']|'')*'|[^,!]*)!(\$?[A-Z]*\$?\d*(?::\$?[A-Z]*\$?\d*)?)/gi)) { const at = range(m[1]); if (at) out.push(at); }
  return out;
}

/* ---------- CSV ---------- */
export function decodeText(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { /* an older encoding */ }
  // Arabic Windows files are mostly high bytes in a row; Western ones have single accented letters.
  let high = 0, pairs = 0;
  for (let i = 1; i < Math.min(bytes.length, 200000); i++) if (bytes[i] > 0xbf) { high++; if (bytes[i - 1] > 0xbf) pairs++; }
  return new TextDecoder(pairs > high * .5 ? 'windows-1256' : 'windows-1252').decode(bytes);
}
export function parseCsv(text) {
  text = text.replace(/^\uFEFF/, '');
  let forced = /^sep=(.)\r?\n/i.exec(text);
  if (forced) text = text.slice(forced[0].length);
  // The separator that cuts the first lines into the same number of pieces, more than one.
  const cut = (sep, limit) => {
    const rows = []; let row = [], cell = '', quoted = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (quoted) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += c; }
      else if (c === '"' && cell === '') quoted = true;
      else if (c === sep) { row.push(cell); cell = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; if (rows.length >= limit) return rows; }
      else cell += c;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows;
  };
  let best = ',', score = -1;
  if (forced) best = forced[1];
  else for (const sep of [',', ';', '\t', '|']) {
    const counts = cut(sep, 30).filter(r => r.length > 1 || r[0] !== '').map(r => r.length), most = Math.max(0, ...counts);
    const same = counts.filter(n => n === most).length, s = most > 1 ? same / counts.length * 10 + Math.min(most, 40) / 40 : 0;
    if (s > score) { score = s; best = sep; }
  }
  const rows = cut(best, Infinity);
  while (rows.length && rows[rows.length - 1].every(c => c.trim() === '')) rows.pop();
  return rows;
}
const NUMBER = /^\s*[-+(]?\s*(?:[A-Z]{3}|[$€£¥])?\s*[-+]?(?:\d{1,3}(?:\.\d{3})+,\d+|\d+,\d{1,2}|(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)\s*(?:%|[A-Z]{3}|[$€£¥])?\s*\)?\s*$/;
export function csvWorkbook(text, name) {
  const rows = parseCsv(text);
  if (!rows.length) throw Error('This file is empty.');
  const theme = { colors: { ...THEME }, minor: 'Calibri', major: 'Calibri' }, font = { name: 'Calibri', size: 11, color: null }, line = { style: 'thin', color: 'D0D5D9' }, border = { left: line, right: line, top: line, bottom: line };
  const numeric = v => NUMBER.test(v) && !/^\s*0\d/.test(v);
  const head = rows.length > 1 && rows[0].length > 1 && rows[0].every(v => !numeric(v)) && rows[0].filter(v => v.trim()).length > rows[0].length / 2;
  const align = { h: 'left', v: 'top', indent: 0, turn: 0, order: 0, wrap: true };
  const xfs = [{ font, fill: null, border, code: '@', align }, { font, fill: null, border, code: '@', align: { ...align, h: 'right' } }, { font: { ...font, bold: true }, fill: { color: 'E7EEF0' }, border, code: '@', align }, { font: { ...font, bold: true }, fill: { color: 'E7EEF0' }, border, code: '@', align: { ...align, h: 'right' } }];
  const width = rows.reduce((n, r) => Math.max(n, r.length), 0);
  const sheet = { name, state: 'visible', csv: true, rows: new Map(), shared: new Map(), cols: [], merges: [], links: [], tables: [], cf: [], drawings: [], notes: new Set(), rowBreaks: [], colBreaks: [], print: {}, zeros: true, defaultHeight: 15, defaultWidth: null, baseWidth: 8, cellCount: rows.length * width,
    margins: { left: 36, right: 36, top: 40, bottom: 40, header: 20, footer: 20 }, setup: { paper: null, landscape: false, scale: 100, fit: false, wide: 1, tall: 1 }, defined: head ? { titles: 'x!$1:$1' } : {} };
  const numbers = Array(width).fill(0), filled = Array(width).fill(0), longest = Array(width).fill(1);
  rows.forEach((row, i) => row.forEach((v, c) => {
    if (i || !head) { if (v.trim()) filled[c]++; if (numeric(v)) numbers[c]++; }
    for (const part of v.split('\n')) longest[c] = Math.max(longest[c], part.length * (i || !head ? 1 : 1.1));
  }));
  rows.forEach((row, i) => {
    const cells = new Map();
    for (let c = 0; c < width; c++) { const v = row[c] ?? '', right = numbers[c] > filled[c] * .7; cells.set(c + 1, { s: (i || !head ? 0 : 2) + (right && (!i && head || numeric(v)) ? 1 : 0), ...(v === '' ? {} : { v }) }); }
    sheet.rows.set(i + 1, { ht: null, hidden: false, style: null, cells });
  });
  longest.forEach((n, c) => sheet.cols.push({ min: c + 1, max: c + 1, width: Math.min(46, Math.max(5, n * 1.08 + 1.5)), hidden: false, style: null }));
  return { sheets: [sheet], names: new Map(), date1904: false, theme, styles: { xfs, dxfs: [], normal: font }, csv: true };
}
