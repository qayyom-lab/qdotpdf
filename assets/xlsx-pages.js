// Excel to PDF: turns sheets into pages. Column widths, row heights, page breaks and scaling follow Excel's own rules;
// the pages are drawn with real text, lines and fills.
import { areas, colName, tinted, hexOf, rgbOf } from './xlsx-open.js?v=stage-1-59x';
import { FILL, cleanText, formatValue, general, isDateCode, longNumber } from './xlsx-format.js?v=stage-1-59x';
import { calculator } from './xlsx-formula.js?v=stage-1-59x';
import { Book, digitWidth, hasRtl, isExactFont, isRtlLine, lineHeight, loadFonts, measure, readable, face, printWidth, printHeight } from './xlsx-pen.js?v=stage-1-59x';

const PX = .75; // Excel counts in pixels of 1/96 inch
/** Paper sizes in points, by Excel's number. */
export const PAPERS = { 1: [612, 792], 3: [792, 1224], 5: [612, 1008], 7: [522, 756], 8: [841.89, 1190.55], 9: [595.28, 841.89], 11: [419.53, 595.28], 12: [728.5, 1031.81], 13: [515.91, 728.5], 4: [1224, 792], 66: [1190.55, 1683.78], 70: [297.64, 419.53] };
export const PAPER_NAMES = { 1: 'Letter', 3: 'Tabloid', 5: 'Legal', 7: 'Executive', 8: 'A3', 9: 'A4', 11: 'A5', 12: 'B4', 13: 'B5', 4: 'Ledger', 66: 'A2', 70: 'A6' };
const at = (r, c) => r * 16384 + c;
const sideWeight = { hair: 1, dotted: 2, dashDotDot: 3, dashDot: 4, dashed: 5, thin: 6, mediumDashDotDot: 7, slantDashDot: 8, mediumDashDot: 9, mediumDashed: 10, medium: 11, double: 12, thick: 13 };
// Line widths, column and row sizes and line spacing as measured on PDFs that Excel itself made.
const LINES = { hair: [.12], dotted: [.96, [.96, .96]], dashed: [.96, [2.9, 1]], dashDot: [.96, [8.6, 2.9, 2.9, 2.9]], dashDotDot: [.96, [8.6, 2.9, 2.9, 2.9, 2.9, 2.9]], thin: [.96], medium: [1.92], mediumDashed: [1.92, [6, 3]], mediumDashDot: [1.92, [6, 3, 2, 3]], mediumDashDotDot: [1.92, [6, 3, 2, 3, 2, 3]], slantDashDot: [1.92, [6, 3, 2, 3]], thick: [2.88], double: [.96] };
const LEADING = 1.5, WRAP = 3.5, START = .5; // WRAP: what Excel keeps free beside wrapped text. START: where its cells begin after the margin

/* ---------- Conditional formatting ---------- */
function conditions(sheet, calc) {
  if (!sheet.cf.length) return () => null;
  const skipped = new Set(), num = v => typeof v === 'number';
  const values = rule => rule.values ||= (() => { const out = []; for (const [r, row] of sheet.rows) for (const c of row.cells.keys()) if (rule.at.some(a => r >= a.r1 && r <= a.r2 && c >= a.c1 && c <= a.c2)) { const v = calc.cell(sheet, r, c); if (v !== undefined) out.push(v); } return out; })();
  const sorted = rule => rule.sorted ||= values(rule).filter(num).sort((a, b) => a - b);
  const mark = (rule, m, end) => {
    const l = sorted(rule), low = l[0] ?? 0, high = l[l.length - 1] ?? 0, formula = () => { const v = calc.value(String(m.val), sheet, rule.at[0]?.r1 || 1, rule.at[0]?.c1 || 1); return num(v) ? v : NaN; }, x = m.val !== null && Number.isFinite(+m.val) ? +m.val : m.type === 'min' || m.type === 'max' ? 0 : formula();
    switch (m.type) {
      case 'min': return low; case 'max': return high; case 'autoMin': return Math.min(0, low); case 'autoMax': return Math.max(0, high);
      case 'percent': return low + (high - low) * x / 100;
      case 'percentile': { const k = (l.length - 1) * x / 100, i = Math.floor(k); return l.length ? l[i] + (l[Math.min(l.length - 1, i + 1)] - l[i]) * (k - i) : 0; }
      default: return x ?? end;
    }
  };
  const hit = (rule, r, c) => {
    const v = calc.cell(sheet, r, c), text = v === undefined ? '' : String(typeof v === 'boolean' ? v.toString().toUpperCase() : v).toLowerCase(), want = (rule.text || '').toLowerCase();
    const f = i => calc.value(rule.formulas[i], sheet, r, c, r - top(rule).r, c - top(rule).c), blank = v === undefined || v === '';
    switch (rule.type) {
      case 'expression': return calc.test(rule.formulas[0], sheet, r, c, r - top(rule).r, c - top(rule).c);
      case 'cellIs': {
        const a = f(0); if (v === undefined && a !== undefined && a !== 0 && a !== '') { if (!/notEqual|lessThan|notBetween/.test(rule.op)) return false; }
        const x = v ?? (typeof a === 'string' ? '' : 0), same = (p, q) => typeof p === 'string' && typeof q === 'string' ? p.toLowerCase() === q.toLowerCase() : p === q;
        const less = (p, q) => typeof p === typeof q ? (typeof p === 'string' ? p.toLowerCase() < q.toLowerCase() : p < q) : typeof p === 'number';
        switch (rule.op) { case 'equal': return !(blank && a !== '' && a !== 0) && same(x, a); case 'notEqual': return !same(x, a); case 'lessThan': return less(x, a); case 'greaterThan': return less(a, x); case 'lessThanOrEqual': return !less(a, x); case 'greaterThanOrEqual': return !less(x, a);
          case 'between': case 'notBetween': { const b = f(1), [lo, hi] = less(b, a) ? [b, a] : [a, b], inside = !less(x, lo) && !less(hi, x); return rule.op === 'between' ? inside && !blank : !inside; } }
        return false;
      }
      case 'containsText': return !!want && text.includes(want); case 'notContainsText': return !text.includes(want); case 'beginsWith': return !!want && text.startsWith(want); case 'endsWith': return !!want && text.endsWith(want);
      case 'containsBlanks': return text.trim() === ''; case 'notContainsBlanks': return text.trim() !== ''; case 'containsErrors': return !!sheet.rows.get(r)?.cells.get(c)?.error; case 'notContainsErrors': return !sheet.rows.get(r)?.cells.get(c)?.error;
      case 'duplicateValues': case 'uniqueValues': { if (blank) return false; rule.counts ||= values(rule).reduce((m, x) => { const k = String(x).toLowerCase(); return m.set(k, (m.get(k) || 0) + 1); }, new Map()); return (rule.counts.get(text) > 1) === (rule.type === 'duplicateValues'); }
      case 'top10': { if (!num(v)) return false; const l = sorted(rule), k = Math.max(1, Math.min(l.length, rule.percent ? Math.floor(l.length * rule.rank / 100) : rule.rank)); return rule.bottom ? v <= l[k - 1] : v >= l[l.length - k]; }
      case 'aboveAverage': { if (!num(v)) return false; const l = sorted(rule), m = rule.mean ??= l.reduce((a, b) => a + b, 0) / l.length, d = rule.dev ? rule.sd ??= Math.sqrt(l.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, l.length)) * rule.dev : 0; return rule.above ? rule.equal ? v >= m + d : v > m + d : rule.equal ? v <= m - d : v < m - d; }
      case 'timePeriod': { if (!num(v)) return false; return rule.formulas[0] ? calc.test(rule.formulas[0], sheet, r, c, r - top(rule).r, c - top(rule).c) : false; }
    }
    return false;
  };
  const top = rule => rule.corner ||= { r: Math.min(...rule.at.map(a => a.r1)), c: Math.min(...rule.at.map(a => a.c1)) };
  const look = (r, c) => {
    let out = null, ended = false;
    for (const rule of sheet.cf) {
      if (ended || skipped.has(rule) || !rule.at.some(a => r >= a.r1 && r <= a.r2 && c >= a.c1 && c <= a.c2)) continue;
      try {
        if (rule.type === 'colorScale' || rule.type === 'dataBar' || rule.type === 'iconSet') {
          const v = calc.cell(sheet, r, c); if (!num(v)) continue;
          const m = rule.limits ||= rule.marks.map((x, i) => mark(rule, x, i));
          out ||= {};
          if (rule.type === 'colorScale') {
            if (out.fill) continue;
            let i = 0; while (i < m.length - 2 && v > m[i + 1]) i++;
            const k = m[i + 1] === m[i] ? 0 : Math.max(0, Math.min(1, (v - m[i]) / (m[i + 1] - m[i]))), a = rgbOf(rule.colors[i]), b = rgbOf(rule.colors[i + 1]);
            out.fill = { color: hexOf(a.map((x, j) => x + (b[j] - x) * k)) };
          } else if (rule.type === 'dataBar') { const low = Math.min(m[0], m[1]), high = Math.max(m[0], m[1]); out.bar = { low, high, v, color: rule.color, solid: rule.solid, negative: rule.negative, zero: 0, size: 0 }; const t = high === low ? 0 : Math.max(0, Math.min(1, (v - low) / (high - low))); if (rule.axis && low < 0) { out.bar.zero = high > 0 ? -low / (high - low) : 1; out.bar.size = t; } else out.bar.size = (rule.least + (rule.most - rule.least) * t) / 100; if (!rule.value) out.blank = true; }
          else { let i = 0; for (let k = 1; k < m.length; k++) if (rule.marks[k].gte ? v >= m[k] : v > m[k]) i = k; out.icon = { set: rule.set, i: rule.reverse ? m.length - 1 - i : i, of: m.length }; if (!rule.value) out.blank = true; }
        } else if (hit(rule, r, c)) {
          out ||= {}; const l = rule.look;
          if (l) { if (l.fill && !out.fill) out.fill = l.fill; if (l.font) out.font = { ...l.font, ...out.font }; if (l.border) out.border = { ...l.border, ...out.border }; if (l.code && !out.code) out.code = l.code; }
          if (rule.stop) ended = true;
        }
      } catch (error) { console.info('A conditional format was left out: ' + error.message); skipped.add(rule); sheet.notes.add('condition'); }
    }
    return out;
  };
  const kept = new Map();
  return (r, c) => { const k = at(r, c); if (!kept.has(k)) { if (kept.size > 50000) kept.clear(); kept.set(k, look(r, c)); } return kept.get(k); };
}

/* ---------- One sheet, measured ---------- */
class Sheet {
  constructor(book, sheet, calc, options) {
    Object.assign(this, { book, sheet, calc, options });
    this.unit = digitWidth(book.styles.normal); this.wide = sheet.csv ? 1 : printWidth(book.styles.normal);
    this.condition = conditions(sheet, calc);
    this.merged = new Map(); this.corner = new Map();
    for (const m of sheet.merges) { this.corner.set(at(m.r1, m.c1), m); if ((m.r2 - m.r1) * (m.c2 - m.c1) < 2e5) for (let r = m.r1; r <= m.r2; r++) for (let c = m.c1; c <= m.c2; c++) this.merged.set(at(r, c), m); }
    this.fonts = new Map(); this.looks = new Map(); this.shows = new Map();
  }
  colPoints(chars) { const u = this.unit; return Math.trunc((256 * chars + Math.trunc(128 / u)) / 256 * u) * PX; }
  /** The look of a cell: its own format, then the table's, then conditional formats on top. */
  look(r, c) {
    const { sheet, book } = this, row = sheet.rows.get(r), cell = row?.cells.get(c);
    const s = cell ? cell.s : row?.style ?? this.colStyle?.[c] ?? 0, xf = book.styles.xfs[s] || book.styles.xfs[0];
    const table = sheet.tables.find(t => t.style && r >= t.r1 && r <= t.r2 && c >= t.c1 && c <= t.c2), cond = this.condition(r, c);
    if (!table && !cond) return xf;
    const out = { ...xf, border: { ...xf.border } };
    if (table) this.dress(out, xf, table, r, c);
    if (cond) { if (cond.fill) out.fill = cond.fill; if (cond.font) out.font = this.font(out.font, cond.font); if (cond.border) Object.assign(out.border, cond.border); if (cond.code) out.code = cond.code; if (cond.bar) out.bar = cond.bar; if (cond.icon) out.icon = cond.icon; if (cond.blank) out.blank = true; }
    return out;
  }
  font(base, extra) {
    const clean = Object.fromEntries(Object.entries(extra).filter(([, v]) => v !== undefined && v !== null)), key = JSON.stringify([base, clean]);
    if (!this.fonts.has(key)) this.fonts.set(key, { ...base, ...clean });
    return this.fonts.get(key);
  }
  dress(out, xf, t, r, c) {
    const s = t.style, normal = this.book.styles.normal, body = r - t.r1 - t.header, head = t.header && r < t.r1 + t.header, total = t.total && r > t.r2 - t.total;
    const parts = [[s.wholeTable, t.r1, t.c1, t.r2, t.c2]], top = t.r1 + t.header, end = t.r2 - t.total;
    if (!head && !total) {
      const band = (i, a, b) => { const x = a?.size || 1, y = b?.size || 1, k = i % (x + y); return k < x ? [a, i - k, x] : [b, i - k + x, y]; };
      if (t.colStripes) { const [look, from, n] = band(c - t.c1, s.firstColumnStripe, s.secondColumnStripe); parts.push([look, top, t.c1 + from, end, Math.min(t.c2, t.c1 + from + n - 1)]); }
      if (t.rowStripes) { const [look, from, n] = band(body, s.firstRowStripe, s.secondRowStripe); parts.push([look, top + from, t.c1, Math.min(end, top + from + n - 1), t.c2]); }
    }
    if (t.lastCol && c === t.c2) parts.push([s.lastColumn, t.r1, t.c2, t.r2, t.c2]);
    if (t.firstCol && c === t.c1) parts.push([s.firstColumn, t.r1, t.c1, t.r2, t.c1]);
    if (head) parts.push([s.headerRow, t.r1, t.c1, t.r1 + t.header - 1, t.c2]);
    if (total) parts.push([s.totalRow, t.r2 - t.total + 1, t.c1, t.r2, t.c2]);
    const extra = {}, border = {};
    for (const [look, r1, c1, r2, c2] of parts) {
      if (!look) continue;
      if (look.fill && !xf.fill) out.fill = look.fill;
      if (look.font) for (const [k, v] of Object.entries(look.font)) if (v !== undefined && v !== null && k !== 'name' && k !== 'size') extra[k] = v;
      const b = look.border; if (!b) continue;
      if (c === c1 ? b.left : b.vertical) border.left = c === c1 ? b.left : b.vertical; if (c === c2 ? b.right : b.vertical) border.right = c === c2 ? b.right : b.vertical;
      if (r === r1 ? b.top : b.horizontal) border.top = r === r1 ? b.top : b.horizontal; if (r === r2 ? b.bottom : b.horizontal) border.bottom = r === r2 ? b.bottom : b.horizontal;
    }
    const f = xf.font, plain = f.color === null || f.color === undefined || f.color === normal.color || f.color === this.book.theme.colors.dk1;
    if (extra.color && !plain) delete extra.color;
    for (const k of ['bold', 'italic']) if (f[k]) delete extra[k];
    if (Object.keys(extra).length) out.font = this.font(xf.font, extra);
    out.border = { ...border, ...xf.border };
  }
  /** What stands in a cell: { text, kind, color, runs }. */
  show(r, c, look) {
    const cell = this.sheet.rows.get(r)?.cells.get(c);
    if (!cell) return null;
    const v = cell.error && cell.f === undefined && cell.shared === undefined ? cell.v : this.calc.cell(this.sheet, r, c);
    if (cell.error) { const how = this.sheet.setup.errors; return how === 'blank' ? null : { text: how === 'dash' ? '--' : how === 'NA' ? '#N/A' : String(v ?? cell.v), kind: 'bool' }; }
    if (v === undefined || v === '' || look.blank && typeof v === 'number') return null;
    if (v === 0 && !this.sheet.zeros) return null;
    const out = formatValue(v, look.code, this.options);
    if (cell.runs && typeof v === 'string') out.runs = cell.runs;
    out.value = v;
    return out.text === '' && !out.bad ? null : out;
  }
  /** Finds how far the sheet goes and how wide and tall everything is. */
  async measureAll(pause) {
    const { sheet } = this, defined = sheet.defined || {};
    let r2 = 0, c2 = 0;
    const white = f => f && f.color === 'FFFFFF' && !f.pattern;
    const marks = this.book.styles.xfs.map(x => !!(x.fill && !white(x.fill) || x.border.left || x.border.right || x.border.top || x.border.bottom || x.border.diagonal));
    for (const [r, row] of sheet.rows) for (const [c, cell] of row.cells) if (cell.v !== undefined || cell.f || cell.shared !== undefined || marks[cell.s]) { if (r > r2) r2 = r; if (c > c2) c2 = c; }
    for (const t of sheet.tables) { r2 = Math.max(r2, t.r2); c2 = Math.max(c2, t.c2); }
    const own = areas(defined.area), titles = areas(defined.titles);
    this.titleRows = titles.find(a => a.c2 - a.c1 >= 16383); this.titleCols = titles.find(a => a.r2 - a.r1 >= 1048575);
    if (this.titleRows && this.titleRows.r2 - this.titleRows.r1 > 200) this.titleRows = null;
    const anchors = sheet.drawings.flatMap(d => d.to ? [d.from, d.to] : [d.from]).filter(Boolean);
    const maxR = Math.min(1048576, Math.max(r2, ...own.map(a => Math.min(a.r2, Math.max(r2, a.r1))), ...anchors.map(a => a.r + 1), 1) + 60), maxC = Math.min(16384, Math.max(c2, ...own.map(a => Math.min(a.c2, 400)), ...anchors.map(a => a.c + 1), 1) + 60);
    // Columns
    const base = sheet.defaultWidth !== null && sheet.defaultWidth !== undefined ? this.colPoints(sheet.defaultWidth) : Math.ceil((sheet.baseWidth * this.unit + 5) / 8) * 8 * PX;
    this.width = new Float64Array(maxC + 2).fill(base); this.width[0] = 0; this.colStyle = [];
    for (const c of sheet.cols) for (let i = c.min; i <= Math.min(maxC + 1, c.max); i++) { if (c.hidden || c.width === 0) this.width[i] = 0; else if (c.width !== null) this.width[i] = this.colPoints(c.width); if (c.style !== null) this.colStyle[i] = c.style; }
    for (let i = 1; i < this.width.length; i++) this.width[i] *= this.wide;
    // Rows; heights that the file does not give are worked out from the text, as Excel does when it opens the file.
    const natural = Math.max(sheet.defaultHeight ?? 0, sheet.defaultHeight === null || sheet.defaultHeight === undefined ? Math.ceil(lineHeight(this.book.styles.normal) / PX + 2) * PX : 0);
    this.high = sheet.csv ? 1 : printHeight(this.book.styles.normal, sheet.defaultCustom || !(sheet.defaultHeight > 0) ? Math.ceil(lineHeight(this.book.styles.normal) / PX + 1.5) * PX : sheet.defaultHeight);
    this.height = new Float64Array(maxR + 2).fill(sheet.zeroHeight ? 0 : natural); this.height[0] = 0;
    let done = 0, reach = c2;
    for (const [r, row] of sheet.rows) {
      if (r > maxR) continue;
      if (row.hidden) { this.height[r] = 0; continue; }
      if (row.ht !== null) this.height[r] = row.ht;
      let need = 0, last = 0;
      for (const [c, cell] of row.cells) {
        if (cell.v === undefined && !cell.f && cell.shared === undefined) continue;
        if (c > last) last = c;
        if (row.ht !== null || this.merged.has(at(r, c))) continue;
        const xf = this.book.styles.xfs[cell.s] || this.book.styles.xfs[0], size = cell.runs ? Math.max(xf.font.size, ...cell.runs.map(x => x.font?.size || 0)) : xf.font.size;
        if (xf.align.wrap || size > this.book.styles.normal.size + .4 || xf.align.turn) {
          const look = this.look(r, c), show = this.show(r, c, look); if (!show) continue;
          const lines = xf.align.wrap && !xf.align.turn ? this.lines(show, look, this.width[c] - WRAP - look.align.indent * 6.75).length : 1;
          const h = xf.align.turn && xf.align.turn !== 255 ? Math.abs(Math.sin((xf.align.turn > 90 ? xf.align.turn - 90 : xf.align.turn) * Math.PI / 180)) * measure(show.text, look.font) + lineHeight(look.font) * .6 : (lineHeight({ ...look.font, size }) + LEADING) * lines;
          need = Math.max(need, Math.min(409, h));
        }
      }
      if (need > this.height[r] + 1) this.height[r] = Math.ceil(need / PX) * PX;
      if (last && last + 1 >= c2) { // text that runs on to the right of the last column is printed too
        const look = this.look(r, last), cell = row.cells.get(last);
        if (typeof cell.v === 'string' && !look.align.wrap && !look.align.turn && /general|left/.test(look.align.h) && !this.merged.has(at(r, last))) { let w = measure(cell.v.replace(/\n/g, ' '), look.font) + 3, c = last; while (c < maxC && w > this.width[c]) { w -= this.width[c]; c++; } if (w > 4 && c > reach) reach = c; }
      }
      if (++done % 1500 === 0) await pause();
    }
    for (let i = 1; i < this.height.length; i++) this.height[i] *= this.high;
    const sums = list => { const out = new Float64Array(list.length + 1); for (let i = 0; i < list.length; i++) out[i + 1] = out[i] + list[i]; return out; };
    this.x = sums(this.width); this.y = sums(this.height); // x[c] is the left edge of column c
    // Pictures and charts count too.
    this.art = sheet.drawings.map(d => ({ d, ...this.place(d) })).filter(a => a.w > 0 && a.h > 0);
    let ar = r2, ac = reach;
    for (const k of sheet.sparks || []) { ar = Math.max(ar, k.r); ac = Math.max(ac, k.c); }
    for (const a of this.art) { while (ar < maxR && this.y[ar + 1] < a.y + a.h - 1) ar++; while (ac < maxC && this.x[ac + 1] < a.x + a.w - 1) ac++; }
    this.whole = this.art.map(a => { const row = y => { let r = 1; while (r < maxR && this.y[r + 1] <= y + .5) r++; return r; }; const r1 = row(a.y), r2 = row(a.y + a.h - 1); return [r1, r2, this.y[r2 + 1] - this.y[r1]]; });
    this.areas = own.length ? own.map(a => ({ r1: a.r1, c1: a.c1, r2: Math.min(a.r2, a.r2 > 1e6 ? ar : maxR), c2: Math.min(a.c2, a.c2 > 16000 ? ac : maxC) })) : ar && ac ? [{ r1: 1, c1: 1, r2: ar, c2: ac }] : [];
    if (!own.length && this.areas.length) { // empty rows and columns in front of the first content are kept, as in Excel
      if (sheet.chartSheet) this.areas = [];
    }
  }
  place(d) {
    const spot = p => ({ x: this.x[Math.min(p.c, this.x.length - 1)] + Math.min(p.dx * this.wide, this.width[p.c] ?? p.dx), y: this.y[Math.min(p.r, this.y.length - 1)] + Math.min(p.dy * this.high, this.height[p.r] ?? p.dy) });
    const w = d.w * this.wide, h = d.h * this.high;
    if (d.pos) return { x: d.pos.x * this.wide, y: d.pos.y * this.high, w, h };
    const a = spot(d.from); if (!d.to) return { ...a, w, h };
    const b = spot(d.to); return { ...a, w: b.x - a.x, h: b.y - a.y };
  }
  /** Splits a text into lines of runs: [{ runs: [{ t, font }], w }]. */
  lines(show, look, room) {
    const base = look.font, runs = (show.runs || [{ t: show.text, font: null }]).map(r => ({ t: readable(r.t, r.font?.name || base.name), font: r.font ? this.font({ ...base, underline: '', strike: false, bold: false, italic: false }, r.font) : base }));
    const wrap = look.align.wrap && room !== Infinity, out = []; let line = [], w = 0;
    const width = (t, f) => measure(t, f, f.vert && f.vert !== 'baseline' ? f.size * .66 : f.size);
    const add = (t, f, tw) => { const last = line[line.length - 1]; if (last?.font === f) last.t += t; else line.push({ t, font: f }); w += tw; };
    const end = () => { while (wrap && line.length) { const l = line[line.length - 1], cut = l.t.replace(/ +$/, ''); if (cut === l.t) break; w -= width(l.t.slice(cut.length), l.font); l.t = cut; if (cut) break; line.pop(); } out.push({ runs: line, w }); line = []; w = 0; };
    for (const { t, font } of runs) {
      if (!wrap) { const flat = look.align.wrap ? t.split('\n') : [t.replace(/\n/g, '')]; flat.forEach((p, i) => { if (i) end(); if (p) add(p, font, width(p, font)); }); continue; }
      t.split('\n').forEach((part, i) => {
        if (i) end();
        for (const word of part.match(/ +|[^\s\-\u2013/]*[\-\u2013/]|[^\s\-\u2013/]+|\s/g) || []) {
          let tw = width(word, font);
          if (/^ +$/.test(word)) { add(word, font, tw); continue; }
          if (w + tw > room + .4 && w > 0 && line.some(r => r.t.trim())) end();
          if (tw > room + .4) { let piece = '', pw = 0; for (const ch of word) { const cw = width(ch, font); if (w + pw + cw > room + .4 && (piece || w)) { if (piece) add(piece, font, pw); end(); piece = ''; pw = 0; } piece += ch; pw += cw; } if (piece) add(piece, font, pw); }
          else add(word, font, tw);
        }
      });
    }
    end();
    return out;
  }
}

/* ---------- Pages ---------- */
/** Cuts rows or columns into page-long pieces. */
function split(from, to, size, room, breaks, repeat, whole = []) {
  const out = []; let start = from, used = 0;
  const reserve = i => repeat && i > repeat.to && i <= (repeat.until ?? Infinity) ? repeat.size : 0;
  for (let i = from; i <= to; i++) {
    const s = size[i], limit = room - reserve(start);
    if (i > start && !breaks?.has(i - 1) && used + s > limit + .05) { // a picture or chart that fits on the next page is not cut in two
      let cut = i; for (let again = true; again;) { again = false; for (const [a, b, n] of whole) if (a < cut && b >= cut && a > start && n <= room - reserve(a)) { cut = a; again = true; } }
      if (cut < i && cut - start > (i - start) * .35) { out.push([start, cut - 1, 0]); start = cut; used = 0; for (let k = cut; k < i; k++) used += size[k]; if (used + s <= room - reserve(start) + .05) { used += s; continue; } }
    }
    if (i > start && (breaks?.has(i - 1) || used + s > limit + .05) && (used > 0 || breaks?.has(i - 1))) { out.push([start, i - 1, 0]); start = i; used = 0; }
    if (s > room - reserve(start) + .05) { const r = Math.max(20, room - reserve(start)); let done = 0; while (s - done > r + .05) { out.push([i, i, done, r]); done += r; } used = s - done; if (done) { out.push([i, i, done, used]); start = i + 1; used = 0; } continue; }
    used += s;
  }
  if (start <= to) out.push([start, to, 0]);
  return out;
}
const total = (sums, a, b) => sums[b + 1] - sums[a];
/** The heading rows of a sheet: from its table, its filter, its frozen rows, or found by their look. { r1, r2, until } */
function findHeader(s) {
  if (s.header !== undefined) return s.header;
  const { sheet } = s, cellsOf = r => [...(sheet.rows.get(r)?.cells || [])].filter(([c, cell]) => s.width[c] > 0 && (cell.f || cell.shared !== undefined || cell.v !== undefined && cell.v !== null && String(cell.v).trim() !== '')), shown = r => s.height[r] > 0, last = s.areas.at(-1)?.r2 || 0;
  const words = list => list.every(([, cell]) => typeof cell.v === 'string' && !cell.f), strong = (r, list) => list.filter(([c]) => { const look = s.look(r, c); return look.font.bold || look.fill; }).length >= list.length * .6;
  const nextOf = r => { do r++; while (r <= last && !shown(r)); return r; };
  /** Merged cells and a second line of headings belong to it as well; it is repeated until its list ends. */
  const whole = (r1, r2, until) => {
    for (const m of sheet.merges) if (m.r1 >= r1 && m.r1 <= r2 && m.r2 > r2 && m.r2 - r1 < 6) r2 = m.r2;
    if (!until) { until = r2; for (let r = r2 + 1, empty = 0; r <= last && empty < 6; r++) if (cellsOf(r).length > 1) { until = r; empty = 0; } else empty++; }
    return { r1, r2, until };
  };
  const table = sheet.tables.filter(t => t.header).sort((a, b) => b.r2 - b.r1 - (a.r2 - a.r1))[0];
  if (table && table.r2 - table.r1 > 10) return s.header = { r1: table.r1, r2: table.r1 + table.header - 1, until: table.r2 };
  if (sheet.filter) return s.header = whole(sheet.filter.r1, sheet.filter.r1);
  if (sheet.frozen > 0 && sheet.frozen < 30) { let from = 1; while (from < sheet.frozen && (total(s.y, from, sheet.frozen) > 150 || !cellsOf(from).length)) from++; if (cellsOf(sheet.frozen).length) return s.header = whole(from, sheet.frozen); }
  for (let r = 1; r <= Math.min(last, 40); r++) {
    const list = cellsOf(r); if (!shown(r) || list.length < 2 || !words(list)) continue;
    const below = []; for (let n = nextOf(r); n <= last && below.length < 6; n = nextOf(n)) below.push([n, cellsOf(n)]);
    if (below.length < 4 || below.filter(([, x]) => x.length >= Math.max(2, list.length * .5)).length < below.length * .6) continue;
    const bold = strong(r, list), figures = list.some(([c]) => below.filter(([, x]) => x.some(([k, cell]) => k === c && (typeof cell.v === 'number' || cell.f))).length >= below.length / 2);
    if (!(bold && !below.slice(2).every(([n, x]) => x.length && strong(n, x)) || figures && list.length > 2)) continue;
    let to = r; for (const [n, x] of below.slice(0, 2)) { if (bold && x.length > 1 && words(x) && strong(n, x)) to = n; else break; }
    return s.header = whole(r, to);
  }
  return s.header = null;
}
/** The rows repeated on every page. settings.titles: 'file', 'auto', 'off', or { sheet number: { r1, r2 } }. */
export function repeated(s, settings, index) {
  const { titles = 'file' } = settings;
  if (titles === 'off') return null;
  if (typeof titles === 'object') return titles[index] || s.titleRows || findHeader(s);
  return s.titleRows || (titles === 'auto' && settings.size !== 'excel' ? findHeader(s) : null);
}
/** settings: { size: 'width'|'excel'|'sheet', turn: 'auto'|'portrait'|'landscape', paper, margins, grid } */
function planSheet(s, settings, index) {
  const { sheet } = s, own = sheet.setup, excel = settings.size === 'excel';
  const number = settings.paper === 'file' ? PAPERS[own.paper] ? own.paper : settings.fallbackPaper : +settings.paper, sides = PAPERS[number].slice().sort((a, b) => a - b);
  const m = { ...sheet.margins }; if (settings.margins === 'narrow') { m.left = m.right = 18; m.top = Math.max(sheet.hf ? 40 : 22, 0); m.bottom = Math.max(sheet.hf ? 40 : 22, 0); m.header = m.footer = 14; }
  else if (settings.margins && settings.margins !== 'file') { // { left, right, top, bottom, exact }: a ready-made choice leaves room for the header and footer, typed margins are followed exactly
    const own = settings.margins, least = sheet.hf && !own.exact ? 40 : 0; m.left = own.left; m.right = own.right; m.top = Math.max(own.top, least); m.bottom = Math.max(own.bottom, least);
    m.header = Math.min(m.header, Math.max(6, m.top - 16)); m.footer = Math.min(m.footer, Math.max(6, m.bottom - 16));
  }
  if (settings.numbers) { const edge = settings.numbers.top ? 'top' : 'bottom', band = settings.numbers.top ? 'header' : 'footer'; m[edge] = Math.max(m[edge], 28); m[band] = Math.max(8, Math.min(m[band], m[edge] - 16)); }
  const titles = repeated(s, settings, index);
  const heads = sheet.print.headings ? { w: Math.max(24, String(s.areas.at(-1)?.r2 || 1).length * 6 + 8), h: 14 } : { w: 0, h: 0 };
  const box = landscape => { const [w, h] = landscape ? [sides[1], sides[0]] : sides; return { w, h, room: [Math.max(40, w - m.left - m.right - START), Math.max(40, h - m.top - m.bottom - START - .3)] }; };
  const rowBreaks = new Set(sheet.rowBreaks), colBreaks = new Set(sheet.colBreaks);
  const cut = (paper, scale, breaks) => s.areas.map(a => {
    let tr = titles && titles.r1 <= a.r2 ? { from: titles.r1, to: titles.r2, until: titles.until ?? Infinity, size: total(s.y, titles.r1, titles.r2) } : null; if (tr && tr.size > paper.room[1] / scale * .75) tr = null; // no room left for the list itself
    const tc = s.titleCols ? { from: s.titleCols.c1, to: s.titleCols.c2, size: total(s.x, s.titleCols.c1, s.titleCols.c2) } : null;
    const cols = split(a.c1, a.c2, s.width, paper.room[0] / scale - heads.w, breaks && !settings.oneWide ? colBreaks : null, tc), rows = split(a.r1, a.r2, s.height, paper.room[1] / scale - heads.h, breaks ? rowBreaks : null, tr, excel ? [] : s.whole);
    return { a, cols, rows, tr, tc };
  });
  const widest = () => Math.max(1, ...s.areas.map(a => total(s.x, a.c1, a.c2) + heads.w + (s.titleCols && a.c1 > s.titleCols.c2 ? total(s.x, s.titleCols.c1, s.titleCols.c2) : 0)));
  const tallest = () => Math.max(1, ...s.areas.map(a => total(s.y, a.r1, a.r2) + heads.h));
  let landscape = settings.turn === 'landscape' || settings.turn === 'auto' && own.landscape;
  if (settings.turn === 'auto' && !excel && !own.orientation && s.areas.length) {
    const up = box(false), side = box(true);
    if (settings.size === 'width') {
      const a = Math.min(1, up.room[0] / widest()), b = Math.min(1, side.room[0] / widest()), count = (p, k) => cut(p, k, true).reduce((n, x) => n + x.rows.length, 0);
      landscape = a < .8 && !(a >= .6 && count(up, a) < count(side, b)); // turned only when that makes it easier to read
    } else { const f = b => Math.min(b.room[0] / widest(), b.room[1] / tallest(), 1); landscape = f(side) > f(up) * 1.02; }
  }
  const paper = box(landscape); let scale = 1, plan;
  if (!s.areas.length) plan = [];
  else if (settings.size === 'width') { scale = Math.min(1, Math.floor(paper.room[0] / widest() * 1000) / 1000); plan = cut(paper, scale, true).map(p => ({ ...p, cols: [[p.a.c1, p.a.c2, 0]] })); }
  else if (settings.size === 'sheet') { scale = Math.min(1, Math.floor(Math.min(paper.room[0] / widest(), paper.room[1] / tallest()) * 1000) / 1000); plan = cut(paper, scale, false).map(p => ({ ...p, cols: [[p.a.c1, p.a.c2, 0]], rows: [[p.a.r1, p.a.r2, 0]] })); }
  else if (own.fit) {
    const wide = own.wide || Infinity, tall = own.tall || Infinity, fits = k => { const p = cut(paper, k / 100, false); return p.every(x => x.cols.length <= wide && x.rows.length <= tall); };
    let low = 10, high = 100; if (fits(100)) low = 100; else while (high - low > 1) { const mid = (low + high) >> 1; if (fits(mid)) low = mid; else high = mid; }
    scale = low / 100; plan = cut(paper, scale, false);
  } else { scale = Math.max(.1, Math.min(4, (own.scale || 100) / 100)); plan = cut(paper, scale, true); }
  const pages = [];
  for (const p of plan) {
    const add = (rows, cols) => pages.push({ s, scale, paper, m, heads, rows, cols, tr: p.tr && rows[0] > p.tr.to && rows[0] <= p.tr.until ? p.tr : null, tc: p.tc && cols[0] > p.tc.to ? p.tc : null });
    if (own.across && excel) for (const r of p.rows) for (const c of p.cols) add(r, c); else for (const c of p.cols) for (const r of p.rows) add(r, c);
  }
  // Excel leaves out pages with nothing on them.
  const kept = pages.filter(p => !blankPage(p));
  if (sheet.chartSheet) kept.push(...s.art.slice(0, 1).map(a => ({ s, scale: 1, paper, m, heads, chart: a, rows: [1, 0, 0], cols: [1, 0, 0] })));
  return { pages: kept, scale, paper: number, landscape };
}
function blankPage({ s, rows, cols }) {
  if (s.sheet.print.grid) return false;
  const x1 = s.x[cols[0]], x2 = s.x[cols[1] + 1], y1 = s.y[rows[0]], y2 = s.y[rows[1] + 1];
  if (s.sheet.sparks?.some(k => k.r >= rows[0] && k.r <= rows[1] && k.c >= cols[0] && k.c <= cols[1])) return false;
  if (s.art.some(a => a.x < x2 && a.x + a.w > x1 && a.y < y2 && a.y + a.h > y1)) return false;
  for (let r = rows[0]; r <= rows[1]; r++) { const row = s.sheet.rows.get(r); if (!row || !s.height[r]) continue; for (const [c, cell] of row.cells) { if (cell.v !== undefined || cell.f || cell.shared !== undefined) { if (c <= cols[1] && (c >= cols[0] || typeof cell.v === 'string')) return false; } else if (c >= cols[0] && c <= cols[1]) { const xf = s.book.styles.xfs[cell.s]; if (xf?.fill || xf?.border.left || xf?.border.top || xf?.border.bottom || xf?.border.right) return false; } } }
  return !s.sheet.tables.some(t => t.r1 <= rows[1] && t.r2 >= rows[0] && t.c1 <= cols[1] && t.c2 >= cols[0]);
}

/* ---------- Drawing one page ---------- */
const mix = (a, b, k) => hexOf(rgbOf(a).map((v, i) => v + (rgbOf(b)[i] - v) * k));
const INK = { gray125: .125, gray0625: .0625, lightGray: .25, mediumGray: .5, darkGray: .75, lightHorizontal: .25, lightVertical: .25, lightDown: .25, lightUp: .25, lightGrid: .4, lightTrellis: .4, darkHorizontal: .5, darkVertical: .5, darkDown: .5, darkUp: .5, darkGrid: .5, darkTrellis: .7 };
const box = (x, y, w, h) => [['M', x, y], ['L', x + w, y], ['L', x + w, y + h], ['L', x, y + h], ['Z']];
function paintFill(pen, fill, x, y, w, h) {
  if (fill.stops) { pen.gradient(box(x, y, w, h), x, y, w, h, fill.stops, fill.angle, fill.path); return; }
  if (!fill.pattern) { pen.rect(x, y, w, h, fill.color); return; }
  const m = /(Horizontal|Vertical|Down|Up|Grid|Trellis)$/.exec(fill.pattern);
  if (!m) { pen.rect(x, y, w, h, mix(fill.color, fill.ink, INK[fill.pattern] ?? .5)); return; }
  pen.rect(x, y, w, h, fill.color); pen.clip(x, y, w, h);
  const step = 3, width = /^dark/.test(fill.pattern) ? 1.4 : .5, kind = m[1], lines = [];
  if (kind === 'Horizontal' || kind === 'Grid') for (let v = Math.ceil(y / step) * step; v < y + h; v += step) lines.push(['M', x, v], ['L', x + w, v]);
  if (kind === 'Vertical' || kind === 'Grid') for (let v = Math.ceil(x / step) * step; v < x + w; v += step) lines.push(['M', v, y], ['L', v, y + h]);
  if (kind === 'Down' || kind === 'Trellis') for (let v = -h; v < w; v += step * 1.4) lines.push(['M', x + v, y], ['L', x + v + h, y + h]);
  if (kind === 'Up' || kind === 'Trellis') for (let v = 0; v < w + h; v += step * 1.4) lines.push(['M', x + v, y], ['L', x + v - h, y + h]);
  if (lines.length) pen.path(lines, { stroke: fill.ink, width }); pen.pop();
}
function paintIcon(pen, { set, i, of }, x, y, s) {
  const red = 'F8696B', yellow = 'FFC000', green = '63BE7B', gray = '808080', color = (of === 3 ? [red, yellow, green] : of === 4 ? [red, 'F4B183', yellow, green] : [red, 'F4B183', yellow, 'A9D08E', green])[i], cx = x + s / 2, cy = y + s / 2, r = s * .42;
  const circle = (cx, cy, r) => { const k = r * .5523; return [['M', cx + r, cy], ['C', cx + r, cy + k, cx + k, cy + r, cx, cy + r], ['C', cx - k, cy + r, cx - r, cy + k, cx - r, cy], ['C', cx - r, cy - k, cx - k, cy - r, cx, cy - r], ['C', cx + k, cy - r, cx + r, cy - k, cx + r, cy], ['Z']]; };
  const line = (pts, stroke, w) => pen.path(pts.map(([a, b], n) => [n ? 'L' : 'M', cx + a * s, cy + b * s]), { stroke, width: w * s });
  if (/Arrows/.test(set)) {
    const turn = { 3: [90, 0, -90], 4: [90, 45, -45, -90], 5: [90, 45, 0, -45, -90] }[of][i], fill = /Gray/.test(set) ? gray : color;
    pen.turn(turn, cx, cy); const a = s * .42, b = s * .13; pen.path([['M', -a, -b], ['L', 0, -b], ['L', 0, -a], ['L', a, 0], ['L', 0, a], ['L', 0, b], ['L', -a, b], ['Z']], { fill, stroke: mix(fill, '000000', .28), width: s * .045 }); pen.pop();
  } else if (/Triangles/.test(set)) { if (i === 1) pen.rect(x + s * .1, cy - s * .08, s * .8, s * .16, yellow); else { const d = i ? -1 : 1; pen.path([['M', x + s * .1, cy - d * s * .3], ['L', x + s * .9, cy - d * s * .3], ['L', cx, cy + d * s * .35], ['Z']], { fill: color }); } }
  else if (/Flags/.test(set)) { pen.rect(x + s * .2, y + s * .1, s * .08, s * .8, '7F7F7F'); pen.path([['M', x + s * .28, y + s * .12], ['L', x + s * .88, y + s * .34], ['L', x + s * .28, y + s * .56], ['Z']], { fill: color }); }
  else if (/Symbols/.test(set)) {
    const bare = /2$/.test(set); if (!bare) pen.path(circle(cx, cy, r), { fill: color }); const ink = bare ? color : 'FFFFFF', w = bare ? .16 : .1, k = bare ? 1.5 : 1;
    if (i === 2) line([[-.2 * k, .02], [-.05 * k, .17 * k], [.21 * k, -.16 * k]], ink, w); else if (i === 0) { line([[-.16 * k, -.16 * k], [.16 * k, .16 * k]], ink, w); line([[.16 * k, -.16 * k], [-.16 * k, .16 * k]], ink, w); } else { line([[0, -.24 * k], [0, .06 * k]], ink, w); line([[0, .16 * k], [0, .24 * k]], ink, w); }
  } else if (/Rating|Boxes/.test(set)) { const n = of === 3 ? 3 : 4, on = of === 5 ? i : i + (of === 4 ? 1 : 0); for (let k = 0; k < n; k++) { const w = s / n; pen.rect(x + k * w + w * .1, y + s * (.9 - .8 * (k + 1) / n), w * .8, s * .8 * (k + 1) / n, k < on ? '5B9BD5' : 'D0CECE'); } }
  else if (/Quarters/.test(set)) { pen.path(circle(cx, cy, r), { fill: 'FFFFFF', stroke: '595959', width: s * .06 }); const part = i / 4; if (part) { const pts = [['M', cx, cy]]; for (let k = 0; k <= 24; k++) { const a = -Math.PI / 2 + part * 2 * Math.PI * k / 24; pts.push(['L', cx + r * Math.cos(a), cy + r * Math.sin(a)]); } pts.push(['Z']); pen.path(pts, { fill: '595959' }); } }
  else if (/Stars/.test(set)) { const pts = []; for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + k * Math.PI / 5, q = k % 2 ? r * .45 : r * 1.1; pts.push([k ? 'L' : 'M', cx + q * Math.cos(a), cy + q * Math.sin(a)]); } pts.push(['Z']); if (i === 1) { pen.path(pts, { fill: 'FFFFFF', stroke: yellow, width: s * .06 }); pen.clip(x, y, s / 2, s); pen.path(pts, { fill: yellow }); pen.pop(); } else pen.path(pts, { fill: i ? yellow : 'FFFFFF', stroke: i ? yellow : 'A6A6A6', width: s * .06 }); }
  else if (/RedToBlack/.test(set)) pen.path(circle(cx, cy, r), { fill: ['262626', 'BFBFBF', 'F8B4AC', 'C00000'][i] });
  else if (/Signs/.test(set) && i < 2) { pen.path(i ? [['M', cx, y + s * .1], ['L', x + s * .95, y + s * .88], ['L', x + s * .05, y + s * .88], ['Z']] : [['M', cx, y + s * .05], ['L', x + s * .95, cy], ['L', cx, y + s * .95], ['L', x + s * .05, cy], ['Z']], { fill: color }); }
  else { if (/TrafficLights2/.test(set)) pen.path(box(x + s * .04, y + s * .04, s * .92, s * .92), { fill: '404040' }); pen.path(circle(cx, cy, /TrafficLights2/.test(set) ? r * .85 : r), { fill: color }); }
}
/** Draws lines of text in a box. */
async function paintLines(pen, lines, look, { x, y, w, h, hAlign, vAlign, color, shrink = 1, stretch = 1, fillWidth }) {
  const heights = lines.map(l => l.runs.length ? Math.max(...l.runs.map(r => lineHeight(r.font))) : lineHeight(look.font)).map((v, i) => (v + (i < lines.length - 1 ? LEADING - .4 : 0)) * shrink), all = heights.reduce((a, b) => a + b, 0);
  let gap = 0, top = vAlign === 'top' ? y + .5 : vAlign === 'center' || vAlign === 'distributed' ? y + (h - all) / 2 : y + h - all - .6;
  if ((vAlign === 'justify' || vAlign === 'distributed') && lines.length > 1 && h > all) { gap = (h - all) / (lines.length - 1); top = y; } else if (vAlign === 'justify') top = y;
  for (const [i, line] of lines.entries()) {
    const main = line.runs.length ? line.runs.reduce((a, b) => lineHeight(b.font) > lineHeight(a.font) ? b : a).font : look.font, up = face(main).main.up * main.size * shrink, base = top + up, width = line.w * shrink * stretch;
    const spread = (hAlign === 'justify' && i < lines.length - 1 || hAlign === 'distributed') && line.runs.length === 1 && w > width, words = spread ? line.runs[0].t.trim().split(/ +/) : null;
    let cx = hAlign === 'right' ? x + w - width : hAlign === 'center' ? x + (w - width) / 2 : x;
    if (words && words.length > 1) {
      const f = line.runs[0].font, inner = words.map(t => measure(t, f) * shrink), space = (w - inner.reduce((a, b) => a + b, 0)) / (words.length - 1);
      for (const [k, t] of words.entries()) { await pen.text(t, f, cx, base, { size: f.size * shrink, color: color || f.color || '000000' }); cx += inner[k] + space; }
    } else {
      const all = line.runs.map(r => r.t).join(''), rtl = hasRtl(all) && (look.align.order === 2 || look.align.order !== 1 && isRtlLine(all)), runs = rtl ? line.runs.slice().reverse() : line.runs;
      for (const run of runs) {
        const f = run.font, small = f.vert && f.vert !== 'baseline', size = f.size * shrink * (small ? .66 : 1), rise = small ? f.vert === 'superscript' ? -f.size * .33 : f.size * .14 : 0, ink = color || f.color || '000000', from = cx;
        const part = run.t.indexOf(FILL);
        if (part >= 0) { // "* " in a number format: the sign stands left, the number right, the gap is filled
          const left = run.t.slice(0, part), sign = run.t[part + 1] || ' ', right = run.t.slice(part + 2).replaceAll(FILL, ''), lw = measure(left, f, size) * stretch, rw = measure(right, f, size) * stretch, room = (fillWidth ?? w) - lw - rw;
          cx = x; await pen.text(left, f, cx, base, { size, color: ink, stretch });
          const one = measure(sign, f, size); if (sign !== ' ' && one > 0 && room > one) await pen.text(sign.repeat(Math.floor(room / one)), f, cx + lw, base, { size, color: ink });
          await pen.text(right, f, x + (fillWidth ?? w) - rw, base, { size, color: ink, stretch }); cx = x + (fillWidth ?? w);
        } else cx += await pen.text(run.t, f, cx, base + rise, { size, color: ink, stretch, base: rtl || undefined });
        const thick = Math.max(.35, size * .055);
        if (f.underline) { const uy = base + rise + size * .12; pen.rect(from, uy, cx - from, thick, ink); if (f.underline === 'double') pen.rect(from, uy + thick * 2.2, cx - from, thick, ink); }
        if (f.strike) pen.rect(from, base + rise - size * .27, cx - from, thick, ink);
      }
    }
    top += heights[i] + gap;
  }
}
async function paintCell(pen, s, r, c, look, show, geo) {
  const { x, y, w, h, spill } = geo, a = look.align, number = show.kind === 'number', pad = 1.6;
  let hAlign = a.h, turn = a.turn || 0;
  const rtlText = !number && hasRtl(show.text) && isRtlLine(show.text);
  if (hAlign === 'general') hAlign = show.kind === 'bool' ? 'center' : number ? 'right' : rtlText || s.sheet.rtl && a.order === 2 ? 'right' : 'left';
  if (hAlign === 'centerContinuous') hAlign = 'center';
  const wantFill = hAlign === 'fill'; if (wantFill) hAlign = 'left';
  const indent = /left|right|distributed/.test(hAlign) ? a.indent * 6.75 : 0, icon = look.icon ? Math.min(h - 2, look.font.size * 1.08) + 3 : 0;
  let left = x + pad + (hAlign === 'left' || hAlign === 'distributed' ? indent : 0) + (icon && !number ? icon : 0), room = w - pad * 2 - indent;
  let lines, shrink = 1, stretch = 1, color = show.color || null;
  if (turn) {
    const deg = turn === 255 ? 0 : turn > 90 ? turn - 90 : -turn; // clockwise
    if (turn === 255) { pen.clip(x, y, w, h); lines = [...readable(show.text, look.font.name)].map(t => ({ runs: [{ t, font: look.font }], w: measure(t, look.font) })); await paintLines(pen, lines, look, { x: left, y, w: room, h, hAlign: a.h === 'general' ? 'center' : hAlign, vAlign: a.v, color }); pen.pop(); return; }
    const upright = Math.abs(deg) === 90; lines = s.lines(show, look, a.wrap && upright ? h - 3 : Infinity);
    const tw = Math.max(...lines.map(l => l.w)), th = lines.reduce((n, l) => n + (l.runs.length ? Math.max(...l.runs.map(q => lineHeight(q.font))) : lineHeight(look.font)), 0), rad = Math.abs(deg) * Math.PI / 180, bw = tw * Math.cos(rad) + th * Math.sin(rad), bh = tw * Math.sin(rad) + th * Math.cos(rad);
    if (a.shrink && upright && tw > h - 3) shrink = (h - 3) / tw;
    const across = a.h === 'general' ? upright ? number ? 'right' : 'left' : 'left' : hAlign, bx = across === 'right' ? x + w - pad - bw : across === 'center' ? x + (w - bw) / 2 : x + pad, by = a.v === 'top' ? y + 1 : a.v === 'center' ? y + (h - bh) / 2 : y + h - bh - 1;
    if (upright) pen.clip(x, y, w, h);
    pen.turn(deg, bx + bw / 2, by + bh / 2);
    await paintLines(pen, lines, look, { x: -tw / 2, y: -th / 2, w: tw, h: th, hAlign: upright ? a.v === 'top' ? deg < 0 ? 'right' : 'left' : a.v === 'center' ? 'center' : deg < 0 ? 'left' : 'right' : 'left', vAlign: 'top', color, shrink });
    pen.pop(); if (upright) pen.pop(); return;
  }
  if (number) {
    let text = show.text; const width = t => measure(t.replaceAll(FILL, ''), look.font), fits = w - 1.5 - indent - (icon || 0), exact = isExactFont(look.font.name);
    if (show.bad) text = '#'.repeat(400);
    if (width(text) > fits && !a.shrink) {
      if (show.general) { let k = text.replace('-', '').length; while (k > 1 && width(text) > fits) text = (show.value < 0 ? '-' : '') + general(Math.abs(show.value), --k); }
      const need = width(text); // another font than in Excel can be a little wider: make it narrower rather than show ###
      if (need > fits) { if (!show.bad && need * (exact ? .95 : .82) <= fits) stretch = fits / need; else if (!show.bad && need * .6 <= fits - 2) shrink = (fits - 2) / need; // Excel prints #### here; a smaller number can be read
        else { const one = measure('#', look.font); text = '#'.repeat(Math.max(1, Math.floor((w - 3) / one))); } }
    }
    show = { ...show, text }; lines = [{ runs: [{ t: text, font: look.font }], w: width(text) }];
    if (a.shrink && lines[0].w > room) shrink = Math.max(.1, room / lines[0].w);
    if (text.includes(FILL)) { hAlign = 'left'; }
  } else {
    lines = s.lines(show, look, a.wrap || hAlign === 'justify' || hAlign === 'distributed' ? Math.max(4, room + pad * 2 - WRAP - icon) : Infinity);
    if (wantFill && lines[0].w > 0 && lines[0].w * 2 < room) { const n = Math.floor(room / lines[0].w); lines = s.lines({ text: show.text.repeat(n) }, look, Infinity); }
    if (a.shrink && !a.wrap && lines[0].w > room) shrink = Math.max(.1, room / lines[0].w);
  }
  const widest = Math.max(...lines.map(l => l.w)) * shrink * stretch, tall = lines.reduce((n, l) => n + (l.runs.length ? Math.max(...l.runs.map(q => lineHeight(q.font))) : 0), 0) * shrink + (lines.length - 1) * (LEADING - .4) * shrink;
  const over = widest > room + .3, cutX = over ? spill : null, clip = over || tall > h + 2.5;
  if (clip) { const x1 = cutX ? cutX[0] : x, x2 = cutX ? cutX[1] : x + w; pen.clip(x1, y, Math.max(0, x2 - x1), h); }
  const vAlign = tall > h + 1 && a.v === 'center' && lines.length > 1 ? 'top' : a.v;
  if (hAlign === 'right' && !number) left = x + pad;
  await paintLines(pen, lines, look, { x: left, y, w: room, h, hAlign, vAlign, color, shrink, stretch, fillWidth: room });
  if (clip) pen.pop();
}
/** Header and footer codes: &L&C&R parts, &P page, &N pages, &D date, &T time, &F file, &A sheet, fonts and sizes. */
async function paintBand(pen, s, page, text, top, info, without) {
  const parts = { L: '', C: '', R: '' }; let side = 'C';
  for (let i = 0; i < text.length; i++) { if (text[i] === '&' && /[LCR]/.test(text[i + 1] || '')) { side = text[++i]; continue; } if (text[i] === '&' && text[i + 1] === '"') { const end = text.indexOf('"', i + 2); parts[side] += text.slice(i, end + 1); i = end; continue; } if (text[i] === '&') { parts[side] += text[i] + (text[++i] || ''); continue; } parts[side] += text[i]; }
  const { m, paper } = page, normal = s.book.styles.normal, aligned = s.sheet.hf?.align ?? true, left = aligned ? m.left : 50, right = paper.w - (aligned ? m.right : 50), now = info.now;
  for (const [key, code] of Object.entries(parts)) {
    if (!code || key === without) continue;
    const runs = []; let f = { ...normal, bold: false, italic: false, color: null }, i = 0, held = '';
    const flush = () => { if (held) runs.push({ t: held, font: f }); held = ''; };
    while (i < code.length) {
      if (code[i] !== '&') { held += code[i++]; continue; }
      const rest = code.slice(i + 1); let q;
      if ((q = /^"([^",]*)(?:,([^"]*))?"/.exec(rest))) { flush(); f = { ...f, ...(q[1] && q[1] !== '-' ? { name: q[1].startsWith('+') ? s.book.theme.minor : q[1] } : {}), bold: /bold/i.test(q[2] || ''), italic: /italic|oblique/i.test(q[2] || '') }; i += q[0].length + 1; }
      else if ((q = /^(\d{1,3})/.exec(rest))) { flush(); f = { ...f, size: +q[1] || 10 }; i += q[0].length + 1; }
      else if ((q = /^K([0-9A-F]{6})/i.exec(rest))) { flush(); f = { ...f, color: q[1].toUpperCase() }; i += 8; }
      else if ((q = /^K(\d\d)([+-]\d{3})/.exec(rest))) { flush(); f = { ...f, color: tinted(s.book.theme.colors[['lt1', 'dk1', 'lt2', 'dk2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6'][+q[1]]] || '000000', +q[2] / 100) }; i += 7; }
      else {
        const c = rest[0]; i += 2;
        if (c === 'P' || c === 'N') { let v = c === 'P' ? page.number : info.total; const add = /^([+-]\d+)/.exec(code.slice(i)); if (add && c === 'P') { v += +add[1]; i += add[1].length; } held += v; }
        else if (c === 'D') held += formatValue(now, 'SHORTDATE', info.options).text; else if (c === 'T') held += formatValue(now, 'h:mm AM/PM', info.options).text;
        else if (c === 'F') held += info.file; else if (c === 'A') held += s.sheet.name; else if (c === '&') held += '&';
        else if ('BIUESXY'.includes(c || ' ')) { flush(); f = { ...f, ...(c === 'B' ? { bold: !f.bold } : c === 'I' ? { italic: !f.italic } : c === 'U' ? { underline: f.underline ? '' : 'single' } : c === 'E' ? { underline: f.underline ? '' : 'double' } : c === 'S' ? { strike: !f.strike } : { vert: f.vert ? null : c === 'X' ? 'superscript' : 'subscript' }) }; }
      }
    }
    flush(); if (!runs.length) continue;
    await loadFonts(runs.map(r => r.font), hasRtl(code) ? 'arabic' : true);
    const look = { font: normal, align: { wrap: true, order: 0 } }, lines = []; let line = { runs: [], w: 0 };
    for (const r of runs) r.t.split('\n').forEach((t, k) => { if (k) { lines.push(line); line = { runs: [], w: 0 }; } if (t) { line.runs.push({ t, font: r.font }); line.w += measure(t, r.font); } }); lines.push(line);
    await paintLines(pen, lines, look, { x: left, y: top ? m.header : 0, w: right - left, h: top ? 10 : paper.h - m.footer, hAlign: { L: 'left', C: 'center', R: 'right' }[key], vAlign: top ? 'top' : 'bottom' });
  }
}
export async function paintPage(book, page, info) {
  const { s, scale, paper, m, rows, cols, tr, tc, heads } = page, { sheet } = s, pen = book.page(paper.w, paper.h);
  if (page.chart) { const { drawArt } = await import('./xlsx-drawing.js?v=stage-1-59x'); await drawArt(pen, page.chart.d, m.left, m.top, paper.w - m.left - m.right, paper.h - m.top - m.bottom, s); }
  // Where every column and row of this page stands, in sheet points.
  const line = (sums, sizes, repeat, [a, b, skip, only], start) => { const out = []; let p = start; if (repeat) for (let i = repeat.from; i <= repeat.to; i++) if (sizes[i] > 0) { out.push({ i, p, n: sizes[i] }); p += sizes[i]; } const head = out.length; if (skip || only) { out.push({ i: a, p: p - skip, n: sizes[a] }); return { out, end: p + (only ?? sizes[a] - skip), head, from: p }; } const from = p; for (let i = a; i <= b; i++) if (sizes[i] > 0) { out.push({ i, p, n: sizes[i] }); p += sizes[i]; } return { out, end: p, head, from }; };
  const X = line(s.x, s.width, tc, cols, heads.w), Y = line(s.y, s.height, tr, rows, heads.h), W = X.end, H = Y.end;
  if (sheet.rtl) for (const c of X.out) c.p = W + heads.w - c.p - c.n;
  const ox = m.left + (sheet.print.centerX ? Math.max(0, (paper.w - m.left - m.right - W * scale) / 2) : sheet.rtl ? Math.max(0, paper.w - m.left - m.right - START - W * scale) : START), oy = m.top + (sheet.print.centerY ? Math.max(0, (paper.h - m.top - m.bottom - H * scale) / 2) : START);
  if (!page.chart && X.out.length && Y.out.length) {
    pen.push(scale, ox, oy); pen.clip(-1.2, -1.2, W + 2.4, H + 2.4);
    const colAt = new Map(X.out.map(c => [c.i, c])), rowAt = new Map(Y.out.map(r => [r.i, r])), looks = new Map(), lookOf = (r, c) => { const k = at(r, c); if (!looks.has(k)) looks.set(k, s.look(r, c)); return looks.get(k); };
    /** The place of a merged area, also when a part of it is on another page. */
    const spread = a => { const place = (list, i1, i2, sizes, flip) => { const seen = list.filter(v => v.i >= i1 && v.i <= i2); if (!seen.length) return null; const all = (f, t) => { let n = 0; for (let i = f; i <= t; i++) n += sizes[i] || 0; return n; }, first = seen[0]; return { p: flip ? first.p + first.n + all(i1, first.i - 1) - all(i1, i2) : first.p - all(i1, first.i - 1), n: all(i1, i2) }; }; const x = place(X.out, a.c1, a.c2, s.width, sheet.rtl), y = place(Y.out, a.r1, a.r2, s.height); return x && y && { x: x.p, y: y.p, w: x.n, h: y.n }; };
    // 1. Fills. Neighbours with the same color are drawn as one, so no thin white lines show between them.
    const merges = new Map();
    for (const r of Y.out) {
      let run = null; const flush = () => { if (run) pen.rect(run.x, r.p, run.w, r.n, run.color); run = null; };
      const order = sheet.rtl ? X.out.slice().sort((a, b) => a.p - b.p) : X.out;
      for (const c of order) {
        const joined = s.merged.get(at(r.i, c.i)); if (joined) { merges.set(at(joined.r1, joined.c1), joined); flush(); continue; }
        const { fill } = lookOf(r.i, c.i);
        if (!fill || fill.color === 'FFFFFF' && !fill.pattern && !sheet.print.grid && !info.grid) { flush(); continue; }
        if (fill.stops || fill.pattern) { flush(); paintFill(pen, fill, c.p, r.p, c.n, r.n); continue; }
        if (run && run.color === fill.color && Math.abs(run.x + run.w - c.p) < .01) run.w += c.n; else { flush(); run = { x: c.p, w: c.n, color: fill.color }; }
      }
      flush();
    }
    for (const a of merges.values()) { const g = spread(a), { fill } = lookOf(a.r1, a.c1); if (g && fill) paintFill(pen, fill, g.x, g.y, g.w, g.h); }
    // 2. Grid lines, if wanted
    if (sheet.print.grid && info.grid !== false || info.grid) {
      const lines = [], hide = (r, c, right) => { const a = s.merged.get(at(r, c)); return a && (right ? c < a.c2 : r < a.r2); };
      for (const r of Y.out) { let from = null, to = 0; for (const c of X.out.slice().sort((a, b) => a.p - b.p)) { const off = hide(r.i, c.i, false) || lookOf(r.i, c.i).fill; if (off) { if (from !== null) lines.push(['M', from, r.p + r.n], ['L', to, r.p + r.n]); from = null; } else { from ??= c.p; to = c.p + c.n; } } if (from !== null) lines.push(['M', from, r.p + r.n], ['L', to, r.p + r.n]); }
      for (const c of X.out) { let from = null, to = 0; const x = sheet.rtl ? c.p : c.p + c.n; for (const r of Y.out) { const off = hide(r.i, c.i, true) || lookOf(r.i, c.i).fill; if (off) { if (from !== null) lines.push(['M', x, from], ['L', x, to]); from = null; } else { from ??= r.p; to = r.p + r.n; } } if (from !== null) lines.push(['M', x, from], ['L', x, to]); }
      pen.path([...lines, ...box(heads.w, heads.h, W - heads.w, H - heads.h)], { stroke: 'BFC5C9', width: .4 / Math.max(.5, scale) });
    }
    // 3. Bars, small charts, icons and text
    const sparks = sheet.sparks && new Map(sheet.sparks.map(k => [at(k.r, k.c), k]));
    for (const r of Y.out) {
      const row = sheet.rows.get(r.i);
      const inside = (c, look, show, g) => paintInside(pen, s, r.i, c, look, show, g);
      for (const c of X.out) {
        const key = at(r.i, c.i); if (s.merged.has(key)) continue;
        const spark = sparks?.get(key); if (spark) { const { drawSpark } = await import('./xlsx-drawing.js?v=stage-1-59x'); drawSpark(pen, spark, s.calc.list(spark.from, sheet), c.p, r.p, c.n, r.n); }
        if (!row?.cells.has(c.i)) continue;
        const look = lookOf(r.i, c.i), show = s.show(r.i, c.i, look); if (!show && !look.bar && !look.icon) continue;
        const g = { x: c.p, y: r.p, w: c.n, h: r.n };
        if (show && show.kind !== 'number' && !look.align.wrap && look.align.h !== 'fill' && !look.align.turn) g.spill = reach(s, r.i, c.i, g, show, look, sheet.rtl);
        if (show && look.align.h === 'centerContinuous') { let n = c.i + 1; while (colAt.has(n) && !s.show(r.i, n, lookOf(r.i, n)) && lookOf(r.i, n).align.h === 'centerContinuous') { g.w += colAt.get(n).n; n++; } }
        await inside(c.i, look, show, g);
      }
      // Text from a column on the page before can run on into this one.
      if (row && !tc) for (const [c, cell] of row.cells) {
        const near = c < cols[0] ? 1 : c > cols[1] ? -1 : 0; if (!near || typeof cell.v !== 'string' || !s.width[c] || s.merged.has(at(r.i, c)) || Math.abs(c - (near > 0 ? cols[0] : cols[1])) > 40) continue;
        const look = lookOf(r.i, c); if (look.align.wrap || look.align.turn || look.align.shrink) continue; const show = s.show(r.i, c, look); if (!show) continue;
        const edge = X.from, x = near > 0 ? edge - (s.x[cols[0]] - s.x[c]) : edge + (s.x[c] - s.x[cols[0]]), g = { x: sheet.rtl ? W + heads.w - x - s.width[c] : x, y: r.p, w: s.width[c], h: r.n }; g.spill = reach(s, r.i, c, g, show, look, sheet.rtl);
        if (g.spill[near > 0 !== !!sheet.rtl ? 1 : 0] !== (near > 0 !== !!sheet.rtl ? g.x + g.w : g.x)) await paintCell(pen, s, r.i, c, look, show, g);
      }
    }
    for (const a of merges.values()) { const g = spread(a); if (!g) continue; const look = lookOf(a.r1, a.c1), show = s.show(a.r1, a.c1, look); if (show || look.bar || look.icon) await paintInside(pen, s, a.r1, a.c1, look, show, g); }
    // 4. Borders: where two cells meet the stronger line wins, and lines that go on are drawn in one piece.
    paintBorders(pen, s, X, Y, lookOf, scale);
    // 5. Pictures, shapes and charts
    if (s.art.length) {
      const { drawArt } = await import('./xlsx-drawing.js?v=stage-1-59x');
      // The page itself and, as in Excel, the repeated rows and columns with the pictures that stand in them.
      const across = [{ p: X.from, n: W - X.from, at: s.x[cols[0]] + (cols[2] || 0) }], down = [{ p: Y.from, n: H - Y.from, at: s.y[rows[0]] + (rows[2] || 0) }];
      if (X.head) across.push({ p: heads.w, n: X.from - heads.w, at: s.x[tc.from] });
      if (Y.head) down.push({ p: heads.h, n: Y.from - heads.h, at: s.y[tr.from] });
      for (const v of down) for (const h of across) {
        const list = s.art.filter(a => a.x <= h.at + h.n && a.x + a.w >= h.at && a.y <= v.at + v.n && a.y + a.h >= v.at); if (!list.length) continue;
        pen.clip((sheet.rtl ? W + heads.w - h.p - h.n : h.p) - 1, v.p - 1, h.n + 2, v.n + 2);
        for (const a of list) { const x = h.p + a.x - h.at; await drawArt(pen, a.d, sheet.rtl ? W + heads.w - x - a.w : x, v.p + a.y - v.at, a.w, a.h, s); }
        pen.pop();
      }
    }
    for (const l of sheet.links) { const g = l.r2 - l.r1 < 5000 && l.c2 - l.c1 < 500 && spread(l); if (g) { const x = Math.max(0, g.x), y = Math.max(0, g.y); pen.link(l.url, x, y, Math.min(W, g.x + g.w) - x, Math.min(H, g.y + g.h) - y); } }
    if (heads.w) {
      const f = s.font(s.book.styles.normal, { size: 9, bold: false }), grid = [];
      for (const c of X.out) { const t = colName(c.i); await pen.text(t, f, c.p + (c.n - measure(t, f)) / 2, 10.5); grid.push(...box(c.p, 0, c.n, heads.h)); }
      for (const r of Y.out) { const t = String(r.i); await pen.text(t, f, (sheet.rtl ? W : 0) + (heads.w - measure(t, f)) / 2, r.p + r.n / 2 + 3.2); grid.push(...box(sheet.rtl ? W : 0, r.p, heads.w, r.n)); }
      pen.path(grid, { stroke: '808080', width: .4 });
    }
    pen.pop(); pen.pop();
  }
  const hf = sheet.hf;
  if (hf) { const first = hf.first && page.nth === 1, even = hf.even && page.number % 2 === 0, k = first ? 'first' : even ? 'even' : 'odd', own = info.numbers; if (hf[k + 'Header']) await paintBand(pen, s, page, hf[k + 'Header'], true, info, own?.top && own.side); if (hf[k + 'Footer']) await paintBand(pen, s, page, hf[k + 'Footer'], false, info, own && !own.top && own.side); }
  if (info.numbers) await paintBand(pen, s, { ...page, number: page.index }, '&' + info.numbers.side + '&9' + info.numbers.text, info.numbers.top, info);
  return pen.finish();
}
async function paintInside(pen, s, r, c, look, show, g) {
  if (look.bar) { const b = look.bar, x = g.x + 2, w = g.w - 4, from = Math.min(b.zero, b.size), len = Math.abs(b.size - b.zero); if (len > .002) { const bx = x + from * w, list = box(bx, g.y + 1.9, len * w, Math.max(1, g.h - 3.8)); if (b.v < 0 && b.zero) pen.path(list, { fill: b.negative }); else pen.gradient(list, bx, g.y, len * w, g.h, [[0, b.color], [1, b.solid ? b.color : mix(b.color, 'FFFFFF', .94)]], 0); } if (b.zero > 0 && b.zero < 1) pen.path([['M', x + b.zero * w, g.y], ['L', x + b.zero * w, g.y + g.h]], { stroke: '000000', width: .5, dash: [2, 1.5] }); }
  if (look.icon) { const size = Math.min(g.h - 2, look.font.size * 1.08), left = look.blank && look.align.h === 'center' ? g.x + (g.w - size) / 2 : g.x + 1.8; paintIcon(pen, look.icon, left, look.align.v === 'top' ? g.y + 1 : look.align.v === 'center' ? g.y + (g.h - size) / 2 : g.y + g.h - size - 1.5, size); }
  if (show) await paintCell(pen, s, r, c, look, show, g);
}
/** How far a text may run over empty neighbours: [left, right]. */
function reach(s, r, c, g, show, look, rtl) {
  const row = s.sheet.rows.get(r), need = measure(show.text, look.font) + 4 + look.align.indent * 6.75 + (look.icon ? look.font.size + 3 : 0), h = look.align.h === 'general' ? hasRtl(show.text) && isRtlLine(show.text) ? 'right' : show.kind === 'bool' ? 'center' : 'left' : look.align.h;
  const go = (step, extra) => { let n = c + step, w = 0; while (w < extra && n > 0 && n < s.width.length) { const cell = row.cells.get(n); if (cell && (cell.v !== undefined || cell.f || cell.shared !== undefined) || s.merged.has(at(r, n))) break; w += s.width[n]; n += step; } return w; };
  const extra = Math.max(0, need - g.w), right = h === 'right' ? 0 : h === 'center' ? extra / 2 + 2 : extra, left = h === 'right' ? extra : h === 'center' ? extra / 2 + 2 : 0;
  return [g.x - (left ? go(rtl ? 1 : -1, left) : 0), g.x + g.w + (right ? go(rtl ? -1 : 1, right) : 0)];
}
function paintBorders(pen, s, X, Y, lookOf, scale) {
  const pick = (a, b) => !a ? b : !b ? a : (sideWeight[b.style] || 0) > (sideWeight[a.style] || 0) ? b : a, runs = new Map();
  const inner = (r, c, side) => { const a = s.merged.get(at(r, c)); return a && (side === 'left' ? c > a.c1 : side === 'right' ? c < a.c2 : side === 'top' ? r > a.r1 : r < a.r2); };
  const edge = (r, c, side) => r < 1 || c < 1 || inner(r, c, side) ? null : lookOf(r, c).border[side];
  const add = (b, x1, y1, x2, y2) => { const key = b.style + b.color; if (!runs.has(key)) runs.set(key, { b, list: [] }); const l = runs.get(key).list, last = l[l.length - 1]; if (last && Math.abs(last[2] - x1) < .01 && Math.abs(last[3] - y1) < .01 && (last[0] === last[2] && x1 === x2 || last[1] === last[3] && y1 === y2)) { last[2] = x2; last[3] = y2; } else l.push([x1, y1, x2, y2]); };
  const cols = X.out.slice().sort((a, b) => a.p - b.p), flip = s.sheet.rtl, L = flip ? 'right' : 'left', R = flip ? 'left' : 'right', rowsN = Y.out.length;
  for (let k = 0; k <= rowsN; k++) { const up = Y.out[k - 1], down = Y.out[k], y = down ? down.p : up.p + up.n; for (const c of cols) { const b = pick(up ? edge(up.i, c.i, 'bottom') || (down ? null : edge(up.i + 1, c.i, 'top')) : null, down ? edge(down.i, c.i, 'top') || (up ? null : edge(down.i - 1, c.i, 'bottom')) : null); if (b) add(b, c.p, y, c.p + c.n, y); } }
  for (let k = 0; k <= cols.length; k++) { const a = cols[k - 1], b = cols[k], x = b ? b.p : a.p + a.n; for (const r of Y.out) { const line = pick(a ? edge(r.i, a.i, R) || (b ? null : edge(r.i, a.i + (flip ? -1 : 1), L)) : null, b ? edge(r.i, b.i, L) || (a ? null : edge(r.i, b.i + (flip ? 1 : -1), R)) : null); if (line) add(line, x, r.p, x, r.p + r.n); } }
  for (const r of Y.out) for (const c of cols) { const b = lookOf(r.i, c.i).border; if (b.diagonal && !s.merged.has(at(r.i, c.i))) { if (b.down) add(b.diagonal, c.p, r.p, c.p + c.n, r.p + r.n); if (b.up) add(b.diagonal, c.p, r.p + r.n, c.p + c.n, r.p); } }
  for (const { b, list } of [...runs.values()].sort((p, q) => (sideWeight[p.b.style] || 0) - (sideWeight[q.b.style] || 0))) {
    const [w, dash] = LINES[b.style] || LINES.thin, width = Math.max(w, (b.style === 'hair' ? .12 : .3) / scale), off = b.style === 'double' ? 1.44 : 0, path = [];
    for (const [x1, y1, x2, y2] of list) for (const d of off ? [-off, off] : [0]) { const flat = y1 === y2; path.push(['M', x1 + (flat ? 0 : d), y1 + (flat ? d : 0)], ['L', x2 + (flat ? 0 : d), y2 + (flat ? d : 0)]); }
    pen.path(path, { stroke: b.color, width, dash, cap: dash ? 0 : 2 });
  }
}

/* ---------- The whole file ---------- */
/** Measures every sheet once. Afterwards plan() is quick and can run on every change of a setting. */
export async function prepare(book, options, { pause = async () => {}, say = () => {} } = {}) {
  const used = new Set([book.styles.normal]), list = []; let arabic = false;
  for (const sheet of book.sheets) { for (const row of sheet.rows.values()) for (const cell of row.cells.values()) { const xf = book.styles.xfs[cell.s]; if (xf && (cell.v !== undefined || cell.f || cell.shared !== undefined)) used.add(xf.font); if (!arabic && typeof cell.v === 'string' && hasRtl(cell.v)) arabic = true; if (cell.runs) for (const r of cell.runs) if (r.font) used.add({ ...(xf?.font || book.styles.normal), bold: false, italic: false, ...r.font }); } await pause(); }
  const all = [...used]; // conditional formats and table looks can make a font bold or slanted
  if (book.sheets.some(s => s.tables.length || s.cf.length)) for (const f of [...used]) all.push({ ...f, bold: true }, { ...f, italic: true }, { ...f, bold: true, italic: true });
  for (const s of book.sheets) for (const d of s.drawings) all.push(...(d.fonts || []));
  await loadFonts(all, arabic || book.sheets.some(s => s.drawings.length) ? 'arabic' : true);
  const calc = calculator(book, options);
  for (const [i, sheet] of book.sheets.entries()) { say('Measuring “' + sheet.name + '”…', i, book.sheets.length); await pause(); const s = new Sheet(book, sheet, calc, { date1904: book.date1904, ...options }); await s.measureAll(pause); list.push(s); }
  return { book, sheets: list, calc };
}
export function plan(ready, chosen, settings) {
  const pages = [], parts = [];
  for (const i of chosen) {
    const s = ready.sheets[i], own = settings.sizes?.[i] ? { ...settings, size: settings.sizes[i] } : settings, made = planSheet(s, own, i);
    made.pages.forEach((p, k) => { p.nth = k + 1; pages.push(p); });
    parts.push({ index: i, name: s.sheet.name, from: pages.length - made.pages.length, count: made.pages.length, scale: made.scale, paper: made.paper, landscape: made.landscape });
  }
  let n = 0; for (const [i, p] of pages.entries()) { p.index = i + 1; if (p.nth === 1 && p.s.sheet.setup.first !== null && p.s.sheet.setup.first !== undefined) n = p.s.sheet.setup.first - 1; p.number = ++n; }
  return { pages, parts };
}
/** Does the file carry its own print settings for this sheet? */
export const hasPrintSetup = sheet => !!(sheet.setup.fit || sheet.colBreaks.length || sheet.defined?.area);
/** Dates whose look depends on the computer: Excel's own short date, and every "/" in a date format. */
export function usesLocalDates(book) { return book.styles.xfs.some(x => /SHORTDATE/.test(x.code) || x.code.replace(/\\./g, '').includes('/') && isDateCode(x.code)); }
export { Book, cleanText, isDateCode, longNumber };
