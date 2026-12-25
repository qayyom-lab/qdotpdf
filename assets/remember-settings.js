/* Every tool opens with the settings used last time on this device.
   Only choices are kept: never passwords, typed text, page numbers or anything about a file.
   Word, Excel, picture and quality cards (option-cards.js), Edit PDF styles and Create PDF keep their own; this covers the rest. */
(() => {
  'use strict';
  const page = (location.pathname.split('/').pop() || '').replace(/\.html$/, '');
  const KEY = 'qdotpdf-last-' + page;
  const KEEP = /^(f-|sheet-(count|paper|orientation|order|border)$|compare-(highlight|sensitivity|side-by-side)$|(show|snap)-grid$|grid-size$|redact-dpi$|paper$|binding$|quality$)/;
  const NEVER = /^f-(start|range|text|password|confirm)/i;
  const nameOf = c => c.id || c.name;
  const fits = c => KEEP.test(nameOf(c) || '') && !NEVER.test(nameOf(c)) && (c.tagName === 'SELECT' || /^(checkbox|number|range)$/.test(c.type));
  const all = () => [...document.querySelectorAll('main select, main input')].filter(fits);
  const valueOf = c => c.type === 'checkbox' ? c.checked : c.value;
  const read = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } };
  const saved = read(), done = new WeakSet();

  const restore = () => {
    for (const c of all()) {
      if (done.has(c)) continue;
      done.add(c);
      const value = saved[nameOf(c)];
      if (value === undefined || value === valueOf(c)) continue;
      if (c.tagName === 'SELECT' && ![...c.options].some(o => o.value === value)) continue;
      if (c.type === 'checkbox') c.checked = value === true;
      else {
        const n = Number(value);
        if (c.type === 'number' && (!Number.isFinite(n) || value === '' || c.min !== '' && n < Number(c.min) || c.max !== '' && n > Number(c.max))) continue;
        c.value = value;
      }
      c.dispatchEvent(new Event('input', { bubbles: true }));
      c.dispatchEvent(new Event('change', { bubbles: true }));
    }
  };
  // What a person changes is kept; what a tool sets by itself (such as a size found in the file) is not.
  let before = null, timer;
  const start = e => { if (e.isTrusted && !before) before = new Map(all().map(c => [c, valueOf(c)])); };
  const end = e => {
    if (!e.isTrusted) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!before) return;
      const now = read();
      let changed = false;
      for (const [c, old] of before) { const value = valueOf(c); if (c.isConnected && value !== old && value !== '') { now[nameOf(c)] = value; changed = true; } }
      before = null;
      if (changed) try { localStorage.setItem(KEY, JSON.stringify(now)); } catch { /* storage blocked */ }
    }, 250);
  };
  for (const type of ['pointerdown', 'keydown', 'focusin']) document.addEventListener(type, start, true);
  for (const type of ['click', 'keyup', 'change', 'pointerup']) document.addEventListener(type, end, true);
  let queued = false;
  new MutationObserver(() => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; restore(); }); } }).observe(document.querySelector('main') || document.body, { childList: true, subtree: true });
  restore();
})();
