// Stage 1.42: visual settings (option cards, page-size list, margin slider) on top of the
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
    const legend = el('legend', 'oc-head');
    legend.append(el('span', 'oc-step', String(step)), document.createTextNode(title));
    g.append(legend);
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

  function start() {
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
