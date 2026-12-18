// Stage 1.46e: the "Form boxes" column for fill mode (Fill PDF Forms with a PDF that has no fill-in fields).
// It lists the boxes found on the page, named after the words next to them. Typing in the list or on the
// page shows in both places at once. Outlines on the page (on screen only, never in the PDF) show which
// box is being filled, which one the mouse is over in the list, and which boxes are still empty.
import { icon } from './icons.js?v=stage-1-46e';

const SHOW_KEY = 'qdotpdf-fill-show-boxes';
const el = (tag, className, text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
};
const SYMBOLS = [['✓', 'Tick'], ['✕', 'Cross'], ['●', 'Dot']];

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
  showLabel.append('Show boxes', show, el('span', 'fill-switch'));
  row.append(count, showLabel);
  const list = el('div', 'fill-list');
  const note = el('p', 'fill-panel-note', '✓ ✕ ● and Date put that mark straight into the box. Tab moves to the next box. Outlines show on screen only, never in the PDF.');
  panel.append(heading, intro, progress, row, list, note);

  const layer = el('div', 'fill-outlines');
  layer.setAttribute('aria-hidden', 'true');
  ctx.frame.prepend(layer);

  let state = { page: null, view: null, boxes: [] };
  let items = new Map(), outlines = new Map(), hoverKey = '', typingKey = '', token = 0;

  show.onchange = () => {
    showBoxes = show.checked;
    try { localStorage.setItem(SHOW_KEY, showBoxes ? '1' : '0'); } catch {}
    paint();
  };

  const place = (node, box, view) => Object.assign(node.style, {
    left: box.left / view.width * 100 + '%', top: box.top / view.height * 100 + '%',
    width: (box.right - box.left) / view.width * 100 + '%', height: (box.bottom - box.top) / view.height * 100 + '%'
  });

  function makeItem(entry) {
    const item = el('div', 'fill-item');
    item.dataset.key = entry.key;
    const top = el('div', 'fill-item-top');
    const name = el('span', 'fill-item-name');
    const badge = el('span', 'fill-item-state');
    top.append(name, badge);
    const input = el('input', 'fill-item-input');
    input.type = 'text';
    input.placeholder = 'Empty';
    input.autocomplete = 'off';
    input.spellcheck = false;
    const quick = el('div', 'fill-quick');
    for (const [symbol, label] of SYMBOLS) {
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
    date.innerHTML = icon('calendar', 14) + '<span>Date</span>';
    date.title = 'Put the date in this box';
    date.onmousedown = event => event.preventDefault();
    date.onclick = () => run(() => ctx.date(state.page, state.view, entry.box));
    quick.append(date);
    item.append(top, input, quick);
    item.onmouseenter = () => { hoverKey = entry.key; paint(); };
    item.onmouseleave = () => { if (hoverKey === entry.key) { hoverKey = ''; paint(); } };
    input.onfocus = () => activate(entry.key, input);
    input.oninput = () => { if (typingKey === entry.key && !ctx.inline.hidden) ctx.mirror(input.value); };
    input.onkeydown = event => {
      if (event.key === 'Enter') { event.preventDefault(); ctx.finish(); input.blur(); }
      else if (event.key === 'Escape') { event.preventDefault(); ctx.cancel(); input.blur(); }
    };
    input.onblur = () => input.removeAttribute('data-keep-inline');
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
    if (!ctx.inline.hidden && ctx.activeKey() === key) { input.setAttribute('data-keep-inline', ''); typingKey = key; paint(); return; }
    if (!ctx.inline.hidden) { ctx.finish(); await settle(); }
    // Applying the last box briefly takes the focus away; carry on unless the person has moved somewhere else.
    const now = document.activeElement;
    if (now && now !== document.body && now !== input) return;
    typingKey = key;
    input.setAttribute('data-keep-inline', '');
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
    const active = ctx.inline.hidden ? '' : ctx.activeKey();
    let filled = 0;
    for (const [key, view] of items) {
      const entry = view.entry;
      const done = entry.marks.length > 0;
      if (done) filled++;
      view.item.classList.toggle('on', key === active);
      view.item.classList.toggle('done', done);
      view.badge.textContent = key === active ? 'typing…' : done ? '✓' : '';
      view.badge.classList.toggle('ok', done && key !== active);
      for (const pick of view.item.querySelectorAll('.fill-quick-symbol')) {
        pick.setAttribute('aria-pressed', String(entry.marks.some(mark => mark.text === pick.textContent)));
      }
      const outline = outlines.get(key);
      if (outline) {
        outline.className = 'fill-outline' + (key === active ? ' on' : key === hoverKey ? ' hover' : '')
          + (done ? ' done' : '') + (showBoxes ? ' show' : '');
      }
    }
    const total = items.size;
    count.textContent = total ? filled + ' of ' + total + ' filled' : '';
    bar.style.width = total ? filled / total * 100 + '%' : '0';
    progress.setAttribute('aria-valuemax', String(total));
    progress.setAttribute('aria-valuenow', String(filled));
    progress.hidden = row.hidden = note.hidden = !total;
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
    if (!sameSet) {
      items = new Map();
      outlines = new Map();
      list.replaceChildren();
      layer.replaceChildren();
      for (const entry of boxes) {
        const view = makeItem(entry);
        items.set(entry.key, view);
        list.append(view.item);
        const outline = el('div', 'fill-outline');
        place(outline, entry.box, found.view);
        outlines.set(entry.key, outline);
        layer.append(outline);
      }
    }
    for (const entry of boxes) {
      const view = items.get(entry.key);
      view.entry = entry;
      view.name.textContent = entry.label;
      view.name.dir = 'auto';
      view.input.setAttribute('aria-label', entry.label);
      const text = entry.marks.map(mark => mark.text.replace(/\s*\n\s*/g, ' ')).join(' ');
      // Never overwrite what someone is typing right now.
      if (document.activeElement !== view.input || ctx.inline.hidden) view.input.value = text;
      view.input.dir = 'auto';
    }
    intro.textContent = boxes.length
      ? boxes.length + (boxes.length === 1 ? ' box' : ' boxes') + ' found on this page. Type here or on the page.'
      : 'No empty boxes found on this page. Click anywhere on the page to type.';
    paint();
  }

  let frame = 0;
  const soon = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(() => { void refresh(); }); };
  new MutationObserver(soon).observe(ctx.objects, { childList: true });
  new MutationObserver(() => { if (ctx.inline.hidden) typingKey = ''; paint(); }).observe(ctx.inline, { attributes: true, attributeFilter: ['hidden', 'style'] });
  return { element: panel, refresh: soon, paint };
}
