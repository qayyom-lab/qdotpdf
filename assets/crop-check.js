// Crop PDF: looks at every page once, finds where its content is, and draws all pages together in one light picture.
import { paintPdfPage } from './conversion-refinements.js?v=stage-1-54j';

const WIDTH = 480; // dots across a page: about half a millimetre each on A4

/** Where the content of a page picture is, as shares of the page, or null for an empty page. */
export function contentBox(canvas) {
  const w = canvas.width, h = canvas.height, { data } = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h);
  // The paper is the most common colour along the edges, so a tinted page or a grey scan works too.
  const seen = new Map();
  const count = (x, y) => { const i = (y * w + x) * 4, key = data[i] >> 3 << 10 | data[i + 1] >> 3 << 5 | data[i + 2] >> 3; seen.set(key, (seen.get(key) || 0) + 1); };
  for (let x = 0; x < w; x++) { count(x, 1); count(x, h - 2); }
  for (let y = 0; y < h; y++) { count(1, y); count(w - 2, y); }
  const [key] = [...seen].reduce((a, b) => b[1] > a[1] ? b : a), paper = [(key >> 10) * 8 + 4, (key >> 5 & 31) * 8 + 4, (key & 31) * 8 + 4];
  const inked = new Uint8Array(w * h);
  for (let i = 0, p = 0; p < inked.length; i += 4, p++) if (Math.max(Math.abs(data[i] - paper[0]), Math.abs(data[i + 1] - paper[1]), Math.abs(data[i + 2] - paper[2])) > 28) inked[p] = 1;
  let left = w, top = h, right = -1, bottom = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!inked[y * w + x] || x >= left && x <= right && y >= top && y <= bottom) continue;
    let near = 0; // a lone dot is dust, not content
    for (let b = Math.max(0, y - 1); b <= Math.min(h - 1, y + 1); b++) for (let a = Math.max(0, x - 1); a <= Math.min(w - 1, x + 1); a++) near += inked[b * w + a];
    if (near < 3) continue;
    if (x < left) left = x; if (x > right) right = x; if (y < top) top = y; if (y > bottom) bottom = y;
  }
  return right < 0 ? null : { x: left / w, y: top / h, w: (right + 1 - left) / w, h: (bottom + 1 - top) / h };
}

/** `together` gets the darkest of all pages, `tell` is called after each page. boxes[i] stays undefined until page i + 1 was looked at. */
export function lookAtPages(pdf, together, tell) {
  const boxes = Array(pdf.numPages);
  let stopped = false;
  const all = together.getContext('2d');
  const finished = (async () => {
    const canvas = document.createElement('canvas');
    for (let number = 1; number <= pdf.numPages && !stopped; number++) {
      try {
        await paintPdfPage(pdf, number, canvas, WIDTH, WIDTH * 3);
        if (stopped) break;
        boxes[number - 1] = contentBox(canvas);
        if (number === 1) { together.width = canvas.width; together.height = canvas.height; }
        all.globalCompositeOperation = number === 1 ? 'source-over' : 'darken';
        all.drawImage(canvas, 0, 0, together.width, together.height);
      } catch { if (!stopped) boxes[number - 1] = null; } // a page that can't be drawn does not hold up the others
      if (!stopped) tell(number);
      await new Promise(resolve => setTimeout(resolve));
    }
    canvas.width = canvas.height = 0;
    return !stopped;
  })();
  return { boxes, finished, stop() { stopped = true; } };
}

const SLACK = 0.004; // half a dot of the look is no content
export const cuts = (box, crop) => !!box && (box.x < crop.x - SLACK || box.y < crop.y - SLACK || box.x + box.w > crop.x + crop.w + SLACK || box.y + box.h > crop.y + crop.h + SLACK);
