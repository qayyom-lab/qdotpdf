// Stage 1.56: works out the colors a PDF describes: its functions (spot color to print color, shading steps) and
// color spaces, turned into one number: how light the color is, 0 (black) to 1 (white).
const clamp = (value, low, high) => value < low ? low : value > high ? high : value;
export class Unsupported extends Error {}
const stop = text => { throw new Unsupported(text); };

/** Reads PDF objects as plain values: numbers, names without the slash, lists. */
export function reader(PDFLib) {
  const { PDFName, PDFNumber, PDFArray, PDFDict, PDFStream, PDFRawStream, PDFString, PDFHexString, PDFRef, PDFBool } = PDFLib;
  const K = PDFName.of;
  const read = {
    get: (dict, ...keys) => { for (const key of keys) { const value = dict.lookup(K(key)); if (value !== undefined && value !== PDFLib.PDFNull) return value; } },
    number: (value, fallback) => value instanceof PDFNumber ? value.asNumber() : fallback,
    name: value => value instanceof PDFName ? value.decodeText?.() ?? value.toString().slice(1) : undefined,
    list: value => value instanceof PDFArray ? Array.from({ length: value.size() }, (_, i) => value.lookup(i)) : undefined,
    numbers: value => read.list(value)?.map(item => item instanceof PDFNumber ? item.asNumber() : stop('A list holds something else than numbers.')),
    yes: value => value instanceof PDFBool ? value.asBoolean() : false,
    dictOf: value => value instanceof PDFStream ? value.dict : value instanceof PDFDict ? value : undefined,
    bytes(stream) {
      if (stream instanceof PDFRawStream) {
        const filter = read.get(stream.dict, 'Filter');
        const params = read.get(stream.dict, 'DecodeParms');
        const decoded = PDFLib.decodePDFRawStream(stream).decode();
        const first = params instanceof PDFArray ? params.lookup(params.size() - 1) : params;
        return filter && first instanceof PDFDict ? undoPredictor(decoded, read, first) : decoded;
      }
      return stream.getUnencodedContents?.() ?? stop('A part of the page cannot be read.');
    },
    text: value => value instanceof PDFString || value instanceof PDFHexString ? value.asBytes() : value instanceof PDFStream ? read.bytes(value) : undefined,
    PDFRef, PDFArray, PDFDict, PDFStream, PDFRawStream, PDFName
  };
  return read;
}

/** Image and table data is often stored as differences with the row above or the pixel before. */
export function undoPredictor(bytes, read, params) {
  const kind = read.number(read.get(params, 'Predictor'), 1);
  if (kind < 2) return bytes;
  const colors = read.number(read.get(params, 'Colors'), 1), bits = read.number(read.get(params, 'BitsPerComponent'), 8), columns = read.number(read.get(params, 'Columns'), 1);
  const row = Math.ceil(colors * bits * columns / 8), step = Math.max(1, colors * bits >> 3);
  if (kind === 2) {
    if (bits !== 8) stop('An unusual way of storing a picture.');
    const out = bytes.slice();
    for (let start = 0; start < out.length; start += row) for (let i = start + step, end = Math.min(out.length, start + row); i < end; i++) out[i] += out[i - step];
    return out;
  }
  const rows = Math.ceil(bytes.length / (row + 1)), out = new Uint8Array(rows * row);
  for (let y = 0, from = 0, to = 0; y < rows; y++, to += row) {
    const type = bytes[from++], up = to - row;
    for (let i = 0; i < row && from < bytes.length; i++, from++) {
      const a = i >= step ? out[to + i - step] : 0, b = y ? out[up + i] : 0;
      let add = 0;
      if (type === 1) add = a;
      else if (type === 2) add = b;
      else if (type === 3) add = a + b >> 1;
      else if (type === 4) {
        const c = y && i >= step ? out[up + i - step] : 0, p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        add = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      out[to + i] = bytes[from] + add;
    }
  }
  return out;
}

/* ---------- functions ---------- */
export function pdfFunction(read, object, depth = 0) {
  if (depth > 8) stop('Functions inside functions.');
  if (object instanceof read.PDFArray) {
    const parts = read.list(object).map(part => pdfFunction(read, part, depth + 1));
    return input => parts.flatMap(part => part(input));
  }
  const dict = read.dictOf(object) ?? stop('A function is missing.');
  const type = read.number(read.get(dict, 'FunctionType'), -1);
  const domain = read.numbers(read.get(dict, 'Domain')) ?? stop('A function has no domain.'), range = read.numbers(read.get(dict, 'Range'));
  const bound = out => range ? out.map((value, i) => clamp(value, range[2 * i] ?? -Infinity, range[2 * i + 1] ?? Infinity)) : out;
  const inside = input => input.map((value, i) => clamp(value, domain[2 * i] ?? -Infinity, domain[2 * i + 1] ?? Infinity));
  if (type === 2) {
    const c0 = read.numbers(read.get(dict, 'C0')) ?? [0], c1 = read.numbers(read.get(dict, 'C1')) ?? [1], power = read.number(read.get(dict, 'N'), 1);
    return input => { const x = inside(input)[0] ** power; return bound(c0.map((value, i) => value + x * (c1[i] - value))); };
  }
  if (type === 3) {
    const parts = read.list(read.get(dict, 'Functions')).map(part => pdfFunction(read, part, depth + 1));
    const bounds = read.numbers(read.get(dict, 'Bounds')), encode = read.numbers(read.get(dict, 'Encode'));
    return input => {
      const x = inside(input)[0];
      let k = bounds.findIndex(edge => x < edge); if (k < 0) k = parts.length - 1;
      const low = k ? bounds[k - 1] : domain[0], high = k < bounds.length ? bounds[k] : domain[1], e0 = encode[2 * k], e1 = encode[2 * k + 1];
      return bound(parts[k]([high === low ? e0 : e0 + (x - low) * (e1 - e0) / (high - low)]));
    };
  }
  if (type === 0) return sampled(read, object, dict, domain, range ?? stop('A sampled function has no range.'));
  if (type === 4) { const run = calculator(new TextDecoder('latin1').decode(read.bytes(object))); return input => bound(run(inside(input)).slice(-range.length / 2)); }
  return stop('An unknown kind of function.');
}

function sampled(read, object, dict, domain, range) {
  const size = read.numbers(read.get(dict, 'Size')), bits = read.number(read.get(dict, 'BitsPerSample'), 8), m = size.length, n = range.length / 2;
  if (m > 4) stop('A function with many inputs.');
  const encode = read.numbers(read.get(dict, 'Encode')) ?? size.flatMap(count => [0, count - 1]), decode = read.numbers(read.get(dict, 'Decode')) ?? range;
  const total = size.reduce((all, count) => all * count, 1) * n, samples = unpackBits(read.bytes(object), bits, total), top = 2 ** bits - 1;
  return input => {
    const low = [], part = [];
    for (let i = 0; i < m; i++) {
      const x = clamp(input[i], domain[2 * i], domain[2 * i + 1]), wide = domain[2 * i + 1] - domain[2 * i];
      const e = clamp(encode[2 * i] + (wide ? (x - domain[2 * i]) / wide : 0) * (encode[2 * i + 1] - encode[2 * i]), 0, size[i] - 1);
      low[i] = Math.min(Math.floor(e), Math.max(0, size[i] - 2)); part[i] = e - low[i];
    }
    const out = new Array(n).fill(0);
    for (let corner = 0; corner < 1 << m; corner++) {
      let weight = 1, index = 0, step = 1;
      for (let i = 0; i < m; i++) {
        const next = corner >> i & 1;
        weight *= next ? part[i] : 1 - part[i];
        index += Math.min(low[i] + next, size[i] - 1) * step; step *= size[i];
      }
      if (weight) for (let j = 0; j < n; j++) out[j] += weight * samples[index * n + j];
    }
    return out.map((value, j) => clamp(decode[2 * j] + value / top * (decode[2 * j + 1] - decode[2 * j]), range[2 * j], range[2 * j + 1]));
  };
}

export function unpackBits(bytes, bits, count, row = 0) { // `row`: values in a row, when every row starts on a new byte
  if (bits === 8) return bytes;
  const out = bits > 8 ? new Float64Array(count) : new Uint8Array(count);
  let at = 0, have = 0, held = 0;
  for (let i = 0; i < count; i++) {
    if (row && i % row === 0) { have = 0; held = 0; }
    if (bits >= 8) { let value = 0; for (let k = 0; k < bits; k += 8) value = value * 256 + (bytes[at++] ?? 0); out[i] = value; continue; }
    if (have < bits) { held = held << 8 | (bytes[at++] ?? 0); have += 8; }
    have -= bits; out[i] = held >> have & (1 << bits) - 1; held &= (1 << have) - 1;
  }
  return out;
}

/** The small calculator language of type 4 functions. */
function calculator(source) {
  const tokens = source.replace(/%[^\r\n]*/g, ' ').match(/[{}]|[^\s{}]+/g) ?? [];
  let at = 0;
  const block = () => {
    const steps = [];
    for (at++; at < tokens.length && tokens[at] !== '}'; at++) steps.push(tokens[at] === '{' ? block() : /^[-+.\d]/.test(tokens[at]) ? Number(tokens[at]) : tokens[at]);
    return steps;
  };
  if (tokens[0] !== '{') stop('A calculator function that cannot be read.');
  const program = block(), turn = Math.PI / 180;
  const two = { add: (a, b) => a + b, sub: (a, b) => a - b, mul: (a, b) => a * b, div: (a, b) => a / b, idiv: (a, b) => Math.trunc(a / b), mod: (a, b) => a % b, exp: (a, b) => a ** b,
    atan: (a, b) => (Math.atan2(a, b) / turn + 360) % 360, eq: (a, b) => a === b, ne: (a, b) => a !== b, gt: (a, b) => a > b, ge: (a, b) => a >= b, lt: (a, b) => a < b, le: (a, b) => a <= b,
    and: (a, b) => typeof a === 'boolean' ? a && b : a & b, or: (a, b) => typeof a === 'boolean' ? a || b : a | b, xor: (a, b) => typeof a === 'boolean' ? a !== b : a ^ b, bitshift: (a, b) => b > 0 ? a << b : a >> -b };
  const one = { neg: a => -a, abs: Math.abs, ceiling: Math.ceil, floor: Math.floor, round: a => Math.floor(a + .5), truncate: Math.trunc, sqrt: Math.sqrt, sin: a => Math.sin(a * turn), cos: a => Math.cos(a * turn),
    ln: Math.log, log: Math.log10, cvi: Math.trunc, cvr: a => a, not: a => typeof a === 'boolean' ? !a : ~a };
  const run = (steps, stack) => {
    for (let i = 0; i < steps.length; i++) {
      const step = steps[i];
      if (typeof step === 'number') stack.push(step);
      else if (Array.isArray(step)) {
        if (steps[i + 1] === 'if') { if (stack.pop()) run(step, stack); i++; }
        else if (Array.isArray(steps[i + 1]) && steps[i + 2] === 'ifelse') { run(stack.pop() ? step : steps[i + 1], stack); i += 2; }
        else stop('A calculator function that cannot be read.');
      } else if (Object.hasOwn(two, step)) { const b = stack.pop(), a = stack.pop(); stack.push(two[step](a, b)); }
      else if (Object.hasOwn(one, step)) stack.push(one[step](stack.pop()));
      else if (step === 'pop') stack.pop();
      else if (step === 'dup') stack.push(stack.at(-1));
      else if (step === 'exch') { const b = stack.pop(), a = stack.pop(); stack.push(b, a); }
      else if (step === 'copy') { const n = stack.pop(); if (n > 0) stack.push(...stack.slice(-n)); }
      else if (step === 'index') stack.push(stack.at(-1 - stack.pop()));
      else if (step === 'roll') { const by = stack.pop(), n = stack.pop(); if (n > 0) { const part = stack.splice(-n), cut = ((-by % n) + n) % n; stack.push(...part.slice(cut), ...part.slice(0, cut)); } }
      else if (step === 'true' || step === 'false') stack.push(step === 'true');
      else stop('A calculator function that cannot be read.');
    }
    return stack;
  };
  return input => run(program, [...input]).map(Number);
}

/* ---------- color spaces ---------- */
const ofRgb = (r, g, b) => .2126 * r + .7152 * g + .0722 * b;
/** The same mix of inks the preview uses (pdf.js), so before and after match. */
function ofCmyk(c, m, y, k) {
  const r = 255 + c * (-4.387332384609988 * c + 54.48615194189176 * m + 18.82290502165302 * y + 212.25662451639585 * k - 285.2331026137004) + m * (1.7149763477362134 * m - 5.6096736904047315 * y - 17.873870861415444 * k - 5.497006427196366)
    + y * (-2.5217340131683033 * y - 21.248923337353073 * k + 17.5119270841813) + k * (-21.86122147463605 * k - 189.48180835922747);
  const g = 255 + c * (8.841041422036149 * c + 60.118027045597366 * m + 6.871425592049007 * y + 31.159100130055922 * k - 79.2970844816548) + m * (-15.310361306967817 * m + 17.575251261109482 * y + 131.35250912493976 * k - 190.9453302588951)
    + y * (4.444339102852739 * y + 9.8632861493405 * k - 24.86741582555878) + k * (-20.737325471181034 * k - 187.80453709719578);
  const b = 255 + c * (.8842522430003296 * c + 8.078677503112928 * m + 30.89978309703729 * y - .23883238689178934 * k - 14.183576799673286) + m * (10.49593273432072 * m + 63.02378494754052 * y + 50.606957656360734 * k - 112.23884253719248)
    + y * (.03296041114873217 * y + 115.60384449646641 * k - 193.58209356861505) + k * (-22.33816807309886 * k - 180.12613974708367);
  return ofRgb(clamp(r, 0, 255), clamp(g, 0, 255), clamp(b, 0, 255)) / 255;
}
/** RGB with its own measures: how strong every part is and how it rises. */
function measuredRgb(read, dict) {
  const power = read.numbers(read.get(dict, 'Gamma')) ?? [1, 1, 1], m = read.numbers(read.get(dict, 'Matrix')) ?? [1, 0, 0, 0, 1, 0, 0, 0, 1], white = read.numbers(read.get(dict, 'WhitePoint')) ?? [.9505, 1, 1.089];
  const show = v => { v = unit(v); return v <= .0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - .055; };
  return { kind: 'rgb-measured', n: 3, first: [0, 0, 0], light: values => {
    const [a, b, c] = values.map((v, i) => unit(v) ** power[i]);
    const x = (m[0] * a + m[3] * b + m[6] * c) * .9505 / white[0], y = (m[1] * a + m[4] * b + m[7] * c) / white[1], z = (m[2] * a + m[5] * b + m[8] * c) * 1.089 / white[2];
    return ofRgb(show(3.2406 * x - 1.5372 * y - .4986 * z), show(-.9689 * x + 1.8758 * y + .0415 * z), show(.0557 * x - .204 * y + 1.057 * z));
  } };
}
const unit = value => clamp(value, 0, 1);
const GRAY = { kind: 'gray', n: 1, light: ([v]) => unit(v), first: [0] };
const RGB = { kind: 'rgb', n: 3, light: ([r, g, b]) => ofRgb(unit(r), unit(g), unit(b)), first: [0, 0, 0] };
const CMYK = { kind: 'cmyk', n: 4, light: ([c, m, y, k]) => ofCmyk(unit(c), unit(m), unit(y), unit(k)), first: [0, 0, 0, 1] };

/** `{ kind, n, light(parts), first }`; a pattern space has `kind: 'pattern'` and the space `under` it. */
export function colorSpace(read, value, named = () => undefined, depth = 0) {
  if (depth > 6) stop('Color spaces inside color spaces.');
  const name = read.name(value);
  if (name) {
    if (/^(DeviceGray|CalGray|G)$/.test(name)) return GRAY;
    if (/^(DeviceRGB|CalRGB|RGB)$/.test(name)) return RGB;
    if (/^(DeviceCMYK|CMYK)$/.test(name)) return CMYK;
    if (name === 'Pattern') return { kind: 'pattern', n: 0 };
    const found = named(name);
    if (!found || found === value) stop('A color space is missing.');
    return colorSpace(read, found, named, depth + 1);
  }
  const parts = read.list(value) ?? stop('A color space that cannot be read.'), type = read.name(parts[0]);
  const next = part => colorSpace(read, part, named, depth + 1);
  if (parts.length === 1) return next(parts[0]);
  if (type === 'CalGray') {
    const power = read.number(read.get(read.dictOf(parts[1]), 'Gamma'), 1);
    return { ...GRAY, kind: 'measured', light: ([v]) => unit((295.8 * (unit(v) ** power) ** (1 / 3) - 40.8) / 255) }; // as the preview does
  }
  if (type === 'CalRGB') return measuredRgb(read, read.dictOf(parts[1]));
  if (type === 'ICCBased') {
    const dict = read.dictOf(parts[1]) ?? stop('A color profile is missing.'), base = read.get(dict, 'Alternate');
    if (base && read.name(read.list(base)?.[0]) === 'Lab') return next(base);
    return { 1: GRAY, 3: RGB, 4: CMYK }[read.number(read.get(dict, 'N'))] ?? stop('A color profile that cannot be read.');
  }
  if (type === 'Lab') {
    return { kind: 'lab', n: 3, first: [0, 0, 0], ranges: [0, 100, ...(read.numbers(read.get(read.dictOf(parts[1]), 'Range')) ?? [-100, 100, -100, 100])], light: ([L]) => {
      const f = (clamp(L, 0, 100) + 16) / 116, y = f > 6 / 29 ? f ** 3 : (f - 4 / 29) * 108 / 841;
      return unit(y <= .0031308 ? 12.92 * y : 1.055 * y ** (1 / 2.4) - .055);
    } };
  }
  if (type === 'Indexed' || type === 'I') {
    const base = next(parts[1]), high = read.number(parts[2], 0), table = read.text(parts[3]) ?? stop('A list of colors is missing.');
    const lights = Array.from({ length: high + 1 }, (_, i) => base.light(Array.from({ length: base.n }, (_, k) => {
      const v = (table[i * base.n + k] ?? 0) / 255, r = base.ranges;
      return r ? r[2 * k] + v * (r[2 * k + 1] - r[2 * k]) : v;
    })));
    return { kind: 'indexed', n: 1, first: [0], light: ([i]) => lights[clamp(Math.round(i), 0, high)] };
  }
  if (type === 'Separation' || type === 'DeviceN') {
    const names = type === 'DeviceN' ? read.list(parts[1]).map(read.name) : [read.name(parts[1])];
    if (names.every(ink => ink === 'None')) stop('A color that is not printed.');
    const base = next(parts[2]), tint = pdfFunction(read, parts[3]);
    return { kind: 'inks', n: names.length, first: names.map(() => 1), light: values => base.light(tint(values)) };
  }
  if (type === 'Pattern') return { kind: 'pattern', n: 0, under: next(parts[1]) };
  return stop('An unknown color space.');
}
