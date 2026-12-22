// Stage 1.46e/f: the "Form boxes" column of the Fill PDF Forms screen.
// It lists the places to fill on the page: real form fields (a PDF made as a fillable form) and boxes drawn on
// the page (a PDF without fields), each named after the words next to it. Typing in the list or on the page
// shows in both places at once. Outlines on the page (on screen only, never in the PDF) show which box is
// being filled, which one the mouse is over in the list, and which boxes are still empty.
import { icon } from './icons.js?v=stage-1-48';

const SHOW_KEY = 'qdotpdf-fill-show-boxes';
const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
};
const SYMBOLS = [['✓', 'Tick'], ['✕', 'Cross'], ['●', 'Dot']];
const hasValue = value => Array.isArray(value) ? value.length > 0 : typeof value === 'boolean' ? value : String(value ?? '').trim() !== '';
// Flat-form boxes: a small square box (or one with no name) is a tick box; a named box is for typing.
const isTickBox = entry => {
  const w = entry.box.right - entry.box.left, h = entry.box.bottom - entry.box.top;
  return !entry.named || (w <= 32 && h <= 32 && w / h > .6 && w / h < 1.7);
};
const isDateField = entry => /date|dob|birth|تاريخ/i.test((entry.name || '') + ' ' + entry.label);

export function createFillPanel(ctx) {
  const panel = el('section', 'fill-panel');
  panel.setAttribute('aria-label', 'Form boxes');
  const heading = el('h3', '', 'Form boxes');
  const intro = el('p', 'fill-panel-intro', 'Looking for boxes on this page…');
  const progress = el('div', 'fill-progress');
  progress.setAttribute('role', 'progressbar');
  progress.setAttribute('aria-valuemin', '0');
  const bar = el('b');
  progress.append(bar);
  const row = el('div', 'fill-panel-row');
  const count = el('span', 'fill-count');
  const showLabel = el('label', 'fill-show');
  const show = el('input');
  show.type = 'checkbox';
  show.setAttribute('role', 'switch');
  let showBoxes = true;
  try { showBoxes = localStorage.getItem(SHOW_KEY) !== '0'; } catch {}
  show.checked = showBoxes;
  showLabel.append('Highlight empty boxes', show, el('span', 'fill-switch'));
  row.append(count, showLabel);
  const list = el('div', 'fill-list');
  const lock = el('label', 'fill-lock');
  const lockBox = el('input');
  lockBox.type = 'checkbox';
  lock.append(lockBox, el('span', '', 'Lock the answers in the downloaded PDF (the fields can no longer be changed)'));
  lock.hidden = true;
  lockBox.onchange = () => ctx.lockAnswers(lockBox.checked);
  const note = el('p', 'fill-panel-note');
  panel.append(heading, intro, progress, row, list, lock, note);

  const layer = el('div', 'fill-outlines');
  layer.setAttribute('aria-hidden', 'true');
  const fieldLayer = el('div', 'fill-fields');
  ctx.frame.prepend(layer);
  ctx.frame.append(fieldLayer);

  let state = { page: null, view: null, boxes: [] };
  let items = new Map(), outlines = new Map(), controls = new Map(), hoverKey = '', typingKey = '', fieldKey = '', token = 0;

  show.onchange = () => {
    showBoxes = show.checked;
    try { localStorage.setItem(SHOW_KEY, showBoxes ? '1' : '0'); } catch {}
    paint();
  };

  const place = (node, box, view) => Object.assign(node.style, {
    left: box.left / view.width * 100 + '%', top: box.top / view.height * 100 + '%',
    width: (box.right - box.left) / view.width * 100 + '%', height: (box.bottom - box.top) / view.height * 100 + '%'
  });
  const scale = () => { if (state.view && fieldLayer.clientWidth) fieldLayer.style.setProperty('--k', String(fieldLayer.clientWidth / state.view.width)); };
  new ResizeObserver(scale).observe(ctx.frame);

  // ---- Real form fields: one value, shown in the list and on the page ----
  const live = entry => items.get(entry.key)?.entry || entry;
  function setField(entry, value, from) {
    entry.value = value;
    live(entry).value = value;
    ctx.setField(entry.name, value);
    for (const control of controls.get(entry.key) || []) if (control !== from) control.show(value);
    paint();
  }
  const focusField = key => { fieldKey = key; paint(); };
  const blurField = key => setTimeout(() => {
    const active = document.activeElement;
    if (fieldKey === key && !(active && (controls.get(key) || []).some(control => control.owns(active)))) { fieldKey = ''; paint(); }
  }, 0);
  // Builds the control for a field: in the list, or on the page over one of the field's places (widget).
  function fieldControl(entry, widget) {
    const { model } = entry;
    const onPage = Boolean(widget);
    let node, show, owns;
    if (model.type === 'check') {
      node = el('button', onPage ? 'fill-field-check' : 'fill-item-toggle');
      node.type = 'button';
      show = value => {
        node.setAttribute('aria-pressed', String(Boolean(value)));
        node.textContent = onPage ? (value ? '✓' : '') : value ? '✓ Ticked' : 'Not ticked';
      };
      node.onclick = () => setField(entry, !live(entry).value, null);
      owns = target => target === node;
    } else if (model.type === 'radio') {
      if (onPage) {
        node = el('button', 'fill-field-radio');
        node.type = 'button';
        show = value => { node.setAttribute('aria-pressed', String(value === widget.button)); node.textContent = value === widget.button ? '●' : ''; };
        node.onclick = () => setField(entry, live(entry).value === widget.button && model.canClear ? '' : widget.button, null);
        node.setAttribute('aria-label', entry.label + ': ' + widget.button);
        owns = target => target === node;
      } else {
        node = el('div', 'fill-item-choices');
        node.setAttribute('role', 'radiogroup');
        const buttons = model.options.map(option => {
          const pick = el('button', '', option.label);
          pick.type = 'button';
          pick.setAttribute('role', 'radio');
          pick.onclick = () => setField(entry, live(entry).value === option.value && model.canClear ? '' : option.value, null);
          pick.onfocus = () => focusField(entry.key);
          pick.onblur = () => blurField(entry.key);
          node.append(pick);
          return [pick, option.value];
        });
        show = value => buttons.forEach(([pick, id]) => pick.setAttribute('aria-checked', String(value === id)));
        owns = target => node.contains(target);
      }
    } else if (model.type === 'select' || model.type === 'multi') {
      node = el('select', onPage ? 'fill-field-input' : 'fill-item-input');
      node.multiple = model.type === 'multi';
      if (model.type === 'select') node.append(new Option('', ''));
      for (const option of model.options) node.append(new Option(option.label, option.value));
      show = value => {
        if (node.multiple) for (const option of node.options) option.selected = (value || []).includes(option.value);
        else node.value = value ?? '';
      };
      node.onchange = () => setField(entry, node.multiple ? [...node.selectedOptions].map(option => option.value) : node.value, node);
      owns = target => target === node;
    } else {
      const multi = model.type === 'textarea';
      node = el(multi ? 'textarea' : 'input', onPage ? 'fill-field-input' : 'fill-item-input');
      if (!multi) node.type = 'text';
      if (multi && !onPage) node.rows = 2;
      if (model.maxLength) node.maxLength = model.maxLength;
      if (model.type === 'combo') {
        const id = 'fill-options-' + Math.random().toString(36).slice(2);
        const options = el('datalist');
        options.id = id;
        for (const option of model.options) options.append(new Option(option.label, option.value));
        node.setAttribute('list', id);
        (onPage ? fieldLayer : panel).append(options);
      }
      node.spellcheck = false;
      node.autocomplete = 'off';
      node.dir = 'auto'; // Stage 1.51: Arabic starts at the right
      if (!onPage) node.placeholder = 'Empty';
      show = value => { if (node.value !== (value ?? '')) node.value = value ?? ''; };
      node.oninput = () => setField(entry, node.value, node);
      owns = target => target === node;
    }
    if (!(model.type === 'radio' && !onPage)) {
      node.addEventListener('focus', () => focusField(entry.key));
      node.addEventListener('blur', () => blurField(entry.key));
    }
    if (onPage) {
      node.classList.add('fill-field');
      // The page shows the form's own look underneath; a field that already had an answer is covered,
      // so the old answer does not show through the new one.
      if (hasValue(model.initial)) node.classList.add('cover');
      node.dataset.key = entry.key;
      if (!node.getAttribute('aria-label')) node.setAttribute('aria-label', entry.label);
      const height = widget.box.bottom - widget.box.top;
      const size = model.type === 'radio' ? Math.max(4, height * 0.5) : model.type === 'check' ? Math.max(6, height * 0.8)
        : widget.fontSize || (model.type === 'textarea' ? 10 : Math.max(6, Math.min(12, height * 0.62)));
      node.style.fontSize = 'calc(var(--k, 1) * ' + size + 'px)';
      if (widget.align === 1) node.style.textAlign = 'center';
      else if (widget.align === 2) node.style.textAlign = 'right';
      place(node, widget.box, state.view);
    } else if (!node.getAttribute('aria-label')) node.setAttribute('aria-label', entry.label);
    const control = { node, show, owns };
    show(entry.value);
    return control;
  }

  function makeItem(entry) {
    const item = el('div', 'fill-item' + (entry.kind === 'field' ? ' fill-item-field' : ''));
    item.dataset.key = entry.key;
    const top = el('div', 'fill-item-top');
    const name = el('span', 'fill-item-name');
    const badge = el('span', 'fill-item-state');
    top.append(name, badge);
    item.append(top);
    item.onmouseenter = () => { hoverKey = entry.key; paint(); };
    item.onmouseleave = () => { if (hoverKey === entry.key) { hoverKey = ''; paint(); } };
    if (entry.kind === 'field') {
      const control = fieldControl(entry);
      item.append(control.node);
      controls.set(entry.key, [control]);
      if (['text', 'textarea', 'combo'].includes(entry.model.type) && isDateField(entry)) {
        const quick = el('div', 'fill-quick fill-quick-field');
        const date = el('button', 'fill-quick-date');
        date.type = 'button';
        date.tabIndex = -1;
        date.innerHTML = icon('calendar', 14) + '<span>' + "Today's date" + '</span>';
        date.title = 'Put the date in this field';
        date.onclick = () => setField(entry, ctx.today(), null);
        quick.append(date);
        item.append(quick);
      }
      return { item, name, badge, input: control.node, entry };
    }
    const input = el('input', 'fill-item-input');
    input.type = 'text';
    input.dir = 'auto';
    input.placeholder = 'Empty';
    input.autocomplete = 'off';
    input.spellcheck = false;
    const quick = el('div', 'fill-quick');
    const tick = isTickBox(entry), dated = !tick && isDateField(entry);
    if (tick) for (const [symbol, label] of SYMBOLS) {
      const pick = el('button', 'fill-quick-symbol', symbol);
      pick.type = 'button';
      pick.tabIndex = -1;
      pick.title = label + ' in this box (click again to remove)';
      pick.setAttribute('aria-label', label);
      pick.onmousedown = event => event.preventDefault();
      pick.onclick = () => run(() => ctx.symbol(state.page, state.view, entry.box, symbol));
      quick.append(pick);
    }
    const date = el('button', 'fill-quick-date');
    date.type = 'button';
    date.tabIndex = -1;
    date.innerHTML = icon('calendar', 14) + '<span>' + (dated ? "Today's date" : 'Date') + '</span>';
    date.title = 'Put the date in this box';
    date.onmousedown = event => event.preventDefault();
    date.onclick = () => run(() => ctx.date(state.page, state.view, entry.box));
    if (dated || !entry.named) quick.append(date);
    item.append(input);
    if (quick.childElementCount) item.append(quick);
    input.onfocus = () => activate(entry.key, input);
    input.oninput = () => { if (typingKey === entry.key && !ctx.inline.hidden) ctx.mirror(input.value); };
    input.onkeydown = event => {
      if (event.key === 'Enter') { event.preventDefault(); ctx.finish(); input.blur(); }
      else if (event.key === 'Escape') { event.preventDefault(); ctx.cancel(); input.blur(); }
    };
    return { item, name, badge, input, entry };
  }

  async function run(job) {
    if (!ctx.inline.hidden) { ctx.finish(); await settle(); }
    await ctx.task(job);
  }
  // Waits until an open text box has been applied (or given up after a few seconds).
  async function settle() {
    for (let i = 0; i < 80 && (!ctx.inline.hidden || ctx.busy()); i++) await new Promise(done => setTimeout(done, 40));
  }
  async function activate(key, input) {
    const entry = state.boxes.find(item => item.key === key);
    if (!entry) return;
    if (!ctx.inline.hidden && ctx.activeKey() === key) { typingKey = key; paint(); return; }
    if (!ctx.inline.hidden) { ctx.finish(); await settle(); }
    // Applying the last box briefly takes the focus away; carry on unless the person has moved somewhere else.
    const now = document.activeElement;
    if (now && now !== document.body && now !== input) return;
    typingKey = key;
    await ctx.open(state.page, state.view, entry.box, key);
    // Typing goes on in the list; the page shows the same letters as they are typed.
    if (!ctx.inline.hidden) {
      input.focus({ preventScroll: true });
      if (input.value !== ctx.entry.value) ctx.mirror(input.value);
    }
    paint();
  }
  ctx.entry.addEventListener('input', () => {
    const open = items.get(ctx.activeKey());
    if (open && document.activeElement !== open.input) open.input.value = ctx.entry.value;
  });

  function paint() {
    const active = fieldKey || (ctx.inline.hidden ? '' : ctx.activeKey());
    let filled = 0;
    for (const [key, view] of items) {
      const entry = view.entry;
      const done = entry.kind === 'field' ? hasValue(entry.value) : entry.marks.length > 0;
      if (done) filled++;
      const typing = key === active;
      view.item.classList.toggle('on', typing);
      view.item.classList.toggle('done', done);
      view.badge.textContent = typing ? (entry.kind === 'field' ? 'filling…' : 'typing…') : done ? '✓' : entry.model?.required ? 'Required' : '';
      view.badge.classList.toggle('ok', done && !typing);
      for (const pick of view.item.querySelectorAll('.fill-quick-symbol')) {
        pick.setAttribute('aria-pressed', String(entry.marks.some(mark => mark.text === pick.textContent)));
      }
      for (const outline of outlines.get(key) || []) {
        outline.className = 'fill-outline' + (typing ? ' on' : key === hoverKey ? ' hover' : '')
          + (done ? ' done' : '') + (showBoxes ? ' show' : '') + (entry.kind === 'field' ? ' field' : '');
      }
      // Real fields: the on-page control itself carries the orange (active) or light (hover) outline.
      for (const control of (entry.kind === 'field' ? controls.get(key) || [] : []).slice(1)) {
        control.node.classList.toggle('on', typing);
        control.node.classList.toggle('hover', !typing && key === hoverKey);
      }
    }
    const total = items.size;
    count.textContent = total ? filled + ' of ' + total + ' filled' : '';
    bar.style.width = total ? filled / total * 100 + '%' : '0';
    progress.setAttribute('aria-valuemax', String(total));
    progress.setAttribute('aria-valuenow', String(filled));
    progress.hidden = row.hidden = note.hidden = !total;
    // The switch only matters for drawn boxes; real fields already show their own boxes.
    showLabel.hidden = ![...items.values()].some(view => view.entry.kind !== 'field');
  }

  async function refresh() {
    const page = ctx.page();
    const mine = ++token;
    if (!page) return;
    const found = await ctx.boxes(page).catch(() => null);
    if (mine !== token) return;
    const boxes = found?.boxes || [];
    const sameSet = state.page?.id === page.id && boxes.length === state.boxes.length
      && boxes.every((entry, i) => entry.key === state.boxes[i].key);
    state = { page, view: found?.view, boxes };
    scale();
    if (!sameSet) {
      items = new Map();
      outlines = new Map();
      controls = new Map();
      fieldKey = '';
      list.replaceChildren();
      layer.replaceChildren();
      fieldLayer.replaceChildren();
      for (const entry of boxes) {
        const view = makeItem(entry);
        items.set(entry.key, view);
        list.append(view.item);
        const shapes = (entry.kind === 'field' ? entry.widgets.map(widget => widget.box) : [entry.box]).map(box => {
          const outline = el('div', 'fill-outline');
          place(outline, box, found.view);
          layer.append(outline);
          return outline;
        });
        outlines.set(entry.key, shapes);
        if (entry.kind === 'field') for (const widget of entry.widgets) {
          const control = fieldControl(entry, widget);
          fieldLayer.append(control.node);
          controls.get(entry.key).push(control);
        }
      }
    }
    for (const entry of boxes) {
      const view = items.get(entry.key);
      if (entry.kind === 'field') {
        view.entry = entry;
        for (const control of controls.get(entry.key) || []) if (document.activeElement !== control.node) control.show(entry.value);
      } else {
        view.entry = entry;
        const text = entry.marks.map(mark => mark.text.replace(/\s*\n\s*/g, ' ')).join(' ');
        // Never overwrite what someone is typing right now.
        if (document.activeElement !== view.input || ctx.inline.hidden) view.input.value = text;
        view.input.dir = 'auto';
      }
      view.name.textContent = entry.label;
      view.name.dir = 'auto';
    }
    const fields = boxes.filter(entry => entry.kind === 'field').length, drawn = boxes.length - fields;
    lock.hidden = !fields;
    lockBox.checked = Boolean(ctx.lockAnswers());
    intro.textContent = !boxes.length ? 'No empty boxes found on this page. Click anywhere on the page to type.'
      : fields && !drawn ? fields + (fields === 1 ? ' form field' : ' form fields') + ' on this page. Fill them here or on the page.'
        : boxes.length + (boxes.length === 1 ? ' box' : ' boxes') + ' found on this page. Type here or on the page.';
    note.textContent = fields
      ? 'Your answers go into the form’s own fields, so the PDF stays fillable. Tab moves to the next field. Outlines show on screen only, never in the PDF.'
      : (list.querySelector('.fill-quick-symbol') ? '✓ ✕ ● and Date put that mark straight into the box. '
        : list.querySelector('.fill-quick-date') ? 'Today’s date puts the date straight into the box. ' : '')
        + 'Tab moves to the next box. Outlines show on screen only, never in the PDF.';
    paint();
  }

  let frame = 0;
  const soon = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(() => { void refresh(); }); };
  new MutationObserver(soon).observe(ctx.objects, { childList: true });
  new MutationObserver(() => { if (ctx.inline.hidden) typingKey = ''; paint(); }).observe(ctx.inline, { attributes: true, attributeFilter: ['hidden', 'style'] });
  return { element: panel, refresh: soon, paint };
}
