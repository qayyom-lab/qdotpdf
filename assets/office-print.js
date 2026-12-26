// Stage 1.53: what a scanned page looks like besides its words, for PDF to Word and PDF to Excel:
// crooked paper, coloured cells, leftover ink, letter style, bold and colour.

// Widths of the characters from space to ~ in sixtieths of the letter size, one sign each. They tell letter styles apart.
const PRINT = {
  'Arial': 'AAEQQeX;DDGSADAAQQQQQQQQQQAASSSQmXX[[XU_[ANXQb[_X_[XU[XiXXUAAALQDQQNQQAQQ==N=bQQQQDNAQN[NNND@DS',
  'Arial/b': 'ADLQQe[>DDGSADAAQQQQQQQQQQDDSSSUk[[[[XU_[AQ[Ub[_X_[XU[XiXXUDADSQDQUQUQDUUAAQAeUUUUGQDUQ_QQNGAGS',
  'Times New Roman': '?DHNNb_;DDNR?D?ANNNNNNNNNNAARRRKg[XX[UQ[[DG[Ue[[Q[XQU[[i[[UDADLNDKNKNKDNNAANA_NNNNDGANN[NNKM<MP',
  'Times New Roman/b': '?DQNNlbADDNR?D?ANNNNNNNNNNDDRRRNh[X[[XU__GN_Xi[_U_[QX[[l[[XDADSNDNQKQKDNQADQAbQNQQKGDQN[NNKH=HO',
  'Calibri': '>DHNN[Y=BBNN?B?GNNNNNNNNNN@@NNNLfSQPUMLVU?COIcWXOXQLMVReOMLBGBNNAMPIPNBLP>>K>`PPPPEGDPK[JKHCLCN',
  'Calibri/b': '>DJNN]Z>CCNN?B@JNNNNNNNNNNAANNNLfTRPVMLVV@DQIdXYPYRLNWSfQOMCJCNNBNPIPNCLP??M?aPPPPEHEPL]LLHEMEN',
  'Verdana': 'CHLbVi_@GGNbCFCDVVVVVVVVVVDDbbbPlYYZ^VS^]BBWQd]_T_ZVU]YkYUYGDGbNNUVQVUEVVAASAjVUVVIOHVTaTTOVDVb',
  'Verdana/b': 'EKObZldBKKObGIGFZZZZZZZZZZHHbbbSl^^]bYYabFF^Vlbc]c^[Ya^r^[]KFKbNNX[T[YJ[[EEXEo[Y[[NTM[WgWWS[F[b'
};
const GLYPHS = Object.fromEntries(Object.entries(PRINT).map(([name, signs]) => [name, [...signs].map(c => (c.charCodeAt(0) - 48) / 60)]));
const widthIn = (font, word) => { let n = -0.08; for (const c of word) n += GLYPHS[font][c.charCodeAt(0) - 32] ?? 0.55; return n; };
const greyOf = (data, i) => data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11;
const hex = color => color.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('').toUpperCase();

/** How much the paper lay turned on the scanner, in radians. */
export function skewOf(canvas) {
  const wide = 700, high = Math.round(canvas.height * wide / canvas.width), small = document.createElement('canvas');
  small.width = wide; small.height = high;
  const context = small.getContext('2d', { willReadFrequently: true });
  context.drawImage(canvas, 0, 0, wide, high);
  const { data } = context.getImageData(0, 0, wide, high), dots = [];
  for (let y = 8; y < high - 8; y++) for (let x = 8; x < wide - 8; x++) if (greyOf(data, (y * wide + x) * 4) < 140) dots.push(x - wide / 2, y);
  small.width = small.height = 0;
  if (dots.length < 400 || dots.length > 300000) return 0;
  const sharp = slope => { // straight lines of words make sharp steps between the rows
    const rows = new Float64Array(high * 2 + 80);
    for (let i = 0; i < dots.length; i += 2) rows[Math.round((dots[i + 1] - dots[i] * slope) * 2) + 40]++;
    let n = 0;
    for (let i = 1; i < rows.length; i++) n += (rows[i] - rows[i - 1]) ** 2;
    return n;
  };
  let best = 0, most = sharp(0) * 1.03;
  for (let k = -25; k <= 25; k++) { const n = sharp(k * 0.0012); if (n > most) { most = n; best = k * 0.0012; } }
  return Math.atan(best);
}

/** Coloured cells and bars with dark words: the colour is noted and washed out, so the words stand on white. */
export function takeTints(canvas, scale) {
  const { width, height } = canvas, context = canvas.getContext('2d', { willReadFrequently: true }), image = context.getImageData(0, 0, width, height), { data } = image;
  const step = Math.max(4, Math.round(3 * scale)), W = Math.floor(width / step), H = Math.floor(height / step), tone = new Array(W * H);
  const paper = (x0, y0, x1, y1, jump) => { // the lighter half of the dots is the background
    const list = [];
    for (let y = y0; y < y1; y += jump) for (let x = x0; x < x1; x += jump) { const i = (y * width + x) * 4; list.push([greyOf(data, i), i]); }
    list.sort((p, q) => q[0] - p[0]);
    const half = list.slice(Math.floor(list.length * 0.1), Math.max(1, Math.ceil(list.length * 0.5))), sum = [0, 0, 0];
    for (const [, i] of half) for (let c = 0; c < 3; c++) sum[c] += data[i + c];
    return sum.map(n => n / half.length);
  };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const c = paper(x * step, y * step, (x + 1) * step, (y + 1) * step, 2), light = c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;
    if (light > 118 && (light < 226 || Math.max(...c) - Math.min(...c) > 26)) tone[y * W + x] = c;
  }
  const seen = new Uint8Array(W * H), tints = [];
  for (let start = 0; start < tone.length; start++) {
    if (!tone[start] || seen[start]) continue;
    const base = tone[start], stack = [start], b = { x0: W, y0: H, x1: 0, y1: 0, n: 0, sum: [0, 0, 0] };
    seen[start] = 1;
    while (stack.length) {
      const at = stack.pop(), x = at % W, y = (at - x) / W;
      b.x0 = Math.min(b.x0, x); b.x1 = Math.max(b.x1, x + 1); b.y0 = Math.min(b.y0, y); b.y1 = Math.max(b.y1, y + 1); b.n++;
      tone[at].forEach((v, c) => { b.sum[c] += v; });
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy, next = ny * W + nx;
        if (nx >= 0 && ny >= 0 && nx < W && ny < H && !seen[next] && tone[next]?.every((v, c) => Math.abs(v - base[c]) < 34)) { seen[next] = 1; stack.push(next); }
      }
    }
    const w = (b.x1 - b.x0) * step / scale, h = (b.y1 - b.y0) * step / scale;
    if (w < 26 || h < 5 || h > 110 || w < 1.4 * h || b.n < 0.75 * (b.x1 - b.x0) * (b.y1 - b.y0)) continue;
    const color = b.sum.map(v => v / b.n), px = { x0: b.x0 * step, x1: b.x1 * step, y0: b.y0 * step, y1: b.y1 * step };
    // The colour may reach a little further than the last whole step.
    const like = (x0, y0, x1, y1) => x0 >= 0 && y0 >= 0 && x1 <= width && y1 <= height && paper(x0, y0, x1, y1, 1).every((v, c) => Math.abs(v - color[c]) < 30);
    const cx = (px.x0 + px.x1) >> 1, cy = (px.y0 + px.y1) >> 1, span = Math.min(60, (px.x1 - px.x0) >> 2), tall = Math.max(2, (px.y1 - px.y0) >> 3);
    for (let k = 0; k < step && like(cx - span, px.y0 - 1, cx + span, px.y0); k++) px.y0--;
    for (let k = 0; k < step && like(cx - span, px.y1, cx + span, px.y1 + 1); k++) px.y1++;
    for (let k = 0; k < step && like(px.x0 - 1, cy - tall, px.x0, cy + tall); k++) px.x0--;
    for (let k = 0; k < step && like(px.x1, cy - tall, px.x1 + 1, cy + tall); k++) px.x1++;
    for (let y = Math.max(0, px.y0 - 1); y < Math.min(height, px.y1 + 1); y++) for (let x = Math.max(0, px.x0 - 1); x < Math.min(width, px.x1 + 1); x++) {
      const i = (y * width + x) * 4;
      for (let c = 0; c < 3; c++) data[i + c] = Math.min(255, data[i + c] * 262 / color[c]);
    }
    tints.push({ x0: px.x0 / scale, x1: px.x1 / scale, y0: px.y0 / scale, y1: px.y1 / scale, color: hex(color) });
  }
  if (tints.length) context.putImageData(image, 0, 0);
  // Words can cut one bar in two.
  for (let i = tints.length; i--;) {
    const b = tints[i], other = tints.find(o => o !== b && Math.abs(o.y0 - b.y0) < 4 && Math.abs(o.y1 - b.y1) < 4 && Math.max(o.x0, b.x0) - Math.min(o.x1, b.x1) < 40 && [0, 2, 4].every(k => Math.abs(parseInt(o.color.slice(k, k + 2), 16) - parseInt(b.color.slice(k, k + 2), 16)) < 26));
    if (!other) continue;
    other.x0 = Math.min(other.x0, b.x0); other.x1 = Math.max(other.x1, b.x1); other.y0 = Math.min(other.y0, b.y0); other.y1 = Math.max(other.y1, b.y1);
    tints.splice(i, 1);
  }
  return tints;
}

/** Ink that is neither a word nor a printed line, as boxes in points. `reach`: how far apart its parts may stand. */
export function inkBoxes(clean, scale, words, reach) {
  const step = Math.max(3, Math.round(2 * scale)), W = Math.ceil(clean.width / step), H = Math.ceil(clean.height / step), unit = step / scale;
  const { data } = clean.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, clean.width, clean.height), ink = new Float32Array(W * H), cover = new Uint8Array(clean.width * clean.height);
  for (const w of words) {
    const x0 = Math.max(0, Math.floor((w.x0 - 1.2) * scale)), x1 = Math.min(clean.width, Math.ceil((w.x1 + 1.2) * scale));
    const y0 = Math.max(0, Math.floor(Math.min(w.y - w.size * 0.95, w.top - 0.8) * scale)), y1 = Math.min(clean.height, Math.ceil(Math.max(w.y + w.size * 0.34, w.bottom + 0.8) * scale));
    for (let y = y0; y < y1; y++) cover.fill(1, y * clean.width + x0, y * clean.width + x1);
  }
  for (let y = 0; y < clean.height; y++) for (let x = 0, j = y * clean.width, i = j * 4; x < clean.width; x++, i += 4, j++) {
    if (cover[j]) continue;
    const low = Math.min(data[i], data[i + 1], data[i + 2]), high = Math.max(data[i], data[i + 1], data[i + 2]);
    if (low < 150 || low < 215 && high - low > 45) ink[Math.floor(y / step) * W + Math.floor(x / step)] += 1 / (step * step);
  }
  const rx = Math.max(1, Math.round(reach[0] / unit)), ry = Math.max(1, Math.round(reach[1] / unit)), seen = new Uint8Array(W * H), found = [];
  for (let start = 0; start < seen.length; start++) {
    if (seen[start] || ink[start] < 0.08) continue;
    const b = { x0: W, y0: H, x1: 0, y1: 0, ink: 0 }, stack = [start];
    seen[start] = 1;
    while (stack.length) {
      const at = stack.pop(), x = at % W, y = (at - x) / W;
      b.x0 = Math.min(b.x0, x); b.x1 = Math.max(b.x1, x + 1); b.y0 = Math.min(b.y0, y); b.y1 = Math.max(b.y1, y + 1); b.ink += ink[at];
      for (let dy = -ry; dy <= ry; dy++) for (let dx = -rx; dx <= rx; dx++) {
        const nx = x + dx, ny = y + dy, next = ny * W + nx;
        if (nx >= 0 && ny >= 0 && nx < W && ny < H && !seen[next] && ink[next] >= 0.08) { seen[next] = 1; stack.push(next); }
      }
    }
    found.push({ x0: b.x0 * unit, y0: b.y0 * unit, x1: b.x1 * unit, y1: b.y1 * unit, ink: b.ink * unit * unit });
  }
  return found;
}
/** Shadows at the edge of the paper. */
export const atEdge = (b, width, height) => b.x1 < 24 || b.x0 > width - 24 || b.y1 < 16 || b.y0 > height - 16;

/** Logos, stamps, signatures and all writing that could not be read stay as pictures at their place. */
export async function inkPictures(clean, original, scale, words, width, height, lines = { h: [], v: [] }) {
  const out = [];
  const boxes = inkBoxes(clean, scale, words, [6, 5]).filter(b => {
    const w = b.x1 - b.x0, h = b.y1 - b.y0;
    if (atEdge(b, width, height) || w * h > width * height * 0.5) return false;
    if (Math.min(w, h) < 4.5 && Math.max(w, h) > 10) return false; // the rest of a printed line
    return b.ink > 3 && (w > 4 || h > 4);
  });
  // Boxes that reach into each other become one picture, so no writing is there twice.
  for (let again = true; again;) {
    again = false;
    for (let i = 0; i < boxes.length && !again; i++) for (let j = i + 1; j < boxes.length && !again; j++) {
      const a = boxes[i], b = boxes[j];
      if (Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) < 0 || Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) < 0) continue;
      boxes[i] = { ...a, x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1), ink: a.ink + b.ink };
      boxes.splice(j, 1); again = true;
    }
  }
  // A comma or full stop that was not read belongs to the word before it.
  for (let i = boxes.length; i--;) {
    const b = boxes[i], w = b.x1 - b.x0, h = b.y1 - b.y0, p = words.find(p => /[\p{L}\p{N})]$/u.test(p.str) && w < 0.5 * p.size && h < 0.62 * p.size && b.x0 > p.x1 - 0.3 * p.size && b.x0 - p.x1 < 0.3 * p.size && b.y0 > p.y - 0.35 * p.size && b.y0 < p.y + 0.1 * p.size);
    if (p) { p.str += b.y1 > p.y + 0.06 * p.size ? ',' : '.'; boxes.splice(i, 1); }
  }
  for (const b of boxes.sort((a, b) => b.ink - a.ink).slice(0, 80)) {
    // A table line that touches the picture is drawn by the table, so it is not cut out with the picture.
    const above = lines.h.filter(l => Math.abs(l.y - b.y0) < 3 && l.x0 < b.x0 + 3 && l.x1 > b.x1 - 3), beside = lines.v.filter(l => Math.abs(l.x - b.x0) < 3 && l.y0 < b.y0 + 3 && l.y1 > b.y1 - 3);
    b.y0 = Math.max(b.y0, ...above.map(l => l.y + 1.8)); b.x0 = Math.max(b.x0, ...beside.map(l => l.x + 1.8));
    const x = Math.max(0, Math.floor((b.x0 - 0.5) * scale)), y = Math.max(0, Math.floor((b.y0 - 0.5) * scale)), cut = document.createElement('canvas');
    cut.width = Math.min(clean.width - x, Math.ceil((b.x1 - b.x0 + 1) * scale)); cut.height = Math.min(clean.height - y, Math.ceil((b.y1 - b.y0 + 1) * scale));
    cut.getContext('2d').drawImage(original, x, y, cut.width, cut.height, 0, 0, cut.width, cut.height);
    // Words that are written as text leave the picture; coloured ink over them, such as a signature, stays.
    const inside = words.filter(p => p.color === '000000' && p.x1 > b.x0 && p.x0 < b.x1 && p.y > b.y0 && p.y - p.size * 0.8 < b.y1);
    {
      const c = cut.getContext('2d'), image = c.getImageData(0, 0, cut.width, cut.height), { data } = image;
      for (const p of inside) {
        const top = Math.max(0, Math.floor(Math.min(p.y - p.size * 0.95, p.top - 0.8) * scale) - y), bottom = Math.min(cut.height, Math.ceil(Math.max(p.y + p.size * 0.34, p.bottom + 0.8) * scale) - y);
        for (let r = top; r < bottom; r++) for (let k = Math.max(0, Math.floor((p.x0 - 1.2) * scale) - x); k < Math.min(cut.width, Math.ceil((p.x1 + 1.2) * scale) - x); k++) {
          const i = (r * cut.width + k) * 4;
          if (Math.max(data[i], data[i + 1], data[i + 2]) - Math.min(data[i], data[i + 1], data[i + 2]) < 34) data[i] = data[i + 1] = data[i + 2] = 255;
        }
      }
      for (let i = 0; i < data.length; i += 4) if (data[i] > 234 && data[i + 1] > 234 && data[i + 2] > 234) { data[i] = data[i + 1] = data[i + 2] = 255; data[i + 3] = 1; } // almost clear, not fully: fully clear dots turn black and leave a dark edge
      // the paper is see-through, so words and colours behind it show
      c.putImageData(image, 0, 0);
    }
    const box = { x0: x / scale, y0: y / scale, x1: (x + cut.width) / scale, y1: (y + cut.height) / scale };
    const blob = await new Promise(resolve => cut.toBlob(resolve, 'image/png'));
    cut.width = cut.height = 0;
    if (blob) out.push({ type: 'image', ...box, bytes: new Uint8Array(await blob.arrayBuffer()), mime: 'image/png' });
  }
  return out;
}

/** Thickness of the strokes and the colour of each word, taken from the page picture. */
export function lookAt(clean, original, scale, pieces) {
  const context = clean.getContext('2d', { willReadFrequently: true }), real = original.getContext('2d', { willReadFrequently: true });
  for (const p of pieces) {
    const x = Math.max(0, Math.floor(p.x0 * scale) - 1), y = Math.max(0, Math.floor((p.y - p.size * 0.8) * scale)), w = Math.min(clean.width - x, Math.ceil((p.x1 - p.x0) * scale) + 2), h = Math.max(2, Math.ceil(p.size * 0.8 * scale));
    if (w < 2 || y + h > clean.height) continue;
    const { data } = context.getImageData(x, y, w, h), color = real.getImageData(x, y, w, h).data, runs = [], sum = [0, 0, 0];
    let n = 0;
    for (let r = 0; r < h; r++) {
      let run = 0;
      for (let c = 0; c <= w; c++) {
        const i = (r * w + c) * 4, v = c < w ? greyOf(data, i) : 255;
        if (v < 200) run += (255 - v) / 255; else if (run) { if (run > 0.5) runs.push(run); run = 0; } // half-dark edges count for their part
        if (v < 150) { for (let k = 0; k < 3; k++) sum[k] += color[i + k]; n++; }
      }
    }
    runs.sort((a, b) => a - b);
    if (runs.length > 5) p.stem = runs[runs.length >> 1] / scale / p.size;
    if (n > 12) { const c = sum.map(v => v / n); if (Math.max(...c) - Math.min(...c) > 38) p.color = hex(c.map(v => v * 0.9)); }
  }
}

/** Letter style, size and bold of the lines, from the widths of their words. */
export function styleLines(pieces) {
  const lines = new Map();
  for (const p of pieces) { if (!lines.has(p.line)) lines.set(p.line, []); lines.get(p.line).push(p); }
  const stems = pieces.filter(p => p.stem && p.str.length > 1).map(p => p.stem).sort((a, b) => a - b);
  if (!stems.length) return;
  const thin = stems[Math.floor(stems.length * 0.3)];
  for (const list of lines.values()) {
    const own = list.filter(p => p.stem).map(p => p.stem).sort((a, b) => a - b), all = own.length > 0 && own[own.length >> 1] > thin * 1.28;
    for (const p of list) p.bold = p.str.length > 2 && p.stem ? p.stem > thin * (all ? 1.05 : 1.42) : all;
  }
  const families = ['Arial', 'Times New Roman', 'Calibri', 'Tahoma', 'Verdana'], total = {}, fits = [];
  for (const list of lines.values()) {
    const words = list.filter(p => p.str.length > 2 && p.sure > 70), fit = {};
    for (const family of families) {
      const wide = words.map(p => widthIn((family === 'Tahoma' ? 'Verdana' : family) + (p.bold ? '/b' : ''), p.str) * (family === 'Tahoma' ? 0.86 : 1)); // Tahoma is a narrow Verdana
      let a = 0, b = 0, off = 0;
      words.forEach((p, i) => { a += (p.x1 - p.x0) * wide[i]; b += wide[i] * wide[i]; });
      const size = a / (b || 1);
      words.forEach((p, i) => { off += Math.abs(p.x1 - p.x0 - size * wide[i]) / size; });
      // The height of the letters has a say too.
      off = off / (words.length || 1) + 0.6 * Math.abs(Math.log((size || 1) / list[0].size));
      fit[family] = { size, off };
      if (words.length > 1) total[family] = (total[family] || 0) + off * words.length;
    }
    fits.push([list, fit, words]);
  }
  const usual = families.reduce((a, b) => (total[b] ?? Infinity) < (total[a] ?? Infinity) ? b : a);
  for (const [list, fit, words] of fits) {
    const own = families.reduce((a, b) => fit[b].off < fit[a].off ? b : a);
    let family = words.length > 1 && fit[own].off < (words.length > 3 ? 0.75 : 0.5) * fit[usual].off ? own : usual;
    if (family === 'Tahoma') family = 'Arial'; // nearly the same widths, and every computer has it
    const letters = words.reduce((n, p) => n + p.str.length, 0), wide = fit[family].size;
    for (const p of list) {
      p.family = family;
      if (letters >= 4 && wide > 3) p.size = Math.round((letters >= 9 || Math.abs(wide / p.size - 1) > 0.15 ? wide : (wide + p.size) / 2) * 2) / 2;
    }
  }
  return total;
}

/** "TAXINVOICE" gets its space back: one gap between the letters is much wider than all the others. */
export function spaced(canvas, scale, p) {
  if (!/^\p{L}{6,}$/u.test(p.str) || /\p{Ll}\p{Lu}/u.test(p.str)) return p.str;
  const x = Math.max(0, Math.floor(p.x0 * scale)), y = Math.max(0, Math.floor((p.y - p.size * 0.75) * scale)), w = Math.min(canvas.width - x, Math.ceil((p.x1 - p.x0) * scale)), h = Math.min(canvas.height - y, Math.ceil(p.size * 0.75 * scale));
  if (w < 8 || h < 4) return p.str;
  const { data } = canvas.getContext('2d', { willReadFrequently: true }).getImageData(x, y, w, h), gaps = [];
  let from = -1, seen = false;
  for (let i = 0; i < w; i++) {
    let ink = false;
    for (let j = 0; j < h && !ink; j++) ink = data[(j * w + i) * 4 + 1] < 140;
    if (!ink && from < 0) from = i;
    if (ink) { if (from >= 0 && seen) gaps.push([i - from, (i + from) / 2]); from = -1; seen = true; }
  }
  gaps.sort((a, b) => b[0] - a[0]);
  if (!gaps.length || gaps[0][0] < 0.17 * p.size * scale || gaps[1] && gaps[0][0] < 1.9 * gaps[1][0]) return p.str;
  const at = Math.round(gaps[0][1] / w * p.str.length);
  return at > 1 && at < p.str.length - 1 ? p.str.slice(0, at) + ' ' + p.str.slice(at) : p.str;
}
