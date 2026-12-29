// Word to PDF: older drawings inside Word files (VML): pictures, text boxes, lines and the usual "DRAFT" watermark.
import { attr, kid, kids, relAttr } from './xlsx-open.js?v=stage-1-59z2';

const NAMED = { black: '000000', white: 'FFFFFF', red: 'FF0000', green: '008000', blue: '0000FF', yellow: 'FFFF00', silver: 'C0C0C0', gray: '808080', maroon: '800000', navy: '000080', teal: '008080', purple: '800080', lime: '00FF00', aqua: '00FFFF', fuchsia: 'FF00FF', olive: '808000' };
const color = (text, other) => { const t = (text || '').split(' ')[0].toLowerCase(), h = /^#([0-9a-f]{6}|[0-9a-f]{3})$/.exec(t)?.[1]; return h ? (h.length === 3 ? [...h].map(c => c + c).join('') : h).toUpperCase() : NAMED[t] || other; };
const UNIT = { pt: 1, in: 72, cm: 72 / 2.54, mm: 72 / 25.4, px: .75, '': .75, pc: 12 };
const len = (text, other = 0) => { const m = /^\s*(-?[\d.]+)\s*(pt|in|cm|mm|px|pc)?\s*$/.exec(text || ''); return m ? m[1] * UNIT[m[2] || ''] : other; };
const part = text => { const m = /^([\d.]+)(f|%)?$/.exec(text || ''); return !m ? null : m[2] === 'f' ? m[1] / 65536 : m[2] === '%' ? m[1] / 100 : +m[1]; };
const styleOf = node => Object.fromEntries((attr(node, 'style') || '').split(';').map(x => x.split(':').map(y => y.trim())).filter(x => x[0]));

export function vmlReader(zip, rels, book, art) {
  const types = new Map();
  async function shape(node, words, frame) {
    const st = styleOf(node), kind = node.localName, typed = types.get((attr(node, 'type') || '').slice(1)), image = kid(node, 'imagedata'), wordart = kid(node, 'textpath'), box = kid(node, 'textbox'), content = kid(box, 'txbxContent');
    if (/hidden/.test(st.visibility || '')) return null;
    let w = frame ? +st.width || 0 : len(st.width), h = frame ? +st.height || 0 : len(st.height), x = frame ? +st.left || 0 : 0, y = frame ? +st.top || 0 : 0; // inside a group plain numbers count in the units of the group
    let turn = parseFloat(st.rotation || 0) || 0; if (/fd$/.test(st.rotation || '')) turn /= 65536;
    const fillNode = kid(node, 'fill'), strokeNode = kid(node, 'stroke'), off = v => /^(f|false|0)$/i.test(v || ''), filled = !off(attr(node, 'filled') ?? attr(typed, 'filled')) && !off(attr(fillNode, 'on')), stroked = !off(attr(node, 'stroked') ?? attr(typed, 'stroked')) && !off(attr(strokeNode, 'on'));
    const fill = filled ? { hex: color(attr(node, 'fillcolor'), 'FFFFFF'), alpha: part(attr(fillNode, 'opacity')) ?? 1 } : { none: true }, line = stroked ? { hex: color(attr(node, 'strokecolor'), '000000'), alpha: 1, said: true, width: len(attr(node, 'strokeweight'), .75), dash: /dash/.test(attr(strokeNode, 'dashstyle') || '') ? [4, 3] : /dot/.test(attr(strokeNode, 'dashstyle') || '') ? [1, 1] : null, tail: /block|classic|open/.test(attr(strokeNode, 'endarrow') || '') ? 'triangle' : null, head: /block|classic|open/.test(attr(strokeNode, 'startarrow') || '') ? 'triangle' : null } : null;
    let item;
    if (wordart && attr(wordart, 'string')) { const f = styleOf(wordart); item = { type: 'wordart', text: attr(wordart, 'string'), font: book.fontOf((f['font-family'] || 'Calibri').replace(/["']/g, ''), 100, /bold/.test(f['font-weight'] || ''), /italic/.test(f['font-style'] || '')), color: fill.hex || 'C0C0C0', alpha: fill.alpha ?? 1, turn, line, trim: /^(t|true|1)$/.test(attr(wordart, 'trim') || '') }; }
    else if (image) { const pic = await art.image(relAttr(image, 'id')); if (!pic) return null; const c = k => part(attr(image, k)) || 0; item = { type: 'image', image: pic, turn, flipX: /x/.test(st.flip || ''), flipY: /y/.test(st.flip || ''), crop: { l: c('cropleft'), t: c('croptop'), r: c('cropright'), b: c('cropbottom') }, fade: attr(image, 'blacklevel') || attr(image, 'gain') ? .3 : 1, line: null }; }
    else if (kind === 'line') { const pt = v => (v || '0,0').split(',').map(q => frame ? +q || 0 : len(/[a-z]$/.test(q) ? q : q + 'px')), a = pt(attr(node, 'from')), b = pt(attr(node, 'to')); x = Math.min(a[0], b[0]); y = Math.min(a[1], b[1]); w = Math.abs(a[0] - b[0]); h = Math.abs(a[1] - b[1]); item = { type: 'shape', geom: 'line', adj: {}, custom: [], fill: null, line, flipX: a[0] > b[0], flipY: a[1] > b[1], turn, picture: null, text: null }; }
    else if (kind === 'group') {
      const [ox, oy] = (attr(node, 'coordorigin') || '0,0').split(',').map(Number), [cw, ch] = (attr(node, 'coordsize') || '1000,1000').split(',').map(Number), parts = [];
      for (const c of kids(node)) { const one = await shape(c, words, true); if (one) parts.push({ ...one.item, rect: { x: one.x, y: one.y, w: one.w, h: one.h } }); }
      item = { type: 'group', turn, inner: { x: ox || 0, y: oy || 0, w: cw || 1, h: ch || 1 }, parts };
    } else if (['shape', 'rect', 'roundrect', 'oval'].includes(kind)) {
      const number = +(attr(typed, 'spt') || 0); if (kind === 'shape' && !content && !number && !attr(node, 'path') && !filled) return null;
      const geom = kind === 'oval' ? 'ellipse' : kind === 'roundrect' ? 'roundRect' : ({ 32: 'line', 5: 'triangle', 4: 'diamond', 13: 'rightArrow', 66: 'leftArrow', 67: 'downArrow', 68: 'upArrow' })[number] || 'rect';
      item = { type: 'shape', geom, adj: {}, custom: [], fill: geom === 'line' ? null : fill, line, turn, flipX: /x/.test(st.flip || ''), flipY: /y/.test(st.flip || ''), picture: null, text: null };
      if (content) { const pad = (attr(box, 'inset') || '').split(','), p = (i, d) => pad[i] ? len(pad[i], d) : d; item.box = { blocks: await words(content), anchor: { middle: 'ctr', bottom: 'b' }[st['v-text-anchor']] || 't', l: p(0, 7.2), t: p(1, 3.6), r: p(2, 7.2), b: p(3, 3.6), grow: /mso-fit-shape-to-text:t/.test(attr(box, 'style') || ''), wrap: true, turn: /vertical/.test(attr(box, 'style') || '') ? 'vert' : null }; }
    } else return null;
    if (/^(t|true|1)$/.test(attr(node, 'hr') || '')) { item.rule = true; if (!w) w = 0; h = h || 1.5; }
    return { item, x, y, w, h, st, wrap: kid(node, 'wrap') };
  }
  return async (node, words, object) => {
    const out = []; for (const t of node.getElementsByTagName('*')) if (t.localName === 'shapetype') types.set(attr(t, 'id'), t);
    for (const n of kids(node)) {
      if (n.localName === 'shapetype' || n.localName === 'OLEObject' || n.localName === 'control') { if (n.localName === 'control') book.notes.add('control'); continue; }
      const one = await shape(n, words).catch(error => { console.info('A drawing was left out: ' + error.message); book.notes.add('drawing'); return null; }); if (!one) continue;
      const { st, wrap } = one, a = { item: one.item, w: one.w, h: one.h, url: null };
      book.arts.push(a);
      if (!/absolute|relative/.test(st.position || '') || object) { a.inline = true; out.push(a); continue; }
      const from = (v, other) => ({ page: 'page', margin: 'margin', char: 'character', line: 'line', 'left-margin-area': 'leftMargin', 'right-margin-area': 'rightMargin', 'top-margin-area': 'topMargin', 'bottom-margin-area': 'bottomMargin', text: other })[v] || other, kind = wrap && attr(wrap, 'type'), z = +st['z-index'] || 0;
      const side = (align, at, rel, other) => ({ from: from(rel, other), align: align && align !== 'absolute' ? align : null, at, pct: null });
      Object.assign(a, { x: side(st['mso-position-horizontal'], len(st['margin-left'] || st.left) + one.x, st['mso-position-horizontal-relative'], 'column'), y: side(st['mso-position-vertical'], len(st['margin-top'] || st.top) + one.y, st['mso-position-vertical-relative'], 'paragraph'), wrap: kind === 'topAndBottom' ? 'rows' : /square|tight|through/.test(kind || '') ? 'square' : 'none', side: attr(wrap, 'side') || 'bothSides', behind: z < 0, order: z, inCell: true, overlap: true,
        dist: { l: len(st['mso-wrap-distance-left'], 9), r: len(st['mso-wrap-distance-right'], 9), t: len(st['mso-wrap-distance-top'], 0), b: len(st['mso-wrap-distance-bottom'], 0) } });
      out.push(a);
    }
    return out;
  };
}
