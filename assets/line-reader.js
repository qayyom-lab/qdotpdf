// Stage 1.44: some PDFs (often made by PDF24 / Ghostscript) look right but store the wrong letters,
// so the text read from the file comes out as gaps and boxes. For such a line, Edit PDF reads the
// words from the page picture instead, with the same local OCR engine as OCR PDF. Nothing is uploaded.
import { runCorners } from './text-runs.js?v=stage-1-60-edit';

const vendorOcr = new URL('./vendor/ocr/', import.meta.url);
let engine;

function loadScript() {
  if (globalThis.Tesseract) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = new URL('tesseract.min.js', vendorOcr).href;
    script.onload = () => resolve();
    script.onerror = () => { script.remove(); reject(Error('The local OCR engine could not load.')); };
    document.head.append(script);
  });
}
function getWorker() {
  if (!engine) {
    engine = (async () => {
      await loadScript();
      if (!globalThis.Tesseract || typeof WebAssembly === 'undefined') throw Error('OCR is not available in this browser.');
      const asset = name => new URL(name, vendorOcr).href;
      const worker = await Tesseract.createWorker('eng', Tesseract.OEM.LSTM_ONLY, {
        workerPath: asset('worker.min.js'), corePath: vendorOcr.href, langPath: vendorOcr.href.replace(/\/$/, ''),
        legacyCore: false, legacyLang: false, workerBlobURL: false, cacheMethod: 'none'
      });
      await worker.setParameters({ tessedit_pageseg_mode: Tesseract.PSM.SINGLE_LINE, user_defined_dpi: '300', preserve_interword_spaces: '1' });
      return worker;
    })().catch(error => { engine = undefined; throw error; });
  }
  return engine;
}
const withLimit = (promise, ms) => Promise.race([promise,
  new Promise((_, reject) => setTimeout(() => reject(Error('Reading the line took too long.')), ms))]);

/** Letters a PDF stores as hidden control codes (or not at all) make a line untrustworthy. */
export const looksBroken = text => /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFD]/.test(text);

/** Reads one line of text from the page picture. Returns '' when nothing readable is found. */
export async function readLineFromPage(pdfPage, run, rotation = 0) {
  // Draw the line large (about 300 dpi for 11 pt text) so the letters are clear.
  const scale = Math.min(8, Math.max(2.5, 40 / Math.max(4, run.size)));
  const viewport = pdfPage.getViewport({ scale, rotation });
  const points = runCorners(run, run.size * 0.35).map(([x, y]) => viewport.convertToViewportPoint(x, y));
  const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
  const left = Math.max(0, Math.floor(Math.min(...xs))), top = Math.max(0, Math.floor(Math.min(...ys)));
  const width = Math.min(Math.ceil(viewport.width) - left, Math.ceil(Math.max(...xs)) - left);
  const height = Math.min(Math.ceil(viewport.height) - top, Math.ceil(Math.max(...ys)) - top);
  if (width < 4 || height < 4 || width * height > 30e6) return '';
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff'; context.fillRect(0, 0, width, height);
  await pdfPage.render({ canvasContext: context, viewport, transform: [1, 0, 0, 1, -left, -top], annotationMode: 0 }).promise;
  const worker = await withLimit(getWorker(), 50000);
  const { data } = await withLimit(worker.recognize(canvas), 20000);
  return fixDigits(String(data?.text || '').replace(/\s+/g, ' ').trim());
}
// OCR often reads a capital O as zero inside words ("S0Z0"). A 0 between letters, or at the end of a
// word right after a letter, becomes O (o after small letters). Numbers such as "Rev.01" stay as they are.
function fixDigits(text) {
  return text.replace(/\S+/g, word => {
    if (/[2-9]/.test(word) || (word.match(/[A-Za-z]/g) || []).length < 2) return word;
    const chars = [...word];
    for (let i = 0; i < chars.length; i++) {
      if (chars[i] !== '0') continue;
      let end = i; while (chars[end + 1] === '0') end++;
      const before = chars[i - 1] || '', after = chars[end + 1] || '';
      const letter = c => /[A-Za-z]/.test(c);
      if (letter(before) && (letter(after) || after === '') || (before === '' && letter(after))) {
        const o = /[a-z]/.test(before + after) && !/[A-Z]/.test(before + after) ? 'o' : 'O';
        for (let k = i; k <= end; k++) chars[k] = o;
      }
      i = end;
    }
    return chars.join('');
  });
}
