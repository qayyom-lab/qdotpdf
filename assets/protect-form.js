// Stage 1.55: the settings of Protect PDF. First "What do you need?", then only the boxes needed for that choice.
// Passwords never leave these boxes: nothing here is stored or sent.
const svg = shape => '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + shape + '</svg>';
const SHEETS = '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4V5a1 1 0 0 1 1-1h10v1"/>';
const ICONS = {
  open: '<rect x="5" y="10.500" width="14" height="10" rx="2"/><path d="M8 10.500V7.500a4 4 0 0 1 8 0v3M12 14.500v2"/>',
  limit: '<path d="M6 3h8l4 4v6M6 3v18h5M14 3v4h4M9 11h5M9 14h3"/><circle cx="17" cy="18" r="4"/><path d="M14.300 20.700l5.400-5.400"/>',
  both: '<path d="M12 3l8 3v6c0 5-3.500 8-8 9-4.500-1-8-4-8-9V6z"/><path d="M8.500 12l2.500 2.500 4.500-5"/>',
  print: '<path d="M7 9V4h10v5M7 17H4v-6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v6h-3"/><rect x="7" y="14" width="10" height="6"/>',
  modify: '<path d="M4 20l1-4L16 5l3 3L8 19l-4 1zM14 7l3 3"/>',
  copy: SHEETS,
  annotate: '<path d="M4 5h16v11h-8l-5 4v-4H4zM8 9h8M8 12h5"/>',
  make: '<path d="M20 11a8 8 0 0 0-14.500-3.500L4 9m0-5v5h5M4 13a8 8 0 0 0 14.500 3.500L20 15m0 5v-5h-5"/>',
  warn: '<path d="M12 4l9 16H3zM12 10v4M12 17v.200"/>'
};
const NEEDS = [['open', 'Lock the file', 'password to open'], ['limit', 'Limit actions', 'anyone can open'], ['both', 'Both', 'lock and limits']];
const ACTIONS = [['print', 'Print', 'printing'], ['modify', 'Edit', 'editing'], ['copy', 'Copy', 'copying'], ['annotate', 'Comment', 'commenting']];

/** A random password without look-alike letters (no 0/O, 1/l/I), in groups of four so it is easy to read out. */
export function makePassword(length, symbols) {
  const sets = ['ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghijkmnpqrstuvwxyz', '23456789'];
  if (symbols) sets.push('!@#$%&*+?=');
  const below = limit => { // every number equally likely
    const top = 256 - 256 % limit, one = new Uint8Array(1);
    do crypto.getRandomValues(one); while (one[0] >= top);
    return one[0] % limit;
  };
  const all = sets.join(''), letters = sets.map(set => set[below(set.length)]); // at least one of each kind
  while (letters.length < length) letters.push(all[below(all.length)]);
  for (let i = letters.length - 1; i > 0; i--) { const j = below(i + 1); [letters[i], letters[j]] = [letters[j], letters[i]]; }
  return letters.join('').match(/.{1,4}/g).join('-');
}

/** The "Show password" tick under a password box. */
export function showTick(h, box) {
  const tick = h('input', { type: 'checkbox', id: 'show-' + box.id });
  const show = on => { tick.checked = on; box.type = on ? 'text' : 'password'; };
  tick.addEventListener('change', () => show(tick.checked));
  return { node: h('label', { class: 'pp-show' }, tick, 'Show password'), show };
}

async function copyText(box) {
  try { await navigator.clipboard.writeText(box.value); return true; }
  catch { box.focus(); box.select(); try { return document.execCommand('copy'); } catch { return false; } }
}

/** The finish page: what the new file lets people do. With an open password no page is shown, because the file is locked;
    with limits only the list stands beside the pages, which anyone can open. */
export function protectResult({ h, values, pages }) {
  const lock = Boolean(values.userPassword), both = Boolean(lock && values.ownerPassword), one = pages === 1;
  const icon = name => { const node = h('span', { class: 'pr-icon' }); node.innerHTML = svg(ICONS[name]); return node; };
  const line = (name, text, state, cls) => h('li', {}, icon(name), h('span', { text }), h('b', { class: cls, text: state }));
  const list = h('ul', { class: 'pr-list' }, line('open', 'Open the file', lock ? 'Password needed' : 'Anyone', lock ? 'pr-key' : 'pr-yes'),
    ACTIONS.map(([id, label]) => line(id, id === 'annotate' ? 'Comment and fill forms' : label, values.allow[id] ? 'Allowed' : 'Blocked', values.allow[id] ? 'pr-yes' : 'pr-no')));
  if (!lock) return {
    title: 'Your PDF has limits', copy: 'Your new copy', noContinue: true,
    lead: 'Made on your device. Anyone can open it, but only you can change the limits.', short: 'Anyone can open it. Only you can change the limits.',
    node: h('div', { class: 'pr-side' }, h('h3', { text: 'What people can do' }), h('p', { text: 'The pages show here because anyone can open this file.' }), list,
      h('p', { text: 'Most PDF programs follow these limits, but not all.' }))
  };
  const art = h('span', { class: 'pr-art' });
  art.innerHTML = '<svg viewBox="0 0 150 158" aria-hidden="true"><rect class="pr-back" x="34" y="6" width="96" height="130" rx="8" transform="rotate(7 82 70)"/><rect class="pr-sheet" x="22" y="10" width="100" height="136" rx="8"/>'
    + '<path class="pr-text" d="M38 32h50M38 50h68M38 114h68M38 130h42"/><circle cx="72" cy="82" r="35" fill="#0c8584"/><path d="M61 80v-8a11 11 0 0 1 22 0v8" fill="none" stroke="#fff" stroke-width="5"/>'
    + '<rect x="55" y="79" width="34" height="25" rx="5" fill="#fff"/><circle cx="72" cy="91" r="4.500" fill="#ff9100"/></svg>';
  return {
    title: 'Your PDF is locked', copy: 'Your locked copy', noContinue: true, locked: true,
    lead: 'Made on your device. Open the downloaded copy once to test your password.', short: 'Test your password on the downloaded copy.',
    node: h('div', { class: 'pr-stage' }, art, h('h3', { text: one ? 'The page is hidden' : 'All ' + pages + ' pages are hidden' }),
      h('p', { text: 'Nobody can see ' + (one ? 'it' : 'them') + ' without the password, so ' + (one ? 'it is' : 'they are') + ' not shown here either.' }), list,
      h('p', { class: 'pr-keep' }, h('b', { text: 'Keep your password' + (both ? 's' : '') + ' safe.' }), ' Nobody can recover ' + (both ? 'them' : 'it') + ', not even QdotPDF.'))
  };
}

export function protectForm({ h, fields, input, select }) {
  const icon = (name, cls = 'oc-icon') => { const node = h('span', { class: cls }); node.innerHTML = svg(ICONS[name]); return node; };
  const button = (name, text, onclick) => h('button', { type: 'button', class: 'pp-small', onclick }, icon(name, 'pp-small-icon'), h('span', { text }));
  const boxes = {};

  function passwordBox(id, label, placeholder) {
    const box = input(id, { type: 'password', autocomplete: 'new-password', spellcheck: 'false', autocapitalize: 'off', autocorrect: 'off', maxlength: 127, placeholder, 'aria-label': label });
    const tick = showTick(h, box);
    const count = h('b', { text: '16' });
    const length = h('input', { type: 'range', class: 'pp-length', id: 'f-' + id + '-length', min: 8, max: 32, step: 4, value: 16, 'aria-label': 'Password length' });
    const symbols = h('input', { type: 'checkbox', id: 'f-' + id + '-symbols' });
    const maker = h('div', { class: 'pp-maker', hidden: true }, h('span', { class: 'pp-count' }, 'Length ', count), length, h('label', { class: 'pp-show' }, symbols, 'Add symbols (!@#)'));
    const said = h('span', { class: 'pp-said', role: 'status', 'aria-live': 'polite' });
    let timer;
    const copy = button('copy', 'Copy', async () => {
      const ok = await copyText(box), text = copy.lastChild;
      text.textContent = said.textContent = ok ? 'Copied' : 'Not copied';
      clearTimeout(timer);
      timer = setTimeout(() => { text.textContent = 'Copy'; said.textContent = ''; }, 1600);
    });
    const make = button('make', 'Generate password', () => { generate(); });
    const paint = () => { count.textContent = length.value; length.style.setProperty('--fill', (length.value - 8) / 24 * 100 + '%'); };
    const made = on => { maker.hidden = copy.hidden = !on; make.lastChild.textContent = on ? 'New one' : 'Generate password'; };
    const generate = () => { box.value = makePassword(Number(length.value), symbols.checked); tick.show(true); made(true); sync(); };
    for (const control of [length, symbols]) control.addEventListener('input', () => { paint(); if (!maker.hidden) generate(); });
    box.addEventListener('input', () => { made(false); sync(); });
    paint(); made(false);
    boxes[id] = { box, forget() { box.value = ''; tick.show(false); made(false); } };
    return [box, h('div', { class: 'pp-under' }, tick.node, copy, make, said), maker];
  }

  const group = (title, ...kids) => {
    const step = h('span', { class: 'oc-step' });
    return h('fieldset', { class: 'oc-group', 'aria-label': title }, h('div', { class: 'oc-head' }, step, title), ...kids);
  };
  const hint = text => h('p', { class: 'pp-hint', text });

  const need = select('need', NEEDS.map(([value, label]) => [value, label]), 'open');
  need.hidden = true; need.tabIndex = -1; need.setAttribute('aria-hidden', 'true');
  const radios = NEEDS.map(([value]) => h('input', { type: 'radio', class: 'oc-radio', name: 'pp-need', value,
    onchange: () => { need.value = value; need.dispatchEvent(new Event('change', { bubbles: true })); } }));
  need.addEventListener('change', () => sync());
  const g1 = group('What do you need?', h('div', { class: 'oc-cards pp-needs' },
    NEEDS.map(([value, label, sub], i) => h('label', { class: 'oc-card' }, radios[i], icon(value), h('b', { class: 'oc-name', text: label }), h('small', { class: 'oc-sub', text: sub })))));

  const g2 = group('Password to open the file', ...passwordBox('user', 'Password to open the file', 'Type a password'),
    hint('Give this one to the people who should read the file.'));

  const allowed = ACTIONS.map(([id, label]) => {
    const tick = input('allow-' + id, { type: 'checkbox', checked: true, onchange: () => sync() });
    const state = h('small', { class: 'oc-sub', 'aria-hidden': 'true' });
    return { tick, state, card: h('label', { class: 'oc-card' }, tick, icon(id), h('b', { class: 'oc-name', text: label }), state) };
  });
  const note = h('p', { class: 'pp-warn', role: 'status', 'aria-live': 'polite', hidden: true });
  const noteBold = h('b'), noteText = h('span');
  note.append(icon('warn', 'pp-warn-icon'), h('span', {}, noteBold, ' ', noteText));
  const g3 = group('After opening, people can:', h('div', { class: 'oc-cards pp-can' }, allowed.map(a => a.card)),
    hint('Untick to block. Comment includes filling in forms.'),
    h('div', { class: 'pp-owner' }, h('div', { class: 'pp-owner-title' }, h('b', { text: 'Owner password' }), ' (keep this for yourself)'),
      ...passwordBox('owner', 'Owner password (keep this for yourself)', 'Type a different password'), note));

  const line = h('span', { class: 'oc-summary-line' });
  const problem = h('p', { class: 'pp-problem', role: 'alert', hidden: true });
  const summary = h('div', { class: 'oc-summary' }, h('b', { class: 'oc-summary-title', text: 'Your PDF' }), line, problem);
  const foot = h('p', { class: 'fnote' });
  const layout = h('div', { class: 'oc-layout pp-layout' }, g1, g2, g3, summary, foot);

  const blocked = () => ACTIONS.filter(([id]) => !fields['allow-' + id].checked).map(([, , word]) => word);
  const list = words => words.length < 2 ? words.join('') : words.slice(0, -1).join(', ') + ' and ' + words.at(-1);
  const capital = text => text[0].toUpperCase() + text.slice(1);
  function sync() {
    const wants = need.value, off = blocked(), limits = wants !== 'open', lock = wants !== 'limit';
    radios.forEach(radio => { radio.checked = radio.value === wants; radio.closest('label').classList.toggle('on', radio.checked); });
    g2.hidden = !lock; g3.hidden = !limits;
    [g1, g2, g3].filter(g => !g.hidden).forEach((g, i) => { g.querySelector('.oc-step').textContent = i + 1; });
    allowed.forEach(({ tick, state, card }) => { card.classList.toggle('on', tick.checked); state.textContent = tick.checked ? 'allowed' : 'blocked'; });
    line.textContent = (lock ? 'Opens with a password' : 'Opens without a password') + (!limits ? ' · no limits' : off.length ? ' · ' + list(off) + ' blocked' : ' · nothing blocked yet');
    foot.textContent = 'AES-256 encryption. Save your password' + (wants === 'both' ? 's' : '') + ': nobody can recover ' + (wants === 'both' ? 'them' : 'it') + '.' + (limits ? ' Most PDF programs follow the limits, but not all.' : '');
    const owner = fields.owner.value, same = wants === 'both' && owner && owner === fields.user.value, none = limits && off.length && !owner;
    note.hidden = !same && !none;
    if (same) { noteBold.textContent = 'Both passwords are the same.'; noteText.textContent = 'Everyone who opens the file could then remove the limits. Use a different owner password.'; }
    else if (none) { noteBold.textContent = capital(list(off)) + (off.length > 1 ? ' are' : ' is') + ' blocked, but there is no owner password.'; noteText.textContent = 'Type one, so that only you can change the limits.'; }
    problem.hidden = true;
  }
  /** The first thing that is missing, shown above the button; false when all is well. */
  function missing() {
    const wants = need.value, lock = wants !== 'limit', limits = wants !== 'open';
    const [text, control] = lock && !fields.user.value ? ['Type a password to open the file.', fields.user]
      : limits && !blocked().length ? ['Untick at least one action to block.', allowed[0].tick]
      : limits && !fields.owner.value ? ['Type an owner password, or the limits will not hold.', fields.owner]
      : limits && lock && fields.owner.value === fields.user.value ? ['Use two different passwords.', fields.owner] : [];
    problem.hidden = !text; problem.textContent = text || '';
    control?.focus();
    return Boolean(text);
  }
  /** What the file gets: only the boxes on show count. */
  const values = () => {
    const limits = need.value !== 'open';
    return { userPassword: need.value === 'limit' ? '' : fields.user.value, ownerPassword: limits ? fields.owner.value : '',
      allow: Object.fromEntries(ACTIONS.map(([id]) => [id, !limits || fields['allow-' + id].checked])) };
  };
  const forget = () => { for (const one of Object.values(boxes)) one.forget(); sync(); };
  sync();
  return { nodes: [layout, need], summary, sync, missing, values, forget };
}
