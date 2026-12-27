// Excel to PDF: shows a value the way its number format says ("#,##0.00", "dd-mmm-yy", accounting formats...).
// Two kinds of hidden marks are put in the text for the page drawing: a gap as wide as a character ("_)"), and the
// place where a character is repeated until the cell is full ("* ").
export const GAP = 0xee00, FILL = '\uedff';
const FIXED = '\uedfe'; // a "/" that the file wants as it is, also where dates use another sign
export const gapChar = code => code >= GAP && code < GAP + 256 ? String.fromCharCode(code - GAP) : '';
/** The text without the hidden marks. */
export const cleanText = text => text.replace(/\uedff[\s\S]/g, ' ').replace(/[\uee00-\ueeff]/g, ' ');

const COLORS = { black: '000000', blue: '0000FF', cyan: '00FFFF', green: '00FF00', magenta: 'FF00FF', red: 'FF0000', white: 'FFFFFF', yellow: 'FFFF00' };
const PALETTE = '000000 FFFFFF FF0000 00FF00 0000FF FFFF00 FF00FF 00FFFF 800000 008000 000080 808000 800080 008080 C0C0C0 808080 9999FF 993366 FFFFCC CCFFFF 660066 FF8080 0066CC CCCCFF 000080 FF00FF FFFF00 00FFFF 800080 800000 008080 0000FF 00CCFF CCFFFF CCFFCC FFFF99 99CCFF FF99CC CC99FF FFCC99 3366FF 33CCCC 99CC00 FFCC00 FF9900 FF6600 666699 969696 003366 339966 003300 333300 993300 993366 333399 333333'.split(' ');
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** Splits one section into tokens. */
function tokens(text) {
  const out = [];
  let color = null, test = null, i = 0;
  const lit = t => { const last = out[out.length - 1]; if (last?.lit !== undefined) last.lit += t; else out.push({ lit: t }); };
  while (i < text.length) {
    const c = text[i], rest = text.slice(i);
    let m;
    if (c === '"') { const end = text.indexOf('"', i + 1); lit(text.slice(i + 1, end < 0 ? undefined : end).replaceAll('/', FIXED)); i = end < 0 ? text.length : end + 1; }
    else if (c === '\\' || c === '!') { lit(text[i + 1] === '/' ? FIXED : text[i + 1] || ''); i += 2; }
    else if (c === '_') { const w = text.charCodeAt(i + 1) || 32; lit(String.fromCharCode(GAP + (w < 256 ? w : 32))); i += 2; }
    else if (c === '*') { out.push({ fill: text[i + 1] || ' ' }); i += 2; }
    else if (c === '[') {
      const end = text.indexOf(']', i), body = text.slice(i + 1, end < 0 ? undefined : end); i = end < 0 ? text.length : end + 1;
      if (COLORS[body.toLowerCase()]) color = COLORS[body.toLowerCase()];
      else if ((m = /^color\s*(\d+)$/i.exec(body))) color = PALETTE[+m[1] - 1] || null;
      else if ((m = /^(<=|>=|<>|<|>|=)\s*(-?[\d.]+)$/.exec(body))) test = [m[1], +m[2]];
      else if (/^(h+|m+|s+)$/i.test(body)) out.push({ span: body[0].toLowerCase(), n: body.length });
      else if (body[0] === '$') { const [sign, where] = [body.slice(1).split('-')[0], body.split('-').pop()]; if (sign) lit(sign); if (/^F800$/i.test(where)) out.push({ long: true }); }
    }
    else if ((m = /^general/i.exec(rest))) { out.push({ general: true }); i += 7; }
    else if ((m = /^(am\/pm|a\/p)/i.exec(rest))) { out.push({ half: m[0] }); i += m[0].length; }
    else if ((m = /^SHORTDATE/.exec(rest))) { out.push({ short: true }); i += 9; }
    else if ((m = /^(y+|m+|d+|h+|s+|e+(?![+-])|b+)/i.exec(rest))) { const k = m[0][0].toLowerCase(); out.push({ date: k === 'e' ? 'y' : k, n: k === 'e' ? 4 : m[0].length }); i += m[0].length; }
    else if ((m = /^\.0+/.exec(rest)) && out.some(t => t.date === 's' || t.span) && !out.some(t => t.digit)) { out.push({ part: m[0].length - 1 }); i += m[0].length; }
    else if ((m = /^E[+-]/i.exec(rest))) { out.push({ exp: m[0][1] }); i += 2; }
    else if (c === '0' || c === '#' || c === '?') { out.push({ digit: c }); i++; }
    else if (c === '.' || c === ',' || c === '%' || c === '/' || c === '@') { out.push({ sign: c }); i++; }
    else { lit(c); i++; }
  }
  if (!out.some(t => t.date || t.short)) for (const t of out) if (t.lit) t.lit = t.lit.replaceAll(FIXED, '/');
  return { list: out, color, test };
}
const cache = new Map();
function sections(code) {
  let found = cache.get(code);
  if (found) return found;
  const parts = [''];
  for (let i = 0, quoted = false, inside = false; i < code.length; i++) {
    const c = code[i];
    if ((c === '\\' || c === '_' || c === '*') && !quoted) { parts[parts.length - 1] += c + (code[++i] ?? ''); continue; }
    if (c === '"') quoted = !quoted; else if (c === '[' && !quoted) inside = true; else if (c === ']' && !quoted) inside = false;
    if (c === ';' && !quoted && !inside) parts.push(''); else parts[parts.length - 1] += c;
  }
  found = parts.map(tokens);
  for (const s of found) {
    s.isDate = s.list.some(t => t.date || t.span || t.short || t.long || t.half);
    if (s.isDate) for (const t of s.list) if (t.sign) { t.lit = t.sign; delete t.sign; }
  }
  cache.set(code, found);
  return found;
}
export const isDateCode = code => sections(code)[0].isDate;

const round = (n, places) => { const s = Math.abs(n).toFixed(Math.min(100, places)); const up = (+(Math.abs(n) + 'e' + places)); if (places < 20 && up < 1e15 && Number.isFinite(up)) { const r = Math.round(+up.toPrecision(15)); return (r / 10 ** places).toFixed(places); } return s; };
/** A number without a format: at most 11 characters in a wide cell, fewer decimals in a narrow one. */
export function general(n, room = 11) {
  if (!Number.isFinite(n)) return '#NUM!';
  if (n === 0) return '0';
  const minus = n < 0 ? '-' : '', a = Math.abs(n);
  if (Number.isInteger(a) && a < 1e11) return minus + a;
  const sci = () => { let [m, e] = a.toExponential(Math.max(0, Math.min(5, room - 6))).split('e'); if (m.includes('.')) m = m.replace(/\.?0+$/, ''); return minus + m + 'E' + e[0] + e.slice(1).padStart(2, '0'); };
  if (a >= 1e11 || a < 1e-9) return sci();
  const whole = Math.max(1, Math.floor(Math.log10(a)) + 1), places = Math.max(0, Math.min(9, room - whole - 1));
  let text = round(a, places);
  if (text.includes('.')) text = text.replace(/\.?0+$/, '');
  if (text === '0' || a < 1e-4 && text.length < 6) return sci();
  return minus + text;
}
/** All digits a number has, for formulas that join text. */
export const longNumber = n => Number.isInteger(n) && Math.abs(n) < 1e20 ? String(n) : String(+n.toPrecision(15)).replace('e', 'E');

const pad = (n, w) => String(n).padStart(w, '0');
export function dateParts(serial, date1904) {
  let days = Math.floor(serial + 1e-9), seconds = (serial - days) * 86400;
  if (date1904) days += 1462;
  const odd = days === 60, d = new Date((days - (days > 60 ? 25569 : 25568)) * 864e5);
  const none = days === 0; // Excel calls day 0 "0 January 1900"
  return { y: odd || none ? 1900 : d.getUTCFullYear(), m: odd ? 2 : none ? 1 : d.getUTCMonth() + 1, d: odd ? 29 : days === 0 ? 0 : d.getUTCDate(), w: ((days - 1) % 7 + 7) % 7, seconds: Math.max(0, seconds) };
}
function dateText(list, serial, { date1904, dayFirst, date }) {
  const parts = list.find(t => t.part)?.part || 0, half = list.find(t => t.half);
  const step = 10 ** parts, hasSeconds = list.some(t => t.date === 's' || t.span === 's');
  let total = Math.round((serial - Math.floor(serial)) * 86400 * step * (1 + 1e-12)) / step, day = Math.floor(serial);
  if (!hasSeconds) total = Math.floor(total + 1e-6);
  if (total >= 86400) { total -= 86400; day++; }
  const p = dateParts(day, date1904), h = Math.floor(total / 3600), min = Math.floor(total / 60) % 60, s = total % 60;
  const look = date || (dayFirst ? 'dd/mm/yyyy' : 'm/d/yyyy'), gap = look.replace(/[a-z]/g, '')[0]; // the short date and the "/" of this computer
  const short = () => look.replace(/[a-z]+/g, k => k[0] === 'y' ? pad(p.y % 10 ** k.length, k.length) : pad(k[0] === 'd' ? p.d : p.m, k.length));
  let out = '';
  list.forEach((t, i) => {
    if (t.lit !== undefined) out += t.lit.replaceAll('/', gap).replaceAll(FIXED, '/');
    else if (t.fill) out += FILL + t.fill;
    else if (t.short) out += short();
    else if (t.long) { /* the rest of the format gives the same look */ }
    else if (t.half) out += t.half.length > 3 ? (h < 12 ? 'AM' : 'PM') : (h < 12 ? 'A' : 'P');
    else if (t.span) { const all = serial * 86400; out += pad(Math.floor((t.span === 'h' ? all / 3600 : t.span === 'm' ? all / 60 : all) + 1e-6), t.n); }
    else if (t.part) out += '.' + pad(Math.floor((s % 1) * step + 1e-6), t.part);
    else if (t.date === 'y') out += t.n > 2 ? pad(p.y, 4) : pad(p.y % 100, 2);
    else if (t.date === 'b') out += p.y + 543;
    else if (t.date === 'd') out += t.n === 1 ? p.d : t.n === 2 ? pad(p.d, 2) : t.n === 3 ? DAYS[p.w].slice(0, 3) : DAYS[p.w];
    else if (t.date === 'h') { const v = half ? h % 12 || 12 : h; out += t.n > 1 ? pad(v, 2) : v; }
    else if (t.date === 's') { const v = Math.floor(s + 1e-6); out += t.n > 1 ? pad(v, 2) : v; }
    else if (t.date === 'm') {
      const real = u => u.date || u.span, before = list.slice(0, i).reverse().find(real), after = list.slice(i + 1).find(real);
      const minute = t.n < 3 && ((before && (before.date === 'h' || before.span === 'h')) || (after && (after.date === 's' || after.span === 's')));
      out += minute ? (t.n > 1 ? pad(min, 2) : min) : t.n === 1 ? p.m : t.n === 2 ? pad(p.m, 2) : t.n === 3 ? MONTHS[p.m - 1].slice(0, 3) : t.n === 5 ? MONTHS[p.m - 1][0] : MONTHS[p.m - 1];
    } else if (t.digit) out += t.digit === '0' ? '0' : '';
  });
  return out;
}
function fraction(list, value) {
  const slash = list.findIndex(t => t.sign === '/'), top = [], low = [];
  let a = slash - 1; while (a >= 0 && list[a].digit) top.unshift(list[a--]);
  let b = slash + 1; while (b < list.length && (list[b].digit || /^\d+$/.test(list[b].lit || ''))) low.push(list[b++]);
  const fixed = low.length && low.every(t => t.lit) ? +low.map(t => t.lit).join('') : 0, whole = list.slice(0, a + 1).some(t => t.digit);
  let left = whole ? Math.floor(value) : 0, x = value - left, best = [0, 1];
  if (fixed) best = [Math.round(x * fixed), fixed];
  else { const max = 10 ** low.length - 1; let off = Infinity; for (let q = 1; q <= Math.min(max, 9999); q++) { const p = Math.round(x * q), e = Math.abs(x - p / q); if (e < off - 1e-12) { off = e; best = [p, q]; if (e < 1e-10) break; } } }
  if (whole && best[0] === best[1]) { left++; best = [0, best[1]]; }
  const blank = whole && !best[0], wide = Math.max(top.length, 1), under = Math.max(low.length, String(best[1]).length);
  let out = '', placed = false;
  list.forEach((t, i) => {
    if (i > a && i < b) { if (!placed) { placed = true; out += blank ? ' '.repeat(wide + 1 + under) : String(best[0]).padStart(wide) + '/' + String(best[1]).padEnd(under); } }
    else if (t.digit) { if (i === list.findIndex(u => u.digit)) out += left || t.digit === '0' ? left : ''; }
    else if (t.lit !== undefined) out += t.lit;
  });
  return out;
}
function numberText(list, value) {
  if (list.some(t => t.sign === '/') && list.some(t => t.digit)) return fraction(list, value);
  let percent = 0, scale = 0, group = false, point = -1, lastDigit = -1, exp = -1;
  list.forEach((t, i) => { if (t.sign === '%') percent++; if (t.exp) exp = i; if (t.digit && exp < 0) lastDigit = i; if (t.sign === '.' && point < 0 && exp < 0) point = i; });
  if (lastDigit < 0) return list.map(t => t.lit ?? (t.fill ? FILL + t.fill : t.general ? general(value) : t.sign === '@' ? general(value) : t.sign ?? '')).join('');
  list.forEach((t, i) => { if (t.sign === ',') { const right = i > lastDigit || (point >= 0 && i > point) || i === point - 1; if (right) { if (exp < 0 || i < exp) scale++; } else if (list.slice(0, i).some(u => u.digit)) group = true; } });
  let n = Math.abs(value) * 100 ** percent / 1000 ** scale, power = 0;
  const spots = list.filter((t, i) => t.digit && (exp < 0 || i < exp)), places = point < 0 ? 0 : list.filter((t, i) => t.digit && i > point && (exp < 0 || i < exp)).length, front = spots.length - places;
  if (exp >= 0 && n) {
    power = Math.floor(Math.log10(n)); if (front > 1) power = Math.floor(power / front) * front;
    n /= 10 ** power; if (+round(n, places) >= 10 ** Math.max(1, front)) { n /= 10 ** Math.max(1, front); power += Math.max(1, front); }
  }
  let [whole, part = ''] = round(n, places).split('.');
  if (whole === '0') whole = '';
  const slots = [];
  list.forEach((t, i) => { if (t.digit && (point < 0 || i < point) && (exp < 0 || i < exp)) slots.push(i); });
  const give = new Map();
  let rest = whole, count = 0;
  for (let k = slots.length - 1; k >= 0; k--) {
    const i = slots[k], want = list[i].digit;
    let take = k ? rest.slice(-1) : rest, text = '';
    rest = k ? rest.slice(0, -1) : '';
    if (!take && want === '0') take = '0';
    if (!take && want === '?') text = String.fromCharCode(GAP + 48);
    for (let q = take.length - 1; q >= 0; q--) { if (group && count && count % 3 === 0) text = ',' + text; text = take[q] + text; count++; }
    give.set(i, text);
  }
  const shown = part.replace(/0+$/, '').length;
  let out = '', nth = 0;
  list.forEach((t, i) => {
    if (exp >= 0 && i > exp) { if (t.digit) { if (!list.slice(exp + 1, i).some(u => u.digit)) out += pad(Math.abs(power), list.slice(exp).filter(u => u.digit).length); } else if (t.lit !== undefined) out += t.lit.replaceAll('/', gap).replaceAll(FIXED, '/'); return; }
    if (t.exp) out += 'E' + (power < 0 ? '-' : t.exp === '+' ? '+' : '');
    else if (give.has(i)) out += give.get(i);
    else if (t.digit) { out += nth < shown || t.digit === '0' ? part[nth] : t.digit === '?' ? String.fromCharCode(GAP + 48) : ''; nth++; }
    else if (i === point) out += '.';
    else if (t.sign === '%') out += '%';
    else if (t.sign === ',') { /* used above */ }
    else if (t.fill) out += FILL + t.fill;
    else if (t.lit !== undefined) out += t.lit; else if (t.sign) out += t.sign;
  });
  return out;
}
const passes = ([op, limit], n) => op === '<' ? n < limit : op === '>' ? n > limit : op === '<=' ? n <= limit : op === '>=' ? n >= limit : op === '=' ? n === limit : n !== limit;
/** value: number, text, true/false. Returns { text, color, general, kind }. */
export function formatValue(value, code, options = {}) {
  if (typeof value === 'boolean') return { text: value ? 'TRUE' : 'FALSE', kind: 'bool' };
  const all = sections(code || 'General');
  if (typeof value === 'string') {
    const s = all.length > 3 ? all[3] : all.find(x => x.list.some(t => t.sign === '@'));
    if (!s) return { text: value, kind: 'text' };
    return { text: s.list.map(t => t.sign === '@' ? value : t.fill ? FILL + t.fill : t.lit ?? '').join(''), color: s.color, kind: 'text' };
  }
  const tests = all.some(s => s.test), numbers = all.slice(0, 3).filter((s, i) => !(i === all.length - 1 && i && s.list.length === 1 && s.list[0].sign === '@'));
  let s = numbers[0], minus = value < 0;
  if (tests) {
    s = numbers.find((x, i) => x.test ? passes(x.test, value) : i > 0) || numbers[numbers.length - 1];
    if (s.test && !passes(s.test, value)) return { text: '#'.repeat(8), kind: 'number' };
    if (s !== numbers[0] && value < 0 && s.test && s.test[0][0] === '<' && s.test[1] <= 0) minus = false;
  } else if (value < 0 && numbers.length > 1) { s = numbers[1]; minus = false; }
  else if (value === 0 && numbers.length > 2) s = numbers[2];
  if (!s.list.length) return { text: all.length > 1 ? '' : minus ? '-' : '', color: s.color, kind: 'number' };
  if (s.list.length === 1 && s.list[0].general) return { text: (minus ? '-' : '') + general(Math.abs(value)), color: s.color, kind: 'number', general: true };
  if (s.isDate) {
    if (value < 0 && !options.date1904 || value >= 2958466) return { text: '', bad: true, kind: 'number' };
    return { text: dateText(s.list, value, options), color: s.color, kind: 'number' };
  }
  let text = numberText(s.list, Math.abs(value));
  if (minus && /[1-9]/.test(text.replace(/(\d)E.*$/, '$1')) || minus && s.list.some(t => t.general)) text = '-' + text;
  return { text, color: s.color, kind: 'number' };
}
