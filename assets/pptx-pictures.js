// PowerPoint to PDF: pictures of a presentation: other picture types, color changes, blurred shadows.
const loadImage = url => new Promise((done, fail) => { const img = new Image(); img.onload = () => done(img); img.onerror = () => fail(Error('picture')); img.src = url; });
const canvasOf = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
async function saved(canvas, clear = true) { const type = clear ? 'image/png' : 'image/jpeg';
  // A browser puts toBlob on hold while its tab is hidden; the direct way is not held back.
  const now = async () => (await fetch(canvas.toDataURL(type, .9))).blob(), blob = document.hidden ? await now() : await new Promise((done, fail) => { const late = setTimeout(() => now().then(done, fail), 2000); canvas.toBlob(b => { clearTimeout(late); done(b); }, type, .9); }); return { kind: clear ? 'png' : 'jpg', bytes: new Uint8Array(await blob.arrayBuffer()), w: canvas.width, h: canvas.height }; }
const typeOf = p => p.kind === 'jpg' ? 'image/jpeg' : 'image/png';
/** The picture on a canvas-ready image. */
export async function opened(p) { const url = URL.createObjectURL(new Blob([p.bytes], { type: typeOf(p) })); try { return await loadImage(url); } finally { URL.revokeObjectURL(url); } }
function sizeOf(bytes, kind) {
  const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (kind === 'png') return { w: d.getUint32(16), h: d.getUint32(20), clear: [4, 6, 3].includes(bytes[25]) };
  for (let i = 2; i < bytes.length - 9;) { if (bytes[i] !== 0xff) { i++; continue; } const m = bytes[i + 1]; if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { h: d.getUint16(i + 5), w: d.getUint16(i + 7), parts: bytes[i + 9] }; if (m === 0xff) { i++; continue; } if (m >= 0xd0 && m <= 0xd9 || m === 1) { i += 2; continue; } i += 2 + d.getUint16(i + 2); }
  return { w: 0, h: 0 };
}
/** Windows drawings (EMF, WMF): most of them hold just one photo, which can be taken out. */
function bitmapIn(bytes) {
  const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), emf = d.getUint32(0, true) === 1 && d.getUint32(40, true) === 0x464d4520; let best = null, other = 0;
  const take = (info, infoLen, bits, bitsLen) => { if (!best || bitsLen > best.size) best = { info, infoLen, bits, size: bitsLen }; };
  if (emf) for (let i = 0; i + 8 <= bytes.length;) {
    const type = d.getUint32(i, true), size = d.getUint32(i + 4, true); if (size < 8) break;
    if (type === 81 || type === 80) { const o = type === 81 ? 48 : 48, a = d.getUint32(i + o, true), al = d.getUint32(i + o + 4, true), b = d.getUint32(i + o + 8, true), bl = d.getUint32(i + o + 12, true); take(i + a, al, i + b, bl); }
    else if (type === 76 || type === 77 || type === 114) { const a = d.getUint32(i + 84, true), al = d.getUint32(i + 88, true), b = d.getUint32(i + 92, true), bl = d.getUint32(i + 96, true); if (bl) take(i + a, al, i + b, bl); }
    else if (type >= 2 && type <= 8 || type >= 41 && type <= 47 || type >= 53 && type <= 64 || type === 83 || type === 84 || type >= 85 && type <= 92) other++;
    i += size; if (type === 14) break;
  } else {
    let i = d.getUint32(0, true) === 0x9ac6cdd7 ? 22 : 0; i += d.getUint16(i + 2, true) * 2;
    while (i + 6 <= bytes.length) { const size = d.getUint32(i, true) * 2, type = d.getUint16(i + 4, true); if (size < 6 || !type) break; if (type === 0x0f43) { const at = i + 28, head = d.getUint32(at, true); take(at, head, at + head + palette(d, at), size - 28 - head); } else if (type === 0x0b41) { const at = i + 26, head = d.getUint32(at, true); take(at, head, at + head + palette(d, at), size - 26 - head); } else if ([0x0324, 0x0325, 0x0538, 0x0a32, 0x0521, 0x041b, 0x0418].includes(type)) other++; i += size; }
  }
  return best && other < 4 ? best : null;
}
const palette = (d, at) => { const bits = d.getUint16(at + 14, true), used = d.getUint32(at + 32, true); return bits <= 8 ? (used || 1 << bits) * 4 : d.getUint32(at + 16, true) === 3 ? 12 : 0; };
function bitmapFile(bytes, b) { const out = new Uint8Array(14 + b.infoLen + b.size), d = new DataView(out.buffer); out[0] = 0x42; out[1] = 0x4d; d.setUint32(2, out.length, true); d.setUint32(10, 14 + b.infoLen, true); out.set(bytes.subarray(b.info, b.info + b.infoLen), 14); out.set(bytes.subarray(b.bits, b.bits + b.size), 14 + b.infoLen); return out; }
/** Any picture of the file as { kind: 'jpg' or 'png', bytes, w, h }, or null. */
export async function readPicture(bytes, notes) {
  if (bytes[0] === 0xff && bytes[1] === 0xd8) { const s = sizeOf(bytes, 'jpg'); if (s.w && s.parts !== 4) return { kind: 'jpg', bytes, w: s.w, h: s.h }; }
  if (bytes[0] === 0x89 && bytes[1] === 0x50) { const s = sizeOf(bytes, 'png'); if (s.w * s.h <= 12e6) return { kind: 'png', bytes, ...s }; }
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 300)); let type = bytes[0] === 0xff ? 'image/jpeg' : bytes[0] === 0x89 ? 'image/png' : /^GIF8/.test(head) ? 'image/gif' : /^BM/.test(head) ? 'image/bmp' : /^RIFF....WEBP/s.test(head) ? 'image/webp' : /<svg|<\?xml/.test(head) ? 'image/svg+xml' : '', data = bytes;
  if (!type && bytes.length > 60) { try { const b = bitmapIn(bytes); if (b) { data = bitmapFile(bytes, b); type = 'image/bmp'; } } catch { /* not readable */ } }
  if (!type) { notes.add('picture'); return null; }
  const url = URL.createObjectURL(new Blob([data], { type }));
  try {
    const img = await loadImage(url), vector = type.includes('svg'), w = img.naturalWidth || 600, h = img.naturalHeight || 400, k = vector ? Math.min(6, 2400 / Math.max(w, h)) : Math.min(1, Math.sqrt(12e6 / (w * h))), c = canvasOf(w * k, h * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return saved(c, !/jpeg|bmp/.test(type));
  } catch { notes.add('picture'); return null; } finally { URL.revokeObjectURL(url); }
}
const rgb = hex => [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16)), changed = new Map();
/** Color changes that PowerPoint shows but that are not in the picture itself. */
export async function looked(p, looks) {
  if (!looks?.length) return p; if (!changed.has(p)) changed.set(p, new Map()); const own = changed.get(p), id = JSON.stringify(looks); if (own.has(id)) return own.get(id);
  const img = await opened(p), k = Math.min(1, Math.sqrt(8e6 / (p.w * p.h))), c = canvasOf(p.w * k, p.h * k), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, c.width, c.height); const all = g.getImageData(0, 0, c.width, c.height), d = all.data;
  for (const l of looks) {
    const a = l.from && rgb(l.from), b = l.to && rgb(l.to);
    for (let i = 0; i < d.length; i += 4) {
      const y = .2126 * d[i] + .7152 * d[i + 1] + .0722 * d[i + 2];
      if (l.k === 'gray') d[i] = d[i + 1] = d[i + 2] = y; else if (l.k === 'two') d[i] = d[i + 1] = d[i + 2] = y >= l.at * 255 ? 255 : 0;
      else if (l.k === 'duo') for (let j = 0; j < 3; j++) d[i + j] = a[j] + (b[j] - a[j]) * y / 255;
      else if (l.k === 'swap') { if (Math.abs(d[i] - a[0]) < 3 && Math.abs(d[i + 1] - a[1]) < 3 && Math.abs(d[i + 2] - a[2]) < 3) { d[i] = b[0]; d[i + 1] = b[1]; d[i + 2] = b[2]; d[i + 3] *= l.alpha; } }
      else if (l.k === 'lum') for (let j = 0; j < 3; j++) { const f = l.contrast > 0 ? 1 / Math.max(.004, 1 - l.contrast) : 1 + l.contrast; d[i + j] = (d[i + j] - 127.5) * f + 127.5 + l.bright * 255; }
    }
  }
  g.putImageData(all, 0, 0); const out = await saved(c, p.kind === 'png' || looks.some(l => l.k === 'swap')); own.set(id, out); return out;
}
/** A soft copy of an outline: { image, x, y, w, h } in points around the shape. The sharp shape itself is drawn outside the picture, only its shadow falls inside (works in every browser). */
const soft = new Map();
export async function softShape({ lists, stroke, dash, cap, blur, grow = 0, hex, alpha, w, h, picture, see, full }) {
  const id = JSON.stringify([lists, stroke, dash, blur, grow, hex, alpha, w, h, see]), known = !picture && soft.get(id); if (known) return known;
  const edge = blur + grow + (stroke || 0) + 2, W = w + 2 * edge, H = h + 2 * edge, k = Math.min(2.5, blur > 6 ? 1.5 : 2.5, 1400 / Math.max(W, H)), c = canvasOf(W * k, H * k), g = c.getContext('2d'), far = c.width + 50;
  g.shadowColor = 'rgba(' + rgb(hex).join() + ',' + alpha + ')'; g.shadowBlur = blur * k * 2 / 3; g.shadowOffsetX = far; g.setTransform(k, 0, 0, k, edge * k - far, edge * k); g.fillStyle = g.strokeStyle = '#000'; g.lineJoin = 'round';
  const path = new Path2D(); for (const list of lists) for (const [op, ...q] of list) { if (op === 'M') path.moveTo(...q); else if (op === 'L') path.lineTo(...q); else if (op === 'C') path.bezierCurveTo(...q); else path.closePath(); }
  const rule = full ? 'nonzero' : 'evenodd'; if (picture && grow) { const img = await opened(picture), t = canvasOf(c.width, c.height), q = t.getContext('2d'); q.setTransform(k, 0, 0, k, edge * k, edge * k); q.drawImage(img, 0, 0, w, h); for (const r of [grow / 3, grow * 2 / 3, grow]) for (let n = 0; n < 16; n++) q.drawImage(img, r * Math.cos(n * Math.PI / 8), r * Math.sin(n * Math.PI / 8), w, h); g.setTransform(1, 0, 0, 1, -far, 0); g.drawImage(t, 0, 0); } else if (picture) g.drawImage(await opened(picture), 0, 0, w, h); else if (stroke) { g.lineWidth = stroke + 2 * grow; if (dash?.length) { g.setLineDash(dash); g.lineCap = ['butt', 'round', 'square'][cap || 0]; } g.stroke(path); } else if (grow) { const t = canvasOf(c.width, c.height), q = t.getContext('2d'); q.setTransform(k, 0, 0, k, edge * k, edge * k); q.lineJoin = 'round'; q.lineWidth = 2 * grow; q.fill(path, rule); q.stroke(path); g.setTransform(1, 0, 0, 1, -far, 0); g.drawImage(t, 0, 0); } else { if (see) { const a = see.angle * Math.PI / 180, b = see.box, cx = b.x + b.w / 2, cy = b.y + b.h / 2, r = (Math.abs(Math.cos(a)) * b.w + Math.abs(Math.sin(a)) * b.h) / 2, c = see.path ? g.createRadialGradient(cx, cy, 0, cx, cy, Math.hypot(b.w, b.h) / 2) : g.createLinearGradient(cx - Math.cos(a) * r, cy - Math.sin(a) * r, cx + Math.cos(a) * r, cy + Math.sin(a) * r); for (const s of see.stops) c.addColorStop(s[0], 'rgba(0,0,0,' + s[2] + ')'); g.fillStyle = c; } g.fill(path, rule); } // a see-through part casts less shadow
  const out = { image: await saved(c), x: -edge, y: -edge, w: c.width / k, h: c.height / k }; if (soft.size > 400) soft.clear(); soft.set(id, out); return out;
}
