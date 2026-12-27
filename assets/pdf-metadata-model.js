export const infoFields = [
  ['Title','Title'], ['Author','Author'], ['Subject','Subject'], ['Keywords','Keywords'],
  ['Creator','Made with'], ['Producer','PDF made by'], ['CreationDate','Created','datetime-local'],
  ['ModDate','Last changed','datetime-local']
];
const name = key => PDFLib.PDFName.of(key);
const isDict = item => item instanceof PDFLib.PDFDict;
const isString = val => val instanceof PDFLib.PDFString || val instanceof PDFLib.PDFHexString;
// The second copy of the details (the XMP packet of the document), as far as it can be read.
const XMP_NAMES = { Title:['dc','title'], Author:['dc','creator'], Subject:['dc','description'], Keywords:['pdf','Keywords'],
  Creator:['xmp','CreatorTool'], Producer:['pdf','Producer'], CreationDate:['xmp','CreateDate'], ModDate:['xmp','ModifyDate'] };
const XMP_SPACES = { dc:'http://purl.org/dc/elements/1.1/', pdf:'http://ns.adobe.com/pdf/1.3/', xmp:'http://ns.adobe.com/xap/1.0/' };
function readXmp(doc) {
  const found = { values:{}, archive:false };
  try {
    const stream = doc.context.lookup(doc.catalog.get(name('Metadata')));
    const text = new TextDecoder().decode(stream instanceof PDFLib.PDFRawStream ? PDFLib.decodePDFRawStream(stream).decode() : stream.getContents());
    found.archive = /http:\/\/www\.aiim\.org\/pdf(?:a|ua)\/ns\/id\//.test(text);
    const xml = new DOMParser().parseFromString(text.replace(/^[\s\S]*?(?=<(?:\w+:)?(?:xmpmeta|RDF)\b)/, '').replace(/<\?xpacket end[\s\S]*$/, ''), 'application/xml');
    if (xml.querySelector('parsererror')) return found;
    for (const [key, [space, local]] of Object.entries(XMP_NAMES)) {
      const node = xml.getElementsByTagNameNS(XMP_SPACES[space], local)[0];
      const items = node ? [...node.getElementsByTagNameNS('*', 'li')] : [];
      let value = node ? (items.length ? items.slice(0, key === 'Author' ? undefined : 1).map(item => item.textContent.trim()).filter(Boolean).join(', ') : node.textContent.trim())
        : [...xml.getElementsByTagNameNS('*', 'Description')].map(item => item.getAttributeNS(XMP_SPACES[space], local)).find(Boolean) || '';
      if (value && key.endsWith('Date')) { const date = new Date(value); value = Number.isFinite(date.valueOf()) ? date.toISOString().slice(0,19) : ''; }
      if (value) found.values[key] = value;
    }
  } catch { /* an unreadable second copy can still be removed */ }
  return found;
}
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
  const hasXmp = doc.catalog.has(name('Metadata'));
  // Details that other programs add, such as Company. "Trapped" is a printing setting, not a detail about people.
  const others = (info?.keys() ?? []).map(key => key.decodeText()).filter(key => key !== 'Trapped' && !infoFields.some(([entry]) => entry === key));
  return { doc, info, properties, others, infoCount: info?.keys().length ?? 0, hasXmp, xmp: hasXmp ? readXmp(doc) : null, pageCount: doc.getPageCount() };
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

export async function writeMetadata(bytes, edits, removeXmp, removeAll, removeOthers = false) {
  const { doc, info, others } = await readMetadata(bytes);
  if (removeAll) {
    const old = doc.context.trailerInfo.Info;
    delete doc.context.trailerInfo.Info;
    removeIfOrphan(doc, old);
  } else {
    if (removeOthers) others.forEach(key => info.delete(name(key)));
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
