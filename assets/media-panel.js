// Image, signature and stamp panel: upload, draw, type, recent history (kept only in this browser).
import { icon } from './icons.js?v=stage-1-48';
import { attachPen } from './pen-stroke.js?v=stage-1-37';

const KEY = 'qpdf-recent-v1';
const MAX_RECENT = 5;
const STAMPS = [
  ['APPROVED', '#2b8a3e'], ['PAID', '#2b8a3e'], ['REJECTED', '#c92a2a'], ['DRAFT', '#495057'],
  ['CONFIDENTIAL', '#c92a2a'], ['RECEIVED', '#1971c2'], ['COPY', '#495057'], ['URGENT', '#e8590c'], ['DATE', '#1971c2']
];
const INKS = [['#111827', 'Black'], ['#1d3b8b', 'Navy'], ['#1971c2', 'Blue']];

function h(tag, props = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === 'class') node.className = value;
    else if (key.startsWith('on')) node[key] = value;
    else if (value !== undefined && value !== false) node.setAttribute(key, value === true ? '' : value);
  }
  node.append(...kids.filter(kid => kid != null));
  return node;
}
const hexToRgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);

// ---- history -------------------------------------------------------------
function loadRecent() {
  try {
    const all = JSON.parse(localStorage.getItem(KEY));
    if (!all || typeof all !== 'object') return {};
    // Ready-made stamps are always available, so older history entries for them are dropped; uploaded pictures stay.
    if (Array.isArray(all.stamp)) all.stamp = all.stamp.filter(item => item.url);
    return all;
  }
  catch { return {}; }
}
function storeRecent(all) {
  for (let attempt = 0; attempt < 12; attempt++) {
    try { localStorage.setItem(KEY, JSON.stringify(all)); return; }
    catch {
      const kinds = Object.keys(all).filter(kind => all[kind].length);
      if (!kinds.length) return;
      kinds.sort((a, b) => all[b].length - all[a].length);
      all[kinds[0]].pop();
    }
  }
}

// ---- image preparation ---------------------------------------------------
async function exifOrientation(file) {
  try {
    const view = new DataView(await file.slice(0, 65536).arrayBuffer());
    if (view.getUint16(0) !== 0xFFD8) return 1;
    let offset = 2;
    while (offset + 4 < view.byteLength) {
      const marker = view.getUint16(offset);
      if (marker === 0xFFE1) {
        if (view.getUint32(offset + 4) !== 0x45786966) return 1;
        const tiff = offset + 10;
        const little = view.getUint16(tiff) === 0x4949;
        const entries = view.getUint16(tiff + view.getUint32(tiff + 4, little), little);
        for (let i = 0; i < entries; i++) {
          const entry = tiff + view.getUint32(tiff + 4, little) + 2 + i * 12;
          if (view.getUint16(entry, little) === 0x0112) return view.getUint16(entry + 8, little);
        }
        return 1;
      }
      if ((marker & 0xFF00) !== 0xFF00) return 1;
      offset += 2 + view.getUint16(offset + 2);
    }
  } catch { /* no orientation */ }
  return 1;
}
function cropCanvas(canvas) {
  const context = canvas.getContext('2d', { willReadFrequently: true });
  const { width, height } = canvas;
  const { data } = context.getImageData(0, 0, width, height);
  let x0 = width, y0 = height, x1 = -1, y1 = -1;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (data[(y * width + x) * 4 + 3] > 16) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  if (x1 < 0) throw Error('Nothing was found to insert. Draw or choose a picture with visible content.');
  const pad = 4;
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad);
  x1 = Math.min(width - 1, x1 + pad); y1 = Math.min(height - 1, y1 + pad);
  const out = document.createElement('canvas');
  out.width = x1 - x0 + 1; out.height = y1 - y0 + 1;
  out.getContext('2d').drawImage(canvas, x0, y0, out.width, out.height, 0, 0, out.width, out.height);
  return out;
}
const toBlob = (canvas, type, quality) => new Promise((resolve, reject) =>
  canvas.toBlob(blob => blob ? resolve(blob) : reject(Error('The image could not be prepared.')), type, quality));
/** Returns { blob, png }. Keeps PNG/JPEG files untouched unless they need fixing. */
async function prepare(file, { transparent = false, crop = false, maxSide = 0 } = {}) {
  const png = file.type === 'image/png';
  const jpeg = file.type === 'image/jpeg';
  const orientation = jpeg ? await exifOrientation(file) : 1;
  if ((png || jpeg) && !transparent && !crop && !maxSide && orientation === 1) return { blob: file, png };
  let bitmap;
  try { bitmap = await createImageBitmap(file); }
  catch { throw Error('This picture could not be read. Use a PNG, JPEG, WebP or GIF image.'); }
  const scale = maxSide ? Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height)) : 1;
  let canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  if (transparent) {
    const image = context.getImageData(0, 0, canvas.width, canvas.height);
    const { data } = image;
    for (let i = 0; i < data.length; i += 4) {
      const light = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      const alpha = light >= 245 ? 0 : light > 200 ? Math.round(255 * (245 - light) / 45) : 255;
      data[i + 3] = Math.min(data[i + 3], alpha);
    }
    context.putImageData(image, 0, 0);
  }
  if (crop) canvas = cropCanvas(canvas);
  const keepAlpha = transparent || crop || png || !jpeg;
  return { blob: await toBlob(canvas, keepAlpha ? 'image/png' : 'image/jpeg', 0.92), png: keepAlpha };
}
async function thumbnail(blob, maxSide) {
  const { blob: small, png } = await prepare(blob, { maxSide });
  const type = png ? 'image/png' : 'image/jpeg';
  const buffer = new Uint8Array(await small.arrayBuffer());
  let binary = '';
  for (let i = 0; i < buffer.length; i += 8192) binary += String.fromCharCode(...buffer.subarray(i, i + 8192));
  return 'data:' + type + ';base64,' + btoa(binary);
}
async function dataUrlBlob(url) { return (await fetch(url)).blob(); }

// ---- the panel -----------------------------------------------------------
export function createMediaPanel({ place, hint, colorInput, dockImage, signOnPage }) {
  const root = h('section', { class: 'media-panel', hidden: true, 'aria-label': 'Insert picture, signature or stamp' });
  // Stage 1.37: no stamp is picked at the start. The last stamp chosen (ready-made, typed, uploaded or recent) is the one
  // a click on the page places.
  const state = { image: null, upload: null, stampImage: null, tab: 'draw', stamp: null, stampSource: null, stampRecent: null, tool: '' };
  const panes = {};
  const recentBoxes = {};
  let recent = loadRecent();

  const run = async work => {
    try { await work(); } catch (error) { hint(error.message || 'That did not work.'); }
  };
  const fileButton = (label, accept, onfile) => {
    const input = h('input', { type: 'file', accept, class: 'visually-hidden', tabindex: '-1' });
    input.onchange = () => { const file = input.files[0]; input.value = ''; if (file) run(() => onfile(file)); };
    const control = h('button', { type: 'button', class: 'media-primary' });
    control.innerHTML = icon('upload', 16) + '<span>' + label + '</span>';
    control.onclick = () => input.click();
    return [control, input];
  };
  const insertButton = (label, tool) => {
    const control = h('button', { type: 'button', class: 'media-insert' });
    control.innerHTML = icon('check', 16) + '<span>' + label + '</span>';
    control.onclick = () => run(async () => {
      if (tool === 'stamp' && stampText.value.trim()) state.stampSource = 'text';
      place(await getPayload(tool));
    });
    return control;
  };
  // A chosen picture is shown on a chequered background so the person can see what "transparent" means.
  const pictureBox = ({ onchange, onremove } = {}) => {
    let file = null, blob = null, url = '';
    const img = h('img', { alt: 'Preview of the chosen picture' });
    const frame = h('span', { class: 'media-checker' }, img);
    const tag = h('span', { class: 'media-tag' });
    const switchBox = h('input', { type: 'checkbox', checked: true });
    const label = h('label', { class: 'media-check' }, switchBox, ' Remove white background');
    const drop = h('button', { type: 'button', class: 'link' }, 'Remove picture');
    const box = h('div', { class: 'media-picture', hidden: true }, frame, h('div', { class: 'media-col' }, tag, label,
      h('div', { class: 'media-links' }, onchange ? h('button', { type: 'button', class: 'link', onclick: onchange }, 'Change picture') : null, drop)));
    const refresh = async () => {
      if (!file) { box.hidden = true; blob = null; return; }
      blob = (await prepare(file, { transparent: switchBox.checked, crop: true })).blob;
      if (url) URL.revokeObjectURL(url);
      url = URL.createObjectURL(blob);
      img.src = url;
      tag.textContent = switchBox.checked ? 'Transparent background' : 'Original background kept';
      box.hidden = false;
    };
    switchBox.onchange = () => run(refresh);
    drop.onclick = () => { file = null; refresh(); onremove?.(); };
    const set = async next => {
      const before = file;
      file = next;
      // An unreadable file must not take the place of the picture that is already there.
      try { await refresh(); } catch (error) { file = before; throw error; }
    };
    return { box, set, blob: () => blob };
  };
  // Stage 1.58: the Upload tab itself opens the file window. The tab changes only once a picture is chosen,
  // so closing the window without a choice leaves everything as it was.
  const signInput = h('input', { type: 'file', accept: 'image/*', class: 'visually-hidden', tabindex: '-1', 'aria-hidden': 'true' });
  signInput.onchange = () => {
    const file = signInput.files[0];
    signInput.value = '';
    if (file) run(async () => { await signPicture.set(file); showTab('upload'); hint('Signature picture ready. Press Insert to place it.'); });
  };
  const signPicture = pictureBox({ onchange: () => signInput.click(), onremove: () => showTab('draw') });
  const stampPicture = pictureBox();

  // Image
  const [imageUpload, imageInput] = fileButton('Upload image', 'image/*', async file => {
    state.image = (await prepare(file)).blob;
    state.image.label = file.name;
    place(await getPayload('image'), file.name);
  });
  panes.image = h('div', { class: 'media-row' }, imageUpload, imageInput);

  // Signature: draw / upload / type
  const pad = h('canvas', { width: 720, height: 220, 'aria-label': 'Signature drawing area', class: 'media-pad' });
  // Stage 1.37: blue ink by default, and smoother lines.
  let inkColor = INKS[2][0];
  const pen = attachPen(pad, {
    point: event => {
      const rect = pad.getBoundingClientRect();
      return [(event.clientX - rect.left) * pad.width / rect.width, (event.clientY - rect.top) * pad.height / rect.height];
    },
    color: () => inkColor, width: () => 4.5
  });
  // Stage 1.37: a slim strip beside the box: ink colours (blue first), then Undo line, then Clear a little apart.
  const iconButton = (glyph, label, onclick, cls = '') => {
    const button = h('button', { type: 'button', class: 'media-strip-button ' + cls, title: label, 'aria-label': label, onclick });
    button.innerHTML = icon(glyph, 15);
    return button;
  };
  const undoStroke = iconButton('undo', 'Undo line', () => pen.undo());
  const clear = iconButton('close', 'Clear', () => pen.clear(), 'media-strip-clear');
  const inkChoices = h('div', { class: 'media-inks', role: 'group', 'aria-label': 'Pen colour' });
  for (const [hex, name] of [INKS[2], INKS[1], INKS[0]]) {
    const swatch = h('button', { type: 'button', class: 'ink', title: name, 'aria-label': name, 'aria-pressed': String(hex === inkColor), style: 'background:' + hex });
    swatch.onclick = () => { inkColor = hex; for (const s of inkChoices.children) s.setAttribute('aria-pressed', String(s === swatch)); };
    inkChoices.append(swatch);
  }
  const typed = h('input', { type: 'text', class: 'media-text', placeholder: 'Type your name', maxlength: '40', 'aria-label': 'Typed signature' });
  const tabs = h('div', { class: 'segmented media-tabs', role: 'tablist' });
  let signInsert;
  const tabPanes = {
    draw: h('div', { class: 'media-pane media-draw' }, pad, h('div', { class: 'media-strip' }, inkChoices, undoStroke, clear)),
    ...(signOnPage ? { page: h('div', { class: 'media-pane' }, h('div', { class: 'media-page-note' },
      'Draw your signature straight on the page below.', h('br'), 'Press Done on the page when finished.')) } : {}),
    upload: h('div', { class: 'media-pane' }, signPicture.box),
    type: h('div', { class: 'media-pane' }, typed)
  };
  for (const [key, label] of [['draw', 'Draw'], ['upload', 'Upload'], ['type', 'Type'], ...(signOnPage ? [['page', 'On the page']] : [])]) {
    const tab = h('button', { type: 'button', role: 'tab', 'data-tab': key }, label);
    if (key === 'page') tab.innerHTML = icon('signature', 15) + '<span>On the page</span>';
    if (key === 'upload') tab.title = 'Choose a picture of your signature';
    tab.onclick = () => {
      // No picture yet, or its tab is already open: choose one. Otherwise show the picture that is there.
      if (key === 'upload' && (!signPicture.blob() || state.tab === 'upload')) { signInput.click(); return; }
      showTab(key);
      // "On the page": sign straight on the PDF; afterwards the panel goes back to Draw.
      if (key === 'page') signOnPage(inkColor, () => { if (state.tab === 'page') showTab('draw'); });
    };
    tabs.append(tab);
  }
  function showTab(key) { state.tab = key; syncTabs(); }
  function syncTabs() {
    for (const tab of tabs.children) tab.setAttribute('aria-pressed', String(tab.dataset.tab === state.tab));
    if (signInsert) signInsert.disabled = state.tab === 'page';
    for (const [key, pane] of Object.entries(tabPanes)) pane.hidden = key !== state.tab;
  }
  signInsert = insertButton('Insert', 'signature');
  panes.signature = h('div', { class: 'media-block media-sign' }, h('div', { class: 'media-row media-top' }, tabs, signInput, signInsert), ...Object.values(tabPanes));

  // Stamp
  const stampText = h('input', { type: 'text', class: 'media-text', maxlength: '40', placeholder: 'Type your own', 'aria-label': 'Stamp text' });
  const pressChips = name => { for (const chip of chips.children) chip.setAttribute('aria-pressed', String(chip.dataset.stamp === name)); };
  stampText.oninput = () => {
    state.stamp = null;
    pressChips(null);
    state.stampSource = stampText.value.trim() ? 'text' : state.stampSource === 'text' ? null : state.stampSource;
  };
  const chips = h('div', { class: 'media-chips', role: 'group', 'aria-label': 'Stamp presets' });
  const dateText = () => new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  for (const [name, color] of STAMPS) {
    const chip = h('button', { type: 'button', class: 'chip', style: 'color:' + color + ';border-color:' + color, 'aria-pressed': 'false', 'data-stamp': name }, name === 'DATE' ? 'TODAY’S DATE' : name);
    chip.onclick = () => {
      state.stamp = name;
      state.stampSource = 'text';
      stampText.value = name === 'DATE' ? dateText() : name;
      colorInput.value = color;
      colorInput.dispatchEvent(new Event('input'));
      pressChips(name);
      hint('Stamp ready. Click the page where it should go.');
    };
    chips.append(chip);
  }
  const [stampUpload, stampInput] = fileButton('Upload', 'image/*', async file => {
    await stampPicture.set(file);
    state.stampSource = 'picture';
    state.stamp = null;
    pressChips(null);
    hint('Stamp picture ready. Click the page where it should go.');
  });
  const insertPicture = h('button', { type: 'button', class: 'media-insert' });
  insertPicture.innerHTML = icon('check', 16) + '<span>Insert this picture</span>';
  insertPicture.onclick = () => run(async () => { state.stampSource = 'picture'; place(await getPayload('stamp', true)); });
  stampPicture.box.querySelector('.media-col').insertBefore(insertPicture, stampPicture.box.querySelector('.media-links'));
  let stampRow;
  panes.stamp = h('div', { class: 'media-block' },
    stampRow = h('div', { class: 'media-row stamp-row' }, h('span', { class: 'media-line-title' }, 'Stamps'), chips,
      stampText, insertButton('Insert', 'stamp'), stampUpload, stampInput),
    stampPicture.box);

  // Recent history
  const recentBar = h('div', { class: 'media-recent' });
  function renderRecent() {
    recentBar.replaceChildren();
    const kind = state.tool;
    const items = recent[kind] || [];
    if (!items.length) { recentBar.hidden = true; return; }
    recentBar.hidden = false;
    const title = h('span', { class: 'media-recent-title', title: 'Kept only in this browser on this computer' }, 'Recent');
    const clearAll = h('button', { type: 'button', class: 'link', title: 'Remove the saved history from this browser' }, 'Clear history');
    clearAll.onclick = () => { recent[kind] = []; storeRecent(recent); renderRecent(); };
    const list = h('div', { class: 'media-recent-list' });
    for (const item of items) {
      const wrap = h('span', { class: 'recent-wrap' });
      const entry = h('button', { type: 'button', class: 'recent-item', title: 'Click to insert, or drag onto the page', draggable: 'true' });
      entry.ondragstart = event => {
        event.dataTransfer.setData('application/x-qpdf-recent', JSON.stringify({ kind, id: item.id }));
        event.dataTransfer.effectAllowed = 'copy';
      };
      if (item.url) entry.append(h('img', { src: item.url, alt: '' }));
      else entry.append(h('span', { class: 'recent-text', style: 'color:' + item.color + ';font-style:' + (kind === 'signature' ? 'italic' : 'normal') }, item.text));
      entry.onclick = () => run(async () => {
        if (kind === 'stamp') { state.stampSource = 'recent'; state.stampRecent = item; state.stamp = null; pressChips(null); }
        place(await payloadFromRecent(kind, item));
      });
      const del = h('button', { type: 'button', class: 'recent-del', title: 'Remove from recent', 'aria-label': 'Remove from recent' }, '×');
      del.onclick = () => { recent[kind] = (recent[kind] || []).filter(other => other.id !== item.id); storeRecent(recent); renderRecent(); };
      wrap.append(entry, del);
      list.append(wrap);
    }
    recentBar.append(title, list, clearAll);
  }
  async function payloadFromRecent(kind, item) {
    if (item.url) return { type: 'image', kind, blob: await dataUrlBlob(item.url), label: kind === 'stamp' ? 'Stamp' : kind === 'signature' ? 'Signature' : 'Image', recent: item.id };
    if (kind === 'signature') return { type: 'text', kind, text: item.text, fontFamily: 'Times', fontStyle: 'italic', size: 30, color: hexToRgb(item.color), label: 'Signature', recent: item.id };
    return { type: 'stamp', kind, text: item.text, color: hexToRgb(item.color), label: 'Stamp', recent: item.id };
  }

  async function getPayload(tool, preferImage = false) {
    if (tool === 'image') {
      if (!state.image) throw Error('Upload an image first.');
      return { type: 'image', kind: 'image', blob: state.image, label: 'Image' };
    }
    if (tool === 'signature') {
      if (state.tab === 'draw') {
        if (!pen.count) throw Error('Draw your signature in the box first, or choose On the page.');
        const { blob } = await prepare(await toBlob(cropCanvas(pad), 'image/png'));
        return { type: 'image', kind: 'signature', blob, label: 'Signature' };
      }
      if (state.tab === 'upload') {
        if (!signPicture.blob()) throw Error('Upload a picture of your signature first.');
        return { type: 'image', kind: 'signature', blob: signPicture.blob(), label: 'Signature' };
      }
      const name = typed.value.trim();
      if (!name) throw Error('Type your name first.');
      return { type: 'text', kind: 'signature', text: name, fontFamily: 'Times', fontStyle: 'italic', size: 30, color: hexToRgb(inkColor), label: 'Signature' };
    }
    if (tool === 'stamp') {
      const source = preferImage ? 'picture' : state.stampSource;
      if (source === 'picture' && stampPicture.blob()) return { type: 'image', kind: 'stamp', blob: stampPicture.blob(), label: 'Stamp' };
      if (source === 'recent' && state.stampRecent) return payloadFromRecent('stamp', state.stampRecent);
      const text = stampText.value.trim();
      if (!text) {
        // Nothing chosen yet: make the stamp row blink so the person sees where to start.
        stampRow.classList.remove('media-blink');
        void stampRow.offsetWidth;
        stampRow.classList.add('media-blink');
        throw Error('Pick a stamp, type your own or upload one first, then click the page.');
      }
      return { type: 'stamp', kind: 'stamp', text, color: hexToRgb(colorInput.value), label: 'Stamp' };
    }
    throw Error('Choose an image, signature or stamp tool first.');
  }

  /** Called after a successful insert to keep the last few items for next time. */
  async function remember(payload) {
    try {
      const kind = payload.kind;
      if (payload.recent) {
        const list = recent[kind] || [];
        const at = list.findIndex(item => item.id === payload.recent);
        if (at > 0) list.unshift(...list.splice(at, 1));
      } else {
        // Ready-made stamps and typed text are always available, so only uploaded pictures go into the history.
        if (kind === 'stamp' && payload.type !== 'image') return;
        const item = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6) };
        if (payload.type === 'image') item.url = await thumbnail(payload.blob, kind === 'image' ? 900 : 600);
        else { item.text = payload.text; item.color = '#' + payload.color.map(v => Math.round(v * 255).toString(16).padStart(2, '0')).join(''); }
        const list = (recent[kind] || []).filter(other => other.url !== item.url || (!item.url && other.text !== item.text));
        recent[kind] = [item, ...list].slice(0, MAX_RECENT);
      }
      storeRecent(recent);
      if (state.tool === kind) { renderRecent(); if (dockImage && kind === 'image') root.hidden = recentBar.hidden; }
    } catch { /* history is a convenience only */ }
  }

  root.append(...Object.values(panes), recentBar);
  // Stage 1.27: the Upload image button can live in the editor's top bar instead of a row of its own.
  if (dockImage) { panes.image.classList.add('media-docked'); dockImage(panes.image); }
  function show(tool) {
    state.tool = tool;
    const active = tool in panes;
    root.hidden = !active;
    for (const [key, pane] of Object.entries(panes)) pane.hidden = key !== tool;
    if (active) { syncTabs(); recent = loadRecent(); renderRecent(); }
    // With the button docked, the panel only opens for recent pictures.
    if (dockImage && tool === 'image') root.hidden = recentBar.hidden;
  }
  async function recentPayload(kind, id) {
    const item = (recent[kind] || []).find(other => other.id === id);
    return item ? payloadFromRecent(kind, item) : null;
  }
  // Stage 1.37: with the Image tool and no picture chosen yet, a click on the page opens the file picker.
  const hasImage = () => Boolean(state.image);
  function pickImage() {
    return new Promise(resolve => {
      const input = h('input', { type: 'file', accept: 'image/*' });
      input.onchange = () => run(async () => {
        const file = input.files[0];
        if (!file) { resolve(null); return; }
        state.image = (await prepare(file)).blob;
        state.image.label = file.name;
        resolve(await getPayload('image'));
      });
      input.addEventListener('cancel', () => resolve(null));
      input.click();
    });
  }
  return { root, show, getPayload, remember, recentPayload, hasImage, pickImage };
}
