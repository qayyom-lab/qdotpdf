// Stage 1.53: writes Word (.docx), Excel (.xlsx) and CSV files on this device, without any outside library.
import { hasRtl } from './text-layout.js?v=stage-1-51b';
import { layoutSheets } from './office-grid.js?v=stage-1-61c';
import { WIDTHS } from './office-fonts.js?v=stage-1-61c';
import { NUMERIC } from './office-reader.js?v=stage-1-61c';

const enc = new TextEncoder();
export const esc = s => String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]|\p{Surrogate}/gu, '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

/* ---------- ZIP ---------- */
let table;
export function crc32(bytes) {
  if (!table) { table = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; table[n] = c; } }
  let c = -1;
  for (let i = 0; i < bytes.length; i++) c = table[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}
async function deflate(bytes) {
  try {
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch { return null; } // older browsers: stored without compression, which Word and Excel also accept
}
export async function zip(files, type) {
  const local = [], central = [];
  let offset = 0;
  for (const [path, content] of files) {
    const data = typeof content === 'string' ? enc.encode(content) : content, name = enc.encode(path);
    const small = /\.(jpe?g|png)$/.test(path) ? null : await deflate(data);
    const body = small && small.length < data.length ? small : data, method = body === data ? 0 : 8, crc = crc32(data);
    const head = new DataView(new ArrayBuffer(30)), dir = new DataView(new ArrayBuffer(46));
    head.setUint32(0, 0x04034b50, true); dir.setUint32(0, 0x02014b50, true); dir.setUint16(4, 20, true);
    for (const [v, at] of [[head, 4], [dir, 6]]) {
      v.setUint16(at, 20, true); v.setUint16(at + 2, 0x0800, true); v.setUint16(at + 4, method, true); v.setUint16(at + 6, 0, true); v.setUint16(at + 8, 0x21, true);
      v.setUint32(at + 10, crc, true); v.setUint32(at + 14, body.length, true); v.setUint32(at + 18, data.length, true); v.setUint16(at + 22, name.length, true);
    }
    dir.setUint32(42, offset, true);
    local.push(head.buffer, name, body); central.push(dir.buffer, name);
    offset += 30 + name.length + body.length;
  }
  const size = central.reduce((n, p) => n + p.byteLength, 0), end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, size, true); end.setUint32(16, offset, true);
  return new Blob([...local, ...central, end.buffer], { type });
}
export const props = title => [
  ['docProps/core.xml', XML + '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>' + esc(title) + '</dc:title><dcterms:created xsi:type="dcterms:W3CDTF">' + new Date().toISOString().slice(0, 19) + 'Z</dcterms:created></cp:coreProperties>'],
  ['docProps/app.xml', XML + '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>QdotPDF</Application></Properties>']
];
export const rootRels = target => XML + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="' + REL + '/officeDocument" Target="' + target + '"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="' + REL + '/extended-properties" Target="docProps/app.xml"/></Relationships>';
export const relsXml = rels => XML + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + rels.map(r => '<Relationship Id="' + r.id + '" Type="' + REL + '/' + r.type + '" Target="' + esc(r.target) + '"' + (r.external ? ' TargetMode="External"' : '') + '/>').join('') + '</Relationships>';

/* ---------- Word ---------- */
const tw = points => Math.round(points * 20);
const emu = points => Math.max(1, Math.round(points * 12700));
// Height of one line for each font, as a multiple of the letter size (Word's "single" spacing).
export const LINE = { Calibri: 1.22, Cambria: 1.17, Arial: 1.15, 'Times New Roman': 1.15, 'Courier New': 1.13, Verdana: 1.215, Tahoma: 1.207, Georgia: 1.136, 'Segoe UI': 1.33, 'Open Sans': 1.36, Aptos: 1.28, Poppins: 1.5, Montserrat: 1.22, 'Arial Black': 1.41, 'Arial Narrow': 1.15, 'Trebuchet MS': 1.161, 'Century Gothic': 1.226, Garamond: 1.125, 'Comic Sans MS': 1.394, Consolas: 1.171, 'Palatino Linotype': 1.35 };

// Height of the letters above the line they stand on.
export const RISE = { Calibri: 0.952, Cambria: 0.95, Arial: 0.905, 'Times New Roman': 0.891, 'Courier New': 0.833, Verdana: 1.005, Tahoma: 1, Georgia: 0.917, 'Segoe UI': 1.079, 'Arial Black': 1.1 };
const DRAWN = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';

/** `at`: this is one page of a longer document, its place counted from 0. */
export async function makeWord({ pages, running, at = 0 }, title) {
  const rels = [], media = [], links = new Map(), store = new Map();
  let ids = 0, usesList = false;
  const rel = (type, target, external) => { const id = 'rId' + (rels.length + 10); rels.push({ id, type, target, external }); return id; };
  rel('styles', 'styles.xml'); rel('settings', 'settings.xml'); rel('numbering', 'numbering.xml'); rel('fontTable', 'fontTable.xml');

  // Ordinary letter size and heading sizes of this document.
  const amount = new Map();
  const each = (blocks, visit) => { for (const b of blocks) { if (b.type === 'para') visit(b, false); else if (b.type === 'columns') b.columns.forEach(c => each(c.blocks, visit)); else if (b.type === 'table') b.cells.forEach(c => c.paras.forEach(p => visit(p, true))); } };
  const families = new Map();
  for (const page of pages) each(page.blocks, p => { for (const r of p.runs) if (r.text) { const k = Math.round(r.size * 2) / 2; amount.set(k, (amount.get(k) || 0) + r.text.length); families.set(r.family, (families.get(r.family) || 0) + r.text.length); } });
  const top = map => [...map].sort((a, b) => b[1] - a[1])[0]?.[0];
  const bodySize = top(amount) || 11, bodyFont = top(families) || 'Calibri';
  const headingSizes = new Set();
  const isHeading = p => !p.list && !p.tabs && p.lines <= 3 && p.runs.length && p.runs.map(r => r.text).join('').trim().length > 1 && /\p{L}/u.test(p.runs.map(r => r.text).join('')) && (p.size >= bodySize * 1.18);
  for (const page of pages) each(page.blocks, (p, inTable) => { if (!inTable && isHeading(p)) headingSizes.add(Math.round(p.size)); });
  const ranks = [...headingSizes].sort((a, b) => b - a);

  const runProps = r => {
    const size = Math.max(2, Math.round(r.size * 2)), rtl = hasRtl(r.text || '');
    return '<w:rPr><w:rFonts w:ascii="' + r.family + '" w:hAnsi="' + r.family + '" w:cs="' + r.family + '" w:eastAsia="' + r.family + '"/>'
      + (r.bold ? '<w:b/><w:bCs/>' : '<w:b w:val="0"/><w:bCs w:val="0"/>') + (r.italic ? '<w:i/><w:iCs/>' : '')
      + '<w:color w:val="' + (r.color || '000000') + '"/>' + (r.space ? '<w:spacing w:val="' + r.space + '"/>' : '') + (r.narrow ? '<w:w w:val="' + r.narrow + '"/>' : '') + '<w:sz w:val="' + size + '"/><w:szCs w:val="' + size + '"/>'
      + (r.underline ? '<w:u w:val="single"/>' : '') + (r.up ? '<w:vertAlign w:val="' + r.up + 'script"/>' : '') + (rtl ? '<w:rtl/>' : '') + '</w:rPr>';
  };
  const text = s => '<w:t xml:space="preserve">' + esc(s) + '</w:t>';
  const runXml = r => {
    if (r.tab) return '<w:r><w:tab/></w:r>';
    // A date such as 23-10-2025 inside Arabic writing would be shown back to front without a direction sign.
    const say = r.rtl ? r.text.replace(/(^|[^\d-])(?=\d+(?:-\d+)+)/g, '$1\u200E') : r.text;
    const xml = '<w:r>' + runProps(r) + text(say) + '</w:r>';
    if (!r.href) return xml;
    if (!links.has(r.href)) links.set(r.href, rel('hyperlink', r.href, true));
    return '<w:hyperlink r:id="' + links.get(r.href) + '">' + xml + '</w:hyperlink>';
  };
  const whole = size => Math.max(2, Math.round(size * 2)) / 2; // Word knows only whole and half sizes
  const lineOf = p => { const natural = (LINE[p.runs.find(r => r.text)?.family] || 1.2) * p.size; const ratio = p.pitch ? Math.min(2.6, Math.max(0.85, p.pitch / natural * p.size / whole(p.size))) : p.tight > 0 && p.tight < natural ? Math.max(0.8, p.tight / natural) : 1; return { ratio, height: ratio * natural, real: p.rtl && p.lines > 1 && p.pitch > 0 ? p.pitch : ratio * natural * whole(p.size) / p.size }; }; // `real`: the height it gets in Word
  /** One paragraph. `left`/`right` are the edges it is measured from, `before` the space above it. */
  const paraXml = (p, left, right, before, { inCell = false, breakPage = false, exact = 0, hang = '' } = {}) => sect => {
    const { ratio } = lineOf(p);
    const text = p.runs.map(r => r.text || '').join('');
    let ppr = '';
    const heading = !inCell && isHeading(p) ? Math.min(3, ranks.indexOf(Math.round(p.size)) + 1) : 0;
    if (heading) ppr += '<w:pStyle w:val="Heading' + heading + '"/><w:keepNext/>';
    if (breakPage) ppr += '<w:pageBreakBefore/>';
    if (!inCell) ppr += '<w:widowControl w:val="0"/>';
    let runs = p.runs, tabs = '', indent = '';
    if (p.list && text.trim()) { usesList = true; ppr += '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>'; }
    if (p.tabs) for (const r of runs) if (r.tab && r.at - left > 0) {
      const toEdge = Math.abs(r.end - right) < 6;
      tabs += '<w:tab w:val="' + (toEdge ? 'right' : 'left') + '" w:pos="' + tw((toEdge ? r.end : r.at) - left) + '"/>';
    }
    const start = Math.max(0, p.left - left), first = p.first || 0;
    if (p.align === 'left' || p.align === 'both') {
      if (p.textAt != null) {
        const hang = Math.max(8, Math.min(48, p.textAt - p.x0)), at = Math.max(hang, p.textAt - left);
        indent = '<w:ind w:left="' + tw(at) + '" w:hanging="' + tw(hang) + '"/>';
        if (p.number && runs[0]?.text) {
          const first = runs[0].text, after = first.slice(p.number.length).trimStart();
          if (first.startsWith(p.number) && (after || runs.length > 1)) { runs = [{ ...runs[0], text: p.number }, { tab: true }, ...(after ? [{ ...runs[0], text: after }] : []), ...runs.slice(1)]; tabs = '<w:tab w:val="left" w:pos="' + tw(at) + '"/>' + tabs; }
        }
      } else if (start > 1.5 || Math.abs(first) > 1.5) indent = '<w:ind w:left="' + tw(start > 1.5 ? start : 0) + '"' + (first > 1.5 ? ' w:firstLine="' + tw(first) + '"' : first < -1.5 ? ' w:hanging="' + tw(-first) + '"' : '') + '/>';
    }
    if (tabs) ppr += '<w:tabs>' + tabs + '</w:tabs>';
    if (p.rtl) ppr += '<w:bidi/>';
    if (p.lines > 1 || p.align === 'right' || p.align === 'center') {
      const spare = inCell ? Math.min(8, right - p.edge, Math.max(0, p.edge0 - left - 3)) : Math.max(0, right - p.R - (p.align === 'right' ? 0 : p.align === 'center' ? 1 : 2.5));
      if ((!inCell || p.align === 'right') && spare > (inCell ? 0.8 : 2)) indent = indent ? indent.replace('/>', ' w:right="' + tw(spare) + '"/>') : '<w:ind' + (p.align === 'center' && p.L - left > 2 ? ' w:left="' + tw(p.L - left) + '"' : '') + ' w:right="' + tw(spare) + '"/>';
    }
    // Arabic fonts come with tall lines; keep the line distance of the PDF so the page does not grow.
    const fixed = exact > 0 || p.rtl && p.lines > 1 && p.pitch > 0;
    if (p.rtl) indent = indent.replace(/w:(left|right)=/g, (all, side) => side === 'left' ? 'w:right=' : 'w:left='); // Word counts from the side where the writing starts
    ppr += '<w:spacing w:before="' + tw(before) + '" w:after="0" w:line="' + (fixed ? tw(exact || p.pitch) : Math.round(240 * ratio)) + '" w:lineRule="' + (fixed ? 'exact' : 'auto') + '"/>' + indent;
    const align = p.rtl ? { left: 'right', right: 'left', center: 'center', both: 'both' }[p.align] : p.align;
    if (align !== 'left' || heading) ppr += '<w:jc w:val="' + align + '"/>';
    // Word measures the end mark and the tabs of a line as well, so they get the size of the words.
    const size = '<w:rPr><w:sz w:val="' + Math.round(p.size * 2) + '"/><w:szCs w:val="' + Math.round(p.size * 2) + '"/></w:rPr>';
    return '<w:p><w:pPr>' + ppr + size + (sect || '') + '</w:pPr>' + hang + runs.map(p.rtl ? run => runXml({ ...run, rtl: true }) : runXml).join('').replaceAll('<w:r><w:tab/></w:r>', '<w:r>' + size + '<w:tab/></w:r>') + '</w:p>';
  };
  const gapXml = (high, breakPage) => sect => '<w:p><w:pPr>' + (breakPage ? '<w:pageBreakBefore/>' : '') + '<w:spacing w:before="0" w:after="0" w:line="' + Math.max(20, tw(high)) + '" w:lineRule="exact"/><w:rPr><w:sz w:val="2"/></w:rPr>' + (sect || '') + '</w:pPr></w:p>';
  // Word leaves out the space above the first words of a new page, so there the space is a line of its own.
  const spacer = (before, breakPage) => breakPage && before > 2 ? gapXml(before, true) : sect => '<w:p><w:pPr>' + (breakPage ? '<w:pageBreakBefore/>' : '') + '<w:spacing w:before="' + tw(Math.max(0, before - 1)) + '" w:after="0" w:line="20" w:lineRule="exact"/><w:rPr><w:sz w:val="2"/></w:rPr>' + (sect || '') + '</w:pPr></w:p>';

  // A coloured panel or line is one coloured dot, stretched.
  const dots = new Map();
  const dot = color => {
    if (!dots.has(color)) {
      const canvas = document.createElement('canvas'); canvas.width = canvas.height = 2;
      const context = canvas.getContext('2d'); context.fillStyle = '#' + color; context.fillRect(0, 0, 2, 2);
      dots.set(color, Uint8Array.from(atob(canvas.toDataURL('image/png').split(',')[1]), c => c.charCodeAt(0)));
    }
    return dots.get(color);
  };
  const pictureId = image => {
    if (image.plain && !image.bytes) image.bytes = dot(image.color);
    const key = image.bytes.length + ':' + crc32(image.bytes);
    if (!store.has(key)) {
      const name = 'image' + (media.length + 1) + (image.mime === 'image/jpeg' ? '.jpg' : '.png');
      media.push(['word/media/' + name, image.bytes]);
      store.set(key, rel('image', 'media/' + name));
    }
    return store.get(key);
  };
  const graphic = (image, w, h) => {
    const id = ++ids;
    return ['<wp:docPr id="' + id + '" name="Picture ' + id + '"/>', '<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="' + id + '" name="Picture ' + id + '"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="' + pictureId(image) + '"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="' + emu(w) + '" cy="' + emu(h) + '"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic>'];
  };
  const inlinePicture = (image, left, right, before, breakPage) => sect => {
    let w = image.x1 - image.x0, h = image.y1 - image.y0;
    const out = image.x0 < left - 2 || image.x1 > right + 2; // a letterhead reaches into the margins and stays there
    const shrink = out ? 1 : Math.min(1, (right - left + 40) / w); w *= shrink; h *= shrink;
    const [doc, body] = graphic(image, w, h), start = out ? Math.max(-left, image.x0 - left) : Math.max(0, image.x0 - left);
    const centered = !out && Math.abs((image.x0 - left) - (right - image.x1)) < 8;
    return '<w:p><w:pPr>' + (breakPage ? '<w:pageBreakBefore/>' : '') + '<w:spacing w:before="' + tw(before) + '" w:after="0" w:line="240" w:lineRule="auto"/>'
      + (centered ? '<w:jc w:val="center"/>' : out ? '<w:ind w:left="' + tw(start) + '" w:right="' + tw(Math.min(0, right - image.x1)) + '"/>' : start > 2 ? '<w:ind w:left="' + tw(start) + '"/>' : '') + (sect || '') + '</w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="' + emu(w) + '" cy="' + emu(h) + '"/>' + doc + body + '</wp:inline></w:drawing></w:r></w:p>';
  };
  /** A shape or text box drawn by Word itself, at an exact place. */
  const drawn = (box, inner, { behind = false, from = 'page', y = box.y0, x = null } = {}) => {
    const id = ++ids, w = Math.max(0.01, box.x1 - box.x0), h = Math.max(0.01, box.y1 - box.y0);
    return '<w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="' + (id + 1) + '" behindDoc="' + (behind ? 1 : 0) + '" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="' + (x == null ? 'page' : 'column') + '"><wp:posOffset>' + Math.round((x ?? box.x0) * 12700) + '</wp:posOffset></wp:positionH><wp:positionV relativeFrom="' + from + '"><wp:posOffset>' + Math.round(y * 12700) + '</wp:posOffset></wp:positionV><wp:extent cx="' + Math.round(w * 12700) + '" cy="' + Math.round(h * 12700) + '"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/><wp:docPr id="' + id + '" name="Shape ' + id + '"/><wp:cNvGraphicFramePr/><a:graphic ' + DRAWN + '><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp>' + inner(Math.round(w * 12700), Math.round(h * 12700)) + '</wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></mc:Choice></mc:AlternateContent></w:r>';
  };
  const textBox = (box, paras, { vert = 'horz', behind = false, wrap = 'none' } = {}) => drawn(box, (w, h) => '<wps:cNvSpPr txBox="1"/><wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="' + w + '" cy="' + h + '"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln><a:noFill/></a:ln></wps:spPr><wps:txbx><w:txbxContent>' + paras + '</w:txbxContent></wps:txbx><wps:bodyPr rot="0" vert="' + vert + '" wrap="' + wrap + '" lIns="0" tIns="0" rIns="0" bIns="0" anchor="t" anchorCtr="0"><a:noAutofit/></wps:bodyPr>', { behind });
  const ruleShape = (b, at) => {
    const across = b.x1 - b.x0 >= b.y1 - b.y0, thick = Math.max(0.4, across ? b.y1 - b.y0 : b.x1 - b.x0), mid = across ? (b.y0 + b.y1) / 2 : (b.x0 + b.x1) / 2;
    if (!b.dash) return drawn(across ? { x0: b.x0, x1: b.x1, y0: mid - thick / 2, y1: mid + thick / 2 } : { x0: mid - thick / 2, x1: mid + thick / 2, y0: b.y0, y1: b.y1 }, (w, h) => '<wps:cNvSpPr/><wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="' + w + '" cy="' + h + '"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="' + b.color + '"/></a:solidFill><a:ln><a:noFill/></a:ln></wps:spPr><wps:bodyPr/>', { behind: true, ...at });
    const line = across ? { x0: b.x0, x1: b.x1, y0: mid, y1: mid } : { x0: mid, x1: mid, y0: b.y0, y1: b.y1 };
    return drawn(line, (w, h) => '<wps:cNvCnPr/><wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="' + (across ? w : 0) + '" cy="' + (across ? 0 : h) + '"/></a:xfrm><a:prstGeom prst="line"><a:avLst/></a:prstGeom><a:ln w="' + emu(thick) + '"><a:solidFill><a:srgbClr val="' + b.color + '"/></a:solidFill><a:prstDash val="' + (b.dash === 'dot' ? 'sysDash' : 'dash') + '"/></a:ln></wps:spPr><wps:bodyPr/>', { behind: true, ...at });
  };
  /** Slanted words, such as a DRAFT watermark, become one see-through picture behind the writing: every app shows that the same way. */
  const slantedText = t => {
    const a = t.angle * Math.PI / 180, up = t.size, down = t.size * 0.35;
    const corners = [[0, -up], [t.w, -up], [0, down], [t.w, down]].map(([x, y]) => [t.at[0] + x * Math.cos(a) - y * Math.sin(a), t.at[1] + x * Math.sin(a) + y * Math.cos(a)]);
    const xs = corners.map(c => c[0]), ys = corners.map(c => c[1]), box = { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
    const canvas = document.createElement('canvas'), scale = Math.min(3, 1600 / Math.max(box.x1 - box.x0, box.y1 - box.y0));
    canvas.width = Math.ceil((box.x1 - box.x0) * scale); canvas.height = Math.ceil((box.y1 - box.y0) * scale);
    const context = canvas.getContext('2d');
    context.scale(scale, scale); context.translate(t.at[0] - box.x0, t.at[1] - box.y0); context.rotate(a);
    context.globalAlpha = t.alpha; context.fillStyle = '#' + t.pure;
    context.font = (t.italic ? 'italic ' : '') + (t.bold ? 'bold ' : '') + t.size + 'px "' + t.family + '", sans-serif';
    context.fillText(t.str, 0, 0, t.w * 1.01);
    const bytes = Uint8Array.from(atob(canvas.toDataURL('image/png').split(',')[1]), c => c.charCodeAt(0));
    canvas.width = canvas.height = 0;
    return floatingPicture({ ...box, bytes, mime: 'image/png', behind: true });
  };
  /** Upright words (side notes) stand in a turned text box at their own place. */
  const turnedText = t => {
    if (Math.abs(Math.abs(t.angle) - 90) >= 3) return slantedText(t);
    const a = t.angle * Math.PI / 180, w = t.w * 1.02 + 1, h = t.size * (LINE[t.family] || 1.2);
    const lift = h / 2 - (h - t.size * (RISE[t.family] || 0.95)), cx = t.at[0] + Math.cos(a) * t.w / 2 + Math.sin(a) * lift, cy = t.at[1] + Math.sin(a) * t.w / 2 - Math.cos(a) * lift;
    const [bw, bh] = [h, w], rtl = hasRtl(t.str);
    const para = '<w:p><w:pPr>' + (rtl ? '<w:bidi/>' : '') + '<w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:r>' + runProps({ ...t, text: t.str }) + text(t.str) + '</w:r></w:p>';
    return textBox({ x0: cx - bw / 2, x1: cx + bw / 2, y0: cy - bh / 2, y1: cy + bh / 2 }, para, { vert: t.angle < 0 ? 'vert270' : 'vert', behind: t.size > 24 });
  };
  const floatingPicture = (image, at) => {
    if (image.dash || image.plain && Math.min(image.x1 - image.x0, image.y1 - image.y0) < 3) return ruleShape(image, at);
    const w = image.x1 - image.x0, h = image.y1 - image.y0, [doc, body] = graphic(image, w, h);
    return '<w:r><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="' + (ids + 1) + '" behindDoc="' + (image.behind ? 1 : 0) + '" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="' + (at?.x != null ? 'column' : 'page') + '"><wp:posOffset>' + Math.round((at?.x ?? image.x0) * 12700) + '</wp:posOffset></wp:positionH><wp:positionV relativeFrom="' + (at?.from || 'page') + '"><wp:posOffset>' + Math.round((at ? at.y : image.y0) * 12700) + '</wp:posOffset></wp:positionV><wp:extent cx="' + emu(w) + '" cy="' + emu(h) + '"/><wp:wrapNone/>' + doc + body + '</wp:anchor></w:drawing></w:r>';
  };

  // Pictures that stand in a table cell stay in that cell, also when a row above grows.
  let loosePictures = [], looseShapes = [];
  const cellPictures = (cell, topLine) => {
    let xml = '';
    loosePictures = loosePictures.filter(f => {
      const cx = (f.x0 + f.x1) / 2, cy = (f.y0 + f.y1) / 2, b = cell.box, holds = o => cx > o.x0 && cx < o.x1 && cy > o.y0 && cy < o.y1;
      if (!holds(b) || f.y0 < b.y0 - 6 || cell.inner?.some(holds)) return true;
      placed.add(f); xml += floatingPicture(f, { from: 'line', y: f.y0 - topLine, x: f.x0 - b.x0 - 2 });
      return false;
    });
    // In a table without lines of its own, the coloured boxes and lines at the words go along with their row.
    const first = cell.paras[0];
    if (first && !cell.sides) looseShapes = looseShapes.filter(f => {
      const b = cell.box, flat = f.y1 - f.y0 < 3;
      if (placed.has(f) || f.x0 < b.x0 - 6 || f.x0 >= b.x1 - 6) return true;
      if (flat ? f.y0 < first.y - 0.2 * first.size || f.y1 > first.y + 0.7 * first.size : f.y0 > first.y - 0.2 * first.size || f.y1 < first.y - 0.4 * first.size) return true;
      placed.add(f); xml += floatingPicture(f, { from: 'line', y: f.y0 - topLine, x: f.x0 - b.x0 - 2 });
      return false;
    });
    return xml;
  };
  let placed = new Set();
  /** Words that stand side by side at slightly different heights, such as two texts in a footer, share a row without lines; under each other they would need more room than the page has. */
  const besides = (blocks, right) => {
    const x0 = p => Math.min(p.x0, p.edge0 ?? p.x0), x1 = p => p.edge ?? p.x1 ?? p.R, out = [];
    for (let i = 0; i < blocks.length; i++) {
      const group = [blocks[i]];
      const joins = (a, b) => a?.type === 'para' && b?.type === 'para' && b.y - a.y1 < 0.75 * Math.min(lineOf(a).height, lineOf(b).height) && b.y > a.y - 1 && !group.some(g => x0(g) < x1(b) + 6 && x1(g) > x0(b) - 6 && b.y - g.y1 < 0.75 * lineOf(b).height);
      while (joins(group.at(-1), blocks[i + group.length])) group.push(blocks[i + group.length]);
      const parts = [];
      if (group.length > 1) for (const p of [...group].sort((a, b) => x0(a) - x0(b))) { const part = parts.find(q => x0(p) < q.x1 + 6 && x1(p) > q.x0 - 6); if (part) { part.paras.push(p); part.x0 = Math.min(part.x0, x0(p)); part.x1 = Math.max(part.x1, x1(p)); } else parts.push({ paras: [p], x0: x0(p), x1: x1(p) }); }
      if (parts.length < 2) { out.push(blocks[i]); continue; }
      const y0 = Math.min(...group.map(p => p.y - lineOf(p).height * 0.8)), y1 = Math.max(...group.map(p => p.y1 + lineOf(p).height * 0.25)), end = parts.at(-1);
      // Each cell ends or begins exactly at its words on the side they are lined up with; the free room is on the other side.
      const toRight = part => part.paras.some(p => p.align !== 'left'), xs = [parts[0].x0 - (toRight(parts[0]) ? 12 : 2), ...parts.slice(1).map((p, k) => toRight(parts[k]) ? parts[k].x1 + 2 : p.x0 - (toRight(p) ? Math.min(12, (p.x0 - parts[k].x1) / 2) : 2)), toRight(end) ? end.x1 + 2 : Math.max(end.x1 + 12, right)];
      out.push({ type: 'table', ruled: false, xs, ys: [y0, y1], x0: xs[0], x1: xs.at(-1), y0, y1, cells: parts.map((part, c) => ({ r0: 0, r1: 0, c0: c, c1: c, pieces: [], paras: part.paras.sort((a, b) => a.y - b.y), box: { x0: xs[c], x1: xs[c + 1], y0, y1 } })) });
      i += group.length - 1;
    }
    return out;
  };
  const tableXml = (t, left) => {
    const C = t.xs.length - 1, R = t.ys.length - 1, widths = t.xs.slice(1).map((x, i) => Math.max(40, tw(x - t.xs[i])));
    if (!t.ruled) { // Word's letters can be a little bigger than in the PDF (14.88 becomes 15): the last column keeps room for them
      const more = Math.max(0, ...t.cells.filter(c => c.c1 === C - 1).flatMap(c => (c.paras || []).filter(p => p.lines === 1 && !p.rtl && p.edge > 0 && whole(p.size) > p.size).map(p => p.edge + (p.edge - p.x0) * (whole(p.size) / p.size - 1) + 2.8 - t.x1)));
      if (more > 0.2) widths[C - 1] += tw(Math.min(10, more + 2));
    }
    const line = t.ruled ? 'w:val="single" w:sz="' + Math.max(2, Math.min(24, Math.round((t.thick || 0.5) * 8))) + '" w:space="0" w:color="' + (t.color || '000000') + '"' : 'w:val="nil"';
    const thin = 'w:val="single" w:sz="4" w:space="0" w:color="' + (t.color || '000000') + '"';
    const byRow = Array.from({ length: R }, () => []);
    for (const cell of t.cells) for (let r = cell.r0; r <= cell.r1; r++) byRow[r].push(cell);
    let xml = '<w:tbl><w:tblPr><w:tblW w:w="' + widths.reduce((a, b) => a + b, 0) + '" w:type="dxa"/><w:tblInd w:w="' + tw(t.x0 - left) + '" w:type="dxa"/>'
      + (t.ruled ? '<w:tblBorders>' + ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(s => '<w:' + s + ' ' + line + '/>').join('') + '</w:tblBorders>' : '')
      + '<w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="40" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="40" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>' + widths.map(w => '<w:gridCol w:w="' + w + '"/>').join('') + '</w:tblGrid>';
    for (let r = 0; r < R; r++) {
      const height = t.ys[r + 1] - t.ys[r];
      const header = r === 0 && R > 2 && byRow[0].every(c => c.r1 === 0 && (!c.paras.length || c.fill || c.paras.every(p => p.bold)));
      xml += '<w:tr><w:trPr>' + (height < 160 ? '<w:cantSplit/>' : '') + '<w:trHeight w:val="' + tw(R > 20 ? height - Math.min(0.4, height * 0.03) : height) + '" w:hRule="atLeast"/>' + (header ? '<w:tblHeader/>' : '') + '</w:trPr>';
      for (const cell of byRow[r].sort((a, b) => a.c0 - b.c0)) {
        const span = cell.c1 - cell.c0 + 1, wide = widths.slice(cell.c0, cell.c1 + 1).reduce((a, b) => a + b, 0);
        let pr = '<w:tcW w:w="' + wide + '" w:type="dxa"/>' + (span > 1 ? '<w:gridSpan w:val="' + span + '"/>' : '') + (cell.r1 > cell.r0 ? (r === cell.r0 ? '<w:vMerge w:val="restart"/>' : '<w:vMerge/>') : '');
        let borders = '';
        const edge = (name, skip) => {
          const real = cell.sides[name];
          if (skip || !real) return '<w:' + name + ' w:val="nil"/>';
          if (!real.dash && (real.color || '000000') === (t.color || '000000') && Math.abs((real.thick || 0.5) - (t.thick || 0.5)) < 0.3) return '';
          return '<w:' + name + ' w:val="' + (real.dash === 'dot' ? 'dotted' : real.dash ? 'dashed' : 'single') + '" w:sz="' + Math.max(2, Math.min(24, Math.round((real.thick || 0.5) * 8))) + '" w:space="0" w:color="' + (real.color || '000000') + '"/>';
        };
        if (cell.sides) borders = edge('top', cell.noTop || r > cell.r0) + edge('left') + edge('bottom', cell.noBottom || r < cell.r1) + edge('right');
        else {
        if (cell.noTop) borders += '<w:top w:val="nil"/>';
        const under = !t.ruled && t.rowLines?.some(y => Math.abs(y - t.ys[r + 1]) < Math.max(5, height * 0.45)), over = !t.ruled && r === 0 && t.rowLines?.some(y => Math.abs(y - t.ys[0]) < 7);
        if (over) borders += '<w:top ' + thin + '/>';
        if (cell.noBottom) borders += '<w:bottom w:val="nil"/>'; else if (under) borders += '<w:bottom ' + thin + '/>';
        }
        if (borders) pr += '<w:tcBorders>' + borders + '</w:tcBorders>';
        if (cell.fill && !cell.drawn) pr += '<w:shd w:val="clear" w:color="auto" w:fill="' + cell.fill + '"/>';
        const x0 = cell.box.x0 + 2, x1 = cell.box.x1 - 2;
        // Numbers and short single lines never wrap onto a second line because of a slightly wider font.
        // A cell with pictures keeps the exact heights of the page: "in the middle" would move the words and pictures against each other.
        const first = cell.paras[0], inside = r > cell.r0 || !first && cell.inner ? '' : cellPictures(cell, first ? first.y - lineOf(first).height * 0.8 : cell.box.y0), middle = cell.middle && !inside, topGap = first && !middle ? Math.max(0, first.y - cell.box.y0 - lineOf(first).height * 0.8) : 0;
        pr += '<w:vAlign w:val="' + (middle ? 'center' : 'top') + '"/>';
        xml += '<w:tc><w:tcPr>' + pr + '</w:tcPr>';
        if ((!first && !cell.inner) || r > cell.r0) xml += '<w:p><w:pPr><w:spacing w:before="0" w:after="0"/><w:rPr><w:sz w:val="4"/></w:rPr></w:pPr>' + inside + '</w:p>';
        else {
          let end = null;
          const inner = [...(cell.inner || [])].sort((a, b) => a.y0 - b.y0);
          const nest = until => { while (inner.length && inner[0].y0 < until) { const t = inner.shift(); xml += '<w:p><w:pPr><w:spacing w:before="' + tw(Math.max(0, t.y0 - (end ?? t.y0) - 4)) + '" w:after="0" w:line="20" w:lineRule="exact"/></w:pPr></w:p>' + tableXml(t, x0); end = t.y1; if (!inner.length && until === Infinity) xml += '<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/></w:pPr></w:p>'; } };
          // Lines a little taller than the row would make every row grow and push the end of the page over.
          const room = cell.box.y1 - cell.box.y0 - 0.6, lead = topGap;
          let need = lead, count = 0, at = null, gaps = 0;
          for (const p of cell.paras) { const lh = lineOf(p); if (at != null) gaps += Math.max(0, p.y - at - lh.height); need += lh.height * p.lines; count += p.lines; at = p.y1 + 0; }
          need += gaps;
          const tight = !cell.inner && need * 1.06 > room, high = tight ? (room - gaps) / count : 0;
          for (const p of cell.paras) {
            nest(p.y);
            const lh = lineOf(p), exact = tight ? Math.max(p.size * 1.04, Math.min(lh.height, high)) : 0;
            const gap = end == null ? (tight ? Math.max(0, Math.min(lead, room - gaps - exact * count)) : lead) : Math.max(0, p.y - end - lh.height);
            const apart = p === first && inside && gap > 1;
            if (apart) xml += gapXml(gap)();
            xml += paraXml(p, x0, x1, apart ? 0 : gap, { inCell: true, exact, hang: p === first ? inside : '' })();
            end = p.y1;
          }
          nest(Infinity);
        }
        xml += '</w:tc>';
      }
      xml += '</w:tr>';
    }
    return xml + '</w:tbl>';
  };

  // Page sizes and margins. Pages of one size share their margins, so the text can flow on.
  const sizes = new Map();
  for (const page of pages) {
    const key = Math.round(page.width) + 'x' + Math.round(page.height);
    let first = Infinity, last = 0, left = page.box.x0, right = page.box.x1;
    const reach = b => {
      const t = b.type === 'para' ? b.y - b.size * 0.9 : b.type === 'columns' ? Infinity : b.y0, e = b.type === 'para' ? b.y1 + b.size * 0.3 : b.type === 'columns' ? 0 : b.y1;
      first = Math.min(first, t); last = Math.max(last, e);
      if (b.type === 'columns') b.columns.forEach(c => c.blocks.forEach(reach));
    };
    page.blocks.forEach(reach);
    const m = sizes.get(key) || { left: Infinity, right: 0, top: Infinity, bottom: 0, width: page.width, height: page.height };
    if (page.blocks.length) { m.left = Math.min(m.left, left); m.right = Math.max(m.right, right); m.top = Math.min(m.top, first); m.bottom = Math.max(m.bottom, last); }
    sizes.set(key, m); page.key = key;
  }
  for (const m of sizes.values()) {
    if (m.left === Infinity) Object.assign(m, { left: 54, right: m.width - 54, top: 54, bottom: m.height - 54 });
    m.left = Math.max(14, m.left); m.right = Math.min(m.width - 14, Math.max(m.right, m.left + 100)); m.top = Math.max(running?.header.length ? 40 : 14, m.top);
    if (m.width - m.right > m.left * 1.6) m.right = m.width - m.left; // a page of short lines keeps an ordinary right margin
    m.foot = Math.max(running?.footer.length ? 34 : 8, Math.min(running?.footer.length ? 46 : 36, m.height - m.bottom - 6)); // room at the end, so small font differences do not push a line to a new page
  }

  const live = (xml, number, shown) => { // the page number becomes a live field
    let k = -1;
    return xml.replace(/<w:r>(<w:rPr>(?:(?!<\/w:rPr>).)*<\/w:rPr>)<w:t xml:space="preserve">([^<]*)<\/w:t><\/w:r>/g, (all, style, s) => {
      let out = '', from = 0;
      for (const hit of s.matchAll(/\d+/g)) if (++k === number && hit[0] === shown) {
        const part = t => t ? '<w:r>' + style + '<w:t xml:space="preserve">' + t + '</w:t></w:r>' : '';
        out = part(s.slice(0, hit.index)) + '<w:r>' + style + '<w:fldChar w:fldCharType="begin"/></w:r><w:r>' + style + '<w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r>' + style + '<w:fldChar w:fldCharType="separate"/></w:r><w:r>' + style + '<w:t>' + hit[0] + '</w:t></w:r><w:r>' + style + '<w:fldChar w:fldCharType="end"/></w:r>';
        from = hit.index + hit[0].length;
        return out + part(s.slice(from));
      }
      return all;
    });
  };
  // Repeated top and bottom lines become a real header and footer.
  let marks = '';
  const extra = [];
  const useRunning = running && sizes.size === 1;
  if (useRunning) for (const m of sizes.values()) for (const r of [...running.header, ...running.footer]) { m.left = Math.min(m.left, r.x0); m.right = Math.max(m.right, r.x1); }
  if (useRunning) {
    const m = [...sizes.values()][0];
    for (const where of ['header', 'footer']) if (running[where].length) {
      const list = running[where].sort((a, b) => a.para.y - b.para.y), tag = where === 'header' ? 'hdr' : 'ftr';
      let end = null;
      const digits = p => p.runs.reduce((n, run) => n + (run.text?.match(/\d+/g)?.length || 0), 0);
      let ended = false;
      const body = besides(list.map(item => item.para), m.right).map(b => {
        if (b.type === 'table') { // two texts beside each other
          const gap = end == null ? 0 : Math.max(0, b.y0 - end), paras = b.cells.flatMap(c => c.paras);
          let xml = tableXml(b, m.left);
          for (const { para, number, shown } of list) if (number >= 0 && paras.includes(para)) xml = live(xml, number + paras.slice(0, paras.indexOf(para)).reduce((n, p) => n + digits(p), 0), shown);
          end = b.y1; ended = true;
          return (gap > 1 ? gapXml(gap)() : '') + xml;
        }
        ended = false;
        const { para, number, shown, middle } = list.find(item => item.para === b);
        const gap = end == null ? 0 : Math.max(0, para.y - end - lineOf(para).height);
        end = para.y;
        let xml = paraXml({ ...para, L: m.left, R: m.right, align: middle ? 'center' : para.align }, m.left, m.right, gap, { inCell: true })();
        if (number >= 0) xml = live(xml, number, shown);
        return xml;
      }).join('') + (ended ? spacer(0)() : '');
      extra.push(['word/' + where + '1.xml', XML + '<w:' + tag + ' xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="' + REL + '">' + body + '</w:' + tag + '>', where]);
      marks += '<w:' + where + 'Reference w:type="default" r:id="' + rel(where, where + '1.xml') + '"/>';
      const y = where === 'header' ? list[0].para.y - list[0].para.size : m.height - list.at(-1).para.y - list.at(-1).para.size * 0.3;
      m[where] = Math.max(12, y);
    }
    const numbered = [...running.header, ...running.footer].find(r => r.number >= 0);
    if (numbered && numbered.offset + at !== 1) m.start = numbered.offset + at;
    m.first = !running.first && !at;
  }
  const sectXml = (m, columns, type, opening) => '<w:sectPr>' + (opening ? marks : '') + '<w:type w:val="' + type + '"/><w:pgSz w:w="' + tw(m.width) + '" w:h="' + tw(m.height) + '"' + (m.width > m.height ? ' w:orient="landscape"' : '') + '/><w:pgMar w:top="' + tw(m.top) + '" w:right="' + tw(m.width - m.right) + '" w:bottom="' + tw(m.foot) + '" w:left="' + tw(m.left) + '" w:header="' + tw(m.header || 20) + '" w:footer="' + tw(m.footer || 20) + '" w:gutter="0"/>'
    + (opening && m.start != null ? '<w:pgNumType w:start="' + Math.max(0, m.start) + '"/>' : '')
    + (columns ? '<w:cols w:num="' + columns.length + '" w:equalWidth="0">' + columns.map((c, i) => '<w:col w:w="' + tw(c.x1 - c.x0) + '"' + (i < columns.length - 1 ? ' w:space="' + tw(Math.max(4, columns[i + 1].x0 - c.x1)) + '"' : '') + '/>').join('') + '</w:cols>' : '<w:cols w:space="720"/>')
    + (opening && m.first ? '<w:titlePg/>' : '') + '</w:sectPr>';

  /** Extra space between letters that makes a line exactly as wide as in the PDF, when this device has the font. */
  const pen = document.createElement('canvas').getContext('2d'), installed = new Map();
  const has = family => {
    if (!installed.has(family)) {
      const wide = other => { pen.font = '100px "' + family + '", ' + other; return pen.measureText('mWil1,.Qa').width; };
      installed.set(family, wide('monospace') === wide('serif'));
    }
    return installed.get(family);
  };
  const fitted = line => {
    const runs = line.runs.filter(r => r.text), count = runs.reduce((n, r) => n + r.text.length, 0);
    const arabic = runs.some(r => hasRtl(r.text));
    if (count < 2 || runs.some(r => r.up || !has(r.family))) return line.runs;
    const width = runs.reduce((n, r) => { pen.font = (r.italic ? 'italic ' : '') + (r.bold ? 'bold ' : '') + '100px "' + r.family + '"'; return n + pen.measureText(r.text).width * r.size / 100; }, 0);
    if (arabic || line.rtl) { // letters are joined, so the letters themselves become a little narrower
      const fit = Math.round((line.x1 - line.x0) / width * 100);
      return fit < 97 ? line.runs.map(r => ({ ...r, narrow: Math.max(65, fit) })) : line.runs;
    }
    const each = (line.x1 - line.x0 - width) / count;
    return Math.abs(each) < 0.15 * line.size && Math.abs(each) >= 0.025 ? line.runs.map(r => ({ ...r, space: Math.round(each * 20) || undefined, narrow: undefined })) : line.runs;
  };
  const exactBox = box => {
    const first = box.lines[0], family = first.runs.find(r => r.text)?.family, natural = first.size * (LINE[family] || 1.2), rise = first.size * (RISE[family] || 0.95);
    const align = box.align || (first.rtl ? 'right' : 'left');
    let end = null;
    const packed = box.lines.some((l, i) => i && l.y - box.lines[i - 1].y < natural), pitch = packed ? (box.lines.at(-1).y - first.y) / (box.lines.length - 1) : 0;
    const paras = box.lines.map(line => {
      const gap = end == null ? 0 : line.y - end - natural;
      end = line.y;
      const jc = line.rtl ? { left: 'right', right: 'left', center: 'center' }[align] : align;
      return '<w:p><w:pPr>' + (line.rtl ? '<w:bidi/>' : '') + '<w:spacing w:before="' + (packed ? 0 : Math.max(0, tw(gap))) + '" w:after="0" w:line="' + (packed ? tw(pitch) + '" w:lineRule="exact"' : '240" w:lineRule="auto"') + '/>' + (jc !== 'left' ? '<w:jc w:val="' + jc + '"/>' : '') + '</w:pPr>' + fitted(line).map(r => runXml(line.rtl ? { ...r, rtl: true } : r)).join('') + '</w:p>';
    }).join('');
    // A little spare width on the free side, so a slightly wider font never wraps.
    const spare = Math.max(4, (box.x1 - box.x0) * (first.rtl ? 0.35 : 0.12)), x0 = box.x0 - (align === 'left' ? 0 : align === 'right' ? spare : spare / 2), x1 = box.x1 + (align === 'right' ? 0 : align === 'left' ? spare : spare / 2);
    const top = first.y - (packed ? pitch - (natural - rise) : rise);
    return textBox({ x0, x1, y0: top, y1: box.lines.at(-1).y - rise + natural + 1 }, paras, { wrap: align === 'left' ? 'none' : 'square' }); // Word lines up right and centre only inside a fixed box
  };
  const exactPage = (page, breakPage) => '<w:p><w:pPr>' + (breakPage ? '<w:pageBreakBefore/>' : '') + '<w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/><w:rPr><w:sz w:val="2"/></w:rPr></w:pPr>'
    + [...page.exact.shapes.filter(s => !s.over), ...page.exact.pictures, ...page.exact.shapes.filter(s => s.over)].map(i => floatingPicture(i)).join('') + page.turned.map(turnedText).join('') + page.exact.boxes.map(exactBox).join('') + '</w:p>';

  // The body: a list of pieces, so that a section mark can be placed in the last paragraph of a section.
  const sections = [];
  let open;
  const begin = (m, columns, type) => { open = { m, columns, type, out: [] }; sections.push(open); };
  const last = () => open.out.at(-1);
  for (const page of pages) {
    const m = sizes.get(page.key);
    let breakPage = false;
    if (page.exact) {
      if (!open || open.m !== m) begin(m, null, 'nextPage'); else breakPage = true;
      const made = exactPage(page, breakPage);
      open.out.push({ para: true, xml: sect => sect ? made.replace('<w:rPr><w:sz w:val="2"/></w:rPr></w:pPr>', '<w:rPr><w:sz w:val="2"/></w:rPr>' + sect + '</w:pPr>') : made });
      continue;
    }
    if (!open || open.m !== m || open.columns) begin(m, null, 'nextPage'); else if (open.out.length) breakPage = true; else if (sections.length > 1) open.type = 'nextPage';
    // Coloured bars and lines that belong to a line of words hang on that line, so they stay together.
    placed = new Set(); loosePictures = page.floating.filter(f => !f.plain); looseShapes = page.floating.filter(f => f.plain);
    const attached = (b, topLine) => {
      let xml = '';
      const x0 = Math.min(b.x0, b.left), y0 = b.y - b.size, y1 = b.y1 + b.size * 0.3;
      for (const f of page.floating) {
        if (!f.plain || placed.has(f) || f.x1 < x0 - 40 || f.x0 > b.R + 40) continue;
        const flat = f.y1 - f.y0 < 3, fits = flat ? f.y0 > y0 - 0.5 * b.size && f.y1 < y1 + 0.9 * b.size : f.y0 < b.y - 0.2 * b.size && f.y1 > b.y - 0.4 * b.size;
        if (!fits) continue;
        placed.add(f); xml += floatingPicture(f, { from: 'line', y: f.y0 - topLine });
      }
      return xml;
    };
    let cursor = m.top; // where Word's next line starts, in points from the top of the page
    const place = (blocks, left, right) => {
      for (const b of besides(blocks, right)) {
        if (b.type === 'columns') {
          const columns = b.columns.map(c => ({ ...c }));
          // The space above the columns belongs to the part before them, so all columns start level.
          const tops = columns.map(c => c.blocks[0]).filter(Boolean).map(f => f.type === 'para' ? f.y - lineOf(f).height * 0.8 : f.y0);
          const above = Math.max(0, Math.min(...tops) - cursor);
          if (above > 2) { open.out.push({ xml: spacer(above, breakPage), para: true }); breakPage = false; cursor += above; }
          const y = cursor;
          columns.forEach((c, i) => { c.x1 = i < columns.length - 1 ? Math.min(columns[i + 1].x0 - 6, c.x1 + 5) : right; });
          if (breakPage) { begin(m, columns, 'nextPage'); breakPage = false; } else if (open.out.length) begin(m, columns, 'continuous'); else open.columns = columns;
          columns[0].x0 = Math.min(columns[0].x0, Math.max(left, columns[0].x0));
          const shift = columns[0].x0 - m.left; // Word columns start at the margin
          let lowest = y;
          columns.forEach((c, i) => {
            cursor = y;
            place(c.blocks, i === 0 ? c.x0 - shift : c.x0, c.x1);
            lowest = Math.max(lowest, cursor);
            if (i < columns.length - 1) open.out.push({ xml: () => '<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/><w:rPr><w:sz w:val="2"/></w:rPr></w:pPr><w:r><w:br w:type="column"/></w:r></w:p>', para: true });
          });
          columns[0].x0 -= shift; 
          cursor = lowest;
          begin(m, null, 'continuous');
          continue;
        }
        if (b.type === 'para') {
          const { height } = lineOf(b);
          const topLine = b.y - height * 0.8, before = Math.max(0, Math.min(500, topLine - cursor));
          const hang = attached(b, topLine);
          // Word and LibreOffice measure from different points when a paragraph has space above it, so that space stands on its own.
          const apart = before > 1 && (hang || breakPage);
          if (apart) { open.out.push({ xml: gapXml(before, breakPage), para: true }); breakPage = false; }
          open.out.push({ xml: paraXml(b, left, right, apart ? 0 : before, { breakPage, hang }), para: true });
          cursor += before + lineOf(b).real * b.lines;
        } else if (b.type === 'image') {
          const before = Math.max(0, b.y0 - cursor);
          const apart = breakPage && before > 1;
          if (apart) open.out.push({ xml: gapXml(before, true), para: true });
          open.out.push({ xml: inlinePicture(b, left, right, apart ? 0 : before, breakPage && !apart), para: true });
          cursor += before + (b.y1 - b.y0) + 2;
        } else if (b.type === 'table') {
          const before = Math.max(0, b.y0 - cursor);
          if (breakPage || before > 1 || !last()?.para) { open.out.push({ xml: spacer(before, breakPage), para: true }); }
          if (b.ruled) looseShapes = [];
          const made = tableXml(b, left);
          looseShapes = page.floating.filter(f => f.plain && !placed.has(f));
          open.out.push({ xml: () => made });
          cursor = Math.max(cursor, b.y1);
        }
        breakPage = false;
      }
    };
    const anchorAt = { section: open, index: open.out.length };
    place(page.blocks, m.left, m.right);
    if (breakPage) { open.out.push({ xml: spacer(0, true), para: true }); breakPage = false; }
    if (page.floating.length || page.turned.length) {
      // Floating pictures hang on the first paragraph of their page.
      const pics = page.floating.filter(f => !placed.has(f)).map(f => floatingPicture(f)).join('') + page.turned.map(turnedText).join('');
      const home = anchorAt.section.out[anchorAt.index];
      if (home?.para) { const xml = home.xml; home.xml = sect => xml(sect).replace('</w:pPr>', '</w:pPr>' + pics); }
      else anchorAt.section.out.splice(anchorAt.index, 0, { para: true, xml: sect => spacer(0)(sect).replace('</w:p>', pics + '</w:p>') });
    }
  }
  const filled = sections.filter((s, i) => s.out.length || i === sections.length - 1);
  // An empty section left over at a page change must not carry the "new page" mark away.
  let body = '';
  filled.forEach((s, i) => {
    const lastOne = i === filled.length - 1, sect = sectXml(s.m, s.columns, s.type, i === 0);
    if (!s.out.length || !s.out.at(-1).para) s.out.push({ xml: spacer(0), para: true });
    body += s.out.map((piece, k) => piece.xml(!lastOne && k === s.out.length - 1 ? sect : '')).join('');
    if (lastOne) body += sect;
  });

  const style = (id, name, inner, more = '') => '<w:style w:type="paragraph" ' + (id === 'Normal' ? 'w:default="1" ' : '') + 'w:styleId="' + id + '"><w:name w:val="' + name + '"/>' + (id === 'Normal' ? '' : '<w:basedOn w:val="Normal"/><w:next w:val="Normal"/>') + '<w:qFormat/>' + more + inner + '</w:style>';
  const fontSet = f => '<w:rFonts w:ascii="' + f + '" w:hAnsi="' + f + '" w:cs="' + f + '" w:eastAsia="' + f + '"/>';
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  const styles = XML + '<w:styles ' + W + '><w:docDefaults><w:rPrDefault><w:rPr>' + fontSet(bodyFont) + '<w:sz w:val="' + Math.round(bodySize * 2) + '"/><w:szCs w:val="' + Math.round(bodySize * 2) + '"/><w:lang w:val="en-US" w:bidi="ar-SA"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>'
    + style('Normal', 'Normal', '') + [1, 2, 3].map(n => style('Heading' + n, 'heading ' + n, '<w:rPr><w:sz w:val="' + Math.round((ranks[n - 1] || bodySize * 1.2) * 2) + '"/></w:rPr>', '<w:pPr><w:keepNext/><w:outlineLvl w:val="' + (n - 1) + '"/></w:pPr>')).join('') + '</w:styles>';
  const numbering = XML + '<w:numbering ' + W + '><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="360" w:hanging="280"/></w:pPr><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/></w:rPr></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>';
  const main = XML + '<w:document ' + W + ' xmlns:r="' + REL + '" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><w:body>' + body + '</w:body></w:document>';
  const type = (part, kind) => '<Override PartName="' + part + '" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.' + kind + '+xml"/>';
  const files = [
    ['[Content_Types].xml', XML + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpg" ContentType="image/jpeg"/>'
      + type('/word/document.xml', 'document.main') + type('/word/styles.xml', 'styles') + type('/word/settings.xml', 'settings') + type('/word/numbering.xml', 'numbering') + type('/word/fontTable.xml', 'fontTable') + extra.map(e => type('/' + e[0], e[2])).join('')
      + '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>'],
    ['_rels/.rels', rootRels('word/document.xml')], ['word/document.xml', main], ['word/_rels/document.xml.rels', relsXml(rels)],
    ['word/styles.xml', styles], ['word/numbering.xml', numbering],
    ['word/settings.xml', XML + '<w:settings ' + W + '><w:defaultTabStop w:val="720"/><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>'],
    ['word/fontTable.xml', XML + '<w:fonts ' + W + '>' + [...families.keys()].map(f => '<w:font w:name="' + f + '"/>').join('') + '</w:fonts>'],
    ...extra.map(e => [e[0], e[1]]), ...media, ...props(title)
  ];
  return zip(files, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
}

/* ---------- Excel ---------- */
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const SHORT_DATE = /^(\d{1,2})([/.-])(\d{1,2})\2(\d{4}|\d{2})$/;
const shortDate = text => { const m = text.trim().match(SHORT_DATE); return m && (m[4].length === 4 || m[2] === '/') && +m[1] && +m[3] && Math.min(+m[1], +m[3]) <= 12 && Math.max(+m[1], +m[3]) <= 31 ? m : null; };
/** Which comes first in dates such as 05/06/2026? One 25/06/2026 in the document answers it for all; otherwise nobody can tell. */
function dateOrder(texts) {
  let day = 0, month = 0, any = 0;
  for (const text of texts) { const m = shortDate(text); if (!m) continue; any++; if (+m[1] > 12) day++; if (+m[3] > 12) month++; }
  return !any ? '' : day && !month ? 'dmy' : month && !day ? 'mdy' : 'unsure';
}
/** Turns text into a real number, percentage or date only when there is no doubt. Codes and phone numbers stay text. `dates`: 'dmy' or 'mdy' when that order is known. */
const CURRENCIES = new Set('AED SAR QAR OMR BHD KWD USD EUR GBP INR PKR BDT LKR NPR JPY CNY HKD SGD MYR THB PHP IDR KRW TWD AUD NZD CAD CHF SEK NOK DKK PLN CZK HUF RON TRY EGP JOD LBP ILS ZAR NGN KES GHS BRL MXN ARS CLP COP RUB UAH'.split(' '));
export function valueOf(raw, dates) {
  const text = raw.trim();
  if (!text || text.length > 40) return { text: raw };
  let m = text.match(/^(\d{4})-(\d{2})-(\d{2})$/), y, mo, d;
  if (m) [y, mo, d] = [+m[1], +m[2], +m[3]];
  else if ((m = text.match(/^(\d{1,2})[\s\-/.]([A-Za-z]{3,9})\.?,?[\s\-/.](\d{4}|\d{2})$/)) || (m = text.match(/^([A-Za-z]{3,9})\.?\s(\d{1,2}),?\s(\d{4})$/))) {
    const [day, name, year] = /^\d/.test(m[1]) ? [m[1], m[2], m[3]] : [m[2], m[1], m[3]];
    mo = MONTHS.indexOf(name.slice(0, 3).toLowerCase()) + 1; d = +day; y = +year < 100 ? 2000 + +year : +year;
    if (!/^(jan(uary)?|feb(ruary)?|mar(ch)?|apr(il)?|may|june?|july?|aug(ust)?|sept?(ember)?|oct(ober)?|nov(ember)?|dec(ember)?)$/i.test(name)) mo = 0;
  }
  const short = (dates === 'dmy' || dates === 'mdy') && shortDate(text);
  let shown;
  if (short) {
    [d, mo] = dates === 'dmy' ? [+short[1], +short[3]] : [+short[3], +short[1]]; y = +short[4] < 100 ? 2000 + +short[4] : +short[4];
    const sep = short[2] === '/' ? '\\/' : short[2] === '-' ? '\\-' : '.', year = short[4].length === 2 ? 'yy' : 'yyyy';
    const two = (part, letter) => part.length > 1 ? letter + letter : letter; // 5/6/2026 stays 5/6/2026
    shown = (dates === 'dmy' ? [two(short[1], 'd'), two(short[3], 'm'), year] : [two(short[1], 'm'), two(short[3], 'd'), year]).join(sep);
  }
  else if (mo && !/^\d{4}/.test(text)) { // the same look as in the PDF: 25-Dec-2026, 5 March 2026, Dec 25, 2026
    const name = text.match(/[A-Za-z]+/)[0], full = name.length > 3;
    if (!/^[A-Z][a-z]+$/.test(name) || full && !/^(January|February|March|April|June|July|August|September|October|November|December)$/.test(name)) return { text: raw };
    const digits = text.match(/\d+/)[0], day = digits.length > 1 ? 'dd' : 'd';
    shown = text.replace(/[A-Za-z]+/, 'M').replace(/\d{4}$|(?<=\D\d{1,2}\D+)\d{2}$/, 'Y').replace(/\d{1,2}/, 'D').replace(/[^MDY]/g, c => '\\' + c).replace('M', full ? 'mmmm' : 'mmm').replace('D', day).replace('Y', /\d{4}$/.test(text) ? 'yyyy' : 'yy');
  }
  if (mo >= 1 && mo <= 12 && d >= 1 && d <= new Date(Date.UTC(y, mo, 0)).getUTCDate() && y >= 1901 && y < 2200) return { number: Date.UTC(y, mo - 1, d) / 86400000 + 25569, format: shown ? shown : /^\d{4}/.test(text) ? 'yyyy-mm-dd' : 'dd mmm yyyy' };
  if (!NUMERIC.test(text)) return { text: raw };
  const symbol = text.match(/[$€£¥₹]|\b[A-Z]{3}\b/)?.[0];
  if (symbol?.length === 3 && !CURRENCIES.has(symbol)) return { text: raw }; // "VAT 5%" keeps its word
  const percent = text.includes('%');
  const minus = /^\(.*\)$/.test(text.replace(/[A-Z$€£¥₹\s]/g, '')) || /^\D*-/.test(text);
  let digits = text.replace(/[A-Z$€£¥₹%()\s+-]/g, '');
  if (/\d\s+\d/.test(text) && !/^\D*\d{1,3}(\s\d{3})+([.,]\d+)?\D*$/.test(text)) return { text: raw }; // two numbers, or a phone number
  if (/^\d{1,3}(,\d{2,3})*(,\d{3})(\.\d+)?$|^\d+(\.\d+)?$/.test(digits)) digits = digits.replace(/,/g, '');
  else if (/^\d{1,3}(\.\d{3})+,\d+$|^\d+,\d{1,2}$|^0,\d+$/.test(digits)) digits = digits.replace(/\./g, '').replace(',', '.');
  else return { text: raw };
  const whole = digits.split('.')[0], places = digits.split('.')[1]?.length || 0;
  if ((whole.length > 1 && whole[0] === '0') || whole.length + places > 15) return { text: raw };
  if (whole.length > 10 && !/[,.]/.test(text)) return { text: raw }; // account and card numbers
  const plus = /^\+/.test(text);
  if (plus && (whole.length > 6 || symbol || /\s/.test(text.slice(1)))) return { text: raw }; // a phone number
  let number = Number(digits) * (minus ? -1 : 1);
  if (percent) number = Number((number / 100).toPrecision(15));
  const base = (/[,\s]\d{3}/.test(text) || /\.\d{3},/.test(text) ? '#,##0' : '0') + (places ? '.' + '0'.repeat(places) : '');
  const cash = !symbol ? '' : text.indexOf(symbol) < text.search(/\d/) ? 'pre' : 'post';
  const quoted = symbol ? '"' + symbol + (symbol.length > 1 && cash === 'pre' ? ' ' : '') + '"' : '';
  const one = percent ? base + '%' : cash === 'pre' ? quoted + base : cash === 'post' ? base + '" ' + symbol + '"' : base;
  if (plus) return { number, format: '+' + one + ';-' + one + ';' + one };
  return { number, format: one === '0' ? 'General' : /^\(|\($|\(/.test(text) ? one + ';(' + one + ')' : one };
}
const palest = color => !!color && [0, 2, 4].every(i => parseInt(color.slice(i, i + 2), 16) > 200);
const columnName = n => { let s = ''; for (n++; n; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + (n - 1) % 26) + s; return s; };
const plain = p => p.runs.map(r => r.tab ? '\t' : r.text).join('').trim();

/** Tables and, when wanted, all other text of the pages as sheets of cells. */
export function makeSheets({ pages }, { everything = false, single = false, join = false, dates = 'auto', same = false } = {}) {
  const sheets = [], texts = [];
  const gather = blocks => { for (const b of blocks) if (b.type === 'table') for (const c of b.cells) { texts.push(c.text || ''); if (c.inner) gather(c.inner); } else if (b.type === 'columns') b.columns.forEach(c => gather(c.blocks)); else if (b.type === 'para') texts.push(...plain(b).split('\t')); };
  pages.forEach(p => gather(p.blocks));
  const found = dateOrder(texts), order = dates === 'auto' ? found : dates;
  const tablesOf = blocks => blocks.flatMap(b => b.type === 'table' ? [b] : b.type === 'columns' ? b.columns.flatMap(c => tablesOf(c.blocks)) : []);
  const titlesOf = t => t.cells.filter(c => c.r0 === 0).sort((a, b) => a.c0 - b.c0).map(c => c.text || '').join('|');
  const sameColumns = (a, b) => a.xs.length === b.xs.length && (titlesOf(a) === titlesOf(b) && /\p{L}/u.test(titlesOf(a)) || a.xs.every((x, k) => Math.abs(x - b.xs[k]) < (a.ruled ? 8 : k && k < a.xs.length - 1 ? 14 : 30)));
  // A list that runs over several pages is one list: same columns at the same places.
  const follows = (page, i) => {
    const a = page && i && tablesOf(pages[i - 1].blocks).at(-1), b = page && tablesOf(page.blocks)[0];
    return a && b && sameColumns(a, b);
  };
  if (same) return { ...layoutSheets(pages, { single, join, valueOf: raw => valueOf(raw, order), follows: i => follows(pages[i], i) }), dates: found };
  let tables = 0;
  const add = name => { const sheet = { name, rows: [], widths: [], merges: [], pictures: [] }; sheets.push(sheet); return sheet; };
  let one, before;
  for (const [i, page] of pages.entries()) {
    const goes = join && !single && follows(page, i), goesNext = join && !single && follows(pages[i + 1], i + 1);
    // Letterheads and page numbers are the same on every page: a joined list has them once.
    const mark = (b, at) => Math.round(b.y / 3) + ':' + plain(b).replace(new RegExp('\\b' + pages[at].number + '\\b', 'g'), '#');
    const marks = at => new Set(pages[at].blocks.filter(b => b.type === 'para').map(b => mark(b, at)));
    const earlier = goes ? marks(i - 1) : null, later = goesNext ? marks(i + 1) : null;
    const lastTable = page.blocks.findLastIndex(b => b.type === 'table'), firstTable = page.blocks.findIndex(b => b.type === 'table');
    const again = b => { const at = page.blocks.indexOf(b); return at >= 0 && (at < firstTable && earlier?.has(mark(b, i)) || at > lastTable && later?.has(mark(b, i))); };
    const sheet = single ? (one ||= add('PDF data')) : goes ? sheets.at(-1) : add('Page ' + page.number);
    if (goes) { sheet.from ||= pages[i - 1].number; sheet.name = 'Pages ' + sheet.from + '-' + page.number; }
    sheet.pages = (sheet.pages || 0) + 1; sheet.paper ||= page;
    const left = page.box.x0, wide = Math.max(1, page.box.x1 - left), main = tablesOf(page.blocks).sort((a, b) => b.xs.length - a.xs.length)[0];
    let shots = (page.shots || []).filter(s => s.x1 - s.x0 > 10 && s.y1 - s.y0 > 10 && (s.x1 - s.x0) * (s.y1 - s.y0) < page.width * page.height * 0.6).sort((a, b) => a.y0 - b.y0);
    const inBox = (s, b) => { const x = (s.x0 + s.x1) / 2, y = (s.y0 + s.y1) / 2; return x > b.x0 && x < b.x1 && y > b.y0 && y < b.y1; };
    const standing = shots.filter(s => tablesOf(page.blocks).some(t => t.cells.some(c => inBox(s, c.box))));
    // Logos and pictures outside the tables get a row of their own, at the same side of the page.
    const flushPictures = until => {
      let ready = shots.filter(s => !standing.includes(s) && (until.type ? s.y0 < until.y : (s.y0 + s.y1) / 2 < until)); // a logo beside its name comes first
      shots = shots.filter(s => !ready.includes(s));
      if (goes) return; // the same letterhead again on every page of one list
      const known = s => sheet.pictures.some(p => p.image.bytes.length === s.bytes.length && Math.abs(p.image.x0 - s.x0) < 2 && Math.abs(p.image.y0 - s.y0) < 2);
      ready = ready.filter(s => !known(s));
      while (ready.length) {
        const band = ready.filter(s => s.y0 < ready[0].y1), row = [];
        ready = ready.filter(s => !band.includes(s));
        row.high = Math.min(220, Math.max(...band.map(s => s.y1 - s.y0)) + 6);
        for (const image of band) sheet.pictures.push({ image, row: sheet.rows.length, at: (image.x0 - left) / wide });
        sheet.rows.push(row);
      }
    };
    const addTable = t => {
      tables++;
      const C = t.xs.length - 1, R = t.ys.length - 1;
      const rows = Array.from({ length: R }, () => Array(C).fill(null));
      for (const cell of t.cells) {
        const look = cell.paras[0]?.runs.find(r => r.text) || {};
        const made = { ...valueOf(cell.text, order), raw: cell.text, bold: cell.paras.length > 0 && cell.paras.every(p => p.bold), color: look.color, fill: cell.fill, border: t.ruled, align: cell.paras[0]?.align };
        for (let r = cell.r0; r <= cell.r1; r++) for (let c = cell.c0; c <= cell.c1; c++) rows[r][c] = r === cell.r0 && c === cell.c0 ? made : { text: '', fill: cell.fill, border: t.ruled };
      }
      const key = row => row.map(c => c?.raw || '').join('|');
      let skip = 0;
      // On one sheet, a table that goes on over the page continues without repeating its title row.
      const goesOn = (single && !everything || goes) && before && before.C === C && before.page !== page && (before.head === key(rows[0]) || sameColumns(before.t, t));
      if (goesOn && before.head === key(rows[0])) skip = 1;
      if (!goesOn && sheet.rows.length) sheet.rows.push([]);
      const base = sheet.rows.length - skip;
      sheet.rows.push(...rows.slice(skip));
      for (const cell of t.cells) if ((cell.r1 > cell.r0 || cell.c1 > cell.c0) && cell.r0 >= skip) sheet.merges.push([base + cell.r0, cell.c0, base + cell.r1, cell.c1]);
      for (const cell of t.cells) if (cell.r0 >= skip) for (const image of shots.filter(s => inBox(s, cell.box) && !cell.inner?.some(n => inBox(s, n)))) {
        const row = sheet.rows[base + cell.r0], need = Math.min(300, image.y1 - image.y0 + 6 + (cell.text ? 15 : 0));
        if (cell.r0 === cell.r1) row.high = Math.max(row.high || 0, need);
        sheet.pictures.push({ image, row: base + cell.r0, col: cell.c0, last: cell.c1, below: !!cell.text });
      }
      if (sheet.head !== undefined && !goesOn) sheet.head = -1; // another table follows, so the first heading does not belong above every page
      if (sheet.head === undefined) { // only a real heading is printed again: no figures in it, and bold or coloured unlike the rows below
        const named = R > 5 && rows[0].every(c => !c || c.number == null) && rows[0].some(c => c?.raw) && (rows[0].every(c => !c?.raw || c.bold) || rows.slice(1, 5).every(row => row[0]?.fill !== rows[0][0]?.fill));
        sheet.head = named ? base : -1;
      }
      t.xs.slice(1).forEach((x, i) => { sheet.widths[i] = Math.max(sheet.widths[i] || 0, (x - t.xs[i]) / 5.4); });
      for (const cell of t.cells) for (const inner of cell.inner || []) addTable(inner);
      before = { C, page, head: goesOn ? before.head : key(rows[0]), t };
    };
    // A total printed just under a table belongs to its columns.
    const addTotal = (t, p) => {
      if (!p.segs || p.segs.length > t.xs.length - 1 || !NUMERIC.test(p.segs.at(-1).text) || p.segs[0].x0 < t.xs[0] - 6 || p.segs.at(-1).x1 > t.xs.at(-1) + 6) return false;
      if (NUMERIC.test(p.segs[0].text) || !/\p{L}/u.test(p.segs[0].text)) return false;
      const look = p.runs.find(r => r.text) || {}, cells = Array(t.xs.length - 1).fill('');
      for (const s of p.segs) { let c = t.xs.findIndex((x, k) => k && (s.x0 + s.x1) / 2 < x) - 1; if (c < 0) c = cells.length - 1; cells[c] += (cells[c] ? ' ' : '') + s.text; }
      sheet.rows.push(cells.map(s => s ? { ...valueOf(s, order), raw: s, bold: p.bold, color: look.color, border: false, align: NUMERIC.test(s) ? 'right' : undefined } : null));
      return true;
    };
    const walk = blocks => {
      let under = null, bottom = 0;
      for (const b of blocks) {
        if (blocks === page.blocks) flushPictures(b.type === 'para' ? b : b.type === 'columns' ? Infinity : b.y0);
        if (b.type === 'para' && under && b.y - bottom < 60 && addTotal(under, b)) { bottom = b.y; continue; }
        under = b.type === 'table' && b.ys.length > 2 ? b : null; if (under) bottom = b.y1;
        if (b.type === 'table') addTable(b);
        else if (b.type === 'columns') b.columns.forEach(c => walk(c.blocks));
        else if (everything && b.type === 'para' && !again(b)) {
          if (sheet.rows.length && sheet.lastTable) sheet.rows.push([]);
          const look = b.runs.find(r => r.text) || {};
          const fill = b.panel || undefined, style = { bold: b.bold, color: fill || !palest(look.color) ? look.color : undefined, fill, loose: true };
          let words = plain(b).split('\t'), spots = words.map((_, i) => i);
          if (words.length > 1 && words.some(s => !/[\p{L}\p{N}]/u.test(s))) { words = [words.join('   ')]; spots = [0]; }
          else if (b.segs && main && words.length === b.segs.length) { // as far across as on the page
            let least = 0;
            spots = b.segs.map((s, i) => { const c = Math.max(0, main.xs.findLastIndex(x => x <= s.x0 + 4)); return least = Math.max(i ? least + 1 : 0, Math.min(c, main.xs.length - 2)); });
          }
          // A coloured bar is as wide as on the page.
          const bar = fill && main ? main.xs.slice(1).map((x, k) => { const mid = (x + main.xs[k]) / 2; return !b.bar || mid > b.bar[0] && mid < b.bar[1]; }) : [];
          if (bar.some(Boolean) && spots.length === 1) spots = [bar.indexOf(true)];
          const row = Array.from({ length: Math.max(spots.at(-1) + 1, bar.lastIndexOf(true) + 1, 1) }, (_, k) => bar[k] ? { text: '', ...style } : null);
          words.forEach((s, i) => { row[spots[i]] = { ...valueOf(s, order), raw: s, ...style }; });
          sheet.rows.push(row);
        }
        sheet.lastTable = b.type === 'table';
      }
    };
    walk(page.blocks);
    flushPictures(Infinity);
  }
  return { sheets: sheets.filter(s => s.rows.some(r => r.length)), tables, dates: found };
}
export async function makeExcel(sheets, title) {
  const fonts = ['<font><sz val="11"/><name val="Calibri"/></font>'], fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'], formats = [], xfs = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'];
  const index = (list, item) => { const at = list.indexOf(item); return at >= 0 ? at : list.push(item) - 1; };
  // "Same as the PDF": fonts, lines and places of the page itself.
  const borders = ['<border><left/><right/><top/><bottom/><diagonal/></border>', '<border>' + ['left', 'right', 'top', 'bottom'].map(s => '<' + s + ' style="thin"><color rgb="FF9AA7AD"/></' + s + '>').join('') + '<diagonal/></border>'];
  const letters = (r, tag) => (r.bold ? '<b/>' : '') + (r.italic ? '<i/>' : '') + (r.underline ? '<u/>' : '') + (r.up ? '<vertAlign val="' + (r.up === 'super' ? 'superscript' : 'subscript') + '"/>' : '') + '<sz val="' + Math.max(1, Math.round((r.size || 11) * 2) / 2) + '"/>' + (r.color && r.color !== '000000' ? '<color rgb="FF' + r.color + '"/>' : '') + '<' + tag + ' val="' + esc(r.family || 'Calibri') + '"/>';
  const exactStyle = cell => {
    const font = cell.font ? index(fonts, '<font>' + letters({ ...cell.font, up: undefined }, 'name') + '</font>') : 0;
    const fill = cell.fill ? index(fills, '<fill><patternFill patternType="solid"><fgColor rgb="FF' + cell.fill + '"/><bgColor indexed="64"/></patternFill></fill>') : 0;
    const border = cell.lines ? index(borders, '<border>' + ['left', 'right', 'top', 'bottom'].map(s => cell.lines[s] ? '<' + s + ' style="' + cell.lines[s].kind + '"><color rgb="FF' + cell.lines[s].color + '"/></' + s + '>' : '<' + s + '/>').join('') + '<diagonal/></border>') : 0;
    const format = !cell.format || cell.format === 'General' ? 0 : 164 + index(formats, cell.format);
    const way = cell.align || 'left';
    return index(xfs, '<xf numFmtId="' + format + '" fontId="' + font + '" fillId="' + fill + '" borderId="' + border + '" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="' + way + '" vertical="' + (cell.vertical || 'center') + '"' + (cell.turn ? ' textRotation="' + cell.turn + '"' : '') + (cell.wrap ? ' wrapText="1"' : '') + (cell.indent && way !== 'center' ? ' indent="' + Math.min(200, cell.indent) + '"' : '') + (cell.rtl ? ' readingOrder="2"' : '') + '/></xf>');
  };
  const wordsOf = cell => {
    const runs = (cell.runs || []).filter(r => r.tab || r.text).map(r => r.tab ? { ...cell.font, underline: false, text: '   ' } : r), looks = new Set(runs.filter(r => r.text.trim()).map(r => letters(r, 'rFont')));
    const clean = s => '<t xml:space="preserve">' + esc(s) + '</t>';
    return looks.size > 1 ? runs.map(r => '<r><rPr>' + letters(r, 'rFont') + '</rPr>' + clean(r.text) + '</r>').join('') : clean(cell.raw.slice(0, 32000));
  };
  const styleOf = cell => {
    const font = index(fonts, '<font>' + (cell.bold ? '<b/>' : '') + '<sz val="11"/>' + (cell.color && cell.color !== '000000' ? '<color rgb="FF' + cell.color + '"/>' : '') + '<name val="Calibri"/></font>');
    const fill = cell.fill ? index(fills, '<fill><patternFill patternType="solid"><fgColor rgb="FF' + cell.fill + '"/><bgColor indexed="64"/></patternFill></fill>') : 0;
    const format = !cell.format || cell.format === 'General' ? 0 : 164 + index(formats, cell.format);
    const align = cell.align === 'center' || cell.align === 'right' ? ' horizontal="' + cell.align + '"' : '';
    return index(xfs, '<xf numFmtId="' + format + '" fontId="' + font + '" fillId="' + fill + '" borderId="' + (cell.border ? 1 : 0) + '" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="' + (cell.loose ? 'bottom' : 'center') + '"' + align + (cell.loose ? '' : ' wrapText="1"') + '/></xf>');
  };
  // Pictures: each is stored once and stands in its cell, or at its side of the page in a row of its own.
  const media = [], names = new Map(), drawings = [];
  const pictureAt = (col, x, row, y, w, h, i, file) => '<xdr:oneCellAnchor><xdr:from><xdr:col>' + col + '</xdr:col><xdr:colOff>' + Math.round(x * 12700) + '</xdr:colOff><xdr:row>' + row + '</xdr:row><xdr:rowOff>' + Math.round(y * 12700) + '</xdr:rowOff></xdr:from><xdr:ext cx="' + emu(w) + '" cy="' + emu(h) + '"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="' + (i + 2) + '" name="Picture ' + (i + 1) + '"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="rId' + (file + 1) + '"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="' + emu(w) + '" cy="' + emu(h) + '"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor>';
  const drawingOf = (sheet, widths) => {
    if (sheet.exact) widths = sheet.widths;
    const across = sheet.exact ? widths : widths.map(w => (w * 7 + 5) * 0.75), total = across.reduce((a, b) => a + b, 0), used = [];
    const marks = sheet.pictures.map((p, i) => {
      const { image } = p, key = image.bytes.length + ':' + crc32(image.bytes);
      if (!names.has(key)) { const name = 'image' + (media.length + 1) + (image.mime === 'image/jpeg' ? '.jpg' : '.png'); media.push(['xl/media/' + name, image.bytes]); names.set(key, name); }
      if (!used.includes(names.get(key))) used.push(names.get(key));
      if (sheet.exact) return pictureAt(p.col, p.dx, p.row, p.dy, p.w, p.h, i, used.indexOf(names.get(key)));
      const start = p.col == null ? 0 : across.slice(0, p.col).reduce((a, b) => a + b, 0), room = p.col == null ? total : across.slice(p.col, p.last + 1).reduce((a, b) => a + b, 0);
      const high = (sheet.rows[p.row]?.high || 300) - 6 - (p.below ? 15 : 0), scale = Math.min(1, (room - 4) / (image.x1 - image.x0), high / (image.y1 - image.y0));
      const w = (image.x1 - image.x0) * scale, h = (image.y1 - image.y0) * scale;
      let x = start + (p.col == null ? Math.max(2, Math.min(total - w - 2, p.at * total)) : (room - w) / 2), col = 0;
      while (col < across.length - 1 && x >= across[col]) x -= across[col++];
      return pictureAt(col, x, p.row, p.below ? 18 : 3, w, h, i, used.indexOf(names.get(key)));
    }).join('');
    return { xml: XML + '<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" ' + DRAWN + ' xmlns:r="' + REL + '">' + marks + '</xdr:wsDr>', used };
  };
  const exactSheet = sheet => {
    if (sheet.pictures.length) drawings.push([sheets.indexOf(sheet) + 1, drawingOf(sheet)]);
    const { paper, widths, heights } = sheet;
    const rows = sheet.rows.map((row, r) => '<row r="' + (r + 1) + '" ht="' + heights[r].toFixed(2) + '" customHeight="1">' + row.map((cell, c) => {
      if (!cell) return '';
      const at = '<c r="' + columnName(c) + (r + 1) + '" s="' + exactStyle(cell) + '"';
      return cell.number != null ? at + '><v>' + cell.number + '</v></c>' : cell.raw ? at + ' t="inlineStr"><is>' + wordsOf(cell) + '</is></c>' : at + '/>';
    }).join('') + '</row>').join('');
    const inch = points => Math.max(0.1, Math.min(1.5, points / 72)).toFixed(2), sizes = [[595, 842, 9], [842, 1191, 8], [612, 792, 1], [612, 1008, 5], [420, 595, 11]];
    const low = Math.min(paper.width, paper.height), tall = Math.max(paper.width, paper.height), size = sizes.find(([w, h]) => Math.abs(w - low) < 6 && Math.abs(h - tall) < 6)?.[2] || 9;
    const bottom = Math.min(paper.bottom, 36), breaks = sheet.breaks || [];
    let fit = '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>', setup = 'fitToWidth="1" fitToHeight="' + sheet.pages + '"/>'; // never more printed pages than the PDF has
    if (breaks.length) { // every page of the PDF is printed on a page of its own; Excel follows such breaks only with a fixed scale
      const total = list => list.reduce((n, v) => n + v, 0), ends = [0, ...breaks, heights.length], highest = Math.max(...ends.slice(1).map((end, k) => total(heights.slice(ends[k], end))));
      const across = paper.width - 72 * (+inch(paper.left) + +inch(paper.right)), down = paper.height - 72 * (+inch(paper.top) + +inch(bottom));
      fit = ''; setup = 'scale="' + Math.max(10, Math.min(100, Math.floor(97 * Math.min(across / (total(widths) * 1.08), down / highest)))) + '"/><rowBreaks count="' + breaks.length + '" manualBreakCount="' + breaks.length + '">' + breaks.map(r => '<brk id="' + r + '" max="16383" man="1"/>').join('') + '</rowBreaks>'; // 1.08: Excel prints columns wider than it says
    }
    return XML + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="' + REL + '">' + fit + '<sheetViews><sheetView showGridLines="0" workbookViewId="0"/></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols>' + widths.map((w, i) => '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + Math.min(255, w * 96 / 72 / 7).toFixed(3) + '" customWidth="1"/>').join('') + '</cols><sheetData>' + rows + '</sheetData>'
      + (sheet.merges.length ? '<mergeCells count="' + sheet.merges.length + '">' + sheet.merges.map(([a, b, c, d]) => '<mergeCell ref="' + columnName(b) + (a + 1) + ':' + columnName(d) + (c + 1) + '"/>').join('') + '</mergeCells>' : '')
      + '<pageMargins left="' + inch(paper.left) + '" right="' + inch(paper.right) + '" top="' + inch(paper.top) + '" bottom="' + inch(bottom) + '" header="0.1" footer="0.1"/><pageSetup paperSize="' + size + '" orientation="' + (paper.width > paper.height ? 'landscape' : 'portrait') + '" ' + setup
      + (sheet.pictures.length ? '<drawing r:id="rId1"/>' : '') + '</worksheet>';
  };
  const parts = sheets.map(sheet => {
    if (sheet.exact) return exactSheet(sheet);
    const wide = Math.max(1, ...sheet.rows.map(r => r.length));
    const widths = Array.from({ length: wide }, (_, c) => {
      const longest = Math.max(0, ...sheet.rows.map(r => r[c] && (!r[c].loose || r[c].number != null) ? Math.max(...(r[c].raw || '').split('\n').map(s => s.length)) : 0));
      return Math.min(60, Math.max(9, Math.min(longest * 1.15 + 2, Math.max(sheet.widths[c] || 0, 14, r1(longest)))));
    });
    if (sheet.pictures?.length) drawings.push([sheets.indexOf(sheet) + 1, drawingOf(sheet, widths)]);
    let tall = 0;
    const rows = sheet.rows.map((row, r) => {
      const cells = row.map((cell, c) => {
        if (!cell) return '';
        const at = columnName(c) + (r + 1), s = ' s="' + styleOf(cell) + '"';
        if (cell.number != null) return '<c r="' + at + '"' + s + '><v>' + cell.number + '</v></c>';
        return cell.text ? '<c r="' + at + '"' + s + ' t="inlineStr"><is><t xml:space="preserve">' + esc(cell.text.slice(0, 32000)) + '</t></is></c>' : '<c r="' + at + '"' + s + '/>';
      }).join('');
      const lines = Math.max(1, ...row.map((cell, c) => !cell || cell.loose ? 1 : (cell.raw || '').split('\n').reduce((n, s) => n + Math.max(1, Math.ceil(s.length * 1.05 / widths[c])), 0)));
      const high = Math.max(row.high || 0, lines > 1 ? Math.min(400, lines * 15) : 0);
      tall += high || 15;
      return cells || high ? '<row r="' + (r + 1) + '"' + (high ? ' ht="' + high.toFixed(1) + '" customHeight="1"' : '') + '>' + cells + '</row>' : '';
    }).join('');
    // Printed one page wide, and on no more pages than the PDF has, unless the words would become too small to read.
    const total = widths.reduce((a, b) => a + b, 0), turned = total > 105 || sheet.paper && sheet.paper.width > sheet.paper.height, [w, h] = turned ? [784, 523] : [537, 770];
    const fits = sheet.pages && tall * 0.5 <= h * sheet.pages && total * 5.25 * 0.4 <= w ? sheet.pages : 0;
    return XML + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="' + REL + '"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetFormatPr defaultRowHeight="15"/><cols>' + widths.map((w, i) => '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w.toFixed(1) + '" customWidth="1"/>').join('') + '</cols><sheetData>' + rows + '</sheetData>'
      + (sheet.merges.length ? '<mergeCells count="' + sheet.merges.length + '">' + sheet.merges.map(([a, b, c, d]) => '<mergeCell ref="' + columnName(b) + (a + 1) + ':' + columnName(d) + (c + 1) + '"/>').join('') + '</mergeCells>' : '')
      + '<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/><pageSetup paperSize="' + (sheet.paper && Math.abs(Math.min(sheet.paper.width, sheet.paper.height) - 612) < 6 ? 1 : 9) + '" orientation="' + (turned ? 'landscape' : 'portrait') + '" fitToWidth="1" fitToHeight="' + fits + '"/>'
      + (sheet.pictures?.length ? '<drawing r:id="rId1"/>' : '') + '</worksheet>';
  });
  // The heading row of a long list is printed again on every page.
  const repeated = sheets.map((s, i) => s.head >= 0 && s.rows.length > 30 ? '<definedName name="_xlnm.Print_Titles" localSheetId="' + i + '">\'' + esc(s.name) + '\'!$' + (s.head + 1) + ':$' + (s.head + 1) + '</definedName>' : '').join('');
  const titles = repeated ? '<definedNames>' + repeated + '</definedNames>' : '';
  const styles = XML + '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' + (formats.length ? '<numFmts count="' + formats.length + '">' + formats.map((f, i) => '<numFmt numFmtId="' + (164 + i) + '" formatCode="' + esc(f) + '"/>').join('') + '</numFmts>' : '')
    + '<fonts count="' + fonts.length + '">' + fonts.join('') + '</fonts><fills count="' + fills.length + '">' + fills.join('') + '</fills><borders count="' + borders.length + '">' + borders.join('') + '</borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="' + xfs.length + '">' + xfs.join('') + '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
  const kind = (part, name) => '<Override PartName="' + part + '" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.' + name + '+xml"/>';
  return zip([
    ['[Content_Types].xml', XML + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' + (media.length ? '<Default Extension="png" ContentType="image/png"/><Default Extension="jpg" ContentType="image/jpeg"/>' : '') + drawings.map(([n]) => '<Override PartName="/xl/drawings/drawing' + n + '.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>').join('') + kind('/xl/workbook.xml', 'sheet.main') + kind('/xl/styles.xml', 'styles') + parts.map((_, i) => kind('/xl/worksheets/sheet' + (i + 1) + '.xml', 'worksheet')).join('')
      + '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>'],
    ['_rels/.rels', rootRels('xl/workbook.xml')],
    ['xl/workbook.xml', XML + '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="' + REL + '"><sheets>' + sheets.map((s, i) => '<sheet name="' + esc(s.name) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>').join('') + '</sheets>' + titles + '</workbook>'],
    ['xl/_rels/workbook.xml.rels', relsXml([...sheets.map((_, i) => ({ id: 'rId' + (i + 1), type: 'worksheet', target: 'worksheets/sheet' + (i + 1) + '.xml' })), { id: 'rId' + (sheets.length + 1), type: 'styles', target: 'styles.xml' }])],
    ['xl/styles.xml', styles], ...parts.map((p, i) => ['xl/worksheets/sheet' + (i + 1) + '.xml', p]), ...media,
    ...drawings.flatMap(([n, d]) => [['xl/worksheets/_rels/sheet' + n + '.xml.rels', relsXml([{ id: 'rId1', type: 'drawing', target: '../drawings/drawing' + n + '.xml' }])], ['xl/drawings/drawing' + n + '.xml', d.xml], ['xl/drawings/_rels/drawing' + n + '.xml.rels', relsXml(d.used.map((name, i) => ({ id: 'rId' + (i + 1), type: 'image', target: '../media/' + name })))]]), ...props(title)
  ], 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
}
const r1 = n => Math.min(32, n * 1.15 + 2);

/* ---------- CSV ---------- */
export function makeCsv(sheets) {
  const cell = c => {
    if (!c) return '';
    let s = (c.raw ?? c.text ?? '').replace(/\n/g, ' ');
    if (c.number != null && !/[dmy]/.test(c.format)) s = String(c.format.includes('%') ? c.raw.trim() : c.number); // plain numbers, no thousands commas
    else if (/^[=+\-@\t]/.test(s) && !/^[+-]?[\d\s().-]+$/.test(s)) s = "'" + s; // never let a spreadsheet run text as a formula
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  // The first mark tells Excel the file holds all kinds of letters.
  return new Blob(['\uFEFF' + sheets.map(s => s.rows.filter(row => row.length || !row.high).map(row => row.map(cell).join(',')).join('\r\n')).join('\r\n\r\n') + '\r\n'], { type: 'text/csv;charset=utf-8' });
}

/* ---------- quick look on the finish page ---------- */
const node = (tag, text, ...kids) => { const made = document.createElement(tag); if (text) made.textContent = text; made.append(...kids); return made; };
/** The sheets as simple tables; very long lists show their start. */
export function quickSheets(sheets) {
  const box = document.createDocumentFragment();
  for (const sheet of sheets.filter(s => s.rows.length).slice(0, 20)) {
    const table = node('table'), wide = Math.min(20, Math.max(1, ...sheet.rows.map(r => r.length)));
    for (const cells of sheet.rows.filter(r => r.length || !r.high).slice(0, 300)) {
      const row = node('tr');
      for (let c = 0; c < wide; c++) { const cell = cells[c], made = node('td', cell ? cell.raw ?? cell.text ?? '' : ''); if (cell?.number != null) made.className = 'num'; row.append(made); }
      table.append(row);
    }
    box.append(node('h3', sheet.name), table);
  }
  return box;
}
/** True when a page holds right-to-left writing. */
export function hasArabic({ pages }) {
  const any = b => b.type === 'para' ? b.runs.some(r => r.text && hasRtl(r.text)) : b.type === 'table' ? b.cells.some(c => hasRtl(c.text || '')) : b.type === 'columns' && b.columns.some(c => c.blocks.some(any));
  return pages.some(p => p.blocks.some(any));
}
