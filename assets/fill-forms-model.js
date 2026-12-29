import { drawPiece, isRtlLine, layoutLine } from './text-layout.js?v=stage-1-51b';
import { embedPdfFont } from './font-catalog.js?v=stage-1-51b';
const normalized = text => String(text ?? '').replace(/\r\n?/g, '\n');
const pdfName = name => PDFLib.PDFName.of(name);
const single = values => values[0] ?? '';
const unsupported = reason => ({ type: 'unsupported', reason });

const pdfString = str => PDFLib.PDFHexString.fromText(str);
const fieldValue = (field, key) => field.acroField.dict.get(pdfName(key));
function decode(value) { return value?.decodeText?.() ?? ''; }

function choice(field, multiple, dropdown) {
  const options = field.acroField.getOptions().map(item => ({ value: decode(item.value), label: decode(item.display || item.value) }));
  if (!options.length) return unsupported('This field does not provide any choices.');
  if (options.some(option => !option.value) || new Set(options.map(option => option.value)).size !== options.length) {
    return unsupported('This field has ambiguous or empty option values.');
  }
  const values = field.getSelected();
  const custom = dropdown && field.isEditable() && !multiple;
  const ids = values.map(value => options.find(option => option.value === value)?.value
    ?? options.find(option => option.label === value)?.value
    ?? (custom ? value : undefined));
  if (ids.includes(undefined) || (!multiple && ids.length > 1)) {
    return unsupported('This field contains a value that does not match its listed options.');
  }
  return { type: custom ? 'combo' : multiple ? 'multi' : 'select', options, initial: multiple ? ids : single(ids), dropdown };
}

function fieldType(field) {
  if (field.isReadOnly()) return unsupported('Read-only field.');
  if (field instanceof PDFLib.PDFTextField) {
    if (field.isPassword() || field.isFileSelector() || field.isRichFormatted()) {
      return unsupported('Password, attachment, and rich-text fields are not editable here.');
    }
    const type = field.isMultiline() ? 'textarea' : 'text';
    const initial = normalized(field.getText());
    if (type === 'text' && initial.includes('\n')) return unsupported('An existing line break cannot be safely edited in this single-line field.');
    return { type, initial, maxLength: field.getMaxLength() };
  }
  if (field instanceof PDFLib.PDFCheckBox) return { type: 'check', initial: field.isChecked() };
  if (field instanceof PDFLib.PDFRadioGroup) {
    const options = field.getOptions();
    if (!options.length || options.some(value => !value) || new Set(options).size !== options.length) {
      return unsupported('This radio group does not have distinct named options.');
    }
    const initial = field.getSelected() ?? '';
    if (initial && !options.includes(initial)) return unsupported('The selected radio option could not be identified.');
    return { type: 'radio', options: options.map(value => ({ label: value, value })), initial,
      canClear: field.isOffToggleable() && !field.isRequired() };
  }
  if (field instanceof PDFLib.PDFDropdown || field instanceof PDFLib.PDFOptionList) {
    return choice(field, field.isMultiselect(), field instanceof PDFLib.PDFDropdown);
  }
  if (field instanceof PDFLib.PDFSignature) return unsupported('Signature fields are not filled here.');
  return unsupported('Buttons and other unsupported field types are left unchanged.');
}

export async function inspectForm(bytes) {
  let doc;
  try { doc = await PDFLib.PDFDocument.load(bytes, { updateMetadata: false }); }
  catch (error) {
    if (/encrypted/i.test(error?.message || '')) throw Error('This PDF is encrypted. Unlock it before filling the form.');
    throw Error('This file could not be read as a PDF.');
  }
  // pdf-lib's getForm() removes XFA automatically; reject it before requesting the form.
  const acroForm = doc.catalog.lookupMaybe(pdfName('AcroForm'), PDFLib.PDFDict);
  if (acroForm?.has(pdfName('XFA'))) throw Error('XFA forms are not supported. Open this PDF in a viewer that supports XFA.');
  const form = doc.getForm();
  const fields = form.getFields();
  if (doc.catalog.has(pdfName('Perms')) || fields.some(field =>
    field instanceof PDFLib.PDFSignature && fieldValue(field, 'V') && fieldValue(field, 'V') !== PDFLib.PDFNull)) {
    throw Error('This PDF may already be digitally signed or certified. To avoid invalidating it, no changes will be made.');
  }
  // Stage 1.46: a PDF without fields opens in fill mode (type on the page) instead of stopping here.
  if (!fields.length) throw Object.assign(Error('No interactive form fields found. For a scanned or flat form, use Edit PDF to place text.'), { noFields: true });
  if (doc.getPageCount() > 600 || fields.length > 2500) throw Error('This form exceeds the 600-page or 2,500-field limit.');
  const pageNumber = new Map(doc.getPages().map((page, index) => [page.ref, index + 1]));
  const dupe = new Set(), names = new Set();
  for (const field of fields) { const name = field.getName(); if (names.has(name)) dupe.add(name); names.add(name); }
  const editable = [], readOnly = [];
  for (const field of fields) {
    const name = field.getName();
    const label = decode(fieldValue(field, 'TU')) || name || 'Unnamed field';
    try {
      const widgets = field.acroField.getWidgets().filter(widget => !(widget.dict.lookupMaybe(pdfName('F'), PDFLib.PDFNumber)?.asNumber() & 35));
      const pages = [...new Set(widgets.map(widget => {
        try { return pageNumber.get(form.findWidgetPage(widget).ref); } catch { return undefined; }
      }).filter(Boolean))].sort((a, b) => a - b);
      const model = widgets.length && name && !dupe.has(name)
        ? fieldType(field) : unsupported('This field has no visible control or does not have a unique name.');
      const item = { name, label, pages, required: field.isRequired(), ...model };
      (model.type === 'unsupported' ? readOnly : editable).push(item);
    } catch { readOnly.push({ name, label, reason: 'This field could not be safely interpreted.' }); }
  }
  if (!editable.length) throw Error('This PDF has no supported editable fields. Read-only fields and unsupported field types are left unchanged.');
  return { editable, readOnly, pageCount: doc.getPageCount() };
}

function checkText(font, value) {
  for (const line of value.split('\n')) font.encodeText(line.replace(/\t/g, ' '));
}

const canEncode = (font, value) => { try { checkText(font, value); return true; } catch { return false; } };

// Stage 1.51: a value the standard PDF font cannot show (Arabic, for example) is drawn with the bundled fonts.
// The field stays a real field and its value is stored as typed; only its picture on the page is made here.
async function drawValue(doc, field, value, font, fonts) {
  const get = async name => { if (!fonts.has(name)) fonts.set(name, await embedPdfFont(doc, name)); return fonts.get(name); };
  const choiceField = field instanceof PDFLib.PDFDropdown;
  // Making the background writes a font size worked out for an empty field, so the form's own settings are put back.
  const kept = [field.acroField, ...field.acroField.getWidgets()].map(owner => [owner.dict, owner.dict.get(pdfName('DA'))]);
  // The field's own background and border first, without text.
  const provider = choiceField ? PDFLib.defaultDropdownAppearanceProvider : PDFLib.defaultTextFieldAppearanceProvider;
  field.updateAppearances(font, (original, widget, own) => {
    const empty = Object.create(original);
    empty.getText = () => ''; empty.getSelected = () => [];
    return provider(empty, widget, own);
  });
  for (const [dict, look] of kept) if (look) dict.set(pdfName('DA'), look); else dict.delete(pdfName('DA'));
  const multiline = !choiceField && field.isMultiline();
  for (const widget of field.acroField.getWidgets()) {
    const { width, height } = widget.getRectangle();
    const turn = ((widget.getAppearanceCharacteristics()?.getRotation() || 0) % 360 + 360) % 360;
    const [w, h] = turn % 180 ? [height, width] : [width, height];
    const look = widget.getDefaultAppearance?.() || field.acroField.getDefaultAppearance() || '';
    const inks = /((?:[\d.]+\s+){1,4})(g|rg|k)\b/.exec(look), ink = inks ? inks[1].trim().split(/\s+/).map(Number) : [0];
    const color = inks?.[2] === 'rg' && ink.length === 3 ? PDFLib.rgb(...ink) : inks?.[2] === 'k' && ink.length === 4 ? PDFLib.cmyk(...ink) : PDFLib.grayscale(ink[0] || 0);
    const fixed = Number(/([\d.]+)\s+Tf/.exec(look)?.[1]) || 0;
    const name = /ti(mes|ro)|serif/i.test(look) ? 'Times-Roman' : 'Helvetica';
    const pad = 2 + (widget.getBorderStyle()?.getWidth() ?? 1), room = Math.max(1, w - pad * 2);
    const lay = text => layoutLine([{ t: text, name }], get);
    const wrap = async size => {
      const lines = [];
      for (const paragraph of value.replace(/\t/g, ' ').split('\n')) {
        let line = '';
        for (const word of multiline ? paragraph.split(' ') : [paragraph]) {
          const longer = line ? line + ' ' + word : word;
          if (line && (await lay(longer)).width * size > room) { lines.push(line); line = word; } else line = longer;
        }
        lines.push(line);
      }
      return Promise.all(lines.map(async text => ({ ...await lay(text), right: isRtlLine(text) })));
    };
    let size = fixed || (multiline ? 12 : Math.min(12, Math.max(4, (h - pad) * 0.7)));
    let lines = await wrap(size);
    // Long text gets smaller to fit its field.
    while (size > 4 && (lines.some(line => line.width * size > room) || (multiline && lines.length * size * 1.25 > h - pad))) { size -= 0.5; lines = await wrap(size); }
    const sheet = doc.addPage([w, h]);
    const align = choiceField ? 0 : field.getAlignment();
    let base = multiline ? h - pad - size : (h - size * 0.7) / 2;
    for (const line of lines) {
      const free = room - line.width * size;
      let x = pad + (align === 1 ? free / 2 : align === 2 || line.right ? free : 0);
      for (const piece of line.pieces) { drawPiece(sheet, piece, { x, y: base, size, color }); x += piece.width * size; }
      base -= size * 1.25;
    }
    const words = doc.context.register(doc.context.formXObject(sheet.getContentStream().operators.slice(), {
      BBox: doc.context.obj([0, 0, w, h]), Resources: sheet.node.Resources() }));
    doc.removePage(doc.getPageCount() - 1);
    const normal = widget.getNormalAppearance();
    const picture = normal instanceof PDFLib.PDFRef ? doc.context.lookup(normal) : normal;
    const resources = picture.dict.lookupMaybe(pdfName('Resources'), PDFLib.PDFDict) || doc.context.obj({});
    picture.dict.set(pdfName('Resources'), resources);
    resources.set(pdfName('XObject'), doc.context.obj({ Words: words }));
    const place = { 0: [1, 0, 0, 1, 0, 0], 90: [0, 1, -1, 0, width, 0], 180: [-1, 0, 0, -1, width, height], 270: [0, -1, 1, 0, 0, height] }[turn];
    picture.push(PDFLib.pushGraphicsState(), PDFLib.concatTransformationMatrix(...place), PDFLib.drawObject('Words'), PDFLib.popGraphicsState());
  }
}

async function applyChoice(field, model, value, font, doc, fonts) {
  const selected = Array.isArray(value) ? value : value ? [value] : [];
  const labels = selected.map(token => {
    const option = model.options.find(entry => entry.value === token);
    if (!option && model.type !== 'combo') throw Error('Choose a listed option.');
    return option?.label ?? token;
  });
  // Save the actual export values, not the labels shown in the browser.
  const acro = field.acroField;
  const dict = acro.dict;
  if (!selected.length) dict.delete(pdfName('V'));
  else dict.set(pdfName('V'), selected.length === 1 ? pdfString(selected[0]) : doc.context.obj(selected.map(pdfString)));
  const indices = model.options.map((entry, index) => selected.includes(entry.value) ? index : -1).filter(index => index >= 0);
  if (indices.length > 1) dict.set(pdfName('I'), doc.context.obj(indices));
  else dict.delete(pdfName('I'));
  const provider = model.dropdown ? PDFLib.defaultDropdownAppearanceProvider : PDFLib.defaultOptionListAppearanceProvider;
  if (model.dropdown && !labels.every(text => canEncode(font, text))) { await drawValue(doc, field, labels.join(', '), font, fonts); return; }
  (model.dropdown ? labels : model.options.map(option => option.label)).forEach(text => checkText(font, text));
  field.updateAppearances(font, (original, widget, appearanceFont) => {
    const display = Object.create(original);
    display.getSelected = () => labels;
    return provider(display, widget, appearanceFont);
  });
}

export async function exportForm(bytes, edits) {
  if (!edits.length) return bytes;
  const doc = await PDFLib.PDFDocument.load(bytes, { updateMetadata: false });
  await applyEdits(doc, edits);
  // Do not rewrite untouched widgets or flatten the form.
  return doc.save({ updateFieldAppearances: false });
}

// Stage 1.59: pdf-lib can't read font size and colour when a file writes them with escapes ("\\057Helv"), so they are written plainly first.
function plainLook(field) {
  for (const { dict } of [field.acroField, ...field.acroField.getWidgets()]) {
    const look = dict.lookup(pdfName('DA'));
    if (look instanceof PDFLib.PDFString && look.asString().includes('\\')) dict.set(pdfName('DA'), PDFLib.PDFString.of(look.decodeText().replace(/[\\()]/g, '\\$&')));
  }
}

/** Stage 1.59: pdf-lib makes the letters of a box for several lines so large that only the first line shows when the form leaves the size open.
    Here they start at 12 and get smaller until every line fits. The form itself keeps its open size. */
function drawText(field, font) {
  const text = field.isMultiline() ? normalized(field.getText()) : '', kept = [];
  for (const widget of text ? field.acroField.getWidgets() : []) {
    const look = widget.getDefaultAppearance?.() || field.acroField.getDefaultAppearance() || '';
    if (Number(/([\d.]+)\s+Tf/.exec(look)?.[1])) continue; // the form asks for this size
    const { width, height } = widget.getRectangle(), turn = Math.abs(widget.getAppearanceCharacteristics()?.getRotation() || 0) % 180;
    const pad = 1 + (widget.getBorderStyle()?.getWidth() ?? 0), bounds = { x: pad, y: pad, width: Math.max(1, (turn ? height : width) - pad * 2), height: Math.max(1, (turn ? width : height) - pad * 2) };
    let size = 12;
    for (; size > 4; size -= 0.5) {
      const laid = PDFLib.layoutMultilineText(text, { alignment: field.getAlignment(), fontSize: size, font, bounds });
      if (laid.lines.length * laid.lineHeight <= bounds.height - 2 && laid.lines.every(line => line.width <= bounds.width)) break;
    }
    kept.push([widget.dict, widget.dict.get(pdfName('DA'))]);
    const sized = /[\d.]+\s+Tf/.test(look) ? look.replace(/[\d.]+(\s+Tf)/, size + '$1') : '/' + font.name + ' ' + size + ' Tf ' + (look || '0 g');
    widget.dict.set(pdfName('DA'), PDFLib.PDFString.of(sized));
  }
  const own = kept.length ? field.acroField.dict.get(pdfName('DA')) : undefined;
  field.updateAppearances(font);
  for (const [dict, look] of kept) if (look) dict.set(pdfName('DA'), look); else dict.delete(pdfName('DA'));
  if (own) field.acroField.dict.set(pdfName('DA'), own);
}

/** Stage 1.46f: writes the values into the real fields of an open pdf-lib document (used by Edit PDF's fill mode too). */
export async function applyEdits(doc, edits) {
  const form = doc.getForm();
  const fields = new Map(form.getFields().map(field => [field.getName(), field]));
  let font;
  const fonts = new Map();
  for (const { model, value } of edits) {
    const field = fields.get(model.name);
    if (!field || field.isReadOnly()) throw Error('The form field “' + model.label + '” is no longer editable.');
    try {
      plainLook(field);
      if (model.type === 'check') {
        value ? field.check() : field.uncheck();
        // Selecting an existing checkbox state updates the widget without discarding its original art.
        if (field.needsAppearancesUpdate()) field.defaultUpdateAppearances();
      } else if (model.type === 'radio') {
        if (value) field.select(value);
        else if (model.canClear) field.clear();
        if (field.needsAppearancesUpdate()) field.defaultUpdateAppearances();
      } else {
        font ??= await doc.embedFont(PDFLib.StandardFonts.Helvetica);
        if (model.type === 'text' || model.type === 'textarea') {
          field.setText(value);
          if (canEncode(font, value)) drawText(field, font);
          else await drawValue(doc, field, value, font, fonts);
        } else await applyChoice(field, model, value, font, doc, fonts);
      }
    } catch (error) {
      if (/WinAnsi|cannot encode|encode.*character/i.test(error?.message || '')) {
        throw Error('“' + model.label + '” contains characters the standard PDF font cannot display. Use Western European text or common punctuation.');
      }
      throw Error('“' + model.label + '” could not be saved safely: ' + (error?.message || 'invalid value'));
    }
  }
}

export async function flattenForm(bytes) {
  const unsupported = 'A field has an unavailable or unsupported appearance. Download the editable PDF to keep all fields and values.';
  const doc = await PDFLib.PDFDocument.load(bytes, { updateMetadata: false });
  const acroForm = doc.catalog.lookupMaybe(pdfName('AcroForm'), PDFLib.PDFDict);
  if (doc.catalog.has(pdfName('Perms')) || acroForm?.has(pdfName('XFA'))) throw Error(unsupported);
  const form = doc.getForm();
  const fields = form.getFields();
  if (!fields.length || fields.some(field => field instanceof PDFLib.PDFSignature)) {
    throw Error('Forms containing signature fields cannot be flattened here. Download the editable PDF.');
  }
  const n = item => item instanceof PDFLib.PDFNumber ? item.asNumber() : NaN;
  const matches = (items, values) => items instanceof PDFLib.PDFArray && items.size() === values.length
    && values.every((value, i) => Math.abs(n(items.lookup(i)) - value) < .03);
  const widgetRefs = [];
  try {
    if (acroForm.lookup(pdfName('NeedAppearances')) === PDFLib.PDFBool.True) throw Error(unsupported);
    for (const field of fields) {
      if (!(field instanceof PDFLib.PDFTextField || field instanceof PDFLib.PDFCheckBox ||
        field instanceof PDFLib.PDFRadioGroup || field instanceof PDFLib.PDFDropdown || field instanceof PDFLib.PDFOptionList)) throw Error(unsupported);
      for (const widget of field.acroField.getWidgets()) {
        const flags = n(widget.dict.lookup(pdfName('F'))) || 0;
        if (flags & (1|2|8|16|32|256) || widget.dict.has(pdfName('OC')) ||
          (widget.getAppearanceCharacteristics()?.getRotation() || 0) % 360) throw Error(unsupported);
        const page = form.findWidgetPage(widget);
        const widgetRef = doc.context.getObjectRef(widget.dict);
        if (!widgetRef || !page.node.Annots()?.asArray().includes(widgetRef)) throw Error(unsupported);
        widgetRefs.push({ page, widgetRef });
        const ref = form.findWidgetAppearanceRef(field, widget);
        if (field instanceof PDFLib.PDFCheckBox || field instanceof PDFLib.PDFRadioGroup) {
          const normal = widget.getNormalAppearance();
          const state = widget.dict.lookup(pdfName('AS'));
          if (!(normal instanceof PDFLib.PDFDict) || !state || normal.get(state) !== ref) throw Error(unsupported);
        }
        const ap = doc.context.lookup(ref);
        const size = widget.getRectangle();
        if (!(ap instanceof PDFLib.PDFStream) || !(size.width > 0 && size.height > 0) ||
           !matches(ap.dict.lookup(pdfName('BBox')), [0, 0, size.width, size.height])) throw Error(unsupported);
        const matrix = ap.dict.lookup(pdfName('Matrix'));
        if (matrix && !matches(matrix, [1, 0, 0, 1, 0, 0])) throw Error(unsupported);
      }
    }
    if (!widgetRefs.length) throw Error(unsupported);
    form.flatten({ updateFieldAppearances: false });
    // Some compound widgets leave a dangling Annots entry in pdf-lib after flatten.
    for (const { page, widgetRef } of widgetRefs) page.node.removeAnnot(widgetRef);
    if (form.getFields().length || doc.getPages().some(page => {
      const annots = page.node.Annots();
      return annots?.asArray().some(ref => {
        const annot = doc.context.lookup(ref);
        return !(annot instanceof PDFLib.PDFDict) || annot.get(pdfName('Subtype')) === pdfName('Widget');
      });
    })) throw Error(unsupported);
    return await doc.save({ updateFieldAppearances: false, addDefaultPage: false });
  } catch {
    throw Error(unsupported);
  }
}

/** Stage 1.59: draws the picture of a field again from its value (Flatten PDF, when the file has no usable picture). */
export async function redrawField(doc, field, font, fonts) {
  plainLook(field);
  if (field instanceof PDFLib.PDFTextField) {
    const value = normalized(field.getText());
    if (canEncode(font, value)) drawText(field, font);
    else await drawValue(doc, field, value, font, fonts);
  } else if (field instanceof PDFLib.PDFDropdown) {
    const chosen = field.getSelected(), options = field.acroField.getOptions().map(item => [decode(item.value), decode(item.display || item.value)]);
    const labels = chosen.map(value => options.find(([key]) => key === value)?.[1] ?? value);
    if (!labels.every(text => canEncode(font, text))) { await drawValue(doc, field, labels.join(', '), font, fonts); return; }
    field.updateAppearances(font, (original, widget, own) => {
      const shown = Object.create(original);
      shown.getSelected = () => labels;
      return PDFLib.defaultDropdownAppearanceProvider(shown, widget, own);
    });
  } else if (field instanceof PDFLib.PDFOptionList) field.updateAppearances(font);
}
