// Excel to PDF: a small formula reader. Excel saves the results of formulas in the file, and those are used as they are.
// This is only for two cases: conditional formatting rules, and files made by other programs that carry no saved results.
import { range, colNumber, MAX_ROW, MAX_COL } from './xlsx-open.js?v=stage-1-59z3';
import { cleanText, dateParts, formatValue, longNumber } from './xlsx-format.js?v=stage-1-59z3';

export class Unknown extends Error {}
class Fault { constructor(code) { this.code = code; } }
const NA = new Fault('#N/A'), VALUE = new Fault('#VALUE!'), DIV = new Fault('#DIV/0!'), NUM = new Fault('#NUM!'), REF = new Fault('#REF!');

/* ---------- Reading a formula ---------- */
const TOKEN = /\s*(?:("(?:[^"]|"")*")|(#(?:N\/A|VALUE!|REF!|DIV\/0!|NUM!|NAME\?|NULL!))|((?:'(?:[^']|'')*'|[A-Za-z_\u00c0-\uffff][\w.\u00c0-\uffff]*)!)?(\$?[A-Z]{1,3}\$?\d+(?::\$?[A-Z]{1,3}\$?\d+)?(?![\w(.])|\$?[A-Z]{1,3}:\$?[A-Z]{1,3}(?![\w(])|\$?\d+:\$?\d+)|(\d+\.?\d*(?:E[+-]?\d+)?|\.\d+(?:E[+-]?\d+)?)|([A-Za-z_\\\u00c0-\uffff][\w.\u00c0-\uffff]*(?:\[[^\]]*(?:\[[^\]]*\][^\]]*)*\])?)|(<=|>=|<>|[-+*/^&=<>%(),;{}:]))/giy;
function lex(text) {
  const out = []; TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < text.length) {
    const at = TOKEN.lastIndex, m = TOKEN.exec(text);
    if (!m) { if (!text.slice(at).trim()) break; throw new Unknown('formula'); }
    if (m[1]) out.push({ str: m[1].slice(1, -1).replace(/""/g, '"') });
    else if (m[2]) out.push({ err: m[2] });
    else if (m[4]) out.push({ ref: m[4], sheet: m[3] ? m[3].slice(0, -1).replace(/^'|'$/g, '').replace(/''/g, "'") : null });
    else if (m[5]) out.push({ num: +m[5] });
    else if (m[6]) out.push({ name: m[6], sheet: m[3] });
    else out.push({ op: m[7] });
  }
  return out;
}
const LEVEL = { '=': 1, '<>': 1, '<': 1, '>': 1, '<=': 1, '>=': 1, '&': 2, '+': 3, '-': 3, '*': 4, '/': 4, '^': 6 };
const trees = new Map();
function parse(text) {
  let tree = trees.get(text);
  if (tree) return tree;
  const list = lex(text); let i = 0;
  const is = op => list[i]?.op === op, take = op => { if (!is(op)) throw new Unknown('formula'); i++; };
  const atom = () => {
    const t = list[i++];
    if (!t) throw new Unknown('formula');
    if (t.num !== undefined) return { k: 'v', v: t.num };
    if (t.str !== undefined) return { k: 'v', v: t.str };
    if (t.err) return { k: 'v', v: new Fault(t.err) };
    if (t.ref) return cellRef(t);
    if (t.name) {
      const name = t.name.toUpperCase().replace(/^_XLFN\.(_XLWS\.)?|^_XLWS\./, '');
      if (is('(')) {
        i++; const args = [];
        if (!is(')')) for (;;) { args.push(is(',') || is(')') || is(';') ? { k: 'v', v: undefined } : expr(0)); if (is(',') || is(';')) i++; else break; }
        take(')'); return { k: 'f', name, args };
      }
      if (name === 'TRUE' || name === 'FALSE') return { k: 'v', v: name === 'TRUE' };
      return { k: 'n', name: t.name };
    }
    if (t.op === '(') { const e = expr(0); take(')'); return e; }
    if (t.op === '-') { const e = expr(5); return { k: 'neg', a: e }; }
    if (t.op === '+') return expr(5);
    if (t.op === '{') { const rows = [[]]; while (!is('}')) { if (is(';')) { rows.push([]); i++; } else if (is(',')) i++; else { const e = atom(); rows[rows.length - 1].push(e.k === 'neg' ? -e.a.v : e.v); } } i++; return { k: 'v', v: rows }; }
    throw new Unknown('formula');
  };
  const expr = level => {
    let a = atom();
    while (is('%')) { i++; a = { k: 'pct', a }; }
    while (list[i]?.op && LEVEL[list[i].op] > level) { const op = list[i++].op; let b = expr(LEVEL[op]); a = { k: 'op', op, a, b }; while (is('%')) { i++; a = { k: 'pct', a }; } }
    return a;
  };
  tree = expr(0);
  if (i < list.length) throw new Unknown('formula');
  trees.set(text, tree);
  return tree;
}
function cellRef({ ref, sheet }) {
  const ends = ref.split(':').map(p => { const m = /^(\$?)([A-Z]*)(\$?)(\d*)$/i.exec(p); return m[2] ? { ca: !!m[1], c: colNumber(m[2].toUpperCase()), ra: !!m[3], r: m[4] ? +m[4] : null } : { c: null, ra: !!m[1] || !!m[3], r: +m[4] }; });
  return { k: 'r', sheet, a: ends[0], b: ends[1] || null };
}

/* ---------- Values ---------- */
class Area { constructor(sheet, r1, c1, r2, c2) { Object.assign(this, { sheet, r1, c1, r2, c2 }); } }
const num = v => { if (v instanceof Fault) throw v; if (v === undefined || v === null) return 0; if (typeof v === 'number') return v; if (typeof v === 'boolean') return v ? 1 : 0; const t = String(v).trim().replace(/,/g, ''); const p = /^(.*)%$/.exec(t); if (t === '' || !Number.isFinite(+(p ? p[1] : t))) throw VALUE; return p ? +p[1] / 100 : +t; };
const str = v => { if (v instanceof Fault) throw v; return v === undefined || v === null ? '' : typeof v === 'boolean' ? (v ? 'TRUE' : 'FALSE') : typeof v === 'number' ? longNumber(v) : String(v); };
const truth = v => { if (v instanceof Fault) throw v; if (typeof v === 'string') { if (/^true$/i.test(v)) return true; if (/^false$/i.test(v)) return false; throw VALUE; } return !!v; };
const rank = v => typeof v === 'number' ? 0 : typeof v === 'string' ? 1 : 2;
function compare(a, b) {
  if (a instanceof Fault) throw a; if (b instanceof Fault) throw b;
  if (a === undefined) a = typeof b === 'string' ? '' : typeof b === 'boolean' ? false : 0;
  if (b === undefined) b = typeof a === 'string' ? '' : typeof a === 'boolean' ? false : 0;
  if (rank(a) !== rank(b)) return rank(a) - rank(b);
  if (typeof a === 'string') { a = a.toLowerCase(); b = b.toLowerCase(); }
  return typeof a === 'number' && Math.abs(a - b) < 1e-12 * Math.max(1, Math.abs(a)) ? 0 : a < b ? -1 : a > b ? 1 : 0;
}
const serial = (y, m, d) => { if (y < 1900) y += 1900; const n = Date.UTC(y, m - 1, d) / 864e5 + 25569; return n < 61 ? n - 1 : n; };
const today = () => { const d = new Date(); return serial(d.getFullYear(), d.getMonth() + 1, d.getDate()); };
const escape = t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const wild = t => new RegExp('^' + t.replace(/~([*?~])|([*?])|([^*?~]+|~)/g, (_, e, w, p) => e ? escape(e) : w ? (w === '*' ? '[\\s\\S]*' : '[\\s\\S]') : escape(p)) + '$', 'i');
function matcher(want) {
  const m = typeof want === 'string' && /^(<=|>=|<>|<|>|=)?([\s\S]*)$/.exec(want);
  if (!m) return v => v !== undefined && compare(v, want) === 0;
  const op = m[1] || '=', text = m[2], n = text.trim() !== '' && Number.isFinite(+text) ? +text : null;
  if (op === '=' || op === '<>') { const re = wild(text), hit = v => text === '' ? v === undefined || v === '' : n !== null ? v === n || typeof v === 'string' && v.trim() !== '' && +v === n : typeof v === 'string' ? re.test(v) : typeof v === 'boolean' && String(v).toUpperCase() === text.toUpperCase(); return op === '=' ? hit : v => !hit(v); }
  const goal = n ?? text;
  return v => v !== undefined && rank(v) === rank(goal) && (c => op === '<' ? c < 0 : op === '>' ? c > 0 : op === '<=' ? c <= 0 : c >= 0)(compare(v, goal));
}
const toPlaces = (x, p, how) => { const f = 10 ** Math.abs(p), y = p >= 0 ? +(Math.abs(x) * f).toPrecision(15) : Math.abs(x) / f, r = how(y); return Math.sign(x) * (p >= 0 ? r / f : r * f); };

/** book -> { cell(sheet, r, c), test(formula, ...), value(formula, ...) } */
export function calculator(book, settings = {}) {
  const byName = new Map(book.sheets.map(s => [s.name.toUpperCase(), s])), busy = new Set();
  let depth = 0;
  const failed = new Set();
  const limits = sheet => sheet.extent ||= (() => { let r = 0, c = 0; for (const [n, row] of sheet.rows) { if (n > r && row.cells.size) r = n; for (const k of row.cells.keys()) if (k > c) c = k; } return { r, c }; })();
  function cell(sheet, r, c) {
    const one = sheet.rows.get(r)?.cells.get(c);
    if (!one) return undefined;
    const again = book.recalc && !one.made && !one.tried && (one.f || one.shared !== undefined); // the program that made this file left the results to Excel
    if (!again && one.error) return new Fault(one.v);
    if (!again && one.v !== undefined) return one.v;
    const base = one.shared !== undefined && !one.f ? sheet.shared.get(one.shared) : null, text = one.f || base?.text;
    if (!text) return undefined;
    if (one.tried) return undefined;
    const key = sheet.name + '!' + r + ',' + c;
    if (busy.has(key)) throw new Unknown('circle');
    if (depth > 400) throw new Unknown('deep');
    busy.add(key); depth++;
    try {
      let v = single(run(parse(text), { sheet, r, c, dr: base ? r - base.r : 0, dc: base ? c - base.c : 0 }), { r, c });
      one.made = true;
      if (v instanceof Fault) { one.v = v.code; one.error = true; return v; }
      if (v === undefined) v = 0;
      one.v = v; one.error = false;
      return v;
    } catch (error) {
      one.tried = true;
      if (error instanceof Fault) { one.v = error.code; one.error = one.made = true; return error; }
      if (one.v !== undefined) return one.error ? new Fault(one.v) : one.v; // keep the saved result
      failed.add(key); throw error;
    } finally { busy.delete(key); depth--; }
  }
  const single = (v, at) => {
    if (v instanceof Area) {
      if (v.r1 === v.r2 && v.c1 === v.c2) return cell(v.sheet, v.r1, v.c1);
      if (v.c1 === v.c2 && at.r >= v.r1 && at.r <= v.r2) return cell(v.sheet, at.r, v.c1);
      if (v.r1 === v.r2 && at.c >= v.c1 && at.c <= v.c2) return cell(v.sheet, v.r1, at.c);
      return cell(v.sheet, v.r1, v.c1);
    }
    return Array.isArray(v) ? v[0]?.[0] : v;
  };
  const grid = v => {
    if (Array.isArray(v)) return v;
    if (!(v instanceof Area)) return [[v]];
    const max = limits(v.sheet), out = [];
    for (let r = v.r1; r <= Math.min(v.r2, Math.max(max.r, v.r1)); r++) { const row = []; for (let c = v.c1; c <= Math.min(v.c2, Math.max(max.c, v.c1)); c++) row.push(cell(v.sheet, r, c)); out.push(row); }
    return out;
  };
  const flat = v => grid(v).flat();
  const map2 = (a, b, f, at) => {
    const many = v => Array.isArray(v) || v instanceof Area && (v.r1 !== v.r2 || v.c1 !== v.c2);
    if (!at.array || !many(a) && !many(b)) { return f(single(a, at), single(b, at)); }
    const x = grid(a), y = grid(b), rows = Math.max(x.length, y.length), cols = Math.max(x[0].length, y[0].length);
    return Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (_, c) => { try { return f(x[x.length > 1 ? r : 0]?.[x[0].length > 1 ? c : 0], y[y.length > 1 ? r : 0]?.[y[0].length > 1 ? c : 0]); } catch (e) { if (e instanceof Fault) return e; throw e; } }));
  };
  function tableRef(name, at) {
    const m = /^([^[]*)\[(.*)\]$/s.exec(name);
    if (!m) return null;
    let sheet, t;
    for (const s of book.sheets) for (const x of s.tables) if (m[1] ? x.name?.toUpperCase() === m[1].toUpperCase() : s === at.sheet && at.r >= x.r1 && at.r <= x.r2 && at.c >= x.c1 && at.c <= x.c2) { sheet = s; t = x; }
    if (!t) throw new Unknown('table');
    const parts = m[2].includes('[') ? [...m[2].matchAll(/\[([^\]]*)\]/g)].map(x => x[1]) : [m[2].replace(/^@/, '')], here = /^@|\[#This Row\]/i.test(m[2]);
    let r1 = t.r1 + t.header, r2 = t.r2 - t.total; const cols = [];
    for (const p of parts) { if (/^#all$/i.test(p)) { r1 = t.r1; r2 = t.r2; } else if (/^#headers$/i.test(p)) { r1 = r2 = t.r1; } else if (/^#totals$/i.test(p)) { r1 = r2 = t.r2; } else if (/^#/.test(p) || !p) continue; else { const i = t.columns.findIndex(c => c.toUpperCase() === p.replace(/'(.)/g, '$1').toUpperCase()); if (i < 0) throw REF; cols.push(t.c1 + i); } }
    if (here) r1 = r2 = at.r;
    return new Area(sheet, r1, cols.length ? Math.min(...cols) : t.c1, r2, cols.length ? Math.max(...cols) : t.c2);
  }
  function run(n, at) {
    switch (n.k) {
      case 'v': return n.v;
      case 'r': {
        const sheet = n.sheet ? byName.get(n.sheet.toUpperCase()) : at.sheet;
        if (!sheet) throw new Unknown('sheet');
        const b = n.b || n.a, move = (p, whole) => ({ r: p.r === null ? whole ? MAX_ROW : 1 : p.ra ? p.r : p.r + at.dr, c: p.c === null ? whole ? MAX_COL : 1 : p.ca ? p.c : p.c + at.dc });
        const p = move(n.a), q = move(b, true);
        if (p.r < 1 || p.c < 1) throw REF;
        return new Area(sheet, Math.min(p.r, q.r), Math.min(p.c, q.c), Math.max(p.r, q.r), Math.max(p.c, q.c));
      }
      case 'n': {
        const t = tableRef(n.name, at); if (t) return t;
        const text = book.names.get(at.sheet.name + '!' + n.name.toUpperCase()) ?? book.names.get(n.name.toUpperCase());
        if (text === undefined) throw new Unknown('name');
        return run(parse(text), { ...at, dr: 0, dc: 0 });
      }
      case 'neg': return map2(run(n.a, at), 0, a => -num(a), at);
      case 'pct': return map2(run(n.a, at), 0, a => num(a) / 100, at);
      case 'op': return map2(run(n.a, at), run(n.b, at), (a, b) => {
        switch (n.op) {
          case '+': return num(a) + num(b); case '-': { const x = num(a), y = num(b), d = x - y; return Math.abs(d) < 1e-15 * Math.max(Math.abs(x), Math.abs(y)) * 8 ? 0 : d; } case '*': return num(a) * num(b);
          case '/': { const d = num(b); if (!d) throw DIV; return num(a) / d; } case '^': return num(a) ** num(b); case '&': return str(a) + str(b);
          default: { const c = compare(a, b); return n.op === '=' ? c === 0 : n.op === '<>' ? c !== 0 : n.op === '<' ? c < 0 : n.op === '>' ? c > 0 : n.op === '<=' ? c <= 0 : c >= 0; }
        }
      }, at);
      case 'f': return call(n.name, n.args, at);
    }
    throw new Unknown('formula');
  }
  function call(name, args, at) {
    const raw = i => run(args[i], at), one = i => i < args.length ? single(raw(i), at) : undefined;
    const N = (i, other) => i < args.length && args[i].v !== undefined || i < args.length && args[i].k !== 'v' ? num(one(i)) : other, S = i => str(one(i));
    const values = (from = 0) => { const out = []; for (let i = from; i < args.length; i++) { const v = raw(i), wide = v instanceof Area || Array.isArray(v); for (const x of wide ? flat(v) : [v]) { if (x instanceof Fault) throw x; if (typeof x === 'number') out.push(x); else if (!wide && x !== undefined) out.push(num(x)); } } return out; };
    const filled = () => args.flatMap((_, i) => flat(raw(i)));
    const chosen = from => { let hit = null; for (let i = from; i + 1 < args.length; i += 2) { const test = matcher(one(i + 1)), list = flat(raw(i)); hit = (hit || list.map(() => true)).map((x, k) => x && test(list[k])); } return hit; };
    const sum = l => l.reduce((a, b) => a + b, 0);
    const picked = (area, hit) => { const list = flat(area); return hit.flatMap((x, k) => x && typeof list[k] === 'number' ? [list[k]] : []); };
    const part = i => dateParts(N(i), book.date1904);
    const avg = l => { if (!l.length) throw DIV; return sum(l) / l.length; };
    const spread = (l, less) => { if (l.length <= less) throw DIV; const m = avg(l); return sum(l.map(x => (x - m) ** 2)) / (l.length - less); };
    switch (name) {
      case 'SUM': return sum(values()); case 'AVERAGE': return avg(values()); case 'PRODUCT': return values().reduce((a, b) => a * b, 1);
      case 'MIN': { const l = values(); return l.length ? l.reduce((a, b) => Math.min(a, b)) : 0; } case 'MAX': { const l = values(); return l.length ? l.reduce((a, b) => Math.max(a, b)) : 0; }
      case 'COUNT': return filled().filter(x => typeof x === 'number').length; case 'COUNTA': return filled().filter(x => x !== undefined).length; case 'COUNTBLANK': { const v = raw(0), all = v instanceof Area ? (v.r2 - v.r1 + 1) * (v.c2 - v.c1 + 1) : 1; return all - flat(v).filter(x => x !== undefined && x !== '').length; }
      case 'MEDIAN': { const l = values().sort((a, b) => a - b), h = l.length >> 1; if (!l.length) throw NUM; return l.length % 2 ? l[h] : (l[h - 1] + l[h]) / 2; }
      case 'STDEV': case 'STDEV.S': return Math.sqrt(spread(values(), 1)); case 'STDEVP': case 'STDEV.P': return Math.sqrt(spread(values(), 0)); case 'VAR': case 'VAR.S': return spread(values(), 1); case 'VARP': case 'VAR.P': return spread(values(), 0);
      case 'SUBTOTAL': { const f = { 1: 'AVERAGE', 2: 'COUNT', 3: 'COUNTA', 4: 'MAX', 5: 'MIN', 6: 'PRODUCT', 9: 'SUM' }[N(0) % 100]; if (!f) throw new Unknown(name);
        const lists = args.slice(1).map((_, i) => { const v = raw(i + 1); if (!(v instanceof Area)) throw new Unknown(name); const out = []; for (let r = v.r1; r <= Math.min(v.r2, limits(v.sheet).r); r++) { const row = v.sheet.rows.get(r); if (row?.hidden) continue; for (let c = v.c1; c <= Math.min(v.c2, limits(v.sheet).c); c++) { if (/SUBTOTAL\(/i.test(row?.cells.get(c)?.f || '')) continue; out.push(cell(v.sheet, r, c)); } } return { k: 'v', v: [out] }; });
        return call(f, lists, at); }
      case 'COUNTIF': return flat(raw(0)).filter(matcher(one(1))).length;
      case 'COUNTIFS': return chosen(0).filter(Boolean).length;
      case 'SUMIF': case 'AVERAGEIF': { const a = raw(0); let b = args.length > 2 ? raw(2) : a; if (b instanceof Area && a instanceof Area) b = new Area(b.sheet, b.r1, b.c1, b.r1 + a.r2 - a.r1, b.c1 + a.c2 - a.c1); const test = matcher(one(1)); let l;
        if (a instanceof Area && b instanceof Area) { l = []; const max = limits(a.sheet); for (let r = a.r1; r <= Math.min(a.r2, max.r); r++) for (let c = a.c1; c <= Math.min(a.c2, max.c); c++) if (test(cell(a.sheet, r, c))) { const x = cell(b.sheet, b.r1 + r - a.r1, b.c1 + c - a.c1); if (typeof x === 'number') l.push(x); } } else l = picked(b, flat(a).map(test));
        return name === 'SUMIF' ? sum(l) : avg(l); }
      case 'SUMIFS': return sum(picked(raw(0), chosen(1))); case 'AVERAGEIFS': return avg(picked(raw(0), chosen(1)));
      case 'MAXIFS': return Math.max(0, ...picked(raw(0), chosen(1))); case 'MINIFS': { const l = picked(raw(0), chosen(1)); return l.length ? Math.min(...l) : 0; }
      case 'SUMPRODUCT': { const l = args.map(a => flat(run(a, { ...at, array: true }))); return sum(l[0].map((_, i) => l.reduce((p, x) => { if (x[i] instanceof Fault) throw x[i]; return p * (typeof x[i] === 'number' ? x[i] : typeof x[i] === 'boolean' && l.length === 1 ? +x[i] : 0); }, 1))); }
      case 'IF': return truth(one(0)) ? args.length > 1 ? args[1].v === undefined && args[1].k === 'v' ? 0 : raw(1) : true : args.length > 2 ? args[2].v === undefined && args[2].k === 'v' ? 0 : raw(2) : false;
      case 'IFS': for (let i = 0; i + 1 < args.length; i += 2) if (truth(one(i))) return raw(i + 1); throw NA;
      case 'SWITCH': { const v = one(0); let i = 1; for (; i + 1 < args.length; i += 2) if (compare(v, one(i)) === 0) return raw(i + 1); if (i < args.length) return raw(i); throw NA; }
      case 'IFERROR': case 'IFNA': try { const v = one(0); if (v instanceof Fault && (name === 'IFERROR' || v.code === '#N/A')) return raw(1); return v; } catch (e) { if (e instanceof Fault && (name === 'IFERROR' || e.code === '#N/A')) return raw(1); throw e; }
      case 'AND': case 'OR': case 'XOR': { const l = args.flatMap((_, i) => { const v = raw(i); return v instanceof Area || Array.isArray(v) ? flat(v).filter(x => typeof x === 'boolean' || typeof x === 'number' || x instanceof Fault) : [v]; }).map(truth); return name === 'AND' ? l.every(Boolean) : name === 'OR' ? l.some(Boolean) : l.filter(Boolean).length % 2 === 1; }
      case 'NOT': return !truth(one(0));
      case 'ROUND': return toPlaces(N(0), N(1, 0), Math.round); case 'ROUNDUP': return toPlaces(N(0), N(1, 0), Math.ceil); case 'ROUNDDOWN': case 'TRUNC': return toPlaces(N(0), N(1, 0), Math.floor);
      case 'INT': return Math.floor(N(0)); case 'ABS': return Math.abs(N(0)); case 'SIGN': return Math.sign(N(0)); case 'SQRT': { const x = N(0); if (x < 0) throw NUM; return Math.sqrt(x); } case 'POWER': return N(0) ** N(1); case 'EXP': return Math.exp(N(0)); case 'LN': return Math.log(N(0)); case 'LOG10': return Math.log10(N(0)); case 'LOG': return Math.log(N(0)) / Math.log(N(1, 10)); case 'PI': return Math.PI;
      case 'MOD': { const b = N(1); if (!b) throw DIV; const a = N(0); return a - b * Math.floor(a / b); } case 'QUOTIENT': { const b = N(1); if (!b) throw DIV; return Math.trunc(N(0) / b); }
      case 'MROUND': { const m = N(1); return m ? Math.round(N(0) / m) * m : 0; } case 'CEILING': case 'CEILING.MATH': { const m = Math.abs(N(1, 1)); return m ? Math.ceil(+(N(0) / m).toPrecision(14)) * m : 0; } case 'FLOOR': case 'FLOOR.MATH': { const m = Math.abs(N(1, 1)); return m ? Math.floor(+(N(0) / m).toPrecision(14)) * m : 0; }
      case 'ROW': { const v = args.length ? raw(0) : null; return v ? v.r1 : at.r; } case 'COLUMN': { const v = args.length ? raw(0) : null; return v ? v.c1 : at.c; } case 'ROWS': { const v = raw(0); return v.r2 - v.r1 + 1; } case 'COLUMNS': { const v = raw(0); return v.c2 - v.c1 + 1; }
      case 'TODAY': return today(); case 'NOW': { const d = new Date(); return today() + (d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds()) / 86400; }
      case 'DATE': return serial(N(0), N(1), N(2)); case 'TIME': return (N(0) * 3600 + N(1) * 60 + N(2)) / 86400 % 1;
      case 'YEAR': return part(0).y; case 'MONTH': return part(0).m; case 'DAY': return part(0).d; case 'HOUR': return Math.floor(Math.round(part(0).seconds) / 3600) % 24; case 'MINUTE': return Math.floor(Math.round(part(0).seconds) / 60) % 60; case 'SECOND': return Math.round(part(0).seconds) % 60;
      case 'WEEKDAY': { const w = part(0).w, t = N(1, 1); return t === 1 ? w + 1 : t === 2 ? (w + 6) % 7 + 1 : t === 3 ? (w + 6) % 7 : (() => { throw new Unknown(name); })(); }
      case 'EDATE': { const p = part(0), last = new Date(Date.UTC(p.y, p.m + N(1), 0)).getUTCDate(); return serial(p.y, p.m + N(1), Math.min(p.d, last)); } case 'EOMONTH': { const p = part(0); return serial(p.y, p.m + N(1) + 1, 0); } case 'DAYS': return N(0) - N(1);
      case 'DATEDIF': { const a = part(0), b = part(1), kind = S(2).toUpperCase(), months = (b.y - a.y) * 12 + b.m - a.m - (b.d < a.d ? 1 : 0); if (kind === 'D') return Math.floor(N(1)) - Math.floor(N(0)); if (kind === 'M') return months; if (kind === 'Y') return Math.floor(months / 12); if (kind === 'YM') return months % 12; throw new Unknown(name); }
      case 'NETWORKDAYS': { let a = Math.floor(N(0)), b = Math.floor(N(1)), n = 0; const off = new Set(args.length > 2 ? flat(raw(2)) : []); if (Math.abs(b - a) > 40000) throw new Unknown(name); const s = a <= b ? 1 : -1; for (let d = a; s > 0 ? d <= b : d >= b; d += s) { const w = ((d - 1) % 7 + 7) % 7; if (w && w !== 6 && !off.has(d)) n++; } return n * s; }
      case 'LEFT': return [...S(0)].slice(0, N(1, 1)).join(''); case 'RIGHT': { const n = N(1, 1), t = S(0); return n ? t.slice(-n) : ''; } case 'MID': return S(0).substr(N(1) - 1, N(2)); case 'LEN': return S(0).length; case 'TRIM': return S(0).trim().replace(/ +/g, ' '); case 'CLEAN': return S(0).replace(/[\x00-\x1f]/g, '');
      case 'UPPER': return S(0).toUpperCase(); case 'LOWER': return S(0).toLowerCase(); case 'PROPER': return S(0).toLowerCase().replace(/\p{L}+/gu, w => w[0].toUpperCase() + w.slice(1)); case 'EXACT': return S(0) === S(1); case 'REPT': return S(0).repeat(Math.min(5000, N(1))); case 'CHAR': return String.fromCharCode(N(0)); case 'CODE': return S(0).charCodeAt(0);
      case 'FIND': { const i = S(1).indexOf(S(0), N(2, 1) - 1); if (i < 0) throw VALUE; return i + 1; } case 'SEARCH': { const m = new RegExp(wild(S(0)).source.slice(1, -1), 'i').exec(S(1).slice(N(2, 1) - 1)); if (!m) throw VALUE; return m.index + N(2, 1); }
      case 'SUBSTITUTE': { const t = S(0), a = S(1), b = S(2); if (!a) return t; if (args.length < 4) return t.split(a).join(b); let k = 0; return t.replace(new RegExp(escape(a), 'g'), x => ++k === N(3) ? b : x); } case 'REPLACE': { const t = S(0), i = N(1) - 1; return t.slice(0, i) + S(3) + t.slice(i + N(2)); }
      case 'CONCATENATE': return args.map((_, i) => S(i)).join(''); case 'CONCAT': return filled().map(str).join(''); case 'TEXTJOIN': { const skip = truth(one(1)); return args.slice(2).flatMap((_, i) => flat(raw(i + 2))).map(str).filter(t => !skip || t !== '').join(S(0)); }
      case 'TEXT': { const v = one(0); return cleanText(formatValue(typeof v === 'string' && v.trim() !== '' && Number.isFinite(+v) ? +v : v ?? 0, S(1), { date1904: book.date1904, ...settings }).text); } case 'VALUE': return num(one(0)); case 'T': { const v = one(0); return typeof v === 'string' ? v : ''; } case 'N': { const v = one(0); return typeof v === 'number' ? v : v === true ? 1 : 0; }
      case 'ISBLANK': return one(0) === undefined; case 'ISNUMBER': case 'ISTEXT': case 'ISNONTEXT': case 'ISLOGICAL': case 'ISERROR': case 'ISERR': case 'ISNA': { let v; try { v = one(0); } catch (e) { if (!(e instanceof Fault)) throw e; v = e; } return name === 'ISNUMBER' ? typeof v === 'number' : name === 'ISTEXT' ? typeof v === 'string' : name === 'ISNONTEXT' ? typeof v !== 'string' : name === 'ISLOGICAL' ? typeof v === 'boolean' : v instanceof Fault && (name === 'ISERROR' || (v.code === '#N/A') === (name === 'ISNA')); }
      case 'ISEVEN': return Math.trunc(N(0)) % 2 === 0; case 'ISODD': return Math.trunc(N(0)) % 2 !== 0; case 'NA': throw NA; case 'TRUE': return true; case 'FALSE': return false;
      case 'CHOOSE': { const i = Math.trunc(N(0)); if (i < 1 || i >= args.length) throw VALUE; return raw(i); }
      case 'INDEX': { const v = raw(0), g = v instanceof Area ? null : grid(v); let r = N(1, 0), c = N(2, 0); const rows = g ? g.length : v.r2 - v.r1 + 1, cols = g ? g[0].length : v.c2 - v.c1 + 1; if (args.length < 3 && rows === 1) { c = r; r = 1; } if (r > rows || c > cols) throw REF; if (g) return g[(r || 1) - 1][(c || 1) - 1]; return new Area(v.sheet, r ? v.r1 + r - 1 : v.r1, c ? v.c1 + c - 1 : v.c1, r ? v.r1 + r - 1 : v.r2, c ? v.c1 + c - 1 : v.c2); }
      case 'MATCH': { const want = one(0), list = flat(raw(1)), kind = N(2, 1); const i = seek(want, list, kind); if (i < 0) throw NA; return i + 1; }
      case 'VLOOKUP': case 'HLOOKUP': { const g = grid(raw(1)), want = one(0), k = N(2), near = args.length < 4 ? true : one(3) === undefined ? false : truth(one(3)); const v = name === 'VLOOKUP', i = seek(want, v ? g.map(r => r[0]) : g[0], near ? 1 : 0); if (i < 0) throw NA; const row = v ? g[i] : g[k - 1]; if (!row || v && k > (raw(1) instanceof Area ? raw(1).c2 - raw(1).c1 + 1 : row.length)) throw REF; return v ? row[k - 1] : row[i]; }
      case 'XLOOKUP': { const i = seek(one(0), flat(raw(1)), 0); if (args.length > 4 && N(4, 0) && i < 0) throw new Unknown(name); if (i < 0) { if (args.length > 3) return raw(3); throw NA; } return flat(raw(2))[i]; }
      case 'LOOKUP': { const list = flat(raw(1)), i = seek(one(0), list, 1); if (i < 0) throw NA; return (args.length > 2 ? flat(raw(2)) : list)[i]; }
      case 'LARGE': case 'SMALL': { const l = flat(raw(0)).filter(x => typeof x === 'number').sort((a, b) => name === 'LARGE' ? b - a : a - b), k = N(1); if (k < 1 || k > l.length) throw NUM; return l[Math.ceil(k) - 1]; }
      case 'RANK': case 'RANK.EQ': { const x = N(0), l = flat(raw(1)).filter(v => typeof v === 'number'); if (!l.includes(x)) throw NA; return l.filter(v => N(2, 0) ? v < x : v > x).length + 1; }
      case 'PMT': { const r = N(0), n = N(1), pv = N(2), fv = N(3, 0), t = N(4, 0); return r ? -(pv * (1 + r) ** n + fv) * r / ((1 + r * t) * ((1 + r) ** n - 1)) : -(pv + fv) / n; }
      case 'HYPERLINK': return args.length > 1 ? one(1) : one(0);
    }
    throw new Unknown(name);
  }
  function seek(want, list, kind) {
    if (want instanceof Fault) throw want;
    if (!kind) { const re = typeof want === 'string' && /[*?]/.test(want) ? wild(want) : null; return list.findIndex(v => v !== undefined && !(v instanceof Fault) && (re ? typeof v === 'string' && re.test(v) : compare(v, want) === 0)); }
    let best = -1;
    for (let i = 0; i < list.length; i++) { const v = list[i]; if (v === undefined || v instanceof Fault || rank(v) !== rank(want)) continue; const c = compare(v, want); if (kind > 0 ? c <= 0 : c >= 0) best = i; else break; }
    return best;
  }
  const value = (text, sheet, r, c, dr = 0, dc = 0) => single(run(parse(text.replace(/^=/, '')), { sheet, r, c, dr, dc }), { r, c });
  return {
    failed, isFault: v => v instanceof Fault,
    cell: (sheet, r, c) => { try { const v = cell(sheet, r, c); return v instanceof Fault ? undefined : v; } catch (e) { if (e instanceof Unknown || e instanceof Fault || e instanceof RangeError) return undefined; throw e; } },
    value: (...a) => { const v = value(...a); return v instanceof Fault ? undefined : v; },
    /** Values of a reference such as Sheet1!$A$1:$A$9. */
    list: (text, sheet) => { const v = run(parse(text), { sheet, r: 1, c: 1, dr: 0, dc: 0 }); return flat(v).map(x => x instanceof Fault ? undefined : x); },
    test: (...a) => { try { const v = value(...a); return v instanceof Fault || v === undefined ? false : typeof v === 'string' ? false : !!v; } catch (e) { if (e instanceof Fault) return false; throw e; } }
  };
}
