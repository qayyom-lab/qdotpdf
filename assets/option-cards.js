// Stage 1.42 + 1.43 (parts 1 and 2): visual settings (option cards, page-size list, margin slider) on top of the
// existing form controls. The original <select>/<input> stay in the page, hidden, and remain the
// only thing the conversion code reads, so the files it makes are exactly the same as before.
(() => {
  const kind = document.body.dataset.finish;
  const STORE = 'qdotpdf-options-' + kind;
  const NS = 'http://www.w3.org/2000/svg';
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const remember = () => { try { return JSON.parse(localStorage.getItem(STORE) || '{}'); } catch { return {}; } };
  const save = (key, value) => { try { const all = remember(); all[key] = value; localStorage.setItem(STORE, JSON.stringify(all)); } catch {} };
  const fire = control => { control.dispatchEvent(new Event('input', { bubbles: true })); control.dispatchEvent(new Event('change', { bubbles: true })); };
  let uid = 0;

  // Run fn whenever code sets control.value (Reset, Start Over, size detection...).
  function watchValue(control, fn) {
    if (!control._ocWatchers) {
      const watchers = control._ocWatchers = [];
      const desc = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(control), 'value');
      Object.defineProperty(control, 'value', { configurable: true, get() { return desc.get.call(this); }, set(v) { desc.set.call(this, v); queueMicrotask(() => watchers.forEach(w => w())); } });
    }
    control._ocWatchers.push(fn);
    control.addEventListener('change', fn); control.addEventListener('input', fn);
  }

  function gridIcon(n) {
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 30 30'); svg.setAttribute('class', 'oc-res'); svg.setAttribute('aria-hidden', 'true');
    const o = 5, w = 20, st = w / n, sw = n < 4 ? 1.6 : n < 6 ? 1.1 : 0.8;
    let lines = '';
    for (let i = 1; i < n; i++) lines += `<line x1="${o + st * i}" y1="${o}" x2="${o + st * i}" y2="${o + w}"/><line x1="${o}" y1="${o + st * i}" x2="${o + w}" y2="${o + st * i}"/>`;
    svg.innerHTML = `<path class="oc-res-corner" d="M1 7V1h6M23 1h6v6M29 23v6h-6M7 29H1v-6" fill="none" stroke-width="2" stroke-linecap="round"/><g class="oc-res-grid" fill="none" stroke-width="${sw}"><rect x="${o}" y="${o}" width="${w}" height="${w}" rx="1" stroke-width="1.6"/>${lines}</g>`;
    return svg;
  }
  const pageIcon = '<svg viewBox="0 0 14 17" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M2 1h7l4 4v11H2z"/><path d="M9 1v4h4"/></svg>';
  const photoIcon = '<svg viewBox="0 0 17 15" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="1" y="1" width="15" height="13" rx="2"/><circle cx="5.5" cy="5" r="1.5"/><path d="M2 12l4-4 3 3 2-2 4 4"/></svg>';

  function group(step, title, extraClass) {
    const g = el('fieldset', 'oc-group' + (extraClass ? ' ' + extraClass : ''));
    const head = el('div', 'oc-head'); // not a <legend>: Safari draws that across the top edge of the box
    head.append(el('span', 'oc-step', String(step)), document.createTextNode(title));
    g.setAttribute('aria-label', title);
    g.append(head);
    return g;
  }

  // Radio cards bound to one hidden control. options: [{value, label, sub, icon(node|html)}]
  function radios(control, options, { list = false, name, onPick } = {}) {
    const wrap = el('div', list ? 'oc-list' : 'oc-cards');
    const group = name || 'oc-' + (++uid);
    const inputs = options.map(opt => {
      const label = el('label', list ? 'oc-row' : 'oc-card');
      const radio = el('input', 'oc-radio'); radio.type = 'radio'; radio.name = group; radio.value = opt.value;
      label.append(radio);
      if (list) label.append(el('span', 'oc-dot'));
      if (opt.icon) {
        const ic = el('span', 'oc-icon');
        if (typeof opt.icon === 'string') ic.innerHTML = opt.icon; else ic.append(opt.icon);
        label.append(ic);
      }
      label.append(el('b', 'oc-name', opt.label));
      if (opt.sub) label.append(el('small', 'oc-sub', opt.sub));
      radio.addEventListener('change', () => {
        if (!radio.checked) return;
        control.value = opt.value; fire(control); save(control.id || control.name, opt.value); onPick?.(opt.value);
      });
      wrap.append(label);
      return radio;
    });
    const sync = () => {
      for (const r of inputs) { r.checked = String(control.value) === r.value; r.closest('label').classList.toggle('on', r.checked); }
    };
    watchValue(control, sync); sync();
    return { node: wrap, sync };
  }

  function restore(control) {
    const key = control.id || control.name, saved = remember()[key];
    if (saved == null) return;
    if (control.tagName === 'SELECT' && ![...control.options].some(o => o.value === saved)) return;
    control.value = saved; fire(control);
  }

  function summary(form, title) {
    const box = el('div', 'oc-summary');
    const line = el('span', 'oc-summary-line');
    box.append(el('b', 'oc-summary-title', title), line);
    const bar = form.querySelector(':scope > .bar');
    if (bar) box.append(bar);
    return { box, line };
  }

  // ---------- Images, JPG, PNG and WebP to PDF ----------
  function images(form) {
    const size = document.getElementById('f-size'), orient = document.getElementById('f-orientation'), margin = document.getElementById('f-margin');
    if (!size || !orient || !margin) return;
    [size, orient, margin].forEach(restore);
    const row = el('div', 'oc-layout');
    const g1 = group(1, 'Page size');
    const sizes = radios(size, [
      { value: 'a4', label: 'A4', sub: '210 × 297 mm', icon: pageIcon },
      { value: 'a3', label: 'A3', sub: '297 × 420 mm', icon: pageIcon },
      { value: 'letter', label: 'US Letter', sub: '8.5 × 11 in', icon: pageIcon },
      { value: 'image', label: 'Match image', sub: 'photo size', icon: photoIcon }
    ], { list: true });
    g1.append(sizes.node);
    const g2 = group(2, 'Orientation', 'oc-orient');
    const orients = radios(orient, [
      { value: 'portrait', label: 'Portrait', sub: 'tall', icon: '<i class="oc-sheet oc-sheet-tall"></i>' },
      { value: 'landscape', label: 'Landscape', sub: 'wide', icon: '<i class="oc-sheet oc-sheet-wide"></i>' }
    ]);
    const orientNote = el('small', 'oc-note', 'Each page follows its photo.');
    g2.append(orients.node, orientNote);

    const g3 = group(3, 'Margin', 'oc-margin');
    const picks = el('div', 'oc-picks');
    const PICKS = [['None', 0], ['Small', 5], ['Medium', 10], ['Large', 20]];
    const pickButtons = PICKS.map(([label, mm]) => {
      const b = el('button', 'oc-pick', label); b.type = 'button'; b.dataset.mm = mm;
      b.setAttribute('aria-label', label + ' margin, ' + mm + ' mm');
      b.onclick = () => setMargin(mm);
      picks.append(b); return b;
    });
    const body = el('div', 'oc-margin-body');
    const preview = el('div', 'oc-preview'), sheet = el('div', 'oc-preview-sheet'), photo = el('div', 'oc-preview-photo');
    photo.innerHTML = photoIcon; sheet.append(photo);
    const previewLabel = el('small', 'oc-preview-label');
    preview.append(sheet, previewLabel);
    const sliderWrap = el('div', 'oc-slider');
    const bubble = el('span', 'oc-bubble');
    const range = el('input', 'oc-range'); range.type = 'range'; range.min = 0; range.max = 50; range.step = 1;
    range.setAttribute('aria-label', 'Margin in millimetres');
    const ticks = el('div', 'oc-ticks'), nums = el('div', 'oc-nums');
    for (let v = 0; v <= 50; v += 5) { const t = el('span', v % 10 ? 'oc-tick' : 'oc-tick oc-tick-major'); t.style.left = v * 2 + '%'; ticks.append(t); }
    for (let v = 0; v <= 50; v += 10) { const t = el('span', '', String(v)); t.style.left = v * 2 + '%'; nums.append(t); }
    const bubbleTrack = el('div', 'oc-bubble-track'); bubbleTrack.append(bubble);
    sliderWrap.append(bubbleTrack, range, ticks, nums);
    body.append(preview, sliderWrap);
    g3.append(picks, body);

    function setMargin(mm) { margin.value = String(mm); fire(margin); save(margin.id, String(mm)); }
    range.addEventListener('input', () => setMargin(Number(range.value)));
    const { box, line } = summary(form, 'Your PDF');
    row.append(g1, g2, g3, box);
    const oldRow = form.querySelector('.frow');
    form.prepend(row);
    if (oldRow) oldRow.hidden = true;
    form.classList.add('oc-form');

    const names = { a4: 'A4', a3: 'A3', letter: 'US Letter', image: 'Photo size' };
    const ratio = { a4: 297 / 210, a3: 420 / 297, letter: 11 / 8.5 };
    function count() {
      const grid = document.querySelector('.conversion-grid');
      if (!grid) return 0;
      return grid.querySelectorAll('input[type=checkbox]:checked').length;
    }
    function render() {
      const mm = Math.max(0, Math.min(50, Number(margin.value) || 0));
      range.value = mm;
      if (bubble.textContent !== mm + ' mm') bubble.textContent = mm + ' mm';
      bubble.style.left = (mm * 2) + '%';
      range.style.setProperty('--fill', (mm * 2) + '%');
      for (const b of pickButtons) { const on = Number(b.dataset.mm) === mm; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }
      const match = size.value === 'image';
      g2.classList.toggle('oc-disabled', match);
      orients.node.querySelectorAll('input').forEach(r => { r.disabled = match; });
      orientNote.hidden = !match;
      const landscape = !match && orient.value === 'landscape';
      const r = ratio[size.value] || 1.3;
      const longSide = 70, shortSide = Math.round(longSide / r);
      sheet.style.width = (landscape ? longSide : shortSide) + 'px';
      sheet.style.height = (landscape ? shortSide : longSide) + 'px';
      const pageMm = (size.value === 'a3' ? 297 : size.value === 'letter' ? 215.9 : 210);
      const pad = match ? mm / 6 : (mm / pageMm) * (landscape ? longSide : shortSide);
      sheet.style.padding = Math.max(0, pad).toFixed(1) + 'px';
      const label = match ? 'Photo size' : names[size.value] + ' · ' + (landscape ? 'Landscape' : 'Portrait');
      if (previewLabel.textContent !== label) previewLabel.textContent = label;
      const n = count();
      const text = (n ? n + (n === 1 ? ' page · ' : ' pages · ') : '') + names[size.value] + (match ? '' : ' · ' + (landscape ? 'Landscape' : 'Portrait')) + ' · ' + (mm ? mm + ' mm margin' : 'no margin');
      if (line.textContent !== text) line.textContent = text;
    }
    watchValue(size, render); watchValue(orient, render); watchValue(margin, render);
    document.addEventListener('change', e => { if (e.target.closest?.('.conversion-grid')) render(); });
    let pending = false;
    new MutationObserver(list => {
      if (pending || !list.some(m => m.target.closest?.('.conversion-grid') || [...m.addedNodes].some(n => n.classList?.contains('conversion-grid')))) return;
      pending = true; requestAnimationFrame(() => { pending = false; render(); });
    }).observe(document.getElementById('finish'), { childList: true, subtree: true });
    render();
  }

  // ---------- Quality cards (PDF to JPG/PNG/WebP, Grayscale, Redact) ----------
  function quality(control, opts, title) {
    restore(control);
    const g = group(1, title, 'oc-quality');
    g.append(radios(control, opts).node);
    return g;
  }
  function pdfToImages() {
    const scale = document.getElementById('f-scale');
    if (!scale) return;
    const field = scale.closest('.ff');
    const g = quality(scale, [
      { value: '1', label: 'Low', sub: 'small files', icon: gridIcon(2) },
      { value: '1.5', label: 'Standard', sub: 'good for most', icon: gridIcon(3) },
      { value: '2', label: 'High', sub: 'for printing', icon: gridIcon(5) },
      { value: '3', label: 'Very high', sub: 'large files', icon: gridIcon(8) }
    ], 'Image quality');
    field.hidden = true;
    const form = scale.closest('form');
    if (form && fieldOf('range')) { imagePages(form, g); return; }
    field.parentNode.insertBefore(g, field);
    g.querySelector('.oc-step')?.remove();
  }
  function selectQuality(select, labels, title) {
    if (!select) return;
    const icons = [gridIcon(2), gridIcon(3), gridIcon(5)];
    const opts = [...select.options].map((o, i) => ({ value: o.value, label: labels[i][0], sub: labels[i][1], icon: icons[i] }));
    const field = select.closest('.ff');
    const g = quality(select, opts, title);
    g.querySelector('.oc-step')?.remove();
    field.hidden = true;
    field.parentNode.insertBefore(g, field);
  }

  // ---------- Shared pieces for Stage 1.43 ----------
  // Quick-pick pills. items: [[label, value]]; isOn(value) decides the highlighted one.
  function pillRow(items, onPick, extraClass) {
    const wrap = el('div', 'oc-picks' + (extraClass ? ' ' + extraClass : ''));
    const buttons = items.map(([label, value, aria]) => {
      const b = el('button', 'oc-pick', label); b.type = 'button'; b.dataset.value = value;
      if (aria) b.setAttribute('aria-label', aria);
      b.onclick = () => onPick(value);
      wrap.append(b); return b;
    });
    const sync = isOn => buttons.forEach(b => { const on = isOn(b.dataset.value); b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
    return { node: wrap, sync };
  }
  // Slider with a value bubble, tick marks and numbers. marks: values that get a number.
  function slider({ min, max, step = 1, marks, minor, label, onInput }) {
    const wrap = el('div', 'oc-slider');
    const bubble = el('span', 'oc-bubble');
    const range = el('input', 'oc-range'); range.type = 'range'; range.min = min; range.max = max; range.step = step;
    range.setAttribute('aria-label', label);
    const pos = v => ((v - min) / (max - min) * 100);
    const ticks = el('div', 'oc-ticks'), nums = el('div', 'oc-nums');
    for (const v of minor || []) { const t = el('span', 'oc-tick'); t.style.left = pos(v) + '%'; ticks.append(t); }
    for (const v of marks) {
      const t = el('span', 'oc-tick oc-tick-major'); t.style.left = pos(v) + '%'; ticks.append(t);
      const n = el('span', '', String(v)); n.style.left = pos(v) + '%'; nums.append(n);
    }
    const track = el('div', 'oc-bubble-track'); track.append(bubble);
    wrap.append(track, range, ticks, nums);
    range.addEventListener('input', () => onInput(Number(range.value)));
    const show = (value, text) => {
      const v = Math.max(min, Math.min(max, value));
      range.value = v;
      if (bubble.textContent !== text) bubble.textContent = text;
      bubble.style.left = pos(v) + '%';
      range.style.setProperty('--fill', pos(v) + '%');
    };
    return { node: wrap, show };
  }
  // A panel (white box) inside a group: optional pills on top, then content.
  function panel(...kids) { const p = el('div', 'oc-panel'); p.append(...kids.filter(Boolean)); return p; }
  function setField(control, value) { control.value = String(value); fire(control); }
  // "More options" fold for the settings that rarely change.
  function more(nodes, title = 'More options') {
    const d = el('details', 'oc-more');
    const s = el('summary', '', title);
    const body = el('div', 'oc-more-body');
    nodes.filter(Boolean).forEach(n => body.append(n));
    d.append(s, body);
    return d;
  }
  const fieldOf = id => document.getElementById('f-' + id);
  const wrapOf = id => fieldOf(id)?.closest('.ff');
  // File name, pages and size from the file line above the settings.
  function fileFacts() {
    const info = [...document.querySelectorAll('.finish-file')].find(n => !n.hidden && n.textContent.trim()) || document.querySelector('.finish-file');
    const name = info?.querySelector('strong')?.textContent || '';
    const all = info?.textContent || '';
    const pages = Number((all.match(/(\d+)\s+pages?/) || [])[1]) || (document.querySelector('#finish .conversion-strip, #finish .conversion-grid')?.children.length || 0);
    const size = (all.match(/([\d.]+\s*[KM]B)/) || [])[1] || '';
    return { name, pages, size };
  }
  function onFileChange(fn) {
    document.querySelectorAll('.finish-file').forEach(info => new MutationObserver(fn).observe(info, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['hidden'] }));
    const strip = document.querySelector('#finish .conversion-strip, #finish .conversion-grid');
    if (strip) { let pending = false; new MutationObserver(() => { if (pending) return; pending = true; requestAnimationFrame(() => { pending = false; fn(); }); }).observe(strip, { childList: true }); }
  }
  const pagesText = n => n ? n + (n === 1 ? ' page' : ' pages') : '';
  function mount(form, layoutClass, groups, box, hide = ':scope > .frow, :scope > .fcheck, :scope > #wm-text, :scope > #wm-image, :scope > .fnote') {
    const layout = el('div', 'oc-layout ' + layoutClass);
    layout.append(...groups.filter(Boolean), box);
    form.querySelectorAll(hide).forEach(n => { n.hidden = true; n.classList.add('oc-old'); });
    const first = form.querySelector(':scope > textarea, :scope > .ff:has(textarea)');
    if (first) first.after(layout); else form.prepend(layout);
    form.classList.add('oc-form');
    return layout;
  }
  // Cards that need a small drawing: a sheet with an optional coloured edge / inner box.
  const sheetSvg = (w, h, extra = '') => `<svg viewBox="0 0 ${w + 4} ${h + 4}" width="${w + 4}" height="${h + 4}" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="2" y="2" width="${w}" height="${h}" rx="2"/>${extra}</svg>`;
  function layoutIcon(n) {
    const [c, r] = { 2: [1, 2], 4: [2, 2], 6: [2, 3], 9: [3, 3], 12: [3, 4], 16: [4, 4] }[n];
    const w = 26, h = 34, pad = 3, cw = (w - pad * 2) / c, ch = (h - pad * 2) / r;
    let cells = '';
    for (let y = 0; y < r; y++) for (let x = 0; x < c; x++) cells += `<rect x="${2 + pad + x * cw + 0.8}" y="${2 + pad + y * ch + 0.8}" width="${cw - 1.6}" height="${ch - 1.6}" rx="0.6" class="oc-cell" stroke="none"/>`;
    return sheetSvg(w, h, cells);
  }
  const dashedPage = '<svg viewBox="0 0 14 17" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-dasharray="2 1.6"><path d="M2 1h10v15H2z"/></svg>';

  // ---------- Compress PDF ----------
  function compress(form) {
    const level = fieldOf('level');
    if (!level) return;
    const g = group(1, 'How small?', 'oc-compress');
    const bar = pct => '<i class="oc-meter"><i style="width:' + pct + '%"></i></i>';
    const cards = radios(level, [
      { value: 'low', label: 'Light', sub: 'Best quality · smaller file', use: 'For printing', pct: 30 },
      { value: 'mid', label: 'Balanced', sub: 'Good quality · much smaller', use: 'For email and sharing', pct: 62, badge: 'Recommended' },
      { value: 'high', label: 'Strong', sub: 'Lower quality · smallest file', use: 'For upload limits', pct: 90 }
    ].map(o => ({ ...o })));
    // Add the strength bar, the "for ..." line and the Recommended badge to each card.
    const defs = { low: ['For printing', 30], mid: ['For email and sharing', 62, 'Recommended'], high: ['For upload limits', 90] };
    cards.node.querySelectorAll('.oc-card').forEach(card => {
      const [use, pct, badge] = defs[card.querySelector('input').value];
      if (badge) card.querySelector('.oc-name').append(el('span', 'oc-badge', badge));
      const m = el('span', 'oc-meter-wrap'); m.innerHTML = bar(pct);
      card.append(m, el('small', 'oc-use', use));
    });
    g.append(cards.node, el('small', 'oc-note oc-note-wide', 'Text stays sharp and selectable on every level. Only pictures are made smaller.'));
    const { box, line } = summary(form, 'Your PDF');
    mount(form, 'oc-layout-compress', [g], box);
    // The bar above already shows the file name, pages and size, so this says what the button will do.
    const says = { low: 'Light: best quality, smaller file', mid: 'Balanced: good quality, much smaller', high: 'Strong: lower quality, smallest file' };
    const render = () => { line.textContent = says[level.value]; };
    watchValue(level, render); render();
  }

  // ---------- Slim settings row: small cards beside each other (PDF to Word, PDF to Excel, Watermark, Page numbers, Crop, Resize) ----------
  const box = (title, icon) => {
    const set = el('fieldset', 'os-set'), head = el('div', 'os-title');
    set.setAttribute('aria-label', title);
    head.innerHTML = LINE[icon]; head.append(title);
    const row = el('div', 'os-row'); set.append(head, row);
    return { set, row };
  };
  const segment = (row, name, text, pick) => {
    const label = el('label', 'os-seg'), radio = el('input', 'oc-radio');
    radio.type = 'radio'; radio.name = name;
    radio.addEventListener('change', () => { if (radio.checked) pick(); });
    label.append(radio, el('span', '', text)); row.append(label);
    return radio;
  };

  // ---------- Watermark, Add page numbers, Crop and Resize: the row above, the pages on the left, the page itself on the right ----------
  const mmToPt = mm => Math.round(mm * 72 / 25.4), ptToMm = pt => Math.round(pt * 25.4 / 72);
  /** Joined buttons that set a control. options: [value, text] */
  function joined(title, icon, control, options) {
    const { set, row } = box(title, icon), name = 'os-' + (++uid);
    const list = options.map(([value, text]) => segment(row, name, text, () => setField(control, value)));
    const sync = () => list.forEach((radio, i) => { radio.checked = control.value === options[i][0]; radio.parentElement.classList.toggle('on', radio.checked); });
    watchValue(control, sync); sync();
    return { set, row };
  }
  /** A card with the page's own controls in one line. */
  function plain(title, icon, ...controls) {
    const { set, row } = box(title, icon);
    row.className = 'os-line'; row.append(...controls);
    return set;
  }
  function named(id, label, cls = 'os-input') {
    const control = fieldOf(id);
    control.classList.add(...cls.split(' ')); control.setAttribute('aria-label', label);
    return control;
  }
  /** Font, size and colour. The colour button of color-picker.js moves along with its input. */
  function lettering(what) {
    const colour = named('color', 'Colour', 'color-native'), button = colour.nextElementSibling;
    return plain('Font, size, colour', 'letters', named('font', 'Font', 'os-input os-font'), named('size', what + ' size in points', 'os-input os-number'),
      ...[colour, button?.matches('.swatch-button') && button].filter(Boolean));
  }
  /** A small slider with its value beside it; read and write turn the control's value into the slider's. */
  function measure(title, icon, control, { min, max, step = 1, label, unit, read = Number, write = v => v }) {
    const range = el('input', 'oc-range'), value = el('b', 'os-value');
    range.type = 'range'; range.min = min; range.max = max; range.step = step; range.setAttribute('aria-label', label);
    range.addEventListener('input', () => setField(control, write(Number(range.value))));
    const show = () => {
      const v = read(control.value), at = Math.max(min, Math.min(max, v)), text = v + unit;
      if (Number(range.value) !== at) range.value = at;
      range.style.setProperty('--fill', (at - min) / (max - min) * 100 + '%'); range.setAttribute('aria-valuetext', text);
      if (value.textContent !== text) value.textContent = text;
    };
    watchValue(control, show); show();
    return plain(title, icon, range, value);
  }
  /** Every page, or typed page numbers. */
  function pageChoice() {
    const range = fieldOf('range'), { set, row } = box('Pages', 'pages'), name = 'os-' + (++uid), typed = el('input', 'os-pages');
    let choosing = false;
    typed.type = 'text'; typed.placeholder = 'e.g. 1-3, 5'; typed.setAttribute('aria-label', 'Pages, for example 1-3, 5, 8-10');
    const all = segment(row, name, 'All', () => { choosing = false; setField(range, ''); });
    const some = segment(row, name, 'Select…', () => { choosing = true; typed.hidden = false; typed.focus(); show(); setTimeout(() => { if (choosing) typed.focus(); }); }); // Safari gives the focus back to the button first
    typed.addEventListener('input', () => setField(range, typed.value));
    set.append(typed);
    function show() {
      const v = range.value.trim(), active = document.activeElement === typed;
      if (!v && !active) choosing = false; // Reset, Start Over, or left empty
      const on = choosing || v !== '';
      all.checked = !on; some.checked = on; typed.hidden = !on;
      all.parentElement.classList.toggle('on', !on); some.parentElement.classList.toggle('on', on);
      if (!active) typed.value = v;
      const n = fileFacts().pages, text = n > 1 ? 'All (1-' + n + ')' : 'All', label = all.nextElementSibling;
      if (label.textContent !== text) label.textContent = text;
    }
    watchValue(range, show); onFileChange(show); show();
    return set;
  }
  function markLayout(form, sets, extra, top) {
    const layout = el('div', 'os-layout os-mark'), row = el('div', 'os-sets'), foot = el('div', 'os-foot');
    row.append(...sets);
    foot.innerHTML = LINE.info; 
    const says = el('div', 'os-says'); says.append(document.querySelector('.live-preview-status'), ...[extra].filter(Boolean)); foot.append(says);
    layout.append(row, form.querySelector(':scope > .bar'), foot);
    if (top) { layout.prepend(top); layout.classList.add('os-topped'); }
    [...form.children].forEach(n => { n.hidden = true; n.classList.add('oc-old'); });
    form.prepend(layout); form.classList.add('oc-form', 'os-form');
  }
  const SPOTS = { tl: 'Top left', tc: 'Top centre', tr: 'Top right', bl: 'Bottom left', bc: 'Bottom centre', br: 'Bottom right' };
  function numbers(form) {
    const position = fieldOf('position'), where = box('Where', 'spot'), name = 'os-' + (++uid);
    where.row.className = 'os-spots';
    const spots = Object.entries(SPOTS).map(([value, label]) => {
      const radio = segment(where.row, name, '1', () => setField(position, value)), spot = radio.parentElement;
      spot.className = 'os-spot'; spot.title = label; radio.value = value; radio.setAttribute('aria-label', label);
      return radio;
    });
    const showSpot = () => spots.forEach(radio => { radio.checked = radio.value === position.value; radio.parentElement.classList.toggle('on', radio.checked); });
    watchValue(position, showSpot); showSpot();
    const skip = fieldOf('skipFirst').closest('.fcheck');
    skip.lastChild.textContent = ' Skip page 1'; skip.title = 'Do not number the first page';
    markLayout(form, [where.set,
      joined('Style', 'words', fieldOf('format'), [['n', '3'], ['pn', 'Page 3'], ['of', '3 / 10'], ['pof', 'Page 3 of 10']]).set,
      lettering('Number'),
      measure('From edge', 'edge', fieldOf('margin'), { min: 2, max: 50, label: 'Distance from the page edge in millimetres', unit: ' mm', read: v => ptToMm(Number(v) || 28), write: mmToPt }),
      plain('First number', 'first', named('start', 'First number', 'os-input os-number'), skip),
      pageChoice()]);
  }
  function watermark(form) {
    const type = fieldOf('type'), file = fieldOf('image');
    const words = plain('Words', 'words', named('text', 'Watermark text')), font = lettering('Text');
    words.classList.add('os-wide');
    const choose = el('label', 'os-choose'), chosen = el('span', '', 'Choose PNG or JPG…');
    file.className = 'oc-radio'; file.setAttribute('aria-label', 'Watermark picture, PNG or JPG');
    choose.append(file, chosen);
    const picture = plain('Picture', 'pictures', choose);
    picture.classList.add('os-wide');
    const width = measure('Width', 'width', fieldOf('imageWidth'), { min: 5, max: 100, label: 'Picture width in percent of the page', unit: '%' });
    const angle = joined('Angle', 'angle', fieldOf('angle'), [['0', '00°'], ['45', '45°'], ['90', '90°']]);
    const turn = el('div', 'os-line'); angle.row.replaceWith(turn);
    turn.append(angle.row, named('angle', 'Angle in degrees', 'os-input os-number'));
    markLayout(form, [
      joined('Type', 'letter', type, [['text', 'Text'], ['image', 'Picture']]).set, words, picture, font, width,
      measure('Strength', 'strength', fieldOf('opacity'), { min: 5, max: 100, step: 5, label: 'Watermark strength (opacity) in percent', unit: '%' }),
      angle.set,
      joined('Place', 'place', fieldOf('where'), [['center', 'Centre'], ['tile', 'Repeat']]).set,
      pageChoice()]);
    const show = () => {
      const pic = type.value === 'image', name = file.files[0]?.name || 'Choose PNG or JPG…';
      words.hidden = font.hidden = pic; picture.hidden = width.hidden = !pic;
      if (chosen.textContent !== name) chosen.textContent = name;
    };
    watchValue(type, show); file.addEventListener('change', show); watchValue(file, show); show();
  }


  // ---------- Stage 1.43 part 2 ----------
  const SIZE_ROWS = {
    original: { value: 'original', label: 'Keep each size', sub: 'as is', icon: dashedPage },
    a4: { value: 'a4', label: 'A4', sub: '210 × 297 mm', icon: pageIcon },
    a3: { value: 'a3', label: 'A3', sub: '297 × 420 mm', icon: pageIcon },
    letter: { value: 'letter', label: 'US Letter', sub: '8.5 × 11 in', icon: pageIcon },
    legal: { value: 'legal', label: 'US Legal', sub: '8.5 × 14 in', icon: pageIcon }
  };
  const SIZE_NAMES = { original: 'each size kept', a4: 'A4', a3: 'A3', letter: 'US Letter', legal: 'US Legal' };
  function orientCards(control) {
    return radios(control, [
      { value: 'portrait', label: 'Portrait', sub: 'tall', icon: '<i class="oc-sheet oc-sheet-tall"></i>' },
      { value: 'landscape', label: 'Landscape', sub: 'wide', icon: '<i class="oc-sheet oc-sheet-wide"></i>' }
    ]);
  }

  // Text to PDF: page size, font size, margin
  function textPdf(form) {
    const size = fieldOf('size'), font = fieldOf('fontSize'), margin = fieldOf('margin');
    if (!size || !font || !margin) return;
    const g1 = group(1, 'Page size');
    g1.append(radios(size, [SIZE_ROWS.a4, SIZE_ROWS.letter], { list: true }).node);
    const g2 = group(2, 'Font size');
    const fPills = pillRow([['Small', 10], ['Normal', 12], ['Large', 16]], v => setField(font, v));
    const fSlider = slider({ min: 6, max: 48, marks: [6, 12, 24, 36, 48], label: 'Font size in points', onInput: v => setField(font, v) });
    g2.append(panel(fPills.node, fSlider.node));
    const g3 = group(3, 'Margin');
    const mPills = pillRow([['Narrow', 10], ['Normal', 20], ['Wide', 30]], v => setField(margin, v));
    const mSlider = slider({ min: 5, max: 50, marks: [5, 10, 20, 30, 40, 50], label: 'Margin in millimetres', onInput: v => setField(margin, v) });
    g3.append(panel(mPills.node, mSlider.node));
    const { box, line } = summary(form, 'Your PDF');
    mount(form, 'oc-layout-text', [g1, g2, g3], box, ':scope > .frow');
    function render() {
      const pt = Number(font.value) || 12, mm = Number(margin.value) || 20;
      fSlider.show(pt, pt + ' pt'); fPills.sync(v => Number(v) === pt);
      mSlider.show(mm, mm + ' mm'); mPills.sync(v => Number(v) === mm);
      const text = [SIZE_NAMES[size.value], pt + ' pt', mm + ' mm margin'].join(' · ');
      if (line.textContent !== text) line.textContent = text;
    }
    [size, font, margin].forEach(c => watchValue(c, render)); render();
  }

  // Resize PDF: page size, orientation, content, in the slim row above the page
  function resize(form) {
    const size = fieldOf('size'), orient = fieldOf('orientation'), fit = fieldOf('fit');
    if (!size || !orient || !fit) return;
    const detected = form.querySelector(':scope > .fnote'), way = joined('Orientation', 'turn', orient, [['portrait', 'Portrait'], ['landscape', 'Landscape']]).set;
    const paper = joined('Page size', 'pages', size, [['original', 'Keep size'], ['a4', 'A4'], ['a3', 'A3'], ['letter', 'Letter'], ['legal', 'Legal']]).set;
    paper.classList.add('os-wide');
    const content = joined('Content', 'pictures', fit, [['contain', 'Fit whole page'], ['cover', 'Fill page']]).set;
    markLayout(form, [paper, way, content], detected);
    const render = () => { // a page that keeps its size keeps its shape, and always fits
      for (const set of [way, content]) {
        set.classList.toggle('os-off', size.value === 'original');
        set.querySelectorAll('input').forEach(radio => { radio.disabled = size.value === 'original'; });
      }
    };
    watchValue(size, render); render();
  }

  // Crop PDF: four picture cards in the look of Split PDF. Teal pages go in, the dashed line is the crop, orange pages come out.
  const cropArt = (() => {
    const lines = (x, y, w, h, n, cls = 'cc-text') => Array.from({ length: n }, (_, i) => `<path class="${cls}" d="M${x} ${y + i * h / (n - 1)}h${i === n - 1 ? w * .6 : w}"/>`).join('');
    const sheet = (x, y, w, h, cls = 'cc-in') => `<path class="${cls}" d="M${x + 2} ${y}h${w - 8}l6 6v${h - 8}q0 2-2 2h${4 - w}q-2 0-2-2v${4 - h}q0-2 2-2zM${x + w - 6} ${y}v6h6"/>`;
    const dashed = (x, y, w, h) => `<rect class="cc-cut" x="${x}" y="${y}" width="${w}" height="${h}"/>`;
    const cropped = (x, top, right, bottom, left, n = 4) => sheet(x, 6, 36, 46) + dashed(x + left, 6 + top, 36 - left - right, 46 - top - bottom) + lines(x + left + 3.5, 11 + top, 29 - left - right, 36 - top - bottom, n);
    const result = (x, w, h, n = 4) => `<rect class="cc-out" x="${x}" y="${29 - h / 2}" width="${w}" height="${h}" rx="2"/>` + lines(x + 3.5, 34 - h / 2, w - 7, h - 10, n, 'cc-out-text');
    const arrow = x => `<path class="cc-line" d="M${x} 29h17m-5-5 5 5-5 5"/>`;
    const push = (x, y, dx, dy) => `<path class="cc-push" d="M${x - dx * 7} ${y - dy * 7}L${x} ${y}M${x - dx * 3 - dy * 3} ${y - dy * 3 - dx * 3}L${x} ${y}L${x - dx * 3 + dy * 3} ${y - dy * 3 + dx * 3}"/>`;
    const hand = [[92, 14], [116, 14], [92, 44], [116, 44]].map(([x, y]) => `<rect class="cc-handle" x="${x - 2.3}" y="${y - 2.3}" width="4.6" height="4.6"/>`).join('')
      + '<path class="cc-mouse" d="M116 42l3.4 15 3.7-4.6 5 7 3-2.2-5-6.8 5.6-1.6z"/>';
    const same = [8, 6, 8, 6], draw = body => `<svg viewBox="0 0 250 60" aria-hidden="true">${body}</svg>`;
    return {
      shared: draw([4, 45, 86].map(x => cropped(x, ...same)).join('') + hand + arrow(136) + [164, 193, 222].map(x => result(x, 24, 30)).join('')),
      auto: draw(sheet(65, 1, 44, 56) + dashed(76, 12, 22, 34) + lines(79.5, 17, 15, 24, 5) + push(87, 10.5, 0, 1) + push(87, 47.5, 0, -1) + push(74.5, 29, 1, 0) + push(99.5, 29, -1, 0) + arrow(125) + result(161, 24, 36, 5)),
      individual: draw(cropped(8, 5, 18, 5, 4) + cropped(49, 5, 4, 24, 4, 3) + cropped(90, 18, 4, 5, 10, 3) + arrow(140) + result(168, 16, 36) + result(190, 28, 17, 3) + result(224, 22, 23, 3)),
      pages: draw([1, 2, 3, 4, 5, 6].map((n, i) => { const x = 20 + i * 36, on = n === 1 || n === 3 || n === 4; return sheet(x, 8, 30, 42, on ? 'cc-in' : 'cc-rest') + (on ? dashed(x + 5, 15, 20, 28) : '') + `<text class="${on ? '' : 'cc-rest-no'}" x="${x + 15}" y="33.500">${n}</text>`; }).join(''))
    };
  })();
  function cropCards(mode) {
    const fit = fieldOf('cropFit'), typed = named('cropPages', 'Pages to crop, for example 1, 3-4, 8-10', 'cc-pages'), cards = el('div', 'cc-cards'), name = 'os-' + (++uid);
    cards.setAttribute('role', 'radiogroup'); cards.setAttribute('aria-label', 'How to crop');
    const choose = value => { if (mode.value !== value) setField(mode, value); };
    const card = (value, title, about, ...extra) => {
      const node = el('div', 'cc-card'), words = el('div', 'cc-words'), head = el('div', 'cc-title'), label = el('label', 'cc-pick'), radio = el('input', 'oc-radio');
      radio.type = 'radio'; radio.name = name; radio.value = value;
      radio.addEventListener('change', () => { if (radio.checked) choose(value); });
      label.append(radio, el('span', '', title)); head.append(label, ...extra);
      words.append(head, typeof about === 'string' ? el('small', '', about) : about);
      node.innerHTML = cropArt[value]; node.append(words); cards.append(node);
      return { node, radio, label };
    };
    const sizes = joined('', 'width', fit, [['same', 'Same size'], ['each', 'Each page']]).row;
    sizes.setAttribute('role', 'group'); sizes.setAttribute('aria-label', 'Auto-fit size');
    sizes.addEventListener('click', () => choose('auto'));
    const all = [card('shared', 'Same crop on all pages', 'Draw one box, every page gets it'), card('auto', 'Auto-fit content', 'Cuts the empty white margins', sizes),
      card('individual', 'Page by page', 'A different crop on each page'), card('pages', 'Selected pages', document.querySelector('.crop-pages-note'), typed)];
    typed.addEventListener('click', () => { if (mode.value !== 'pages') { choose('pages'); typed.select(); } });
    typed.addEventListener('input', () => choose('pages'));
    all[3].label.addEventListener('click', event => { if (event.detail && matchMedia('(hover: hover)').matches) setTimeout(() => typed.select()); }); // ready to type the pages
    const sync = () => all.forEach(({ node, radio }) => { radio.checked = radio.value === mode.value; node.classList.toggle('on', radio.checked); });
    watchValue(mode, sync); sync();
    return cards;
  }
  // Below the cards: the part to keep, the margins in numbers, what happens to the outside, and all pages in one picture
  function crop(form) {
    const mode = fieldOf('cropMode'), save = fieldOf('cropSave'), unit = fieldOf('cropUnit'), one = name => document.querySelector(name);
    if (!mode || !save || !unit || !one('.crop-reset')) return;
    const sides = [...document.querySelectorAll('.crop-side')].map(input => {
      const label = el('label', 'crop-side-label', input.dataset.side);
      input.classList.add('os-input', 'os-number'); label.append(input);
      return label;
    });
    const units = joined('', 'width', unit, [['mm', 'mm'], ['inch', 'inch']]).row, margins = plain('Margins to cut', 'width', ...sides, units);
    margins.classList.add('crop-margins');
    const about = el('span', 'os-about');
    markLayout(form, [
      plain('Part to keep', 'pages', one('.crop-readout'), one('.crop-reset')), margins,
      joined('Outside part', 'place', save, [['text', 'Hide, keep text'], ['remove', 'Remove for good']]).set,
      plain('View', 'copies', one('.crop-all'))], about, cropCards(mode));
    const say = () => {
      about.textContent = save.value === 'text' ? 'Text stays sharp and selectable. The outside part is hidden but still inside the file: for private information choose Remove for good.'
        : 'The outside part is gone for good. Cropped pages become pictures, so their text can no longer be selected.';
    };
    watchValue(save, say); say();
  }

  // Pages per sheet: how many, paper, orientation, order, direction and borders
  function pagesPerSheet(form) {
    const count = document.getElementById('sheet-count'), paper = document.getElementById('sheet-paper'),
      orient = document.getElementById('sheet-orientation'), order = document.getElementById('sheet-order'), border = document.getElementById('sheet-border');
    if (!count || !paper || !orient || !order) return;
    const g1 = group(1, 'How many', 'oc-count');
    g1.append(radios(count, [2, 4, 6, 9, 12, 16].map(n => ({ value: String(n), label: String(n), sub: 'pages', icon: layoutIcon(n) }))).node);
    const g2 = group(2, 'Paper');
    g2.append(radios(paper, [SIZE_ROWS.a4, SIZE_ROWS.a3, SIZE_ROWS.letter], { list: true }).node);
    const g3 = group(3, 'Orientation', 'oc-orient');
    g3.append(orientCards(orient).node);
    // Order: Across / Down cards; right to left is a tick box in the next group.
    const g4 = group(4, 'Order', 'oc-order');
    const dirName = 'oc-dir-' + (++uid), wrap = el('div', 'oc-cards');
    const dirs = [['row', 'Across', 'left to right', '<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8h16m-4-4 4 4-4 4M3 17h16m-4-4 4 4-4 4"/></svg>'],
      ['col', 'Down', 'column first', '<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3v16m-4-4 4 4 4-4M17 3v16m-4-4 4 4 4-4"/></svg>']];
    const dirInputs = dirs.map(([value, label, sub, icon]) => {
      const card = el('label', 'oc-card'), r = el('input', 'oc-radio'); r.type = 'radio'; r.name = dirName; r.value = value;
      const ic = el('span', 'oc-icon'); ic.innerHTML = icon;
      card.append(r, ic, el('b', 'oc-name', label), el('small', 'oc-sub', sub));
      r.addEventListener('change', () => { if (r.checked) setField(order, value + '-' + (rtl.checked ? 'rtl' : 'ltr')); });
      wrap.append(card); return r;
    });
    g4.append(wrap);
    const rtlLabel = el('label', 'fcheck'), rtl = el('input'); rtl.type = 'checkbox';
    const rtlText = el('span', '', 'Right to left ');
    rtlText.append(el('span', 'oc-together', '(for Arabic, Urdu)'));
    rtlLabel.append(rtl, rtlText);
    rtl.addEventListener('change', () => setField(order, order.value.split('-')[0] + '-' + (rtl.checked ? 'rtl' : 'ltr')));
    const g5 = group(5, 'Direction & borders', 'oc-ticks-group');
    g5.append(rtlLabel, ...[border?.closest('.fcheck')].filter(Boolean));
    const { box, line } = summary(form, 'Your PDF');
    mount(form, 'oc-layout-stack oc-layout-pair oc-layout-nup', [g1, g2, g3, g4, g5], box, ':scope > .frow, :scope > h2');
    function render() {
      const [dir, side] = order.value.split('-');
      dirInputs.forEach(r => { r.checked = r.value === dir; r.closest('label').classList.toggle('on', r.checked); });
      rtl.checked = side === 'rtl';
      wrap.querySelector('.oc-sub').textContent = rtl.checked ? 'right to left' : 'left to right';
      const f = fileFacts(), per = Number(count.value) || 4;
      const sheets = f.pages ? Math.ceil(f.pages / per) : 0;
      const text = (f.pages ? pagesText(f.pages) + ' → ' + sheets + (sheets === 1 ? ' sheet' : ' sheets') + ' · ' : per + ' per sheet · ') + SIZE_NAMES[paper.value];
      if (line.textContent !== text) line.textContent = text;
    }
    [count, paper, order].forEach(c => watchValue(c, render)); onFileChange(render); render();
  }

  // Booklet: paper and binding edge
  function booklet(form) {
    const paper = form.querySelector('select[name=paper]'), binding = form.querySelector('select[name=binding]');
    if (!paper || !binding) return;
    const g1 = group(1, 'Paper');
    g1.append(radios(paper, [
      { ...SIZE_ROWS.a4, sub: 'folds to A5' }, { ...SIZE_ROWS.a3, sub: 'folds to A4' }, { ...SIZE_ROWS.letter, sub: 'folds to half letter' }
    ], { list: true }).node);
    const g2 = group(2, 'Binding', 'oc-binding');
    const book = side => `<svg viewBox="0 0 40 28" width="40" height="28" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5"><rect x="2" y="2" width="36" height="24" rx="2"/><path d="M${side === 'l' ? 3 : 37} 3v22" stroke="#e58b1e" stroke-width="3.5" stroke-linecap="round"/></svg>`;
    g2.append(radios(binding, [
      { value: 'ltr', label: 'Left edge', sub: 'most books', icon: book('l') },
      { value: 'rtl', label: 'Right edge', sub: 'Arabic, Urdu', icon: book('r') }
    ]).node);
    const { box, line } = summary(form, 'Your booklet');
    mount(form, 'oc-layout-stack', [g1, g2], box, ':scope > .frow, :scope > h2');
    function render() {
      const f = fileFacts(), sheets = f.pages ? Math.ceil(f.pages / 4) : 0;
      const text = f.pages ? pagesText(f.pages) + ' → ' + sheets + (sheets === 1 ? ' sheet' : ' sheets') + ', print both sides' : 'Print both sides, then fold';
      if (line.textContent !== text) line.textContent = text;
    }
    onFileChange(render); render();
  }

  // Compare PDF: how fussy (sensitivity) as three small cards in the options bar
  function compare() {
    const sens = document.getElementById('compare-sensitivity');
    if (!sens) return;
    const label = document.querySelector('label[for=compare-sensitivity]');
    const box = el('div', 'oc-compare');
    box.append(el('span', 'oc-compare-title', 'How fussy?'));
    const sym = t => `<span class="oc-sym" aria-hidden="true">${t}</span>`;
    box.append(radios(sens, [
      { value: '40', label: 'Major changes', sub: 'ignore tiny shifts', icon: sym('≈') },
      { value: '16', label: 'Standard', sub: 'good for most', icon: sym('=') },
      { value: '1', label: 'Exact', sub: 'every pixel', icon: sym('⌖') }
    ]).node);
    sens.hidden = true; if (label) label.hidden = true;
    sens.after(box);
  }

  // PDF to JPG/PNG/WebP: "Pages" group with All pages / Choose pages, and a summary
  function imagePages(form, qualityGroup) {
    const range = fieldOf('range');
    if (!range) return;
    const fmt = kind.toUpperCase();
    const g = group(2, 'Pages', 'oc-pages');
    const name = 'oc-pages-' + (++uid), wrap = el('div', 'oc-cards');
    const allCard = el('label', 'oc-card'), allR = el('input', 'oc-radio'); allR.type = 'radio'; allR.name = name;
    const allIc = el('span', 'oc-icon'); allIc.innerHTML = '<svg viewBox="0 0 30 20" width="30" height="20" aria-hidden="true" fill="currentColor"><rect x="2" y="3" width="11" height="14" rx="1.5"/><rect x="16" y="3" width="11" height="14" rx="1.5"/></svg>';
    allCard.append(allR, allIc, el('b', 'oc-name', 'All pages'), el('small', 'oc-sub', 'every page'));
    const chooseCard = el('label', 'oc-card oc-card-choose'), chR = el('input', 'oc-radio'); chR.type = 'radio'; chR.name = name;
    const box = el('input', 'oc-pages-box'); box.type = 'text'; box.placeholder = 'e.g. 1-3, 5, 8-10'; box.setAttribute('aria-label', 'Pages to convert, for example 1-3, 5, 8-10');
    chooseCard.append(chR, box, el('b', 'oc-name', 'Choose pages'), el('small', 'oc-sub', 'type page numbers'));
    wrap.append(allCard, chooseCard); g.append(wrap);
    let choosing = false;
    allR.addEventListener('change', () => { if (allR.checked) { choosing = false; box.value = ''; setField(range, ''); } });
    chR.addEventListener('change', () => { if (chR.checked) { choosing = true; render(); box.focus(); } });
    box.addEventListener('focus', () => { if (!choosing) { choosing = true; render(); } });
    box.addEventListener('input', () => { choosing = true; range.value = box.value; fire(range); });
    const { box: sum, line } = summary(form, 'Your images');
    const layout = el('div', 'oc-layout oc-layout-img');
    layout.append(qualityGroup, g, sum);
    const oldRow = form.querySelector(':scope > .frow');
    if (oldRow) { oldRow.hidden = true; oldRow.classList.add('oc-old'); }
    form.prepend(layout); form.classList.add('oc-form');
    function count() { const grid = document.querySelector('.conversion-grid'); return grid ? grid.querySelectorAll('input[type=checkbox]:checked').length : 0; }
    function render() {
      const v = String(range.value || '').trim();
      const chooseOn = choosing || (v !== '');
      allR.checked = !chooseOn; chR.checked = chooseOn;
      allCard.classList.toggle('on', !chooseOn); chooseCard.classList.toggle('on', chooseOn);
      if (document.activeElement !== box) box.value = v === 'none' ? '' : v;
      const n = count();
      const text = !document.querySelector('.conversion-grid') ? fmt + ' images' : n === 0 ? 'Choose at least one page' : n === 1 ? '1 ' + fmt + ' image' : n + ' ' + fmt + ' images in one ZIP';
      if (line.textContent !== text) line.textContent = text;
    }
    watchValue(range, render);
    document.addEventListener('change', e => { if (e.target.closest?.('.conversion-grid')) render(); });
    let pending = false;
    new MutationObserver(list => {
      if (pending || !list.some(m => m.target.closest?.('.conversion-grid') || [...m.addedNodes].some(n => n.classList?.contains('conversion-grid')))) return;
      pending = true; requestAnimationFrame(() => { pending = false; render(); });
    }).observe(document.getElementById('finish'), { childList: true, subtree: true });
    render();
  }

  // ---------- PDF to Word and PDF to Excel: one slim card with the file, the settings and the button ----------
  const line = inner => '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + inner + '</svg>';
  const LINE = {
    result: line('<rect x="3" y="4" width="18" height="6" rx="1"/><rect x="3" y="14" width="7" height="6" rx="1"/><path d="M14 15h7M14 19h7"/>'),
    disk: line('<path d="M4 4h13l3 3v13H4z"/><path d="M8 4v5h7V4M7.5 20v-7h9v7"/>'),
    pages: line('<path d="M6 3h8l5 5v13H6z"/><path d="M9 12h7M9 16h7"/>'),
    sheets: line('<rect x="3" y="4" width="18" height="16" rx="1.5"/><path d="M3 10h18M3 15h18M10 4v16"/>'),
    pictures: line('<rect x="3" y="4" width="18" height="16" rx="1.5"/><circle cx="9" cy="9.5" r="1.5"/><path d="M4 18l5-5 4 3 3-3 5 5"/>'),
    scans: line('<path d="M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M7 9h10M7 12h10M7 15h6"/>'),
    letter: line('<path d="M5 6V4h14v2M12 4v16M9 20h6"/>'),
    words: line('<path d="M4 7h16M4 12h16M4 17h9"/>'),
    letters: line('<path d="M3 19L8.500 5L14 19M5 14h7"/><circle cx="18" cy="16" r="3"/><path d="M21 12.500V19"/>'),
    strength: line('<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor"/>'),
    angle: line('<path d="M4 20h16M4 20L16 6M12 20a8 8 0 0 0-2.500-6"/>'),
    place: line('<rect x="4" y="3" width="16" height="18" rx="1.5"/><path d="M8 12h8"/>'),
    spot: line('<rect x="4" y="3" width="16" height="18" rx="1.5"/><path d="M10 17h4"/>'),
    edge: line('<path d="M4 4v16M8 12h12M8 12l3-3M8 12l3 3"/>'),
    width: line('<path d="M4 5v14M20 5v14M7 12h10M7 12l2-2M7 12l2 2M17 12l-2-2M17 12l-2 2"/>'),
    crop: line('<path d="M7 2v15h15M2 7h15v15"/>'),
    turn: line('<rect x="3" y="3" width="10" height="14" rx="1.5"/><path d="M16 11h5v10H8v-1"/>'),
    first: line('<path d="M9 7l3-2v14M9 19h6"/>'),
    copies: line('<rect x="3" y="8" width="12" height="13" rx="1.5"/><path d="M8 8V3h13v13h-6"/>'),
    info: line('<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.5v.1"/>')
  };
  function office(form) {
    const word = kind === 'word', pictures = fieldOf('pictures'), scans = fieldOf('scans'), content = fieldOf(word ? 'look' : 'content'), format = fieldOf('format'), sheets = fieldOf('sheets'), range = fieldOf('range');
    if (!pictures || !scans || !content || !range) return;
    [content, pictures, scans, format, sheets].filter(Boolean).forEach(restore);
    const tip = el('span', 'os-tip');
    tip.setAttribute('aria-live', 'polite');
    const say = text => { tip.textContent = text; };
    /** options: [value, short name, what it does] */
    const choice = (title, icon, control, options) => {
      const { set, row } = box(title, icon), name = 'os-' + (++uid);
      const list = options.map(([value, text, about]) => segment(row, name, text, () => { control.value = value; fire(control); save(control.id, value); say(about); }));
      const sync = () => list.forEach((r, i) => { r.checked = control.value === options[i][0]; r.parentElement.classList.toggle('on', r.checked); });
      watchValue(control, sync); sync();
      return { set, about: () => options.find(o => o[0] === control.value)?.[2] || '', off: v => { set.classList.toggle('os-off', v); list.forEach(r => { r.disabled = v; }); } };
    };
    const main = word ? choice('Result', 'result', content, [
      ['exact', 'Exact look', 'Exact look keeps every line where it is in the PDF, in text boxes. Good for forms and designs.'],
      ['edit', 'Easy to edit', 'Easy to edit makes normal paragraphs and tables. Good for letters and reports you want to rewrite.']
    ]) : choice('Result', 'result', content, [
      ['same', 'Same as PDF', 'Same as PDF keeps the columns, fonts, colours, borders and pictures.'],
      ['tables', 'Tables only', 'Tables only gives clean rows for sorting and sums. Other text on the page is left out.']
    ]);
    const saveAs = !word && choice('Save as', 'disk', format, [
      ['xlsx', 'Excel .xlsx', 'An Excel file keeps colours, pictures and sheets.'],
      ['csv', 'CSV .csv', 'A CSV file is one plain list of the tables: no colours, pictures or sheets.']
    ]);
    const sheet = !word && choice('Sheets', 'sheets', sheets, [
      ['join', 'Join lists', 'A list that runs over several pages becomes one sheet.'],
      ['pages', 'Per page', 'Every page gets a sheet of its own.'],
      ['single', 'One sheet', 'All pages come together on one sheet.']
    ]);
    const picture = choice('Pictures', 'pictures', pictures, [
      ['yes', 'Keep', 'Pictures and logos stay at their place.'],
      ['no', 'Exclude', 'Only text and tables are taken, no pictures or logos.']
    ]);
    const scan = choice('OCR (Scanned)', 'scans', scans, [
      ['read', 'Run OCR', 'Run OCR reads the English text in scanned pages on your device, 5 to 20 seconds a page.'],
      ['skip', 'Skip OCR', 'Skip OCR leaves scanned pages unread. This is faster.']
    ]);

    const pages = box('Pages', 'pages'), pageName = 'os-' + (++uid);
    let choosing = false;
    const typed = el('input', 'os-pages'); typed.type = 'text'; typed.placeholder = 'e.g. 1-3, 5'; typed.setAttribute('aria-label', 'Pages to convert, for example 1-3, 5, 8-10');
    const allR = segment(pages.row, pageName, 'All', () => { choosing = false; typed.value = ''; setField(range, ''); say('Every page is converted.'); });
    const someR = segment(pages.row, pageName, 'Select…', () => { choosing = true; showPages(); say('Type the pages, or tick them below.'); typed.focus(); });
    pages.set.append(typed);
    typed.addEventListener('input', () => { choosing = true; range.value = typed.value; fire(range); });
    const showPages = () => {
      const v = String(range.value || '').trim(), some = choosing || v !== '';
      allR.checked = !some; someR.checked = some; typed.hidden = !some;
      allR.parentElement.classList.toggle('on', !some); someR.parentElement.classList.toggle('on', some);
      if (document.activeElement !== typed) typed.value = v === 'none' ? '' : v;
    };
    watchValue(range, showPages); showPages();

    const layout = el('div', 'os-layout' + (word ? '' : ' os-excel')), sets = el('div', 'os-sets'), foot = el('div', 'os-foot'), out = el('span', 'os-out'), type = el('b');
    sets.append(...[main, saveAs, pages, sheet, picture, scan].filter(Boolean).map(s => s.set));
    out.append('Output ', type);
    const says = el('div', 'os-says'), scanTip = el('span', 'os-about', 'Scanned PDF? Clear, straight scans give the best result.');
    says.append(tip, scanTip);
    foot.innerHTML = LINE.info; foot.append(says, out);
    layout.append(sets, form.querySelector(':scope > .bar'), foot);
    form.querySelectorAll(':scope > .frow, :scope > .fnote').forEach(n => { n.hidden = true; n.classList.add('oc-old'); });
    form.prepend(layout); form.classList.add('oc-form', 'os-form');
    say(main.about());
    const fit = () => { // a CSV file is one plain list of tables
      const csv = format?.value === 'csv';
      if (!word) for (const s of [main, sheet, picture]) s.off(csv);
      const want = word ? '.docx' : csv ? '.csv' : '.xlsx';
      if (type.textContent !== want) type.textContent = want;
    };
    const showScanTip = () => { scanTip.hidden = scans.value !== 'read'; };
    watchValue(scans, showScanTip); showScanTip();
    if (format) watchValue(format, fit);
    fit();

    // The file line on top: name, size and pages. The page rebuilds this line for every new file.
    const bar = document.querySelector('.conversion-toolbar') || document.querySelector('#finish > .finish-file'), grid = document.querySelector('.conversion-grid');
    if (!bar) return;
    const card = el('div', 'os-file'), tile = el('span', 'os-tile'), names = el('span', 'os-names'), name = el('b'), facts = el('small');
    tile.innerHTML = '<img src="assets/brand/qdotpdf-file-pdf.png" alt="" width="39" height="46">'; // the file icon of the finish page
    names.append(name, facts); card.append(tile, names);
    const showFile = () => {
      const meta = bar.querySelector('.conversion-meta');
      if (!meta) return;
      if (!card.isConnected) { meta.before(card); meta.classList.add('os-meta'); choosing = false; showPages(); say(main.about()); }
      const text = meta.textContent, at = text.lastIndexOf(' · '), n = grid?.querySelectorAll(':scope > article').length;
      const title = at > 0 ? text.slice(0, at) : text, more = [at > 0 ? text.slice(at + 3) : '', n ? pagesText(n) : ''].filter(Boolean).join(' · ');
      if (name.textContent !== title) name.textContent = title;
      if (facts.textContent !== more) facts.textContent = more;
      const all = n > 1 ? 'All (1-' + n + ')' : 'All', label = allR.nextElementSibling;
      if (label.textContent !== all) label.textContent = all;
    };
    new MutationObserver(showFile).observe(bar, { childList: true, characterData: true, subtree: true });
    if (grid) new MutationObserver(showFile).observe(grid, { childList: true });
    bar.addEventListener('click', e => { if (e.target.closest('[data-job-reset]')) { choosing = false; showPages(); say(main.about()); } });
    showFile();
  }

  function start() {
    if (kind === 'word' || kind === 'excel') {
      const form = document.querySelector('#finish form.finish-form');
      if (!form || !fieldOf('scans') || !form.querySelector(':scope > .bar')) return false;
      office(form); return true;
    }
    if (kind === 'images') {
      const form = document.querySelector('#finish form.finish-form');
      if (!form || !document.getElementById('f-size')) return false;
      images(form); return true;
    }
    if (['jpg', 'png', 'webp'].includes(kind)) {
      if (!document.getElementById('f-scale')) return false;
      pdfToImages(); return true;
    }
    if (kind === 'grayscale-pdf') {
      selectQuality(document.querySelector('#print-form select[name=quality]'), [['Low', 'smaller file'], ['Standard', 'good for most'], ['High', 'for printing']], 'Image quality');
      return true;
    }
    if (['textpdf', 'resize', 'crop'].includes(kind)) {
      const form = document.querySelector('#finish form.finish-form');
      if (!form || !form.querySelector(':scope > .bar')) return false;
      ({ textpdf: textPdf, resize, crop })[kind](form); return true;
    }
    if (kind === 'pages-per-sheet') { const f = document.getElementById('sheet-form'); if (!f) return false; pagesPerSheet(f); return true; }
    if (kind === 'booklet-pdf') { const f = document.getElementById('print-form'); if (!f) return false; booklet(f); return true; }
    if (document.body.dataset.mode === 'compare') { if (!document.getElementById('compare-sensitivity')) return false; compare(); return true; }
    if (['compress', 'numbers', 'watermark'].includes(kind)) {
      const form = document.querySelector('#finish form.finish-form');
      if (!form || !form.querySelector('.bar')) return false;
      ({ compress, numbers, watermark })[kind](form); return true;
    }
    if (document.getElementById('redact-dpi')) {
      selectQuality(document.getElementById('redact-dpi'), [['Low', 'smaller file'], ['Standard', 'good for most'], ['High', 'sharpest']], 'Image quality');
      return true;
    }
    return true;
  }
  if (!start()) {
    const mo = new MutationObserver(() => { if (start()) mo.disconnect(); });
    mo.observe(document.body, { childList: true, subtree: true });
  }
})();
