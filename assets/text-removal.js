// Removes the original text of a replaced line from a page's content stream, so it is not left hidden in the file.
// Only glyphs inside the given regions are removed; the text around them keeps its position.
const WS = new Set([0, 9, 10, 12, 13, 32]);
const DELIM = new Set([...'()<>[]{}/%'].map(ch => ch.charCodeAt(0)));
const mul = (m, n) => [m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3], m[2] * n[0] + m[3] * n[2],
  m[2] * n[1] + m[3] * n[3], m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5]];
const point = (m, x, y) => [x * m[0] + y * m[2] + m[4], x * m[1] + y * m[3] + m[5]];
const IDENTITY = [1, 0, 0, 1, 0, 0];

function toLatin1(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 8192) out += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
  return out;
}
const fromLatin1 = text => Uint8Array.from(text, ch => ch.charCodeAt(0) & 255);

/** Splits a content stream into operators with their operands and byte positions. */
function* operations(src) {
  let pos = 0;
  const n = src.length;
  let operands = [];
  const stack = [];
  const push = value => (stack.length ? stack[stack.length - 1].items : operands).push(value);
  while (pos < n) {
    const code = src.charCodeAt(pos);
    if (WS.has(code)) { pos++; continue; }
    const start = pos;
    const ch = src[pos];
    if (ch === '%') { while (pos < n && src[pos] !== '\n' && src[pos] !== '\r') pos++; continue; }
    if (ch === '(') {
      let depth = 1;
      const bytes = [];
      pos++;
      while (pos < n && depth) {
        const c = src[pos++];
        if (c === '\\') {
          const e = src[pos++];
          if (e >= '0' && e <= '7') {
            let oct = e;
            while (oct.length < 3 && src[pos] >= '0' && src[pos] <= '7') oct += src[pos++];
            bytes.push(parseInt(oct, 8) & 255);
          } else if (e === 'n') bytes.push(10);
          else if (e === 'r') bytes.push(13);
          else if (e === 't') bytes.push(9);
          else if (e === 'b') bytes.push(8);
          else if (e === 'f') bytes.push(12);
          else if (e === '\r') { if (src[pos] === '\n') pos++; } else if (e !== '\n') bytes.push(e.charCodeAt(0));
        } else if (c === '(') { depth++; bytes.push(40); } else if (c === ')') { if (--depth) bytes.push(41); } else bytes.push(c.charCodeAt(0));
      }
      push({ t: 'str', bytes, start, end: pos });
    } else if (ch === '<' && src[pos + 1] === '<') {
      let depth = 0;
      do {
        if (src[pos] === '<' && src[pos + 1] === '<') { depth++; pos += 2; }
        else if (src[pos] === '>' && src[pos + 1] === '>') { depth--; pos += 2; }
        else if (src[pos] === '(') { let d = 1; pos++; while (pos < n && d) { if (src[pos] === '\\') pos++; else if (src[pos] === '(') d++; else if (src[pos] === ')') d--; pos++; } }
        else pos++;
      } while (pos < n && depth);
      push({ t: 'dict', start, end: pos });
    } else if (ch === '<') {
      const close = src.indexOf('>', pos);
      const hex = src.slice(pos + 1, close < 0 ? n : close).replace(/\s+/g, '');
      const bytes = [];
      for (let i = 0; i < hex.length; i += 2) bytes.push(parseInt(hex.slice(i, i + 2).padEnd(2, '0'), 16) || 0);
      pos = close < 0 ? n : close + 1;
      push({ t: 'str', bytes, start, end: pos });
    } else if (ch === '[') { stack.push({ items: [], start }); pos++; }
    else if (ch === ']') {
      pos++;
      const open = stack.pop();
      if (open) push({ t: 'arr', items: open.items, start: open.start, end: pos });
    } else if (ch === '/') {
      pos++;
      while (pos < n && !WS.has(src.charCodeAt(pos)) && !DELIM.has(src.charCodeAt(pos))) pos++;
      push({ t: 'name', v: src.slice(start + 1, pos), start, end: pos });
    } else {
      while (pos < n && !WS.has(src.charCodeAt(pos)) && !DELIM.has(src.charCodeAt(pos))) pos++;
      if (pos === start) { pos++; continue; }
      const word = src.slice(start, pos);
      if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(word)) push({ t: 'num', v: parseFloat(word), start, end: pos });
      else {
        if (word === 'BI') {
          const id = /[\0\t\n\f\r ]ID[\0\t\n\f\r ]/g;
          id.lastIndex = pos;
          const found = id.exec(src);
          const endImage = /[\0\t\n\f\r ]EI(?=[\0\t\n\f\r ]|$)/g;
          endImage.lastIndex = found ? found.index + found[0].length : pos;
          const done = endImage.exec(src);
          pos = done ? done.index + done[0].length : n;
          operands = [];
          continue;
        }
        yield { op: word, operands, start, end: pos };
        operands = [];
      }
    }
  }
}

function inherited(node, key, PDFLib) {
  for (let i = 0; node && i < 12; i++) {
    const value = node.lookup(PDFLib.PDFName.of(key));
    if (value) return value;
    const parent = node.lookup(PDFLib.PDFName.of('Parent'));
    node = parent instanceof PDFLib.PDFDict ? parent : undefined;
  }
}

const STANDARD = [[/courier/i, 'Courier'], [/times/i, 'TimesRoman'], [/helvetica|arial|sans/i, 'Helvetica']];
async function describeFonts(doc, page, PDFLib, cache) {
  const resources = inherited(page.node, 'Resources', PDFLib);
  const fonts = resources instanceof PDFLib.PDFDict ? resources.lookup(PDFLib.PDFName.of('Font')) : undefined;
  const table = new Map();
  if (!(fonts instanceof PDFLib.PDFDict)) return table;
  const num = value => (value instanceof PDFLib.PDFNumber ? value.asNumber() : undefined);
  const name = value => (value instanceof PDFLib.PDFName ? value.toString().slice(1) : '');
  for (const key of fonts.keys()) {
    const dict = fonts.lookup(key);
    const label = key.toString().slice(1);
    if (!(dict instanceof PDFLib.PDFDict)) continue;
    const subtype = name(dict.lookup(PDFLib.PDFName.of('Subtype')));
    if (subtype === 'Type0') {
      const encoding = name(dict.lookup(PDFLib.PDFName.of('Encoding')));
      const descendant = dict.lookup(PDFLib.PDFName.of('DescendantFonts'));
      const cid = descendant instanceof PDFLib.PDFArray ? descendant.lookup(0) : undefined;
      if (!/^Identity-H$/.test(encoding) || !(cid instanceof PDFLib.PDFDict)) { table.set(label, { unsupported: true }); continue; }
      const dw = num(cid.lookup(PDFLib.PDFName.of('DW'))) ?? 1000;
      const widths = new Map();
      const w = cid.lookup(PDFLib.PDFName.of('W'));
      if (w instanceof PDFLib.PDFArray) {
        const list = w.asArray().map(item => w.context.lookup(item));
        for (let i = 0; i < list.length;) {
          const first = num(list[i]);
          const next = list[i + 1];
          if (next instanceof PDFLib.PDFArray) {
            next.asArray().forEach((entry, k) => widths.set(first + k, num(next.context.lookup(entry)) ?? dw));
            i += 2;
          } else {
            const last = num(next), width = num(list[i + 2]);
            if (last - first < 70000) for (let code = first; code <= last; code++) widths.set(code, width);
            i += 3;
          }
        }
      }
      table.set(label, { bytes: 2, width: code => widths.get(code) ?? dw });
    } else if (subtype === 'Type1' || subtype === 'TrueType' || subtype === 'MMType1') {
      const first = num(dict.lookup(PDFLib.PDFName.of('FirstChar'))) ?? 0;
      const list = dict.lookup(PDFLib.PDFName.of('Widths'));
      const descriptor = dict.lookup(PDFLib.PDFName.of('FontDescriptor'));
      const missing = descriptor instanceof PDFLib.PDFDict ? num(descriptor.lookup(PDFLib.PDFName.of('MissingWidth'))) ?? 0 : 0;
      if (list instanceof PDFLib.PDFArray) {
        const widths = list.asArray().map(item => num(list.context.lookup(item)) ?? 0);
        table.set(label, { bytes: 1, width: code => (code >= first && code - first < widths.length ? widths[code - first] : missing) });
        continue;
      }
      const base = name(dict.lookup(PDFLib.PDFName.of('BaseFont'))).replace(/^[A-Z]{6}\+/, '');
      const family = STANDARD.find(([pattern]) => pattern.test(base));
      if (!family) { table.set(label, { bytes: 1, width: () => 500, approximate: true }); continue; }
      const bold = /bold/i.test(base), italic = /italic|oblique/i.test(base);
      const key = family[1] === 'TimesRoman'
        ? 'TimesRoman' + (bold ? 'Bold' : '') + (italic ? 'Italic' : '')
        : family[1] + (bold ? 'Bold' : '') + (italic ? 'Oblique' : '');
      const standard = PDFLib.StandardFonts[key] || PDFLib.StandardFonts[family[1]];
      if (!cache.has(standard)) cache.set(standard, await doc.embedFont(standard));
      const font = cache.get(standard);
      const metrics = [];
      for (let code = 0; code < 256; code++) {
        try { metrics[code] = font.widthOfTextAtSize(String.fromCharCode(code), 1000); } catch { metrics[code] = 500; }
      }
      table.set(label, { bytes: 1, width: code => metrics[code] ?? 500 });
    } else table.set(label, { unsupported: true });
  }
  return table;
}

const hex = bytes => '<' + bytes.map(b => b.toString(16).padStart(2, '0')).join('') + '>';
const trim = value => String(Number(value.toFixed(3)));

/**
 * Removes glyphs whose centre is inside any region. A region is { x, y, width, size, angle } for the baseline-left
 * point of a line, its length, font size and angle in degrees. Returns { removed, skipped }.
 */
export async function removeTextInRegions({ doc, page, regions, fontCache }, PDFLib) {
  return walkText({ doc, page, regions, fontCache }, PDFLib);
}

/**
 * Stage 1.50: the letters inside the regions, exactly as the PDF draws them (own font, codes, spacing and colour),
 * without changing the page. drawing() in text-lift.js writes them again in another place.
 */
export async function captureTextInRegions({ doc, page, regions, fontCache }, PDFLib) {
  const pieces = [];
  await walkText({ doc, page, regions, fontCache, pieces }, PDFLib);
  return pieces;
}

async function walkText({ doc, page, regions, fontCache, pieces }, PDFLib) {
  const contents = page.node.Contents();
  const parts = contents instanceof PDFLib.PDFArray ? contents.asArray().map(ref => page.node.context.lookup(ref)) : contents ? [contents] : [];
  if (!parts.length) return { removed: 0, skipped: false };
  const chunks = parts.map(stream => stream instanceof PDFLib.PDFRawStream
    ? PDFLib.decodePDFRawStream(stream).decode() : stream.getUnencodedContents());
  const src = chunks.map(toLatin1).join('\n');
  const fonts = await describeFonts(doc, page, PDFLib, fontCache);
  const frames = regions.map(region => {
    const a = region.angle * Math.PI / 180;
    return { ...region, cos: Math.cos(a), sin: Math.sin(a) };
  });
  const inside = (x, y) => frames.some(region => {
    const dx = x - region.x, dy = y - region.y;
    const u = dx * region.cos + dy * region.sin;
    const v = -dx * region.sin + dy * region.cos;
    return u >= -0.6 && u <= region.width + 0.6 && v >= -0.35 * region.size && v <= 1.05 * region.size;
  });
  let gs = { ctm: IDENTITY, tc: 0, tw: 0, th: 1, tl: 0, font: '', fs: 0, rise: 0,
    mode: 0, looks: [], fillSpace: '', fill: '', strokeSpace: '', stroke: '', lineWidth: '' };
  const saved = [];
  let tm = IDENTITY, tlm = IDENTITY;
  const edits = [];
  let removed = 0, skipped = false;
  const move = (tx, ty) => { tlm = mul([1, 0, 0, 1, tx, ty], tlm); tm = tlm; };
  const nums = operands => operands.filter(item => item.t === 'num').map(item => item.v);

  function show(items, first, end, prefix) {
    const font = fonts.get(gs.font);
    if (!font || font.unsupported || !gs.fs) { skipped = true; advanceOnly(items, font); return; }
    const out = [];
    let pending = 0, changed = false, text = [];
    let piece; // the run of neighbouring letters being captured
    const flush = () => { if (text.length) { out.push(hex(text)); text = []; } };
    const gap = () => { if (pending) { flush(); out.push(trim(pending)); pending = 0; } };
    for (const item of items) {
      if (item.t === 'num') {
        pending += item.v;
        piece?.items.push(trim(item.v));
        tm = mul([1, 0, 0, 1, -item.v / 1000 * gs.fs * gs.th, 0], tm);
        continue;
      }
      if (item.t !== 'str') continue;
      for (let i = 0; i + font.bytes <= item.bytes.length; i += font.bytes) {
        const code = font.bytes === 2 ? item.bytes[i] * 256 + item.bytes[i + 1] : item.bytes[i];
        const w = font.width(code);
        const spacing = gs.tc + (font.bytes === 1 && code === 32 ? gs.tw : 0);
        const [cx, cy] = point(mul(mul([1, 0, 0, 1, w / 2000 * gs.fs * gs.th, gs.rise + 0.3 * gs.fs], tm), gs.ctm), 0, 0);
        if (inside(cx, cy)) {
          changed = true;
          removed++;
          if (pieces) {
            if (!piece) pieces.push(piece = { ...gs, tm, items: [] });
            piece.items.push(hex(font.bytes === 2 ? [code >> 8, code & 255] : [code]));
          }
          pending -= w + spacing * 1000 / gs.fs;
        } else {
          piece = undefined;
          gap();
          text.push(...(font.bytes === 2 ? [code >> 8, code & 255] : [code]));
        }
        tm = mul([1, 0, 0, 1, (w / 1000 * gs.fs + spacing) * gs.th, 0], tm);
      }
    }
    if (!changed || pieces) return;
    gap();
    flush();
    edits.push({ start: first, end, text: prefix + '[' + out.join(' ') + '] TJ' });
  }
  function advanceOnly(items, font) {
    for (const item of items) {
      if (item.t === 'num') tm = mul([1, 0, 0, 1, -item.v / 1000 * gs.fs * gs.th, 0], tm);
      else if (item.t === 'str' && font && !font.unsupported) {
        for (let i = 0; i + font.bytes <= item.bytes.length; i += font.bytes) {
          const code = font.bytes === 2 ? item.bytes[i] * 256 + item.bytes[i + 1] : item.bytes[i];
          tm = mul([1, 0, 0, 1, (font.width(code) / 1000 * gs.fs + gs.tc + (font.bytes === 1 && code === 32 ? gs.tw : 0)) * gs.th, 0], tm);
        }
      }
    }
  }

  // The colour, transparency and drawing style in force, kept as the PDF wrote them.
  function look(op, operands, raw) {
    if (op === 'g' || op === 'rg' || op === 'k') gs = { ...gs, fillSpace: '', fill: raw };
    else if (op === 'G' || op === 'RG' || op === 'K') gs = { ...gs, strokeSpace: '', stroke: raw };
    else if (op === 'cs') gs = { ...gs, fillSpace: raw, fill: '' };
    else if (op === 'CS') gs = { ...gs, strokeSpace: raw, stroke: '' };
    else if (op === 'sc' || op === 'scn') gs = { ...gs, fill: raw };
    else if (op === 'SC' || op === 'SCN') gs = { ...gs, stroke: raw };
    else if (op === 'gs') gs = { ...gs, looks: [...gs.looks.filter(item => item !== raw), raw] };
    else if (op === 'w') gs = { ...gs, lineWidth: raw };
    else if (op === 'Tr') gs = { ...gs, mode: operands[0]?.v ?? 0 };
  }

  for (const { op, operands, start, end } of operations(src)) {
    const values = nums(operands);
    switch (op) {
      case 'q': saved.push({ ...gs }); break;
      case 'Q': if (saved.length) gs = saved.pop(); break;
      case 'cm': if (values.length === 6) gs = { ...gs, ctm: mul(values, gs.ctm) }; break;
      case 'BT': tm = tlm = IDENTITY; break;
      case 'Tf': gs = { ...gs, font: operands[0]?.v ?? '', fs: values[0] ?? 0 }; break;
      case 'Tc': gs = { ...gs, tc: values[0] ?? 0 }; break;
      case 'Tw': gs = { ...gs, tw: values[0] ?? 0 }; break;
      case 'Tz': gs = { ...gs, th: (values[0] ?? 100) / 100 }; break;
      case 'TL': gs = { ...gs, tl: values[0] ?? 0 }; break;
      case 'Ts': gs = { ...gs, rise: values[0] ?? 0 }; break;
      case 'Td': move(values[0] ?? 0, values[1] ?? 0); break;
      case 'TD': gs = { ...gs, tl: -(values[1] ?? 0) }; move(values[0] ?? 0, values[1] ?? 0); break;
      case 'Tm': if (values.length === 6) tm = tlm = values; break;
      case 'T*': move(0, -gs.tl); break;
      case 'Tj': if (operands[0]) show([operands[0]], operands[0].start, end, ''); break;
      case 'TJ': if (operands[0]?.t === 'arr') show(operands[0].items, operands[0].start, end, ''); break;
      case "'": if (operands[0]) { move(0, -gs.tl); show([operands[0]], operands[0].start, end, 'T* '); } break;
      case '"': {
        if (operands.length >= 3) {
          gs = { ...gs, tw: values[0] ?? 0, tc: values[1] ?? 0 };
          move(0, -gs.tl);
          show([operands[2]], operands[0].start, end, trim(gs.tw) + ' Tw ' + trim(gs.tc) + ' Tc T* ');
        }
        break;
      }
      default: if (pieces) look(op, operands, src.slice(operands[0]?.start ?? start, end)); break;
    }
  }
  if (!edits.length) return { removed, skipped };
  let output = '';
  let at = 0;
  for (const edit of edits) { output += src.slice(at, edit.start) + edit.text; at = edit.end; }
  output += src.slice(at);
  const stream = doc.context.flateStream(fromLatin1(output));
  page.node.set(PDFLib.PDFName.of('Contents'), doc.context.register(stream));
  return { removed, skipped };
}

/** True when text of the page still starts inside one of the regions (so removal did not work). */
export async function textRemains(pdfPage, regions) {
  const { items } = await pdfPage.getTextContent();
  return items.some(item => {
    if (!item.str || !item.str.trim()) return false;
    const [, , , , e, f] = item.transform;
    return regions.some(region => {
      const a = region.angle * Math.PI / 180;
      const dx = e - region.x, dy = f - region.y;
      const u = dx * Math.cos(a) + dy * Math.sin(a);
      const v = -dx * Math.sin(a) + dy * Math.cos(a);
      return u >= -1 && u <= region.width + 1 && v >= -0.4 * region.size && v <= 0.7 * region.size;
    });
  });
}

/**
 * Stage 1.47b: takes pictures out of a page. Each region is the picture's box in page space
 * ({ left, bottom, right, top }); a picture drawn on the page itself (not inside a form) whose box matches
 * is removed from the content stream, so it is gone from the saved file, not just covered.
 */
export function removeImagesInRegions({ doc, page, regions }, PDFLib) {
  const contents = page.node.Contents();
  const parts = contents instanceof PDFLib.PDFArray ? contents.asArray().map(ref => page.node.context.lookup(ref)) : contents ? [contents] : [];
  if (!parts.length || !regions.length) return { removed: 0 };
  const chunks = parts.map(stream => stream instanceof PDFLib.PDFRawStream
    ? PDFLib.decodePDFRawStream(stream).decode() : stream.getUnencodedContents());
  const src = chunks.map(toLatin1).join('\n');
  const resources = inherited(page.node, 'Resources', PDFLib);
  const xobjects = resources instanceof PDFLib.PDFDict ? resources.lookup(PDFLib.PDFName.of('XObject')) : undefined;
  const isImage = name => {
    if (!(xobjects instanceof PDFLib.PDFDict)) return false;
    const item = xobjects.lookup(PDFLib.PDFName.of(name));
    const dict = item instanceof PDFLib.PDFStream ? item.dict : item;
    const subtype = dict instanceof PDFLib.PDFDict ? dict.lookup(PDFLib.PDFName.of('Subtype')) : undefined;
    return subtype instanceof PDFLib.PDFName && subtype.toString() === '/Image';
  };
  const near = (a, b) => Math.abs(a - b) <= 1.2;
  let ctm = IDENTITY;
  const saved = [];
  const edits = [];
  const left = new Set(regions.map((_, i) => i));
  for (const { op, operands, start, end } of operations(src)) {
    if (op === 'q') saved.push(ctm);
    else if (op === 'Q') { if (saved.length) ctm = saved.pop(); }
    else if (op === 'cm') {
      const values = operands.filter(item => item.t === 'num').map(item => item.v);
      if (values.length === 6) ctm = mul(values, ctm);
    } else if (op === 'Do' && operands[0]?.t === 'name' && isImage(operands[0].v)) {
      const corners = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, y]) => point(ctm, x, y));
      const xs = corners.map(c => c[0]), ys = corners.map(c => c[1]);
      const box = { left: Math.min(...xs), right: Math.max(...xs), bottom: Math.min(...ys), top: Math.max(...ys) };
      for (const i of left) {
        const r = regions[i];
        if (near(box.left, r.left) && near(box.right, r.right) && near(box.bottom, r.bottom) && near(box.top, r.top)) {
          edits.push({ start: operands[0].start, end });
          left.delete(i);
          break;
        }
      }
    }
  }
  if (!edits.length) return { removed: 0 };
  let output = '';
  let at = 0;
  for (const edit of edits.sort((a, b) => a.start - b.start)) { output += src.slice(at, edit.start); at = edit.end; }
  output += src.slice(at);
  const stream = doc.context.flateStream(fromLatin1(output));
  page.node.set(PDFLib.PDFName.of('Contents'), doc.context.register(stream));
  // A picture this page no longer draws leaves its resources, so its data is not kept in the saved file. The
  // resource lists are copied first: other pages may share them (a logo on every page).
  const used = new Set();
  for (const { op, operands } of operations(output)) if (op === 'Do' && operands[0]?.t === 'name') used.add(operands[0].v);
  const unused = xobjects instanceof PDFLib.PDFDict ? xobjects.keys().map(key => key.toString().slice(1)).filter(name => isImage(name) && !used.has(name)) : [];
  if (unused.length && resources instanceof PDFLib.PDFDict) {
    const ownResources = resources.clone(doc.context);
    const ownXObjects = xobjects.clone(doc.context);
    for (const name of unused) ownXObjects.delete(PDFLib.PDFName.of(name));
    ownResources.set(PDFLib.PDFName.of('XObject'), ownXObjects);
    page.node.set(PDFLib.PDFName.of('Resources'), ownResources);
  }
  return { removed: edits.length };
}
