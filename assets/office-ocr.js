// Stage 1.53: reads scanned pages for PDF to Word and PDF to Excel with the local English OCR engine (no upload).
// It also finds the lines of printed tables in the page picture.
import { skewOf, takeTints, inkBoxes, atEdge, inkPictures, spaced, lookAt, styleLines } from './office-print.js?v=stage-1-61c';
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

export async function startOcr(signal, onLoad) {
  await onLoad?.();
  await loadScript();
  if (!globalThis.Tesseract || typeof WebAssembly === 'undefined') throw Error('This browser cannot read scanned pages.');
  const asset = name => new URL(name, vendorOcr).href;
  let seenSoFar = null;
  const starting = Tesseract.createWorker('eng', Tesseract.OEM.LSTM_ONLY, {
    workerPath: asset('worker.min.js'), corePath: vendorOcr.href, langPath: vendorOcr.href.replace(/\/$/, ''),
    legacyCore: false, legacyLang: false, logger: m => { if (m.status === 'recognizing text') seenSoFar?.(m.progress); }, workerBlobURL: false, cacheMethod: 'none'
  });
  let worker;
  try { worker = await limit(starting, 60000, signal, 'The scan reader did not start.'); }
  catch (error) { starting.then(w => w.terminate(), () => {}); throw error; }
  await worker.setParameters({ tessedit_pageseg_mode: Tesseract.PSM.AUTO, user_defined_dpi: '216', preserve_interword_spaces: '1' });
  return {
    /** `tell(share)` is called with 0 to 1 while the page is read. */
    async read(page, wantPictures, tell = () => {}, wantPaper = false) {
      let told = 0;
      const reached = async share => { if (share > told + 0.02) { told = share; await tell(share); } };
      const unit = page.getViewport({ scale: 1 });
      const scale = Math.min(3.2, 2600 / Math.max(unit.width, unit.height), Math.sqrt(5_000_000 / (unit.width * unit.height)));
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement('canvas'), original = document.createElement('canvas');
      canvas.width = original.width = Math.ceil(viewport.width); canvas.height = original.height = Math.ceil(viewport.height);
      const context = canvas.getContext('2d', { willReadFrequently: true }), real = original.getContext('2d', { willReadFrequently: true });
      try {
        await page.render({ canvasContext: real, viewport, background: '#fff', annotationMode: 0 }).promise;
        // A paper that lay crooked on the scanner is turned straight, so rows and lines meet.
        const turn = skewOf(original);
        context.fillStyle = '#fff'; context.fillRect(0, 0, canvas.width, canvas.height);
        if (Math.abs(turn) > 0.0015) { context.translate(canvas.width / 2, canvas.height / 2); context.rotate(-turn); context.translate(-canvas.width / 2, -canvas.height / 2); }
        context.drawImage(original, 0, 0); context.setTransform(1, 0, 0, 1, 0, 0);
        real.setTransform(1, 0, 0, 1, 0, 0); real.drawImage(canvas, 0, 0);
        const tints = takeTints(canvas, scale), lines = takeLines(canvas, scale);
        // Coloured cells end at a line of the table, also when the line itself is too pale to see.
        for (const t of tints) if (lines.v.filter(v => v.x > t.x0 - 4 && v.x < t.x1 + 4 && v.y0 < t.y1 + 3 && v.y1 > t.y0 - 3).length > 1) for (const y of [t.y0, t.y1]) if (!lines.h.some(l => Math.abs(l.y - y) < 4 && l.x0 < t.x0 + 6 && l.x1 > t.x1 - 6)) lines.h.push({ y, x0: t.x0, x1: t.x1, color: '000000', thick: 0.5 });
        // A page with a printed table is read as loose words, so no column of figures is skipped.
        const table = lines.h.length >= 3 && lines.v.length >= 2;
        await worker.setParameters({ tessedit_pageseg_mode: table ? Tesseract.PSM.SPARSE_TEXT : Tesseract.PSM.AUTO });
        seenSoFar = share => { reached(share * 0.6).catch(() => {}); };
        const { data } = await limit(worker.recognize(canvas, { rotateAuto: false }, { blocks: true }), 150000, signal, 'Reading a scanned page took too long. Try fewer pages.');
        seenSoFar = null;
        await reached(0.6);
        let serial = 0;
        /** The words of one reading, in points. `back` turns the dots of a cut-out into dots of the page picture. */
        const wordsOf = (result, back, least = 25) => {
          const out = [];
          for (const block of result.blocks ?? []) for (const paragraph of block.paragraphs) for (const line of paragraph.lines) {
            const words = line.words.filter(w => w.confidence > least && w.text.trim() && /[\p{L}\p{N}]|^[-–—•*&/:=+%$€£]$/u.test(w.text));
            if (!words.length) continue;
            const trust = words.reduce((n, w) => n + w.confidence * w.text.length, 0) / words.reduce((n, w) => n + w.text.length, 0);
            if (trust < 45 || trust < 72 && !words.some(w => w.confidence > 80 && w.text.length > 2) || trust < 65 && words.filter(w => w.text.length < 4).length > 0.7 * words.length && words.length > 3) continue; // dashes and specks read as letters
            const { baseline: b, rowAttributes: row } = line;
            // Letter size: height of the capitals and tall letters, about 0.72 of the font size.
            const tall = words.filter(w => /[A-Zbdfhklt0-9]/.test(w.text)).map(w => (w.bbox.y1 - w.bbox.y0) / (/[gjpqy,;()Q]/.test(w.text) ? 0.93 : 0.73)).sort((p, q) => p - q);
            let size = (tall.length ? tall[tall.length >> 1] : (row?.rowHeight || line.bbox.y1 - line.bbox.y0)) * back.k / scale;
            // A stray mark can make a line look tall; the width of the words tells the truth.
            const chars = words.reduce((n, w) => n + w.text.length, 0), span = words.reduce((n, w) => n + w.bbox.x1 - w.bbox.x0, 0) * back.k / scale;
            size = Math.max(4.5, Math.round(Math.min(size, span / chars / 0.5 * 1.3) * 2) / 2);
            const slope = b && b.x1 > b.x0 ? (b.y1 - b.y0) / (b.x1 - b.x0) : 0, middle = (line.bbox.x0 + line.bbox.x1) / 2;
            const y = ((b ? b.y0 + slope * (middle - b.x0) : line.bbox.y1 - size * scale / back.k * 0.2) * back.k + back.y) / scale;
            serial++;
            for (const w of words) {
              const str = w.text.trim().replace(/^[|[\]]+(?=[\p{L}\p{N}])|(?<=[\p{L}\p{N}])[|\]]+$/gu, ''); // table lines read as signs
              out.push({ str, size, x0: (w.bbox.x0 * back.k + back.x) / scale, x1: (w.bbox.x1 * back.k + back.x) / scale, y, top: (w.bbox.y0 * back.k + back.y) / scale, bottom: (w.bbox.y1 * back.k + back.y) / scale, family: 'Arial', bold: false, italic: false, color: '000000', sure: w.confidence, trust, line: serial });
              const cut = str.search(/(?<=\p{L}{2}:?)[{|}[\]](?=\p{L}{2})/u);
              if (cut > 0) { // an upright line read as a letter: two words
                const p = out.at(-1), x = p.x0 + (p.x1 - p.x0) * cut / str.length;
                out.push({ ...p, str: str.slice(cut + 1), x0: x + 1.5 }); p.str = str.slice(0, cut); p.x1 = x - 1;
              }
            }
          }
          return out;
        };
        const pieces = wordsOf(data, { k: 1, x: 0, y: 0 });
        const usualOf = () => { const sizes = pieces.map(p => p.size).sort((p, q) => p - q); return sizes[sizes.length >> 1] || 10; };
        let usual = usualOf();
        /** Reads one small part of the page again, enlarged and alone. */
        const again = async (from, box, mode, more) => {
          const x = Math.max(0, Math.floor(box.x0 * scale)), y = Math.max(0, Math.floor(box.y0 * scale)), w = Math.min(canvas.width - x, Math.ceil((box.x1 - box.x0) * scale)), h = Math.min(canvas.height - y, Math.ceil((box.y1 - box.y0) * scale)), pad = 24;
          const cut = document.createElement('canvas');
          cut.width = Math.ceil(w * more) + pad * 2; cut.height = Math.ceil(h * more) + pad * 2;
          const c = cut.getContext('2d');
          c.fillStyle = '#fff'; c.fillRect(0, 0, cut.width, cut.height); c.imageSmoothingQuality = 'high'; c.drawImage(from, x, y, w, h, pad, pad, w * more, h * more);
          await worker.setParameters({ tessedit_pageseg_mode: mode });
          const { data } = await limit(worker.recognize(cut, { rotateAuto: false }, { blocks: true }), 30000, signal, 'Reading a scanned page took too long. Try fewer pages.');
          cut.width = cut.height = 0;
          return wordsOf(data, { k: 1 / more, x: x - pad / more, y: y - pad / more }, 45);
        };
        if (pieces.filter(p => p.sure > 80).length > 5) {
          // Unsure words get a second look.
          const unsure = pieces.filter(p => p.sure < 87 && p.str.length > 1).slice(0, 40);
          for (const [k, p] of unsure.entries()) {
            await reached(0.6 + 0.15 * k / unsure.length);
            const [better, ...rest] = await again(canvas, { x0: p.x0 - 1.5, x1: p.x1 + 1.5, y0: p.y - p.size * 1.05, y1: p.y + p.size * 0.4 }, Tesseract.PSM.SINGLE_WORD, 1.7);
            if (better && !rest.length && better.sure > p.sure + 4 && Math.abs(better.str.length - p.str.length) < 3) { p.str = better.str; p.sure = better.sure; p.trust = Math.max(p.trust, better.sure); }
          }
          // Ink without words: short numbers, single words and lines the first reading passed over.
          const left = document.createElement('canvas');
          left.width = canvas.width; left.height = canvas.height;
          const lc = left.getContext('2d', { willReadFrequently: true });
          lc.drawImage(canvas, 0, 0); lc.fillStyle = '#fff';
          for (const p of pieces) lc.fillRect((p.x0 - 0.8) * scale, (p.y - p.size * 0.9) * scale, (p.x1 - p.x0 + 1.6) * scale, p.size * 1.2 * scale);
          const spots = inkBoxes(left, scale, [], [Math.max(3, usual * 0.55), 0.5]).filter(b => b.ink > 1.5 && b.y1 - b.y0 > usual * 0.4 && b.y1 - b.y0 < usual * 2.2 && !atEdge(b, unit.width, unit.height)).sort((a, b) => a.y0 - b.y0).slice(0, 70);
          for (const [k, b] of spots.entries()) {
            await reached(0.75 + 0.2 * k / spots.length);
            const small = b.x1 - b.x0 < usual * 1.4;
            // A lost first or last letter: the word is read again together with it.
            const word = small && pieces.find(p => p.str.length > 1 && b.y1 > p.y - p.size * 0.5 && b.y0 < p.y - p.size * 0.2 && (Math.abs(p.x0 - b.x1) < p.size * 0.22 || Math.abs(b.x0 - p.x1) < p.size * 0.22));
            if (word) {
              const box = { x0: Math.min(word.x0, b.x0), x1: Math.max(word.x1, b.x1) };
              const [whole, ...rest] = await again(canvas, { x0: box.x0 - 1.5, x1: box.x1 + 1.5, y0: word.y - word.size * 1.05, y1: word.y + word.size * 0.4 }, Tesseract.PSM.SINGLE_WORD, 1.7);
              if (whole && !rest.length && whole.sure > 70 && whole.str.length > word.str.length && whole.str.length < word.str.length + 3 && whole.str.toLowerCase().includes(word.str.toLowerCase())) { word.str = whole.str; word.x0 = box.x0; word.x1 = box.x1; word.sure = Math.max(word.sure, whole.sure); word.top = Math.min(word.top, b.y0); word.bottom = Math.max(word.bottom, b.y1); continue; }
            }
            let good;
            for (const more of small ? [1.7] : [1.7, 1.2, 2.4]) {
              const found = await again(left, { x0: b.x0 - 1.5, x1: b.x1 + 1.5, y0: b.y0 - 2, y1: b.y1 + 2 }, small ? Tesseract.PSM.SINGLE_CHAR : Tesseract.PSM.SINGLE_LINE, more);
              good = found.filter(w => w.sure > 62 && /[\p{L}\p{N}]/u.test(w.str));
              if (good.length && good.reduce((n, w) => n + w.sure * w.str.length, 0) / good.reduce((n, w) => n + w.str.length, 0) >= 74 && good.length >= found.length * 0.6) break;
              good = null;
            }
            if (!good) continue;
            const single = good.length === 1 && good[0].str.length < 3;
            if (single && (!/^(\d+|[A-Z]{2})$/.test(good[0].str) || good[0].sure < 80)) continue;
            // What was read before stays; a leftover between two words is no reason to read them twice.
            if (good.some(w => pieces.some(p => Math.abs(p.y - w.y) < 0.6 * p.size && Math.min(p.x1, w.x1) - Math.max(p.x0, w.x0) > 0.25 * Math.min(p.x1 - p.x0, w.x1 - w.x0)))) continue;
            for (const w of good) if (single || w.size > usual * 1.6) w.size = usual;
            pieces.push(...good);
          }
          left.width = left.height = 0;
        }
        lookAt(canvas, original, scale, pieces);
        for (let i = pieces.length; i--;) if (!pieces[i].stem && /^[^\d•:%–—-]$/.test(pieces[i].str)) pieces.splice(i, 1); // hardly any ink
        for (const p of pieces) p.str = spaced(canvas, scale, p);
        styleLines(pieces);
        // Scanned lines of the same print differ by a hair; give them one size.
        usual = usualOf();
        // Huge odd letters are parts of a logo, not words.
        for (let i = pieces.length; i--;) if (pieces[i].size > 2.5 * usual && (pieces[i].str.length < 4 || pieces[i].sure < 85)) pieces.splice(i, 1);
        const groups = [];
        for (const p of [...pieces].sort((a, b) => a.size - b.size)) { const g = groups.at(-1); if (g && p.size - g[0].size <= 0.13 * g[0].size) g.push(p); else groups.push([p]); }
        for (const g of groups) { const { size } = g[g.length >> 1]; for (const p of g) p.size = size; }
        // Letters as tall as their "bar" are a logo, not words on a bar.
        lines.bands = lines.bands.filter(b => {
          const own = pieces.filter(p => p.x0 > b.x0 - 4 && p.x1 < b.x1 + 4 && p.y > b.y0 && p.y - p.size * 0.4 < b.y1);
          if (!own.length || own.some(p => p.size * 0.72 < 0.8 * (b.y1 - b.y0))) return true;
          for (const p of own) pieces.splice(pieces.indexOf(p), 1);
          return false;
        });
        for (const p of pieces) if (lines.bands.some(b => p.x0 > b.x0 - 2 && p.x1 < b.x1 + 2 && p.y > b.y0 && p.y - p.size * 0.4 < b.y1)) p.color = 'FFFFFF';
        // A small dot before a line is a bullet.
        for (const d of inkBoxes(canvas, scale, pieces, [1, 1]).filter(b => b.x1 - b.x0 < usual * 0.6 && b.y1 - b.y0 < usual * 0.6 && b.ink > 0.6)) {
          const y = (d.y0 + d.y1) / 2, owner = pieces.filter(p => p.x0 > d.x1 && p.x0 - d.x1 < 14 && y < p.y - p.size * 0.1 && y > p.y - p.size * 0.6).sort((a, b) => a.x0 - b.x0)[0];
          if (owner && !pieces.some(p => p.line === owner.line && p.x0 < d.x0)) pieces.push({ ...owner, str: '•', x0: d.x0, x1: d.x1 });
        }
        for (const p of pieces) if (p.str === '*' && p.sure < 60) p.str = '•';
        // A bar that seems to begin only after its words is as wide as the bars above and below it.
        for (const t of tints) {
          const twin = tints.filter(o => o !== t && Math.abs(o.x1 - t.x1) < 5 && o.x0 < t.x0 - 4 && Math.abs((o.y1 - o.y0) - (t.y1 - t.y0)) < 5 && Math.abs(o.y0 - t.y0) < 90).sort((a, b) => b.x0 - a.x0)[0];
          if (twin && pieces.some(p => p.x0 < t.x0 && p.x0 > twin.x0 - 2 && p.y > t.y0 && p.y - p.size * 0.5 < t.y1)) t.x0 = twin.x0;
        }
        const pictures = [];
        if (wantPictures) {
          pictures.push(...await inkPictures(canvas, original, scale, pieces.filter(p => p.sure > 50), unit.width, unit.height, lines));
          // Letters guessed inside a logo go away with it.
          for (const b of pictures) for (let i = pieces.length; i--;) {
            const p = pieces[i], x = (p.x0 + p.x1) / 2, y = p.y - p.size * 0.3;
            if ((p.sure < 75 || p.trust < 80 || p.str.length < 4 && p.sure < 92 && !/^\d+$/.test(p.str)) && x > b.x0 && x < b.x1 && y > b.y0 && y < b.y1) pieces.splice(i, 1);
          }
        }
        // A dark block without words that touches a picture is a piece of that logo.
        lines.bands = lines.bands.filter(b => pieces.some(p => p.x0 > b.x0 - 2 && p.x1 < b.x1 + 2 && p.y > b.y0 && p.y - p.size * 0.4 < b.y1) || !pictures.some(i => i.x0 < b.x1 + 6 && i.x1 > b.x0 - 6 && i.y0 < b.y1 + 6 && i.y1 > b.y0 - 6));
        for (const p of pieces) { delete p.line; delete p.stem; }
        // Straight strokes inside a logo or stamp are part of that picture, not lines of a table.
        const drawn = (x0, x1, y0, y1) => pictures.some(i => Math.max(0, Math.min(x1, i.x1 - 2) - Math.max(x0, i.x0 + 2)) * Math.max(0, Math.min(y1, i.y1 - 2) - Math.max(y0, i.y0 + 2)) > 0.7 * (x1 - x0) * (y1 - y0));
        lines.h = lines.h.filter(l => !drawn(l.x0, l.x1, l.y - 0.1, l.y + 0.1)); lines.v = lines.v.filter(l => !drawn(l.x - 0.1, l.x + 0.1, l.y0, l.y1));
        let paper; // slides can keep the straightened page itself, with the words that were read taken off it
        if (wantPaper) { paper = document.createElement('canvas'); paper.width = original.width; paper.height = original.height; paper.getContext('2d', { willReadFrequently: true }).drawImage(original, 0, 0); }
        return { pieces, pictures, ...lines, bands: [...tints, ...lines.bands], paper };
      } finally { canvas.width = canvas.height = original.width = original.height = 0; }
    },
    async stop() { await worker.terminate().catch(() => {}); }
  };
}
