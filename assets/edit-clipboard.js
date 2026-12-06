// Editor clipboard bridge. Only plain text and locally decoded raster images are imported.
const objectFormat = 'application/x-qdotpdf-editor-object';
const isTextField = node => node instanceof Element && (node.closest('input, textarea, select, [role="textbox"], dialog') || node.isContentEditable);
const isRaster = type => /^image\//i.test(type) && !/svg/i.test(type);
const escapeHtml = text => text.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export async function clipboardImage(blob) {
  if (blob.size > 40 * 1024 ** 2) throw Error('This clipboard image is over 40 MiB. Save a smaller image, then use Image.');
  if (/^image\/(png|jpe?g)$/i.test(blob.type)) return blob;
  let bitmap, url, image, canvas;
  try {
    if (typeof createImageBitmap === 'function') {
      try { bitmap = await createImageBitmap(blob); } catch { /* fallback decoder below */ }
    }
    if (!bitmap) {
      url = URL.createObjectURL(blob);
      image = new Image();
      await new Promise((resolve, reject) => {
        image.onload = resolve;
        image.onerror = reject;
        image.src = url;
      });
    }
    const source = bitmap || image;
    const width = bitmap?.width ?? image.naturalWidth;
    const height = bitmap?.height ?? image.naturalHeight;
    if (!width || !height) throw Error('Empty image');
    const scale = Math.min(1, 4096 / Math.max(width, height));
    canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height);
    return await new Promise((resolve, reject) => canvas.toBlob(
      png => png ? resolve(png) : reject(Error('PNG conversion failed')), 'image/png'));
  } catch {
    throw Error('This clipboard image format could not be opened. Try copying it as PNG or JPEG.');
  } finally {
    bitmap?.close();
    if (url) URL.revokeObjectURL(url);
    if (canvas) canvas.width = canvas.height = 0;
  }
}

export function editorClipboard({ available, target, selected, apply, hint }) {
  let copied, reading = false;
  const matchObject = (plain, html, token) => copied &&
    (token === copied.token || plain === copied.marker || html.includes('data-qdot-copy="' + copied.token + '"'));
  const details = (plain, html, token, image) => matchObject(plain, html, token)
    ? { kind: 'object', value: copied.value }
    : image ? { kind: 'image', value: image }
    : plain.trim() ? { kind: 'text', value: plain } : null;
  const announceKeyboard = () => hint('Browser clipboard access is blocked. Use Ctrl+V or Cmd+V to paste.');
  const clear = () => { copied = undefined; };

  document.addEventListener('copy', event => {
    if (!available() || isTextField(event.target) || !event.clipboardData || window.getSelection()?.toString()) return;
    const value = selected();
    if (!value) return;
    const token = globalThis.crypto?.randomUUID?.() ?? String(Date.now()) + Math.random().toString(16);
    const marker = 'QdotPDF editor object [' + token + ']';
    const visible = value.mark.text || 'QdotPDF editor object';
    copied = { token, marker, value };
    event.clipboardData.setData('text/plain', value.mark.text || marker);
    event.clipboardData.setData('text/html', '<span data-qdot-copy="' + token + '">' + escapeHtml(visible) + '</span>');
    // Also write a private format where supported. The HTML marker survives browsers that drop custom formats.
    try { event.clipboardData.setData(objectFormat, token); } catch { /* optional */ }
    event.preventDefault();
    hint('Object copied. Paste to make a copy.');
  });

  document.addEventListener('paste', event => {
    if (!available() || isTextField(event.target) || !event.clipboardData) return;
    const data = event.clipboardData;
    const file = Array.from(data.items || []).find(item => item.kind === 'file' && isRaster(item.type))?.getAsFile()
      || Array.from(data.files || []).find(item => isRaster(item.type));
    const payload = details(data.getData('text/plain'), data.getData('text/html'),
      data.getData(objectFormat), file);
    if (!payload) { hint('No supported image or plain text was found on the clipboard.'); return; }
    event.preventDefault();
    void apply(payload, target());
  });

  async function pasteButton() {
    if (reading || !available()) return;
    if (!navigator.clipboard?.read) { announceKeyboard(); return; }
    const at = target();
    reading = true;
    let payload;
    try {
      const items = await navigator.clipboard.read();
      const get = async type => {
        const item = items.find(entry => entry.types.includes(type));
        return item ? (await item.getType(type)).text() : '';
      };
      const [plain, html, nativeToken] = await Promise.all([get('text/plain'), get('text/html'),
        get('web ' + objectFormat).catch(() => '')]);
      let image;
      if (!matchObject(plain, html, nativeToken)) {
        const owner = items.find(item => item.types.some(isRaster));
        if (owner) image = await owner.getType(owner.types.find(isRaster));
      }
      payload = details(plain, html, nativeToken, image);
    } catch { announceKeyboard(); }
    finally { reading = false; }
    if (payload) await apply(payload, at);
    else if (payload === null) hint('No supported image or plain text was found on the clipboard.');
  }
  return { pasteButton, clear };
}
