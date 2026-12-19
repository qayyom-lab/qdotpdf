// Stage 1.47a: page rulers for Edit PDF, Sign PDF and Fill PDF Forms. A Rulers button sits next to Gridlines
// (off at first, remembered once turned on). The rulers run along the top and left of the page area, count from
// the page's top-left corner in the unit chosen in Properties (inches, cm, mm or points), and shade where the
// selected object sits.
const KEY = 'qdotpdf-edit-rulers';
const UNIT_KEY = 'qdotpdf-edit-unit';
const UNITS = { in: [72, 'in'], cm: [72 / 2.54, 'cm'], mm: [72 / 25.4, 'mm'], pt: [1, 'pt'] };
const SIZE = 20;
const RULER_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" ' +
  'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="8" width="19" height="8" rx="1.5"/>' +
  '<path d="M6.5 8v3M10 8v4.5M13.5 8v3M17 8v4.5"/></svg>';

const saved = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } };
const unitName = () => { try { const unit = localStorage.getItem(UNIT_KEY); if (unit in UNITS) return unit; } catch { /* storage blocked */ } return 'in'; };

export function createRulers({ host, scrollBox, paper, layer, getView, isOpen }) {
  const label = document.createElement('span');
  label.className = 'gridlines-label';
  label.textContent = 'Rulers';
  const group = document.createElement('div');
  group.className = 'gridlines rulers-toggle';
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', 'Rulers');
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.innerHTML = RULER_ICON;
  toggle.title = 'Show or hide rulers';
  toggle.setAttribute('aria-label', 'Rulers');
  group.append(toggle);
  host.append(label, group);

  const top = document.createElement('canvas');
  const side = document.createElement('canvas');
  const corner = document.createElement('div');
  top.className = 'edit-ruler edit-ruler-top';
  side.className = 'edit-ruler edit-ruler-side';
  corner.className = 'edit-ruler-corner';
  for (const node of [top, side, corner]) node.setAttribute('aria-hidden', 'true');
  const frame = scrollBox.parentElement;
  if (getComputedStyle(frame).position === 'static') frame.style.position = 'relative';
  frame.append(top, side, corner);

  let on = saved();
  let loop = 0, last = '';
  function set(value) {
    on = value;
    toggle.setAttribute('aria-pressed', String(on));
    document.body.toggleAttribute('data-rulers', on);
    for (const node of [top, side, corner]) node.hidden = !on;
    try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* storage blocked */ }
    last = '';
    cancelAnimationFrame(loop);
    if (on) loop = requestAnimationFrame(tick);
  }
  toggle.onclick = () => set(!on);

  function tick() {
    loop = requestAnimationFrame(tick);
    if (!isOpen() || !paper.clientWidth) return;
    const box = scrollBox.getBoundingClientRect();
    const page = paper.getBoundingClientRect();
    const picked = layer.querySelector('.object-selected')?.getBoundingClientRect();
    const view = getView();
    if (!view) return;
    const unit = unitName();
    const dpr = window.devicePixelRatio || 1;
    const key = [box.left, box.top, box.width, box.height, page.left, page.top, page.width, page.height,
      picked?.left, picked?.top, picked?.width, picked?.height, unit, dpr, view.width, view.scale].map(v => v === undefined ? '' : Math.round(v * 10)).join(',');
    if (key === last) return;
    last = key;
    const left = scrollBox.offsetLeft, topEdge = scrollBox.offsetTop;
    Object.assign(top.style, { left: left + 'px', top: topEdge + 'px', width: box.width + 'px', height: SIZE + 'px' });
    Object.assign(side.style, { left: left + 'px', top: topEdge + 'px', width: SIZE + 'px', height: box.height + 'px' });
    Object.assign(corner.style, { left: left + 'px', top: topEdge + 'px', width: SIZE + 'px', height: SIZE + 'px' });
    corner.textContent = UNITS[unit][1];
    // Screen pixels for one PDF point, from the page as it is shown now.
    const pointPx = page.width / (view.width / view.scale);
    draw(top, box.width, page.left - box.left, pointPx, unit, dpr, true, picked && [picked.left - box.left, picked.right - box.left]);
    draw(side, box.height, page.top - box.top, pointPx, unit, dpr, false, picked && [picked.top - box.top, picked.bottom - box.top]);
  }

  function draw(canvas, length, origin, pointPx, unit, dpr, across, band) {
    const w = across ? length : SIZE, h = across ? SIZE : length;
    canvas.width = Math.max(1, Math.round(w * dpr));
    canvas.height = Math.max(1, Math.round(h * dpr));
    const g = canvas.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const style = getComputedStyle(canvas);
    g.fillStyle = style.backgroundColor || '#f4f7f8';
    g.fillRect(0, 0, w, h);
    const pageLength = (across ? paper.clientWidth : paper.clientHeight);
    // The page itself is drawn a little lighter, like a ruler in a word processor.
    g.fillStyle = style.getPropertyValue('--ruler-page').trim() || '#ffffff';
    if (across) g.fillRect(origin, 0, pageLength, h); else g.fillRect(0, origin, w, pageLength);
    if (band && band[1] > band[0]) {
      g.fillStyle = 'rgba(240, 138, 28, .25)';
      if (across) g.fillRect(band[0], 0, band[1] - band[0], h); else g.fillRect(0, band[0], w, band[1] - band[0]);
      g.fillStyle = 'rgba(240, 138, 28, .9)';
      if (across) { g.fillRect(band[0], 0, 1, h); g.fillRect(band[1] - 1, 0, 1, h); }
      else { g.fillRect(0, band[0], w, 1); g.fillRect(0, band[1] - 1, w, 1); }
    }
    const [points] = UNITS[unit];
    const unitPx = points * pointPx;
    // Numbered marks at least ~56px apart; small marks between them when there is room.
    let major = 1;
    for (const step of [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000]) { major = step; if (step * unitPx >= 56) break; }
    if (unit === 'mm' && major < 10 && 10 * unitPx >= 56) major = 10;
    let minors = unit === 'in' && major === 1 ? 8 : 10;
    while (minors > 1 && major * unitPx / minors < 5) minors = minors === 10 ? 5 : minors === 8 ? 4 : minors === 5 ? 2 : minors === 4 ? 2 : 1;
    const ink = style.color || '#5b6b73';
    g.fillStyle = ink;
    g.strokeStyle = ink;
    g.font = '10px Inter, system-ui, sans-serif';
    g.textBaseline = 'top';
    const stepPx = major * unitPx / minors;
    const first = Math.floor(-origin / stepPx) - 1, lastMark = Math.ceil((length - origin) / stepPx) + 1;
    g.beginPath();
    for (let i = first; i <= lastMark; i++) {
      const at = Math.round(origin + i * stepPx) + 0.5;
      const isMajor = i % minors === 0;
      const isHalf = !isMajor && minors % 2 === 0 && i % (minors / 2) === 0;
      const tick = isMajor ? 9 : isHalf ? 6 : 3.5;
      if (across) { g.moveTo(at, SIZE); g.lineTo(at, SIZE - tick); } else { g.moveTo(SIZE, at); g.lineTo(SIZE - tick, at); }
      if (isMajor && i > 0 && i * stepPx <= pageLength + 1) {
        const value = String(Math.round(i / minors * major * 100) / 100);
        if (across) g.fillText(value, at + 3, 2);
        else { g.font = '9px Inter, system-ui, sans-serif'; g.fillText(value, 1.5, at + 2); g.font = '10px Inter, system-ui, sans-serif'; }
      }
    }
    g.lineWidth = 1;
    g.stroke();
  }

  set(on);
  return { refresh: () => { last = ''; } };
}
