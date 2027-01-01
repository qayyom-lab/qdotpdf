// Stage 1.59: Flatten PDF. Every form field and comment is drawn onto the page itself and then taken out of the file.
import { redrawField } from './fill-forms-model.js?v=stage-1-62b';
import { dropUnreferenced } from './pdf-clean.js';

const N = name => PDFLib.PDFName.of(name);
const nameOf = value => value instanceof PDFLib.PDFName ? value.asString().slice(1) : '';
const num = value => value instanceof PDFLib.PDFNumber ? value.asNumber() : NaN;
const numbers = (list, count) => {
  if (!(list instanceof PDFLib.PDFArray) || list.size() !== count) return null;
  const all = Array.from({ length: count }, (_, i) => num(list.lookup(i)));
  return all.every(Number.isFinite) ? all : null;
};
const DRAWN = new Set(['FreeText', 'Line', 'Square', 'Circle', 'Polygon', 'PolyLine', 'Highlight', 'Underline', 'Squiggly', 'StrikeOut', 'Stamp', 'Caret', 'Ink', 'Text']);
const INVISIBLE = 2 | 32; // Hidden, NoView

const annotsOf = page => { const list = page.node.lookup(N('Annots')); return list instanceof PDFLib.PDFArray ? list : null; };
/** A field can have its type on the parent. */
function inherited(dict, key) {
  for (let at = dict, depth = 0; at instanceof PDFLib.PDFDict && depth < 20; at = at.lookup(N('Parent')), depth++) {
    const value = at.lookup(N(key));
    if (value && value !== PDFLib.PDFNull) return value;
  }
}
function kindOf(dict) {
  const type = nameOf(dict.lookup(N('Subtype')));
  if (type === 'Widget') return nameOf(inherited(dict, 'FT')) === 'Sig' ? 'signature' : 'field';
  if (type === 'Popup') return 'popup';
  return DRAWN.has(type) ? 'comment' : type === 'Link' ? 'link' : 'other';
}
/** The picture that belongs to the state the annotation is in. */
function picture(dict) {
  const ap = dict.lookup(N('AP'));
  if (!(ap instanceof PDFLib.PDFDict)) return null;
  const holder = ap.lookup(N('N'));
  if (holder instanceof PDFLib.PDFStream) return { ref: ap.get(N('N')), stream: holder };
  if (!(holder instanceof PDFLib.PDFDict)) return null;
  const state = dict.lookup(N('AS')), stream = state instanceof PDFLib.PDFName ? holder.lookup(state) : null;
  return stream instanceof PDFLib.PDFStream ? { ref: holder.get(state), stream } : { empty: true };
}

/** What can be flattened, for every page: { kind, rect, hidden } */
export function inspect(doc) {
  const pages = doc.getPages().map(page => {
    const found = [], list = annotsOf(page);
    for (let i = 0; i < (list?.size() || 0); i++) {
      const dict = list.lookup(i);
      if (!(dict instanceof PDFLib.PDFDict)) continue;
      const kind = kindOf(dict), rect = numbers(dict.lookup(N('Rect')), 4);
      if (kind === 'link' || kind === 'popup' || kind === 'other') continue;
      if (kind === 'comment' && !picture(dict)?.stream) continue; // stays a comment, see flatten()
      found.push({ kind, rect, hidden: !!((num(dict.lookup(N('F'))) || 0) & INVISIBLE) || !rect || rect[0] === rect[2] || rect[1] === rect[3] });
    }
    return found;
  });
  const form = doc.catalog.lookup(N('AcroForm'));
  const isForm = form instanceof PDFLib.PDFDict, fields = isForm && form.lookup(N('Fields'));
  return { pages, xfaOnly: isForm && form.has(N('XFA')) && !(fields instanceof PDFLib.PDFArray && fields.size()) && !pages.flat().some(item => item.kind === 'field') };
}

function place(doc, page, dict, look, resources) {
  const rect = numbers(dict.lookup(N('Rect')), 4), box = numbers(look.stream.dict.lookup(N('BBox')), 4);
  if (!rect || !box) return false;
  const [a, b, c, d, e, f] = numbers(look.stream.dict.lookup(N('Matrix')), 6) || [1, 0, 0, 1, 0, 0];
  const xs = [], ys = [];
  for (const x of [box[0], box[2]]) for (const y of [box[1], box[3]]) { xs.push(a * x + c * y + e); ys.push(b * x + d * y + f); }
  const left = Math.min(...xs), low = Math.min(...ys), wide = Math.max(...xs) - left, high = Math.max(...ys) - low;
  const x = Math.min(rect[0], rect[2]), y = Math.min(rect[1], rect[3]), w = Math.abs(rect[2] - rect[0]), h = Math.abs(rect[3] - rect[1]);
  if (!wide || !high || !w || !h) return true; // nothing to see
  const own = look.stream.dict;
  own.set(N('Type'), N('XObject')); own.set(N('Subtype'), N('Form'));
  if (!own.has(N('Resources')) && resources) own.set(N('Resources'), resources);
  if (dict.has(N('OC')) && !own.has(N('OC'))) own.set(N('OC'), dict.get(N('OC')));
  const ref = look.ref instanceof PDFLib.PDFRef ? look.ref : doc.context.register(look.stream);
  const key = page.node.newXObject('Flat', ref), sx = w / wide, sy = h / high;
  page.pushOperators(PDFLib.pushGraphicsState(), PDFLib.concatTransformationMatrix(sx, 0, 0, sy, x - left * sx, y - low * sy), PDFLib.drawObject(key), PDFLib.popGraphicsState());
  return true;
}

/** Gives fields without a usable picture a new one, made from their value. */
async function redraw(doc, acro) {
  const always = acro.lookup(N('NeedAppearances')) === PDFLib.PDFBool.True, fonts = new Map();
  let font, fields = [];
  try { fields = doc.getForm().getFields(); } catch { return; }
  for (const field of fields) {
    try {
      const bare = field.acroField.getWidgets().some(widget => { const look = picture(widget.dict); return !look || look.empty && !(field instanceof PDFLib.PDFCheckBox || field instanceof PDFLib.PDFRadioGroup); });
      if (!always && !bare) continue;
      if (field instanceof PDFLib.PDFCheckBox || field instanceof PDFLib.PDFRadioGroup) { if (bare) field.defaultUpdateAppearances(); continue; }
      if (field instanceof PDFLib.PDFButton || field instanceof PDFLib.PDFSignature) continue;
      font ??= await doc.embedFont(PDFLib.StandardFonts.Helvetica);
      await redrawField(doc, field, font, fonts);
    } catch (error) { console.info('Flatten: a field keeps the picture it had. ' + error.message); }
  }
}

/** Takes the names of scripts that worked on the form out of the file; without fields they have nothing to do. */
function dropScripts(doc) {
  const names = doc.catalog.lookup(N('Names'));
  if (names instanceof PDFLib.PDFDict) names.delete(N('JavaScript'));
  doc.catalog.delete(N('AA'));
  const open = doc.catalog.lookup(N('OpenAction'));
  if (open instanceof PDFLib.PDFDict && nameOf(open.lookup(N('S'))) === 'JavaScript') doc.catalog.delete(N('OpenAction'));
}

export async function flatten(bytes, { comments = true, step = async () => {} } = {}) {
  const doc = await PDFLib.PDFDocument.load(bytes, { updateMetadata: false });
  const acro = doc.catalog.lookup(N('AcroForm')), isForm = acro instanceof PDFLib.PDFDict;
  const count = { field: 0, signature: 0, comment: 0, note: 0, hidden: 0, kept: 0 }, changed = [];
  if (isForm) { acro.delete(N('XFA')); await redraw(doc, acro); }
  const defaults = isForm ? acro.get(N('DR')) : undefined, gone = [];
  const pages = doc.getPages();
  for (const [index, page] of pages.entries()) {
    await step(index);
    const list = annotsOf(page);
    if (!list) continue;
    const stay = [], before = gone.length;
    for (let i = 0; i < list.size(); i++) {
      const entry = list.get(i), dict = list.lookup(i);
      if (!(dict instanceof PDFLib.PDFDict)) continue;
      const kind = kindOf(dict), field = kind === 'field' || kind === 'signature';
      if (!field && (!comments || kind === 'link' || kind === 'other')) {
        if (kind === 'other') count.kept++;
        stay.push(entry); continue;
      }
      if (kind !== 'popup') {
        const flags = num(dict.lookup(N('F'))) || 0, look = picture(dict);
        if (flags & INVISIBLE) count.hidden++;
        else if (look?.stream) {
          if (!place(doc, page, dict, look, field ? defaults : undefined) && !field) { count.kept++; stay.push(entry); continue; }
          count[kind]++;
        } else if (field) count[kind]++; // an empty box without a drawing
        else if (dict.has(N('IRT'))) { count.note++; } // an answer to another comment goes with it
        else { count.kept++; stay.push(entry); continue; } // a comment the file has no picture of stays a comment
        if (nameOf(dict.lookup(N('Subtype'))) === 'Text') count.note++;
      }
      gone.push([entry, dict]);
    }
    if (gone.length === before) continue;
    changed.push(index + 1);
    if (stay.length) page.node.set(N('Annots'), doc.context.obj(stay)); else page.node.delete(N('Annots'));
  }
  // The answers and notes themselves must not stay behind in the file, also not through the tags for screen readers.
  for (const [entry, dict] of gone) {
    for (let parent = dict.get(N('Parent')), depth = 0; parent instanceof PDFLib.PDFRef && depth < 20 && kindOf(dict) !== 'comment' && kindOf(dict) !== 'popup'; depth++) {
      const next = doc.context.lookup(parent);
      doc.context.delete(parent);
      parent = next instanceof PDFLib.PDFDict ? next.get(N('Parent')) : undefined;
    }
    if (entry instanceof PDFLib.PDFRef) doc.context.delete(entry);
  }
  if (isForm) {
    doc.catalog.delete(N('AcroForm')); doc.catalog.delete(N('Perms')); doc.catalog.delete(N('NeedsRendering'));
    dropScripts(doc);
  }
  if (!changed.length && !isForm) return { count, changed, bytes: null };
  dropUnreferenced(PDFLib, doc);
  return { count, changed, bytes: await doc.save({ updateFieldAppearances: false, addDefaultPage: false }) };
}
