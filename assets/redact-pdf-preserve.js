// Strict text/vector subset for unmarked pages. Build fresh resources and
// normalized operators; never copy an original PDF indirect object.
const N = key => PDFLib.PDFName.of(key);
const lookup = (dict, key) => dict?.lookup(N(key));
const refstr = node => node instanceof PDFLib.PDFRef ? String(node) : '';
const unsupported = reason => { throw Error(reason); };
const fontNames = new Set(Object.values(PDFLib.StandardFonts));
const encodings = new Set(['WinAnsiEncoding', 'MacRomanEncoding', 'StandardEncoding']);
const fontKeys = new Set(['Type','Subtype','BaseFont','Encoding','Name']);
const nameText = obj => obj instanceof PDFLib.PDFName ? obj.decodeText() : '';
const equal = (a,b) => a.width === b.width && a.height === b.height && a.x === b.x && a.y === b.y;
const maxStream = 2 * 1024 ** 2;

function streams(page) {
  const key = page.node.get(N('Contents'));
  const container = page.node.Contents();
  if (!container) return [];
  if (container instanceof PDFLib.PDFArray) return Array.from({length:container.size()}, (_, i) => ({
    ref: refstr(container.get(i)), stream: container.lookup(i),
  }));
  return [{ref:refstr(key), stream:container}];
}
async function safeDecode(stream) {
  if (!(stream instanceof PDFLib.PDFRawStream)) unsupported('uses an unsupported content stream');
  if (stream.contents.length > maxStream) unsupported('has too much complex vector content');
  const filter = lookup(stream.dict, 'Filter');
  if (filter && nameText(filter) !== 'FlateDecode') unsupported('uses an unsupported page-stream filter');
  if (stream.dict.has(N('DecodeParms'))) unsupported('uses unsupported stream parameters');
  if (!filter) return stream.contents;
  if (typeof DecompressionStream !== 'function') unsupported('needs a browser with local stream decoding');
  const reader = new Blob([stream.contents]).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
  const chunks = [];
  let total = 0;
  try {
    for (;;) {
      const {done,value} = await reader.read();
      if (done) break;
      total += value.length;
      if (total > maxStream) {
        await reader.cancel().catch(() => {});
        unsupported('has too much decompressed vector content');
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const output = new Uint8Array(total);
  let index = 0;
  for (const chunk of chunks) { output.set(chunk,index); index += chunk.length; }
  return output;
}

const sig = new Map(Object.entries({
  q:'', Q:'', cm:'nnnnnn', w:'n', J:'n', j:'n', M:'n', d:'an', ri:'r', i:'n',
  m:'nn', l:'nn', c:'nnnnnn', v:'nnnn', y:'nnnn', re:'nnnn', h:'', n:'',
  S:'', s:'', f:'', F:'', 'f*':'', B:'', 'B*':'', b:'', 'b*':'',
  G:'n', g:'n', RG:'nnn', rg:'nnn', K:'nnnn', k:'nnnn',
  BT:'', ET:'', Tc:'n', Tw:'n', Tz:'n', TL:'n', Tf:'rn', Tr:'n', Ts:'n',
  Td:'nn', TD:'nn', Tm:'nnnnnn', 'T*':'', Tj:'s', TJ:'a', "'":'s', '"':'nns'
}));
const spaces = /[\x00\t\n\f\r ]/;
const delims = /[\x00\t\n\f\r ()<>\[\]{}/%]/;
const intents = new Set(['AbsoluteColorimetric','RelativeColorimetric','Saturation','Perceptual']);

function cleanContent(bytes, fontFor) {
  const source = new TextDecoder('iso-8859-1').decode(bytes);
  // Each byte must survive literal strings exactly; Windows-1252 decoding
  // (used by TextDecoder) is not byte-preserving for 0x80–9f.
  const at = i => String.fromCharCode(bytes[i]);
  let i = 0, depth = 0, textObject = false, ops = 0;
  const pending = [], out = [];
  function skip() {
    while (i < bytes.length) {
      if (spaces.test(source[i])) i++;
      else if (source[i] === '%') {
        while (i < bytes.length && !/[\n\r]/.test(source[i])) i++;
      } else break;
    }
  }
  function literal() {
    i++;
    let nesting = 1, str = '';
    while (i < bytes.length && nesting) {
      const c = at(i++);
      if (c === '\\') {
        if (i >= bytes.length) unsupported('contains a broken string');
        const after = at(i++);
        if (after === '\n') continue;
        if (after === '\r') { if (at(i) === '\n') i++; continue; }
        if ('nrtbf'.includes(after)) { str += ({n:'\n',r:'\r',t:'\t',b:'\b',f:'\f'})[after]; continue; }
        if (/[0-7]/.test(after)) {
          let oct = after;
          while (oct.length < 3 && i < bytes.length && /[0-7]/.test(at(i))) oct += at(i++);
          str += String.fromCharCode(parseInt(oct, 8) & 255);
        } else str += after;
      } else if (c === '(') { nesting++; str += c; }
      else if (c === ')') { if (--nesting) str += c; }
      else if (c === '\r') { if (at(i) === '\n') i++; str += '\n'; }
      else str += c;
    }
    if (nesting) unsupported('contains a broken string');
    return [...str].map(c => c.charCodeAt(0).toString(16).padStart(2,'0')).join('');
  }
  function operand(inside = false) {
    skip();
    if (i >= bytes.length) return;
    let ch = source[i], first = i;
    if (ch === '(') return ['s', '<' + literal() + '>'];
    if (ch === '<' && source[i+1] !== '<') {
      const end = source.indexOf('>', ++i);
      if (end < 0) unsupported('contains a broken hex string');
      const value = source.slice(i, end).replace(/[\x00\t\n\f\r ]/g, '');
      if (!/^[0-9a-fA-F]*$/.test(value)) unsupported('contains invalid string data');
      i = end + 1;
      return ['s', '<' + value + (value.length % 2 ? '0' : '') + '>'];
    }
    if (ch === '[' && !inside) {
      i++;
      const values = [];
      for (;;) {
        skip();
        if (source[i] === ']') { i++; break; }
        const val = operand(true);
        if (!val || !['n','s'].includes(val[0])) unsupported('uses an unsupported content array');
        values.push(val);
      }
      return ['a', values];
    }
    if (ch === '/') first = ++i;
    while (i < bytes.length && !delims.test(source[i])) i++;
    if (i === first) unsupported('uses complex or malformed page content');
    const raw = source.slice(first,i);
    if (ch === '/') {
      if (!/^[A-Za-z0-9_.-]{1,64}$/.test(raw)) unsupported('uses an unsupported resource name');
      return ['r',raw];
    }
    if (/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(raw)) {
      if (raw.length > 40 || !Number.isFinite(Number(raw)) || Math.abs(Number(raw)) > 1e8) unsupported('uses an unsupported drawing coordinate');
      return ['n',raw];
    }
    return ['o', raw];
  }
  for (;;) {
    const token = operand();
    if (!token) break;
    if (token[0] !== 'o') { pending.push(token); if (pending.length > 6) unsupported('uses unsupported operands'); continue; }
    const op = token[1], expected = sig.get(op);
    if (expected === undefined || expected !== pending.map(([type]) => type).join('')) unsupported('uses images, clipping, or unsupported drawing operators');
    if (++ops > 150000) unsupported('has too many drawing operators');
    if (op === 'q' && ++depth > 512) unsupported('uses excessive graphics nesting');
    if (op === 'Q' && --depth < 0) unsupported('contains unbalanced graphics');
    if (op === 'BT') { if (textObject) unsupported('contains unbalanced text'); textObject = true; }
    if (op === 'ET') { if (!textObject) unsupported('contains unbalanced text'); textObject = false; }
    if (['Tj','TJ',"'",'"','Tf','Tr'].includes(op) && !textObject) unsupported('contains malformed text');
    if (op === 'Tr' && ![0,1,2].includes(Number(pending[0][1]))) unsupported('uses invisible or clipping text');
    if (op === 'Tf') pending[0][1] = fontFor(pending[0][1]);
    if (op === 'ri' && !intents.has(pending[0][1])) unsupported('uses an unsupported color intent');
    if (op === 'd' && pending[0][1].some(([t]) => t !== 'n')) unsupported('uses an invalid dash array');
    if (op === 'TJ' && pending[0][1].some(([t]) => !['n','s'].includes(t))) unsupported('uses an invalid text array');
    const print = ([type,value]) => type === 'a' ? '[' + value.map(print).join(' ') + ']' : type === 'r' ? '/' + value : value;
    out.push([...pending.map(print),op].join(' '));
    pending.length = 0;
  }
  if (pending.length || depth || textObject) unsupported('contains unfinished drawing content');
  return out.join('\n');
}
const digest = async bytes => {
  // Local entry point is loopback or HTTPS, both secure contexts.
  const result = await crypto.subtle.digest('SHA-256',bytes);
  return Array.from(new Uint8Array(result), b => b.toString(16).padStart(2,'0')).join('');
};
const words = s => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
function textInMarks(item, viewport, marks) {
  const [a,b,c,d,x,y] = item.transform || [];
  const u = Math.hypot(a,b), v = Math.hypot(c,d);
  if (![u,v,x,y,item.width,item.height].every(Number.isFinite) || !u || !v) return true;
  const along = [a/u * item.width,b/u * item.width];
  const height = Math.max(item.height,v);
  const hs = [c/v * height,d/v * height];
  const corners = [[x,y],[x+along[0],y+along[1]]].flatMap(([xx,yy]) => [-.28,1.12].map(g =>
    viewport.convertToViewportPoint(xx+g*hs[0], yy+g*hs[1])));
  const xs = corners.map(p=>p[0]/viewport.width), ys = corners.map(p=>p[1]/viewport.height);
  const l=Math.min(...xs), r=Math.max(...xs), t=Math.min(...ys), bot=Math.max(...ys);
  return marks.some(m => r >= m.x && l <= m.x+m.w && bot >= m.y && t <= m.y+m.h);
}

export async function prepareUnmarked(bytes, viewer, marked, check, onPage) {
  const source = await PDFLib.PDFDocument.load(bytes, { updateMetadata:false, throwOnInvalidObject:true });
  if (source.getPageCount() !== viewer.numPages) unsupported('Page counts differ between PDF decoders; no file was created.');
  const markedRefs = new Set(), markedHashes = new Set(), markedTerms = new Set();
  let scanBytes = 0;
  for (const [n, masks] of marked) {
    check();
    for (const {ref,stream} of streams(source.getPage(n-1))) {
      if (ref) markedRefs.add(ref);
      // Decoding here is only for duplicate detection; marked objects
      // never flow into the output regardless of supported content.
      try {
        const slice = await safeDecode(stream);
        scanBytes += slice.length;
        if (scanBytes > 32 * 1024 ** 2) unsupported('Source streams exceed the safety check limit.');
        markedHashes.add(await digest(slice));
      } catch (error) { if (String(error.message).includes('safety check limit')) throw error; }
    }
    const rendered = await viewer.getPage(n);
    const viewport = rendered.getViewport({scale:1});
    const content = await rendered.getTextContent();
    for (const item of content.items) {
      if (typeof item.str !== 'string' || !textInMarks(item,viewport,masks)) continue;
      const text = words(item.str);
      if (text) markedTerms.add(text);
    }
  }
  const keep = new Map();
  for (let n = 1; n <= source.getPageCount(); n++) {
    if (marked.has(n)) continue;
    check(); onPage(n);
    try {
      const original = source.getPage(n-1), node = original.node;
      const box = original.getMediaBox(), crop = original.getCropBox();
      if (!equal(box,crop) || ![box.x,box.y,box.width,box.height].every(Number.isFinite) || box.width<1 || box.height<1 || box.width>14400 || box.height>14400) unsupported('has a crop or page size that cannot be kept safely as vector');
      if (!['UserUnit','Group','OC','PieceInfo'].every(k => !node.has(N(k)))) unsupported('uses advanced page attributes');
      const rotate = original.getRotation().angle;
      if (!Number.isFinite(rotate) || rotate % 90 !== 0) unsupported('uses an unsupported rotation');
      const resources = node.Resources();
      if (resources && !(resources instanceof PDFLib.PDFDict)) unsupported('uses malformed resources');
      for (const key of resources?.keys() || []) {
        const name = nameText(key), value = resources.lookup(key);
        if (name === 'Font' || name === 'ProcSet') continue;
        if (value instanceof PDFLib.PDFDict && !value.keys().length) continue;
        unsupported('shares images, embedded objects, or other complex resources');
      }
      const fonts = lookup(resources,'Font');
      if (fonts && !(fonts instanceof PDFLib.PDFDict)) unsupported('uses malformed font resources');
      const keptFonts = new Map();
      const fontFor = originalName => {
        if (!keptFonts.has(originalName)) {
          const font = lookup(fonts,originalName);
          if (!(font instanceof PDFLib.PDFDict) || font.keys().some(k=>!fontKeys.has(nameText(k)))) unsupported('uses an embedded or custom font');
          if (nameText(lookup(font,'Type')) !== 'Font' || nameText(lookup(font,'Subtype')) !== 'Type1') unsupported('uses an unsupported font type');
          const base = nameText(lookup(font,'BaseFont')), encoding = nameText(lookup(font,'Encoding'));
          if (!fontNames.has(base) || (font.has(N('Encoding')) && !encodings.has(encoding))) unsupported('uses a custom font or encoding');
          keptFonts.set(originalName,{ name:'R' + keptFonts.size, base, encoding });
        }
        return keptFonts.get(originalName).name;
      };
      const content = [];
      const parts = streams(original);
      let length = 0;
      for (const {ref, stream} of parts) {
        if (ref && markedRefs.has(ref)) unsupported('shares a marked page’s content stream');
        const bytes = await safeDecode(stream);
        if (!bytes.length) continue;
        length += bytes.length;
        scanBytes += bytes.length;
        if (length > maxStream || scanBytes > 32 * 1024 ** 2) unsupported('exceeds the content check limit');
        if (markedHashes.has(await digest(bytes))) unsupported('duplicates a marked page’s content stream');
        content.push(bytes);
      }
      const combined = new Uint8Array(length + content.length);
      let offset = 0;
      for (const part of content) { combined.set(part, offset); offset += part.length; combined[offset++] = 10; }
      const clean = cleanContent(combined,fontFor);
      if (markedTerms.size && clean) {
        const text = await (await viewer.getPage(n)).getTextContent();
        const items = text.items.map(item=>words(item.str||'')).filter(Boolean);
        const span = ' '+items.join(' ')+' ';
        const compact = items.join('').replace(/\s+/g,'');
        for (const term of markedTerms) {
          if (span.includes(' '+term+' ') || (term.length >= 4 && compact.includes(term.replace(/\s+/g,'')))) {
            unsupported('contains text also found in a marked area');
          }
        }
      }
      keep.set(n,{box,rotate,clean,fonts:[...keptFonts.values()]});
    } catch(error) {
      throw Error(`Cannot safely keep unmarked page ${n} as vector: ${error.message || 'unsupported PDF structure'}. No file was created. Review that page and mark any sensitive areas, or use a tool that supports your PDF’s structure.`);
    }
  }
  return keep;
}

export function appendUnmarked(result, data) {
  const {box,rotate,clean,fonts} = data;
  const page = result.addPage([box.width,box.height]);
  page.setMediaBox(box.x,box.y,box.width,box.height);
  page.setRotation(PDFLib.degrees((rotate % 360 + 360) % 360));
  const ctx = result.context, freshFonts = Object.create(null);
  for (const {name,base,encoding} of fonts) {
    const spec = {Type:'Font',Subtype:'Type1',BaseFont:base};
    if (encoding) spec.Encoding = encoding;
    freshFonts[name] = ctx.obj(spec);
  }
  page.node.set(N('Resources'), ctx.obj({Font:freshFonts}));
  if (clean) page.node.set(N('Contents'),ctx.register(ctx.flateStream(clean)));
  page.node.delete(N('Annots'));
  return page;
}
