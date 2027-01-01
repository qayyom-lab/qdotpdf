// PowerPoint to PDF: reads a .pptx file. Everything a slide takes over from its layout, its master and the theme is
// filled in here, so that the drawing part (pptx-pages.js) gets finished shapes, pictures, tables and paragraphs in points.
import { Zip, attr, kid, kids, numAttr, onAttr, relAttr, relations, readTheme, val, toHsl, fromHsl, rgbOf, hexOf } from './xlsx-open.js?v=stage-1-62b';
import { artReader } from './xlsx-drawing.js?v=stage-1-62b';

const EMU = 12700, pt = v => v / EMU;

/* ---------- Colors ---------- */
const NAMED = { black: '000000', white: 'FFFFFF', red: 'FF0000', green: '008000', lime: '00FF00', blue: '0000FF', yellow: 'FFFF00', cyan: '00FFFF', aqua: '00FFFF', magenta: 'FF00FF', fuchsia: 'FF00FF', gray: '808080', grey: '808080', silver: 'C0C0C0', maroon: '800000', navy: '000080', olive: '808000', purple: '800080', teal: '008080', orange: 'FFA500', gold: 'FFD700', brown: 'A52A2A', pink: 'FFC0CB', ltGray: 'D3D3D3', lightGray: 'D3D3D3', dkGray: 'A9A9A9', darkGray: 'A9A9A9', dkBlue: '00008B', darkBlue: '00008B', dkRed: '8B0000', darkRed: '8B0000', dkGreen: '006400', darkGreen: '006400', ltBlue: 'ADD8E6', lightBlue: 'ADD8E6', skyBlue: '87CEEB', steelBlue: '4682B4', royalBlue: '4169E1', tomato: 'FF6347', coral: 'FF7F50', crimson: 'DC143C', indigo: '4B0082', violet: 'EE82EE', beige: 'F5F5DC', ivory: 'FFFFF0', khaki: 'F0E68C', salmon: 'FA8072', tan: 'D2B48C', turquoise: '40E0D0', whiteSmoke: 'F5F5F5' };
const linear = c => { c /= 255; return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4; }, screen = c => 255 * (c <= .0031308 ? c * 12.92 : 1.055 * Math.max(0, c) ** (1 / 2.4) - .055);
const safe = rgb => rgb.map(c => Math.max(0, Math.min(255, c)));
/** One color node. ctx: { theme, map }. own: the color a style puts in for “phClr”. */
function oneColor(c, ctx, own) {
  let hex = null, alpha = 1; const name = attr(c, 'val');
  switch (c.localName) {
    case 'srgbClr': hex = /^[0-9a-f]{6}$/i.test(name || '') ? name.toUpperCase() : null; break;
    case 'sysClr': hex = attr(c, 'lastClr') || (/^window$|btnFace|3dLight/i.test(name) ? 'FFFFFF' : '000000'); break;
    case 'schemeClr': if (name === 'phClr') { hex = own?.hex || '000000'; alpha = own?.alpha ?? 1; } else hex = ctx.theme.colors[ctx.map[name] || name] || '000000'; break;
    case 'prstClr': hex = NAMED[name] || NAMED[(name || '').replace(/^dk/, 'dark').replace(/^lt/, 'light')] || '808080'; break;
    case 'scrgbClr': hex = hexOf(safe(['r', 'g', 'b'].map(k => screen(numAttr(c, k, 0) / 1e5)))); break;
    case 'hslClr': hex = hexOf(safe(fromHsl([numAttr(c, 'hue', 0) / 216e5, numAttr(c, 'sat', 0) / 1e5, numAttr(c, 'lum', 0) / 1e5]))); break;
    default: return null;
  }
  if (!hex) return null;
  let rgb = rgbOf(hex);
  const hsl = change => { const v = toHsl(rgb); change(v); v[0] -= Math.floor(v[0]); v[1] = Math.max(0, Math.min(1, v[1])); v[2] = Math.max(0, Math.min(1, v[2])); rgb = safe(fromHsl(v)); };
  for (const m of kids(c)) {
    const v = numAttr(m, 'val', 0) / 1e5;
    switch (m.localName) {
      case 'alpha': alpha = v; break; case 'alphaMod': alpha *= v; break; case 'alphaOff': alpha += v; break;
      case 'lumMod': hsl(x => { x[2] *= v; }); break; case 'lumOff': hsl(x => { x[2] += v; }); break; case 'lum': hsl(x => { x[2] = v; }); break;
      case 'satMod': hsl(x => { x[1] *= v; }); break; case 'satOff': hsl(x => { x[1] += v; }); break; case 'sat': hsl(x => { x[1] = v; }); break;
      case 'hueMod': hsl(x => { x[0] *= v; }); break; case 'hueOff': hsl(x => { x[0] += v / 216; }); break; case 'hue': hsl(x => { x[0] = v / 216; }); break;
      case 'shade': rgb = safe(rgb.map(x => screen(linear(x) * v))); break;
      case 'tint': rgb = safe(rgb.map(x => screen(linear(x) * v + 1 - v))); break;
      case 'comp': hsl(x => { x[0] += .5; }); break; case 'inv': rgb = rgb.map(x => screen(1 - linear(x))); break;
      case 'gray': { const g = .299 * rgb[0] + .587 * rgb[1] + .114 * rgb[2]; rgb = [g, g, g]; break; }
    }
  }
  return { hex: hexOf(safe(rgb)), alpha: Math.max(0, Math.min(1, alpha)) };
}
const colorIn = (node, ctx, own) => { for (const c of kids(node)) { const v = oneColor(c, ctx, own); if (v) return v; } return null; };
/** null: nothing said; { none }; { hex, alpha }; { stops: [[at, hex, alpha]], angle, scaled, path, to }; { pattern, fore, back }; { blip } */
async function fillOf(node, ctx, own) {
  for (const n of kids(node)) switch (n.localName) {
    case 'noFill': return { none: true };
    case 'solidFill': return colorIn(n, ctx, own);
    case 'gradFill': {
      const stops = kids(kid(n, 'gsLst'), 'gs').map(g => { const c = colorIn(g, ctx, own); return c && [Math.max(0, Math.min(1, numAttr(g, 'pos', 0) / 1e5)), c.hex, c.alpha]; }).filter(Boolean).sort((a, b) => a[0] - b[0]);
      if (!stops.length) return null; const lin = kid(n, 'lin'), path = kid(n, 'path'), to = kid(path, 'fillToRect'), side = k => numAttr(to, k, 0) / 1e5;
      return { stops, hex: stops[0][1], alpha: stops[0][2], angle: numAttr(lin, 'ang', 0) / 6e4, scaled: onAttr(lin, 'scaled'), path: path ? attr(path, 'path') || 'circle' : null, to: to ? [side('l'), side('t'), 1 - side('r'), 1 - side('b')] : [0, 0, 1, 1], turns: onAttr(n, 'rotWithShape', true) };
    }
    case 'pattFill': return { pattern: attr(n, 'prst') || 'pct50', fore: colorIn(kid(n, 'fgClr'), ctx, own) || { hex: '000000', alpha: 1 }, back: colorIn(kid(n, 'bgClr'), ctx, own) || { hex: 'FFFFFF', alpha: 1 } };
    case 'blipFill': { const p = await blipOf(n, ctx); return p ? { blip: p } : null; }
    case 'grpFill': return { group: true };
  }
  return null;
}
/** A picture with its crop, its place in the shape and its color changes. */
async function blipOf(n, ctx) {
  const blip = kid(n, 'blip'); let image = null;
  const svg = blip && [...blip.getElementsByTagName('*')].find(e => e.localName === 'svgBlip');
  image = await ctx.image(relAttr(blip, 'embed')); if (!image && svg) image = await ctx.image(relAttr(svg, 'embed')); if (!image) return null;
  const rect = (node, k) => numAttr(node, k, 0) / 1e5, src = kid(n, 'srcRect'), stretch = kid(n, 'stretch/fillRect'), tile = kid(n, 'tile'), looks = [];
  for (const e of kids(blip)) switch (e.localName) {
    case 'grayscl': looks.push({ k: 'gray' }); break; case 'biLevel': looks.push({ k: 'two', at: numAttr(e, 'thresh', 5e4) / 1e5 }); break;
    case 'lum': looks.push({ k: 'lum', bright: numAttr(e, 'bright', 0) / 1e5, contrast: numAttr(e, 'contrast', 0) / 1e5 }); break;
    case 'duotone': { const c = kids(e).map(x => oneColor(x, ctx)).filter(Boolean); if (c.length > 1) looks.push({ k: 'duo', from: c[0].hex, to: c[1].hex }); break; }
    case 'clrChange': { const a = colorIn(kid(e, 'clrFrom'), ctx), b = colorIn(kid(e, 'clrTo'), ctx); if (a && b) looks.push({ k: 'swap', from: a.hex, to: b.hex, alpha: b.alpha }); break; }
  }
  return { image, looks, fade: numAttr(kid(blip, 'alphaModFix'), 'amt', 1e5) / 1e5, crop: src ? { l: rect(src, 'l'), t: rect(src, 't'), r: rect(src, 'r'), b: rect(src, 'b') } : null,
    place: stretch ? { l: rect(stretch, 'l'), t: rect(stretch, 't'), r: rect(stretch, 'r'), b: rect(stretch, 'b') } : null,
    tile: tile ? { x: pt(numAttr(tile, 'tx', 0)), y: pt(numAttr(tile, 'ty', 0)), sx: numAttr(tile, 'sx', 1e5) / 1e5, sy: numAttr(tile, 'sy', 1e5) / 1e5, flip: attr(tile, 'flip') || 'none', algn: attr(tile, 'algn') || 'tl' } : null };
}
const DASH = { dash: [4, 3], sysDash: [3, 1], dashDot: [4, 3, 1, 3], lgDash: [8, 3], lgDashDot: [8, 3, 1, 3], lgDashDotDot: [8, 3, 1, 3, 1, 3], sysDot: [1, 1], dot: [1, 3], sysDashDot: [3, 1, 1, 1], sysDashDotDot: [3, 1, 1, 1, 1, 1] };
/** What a line node says; only what is there, so that it can lie over the line of a style. */
async function lineOf(node, ctx, own) {
  if (!node) return null;
  const f = await fillOf(node, ctx, own), w = numAttr(node, 'w', null), out = {}, dash = kid(node, 'prstDash'), cust = kid(node, 'custDash'), end = k => { const e = kid(node, k); return e && { type: attr(e, 'type') || 'none', w: attr(e, 'w') || 'med', len: attr(e, 'len') || 'med' }; };
  if (f) out.fill = f.pattern ? f.fore : f.blip || f.group ? null : f; if (w !== null) out.width = pt(w);
  if (dash) out.dash = DASH[attr(dash, 'val')] || null; else if (cust) out.dash = kids(cust, 'ds').flatMap(d => [numAttr(d, 'd', 1e5) / 1e5, numAttr(d, 'sp', 1e5) / 1e5]);
  const cap = attr(node, 'cap'); if (cap) out.cap = { rnd: 1, sq: 2 }[cap] || 0; if (kid(node, 'round')) out.join = 1; else if (kid(node, 'bevel')) out.join = 2; else if (kid(node, 'miter')) out.join = 0;
  const head = end('headEnd'), tail = end('tailEnd'); if (head) out.head = head; if (tail) out.tail = tail; if (attr(node, 'cmpd')) out.cmpd = attr(node, 'cmpd');
  return out;
}
function effectsOf(list, ctx, own) {
  if (!list) return null; const out = {}, sh = kid(list, 'outerShdw'), glow = kid(list, 'glow'), soft = kid(list, 'softEdge'), pre = kid(list, 'prstShdw');
  if (sh || pre) { const n = sh || pre, c = colorIn(n, ctx, own); if (c) out.shadow = { ...c, blur: pt(numAttr(n, 'blurRad', 0)), dist: pt(numAttr(n, 'dist', 0)), dir: numAttr(n, 'dir', 0) / 6e4, sx: numAttr(n, 'sx', 1e5) / 1e5, sy: numAttr(n, 'sy', 1e5) / 1e5, kx: numAttr(n, 'kx', 0) / 6e4, ky: numAttr(n, 'ky', 0) / 6e4, algn: attr(n, 'algn') || 'b', turns: onAttr(n, 'rotWithShape', true) }; }
  if (glow) { const c = colorIn(glow, ctx, own), r = pt(numAttr(glow, 'rad', 0)); if (c && r) out.glow = { ...c, r }; }
  if (soft) out.soft = pt(numAttr(soft, 'rad', 0)); if (kid(list, 'reflection')) ctx.notes.add('reflection'); if (kid(list, 'innerShdw')) ctx.notes.add('inner');
  return out;
}

/* ---------- Shapes: the 187 standard outlines, and free ones ---------- */
let shapes; const loadShapes = () => shapes ||= fetch(new URL('./pptx-shapes.json?v=stage-1-62b', import.meta.url)).then(r => { if (!r.ok) throw Error('A part of this tool could not be loaded. Check your connection and try again.'); return r.json(); }).catch(error => { shapes = undefined; throw error; });
const LETTER = { moveTo: 'M', lnTo: 'L', cubicBezTo: 'C', quadBezTo: 'Q', arcTo: 'A', close: 'Z' }, SHADE = { none: 'n', lighten: 'l', lightenLess: 'k', darken: 'd', darkenLess: 'e' };
/** A free shape in the same short form as the table of standard shapes. */
function freeShape(node) {
  const list = name => kids(kid(node, name), 'gd').map(g => attr(g, 'name') + '=' + (attr(g, 'fmla') || 'val 0').trim().replace(/\s+/g, ' ')).join(';'), rect = kid(node, 'rect');
  return { a: list('avLst').replace(/=val /g, '='), g: list('gdLst'), r: rect ? ['l', 't', 'r', 'b'].map(k => attr(rect, k) || k).join(' ') : '', p: kids(kid(node, 'pathLst'), 'path').map(p => [(SHADE[attr(p, 'fill')] || '') + (attr(p, 'stroke') === '0' || attr(p, 'stroke') === 'false' ? 's' : ''), attr(p, 'w') || '', attr(p, 'h') || '',
    kids(p).filter(c => LETTER[c.localName]).map(c => [LETTER[c.localName], ...(c.localName === 'arcTo' ? ['wR', 'hR', 'stAng', 'swAng'].map(k => attr(c, k)) : kids(c, 'pt').flatMap(q => [attr(q, 'x'), attr(q, 'y')]))].join(' ')).join(',')].join('|')) };
}
async function geometryOf(pr) {
  const free = kid(pr, 'custGeom'); if (free) return { shape: freeShape(free), name: 'free' };
  const g = kid(pr, 'prstGeom'); if (!g) return null; const all = await loadShapes(), name = attr(g, 'prst') || 'rect';
  return { shape: all[name] || all.rect, name, adj: kids(kid(g, 'avLst'), 'gd').map(x => [attr(x, 'name'), (attr(x, 'fmla') || '').replace(/^val /, '')]) };
}

/* ---------- Text ---------- */
const spacing = n => { const pct = kid(n, 'spcPct'), pts = kid(n, 'spcPts'), share = v => /%$/.test(v) ? parseFloat(v) / 100 : +v / 1e5; return pct ? { pct: share(attr(pct, 'val')) } : pts ? { pts: numAttr(pts, 'val', 0) / 100 } : null; };
/** The look of letters, as far as one node says something about it. */
async function runLook(n, ctx, own) {
  if (!n) return {};
  const o = {}, num = (k, f) => { const v = numAttr(n, k, null); if (v !== null) o[f || k] = v; }, flag = (k, f) => { if (attr(n, k) !== null) o[f] = onAttr(n, k); };
  num('sz', 'size'); if (o.size) o.size /= 100; flag('b', 'bold'); flag('i', 'italic'); num('spc', 'spc'); num('kern', 'kern'); if (o.kern) o.kern /= 100; if (o.spc !== undefined) o.spc /= 100;
  const u = attr(n, 'u'), s = attr(n, 'strike'), cap = attr(n, 'cap'), base = attr(n, 'baseline'); if (u) o.underline = u === 'none' ? null : u; if (s) o.strike = s === 'noStrike' ? null : s; if (cap) o.caps = cap === 'none' ? null : cap; if (base !== null) o.rise = /%$/.test(base) ? parseFloat(base) / 100 : +base / 1e5;
  const fill = await fillOf(n, ctx, own); if (fill && !fill.blip && !fill.group) o.fill = fill.pattern ? fill.fore : fill;
  for (const c of kids(n)) switch (c.localName) {
    case 'latin': o.latin = attr(c, 'typeface'); break; case 'ea': o.ea = attr(c, 'typeface'); break; case 'cs': o.cs = attr(c, 'typeface'); break; case 'sym': o.sym = attr(c, 'typeface'); break;
    case 'highlight': o.mark = colorIn(c, ctx, own); break; case 'ln': o.edge = await lineOf(c, ctx, own); break; case 'uFill': o.underFill = await fillOf(c, ctx, own); break;
    case 'effectLst': { const e = effectsOf(c, ctx, own); o.effects = e; break; }
    case 'hlinkClick': o.link = ctx.link(c); break;
  }
  return o;
}
async function paraLook(n, ctx, own) {
  if (!n) return {};
  const o = {}, num = (k, f) => { const v = numAttr(n, k, null); if (v !== null) o[f] = pt(v); };
  num('marL', 'left'); num('marR', 'right'); num('indent', 'indent'); num('defTabSz', 'tab'); if (attr(n, 'algn')) o.align = attr(n, 'algn'); if (attr(n, 'rtl') !== null) o.rtl = onAttr(n, 'rtl');
  for (const c of kids(n)) switch (c.localName) {
    case 'lnSpc': o.line = spacing(c); break; case 'spcBef': o.before = spacing(c); break; case 'spcAft': o.after = spacing(c); break;
    case 'buNone': o.bullet = null; break; case 'buChar': o.bullet = { char: attr(c, 'char') || '•' }; break; case 'buAutoNum': o.bullet = { auto: attr(c, 'type') || 'arabicPeriod', start: numAttr(c, 'startAt', 1) }; break;
    case 'buBlip': { const p = await blipOf(c, ctx); o.bullet = p ? { picture: p } : { char: '•' }; break; }
    case 'buClr': o.bulletColor = colorIn(c, ctx, own); break; case 'buClrTx': o.bulletColor = null; break; case 'buFont': o.bulletFont = attr(c, 'typeface'); break; case 'buFontTx': o.bulletFont = null; break;
    case 'buSzPct': { const v = attr(c, 'val') || '100000'; o.bulletSize = { pct: /%$/.test(v) ? parseFloat(v) / 100 : +v / 1e5 }; break; } case 'buSzPts': o.bulletSize = { pts: numAttr(c, 'val', 1800) / 100 }; break; case 'buSzTx': o.bulletSize = null; break;
    case 'tabLst': o.tabs = kids(c, 'tab').map(t => ({ at: pt(numAttr(t, 'pos', 0)), align: attr(t, 'algn') || 'l' })).sort((a, b) => a.at - b.at); break;
  }
  return o;
}
const over = (...all) => { const out = {}; for (const o of all) if (o) for (const k in o) if (o[k] !== undefined) out[k] = o[k]; return out; };
/** The nine levels of a list style: [{ para, run }]. */
async function levels(node, ctx) {
  if (!node) return null; ctx.styles ||= new Map(); if (ctx.styles.has(node)) return ctx.styles.get(node);
  const base = kid(node, 'defPPr'), first = base && { para: await paraLook(base, ctx), run: await runLook(kid(base, 'defRPr'), ctx) }, out = [];
  for (let i = 1; i <= 9; i++) { const n = kid(node, 'lvl' + i + 'pPr'); out.push(n || first ? { para: over(first?.para, await paraLook(n, ctx)), run: over(first?.run, await runLook(kid(n, 'defRPr'), ctx)) } : null); }
  ctx.styles.set(node, out); return out;
}
const BODY = ['wrap', 'anchor', 'vert', 'rot', 'anchorCtr', 'numCol', 'spcCol', 'rtlCol', 'upright'];
/** Everything a text box needs. chain: list styles from the most general to the nearest one. */
async function textOf(body, bodies, chain, ctx, tone) {
  if (!body) return null;
  const box = { l: 7.2, r: 7.2, t: 3.6, b: 3.6 };
  for (const pr of [...bodies, kid(body, 'bodyPr')]) if (pr) {
    for (const k of BODY) if (attr(pr, k) !== null) box[k] = attr(pr, k); for (const [k, a] of [['l', 'lIns'], ['r', 'rIns'], ['t', 'tIns'], ['b', 'bIns']]) { const v = numAttr(pr, a, null); if (v !== null) box[k] = pt(v); }
    const fit = kid(pr, 'normAutofit'); if (fit) { box.scale = (parseFloat(attr(fit, 'fontScale') || 1e5) / (/%$/.test(attr(fit, 'fontScale') || '') ? 100 : 1e5)) || 1; box.less = (parseFloat(attr(fit, 'lnSpcReduction') || 0) / (/%$/.test(attr(fit, 'lnSpcReduction') || '') ? 100 : 1e5)) || 0; box.grow = false; } else if (kid(pr, 'noAutofit')) { box.scale = 1; box.less = 0; box.grow = false; } else if (kid(pr, 'spAutoFit')) { box.scale = 1; box.less = 0; box.grow = true; }
    const warp = kid(pr, 'prstTxWarp'); if (warp && !/^textNoShape$/.test(attr(warp, 'prst'))) ctx.notes.add('warp');
  }
  const styles = []; for (const n of [...chain, kid(body, 'lstStyle')]) { const l = Array.isArray(n) ? n : await levels(n, ctx); if (l) styles.push(l); }
  const paras = [];
  for (const p of kids(body, 'p')) {
    const ppr = kid(p, 'pPr'), level = Math.max(0, Math.min(8, numAttr(ppr, 'lvl', 0))), para = over({ left: 0, right: 0, indent: 0, align: 'l', tab: 72, bullet: null, line: { pct: 1 }, before: { pts: 0 }, after: { pts: 0 } }, ...styles.map(s => s[level]?.para), await paraLook(ppr, ctx));
    const base = over({ size: 18, latin: '+mn-lt', fill: { hex: ctx.theme.colors[ctx.map.tx1 || 'dk1'] || '000000', alpha: 1 } }, ...styles.map(s => s[level]?.run)); if (tone) { const own = over(...styles.slice(tone.after).map(s => s[level]?.run)); if (!own.fill && tone.fill) base.fill = tone.fill; if (!own.latin && tone.latin) base.latin = tone.latin; if (own.bold === undefined && tone.bold !== undefined) base.bold = tone.bold; if (own.italic === undefined && tone.italic !== undefined) base.italic = tone.italic; }
    const runs = [], look = async n => { const own = await runLook(n, ctx), r = over(base, own); if (r.link && !own.fill) { r.fill = { hex: ctx.theme.colors[ctx.map.hlink || 'hlink'] || '0000FF', alpha: 1 }; } else if (r.link) { const ext = n && [...n.getElementsByTagName('*')].some(e => e.localName === 'hlinkClr' && attr(e, 'val') === 'tx'); if (!ext) r.fill = { hex: ctx.theme.colors[ctx.map.hlink || 'hlink'] || '0000FF', alpha: 1 }; } if (r.link && !r.underline) r.underline = 'sng'; return r; };
    for (const r of kids(p)) {
      if (r.localName === 'r') runs.push({ t: (kid(r, 't')?.textContent || '').replace(/\r\n?|\n/g, ' '), look: await look(kid(r, 'rPr')) });
      else if (r.localName === 'br') runs.push({ t: '\v', look: await look(kid(r, 'rPr')) });
      else if (r.localName === 'fld') { const type = attr(r, 'type') || ''; runs.push({ t: kid(r, 't')?.textContent || '', look: await look(kid(r, 'rPr')), field: type === 'slidenum' ? 'number' : null }); }
      else if (r.localName === 'm' || r.localName === 'oMathPara' || r.localName === 'oMath') { const t = [...r.getElementsByTagName('*')].filter(e => e.localName === 't').map(e => e.textContent).join(''); ctx.notes.add('equation'); if (t) runs.push({ t, look: await look(null) }); }
    }
    paras.push({ ...para, level, runs, end: over(base, await runLook(kid(p, 'endParaRPr'), ctx)) });
  }
  return { box, paras, filled: paras.some(p => p.runs.some(r => r.t.trim() || r.field)) };
}

/* ---------- Tables ---------- */
const MEDIUM2 = { '5C22544A-7EE6-4342-B048-85BDC9FD1C3A': 'accent1', '21E4AEA4-8DFA-4A89-87EB-49C32662AFE0': 'accent2', 'F5AB1C69-6EDB-4FF4-983F-18BD219EF322': 'accent3', '00A15C55-8517-42AA-B614-E9B94910E393': 'accent4', '7DF18680-E054-41AD-8BC1-D1AEF772440D': 'accent5', '93296810-A885-4BE3-A3E7-6D5BEEA58F35': 'accent6', '073A0DAA-6AF3-43AB-8588-CEC1D06C72B9': 'dk1' };
/** The parts of a table style: { wholeTbl: { text, fill, edges }, band1H: … }. */
async function tableStyle(id, ctx, styles) {
  const out = {}, key = (id || '').replace(/[{}]/g, '').toUpperCase(), node = styles.get(key);
  if (!node) {
    const c = (name, tint) => { const hex = ctx.theme.colors[ctx.map[name] || name]; return { hex: tint ? hexOf(safe(rgbOf(hex).map(x => screen(linear(x) * tint + 1 - tint)))) : hex, alpha: 1 }; };
    if (MEDIUM2[key]) {
      const main = MEDIUM2[key], white = { fill: c('lt1'), width: 1 }, thick = { fill: c('lt1'), width: 3 }, strong = { text: { bold: true, fill: c('lt1') }, fill: c(main), edges: {} };
      Object.assign(out, { wholeTbl: { text: { fill: c('dk1') }, fill: c(main, .2), edges: { left: white, right: white, top: white, bottom: white, insideH: white, insideV: white } }, band1H: { fill: c(main, .4), edges: {} }, band1V: { fill: c(main, .4), edges: {} }, firstRow: { ...strong, edges: { bottom: thick } }, lastRow: { ...strong, edges: { top: thick } }, firstCol: strong, lastCol: strong });
    } else if (key === '5940675A-B579-460E-94D1-54222C63F5DA') { const line = { fill: c('tx1'), width: 1 }; out.wholeTbl = { text: { fill: c('tx1') }, edges: { left: line, right: line, top: line, bottom: line, insideH: line, insideV: line } }; }
    else out.wholeTbl = { text: { fill: c('tx1') }, edges: {} };
    return out;
  }
  for (const part of kids(node)) {
    const name = part.localName, tx = kid(part, 'tcTxStyle'), st = kid(part, 'tcStyle'), edges = {}, text = {};
    if (tx) { if (attr(tx, 'b')) text.bold = attr(tx, 'b') === 'on'; if (attr(tx, 'i')) text.italic = attr(tx, 'i') === 'on'; const c = colorIn(tx, ctx); if (c) text.fill = c; const f = kid(tx, 'fontRef'); if (f) text.latin = attr(f, 'idx') === 'major' ? '+mj-lt' : '+mn-lt'; }
    for (const e of kids(kid(st, 'tcBdr'))) { const ln = kid(e, 'ln'), ref = kid(e, 'lnRef'); if (ln) edges[e.localName] = { width: 1, ...await lineOf(ln, ctx) }; else if (ref) { const i = numAttr(ref, 'idx', 0); edges[e.localName] = i ? { ...ctx.theme.looks.lines[i - 1], fill: colorIn(ref, ctx) } : { fill: { none: true } }; } }
    const fr = kid(st, 'fillRef'), fill = kid(st, 'fill') ? await fillOf(kid(st, 'fill'), ctx) : fr ? await styleFill(fr, ctx) : null;
    if (name === 'tblBg') out.back = kid(part, 'fill') ? await fillOf(kid(part, 'fill'), ctx) : kid(part, 'fillRef') ? await styleFill(kid(part, 'fillRef'), ctx) : null; else out[name] = { text, fill, edges };
  }
  return out;
}
async function tableOf(node, ctx, deck) {
  const pr = kid(node, 'tblPr'), cols = kids(kid(node, 'tblGrid'), 'gridCol').map(c => pt(numAttr(c, 'w', 0))), on = k => onAttr(pr, k), trs = kids(node, 'tr');
  const style = await tableStyle(kid(pr, 'tableStyleId')?.textContent.trim() || '', ctx, deck.tableStyles), rows = [], last = trs.length - 1, firstRow = on('firstRow'), lastRow = on('lastRow'), firstCol = on('firstCol'), lastCol = on('lastCol');
  for (const [r, tr] of trs.entries()) {
    const cells = [], tcs = kids(tr, 'tc');
    for (const [c, tc] of tcs.entries()) {
      const parts = [style.wholeTbl], bandV = c - (firstCol ? 1 : 0), bandH = r - (firstRow ? 1 : 0), top = firstRow && r === 0, bottom = lastRow && r === last, left = firstCol && c === 0, right = lastCol && c === tcs.length - 1;
      if (on('bandCol') && !left && !right) parts.push(bandV % 2 ? style.band2V : style.band1V); if (on('bandRow') && !top && !bottom) parts.push(bandH % 2 ? style.band2H : style.band1H);
      if (left) parts.push(style.firstCol); if (right) parts.push(style.lastCol); if (top) parts.push(style.firstRow); if (bottom) parts.push(style.lastRow);
      if (top && left) parts.push(style.nwCell); if (top && right) parts.push(style.neCell); if (bottom && left) parts.push(style.swCell); if (bottom && right) parts.push(style.seCell);
      const use = parts.filter(Boolean), tp = kid(tc, 'tcPr'), side = async (k, name, inner) => { const own = await lineOf(kid(tp, k), ctx); let base = null; for (const p of use) { const whole = p === style.wholeTbl, e = (inner && (whole || /^band/.test('')) ? p.edges?.[whole ? inner : name] : p.edges?.[name]); if (e) base = e; } return own ? { width: 1, ...(own.fill ? {} : base || {}), ...own } : base; };
      const fill = await fillOf(tp, ctx) || use.reduce((a, p) => p.fill || a, null), tone = over(...use.map(p => p.text));
      cells.push({ span: numAttr(tc, 'gridSpan', 1), down: numAttr(tc, 'rowSpan', 1), skip: onAttr(tc, 'hMerge') || onAttr(tc, 'vMerge'), fill, edges: { l: await side('lnL', 'left', c > 0 && 'insideV'), r: await side('lnR', 'right', c < tcs.length - 1 && 'insideV'), t: await side('lnT', 'top', r > 0 && 'insideH'), b: await side('lnB', 'bottom', r < last && 'insideH'), down: await lineOf(kid(tp, 'lnTlToBr'), ctx), up: await lineOf(kid(tp, 'lnBlToTr'), ctx) },
        own: { l: !!kid(tp, 'lnL'), r: !!kid(tp, 'lnR'), t: !!kid(tp, 'lnT'), b: !!kid(tp, 'lnB') }, box: { l: pt(numAttr(tp, 'marL', 91440)), r: pt(numAttr(tp, 'marR', 91440)), t: pt(numAttr(tp, 'marT', 45720)), b: pt(numAttr(tp, 'marB', 45720)), anchor: attr(tp, 'anchor') || 't', vert: attr(tp, 'vert') || 'horz', wrap: 'square' },
        text: await textOf(kid(tc, 'txBody'), [], [deck.defaults], ctx, { ...tone, after: 1 }) });
    }
    rows.push({ h: pt(numAttr(tr, 'h', 0)), cells });
  }
  return { cols, rows, back: style.back, rtl: on('rtl') };
}

/* ---------- Shapes of a slide ---------- */
async function styleFill(ref, ctx) {
  const i = numAttr(ref, 'idx', 0), own = colorIn(ref, ctx); if (!i) return { none: true };
  const list = kid(ctx.theme.root, 'themeElements/fmtScheme/' + (i > 1000 ? 'bgFillStyleLst' : 'fillStyleLst')), n = kids(list)[(i > 1000 ? i - 1001 : i - 1)]; if (!n) return own;
  return await fillOf({ children: [n] }, i > 1000 || true ? { ...ctx, image: ctx.theme.image } : ctx, own) || own;
}
const KINDS = { ctrTitle: 'title', subTitle: 'body', obj: 'body', tbl: 'body', chart: 'body', clipArt: 'body', dgm: 'body', media: 'body', pic: 'body', vertTitle: 'title', vertBody: 'body' };
const places = tree => { const out = []; for (const n of kids(tree)) { const ph = phOf(n); if (ph) out.push({ node: n, ...ph }); } return out; };
const phOf = n => { const ph = kid(n, 'nvSpPr/nvPr/ph') || kid(n, 'nvPicPr/nvPr/ph') || kid(n, 'nvGraphicFramePr/nvPr/ph'); return ph && { type: attr(ph, 'type') || 'obj', idx: attr(ph, 'idx') || '0' }; };
function matching(list, ph, byType) {
  if (!ph) return null; const same = t => (KINDS[t] || t);
  return (!byType && list.find(p => p.idx === ph.idx && (ph.idx !== '0' || same(p.type) === same(ph.type)))) || list.find(p => p.type === ph.type) || list.find(p => same(p.type) === same(ph.type)) || null;
}
const rectOf = xfrm => { const o = kid(xfrm, 'off'), e = kid(xfrm, 'ext'); return o && e ? { x: pt(numAttr(o, 'x', 0)), y: pt(numAttr(o, 'y', 0)), w: pt(numAttr(e, 'cx', 0)), h: pt(numAttr(e, 'cy', 0)) } : null; };
const TREE = ['sp', 'pic', 'cxnSp', 'grpSp', 'graphicFrame', 'contentPart'];
/** AlternateContent: PowerPoint itself draws the newer form; here the older one is used where only that can be read. */
function members(tree) {
  const out = []; for (const n of tree?.children || []) {
    if (n.localName !== 'AlternateContent') { if (TREE.includes(n.localName)) out.push(n); continue; }
    const all = [...n.children], choice = all.find(c => c.localName === 'Choice'), fall = all.find(c => c.localName === 'Fallback'), inner = c => [...c?.children || []].filter(x => TREE.includes(x.localName)), known = c => inner(c).length && inner(c).every(x => !['contentPart'].includes(x.localName) && !(x.localName === 'graphicFrame' && !/\/(table|chart|diagram|ole)$/.test(attr(kid(x, 'graphic/graphicData'), 'uri') || '')) && ![...x.getElementsByTagName('*')].some(e => e.localName === 'oMath' || e.localName === 'am3d'));
    out.push(...(known(choice) || !inner(fall).length ? inner(choice) : inner(fall)));
  }
  return out;
}
async function shapeOf(n, ctx, deck, owner) {
  const nv = kid(n, 'nvSpPr') || kid(n, 'nvPicPr') || kid(n, 'nvGraphicFramePr') || kid(n, 'nvGrpSpPr') || kid(n, 'nvCxnSpPr'), c = kid(nv, 'cNvPr'); if (onAttr(c, 'hidden')) return null;
  const ph = phOf(n); if (ph && owner !== 'slide') return null; // empty places of a layout or master never print
  const up = ph ? [matching(owner === 'slide' ? ctx.layoutPlaces : [], ph)] : []; if (ph) { const m = matching(ctx.masterPlaces, up[0] || ph, true); up.push(m); }
  const above = up.filter(Boolean).map(p => p.node), near = [n, ...above], prs = near.map(x => kid(x, 'spPr') || kid(x, 'grpSpPr')), pr = prs[0];
  const xfrm = near.map((x, i) => kid(prs[i], 'xfrm') || kid(x, 'xfrm')).find(x => x && kid(x, 'ext')), rect = rectOf(xfrm), base = { name: attr(c, 'name') || '', alt: attr(c, 'descr') || '', rect, turn: numAttr(xfrm, 'rot', 0) / 6e4, flipX: onAttr(xfrm, 'flipH'), flipY: onAttr(xfrm, 'flipV'), link: kid(c, 'hlinkClick') ? ctx.link(kid(c, 'hlinkClick')) : null, ph: ph?.type };
  if (!rect) return null;
  const first = async read => { for (const p of prs) { const v = p && await read(p); if (v) return v; } return null; };
  if (n.localName === 'grpSp') {
    const co = kid(xfrm, 'chOff'), ce = kid(xfrm, 'chExt'), list = []; for (const m of members(n)) { const s = await shapeOf(m, ctx, deck, owner).catch(error => left(ctx, error)); if (s) list.push(s); }
    return { ...base, type: 'group', inner: ce ? { x: pt(numAttr(co, 'x', 0)), y: pt(numAttr(co, 'y', 0)), w: pt(numAttr(ce, 'cx', 0)), h: pt(numAttr(ce, 'cy', 0)) } : rect, list, fill: await fillOf(pr, ctx) };
  }
  if (n.localName === 'graphicFrame') {
    const data = kid(n, 'graphic/graphicData'), uri = attr(data, 'uri') || '';
    if (/\/table$/.test(uri)) return { ...base, type: 'table', table: await tableOf(kid(data, 'tbl'), ctx, deck) };
    if (/\/chart$/.test(uri)) { const chart = (await ctx.art.chart(relAttr(kids(data, 'chart')[0], 'id')))?.chart; if (chart) { chart.slide = true; chart.line ||= { none: true }; chart.fill ||= { none: true }; } /* on a slide a chart has no paper of its own */ return { ...base, type: chart ? 'chart' : 'empty', chart }; }
    if (/\/diagram$/.test(uri)) return { ...base, type: 'group', ...await smartArt(data, ctx, deck, rect) };
    const pic = [...data?.getElementsByTagName('*') || []].find(e => e.localName === 'pic'); if (pic) { const s = await shapeOf(pic, ctx, deck, owner); if (s) return { ...s, rect, turn: base.turn }; }
    ctx.notes.add(/ole|chartex/.test(uri) ? /ole/.test(uri) ? 'object' : 'chart' : 'drawing'); return { ...base, type: 'empty' };
  }
  const st = near.map(x => kid(x, 'style')).find(Boolean), ref = k => kid(st, k), lr = ref('lnRef'), fr = ref('fillRef'), er = ref('effectRef'), tr = ref('fontRef');
  let line = null; if (lr) { const i = numAttr(lr, 'idx', 0); if (i) line = { ...ctx.theme.looks.lines[i - 1] || { width: .75 }, fill: colorIn(lr, ctx) }; } for (const p of prs.slice().reverse()) { const own = await lineOf(kid(p, 'ln'), ctx); if (own) line = { width: .75, ...line, ...own }; }
  let effects = null; for (const p of prs) if (p && kid(p, 'effectLst')) { effects = effectsOf(kid(p, 'effectLst'), ctx); break; } if (!effects && er && numAttr(er, 'idx', 0)) effects = effectsOf(ctx.theme.looks.effects[numAttr(er, 'idx', 0) - 1], ctx, colorIn(er, ctx));
  const geom = await first(geometryOf) || await geometryOf({ children: [] }) || { shape: (await loadShapes()).rect, name: 'rect' };
  if (n.localName === 'pic') {
    const pic = await blipOf(kid(n, 'blipFill'), ctx); if (!pic) return null;
    return { ...base, type: 'shape', geom, fill: { blip: pic }, back: await fillOf(pr, ctx), line, effects, text: null, picture: true };
  }
  let fill = await first(p => fillOf(p, ctx)); if (!fill && fr) fill = await styleFill(fr, ctx); if (fill?.group) fill = { group: true };
  if (!fill && attr(n, 'useBgFill') && onAttr(n, 'useBgFill')) fill = { behind: true };
  const body = kid(n, 'txBody'), kind = ph && (KINDS[ph.type] || ph.type), master = deck.masters.get(ctx.master), styles = ph && kid(master?.root, 'txStyles/' + (kind === 'title' ? 'titleStyle' : kind === 'body' ? 'bodyStyle' : 'otherStyle'));
  const chain = [deck.defaults, ...(styles ? [styles] : []), ...above.slice().reverse().map(x => kid(x, 'txBody/lstStyle')).filter(Boolean)], tone = tr && { fill: colorIn(tr, ctx), latin: attr(tr, 'idx') === 'major' ? '+mj-lt' : attr(tr, 'idx') === 'minor' ? '+mn-lt' : undefined, after: 1 };
  const text = await textOf(body, above.slice().reverse().map(x => kid(x, 'txBody/bodyPr')), chain, ctx, tone);
  return { ...base, type: 'shape', geom, fill, line, effects, text: text?.filled ? text : null };
}
const left = (ctx, error) => { console.info('Left out: ' + error.message); ctx.notes.add('drawing'); return null; };
/** SmartArt: PowerPoint keeps a finished drawing of it beside the data. */
async function smartArt(data, ctx, deck, rect) {
  const ids = kids(data, 'relIds')[0], part = ctx.rels.get(relAttr(ids, 'dm'))?.target, root = part && await ctx.zip.xml(part).catch(() => null), ext = root && [...root.getElementsByTagName('*')].find(e => e.localName === 'dataModelExt'), target = ctx.rels.get(attr(ext, 'relId'))?.target, drawing = target && await ctx.zip.xml(target).catch(() => null);
  if (!drawing) { ctx.notes.add('smartart'); return { type: 'empty' }; }
  const own = { ...ctx, ...await partTools(ctx.zip, target, ctx, deck) }, list = []; for (const m of members(kid(drawing, 'spTree'))) { const s = await shapeOf(m, own, deck, 'slide').catch(error => left(ctx, error)); if (!s) continue; const t = rectOf(kid(m, 'txXfrm')); if (t && s.text) s.textRect = { x: t.x - s.rect.x, y: t.y - s.rect.y, w: t.w, h: t.h, turn: numAttr(kid(m, 'txXfrm'), 'rot', 0) / 6e4 }; list.push(s); }
  return { inner: { x: 0, y: 0, w: rect.w, h: rect.h }, list, turn: 0, flipX: false, flipY: false };
}

/* ---------- The file ---------- */
/** Pictures and links of one part of the file. */
async function partTools(zip, part, shared, deck) {
  const rels = await relations(zip, part), art = artReader(zip, rels, deck.chartBook(shared), { notes: { add: n => shared.notes.add(n) } });
  const image = async id => { const target = rels.get(id)?.target; if (!target) return null; if (!deck.images.has(target)) deck.images.set(target, (async () => { const bytes = await zip.read(target).catch(() => null); if (!bytes?.length) return null; const { readPicture } = await import('./pptx-pictures.js?v=stage-1-62b'); return readPicture(bytes, shared.notes); })()); return deck.images.get(target); };
  const link = n => { const action = attr(n, 'action') || '', rel = rels.get(relAttr(n, 'id')); if (/hlinksldjump/.test(action)) return rel ? { slide: rel.target } : null; const jump = /hlinkshowjump\?jump=(\w+)/.exec(action); if (jump) return { jump: jump[1] }; const url = rel?.external || /^(https?|mailto|tel|ftp):/i.test(rel?.target || '') ? rel?.url || rel?.target : null; return url && /^(https?|mailto|tel|ftp):/i.test(url) ? { url } : null; };
  return { rels, art, image, link, part, zip };
}
const PLAIN = { bg1: 'lt1', tx1: 'dk1', bg2: 'lt2', tx2: 'dk2' };
const mapOf = (node, old) => { if (!node) return old; const out = {}; for (const a of node.attributes) out[a.name] = a.value; return out; };
async function themeOf(zip, part, deck) {
  if (!deck.themes.has(part)) deck.themes.set(part, (async () => {
    const theme = await readTheme(zip, part); theme.root = part && await zip.xml(part).catch(() => null); const fmt = kid(theme.root, 'themeElements/fmtScheme'), fonts = kid(theme.root, 'themeElements/fontScheme');
    theme.faces = {}; for (const [k, n] of [['mj', 'majorFont'], ['mn', 'minorFont']]) { const f = kid(fonts, n); for (const s of ['latin', 'ea', 'cs']) theme.faces['+' + k + '-' + (s === 'latin' ? 'lt' : s)] = val(f, s, 'typeface') || ''; const arab = kids(f, 'font').find(x => attr(x, 'script') === 'Arab'); if (!theme.faces['+' + k + '-cs'] && arab) theme.faces['+' + k + '-cs'] = attr(arab, 'typeface'); }
    const ctx = { theme, map: PLAIN, notes: new Set() }; const tools = part ? await partTools(zip, part, ctx, deck) : {}; theme.image = tools.image || (async () => null);
    theme.looks = { lines: [], effects: kids(kid(fmt, 'effectStyleLst'), 'effectStyle').map(e => kid(e, 'effectLst')) }; for (const ln of kids(kid(fmt, 'lnStyleLst'), 'ln')) theme.looks.lines.push({ width: .75, ...await lineOf(ln, { ...ctx, ...tools }) });
    return theme;
  })());
  return deck.themes.get(part);
}
const relOf = (rels, type) => [...rels.values()].find(r => r.type === type)?.target;
const lockedError = 'This file could not be read as a PowerPoint presentation.';
/** Reads the whole presentation: { size, slides: [{ n, hidden, title, under, list, back }], fonts }. */
export async function openPresentation(bytes, { pause = async () => {}, say = () => {} } = {}) {
  let zip; try { zip = new Zip(bytes); } catch { throw Error('This file is damaged or is not a PowerPoint file.'); }
  const top = await relations(zip, ''), main = relOf(top, 'officeDocument') || 'ppt/presentation.xml', root = await zip.xml(main); if (!root || root.localName !== 'presentation') throw Error(lockedError);
  const rels = await relations(zip, main), size = kid(root, 'sldSz'), deck = { zip, size: { w: pt(numAttr(size, 'cx', 12192000)), h: pt(numAttr(size, 'cy', 6858000)) }, slides: [], notes: new Set(), images: new Map(), themes: new Map(), masters: new Map(), layouts: new Map(), defaults: kid(root, 'defaultTextStyle'), tableStyles: new Map(), first: numAttr(root, 'firstSlideNum', 1), artFonts: [] };
  deck.chartBook = ctx => ({ slide: true, theme: { ...ctx.theme, colors: { ...ctx.theme.colors, ...Object.fromEntries(Object.entries(ctx.map).map(([k, v]) => [k, ctx.theme.colors[v]])) } }, sheets: [], names: new Map(), styles: {} });
  const tables = relOf(rels, 'tableStyles'), ts = tables && await zip.xml(tables).catch(() => null); for (const s of kids(ts, 'tblStyle')) deck.tableStyles.set((attr(s, 'styleId') || '').replace(/[{}]/g, '').toUpperCase(), s);
  const props = relOf(top, 'core-properties') || relOf(top, 'metadata/core-properties') || 'docProps/core.xml', core = await zip.xml(props).catch(() => null); deck.title = kids(core, 'title')[0]?.textContent.trim() || '';
  deck.embedded = kids(kid(root, 'embeddedFontLst'), 'embeddedFont').map(f => ({ name: val(f, 'font', 'typeface'), files: Object.fromEntries(['regular', 'bold', 'italic', 'boldItalic'].map(k => [k, rels.get(relAttr(kid(f, k), 'id'))?.target]).filter(x => x[1])) }));
  const ids = kids(kid(root, 'sldIdLst'), 'sldId'); if (!ids.length) throw Error('This presentation has no slides.'); let last = performance.now();
  for (const [i, id] of ids.entries()) {
    const part = rels.get(relAttr(id, 'id'))?.target; if (!part) continue;
    say('Reading slide ' + (i + 1) + ' of ' + ids.length + '…', i, ids.length); if (performance.now() - last > 60) { await pause(); last = performance.now(); }
    const s = await readSlide(zip, part, deck).catch(error => { console.error(error); deck.notes.add('slide'); return { under: [], list: [], back: null, title: '' }; });
    deck.slides.push({ ...s, part, n: deck.slides.length, number: deck.first + deck.slides.length });
  }
  return deck;
}
async function readSlide(zip, part, deck) {
  const root = await zip.xml(part), rels = await relations(zip, part), layoutPart = relOf(rels, 'slideLayout'), layoutRels = layoutPart ? await relations(zip, layoutPart) : new Map(), masterPart = relOf(layoutRels, 'slideMaster'), masterRels = masterPart ? await relations(zip, masterPart) : new Map();
  const get = async (map, p) => { if (!p) return null; if (!map.has(p)) map.set(p, { root: await zip.xml(p) }); return map.get(p); }, layout = await get(deck.layouts, layoutPart), master = await get(deck.masters, masterPart);
  const own = r => relOf(r, 'themeOverride'), theme = await themeOf(zip, relOf(masterRels, 'theme') || 'ppt/theme/theme1.xml', deck), base = mapOf(kid(master?.root, 'clrMap'), PLAIN); void own;
  const mapIn = (r, old) => mapOf(kid(r, 'clrMapOvr/overrideClrMapping'), old), layoutMap = mapIn(layout?.root, base), slideMap = mapIn(root, layoutMap), shared = map => ({ theme, map, notes: deck.notes, master: masterPart });
  const tree = r => kid(r, 'cSld/spTree'), layoutPlaces = places(tree(layout?.root)), masterPlaces = places(tree(master?.root));
  const ctx = async (p, map) => { const s = shared(map); return { ...s, ...await partTools(zip, p, s, deck), layoutPlaces, masterPlaces }; };
  const read = async (r, c, owner) => { const out = []; for (const n of members(tree(r))) { const s = await shapeOf(n, c, deck, owner).catch(error => { console.error(error); return left(c, error); }); if (s) out.push(s); } deck.artFonts.push(...c.art.fonts()); return out; };
  const here = await ctx(part, slideMap), lc = layout && await ctx(layoutPart, slideMap), mc = master && await ctx(masterPart, slideMap), under = [];
  const shown = onAttr(root, 'showMasterSp', true); if (shown && layout) { if (master && onAttr(layout.root, 'showMasterSp', true)) under.push(...await read(master.root, mc, 'master')); under.push(...await read(layout.root, lc, 'layout')); }
  let back = null; for (const [r, c] of [[root, here], [layout?.root, lc], [master?.root, mc]]) { const bg = kid(r, 'cSld/bg'); if (!bg) continue; const pr = kid(bg, 'bgPr'), ref = kid(bg, 'bgRef'); back = pr ? await fillOf(pr, c) : ref ? await styleFill(ref, c) : null; if (back) break; }
  const list = await read(root, here, 'slide'), head = list.find(s => /title/i.test(s.ph || '') && s.text), words = t => t.paras.map(p => p.runs.map(r => r.t).join('')).join(' ').replace(/[\v\s]+/g, ' ').trim();
  const biggest = list.filter(s => s.text).map(s => ({ s, size: Math.max(...s.text.paras.flatMap(p => p.runs.filter(r => r.t.trim()).map(r => r.look.size))) })).sort((a, b) => b.size - a.size)[0];
  const notesPart = relOf(rels, 'notesSlide'); if (kid(root, 'timing')) deck.notes.add('moves'); if (list.some(s => s.media)) deck.notes.add('media');
  return { hidden: !onAttr(root, 'show', true), title: (head ? words(head.text) : biggest ? words(biggest.s.text) : '').slice(0, 120), back, under, list, notesPart, theme };
}
