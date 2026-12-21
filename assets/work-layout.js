import { thumbnailZoom } from './thumbnail-zoom.js';
import { icon } from './icons.js?v=stage-1-48';
export function createWorkLayout({ get, makeButton, chooseTool, setZoom }) {
  const $ = get;
  // Stage 1.27: Edit PDF layout (icon-only shapes, resizable page rail, header order).
  const refined = document.body.hasAttribute('data-edit-refined');
  const element = (tag, className, text) => {
    const node = document.createElement(tag);
    node.className = className;
    if (text) node.textContent = text;
    return node;
  };
  const toolbar = $('toolbar-actions').closest('.toolbar');
  const dock = element('div', 'page-controls-dock');
  toolbar.before(dock);
  dock.append(toolbar, $('selection-bar'));
  const switchTool = $('switch-tool');
  toolbar.insertBefore(switchTool, toolbar.querySelector('.zoom'));

  // Keep the existing controls and their handlers when changing layouts.
  const slots = new Map();
  for (const node of [$('run'), switchTool, $('undo'), $('redo'), $('reset'), $('pages'),
    $('editor'), $('status'), $('document-count')]) {
    const anchor = document.createComment(node.id);
    node.before(anchor);
    slots.set(node, anchor);
  }
  const restore = (...nodes) => nodes.forEach(node => slots.get(node).after(node));
  const shell = element('section', 'edit-shell');
  shell.setAttribute('aria-label', 'Editor workspace');
  shell.hidden = true;
  $('work').prepend(shell);
  const titleBar = element('div', 'edit-titlebar');
  const home = document.querySelector('body > header a').cloneNode(true);
  home.className = 'edit-brand';
  home.setAttribute('aria-label', 'QdotPDF – All tools');
  const filename = element('span', 'edit-filename');
  // Stage 1.46e: fill mode (Fill PDF Forms with a PDF that has no fill-in fields) says so in the title bar,
  // and Exit goes back to Fill PDF Forms.
  const fill = refined && new URLSearchParams(location.search).has('fill');
  const fileText = element('span', 'edit-filename-text');
  // Stage 1.47a: every editor screen names its tool left of the file name (Edit PDF, Sign PDF, Fill PDF Forms).
  const toolName = fill ? 'Fill PDF Forms' : /(?:^|\/)sign-pdf\.html$/.test(location.pathname) ? 'Sign PDF' : 'Edit PDF';
  if (refined) filename.append(element('span', 'edit-mode-tag', toolName));
  filename.append(fileText);
  const end = element('div', 'edit-title-actions');
  const exit = element('a', 'edit-exit');
  exit.href = fill ? 'fill-pdf-forms.html' : '/';
  exit.title = fill ? 'Exit to Fill PDF Forms' : 'Exit to all tools';
  if (fill) { document.title = 'Fill PDF Forms | QdotPDF'; const h1 = document.querySelector('main h1, h1'); if (h1) h1.textContent = 'Fill PDF Forms'; }
  exit.innerHTML = icon('exit', 16) + '<span>Exit</span>';
  const left = element('div', 'edit-left');
  left.append(home);
  titleBar.append(left, filename, end);
  const editor = $('editor');
  const editorTop = editor.querySelector('.edit-toolbar');
  const editorBody = editor.querySelector('.editor-body');
  const navigation = editorTop.querySelector('.bar');
  const setup = $('tool').closest('.bar');
  const snap = element('div', 'grid-options');
  snap.append($('show-grid').closest('label'), $('snap-grid').closest('label'), $('grid-size').closest('label'));
  setup.classList.add('placement-options');
  $('tool').hidden = true;
  $('arm').classList.add('visually-hidden');
  $('arm').tabIndex = -1;
  const actionRow = element('div', 'edit-tool-row');
  actionRow.setAttribute('aria-label', 'Editing tools');
  const toolButtons = new Map();
  const groups = [
    [['text', 'Add Text'], ['existing-text', 'Edit Text']],
    // Stage 1.47a: Link sits with Image, Sign and Stamp (it was the last of the shape icons).
    [['image', 'Image'], ['signature', 'Sign'], ['stamp', 'Stamp'], ...(refined ? [['link', 'Link']] : [])],
    [['highlight', 'Highlight'], ['whiteout', 'Whiteout'], ...(document.body.hasAttribute('data-edit-blur') ? [['blur', 'Blur']] : [])],
    [['rectangle', 'Rectangle'], ['ellipse', 'Ellipse'], ['line', 'Line'], ['arrow', 'Arrow']]
  ];
  for (const [groupIndex, group] of groups.entries()) {
    const wrap = element('div', 'tool-group' + (refined && groupIndex === groups.length - 1 ? ' icon-only' : ''));
    for (const [tool, label] of group) {
      const control = makeButton('', () => chooseTool(tool));
      control.innerHTML = icon(tool, 20) + '<span>' + label + '</span>';
      control.title = label;
      control.setAttribute('aria-label', label);
      if (refined && groupIndex === groups.length - 1) { control.dataset.tip = label; control.removeAttribute('title'); }
      control.dataset.editTool = tool;
      toolButtons.set(tool, control);
      wrap.append(control);
    }
    actionRow.append(wrap);
  }
  const history = element('div', 'edit-history');
  for (const [id, name, label] of [['undo', 'undo', 'Undo'], ['redo', 'redo', 'Redo'], ['reset', 'reset', 'Reset']]) {
    $(id).innerHTML = icon(name, 18) + '<span>' + label + '</span>';
    $(id).title = label;
    $(id).setAttribute('aria-label', label);
  }
  actionRow.append(history);
  const options = element('div', 'edit-options');
  const format = editorTop.querySelector('.object-format');
  options.append(setup, format, snap);
  editorTop.prepend(actionRow, options);
  const rail = element('nav', 'edit-pages-rail');
  rail.setAttribute('aria-label', 'Document pages');
  const smallRail = matchMedia('(max-width: 760px)').matches;
  if (refined) {
    rail.append(element('h2', '', 'Pages'), railResizer(editorBody, rail, smallRail));
  } else {
    const railZoom = thumbnailZoom($('pages'), { name: 'Editor thumbnail zoom', initial: smallRail ? 49 : 72, min: 26, max: smallRail ? 52 : 96 });
    railZoom.classList.add('edit-rail-zoom');
    rail.append(element('h2', '', 'Pages'), railZoom);
  }
  editorBody.prepend(rail);

  const footer = element('div', 'edit-footer');
  const footStatus = element('div', 'edit-footer-status');
  const zoom = $('page-zoom');
  const oldZoomLabel = zoom.closest('label');
  zoom.setAttribute('aria-label', 'Page zoom');
  zoom.add(new Option('Fit page', 'fit-page'), 0);
  zoom.value = 'fit';
  const zoomControls = element('div', 'edit-zoom');
  const zoomOut = makeButton('−', () => setZoom(-1));
  const zoomIn = makeButton('+', () => setZoom(1));
  zoomOut.setAttribute('aria-label', 'Zoom out');
  zoomIn.setAttribute('aria-label', 'Zoom in');
  zoomControls.append(zoomOut, zoom, zoomIn);
  oldZoomLabel.remove();
  navigation.className = 'edit-navigation';
  const pageNumber = $('edit-page-number');
  pageNumber.setAttribute('aria-live', 'polite');
  const local = element('span', 'edit-local', 'Local processing');
  footStatus.append(local, $('editor-hint'));
  snap.prepend(zoomControls);
  footer.append(footStatus, navigation);
  editor.after(footer);
  shell.append(titleBar);
  footer.hidden = true;

  const pageHeading = $('page-heading');
  const mergeIntro = element('div', 'merge-intro');
  mergeIntro.append(element('h2', '', 'Merge PDF'), element('p', '', 'Combine multiple PDFs into one document.'));
  pageHeading.prepend(mergeIntro);
  const addFiles = makeButton('Add Files', () => $('pick').click());
  addFiles.className = 'merge-add-files';
  toolbar.prepend(addFiles);
  const mergeFooter = element('div', 'merge-footer');
  mergeFooter.hidden = true;
  $('pages').after(mergeFooter);
  let layout = 'default';
  function sync(next, name) {
    if (next !== layout) {
      if (layout === 'editor') {
        restore($('editor'), $('pages'), $('run'), switchTool, $('undo'), $('redo'), $('reset'), $('status'));
        shell.hidden = true;
        footer.hidden = true;
      }
      if (layout === 'merge') {
        restore($('run'), $('document-count'));
        mergeFooter.hidden = true;
      }
      if (next === 'editor') {
        if (refined) {
          const divider = end.querySelector('.edit-title-divider') || element('span', 'edit-title-divider');
          divider.setAttribute('aria-hidden', 'true');
          end.append($('run'), switchTool, divider, exit);
        } else end.append(switchTool, $('run'), exit);
        history.append($('undo'), $('redo'), $('reset'));
        rail.append($('pages'));
        footStatus.append($('status'));
        shell.append(editor, footer);
        shell.hidden = false;
        footer.hidden = false;
      }
      if (next === 'merge') {
        mergeFooter.append($('document-count'), $('run'));
        mergeFooter.hidden = false;
      }
      layout = next;
      document.body.dataset.layout = layout;
    }
    fileText.textContent = name || 'Untitled PDF';
    filename.title = fileText.textContent;
  }
  return { sync, tool(active, selected) {
    for (const [tool, control] of toolButtons) {
      control.setAttribute('aria-pressed', String(tool === active));
    }
    options.dataset.selected = String(selected && active === 'select');
    options.dataset.tool = active;
  } };
}

// Drag the right edge of the Pages panel to change the thumbnail size. The width is remembered in this browser.
const RAIL_KEY = 'qdotpdf-edit-rail-width';
const RAIL_TIP_KEY = 'qdotpdf-edit-rail-resized';
function railResizer(body, rail, small) {
  const min = small ? 56 : 84, max = small ? 120 : 320, fallback = small ? 61 : 108;
  const handle = document.createElement('div');
  handle.className = 'edit-rail-resizer';
  handle.tabIndex = 0;
  handle.setAttribute('role', 'separator');
  handle.setAttribute('aria-orientation', 'vertical');
  handle.setAttribute('aria-label', 'Resize the Pages panel and thumbnails');
  handle.setAttribute('aria-valuemin', String(min));
  handle.setAttribute('aria-valuemax', String(max));
  const tip = document.createElement('span');
  tip.className = 'edit-rail-tip';
  tip.textContent = 'Drag edge to resize thumbnails';
  handle.append(tip);
  let width;
  const apply = (value, store) => {
    width = Math.round(Math.min(max, Math.max(min, value)));
    body.style.setProperty('--edit-rail-width', width + 'px');
    handle.setAttribute('aria-valuenow', String(width));
    if (store) {
      try { localStorage.setItem(RAIL_KEY, String(width)); localStorage.setItem(RAIL_TIP_KEY, '1'); } catch {}
      handle.classList.add('resized');
    }
  };
  let saved;
  try { saved = Number(localStorage.getItem(RAIL_KEY)); if (localStorage.getItem(RAIL_TIP_KEY)) handle.classList.add('resized'); } catch {}
  apply(small ? fallback : (saved || fallback), false);
  let start;
  handle.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    event.preventDefault();
    handle.setPointerCapture(event.pointerId);
    start = { x: event.clientX, width };
    handle.classList.add('dragging');
  });
  handle.addEventListener('pointermove', event => {
    if (!start) return;
    apply(start.width + event.clientX - start.x, false);
  });
  const end = () => {
    if (!start) return;
    start = undefined;
    handle.classList.remove('dragging');
    apply(width, true);
  };
  handle.addEventListener('pointerup', end);
  handle.addEventListener('pointercancel', end);
  handle.addEventListener('dblclick', () => apply(fallback, true));
  handle.addEventListener('keydown', event => {
    const step = event.shiftKey ? 40 : 12;
    if (event.key === 'ArrowRight') apply(width + step, true);
    else if (event.key === 'ArrowLeft') apply(width - step, true);
    else if (event.key === 'Home') apply(min, true);
    else if (event.key === 'End') apply(max, true);
    else return;
    event.preventDefault();
  });
  return handle;
}

// Stage 1.46e: drag the left edge of the right-hand column to make it wider or narrower, like the Pages panel.
// Fill mode starts wider (room for the Form boxes list); each mode remembers its own width in this browser.
export function sideResizer(body, fill) {
  const key = fill ? 'qdotpdf-fill-side-width' : 'qdotpdf-edit-side-width';
  const min = 220, top = () => Math.max(min, Math.min(620, Math.round(innerWidth * 0.42)));
  const handle = document.createElement('div');
  handle.className = 'edit-side-resizer';
  handle.tabIndex = 0;
  handle.setAttribute('role', 'separator');
  handle.setAttribute('aria-orientation', 'vertical');
  handle.setAttribute('aria-label', fill ? 'Resize the Form boxes column' : 'Resize the right-hand column');
  const tip = document.createElement('span');
  tip.className = 'edit-rail-tip edit-side-tip';
  tip.textContent = 'Drag edge to resize';
  handle.append(tip);
  const column = () => handle.parentElement;
  let width;
  const apply = (value, store) => {
    width = Math.round(Math.min(top(), Math.max(min, value)));
    body.style.setProperty('--edit-side-width', width + 'px');
    handle.setAttribute('aria-valuenow', String(width));
    if (store) { try { localStorage.setItem(key, String(width)); } catch {} handle.classList.add('resized'); }
  };
  try { const saved = Number(localStorage.getItem(key)); if (saved) { apply(saved, false); handle.classList.add('resized'); } } catch {}
  let start;
  handle.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    event.preventDefault();
    handle.setPointerCapture(event.pointerId);
    start = { x: event.clientX, width: column()?.getBoundingClientRect().width || 280 };
    handle.classList.add('dragging');
  });
  handle.addEventListener('pointermove', event => { if (start) apply(start.width - (event.clientX - start.x), false); });
  const end = () => { if (!start) return; start = undefined; handle.classList.remove('dragging'); apply(width, true); };
  handle.addEventListener('pointerup', end);
  handle.addEventListener('pointercancel', end);
  handle.addEventListener('dblclick', () => {
    width = undefined;
    body.style.removeProperty('--edit-side-width');
    try { localStorage.removeItem(key); } catch {}
  });
  handle.addEventListener('keydown', event => {
    const step = event.shiftKey ? 40 : 12, now = width ?? column()?.getBoundingClientRect().width ?? 280;
    if (event.key === 'ArrowLeft') apply(now + step, true);
    else if (event.key === 'ArrowRight') apply(now - step, true);
    else return;
    event.preventDefault();
  });
  return handle;
}
