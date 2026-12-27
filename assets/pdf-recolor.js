// Stage 1.56: changes the colors inside a PDF page to gray, or to black and white, and leaves everything else:
// letters stay letters, lines stay lines, links and form boxes keep working. A page with something this file does not
// know throws `Unsupported`; Grayscale PDF then uses a picture of that page.
import { Unsupported, colorSpace, pdfFunction, reader } from './pdf-functions.js?v=stage-1-56';
import { grayPicture } from './gray-pictures.js?v=stage-1-56';

const stop = text => { throw new Unsupported(text); };
const SPACE = /[\0\t\n\f\r ]/, END = /[\0\t\n\f\r ()<>[\]{}/%]/;
function toText(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 8192) out += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
  return out;
}
const toBytes = text => { const out = new Uint8Array(text.length); for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i); return out; };
const short = value => String(Number(value.toFixed(4)));
const nameOf = word => word.slice(1).replace(/#([0-9a-f]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));

/** Where the string that starts at `at` ends. */
function skipString(src, at) {
  if (src[at] === '<') { const end = src.indexOf('>', at); return end < 0 ? src.length : end + 1; }
  let depth = 0;
  for (; at < src.length; at++) {
    if (src[at] === '\\') at++;
    else if (src[at] === '(') depth++;
    else if (src[at] === ')' && !--depth) return at + 1;
  }
  return at;
}
function nextToken(src, at) {
  for (;;) {
    while (at < src.length && SPACE.test(src[at])) at++;
    if (src[at] !== '%') break;
    while (at < src.length && src[at] !== '\n' && src[at] !== '\r') at++;
  }
  if (at >= src.length) return null;
  const c = src[at];
  let end = at + 1;
  if (c === '(' || c === '<' && src[at + 1] !== '<') end = skipString(src, at);
  else if ((c === '<' || c === '>') && src[at + 1] === c) end = at + 2;
  else if (!'[]{}<>)'.includes(c)) while (end < src.length && !END.test(src[end])) end++;
  return { word: src.slice(at, end), start: at, end };
}

/**
 * `look` = { table: 256 new shades, bw, same: the shades are not changed, jpeg: photo quality }.
 * One recolorer serves the whole document, so a logo on every page is changed once.
 */
export function recolorer(PDFLib, doc, look) {
  const { PDFName, PDFDict, PDFStream, PDFRef, PDFHexString, PDFString } = PDFLib;
  const context = doc.context, K = PDFName.of, read = reader(PDFLib), done = new Map(), busy = new Set(), fonts = new Map();
  const shade = light => look.table[Math.round(255 * Math.min(1, Math.max(0, light)))] / 255;
  const subDict = (resources, key) => { const value = resources && read.get(resources, key); return value instanceof PDFDict ? value : undefined; };
  const spaceIn = resources => value => colorSpace(read, value, name => subDict(resources, 'ColorSpace')?.lookup(K(name)));

  /** Changes something other pages may use too: once, and the first one stays as it was. */
  async function once(value, extra, make) {
    if (!(value instanceof PDFRef)) return make(value);
    const key = value.tag + extra;
    if (done.has(key)) return done.get(key);
    if (busy.has(key)) stop('A drawing inside itself.');
    busy.add(key);
    try {
      const old = context.lookup(value), fresh = await make(old), result = fresh === old ? value : fresh instanceof PDFRef ? fresh : context.register(fresh);
      done.set(key, result); return result;
    } finally { busy.delete(key); }
  }

  function shading(value, resources) {
    const dict = read.dictOf(value) ?? stop('Shading is missing.'), type = read.number(read.get(dict, 'ShadingType'));
    const space = spaceIn(resources)(read.get(dict, 'ColorSpace')), rule = read.get(dict, 'Function');
    if (!rule || type === 1 || ['indexed', 'pattern'].includes(space.kind)) stop('An unusual kind of shading.');
    const run = pdfFunction(read, rule);
    let domain = read.numbers(read.get(dict, 'Domain')) ?? [0, 1];
    if (type > 3) domain = read.numbers(read.get(dict, 'Decode')).slice(4, 6);
    const count = 512, steps = Uint8Array.from({ length: count }, (_, i) => Math.round(255 * shade(space.light(run([domain[0] + i / (count - 1) * (domain[1] - domain[0])])))));
    const copy = value instanceof PDFStream ? value.clone(context) : dict.clone(context), into = read.dictOf(copy);
    const low = Math.min(...domain), high = Math.max(...domain);
    if (domain[0] > domain[1]) steps.reverse();
    into.set(K('ColorSpace'), K('DeviceGray'));
    into.set(K('Function'), context.register(context.flateStream(steps, { FunctionType: 0, Domain: [low, high === low ? low + 1 : high], Range: [0, 1], Size: [count], BitsPerSample: 8 })));
    const back = read.numbers(read.get(dict, 'Background'));
    if (back) into.set(K('Background'), context.obj([shade(space.light(back))]));
    return copy;
  }

  async function pattern(value, resources) {
    const dict = read.dictOf(value) ?? stop('A pattern is missing.');
    if (read.number(read.get(dict, 'PatternType')) === 2) {
      const copy = dict.clone(context), inner = shading(read.get(dict, 'Shading'), resources);
      copy.set(K('Shading'), inner instanceof PDFStream ? context.register(inner) : inner);
      return copy;
    }
    return read.number(read.get(dict, 'PaintType')) === 2 ? value : drawing(value, resources);
  }

  /** Letters that are little drawings with colors of their own, like the emoji of Google Docs. Other letters return undefined. */
  async function letters(value, resources) {
    const font = value instanceof PDFRef ? context.lookup(value) : value;
    if (!(font instanceof PDFDict) || read.name(read.get(font, 'Subtype')) !== 'Type3') return;
    const drawings = [...(subDict(font, 'CharProcs')?.entries() ?? [])].filter(([, item]) => context.lookup(item) instanceof PDFStream);
    if (!fonts.has(font)) fonts.set(font, drawings.some(([, item]) => /(^|\s)d0(\s|$)/.test(toText(read.bytes(context.lookup(item))))));
    if (!fonts.get(font)) return;
    return once(value, ' letters', async () => {
      const copy = font.clone(context), procs = context.obj({}), all = context.obj({}), own = subDict(font, 'Resources') ?? resources;
      for (const [key, item] of drawings) {
        const { text, resources: fresh } = await rewrite(toText(read.bytes(context.lookup(item))), own, 'Letter' + procs.keys().length + 'x');
        procs.set(key, context.register(context.flateStream(toBytes(text))));
        for (const [group, found] of fresh.entries()) {
          const known = all.get(group);
          if (known instanceof PDFDict && found instanceof PDFDict) for (const [name, one] of found.entries()) known.set(name, one); else all.set(group, found instanceof PDFDict ? found.clone(context) : found);
        }
      }
      copy.set(K('CharProcs'), procs); copy.set(K('Resources'), all);
      return copy;
    });
  }
  /**
   * Black and white has no half see-through parts. Their color is mixed with white paper first, and then only darkens what
   * lies under it, so words under a marker stay readable. Returns the new settings, or undefined when they can stay.
   */
  function solid(resources, name, state) {
    const settings = subDict(resources, 'ExtGState')?.lookup(K(name));
    if (!look.bw || !(settings instanceof PDFDict)) return;
    const blend = read.get(settings, 'BM'), fill = read.number(read.get(settings, 'ca')), stroke = read.number(read.get(settings, 'CA'));
    if (read.get(settings, 'SMask') instanceof PDFDict || blend && /^(Soft|Hue|Sat|Color$|Lum)/.test(read.name(blend) ?? 'Soft')) stop('See-through parts would give gray.');
    if (fill === undefined && stroke === undefined) return;
    state.seen = { fill: fill ?? state.seen.fill, stroke: stroke ?? state.seen.stroke };
    const copy = settings.clone(context), through = state.seen.fill < 1 || state.seen.stroke < 1;
    copy.set(K('ca'), context.obj(1)); copy.set(K('CA'), context.obj(1));
    if (!blend || read.name(blend) === 'Normal') copy.set(K('BM'), K(through ? 'Multiply' : 'Normal'));
    return copy;
  }

  /** A small picture written between the drawing steps: BI (settings) ID (data) EI. */
  function inlinePicture(src, at) {
    const objects = [], open = [];
    let token;
    const add = value => (open.at(-1) ?? objects).push(value);
    while ((token = nextToken(src, at)) && token.word !== 'ID') {
      const word = token.word; at = token.end;
      if (word === '[' || word === '<<') open.push([]);
      else if (word === ']') { const list = open.pop() ?? stop('A picture that cannot be read.'); add(context.obj(list)); }
      else if (word === '>>') {
        const list = open.pop() ?? stop('A picture that cannot be read.'), inner = context.obj({});
        for (let i = 0; i + 1 < list.length; i += 2) inner.set(list[i], list[i + 1]);
        add(inner);
      }
      else if (word[0] === '/') add(K(nameOf(word)));
      else if (word === 'true' || word === 'false') add(context.obj(word === 'true'));
      else if (word[0] === '(') add(PDFString.of(word.slice(1, -1)));
      else if (word[0] === '<') add(PDFHexString.of(word.slice(1, -1).replace(/\s/g, '')));
      else add(context.obj(Number(word)));
    }
    if (!token) stop('A picture that cannot be read.');
    const dict = context.obj({});
    for (let i = 0; i + 1 < objects.length; i += 2) dict.set(objects[i], objects[i + 1]);
    const from = token.end + 1, end = /[\0\t\n\f\r ]EI(?=[\0\t\n\f\r ]|$)/g;
    end.lastIndex = from - 1;
    let found;
    while ((found = end.exec(src)) && /[^\t\n\f\r -~]/.test(src.slice(end.lastIndex, end.lastIndex + 12))) { /* these letters were part of the picture */ }
    if (!found) stop('A picture without an end.');
    return { stream: PDFLib.PDFRawStream.of(dict, toBytes(src.slice(from, Math.max(from, found.index)))), end: end.lastIndex };
  }

  /** The drawing steps with every color changed, and the resources they use. */
  async function rewrite(src, resources, own = '', seen = { fill: 1, stroke: 1 }) {
    if (!(resources instanceof PDFDict)) resources = undefined;
    const used = { XObject: new Map(), Pattern: new Map(), Shading: new Map() }, spaceOf = spaceIn(resources);
    const GRAY = spaceOf(K('DeviceGray')), RGB = spaceOf(K('DeviceRGB')), CMYK = spaceOf(K('DeviceCMYK'));
    const fetch = async (group, name, make) => {
      if (used[group].has(name)) return;
      const value = subDict(resources, group)?.get(K(name));
      if (value) used[group].set(name, await make(value));
    };
    let state = { fill: GRAY, stroke: GRAY, seen, light: { fill: 0, stroke: 0 } }, underGray = false, pictures = 0, copied = 0, token, at = 0, operands = [];
    const saved = [], out = [], drawn = new Map(), settings = new Map();
    const replace = (start, end, text) => { out.push(src.slice(copied, start), text); copied = end; };
    const numbers = () => operands.filter(o => /^[-+.\d]/.test(o.word)).map(o => { const v = parseFloat(o.word.replace(/^[-+]*-/, '-')); return Number.isFinite(v) ? v : 0; });
    const mixed = part => short(shade(1 - (1 - state.light[part]) * state.seen[part]));
    const grayOf = (space, values, part) => {
      state.light = { ...state.light, [part]: Math.min(1, Math.max(0, space.light(Array.from({ length: space.n }, (_, i) => values[i] ?? 0)))) };
      return mixed(part);
    };
    const whole = () => { if (state.seen.fill < 1) stop('See-through parts would give gray.'); };
    while ((token = nextToken(src, at))) {
      at = token.end;
      const { word } = token, first = word[0];
      if (/[-+.\d/(<>[\]{})]/.test(first) || word === 'true' || word === 'false' || word === 'null') { operands.push(token); continue; }
      const start = operands[0]?.start ?? token.start, stroke = /^[A-Z]/.test(word), part = stroke ? 'stroke' : 'fill', last = operands.at(-1)?.word;
      if (word === 'q') saved.push({ ...state });
      else if (word === 'Q') state = saved.pop() ?? state;
      else if (word === 'g' || word === 'G') { state[part] = GRAY; const gray = grayOf(GRAY, numbers(), part); if (!look.same) replace(start, at, gray + ' ' + word); }
      else if (word === 'rg' || word === 'RG') { state[part] = RGB; replace(start, at, grayOf(RGB, numbers(), part) + (stroke ? ' G' : ' g')); }
      else if (word === 'k' || word === 'K') { state[part] = CMYK; replace(start, at, grayOf(CMYK, numbers(), part) + (stroke ? ' G' : ' g')); }
      else if (word === 'cs' || word === 'CS') {
        const space = state[part] = spaceOf(K(nameOf(last ?? stop('A color space is missing.'))));
        if (space.kind === 'pattern') { underGray ||= Boolean(space.under); replace(start, at, (space.under ? '/QdotUnder ' : '/Pattern ') + word); }
        else replace(start, at, grayOf(space, space.first, part) + (stroke ? ' G' : ' g'));
      } else if (/^(sc|scn|SC|SCN)$/.test(word)) {
        const space = state[part];
        if (space.kind === 'pattern') {
          if (last?.[0] !== '/') stop('A pattern is missing.');
          if (state.seen[part] < 1) stop('See-through parts would give gray.');
          await fetch('Pattern', nameOf(last), value => once(value, '', old => pattern(old, resources)));
          if (space.under) replace(start, at, grayOf(space.under, numbers(), part) + ' ' + last + ' ' + word);
        } else replace(start, at, grayOf(space, numbers(), part) + (stroke ? ' G' : ' g'));
      } else if (word === 'Do' && last) await fetch('XObject', nameOf(last), value => xobject(value, resources, state.seen));
      else if (word === 'sh' && last) { whole(); await fetch('Shading', nameOf(last), value => once(value, '', old => shading(old, resources))); }
      else if (word === 'gs' && last) {
        const fresh = solid(resources, nameOf(last), state);
        if (fresh) {
          const name = nameOf(last) + 'Q' + settings.size;
          settings.set(name, fresh); replace(start, at, `/${name.replace(/[^\w.+-]/g, c => '#' + c.charCodeAt(0).toString(16).padStart(2, '0'))} gs`);
          for (const [part, op] of [['fill', 'g'], ['stroke', 'G']]) if (state[part].kind !== 'pattern') out.push(` ${mixed(part)} ${op}`);
        }
      }
      else if (word === 'Tf' && operands[0]) {
        const name = nameOf(operands[0].word), value = subDict(resources, 'Font')?.get(K(name)), fresh = value && !drawn.has(name) && await letters(value, resources);
        if (fresh) drawn.set(name, fresh);
      }
      else if (word === 'BI') {
        const { stream, end } = inlinePicture(src, at), fresh = await grayPicture({ PDFLib, read, context, stream, spaceOf, look, seen: state.seen.fill });
        at = end;
        if (fresh !== stream) { const name = 'QdotPicture' + own + ++pictures; used.XObject.set(name, context.register(fresh)); replace(token.start, at, '/' + name + ' Do'); }
      }
      operands = [];
    }
    out.push(src.slice(copied));
    const fresh = resources ? resources.clone(context) : context.obj({});
    fresh.delete(K('ColorSpace')); // the colors are written as plain gray now
    if (underGray) fresh.set(K('ColorSpace'), context.obj({ QdotUnder: ['Pattern', 'DeviceGray'] }));
    for (const [group, items] of Object.entries(used)) {
      fresh.delete(K(group));
      if (!items.size) continue;
      const dict = context.obj({});
      for (const [name, value] of items) dict.set(K(name), value instanceof PDFStream ? context.register(value) : value);
      fresh.set(K(group), dict);
    }
    for (const [group, items] of [['Font', drawn], ['ExtGState', settings]]) if (items.size) {
      const all = subDict(resources, group).clone(context);
      for (const [name, value] of items) all.set(K(name), value);
      fresh.set(K(group), all);
    }
    return { text: out.join(''), resources: fresh };
  }

  function grayGroup(dict) { // parts that are mixed with what lies under them are mixed in gray
    const group = read.get(dict, 'Group');
    if (!(group instanceof PDFDict) || !group.has(K('CS'))) return;
    const copy = group.clone(context); copy.set(K('CS'), K('DeviceGray')); dict.set(K('Group'), copy);
  }
  /** A drawing with steps of its own: a form, a repeated pattern, or the look of a note or form box. */
  async function drawing(stream, resources, seen) {
    const { text, resources: fresh } = await rewrite(toText(read.bytes(stream)), read.get(stream.dict, 'Resources') ?? resources, '', seen);
    const copy = context.flateStream(toBytes(text));
    for (const [key, value] of stream.dict.entries()) if (!['/Length', '/Filter', '/DecodeParms', '/Resources'].includes(key.toString())) copy.dict.set(key, value);
    copy.dict.set(K('Resources'), fresh);
    grayGroup(copy.dict);
    return copy;
  }
  function xobject(value, resources, seen = { fill: 1, stroke: 1 }) {
    const dict = read.dictOf(value instanceof PDFRef ? context.lookup(value) : value) ?? stop('A drawing is missing.');
    const through = seen.fill < 1 || seen.stroke < 1 ? ` ${seen.fill} ${seen.stroke}` : '';
    if (read.name(read.get(dict, 'Subtype')) === 'Image') return once(value, through, stream => grayPicture({ PDFLib, read, context, stream, spaceOf: spaceIn(resources), look, seen: seen.fill }));
    const borrowed = read.get(dict, 'Resources') ? '' : ' ' + (resources ? [...ids.entries()].find(([known]) => known === resources)?.[1] ?? (ids.set(resources, ids.size + 1), ids.size) : 0);
    return once(value, borrowed + through, stream => drawing(stream, resources, seen));
  }
  const ids = new Map(); // drawings without resources use those of the page they stand on

  const tint = values => { const v = shade(({ 1: spaceIn()(K('DeviceGray')), 3: spaceIn()(K('DeviceRGB')), 4: spaceIn()(K('DeviceCMYK')) }[values.length] ?? stop('An unusual color.')).light(values)); return context.obj([v, v, v]); }; // three equal parts: some PDF programs only know this form
  async function note(annot) { // links, comments and form boxes
    const looks = read.get(annot, 'AP');
    if (looks instanceof PDFDict) {
      const fresh = context.obj({});
      for (const [key, value] of looks.entries()) {
        const target = value instanceof PDFRef ? context.lookup(value) : value;
        if (target instanceof PDFStream) fresh.set(key, await xobject(value));
        else if (target instanceof PDFDict) {
          const states = context.obj({});
          for (const [state, item] of target.entries()) states.set(state, (item instanceof PDFRef ? context.lookup(item) : item) instanceof PDFStream ? await xobject(item) : item);
          fresh.set(key, states);
        }
      }
      annot.set(K('AP'), fresh);
    }
    for (const [dict, keys] of [[annot, ['C', 'IC']], [subDict(annot, 'MK'), ['BC', 'BG']]]) for (const key of dict ? keys : []) {
      const values = read.numbers(read.get(dict, key));
      if (values?.length) dict.set(K(key), tint(values));
    }
    let style = read.get(annot, 'DA');
    if (read.name(read.get(annot, 'Subtype')) === 'Widget') style ??= inherited(annot, 'DA') ?? (subDict(doc.catalog, 'AcroForm') && read.get(subDict(doc.catalog, 'AcroForm'), 'DA'));
    if (style instanceof PDFString || style instanceof PDFHexString) annot.set(K('DA'), PDFString.of((await rewrite(toText(style.asBytes()), undefined)).text));
  }

  function inherited(node, key) { // a page may take these from the group of pages it belongs to
    for (let i = 0; node instanceof PDFDict && i < 40; i++) { const value = read.get(node, key); if (value) return value; node = read.get(node, 'Parent'); }
  }

  return {
    async page(page) {
      const node = page.node, contents = node.Contents(), parts = contents instanceof read.PDFArray ? read.list(contents) : contents ? [contents] : [];
      const { text, resources } = await rewrite(parts.filter(part => part instanceof PDFStream).map(part => toText(read.bytes(part))).join('\n'), inherited(node, 'Resources'));
      for (const annot of read.list(read.get(node, 'Annots')) ?? []) if (annot instanceof PDFDict) await note(annot);
      node.set(K('Contents'), context.register(context.flateStream(toBytes(text))));
      node.set(K('Resources'), resources);
      node.delete(K('Thumb'));
      grayGroup(node);
    }
  };
}
