// Thumbnail sizing only. Each control targets one local grid or gallery.
let nextZoomTarget = 0;

export function thumbnailZoom(target, { initial = 112, min = 76, max = 244, name = 'Thumbnail zoom' } = {}) {
  // The size chosen last time on this tool.
  const key = 'qdotpdf-thumbs-' + (location.pathname.split('/').pop() || '').replace(/\.html$/, '') + '-' + name;
  let saved = 0;
  try { saved = Number(localStorage.getItem(key)) || 0; } catch { /* storage blocked */ }
  if (!target.id) target.id = 'qdot-zoom-target-' + (++nextZoomTarget);
  const label = document.createElement('label');
  label.className = 'qdot-thumb-zoom';
  const caption = document.createElement('span');
  caption.textContent = 'Zoom';
  const slider = document.createElement('input');
  slider.type = 'range';
  slider.min = min;
  slider.max = max;
  slider.step = 1;
  slider.defaultValue = Math.round(initial);
  slider.setAttribute('aria-label', name);
  slider.setAttribute('aria-controls', target.id);
  slider.addEventListener('input', () => target.style.setProperty('--qdot-thumb-size', slider.value + 'px'));
  if (saved >= min && saved <= max) { slider.value = saved; target.style.setProperty('--qdot-thumb-size', saved + 'px'); }
  slider.addEventListener('change', () => { try { localStorage.setItem(key, slider.value); } catch { /* storage blocked */ } });
  label.append(caption, slider);
  return label;
}

export function resultThumbnailZoom(target, settings = {}) {
  const row = document.createElement('div');
  row.className = 'qdot-result-zoom';
  row.append(thumbnailZoom(target, { name: 'Result thumbnail zoom', ...settings }));
  return row;
}
