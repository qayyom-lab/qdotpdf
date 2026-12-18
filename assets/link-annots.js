// Stage 1.46: hyperlinks. Writes the links made in Edit PDF as real PDF link annotations, and keeps
// links that were already in the PDF pointing at the right page after pages are reordered or removed.

/** The page area a link object covers, as a PDF rectangle [x1 y1 x2 y2] (rotation included). */
function linkRect(mark) {
  const r = (mark.rotation || 0) * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
  const w = mark.width ?? mark.size * 4, h = mark.size;
  const pts = [[0, 0], [w, 0], [w, h], [0, h]].map(([dx, dy]) => [mark.x + dx * c - dy * s, mark.y + dx * s + dy * c]);
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

export function linkUrl(link) {
  if (!link) return '';
  if (link.kind === 'email') return 'mailto:' + link.email;
  if (link.kind === 'url') return /^[a-z][a-z0-9+.-]*:/i.test(link.url) ? link.url : 'https://' + link.url;
  return '';
}

/** Adds one link object to a page. pageRefFor(id) gives the output page for a "go to page" link, or undefined. */
export function addLinkAnnot(PDFLib, doc, target, mark, pageRefFor) {
  const { PDFName, PDFString, PDFNull } = PDFLib;
  const link = mark.link;
  if (!link) return;
  const context = doc.context;
  const fields = { Type: 'Annot', Subtype: 'Link', Rect: linkRect(mark), Border: [0, 0, 0], F: 4 };
  if (link.kind === 'page') {
    const ref = pageRefFor(link.pageId);
    if (!ref) return; // that page is not in this download
    fields.Dest = context.obj([ref, PDFName.of('XYZ'), PDFNull, PDFNull, PDFNull]);
  } else {
    const url = linkUrl(link);
    if (!url) return;
    fields.A = context.obj({ Type: 'Action', S: 'URI', URI: PDFString.of(url) });
  }
  target.node.addAnnot(context.register(context.obj(fields)));
}

function namedDest(PDFLib, doc, name) {
  const { PDFName, PDFDict, PDFArray, PDFString, PDFHexString } = PDFLib;
  const key = name?.decodeText?.();
  if (!key) return undefined;
  const catalog = doc.catalog;
  const old = catalog.lookupMaybe(PDFName.of('Dests'), PDFDict);
  const fromOld = old?.lookup(PDFName.of(key));
  if (fromOld) return fromOld;
  const tree = catalog.lookupMaybe(PDFName.of('Names'), PDFDict)?.lookupMaybe(PDFName.of('Dests'), PDFDict);
  const walk = (node, depth = 0) => {
    if (!node || depth > 32) return undefined;
    const names = node.lookupMaybe(PDFName.of('Names'), PDFArray);
    if (names) {
      for (let i = 0; i + 1 < names.size(); i += 2) {
        const k = names.lookup(i);
        if ((k instanceof PDFString || k instanceof PDFHexString) && k.decodeText() === key) return names.lookup(i + 1);
      }
    }
    const kids = node.lookupMaybe(PDFName.of('Kids'), PDFArray);
    if (kids) for (let i = 0; i < kids.size(); i++) { const hit = walk(kids.lookup(i, PDFDict), depth + 1); if (hit) return hit; }
    return undefined;
  };
  return walk(tree);
}

/**
 * After pages were copied into a new file, point each old internal link at the page's new place.
 * A link to a page that is not in the new file is removed, so it cannot jump somewhere wrong.
 * entries: [{ sourceDoc, sourcePage (PDFPage), target (PDFPage) }]. Returns true when anything changed.
 */
export function remapLinks(PDFLib, entries, sourceKey) {
  const { PDFName, PDFDict, PDFArray, PDFRef } = PDFLib;
  const where = new Map();
  for (const { sourceDoc, sourcePage, target } of entries) {
    if (!where.has(sourceKey(sourceDoc, sourcePage.ref))) where.set(sourceKey(sourceDoc, sourcePage.ref), target.ref);
  }
  let changed = false;
  for (const { sourceDoc, sourcePage, target, doc } of entries) {
    const from = sourcePage.node.lookupMaybe(PDFName.of('Annots'), PDFArray);
    const to = target.node.lookupMaybe(PDFName.of('Annots'), PDFArray);
    // Copied annotations keep their order; links added in Edit PDF come after them.
    if (!from || !to || to.size() < from.size()) continue;
    const drop = [];
    for (let i = 0; i < from.size(); i++) {
      const original = from.lookupMaybe(i, PDFDict);
      const copy = to.lookupMaybe(i, PDFDict);
      if (!original || !copy || original.get(PDFName.of('Subtype'))?.toString() !== '/Link') continue;
      const action = original.lookupMaybe(PDFName.of('A'), PDFDict);
      const isGoTo = action?.get(PDFName.of('S'))?.toString() === '/GoTo';
      let dest = original.lookup(PDFName.of('Dest')) ?? (isGoTo ? action.lookup(PDFName.of('D')) : undefined);
      if (dest === undefined) continue; // web and email links need nothing
      if (!(dest instanceof PDFArray)) {
        dest = namedDest(PDFLib, sourceDoc, dest);
        if (dest instanceof PDFDict) dest = dest.lookup(PDFName.of('D'));
      }
      const first = dest instanceof PDFArray ? dest.get(0) : undefined;
      const page = first instanceof PDFRef ? where.get(sourceKey(sourceDoc, first)) : undefined;
      changed = true;
      if (!page) { drop.push(i); continue; }
      const rest = [];
      for (let k = 1; k < dest.size(); k++) rest.push(dest.lookup(k));
      copy.delete(PDFName.of('A'));
      copy.set(PDFName.of('Dest'), doc.context.obj([page, ...rest]));
    }
    for (const i of drop.reverse()) to.remove(i);
  }
  return changed;
}
