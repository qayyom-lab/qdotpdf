import { icon } from './icons.js';
import { createFormatToggles, styleOf, flagsOf } from './format-toggles.js';
import { FONT_FAMILIES, fontLabel, fontNameFor, previewFontFamily } from './font-catalog.js';

// Stage 1.23: the editor toolbar listens for this and uses the same style for the next object.
function rememberStyle(type, patch) {
  const detail = { type };
  for (const key of ['color', 'fill', 'opacity', 'stroke']) if (key in patch) detail[key] = patch[key];
  if (Object.keys(detail).length > 1) document.dispatchEvent(new CustomEvent('qdot-style', { detail }));
}
function fillIcon(shape, filled) {
  const body = shape === 'ellipse' ? '<ellipse cx="10" cy="10" rx="7.5" ry="5.5"' : '<rect x="3" y="5" width="14" height="10" rx="1.5"';
  return '<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">' + body +
    ' fill="' + (filled ? 'currentColor' : 'none') + '" stroke="currentColor" stroke-width="1.6"/></svg>';
}
export const LINE_HEIGHT = 1.2;
const BOX = new Set(['rectangle', 'highlight', 'whiteout', 'ellipse']);
const LINE = new Set(['line', 'arrow']);
export const isBox = mark => BOX.has(mark.type);
export const isLine = mark => LINE.has(mark.type);
export const hasText = mark => mark.type === 'text' || mark.type === 'stamp';
export const textLines = mark => String(mark.text ?? '').split(/\r?\n/);
export const markAlpha = mark => Math.min(1, Math.max(0.05, mark.opacity ??
  (mark.type === 'highlight' ? 0.35 : 1)));
export function objectFont(mark) {
  return fontNameFor(mark.fontFamily || 'Helvetica', mark.fontStyle || 'regular');
}
function previewFont(mark) {
  return previewFontFamily(mark.fontFamily);
}
const typeNames = {
  text: 'Text', stamp: 'Stamp', image: 'Image', signature: 'Signature', rectangle: 'Rectangle',
  highlight: 'Highlight', whiteout: 'Whiteout', ellipse: 'Ellipse', line: 'Line', arrow: 'Arrow'
};
export const markName = mark => hasText(mark)
  ? (textLines(mark)[0] || typeNames[mark.type]) : mark.label || typeNames[mark.type] || mark.type;
const svgNS = 'http://www.w3.org/2000/svg';

export function createObjectEditor({ layer, panel, formatBar, header, canvas, guides, getState, commit, validateText, readImage, report, editText, deleteSelection }) {
  const imageUrls = new WeakMap();
  const context = document.createElement('canvas').getContext('2d');
  let gesture;
  function control(label, handler) {
    const item = document.createElement('button');
    item.type = 'button';
    item.textContent = label;
    item.onclick = handler;
    return item;
  }
  function imageUrl(mark) {
    if (!imageUrls.has(mark.bytes)) {
      const url = URL.createObjectURL(new Blob([mark.bytes], { type: mark.png ? 'image/png' : 'image/jpeg' }));
      imageUrls.set(mark.bytes, url);
      imageCleanup.register(mark.bytes, url);
    }
    return imageUrls.get(mark.bytes);
  }
  const imageCleanup = new FinalizationRegistry(url => URL.revokeObjectURL(url));
  const normalize = angle => ((angle + 180) % 360 + 360) % 360 - 180;
  const rgba = (mark, alpha = 1) => 'rgba(' + mark.color.map(value => Math.round(value * 255)).join(',') + ',' + alpha + ')';
  function geometry(mark) {
    const { view, page } = getState();
    const scale = view.scale * canvas.clientWidth / view.width;
    const [x, y] = screen(mark.x, mark.y);
    const angle = page.rotation - mark.rotation;
    let width = mark.size;
    let height = mark.size;
    if (mark.type === 'text' || mark.type === 'stamp') {
      const family = previewFont(mark);
      context.font = (mark.fontStyle?.includes('italic') || mark.fontStyle === 'boldItalic' ? 'italic ' : '') +
        (mark.fontStyle === 'bold' || mark.fontStyle === 'boldItalic' ? 'bold ' : '') + mark.size + 'px ' + family;
      width = mark.textWidth || Math.max(...textLines(mark).map(line => context.measureText(line).width));
      if (mark.type === 'stamp') { width += mark.size * 0.6; height *= 1.4; }
      else height = mark.size * LINE_HEIGHT * textLines(mark).length;
    } else if (mark.type === 'image' || mark.type === 'signature') {
      height *= mark.ratio || 1;
    } else if (isLine(mark)) width = mark.width ?? mark.size * 8;
    else width = mark.width ?? mark.size * 4;
    return { x, y, angle, scale, width: width * scale, height: height * scale };
  }
  function screen(x, y) {
    const { view } = getState();
    const [left, top] = view.convertToViewportPoint(x, y);
    return [left * canvas.clientWidth / view.width, top * canvas.clientHeight / view.height];
  }
  function documentPoint(x, y) {
    const { view } = getState();
    return view.convertToPdfPoint(x * view.width / canvas.clientWidth, y * view.height / canvas.clientHeight);
  }
  function drawLine(element, mark, width, thick, scale) {
    const svg = element.querySelector('svg');
    if (!svg) return;
    const box = Math.max(thick, 12);
    svg.setAttribute('width', width);
    svg.setAttribute('height', box);
    svg.setAttribute('viewBox', '0 0 ' + width + ' ' + box);
    const mid = box / 2;
    const parts = svg.children;
    parts[0].setAttribute('d', 'M0 ' + mid + 'H' + width);
    parts[0].setAttribute('stroke-width', thick);
    const head = mark.type === 'arrow' ? Math.max(8, mark.size * 4) * scale : 0;
    const spread = 28 * Math.PI / 180;
    const a = Math.PI - spread;
    const b = Math.PI + spread;
    parts[1].setAttribute('d', head ? 'M' + (width + head * Math.cos(a)) + ' ' + (mid + head * Math.sin(a)) +
      'L' + width + ' ' + mid + 'L' + (width + head * Math.cos(b)) + ' ' + (mid + head * Math.sin(b)) : '');
    parts[1].setAttribute('stroke-width', thick);
  }
  function position(element, mark) {
    const { x, y, angle, scale, width, height } = geometry(mark);
    const line = isLine(mark);
    const boxHeight = line ? Math.max(height, 12) : height;
    const lift = mark.type === 'text' ? mark.size * scale * 0.95 : line ? boxHeight / 2 : height;
    Object.assign(element.style, {
      left: x + 'px', top: y + 'px', width: Math.max(1, width) + 'px', height: Math.max(1, boxHeight) + 'px',
      fontSize: mark.size * scale + 'px', transform: 'rotate(' + angle + 'deg) translateY(-' + lift + 'px)',
      color: line ? rgba(mark, markAlpha(mark)) : rgba(mark)
    });
    if (isBox(mark)) {
      const filled = mark.fill !== false || mark.type === 'whiteout' || mark.type === 'highlight';
      const alpha = markAlpha(mark);
      Object.assign(element.style, filled
        ? { background: rgba(mark, alpha), border: '0' }
        : { background: 'transparent', border: Math.max(1, (mark.stroke ?? 1.5) * scale) + 'px solid ' + rgba(mark, alpha) });
      element.style.borderRadius = mark.type === 'ellipse' ? '50%' : '0';
    }
    if (line) drawLine(element, mark, Math.max(1, width), Math.max(1, height), scale);
    if (mark.text) Object.assign(element.style, {
      fontFamily: previewFont(mark),
      fontWeight: mark.fontStyle === 'bold' || mark.fontStyle === 'boldItalic' ? 'bold' : 'normal',
      fontStyle: mark.fontStyle === 'italic' || mark.fontStyle === 'boldItalic' ? 'italic' : 'normal',
      textDecoration: [mark.underline && 'underline', mark.strike && 'line-through'].filter(Boolean).join(' ') || 'none'
    });
  }
  function showGuides(x, y) {
    guides.hidden = x === undefined && y === undefined;
    guides.style.setProperty('--guide-x', x === undefined ? '-10px' : x + 'px');
    guides.style.setProperty('--guide-y', y === undefined ? '-10px' : y + 'px');
  }
  function snap(mark, marks, index, useGrid) {
    if (useGrid) {
      const step = getState().gridStep || 5;
      mark.x = Math.round(mark.x / step) * step;
      mark.y = Math.round(mark.y / step) * step;
    }
    const point = screen(mark.x, mark.y);
    const references = [[canvas.clientWidth / 2, canvas.clientHeight / 2],
      ...marks.filter((_, i) => i !== index).map(item => screen(item.x, item.y))];
    const nearest = (axis) => references.map(ref => ref[axis])
      .reduce((best, value) => Math.abs(value - point[axis]) < Math.abs(best - point[axis]) ? value : best, Infinity);
    const aligned = [0, 1].map(axis => {
      const value = nearest(axis);
      return Math.abs(value - point[axis]) <= 5 ? value : undefined;
    });
    showGuides(...aligned);
    [mark.x, mark.y] = documentPoint(aligned[0] ?? point[0], aligned[1] ?? point[1]);
    return mark;
  }
  function select(index) {
    getState().select(index);
    for (const [i, element] of [...layer.querySelectorAll('.edit-object')].entries()) {
      element.classList.toggle('object-selected', i === index);
      element.classList.toggle('object-multiselected', i !== index && !!getState().isSelected?.(i));
      element.setAttribute('aria-pressed', String(i === index || !!getState().isSelected?.(i)));
    }
    placeActions();
    renderProperties();
  }
  function begin(event, element, index) {
    if (event.button !== 0) return;
    const state = getState();
    if (state.placing) return;
    select(index);
    const mark = state.page.marks[index];
    if (mark.locked) return;
    event.preventDefault();
    layer.querySelector('.object-actions')?.remove();
    element.focus({ preventScroll: true });
    const [x, y] = screen(mark.x, mark.y);
    const rect = canvas.getBoundingClientRect();
    gesture = {
      index, mark, element, id: event.pointerId, x, y,
      startX: event.clientX, startY: event.clientY,
      origin: [rect.left + x, rect.top + y], kind: event.target.closest('[data-handle]')?.dataset.handle || 'move'
    };
    element.setPointerCapture(event.pointerId);
  }
  function update(event) {
    if (!gesture || event.pointerId !== gesture.id) return;
    const g = gesture;
    const { page, useGrid } = getState();
    const dx = event.clientX - g.startX;
    const dy = event.clientY - g.startY;
    if (!g.next && Math.hypot(dx, dy) < 3) return;
    const mark = { ...g.mark };
    if (g.kind === 'move') {
      [mark.x, mark.y] = documentPoint(g.x + dx, g.y + dy);
      snap(mark, page.marks, g.index, useGrid && !event.altKey);
    } else if (g.kind === 'resize') {
      const { angle, width, scale } = geometry(g.mark);
      const rad = angle * Math.PI / 180;
      const along = dx * Math.cos(rad) + dy * Math.sin(rad);
      const down = -dx * Math.sin(rad) + dy * Math.cos(rad);
      let shift = 0;
      if (isBox(mark)) {
        mark.width = Math.max(1, Math.min(2000, (width + along) / scale));
        mark.size = Math.max(1, Math.min(500, g.mark.size + down / scale));
        shift = (mark.size - g.mark.size) * scale;
      } else if (isLine(mark)) {
        mark.width = Math.max(2, Math.min(3000, (width + along) / scale));
      } else {
        mark.size = Math.max(1, Math.min(500, g.mark.size * (width + along) / width));
        if (g.mark.textWidth) mark.textWidth = g.mark.textWidth * mark.size / g.mark.size;
        const tall = mark.type === 'image' || mark.type === 'signature' ? (g.mark.ratio || 1) : mark.type === 'stamp' ? 1.4 : 0.95;
        shift = (mark.size - g.mark.size) * tall * scale;
      }
      // The anchor is the bottom-left of the object, so move it down by the growth to keep the top-left corner in place.
      if (shift) [mark.x, mark.y] = documentPoint(g.x - shift * Math.sin(rad), g.y + shift * Math.cos(rad));
    } else {
      const [x, y] = g.origin;
      const start = Math.atan2(g.startY - y, g.startX - x);
      const now = Math.atan2(event.clientY - y, event.clientX - x);
      const angle = g.mark.rotation - (now - start) * 180 / Math.PI;
      mark.rotation = event.shiftKey ? Math.round(angle / 15) * 15 : angle;
    }
    g.next = mark;
    position(g.element, mark);
  }
  function finish(event) {
    if (!gesture || event.pointerId !== gesture.id) return;
    const { index, next, element, mark } = gesture;
    gesture = undefined;
    showGuides();
    if (next && event.type === 'pointerup') replace(index, next);
    else position(element, mark);
  }
  function replace(index, mark, keepProperties = false) {
    const { page } = getState();
    commit(page.marks.map((item, i) => i === index ? mark : item), index, keepProperties);
  }
  function action(name) {
    const { index, page } = getState();
    const mark = page?.marks[index];
    if (!mark || (mark.locked && name !== 'lock')) return;
    if (name === 'lock') { replace(index, { ...mark, locked: !mark.locked }); return; }
    const marks = page.marks.slice();
    if (name === 'delete') { marks.splice(index, 1); commit(marks, -1); return; }
    if (name === 'duplicate') {
      marks.splice(index + 1, 0, { ...mark, x: mark.x + 8, y: mark.y - 8 });
      commit(marks, index + 1);
      return;
    }
    const target = index + (name === 'forward' ? 1 : -1);
    if (target < 0 || target >= marks.length) return;
    [marks[index], marks[target]] = [marks[target], marks[index]];
    commit(marks, target);
  }
  function placeActions() {
    layer.querySelector('.object-actions')?.remove();
    const { page, index, placing } = getState();
    const mark = page?.marks[index];
    const item = layer.children[index];
    if (!mark || !item || placing || !item.classList.contains('edit-object')) return;
    const bar = document.createElement('div');
    bar.className = 'object-actions';
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', 'Object actions');
    const last = index === page.marks.length - 1;
    for (const [name, label, glyph, disabled] of [
      ['duplicate', 'Duplicate', 'duplicate', false], ['forward', 'Bring forward', 'forward', last],
      ['backward', 'Send backward', 'backward', index === 0], ['lock', mark.locked ? 'Locked. Click to unlock' : 'Click to lock', mark.locked ? 'lock' : 'unlock', false],
      ['delete', 'Delete', 'delete', false]
    ]) {
      const button = document.createElement('button');
      button.type = 'button';
      button.title = label;
      button.setAttribute('aria-label', label);
      button.innerHTML = icon(glyph, 16);
      button.disabled = disabled || (mark.locked && name !== 'lock');
      if (name === 'delete') button.className = 'danger';
      if (name === 'lock') { button.setAttribute('aria-pressed', String(Boolean(mark.locked))); if (mark.locked) button.classList.add('active'); }
      button.onpointerdown = event => event.stopPropagation();
      button.onclick = event => { event.stopPropagation(); action(name); };
      bar.append(button);
    }
    layer.append(bar);
    const box = layer.getBoundingClientRect(), target = item.getBoundingClientRect();
    const w = bar.offsetWidth, h = bar.offsetHeight;
    let top = target.top - box.top - h - 10;
    if (top < 2) top = Math.min(box.height - h - 2, target.bottom - box.top + 10);
    const left = Math.min(Math.max(2, target.left - box.left + (target.width - w) / 2), Math.max(2, box.width - w - 2));
    bar.style.left = left + 'px';
    bar.style.top = top + 'px';
  }
  function keyboard(event, index) {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const { page } = getState();
    const mark = page.marks[index];
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      select(index);
      if (event.key === 'Enter' && !mark.locked) {
        if (hasText(mark) && editText) editText(index);
        else panel.querySelector('[data-text-field], input[type="number"]')?.focus();
      }
      return;
    }
    if (mark.locked) return;
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      if (!deleteSelection?.()) action('delete');
      return;
    }
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    const [x, y] = screen(mark.x, mark.y);
    const step = geometry(mark).scale * (event.shiftKey ? 10 : 1);
    const [left, top] = documentPoint(x + (event.key === 'ArrowRight' ? step : event.key === 'ArrowLeft' ? -step : 0),
      y + (event.key === 'ArrowDown' ? step : event.key === 'ArrowUp' ? -step : 0));
    replace(index, { ...mark, x: left, y: top });
  }
  function render(keepProperties = false) {
    const { page, index } = getState();
    const restoreFocus = layer.contains(document.activeElement);
    layer.replaceChildren();
    if (!page) return;
    for (const [i, mark] of page.marks.entries()) {
      const item = document.createElement('div');
      item.className = 'edit-object ' + mark.type;
      item.classList.toggle('object-selected', i === index);
      item.classList.toggle('object-multiselected', i !== index && !!getState().isSelected?.(i));
      item.classList.toggle('object-locked', Boolean(mark.locked));
      item.tabIndex = 0;
      item.setAttribute('role', 'button');
      item.setAttribute('aria-pressed', String(i === index || !!getState().isSelected?.(i)));
      item.setAttribute('aria-label', markName(mark) + ' object');
      if (mark.type === 'image' || mark.type === 'signature') {
        const image = new Image();
        image.alt = '';
        image.draggable = false;
        image.src = imageUrl(mark);
        item.append(image);
      } else if (mark.text) {
        const text = document.createElement('span');
        text.textContent = mark.text;
        item.append(text);
      } else if (isLine(mark)) {
        const svg = document.createElementNS(svgNS, 'svg');
        svg.setAttribute('aria-hidden', 'true');
        for (let part = 0; part < 2; part++) {
          const path = document.createElementNS(svgNS, 'path');
          path.setAttribute('fill', 'none');
          path.setAttribute('stroke', 'currentColor');
          path.setAttribute('stroke-linecap', 'round');
          path.setAttribute('stroke-linejoin', 'round');
          svg.append(path);
        }
        item.append(svg);
      }
      for (const [label, kind] of [['Resize object', 'resize'], ['Rotate object', 'rotate']]) {
        const handle = document.createElement('span');
        handle.dataset.handle = kind;
        handle.title = label;
        item.append(handle);
      }
      position(item, mark);
      item.onfocus = () => { if (getState().index !== i) select(i); };
      item.onclick = () => select(i);
      item.ondblclick = () => {
        if (!mark.locked && hasText(mark)) editText ? editText(i) : panel.querySelector('[data-text-field]')?.focus();
      };
      item.onpointerdown = event => begin(event, item, i);
      item.onpointermove = update;
      item.onpointerup = item.onpointercancel = finish;
      item.onkeydown = event => keyboard(event, i);
      layer.append(item);
    }
    placeActions();
    if (!keepProperties) renderProperties();
    if (restoreFocus) layer.children[index]?.focus({ preventScroll: true });
  }
  function renderProperties() {
    const { page, index } = getState();
    panel.replaceChildren();
    formatBar.replaceChildren();
    if (header) panel.append(header);
    const mark = page?.marks[index];
    const objectList = document.body.hasAttribute('data-object-list');
    if (page?.marks.length && !objectList) {
      const choices = document.createElement('select');
      choices.className = 'object-choice';
      choices.setAttribute('aria-label', 'Select object');
      choices.add(new Option('Select an object', -1));
      page.marks.forEach((item, i) => choices.add(new Option((i + 1) + '. ' + markName(item), i)));
      choices.value = index;
      choices.onchange = () => select(Number(choices.value));
      panel.append(choices);
    }
    if (!mark) {
      const note = document.createElement('p');
      note.textContent = page?.marks.length
        ? (objectList ? 'Select an object on the page or in the Objects list above to edit it.'
          : 'Select an object on the page, or choose one from the list, to edit it.')
        : 'Nothing added to this page yet. Choose a tool above, then click or drag on the page.';
      panel.append(note);
      return;
    }
    let section = panel;
    function group(title) {
      section = document.createElement('section');
      section.className = 'prop-group';
      const label = document.createElement('h4');
      label.textContent = title;
      section.append(label);
      panel.append(section);
    }
    function grid(kind) {
      const row = document.createElement('div');
      row.className = 'pgrid ' + kind;
      section.append(row);
      return row;
    }
    function field(label, type, value, apply, limits, container) {
      container ??= section;
      const wrapper = document.createElement('label');
      wrapper.className = 'pf' + (type === 'color' ? ' pf-colour' : '') + (type === 'file' ? ' pf-file' : '');
      const input = document.createElement(type === 'textarea' ? 'textarea' : 'input');
      if (type === 'textarea') input.rows = 3; else input.type = type;
      if (type !== 'file') input.value = value;
      input.disabled = Boolean(mark.locked);
      Object.assign(input, limits);
      input.onchange = async () => {
        if (!input.checkValidity() || (type === 'number' && !input.value.trim())) { input.value = value; return; }
        const state = getState();
        const current = state.page?.marks[index];
        if (!current || state.index !== index || current.locked) return;
        try {
          const patch = await apply(input, current);
          const latest = getState();
          if (!patch || latest.page?.id !== state.page.id || latest.page.marks[index] !== current) return;
          replace(index, { ...current, ...patch }, true);
          rememberStyle(current.type, patch);
          if (patch.text) {
            const option = panel.querySelector('select.object-choice')?.options[index + 1];
            if (option) option.textContent = (index + 1) + '. ' + markName({ ...current, ...patch });
          }
        }
        catch (error) { report(error.message); if (type !== 'file') input.value = value; }
      };
      const caption = document.createElement('span');
      caption.textContent = label;
      if (type === 'color') { wrapper.title = label; input.setAttribute('aria-label', label); wrapper.append(input, caption); }
      else if (type === 'file') {
        const button = document.createElement('span');
        button.className = 'file-button';
        button.innerHTML = icon('upload', 16) + '<span>Choose File</span>';
        const name = document.createElement('span');
        name.className = 'file-name';
        name.textContent = 'No file chosen';
        input.classList.add('visually-hidden');
        input.addEventListener('change', () => { name.textContent = input.files[0]?.name || 'No file chosen'; });
        wrapper.append(caption, button, name, input);
      } else wrapper.append(caption, input);
      container.append(wrapper);
      return input;
    }
    function choice(label, key, options, fallback, container, validate = false) {
      const wrapper = document.createElement('label');
      wrapper.className = 'pf';
      const select = document.createElement('select');
      select.setAttribute('aria-label', label);
      for (const [value, name] of options) select.add(new Option(name, value));
      select.value = String(mark[key] ?? fallback);
      select.disabled = Boolean(mark.locked);
      select.onchange = async () => {
        const current = getState().page?.marks[index];
        if (!current || current.locked) return;
        const raw = select.value;
        const next = { ...current, [key]: raw === 'true' ? true : raw === 'false' ? false : raw };
        try {
          if (validate) next.textWidth = await validateText(next.text, next.size, objectFont(next));
          const latest = getState();
          if (latest.page?.marks[index] !== current || latest.index !== index) return;
          replace(index, next, true);
        } catch (error) {
          report(error.message);
          select.value = String(current[key] ?? fallback);
        }
      };
      const caption = document.createElement('span');
      caption.textContent = label;
      wrapper.append(caption, select);
      (container ?? section).append(wrapper);
    }
    const number = (label, key, limits, container, fallback) => field(label, 'number',
      Math.round((mark[key] ?? fallback ?? mark.size * 4) * 100) / 100, (input, current) => {
        const value = Number(input.value);
        const patch = { [key]: value };
        if (key === 'size' && current.textWidth) patch.textWidth = current.textWidth * value / current.size;
        return patch;
      }, { step: 'any', ...limits }, container);
    const box = isBox(mark), line = isLine(mark);

    if (hasText(mark)) {
      group('Content');
      const input = field('Text', mark.type === 'text' ? 'textarea' : 'text', mark.text, async (field, current) => {
        const text = field.value;
        const textWidth = await validateText(text, current.size, objectFont(current));
        return { text, textWidth };
      });
      input.dataset.textField = '';
      if (mark.type === 'text') editHint(section);
    }
    if (mark.type === 'image') {
      group('Content');
      field('Replace image', 'file', '', input => input.files[0] && readImage(input.files[0]), { accept: 'image/png,image/jpeg' });
    }

    group('Position & size');
    const where = grid('three');
    number('X (pt)', 'x', {}, where);
    number('Y (pt)', 'y', {}, where);
    field('∠ (°)', 'number', Math.round(normalize(page.rotation - mark.rotation) * 100) / 100,
      input => ({ rotation: page.rotation - normalize(Number(input.value)) }), { step: 'any' }, where);
    if (!hasText(mark)) {
      const dims = grid('two');
      if (box) {
        number('W (pt)', 'width', { min: 1, max: 2000 }, dims);
        number('H (pt)', 'size', { min: 1, max: 500 }, dims);
      } else if (line) {
        number('Length (pt)', 'width', { min: 2, max: 3000 }, dims, mark.size * 8);
        number('Thickness (pt)', 'size', { min: 0.25, max: 500 }, dims);
      } else {
        number('W (pt)', 'size', { min: 1, max: 500 }, dims);
        field('H (pt)', 'number', Math.round(mark.size * (mark.ratio || 1) * 100) / 100,
          (input, current) => ({ size: Math.min(500, Number(input.value) / (current.ratio || 1)) }), { step: 'any', min: 1 }, dims);
      }
    }

    const colourLabel = mark.type === 'whiteout' ? 'Cover colour' : 'Colour';
    const colourValue = '#' + mark.color.map(value => Math.round(value * 255).toString(16).padStart(2, '0')).join('');
    const applyColour = input => ({ color: [1, 3, 5].map(i => parseInt(input.value.slice(i, i + 2), 16) / 255) });
    const hasColour = mark.type !== 'image' && mark.type !== 'signature';
    if (mark.text || hasColour || mark.type === 'rectangle' || mark.type === 'ellipse') group('Appearance');
    if (mark.text) {
      choice('Font', 'fontFamily', FONT_FAMILIES.map(font => [font, fontLabel(font)]), 'Helvetica', undefined, true);
      const format = grid('format');
      number('Size (pt)', 'size', { min: 1, max: 500 }, format);
      const toggles = createFormatToggles({
        get: () => flagsOf(getState().page?.marks[index] || mark),
        set: async change => {
          const current = getState().page?.marks[index];
          if (!current || current.locked) return;
          const flags = { ...flagsOf(current), ...change };
          const next = { ...current, fontStyle: styleOf(flags), underline: flags.underline, strike: flags.strike };
          try {
            next.textWidth = await validateText(next.text, next.size, objectFont(next));
            if (getState().page?.marks[index] === current && getState().index === index) replace(index, next, true);
          } catch (error) { report(error.message); }
        }
      });
      toggles.refresh(Boolean(mark.locked));
      format.append(toggles.element);
      field(colourLabel, 'color', colourValue, applyColour, {}, format);
    } else if (hasColour) {
      if (mark.type === 'rectangle' || mark.type === 'ellipse') {
        fillToggle();
        if (mark.fill === false) number('Outline (pt)', 'stroke', { min: 0.25, max: 40 }, undefined, 1.5);
      }
      const row = grid('colour-row');
      const caption = document.createElement('span');
      caption.className = 'colour-caption';
      caption.textContent = colourLabel;
      row.append(caption);
      field(colourLabel, 'color', colourValue, applyColour, {}, row);
      if (mark.type !== 'whiteout') opacitySlider();
    }

    group('Arrange');
    const row = document.createElement('div');
    row.className = 'object-commands';
    for (const [label, name, glyph, disabled, tone] of [
      ['Bring forward', 'forward', 'forward', index === page.marks.length - 1, 'primary'],
      ['Send backward', 'backward', 'backward', index === 0, ''], ['Duplicate', 'duplicate', 'duplicate', false, ''],
      ['Lock', 'lock', mark.locked ? 'lock' : 'unlock', false, mark.locked ? 'active' : ''], ['Delete', 'delete', 'delete', false, 'danger']
    ]) {
      const item = control('', () => action(name));
      item.innerHTML = icon(glyph, 16) + '<span>' + label + '</span>';
      if (tone) item.classList.add(tone);
      if (name === 'lock') { item.setAttribute('aria-pressed', String(Boolean(mark.locked))); item.title = mark.locked ? 'Locked. Click to unlock' : 'Click to lock'; }
      item.disabled = disabled || (mark.locked && name !== 'lock');
      row.append(item);
    }
    section.append(row);
    function fillToggle() {
      const wrapper = document.createElement('div');
      wrapper.className = 'fill-toggle';
      wrapper.setAttribute('role', 'group');
      wrapper.setAttribute('aria-label', 'Fill style');
      const caption = document.createElement('span');
      caption.textContent = 'Style';
      wrapper.append(caption);
      const shape = mark.type === 'ellipse' ? 'ellipse' : 'rect';
      for (const [filled, label] of [[true, 'Filled'], [false, 'Outline only']]) {
        const item = document.createElement('button');
        item.type = 'button';
        item.className = 'fill-choice';
        item.title = label;
        item.setAttribute('aria-label', label);
        item.setAttribute('aria-pressed', String((mark.fill !== false) === filled));
        item.disabled = Boolean(mark.locked);
        item.innerHTML = fillIcon(shape, filled) + '<span>' + (filled ? 'Filled' : 'Outline') + '</span>';
        item.onclick = () => {
          const current = getState().page?.marks[index];
          if (!current || current.locked || (current.fill !== false) === filled) return;
          replace(index, { ...current, fill: filled, stroke: current.stroke ?? 1.5 });
          rememberStyle(current.type, { fill: filled });
        };
        wrapper.append(item);
      }
      section.append(wrapper);
    }
    function opacitySlider() {
      const wrapper = document.createElement('label');
      wrapper.className = 'pf-range';
      const caption = document.createElement('span');
      const value = Math.round(markAlpha(mark) * 100);
      caption.textContent = 'Opacity';
      const readout = document.createElement('output');
      readout.textContent = value + '%';
      const input = document.createElement('input');
      input.type = 'range';
      input.min = 5; input.max = 100; input.step = 5; input.value = value;
      input.disabled = Boolean(mark.locked);
      input.setAttribute('aria-label', 'Opacity (%)');
      input.oninput = () => { readout.textContent = input.value + '%'; };
      input.onchange = () => {
        const current = getState().page?.marks[index];
        if (!current || current.locked) return;
        const patch = { opacity: Number(input.value) / 100 };
        replace(index, { ...current, ...patch }, true);
        rememberStyle(current.type, patch);
      };
      wrapper.append(caption, readout, input);
      section.append(wrapper);
    }
    function editHint(container) {
      const note = document.createElement('small');
      note.className = 'prop-hint';
      note.textContent = 'Double-click the text on the page to edit it in place. Press Enter for a new line in this box.';
      container.append(note);
    }
  }
  return { render, select, reposition() {
    const { page } = getState();
    if (page) [...layer.children].forEach((element, i) => {
      if (page.marks[i] && element.classList.contains('edit-object')) position(element, page.marks[i]);
    });
    placeActions();
  }, geometry, screen };
}
