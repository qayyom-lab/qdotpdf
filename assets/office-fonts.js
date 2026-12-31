// Stage 1.53: finds the real font behind names such as "CIDFont+F1", so bold and the letter style are kept.
// First the font file inside the PDF is asked for its own name and weight. If it says nothing, its letters are
// measured: thick stems are bold, and letter widths tell Calibri, Arial and Times New Roman apart.
export const WIDTHS = { // widths of a to z in thousandths of the letter size
  Arial: [556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500],
  'Arial/b': [556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500],
  'Times New Roman': [444, 500, 444, 500, 444, 333, 500, 500, 278, 278, 500, 278, 778, 500, 500, 500, 500, 333, 389, 278, 500, 500, 722, 500, 500, 444],
  'Times New Roman/b': [500, 556, 444, 556, 444, 333, 500, 556, 278, 333, 556, 278, 833, 556, 500, 556, 556, 444, 389, 333, 556, 500, 722, 500, 500, 444],
  Calibri: [479, 525, 423, 525, 498, 305, 471, 525, 229, 239, 455, 229, 799, 525, 527, 525, 525, 349, 391, 335, 525, 452, 715, 433, 453, 395],
  'Calibri/b': [494, 537, 418, 537, 503, 316, 474, 537, 246, 255, 480, 246, 813, 537, 538, 537, 537, 355, 399, 347, 537, 473, 745, 459, 474, 397]
};
const text = (bytes, from, length, wide) => {
  let out = '';
  for (let i = from; i < from + length; i += wide ? 2 : 1) out += String.fromCharCode(wide ? bytes[i] << 8 | bytes[i + 1] : bytes[i]);
  return out;
};
/** The name and weight written inside a TrueType or OpenType file. */
function insideOf(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), out = {};
  const count = view.getUint16(4);
  if (count > 60) return out;
  for (let i = 0; i < count; i++) {
    const at = 12 + i * 16, tag = text(bytes, at, 4), start = view.getUint32(at + 8);
    if (tag === 'OS/2') out.weight = view.getUint16(start + 4);
    if (tag === 'head') out.style = view.getUint16(start + 44);
    if (tag === 'name') {
      const names = view.getUint16(start + 2), store = start + view.getUint16(start + 4), found = {};
      for (let n = 0; n < names; n++) {
        const row = start + 6 + n * 12, id = view.getUint16(row + 6);
        if (id === 1 || id === 4 || id === 6) found[id] ||= text(bytes, store + view.getUint16(row + 10), view.getUint16(row + 8), view.getUint16(row) !== 1);
      }
      out.name = found[4] || found[6] || found[1];
    }
  }
  return out;
}
const asked = new WeakMap();
/** Every font of the PDF that carries its own file: name in the PDF → { name, weight, style }. */
export function fontFiles(PDFLib, pdf) {
  if (asked.has(pdf)) return asked.get(pdf);
  const { PDFName, PDFDict, PDFRawStream, decodePDFRawStream } = PDFLib, found = new Map();
  asked.set(pdf, found);
  const read = object => {
    const file = object.get(PDFName.of('FontFile2')) || object.get(PDFName.of('FontFile3')), name = object.get(PDFName.of('FontName'));
    if (!file || !name) return;
    try {
      const stream = pdf.context.lookup(file);
      if (!(stream instanceof PDFRawStream)) return;
      const facts = insideOf(decodePDFRawStream(stream).decode());
      if (facts.name || facts.weight) found.set(name.decodeText?.() || String(name).slice(1), facts);
    } catch { /* measured from its letters instead */ }
  };
  for (const [, object] of pdf.context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFDict)) continue;
    read(object);
    try { // "Microsoft Print to PDF" writes the facts inside the font itself
      const list = object.get(PDFName.of('DescendantFonts')) && object.lookup(PDFName.of('DescendantFonts')), inner = list ? list.lookup(0) : object, facts = inner?.get?.(PDFName.of('FontDescriptor'));
      if (facts instanceof PDFDict) read(facts);
    } catch { /* measured from its letters instead */ }
  }
  return found;
}
/** Bold and family judged by the drawn letters. `glyphs`: letter → { char, width }. */
export function measureFont(loadedName, glyphs) {
  const out = {};
  const letters = [...glyphs].filter(([letter]) => /^[a-z]$/.test(letter));
  if (letters.length >= 6) {
    let best = Infinity;
    for (const [key, widths] of Object.entries(WIDTHS)) {
      const off = letters.reduce((n, [letter, g]) => n + Math.abs(g.width - widths[letter.charCodeAt(0) - 97]), 0) / letters.length;
      if (off < best) { best = off; if (off < 14) [out.family] = key.split('/'); }
    }
  }
  // Width of the upright strokes, in parts of the letter size.
  const canvas = document.createElement('canvas'), context = canvas.getContext('2d', { willReadFrequently: true });
  canvas.width = 260; canvas.height = 260;
  const stems = [];
  for (const letter of 'lIiHhnTtEFrLdbpk1') {
    const glyph = glyphs.get(letter);
    if (!glyph || stems.length > 6) continue;
    context.fillStyle = '#fff'; context.fillRect(0, 0, 260, 260);
    context.fillStyle = '#000'; context.font = '200px "' + loadedName + '"'; context.fillText(glyph.char, 30, 200);
    const runs = [];
    for (const y of 'it'.includes(letter) ? [150, 160, 165] : [135, 150, 165]) { // through the small letters
      const row = context.getImageData(0, y, 260, 1).data;
      let run = 0;
      for (let x = 0; x < 260; x++) { if (row[x * 4] < 128) run++; else if (run) { runs.push(run); break; } }
    }
    if (runs.length) stems.push(runs.sort((a, b) => a - b)[runs.length >> 1] / 200);
  }
  stems.sort((a, b) => a - b);
  if (stems.length >= 2) { out.stem = stems[stems.length >> 1]; out.bold = out.stem > 0.112 && out.stem < 0.3; }
  canvas.width = canvas.height = 0;
  return out;
}
