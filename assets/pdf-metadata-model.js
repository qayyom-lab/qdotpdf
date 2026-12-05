export const infoFields = [
  ['Title','Title'], ['Author','Author'], ['Subject','Subject'], ['Keywords','Keywords'],
  ['Creator','Creator'], ['Producer','Producer'], ['CreationDate','Creation date (UTC)','datetime-local'],
  ['ModDate','Modification date (UTC)','datetime-local']
];
const name = key => PDFLib.PDFName.of(key);
const isDict = item => item instanceof PDFLib.PDFDict;
const isString = val => val instanceof PDFLib.PDFString || val instanceof PDFLib.PDFHexString;
export async function readMetadata(bytes) {
  let doc;
  try { doc = await PDFLib.PDFDocument.load(bytes, { updateMetadata: false }); }
  catch (error) { throw Error(/encrypted/i.test(error?.message || '') ? 'Unlock this PDF before editing its metadata.' : 'This file could not be read as a PDF.'); }
  // Saving an existing signature or certification would invalidate it even if only the Info dictionary changes.
  if (doc.catalog.has(name('Perms')) || doc.context.enumerateIndirectObjects().some(([, obj]) => isDict(obj) && obj.has(name('ByteRange')) && obj.has(name('Contents')))) {
    throw Error('This PDF may already be digitally signed or certified. No changes will be made.');
  }
  const info = doc.context.lookup(doc.context.trailerInfo.Info);
  if (info && !isDict(info)) throw Error('This PDF has a malformed document information dictionary.');
  const properties = infoFields.map(([key, label, type]) => {
    const raw = info?.lookup(name(key));
    if (!raw || raw === PDFLib.PDFNull) return { key, label, type, value:'' };
    if (!isString(raw)) return { key, label, type, value:'', unreadable:true };
    try {
      const value = type === 'datetime-local' ? raw.decodeDate().toISOString().slice(0,19) : raw.decodeText();
      return { key, label, type, value };
    } catch { return { key, label, type, value:'', unreadable:true }; }
  });
  return { doc, info, properties, infoCount: info?.keys().length ?? 0, hasXmp: doc.catalog.has(name('Metadata')), pageCount: doc.getPageCount() };
}

// Remove a detached document-level object only if no other object still references it.
function removeIfOrphan(doc, ref) {
  if (!(ref instanceof PDFLib.PDFRef)) return;
  const seen = new Set();
  const contains = obj => {
    if (obj === ref) return true;
    if (seen.has(obj)) return false;
    seen.add(obj);
    if (isDict(obj)) return obj.values().some(contains);
    if (obj instanceof PDFLib.PDFStream) return contains(obj.dict);
    if (obj instanceof PDFLib.PDFArray) return obj.asArray().some(contains);
    return false;
  };
  if (Object.values(doc.context.trailerInfo).some(contains) ||
    doc.context.enumerateIndirectObjects().some(([key, object]) => key !== ref && contains(object))) return;
  doc.context.delete(ref);
}

export async function writeMetadata(bytes, edits, removeXmp, removeAll) {
  const { doc, info } = await readMetadata(bytes);
  if (removeAll) {
    const old = doc.context.trailerInfo.Info;
    delete doc.context.trailerInfo.Info;
    removeIfOrphan(doc, old);
  } else {
    for (const [key, value] of edits) {
      const field = infoFields.find(([entry]) => entry === key);
      if (!field) throw Error('Unknown document property.');
      if (!value) { info?.delete(name(key)); continue; }
      if (field[2] === 'datetime-local') {
        if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/.test(value)) throw Error('Enter a valid ' + field[1].toLowerCase() + '.');
        const date = new Date(value + 'Z');
        if (!Number.isFinite(date.valueOf()) || !date.toISOString().startsWith(value)) throw Error('Enter a valid ' + field[1].toLowerCase() + '.');
        (key === 'CreationDate' ? doc.setCreationDate(date) : doc.setModificationDate(date));
      } else {
        doc.getInfoDict().set(name(key), PDFLib.PDFHexString.fromText(value));
      }
    }
  }
  if (removeXmp || removeAll) {
    const old = doc.catalog.get(name('Metadata'));
    doc.catalog.delete(name('Metadata'));
    removeIfOrphan(doc, old);
  }
  return doc.save({ addDefaultPage: false, updateFieldAppearances: false });
}
