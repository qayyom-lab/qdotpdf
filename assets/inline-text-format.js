import { createFormatToggles, flagsOf, styleOf } from './format-toggles.js';
import { FONT_FAMILIES, fontLabel, previewFontFamily } from './font-catalog.js?v=stage-1-51b';
import { baselineShift } from './object-editor.js?v=stage-1-60-turn';
import { boxOf, compact, segments } from './rich-text.js?v=stage-1-51b';

const css = document.createElement('link');
css.rel = 'stylesheet';
css.href = new URL('./inline-text-format.css?v=stage-1-33', import.meta.url);
document.head.append(css);

const toHex = color => '#' + color.map(channel => Math.round(channel * 255).toString(16).padStart(2, '0')).join('');
const fromHex = hex => [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16) / 255);
const clamp = (value, min, max) => Math.min(Math.max(value, min), Math.max(min, max));

export function createInlineTextFormat({ form, entry, scroller, dock }) {
  let draft, anchor, frame, picked;
  // Stage 1.45: in Edit PDF the typing box can style single letters. With letters selected, Bold, Italic,
  // Underline, Strikethrough and colour change only those letters; with nothing selected, the whole box.
  const rich = () => Boolean(entry.isRich && entry.rich && draft);
  const FLAG = { bold: 'b', italic: 'i', underline: 'u', strike: 's' };
  function selection() {
    if (!rich()) return undefined;
    const live = entry.range();
    const at = live || picked;
    const length = entry.value.length;
    if (!at || at[0] >= at[1] || (at[0] <= 0 && at[1] >= length)) return undefined;
    return at;
  }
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

  // Stage 1.33: the same number box with up/down arrows as the top bar, so the control looks the same while typing.
  const sizes = document.createElement('input');
  sizes.type = 'number';
  sizes.className = 'inline-format-size';
  sizes.min = '1'; sizes.max = '500'; sizes.step = '1';
  sizes.title = 'Font size (pt)';
  sizes.setAttribute('aria-label', 'Font size (pt)');
  sizes.oninput = () => {
    const value = Number(sizes.value);
    if (sizes.value.trim() && value >= 1 && value <= 500) patch({ size: Math.round(value * 100) / 100 }, true);
  };
  sizes.onchange = () => { if (draft) sizes.value = String(Math.round(draft.size * 10) / 10); };
  const format = createFormatToggles({
    get: () => {
      const at = selection();
      const part = at && entry.styleOf(...at);
      return part ? { bold: part.b, italic: part.i, underline: part.u, strike: part.s } : flagsOf(draft || {});
    },
    set: change => {
      const at = selection();
      if (at) {
        const [key, value] = Object.entries(change)[0];
        entry.styleRange(at[0], at[1], { [FLAG[key]]: value });
        schedule();
        return;
      }
      const flags = { ...flagsOf(draft), ...change };
      if (rich()) entry.styleAll(Object.fromEntries(Object.entries(change).map(([key, value]) => [FLAG[key], value])));
      patch({ fontStyle: styleOf(flags), underline: flags.underline, strike: flags.strike });
    }
  });
  const color = document.createElement('input');
  color.type = 'color';
  color.setAttribute('aria-label', 'Text colour');
  color.onchange = () => {
    const at = selection();
    if (at) { entry.styleRange(at[0], at[1], { c: fromHex(color.value) }); schedule(); return; }
    if (rich()) entry.styleAll({ c: fromHex(color.value) });
    patch({ color: fromHex(color.value) });
  };
  if (entry.isRich) {
    // Remember the last selected letters, so the colour palette (which takes the focus) still knows them.
    document.addEventListener('selectionchange', () => {
      if (!draft || form.hidden) return;
      const at = entry.range();
      if (!at && document.activeElement !== entry) return;
      picked = at;
      showSelection();
    });
    entry.addEventListener('rich-shortcut', event => {
      const key = event.detail;
      format.element.querySelector('.fmt-' + key)?.click();
    });
  }
  function showSelection() {
    format.refresh();
    const at = selection();
    const part = at && entry.styleOf(...at);
    color.value = toHex(part ? part.c : draft.color);
  }
  bar.append(family, sizes, format.element, color);

  // A mouse click on a command should not steal the caret. Keyboard and touch may focus controls normally.
  bar.addEventListener('mousedown', event => {
    if (event.target.closest('.fmt-toggle')) event.preventDefault();
  });
  bar.onclick = event => event.stopPropagation();

  function patch(change, typingSize = false) {
    if (!draft || form.hidden) return;
    Object.assign(draft, change);
    refresh(typingSize);
  }
  function refresh(typingSize = false) {
    if (entry.isRich) entry.setBox(boxOf(draft));
    family.value = draft.fontFamily;
    // Leave the box alone while the person is typing a number into it.
    if (!typingSize) sizes.value = String(Math.round(draft.size * 10) / 10);
    showSelection();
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
      // Stage 1.46: on the page, the typed letters sit exactly where the saved text will be.
      const look = flagsOf(draft);
      const shift = dock ? baselineShift(previewFontFamily(draft.fontFamily), look.bold ? '700' : '400', look.italic ? 'italic' : 'normal') * draft.size * scale : 0;
      const naturalLeft = clamp(left - padX, 0, pageWidth - boxWidth);
      Object.assign(form.style, {
        width: boxWidth + 'px',
        left: (maxVisibleLeft >= minVisibleLeft && left >= minVisibleLeft && left <= maxVisibleLeft + boxWidth
          ? clamp(naturalLeft, minVisibleLeft, maxVisibleLeft) : naturalLeft) + 'px',
        top: clamp(top - padY + shift, 0, pageHeight - form.offsetHeight) + 'px'
      });
    }
    const flags = flagsOf(draft);
    const luminance = draft.color.map(c => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4)
      .reduce((total, c, i) => total + c * [.2126, .7152, .0722][i], 0);
    Object.assign(entry.style, {
      backgroundColor: luminance > .6 ? '#3f4a55' : dock ? 'rgba(255, 255, 255, .94)' : '#fff',
      fontFamily: previewFontFamily(draft.fontFamily),
      fontWeight: flags.bold ? '700' : '400',
      fontStyle: flags.italic ? 'italic' : 'normal',
      // Letters carry their own underline and strikethrough in the rich box (a box-wide line could not be turned off per letter).
      textDecoration: entry.isRich ? 'none' : [draft.underline && 'underline', draft.strike && 'line-through'].filter(Boolean).join(' ') || 'none',
      fontSize: (dock ? clamp(draft.size * scale, 4, 400) : clamp(draft.size * scale, 14, 72)) + 'px',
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
      picked = undefined;
      entry.removeAttribute('style');
      bar.hidden = !draft;
      if (entry.isRich) {
        entry.setRich(draft?.type === 'text');
        const box = draft ? { ...draft, type: 'text', text: entry.value } : undefined;
        if (box) { entry.setBox(boxOf(box)); entry.setSegments(segments(box), false); }
      }
      if (draft) refresh();
    },
    update: schedule,
    styling() {
      if (!draft) return;
      const { fontFamily, fontStyle, underline, strike, size, color } = draft;
      // spans: the letters that differ from the box (undefined when none do).
      if (rich()) return { fontFamily, fontStyle, underline, strike, size, color, spans: compact(entry.segments(), draft) };
      return { fontFamily, fontStyle, underline, strike, size, color };
    }
  };
}
