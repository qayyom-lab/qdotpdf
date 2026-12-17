// Stage 1.44: small icons on secondary buttons, the same on every tool.
// It only adds an icon in front of the existing label; handlers, ids and labels stay as they are.
import { icon } from './icons.js?v=stage-1-37';

const svg = body => '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + body + '</svg>';
const KEYBOARD = svg('<rect x="2.5" y="6" width="19" height="12" rx="2"/><path d="M6 10h.01M9.5 10h.01M13 10h.01M16.5 10h.01M7.5 14h9"/>');
const GRID = svg('<rect x="4" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5"/>');
const SWAP = svg('<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 14h6M13 12l2 2-2 2"/>');
const ic = name => icon(name, 16);

// Merge / Organize / Rotate / Delete / Add blank toolbar (ids are in the page HTML).
// Rotate left, Rotate right and Duplicate show the icon only in the toolbar (name on hover);
// inside the More menu they show the name as well.
const TOOLBAR = {
  blank: ['blank', false], left: ['rotate-ccw', true], right: ['rotate-cw', true],
  remove: ['delete', false], dup: ['duplicate', true], 'merge-start-over': ['start-over', false]
};

function dress(button, svgMarkup, label, iconOnly) {
  if (!button || button.querySelector('svg')) return;
  const text = (label ?? button.textContent).trim();
  if (!text) return;
  button.classList.add('bi-btn');
  if (iconOnly) {
    button.classList.add('bi-iconly');
    if (!button.title) button.title = text;
    button.setAttribute('aria-label', text);
  }
  button.innerHTML = svgMarkup + '<span class="bi-label">' + text.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])) + '</span>';
}

function scan() {
  for (const [id, [name, only]] of Object.entries(TOOLBAR)) dress(document.getElementById(id), ic(name), null, only);
  for (const b of document.querySelectorAll('button.btn, button.f141-btn, a.f141-btn')) {
    if (b.querySelector('svg, img')) continue;
    const t = b.textContent.trim();
    if (/^\+?\s*Change (PDF|File|Files|Images)$/.test(t)) dress(b, SWAP, t.replace(/^\+\s*/, ''));
    else if (t === 'Reset' && (b.hasAttribute('data-job-reset') || b.closest('.job-reset-group, #finish, .finish-controls'))) dress(b, ic('reset'));
    else if (/^Start over$/i.test(t)) dress(b, ic('start-over'));
    else if (t === 'All tools' && b.classList.contains('f141-btn')) dress(b, GRID);
  }
  // Signature tabs: Draw / Upload / Type (On the page already has its own icon).
  const tabIcons = { draw: ic('edit'), upload: ic('upload'), type: KEYBOARD };
  for (const b of document.querySelectorAll('.media-tabs button[data-tab]')) if (tabIcons[b.dataset.tab]) dress(b, tabIcons[b.dataset.tab]);
  // Recent signatures beside the drawing box on wide screens (signature tool only).
  for (const panel of document.querySelectorAll('.media-panel')) {
    const tabs = panel.querySelector('.media-tabs');
    panel.classList.toggle('bi-side', !!tabs && !!tabs.offsetParent);
  }
}

let queued = false;
const later = () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; scan(); }); };
scan();
new MutationObserver(later).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
