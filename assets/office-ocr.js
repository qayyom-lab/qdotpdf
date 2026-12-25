// Stage 1.53: reads scanned pages for PDF to Word and PDF to Excel with the local English OCR engine (no upload).
// It also finds the lines of printed tables in the page picture.
const vendorOcr = new URL('./vendor/ocr/', import.meta.url);
function loadScript() {
  if (globalThis.Tesseract) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = new URL('tesseract.min.js', vendorOcr).href;
    script.onload = () => resolve();
    script.onerror = () => { script.remove(); reject(Error('The scan reader could not load.')); };
    document.head.append(script);
  });
}
const aborted = () => new DOMException('Canceled.', 'AbortError');
const limit = (promise, ms, signal, message) => new Promise((resolve, reject) => {
  if (signal?.aborted) { reject(aborted()); return; }
  const stop = () => reject(aborted());
  const timer = setTimeout(() => reject(Error(message)), ms);
  signal?.addEventListener('abort', stop, { once: true });
  promise.then(resolve, reject).finally(() => { clearTimeout(timer); signal?.removeEventListener('abort', stop); });
});

/** Light words on a dark bar (table titles) are turned into dark words on light, which the reader needs. */
function invertBands(data, width, height, scale) {
  const wide = Math.round(12 * scale), least = 9 * scale, most = 32 * scale, bands = [];
  const grey = i => data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11;
  for (let x0 = 0; x0 + wide <= width; x0 += wide) {
    let from = -1;
    for (let y = 0; y <= height; y++) {
      let n = 0;
      if (y < height) for (let x = x0; x < x0 + wide; x++) if (grey((y * width + x) * 4) < 160) n++;
      if (n > wide * (from < 0 ? 0.7 : 0.25)) { if (from < 0) from = y; continue; }
      if (from >= 0 && y - from >= least && y - from <= most) {
        const same = bands.find(b => Math.abs(b.y0 - from) < 3 * scale && Math.abs(b.y1 - y) < 3 * scale && x0 - b.x1 <= wide * 4);
        if (same) same.x1 = x0 + wide; else bands.push({ x0, x1: x0 + wide, y0: from, y1: y });
      }
      from = -1;
    }
  }
  const kept = bands.filter(b => b.x1 - b.x0 >= 60 * scale);
  for (const b of [...kept]) {
    // The bar may reach a little further than the last whole step.
    const middle = Math.round(b.y0 + 2 * scale);
    const edge = (x, step) => { let k = x; while (k > 0 && k < width - 1 && Math.abs(k - x) < wide && grey((middle * width + k + step) * 4) < 160) k += step; return k; };
    b.x0 = edge(b.x0, -1); b.x1 = edge(b.x1 - 1, 1) + 1;
    const colors = [[], [], []];
    for (let x = b.x0; x < b.x1; x += 3) { const i = (middle * width + x) * 4; for (let c = 0; c < 3; c++) colors[c].push(data[i + c]); }
    b.color = colors.map(c => c.sort((p, q) => p - q)[c.length >> 1].toString(16).padStart(2, '0')).join('').toUpperCase();
    const base = parseInt(b.color.slice(0, 2), 16) * 0.3 + parseInt(b.color.slice(2, 4), 16) * 0.59 + parseInt(b.color.slice(4), 16) * 0.11;
    if (base > 150) { kept.splice(kept.indexOf(b), 1); continue; } // large letters, not a bar
    for (let y = b.y0; y < b.y1; y++) for (let x = b.x0; x < b.x1; x++) {
      const i = (y * width + x) * 4, v = Math.max(0, 255 - Math.max(0, grey(i) - base) * 255 / Math.max(40, 255 - base));
      data[i] = data[i + 1] = data[i + 2] = v;
    }
  }
  return kept.map(b => ({ x0: b.x0 / scale, x1: b.x1 / scale, y0: b.y0 / scale, y1: b.y1 / scale, color: b.color }));
}
/** Long dark straight lines in the page picture, erased from it so they do not disturb the letters. */
function takeLines(canvas, scale) {
  const { width, height } = canvas, context = canvas.getContext('2d', { willReadFrequently: true });
  const image = context.getImageData(0, 0, width, height), { data } = image;
  const bands = invertBands(data, width, height, scale);
  context.putImageData(image, 0, 0);
  const dark = new Uint8Array(width * height);
  for (let i = 0, j = 0; j < dark.length; i += 4, j++) dark[j] = data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11 < 175 ? 1 : 0;
  const long = Math.round(26 * scale), thick = Math.max(3, Math.round(3 * scale)), slack = Math.max(2, Math.round(scale));
  const scan = (outer, inner, at) => {
    const found = [];
    for (let a = 0; a < outer; a++) {
      let from = -1, miss = 0;
      for (let b = 0; b <= inner; b++) {
        if (b < inner && dark[at(a, b)]) { if (from < 0) from = b; miss = 0; }
        else if (from >= 0 && (++miss > slack || b === inner)) {
          const to = b - miss;
          if (to - from >= long) {
            const near = found.find(f => a - f.a1 <= 2 && from < f.to && to > f.from);
            if (near) { near.a1 = a; near.from = Math.min(near.from, from); near.to = Math.max(near.to, to); } else found.push({ a0: a, a1: a, from, to });
          }
          from = -1; miss = 0;
        }
      }
    }
    return found.filter(f => f.a1 - f.a0 < thick * 2);
  };
  let across = scan(height, width, (a, b) => a * width + b);
  const down = scan(width, height, (a, b) => b * width + a);
  const tall = down.filter(d => across.some(h => (h.a0 + h.a1) / 2 >= d.from - 6 * scale && (h.a0 + h.a1) / 2 <= d.to + 6 * scale && d.a0 >= h.from - 6 * scale && d.a1 <= h.to + 6 * scale));
  // A short stroke that meets no upright line is part of some letters, not a printed line.
  across = across.filter(h => h.to - h.from >= 70 * scale || tall.some(v => (h.a0 + h.a1) / 2 >= v.from - 4 * scale && (h.a0 + h.a1) / 2 <= v.to + 4 * scale && v.a1 >= h.from - 4 * scale && v.a0 <= h.to + 4 * scale));
  const clear = (x0, y0, x1, y1) => { context.fillStyle = '#fff'; context.fillRect(x0, y0, x1 - x0, y1 - y0); };
  for (const h of across) clear(h.from, h.a0 - 1, h.to + 1, h.a1 + 2);
  for (const v of tall) clear(v.a0 - 1, v.from, v.a1 + 2, v.to + 1);
  const h = across.map(l => ({ y: (l.a0 + l.a1 + 1) / 2 / scale, x0: l.from / scale, x1: l.to / scale, color: '000000', thick: 0.5 }));
  const v = tall.map(l => ({ x: (l.a0 + l.a1 + 1) / 2 / scale, y0: l.from / scale, y1: l.to / scale, color: '000000', thick: 0.5 }));
  // The edges of a coloured bar are table lines too, when the bar belongs to a table.
  for (const b of bands) {
    if (!v.some(l => l.x > b.x0 - 3 && l.x < b.x1 + 3 && l.y0 < b.y1 + 4 && l.y1 > b.y0 - 4)) continue;
    for (const y of [b.y0, b.y1]) if (!h.some(l => Math.abs(l.y - y) < 2.5 && l.x0 < b.x0 + 4 && l.x1 > b.x1 - 4)) h.push({ y, x0: b.x0, x1: b.x1, color: '000000', thick: 0.5 });
    for (const x of [b.x0, b.x1]) v.push({ x, y0: b.y0, y1: b.y1, color: '000000', thick: 0.5 });
  }
  return { bands, h, v };
}

/** Logos, stamps and signatures: ink that is neither a word nor a printed line. `words` and the result are in points. */
async function inkPictures(clean, original, scale, words) {
  const step = Math.max(4, Math.round(4 * scale)), W = Math.ceil(clean.width / step), H = Math.ceil(clean.height / step);
  const { data } = clean.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, clean.width, clean.height);
  const ink = new Float32Array(W * H);
  for (let y = 0; y < clean.height; y++) for (let x = 0, i = y * clean.width * 4; x < clean.width; x++, i += 4) {
    const low = Math.min(data[i], data[i + 1], data[i + 2]), high = Math.max(data[i], data[i + 1], data[i + 2]);
    if (low < 150 || low < 215 && high - low > 45) ink[Math.floor(y / step) * W + Math.floor(x / step)] += 1 / (step * step);
  }
  for (const w of words) {
    const x0 = Math.floor((w.x0 - 2) * scale / step), x1 = Math.floor((w.x1 + 2) * scale / step), y0 = Math.floor((w.y - w.size * 0.95) * scale / step), y1 = Math.floor((w.y + w.size * 0.35) * scale / step);
    for (let y = Math.max(0, y0); y <= Math.min(H - 1, y1); y++) for (let x = Math.max(0, x0); x <= Math.min(W - 1, x1); x++) ink[y * W + x] = 0;
  }
  const seen = new Uint8Array(W * H), found = [];
  for (let start = 0; start < seen.length; start++) {
    if (seen[start] || ink[start] < 0.05) continue;
    const box = { x0: W, y0: H, x1: 0, y1: 0, n: 0 }, stack = [start]; seen[start] = 1;
    while (stack.length) {
      const at = stack.pop(), x = at % W, y = (at - x) / W;
      box.x0 = Math.min(box.x0, x); box.x1 = Math.max(box.x1, x + 1); box.y0 = Math.min(box.y0, y); box.y1 = Math.max(box.y1, y + 1); box.n++;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const nx = x + dx, ny = y + dy, next = ny * W + nx;
        if (nx >= 0 && ny >= 0 && nx < W && ny < H && !seen[next] && ink[next] >= 0.05) { seen[next] = 1; stack.push(next); }
      }
    }
    const w = (box.x1 - box.x0) * step / scale, h = (box.y1 - box.y0) * step / scale;
    if (w < 8 || h < 6 || box.n < 4 || w * h > clean.width * clean.height / scale / scale * 0.5) continue;
    if (Math.max(w / h, h / w) > 14) continue; // the shadow at a paper edge
    found.push({ x0: box.x0 * step, y0: box.y0 * step, x1: Math.min(clean.width, box.x1 * step), y1: Math.min(clean.height, box.y1 * step) });
  }
  const out = [];
  for (const b of found.sort((a, b) => (b.x1 - b.x0) * (b.y1 - b.y0) - (a.x1 - a.x0) * (a.y1 - a.y0)).slice(0, 80)) {
    const cut = document.createElement('canvas'); cut.width = b.x1 - b.x0; cut.height = b.y1 - b.y0;
    cut.getContext('2d').drawImage(original, b.x0, b.y0, cut.width, cut.height, 0, 0, cut.width, cut.height);
    const blob = await new Promise(resolve => cut.toBlob(resolve, 'image/png'));
    cut.width = cut.height = 0;
    if (blob) out.push({ type: 'image', x0: b.x0 / scale, y0: b.y0 / scale, x1: b.x1 / scale, y1: b.y1 / scale, bytes: new Uint8Array(await blob.arrayBuffer()), mime: 'image/png' });
  }
  return out;
}

export async function startOcr(signal, onLoad) {
  await onLoad?.();
  await loadScript();
  if (!globalThis.Tesseract || typeof WebAssembly === 'undefined') throw Error('This browser cannot read scanned pages.');
  const asset = name => new URL(name, vendorOcr).href;
  const starting = Tesseract.createWorker('eng', Tesseract.OEM.LSTM_ONLY, {
    workerPath: asset('worker.min.js'), corePath: vendorOcr.href, langPath: vendorOcr.href.replace(/\/$/, ''),
    legacyCore: false, legacyLang: false, workerBlobURL: false, cacheMethod: 'none'
  });
  let worker;
  try { worker = await limit(starting, 60000, signal, 'The scan reader did not start.'); }
  catch (error) { starting.then(w => w.terminate(), () => {}); throw error; }
  await worker.setParameters({ tessedit_pageseg_mode: Tesseract.PSM.AUTO, user_defined_dpi: '216', preserve_interword_spaces: '1' });
  return {
    async read(page, wantPictures) {
      const unit = page.getViewport({ scale: 1 });
      const scale = Math.min(3.2, 2600 / Math.max(unit.width, unit.height), Math.sqrt(5_000_000 / (unit.width * unit.height)));
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
      try {
        await page.render({ canvasContext: canvas.getContext('2d', { willReadFrequently: true }), viewport, background: '#fff', annotationMode: 0 }).promise;
        let original;
        if (wantPictures) { original = document.createElement('canvas'); original.width = canvas.width; original.height = canvas.height; original.getContext('2d').drawImage(canvas, 0, 0); }
        const lines = takeLines(canvas, scale);
        // A page with a printed table is read as one block, so no column of figures is skipped.
        const table = lines.h.length >= 3 && lines.v.length >= 2;
        await worker.setParameters({ tessedit_pageseg_mode: table ? Tesseract.PSM.SPARSE_TEXT : Tesseract.PSM.AUTO });
        const { data } = await limit(worker.recognize(canvas, { rotateAuto: false }, { blocks: true }), 150000, signal, 'Reading a scanned page took too long. Try fewer pages.');
        const pieces = [];
        for (const block of data.blocks ?? []) for (const paragraph of block.paragraphs) for (const line of paragraph.lines) {
          const words = line.words.filter(w => w.confidence > 25 && w.text.trim() && /[\p{L}\p{N}]|^[-–—•&/:=+%$€£*]$/u.test(w.text));
          if (!words.length) continue;
          const trust = words.reduce((n, w) => n + w.confidence * w.text.length, 0) / words.reduce((n, w) => n + w.text.length, 0);
          if (trust < 45 || trust < 65 && words.filter(w => w.text.length < 4).length > 0.7 * words.length && words.length > 3) continue; // dashes and specks read as letters
          const { baseline: b, rowAttributes: row } = line;
          // Letter size: height of the capitals and tall letters, about 0.72 of the font size.
          const tall = words.filter(w => /[A-Zbdfhklt0-9]/.test(w.text)).map(w => {
            const deep = /[gjpqy,;()Q]/.test(w.text);
            return (w.bbox.y1 - w.bbox.y0) / (deep ? 0.93 : 0.73);
          }).sort((p, q) => p - q);
          let size = (tall.length ? tall[tall.length >> 1] : (row?.rowHeight || line.bbox.y1 - line.bbox.y0)) / scale;
          // A stray mark can make a line look tall; the width of the words tells the truth.
          const chars = words.reduce((n, w) => n + w.text.length, 0), span = words.reduce((n, w) => n + w.bbox.x1 - w.bbox.x0, 0) / scale;
          size = Math.max(5, Math.round(Math.min(size, span / chars / 0.5 * 1.3) * 2) / 2);
          const slope = b && b.x1 > b.x0 ? (b.y1 - b.y0) / (b.x1 - b.x0) : 0;
          const middle = (line.bbox.x0 + line.bbox.x1) / 2;
          const y = (b ? b.y0 + slope * (middle - b.x0) : line.bbox.y1 - size * scale * 0.2) / scale;
          for (const w of words) pieces.push({ str: w.text.trim(), size, x0: w.bbox.x0 / scale, x1: w.bbox.x1 / scale, y, family: 'Arial', bold: false, italic: false, color: '000000', sure: w.confidence, trust });
        }
        // Scanned lines of the same print differ by a hair; give them one size.
        const sizes = pieces.map(p => p.size).sort((p, q) => p - q), usual = sizes[sizes.length >> 1];
        // Huge odd letters are parts of a logo, not words.
        for (let i = pieces.length; i--;) if (pieces[i].size > 2.5 * usual && (pieces[i].str.length < 4 || pieces[i].sure < 85)) pieces.splice(i, 1);
        for (const p of pieces) if (Math.abs(p.size - usual) <= 0.18 * usual) p.size = usual;
        for (const p of pieces) if (lines.bands.some(b => p.x0 > b.x0 - 2 && p.x1 < b.x1 + 2 && p.y > b.y0 && p.y - p.size * 0.4 < b.y1)) p.color = 'FFFFFF';
        let pictures = [];
        if (original) {
          pictures = await inkPictures(canvas, original, scale, pieces.filter(p => p.sure > 55 && p.trust > 70));
          original.width = original.height = 0;
          // Letters guessed inside a logo go away with it.
          for (const b of pictures) for (let i = pieces.length; i--;) { const p = pieces[i]; if ((p.sure < 75 || p.trust < 80 || p.str.length < 4 && p.sure < 92) && (p.x0 + p.x1) / 2 > b.x0 && (p.x0 + p.x1) / 2 < b.x1 && p.y - p.size * 0.3 > b.y0 && p.y - p.size * 0.3 < b.y1) pieces.splice(i, 1); }
        }
        return { pieces, pictures, ...lines };
      } finally { canvas.width = canvas.height = 0; }
    },
    async stop() { await worker.terminate().catch(() => {}); }
  };
}
