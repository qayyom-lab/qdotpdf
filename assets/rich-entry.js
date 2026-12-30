// Stage 1.45: the typing box of Edit PDF, able to show and style single letters.
// It replaces the plain <textarea> with an editable box that keeps the same small surface the editor uses:
// .value (plain text), .select(), focus(), style and size. The letters and their styles live in a list of
// pieces ({ t, b, i, u, s, c }); the box is drawn from that list and read back after every change.
import { applyRange, insertText, rangeStyle, tidy } from './rich-text.js?v=stage-1-51b';
import { cleanPaste } from './text-wrap.js?v=stage-1-60-edit';

const css = document.createElement('link');
css.rel = 'stylesheet';
css.href = new URL('./rich-entry.css?v=stage-1-60-edit', import.meta.url);
document.head.append(css);

const toHex = color => '#' + color.map(channel => Math.round(channel * 255).toString(16).padStart(2, '0')).join('');
const fromCss = value => {
  const match = /rgba?\(([^)]+)\)/.exec(value || '');
  return match ? match[1].split(',').slice(0, 3).map(part => Number(part) / 255) : undefined;
};

export function createRichEntry(textarea) {
  const entry = document.createElement('div');
  entry.className = 'rich-entry';
  entry.contentEditable = 'true';
  entry.spellcheck = false;
  entry.setAttribute('role', 'textbox');
  entry.setAttribute('aria-multiline', 'true');
  entry.setAttribute('aria-label', textarea.getAttribute('aria-label') || 'Text on the page');
  entry.dataset.placeholder = textarea.getAttribute('placeholder') || 'Type here';
  textarea.replaceWith(entry);

  let segs = [];
  let box = { b: false, i: false, u: false, s: false, c: [0, 0, 0] };
  let rich = true;
  let history = [], future = [], lastPush = 0, composing = false;

  // ---- reading the box back into pieces ----
  function leaves() {
    const list = [];
    const walker = document.createTreeWalker(entry, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.nodeType === 3 || node.nodeName === 'BR') list.push(node);
      else if (node !== entry && /^(DIV|P)$/.test(node.nodeName) && list.length) list.push({ block: node });
    }
    // A last <br> only keeps an empty last line visible; it is not a letter of its own.
    if (list.length && list[list.length - 1].nodeName === 'BR') list.pop();
    return list;
  }
  const leafText = leaf => leaf.block ? '\n' : leaf.nodeName === 'BR' ? '\n' : leaf.data;
  function styleAt(node) {
    const style = { ...box };
    const own = node.parentElement?.closest('[data-r]');
    if (own && entry.contains(own)) {
      for (const key of ['b', 'i', 'u', 's']) style[key] = own.dataset[key] === '1';
      style.c = own.dataset.c ? own.dataset.c.split(',').map(Number) : box.c;
    }
    // Pieces the browser made on its own (for example after deleting across two styles) carry plain CSS.
    for (let element = node.parentElement; element && element !== entry && element !== own; element = element.parentElement) {
      const css = element.style;
      if (css.fontWeight) style.b = css.fontWeight === 'bold' || Number(css.fontWeight) >= 600;
      if (css.fontStyle) style.i = css.fontStyle === 'italic';
      if (css.textDecorationLine || css.textDecoration) {
        const line = css.textDecorationLine || css.textDecoration;
        style.u = line.includes('underline');
        style.s = line.includes('line-through');
      }
      if (css.color && fromCss(css.color)) style.c = fromCss(css.color);
      if (/^(B|STRONG)$/.test(element.nodeName)) style.b = true;
      if (/^(I|EM)$/.test(element.nodeName)) style.i = true;
    }
    return style;
  }
  function read() {
    const out = [];
    for (const leaf of leaves()) {
      const text = leafText(leaf);
      if (!text) continue;
      const style = leaf.block ? (out[out.length - 1] || box) : styleAt(leaf);
      out.push({ ...style, t: text });
    }
    return tidy(out);
  }
  // ---- character offsets <-> places in the box ----
  function offsetOf(container, offset) {
    const before = document.createRange();
    before.setStart(entry, 0);
    try { before.setEnd(container, offset); } catch { return plain().length; }
    let count = 0;
    for (const leaf of leaves()) {
      const node = leaf.block || leaf;
      if (node === container && node.nodeType === 3) return count + offset;
      // Only the node holding the point can be cut by it, so any other node the range touches lies before it.
      if (before.intersectsNode(node)) count += leafText(leaf).length;
    }
    return count;
  }
  function placeOf(target) {
    let count = 0;
    for (const leaf of leaves()) {
      if (leaf.block) { count += 1; continue; }
      const length = leafText(leaf).length;
      if (leaf.nodeType === 3 && target <= count + length) return [leaf, target - count];
      if (leaf.nodeName === 'BR' && target <= count) {
        const parent = leaf.parentNode;
        return [parent, [...parent.childNodes].indexOf(leaf)];
      }
      count += length;
    }
    return [entry, entry.childNodes.length - (entry.lastChild?.nodeName === 'BR' ? 1 : 0)];
  }
  function range() {
    const selection = getSelection();
    if (!selection.rangeCount) return undefined;
    const current = selection.getRangeAt(0);
    if (!entry.contains(current.startContainer) || !entry.contains(current.endContainer)) return undefined;
    const a = offsetOf(current.startContainer, current.startOffset), b = offsetOf(current.endContainer, current.endOffset);
    return [Math.min(a, b), Math.max(a, b)];
  }
  function setRange(start, end = start) {
    const selection = getSelection();
    const span = document.createRange();
    const [startNode, startOffset] = placeOf(start);
    const [endNode, endOffset] = placeOf(end);
    try {
      span.setStart(startNode, startOffset);
      span.setEnd(endNode, endOffset);
      selection.removeAllRanges();
      selection.addRange(span);
    } catch { /* the box was emptied meanwhile */ }
  }
  // ---- drawing the pieces into the box ----
  function draw(keep = true) {
    const at = keep && document.activeElement === entry ? range() : undefined;
    const nodes = [];
    for (const seg of segs) {
      const piece = document.createElement('span');
      piece.dataset.r = '';
      piece.dataset.b = seg.b ? '1' : '0';
      piece.dataset.i = seg.i ? '1' : '0';
      piece.dataset.u = seg.u ? '1' : '0';
      piece.dataset.s = seg.s ? '1' : '0';
      piece.dataset.c = seg.c.join(',');
      Object.assign(piece.style, {
        fontWeight: seg.b ? '700' : '400', fontStyle: seg.i ? 'italic' : 'normal', color: toHex(seg.c),
        textDecorationLine: [seg.u && 'underline', seg.s && 'line-through'].filter(Boolean).join(' ') || 'none'
      });
      piece.textContent = seg.t;
      nodes.push(piece);
    }
    // An empty last line needs something after the line break to show.
    if (!segs.length || segs[segs.length - 1].t.endsWith('\n')) nodes.push(document.createElement('br'));
    entry.replaceChildren(...nodes);
    entry.classList.toggle('rich-empty', !segs.length);
    if (at) setRange(...at);
  }
  // True when the box holds only pieces it drew itself.
  function clean() {
    const children = [...entry.childNodes];
    return children.every((node, index) => (node.nodeName === 'SPAN' && node.hasAttribute('data-r') && node.childNodes.length === 1
      && node.firstChild.nodeType === 3) || (node.nodeName === 'BR' && index === children.length - 1));
  }
  function remember(force = false) {
    const now = Date.now();
    const snapshot = { segs: segs.map(seg => ({ ...seg })), at: range() };
    if (force || now - lastPush > 700) { history.push(snapshot); if (history.length > 100) history.shift(); future = []; }
    lastPush = now;
  }
  function restore(from, to) {
    const snapshot = from.pop();
    if (!snapshot) return;
    to.push({ segs: segs.map(seg => ({ ...seg })), at: range() });
    segs = snapshot.segs;
    draw(false);
    if (snapshot.at) setRange(...snapshot.at);
    entry.dispatchEvent(new Event('input', { bubbles: true }));
    lastPush = 0;
  }
  function put(text) {
    const at = range() || [plain().length, plain().length];
    remember(true);
    segs = insertText(segs, at[0], at[1], text, box);
    draw(false);
    setRange(at[0] + text.length);
    entry.dispatchEvent(new Event('input', { bubbles: true }));
  }
  const plain = () => segs.map(seg => seg.t).join('');

  entry.addEventListener('beforeinput', event => {
    if (!composing && event.inputType !== 'historyUndo' && event.inputType !== 'historyRedo') remember();
    // Formatting shortcuts of the browser would add their own tags; the editor's buttons are used instead.
    if (/^format/.test(event.inputType)) event.preventDefault();
    if (event.inputType === 'historyUndo') { event.preventDefault(); restore(history, future); }
    if (event.inputType === 'historyRedo') { event.preventDefault(); restore(future, history); }
  });
  entry.addEventListener('input', event => {
    if (event.isComposing || composing || !event.inputType) return;
    segs = read();
    if (!clean()) draw();
    entry.classList.toggle('rich-empty', !segs.length);
  }, true);
  entry.addEventListener('compositionstart', () => { composing = true; });
  entry.addEventListener('compositionend', () => {
    composing = false;
    segs = read();
    if (!clean()) draw();
  });
  entry.addEventListener('keydown', event => {
    const key = event.key.toLowerCase();
    // Stage 1.46: Enter (with or without Shift) starts a new line, like Sejda; Ctrl+Enter or a click outside applies.
    if (event.key === 'Enter' && !event.ctrlKey && !event.metaKey && !event.altKey && !event.isComposing) { event.preventDefault(); put('\n'); return; }
    if ((event.ctrlKey || event.metaKey) && !event.altKey) {
      if (key === 'z' && !event.shiftKey) { event.preventDefault(); restore(history, future); }
      else if (key === 'y' || (key === 'z' && event.shiftKey)) { event.preventDefault(); restore(future, history); }
      else if (rich && ['b', 'i', 'u'].includes(key)) {
        event.preventDefault();
        entry.dispatchEvent(new CustomEvent('rich-shortcut', { detail: { b: 'bold', i: 'italic', u: 'underline' }[key] }));
      }
    }
  });
  entry.addEventListener('paste', event => {
    event.preventDefault();
    const text = cleanPaste(event.clipboardData?.getData('text/plain'));
    if (text) put(text);
  });
  entry.addEventListener('drop', event => event.preventDefault());
  entry.addEventListener('copy', event => {
    const at = range();
    if (!at || at[0] === at[1]) return;
    event.preventDefault();
    event.clipboardData.setData('text/plain', plain().slice(at[0], at[1]));
  });
  entry.addEventListener('cut', event => {
    const at = range();
    if (!at || at[0] === at[1]) return;
    event.preventDefault();
    event.clipboardData.setData('text/plain', plain().slice(at[0], at[1]));
    put('');
  });

  Object.defineProperty(entry, 'value', {
    get: plain,
    set(text) {
      segs = tidy([{ ...box, t: String(text ?? '') }]);
      history = []; future = [];
      draw(false);
    }
  });
  Object.defineProperty(entry, 'rich', { get: () => rich });
  entry.wrap = 'off';
  entry.select = () => {
    const span = document.createRange();
    span.selectNodeContents(entry);
    const selection = getSelection();
    selection.removeAllRanges();
    selection.addRange(span);
  };
  Object.assign(entry, {
    isRich: true,
    /** Allows letter styles (text) or only whole-box styles (stamps). */
    setRich(value) { rich = Boolean(value); },
    /** The box style that new letters and the "whole box" buttons use. */
    setBox(next) { box = { ...next }; },
    segments: () => segs.map(seg => ({ ...seg })),
    setSegments(next, keep = true) { segs = tidy(next.map(seg => ({ ...seg }))); draw(keep); },
    /** The selected letters as [start, end], or undefined. */
    range,
    setRange,
    styleOf: (start, end) => rangeStyle(segs, start, end),
    /** Styles the letters from start to end and keeps them selected. */
    styleRange(start, end, patch) {
      remember(true);
      segs = applyRange(segs, start, end, patch);
      draw(false);
      entry.focus({ preventScroll: true });
      setRange(start, end);
    },
    /** Changes every letter (nothing selected, or everything selected). */
    styleAll(patch) {
      remember(true);
      segs = segs.map(seg => ({ ...seg, ...patch }));
      draw();
    }
  });
  return entry;
}
