// Word to PDF: opens a .docx file (a ZIP with XML inside) and turns it into plain lists of paragraphs, tables and pictures.
// Own code, no library: nothing here leaves the browser. Sizes are in points.
import { Zip, attr, kid, kids, numAttr, onAttr, relAttr, relations, readTheme, val } from './xlsx-open.js?v=stage-1-59z3';
import { artReader } from './xlsx-drawing.js?v=stage-1-59z3';
import { vmlReader } from './docx-vml.js?v=stage-1-59z3';

const TW = 20; // twentieths of a point
const tw = (node, name, other = null) => { // "240", or newer files "12pt", "1.5in"
  const v = attr(node, name); if (v === null) return other;
  const m = /^(-?[\d.]+)(pt|in|cm|mm|pc|pi)?$/.exec(v.trim()); if (!m) return other;
  return m[2] ? m[1] * { pt: 1, in: 72, cm: 72 / 2.54, mm: 72 / 25.4, pc: 12, pi: 12 }[m[2]] : m[1] / TW;
};
const flag = (node, name) => { const n = kid(node, name); if (!n) return undefined; const v = attr(n, 'val') ?? attr(n, 'w:val'); return v === null ? true : !/^(0|false|off|none)$/.test(v); };
// Word writes its attributes with a prefix (w:val). Reading by local name keeps this independent of the prefix.
const strip = root => { // gives every attribute a second, plain name
  const walk = node => { for (const a of [...node.attributes]) if (a.name.includes(':') && a.prefix !== 'xmlns' && a.prefix !== 'r' && a.prefix !== 'xml' && !node.hasAttribute(a.localName)) node.setAttribute(a.localName, a.value); for (const c of node.children) walk(c); };
  if (root) walk(root); return root;
};
const load = async (zip, part) => strip(await zip.xml(part).catch(() => null));

const HIGHLIGHT = { yellow: 'FFFF00', green: '00FF00', cyan: '00FFFF', magenta: 'FF00FF', blue: '0000FF', red: 'FF0000', darkBlue: '000080', darkCyan: '008080', darkGreen: '008000', darkMagenta: '800080', darkRed: '800000', darkYellow: '808000', darkGray: '808080', lightGray: 'C0C0C0', black: '000000', white: 'FFFFFF' };
const hexOk = v => /^[0-9a-f]{6}$/i.test(v || '') ? v.toUpperCase() : null;
const mix = (a, b, k) => [0, 2, 4].map(i => Math.round(parseInt(a.slice(i, i + 2), 16) * k + parseInt(b.slice(i, i + 2), 16) * (1 - k)).toString(16).padStart(2, '0')).join('').toUpperCase();
const dark = hex => { const [r, g, b] = [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16)); return .299 * r + .587 * g + .114 * b < 61; };

/* ---------- Look of letters and paragraphs, as written in the file ---------- */
function reader(theme) {
  const slot = name => ({ dark1: 'dk1', light1: 'lt1', dark2: 'dk2', light2: 'lt2', text1: 'dk1', background1: 'lt1', text2: 'dk2', background2: 'lt2', hyperlink: 'hlink', followedHyperlink: 'folHlink' })[name] || name;
  const color = (node, name = 'val', key = 'themeColor', tint = 'themeTint', shade = 'themeShade') => {
    const v = attr(node, name), t = attr(node, key), base = t && theme.colors[slot(t)];
    if (base) { const s = attr(node, shade), l = attr(node, tint); return s ? hsl(base, x => x * parseInt(s, 16) / 255) : l ? hsl(base, x => x * parseInt(l, 16) / 255 + 1 - parseInt(l, 16) / 255) : hexOk(v) || base; }
    return hexOk(v);
  };
  /** Changes the lightness only, as Word does for tints and shades. */
  const hsl = (hex, change) => {
    const [r, g, b] = [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16) / 255), max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
    const s = d ? d / (1 - Math.abs(2 * l - 1)) : 0, h = !d ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4, L = Math.max(0, Math.min(1, change(l)));
    return [0, 8, 4].map(n => { const k = (n + h * 2) % 12; return Math.round(255 * (L - s * Math.min(L, 1 - L) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0'); }).join('').toUpperCase();
  };
  const shade = node => {
    if (!node) return undefined;
    const kind = attr(node, 'val') || 'clear', fill = color(node, 'fill', 'themeFill', 'themeFillTint', 'themeFillShade'), ink = color(node, 'color') || '000000';
    if (kind === 'nil') return null; if (kind === 'solid') return ink;
    const p = /^pct(\d+)$/.exec(kind); if (p) return mix(ink, fill || 'FFFFFF', p[1] / 100);
    return fill || (kind === 'clear' ? null : mix(ink, 'FFFFFF', .3));
  };
  const line = node => {
    if (!node) return undefined; const kind = attr(node, 'val') || 'none';
    if (kind === 'nil' || kind === 'none') return { none: true, nil: kind === 'nil' };
    return { kind, width: Math.max(.25, Math.min(kind === 'single' ? 31 : 12, numAttr(node, 'sz', 4) / 8)), color: color(node, 'color'), space: numAttr(node, 'space', 0) };
  };
  const lines = (node, names = ['top', 'left', 'bottom', 'right', 'between', 'insideH', 'insideV', 'tl2br', 'tr2bl']) => {
    if (!node) return undefined; const out = {};
    for (const n of names) { const l = line(kid(node, n) || (n === 'left' ? kid(node, 'start') : n === 'right' ? kid(node, 'end') : null)); if (l) out[n] = l; }
    return out;
  };
  const fontName = (node, plain, key) => { const t = attr(node, key); if (t) { const major = t.startsWith('major'); return /Bidi$/.test(t) ? (major ? theme.majorCs : theme.minorCs) || 'Times New Roman' : major ? theme.major : theme.minor; } return attr(node, plain) || undefined; };
  function run(node) {
    if (!node) return {};
    const out = {}, put = (k, v) => { if (v !== undefined && v !== null) out[k] = v; };
    for (const n of node.children) {
      const v = attr(n, 'val');
      switch (n.localName) {
        case 'rFonts': put('name', fontName(n, 'ascii', 'asciiTheme') || fontName(n, 'hAnsi', 'hAnsiTheme')); put('csName', fontName(n, 'cs', 'cstheme')); if (attr(n, 'cstheme') || attr(n, 'cs')) out.csTheme = !!attr(n, 'cstheme'); put('hint', attr(n, 'hint')); break;
        case 'sz': put('size', numAttr(n, 'val', 20) / 2); break; case 'szCs': put('csSize', numAttr(n, 'val', 20) / 2); break;
        case 'b': case 'i': case 'bCs': case 'iCs': case 'caps': case 'smallCaps': case 'strike': case 'dstrike': case 'vanish': case 'rtl': case 'cs': case 'outline': case 'shadow': case 'emboss': case 'imprint': case 'webHidden': out[n.localName] = v === null || !/^(0|false|off)$/.test(v); break;
        case 'u': out.u = v === 'none' ? '' : v || 'single'; out.uColor = color(n, 'color'); break;
        case 'color': out.color = v === 'auto' && !attr(n, 'themeColor') ? 'auto' : color(n) || 'auto'; break;
        case 'highlight': out.highlight = v === 'none' ? null : HIGHLIGHT[v] || null; break;
        case 'shd': out.shade = shade(n); break; case 'bdr': out.box = line(n); break;
        case 'vertAlign': out.vert = v; break; case 'position': out.rise = numAttr(n, 'val', 0) / 2; break;
        case 'spacing': out.gap = tw(n, 'val', 0); break; case 'w': out.wide = numAttr(n, 'val', 100) / 100; break; case 'kern': out.kern = numAttr(n, 'val', 0) / 2; break;
        case 'rStyle': out.style = v; break;
        case 'ligatures': out.liga = /standard|all/i.test(v || ''); break;
        case 'textOutline': { const c = kid(n, 'solidFill'); out.edge = c && color(kids(c)[0]) ? { color: color(kids(c)[0]), width: Math.max(.25, numAttr(n, 'w', 9525) / 12700) } : null; break; }
      }
    }
    return out;
  }
  function para(node) {
    if (!node) return {};
    const out = {};
    for (const n of node.children) {
      const v = attr(n, 'val');
      switch (n.localName) {
        case 'pStyle': out.style = v; break; case 'jc': out.align = v; break; case 'textAlignment': out.lineAlign = v; break;
        case 'ind': {
          const l = tw(n, 'start') ?? tw(n, 'left'), r = tw(n, 'end') ?? tw(n, 'right'), h = tw(n, 'hanging'), f = tw(n, 'firstLine');
          if (l !== null) out.left = l; if (r !== null) out.right = r; if (h !== null) out.first = -h; else if (f !== null) out.first = f;
          if (attr(n, 'leftChars') || attr(n, 'startChars')) { if (l === null) out.left = numAttr(n, 'leftChars', 0) / 100 * 10.5; }
          break;
        }
        case 'spacing': {
          const b = tw(n, 'before'), a = tw(n, 'after'), l = attr(n, 'line');
          if (b !== null) { out.before = b; out.beforeAuto = false; } if (a !== null) { out.after = a; out.afterAuto = false; }
          if (attr(n, 'beforeAutospacing') !== null) out.beforeAuto = onAttr(n, 'beforeAutospacing'); if (attr(n, 'afterAutospacing') !== null) out.afterAuto = onAttr(n, 'afterAutospacing');
          if (l !== null) { out.rule = attr(n, 'lineRule') || 'auto'; out.line = out.rule === 'auto' ? numAttr(n, 'line', 240) / 240 : Math.abs(tw(n, 'line', 12)); }
          break;
        }
        case 'contextualSpacing': case 'keepNext': case 'keepLines': case 'pageBreakBefore': case 'widowControl': case 'bidi': case 'suppressLineNumbers': case 'snapToGrid': out[n.localName] = v === null || !/^(0|false|off)$/.test(v); break;
        case 'outlineLvl': out.outline = numAttr(n, 'val', 9); break;
        case 'numPr': { const id = kid(n, 'numId'), l = kid(n, 'ilvl'); out.num = { id: id ? attr(id, 'val') : undefined, level: l ? numAttr(l, 'val', 0) : undefined }; break; }
        case 'tabs': out.tabs = kids(n, 'tab').map(t => ({ at: tw(t, 'pos', 0), kind: attr(t, 'val') || 'left', lead: attr(t, 'leader') })); break;
        case 'pBdr': out.lines = lines(n, ['top', 'left', 'bottom', 'right', 'between', 'bar']); break; case 'shd': out.shade = shade(n); break;
        case 'framePr': out.frame = { drop: attr(n, 'dropCap'), lines: numAttr(n, 'lines', 1), w: tw(n, 'w'), h: tw(n, 'h'), hRule: attr(n, 'hRule'), hSpace: tw(n, 'hSpace', 0), vSpace: tw(n, 'vSpace', 0), wrap: attr(n, 'wrap'), hAnchor: attr(n, 'hAnchor') || 'text', vAnchor: attr(n, 'vAnchor') || 'text', x: tw(n, 'x', 0), y: tw(n, 'y', 0), xAlign: attr(n, 'xAlign'), yAlign: attr(n, 'yAlign') }; break;
      }
    }
    return out;
  }
  const margins = node => { if (!node) return undefined; const out = {}; for (const [k, ...names] of [['top', 'top'], ['bottom', 'bottom'], ['left', 'left', 'start'], ['right', 'right', 'end']]) { const n = names.map(x => kid(node, x)).find(Boolean); if (n) out[k] = attr(n, 'type') === 'dxa' || !attr(n, 'type') ? tw(n, 'w', 0) : 0; } return out; };
  const size = node => { if (!node) return undefined; const t = attr(node, 'type') || 'dxa', w = attr(node, 'w') || '0'; if (t === 'auto' || t === 'nil') return null; if (t === 'pct' || w.endsWith('%')) return { pct: w.endsWith('%') ? parseFloat(w) / 100 : w / 5000 }; return { w: tw(node, 'w', 0) }; };
  const drop = o => { for (const k of Object.keys(o)) if (o[k] === undefined) delete o[k]; return o; };
  const table = node => node ? drop({ style: val(node, 'tblStyle') || undefined, width: size(kid(node, 'tblW')), align: val(node, 'jc') || undefined, indent: kid(node, 'tblInd') ? tw(kid(node, 'tblInd'), 'w', 0) : undefined, lines: lines(kid(node, 'tblBorders')), shade: shade(kid(node, 'shd')), fixed: kid(node, 'tblLayout') ? attr(kid(node, 'tblLayout'), 'type') === 'fixed' : undefined, pad: margins(kid(node, 'tblCellMar')), spacing: kid(node, 'tblCellSpacing') ? tw(kid(node, 'tblCellSpacing'), 'w', 0) : undefined, bidi: flag(node, 'bidiVisual'),
    rowBand: numAttr(kid(node, 'tblStyleRowBandSize'), 'val', undefined), colBand: numAttr(kid(node, 'tblStyleColBandSize'), 'val', undefined), look: kid(node, 'tblLook') ? lookOf(kid(node, 'tblLook')) : undefined, float: kid(node, 'tblpPr') ? floatOf(kid(node, 'tblpPr')) : undefined }) : {};
  const lookOf = n => { const v = parseInt(attr(n, 'val') || '04A0', 16), on = (name, bit) => attr(n, name) !== null ? onAttr(n, name) : !!(v & bit); return { firstRow: on('firstRow', 0x20), lastRow: on('lastRow', 0x40), firstCol: on('firstColumn', 0x80), lastCol: on('lastColumn', 0x100), noRow: on('noHBand', 0x200), noCol: on('noVBand', 0x400) }; };
  const floatOf = n => ({ left: tw(n, 'leftFromText', 0), right: tw(n, 'rightFromText', 0), top: tw(n, 'topFromText', 0), bottom: tw(n, 'bottomFromText', 0), vAnchor: attr(n, 'vertAnchor') || 'margin', hAnchor: attr(n, 'horzAnchor') || 'text', x: tw(n, 'tblpX', 0), y: tw(n, 'tblpY', 0), xAlign: attr(n, 'tblpXSpec'), yAlign: attr(n, 'tblpYSpec') });
  const row = node => node ? drop({ height: kid(node, 'trHeight') ? { h: tw(kid(node, 'trHeight'), 'val', 0), rule: attr(kid(node, 'trHeight'), 'hRule') || 'atLeast' } : undefined, whole: flag(node, 'cantSplit'), header: flag(node, 'tblHeader'), before: numAttr(kid(node, 'gridBefore'), 'val', 0), after: numAttr(kid(node, 'gridAfter'), 'val', 0), align: val(node, 'jc') || undefined, hidden: flag(node, 'hidden') }) : {};
  const cell = node => node ? drop({ width: size(kid(node, 'tcW')), span: numAttr(kid(node, 'gridSpan'), 'val', undefined), merge: kid(node, 'vMerge') ? attr(kid(node, 'vMerge'), 'val') || 'continue' : undefined, lines: lines(kid(node, 'tcBorders')), shade: shade(kid(node, 'shd')), pad: margins(kid(node, 'tcMar')), align: val(node, 'vAlign') || undefined, turn: val(node, 'textDirection') || undefined, noWrap: flag(node, 'noWrap') }) : {};
  return { run, para, table, row, cell, color, shade, line, lines };
}

const TOGGLES = ['b', 'i', 'bCs', 'iCs', 'caps', 'smallCaps', 'strike', 'dstrike', 'vanish', 'outline', 'shadow', 'emboss', 'imprint'];
const over = (a, b) => { for (const k in b) if (k !== 'style') a[k] = b[k]; return a; };
/** Later tabs replace earlier ones at the same place; "clear" takes one away. */
const joinTabs = (a, b) => { const all = new Map((a || []).map(t => [Math.round(t.at * 20), t])); for (const t of b) if (t.kind === 'clear') all.delete(Math.round(t.at * 20)); else all.set(Math.round(t.at * 20), t); return [...all.values()].sort((x, y) => x.at - y.at); };
const overPara = (a, b) => { const tabs = b.tabs ? joinTabs(a.tabs, b.tabs) : a.tabs, num = b.num ? { ...a.num, ...drop(b.num) } : a.num; over(a, b); if (tabs) a.tabs = tabs; if (num) a.num = num; return a; };
const drop = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

/* ---------- Styles ---------- */
function readStyles(root, read) {
  const all = new Map(), base = {}, defaults = { run: read.run(kid(root, 'docDefaults/rPrDefault/rPr')), para: read.para(kid(root, 'docDefaults/pPrDefault/pPr')) };
  for (const n of kids(root, 'style')) {
    const id = attr(n, 'styleId'), type = attr(n, 'type') || 'paragraph', one = { id, type, name: (val(n, 'name') || id || '').toLowerCase(), base: val(n, 'basedOn'), run: read.run(kid(n, 'rPr')), para: read.para(kid(n, 'pPr')) };
    if (type === 'table') {
      Object.assign(one, { table: read.table(kid(n, 'tblPr')), row: read.row(kid(n, 'trPr')), cell: read.cell(kid(n, 'tcPr')), parts: {} });
      for (const p of kids(n, 'tblStylePr')) one.parts[attr(p, 'type')] = { run: read.run(kid(p, 'rPr')), para: read.para(kid(p, 'pPr')), table: read.table(kid(p, 'tblPr')), cell: read.cell(kid(p, 'tcPr')) };
    }
    all.set(id, one); if (onAttr(n, 'default')) base[type] = one;
  }
  const chains = new Map();
  /** A style with everything it is based on, oldest first. */
  const chain = id => {
    if (chains.has(id)) return chains.get(id);
    const out = [], seen = new Set(); for (let s = all.get(id); s && !seen.has(s.id); s = all.get(s.base)) { seen.add(s.id); out.unshift(s); }
    chains.set(id, out); return out;
  };
  return { all, base, defaults, chain };
}

/* ---------- Lists ---------- */
const ROMAN = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
const roman = n => { let s = ''; if (n > 0 && n < 32768) for (const [v, t] of ROMAN) while (n >= v) { s += t; n -= v; } return s; };
const letters = n => n < 1 ? '' : String.fromCharCode(97 + (n - 1) % 26).repeat(Math.floor((n - 1) / 26) + 1);
const ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' '), TENS = ' ten twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
const words = n => n < 20 ? ONES[n] : n < 100 ? TENS[Math.floor(n / 10)] + (n % 10 ? '-' + ONES[n % 10] : '') : n < 1000 ? ONES[Math.floor(n / 100)] + ' hundred' + (n % 100 ? ' ' + words(n % 100) : '') : String(n);
const nth = t => t.replace(/(one|two|three|five|eight|nine|twelve|y)$/, m => ({ one: 'first', two: 'second', three: 'third', five: 'fifth', eight: 'eighth', nine: 'ninth', twelve: 'twelfth', y: 'ieth' })[m]).replace(/([^dthrs]|four|six|seven|ten|teen|eleven|hundred)$/, m => /(st|nd|rd|th)$/.test(t) ? m : m + 'th');
const first = t => t.charAt(0).toUpperCase() + t.slice(1);
const ABJAD = 'أبجدهوزحطيكلمنسعفصقرشتثخذضظغ', ALIF = 'أبتثجحخدذرزسشصضطظعغفقكلمنهوي';
export function countAs(n, kind) {
  switch (kind) {
    case 'upperRoman': return roman(n).toUpperCase(); case 'lowerRoman': return roman(n); case 'upperLetter': return letters(n).toUpperCase(); case 'lowerLetter': return letters(n);
    case 'decimalZero': return String(n).padStart(2, '0'); case 'ordinal': return n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
    case 'cardinalText': return first(words(n)); case 'ordinalText': return first(nth(words(n))); case 'none': return ''; case 'numberInDash': return '- ' + n + ' -';
    case 'arabicAbjad': return ABJAD[(n - 1) % ABJAD.length] || ''; case 'arabicAlpha': return ALIF[(n - 1) % ALIF.length] || ''; case 'hindiNumbers': return String(n).replace(/\d/g, d => String.fromCharCode(0x660 + +d));
    case 'chicago': return ['*', '†', '‡', '§'][(n - 1) % 4].repeat(Math.floor((n - 1) / 4) + 1);
    case 'decimalEnclosedCircle': return n > 0 && n <= 20 ? String.fromCharCode(0x245f + n) : String(n);
    default: return String(n);
  }
}
function readLists(root, read, styles) {
  const level = n => ({ start: numAttr(kid(n, 'start'), 'val', 0), fmt: val(n, 'numFmt') || 'decimal', text: val(n, 'lvlText') ?? '', align: val(n, 'lvlJc') || 'left', after: val(n, 'suff') || 'tab', legal: flag(n, 'isLgl'), restart: kid(n, 'lvlRestart') ? numAttr(kid(n, 'lvlRestart'), 'val', 0) : null, picture: val(n, 'lvlPicBulletId'), para: read.para(kid(n, 'pPr')), run: read.run(kid(n, 'rPr')), style: val(n, 'pStyle') });
  const abstract = new Map(kids(root, 'abstractNum').map(n => [attr(n, 'abstractNumId'), { id: attr(n, 'abstractNumId'), link: val(n, 'numStyleLink'), levels: new Map(kids(n, 'lvl').map(l => [numAttr(l, 'ilvl', 0), level(l)])) }]));
  const lists = new Map();
  for (const n of kids(root, 'num')) {
    let a = abstract.get(val(n, 'abstractNumId')); if (!a) continue;
    if (a.link && !a.levels.size) { const id = styles.all.get(a.link)?.para.num?.id, m = kids(root, 'num').find(x => attr(x, 'numId') === id); a = abstract.get(val(m, 'abstractNumId')) || a; }
    const levels = new Map(a.levels), starts = new Map();
    for (const o of kids(n, 'lvlOverride')) { const i = numAttr(o, 'ilvl', 0), l = kid(o, 'lvl'), s = kid(o, 'startOverride'); if (l) levels.set(i, level(l)); if (s) starts.set(i, numAttr(s, 'val', 1)); }
    lists.set(attr(n, 'numId'), { key: a.id, levels, starts });
  }
  return lists;
}

/* ---------- The document ---------- */
const SIGNFONT = /^(symbol|wingdings|webdings)/i;
export async function openDocument(bytes, { pause = async () => {}, say = () => {} } = {}) {
  let zip; try { zip = new Zip(bytes); } catch { throw Error('This file is damaged or is not a Word file.'); }
  const top = await relations(zip, ''), main = [...top.values()].find(r => r.type === 'officeDocument')?.target || 'word/document.xml';
  if (!zip.has(main) || /^(xl|ppt)\//.test(main)) throw Error('This is not a Word document.');
  say('Reading the document…');
  const rels = await relations(zip, main), of = type => [...rels.values()].find(r => r.type === type && !r.external)?.target;
  const root = strip(await zip.xml(main).catch(() => { throw Error('A part of this document is damaged.'); })), body = kid(root, 'body');
  if (!body) throw Error('This is not a Word document.');
  const theme = await readTheme(zip, of('theme')); theme.minorCs = 'Arial'; theme.majorCs = 'Times New Roman'; if (!of('theme')) { theme.minor = theme.major = 'Times New Roman'; }
  const read = reader(theme), styles = readStyles(await load(zip, of('styles')), read), settings = await load(zip, of('settings')), lists = readLists(of('numbering') && await load(zip, of('numbering')), read, styles);
  const compat = kid(settings, 'compat'), mode = numAttr(kids(compat, 'compatSetting').find(n => attr(n, 'name') === 'compatibilityMode'), 'val', 12);
  const book = {
    theme, notes: new Set(), mode, tab: tw(kid(settings, 'defaultTabStop'), 'val', 36) || 36, evenOdd: !!flag(settings, 'evenAndOddHeaders'), mirror: !!flag(settings, 'mirrorMargins'), edgeIn: { head: !!flag(settings, 'bordersDoNotSurroundHeader'), foot: !!flag(settings, 'bordersDoNotSurroundFooter') }, keepShift: !!flag(compat, 'doNotExpandShiftReturn'), arts: [], fonts: new Set(), arabic: false, cjk: false, signs: false,
    sections: [], footnotes: new Map(), endnotes: new Map(), notePr: { foot: {}, end: {} }, title: ''
  };
  if (flag(compat, 'doNotUseHTMLParagraphAutoSpacing')) book.addSpaces = true; // otherwise the larger of two spaces counts
  if (flag(settings, 'autoHyphenation')) book.notes.add('hyphenation');
  // Looks are shared objects: the same look is always the same object, so the fonts are measured once.
  const looks = new Map(), fonts = new Map();
  const fontOf = (name, size, bold, italic) => { const key = [name, size, bold, italic].join('|'); if (!fonts.has(key)) { const f = { name, size, bold, italic }; fonts.set(key, f); book.fonts.add(f); } return fonts.get(key); };
  book.fontOf = fontOf;
  function finish(r, extra) {
    const size = r.size || 10, scripted = r.vert === 'superscript' || r.vert === 'subscript', k = scripted ? .65 : 1, name = r.name || 'Times New Roman', back = r.highlight || r.shade || null;
    const out = { f: fontOf(name, size * k, !!r.b, !!r.i), big: fontOf(name, size, !!r.b, !!r.i), fc: fontOf(r.csName || name, (r.csSize || size) * k, !!r.bCs, !!r.iCs), fd: r.rtl && name !== r.csName ? fontOf(name, (r.csSize || size) * k, !!r.bCs, !!r.iCs) : null, color: r.color && r.color !== 'auto' ? r.color : (back || extra.shade) && dark(back || extra.shade) ? 'FFFFFF' : '000000', u: r.u || '', uColor: r.uColor || null, strike: r.strike ? 1 : r.dstrike ? 2 : 0, caps: !!r.caps, small: !!r.smallCaps && !r.caps, back, box: r.box && !r.box.none ? r.box : null, rise: (r.rise || 0) + (r.vert === 'superscript' ? size * .36 : r.vert === 'subscript' ? -size * .087 : 0), gap: r.gap || 0, wide: r.wide || 1, hidden: !!r.vanish, complex: !!(r.rtl || r.cs), rtl: !!r.rtl, kern: !!r.kern && r.kern <= size, liga: !!r.liga, edge: r.edge || null, outline: !!r.outline, link: extra.link || null, script: scripted };
    const key = [fontKey(out.f), fontKey(out.fc), out.fd && fontKey(out.fd), out.color, out.u, out.uColor, out.strike, out.caps, out.small, out.back, out.box && JSON.stringify(out.box), out.rise, out.gap, out.wide, out.hidden, out.complex, out.rtl, out.kern, out.liga, out.edge && out.edge.color + out.edge.width, out.outline, out.link && (out.link.url || '#' + out.link.to), out.script].join('|');
    if (!looks.has(key)) looks.set(key, out); return looks.get(key);
  }
  const fontKey = f => f.name + f.size + f.bold + f.italic;
  /** Letters: defaults, table style, paragraph style, letter style, own settings. On/off settings of two styles cancel out. */
  function letters(ctx, para, direct) {
    const out = over({}, styles.defaults.run); if (ctx.tableRun) over(out, ctx.tableRun);
    const styled = {}; for (const s of styles.chain(para.style)) over(styled, s.run);
    const id = direct?.style, char = {}; if (id) for (const s of styles.chain(id)) over(char, s.run);
    for (const k of TOGGLES) { const a = styled[k], b = char[k]; if (a !== undefined && b !== undefined) char[k] = a !== b; }
    over(out, styled); over(out, char); if (direct) over(out, direct); return out;
  }
  /** Paragraph: defaults, table style, style with its list, own list, own settings. */
  function resolve(ctx, own) {
    const out = { left: 0, right: 0, first: 0, before: 0, after: 0, line: 1, rule: 'auto', widowControl: true }; overPara(out, styles.defaults.para); if (ctx.tablePara) overPara(out, ctx.tablePara);
    const id = styles.all.get(own.style)?.type === 'paragraph' ? own.style : styles.base.paragraph?.id, layer = (p, sid) => {
      if (p.num) { const num = { ...out.num, ...drop(p.num) }, list = lists.get(num.id); if (list) { let lv = num.level; if (lv === undefined && sid) for (const [i, l] of list.levels) if (l.style === sid) lv = i; num.level = lv ?? 0; const l = list.levels.get(num.level); if (l) { const { num: _, style, ...rest } = l.para; overPara(out, rest); } } out.num = num; }
      const { num, ...rest } = p; overPara(out, rest);
    };
    for (const s of styles.chain(id)) layer(s.para, s.id);
    layer(own, null); out.style = id; return out;
  }
  /* Counting: every list keeps nine numbers. */
  const counts = new Map(), started = new Set();
  function label(ctx, p, mark) {
    const list = p.num && p.num.id !== '0' && lists.get(p.num.id); if (!list) return null;
    const i = p.num.level || 0, level = list.levels.get(i); if (!level) return null;
    if (!counts.has(list.key)) counts.set(list.key, []);
    const c = counts.get(list.key);
    const tag = p.num.id + ':' + i; if (list.starts.has(i) && !started.has(tag)) { started.add(tag); c[i] = list.starts.get(i) - 1; }
    for (let k = 0; k < i; k++) if (c[k] === undefined) c[k] = list.levels.get(k)?.start ?? 1;
    c[i] = c[i] === undefined ? level.start : c[i] + 1;
    for (let k = i + 1; k < 9; k++) { const r = list.levels.get(k)?.restart; if (r === 0 || r && r <= i) continue; c[k] = undefined; }
    const direct = { ...mark }; delete direct.style; const run = over(letters(ctx, p, { u: '', ...direct, ...(mark?.style ? {} : {}) }), level.run); if (!level.run.u) run.u = '';
    let text = level.fmt === 'none' ? level.text.replace(/%\d/g, '') : level.fmt === 'bullet' ? level.text : level.text.replace(/%(\d)/g, (_, d) => { const at = d - 1, l = list.levels.get(at); return l ? countAs(c[at] ?? l.start, level.legal && at < i ? 'decimal' : l.fmt) : ''; });
    if (level.fmt === 'bullet' && level.picture !== null && level.picture !== undefined) text = '•';
    return { text, look: finish(run, ctx), align: level.align, after: level.after };
  }

  const parts = new Map();
  /** One XML part (body, a header, the notes) with its own pictures and links. */
  async function part(target, node) {
    const own = target === main ? rels : await relations(zip, target), art = artReader(zip, own, book, book, { text: null }), one = { target, rels: own, art };
    one.vml = vmlReader(zip, own, book, art); parts.set(target, one); return one;
  }
  let seen = 0;
  /** Everything that stands one below the other: paragraphs and tables. */
  async function blocks(node, ctx) {
    const out = [];
    for (const n of kids(node)) {
      switch (n.localName) {
        case 'p': { const p = await paragraph(n, ctx); if (p) out.push(p); if (++seen % 300 === 0) await pause(); break; }
        case 'tbl': { const t = await table(n, ctx); if (t) out.push(t); break; }
        case 'sdt': out.push(...await blocks(kid(n, 'sdtContent'), ctx)); break;
        case 'customXml': case 'ins': case 'moveTo': case 'smartTag': out.push(...await blocks(n, ctx)); break;
        case 'altChunk': book.notes.add('chunk'); break;
        case 'oMathPara': case 'oMath': { const p = await paragraph(n.parentNode.ownerDocument.createElement('p'), ctx); mathInto(p.items, n, finish(letters(ctx, p.p, null), ctx)); out.push(p); break; }
        case 'bookmarkStart': (ctx.marks ||= []).push(attr(n, 'name')); break;
      }
    }
    // A paragraph whose mark was deleted while changes were tracked runs on into the next one.
    for (let i = 0; i < out.length - 1; i++) if (out[i].joined && out[i + 1].kind === 'p') { out[i + 1].items.unshift(...out[i].items); out.splice(i, 1); i--; }
    return out;
  }
  const FIELD = /^\s*(\w+)/;
  async function paragraph(n, ctx) {
    const pPr = kid(n, 'pPr'), own = read.para(pPr), markNode = kid(pPr, 'rPr'), mark = read.run(markNode), p = resolve(ctx, own), items = [], back = p.shade, shaded = { ...ctx, shade: back || ctx.shade };
    if (ctx.marks) { for (const name of ctx.marks) items.push({ k: 'mark', name }); ctx.marks = null; }
    const end = finish(letters(shaded, p, mark), shaded), out = { kind: 'p', p, items, end, label: null, name: styles.all.get(p.style)?.name || '' };
    if (kid(markNode, 'del')) { out.joined = true; book.notes.add('changes'); }
    if (!(mark.vanish && !kids(n).some(c => c.localName === 'r'))) out.label = label(shaded, p, mark);
    const direct = new Map(), lookFor = (rPr, link) => { const key = rPr ? rPr.outerHTML : ''; const id = key + '|' + (link?.url || link?.to || ''); if (!direct.has(id)) { const r = letters(shaded, p, rPr ? read.run(rPr) : null); direct.set(id, finish(r, { shade: shaded.shade, link })); } return direct.get(id); };
    const fields = []; // open fields, innermost last
    const put = item => { const f = fields[fields.length - 1]; if (f && !f.shown) return; if (fields.some(x => x.live && x.shown)) { const live = fields.find(x => x.live); live.look ||= item.r; if (item.k === 't' && live.was !== undefined) live.was += item.t; return; } items.push(item); };
    async function inline(node, link) {
      for (const c of kids(node)) {
        switch (c.localName) {
          case 'r': await run(c, link); break;
          case 'hyperlink': { const rel = ctx.part.rels.get(relAttr(c, 'id')), to = attr(c, 'anchor'); await inline(c, rel?.external && /^(https?|mailto|tel|ftp):/i.test(rel.target) ? { url: rel.target + (to ? '#' + to : '') } : to ? { to } : link); break; }
          case 'ins': case 'moveTo': book.notes.add('changes'); await inline(c, link); break;
          case 'del': case 'moveFrom': book.notes.add('changes'); break;
          case 'smartTag': case 'customXml': case 'dir': case 'bdo': await inline(c, link); break;
          case 'sdt': await inline(kid(c, 'sdtContent'), link); break;
          case 'fldSimple': { const f = begin(attr(c, 'instr') || ''); f.shown = true; await inline(c, f.link || link); close(); break; }
          case 'bookmarkStart': items.push({ k: 'mark', name: attr(c, 'name') }); break;
          case 'oMath': mathInto(items, c, lookFor(null, link)); break; case 'oMathPara': for (const m of kids(c, 'oMath')) mathInto(items, m, lookFor(null, link)); break;
        }
      }
    }
    function begin(code) { const f = { code, shown: false }; fields.push(f); if (code) decode(f); return f; }
    function decode(f) {
      const name = (FIELD.exec(f.code)?.[1] || '').toUpperCase(), fmt = /\\\*\s*(\w+)/.exec(f.code.replace(/\\\*\s*MERGEFORMAT/i, ''))?.[1];
      if (['PAGE', 'NUMPAGES', 'SECTIONPAGES', 'SECTION'].includes(name)) { f.live = name; f.fmt = fmt; }
      if (name === 'PAGEREF') { const to = /PAGEREF\s+"?([^\s"\\]+)/i.exec(f.code)?.[1]; if (to && !/\\p\b/.test(f.code)) { f.live = name; f.to = to; f.fmt = fmt; f.was = ''; } }
      if (name === 'HYPERLINK') { const to = /\\l\s+"([^"]+)"/.exec(f.code)?.[1], url = /HYPERLINK\s+"([^"]+)"/i.exec(f.code)?.[1]; f.link = url && /^(https?|mailto):/i.test(url) ? { url } : to ? { to } : null; }
      if (name === 'FORMCHECKBOX') f.box = true;
    }
    function close() { const f = fields.pop(); if (!f) return; if (f.live) put({ k: 'field', name: f.live, fmt: f.fmt, to: f.to, was: f.was, r: f.look || lookFor(f.pr || null) }); if (f.box) put({ k: 't', t: f.on ? '☒' : '☐', r: f.look || lookFor(f.pr || null) }); }
    async function run(r, link) {
      const rPr = kid(r, 'rPr'), l = [...fields].reverse().find(f => f.link)?.link || link; let look = lookFor(rPr, l);
      if (look.hidden) { for (const c of kids(r)) if (c.localName === 'fldChar' || c.localName === 'instrText') await piece(c, r, rPr, look, l); return; }
      for (const c of kids(r)) await piece(c, r, rPr, look, l);
    }
    async function piece(c, r, rPr, look, l) {
      switch (c.localName) {
        case 't': { let t = c.textContent; if (!/preserve/.test(c.getAttribute('xml:space') || '')) t = t.replace(/^[ \n\r\t]+|[ \n\r\t]+$/g, ''); t = t.replace(/[\n\r\t]+/g, ' '); if (t) put({ k: 't', t: SIGNFONT.test(look.f.name) ? t : t, r: look }); break; }
        case 'tab': put({ k: 'tab', r: look }); break; case 'ptab': put({ k: 'tab', r: look, to: attr(c, 'alignment') || 'left', lead: attr(c, 'leader') }); break;
        case 'br': { const t = attr(c, 'type'); put({ k: 'br', kind: t === 'page' ? 'page' : t === 'column' ? 'column' : 'line', r: look }); break; } case 'cr': put({ k: 'br', kind: 'line', r: look }); break;
        case 'noBreakHyphen': put({ k: 't', t: '\u2011', r: look }); break; case 'softHyphen': break;
        case 'sym': { const code = parseInt(attr(c, 'char') || '0', 16), name = attr(c, 'font') || look.f.name, one = finish({ ...letters(shaded, p, rPr ? read.run(rPr) : null), name }, { shade: shaded.shade, link: l }); put({ k: 't', t: String.fromCharCode(code >= 0xf000 ? code : code), r: one }); break; }
        case 'lastRenderedPageBreak': if (!fields.some(f => !f.shown)) items.push({ k: 'was' }); break;
        case 'footnoteReference': case 'endnoteReference': { const end = c.localName[0] === 'e', id = attr(c, 'id'); if (!onAttr(c, 'customMarkFollows')) put({ k: 'note', end, id, r: look }); else put({ k: 'note', end, id, r: look, quiet: true }); break; }
        case 'footnoteRef': case 'endnoteRef': put({ k: 'noteNo', r: look }); break;
        case 'fldChar': { const t = attr(c, 'fldCharType'); if (t === 'begin') { const f = begin(''); f.pr = rPr; const box = kid(c, 'ffData/checkBox'); if (box) f.on = flag(box, 'checked') ?? flag(box, 'default') ?? false; } else if (t === 'separate') { const f = fields[fields.length - 1]; if (f) { decode(f); f.shown = true; } } else if (t === 'end') { const f = fields[fields.length - 1]; if (f && !f.shown) decode(f); if (f) { const live = f.live || f.box; f.shown = true; if (live && !f.look) f.look = lookFor(f.pr); } close(); } break; }
        case 'instrText': { const f = fields[fields.length - 1]; if (f && !f.shown) f.code += c.textContent; break; }
        case 'drawing': for (const d of kids(c)) if (d.localName === 'inline' || d.localName === 'anchor') { const a = await drawing(d, shaded, l); if (a) put({ k: 'art', art: a, r: look }); } break;
        case 'pict': case 'object': { for (const a of await ctx.part.vml(c, box => blocks(box, { ...ctx, tableRun: null, tablePara: null, shade: null }), c.localName === 'object')) put({ k: 'art', art: a, r: look }); break; }
        case 'ruby': await inline(kid(c, 'rubyBase'), l); break;
      }
    }
    if (n.children.length) await inline(n, null);
    while (fields.length) close();
    const sect = kid(pPr, 'sectPr'); if (sect) out.section = await section(sect);
    return out;
  }
  /** Equations keep their letters and signs on one line. */
  function mathInto(items, node, look) {
    book.notes.add('equation'); const f = fontOf('Cambria Math', look.f.size, false, false), r = { ...look, f, big: f };
    const text = m => { let s = ''; for (const c of kids(m)) switch (c.localName) {
      case 'r': s += kids(c, 't').map(t => t.textContent).join(''); break;
      case 'f': { const a = text(kid(c, 'num')), b = text(kid(c, 'den')), w = t => t.length > 1 ? '(' + t + ')' : t; s += w(a) + '/' + w(b); break; }
      case 'sSup': s += text(kid(c, 'e')) + raise(text(kid(c, 'sup')), '^'); break; case 'sSub': s += text(kid(c, 'e')) + raise(text(kid(c, 'sub')), '_'); break; case 'sSubSup': s += text(kid(c, 'e')) + raise(text(kid(c, 'sub')), '_') + raise(text(kid(c, 'sup')), '^'); break;
      case 'rad': { const d = text(kid(c, 'deg')); s += (d ? raise(d, '^') : '') + '√(' + text(kid(c, 'e')) + ')'; break; }
      case 'd': { const pr = kid(c, 'dPr'); s += (val(pr, 'begChr') ?? '(') + kids(c, 'e').map(text).join(val(pr, 'sepChr') ?? '|') + (val(pr, 'endChr') ?? ')'); break; }
      case 'nary': { s += (val(kid(c, 'naryPr'), 'chr') ?? '∫') + raise(text(kid(c, 'sub')), '_') + raise(text(kid(c, 'sup')), '^') + ' ' + text(kid(c, 'e')); break; }
      default: s += /Pr$/.test(c.localName) ? '' : text(c);
    } return s; };
    const SUP = '⁰¹²³⁴⁵⁶⁷⁸⁹', SUB = '₀₁₂₃₄₅₆₇₈₉', raise = (t, k) => !t ? '' : /^\d+$/.test(t) ? t.replace(/\d/g, d => (k === '^' ? SUP : SUB)[d]) : k === '^' && t === 'n' ? 'ⁿ' : k + (t.length > 1 ? '(' + t + ')' : t);
    items.push({ k: 't', t: text(node), r });
  }
  async function drawing(n, ctx, link) {
    const E = 12700, ext = kid(n, 'extent'), pr = kid(n, 'docPr'); if (onAttr(pr, 'hidden')) return null;
    const w = numAttr(ext, 'cx', 0) / E, h = numAttr(ext, 'cy', 0) / E, data = kid(n, 'graphic/graphicData'), body = kids(data)[0]; if (!body) return null;
    let item = null;
    try {
      if (body.localName === 'relIds') item = await smartArt(body, ctx, w, h);
      else if (body.localName === 'chart') item = await ctx.part.art.chart(relAttr(body, 'id'));
      else item = await ctx.part.art.item(body, box => blocks(box, { ...ctx, tableRun: null, tablePara: null, shade: null }));
    } catch (error) { console.info('A drawing was left out: ' + error.message); book.notes.add('drawing'); }
    const click = kid(pr, 'hlinkClick'), rel = click && ctx.part.rels.get(relAttr(click, 'id')), url = rel?.external && /^(https?|mailto):/i.test(rel.target) ? rel.target : link?.url;
    if (!item) item = { type: 'blank' };
    const art = { item, w, h, url: url || null, to: url ? null : link?.to || null };
    book.arts.push(art); const e = kid(n, 'effectExtent'), dist = k => numAttr(n, k, 0) / E;
    if (n.localName === 'inline') { art.inline = true; art.edge = e ? { l: numAttr(e, 'l', 0) / E, t: numAttr(e, 't', 0) / E, r: numAttr(e, 'r', 0) / E, b: numAttr(e, 'b', 0) / E } : null; return art; }
    const where = (node, simple, key) => { if (onAttr(n, 'simplePos')) return { from: 'page', at: numAttr(simple, key, 0) / E }; const at = kid(node, 'posOffset'), pct = kids(node).find(x => /^pctPos/.test(x.localName)); return { from: attr(node, 'relativeFrom') || 'column', align: kid(node, 'align')?.textContent.trim() || null, at: at ? +at.textContent / E : 0, pct: pct ? +pct.textContent / 1e5 : null }; };
    const wrap = kids(n).find(x => /^wrap/.test(x.localName)); Object.assign(art, { x: where(kid(n, 'positionH'), kid(n, 'simplePos'), 'x'), y: where(kid(n, 'positionV'), kid(n, 'simplePos'), 'y'), wrap: wrap?.localName === 'wrapNone' || !wrap ? 'none' : wrap.localName === 'wrapTopAndBottom' ? 'rows' : 'square', side: attr(wrap, 'wrapText') || 'bothSides', behind: onAttr(n, 'behindDoc'), order: numAttr(n, 'relativeHeight', 0), inCell: onAttr(n, 'layoutInCell', true), overlap: onAttr(n, 'allowOverlap', true), dist: { l: dist('distL'), r: dist('distR'), t: dist('distT'), b: dist('distB') }, under: numAttr(e, 'b', 0) / E });
    const rw = kid(n, 'sizeRelH'), rh = kid(n, 'sizeRelV'), part = (node, key) => { const v = +(kid(node, key)?.textContent || 0); return v > 0 ? { from: attr(node, 'relativeFrom'), k: v / 1e5 } : null; }; art.relW = part(rw, 'pctWidth'); art.relH = part(rh, 'pctHeight');
    return art;
  }
  /** SmartArt: Word saves a ready picture of it, made of plain shapes, next to its data. */
  async function smartArt(node, ctx, w, h) {
    const data = ctx.part.rels.get(relAttr(node, 'dm')), root = data && await zip.xml(data.target).catch(() => null), id = [...root?.getElementsByTagName('*') || []].find(x => x.localName === 'dataModelExt')?.getAttribute('relId');
    const target = ctx.part.rels.get(id)?.target || [...ctx.part.rels.values()].find(r => r.type === 'diagramDrawing')?.target, tree = target && kid(await zip.xml(target).catch(() => null), 'spTree');
    if (!tree) { book.notes.add('drawing'); return null; }
    const art = artReader(zip, await relations(zip, target), book, book), list = []; for (const s of kids(tree)) { const it = await art.item(s); if (it?.rect) list.push(it); }
    return { type: 'group', inner: { x: 0, y: 0, w, h }, parts: list, turn: 0 };
  }

  /* ---------- Tables ---------- */
  async function table(n, ctx) {
    const own = read.table(kid(n, 'tblPr')), id = own.style || styles.base.table?.id, chain = styles.chain(id), style = {}, partsOf = {}, styleRun = {}, stylePara = {}, styleCell = {};
    for (const s of chain) if (s.type === 'table') { mergeTable(style, s.table); over(styleRun, s.run); overPara(stylePara, s.para); mergeCell(styleCell, s.cell); for (const [k, v] of Object.entries(s.parts)) { const p = partsOf[k] ||= { run: {}, para: {}, cell: {}, lines: {} }; over(p.run, v.run); overPara(p.para, v.para); mergeCell(p.cell, v.cell); Object.assign(p.lines, v.table.lines); } }
    const t = mergeTable({ ...style, lines: { ...style.lines }, pad: { ...style.pad } }, own); t.own = own.lines || null; const look = own.look || { firstRow: true, firstCol: true, noCol: true }, grid = kids(kid(n, 'tblGrid'), 'gridCol').map(g => tw(g, 'w', 0));
    const rows = [], trs = []; const collect = node => { for (const c of kids(node)) if (c.localName === 'tr') { if (!kid(c, 'trPr/del')) trs.push(c); } else if (['sdt', 'customXml', 'ins'].includes(c.localName)) collect(c.localName === 'sdt' ? kid(c, 'sdtContent') : c); }; collect(n);
    const width = tr => { const pr = read.row(kid(tr, 'trPr')); let w = (pr.before || 0) + (pr.after || 0); for (const c of cellsOf(tr)) w += numAttr(kid(c, 'tcPr/gridSpan'), 'val', 1); return w; };
    const cellsOf = tr => { const out = [], walk = node => { for (const c of kids(node)) if (c.localName === 'tc') out.push(c); else if (c.localName === 'sdt') walk(kid(c, 'sdtContent')); else if (c.localName === 'customXml') walk(c); }; walk(tr); return out; };
    const total = Math.max(grid.length, ...trs.map(width)), last = trs.length - 1; while (grid.length < total) grid.push(0);
    for (const [r, tr] of trs.entries()) {
      const pr = read.row(kid(tr, 'trPr')), ex = kid(tr, 'tblPrEx') ? read.table(kid(tr, 'tblPrEx')) : null, row = { ...pr, cells: [] }; let at = pr.before || 0; if (pr.hidden) continue;
      for (const tc of cellsOf(tr)) {
        const c = read.cell(kid(tc, 'tcPr')), span = c.span || 1, from = at; at += span; if (c.merge === 'continue') { row.cells.push({ ...c, span, at: from, blocks: [], lines: {}, own: c.lines || {} }); }
        // Which parts of the table style meet in this cell; the later ones win.
        const names = ['wholeTable'], head = look.firstRow && r === 0, foot = look.lastRow && r === last && last > 0, left = look.firstCol && from === 0, right = look.lastCol && at === total, rb = t.rowBand || 1, cb = t.colBand || 1, rr = r - (look.firstRow ? 1 : 0), cc = from - (look.firstCol ? 1 : 0);
        if (!look.noCol && !left && !right) names.push(Math.floor(cc / cb) % 2 ? 'band2Vert' : 'band1Vert'); if (!look.noRow && !head && !foot) names.push(Math.floor(rr / rb) % 2 ? 'band2Horz' : 'band1Horz');
        if (left) names.push('firstCol'); if (right) names.push('lastCol'); if (head) names.push('firstRow'); if (foot) names.push('lastRow');
        if (head && left) names.push('nwCell'); if (head && right) names.push('neCell'); if (foot && left) names.push('swCell'); if (foot && right) names.push('seCell');
        const run = { ...styleRun }, para = { ...stylePara }, cell = { ...styleCell, lines: { ...styleCell.lines } };
        for (const name of names) { const p = partsOf[name]; if (!p) continue; over(run, p.run); overPara(para, p.para);
          const set = p.cell.lines && Object.keys(p.cell.lines).length ? p.cell.lines : p.lines, whole = /^band|Row$|wholeTable/.test(name), tall = /Vert$|Col$|wholeTable/.test(name), { lines: _, ...rest } = p.cell; mergeCell(cell, rest);
          // Lines of a band stand around the band; the lines inside it are its insideH and insideV.
          const edge = (side, outer, inner) => { const l = outer ? set[side] : set[inner]; if (l) cell.lines[side] = l; };
          const band = /^band.Horz/.test(name), firstOf = band ? rr % rb === 0 : name === 'wholeTable' ? r === 0 : !/Col$|Vert$/.test(name) || r === (look.firstRow && false ? 1 : 0), lastOf = band ? rr % rb === rb - 1 || r === last : name === 'wholeTable' ? r === last : !/Col$|Vert$/.test(name) || r === last;
          edge('top', firstOf, 'insideH'); edge('bottom', lastOf, 'insideH'); edge('left', tall && !/wholeTable/.test(name) ? true : from === 0, 'insideV'); edge('right', tall && !/wholeTable/.test(name) ? true : at === total, 'insideV'); void whole; }
        if (c.merge === 'continue') { const o = row.cells[row.cells.length - 1]; o.lines = cell.lines; o.shade = c.shade !== undefined ? c.shade : cell.shade; continue; }
        const { lines: ownLines, ...plainCell } = c, mine = mergeCell({ ...cell, own: ownLines || {} }, plainCell), fill = mine.shade || t.shade || null;
        const inner = { ...ctx, part: ctx.part, tableRun: run, tablePara: para, shade: fill || ctx.shade, inTable: true };
        row.cells.push({ ...mine, shade: fill, span, at: from, blocks: await blocks(tc, inner), pad: { ...t.pad, ...ex?.pad, ...c.pad } });
      }
      if (ex?.lines) row.lines = ex.lines;
      rows.push(row);
    }
    if (!rows.length) return null;
    return { kind: 'table', t, grid, rows, cols: total };
  }
  const mergeTable = (a, b) => { const { lines, pad, ...rest } = b; Object.assign(a, rest); if (lines) a.lines = { ...a.lines, ...lines }; if (pad) a.pad = { ...a.pad, ...pad }; return a; };
  const mergeCell = (a, b) => { const { lines, ...rest } = b; Object.assign(a, rest); if (lines) a.lines = { ...a.lines, ...lines }; return a; };

  /* ---------- Sections: paper, margins, columns, headers and footers ---------- */
  let before = null;
  const heads = new Map();
  async function strip_(id) { // a header or footer, read once
    const rel = rels.get(id); if (!rel) return null;
    if (!heads.has(rel.target)) { const node = await load(zip, rel.target), p = await part(rel.target); heads.set(rel.target, node ? { id: rel.target, blocks: await blocks(node, { part: p, head: true }) } : null); }
    return heads.get(rel.target);
  }
  async function section(n) {
    const size = kid(n, 'pgSz'), m = kid(n, 'pgMar'), cols = kid(n, 'cols'), num = kid(n, 'pgNumType'), edge = kid(n, 'pgBorders'), grid = kid(n, 'docGrid'), g = tw(m, 'gutter', 0), s = {
      w: tw(size, 'w', 612), h: tw(size, 'h', 792), m: { top: tw(m, 'top', 72), bottom: tw(m, 'bottom', 72), left: tw(m, 'left', 72), right: tw(m, 'right', 72), header: tw(m, 'header', 36), footer: tw(m, 'footer', 36), gutter: g },
      type: val(n, 'type') || 'nextPage', title: !!flag(n, 'titlePg'), start: attr(num, 'start') !== null && num ? numAttr(num, 'start', 1) : null, fmt: attr(num, 'fmt') || 'decimal', valign: val(n, 'vAlign') || 'top', bidi: !!flag(n, 'bidi'), grid: grid && /^(lines|linesAndChars|snapToChars)$/.test(attr(grid, 'type') || '') ? tw(grid, 'linePitch', 0) : 0,
      cols: { n: numAttr(cols, 'num', 1), gap: tw(cols, 'space', 36), line: onAttr(cols, 'sep'), list: attr(cols, 'equalWidth') !== null && !onAttr(cols, 'equalWidth') ? kids(cols, 'col').map(c => ({ w: tw(c, 'w', 100), gap: tw(c, 'space', 0) })) : null },
      edge: edge ? { ...read.lines(edge), from: attr(edge, 'offsetFrom') || 'text', on: attr(edge, 'display') || 'allPages' } : null, head: {}, foot: {}
    };
    if (kid(n, 'lnNumType')) book.notes.add('lineNumbers');
    if (s.m.top < 0 || s.m.bottom < 0) { s.fixed = { top: s.m.top < 0, bottom: s.m.bottom < 0 }; s.m.top = Math.abs(s.m.top); s.m.bottom = Math.abs(s.m.bottom); }
    if (before) { s.head = { ...before.head }; s.foot = { ...before.foot }; }
    for (const r of kids(n)) if (r.localName === 'headerReference' || r.localName === 'footerReference') { const one = await strip_(relAttr(r, 'id')); (r.localName[0] === 'h' ? s.head : s.foot)[attr(r, 'type') || 'default'] = one; }
    before = s; return s;
  }

  const mainPart = await part(main), all = await blocks(body, { part: mainPart });
  let list = []; for (const b of all) { list.push(b); if (b.section) { book.sections.push({ ...b.section, blocks: list }); list = []; } }
  const lastSection = kid(body, 'sectPr'); book.sections.push({ ...await section(lastSection || body), blocks: list });
  // Footnotes and endnotes
  for (const [type, into, key] of [['footnotes', book.footnotes, 'foot'], ['endnotes', book.endnotes, 'end']]) {
    const target = of(type); if (!target) continue; const node = await load(zip, target), p = await part(target);
    for (const f of kids(node)) if (!attr(f, 'type') || attr(f, 'type') === 'normal') into.set(attr(f, 'id'), { id: attr(f, 'id'), blocks: await blocks(f, { part: p }) });
    const pr = kid(settings, key + 'notePr') || null, own = kid(lastSection, key + 'notePr') || null; book.notePr[key] = { fmt: val(own, 'numFmt') || val(pr, 'numFmt') || (key === 'foot' ? 'decimal' : 'lowerRoman'), start: numAttr(kid(own, 'numStart') || kid(pr, 'numStart'), 'val', 1), restart: val(own, 'numRestart') || val(pr, 'numRestart') || 'continuous' };
  }
  if (of('comments')) book.notes.add('comments');
  const core = [...top.values()].find(r => r.type === 'core-properties')?.target, props = core && await zip.xml(core).catch(() => null); book.title = kid(props, 'title')?.textContent.trim() || '';
  const app = [...top.values()].find(r => r.type === 'extended-properties')?.target, more = app && await zip.xml(app).catch(() => null); book.pagesInWord = +kid(more, 'Pages')?.textContent || 0;
  book.artFonts = [...parts.values()].flatMap(p => p.art.fonts());
  return book;
}
