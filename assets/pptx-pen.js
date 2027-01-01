// PowerPoint to PDF: the pen of Excel to PDF with what slides need more: any turn and mirror, see-through color blends, patterns, line ends, jumps.
import { Pen } from './xlsx-pen.js?v=stage-1-61d';
const n = v => { const t = v.toFixed(3); return t.includes('.') ? t.replace(/\.?0+$/, '') || '0' : t; }, rgb = hex => [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
const times = ([a, b, c, d, e, f], [A, B, C, D, E, F]) => [a * A + b * C, a * B + b * D, c * A + d * C, c * B + d * D, e * A + f * C + E, e * B + f * D + F]; // first one, then the other
export const rectList = (x, y, w, h) => [['M', x, y], ['L', x + w, y], ['L', x + w, y + h], ['L', x, y + h], ['Z']];
/** PowerPoint mixes colors as light, not as numbers: a few steps in between give the same look. */
const light = v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4, number = v => v <= .0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - .055;
function mixedAsLight(f) {
  if (f.even) return f; const out = []; f.stops.forEach((s, i) => { const b = f.stops[i - 1]; if (b && b[1] !== s[1] && s[0] - b[0] > .001) { const from = rgb(b[1]).map(light), to = rgb(s[1]).map(light); for (let k = 1; k < 16; k++) { const q = (1 - Math.cos(Math.PI * k / 16)) / 2; out.push([b[0] + (s[0] - b[0]) * k / 16, from.map((v, j) => Math.round(number(v + (to[j] - v) * q) * 255).toString(16).padStart(2, '0')).join('').toUpperCase(), b[2] + (s[2] - b[2]) * k / 16]); } } out.push(s); }); return { ...f, stops: out, even: true };
}
export class SlidePen extends Pen {
  constructor(book, width, height) { super(book, width, height); this.m = [1, 0, 0, -1, 0, height]; this.saved = []; this.jumps = []; this.used.Pattern = new Map(); }
  push(scale = 1, x = 0, y = 0) { this.saved.push(this.m); super.push(scale, x, y); this.m = times([scale, 0, 0, scale, x, y], this.m); }
  turn(degrees, x, y) { this.saved.push(this.m); super.turn(degrees, x, y); const a = degrees * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); this.m = times([c, s, -s, c, x, y], this.m); }
  clip(x, y, w, h) { this.saved.push(this.m); super.clip(x, y, w, h); }
  pop() { super.pop(); this.m = this.saved.pop(); }
  /** Turned and mirrored around the middle of a box, whose corner becomes 0, 0. */
  place(box, degrees = 0, flipX, flipY) { const a = degrees * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), fx = flipX ? -1 : 1, fy = flipY ? -1 : 1, M = times([1, 0, 0, 1, -box.w / 2, -box.h / 2], [fx * c, fx * s, -fy * s, fy * c, box.x + box.w / 2, box.y + box.h / 2]); this.saved.push(this.m); (this.stack ||= []).push(this.at); this.out.push('q ' + M.map(v => v.toFixed(5)).join(' ') + ' cm'); this.m = times(M, this.m); this.fill = this.line = ''; }
  inside(list) { this.saved.push(this.m); (this.stack ||= []).push(this.at); this.out.push('q ' + Pen.shape(list) + ' W* n'); this.fill = this.line = ''; }
  name(kind, letter, object) { const map = this.used[kind], id = letter + (map.size + 1); map.set(id, this.book.doc.context.register(object)); return id; }
  box(x, y, w, h) { const p = [[x, y], [x + w, y], [x, y + h], [x + w, y + h]].map(([X, Y]) => [X * this.m[0] + Y * this.m[2] + this.m[4], X * this.m[1] + Y * this.m[3] + this.m[5]]), xs = p.map(q => q[0]), ys = p.map(q => q[1]); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; }
  link(to, x, y, w, h) { if (to?.url) this.links.push({ url: to.url, box: this.box(x, y, w, h) }); else if (to) this.jumps.push({ to, box: this.box(x, y, w, h) }); }
  /** The blend of a gradient fill over a box. part: 1 to 3 = color, 'alpha' = how solid. */
  blend(f, { x, y, w, h }, alpha) {
    const { context } = this.book.doc, list = f.stops.slice(), value = s => alpha ? [s[2]] : rgb(s[1]); if (list[0][0] > 0) list.unshift([0, ...list[0].slice(1)]); if (list[list.length - 1][0] < 1) list.push([1, ...list[list.length - 1].slice(1)]);
    const parts = list.slice(1).map((s, i) => context.obj({ FunctionType: 2, Domain: [0, 1], C0: value(list[i]), C1: value(s), N: 1 })), Function = parts.length === 1 ? parts[0] : context.obj({ FunctionType: 3, Domain: [0, 1], Functions: parts, Bounds: list.slice(1, -1).map(s => s[0]), Encode: parts.flatMap(() => [0, 1]) }); let Coords, type = 2;
    if (f.path) { type = 3; const [l, t, r, b] = f.to, cx = x + w * (l + r) / 2, cy = y + h * (t + b) / 2; Coords = [cx, cy, 0, cx, cy, Math.hypot(Math.max(cx - x, x + w - cx), Math.max(cy - y, y + h - cy)) || 1]; }
    else { let a = f.angle * Math.PI / 180; if (f.scaled) a = Math.atan2(Math.sin(a) * w, Math.cos(a) * h); const cx = x + w / 2, cy = y + h / 2, c = Math.cos(a), s = Math.sin(a), reach = (Math.abs(c) * w + Math.abs(s) * h) / 2 || .01; Coords = [cx - c * reach, cy - s * reach, cx + c * reach, cy + s * reach]; }
    return context.obj({ ShadingType: type, ColorSpace: alpha ? 'DeviceGray' : 'DeviceRGB', Coords, Function, Extend: [true, true] });
  }
  /** Lines or letters in a blend: sets it as the color in use. */
  blendColor(f, box, stroke, hex) {
    f = mixedAsLight(f);
    const { context } = this.book.doc, id = this.name('Pattern', 'P', context.obj({ PatternType: 2, Shading: this.blend(f, box), Matrix: this.m.map(v => +v.toFixed(5)) })); this.out.push(stroke ? '/Pattern CS /' + id + ' SCN' : '/Pattern cs /' + id + ' scn'); this[stroke ? 'line' : 'fill'] = hex;
  }
  flow(list, f, box) {
    f = mixedAsLight(f);
    const { context } = this.book.doc; this.inside(list);
    if (f.stops.some(s => s[2] < 1)) {
      const { PDFName } = PDFLib, shade = context.register(this.blend(f, box, true)), form = context.stream('/S0 sh', { Type: 'XObject', Subtype: 'Form', BBox: [box.x - 1, box.y - 1, box.x + box.w + 1, box.y + box.h + 1], Group: { S: 'Transparency', CS: 'DeviceGray' }, Resources: { Shading: { S0: shade } } });
      const gs = this.name('ExtGState', 'M', context.obj({ Type: 'ExtGState', SMask: { S: 'Luminosity', G: context.register(form) } })); void PDFName; this.out.push('/' + gs + ' gs');
    }
    if (f.path && /rect|shape/.test(f.path)) { const [l, t, r, b] = f.to, steps = 64, at = (p, k) => { const s = f.stops; let i = 1; while (i < s.length - 1 && s[i][0] < p) i++; const a = s[i - 1] || s[0], c = s[i] || a, q = c[0] > a[0] ? Math.max(0, Math.min(1, (p - a[0]) / (c[0] - a[0]))) : 1; return rgb(a[1])[k] + (rgb(c[1])[k] - rgb(a[1])[k]) * q; }; for (let i = steps; i > 0; i--) { const p = i / steps, q = (i - .5) / steps; this.out.push([0, 1, 2].map(k => n(at(q, k))).join(' ') + ' rg ' + [box.x + box.w * l * (1 - p), box.y + box.h * t * (1 - p), box.w * (1 - (l + 1 - r) * (1 - p)), box.h * (1 - (t + 1 - b) * (1 - p))].map(n).join(' ') + ' re f'); } this.fill = ''; }
    else { const s = this.name('Shading', 'S', this.blend(f, box)); this.out.push('/' + s + ' sh'); }
    this.pop();
  }
  pattern(list, f) {
    const { context } = this.book.doc, key = f.pattern + f.fore.hex + f.back.hex; this.book.tiles ||= new Map();
    const u = .75, dots = tile(f.pattern), body = rgb(f.back.hex).map(n).join(' ') + ' rg 0 0 ' + n(8 * u) + ' ' + n(8 * u) + ' re f ' + rgb(f.fore.hex).map(n).join(' ') + ' rg ' + dots.map(([x, y, w]) => [x * u, y * u, w * u, u].map(n).join(' ') + ' re').join(' ') + ' f';
    const Matrix = [1, 0, 0, -1, 0, this.height]; if (!this.book.tiles.has(key)) this.book.tiles.set(key, context.register(context.stream(body, { Type: 'Pattern', PatternType: 1, PaintType: 1, TilingType: 1, BBox: [0, 0, 8 * u, 8 * u], XStep: 8 * u, YStep: 8 * u, Resources: {}, Matrix })));
    const id = 'T' + [...this.book.tiles.keys()].indexOf(key); this.used.Pattern.set(id, this.book.tiles.get(key)); this.out.push('/Pattern cs /' + id + ' scn ' + Pen.shape(list) + ' f*'); this.fill = '';
  }
  stroke(list, { hex, width, dash, cap = 0, join = 1, blend, box }) { if (blend) this.blendColor(blend, box, true, hex); else this.color(hex, true); this.out.push(n(width) + ' w [' + (dash || []).map(n).join(' ') + '] 0 d ' + cap + ' J ' + join + ' j 8 M ' + Pen.shape(list) + ' S'); }
  solid(list, hex) { this.color(hex); this.out.push(Pen.shape(list) + ' f*'); }
  async pictureIn(image, x, y, w, h) { const { ref, name } = await this.book.picture(image); this.used.XObject.set(name, ref); this.out.push('q ' + [w, 0, 0, -h, x, y + h].map(n).join(' ') + ' cm /' + name + ' Do Q'); }
}
/** The 8 x 8 dots of a Windows pattern, as short rows. */
const ORDER = [0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38, 60, 28, 52, 20, 62, 30, 54, 22, 3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7, 39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29, 53, 21];
function tile(name) {
  const pct = /^pct(\d+)$/.exec(name), m = (v, k) => ((v % k) + k) % k, on = name === 'pct20' ? (x, y) => x % 4 === 0 && y % 4 === 0 || x % 4 === 2 && y % 4 === 2 : name === 'pct5' ? (x, y) => x === y && x % 4 === 0 : name === 'pct10' ? (x, y) => x === 0 && y % 4 === 0 || x === 4 && y % 4 === 2 : pct ? (x, y) => ORDER[y * 8 + x] < +pct[1] / 100 * 64 : {
    horz: (x, y) => y === 0, vert: x => x === 0, ltHorz: (x, y) => y % 4 === 0, ltVert: x => x % 4 === 0, narHorz: (x, y) => y % 2 === 0, narVert: x => x % 2 === 0, dkHorz: (x, y) => y % 4 < 2, dkVert: x => x % 4 < 2, cross: (x, y) => x === 0 || y === 0, smGrid: (x, y) => x % 4 === 0 || y % 4 === 0, lgGrid: (x, y) => x === 0 || y === 0, dotGrid: (x, y) => x === 0 && y % 2 === 0 || y === 0 && x % 2 === 0,
    dnDiag: (x, y) => m(x - y, 8) === 0, upDiag: (x, y) => m(x + y, 8) === 0, ltDnDiag: (x, y) => m(x - y, 4) === 0, ltUpDiag: (x, y) => m(x + y, 4) === 0, dkDnDiag: (x, y) => m(x - y, 4) < 2, dkUpDiag: (x, y) => m(x + y, 4) < 2, wdDnDiag: (x, y) => m(x - y, 8) < 3, wdUpDiag: (x, y) => m(x + y, 8) < 3, diagCross: (x, y) => m(x - y, 8) === 0 || m(x + y, 8) === 0, openDmnd: (x, y) => m(x - y, 8) === 0 || m(x + y, 8) === 0, dotDmnd: (x, y) => (m(x - y, 8) === 0 || m(x + y, 8) === 0) && x % 2 === 0, solidDmnd: (x, y) => Math.abs(x - 4) + Math.abs(y - 4) < 4,
    dashHorz: (x, y) => y === 0 && x < 4 || y === 4 && x > 3, dashVert: (x, y) => x === 0 && y < 4 || x === 4 && y > 3, dashDnDiag: (x, y) => y < 4 && m(x - y, 4) === 0, dashUpDiag: (x, y) => y < 4 && m(x + y, 4) === 0, smCheck: (x, y) => (x >> 1) % 2 === (y >> 1) % 2, lgCheck: (x, y) => x >> 2 === y >> 2, horzBrick: (x, y) => y % 4 === 0 || (y < 4 ? x === 0 : x === 4), diagBrick: (x, y) => m(x + y, 8) === 0 || y > 3 && m(x - y, 8) === 0, trellis: (x, y) => y % 2 === 0 || (y % 4 === 1 ? m(x, 4) > 0 && m(x, 4) < 3 : m(x + 2, 4) > 0 && m(x + 2, 4) < 3), weave: (x, y) => m(x - y, 8) === 0 || m(x + y, 8) === 4, plaid: (x, y) => y < 4 ? (x + y) % 2 === 0 : x < 4, divot: (x, y) => x === 3 && y === 1 || x === 4 && y === 2 || x === 3 && y === 3, zigZag: (x, y) => (x < 4 ? x : 7 - x) === y % 4, wave: (x, y) => [2, 1, 1, 2, 3, 2, 2, 3][x] === y % 4, shingle: (x, y) => m(x + y, 8) === 0 || x === y && x > 4, sphere: (x, y) => (x % 4 === 0) !== (y % 4 === 0) }[name] || ((x, y) => (x + y) % 2 === 0);
  const out = []; for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) if (on(x, y)) { const last = out[out.length - 1]; if (last && last[1] === y && last[0] + last[2] === x) last[2]++; else out.push([x, y, 1]); } return out;
}
