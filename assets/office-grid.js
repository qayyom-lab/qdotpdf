/** "Same as the PDF" for Excel: the page becomes one grid of columns and rows, taken from its own tables, lines and words.
 *  Everything stands in the cells that cover its place on the page, with its own font, colours, borders and size.
 */
import { makeLines, runsOf } from './office-reader.js?v=stage-1-59z3';
const near = (a, b, by) => Math.abs(a - b) <= by;
const SPREAD = 1.04; // a little room, because letters are never exactly as wide on another computer
const TALL = 1.08; // Excel prints columns a little wider than it says, so the rows go along
const INDENT = 6.75; // points that one step of "indent" moves the words
const LINE = 1.33; // height of one line in Excel, in letter sizes
const textOf = runs => runs.map(r => r.tab ? '   ' : r.text).join('');

/** All words, tables, pictures, colours and lines of one page as boxes with a place. */
function piecesOf(page) {
  const items = [], tables = [], guessed = [], shots = page.shots || [];
  const para = (p, home) => {
    const single = p.lines === 1, size = p.size || 10;
    const add = (runs, x0, x1, align) => {
      if (textOf(runs).trim()) items.push({ runs, x0, x1, top: p.y - 0.74 * size, bottom: p.y1 + 0.2 * size, y: p.y, lines: p.lines, size, align, rtl: p.rtl, bold: p.bold, L: p.L, R: p.R, home, para: p });
    };
    if (single && p.segs?.length > 1) { // words with wide gaps between them stand in cells of their own
      const parts = [[]];
      for (const r of p.runs) if (r.tab) parts.push([]); else parts.at(-1).push(r);
      if (parts.length === p.segs.length) { p.segs.forEach((s, i) => add(parts[i], s.x0, s.x1, 'left')); return; }
    }
    const mark = p.list ? [{ ...(p.runs[0] || {}), text: '•  ' }] : [];
    add([...mark, ...p.runs], Math.min(p.x0, p.edge0 ?? p.x0), p.edge ?? p.x1 ?? p.R, p.align);
  };
  const loosen = (cell, within) => {
    for (const line of makeLines(cell.pieces)) for (const seg of line.segs) {
      const { runs, rtl } = runsOf(seg), size = seg.size || line.size;
      if (textOf(runs).trim()) items.push({ runs, rtl, within, x0: seg.x0, x1: seg.x1, top: line.y - 0.74 * size, bottom: line.y + 0.2 * size, y: line.y, lines: 1, size, align: /^[\d.,()+-]+%?$/.test(textOf(runs).trim()) && cell.paras[0]?.align !== 'center' && cell.box.x1 - seg.x1 < Math.min(14, seg.x0 - cell.box.x0) || !within && cell.paras[0]?.align === 'right' && cell.box.x1 - seg.x1 < 14 || within && cell.box.x1 - seg.x1 < 9 && seg !== line.segs[0] ? 'right' : 'left' });
    }
  };
  const table = t => {
    if (tables.includes(t)) return;
    if (!t.ruled && t.ys.length < 9 && t.cells.every(c => c.pieces)) { // a few words beside each other: their own places are better than guessed columns
      for (const cell of t.cells) loosen(cell);
      for (const y of t.rowLines || []) guessed.push({ x0: t.x0, x1: t.x1, y0: y - 0.25, y1: y + 0.25, color: t.color || '000000' });
      return;
    }
    tables.push(t);
    for (const cell of t.cells) {
      if (cell.inner?.length) { cell.inner.forEach(table); cell.paras.forEach(p => para(p)); continue; }
      if (cell.c1 > cell.c0 && cell.pieces) { // words far apart in one wide cell keep their places
        const lines = makeLines(cell.pieces);
        if (lines.length === 1 && lines[0].segs.length > 1) { loosen(cell, true); cell.text = ''; continue; }
      }
      if (cell.text) items.push({ cell, table: t, lines: cell.paras.reduce((n, p) => n + p.lines, 0), size: cell.paras[0].size || 10 });
    }
  };
  const walk = blocks => { for (const b of blocks) if (b.type === 'table') table(b); else if (b.type === 'columns') b.columns.forEach(c => walk(c.blocks)); else if (b.type === 'para') para(b); };
  walk(page.blocks);
  for (const t of page.turned || []) { // words that run up or down the page
    const angle = Math.round(((t.angle % 360) + 360) % 360), up = near(angle, 90, 3), down = near(angle, 270, 3);
    if (up || down) items.push({ runs: [{ text: t.str, family: t.family, size: t.size, bold: t.bold, italic: t.italic, color: t.color }], turn: up ? 90 : 180, x0: up ? t.x0 - t.size * 0.8 : t.x0 - t.size * 0.2, x1: up ? t.x0 + t.size * 0.2 : t.x0 + t.size * 0.8, top: up ? t.y - t.w : t.y, bottom: up ? t.y : t.y + t.w, lines: 1, size: t.size, align: 'center' });
  }
  const plain = [...guessed, ...(page.floating || []).filter(f => f.plain)];
  const colours = page.colours || [];
  const thin = f => f.x1 - f.x0 < 2.6 || f.y1 - f.y0 < 2.6;
  return { items, tables, shots, fills: [...colours, ...plain.filter(f => !thin(f) && !colours.some(c => near(c.x0, f.x0, 1) && near(c.y0, f.y0, 1) && near(c.x1, f.x1, 1)))], rules: plain.filter(thin) };
}

/** Places where the grid is cut. `fixed` ones come from tables; the others are added only where two things would share a cell. */
function cutter(tolerance) {
  const at = [];
  const nearest = v => at.reduce((best, x) => Math.abs(x - v) < Math.abs(best - v) ? x : best, Infinity);
  const add = v => { at.push(v); at.sort((a, b) => a - b); return v; };
  return {
    at, nearest, add,
    snap: (v, by = tolerance) => { const n = nearest(v); return near(n, v, by) ? n : add(v); },
    /** The edges of one table: two of its own edges never become one. */
    edges: list => { let last = -Infinity; return list.map(v => { let n = nearest(v); if (!near(n, v, tolerance) || n <= last) n = add(Math.max(v, last + 0.5)); return last = n; }); },
    /** One cut somewhere between the two values; an existing one is good. */
    between: (from, to, wish = to) => { if (from > to) [from, to] = [to, from]; const found = at.filter(v => v >= from - 0.3 && v <= to + 0.3); return found.length ? found.reduce((a, b) => Math.abs(a - wish) < Math.abs(b - wish) ? a : b) : add(Math.max(from, Math.min(to, wish))); }
  };
}

/** One sheet from one page, or from the pages of one long list (`parts`, already moved under each other). */
function gridOf(parts, name, valueOf) {
  const items = parts.flatMap(p => p.items), tables = parts.flatMap(p => p.tables), shots = parts.flatMap(p => p.shots), fills = parts.flatMap(p => p.fills), rules = parts.flatMap(p => p.rules);
  const everything = [...items.filter(i => !i.cell).map(i => ({ x0: i.x0, x1: i.x1, y0: i.top, y1: i.bottom })), ...tables, ...shots, ...fills, ...rules];
  if (!everything.length) return null;
  const min = k => Math.min(...everything.map(e => e[k])), max = k => Math.max(...everything.map(e => e[k]));
  const x0 = Math.max(0, min('x0')), x1 = Math.max(x0 + 60, max('x1')), y0 = Math.max(0, min('y0')), y1 = Math.max(y0 + 20, max('y1'));
  const cols = cutter(4), rows = cutter(2.4);
  // 1. The tables, the largest first: their columns are the columns of the sheet.
  const placed = new Map();
  for (const t of [...tables].sort((a, b) => b.cells.length - a.cells.length)) placed.set(t, { cs: cols.edges(t.xs), rs: rows.edges(t.ys) });
  const starts = parts.flatMap((p, k) => k && p.fresh ? [rows.add((endOf(parts[k - 1]) + startOf(p)) / 2)] : []); // where the next page of the PDF begins
  cols.snap(x0, 3); cols.snap(x1, 6); rows.snap(y0, 2); rows.snap(y1, 3);
  const free = items.filter(i => !i.cell), inside = (b, x, y) => x > b.x0 && x < b.x1 && y > b.y0 && y < b.y1;
  const cuts = (y, a, b) => free.some(i => !i.turn && !i.within && i.top + 1.5 < y && i.bottom - 1.5 > y && i.x0 < b && i.x1 > a);
  // 2. Coloured bars and drawn lines.
  if (fills.length < 80) for (const f of fills) {
    cols.snap(f.x0, 5); cols.snap(f.x1, 5);
    for (const y of [f.y0, f.y1]) if (!cuts(y, f.x0, f.x1)) rows.snap(y, 3);
  }
  for (const r of rules) {
    const flat = r.x1 - r.x0 > r.y1 - r.y0;
    if (flat) { rows.snap((r.y0 + r.y1) / 2, 2.5); if (r.x1 - r.x0 > 24) { cols.snap(r.x0, 9); cols.snap(r.x1, 9); } }
    else { cols.snap((r.x0 + r.x1) / 2, 4); rows.snap(r.y0, 5); rows.snap(r.y1, 5); }
  }
  // 3. Words outside tables: a cut above and below each, and between neighbours in one row.
  const others = [...free, ...tables.map(t => ({ x0: t.x0, x1: t.x1, top: t.y0, bottom: t.y1 }))];
  const gaps = [];
  for (const i of free) if (!i.within) {
    const mid = (i.top + i.bottom) / 2, over = others.filter(o => o !== i && o.x0 < i.x1 - 1 && o.x1 > i.x0 + 1);
    const above = Math.max(-Infinity, ...over.filter(o => (o.top + o.bottom) / 2 < mid && o.bottom <= i.top + 3).map(o => o.bottom)), below = Math.min(Infinity, ...over.filter(o => (o.top + o.bottom) / 2 > mid && o.top >= i.bottom - 3).map(o => o.top));
    gaps.push([Math.max(above, i.top - 7), i.top, i.top - 1], [i.bottom, Math.min(below, i.bottom + 7), i.bottom + 1]);
  }
  for (const [from, to, wish] of gaps.sort((a, b) => Math.max(a[0], a[1]) - Math.max(b[0], b[1]))) rows.between(from, to, wish);
  const lowest = (list, v) => { let k = 0; while (k < list.length - 2 && list[k + 1] <= v) k++; return k; };
  const rowsOf = i => { // the rows an item covers
    const from = lowest(rows.at, i.top + Math.min(2, (i.bottom - i.top) * 0.3)), to = lowest(rows.at, i.bottom - Math.min(2, (i.bottom - i.top) * 0.3));
    return [from, Math.max(from, to)];
  };
  // Large empty places are divided, because rows of Excel cannot be higher than 409 points and scroll badly when they are high.
  for (let k = 0; k < rows.at.length - 1; k++) if (rows.at[k + 1] - rows.at[k] > 120) rows.add(rows.at[k] + 100);
  for (const i of free) i.r = rowsOf(i);
  const pairs = [];
  for (const i of free) {
    const cy0 = rows.at[i.r[0]], cy1 = rows.at[i.r[1] + 1];
    const beside = [...free.filter(o => o !== i && o.r[0] <= i.r[1] && o.r[1] >= i.r[0]), ...i.within ? [] : tables.filter(t => t.y0 < cy1 - 1 && t.y1 > cy0 + 1)].filter(o => o.x0 + o.x1 < i.x0 + i.x1);
    const left = Math.max(-Infinity, ...beside.map(o => Math.min(o.x1, i.x0)));
    if (i.lines > 1 && i.align !== 'center') { // a paragraph keeps its own width, so its lines break as on the page
      const right = Math.min(Infinity, ...free.filter(o => o !== i && o.r[0] <= i.r[1] && o.r[1] >= i.r[0] && o.x0 >= i.x1 - 1).map(o => o.x0)), w = i.x1 - i.x0;
      pairs.push([i.x1 + w * 0.01 + 1, Math.min(right, i.x1 + w * 0.07 + 6), i.x1 + w * 0.04 + 2]);
    }
    if (left > -Infinity) pairs.push([left, i.x0, i.x0 - 1]);
  }
  for (const [from, to, wish] of pairs.sort((a, b) => a[1] - b[1])) cols.between(from, to, wish);

  const X = cols.at, Y = rows.at, C = X.length - 1, R = Y.length - 1;
  const colAt = v => lowest(X, v), exact = (list, v) => list.indexOf(v);
  const cells = Array.from({ length: R }, () => Array(C).fill(null)), taken = Array.from({ length: R }, () => Array(C).fill(false)), merges = [];
  const cellAt = (r, c) => cells[r][c] ||= { text: '' };
  // Colours first, then lines, then words.
  const paint = (r0, r1, c0, c1, color) => { for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) cellAt(r, c).fill = color; };
  for (const f of fills) for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
    const w = Math.min(f.x1, X[c + 1]) - Math.max(f.x0, X[c]), h = Math.min(f.y1, Y[r + 1]) - Math.max(f.y0, Y[r]);
    if (w > 0.5 * (X[c + 1] - X[c]) && h > 0.45 * (Y[r + 1] - Y[r])) cellAt(r, c).fill = f.color === 'FFFFFF' ? undefined : f.color;
  }
  const edge = (r, c, side, line) => { if (r < 0 || c < 0 || r >= R || c >= C) return; const cell = cellAt(r, c); (cell.lines ||= {})[side] = line; };
  const flatLine = (y, c0, c1, line) => { for (let c = c0; c <= c1; c++) { edge(y - 1, c, 'bottom', line); edge(y, c, 'top', line); } };
  const upLine = (x, r0, r1, line) => { for (let r = r0; r <= r1; r++) { edge(r, x - 1, 'right', line); edge(r, x, 'left', line); } };
  const lineOf = l => ({ color: l.color || '000000', kind: l.dash ? l.dash === 'dash' ? 'dashed' : 'dotted' : (l.thick || 0.5) >= 2.2 ? 'thick' : (l.thick || 0.5) >= 1.3 ? 'medium' : 'thin' });
  for (const t of tables) {
    const { cs, rs } = placed.get(t), col = cs.map(v => exact(X, v)), row = rs.map(v => exact(Y, v));
    t.grid = { col, row };
    for (const cell of t.cells) {
      const r0 = row[cell.r0], r1 = row[cell.r1 + 1] - 1, c0 = col[cell.c0], c1 = col[cell.c1 + 1] - 1;
      cell.at = [r0, c0, r1, c1];
      if (cell.fill) paint(r0, r1, c0, c1, cell.fill);
      const s = cell.sides;
      if (!s) continue;
      if (s.top && !cell.noTop) flatLine(r0, c0, c1, lineOf(s.top));
      if (s.bottom && !cell.noBottom) flatLine(r1 + 1, c0, c1, lineOf(s.bottom));
      if (s.left) upLine(c0, r0, r1, lineOf(s.left));
      if (s.right) upLine(c1 + 1, r0, r1, lineOf(s.right));
    }
    for (const y of t.rowLines || []) flatLine(exact(Y, rows.nearest(y)), col[0], col.at(-1) - 1, lineOf({ color: t.color }));
  }
  for (const r of rules) {
    const line = lineOf({ ...r, thick: Math.min(r.x1 - r.x0, r.y1 - r.y0) });
    if (r.x1 - r.x0 > r.y1 - r.y0) { const a = exact(X, cols.nearest(r.x0)), b = exact(X, cols.nearest(r.x1)); if (b > a) flatLine(exact(Y, rows.nearest((r.y0 + r.y1) / 2)), a, b - 1, line); }
    else { const a = exact(Y, rows.nearest(r.y0)), b = exact(Y, rows.nearest(r.y1)); if (b > a) upLine(exact(X, cols.nearest((r.x0 + r.x1) / 2)), a, b - 1, line); }
  }
  const isFree = (r0, c0, r1, c1) => { for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) if (taken[r][c]) return false; return true; };
  const claim = (r0, c0, r1, c1) => { for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) taken[r][c] = true; };
  const needs = [];
  /** Writes words into a block of cells. `lead` and `trail` are the free points left and right of the words. */
  const write = ([r0, c0, r1, c1], runs, look, item) => {
    const raw = textOf(runs).replace(/[ \t]+$/gm, ''), first = runs.find(r => r.text?.trim()) || runs[0] || {};
    const cell = cellAt(r0, c0), value = item.turn ? { text: raw } : valueOf(raw);
    Object.assign(cell, value, { raw, runs: value.number == null ? runs : null, font: first, ...look });
    if (look.indent > 12 && value.number != null) { delete cell.number; delete cell.format; cell.runs = runs; } // Excel shows #### for a number that stands far into its cell
    if (r1 > r0 || c1 > c0) { merges.push([r0, c0, r1, c1]); for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) if (r !== r0 || c !== c0) { const o = cellAt(r, c); if (cell.fill && !o.fill) o.fill = cell.fill; } }
    claim(r0, c0, r1, c1);
    if (!item.turn) needs.push([r0, r1, item.lines * item.size * LINE]);
  };
  const steps = points => Math.max(0, Math.round((points - 1.5) / INDENT));
  // 4. The cells of the tables.
  for (const i of items) if (i.cell) {
    const { cell } = i, [r0, c0, r1, c1] = cell.at, ps = cell.paras, runs = ps.flatMap((p, k) => [...(k ? [{ ...(p.runs[0] || {}), text: '\n'.repeat(1 + Math.max(0, Math.min(6, Math.round((p.y - ps[k - 1].y1) / (1.25 * (p.size || 10)) - 1.2)))), tab: false }] : []), ...(p.list ? [{ ...(p.runs[0] || {}), text: '•  ' }] : []), ...p.runs]);
    const room = cell.gapLeft + cell.gapRight, one = ps.length === 1 && ps[0].lines === 1 && room > 12;
    const align = one && cell.gapRight < 0.25 * room && !ps[0].rtl ? 'right' : one && cell.numeric && near(cell.gapLeft, cell.gapRight, 0.12 * room) ? 'center' : ps[0].align === 'both' ? 'left' : ps[0].align, above = ps[0].y - 0.74 * i.size - cell.box.y0, under = cell.box.y1 - ps.at(-1).y1 - 0.2 * i.size;
    const top = above + under > 0.5 * i.size && !near(above, under, 0.25 * (above + under) + 1);
    const lead = align === 'left' ? cell.gapLeft : align === 'right' ? cell.gapRight : 0;
    write([r0, c0, r1, c1], runs, { align, indent: align === 'right' && lead > 3.3 && lead <= 9 ? cell.gapLeft > 10 ? 1 : 0 : lead > 4.9 && lead < 0.6 * (cell.box.x1 - cell.box.x0) ? steps(lead) : 0, vertical: !top || cell.middle ? 'center' : above < under ? 'top' : 'bottom', wrap: true, rtl: ps.some(p => p.rtl) }, i);
  }
  for (const t of tables) for (const cell of t.cells) if (!cell.text && !cell.inner?.length) { // empty cells that go over several rows or columns
    const [r0, c0, r1, c1] = cell.at;
    if (cell.r1 > cell.r0 || cell.c1 > cell.c0 || (r1 > r0 || c1 > c0) && t.ruled) if (isFree(r0, c0, r1, c1) && !free.some(i => i.r[0] <= r1 && i.r[1] >= r0 && i.x0 < X[c1 + 1] && i.x1 > X[c0])) { cellAt(r0, c0); merges.push([r0, c0, r1, c1]); claim(r0, c0, r1, c1); }
  }
  // 5. All other words.
  for (const i of free.sort((a, b) => a.top - b.top || a.x0 - b.x0)) {
    let [r0, r1] = i.r, c0 = colAt(i.x0 + 1.5);
    let c1 = Math.max(c0, colAt(i.x1 - 1.5));
    const first = c0;
    while (!isFree(r0, c0, r0, c0) && r0 < r1) r0++;
    if (taken[r0][c0]) { // the place is used: join the words that are there
      const [mr, mc] = merges.find(m => m[0] <= r0 && m[2] >= r0 && m[1] <= c0 && m[3] >= c0) || [r0, c0], home = cells[mr][mc];
      if (home?.raw) { home.runs = [...(home.runs || [{ ...home.font, text: home.raw }]), { ...i.runs[0], text: '\n', tab: false }, ...i.runs]; home.raw += '\n' + textOf(i.runs); home.text = home.raw; delete home.number; delete home.format; home.wrap = true; const [a, b] = [mr, r1]; needs.push([a, b, home.raw.split('\n').length * i.size * LINE]); continue; }
      if (home) { Object.assign(home, { text: textOf(i.runs), raw: textOf(i.runs), runs: i.runs, font: i.runs[0], wrap: true, align: i.align }); continue; }
    }
    while (r1 > r0 && !isFree(r0, c0, r1, c0)) r1--;
    while (c1 > c0 && !isFree(r0, c0, r1, c1)) c1--;
    const multi = i.lines > 1, wideEnough = () => X[c1 + 1] - i.x0 > (i.x1 - i.x0) * 1.03 + 2;
    const nextFree = () => c1 + 1 < C && isFree(r0, c1 + 1, r1, c1 + 1) && !free.some(o => o !== i && o.r[0] <= r1 && o.r[1] >= r0 && o.x0 > i.x0 && o.x0 < X[c1 + 2] - 1);
    const number = valueOf(textOf(i.runs)).number != null;
    let align = i.align === 'both' ? 'left' : i.align, indent = 0;
    if (i.turn) { write([r0, c0, r1, c1], i.runs, { align: 'center', vertical: 'center', turn: i.turn }, i); continue; }
    if (align === 'center') { // the same space on both sides, as far as there is room
      const mid = (i.x0 + i.x1) / 2;
      let best = null;
      for (let a = 0; a <= c0; a++) for (let b = c1; b < C; b++) {
        if (!isFree(r0, a, r1, b) || free.some(o => o !== i && o.r[0] <= r1 && o.r[1] >= r0 && o.x1 > X[a] + 1 && o.x0 < X[b + 1] - 1)) continue;
        const off = Math.abs((X[a] + X[b + 1]) / 2 - mid) + (X[b + 1] - X[a]) * 0.004;
        if (!best || off < best.off) best = { off, a, b };
      }
      if (best && best.off < 9) { c0 = best.a; c1 = best.b; } else align = 'left';
    } else if (align === 'right') {
      while (i.x1 > X[c1 + 1] + 2 && nextFree()) c1++;
      if (!multi && !i.rtl) { while (c0 > 0 && X[c0] > i.x0 - 4 && isFree(r0, c0 - 1, r1, c0 - 1) && !free.some(o => o !== i && o.r[0] <= r1 && o.r[1] >= r0 && o.x1 > X[c0 - 1] + 1 && o.x0 < i.x0)) c0--; }
      indent = steps(X[c1 + 1] - i.x1);
    }
    if (align === 'left') {
      if (multi) while (c1 > c0 && X[c1] - i.x0 > (i.x1 - i.x0) * 1.01) c1--;
      indent = steps(i.x0 - X[first]);
      while (!wideEnough() && nextFree()) c1++;
    }
    if (align === 'left' && !multi && !i.rtl && indent > 12 && X[c1 + 1] - i.x1 < i.x0 - X[first]) { align = 'right'; indent = steps(X[c1 + 1] - i.x1); } // a page number at the right
    if (align === 'right' && !multi && !i.rtl && indent > 12) { align = 'left'; indent = steps(i.x0 - X[c0]); } // Excel cuts the start of words that stand far from the right side
    // One line of words may run over the empty cells beside it, so its cells stay single.
    const single = !multi && align === 'left' && !number;
    if (single && r1 === r0) { write([r0, c0, r0, c0], i.runs, { align, indent, vertical: 'center', wrap: false }, i); claim(r0, c0, r0, c1); }
    else write([r0, c0, r1, c1], i.runs, { align, indent, vertical: multi ? 'top' : 'center', wrap: multi, rtl: i.rtl }, i);
  }
  // Heights: as on the page, and never too low for the words.
  const high = Y.slice(1).map((y, k) => Math.max(1.5, (y - Y[k]) * TALL));
  for (const [a, b, need] of needs.sort((p, q) => p[1] - p[0] - q[1] + q[0])) {
    const has = high.slice(a, b + 1).reduce((n, h) => n + h, 0);
    if (need > has) for (let k = a; k <= b; k++) high[k] *= need / has;
  }
  const wide = X.slice(1).map((x, k) => (x - X[k]) * SPREAD);
  const spot = (list, sizes, v) => { const k = Math.max(0, lowest(list, v)), share = Math.max(0, Math.min(1, (v - list[k]) / (list[k + 1] - list[k]))); return [k, share * sizes[k]]; };
  const pictures = shots.map(image => {
    const [col, dx] = spot(X, wide, image.x0), [row, dy] = spot(Y, high, image.y0);
    const w = (image.x1 - image.x0) * SPREAD, h = (image.y1 - image.y0) * SPREAD;
    // A small sign before an amount goes up and down with the words of its row, which Excel sets in the middle of their cell.
    const beside = image.sign && h < high[row] && cells[row].some((cell, c) => cell?.raw && cell.vertical === 'center' && Math.abs(c - col) < 3 && !merges.some(m => m[0] <= row && m[2] >= row && m[1] <= c && m[3] >= c && m[2] > m[0]));
    return { image, col, dx, row, dy: beside ? (high[row] - h) / 2 : dy, w, h };
  });
  const lead = parts[0], main = parts.length > 1 && !starts.length && lead.heading && lead.tables.find(t => t.cells.length > 8 && t.cells.filter(c => c.r0 === 0).every(c => c.r1 === 0)); // its heading is printed again on every page
  return { name, exact: true, rows: cells, widths: wide, heights: high.map(h => Math.min(409, h)), merges, pictures, tables: tables.length, head: main && main.grid.row[1] - main.grid.row[0] === 1 ? main.grid.row[0] : -1,
    paper: { width: lead.width, height: lead.height, left: x0, right: Math.max(0, lead.width - x1), top: y0, bottom: Math.max(0, lead.height - y1) }, pages: parts.length, breaks: starts.map(y => Y.indexOf(y)) };
}

const shift = (part, by) => { // moves a page under the one before it
  const done = new Set(), move = (o, ...keys) => { for (const k of keys) if (o[k] != null) o[k] += by; };
  for (const i of part.items) if (!i.cell) move(i, 'top', 'bottom', 'y');
  for (const t of part.tables) if (!done.has(t)) {
    done.add(t); move(t, 'y0', 'y1'); t.ys = t.ys.map(y => y + by); if (t.rowLines) t.rowLines = t.rowLines.map(y => y + by);
    for (const c of t.cells) { if (!done.has(c.box)) { done.add(c.box); move(c.box, 'y0', 'y1'); } for (const p of c.paras) if (!done.has(p)) { done.add(p); move(p, 'y', 'y1'); } }
  }
  for (const key of ['shots', 'fills', 'rules']) part[key] = part[key].map(s => ({ ...s, y0: s.y0 + by, y1: s.y1 + by }));
};
const endOf = part => Math.max(0, ...part.items.filter(i => !i.cell).map(i => i.bottom), ...part.tables.map(t => t.y1), ...[...part.shots, ...part.fills, ...part.rules].map(s => s.y1));
const startOf = part => Math.min(Infinity, ...part.items.filter(i => !i.cell).map(i => i.top), ...part.tables.map(t => t.y0), ...[...part.shots, ...part.fills, ...part.rules].map(s => s.y0));

/** The sheets of the whole document. `follows(i)` tells if page i goes on with the list of the page before it. */
export function layoutSheets(pages, { single = false, join = false, valueOf, follows }) {
  // The tables are moved about below, so other results made from the same reading keep their own copy.
  pages = structuredClone(pages.map(({ look, exact, ...page }) => page));
  const groups = [];
  let tables = 0;
  for (const [i, page] of pages.entries()) {
    const part = { ...piecesOf(page), width: page.width, height: page.height, number: page.number };
    const goes = join && !single && follows(i), before = groups.at(-1)?.at(-1);
    const firstTop = Math.min(...part.tables.map(t => t.y0)), lastEnd = Math.max(...part.tables.map(t => t.y1));
    const heading = t => t?.cells.filter(c => c.r0 === 0 && c.r1 === 0).map(c => c.text).join('|');
    for (const x of part.items) if (!x.cell) x.home0 = x.top;
    for (const x of part.items) if (!x.cell) x.label = textOf(x.runs).replace(/\d+/g, '#');
    part.words = part.items.filter(x => !x.cell).map(x => ({ label: x.label, top: x.top }));
    const same = (a, b) => a.label === b.label && near(a.top, b.top, 4);
    part.foot = part.items.filter(x => !x.cell && x.top > lastEnd - 2);
    part.first = { shots: part.shots, fills: part.fills, rules: part.rules };
    part.heading = heading(part.tables.find(t => t.y0 === firstTop));
    if (!before || !goes && !single) { groups.push([part]); tables += part.tables.length; continue; }
    if (goes) { // letterheads, page numbers and the heading row are there once
      part.items = part.items.filter(x => x.cell || !(x.bottom < firstTop + 2 && before.words.some(w => same(w, x))));
      const again = before.foot.filter(x => part.words.some(w => w.label === x.label && near(w.top, x.home0, 4)));
      before.items = before.items.filter(x => !again.includes(x));
      const alike = (a, b) => near(a.x0, b.x0, 2) && near(a.x1, b.x1, 2) && near(a.y0, b.y0, 2) && near(a.y1, b.y1, 2);
      part.first = before.first; // the drawn things of the first page, at their own place
      for (const key of ['shots', 'fills', 'rules']) part[key] = part[key].filter(s => s.y0 > firstTop - 2 && s.y0 < lastEnd || !part.first[key].some(o => alike(o, s)));
      const t = part.tables.find(t => t.y0 === firstTop);
      if (t && t.ys.length > 2 && !t.cells.some(c => c.r0 === 0 && c.r1 > 0) && heading(t) === before.heading) {
        const cells = t.cells.filter(c => c.r0 === 0), cut = t.ys[1];
        part.items = part.items.filter(x => !cells.includes(x.cell));
        t.cells = t.cells.filter(c => c.r0 > 0); t.cells.forEach(c => { c.r0--; c.r1--; }); t.ys.shift(); t.y0 = cut;
        part.fills = part.fills.filter(f => f.y1 > cut + 1);
      }
      part.heading = before.heading;
      shift(part, endOf(before) - startOf(part));
      const end = Math.max(...part.tables.map(t => t.y1)), under = o => (o.top ?? o.y0) > end - 2, feet = [...part.items.filter(x => !x.cell && under(x)), ...part.shots.filter(under), ...part.fills.filter(under), ...part.rules.filter(under)];
      const gap = Math.min(...feet.map(o => o.top ?? o.y0)) - end;
      if (gap > 24 && gap < Infinity) for (const o of feet) for (const key of ['top', 'bottom', 'y', 'y0', 'y1']) if (o[key] != null) o[key] -= gap - 16; // the foot of the page follows the end of the list
    } else { part.fresh = true; shift(part, endOf(before) + 14 - startOf(part)); }
    groups.at(-1).push(part);
    if (!goes) tables += part.tables.length;
  }
  const sheets = groups.map(parts => gridOf(parts, single ? 'PDF data' : parts.length > 1 ? 'Pages ' + parts[0].number + '-' + parts.at(-1).number : 'Page ' + parts[0].number, valueOf)).filter(Boolean);
  return { sheets, tables };
}
