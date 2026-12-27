// Stage 1.56: turns one picture inside a PDF into a gray (or black and white) one, at its own size in dots.
import { Unsupported, undoPredictor, unpackBits } from './pdf-functions.js?v=stage-1-56';

const stop = text => { throw new Unsupported(text); };

/* ---------- a JPEG with one part, gray ---------- */
const ZIGZAG = [0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63];
const LUMA = [16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29, 51, 87, 80, 62, 18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92, 49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99];
const DC_COUNTS = [0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0], DC_VALUES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const AC_COUNTS = [0, 2, 1, 3, 3, 2, 4, 3, 5, 5, 4, 4, 0, 0, 1, 125];
const AC_VALUES = [1, 2, 3, 0, 4, 17, 5, 18, 33, 49, 65, 6, 19, 81, 97, 7, 34, 113, 20, 50, 129, 145, 161, 8, 35, 66, 177, 193, 21, 82, 209, 240, 36, 51, 98, 114, 130, 9, 10, 22, 23, 24, 25, 26, 37, 38, 39, 40, 41, 42, 52, 53, 54, 55, 56, 57, 58, 67, 68, 69, 70, 71, 72, 73, 74,
  83, 84, 85, 86, 87, 88, 89, 90, 99, 100, 101, 102, 103, 104, 105, 106, 115, 116, 117, 118, 119, 120, 121, 122, 131, 132, 133, 134, 135, 136, 137, 138, 146, 147, 148, 149, 150, 151, 152, 153, 154, 162, 163, 164, 165, 166, 167, 168, 169, 170, 178, 179, 180, 181, 182, 183, 184, 185, 186,
  194, 195, 196, 197, 198, 199, 200, 201, 202, 210, 211, 212, 213, 214, 215, 216, 217, 218, 225, 226, 227, 228, 229, 230, 231, 232, 233, 234, 241, 242, 243, 244, 245, 246, 247, 248, 249, 250];
function codesOf(counts, values) {
  const codes = [];
  let code = 0, at = 0;
  counts.forEach((count, i) => { for (let k = 0; k < count; k++) codes[values[at++]] = [code++, i + 1]; code <<= 1; });
  return codes;
}
const DC = codesOf(DC_COUNTS, DC_VALUES), AC = codesOf(AC_COUNTS, AC_VALUES);
const COS = Float32Array.from({ length: 64 }, (_, i) => Math.cos((2 * (i & 7) + 1) * (i >> 3) * Math.PI / 16) * (i >> 3 ? .5 : Math.SQRT1_2 / 2));

export function grayJpeg(gray, width, height, quality) {
  const scale = quality < 50 ? 5000 / quality : 200 - quality * 2;
  const table = LUMA.map(value => Math.max(1, Math.min(255, Math.floor((value * scale + 50) / 100))));
  let out = new Uint8Array(Math.max(4096, width * height >> 2)), at = 0, held = 0, have = 0;
  const room = more => { if (at + more > out.length) { const bigger = new Uint8Array(out.length * 2 + more); bigger.set(out); out = bigger; } };
  const word = value => { out[at++] = value >> 8; out[at++] = value & 255; };
  const list = values => { for (const value of values) out[at++] = value; };
  word(0xFFD8); list([0xFF, 0xE0, 0, 16, 74, 70, 73, 70, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]);
  word(0xFFDB); word(67); list([0]); list(ZIGZAG.map(i => table[i]));
  word(0xFFC0); word(11); list([8]); word(height); word(width); list([1, 1, 0x11, 0]);
  word(0xFFC4); word(19 + DC_VALUES.length); list([0]); list(DC_COUNTS); list(DC_VALUES);
  word(0xFFC4); word(19 + AC_VALUES.length); list([0x10]); list(AC_COUNTS); list(AC_VALUES);
  word(0xFFDA); word(8); list([1, 1, 0, 0, 63, 0]);
  const put = (value, length) => {
    held = held << length | value; have += length;
    while (have >= 8) { const byte = held >> have - 8 & 255; out[at++] = byte; if (byte === 255) out[at++] = 0; have -= 8; }
    held &= (1 << have) - 1;
  };
  const amount = (value, size) => put(value < 0 ? value + (1 << size) - 1 : value, size);
  const block = new Float32Array(64), half = new Float32Array(64), result = new Int32Array(64);
  let last = 0;
  for (let by = 0; by < height; by += 8) for (let bx = 0; bx < width; bx += 8) {
    for (let y = 0; y < 8; y++) { const row = Math.min(height - 1, by + y) * width; for (let x = 0; x < 8; x++) block[y * 8 + x] = gray[row + Math.min(width - 1, bx + x)] - 128; }
    for (let y = 0; y < 64; y += 8) for (let u = 0; u < 8; u++) { let sum = 0; for (let x = 0; x < 8; x++) sum += block[y + x] * COS[u * 8 + x]; half[y + u] = sum; }
    for (let v = 0; v < 8; v++) for (let u = 0; u < 8; u++) { let sum = 0; for (let y = 0; y < 8; y++) sum += half[y * 8 + u] * COS[v * 8 + y]; result[v * 8 + u] = Math.round(sum / table[v * 8 + u]); }
    room(512);
    const change = result[0] - last; last = result[0];
    let size = change ? 32 - Math.clz32(Math.abs(change)) : 0;
    put(...DC[size]); if (size) amount(change, size);
    let zeros = 0;
    for (let i = 1; i < 64; i++) {
      const value = result[ZIGZAG[i]];
      if (!value) { zeros++; continue; }
      while (zeros > 15) { put(...AC[0xF0]); zeros -= 16; }
      size = 32 - Math.clz32(Math.abs(value));
      put(...AC[zeros << 4 | size]); amount(value, size); zeros = 0;
    }
    if (zeros) put(...AC[0]);
  }
  if (have) put((1 << 8 - have) - 1, 8 - have);
  room(2); word(0xFFD9);
  return out.slice(0, at);
}

/** Rows stored as differences (PNG way): pictures of screens and drawings pack much smaller. */
function packRows(gray, width, height) {
  const out = new Uint8Array((width + 1) * height), tries = [0, 1, 2, 4].map(type => ({ type, row: new Uint8Array(width) }));
  for (let y = 0; y < height; y++) {
    const from = y * width;
    let best, least = Infinity;
    for (const { type, row } of tries) {
      let sum = 0;
      for (let x = 0; x < width; x++) {
        const a = x ? gray[from + x - 1] : 0, b = y ? gray[from + x - width] : 0;
        let guess = type === 1 ? a : type === 2 ? b : 0;
        if (type === 4) { const c = x && y ? gray[from + x - width - 1] : 0, p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); guess = pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
        const value = row[x] = gray[from + x] - guess; sum += value > 127 ? 256 - value : value;
      }
      if (sum < least) { least = sum; best = type; if (!sum) break; }
    }
    out[y * (width + 1)] = best; out.set(tries.find(t => t.type === best).row, y * (width + 1) + 1);
  }
  return out;
}

/* ---------- reading ---------- */
/** Leaves out the camera data: a browser would turn the photo by it, a PDF does not. Returns the number of color parts too. */
function plainJpeg(bytes) {
  const keep = [bytes.subarray(0, 2)];
  let at = 2, parts = 0;
  while (at + 4 <= bytes.length) {
    if (bytes[at] !== 0xFF) stop('A photo that cannot be read.');
    const mark = bytes[at + 1];
    if (mark === 0xFF) { at++; continue; }
    const end = at + 2 + (bytes[at + 2] << 8 | bytes[at + 3]);
    if (mark >= 0xC0 && mark <= 0xCF && ![0xC4, 0xC8, 0xCC].includes(mark)) parts = bytes[at + 9];
    if (mark === 0xDA) { keep.push(bytes.subarray(at)); break; }
    if (!(mark >= 0xE1 && mark <= 0xED)) keep.push(bytes.subarray(at, end));
    at = end;
  }
  return { blob: new Blob(keep, { type: 'image/jpeg' }), parts };
}
async function jpegLight(bytes, space, decode) {
  let width, height;
  const { blob, parts } = plainJpeg(bytes);
  if (parts !== space.n || parts === 4 || !parts) return null; // print colors: browsers do not agree about these
  const picture = await createImageBitmap(blob, { colorSpaceConversion: 'none' });
  try {
    ({ width, height } = picture); // some files give another size than the photo has
    if (width * height > 1.2e8) stop('A picture this large.');
    const light = new Uint8Array(width * height), strip = document.createElement('canvas'), tall = Math.max(1, Math.min(height, Math.floor(4e6 / width)));
    strip.width = width; strip.height = tall;
    const ctx = strip.getContext('2d', { willReadFrequently: true });
    const simple = !decode && (space.kind === 'rgb' || space.kind === 'gray'), known = new Map();
    for (let top = 0, i = 0; top < height; top += tall) {
      const rows = Math.min(tall, height - top);
      ctx.drawImage(picture, 0, -top);
      const pixels = ctx.getImageData(0, 0, width, rows).data;
      if (top === 0 && !pixels[3]) stop('This browser cannot draw a photo this large.');
      for (let k = 0; k < pixels.length; k += 4, i++) {
        const r = pixels[k], g = pixels[k + 1], b = pixels[k + 2];
        if (simple) { light[i] = Math.round(.2126 * r + .7152 * g + .0722 * b); continue; }
        const key = r << 16 | g << 8 | b;
        let value = known.get(key);
        if (value === undefined) { value = Math.round(255 * space.light(scaled([r, g, b].slice(0, space.n), 255, space, decode))); if (known.size < 2e5) known.set(key, value); }
        light[i] = value;
      }
    }
    strip.width = strip.height = 0;
    return { light, width, height };
  } finally { picture.close?.(); }
}
const scaled = (values, top, space, decode) => values.map((value, i) => decode ? decode[2 * i] + value / top * (decode[2 * i + 1] - decode[2 * i])
  : space.kind === 'indexed' ? value : space.ranges ? space.ranges[2 * i] + value / top * (space.ranges[2 * i + 1] - space.ranges[2 * i]) : value / top);

function rawLight(bytes, width, height, bits, space, decode) {
  const n = space.n, count = width * height, top = 2 ** bits - 1, light = new Uint8Array(count);
  if (bytes.length < Math.floor(Math.ceil(width * n * bits / 8) * height * .98)) stop('A picture with missing data.');
  const values = unpackBits(bytes, bits, count * n, width * n);
  if (n === 1 && bits <= 8) {
    const table = Uint8Array.from({ length: top + 1 }, (_, v) => Math.round(255 * space.light(scaled([v], top, space, decode))));
    for (let i = 0; i < count; i++) light[i] = table[values[i]];
  } else if (space.kind === 'rgb' && bits === 8 && !decode) {
    for (let i = 0, k = 0; i < count; i++, k += 3) light[i] = Math.round(.2126 * values[k] + .7152 * values[k + 1] + .0722 * values[k + 2]);
  } else {
    const known = new Map();
    for (let i = 0, k = 0; i < count; i++, k += n) {
      let key = 0;
      for (let j = 0; j < n; j++) key = key * 256 + (bits > 8 ? values[k + j] / top * 255 | 0 : values[k + j]);
      let value = known.get(key);
      if (value === undefined) { value = Math.round(255 * space.light(scaled(Array.from(values.slice(k, k + n)), top, space, decode))); if (known.size < 2e5) known.set(key, value); }
      light[i] = value;
    }
  }
  return light;
}

/** Lets the PDF viewer unpack what this file cannot: photos in print colors, JPEG 2000, fax and JBIG2. */
async function viewerLight({ PDFLib, pdfjs, settings, context, stream, kind, width, height }) {
  const doc = await PDFLib.PDFDocument.create(), K = PDFLib.PDFName.of, dict = stream.dict.clone(context);
  for (const key of ['SMask', 'Mask', 'OC', 'Metadata', 'Alternates', 'OPI', 'StructParent']) dict.delete(K(key));
  if (kind) dict.set(K('ColorSpace'), kind);
  const picture = doc.context.register(PDFLib.PDFObjectCopier.for(context, doc.context).copy(PDFLib.PDFRawStream.of(dict, stream.contents ?? stream.getContents())));
  const scale = Math.max(1, width / 7000, height / 7000), page = doc.addPage([width / scale, height / scale]); // a page has a largest size
  page.node.set(K('Resources'), doc.context.obj({ XObject: { P: picture } }));
  page.node.set(K('Contents'), doc.context.register(doc.context.stream(`${width / scale} 0 0 ${height / scale} 0 0 cm /P Do`)));
  const task = pdfjs.getDocument({ data: await doc.save(), ...settings }), canvas = document.createElement('canvas');
  try {
    const shown = await (await task.promise).getPage(1), steps = await shown.getOperatorList();
    if (!steps.fnArray.some(step => step === pdfjs.OPS.paintImageXObject || step === pdfjs.OPS.paintInlineImageXObject)) stop('A picture that cannot be read.');
    canvas.width = width; canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    await shown.render({ canvasContext: ctx, viewport: shown.getViewport({ scale }), background: '#fff' }).promise;
    const light = new Uint8Array(width * height), tall = Math.max(1, Math.floor(4e6 / width));
    for (let top = 0, i = 0; top < height; top += tall) {
      const pixels = ctx.getImageData(0, top, width, Math.min(tall, height - top)).data;
      for (let k = 0; k < pixels.length; k += 4) light[i++] = Math.round(.2126 * pixels[k] + .7152 * pixels[k + 1] + .0722 * pixels[k + 2]);
    }
    return light;
  } finally { void task.destroy(); canvas.width = canvas.height = 0; }
}

/** Small black and white pictures get more dots, or their edges turn into stairs. */
function enlarge(light, width, height, times) {
  const w = width * times, h = height * times, out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const fy = Math.max(0, Math.min(height - 1, (y + .5) / times - .5)), y0 = Math.floor(fy), y1 = Math.min(height - 1, y0 + 1), py = fy - y0;
    for (let x = 0; x < w; x++) {
      const fx = Math.max(0, Math.min(width - 1, (x + .5) / times - .5)), x0 = Math.floor(fx), x1 = Math.min(width - 1, x0 + 1), px = fx - x0;
      out[y * w + x] = (light[y0 * width + x0] * (1 - px) + light[y0 * width + x1] * px) * (1 - py) + (light[y1 * width + x0] * (1 - px) + light[y1 * width + x1] * px) * py;
    }
  }
  return { light: out, width: w, height: h };
}

/** Unpacks a picture: how light every dot is, 0 to 255. */
async function readPicture({ PDFLib, read, context, stream, spaceOf, look }) {
  const dict = stream.dict, bits = read.number(read.get(dict, 'BitsPerComponent', 'BPC'), 8), found = read.get(dict, 'Filter', 'F');
  let width = read.number(read.get(dict, 'Width', 'W'), 0), height = read.number(read.get(dict, 'Height', 'H'), 0);
  if (!width || !height || width * height > 1.2e8) stop('A picture this large.');
  const long = { DCT: 'DCTDecode', Fl: 'FlateDecode', LZW: 'LZWDecode', RL: 'RunLengthDecode', AHx: 'ASCIIHexDecode', A85: 'ASCII85Decode', CCF: 'CCITTFaxDecode' };
  const filters = (read.name(found) ? [read.name(found)] : read.list(found)?.map(read.name) ?? []).map(name => long[name] ?? name), last = filters.at(-1);
  const kind = read.get(dict, 'ColorSpace', 'CS'), space = kind ? spaceOf(kind) : last === 'JPXDecode' ? { kind: 'its own' } : stop('A picture without a color space.');
  const photo = last === 'DCTDecode' || last === 'JPXDecode';
  if (space.kind === 'gray' && (look.same || bits === 1)) return { unchanged: true };
  const list = read.numbers(read.get(dict, 'Decode', 'D')), plain = space.kind === 'indexed' ? [0, 2 ** bits - 1] : space.ranges ?? Array.from({ length: (space.n ?? 0) * 2 }, (_, i) => i & 1);
  const decode = list && list.some((value, i) => value !== plain[i]) ? list : null;
  const params = read.get(dict, 'DecodeParms', 'DP'), param = i => { const one = params instanceof read.PDFArray ? params.lookup(i) : filters.length === 1 ? params : undefined; return one instanceof read.PDFDict ? one : undefined; };
  const readable = ['FlateDecode', 'LZWDecode', 'ASCII85Decode', 'ASCIIHexDecode', 'RunLengthDecode'], packed = last === 'DCTDecode' ? filters.slice(0, -1) : filters;
  const start = stream.contents ?? stream.getContents();
  if (!packed.some(name => !readable.includes(name)) && !packed.some((_, i) => i < packed.length - 1 && param(i) && read.number(read.get(param(i), 'Predictor'), 1) > 1)) {
    let bytes = packed.length ? PDFLib.decodePDFRawStream(PDFLib.PDFRawStream.of(context.obj({ Filter: packed }), start)).decode() : start;
    if (last === 'DCTDecode') {
      const seen = await jpegLight(bytes, space, decode);
      if (seen) return { ...seen, photo };
    } else {
      if (packed.length && param(packed.length - 1)) bytes = undoPredictor(bytes, read, param(packed.length - 1));
      return { light: rawLight(bytes, width, height, bits, space, decode), width, height, photo };
    }
  }
  if (width * height > 4e7 || Math.max(width, height) > 16000) stop('A picture this large.');
  return { light: await viewerLight({ PDFLib, ...look.viewer, context, stream, kind, width, height }), width, height, photo };
}
/** One bit a dot. */
function packDots(isWhite, width, height) {
  const row = Math.ceil(width / 8), dots = new Uint8Array(row * height);
  for (let y = 0, i = 0; y < height; y++) for (let x = 0; x < width; x++, i++) if (isWhite(i)) dots[y * row + (x >> 3)] |= 128 >> (x & 7);
  return dots;
}

/** Returns the new picture for `stream`, or `stream` itself when it needs no change. `look` = { table, bw, same, jpeg, viewer: { pdfjs, settings } }. */
export async function grayPicture({ PDFLib, read, context, stream, spaceOf, look, seen: through = 1 }) {
  const { PDFName } = PDFLib, K = PDFName.of, dict = stream.dict;
  if (read.yes(read.get(dict, 'ImageMask', 'IM'))) return stream;
  if (read.get(dict, 'Mask') instanceof read.PDFArray) stop('A picture with a see-through color.');
  const soft = read.get(dict, 'SMask') instanceof read.PDFStream ? read.get(dict, 'SMask') : undefined;
  if (soft && read.get(soft.dict, 'Matte')) stop('A picture mixed with its background.');
  const seen = await readPicture({ PDFLib, read, context, stream, spaceOf, look });
  if (seen.unchanged && !(look.bw && soft) && through === 1) return stream;
  if (seen.unchanged) stop('A picture with soft edges.');
  let { light, width, height } = seen, edge;
  if (look.bw && soft) { // edges become hard: half see-through dots are mixed with white paper first
    const cover = await readPicture({ PDFLib, read, context, stream: soft, spaceOf, look: { ...look, same: false } });
    if (cover.unchanged) edge = dict.get(K('SMask'));
    else {
      if (cover.width === width && cover.height === height) light = light.map((value, i) => 255 - (255 - value) * cover.light[i] / 255);
      edge = cover;
    }
  }
  if (through < 1) light = light.map(value => 255 - (255 - value) * through);
  const times = look.bw ? Math.min(4, Math.ceil(1200 / width)) : 1, larger = times > 1 && width * height * times * times < 2e7;
  if (larger) ({ light, width, height } = enlarge(light, width, height, times));
  const entries = { Type: 'XObject', Subtype: 'Image', Width: width, Height: height, ColorSpace: 'DeviceGray' };
  let result;
  if (look.bw) result = context.flateStream(packDots(i => look.table[light[i]], width, height), { ...entries, BitsPerComponent: 1 });
  else {
    for (let i = 0; i < light.length; i++) light[i] = look.table[light[i]];
    if (seen.photo) {
      let quality = look.jpeg, data = grayJpeg(light, width, height, quality);
      while (data.length > stream.contents.length && quality > 50) data = grayJpeg(light, width, height, quality -= 12); // never larger than it was
      result = context.stream(data, { ...entries, BitsPerComponent: 8, Filter: 'DCTDecode' });
    } else result = context.flateStream(packRows(light, width, height), { ...entries, BitsPerComponent: 8, DecodeParms: { Predictor: 15, Colors: 1, BitsPerComponent: 8, Columns: width } });
  }
  for (const key of ['SMask', 'Mask', 'Interpolate', 'OC', 'Intent', 'I']) { const value = dict.get(K(key)); if (value) result.dict.set(K(key === 'I' ? 'Interpolate' : key), value); }
  if (edge?.light) {
    if (larger) edge = enlarge(edge.light, edge.width, edge.height, times);
    const { light: cover, width: w, height: h } = edge;
    result.dict.set(K('SMask'), context.register(context.flateStream(packDots(i => cover[i] > 25, w, h), { ...entries, Width: w, Height: h, BitsPerComponent: 1 })));
  }
  return result;
}
