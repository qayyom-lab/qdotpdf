/** Pages of a converted Word or Excel file, drawn for the finish page. Every page is drawn only when it comes into view. */
const esc = s => String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const n = v => Math.round(v * 100) / 100;
const lookOf = r => ' font-family="' + esc(r.family || 'Calibri') + ', Carlito, Arial, sans-serif" font-size="' + n(r.size || 11) + '"' + (r.bold ? ' font-weight="700"' : '') + (r.italic ? ' font-style="italic"' : '') + (r.underline ? ' text-decoration="underline"' : '') + ' fill="#' + (r.color || '000000') + '"';
const spans = runs => runs.map(r => '<tspan' + lookOf(r) + '>' + esc(r.tab ? '   ' : r.text) + '</tspan>').join('');
const urls = new Set();
const pictureTag = (image, x, y, w, h) => {
  const url = URL.createObjectURL(new Blob([image.bytes], { type: image.mime })); urls.add(url);
  return '<image href="' + url + '" x="' + n(x) + '" y="' + n(y) + '" width="' + n(w) + '" height="' + n(h) + '" preserveAspectRatio="none"/>';
};
export const pictureUrl = image => { const url = URL.createObjectURL(new Blob([image.bytes], { type: image.mime })); urls.add(url); return url; };
/** Frees the pictures of the result before this one. */
export function clearViews() { urls.forEach(url => URL.revokeObjectURL(url)); urls.clear(); }

/** Word: the pages as they were read. */
export function pageViews(doc) {
  return doc.pages.map(page => {
    const look = page.exact || page.look;
    return { width: page.width, height: page.height, name: 'Page ' + page.number, draw: () => { const shape = s => '<rect x="' + n(s.x0) + '" y="' + n(s.y0) + '" width="' + n(Math.max(0.3, s.x1 - s.x0)) + '" height="' + n(Math.max(0.3, s.y1 - s.y0)) + '" fill="' + (s.dash ? 'none' : '#' + s.color) + '"/>'
        + (s.dash ? '<path d="M' + n(s.x0) + ' ' + n(s.y0) + 'L' + (s.x1 - s.x0 > s.y1 - s.y0 ? n(s.x1) + ' ' + n(s.y0) : n(s.x0) + ' ' + n(s.y1)) + '" stroke="#' + s.color + '" stroke-width="0.8" stroke-dasharray="1.5 1.5"/>' : '');
      return look.shapes.filter(s => !s.over).map(shape).join('') + look.pictures.map(i => pictureTag(i, i.x0, i.y0, i.x1 - i.x0, i.y1 - i.y0)).join('') + look.shapes.filter(s => s.over).map(shape).join('')
      + look.boxes.flatMap(b => b.lines).map(l => '<text xml:space="preserve" x="' + n(l.rtl ? l.x1 : l.x0) + '" y="' + n(l.y) + '"' + (l.rtl ? ' direction="rtl"' : '') + (l.x1 - l.x0 > 4 ? ' textLength="' + n(l.x1 - l.x0) + '" lengthAdjust="spacingAndGlyphs"' : '') + '>' + spans(l.runs) + '</text>').join('')
      + page.turned.map(t => '<text x="0" y="0" transform="translate(' + n(t.x0) + ' ' + n(t.y) + ') rotate(' + n(-t.angle) + ')"' + lookOf(t) + '>' + esc(t.str) + '</text>').join(''); } };
  });
}

let pen;
const widthOf = r => { pen ||= document.createElement('canvas').getContext('2d'); pen.font = (r.italic ? 'italic ' : '') + (r.bold ? 'bold ' : '') + (r.size || 11) + 'px "' + (r.family || 'Calibri') + '", Carlito, Arial, sans-serif'; return pen.measureText(r.text).width; };
/** The words of a cell in lines that fit its width. */
function linesOf(runs, room, wrap) {
  const lines = [[]];
  let used = 0;
  for (const r of runs) for (const [k, part] of (r.tab ? '   ' : r.text).split('\n').entries()) {
    if (k) { lines.push([]); used = 0; }
    for (const word of part.split(/(?<=\s)/)) {
      if (!word) continue;
      const piece = { ...r, tab: false, text: word }, w = widthOf({ ...piece, text: word.trimEnd() });
      if (wrap && used && used + w > room) { lines.push([]); used = 0; }
      const last = lines.at(-1).at(-1);
      if (last && last.from === r) last.text += word; else lines.at(-1).push({ ...piece, from: r });
      used += widthOf(piece);
    }
  }
  return lines;
}

/** The rows of each printed page: as in the PDF, and never more pages than the PDF has. */
function printedPages(sheet, Y, room) {
  const last = sheet.heights.length - 1, again = repeats(sheet) ? sheet.heights[sheet.head] : 0;
  if (!(sheet.pages > 1)) return [[0, last]];
  if (sheet.breaks?.length) return [0, ...sheet.breaks].map((from, k) => [from, (sheet.breaks[k] ?? last + 1) - 1]).filter(([a, b]) => b >= a);
  for (room *= 1.06;; room *= 1.02) { // Excel prints columns wider and rows a little lower than the file says, so more rows fit once the width fits
    const pages = [];
    let from = 0;
    for (let r = 0; r <= last; r++) if (r > from && Y[r + 1] - Y[from] + (from > sheet.head ? again : 0) > room) { pages.push([from, r - 1]); from = r; }
    pages.push([from, last]);
    if (pages.length <= sheet.pages) return pages;
  }
}
/** The heading row of a long list is printed again on every page. */
export const repeats = sheet => sheet.head >= 0 && sheet.rows.length > 30;
/** The rows a to b of a sheet as a sheet of their own, with the heading row of the list on top. */
function rowsOf(sheet, a, b) {
  if (repeats(sheet) && a > sheet.head) {
    const part = rowsOf({ ...sheet, head: -1 }, a, b), head = rowsOf({ ...sheet, head: -1 }, sheet.head, sheet.head);
    return { ...part, rows: [...head.rows, ...part.rows], heights: [...head.heights, ...part.heights], merges: [...head.merges, ...part.merges.map(m => [m[0] + 1, m[1], m[2] + 1, m[3]])], pictures: [...head.pictures, ...part.pictures.map(p => ({ ...p, row: p.row + 1 }))] };
  }
  return { ...sheet, rows: sheet.rows.slice(a, b + 1), heights: sheet.heights.slice(a, b + 1), pages: 1, breaks: [], head: -1,
    merges: sheet.merges.filter(m => m[2] >= a && m[0] <= b).map(m => [Math.max(m[0], a) - a, m[1], Math.min(m[2], b) - a, m[3]]).filter(m => m[2] > m[0] || m[3] > m[1]),
    pictures: sheet.pictures.filter(p => p.row >= a && p.row <= b).map(p => ({ ...p, row: p.row - a })) };
}

/** Excel, "Same as the PDF": the sheets as printed pages. */
export function sheetViews(sheets) {
  const views = [];
  for (const sheet of sheets) {
    const { widths, heights, paper } = sheet, X = [0], Y = [0];
    widths.forEach(w => X.push(X.at(-1) + w)); heights.forEach(h => Y.push(Y.at(-1) + h));
    const wide = X.at(-1), k = wide / Math.max(60, paper.width - paper.left - paper.right), left = paper.left * k, top = paper.top * k, width = wide + (paper.left + paper.right) * k;
    const total = Y.at(-1), height = sheet.pages > 1 ? paper.height * k : Math.max(paper.height * k, total + top), room = height - top - Math.min(36, paper.bottom) * k;
    const pages = printedPages(sheet, Y, room);
    pages.forEach(([a, b], page) => views.push({ width, height: Math.max(height, Y[b + 1] - Y[a] + top), part: () => rowsOf(sheet, a, b), name: pages.length === 1 ? sheet.name : (sheets.length > 1 ? sheet.name + ' · ' : 'Page ') + (page + 1), draw: () => {
      const own = rowsOf(sheet, a, b), { heights } = own, Y = [0], joined = new Map(own.merges.map(m => [m[0] + ':' + m[1], m]));
      heights.forEach(h => Y.push(Y.at(-1) + h));
      const back = [], lines = [], words = [], ox = left, oy = top;
      own.rows.forEach((row, r) => row.forEach((cell, c) => {
        if (!cell) return;
        const x = ox + X[c], y = oy + Y[r], w = widths[c], h = heights[r];
        if (cell.fill) back.push('<rect x="' + n(x) + '" y="' + n(y) + '" width="' + n(w + 0.3) + '" height="' + n(h + 0.3) + '" fill="#' + cell.fill + '"/>');
        for (const [side, path] of [['top', 'H' + n(x + w)], ['left', 'V' + n(y + h)], ['bottom', ''], ['right', '']]) {
          const line = cell.lines?.[side];
          if (!line) continue;
          const d = path ? 'M' + n(x) + ' ' + n(y) + path : side === 'bottom' ? 'M' + n(x) + ' ' + n(y + h) + 'H' + n(x + w) : 'M' + n(x + w) + ' ' + n(y) + 'V' + n(y + h);
          lines.push('<path d="' + d + '" stroke="#' + line.color + '" stroke-width="' + ({ thick: 2.2, medium: 1.5 }[line.kind] || 0.7) + '"' + (/dot|dash/.test(line.kind) ? ' stroke-dasharray="1.6 1.6"' : '') + ' fill="none"/>');
        }
        if (!cell.raw) return;
        const m = joined.get(r + ':' + c), x1 = ox + X[(m ? m[3] : c) + 1], y1 = oy + Y[(m ? m[2] : r) + 1], runs = cell.runs || [{ ...cell.font, tab: false, text: cell.raw }], size = cell.font?.size || 11;
        if (cell.turn) { words.push('<text text-anchor="middle" transform="translate(' + n((x + x1) / 2 + (cell.turn === 90 ? 0.35 : -0.35) * size) + ' ' + n((y + y1) / 2) + ') rotate(' + (cell.turn === 90 ? -90 : 90) + ')"' + lookOf(cell.font) + '>' + esc(cell.raw) + '</text>'); return; }
        const pad = (cell.indent || 0) * 6.75 + 1.5, list = linesOf(runs, x1 - x - pad - 1, cell.wrap), pitch = size * 1.2, high = list.length * pitch;
        const start = cell.vertical === 'top' ? y + 1 : cell.vertical === 'bottom' ? y1 - high - 1 : (y + y1 - high) / 2;
        list.forEach((line, i) => {
          if (!line.length) return;
          const end = cell.align === 'right', mid = cell.align === 'center';
          words.push('<text xml:space="preserve" x="' + n(mid ? (x + x1) / 2 : end ? x1 - pad : x + pad) + '" y="' + n(start + i * pitch + size * 0.93) + '" text-anchor="' + (mid ? 'middle' : end !== !!cell.rtl ? 'end' : 'start') + '"' + (cell.rtl ? ' direction="rtl"' : '') + '>' + spans(line) + '</text>');
        });
      }));
      const pictures = own.pictures.map(p => pictureTag(p.image, ox + X[p.col] + p.dx, oy + Y[p.row] + p.dy, p.w, p.h));
      return back.join('') + lines.join('') + words.join('') + pictures.join('');
    } }));
  }
  return views;
}

/** The pages as figures; each is drawn when it is about to be seen. */
export function viewStrip(views) {
  const seen = new IntersectionObserver(entries => {
    for (const e of entries) if (e.isIntersecting) { seen.unobserve(e.target); const view = drawn.get(e.target); e.target.innerHTML = '<rect width="100%" height="100%" fill="#fff"/>' + view.draw(); }
  }, { rootMargin: '400px' }), drawn = new WeakMap();
  return views.map(view => {
    const figure = document.createElement('figure'), svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), caption = document.createElement('figcaption');
    svg.setAttribute('viewBox', '0 0 ' + n(view.width) + ' ' + n(view.height));
    svg.setAttribute('class', 'office-page'); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', view.name);
    svg.style.aspectRatio = n(view.width) + ' / ' + n(view.height);
    caption.textContent = view.name; figure.className = 'conversion-card'; figure.append(svg, caption);
    drawn.set(svg, view); seen.observe(svg);
    return figure;
  });
}
