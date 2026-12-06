import { createFormatToggles, flagsOf, styleOf } from './format-toggles.js';
import { FONT_FAMILIES, fontLabel, previewFontFamily } from './font-catalog.js';

const css = document.createElement('link');
css.rel = 'stylesheet';
css.href = new URL('./inline-text-format.css?v=stage-1-23b', import.meta.url);
document.head.append(css);

const toHex = color => '#' + color.map(channel => Math.round(channel * 255).toString(16).padStart(2, '0')).join('');
const fromHex = hex => [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16) / 255);
const clamp = (value, min, max) => Math.min(Math.max(value, min), Math.max(min, max));

export function createInlineTextFormat({ form, entry, scroller, dock }) {
  let draft, anchor, frame;
  const bar = document.createElement('div');
  bar.className = 'inline-text-format';
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-label', 'Format text on the page');
  bar.hidden = true;
  // Stage 1.27: with a dock, the formatting controls sit in the editor's top bar instead of floating over the page.
  if (dock) { bar.classList.add('inline-text-format-docked'); dock.insertBefore(bar, dock.querySelector('.grid-options')); }
  else entry.after(bar);

  const family = document.createElement('select');
  family.title = 'Text font';
  family.setAttribute('aria-label', 'Text font');
  for (const font of FONT_FAMILIES) family.add(new Option(fontLabel(font), font));
  family.onchange = () => patch({ fontFamily: family.value });

  const sizes = document.createElement('span');
  sizes.className = 'inline-format-size';
  sizes.setAttribute('role', 'group');
  sizes.setAttribute('aria-label', 'Font size');
  const display = document.createElement('output');
  display.setAttribute('aria-live', 'polite');
  const step = delta => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = delta < 0 ? '−' : '+';
    button.title = delta < 0 ? 'Decrease font size' : 'Increase font size';
    button.setAttribute('aria-label', button.title);
    button.onclick = () => patch({ size: clamp(Math.round((draft.size + delta) * 100) / 100, 1, 500) });
    return button;
  };
  const smaller = step(-1), larger = step(1);
  sizes.append(smaller, display, larger);
  const format = createFormatToggles({
    get: () => flagsOf(draft || {}),
    set: change => {
      const flags = { ...flagsOf(draft), ...change };
      patch({ fontStyle: styleOf(flags), underline: flags.underline, strike: flags.strike });
    }
  });
  const color = document.createElement('input');
  color.type = 'color';
  color.setAttribute('aria-label', 'Text colour');
  color.onchange = () => patch({ color: fromHex(color.value) });
  bar.append(family, sizes, format.element, color);

  // A mouse click on a command should not steal the caret. Keyboard and touch may focus controls normally.
  bar.addEventListener('mousedown', event => {
    if (event.target.closest('.fmt-toggle, .inline-format-size button')) event.preventDefault();
  });
  bar.onclick = event => event.stopPropagation();

  function patch(change) {
    if (!draft || form.hidden) return;
    Object.assign(draft, change);
    refresh();
  }
  function refresh() {
    family.value = draft.fontFamily;
    color.value = toHex(draft.color);
    display.value = String(Math.round(draft.size * 10) / 10);
    display.setAttribute('aria-label', Math.round(draft.size * 10) / 10 + ' points');
    // Do not remove keyboard focus if a click brought the size to its limit.
    smaller.setAttribute('aria-disabled', String(draft.size <= 1));
    larger.setAttribute('aria-disabled', String(draft.size >= 500));
    format.refresh();
    for (const button of format.element.querySelectorAll('.fmt-underline, .fmt-strike')) {
      button.hidden = draft.type === 'stamp'; // stamp renderer does not draw decorations
    }
    schedule();
  }
  function place() {
    frame = 0;
    if (!draft || form.hidden) { bar.hidden = true; return; }
    const area = scroller.getBoundingClientRect();
    const connection = anchor?.();
    const scale = connection?.scale || 1;
    if (connection) {
      const { left, top, width, pageWidth, pageHeight, originX, originY } = connection;
      const room = Math.min(pageWidth, Math.max(140, scroller.clientWidth - 16));
      const boxWidth = clamp(width + 24, Math.min(room, 250), room);
      const minVisibleLeft = Math.max(0, area.left - originX + 4);
      const maxVisibleLeft = Math.min(pageWidth, area.left + scroller.clientWidth - originX - 4) - boxWidth;
      const [padX, padY] = dock ? [3, 1] : [6, 6];
      const naturalLeft = clamp(left - padX, 0, pageWidth - boxWidth);
      Object.assign(form.style, {
        width: boxWidth + 'px',
        left: (maxVisibleLeft >= minVisibleLeft && left >= minVisibleLeft && left <= maxVisibleLeft + boxWidth
          ? clamp(naturalLeft, minVisibleLeft, maxVisibleLeft) : naturalLeft) + 'px',
        top: clamp(top - padY, 0, pageHeight - form.offsetHeight) + 'px'
      });
    }
    const flags = flagsOf(draft);
    const luminance = draft.color.map(c => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4)
      .reduce((total, c, i) => total + c * [.2126, .7152, .0722][i], 0);
    Object.assign(entry.style, {
      backgroundColor: luminance > .22 ? '#111827' : dock ? 'rgba(255, 255, 255, .94)' : '#fff',
      fontFamily: previewFontFamily(draft.fontFamily),
      fontWeight: flags.bold ? '700' : '400',
      fontStyle: flags.italic ? 'italic' : 'normal',
      textDecoration: [draft.underline && 'underline', draft.strike && 'line-through'].filter(Boolean).join(' ') || 'none',
      fontSize: (dock ? clamp(draft.size * scale, 10, 160) : clamp(draft.size * scale, 14, 72)) + 'px',
      color: toHex(draft.color)
    });
    if (dock) { bar.hidden = false; if (form.onlayout) form.onlayout(); return; }
    const target = form.getBoundingClientRect();
    const visible = window.visualViewport;
    const top = Math.max((visible?.offsetTop || 0) + 4, area.top);
    const left = Math.max((visible?.offsetLeft || 0) + 4, area.left);
    const bottom = Math.min((visible ? visible.offsetTop + visible.height : window.innerHeight) - 4, area.top + scroller.clientHeight);
    const right = Math.min((visible ? visible.offsetLeft + visible.width : window.innerWidth) - 4, area.left + scroller.clientWidth);
    if (target.bottom <= top || target.top >= bottom || target.right <= left || target.left >= right) {
      bar.hidden = true; return;
    }
    bar.hidden = false;
    bar.style.maxWidth = Math.max(0, right - left - 8) + 'px';
    const w = bar.offsetWidth, h = bar.offsetHeight, gap = 6;
    const above = target.top - h - gap;
    const below = target.bottom + gap;
    const placeBelow = above < top && (below + h <= bottom || target.top - top < bottom - target.bottom);
    bar.dataset.placement = placeBelow ? 'below' : 'above';
    bar.style.top = (placeBelow ? below : above) + 'px';
    bar.style.left = clamp(target.left + (target.width - w) / 2, left + 4, right - w - 4) + 'px';
  }
  function schedule() {
    if (draft && !frame) frame = requestAnimationFrame(place);
  }

  new ResizeObserver(schedule).observe(form);
  new ResizeObserver(schedule).observe(bar);
  new MutationObserver(() => {
    if (form.hidden) { draft = anchor = undefined; bar.hidden = true; } else schedule();
  }).observe(form, { attributes: true, attributeFilter: ['hidden'] });
  document.addEventListener('scroll', schedule, { passive: true, capture: true });
  window.addEventListener('resize', schedule, { passive: true });
  window.visualViewport?.addEventListener('resize', schedule, { passive: true });
  window.visualViewport?.addEventListener('scroll', schedule, { passive: true });

  return {
    open(style, getAnchor) {
      draft = style ? { ...style } : undefined;
      anchor = getAnchor;
      entry.removeAttribute('style');
      bar.hidden = !draft;
      if (draft) refresh();
    },
    update: schedule,
    styling() {
      if (!draft) return;
      const { fontFamily, fontStyle, underline, strike, size, color } = draft;
      return { fontFamily, fontStyle, underline, strike, size, color };
    }
  };
}
