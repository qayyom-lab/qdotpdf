// Excel to PDF: pictures, shapes, text boxes and charts that stand on a sheet.
import { attr, kid, kids, numAttr, onAttr, relAttr, relations, tinted, val, toHsl, fromHsl, rgbOf, hexOf } from './xlsx-open.js?v=stage-1-61d';
import { cleanText, formatValue, general } from './xlsx-format.js?v=stage-1-61d';
import { hasRtl, isRtlLine, lineHeight, loadFonts, measure, face, readable } from './xlsx-pen.js?v=stage-1-61d';

const EMU = 12700;
const box = (x, y, w, h) => [['M', x, y], ['L', x + w, y], ['L', x + w, y + h], ['L', x, y + h], ['Z']];
const K = .5523;
const oval = (x, y, w, h) => { const a = w / 2, b = h / 2, cx = x + a, cy = y + b; return [['M', cx + a, cy], ['C', cx + a, cy + b * K, cx + a * K, cy + b, cx, cy + b], ['C', cx - a * K, cy + b, cx - a, cy + b * K, cx - a, cy], ['C', cx - a, cy - b * K, cx - a * K, cy - b, cx, cy - b], ['C', cx + a * K, cy - b, cx + a, cy - b * K, cx + a, cy], ['Z']]; };
const rounded = (x, y, w, h, r) => { const k = r * (1 - K); return [['M', x + r, y], ['L', x + w - r, y], ['C', x + w - k, y, x + w, y + k, x + w, y + r], ['L', x + w, y + h - r], ['C', x + w, y + h - k, x + w - k, y + h, x + w - r, y + h], ['L', x + r, y + h], ['C', x + k, y + h, x, y + h - k, x, y + h - r], ['L', x, y + r], ['C', x, y + k, x + k, y, x + r, y], ['Z']]; };

/* ---------- Colors and lines ---------- */
const SCHEME = { tx1: 'dk1', bg1: 'lt1', tx2: 'dk2', bg2: 'lt2' };
const PRESET = { black: '000000', white: 'FFFFFF', red: 'FF0000', green: '008000', blue: '0000FF', yellow: 'FFFF00', gray: '808080', grey: '808080', orange: 'FFA500', lightGray: 'D3D3D3', darkGray: 'A9A9A9' };
/** The first color in a node: { hex, alpha }. */
function colorOf(node, theme, own) {
  for (const c of kids(node)) {
    let hex = null;
    if (c.localName === 'srgbClr') hex = attr(c, 'val');
    else if (c.localName === 'sysClr') hex = attr(c, 'lastClr') || (/window$/i.test(attr(c, 'val')) ? 'FFFFFF' : '000000');
    else if (c.localName === 'schemeClr') { const name = attr(c, 'val'); hex = name === 'phClr' ? own || '000000' : theme.colors[SCHEME[name] || name]; }
    else if (c.localName === 'prstClr') hex = PRESET[attr(c, 'val')] || '000000';
    else if (c.localName === 'scrgbClr') hex = hexOf(['r', 'g', 'b'].map(k => 255 * Math.max(0, numAttr(c, k, 0) / 1e5) ** (1 / 2.2)));
    if (!hex) continue;
    let alpha = 1, hsl = toHsl(rgbOf(hex));
    for (const m of kids(c)) {
      const v = numAttr(m, 'val', 0) / 1e5;
      if (m.localName === 'alpha') alpha = v; else if (m.localName === 'lumMod') hsl[2] *= v; else if (m.localName === 'lumOff') hsl[2] += v; else if (m.localName === 'satMod') hsl[1] = Math.min(1, hsl[1] * v);
      else if (m.localName === 'shade') { hsl = toHsl(rgbOf(hexOf(fromHsl(hsl))).map(x => x * v ** .45)); } else if (m.localName === 'tint') hsl = toHsl(rgbOf(hexOf(fromHsl(hsl))).map(x => 255 - (255 - x) * v));
    }
    hsl[2] = Math.max(0, Math.min(1, hsl[2]));
    return { hex: hexOf(fromHsl(hsl)), alpha };
  }
  return null;
}
/** null: nothing said; { none: true }; { hex, alpha }; { stops, angle } */
function fillOf(node, theme, own) {
  for (const n of kids(node)) {
    if (n.localName === 'noFill') return { none: true };
    if (n.localName === 'solidFill') return colorOf(n, theme, own);
    if (n.localName === 'gradFill') { const stops = kids(kid(n, 'gsLst'), 'gs').map(g => ({ at: numAttr(g, 'pos', 0) / 1e5, ...colorOf(g, theme, own) })).filter(s => s.hex); return stops.length ? { stops: stops.map(s => [s.at, s.hex]), alpha: Math.min(...stops.map(s => s.alpha)), angle: numAttr(kid(n, 'lin'), 'ang', 5400000) / 60000, round: !!kid(n, 'path'), hex: stops[0].hex } : null; }
    if (n.localName === 'pattFill') return colorOf(kid(n, 'fgClr'), theme, own);
    if (n.localName === 'blipFill' || n.localName === 'grpFill') return null;
  }
  return null;
}
const DASH = { dash: [4, 3], sysDash: [3, 1], dashDot: [4, 3, 1, 3], lgDash: [8, 3], lgDashDot: [8, 3, 1, 3], sysDot: [1, 1], dot: [1, 3], sysDashDot: [3, 1, 1, 1], lgDashDotDot: [8, 3, 1, 3, 1, 3], sysDashDotDot: [3, 1, 1, 1, 1, 1] };
function lineOf(node, theme, own, width = .75) {
  if (!node) return null;
  const f = fillOf(node, theme, own), w = numAttr(node, 'w', null), dash = val(node, 'prstDash');
  return { ...(f || {}), said: !!f, width: w === null ? width : w / EMU, dash: DASH[dash] || null, head: val(node, 'headEnd', 'type'), tail: val(node, 'tailEnd', 'type') };
}

/* ---------- Reading ---------- */
async function pictureOf(zip, target, sheet) {
  const bytes = target && await zip.read(target).catch(() => null); if (!bytes?.length) return null;
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return { kind: 'jpg', bytes };
  if (bytes[0] === 0x89 && bytes[1] === 0x50) return { kind: 'png', bytes };
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 200)), type = /^GIF8/.test(head) ? 'image/gif' : /^BM/.test(head) ? 'image/bmp' : /^RIFF....WEBP/s.test(head) ? 'image/webp' : /<svg|<\?xml/.test(head) ? 'image/svg+xml' : '';
  if (!type) { sheet.notes.add('picture'); return null; } // EMF and WMF: Windows drawings that browsers can't read
  try {
    const img = new Image(), url = URL.createObjectURL(new Blob([bytes], { type }));
    await new Promise((done, fail) => { img.onload = done; img.onerror = fail; img.src = url; });
    const canvas = document.createElement('canvas'); canvas.width = Math.min(4000, img.naturalWidth || 600); canvas.height = Math.min(4000, img.naturalHeight || 400); canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height); URL.revokeObjectURL(url);
    const blob = await new Promise(done => canvas.toBlob(done, 'image/png')); return { kind: 'png', bytes: new Uint8Array(await blob.arrayBuffer()) };
  } catch { sheet.notes.add('picture'); return null; }
}
/** Reads single drawings of one part of a file. Also used by Word to PDF, whose text boxes hold whole paragraphs: `words` reads those. */
export function artReader(zip, rels, book, sheet) {
  const images = new Map(), { theme } = book;
  const image = id => { const target = rels.get(id)?.target; if (!images.has(target)) images.set(target, pictureOf(zip, target, sheet)); return images.get(target); };
  const fonts = new Set(), font = f => { for (const o of fonts) if (o.name === f.name && o.size === f.size && !!o.bold === !!f.bold && !!o.italic === !!f.italic && o.color === f.color && o.underline === f.underline) return o; fonts.add(f); return f; };
  async function item(n, words) {
    if (attr(kid(n, 'nvSpPr/cNvPr') || kid(n, 'nvPicPr/cNvPr') || kid(n, 'nvGraphicFramePr/cNvPr') || kid(n, 'nvGrpSpPr/cNvPr') || kid(n, 'nvCxnSpPr/cNvPr'), 'hidden') === '1') return null;
    const pr = kid(n, 'spPr') || kid(n, 'grpSpPr'), xfrm = kid(pr, 'xfrm') || kid(n, 'xfrm'), turn = numAttr(xfrm, 'rot', 0) / 60000, base = { turn, flipX: onAttr(xfrm, 'flipH'), flipY: onAttr(xfrm, 'flipV') };
    const o = kid(xfrm, 'off'), e = kid(xfrm, 'ext'), rect = o && e ? { x: numAttr(o, 'x', 0) / EMU, y: numAttr(o, 'y', 0) / EMU, w: numAttr(e, 'cx', 0) / EMU, h: numAttr(e, 'cy', 0) / EMU } : null;
    if (n.localName === 'pic') {
      const blip = kid(n, 'blipFill/blip'), pic = await image(relAttr(blip, 'embed')); if (!pic) return null;
      const s = kid(n, 'blipFill/srcRect'), side = k => numAttr(s, k, 0) / 1e5, fade = numAttr(kid(blip, 'alphaModFix'), 'amt', 1e5) / 1e5;
      return { ...base, rect, type: 'image', image: pic, crop: s ? { l: side('l'), t: side('t'), r: side('r'), b: side('b') } : null, fade, line: lineOf(kid(pr, 'ln'), theme), round: attr(kid(pr, 'prstGeom'), 'prst') };
    }
    if (n.localName === 'sp' || n.localName === 'cxnSp' || n.localName === 'wsp') {
      const st = kid(n, 'style'), ref = name => { const r = kid(st, name), i = numAttr(r, 'idx', 0); return r && (i || name === 'fontRef') ? { color: colorOf(r, theme)?.hex, i } : null; };
      const lr = ref('lnRef'), fr = ref('fillRef'), tr = ref('fontRef'); let fill = fillOf(pr, theme), line = lineOf(kid(pr, 'ln'), theme, lr?.color, theme.lines?.[(lr?.i || 1) - 1] || .75);
      if (!fill && fr?.color) fill = { hex: fr.color, alpha: 1 };
      const blip = kid(pr, 'blipFill/blip'), pic = blip && await image(relAttr(blip, 'embed'));
      if (!line && lr) line = { hex: lr.color, alpha: 1, width: theme.lines?.[lr.i - 1] || .75 }; else if (line && !line.said && lr) { line.hex = lr.color; line.alpha = 1; }
      const geom = kid(pr, 'prstGeom'), adj = Object.fromEntries(kids(kid(geom, 'avLst'), 'gd').map(g => [attr(g, 'name'), +(attr(g, 'fmla') || '').replace('val ', '')]));
      const custom = kids(kid(pr, 'custGeom/pathLst'), 'path').map(p => ({ w: numAttr(p, 'w', 0), h: numAttr(p, 'h', 0), none: attr(p, 'fill') === 'none', list: kids(p).map(c => ({ op: c.localName, p: c.localName === 'arcTo' ? ['wR', 'hR', 'stAng', 'swAng'].map(k => numAttr(c, k, 0)) : kids(c, 'pt').flatMap(q => [numAttr(q, 'x', 0), numAttr(q, 'y', 0)]) })) }));
      return { ...base, rect, type: 'shape', geom: attr(geom, 'prst') || 'rect', adj, custom, fill, line, picture: pic || null, text: bodyText(kid(n, 'txBody'), theme, tr?.color, font), ...(words && kid(n, 'txbx/txbxContent') ? await boxed(n, words, tr?.color) : {}) };
    }
    if (n.localName === 'graphicFrame') {
      const data = kid(n, 'graphic/graphicData'), c = kids(data, 'chart')[0], rel = c && rels.get(relAttr(c, 'id'));
      if (rel?.type === 'chart') { const chart = await readChart(zip, rel.target, book, sheet, font); return chart && { ...base, rect, type: 'chart', chart }; }
      sheet.notes.add('chart'); return { ...base, rect, type: 'empty' };
    }
    if (n.localName === 'grpSp' || n.localName === 'wgp' || n.localName === 'wpc') {
      const co = kid(xfrm, 'chOff'), ce = kid(xfrm, 'chExt'), inner = { x: numAttr(co, 'x', 0) / EMU, y: numAttr(co, 'y', 0) / EMU, w: numAttr(ce, 'cx', 0) / EMU, h: numAttr(ce, 'cy', 0) / EMU }, parts = [];
      for (const child of kids(n)) if (['sp', 'pic', 'cxnSp', 'grpSp', 'graphicFrame', 'wsp'].includes(child.localName)) { const it = await item(child, words); if (it?.rect) parts.push(it); }
      return { ...base, rect, type: 'group', inner, parts };
    }
    return null;
  }
  /** A text box of a Word file: its paragraphs, and where they stand in the shape. */
  async function boxed(n, words, tone) {
    const pr = kid(n, 'bodyPr'), inset = (k, d) => numAttr(pr, k, d) / EMU;
    return { box: { blocks: await words(kid(n, 'txbx/txbxContent'), tone), anchor: attr(pr, 'anchor') || 't', l: inset('lIns', 91440), r: inset('rIns', 91440), t: inset('tIns', 45720), b: inset('bIns', 45720), turn: attr(pr, 'vert'), grow: !!kid(pr, 'spAutoFit'), wrap: attr(pr, 'wrap') !== 'none' } };
  }
  const chart = async id => { const rel = rels.get(id); if (!rel || rel.type !== 'chart') { sheet.notes.add('chart'); return null; } const c = await readChart(zip, rel.target, book, sheet, font); return c && { type: 'chart', chart: c }; };
  return { item, image, chart, fonts: () => [...fonts] };
}
export async function readDrawing(zip, part, book, sheet) {
  const root = await zip.xml(part), rels = await relations(zip, part), out = [], { item, fonts } = artReader(zip, rels, book, sheet);
  const spot = n => ({ c: numAttr(kid(n, 'col'), 'x', +kid(n, 'col')?.textContent || 0) + 1, dx: (+kid(n, 'colOff')?.textContent || 0) / EMU, r: (+kid(n, 'row')?.textContent || 0) + 1, dy: (+kid(n, 'rowOff')?.textContent || 0) / EMU });
  for (const a of kids(root)) {
    const body = kids(a).find(n => ['sp', 'pic', 'cxnSp', 'grpSp', 'graphicFrame'].includes(n.localName));
    if (!body) { if (/Anchor$/.test(a.localName) && kids(a).some(n => n.localName === 'contentPart')) sheet.notes.add('drawing'); continue; }
    if (kid(a, 'clientData') && attr(kid(a, 'clientData'), 'fPrintsWithSheet') === '0') continue;
    const it = await item(body).catch(error => { console.info('A drawing was left out: ' + error.message); sheet.notes.add('drawing'); return null; }); if (!it) continue;
    const ext = kid(a, 'ext'), from = kid(a, 'from'), to = kid(a, 'to'), pos = kid(a, 'pos');
    it.from = from ? spot(from) : { r: 1, c: 1, dx: 0, dy: 0 }; if (to && attr(a, 'editAs') !== 'absolute') it.to = spot(to); else if (to) it.to = spot(to);
    if (pos) it.pos = { x: numAttr(pos, 'x', 0) / EMU, y: numAttr(pos, 'y', 0) / EMU };
    it.w = ext ? numAttr(ext, 'cx', 0) / EMU : it.rect?.w || 0; it.h = ext ? numAttr(ext, 'cy', 0) / EMU : it.rect?.h || 0;
    out.push(it);
  }
  if (out[0]) out[0].fonts = fonts();
  return out;
}
/** Paragraphs of a text box: { list: [{ align, runs }], anchor, inset } */
function bodyText(node, theme, color, font, defaults = {}) {
  if (!node) return null;
  const pr = kid(node, 'bodyPr'), inset = (k, d) => numAttr(pr, k, d) / EMU, list = [];
  for (const p of kids(node, 'p')) {
    const ppr = kid(p, 'pPr'), base = kid(ppr, 'defRPr'), runs = [], look = r => {
      const from = n => n && { size: numAttr(n, 'sz', null) === null ? undefined : numAttr(n, 'sz') / 100, bold: attr(n, 'b') === null ? undefined : onAttr(n, 'b'), italic: attr(n, 'i') === null ? undefined : onAttr(n, 'i'), underline: attr(n, 'u') && attr(n, 'u') !== 'none' ? 'single' : undefined, strike: attr(n, 'strike') && attr(n, 'strike') !== 'noStrike' ? true : undefined, color: fillOf(n, theme)?.hex, name: val(n, 'latin', 'typeface') || undefined };
      const f = { name: theme.minor, size: 11, color: color || '000000', ...defaults };
      for (const n of [from(base), from(r)]) if (n) for (const [k, v] of Object.entries(n)) if (v !== undefined) f[k] = v;
      if (f.name.startsWith('+')) f.name = f.name.startsWith('+mj') ? theme.major : theme.minor;
      return font(f);
    };
    for (const r of kids(p)) if (r.localName === 'r' || r.localName === 'fld') runs.push({ t: kid(r, 't')?.textContent || '', font: look(kid(r, 'rPr')) }); else if (r.localName === 'br') runs.push({ t: '\n', font: look(kid(r, 'rPr')) });
    list.push({ align: attr(ppr, 'algn') || 'l', runs, font: look(kid(p, 'endParaRPr')), bullet: val(ppr, 'buChar', 'char') });
  }
  return { list, anchor: attr(pr, 'anchor') || 't', wrap: attr(pr, 'wrap') !== 'none', l: inset('lIns', 91440), r: inset('rIns', 91440), t: inset('tIns', 45720), b: inset('bIns', 45720), turn: attr(pr, 'vert') };
}

/* ---------- Drawing pictures and shapes ---------- */
async function paintText(pen, text, x, y, w, h) {
  if (!text?.list.some(p => p.runs.some(r => r.t.trim()))) return;
  let turned = false; if (text.turn === 'vert270' || text.turn === 'vert') { pen.turn(text.turn === 'vert' ? 90 : -90, x + w / 2, y + h / 2); [w, h] = [h, w]; x = -w / 2; y = -h / 2; turned = true; }
  const room = Math.max(4, w - text.l - text.r), lines = [];
  for (const p of text.list) {
    let line = [], lw = 0; const end = () => { lines.push({ runs: line, w: lw, align: p.align, h: line.length ? Math.max(...line.map(r => lineHeight(r.font))) : lineHeight(p.font) }); line = []; lw = 0; }, add = (t, f, tw) => { const last = line[line.length - 1]; if (last?.font === f) last.t += t; else line.push({ t, font: f }); lw += tw; };
    if (p.bullet) add(p.bullet + ' ', p.font, measure(p.bullet + ' ', p.font));
    for (const r of p.runs) for (const word of readable(r.t, r.font.name).match(/\n| +|[^\s]+/g) || []) { if (word === '\n') { end(); continue; } const tw = measure(word, r.font); if (text.wrap && lw + tw > room + .5 && lw > 0 && word.trim()) { const last = line[line.length - 1]; if (/^ +$/.test(last.t)) { lw -= measure(last.t, last.font); line.pop(); } end(); } add(word, r.font, tw); }
    end();
  }
  const all = lines.reduce((a, l) => a + l.h, 0); let top = text.anchor === 'ctr' ? y + text.t + (h - text.t - text.b - all) / 2 : text.anchor === 'b' ? y + h - text.b - all : y + text.t;
  for (const l of lines) {
    if (l.runs.length) {
      const main = l.runs.reduce((a, b) => b.font.size > a.font.size ? b : a).font, whole = l.runs.map(r => r.t).join(''), rtl = hasRtl(whole) && isRtlLine(whole), base = top + face(main).main.up * main.size; let cx = l.align === 'ctr' ? x + text.l + (room - l.w) / 2 : l.align === 'r' ? x + text.l + room - l.w : x + text.l;
      for (const r of rtl ? l.runs.slice().reverse() : l.runs) { const from = cx; cx += await pen.text(r.t, r.font, cx, base, { color: r.font.color || '000000', base: rtl || undefined }); if (r.font.underline) pen.rect(from, base + r.font.size * .12, cx - from, r.font.size * .055, r.font.color || '000000'); if (r.font.strike) pen.rect(from, base - r.font.size * .27, cx - from, r.font.size * .055, r.font.color || '000000'); }
    }
    top += l.h;
  }
  if (turned) pen.pop();
}
function outline(d, x, y, w, h) {
  const s = Math.min(w, h), a = (name, other) => (d.adj[name] ?? other) / 1e5, poly = pts => pts.map(([px, py], i) => [i ? 'L' : 'M', x + px * w, y + py * h]).concat([['Z']]);
  switch (d.geom) {
    case 'rect': case 'flowChartProcess': case 'actionButtonBlank': return box(x, y, w, h);
    case 'roundRect': case 'flowChartAlternateProcess': case 'wedgeRoundRectCallout': return rounded(x, y, w, h, Math.min(.5, a('adj', 16667)) * s); case 'flowChartTerminator': return rounded(x, y, w, h, s / 2);
    case 'ellipse': case 'flowChartConnector': return oval(x, y, w, h);
    case 'triangle': case 'flowChartExtract': return poly([[a('adj', 5e4), 0], [1, 1], [0, 1]]); case 'rtTriangle': return poly([[0, 0], [1, 1], [0, 1]]); case 'diamond': case 'flowChartDecision': return poly([[.5, 0], [1, .5], [.5, 1], [0, .5]]);
    case 'line': case 'straightConnector1': return [['M', x, y], ['L', x + w, y + h]];
    case 'bentConnector3': { const k = a('adj1', 5e4) * w; return [['M', x, y], ['L', x + k, y], ['L', x + k, y + h], ['L', x + w, y + h]]; } case 'curvedConnector3': return [['M', x, y], ['C', x + w / 2, y, x + w / 2, y + h, x + w, y + h]];
    case 'rightArrow': { const t = (1 - a('adj1', 5e4)) / 2, k = 1 - a('adj2', 5e4) * s / w; return poly([[0, t], [k, t], [k, 0], [1, .5], [k, 1], [k, 1 - t], [0, 1 - t]]); } case 'leftArrow': { const t = (1 - a('adj1', 5e4)) / 2, k = a('adj2', 5e4) * s / w; return poly([[1, t], [k, t], [k, 0], [0, .5], [k, 1], [k, 1 - t], [1, 1 - t]]); }
    case 'downArrow': { const t = (1 - a('adj1', 5e4)) / 2, k = 1 - a('adj2', 5e4) * s / h; return poly([[t, 0], [1 - t, 0], [1 - t, k], [1, k], [.5, 1], [0, k], [t, k]]); } case 'upArrow': { const t = (1 - a('adj1', 5e4)) / 2, k = a('adj2', 5e4) * s / h; return poly([[t, 1], [1 - t, 1], [1 - t, k], [1, k], [.5, 0], [0, k], [t, k]]); }
    case 'homePlate': { const k = 1 - a('adj', 5e4) * s / w; return poly([[0, 0], [k, 0], [1, .5], [k, 1], [0, 1]]); } case 'chevron': { const k = a('adj', 5e4) * s / w; return poly([[0, 0], [1 - k, 0], [1, .5], [1 - k, 1], [0, 1], [k, .5]]); }
    case 'parallelogram': { const k = a('adj', 25000) * s / w; return poly([[k, 0], [1, 0], [1 - k, 1], [0, 1]]); } case 'hexagon': { const k = a('adj', 25000) * s / w; return poly([[k, 0], [1 - k, 0], [1, .5], [1 - k, 1], [k, 1], [0, .5]]); } case 'octagon': { const k = a('adj', 29289) * s, p = k / w, q = k / h; return poly([[p, 0], [1 - p, 0], [1, q], [1, 1 - q], [1 - p, 1], [p, 1], [0, 1 - q], [0, q]]); }
    case 'star5': return poly([...Array(10)].map((_, i) => { const t = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? .19 : .5; return [.5 + r * Math.cos(t) * 1.05, .53 + r * Math.sin(t) * 1.06]; }));
    case 'mathPlus': case 'plus': { const k = d.geom === 'plus' ? a('adj', 25000) : .38, p = k * s / w, q = k * s / h; return poly([[p, 0], [1 - p, 0], [1 - p, q], [1, q], [1, 1 - q], [1 - p, 1 - q], [1 - p, 1], [p, 1], [p, 1 - q], [0, 1 - q], [0, q], [p, q]]); }
    case 'snip1Rect': { const k = a('adj', 16667) * s; return poly([[0, 0], [1 - k / w, 0], [1, k / h], [1, 1], [0, 1]]); }
  }
  return box(x, y, w, h);
}
/** Where a shape keeps its words, as parts of its width and height from the left, top, right and bottom. */
function inside(d, w, h) {
  const s = Math.min(w, h), a = (name, other) => (d.adj[name] ?? other) / 1e5, both = (x, y = x) => [x, y, x, y]; if (d.custom.length || !(s > 0)) return both(0);
  switch (d.geom) {
    case 'roundRect': case 'flowChartAlternateProcess': { const k = Math.min(.5, a('adj', 16667)) * s * .29289; return both(k / w, k / h); }
    case 'ellipse': case 'flowChartConnector': return both(.14645);
    case 'diamond': case 'flowChartDecision': return both(.25);
    case 'triangle': { const k = a('adj', 5e4); return [k / 2, .5, 1 - (k / 2 + .5), 0]; }
    case 'flowChartExtract': return [.25, .5, .25, 0]; case 'rtTriangle': return [1 / 12, 7 / 12, 5 / 12, 1 / 12];
    case 'hexagon': { const k = a('adj', 25000), q = -.25 * w / s, wide = k + q > 0, q6 = (k + (wide ? q : 0)) / q; return both(((wide ? 4 : 2) - q6 * (wide ? 3 : 2)) / 24); }
    case 'octagon': { const k = a('adj', 29289) * s / 2; return both(k / w, k / h); }
    case 'plus': return both(0, a('adj', 25000) * s / h);
    case 'rightArrow': case 'leftArrow': { const t = (1 - a('adj1', 5e4)) / 2, tip = a('adj2', 5e4) * s / w * 2 * t; return d.geom === 'rightArrow' ? [0, t, tip, t] : [tip, t, 0, t]; }
    case 'downArrow': case 'upArrow': { const t = (1 - a('adj1', 5e4)) / 2, tip = a('adj2', 5e4) * s / h * 2 * t; return d.geom === 'downArrow' ? [t, 0, t, tip] : [t, tip, t, 0]; }
    case 'homePlate': return [0, 0, a('adj', 5e4) * s / w / 2, 0]; case 'chevron': return both(a('adj', 5e4) * s / w, 0);
  }
  return both(0);
}
const isOpen = d => /^(line|straightConnector1|bentConnector\d|curvedConnector\d)$/.test(d.geom) && !d.custom.length;
export async function drawArt(pen, d, x, y, w, h, s) {
  if (d.type === 'chart') { await drawChart(pen, d.chart, x, y, w, h, s); return; }
  if (d.type === 'empty') { pen.path(box(x, y, w, h), { stroke: 'BFBFBF', width: .75, dash: [4, 3] }); return; }
  if (d.type === 'image') { await pen.image(d.image, x, y, w, h, { crop: d.crop, turn: d.turn, flipX: d.flipX, flipY: d.flipY, fade: d.fade }); if (d.line?.hex && d.line.said && !d.line.none) pen.path(box(x, y, w, h), { stroke: d.line.hex, width: d.line.width, dash: d.line.dash?.map(v => v * d.line.width) }); return; }
  let popped = 0;
  if (d.turn || d.flipX && d.type === 'group') { pen.turn(d.turn, x + w / 2, y + h / 2); x = -w / 2; y = -h / 2; popped++; }
  if (d.type === 'group') { const kx = w / (d.inner.w || w || 1), ky = h / (d.inner.h || h || 1); for (const p of d.parts) await drawArt(pen, p, x + (p.rect.x - d.inner.x) * kx, y + (p.rect.y - d.inner.y) * ky, p.rect.w * kx, p.rect.h * ky, s); while (popped--) pen.pop(); return; }
  const lists = d.custom.length ? d.custom.map(p => { const kx = w / (p.w || w * EMU || 1), ky = h / (p.h || h * EMU || 1); let px = 0, py = 0; const out = [];
    for (const { op, p: q } of p.list) { const P = q.map((v, i) => i % 2 ? y + v * ky : x + v * kx); if (op === 'moveTo') { out.push(['M', ...P]); [px, py] = P; } else if (op === 'lnTo') { out.push(['L', ...P]); [px, py] = P; } else if (op === 'cubicBezTo') { out.push(['C', ...P]); [px, py] = P.slice(4); } else if (op === 'quadBezTo') { const [a, b, c, e] = P; out.push(['C', px + (a - px) * 2 / 3, py + (b - py) * 2 / 3, c + (a - c) * 2 / 3, e + (b - e) * 2 / 3, c, e]); px = c; py = e; } else if (op === 'close') out.push(['Z']);
      else if (op === 'arcTo') { const [rw, rh, st, sw] = [q[0] * kx, q[1] * ky, q[2] / 60000 * Math.PI / 180, q[3] / 60000 * Math.PI / 180], cx = px - rw * Math.cos(st), cy = py - rh * Math.sin(st), n = Math.max(2, Math.ceil(Math.abs(sw) / .2)); for (let i = 1; i <= n; i++) { px = cx + rw * Math.cos(st + sw * i / n); py = cy + rh * Math.sin(st + sw * i / n); out.push(['L', px, py]); } } }
    return { list: out, none: p.none }; }) : [{ list: outline(d, x, y, w, h), none: isOpen(d) }];
  const flip = list => d.flipX || d.flipY ? list.map(([op, ...p]) => [op, ...p.map((v, i) => i % 2 ? d.flipY ? 2 * y + h - v : v : d.flipX ? 2 * x + w - v : v)]) : list;
  for (const { list: raw, none } of lists) {
    const list = flip(raw);
    if (d.picture) await pen.image(d.picture, x, y, w, h);
    else if (d.fill && !d.fill.none && !none) { const clear = d.fill.alpha < 1; if (clear) { pen.push(); pen.fade(d.fill.alpha); } if (d.fill.stops) pen.gradient(list, x, y, w, h, d.fill.stops, d.fill.angle, d.fill.round); else pen.path(list, { fill: d.fill.hex }); if (clear) pen.pop(); }
    if (d.line?.hex && !d.line.none) {
      pen.path(list, { stroke: d.line.hex, width: d.line.width, dash: d.line.dash?.map(v => v * d.line.width) });
      const tip = (a, b) => { const t = Math.atan2(b[1] - a[1], b[0] - a[0]), r = Math.max(4, d.line.width * 3.2); pen.path([['M', b[0], b[1]], ['L', b[0] - r * Math.cos(t - .42), b[1] - r * Math.sin(t - .42)], ['L', b[0] - r * Math.cos(t + .42), b[1] - r * Math.sin(t + .42)], ['Z']], { fill: d.line.hex }); }, pts = list.filter(q => q[0] !== 'Z').map(q => q.slice(-2));
      if (pts.length > 1 && (none || isOpen(d))) { if (d.line.tail && d.line.tail !== 'none') tip(pts[pts.length - 2], pts[pts.length - 1]); if (d.line.head && d.line.head !== 'none') tip(pts[1], pts[0]); }
    }
  }
  if (d.box) { const [l, t, r, b] = inside(d, w, h); await s.paintBox(pen, d.box, x + l * w, y + t * h, w * (1 - l - r), h * (1 - t - b)); } else if (d.text) await paintText(pen, d.text, x, y, w, h);
  while (popped-- > 0) pen.pop();
}
export function drawSpark(pen, k, values, x, y, w, h) {
  const nums = values.map(v => typeof v === 'number' ? v : null), real = nums.filter(v => v !== null); if (!real.length) return;
  x += 3; w -= 6; y += 2.5; h -= 5; const high = Math.max(...real), low = Math.min(...real), last = nums.length - 1, tone = (v, i) => i === last && k.last || i === 0 && k.first || v === high && k.high || v === low && k.low || v < 0 && k.negative || null;
  if (k.type === 'line') { const px = i => x + (last ? i / last : .5) * w, py = v => y + (high === low ? .5 : (high - v) / (high - low)) * h, list = []; let down = false; nums.forEach((v, i) => { if (v === null) { down = false; return; } list.push([down ? 'L' : 'M', px(i), py(v)]); down = true; }); pen.path(list, { stroke: k.color, width: k.weight }); nums.forEach((v, i) => { const c = v !== null && (tone(v, i) || k.markers); if (c) pen.path(oval(px(i) - 1.4, py(v) - 1.4, 2.8, 2.8), { fill: c }); }); return; }
  const step = w / nums.length, top = Math.max(0, high), bottom = Math.min(0, low), zero = k.type === 'stacked' ? y + h / 2 : y + top / (top - bottom || 1) * h;
  nums.forEach((v, i) => { if (!v) return; const size = k.type === 'stacked' ? h * .42 : Math.max(.6, Math.abs(v) / (top - bottom) * h); pen.rect(x + i * step + step * .12, v > 0 ? zero - size : zero, step * .76, size, tone(v, i) || k.color); });
}

/* ---------- Charts ---------- */
const TYPES = { barChart: 'bar', bar3DChart: 'bar', lineChart: 'line', line3DChart: 'line', areaChart: 'area', area3DChart: 'area', pieChart: 'pie', pie3DChart: 'pie', ofPieChart: 'pie', doughnutChart: 'ring', scatterChart: 'xy', bubbleChart: 'xy', radarChart: 'radar' };
async function readChart(zip, part, book, sheet, font) {
  const root = await zip.xml(part), chart = kid(root, 'chart'), plot = kid(chart, 'plotArea'), { theme } = book, rels = await relations(zip, part);
  // The six colors of a chart can come from its own color file.
  const base = kid(root, 'txPr'), size = numAttr(kid(base, 'p/pPr/defRPr'), 'sz', 1000) / 100, tone = fillOf(kid(base, 'p/pPr/defRPr'), theme)?.hex;
  let accents = [1, 2, 3, 4, 5, 6].map(i => theme.colors['accent' + i]); const colors = [...rels.values()].find(r => r.type === 'chartColorStyle'), set = colors && await zip.xml(colors.target).catch(() => null);
  if (set) { const list = kids(set).filter(n => n.localName.endsWith('Clr')).map(n => theme.colors[attr(n, 'val')]).filter(Boolean); if (list.length) accents = list; }
  const accent = i => tinted(accents[i % accents.length], [0, -.4, .4, -.2, .2, -.5][Math.floor(i / accents.length) % 6]);
  const textLook = (node, more = {}) => { const f = { name: theme.minor, size, color: tone || theme.colors.dk1, ...more }; for (const p of [kid(node, 'p/pPr/defRPr'), kid(node, 'p/r/rPr')]) if (p) { if (attr(p, 'sz')) f.size = numAttr(p, 'sz') / 100; if (attr(p, 'b')) f.bold = onAttr(p, 'b'); if (attr(p, 'i')) f.italic = onAttr(p, 'i'); const c = fillOf(p, theme)?.hex; if (c) f.color = c; const n = val(p, 'latin', 'typeface'); if (n && !n.startsWith('+')) f.name = n; } return font(f); };
  const points = node => { const src = node && (kids(node).find(n => /(Ref|Lit)$/.test(n.localName)) || node), cache = src && (/Lit$/.test(src.localName) ? src : kids(src).find(n => /Cache$/.test(n.localName))); if (!src) return null; const multi = cache?.localName === 'multiLvlStrCache', lvls = multi ? kids(cache, 'lvl') : [cache], out = []; lvls.forEach((lvl, k) => { for (const p of kids(lvl, 'pt')) { const i = numAttr(p, 'idx', 0), t = kid(p, 'v')?.textContent ?? ''; if (!k) out[i] = t; else if (multi && t && out[i] !== undefined) out[i] = out[i]; } }); return { list: out, count: numAttr(kid(cache, 'ptCount'), 'val', out.length), code: kid(cache, 'formatCode')?.textContent, ref: kid(src, 'f')?.textContent, text: /^str|^multi/.test(cache?.localName || '') }; };
  const title = (node, more) => { if (!node) return null; const rich = kid(node, 'tx/rich'), ref = kid(node, 'tx/strRef'); const text = rich ? kids(rich, 'p').map(p => kids(p).filter(n => n.localName === 'r' || n.localName === 'fld').map(r => kid(r, 't')?.textContent || '').join('')).join('\n') : ref ? points(kid(node, 'tx'))?.list.join(' ') : null; return { text, font: textLook(rich || kid(node, 'txPr'), more), overlay: onAttr(kid(node, 'overlay'), 'val') }; };
  const labels = (node, back) => { if (!node) return back || null; const on = k => onAttr(kid(node, k), 'val'); if (onAttr(kid(node, 'delete'), 'val')) return null; const l = { value: on('showVal'), percent: on('showPercent'), name: on('showCatName'), series: on('showSerName'), pos: val(node, 'dLblPos'), code: attr(kid(node, 'numFmt'), 'sourceLinked') === '1' ? null : attr(kid(node, 'numFmt'), 'formatCode'), font: textLook(kid(node, 'txPr')), gap: kid(node, 'separator')?.textContent, off: new Set(kids(node, 'dLbl').filter(n => onAttr(kid(n, 'delete'), 'val')).map(n => numAttr(kid(n, 'idx'), 'val'))) }; return l.value || l.percent || l.name || l.series ? l : null; };
  const groups = [], out = { theme, accent, small: textLook(base), title: null, groups, axes: [], legend: null };
  for (const g of kids(plot)) {
    const kind = TYPES[g.localName]; if (!kind) { if (/Chart$/.test(g.localName)) sheet.notes.add('chart'); continue; }
    if (/3DChart|ofPie/.test(g.localName)) sheet.notes.add('chart3d');
    const all = labels(kid(g, 'dLbls')), vary = onAttr(kid(g, 'varyColors'), 'val', kind === 'pie' || kind === 'ring'), style = val(g, 'scatterStyle');
    const group = { kind, flat: val(g, 'barDir') === 'bar', stack: val(g, 'grouping') || 'standard', gap: numAttr(kid(g, 'gapWidth'), 'val', 150), overlap: numAttr(kid(g, 'overlap'), 'val', 0), axes: kids(g, 'axId').map(n => attr(n, 'val')), start: numAttr(kid(g, 'firstSliceAng'), 'val', 0), hole: numAttr(kid(g, 'holeSize'), 'val', 50) / 100, markers: onAttr(kid(g, 'marker'), 'val'), bubble: g.localName === 'bubbleChart', radar: val(g, 'radarStyle'), series: [] };
    for (const s of kids(g, 'ser')) {
      const order = numAttr(kid(s, 'order'), 'val', group.series.length), idx = numAttr(kid(s, 'idx'), 'val', order), pr = kid(s, 'spPr'), tx = kid(s, 'tx'), lineLike = kind === 'line' || kind === 'xy' || kind === 'radar', own = fillOf(pr, theme), line = lineOf(kid(pr, 'ln'), theme, null, lineLike ? 2.25 : .75), mk = kid(s, 'marker');
      const name = points(tx), one = { order, name: name ? name.list.join(' ') || kid(tx, 'v')?.textContent : null, nameRef: name?.ref, cats: points(kid(s, 'cat') || kid(s, 'xVal')), vals: points(kid(s, 'val') || kid(s, 'yVal')), sizes: points(kid(s, 'bubbleSize')), smooth: onAttr(kid(s, 'smooth'), 'val', false), color: own?.hex || (lineLike && line?.hex) || accent(idx), alpha: own?.alpha ?? 1, none: own?.none, stops: own?.stops, angle: own?.angle, line, labels: labels(kid(s, 'dLbls'), all), points: new Map(),
        marker: mk ? { type: val(mk, 'symbol') || 'auto', size: numAttr(kid(mk, 'size'), 'val', 5), fill: fillOf(kid(mk, 'spPr'), theme) } : null, trend: kids(s, 'trendline').length > 0, vary };
      if (kind === 'xy' && style && /^marker|^lineMarker/.test(style) === false && !mk) one.marker = { type: 'none' };
      for (const p of kids(s, 'dPt')) { const f = fillOf(kid(p, 'spPr'), theme); one.points.set(numAttr(kid(p, 'idx'), 'val', 0), { hex: f?.hex, none: f?.none, stops: f?.stops, line: lineOf(kid(p, 'spPr/ln'), theme), out: numAttr(kid(p, 'explosion'), 'val', 0) }); }
      if (one.trend) sheet.notes.add('chartDetail');
      group.series.push(one);
    }
    group.series.sort((a, b) => a.order - b.order); groups.push(group);
  }
  for (const a of kids(plot)) if (/^(cat|val|date|ser)Ax$/.test(a.localName)) out.axes.push({ id: attr(kid(a, 'axId'), 'val'), kind: a.localName, off: onAttr(kid(a, 'delete'), 'val'), side: val(a, 'axPos'), min: numAttr(kid(a, 'scaling/min'), 'val', null), max: numAttr(kid(a, 'scaling/max'), 'val', null), log: numAttr(kid(a, 'scaling/logBase'), 'val', null), back: val(a, 'scaling/orientation') === 'maxMin', step: numAttr(kid(a, 'majorUnit'), 'val', null), code: attr(kid(a, 'numFmt'), 'sourceLinked') === '1' ? null : attr(kid(a, 'numFmt'), 'formatCode'), linked: attr(kid(a, 'numFmt'), 'formatCode'), grid: kid(a, 'majorGridlines') ? lineOf(kid(a, 'majorGridlines/spPr/ln'), theme) || { hex: '868686', width: .75, plain: true } : null, low: val(a, 'tickLblPos') === 'low', line: lineOf(kid(a, 'spPr/ln'), theme), title: title(kid(a, 'title'), { bold: true }), font: textLook(kid(a, 'txPr')), labels: val(a, 'tickLblPos') !== 'none', turn: numAttr(kid(a, 'txPr/bodyPr'), 'rot', null), cross: attr(kid(a, 'crossAx'), 'val'), crosses: val(a, 'crosses'), unit: { hundreds: 100, thousands: 1e3, millions: 1e6, billions: 1e9 }[val(a, 'dispUnits/builtInUnit')] || 1, between: val(a, 'crossBetween') !== 'midCat', tick: kid(a, 'majorTickMark') ? val(a, 'majorTickMark') || 'cross' : 'cross' });
  out.title = onAttr(kid(chart, 'autoTitleDeleted'), 'val') && !kid(chart, 'title') ? null : title(kid(chart, 'title'), { size: size * 1.8, bold: true });
  if (book.slide) { const node = kid(chart, 'title'), rich = kid(node, 'tx/rich'); if (!node && !onAttr(kid(chart, 'autoTitleDeleted'), 'val')) out.title = { text: null, font: textLook(null, { size: size * 1.2, bold: true }) }; else if (rich && !kid(rich, 'p/pPr/defRPr') && !attr(kid(rich, 'p/r/rPr'), 'sz')) { const own = kid(rich, 'p/r/rPr'); out.title.font = textLook(rich, { size: 18, bold: onAttr(own, 'b', false), name: 'Arial' }); } else if (node && !rich && !kid(node, 'tx')) out.title.auto = true; }
  const lg = kid(chart, 'legend'); if (lg) out.legend = { side: val(lg, 'legendPos') || 'r', font: textLook(kid(lg, 'txPr')), hide: new Set(kids(lg, 'legendEntry').filter(n => onAttr(kid(n, 'delete'), 'val')).map(n => numAttr(kid(n, 'idx'), 'val'))) };
  out.fill = fillOf(kid(root, 'spPr'), theme); out.line = lineOf(kid(root, 'spPr/ln'), theme); out.plotFill = fillOf(kid(plot, 'spPr'), theme); out.round = onAttr(kid(root, 'roundedCorners'), 'val', false);
  out.hole = val(chart, 'dispBlanksAs') || 'gap';
  return groups.some(g => g.series.length) ? out : (sheet.notes.add('chart'), null);
}
/** Round steps for an axis, as Excel picks them. */
function scaleOf(low, high, room, axis, bars, space = 17, exact = false) {
  if (axis?.log) { const a = Math.floor(Math.log10(Math.max(1e-9, low))), b = Math.ceil(Math.log10(Math.max(1e-9, high))); return { low: 10 ** a, high: 10 ** Math.max(b, a + 1), ticks: Array.from({ length: Math.max(b, a + 1) - a + 1 }, (_, i) => 10 ** (a + i)), log: true }; }
  if (low === high) { if (!low) high = 1; else if (low > 0) low = 0; else high = 0; }
  let a = axis?.min ?? (low >= 0 && (bars || low < high * 5 / 6) ? 0 : low < 0 ? low - (high - low) * .05 : low - (high - low) / 2), b = axis?.max ?? (high <= 0 && (bars || high > low * 5 / 6) ? 0 : high + (high - (a > 0 ? a : Math.min(a, 0))) * .05);
  if (b <= a) b = a + 1;
  // The smallest round step that leaves enough room between two lines
  const floats = v => v === null || v === undefined, ends = q => [floats(axis?.min) ? Math.floor(a / q + 1e-9) * q : a, floats(axis?.max) ? Math.ceil(b / q - 1e-9) * q : b], most = Math.max(2, Math.min(10, Math.floor(room / space + 1e-9))), p = 10 ** Math.floor(Math.log10((b - a) / 10));
  const step = axis?.step || [1, 2, 5, 10, 20, 50, 100].map(m => m * p).find(q => { const [from, to] = ends(q); return (exact ? to - from : b - a) / q <= most * 1.001; }) || 100 * p; [a, b] = ends(step);
  const ticks = []; for (let v = a, i = 0; v <= b + step * 1e-6 && i < 60; i++, v = a + i * step) ticks.push(+v.toPrecision(12)); return { low: a, high: b, ticks };
}
async function drawChart(pen, c, X, Y, W, H, s) {
  const fonts = [c.small, c.title?.font, c.legend?.font, ...c.axes.flatMap(a => [a.font, a.title?.font]), ...c.groups.flatMap(g => g.series.map(x => x.labels?.font))].filter(Boolean); await loadFonts(fonts, true);
  const text = async (t, f, x, y, align = 'l', color) => { const w = measure(t, f); await pen.text(t, f, align === 'c' ? x - w / 2 : align === 'r' ? x - w : x, y, { color: color || f.color }); return w; };
  const fmt = (v, code) => cleanText(!code || /^general$/i.test(code) ? general(v) : formatValue(v, code, s.options).text).trim(), live = (p, texts) => { if (!p) return []; let l = p.list; if (!l.length && p.ref) try { l = s.calc.list(p.ref, s.sheet); } catch { l = []; } const n = Math.max(l.length, p.count || 0); return Array.from({ length: n }, (_, i) => l[i] === undefined || l[i] === '' ? null : texts ? l[i] : Number.isFinite(+l[i]) ? +l[i] : null); };
  const nameOf = (x, i) => { if (x.name) return x.name; if (x.nameRef) try { return String(s.calc.list(x.nameRef, s.sheet)[0] ?? ''); } catch { /* no name */ } return 'Series' + (i + 1); };
  const all = c.groups.flatMap(g => g.series); all.forEach((x, i) => { x.v = live(x.vals); x.label = nameOf(x, i); });
  const fillShape = (list, x, i, bx, by, bw, bh, extra) => { const p = x.points.get(i) || {}, hex = p.hex || (x.vary && (extra?.many || all.length === 1) ? c.accent(i) : x.color), none = p.none || x.none && !p.hex, stops = p.stops || !p.hex && x.stops; if (!none) { const clear = x.alpha < 1; if (clear) { pen.push(); pen.fade(x.alpha); } if (stops) pen.gradient(list, bx, by, bw, bh, stops, x.angle ?? 90); else pen.path(list, { fill: hex }); if (clear) pen.pop(); } const l = p.line || x.line; if (l?.hex && !l.none) pen.path(list, { stroke: l.hex, width: l.width }); };
  if (!c.fill?.none) pen.path(c.round ? rounded(X, Y, W, H, 8) : box(X, Y, W, H), { fill: c.fill?.hex || 'FFFFFF' });
  if (!c.line?.none) pen.path(c.round ? rounded(X, Y, W, H, 8) : box(X, Y, W, H), { stroke: c.line?.hex || '868686', width: c.line?.width || .75 });
  pen.clip(X, Y, W, H);
  const slide = !!c.slide, GRAY = slide ? '000000' : '868686', tickOf = a => slide && a && !a.off && !a.line?.none && /out|cross/.test(a.tick) ? 3.5 : 0; if (slide) for (const a of c.axes) if (a.grid?.plain) a.grid.hex = GRAY;
  let x = X + 9, y = Y + 8, w = W - 18, h = H - 16;
  const first = c.groups[0], round = first.kind === 'pie' || first.kind === 'ring', shown = c.title && (c.title.text || all.length === 1 && all[0].label || c.title.auto && 'Chart Title');
  if (shown) { const lh = lineHeight(c.title.font), lines = shown.split('\n'); for (const l of lines) { await text(l, c.title.font, X + W / 2, y + lh * .8 - (slide ? .9 : 0), 'c'); y += lh; h -= lh; } y += slide && !round ? 7.4 : 5; h -= slide && !round ? 7.4 : 5; }
  const dot = (type, dx, dy, r, color) => { if (type === 'none') return; pen.path(type === 'square' ? box(dx - r, dy - r, r * 2, r * 2) : type === 'diamond' ? [['M', dx, dy - r * 1.2], ['L', dx + r * 1.2, dy], ['L', dx, dy + r * 1.2], ['L', dx - r * 1.2, dy], ['Z']] : type === 'triangle' ? [['M', dx, dy - r], ['L', dx + r, dy + r], ['L', dx - r, dy + r], ['Z']] : oval(dx - r, dy - r, r * 2, r * 2), { fill: color }); };
  // Legend
  if (c.legend) {
    const f = c.legend.font, cats = round ? live(first.series[0].cats, true) : null, entries = (round ? first.series[0].v.map((_, i) => ({ t: String(cats[i] ?? i + 1), color: first.series[0].points.get(i)?.hex || c.accent(i), kind: 'bar' })) : c.groups.flatMap(g => g.series.map(q => ({ t: q.label, color: q.color, kind: g.kind, x: q })))).filter((_, i) => !c.legend.hide.has(i));
    const side = c.legend.side, lh = lineHeight(f) + 3, longKey = entries.some(e => e.kind === 'line' || e.kind === 'xy' || e.kind === 'radar') ? 18 : 0, small = slide ? f.size * (round ? .42 : .545) : f.size * .5, key = slide ? longKey ? 23.5 : small + 4.25 : Math.max(f.size * .5 + 2, longKey), wide = e => measure(e.t, f) + key + (slide ? 8.4 : 12);
    const mark = (e, kx, ky) => { if (e.kind === 'line' || e.kind === 'xy' && !e.x?.line?.none || e.kind === 'radar') pen.path([['M', slide ? kx : kx - 4, ky], ['L', kx + key - 2, ky]], { stroke: e.color, width: slide ? e.x?.line?.width || 2.25 : 2 }); else if (!(slide && e.kind === 'xy')) pen.rect(kx, ky - small / 2, small, small, e.color); if (slide && e.x && /line|xy/.test(e.kind)) { const g = c.groups.find(g => g.series.includes(e.x)), m = e.x.marker, type = m ? m.type === 'auto' ? ['diamond', 'square', 'triangle', 'circle'][e.x.order % 4] : m.type : g.markers || g.kind === 'xy' ? ['diamond', 'square', 'triangle', 'circle'][e.x.order % 4] : 'none'; if (!m?.fill?.none) dot(type, kx + 10.7, ky, ((m?.size || 5) + .75) / 2, m?.fill?.hex || e.color); } };
    if (side === 'b' || side === 't') { const rows = [[]]; let rw = 0; for (const e of entries) { const ew = wide(e); if (rw + ew > w && rows[rows.length - 1].length) { rows.push([]); rw = 0; } rows[rows.length - 1].push(e); rw += ew; } const size = rows.length * lh + 3; let ly = side === 'b' ? y + h - size + 3 : y; for (const r of rows) { let lx = X + W / 2 - r.reduce((n, e) => n + wide(e), 0) / 2 + (slide ? 6.8 : 5); for (const e of r) { mark(e, lx, ly + lh * .45); await text(e.t, f, lx + key, ly + lh * .45 + f.size * .34 + (slide ? .9 : 0)); lx += wide(e); } ly += lh; } h -= size + 4; if (side === 't') y += size + 4; }
    else { const lw = Math.min(w * .45, Math.max(...entries.map(wide)) + 4); let ly = y + Math.max(0, (h - entries.length * lh) / 2); const lx = side === 'l' ? x + 4 : x + w - lw + 6; for (const e of entries) { if (ly + lh > y + h + 4) break; mark(e, lx, ly + lh / 2); let t = e.t; while (measure(t, f) > lw - key - 6 && t.length > 2) t = t.slice(0, -2).trimEnd() + '…'; await text(t, f, lx + key, ly + lh / 2 + f.size * .34); ly += lh; } w -= lw + 4; if (side === 'l') x += lw + 4; }
  }
  if (round) { await slices(); pen.pop(); return; }
  if (first.kind === 'radar') { await web(); pen.pop(); return; }

  // Charts with axes
  const axisOf = (g, value) => c.axes.find(a => g.axes.includes(a.id) && (value ? a.kind === 'valAx' && (g.kind !== 'xy' || /[lr]/.test(a.side)) : g.kind === 'xy' ? a.kind === 'valAx' && /[bt]/.test(a.side) : a.kind !== 'valAx'));
  const flat = first.kind === 'bar' && first.flat, valueAxes = [...new Set(c.groups.map(g => axisOf(g, true)))], catAxis = axisOf(first, false), xy = c.groups.every(g => g.kind === 'xy');
  const n = Math.max(1, ...all.map(q => q.v.length)), catList = live(all.find(q => q.cats)?.cats, true), catCode = catAxis?.code || all.find(q => q.cats)?.cats?.code, isText = all.find(q => q.cats)?.cats?.text;
  const cats = Array.from({ length: n }, (_, i) => { const v = catList[i]; return v === null || v === undefined ? catList.length ? '' : String(i + 1) : !isText && Number.isFinite(+v) && catCode ? fmt(+v, catCode) : String(v); });
  for (const g of c.groups) { // stacked values
    const pos = Array(n).fill(0), neg = Array(n).fill(0), sum = Array(n).fill(0); g.series.forEach(q => q.v.forEach((v, i) => { sum[i] += Math.abs(v || 0); }));
    g.stacked = /stacked/i.test(g.stack); g.series.forEach(q => { q.top = q.v.map((v, i) => { if (!g.stacked) return v; const t = (v || 0) / (g.stack === 'percentStacked' ? sum[i] || 1 : 1), keep = t < 0 && g.kind === 'bar' ? neg : pos; q.from ||= []; q.from[i] = keep[i]; keep[i] += t; return keep[i]; }); });
  }
  y += 2; h -= c.legend?.side === 'b' ? 5 : 3; // Excel leaves more room around a plot with axes than around a pie
  const f0 = catAxis?.font || c.small, scales = new Map(), titleOf = a => a && !a.off && a.title?.text;
  const hasLabels = !(catAxis?.off || catAxis?.labels === false);
  for (const a of valueAxes) { const gs = c.groups.filter(g => axisOf(g, true) === a), vs = gs.flatMap(g => g.series.flatMap(q => [...q.top, ...(q.from || [])])).filter(v => v !== null && v !== undefined); const hundred = gs.some(g => g.stack === 'percentStacked'); const sc = scaleOf(Math.min(...vs, vs.length ? Infinity : 0), Math.max(...vs, vs.length ? -Infinity : 1), flat ? w - 10 - (hasLabels && Math.min(...vs) >= 0 ? Math.min(w * .4, Math.max(...cats.map(t => measure(t, f0))) + 6) : 0) : h - 4 - (hasLabels ? lineHeight(f0) + 4 : 0) - (titleOf(catAxis) ? lineHeight(catAxis.title.font) + 2 : 0), hundred ? { ...a, max: a?.max ?? 1, min: a?.min ?? (Math.min(...vs) < 0 ? null : 0) } : a, gs.some(g => g.kind !== 'line' && g.kind !== 'xy'), flat ? Math.max(22, measure(fmt(Math.max(...vs, 0) / (a?.unit || 1), a?.code || gs[0].series[0].vals?.code || a?.linked), a?.font || c.small) * 1.15 + 14) : (a?.font || c.small).size * 1.33, !flat); sc.code = a?.code || (hundred ? '0%' : gs[0].series[0].vals?.code || a?.linked); scales.set(a, sc); }
  let xs = null; if (xy) { const vs = all.flatMap(q => { q.x = live(q.cats); if (!q.x.some(v => v !== null)) q.x = q.v.map((_, i) => i + 1); return q.x; }).filter(v => v !== null); xs = scaleOf(Math.min(...vs), Math.max(...vs), w * .6, catAxis); xs.code = catAxis?.code || catAxis?.linked; }
  // Room for labels and axis titles
  const vLabel = (sc, v, a) => fmt(v / (a?.unit || 1), sc.code), wideOf = (sc, a) => a?.off || a?.labels === false ? 0 : Math.max(...sc.ticks.map(v => measure(vLabel(sc, v, a), a?.font || c.small))) + (slide ? 8.7 : 6);
  const [va, vb] = valueAxes, hasCat = hasLabels; let L = 0, R = 0, T = 4, B = 0;
  if (titleOf(va)) { if (flat) B += lineHeight(va.title.font) + 2; else L += lineHeight(va.title.font) + 2; } if (titleOf(catAxis)) { if (flat) L += lineHeight(catAxis.title.font) + 2; else B += lineHeight(catAxis.title.font) + 2; } if (vb && titleOf(vb)) R += lineHeight(vb.title.font) + 2;
  let slant = 0, every = 1;
  if (flat) { if (hasCat) L += Math.min(w * .4, Math.max(...cats.map(t => measure(t, f0))) + 6) + (slide ? 2.6 : 0); if (!va?.off) B += lineHeight(va?.font || c.small) + (slide ? 5 : 4); R = Math.max(R, slide ? 11.2 : 10); }
  else {
    const right = va && (va.side === 'r'); const lw = wideOf(scales.get(va), va); if (right) R += lw; else L += lw; if (vb) R += wideOf(scales.get(vb), vb);
    if (hasCat) { const room = (w - L - R) / n, longest = xy ? 0 : Math.max(...cats.map(t => measure(t, f0))); if (!xy && longest > room - 2) { const words = Math.max(...cats.flatMap(t => t.split(' ').map(q => measure(q, f0)))); if (words <= room - 1 && n < 14 && cats.every(t => t.length < 40)) slant = 'wrap'; else if (longest * .72 < h * .45) { slant = room > f0.size * 1.25 ? 45 : 90; every = Math.max(1, Math.ceil(f0.size * 1.15 / room)); } else { slant = 90; every = Math.max(1, Math.ceil(f0.size * 1.15 / room)); } } if (catAxis?.turn === -5400000) slant = 90; else if (catAxis?.turn === 0 && slant && slant !== 'wrap') { slant = 0; every = Math.max(1, Math.ceil(longest / room)); } B += slant === 45 ? Math.min(h * .45, longest * .72 + 8) : slant === 90 ? Math.min(h * .45, longest + 6) : (slant === 'wrap' ? 2 : 1) * lineHeight(f0) + (slide ? 5 : 4); }
    if (slide && !vb) R += xy ? 5 : hasCat && va?.between === false && c.groups.every(g => g.kind === 'area' || g.kind === 'line') ? Math.max(2, measure(cats[n - 1] || '', f0) / 2 + 2) : 2;
  }
  const px = x + L, py = y + T, pw = Math.max(10, w - L - R), ph = Math.max(10, h - T - B), at = (sc, v) => sc.log ? (Math.log10(Math.max(v, sc.low)) - Math.log10(sc.low)) / (Math.log10(sc.high) - Math.log10(sc.low)) : (v - sc.low) / (sc.high - sc.low);
  const vy = (a, v) => { let k = at(scales.get(a), v); if (a?.back) k = 1 - k; return flat ? px + k * pw : py + (1 - k) * ph; }, bandSize = (flat ? ph : pw) / n, cat = i => { const k = catAxis?.back ? n - 1 - i : i; return flat ? py + ph - (k + .5) * bandSize : px + (k + .5) * bandSize; };
  const onTick = !xy && !flat && c.groups.every(g => g.kind === 'area' || g.kind === 'line') && va && va.between === false, cx = i => onTick ? px + (n > 1 ? i / (n - 1) : .5) * pw : cat(i), xx = v => px + at(xs, v) * pw;
  if (c.plotFill?.hex && !c.plotFill.none) pen.path(box(px, py, pw, ph), { fill: c.plotFill.hex });
  for (const a of valueAxes) { const sc = scales.get(a); if (a?.grid && !a.grid.none) pen.path(sc.ticks.flatMap(v => { const p = vy(a, v); return flat ? [['M', p, py], ['L', p, py + ph]] : [['M', px, p], ['L', px + pw, p]]; }), { stroke: a.grid.hex || 'D9D9D9', width: a.grid.width || .75, dash: a.grid.dash }); }
  if (catAxis?.grid && !catAxis.grid.none) pen.path((xy ? xs.ticks.map(xx) : Array.from({ length: n + 1 }, (_, i) => (flat ? py : px) + i * bandSize)).flatMap(p => flat ? [['M', px, p], ['L', px + pw, p]] : [['M', p, py], ['L', p, py + ph]]), { stroke: catAxis.grid.hex || 'D9D9D9', width: catAxis.grid.width || .75 });
  // Areas first, then bars, then lines and points
  const later = [], order = { area: 0, bar: 1, line: 2, xy: 3 }, zeroOf = a => { const sc = scales.get(a); return Math.max(sc.low, Math.min(sc.high, sc.log ? sc.low : 0)); };
  const curve = pts => { const out = [['M', ...pts[0]]]; for (let i = 0; i < pts.length - 1; i++) { const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2; out.push(['C', p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6, p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6, p2[0], p2[1]]); } return out; };
  for (const g of c.groups.slice().sort((a, b) => order[a.kind] - order[b.kind])) {
    const a = axisOf(g, true), zero = zeroOf(a), clamp = v => { const sc = scales.get(a); return Math.max(sc.low, Math.min(sc.high, v)); };
    if (g.kind === 'bar') {
      const count = g.stacked ? 1 : g.series.length, over = g.stacked ? 1 : g.overlap / 100, one = bandSize / (count - (count - 1) * over + g.gap / 100), start = -(one * (count - (count - 1) * over)) / 2;
      g.series.forEach((q, k) => q.v.forEach((v, i) => {
        if (v === null) return; const p0 = vy(a, clamp(g.stacked ? q.from[i] : zero)), p1 = vy(a, clamp(q.top[i])), slot = g.stacked ? 0 : k, side = cat(i) + (flat ? -(start + slot * one * (1 - over)) - one : start + slot * one * (1 - over)), r = flat ? [Math.min(p0, p1), side, Math.abs(p1 - p0), one] : [side, Math.min(p0, p1), one, Math.abs(p1 - p0)];
        if (r[2] > 0 && r[3] > 0) fillShape(box(...r), q, i, ...r);
        const l = q.labels; if (l && !l.off.has(i) && (l.value || l.series || l.name)) later.push(async () => { const t = labelText(l, q, i, v), lw = measure(t, l.font), lh = l.font.size; const pos = l.pos || (g.stacked ? 'ctr' : 'outEnd'), dir = v < 0 ? -1 : 1; if (flat) { const mid = r[1] + r[3] / 2 + lh * .34, tx = pos === 'ctr' ? (p0 + p1) / 2 - lw / 2 : pos === 'inEnd' ? p1 - (dir > 0 ? lw + 3 : -3) : pos === 'inBase' ? p0 + (dir > 0 ? 3 : -lw - 3) : p1 + (dir > 0 ? 3 : -lw - 3); await text(t, l.font, tx, mid); } else { const ty = pos === 'ctr' ? (p0 + p1) / 2 + lh * .34 : pos === 'inEnd' ? p1 + (dir > 0 ? lh + 1 : -3) : pos === 'inBase' ? p0 + (dir > 0 ? -3 : lh + 1) : p1 + (dir > 0 ? slide ? -8.9 : -3 : lh + (slide ? 6.9 : 1)); await text(t, l.font, r[0] + r[2] / 2, ty, 'c'); } });
      }));
      continue;
    }
    for (const q of g.kind === 'area' && !g.stacked ? g.series.slice() : g.series) {
      const parts = []; let part = null; q.top.forEach((v, i) => { if (v === null || v === undefined || xy && q.x[i] === null) { if (c.hole === 'zero') v = 0; else { if (c.hole !== 'span') part = null; return; } } if (!part) parts.push(part = []); part.push([xy ? xx(q.x[i]) : cx(i), vy(a, clamp(v)), i]); });
      if (g.kind === 'area') { for (const p of parts) { const under = p.map(([ax, , i]) => [ax, vy(a, clamp(g.stacked ? q.from[i] : zero))]).reverse(), list = [...p, ...under].map(([ax, ay], i) => [i ? 'L' : 'M', ax, ay]).concat([['Z']]); fillShape(list, q, -1, px, py, pw, ph); } continue; }
      const line = q.line, show = g.kind === 'line' || line ? !line?.none : true, bubble = g.bubble && live(q.sizes), most = bubble && Math.max(...bubble.map(v => v || 0));
      if (show && !g.bubble) for (const p of parts) if (p.length > 1) pen.path(q.smooth ? curve(p.map(o => o.slice(0, 2))) : p.map(([ax, ay], i) => [i ? 'L' : 'M', ax, ay]), { stroke: line?.hex || q.color, width: line?.width || 2.25, dash: line?.dash?.map(v => v * (line.width || 2.25)), cap: line?.dash ? 0 : 1 });
      const auto = { type: ['diamond', 'square', 'triangle', 'circle'][q.order % 4], size: slide ? 5 : 7 }, m = slide && q.marker?.type === 'auto' ? { ...auto, ...q.marker, type: auto.type } : q.marker || (g.kind === 'xy' ? slide ? auto : { type: 'circle', size: 5 } : g.markers ? { type: ['diamond', 'square', 'triangle', 'circle'][q.order % 4], size: 7 } : null);
      if (bubble) { pen.push(); pen.fade(.75); for (const p of parts) for (const [ax, ay, i] of p) dot('circle', ax, ay, Math.sqrt((bubble[i] || 0) / (most || 1)) * Math.min(pw, ph) * .11, q.color); pen.pop(); } else if (m && m.type !== 'none' && !m.fill?.none) for (const p of parts) for (const [ax, ay, i] of p) dot(m.type, ax, ay, ((m.size || 5) + (slide ? .75 : 0)) / 2, q.points.get(i)?.hex || m.fill?.hex || line?.hex || q.color);
      const l = q.labels; if (l) for (const p of parts) for (const [ax, ay, i] of p) if (!l.off.has(i)) later.push(() => text(labelText(l, q, i, q.v[i]), l.font, l.pos === 'r' || !l.pos ? ax + 5 : l.pos === 'l' ? ax - 5 : ax, l.pos === 't' ? ay - 5 : l.pos === 'b' ? ay + l.font.size + 3 : ay + l.font.size * .34, l.pos === 'l' ? 'r' : l.pos === 'r' || !l.pos ? 'l' : 'c'));
    }
  }
  function labelText(l, q, i, v) { const t = []; if (l.series) t.push(q.label); if (l.name) t.push(cats[i] ?? ''); if (l.value && v !== null) t.push(fmt(v, l.code || q.vals?.code)); return t.join(l.gap || '; '); }
  // Axis lines, labels and titles
  const base = (() => { const sc = scales.get(va); return vy(va, sc.log ? sc.low : Math.max(sc.low, Math.min(sc.high, catAxis && va && va.crosses === 'max' ? sc.high : 0))); })();
  if (!catAxis?.off && !catAxis?.line?.none) pen.path(flat ? [['M', base, py], ['L', base, py + ph]] : [['M', px, base], ['L', px + pw, base]], { stroke: catAxis?.line?.hex || GRAY, width: catAxis?.line?.width || .75 });
  for (const a of valueAxes) if (a && !a.off && !a.line?.none) { const right = a.side === 'r'; pen.path(flat ? [['M', px, py + ph], ['L', px + pw, py + ph]] : [['M', right ? px + pw : px, py], ['L', right ? px + pw : px, py + ph]], { stroke: a.line?.hex || GRAY, width: a.line?.width || .75 }); }
  const notch = (a, list) => { const t = tickOf(a); if (t && list.length) pen.path(list.map(([dx, dy, side]) => side === 'x' ? [['M', dx, dy], ['L', dx, dy + t]] : [['M', dx, dy], ['L', dx + side * t, dy]]).flat(), { stroke: a.line?.hex || GRAY, width: a.line?.width || .75 }); };
  for (const a of valueAxes) if (a) notch(a, scales.get(a).ticks.map(v => flat ? [vy(a, v), py + ph, 'x'] : [a.side === 'r' ? px + pw : px, vy(a, v), a.side === 'r' ? 1 : -1]));
  if (catAxis) notch(catAxis, xy ? xs.ticks.map(v => [xx(v), base, 'x']) : Array.from({ length: onTick ? n : n + 1 }, (_, i) => flat ? [base, py + i * bandSize, -1] : [onTick ? cx(i) : px + i * bandSize, base, 'x']));
  for (const a of valueAxes) { if (a?.off || a?.labels === false) continue; const sc = scales.get(a), f = a?.font || c.small, right = a && (a.side === 'r' || a !== va); for (const v of sc.ticks) { const p = vy(a, v), t = vLabel(sc, v, a); if (flat) await text(t, f, p, py + ph + lineHeight(f) + (slide ? 4.5 : 0), 'c'); else await text(t, f, right ? px + pw + (slide ? 10.9 : 5) : px - (slide ? 10.9 : 5), p + f.size * .34, right ? 'l' : 'r'); } }
  const foot = (catAxis?.low || flat ? py + ph : Math.min(py + ph, base)) + (flat || !slide ? 0 : 4.5), lead = (catAxis?.low ? px : Math.max(px, flat ? base : px)) - (flat && slide ? 5.5 : 0);
  if (hasCat) {
    if (xy) for (const v of xs.ticks) await text(fmt(v, xs.code), f0, xx(v), foot + lineHeight(f0), 'c');
    else for (let i = 0; i < n; i += every) {
      let t = cats[i]; if (!t) continue;
      if (flat) { while (measure(t, f0) > w * .4 && t.length > 2) t = t.slice(0, -2).trimEnd() + '…'; await text(t, f0, lead - 5, cat(i) + f0.size * .34, 'r'); }
      else if (slant === 'wrap') { const lines = ['']; for (const word of t.split(' ')) { const last = lines[lines.length - 1]; if (last && measure(last + ' ' + word, f0) > bandSize) lines.push(word); else lines[lines.length - 1] = last ? last + ' ' + word : word; } for (const [k, q] of lines.slice(0, 2).entries()) await text(k === 1 && lines.length > 2 ? q + '…' : q, f0, cx(i), foot + lineHeight(f0) * (k + 1), 'c'); }
      else if (slant) { const max = h * .45 / (slant === 45 ? .72 : 1); while (measure(t, f0) > max && t.length > 2) t = t.slice(0, -2).trimEnd() + '…'; pen.turn(-slant, cx(i) + (slant === 90 ? f0.size * .34 : 3), foot + 6); await text(t, f0, 0, slant === 90 ? 0 : f0.size * .5, 'r'); pen.pop(); }
      else await text(t, f0, cx(i), foot + lineHeight(f0), 'c');
    }
  }
  for (const run of later) await run();
  const upright = async (t, f, tx, ty) => { pen.turn(-90, tx, ty); await text(t, f, 0, 0, 'c'); pen.pop(); };
  if (titleOf(va)) { if (flat) await text(va.title.text, va.title.font, px + pw / 2, y + h - 2, 'c'); else await upright(va.title.text, va.title.font, x + va.title.font.size * .8, py + ph / 2); }
  if (titleOf(catAxis)) { if (flat) await upright(catAxis.title.text, catAxis.title.font, x + catAxis.title.font.size * .8, py + ph / 2); else await text(catAxis.title.text, catAxis.title.font, px + pw / 2, y + h - 2, 'c'); }
  if (vb && titleOf(vb)) await upright(vb.title.text, vb.title.font, x + w - 2, py + ph / 2);
  pen.pop();

  async function slices() {
    const g = first, rings = g.kind === 'ring' ? g.series : g.series.slice(0, 1), l0 = rings[0].labels, outside = l0 && (l0.pos === 'outEnd' || l0.pos === 'bestFit' && rings[0].v.length > 6), tight = slide && g.kind !== 'ring' && l0, r = slide ? Math.max(6, (Math.min(w, h) / 2 - 8.1) * (tight ? .866 : 1)) : Math.max(6, Math.min(w, h) / 2 * .92 - (outside ? 12 : 2)), mx = x + w / 2, my = y + h / 2 + (slide ? 1 : 0), inner = g.kind === 'ring' ? r * g.hole : 0, step = (r - inner) / rings.length, notes = [];
    rings.forEach((q, k) => {
      const list = q.v.map(v => Math.abs(v || 0)), sum = list.reduce((a, b) => a + b, 0) || 1; let a = (g.start - 90) * Math.PI / 180; const r0 = inner + k * step, r1 = r0 + step, names = live(q.cats, true);
      list.forEach((v, i) => {
        if (!v) return; const t = v / sum * Math.PI * 2, mid = a + t / 2, out = (q.points.get(i)?.out || 0) / 100 * r * .8, ox = mx + Math.cos(mid) * out, oy = my + Math.sin(mid) * out, path = [], arc = (rad, from, to, first) => { const m = Math.max(1, Math.ceil(Math.abs(to - from) / (Math.PI / 4))), d = (to - from) / m, kk = 4 / 3 * Math.tan(d / 4); if (first) path.push([first, ox + rad * Math.cos(from), oy + rad * Math.sin(from)]); for (let j = 0; j < m; j++) { const p = from + j * d, e = p + d; path.push(['C', ox + rad * (Math.cos(p) - kk * Math.sin(p)), oy + rad * (Math.sin(p) + kk * Math.cos(p)), ox + rad * (Math.cos(e) + kk * Math.sin(e)), oy + rad * (Math.sin(e) - kk * Math.cos(e)), ox + rad * Math.cos(e), oy + rad * Math.sin(e)]); } };
        if (r0) { arc(r1, a, a + t, 'M'); arc(r0, a + t, a, 'L'); } else { path.push(['M', ox, oy]); arc(r1, a, a + t, 'L'); } path.push(['Z']); fillShape(path, q, i, mx - r, my - r, r * 2, r * 2, { many: true });
        const l = q.labels; if (l && !l.off.has(i)) { const words = []; if (l.series) words.push(q.label); if (l.name) words.push(String(names[i] ?? '')); if (l.value) words.push(fmt(q.v[i], l.code && !(l.percent && /%/.test(l.code)) ? l.code : q.vals?.code)); if (l.percent) words.push(fmt(v / sum, l.code && /%/.test(l.code) ? l.code : '0%')); const at = g.kind === 'ring' ? (r0 + r1) / 2 : outside ? r1 + 9 : l.pos === 'inEnd' ? r1 * .82 : l.pos === 'ctr' ? r1 * .5 : slide ? r1 - l.font.size * 1.31 : r1 * .68; notes.push([words.join(l.gap || (words.length > 1 ? '; ' : '')), l.font, ox + Math.cos(mid) * at, oy + Math.sin(mid) * at]); }
        a += t;
      });
    });
    for (const [t, f, tx, ty] of notes) { const lines = t.split('\n'); for (const [k, q] of lines.entries()) await text(q, f, tx, ty + f.size * .34 + (k - (lines.length - 1) / 2) * f.size * 1.2, 'c'); }
  }
  async function web() {
    const names = live(all[0].cats, true), m = Math.max(3, ...all.map(q => q.v.length)), vs = all.flatMap(q => q.v).filter(v => v !== null), a = c.axes.find(q => q.kind === 'valAx'), sc = scaleOf(Math.min(...vs), Math.max(...vs), h / 2, a, true), f = c.axes.find(q => q.kind !== 'valAx')?.font || c.small, r = Math.min(w, h) / 2 - lineHeight(f) - 2, mx = x + w / 2, my = y + h / 2, p = (i, k) => [mx + Math.cos(-Math.PI / 2 + i / m * 2 * Math.PI) * r * k, my + Math.sin(-Math.PI / 2 + i / m * 2 * Math.PI) * r * k], loop = k => Array.from({ length: m }, (_, i) => [i ? 'L' : 'M', ...p(i, k(i))]).concat([['Z']]);
    for (const v of sc.ticks) pen.path(loop(() => at(v)), { stroke: 'D9D9D9', width: .75 }); function at(v) { return (v - sc.low) / (sc.high - sc.low); }
    for (let i = 0; i < m; i++) { const [tx, ty] = p(i, 1.06); await text(String(names[i] ?? i + 1), f, tx, ty + f.size * .34, Math.abs(tx - mx) < 4 ? 'c' : tx > mx ? 'l' : 'r'); }
    for (const q of all) { const list = loop(i => at(q.v[i] ?? sc.low)); if (first.radar === 'filled') { pen.push(); pen.fade(.6); pen.path(list, { fill: q.color }); pen.pop(); } pen.path(list, { stroke: q.line?.hex || q.color, width: q.line?.width || 2 }); }
    for (const v of sc.ticks) await text(fmt(v, a?.code || all[0].vals?.code), a?.font || c.small, mx - 4, my - r * at(v) + 3, 'r');
  }
}
