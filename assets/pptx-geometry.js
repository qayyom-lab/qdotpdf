// PowerPoint to PDF: turns the description of a shape (a table entry of pptx-shapes.json, or a free shape) into lines and curves.
const EMU = 12700, RAD = Math.PI / 180 / 60000, FULL = 216e5;
const CONST = { cd2: 108e5, cd3: 72e5, cd4: 54e5, cd8: 27e5, '3cd4': 162e5, '3cd8': 81e5, '5cd8': 135e5, '7cd8': 189e5 };
function guides(shape, w, h, adj) {
  const ss = Math.min(w, h), ls = Math.max(w, h), v = { ...CONST, l: 0, t: 0, r: w, b: h, w, h, hc: w / 2, vc: h / 2, ss, ls };
  const get = name => { if (name in v) return v[name]; if (/^[-+]?[\d.]/.test(name) && Number.isFinite(+name)) return +name; const m = /^(w|h|ss|ls)d(\d+)$/.exec(name); return m ? v[name] = { w, h, ss, ls }[m[1]] / +m[2] : 0; };
  const run = f => {
    const [op, ...names] = f.split(' ').filter(Boolean), [a = 0, b = 0, c = 0] = names.map(get);
    switch (op) {
      case 'val': return a; case '*/': return c ? a * b / c : 0; case '+-': return a + b - c; case '+/': return c ? (a + b) / c : 0; case '?:': return a > 0 ? b : c; case 'abs': return Math.abs(a); case 'max': return Math.max(a, b); case 'min': return Math.min(a, b);
      case 'pin': return b < a ? a : b > c ? c : b; case 'mod': return Math.hypot(a, b, c); case 'sqrt': return Math.sqrt(Math.max(0, a)); case 'sin': return a * Math.sin(b * RAD); case 'cos': return a * Math.cos(b * RAD); case 'tan': return a * Math.tan(b * RAD);
      case 'at2': return Math.atan2(b, a) / RAD; case 'cat2': return a * Math.cos(Math.atan2(c, b)); case 'sat2': return a * Math.sin(Math.atan2(c, b)); default: return Number.isFinite(+op) ? +op : get(op);
    }
  };
  for (const part of (shape.a || '').split(';')) if (part) { const i = part.indexOf('='); v[part.slice(0, i)] = +part.slice(i + 1) || 0; }
  for (const [name, value] of adj || []) if (name) v[name] = /^-?[\d.]+$/.test(value) ? +value : run(value);
  for (const part of (shape.g || '').split(';')) if (part) { const i = part.indexOf('='); v[part.slice(0, i)] = run(part.slice(i + 1)); }
  return get;
}
/** An arc as curves. Angles are those seen on the ellipse, as in the file. */
function arc(out, px, py, rx, ry, start, sweep, ownX = rx, ownY = ry) {
  if (!rx || !ry || !sweep) return [px, py]; const on = a => Math.atan2(ownX * Math.sin(a), ownY * Math.cos(a)); // angles count before the shape is stretched
  const s = start * RAD, whole = Math.abs(sweep) >= FULL, from = on(s); let turn = whole ? Math.sign(sweep) * 2 * Math.PI : on(s + sweep * RAD) - from; if (!whole) { while (sweep > 0 && turn < 0) turn += 2 * Math.PI; while (sweep < 0 && turn > 0) turn -= 2 * Math.PI; while (Math.abs(sweep) > FULL / 2 && Math.abs(turn) < Math.PI - .01 && Math.abs(turn) < 1e-9) turn += Math.sign(sweep) * 2 * Math.PI; }
  const cx = px - rx * Math.cos(from), cy = py - ry * Math.sin(from), n = Math.max(1, Math.ceil(Math.abs(turn) / (Math.PI / 2) - 1e-9)), d = turn / n, k = 4 / 3 * Math.tan(d / 4); let a = from;
  for (let i = 0; i < n; i++) { const b = a + d, [ca, sa, cb, sb] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b)]; out.push(['C', cx + rx * (ca - k * sa), cy + ry * (sa + k * ca), cx + rx * (cb + k * sb), cy + ry * (sb - k * cb), px = cx + rx * cb, py = cy + ry * sb]); a = b; }
  return [px, py];
}
/** { paths: [{ list, fill (false or a shade letter or true), stroke, open }], text: { x, y, w, h } } with everything in points from the corner of the shape. */
export function outline(geom, width, height) {
  const w = width * EMU, h = height * EMU, get = guides(geom.shape, w, h, geom.adj), paths = [];
  for (const p of geom.shape.p || []) {
    const [flags, pw, ph, body] = p.split('|'), kx = (+pw ? w / +pw : 1) / EMU, ky = (+ph ? h / +ph : 1) / EMU, list = []; let x = 0, y = 0, sx = 0, sy = 0, open = false, drawn = false;
    for (const step of (body || '').split(',')) {
      const [op, ...names] = step.split(' '), q = names.map(get);
      if (op === 'A') { [x, y] = arc(list, x, y, Math.abs(q[0] * kx), Math.abs(q[1] * ky), q[2], q[3], Math.abs(q[0]), Math.abs(q[1])); drawn = true; continue; }
      if (op === 'Z') { list.push(['Z']); x = sx; y = sy; drawn = false; continue; }
      const P = q.map((v, i) => v * (i % 2 ? ky : kx));
      if (op === 'M') { if (drawn) open = true; list.push(['M', ...P]); [x, y] = P; sx = x; sy = y; drawn = false; }
      else if (op === 'L') { list.push(['L', ...P]); [x, y] = P; drawn = true; } else if (op === 'C') { list.push(['C', ...P]); [x, y] = P.slice(4); drawn = true; }
      else if (op === 'Q') { const [a, b, c, d] = P; list.push(['C', x + (a - x) * 2 / 3, y + (b - y) * 2 / 3, c + (a - c) * 2 / 3, d + (b - d) * 2 / 3, c, d]); x = c; y = d; drawn = true; }
    }
    if (drawn) open = true;
    if (list.length) paths.push({ list, fill: flags.includes('n') ? false : flags.replace('s', '') || true, stroke: !flags.includes('s'), open });
  }
  const r = geom.shape.r ? geom.shape.r.split(' ').map(get) : [0, 0, w, h], [l, t, e, b] = r.map(v => v / EMU);
  return { paths, text: { x: l, y: t, w: Math.max(0, e - l), h: Math.max(0, b - t) } };
}
