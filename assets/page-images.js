// Stage 1.47b: finds the pictures already in a PDF page, so Edit PDF can pick them up: move, resize,
// replace, copy, save, repeat or delete them. Turned pictures are found too. Pictures inside a stamp, watermark or
// shared header (inForm) can only be copied, saved or repeated. Mirrored or slanted ones are left out, and a picture that fills most of the page (a scanned page) is left alone.
import * as pdfjs from './vendor/pdf.min.mjs';

const { OPS } = pdfjs;
const multiply = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];

/** Pictures of one page: { objId, left, bottom, right, top } in page space (points, y going up), and how they stand:
 * x, y (lower left corner), width, height, angle (degrees) and alpha. */
export async function readImages(pdfPage) {
  const list = await pdfPage.getOperatorList();
  const [vx0, vy0, vx1, vy1] = pdfPage.view;
  const pageArea = Math.abs((vx1 - vx0) * (vy1 - vy0));
  let ctm = [1, 0, 0, 1, 0, 0];
  const stack = [];
  let depth = 0, alpha = 1;
  const keep = () => stack.push([ctm, alpha]), back = () => { [ctm, alpha] = stack.pop() || [ctm, alpha]; };
  const found = [];
  for (let i = 0; i < list.fnArray.length; i++) {
    const fn = list.fnArray[i], args = list.argsArray[i];
    if (fn === OPS.save) keep();
    else if (fn === OPS.restore) back();
    else if (fn === OPS.setGState) { for (const [key, value] of args?.[0] || []) if (key === 'ca') alpha = value; }
    else if (fn === OPS.transform) ctm = multiply(ctm, args);
    else if (fn === OPS.paintFormXObjectBegin) { depth++; keep(); if (args?.[0]?.length === 6) ctm = multiply(ctm, args[0]); }
    else if (fn === OPS.paintFormXObjectEnd) { depth = Math.max(0, depth - 1); back(); }
    // Stamps and other notes stand on the page itself, whatever was drawn before them.
    else if (fn === OPS.beginAnnotation) { depth++; keep(); alpha = 1; ctm = multiply(args?.[2] || [1, 0, 0, 1, 0, 0], args?.[3] || [1, 0, 0, 1, 0, 0]); }
    else if (fn === OPS.endAnnotation) { depth = Math.max(0, depth - 1); back(); }
    else if (fn === OPS.paintImageXObject && typeof args?.[0] === 'string') {
      const [a, b, c, d, e, f] = ctm;
      const width = Math.hypot(a, b), height = Math.hypot(c, d);
      // Not mirrored and not slanted: a turned picture is still a plain rectangle.
      if (a * d - b * c <= 0 || Math.abs(a * c + b * d) > 1e-3 * width * height) continue;
      if (width < 6 || height < 6 || width * height > pageArea * 0.85) continue;
      const xs = [e, e + a, e + c, e + a + c], ys = [f, f + b, f + d, f + b + d];
      const angle = Math.round(Math.atan2(b, a) * 180 / Math.PI * 1000) / 1000 || 0;
      const box = { objId: args[0], pxWidth: args[1], pxHeight: args[2], left: Math.min(...xs), bottom: Math.min(...ys), right: Math.max(...xs), top: Math.max(...ys),
        x: e, y: f, width, height, angle, alpha, inForm: depth > 0 };
      found.push(box);
    }
  }
  return found;
}

/** The picture's own pixels as a PNG file (transparency kept), read from the PDF, not from the screen. */
export async function imagePng(pdfPage, objId, alpha = 1) {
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
  if (alpha < 1) {
    // A see-through picture (a watermark) stays just as see-through.
    g.globalCompositeOperation = 'destination-in';
    g.fillStyle = 'rgba(0,0,0,' + alpha + ')';
    g.fillRect(0, 0, canvas.width, canvas.height);
  }
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw Error('The picture could not be read.');
  return blob;
}
