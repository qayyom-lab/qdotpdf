// Stage 1.51: many Arabic PDFs (often Word files with justified lines) carry a wrong letter list: the page
// looks right, but reading it gives other letters, such as "ه" for "ي" or a row of alefs for a stretched line.
// The font inside the PDF still knows which letter each shape is, so a private copy of the page gets a
// corrected list and is used only for reading the words. The person's own PDF is never changed.
import { hasRtl } from './text-layout.js?v=stage-1-51b';

const ARABIC = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFC]/;
/** Stands after a shape whose letter could not be confirmed, so its line can ask for a check. */
export const UNSURE = '\uFBC1';
const LAM_ALEF = { '\u0644\u0622': '\uFEF5', '\u0644\u0623': '\uFEF7', '\u0644\u0625': '\uFEF9', '\u0644\u0627': '\uFEFB' };

/** Glyph number → every character the font file lists for it. Empty when the table is missing or unusual. */
export function fontLetters(bytes) {
  const letters = new Map();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const add = (glyph, code) => {
    if (!glyph || (code >= 0xE000 && code <= 0xF8FF)) return;
    if (!letters.has(glyph)) letters.set(glyph, []);
    letters.get(glyph).push(String.fromCodePoint(code));
  };
  try {
    let table = 0;
    for (let i = 0, count = view.getUint16(4); i < count; i++) {
      const entry = 12 + i * 16;
      if (view.getUint32(entry) === 0x636D6170) table = view.getUint32(entry + 8); // 'cmap'
    }
    if (!table) return letters;
    for (let i = 0, count = view.getUint16(table + 2); i < count; i++) {
      const platform = view.getUint16(table + 4 + i * 8), encoding = view.getUint16(table + 6 + i * 8);
      if (!(platform === 0 || (platform === 3 && (encoding === 1 || encoding === 10)))) continue;
      const at = table + view.getUint32(table + 8 + i * 8);
      const format = view.getUint16(at);
      if (format === 4) {
        const size = view.getUint16(at + 6);
        for (let s = 0; s < size; s += 2) {
          const end = view.getUint16(at + 14 + s), start = view.getUint16(at + 16 + size + s);
          const delta = view.getUint16(at + 16 + 2 * size + s), offsetAt = at + 16 + 3 * size + s;
          const offset = view.getUint16(offsetAt);
          for (let code = start; code <= end && code < 0xFFFF; code++) {
            let glyph = code;
            if (offset) glyph = view.getUint16(offsetAt + offset + 2 * (code - start));
            add(offset && !glyph ? 0 : (glyph + delta) & 0xFFFF, code);
          }
        }
      } else if (format === 12) {
        for (let g = 0, groups = Math.min(view.getUint32(at + 12), 20000); g < groups; g++) {
          const start = view.getUint32(at + 16 + g * 12), end = view.getUint32(at + 20 + g * 12);
          const glyph = view.getUint32(at + 24 + g * 12);
          for (let code = start; code <= end && code <= 0x10FFFF && code - start < 0xFFFF; code++) add(glyph + code - start, code);
        }
      }
    }
  } catch { letters.clear(); /* a damaged font: the PDF's own list stays in use */ }
  try { if (letters.size) addAlternates(view, letters); } catch { /* only the listed shapes are used */ }
  return letters;
}
/**
 * Alternate shapes (such as a ba with its dot a little lower) are not in the table. Their outlines are
 * the same as the normal letter's with the dots shifted, so they take its character.
 */
function addAlternates(view, letters) {
  const tables = {};
  for (let i = 0, count = view.getUint16(4); i < count; i++) {
    const entry = 12 + i * 16;
    tables[String.fromCharCode(...[0, 1, 2, 3].map(at => view.getUint8(entry + at)))] = view.getUint32(entry + 8);
  }
  const { head, maxp, loca, glyf } = tables;
  if (!head || !maxp || !loca || !glyf) return;
  const near = 0.2 * view.getUint16(head + 18), wide = view.getUint16(head + 50) === 1;
  const place = glyph => wide ? view.getUint32(loca + 4 * glyph) : 2 * view.getUint16(loca + 2 * glyph);
  // Each outline of a shape as a box: [left, bottom, width, height].
  const boxesOf = (glyph, depth = 0) => {
    let at = glyf + place(glyph);
    if (place(glyph + 1) === place(glyph) || depth > 3) return [];
    const count = view.getInt16(at), boxes = [];
    at += 10;
    if (count < 0) {
      for (let flags = 0x20; flags & 0x20;) {
        flags = view.getUint16(at);
        const words = flags & 1;
        if (!(flags & 2) || flags & 0xC8) return []; // scaled or turned pieces are left alone
        const x = words ? view.getInt16(at + 4) : view.getInt8(at + 4), y = words ? view.getInt16(at + 6) : view.getInt8(at + 5);
        for (const [left, bottom, width, height] of boxesOf(view.getUint16(at + 2), depth + 1)) boxes.push([left + x, bottom + y, width, height]);
        at += words ? 8 : 6;
      }
      return boxes;
    }
    const ends = Array.from({ length: count }, (_, i) => view.getUint16(at + 2 * i));
    const total = ends[count - 1] + 1, flags = [];
    at += 2 * count;
    at += 2 + view.getUint16(at);
    while (flags.length < total) {
      const flag = view.getUint8(at++);
      flags.push(flag);
      if (flag & 8) for (let repeat = view.getUint8(at++); repeat > 0; repeat--) flags.push(flag);
    }
    const along = (short, same) => {
      let value = 0;
      return flags.map(flag => {
        if (flag & short) value += (flag & same ? 1 : -1) * view.getUint8(at++);
        else if (!(flag & same)) { value += view.getInt16(at); at += 2; }
        return value;
      });
    };
    const xs = along(2, 16), ys = along(4, 32);
    ends.forEach((end, i) => {
      const from = i ? ends[i - 1] + 1 : 0, x = xs.slice(from, end + 1), y = ys.slice(from, end + 1);
      if (!x.length) return;
      const left = Math.min(...x), bottom = Math.min(...y);
      boxes.push([left, bottom, Math.max(...x) - left, Math.max(...y) - bottom]);
    });
    return boxes;
  };
  const bigFirst = boxes => boxes.sort((p, q) => q[2] * q[3] - p[2] * p[3]);
  const known = [...letters.keys()].map(glyph => ({ glyph, boxes: bigFirst(boxesOf(glyph)) })).filter(item => item.boxes.length);
  const found = [];
  for (let glyph = 1, count = view.getUint16(maxp + 4); glyph < count; glyph++) {
    if (letters.has(glyph) || place(glyph + 1) === place(glyph) || view.getInt16(glyf + place(glyph)) >= 0) continue;
    const boxes = bigFirst(boxesOf(glyph));
    let match, best = near;
    for (const other of boxes.length ? known : []) {
      if (other.boxes.length !== boxes.length) continue;
      // The letter's body must be the same shape in the same place; only its dots may sit a little higher or lower.
      const alike = boxes.every((box, i) => Math.abs(box[2] - other.boxes[i][2]) < 0.1 * near && Math.abs(box[3] - other.boxes[i][3]) < 0.1 * near);
      if (!alike || Math.hypot(boxes[0][0] - other.boxes[0][0], boxes[0][1] - other.boxes[0][1]) > 0.15 * near) continue;
      const shift = Math.max(...boxes.map((box, i) => Math.hypot(box[0] - other.boxes[i][0], box[1] - other.boxes[i][1])));
      if (shift < best) { best = shift; match = other; }
    }
    if (match) found.push([glyph, letters.get(match.glyph)]);
  }
  for (const [glyph, own] of found) letters.set(glyph, own);
  const last = view.getUint16(maxp + 4);
  letters.isDrawn = glyph => glyph < last && place(glyph + 1) !== place(glyph);
}

const fromHex = hex => {
  let text = '';
  for (let i = 0; i + 4 <= hex.length; i += 4) text += String.fromCharCode(parseInt(hex.slice(i, i + 4), 16));
  return hex.length === 2 ? String.fromCharCode(parseInt(hex, 16)) : text;
};
/** The PDF's own letter list (ToUnicode): code → characters. */
export function parseLetterList(source) {
  const list = new Map();
  let digits = 4;
  for (const [, body] of source.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const [, code, text] of body.matchAll(/<\s*([\da-f]+)\s*>\s*<([\da-f\s]*)>/gi)) {
      digits = code.length;
      list.set(parseInt(code, 16), fromHex(text.replace(/\s/g, '')));
    }
  }
  for (const [, body] of source.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const [, first, last, one, many] of body.matchAll(/<\s*([\da-f]+)\s*>\s*<\s*([\da-f]+)\s*>\s*(?:<([\da-f\s]*)>|\[([^\]]*)\])/gi)) {
      digits = first.length;
      const start = parseInt(first, 16), end = Math.min(parseInt(last, 16), start + 0xFFFF);
      const texts = many === undefined ? null : [...many.matchAll(/<([\da-f\s]*)>/gi)].map(match => fromHex(match[1].replace(/\s/g, '')));
      const base = texts ? '' : fromHex(one.replace(/\s/g, ''));
      for (let code = start; code <= end; code++) {
        const text = texts ? texts[code - start]
          : base && base.slice(0, -1) + String.fromCharCode(base.charCodeAt(base.length - 1) + code - start);
        if (text !== undefined) list.set(code, text);
      }
    }
  }
  return { list, digits };
}
function writeLetterList({ list, digits }) {
  const hex = (value, length) => value.toString(16).toUpperCase().padStart(length, '0');
  const rows = [...list].map(([code, text]) => '<' + hex(code, digits) + '> <'
    + Array.from({ length: text.length }, (_, i) => hex(text.charCodeAt(i), 4)).join('') + '>');
  let out = '/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CMapName /Adobe-Identity-UCS def\n/CMapType 2 def\n'
    + '1 begincodespacerange\n<' + '0'.repeat(digits) + '> <' + 'F'.repeat(digits) + '>\nendcodespacerange\n';
  for (let i = 0; i < rows.length; i += 100) {
    const part = rows.slice(i, i + 100);
    out += part.length + ' beginbfchar\n' + part.join('\n') + '\nendbfchar\n';
  }
  return out + 'endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend\n';
}

/** Corrects one letter list in place, from the font's own table where there is one. Returns true when it changed. */
export function correctLetters(list, letters) {
  let changed = false;
  const same = text => text.normalize('NFKC');
  // Only a font that really lists Arabic letters is trusted; some small fonts carry a made-up table.
  let arabic = 0, agree = 0;
  for (const [code, text] of list) {
    const own = letters?.get(code);
    if (!own?.some(char => ARABIC.test(char))) continue;
    arabic++;
    if (own.some(char => same(char) === same(text))) agree++;
  }
  if (letters && arabic >= 4 && agree / arabic >= 0.4) {
    for (const [code, own] of letters) {
      const text = list.get(code);
      if (text !== undefined && own.some(char => same(char) === same(text))) continue;
      if (text === undefined && !ARABIC.test(own[0])) continue;
      // A Farsi yeh and an Arabic yeh often share one shape; the Arabic letter is the usual one.
      const pick = own.find(char => /[\u0600-\u064A\u064B-\u0669\uFE70-\uFEFC]/.test(char)) || own[0];
      list.set(code, pick);
      changed = true;
    }
    // The rest of a list that proved wrong can't be relied on either.
    if (arabic - agree >= 2 && letters.isDrawn) {
      for (const [code, text] of list) if (!letters.has(code) && letters.isDrawn(code)) list.set(code, text.trim() + UNSURE);
    }
  }
  // Lam and alef drawn as one shape: as two letters they are read back in the wrong order.
  for (const [code, text] of list) if (LAM_ALEF[text]) { list.set(code, LAM_ALEF[text]); changed = true; }
  return changed;
}

/* Calibri draws some Arabic letter pairs as one shape without dots, and the dots as shapes of their own. Word lists
   these shapes as a single wrong letter. Each gets a stand-in here (unused letters U+0750 to U+0760), and
   joinedLetters() turns the stand-ins back into words once the reading order is known. */
const DOTS = new Map([[6247, '\u0750'], [6248, '\u0751'], [6251, '\u0752'], [6293, '\u0753'], [6292, '\u0754'], [6301, '\u0755']]);
const PAIRS = new Map([[6338, '\u0758'], [6339, '\u0759'], [6340, '\u0759'], [6341, '\u075A'], [6342, '\u075A'], [6348, '\u075B'], [6349, '\u075C'], [6350, '\u075C'], [6355, '\u075D'], [6359, '\u075E'], [6362, '\u075F'], [6363, '\u075F'], [6368, '\u0760'], [6370, '\u0760']]);
function standIns(list) {
  if ([...LISTED].filter(([code, text]) => list.has(code) && list.get(code) !== text).length) return false;
  let changed = false;
  for (const [code, sign] of [...DOTS, ...PAIRS]) if (list.has(code)) { list.set(code, sign); changed = true; }
  return changed;
}

// These numbers only hold for the Calibri that Word lists in this very way.
const LISTED = new Map([[6338, 'ي'], [6339, 'سر'], [6340, 'ش'], [6341, 'ض'], [6342, 'صر'], [6348, 'ي'], [6349, 'ب'], [6350, 'ت'], [6355, 'س'], [6359, 'ط'], [6362, 'ف'], [6363, 'ق'], [6368, 'لى'], [6370, 'لى']]);
const isSign = char => char >= '\u0750' && char <= '\u0755', isPair = char => char >= '\u0758' && char <= '\u0760';
/** Two letters for a stand-in, chosen by the dots that were drawn with it. */
function lettersOf(pair, signs) {
  const has = sign => signs.includes(sign), above = signs.filter(s => s === '\u0750').length;
  const tooth = spare => has('\u0753') ? 'ي' : has('\u0754') ? 'ب' : has('\u0751') ? 'ت' : has('\u0752') ? 'ث' : above > spare ? 'ن' : 'ي', last = has('\u0755') ? 'ي' : 'ى';
  switch (pair) {
    case '\u0758': return tooth(0) + 'ر';
    case '\u0759': return has('\u0752') ? 'شر' : 'سر';
    case '\u075A': return above ? 'ضر' : 'صر';
    case '\u075B': return tooth(1) + 'ن';
    case '\u075C': return tooth(0) + last;
    case '\u075D': return (has('\u0752') ? 'ش' : 'س') + last;
    case '\u075E': return (above ? 'ظ' : 'ط') + last;
    case '\u075F': return (has('\u0751') ? 'ق' : 'ف') + last;
    default: return 'ل' + last;
  }
}
/** Turns the stand-ins of correctedPage(…, { joined: true }) into letters. pieces: [{ str, x0, x1, y, size }], changed in place. */
export function joinedLetters(pieces) {
  const signs = [], pairs = [];
  for (const piece of pieces) {
    const chars = [...piece.str];
    if (!chars.some(c => isSign(c) || isPair(c))) continue;
    const spot = i => piece.x1 - (i + 0.5) / chars.length * (piece.x1 - piece.x0); // right to left
    chars.forEach((c, i) => { if (isSign(c)) signs.push({ c, x: spot(i), y: piece.y, size: piece.size }); else if (isPair(c)) pairs.push({ piece, i, c, x: spot(i), signs: [] }); });
    piece.chars = chars.map(c => isSign(c) ? '' : c);
  }
  for (const sign of signs) {
    const home = pairs.filter(p => Math.abs(p.piece.y - sign.y) < sign.size && sign.x > p.piece.x0 - sign.size && sign.x < p.piece.x1 + sign.size)
      .sort((a, b) => Math.abs(a.x - sign.x) - Math.abs(b.x - sign.x))[0];
    if (home && Math.abs(home.x - sign.x) < 1.6 * sign.size) home.signs.push(sign.c);

  }
  for (const pair of pairs) pair.piece.chars[pair.i] = lettersOf(pair.c, pair.signs);
  for (const piece of pieces) if (piece.chars) { piece.str = piece.chars.join(''); delete piece.chars; }
}

function correctFont(PDFLib, context, font, joined) {
  const { PDFName, PDFDict, PDFArray, PDFRawStream, decodePDFRawStream } = PDFLib;
  const read = stream => stream instanceof PDFRawStream ? decodePDFRawStream(stream).decode() : null;
  const stored = read(font.lookup(PDFName.of('ToUnicode')));
  if (!stored) return false;
  const letterList = parseLetterList(new TextDecoder('latin1').decode(stored));
  if (![...letterList.list.values()].some(text => ARABIC.test(text))) return false;
  let letters;
  const parts = font.lookup(PDFName.of('DescendantFonts'));
  const inner = parts instanceof PDFArray ? parts.lookup(0) : null;
  if (inner instanceof PDFDict && String(font.lookup(PDFName.of('Encoding'))) === '/Identity-H') {
    const order = inner.lookup(PDFName.of('CIDToGIDMap')); // anything but Identity numbers its shapes differently
    const about = inner.lookup(PDFName.of('FontDescriptor'));
    const file = about instanceof PDFDict && read(about.lookup(PDFName.of('FontFile2')));
    if (file && (!order || String(order) === '/Identity')) letters = fontLetters(file);
  }
  const calibri = joined && /^\/([A-Z]{6}\+)?Calibri(-Bold)?$/.test(String(font.get(PDFName.of('BaseFont')))) && standIns(letterList.list);
  if (!correctLetters(letterList.list, letters) && !calibri) return false;
  font.set(PDFName.of('ToUnicode'), context.register(context.flateStream(writeLetterList(letterList))));
  return true;
}

/** A copy of one page (as PDF bytes) whose Arabic letters read correctly, or null when nothing was wrong. */
export async function correctedPage(PDFLib, source, index, { joined = false } = {}) {
  const { PDFDocument, PDFName, PDFDict } = PDFLib;
  const copy = await PDFDocument.create({ updateMetadata: false });
  const [page] = await copy.copyPages(source, [index]);
  copy.addPage(page);
  const { context } = copy;
  let changed = false;
  for (const [, object] of context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFDict) || !object.has(PDFName.of('ToUnicode'))) continue;
    try { if (correctFont(PDFLib, context, object, joined)) changed = true; } catch { /* this font stays as it is */ }
  }
  return changed ? copy.save({ updateFieldAppearances: false }) : null;
}

/** Stretching marks between letters only fill a justified line; they are left out of the words. */
export const withoutStretch = text => hasRtl(text) ? text.replace(/(?<=[\u0620-\u065F])\u0640+(?=[\u0620-\u065F])/g, '') : text;

/** Some PDFs list brackets by their drawn shape, which is the mirror image of the character in Arabic text. */
export function straightBrackets(text) {
  if (!hasRtl(text)) return text;
  let right = 0, wrong = 0;
  for (const match of text.matchAll(/[()[\]]/g)) {
    const before = !match.index || /[\s([]/.test(text[match.index - 1]);
    const after = match.index === text.length - 1 || /[\s.,،؛:)\]]/.test(text[match.index + 1]);
    if (before === after) continue;
    if (before === /[([]/.test(match[0])) right++; else wrong++;
  }
  return wrong > right ? text.replace(/[()[\]]/g, char => ({ '(': ')', ')': '(', '[': ']', ']': '[' })[char]) : text;
}
