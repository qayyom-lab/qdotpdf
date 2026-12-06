const labels = {text:'Text',stamp:'Stamp',image:'Image',signature:'Signature',rectangle:'Rectangle',ellipse:'Ellipse',line:'Line',arrow:'Arrow',highlight:'Highlight',whiteout:'Whiteout'};
const symbols = {text:'T',stamp:'✦',image:'▧',signature:'✎',rectangle:'□',ellipse:'○',line:'╱',arrow:'↗',highlight:'▰',whiteout:'▱'};
const el = (tag, cls, text) => Object.assign(document.createElement(tag), { className: cls || '', textContent: text || '' });
export function createEditObjectList(properties, handlers) {
  const sidebar = el('div','edit-object-sidebar');
  const panel = el('section','edit-object-list');
  panel.setAttribute('aria-label','Objects');
  const head = el('div','edit-object-list-heading');
  const title = el('h3','','Objects');
  const count = el('small');
  const close = el('button','edit-object-sheet-close','Close');
  close.type = 'button';
  const rows = el('div','edit-object-list-rows');
  const batch = el('button','edit-object-batch','Delete selected objects');
  batch.type = 'button';
  batch.hidden = true;
  const toggle = el('button','edit-object-sheet-toggle','Objects (0)');
  toggle.type = 'button';
  toggle.setAttribute('aria-haspopup','dialog');
  const sheet = el('dialog','edit-object-sheet');
  sheet.setAttribute('aria-label','Page objects');
  const media = matchMedia('(max-width: 760px)');
  const urls = [];
  let entries = [], keys = new Set(), signature = '', returnToToggle = true;
  head.append(title,count,close);
  panel.append(head,batch,rows);
  properties.before(sidebar);
  // Stage 1.27 (Edit PDF): Properties first, the Objects list below it, and the list can be folded away.
  const below = document.body.hasAttribute('data-edit-refined');
  if (below) {
    const fold = el('button','edit-object-fold','');
    fold.type = 'button';
    fold.setAttribute('aria-expanded','true');
    fold.setAttribute('aria-label','Show or hide the objects list');
    fold.title = 'Show or hide the list';
    fold.onclick = () => {
      const open = fold.getAttribute('aria-expanded') !== 'true';
      fold.setAttribute('aria-expanded', String(open));
      panel.classList.toggle('folded', !open);
    };
    head.insertBefore(fold, close);
    sidebar.classList.add('properties-first');
    sidebar.append(toggle,properties,panel);
  } else sidebar.append(toggle,panel,properties);
  document.body.append(sheet);
  const open = () => { returnToToggle = true; sheet.append(panel); sheet.showModal(); close.focus(); };
  const dismiss = (restore = true) => { if (sheet.open) { returnToToggle = restore; sheet.close(); } };
  close.onclick = () => dismiss();
  toggle.onclick = open;
  sheet.addEventListener('close', () => { if (below) sidebar.append(panel); else sidebar.insertBefore(panel,properties); if (media.matches && returnToToggle) toggle.focus({ preventScroll:true }); });
  media.addEventListener('change', () => { if (!media.matches) dismiss(); });
  batch.onclick = () => { dismiss(); handlers.remove(); };
  const deleteKey = event => {
    if (!['Delete','Backspace'].includes(event.key) || event.target.closest('input:not([type=checkbox]),textarea,[contenteditable]') || !keys.size) return;
    if (!entries.some(item => keys.has(item.key) && !item.mark.locked)) return;
    event.preventDefault();
    event.stopPropagation();
    dismiss(); handlers.remove();
  };
  panel.addEventListener('keydown',deleteKey);
  function action(text,name,fn,disabled) {
    const button = el('button','edit-object-row-action',text);
    button.type = 'button'; button.disabled = disabled;
    button.setAttribute('aria-label',name); button.title = name;
    button.onclick = fn;
    return button;
  }
  function displayName(mark) { return String(mark.text || mark.label || labels[mark.type] || mark.type).split('\n')[0] || 'Untitled'; }
  function update(next, selected, primary) {
    entries = next;
    keys = new Set(selected);
    count.textContent = next.length + (next.length === 1 ? ' object' : ' objects');
    toggle.textContent = 'Objects (' + next.length + ')';
    batch.hidden = !(next.filter(item => keys.has(item.key) && !item.mark.locked).length > 1);
    const nextSignature = JSON.stringify(next.map(item => [item.key,item.pageNumber,item.mark.type,displayName(item.mark),!!item.mark.locked,item.mark.color,!!item.mark.bytes]));
    if (signature === nextSignature) {
      for (const row of rows.querySelectorAll('[data-object-key]')) {
        const key = row.dataset.objectKey;
        row.classList.toggle('is-selected',keys.has(key));
        row.classList.toggle('is-primary',primary === key);
        row.querySelector('button').setAttribute('aria-pressed',String(keys.has(key)));
        row.querySelector('input').checked = keys.has(key);
      }
      return;
    }
    signature = nextSignature;
    const previous = document.activeElement?.closest('[data-object-key]')?.dataset.objectKey;
    urls.splice(0).forEach(url => URL.revokeObjectURL(url));
    rows.replaceChildren();
    if (!next.length) {
      rows.append(el('p','edit-object-list-empty','Added text, shapes and images appear here.'));
      return;
    }
    let group, pageNumber;
    for (const source of next) {
      const { key, mark } = source;
      const current = () => entries.find(item => item.key === key);
      if (pageNumber !== source.pageNumber) {
        pageNumber = source.pageNumber;
        group = el('div','edit-object-group');
        group.append(el('h4','','Page ' + pageNumber));
        rows.append(group);
      }
      const type = labels[mark.type] || mark.type;
      const name = displayName(mark);
      const row = el('div','edit-object-row');
      row.dataset.objectKey = key;
      row.classList.toggle('is-selected',keys.has(key));
      row.classList.toggle('is-primary',primary === key);
      const check = document.createElement('input');
      check.type = 'checkbox'; check.checked = keys.has(key);
      check.setAttribute('aria-label','Select ' + type.toLowerCase() + ': ' + name);
      check.onchange = () => handlers.select(current(),{toggle:true,navigate:false});
      const item = el('button','edit-object-row-select');
      item.type = 'button';
      item.title = name; item.setAttribute('aria-label','Go to ' + type.toLowerCase() + ': ' + name);
      item.setAttribute('aria-pressed',String(keys.has(key)));
      const icon = el('span','edit-object-row-icon',symbols[mark.type] || '◇');
      icon.setAttribute('aria-hidden','true');
      if (mark.bytes && (mark.type === 'image' || mark.type === 'signature')) {
        const url = URL.createObjectURL(new Blob([mark.bytes],{type:mark.png?'image/png':'image/jpeg'}));
        urls.push(url);
        const image = document.createElement('img'); image.src = url; image.alt = ''; icon.replaceChildren(image);
      } else if (mark.color) {
        icon.style.setProperty('--object-preview-color','rgb(' + mark.color.map(value=>Math.round(value*255)).join(' ') + ')');
      }
      item.append(icon,el('span','edit-object-row-name',name));
      item.onclick = event => {
        if (!event.shiftKey && !event.ctrlKey && !event.metaKey) dismiss();
        handlers.select(current(),{toggle:event.ctrlKey||event.metaKey,range:event.shiftKey,navigate:true});
      };
      const actions = el('div','edit-object-row-actions');
      const doAction = name => { dismiss(name !== 'edit'); handlers.action(name,current()); };
      actions.append(action('✎','Edit ' + name,()=>doAction('edit'),mark.locked),
        action('⧉','Duplicate ' + name,()=>doAction('duplicate'),mark.locked),
        action('×','Delete ' + name,()=>doAction('delete'),mark.locked));
      row.append(check,item,actions);
      group.append(row);
      if (previous === key) item.focus({preventScroll:true});
    }
  }
  return {update, dismiss};
}
