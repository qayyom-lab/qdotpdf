// Finds editable lines of text on a PDF page and samples their colours so they can be covered and replaced.
import { hasRtl, readingOrder } from './text-layout.js?v=stage-1-51';
const DESCENT = 0.22;
const descentOf = run => hasRtl(run.text) ? 0.36 : DESCENT; // Stage 1.51: Arabic letters reach lower
const BROKEN = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFD]/;
const ASCENT = 0.92;

// Stage 1.44: the PDF's real font name (for example "ABCDEF+Calibri-Bold") is matched to the closest
// bundled family, so replaced text looks like the original. Bold and italic are kept separately.
const FAMILY_MATCH = [
  [/calibri|carlito/, 'Carlito'],
  [/cambria|caladea/, 'Caladea'],
  [/couriernew|courier|cousine|liberationmono/, 'Courier'],
  [/timesnewroman|times|tinos|liberationserif/, 'Times'],
  [/arial|helvetica|liberationsans|arimo|nimbussans/, 'Helvetica'],
  [/verdana|tahoma|dejavusans|bitstreamvera|geneva/, 'DejaVu Sans'],
  [/segoeui|segoe|opensans/, 'Open Sans'],
  [/sourcesans/, 'Source Sans 3'],
  [/notosans/, 'Noto Sans'],
  [/notoserif/, 'Noto Serif'],
  [/georgia|ptserif/, 'PT Serif'],
  [/palatino|bookantiqua|garamond|minion|bookman/, 'Times'],
  [/roboto/, 'Roboto'],
  [/^inter/, 'Inter'],
  [/montserrat|centurygothic|gothamrounded|gotham/, 'Montserrat'],
  [/lato/, 'Lato'],
  [/firasans/, 'Fira Sans'],
  [/poppins/, 'Poppins'],
  [/nunito/, 'Nunito'],
  [/raleway/, 'Raleway'],
  [/merriweather/, 'Merriweather'],
  [/oswald|bebas|impact/, 'Oswald'],
  [/playfair|didot|bodoni/, 'Playfair Display']
];
function matchFamily(real) {
  const key = String(real || '').replace(/^[A-Z]{6}\+/, '').toLowerCase().replace(/[^a-z]/g, '');
  if (!key) return '';
  for (const [pattern, family] of FAMILY_MATCH) if (pattern.test(key)) return family;
  return '';
}

function fontInfo(page, styles, fontName) {
  let real = '';
  let loaded;
  try {
    if (page.commonObjs.has(fontName)) {
      loaded = page.commonObjs.get(fontName);
      real = loaded?.name || '';
    }
  } catch { /* the font object is not ready yet */ }
  const css = String(styles[fontName]?.fontFamily || '').toLowerCase();
  const label = (real + ' ' + css).toLowerCase();
  const serifCss = /(^|[^-])\bserif\b/.test(css.replace('sans-serif', ''));
  const family = matchFamily(real) || (/courier|mono|consol|typewriter/.test(label) || css.includes('monospace') ? 'Courier'
    : /times|georgia|garamond|minion|palatino|cambria|bookman|roman/.test(real.toLowerCase()) || serifCss ? 'Times'
      : 'Helvetica');
  const bold = Boolean(loaded?.bold) || /bold|black|heavy|demi|semi/.test(label);
  const italic = Boolean(loaded?.italic) || /italic|oblique/.test(label);
  return { family, style: bold && italic ? 'boldItalic' : bold ? 'bold' : italic ? 'italic' : 'regular', real };
}

/** Lines of horizontal text as the reader sees them, grouped into separate cells when there is a wide gap. */
export async function readRuns(source, index, rotation) {
  const page = await source.pdf.getPage(index + 1);
  const { items, styles } = await page.getTextContent();
  const radians = rotation * Math.PI / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const parts = [];
  for (const item of items) {
    if (!item.str || item.str.length === 0) continue;
    const [a, b, c, d, e, f] = item.transform;
    const size = Math.hypot(c, d);
    if (size < 1 || item.width <= 0) continue;
    let angle = Math.atan2(b, a) * 180 / Math.PI - rotation;
    angle = ((angle + 540) % 360) - 180;
    if (Math.abs(angle) > 3) continue;
    // Stage 1.36: some PDFs (often Excel exports) pad cells with long runs of blank spaces, sometimes up to
    // the page edge. Blank pieces are left out and padding is trimmed, so a line's box covers only its words.
    // Stage 1.51: many PDFs store ready-joined Arabic shapes; they become ordinary letters, so they can be edited.
    item.str = item.str.replace(/[\uFB50-\uFDFF\uFE70-\uFEFC]+/g, shapes => shapes.normalize('NFKC'));
    const trimmed = item.str.trim();
    if (!trimmed) continue;
    const lead = item.str.length - item.str.trimStart().length;
    const trail = item.str.length - item.str.trimEnd().length;
    const space = Math.min(0.3 * size, item.width / item.str.length);
    const width = Math.max(item.width / item.str.length, item.width - (lead + trail) * space);
    const u = e * cos + f * sin + Math.min(lead * space, item.width - width);
    parts.push({
      str: trimmed, size, width, fontName: item.fontName,
      u, v: -e * sin + f * cos
    });
  }
  // Never let a line reach past the edge of the page.
  const [vx0, vy0, vx1, vy1] = page.view;
  const pageEnd = Math.max(...[[vx0, vy0], [vx1, vy0], [vx0, vy1], [vx1, vy1]].map(([x, y]) => x * cos + y * sin));
  parts.sort((p, q) => q.v - p.v || p.u - q.u);
  const lines = [];
  for (const part of parts) {
    const line = lines.find(entry => Math.abs(entry.v - part.v) < 0.3 * Math.max(entry.size, part.size));
    if (line) line.parts.push(part);
    else lines.push({ v: part.v, size: part.size, parts: [part] });
  }
  const runs = [];
  for (const line of lines) {
    line.parts.sort((p, q) => p.u - q.u);
    let current;
    const flush = () => {
      if (current?.parts.length > 1 && hasRtl(current.str)) {
        // Stage 1.51: a line with Arabic is read from the right; the pieces were collected from the left.
        const order = readingOrder(current.parts, item => item.str);
        current.str = order.map((item, i) => {
          const next = order[i + 1];
          if (!next) return item.str;
          const [a, b] = item.u < next.u ? [item, next] : [next, item];
          return item.str + (b.u - a.u - a.width > 0.12 * b.size && !/\s$/.test(item.str) && !/^\s/.test(next.str) ? ' ' : '');
        }).join('');
      }
      if (current && current.str.trim()) runs.push(current);
      current = undefined;
    };
    for (const part of line.parts) {
      const gap = current ? part.u - (current.u + current.width) : 0;
      // Stage 1.44: in a line with broken stored letters, a missing letter leaves a wider gap; keep the line whole.
      const broken = current && (BROKEN.test(current.str) || BROKEN.test(part.str));
      if (current && (gap > (broken ? 1.8 : 0.8) * Math.max(current.size, part.size) || gap < -current.size)) flush();
      if (!current) {
        current = { ...part, v: line.v, best: part.str.trim().length, parts: [part] };
        continue;
      }
      if (gap > 0.12 * part.size && !current.str.endsWith(' ') && !part.str.startsWith(' ')) current.str += ' ';
      current.str += part.str;
      current.parts.push(part);
      current.width = Math.max(current.width, part.u + part.width - current.u);
      if (part.size > current.size) current.size = part.size;
      if (part.str.trim().length > current.best) {
        current.best = part.str.trim().length;
        current.fontName = part.fontName;
      }
    }
    flush();
  }
  return runs.map(run => {
    if (run.u + run.width > pageEnd) run.width = Math.max(run.size * 0.5, pageEnd - run.u);
    const x = run.u * cos - run.v * sin;
    const y = run.u * sin + run.v * cos;
    const font = fontInfo(page, styles, run.fontName);
    return {
      key: index + ':' + x.toFixed(1) + ':' + y.toFixed(1) + ':' + run.str,
      // Stage 1.44: broken stored letters are flagged; the shown text drops the hidden codes.
      broken: BROKEN.test(run.str),
      text: run.str.replace(new RegExp(BROKEN.source, 'g'), '').replace(/\s+/g, ' ').replace(/^\s+|\s+$/g, ''), x, y, width: run.width, size: run.size, rotation,
      family: font.family, style: font.style, fontLabel: font.real
    };
  });
}

/** Corners of the area the text occupies, in PDF points. */
export function runCorners(run, pad = 1) {
  const radians = run.rotation * Math.PI / 180;
  const along = [Math.cos(radians), Math.sin(radians)];
  const up = [-Math.sin(radians), Math.cos(radians)];
  const at = (u, v) => [run.x + along[0] * u + up[0] * v, run.y + along[1] * u + up[1] * v];
  return [at(-pad, -descentOf(run) * run.size), at(run.width + pad, -descentOf(run) * run.size),
    at(run.width + pad, ASCENT * run.size), at(-pad, ASCENT * run.size)];
}
/** The cover rectangle that hides the original text, in the text's own rotated frame. */
export function coverFor(run, pad = 1) {
  const radians = run.rotation * Math.PI / 180;
  const [x, y] = runCorners(run, pad)[0];
  return { x, y, width: run.width + 2 * pad, height: (ASCENT + descentOf(run)) * run.size, rotation: run.rotation, radians };
}

/** Screen box of a run in viewport pixels. */
export function runBox(run, viewport, pad = 1) {
  const points = runCorners(run, pad).map(([x, y]) => viewport.convertToViewportPoint(x, y));
  const xs = points.map(point => point[0]);
  const ys = points.map(point => point[1]);
  return { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) };
}

const median = values => values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
/** Background and ink colours (0–1 rgb) around and inside the original text. */
export function sampleColors(canvas, viewport, run) {
  const box = runBox(run, viewport, 0);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  const x0 = Math.max(0, Math.floor(box.left) - 3);
  const y0 = Math.max(0, Math.floor(box.top) - 3);
  const x1 = Math.min(canvas.width, Math.ceil(box.right) + 3);
  const y1 = Math.min(canvas.height, Math.ceil(box.bottom) + 3);
  const width = x1 - x0;
  const height = y1 - y0;
  if (width < 2 || height < 2) return { bg: [1, 1, 1], ink: [0, 0, 0] };
  const { data } = context.getImageData(x0, y0, width, height);
  const ring = [[], [], []];
  const inner = [];
  const innerLeft = box.left - x0, innerRight = box.right - x0, innerTop = box.top - y0, innerBottom = box.bottom - y0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const inside = x >= innerLeft && x < innerRight && y >= innerTop && y < innerBottom;
      if (inside) inner.push([data[i], data[i + 1], data[i + 2]]);
      else for (let channel = 0; channel < 3; channel++) ring[channel].push(data[i + channel]);
    }
  }
  const bg = ring[0].length ? ring.map(median) : [255, 255, 255];
  const distance = pixel => Math.abs(pixel[0] - bg[0]) + Math.abs(pixel[1] - bg[1]) + Math.abs(pixel[2] - bg[2]);
  const far = inner.map(pixel => [distance(pixel), pixel]).filter(([d]) => d > 120).sort((p, q) => q[0] - p[0]);
  let ink;
  if (far.length) {
    const top = far.slice(0, Math.max(1, Math.ceil(far.length * 0.12)));
    ink = [0, 1, 2].map(channel => top.reduce((sum, [, pixel]) => sum + pixel[channel], 0) / top.length);
  } else {
    ink = (bg[0] + bg[1] + bg[2]) / 3 > 140 ? [0, 0, 0] : [255, 255, 255];
  }
  return { bg: bg.map(value => value / 255), ink: ink.map(value => Math.round(value) / 255) };
}
