// Stage 1.47b: finds the pictures already in a PDF page, so Edit PDF can pick them up: move, resize,
// replace, copy, save or delete them. Only upright pictures drawn on the page itself are offered (not ones
// inside shared forms), and a picture that fills most of the page (a scanned page) is left alone.
import * as pdfjs from './vendor/pdf.min.mjs';

const { OPS } = pdfjs;
const multiply = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];

/** Pictures of one page: { objId, left, bottom, right, top } in page space (points, y going up). */
export async function readImages(pdfPage) {
  const list = await pdfPage.getOperatorList();
  const [vx0, vy0, vx1, vy1] = pdfPage.view;
  const pageArea = Math.abs((vx1 - vx0) * (vy1 - vy0));
  let ctm = [1, 0, 0, 1, 0, 0];
  const stack = [];
  let depth = 0;
  const found = [];
  for (let i = 0; i < list.fnArray.length; i++) {
    const fn = list.fnArray[i], args = list.argsArray[i];
    if (fn === OPS.save) stack.push(ctm);
    else if (fn === OPS.restore) ctm = stack.pop() || ctm;
    else if (fn === OPS.transform) ctm = multiply(ctm, args);
    else if (fn === OPS.paintFormXObjectBegin) { depth++; stack.push(ctm); if (Array.isArray(args?.[0])) ctm = multiply(ctm, args[0]); }
    else if (fn === OPS.paintFormXObjectEnd) { depth = Math.max(0, depth - 1); ctm = stack.pop() || ctm; }
    else if (fn === OPS.paintImageXObject && depth === 0 && typeof args?.[0] === 'string') {
      const [a, b, c, d, e, f] = ctm;
      // Upright and not mirrored: the picture's box is exactly where it shows.
      if (Math.abs(b) > 1e-3 || Math.abs(c) > 1e-3 || a <= 0 || d <= 0) continue;
      const box = { objId: args[0], pxWidth: args[1], pxHeight: args[2], left: e, bottom: f, right: e + a, top: f + d };
      const area = a * d;
      if (a < 6 || d < 6 || area > pageArea * 0.85) continue;
      found.push(box);
    }
  }
  return found;
}

/** The picture's own pixels as a PNG file (transparency kept), read from the PDF, not from the screen. */
export async function imagePng(pdfPage, objId) {
  const store = objId.startsWith('g_') ? pdfPage.commonObjs : pdfPage.objs;
  const image = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error('The picture could not be read.')), 8000);
    store.get(objId, value => { clearTimeout(timer); resolve(value); });
  });
  if (!image) throw Error('The picture could not be read.');
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const g = canvas.getContext('2d');
  if (image.bitmap) g.drawImage(image.bitmap, 0, 0);
  else if (image.data) {
    const out = g.createImageData(image.width, image.height);
    const src = image.data, dst = out.data, count = image.width * image.height;
    if (image.kind === 3 || src.length === count * 4) dst.set(src.subarray(0, count * 4));
    else if (image.kind === 2 || src.length === count * 3) {
      for (let p = 0, q = 0; p < count; p++, q += 3) { dst[p * 4] = src[q]; dst[p * 4 + 1] = src[q + 1]; dst[p * 4 + 2] = src[q + 2]; dst[p * 4 + 3] = 255; }
    } else {
      // One bit per pixel, rows padded to whole bytes (1 = white).
      const row = (image.width + 7) >> 3;
      for (let y = 0; y < image.height; y++) for (let x = 0; x < image.width; x++) {
        const on = src[y * row + (x >> 3)] & (128 >> (x & 7));
        const v = on ? 255 : 0, p = (y * image.width + x) * 4;
        dst[p] = dst[p + 1] = dst[p + 2] = v; dst[p + 3] = 255;
      }
    }
    g.putImageData(out, 0, 0);
  } else throw Error('The picture could not be read.');
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw Error('The picture could not be read.');
  return blob;
}
