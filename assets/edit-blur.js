// Cosmetic pixelation sampled from the page raster. This never removes PDF objects.
export const DEFAULT_BLUR = 65;
export const BLUR_WARNING = 'Blur only hides the area visually. The original text and images stay in the file. To remove private content permanently, use Redact PDF';

export function blurWarning() {
  const message = document.createElement('span');
  message.className = 'edit-blur-warning';
  const link = document.createElement('a');
  link.href = 'redact-pdf.html';
  link.target = '_blank';
  link.rel = 'noopener';
  link.textContent = 'Redact PDF';
  message.append(BLUR_WARNING.slice(0, -link.textContent.length), link);
  return message;
}

export function paintBlur(destination, mark, source, view) {
  const w = mark.width, h = mark.size;
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) throw Error('This blur has an invalid size.');
  const strength = Number.isFinite(mark.strength) ? Math.max(5, Math.min(100, mark.strength)) : DEFAULT_BLUR;
  const block = 1 + strength / 4;
  const small = document.createElement('canvas');
  small.width = Math.min(1024, Math.max(1, Math.round(w / block)));
  small.height = Math.min(1024, Math.max(1, Math.round(h / block)));
  const ctx = small.getContext('2d', { alpha: false });
  const angle = mark.rotation * Math.PI / 180;
  const c = Math.cos(angle), s = Math.sin(angle);
  function point(x, y) {
    const [vx, vy] = view.convertToViewportPoint(mark.x + c*x - s*y, mark.y + s*x + c*y);
    return [vx * source.width / view.width, vy * source.height / view.height];
  }
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, small.width, small.height);
  if (source?.width && source?.height && view) {
    const [ox, oy] = point(0, h), [rx, ry] = point(w, h), [dx, dy] = point(0, 0);
    const ax = rx - ox, ay = ry - oy, bx = dx - ox, by = dy - oy;
    const det = ax * by - ay * bx;
    if (!Number.isFinite(det) || Math.abs(det) < 1e-10) throw Error('This blur could not be placed on the page.');
    const m11 = small.width * by / det, m21 = -small.width * bx / det;
    const m12 = -small.height * ay / det, m22 = small.height * ax / det;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.setTransform(m11, m12, m21, m22, -m11*ox-m21*oy, -m12*ox-m22*oy);
    ctx.drawImage(source, 0, 0);
  }
  const scale = Math.min(2, 2048 / Math.max(w, h));
  destination.width = Math.max(1, Math.ceil(w * scale));
  destination.height = Math.max(1, Math.ceil(h * scale));
  const out = destination.getContext('2d', { alpha: false });
  out.imageSmoothingEnabled = false;
  out.drawImage(small, 0, 0, destination.width, destination.height);
}

export async function embedBlur(pdf, mark, source, view) {
  const canvas = document.createElement('canvas');
  paintBlur(canvas, mark, source, view);
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw Error('Could not save the blur image.');
  return pdf.embedPng(await blob.arrayBuffer());
}
