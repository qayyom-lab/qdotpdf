(() => {
  'use strict';
  const widget = document.querySelector('.find-tool');
  if (!widget) return;
  const input = widget.querySelector('#find-tool-query');
  const clear = widget.querySelector('.find-tool-clear');
  const box = widget.querySelector('.find-tool-dropdown');
  const list = widget.querySelector('#find-tool-results');
  const status = widget.querySelector('.find-tool-status');
  const empty = widget.querySelector('.find-tool-empty');
  const officeNote = widget.querySelector('.find-tool-office-note');
  const seeAll = empty.querySelector('a[href="#tools"]');
  const label = widget.querySelector('label');
  const popular = document.querySelector('#tools');
  const mobile = window.matchMedia('(max-width: 600px)');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const viewport = window.visualViewport;
  // Word and Excel work in both directions; PowerPoint only from PDF.
  const officeWay = /\b(?:word|excel|docx?|xlsx?|csv|spreadsheet|powerpoint|pptx?)\b.* to pdf\b/;
  const officeWords = /\b(?:word|excel|docx?|xlsx?|powerpoint|pptx?)\b/;
  const aliases = {
    'merge-pdf': 'combine join concatenate collate PDFs multiple documents',
    'split-pdf': 'separate divide cut scissors break apart PDF',
    'edit-pdf': 'modify change existing text add image stamps draw on PDF',
    'organize-pdf': 'organise arrange reorder rearrange move duplicate PDF pages',
    'rotate-pdf': 'turn sideways upside down landscape portrait fix orientation',
    'extract-pdf-pages': 'select save export chosen separate pages',
    'delete-pdf-pages': 'remove blank pages find blank pages remove empty pages delete empty sheets clean scan',
    'add-blank-page-to-pdf': 'insert blank page empty sheet append',
    'compress-pdf': 'make file smaller shrink reduce file size optimize',
    'crop-pdf': 'trim edges remove margins',
    'resize-pdf': 'change paper size A4 A3 letter legal bigger smaller dimensions',
    'add-page-numbers-to-pdf': 'paginate pagination number pages footer',
    'watermark-pdf': 'stamp logo text watermark background',
    'protect-pdf': 'add password lock encrypt secure permissions',
    'unlock-pdf': 'remove password decrypt open protected PDF',
    'redact-pdf': 'permanently remove confidential sensitive information black out censor',
    'ocr-pdf': 'scanned PDF scan PDF scanned document searchable recognize recognition OCR image to text',
    'sign-pdf': 'signature autograph electronically sign',
    'flatten-pdf': 'make interactive fields static noneditable',
    'compare-pdf': 'compare versions changes differences diff visual',
    'grayscale-pdf': 'black and white monochrome grey gray',
    'pdf-metadata': 'document properties author title clear metadata remove metadata',
    'booklet-pdf': 'book fold booklet duplex',
    'multiple-pages-per-sheet': 'N up N-up print two pages per sheet multiple pages per sheet',
    'fill-pdf-forms': 'complete fill existing form interactive AcroForm answers',
    'images-to-pdf': 'convert image images photos pictures JPG JPEG PNG WebP to PDF scans',
    'jpg-to-pdf': 'convert JPEG JPG to PDF',
    'png-to-pdf': 'convert PNG to PDF',
    'webp-to-pdf': 'convert WebP to PDF',
    'pdf-to-jpg': 'convert PDF to JPEG PDF to JPG pages to photos image images pictures',
    'pdf-to-png': 'convert PDF to PNG',
    'pdf-to-webp': 'convert PDF to WebP',
    'pdf-to-word': 'convert PDF to Word document doc docx editable scan to Word Microsoft Office OCR',
    'word-to-pdf': 'convert Word to PDF docx doc docm document letter contract CV to PDF Google Docs Microsoft Office print save',
    'pdf-to-excel': 'convert PDF to Excel spreadsheet xls xlsx csv table tables bank statement extract table Google Sheets Microsoft Office',
    'pdf-to-powerpoint': 'convert PDF to PowerPoint presentation ppt pptx slides slide deck Keynote Google Slides Microsoft Office editable',
    'powerpoint-to-pdf': 'convert PowerPoint to PDF presentation ppt pptx ppsx slides slide deck handout notes Keynote Google Slides Microsoft Office print save',
    'excel-to-pdf': 'convert Excel to PDF xlsx xls xlsm csv spreadsheet workbook sheet to PDF Google Sheets Microsoft Office print save',
    'pdf-to-text': 'convert PDF to text',
    'text-to-pdf': 'convert text to PDF txt markdown md notepad plain text paste text',
    'create-pdf': 'create new PDF write document letter memo notice price list meeting notes minutes cover letter job application receipt invoice quotation quote resume CV table blank page type make PDF from scratch editor'
  };
  const norm = (value) => value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const ignored = new Set(['a', 'an', 'the', 'my', 'how', 'can', 'i', 'do', 'with', 'from', 'in', 'on']);
  const seen = new Set();
  const cards = [...document.querySelectorAll('main .tool-group a.tool-card[href], main .tool-group a.tool-link[href]')].flatMap((card) => {
    const href = card.getAttribute('href');
    if (!/^[a-z0-9-]+\.html$/.test(href) || seen.has(href)) return [];
    const name = card.querySelector('strong')?.textContent.trim();
    if (!name) return [];
    seen.add(href);
    const slug = href.slice(0,-5);
    const description = card.dataset.desc || card.querySelector('p')?.textContent.trim() || '';
    const title = norm(name), alias = norm(aliases[slug] || '');
    return [{card,href,slug,name,description,title,alias,titleWords:title.split(' '),aliasWords:alias.split(' '),words:norm(name+' '+slug+' '+description+' '+alias).split(' ')}];
  });
  const pinned = new Map([
    ['remove blank pages','delete-pdf-pages'], ['find blank pages','delete-pdf-pages'], ['remove empty pages','delete-pdf-pages'],
    ['scanned pdf','ocr-pdf'], ['scan pdf','ocr-pdf'], ['make pdf searchable','ocr-pdf'],
    // Stage 1.35: "image to pdf" must not rank OCR first (OCR's alias "image to text" shares "image to").
    ...['image','images','picture','pictures','photo','photos'].flatMap(w => [
      [w+' to pdf','images-to-pdf'], [w+' pdf','images-to-pdf'], ['convert '+w+' to pdf','images-to-pdf'],
      ['pdf to '+w,'pdf-to-jpg'], ['convert pdf to '+w,'pdf-to-jpg']
    ])
  ]);
  if (!cards.length) return;
  let hits = [], choices = [], selected = -1;
  const setActive = (index, scroll = false) => {
    selected = index;
    choices.forEach((option,i) => option.setAttribute('aria-selected', String(i === index)));
    if (choices[index]) {
      input.setAttribute('aria-activedescendant', choices[index].id);
      if (scroll) choices[index].scrollIntoView({block:'nearest'});
    } else input.removeAttribute('aria-activedescendant');
  };
  const close = () => {
    box.hidden = true;
    input.setAttribute('aria-expanded','false');
    setActive(-1);
  };
  function addOption(item, index) {
    const option = document.createElement('a');
    option.className = 'find-tool-hit';
    option.id = 'find-tool-option-'+index;
    option.href = item.href;
    option.tabIndex = -1;
    option.setAttribute('role','option');
    option.setAttribute('aria-label',item.name+(item.description ? '. '+item.description : ''));
    const icon = document.createElement('span');
    icon.className = 'find-tool-icon';
    icon.setAttribute('aria-hidden','true');
    const svg = item.card.querySelector('.tool-icon svg');
    if (svg) icon.append(svg.cloneNode(true));
    else icon.textContent = '›';
    const copy = document.createElement('span');
    copy.className = 'find-tool-copy';
    const title = document.createElement('strong');
    title.textContent = item.name;
    const description = document.createElement('small');
    description.textContent = item.slug === 'delete-pdf-pages' ? 'Find blank pages and review them before deleting.' : item.description;
    copy.append(title, description);
    const arrow = document.createElement('span');
    arrow.className = 'find-tool-arrow';
    arrow.setAttribute('aria-hidden','true');
    arrow.textContent = '→';
    option.append(icon,copy,arrow);
    option.addEventListener('pointermove', (event) => {if (event.pointerType === 'mouse') setActive(index);});
    return option;
  }
  const update = () => {
    const value = norm(input.value);
    clear.hidden = !input.value;
    if (!value) { list.replaceChildren(); status.textContent = ''; choices=[]; hits=[]; close(); return; }
    const tokens = value.split(' ').filter(t => !ignored.has(t));
    const phrase = tokens.join(' ');
    const preferred = pinned.get(phrase) || pinned.get(value);
    // Allow useful fragments inside titles, not inside descriptions.
    // At least three characters keeps very short fragments from flooding results.
    const intent = tokens.filter(t => t !== 'pdf' && t !== 'to');
    // Stage 1.35: for "X to Y", the tool that converts in that direction comes first
    // ("pdf to jpg" shows PDF to Images before JPG to PDF).
    const sides = phrase.split(' to ');
    const sideMatch = (want, have) => want.length > 0 && want.every(t => have.some(w => w === t || (t.length >= 2 && w.startsWith(t))));
    const direction = (item) => {
      if (sides.length !== 2) return 0;
      const [from, to] = sides.map(side => side.split(' ').filter(Boolean));
      for (const name of [item.title, item.slug.replace(/-/g,' ')]) {
        const parts = name.split(' to ');
        if (parts.length !== 2) continue;
        const [a, b] = parts.map(part => part.split(' '));
        if (sideMatch(from, a) && sideMatch(to, b)) return 120;
        if (sideMatch(from, b) && sideMatch(to, a)) return -40;
      }
      return 0;
    };
    hits = cards.map((item, i) => {
      const insideTitle = (term) => term.length >= 3 && item.titleWords.some(word => word.includes(term));
      const termsMatch = tokens.length && tokens.every(term =>
        item.words.some(word => word === term || (term.length >= 2 && word.startsWith(term))) ||
        insideTitle(term)
      );
      if (/^pdf-to-(?:word|excel|powerpoint)$/.test(item.slug) && officeWay.test(value)) return null;
      if (/^(?:word|excel)-to-pdf$/.test(item.slug) && /\bpdf to\b/.test(value)) return null;
      if (!termsMatch && item.slug !== preferred) return null;
      const exactIntent = intent.length && intent.every(term => item.aliasWords.includes(term));
      const titleAtWordStart = (' '+item.title).includes(' '+value);
      const titleInside = intent.some(insideTitle);
      const score = (item.slug === preferred ? 1000 : 0) +
        (item.title === value ? 180 : item.title.startsWith(value) ? 95 : titleAtWordStart ? 65 : titleInside ? 38 : 0) +
        (exactIntent ? 60 : item.alias.includes(phrase) ? 27 : 0) +
        tokens.reduce((acc,t)=>acc+(item.titleWords.includes(t) ? 8 : 0),0) +
        direction(item);
      return {item,i,score};
    }).filter(Boolean).sort((a,b)=>b.score-a.score || a.i-b.i);
    choices = hits.map((hit,i)=>addOption(hit.item,i));
    list.replaceChildren(...choices);
    list.scrollTop = 0;
    status.textContent = hits.length ? hits.length+' matching '+(hits.length===1 ? 'tool' : 'tools') : 'No matching tools. Try “merge”, “sign” or “scanned PDF”.';
    empty.hidden = hits.length > 0;
    officeNote.hidden = hits.length > 0 || !officeWords.test(value);
    list.hidden = hits.length === 0;
    box.hidden = false;
    input.setAttribute('aria-expanded','true');
    setActive(choices.length ? 0 : -1);
  };
  input.addEventListener('input',update);
  const scrollBehavior = () => reducedMotion.matches ? 'instant' : 'smooth';
  const topBuffer = () => (document.querySelector('.home-header')?.getBoundingClientRect().height ?? 0) + 12;
  const placeNearTop = (target) => {
    const y = window.scrollY + target.getBoundingClientRect().top - topBuffer() - (viewport?.offsetTop ?? 0);
    window.scrollTo({top:Math.max(0,y), behavior:scrollBehavior()});
  };
  const adjustPhone = (scroll) => {
    if (!mobile.matches || document.activeElement !== input) return;
    const room = (viewport?.height ?? window.innerHeight) - topBuffer() - widget.getBoundingClientRect().height - 44;
    widget.style.setProperty('--find-tool-list-room', Math.max(72,room)+'px');
    if (scroll) placeNearTop(label);
  };
  let lastHeight = 0;
  let resizeTimer;
  input.addEventListener('focus',() => {
    update();
    if (!mobile.matches) return;
    lastHeight = viewport?.height ?? window.innerHeight;
    requestAnimationFrame(() => adjustPhone(true));
  });
  // Touch keyboards may resize the visual viewport after focus and native scrolling.
  viewport?.addEventListener('resize',() => {
    if (!mobile.matches || document.activeElement !== input) return;
    const nextHeight = viewport.height;
    if (Math.abs(nextHeight-lastHeight)<24) return;
    const shortened = nextHeight < lastHeight;
    lastHeight = nextHeight;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => adjustPhone(shortened),100);
  });
  seeAll.addEventListener('click',(event) => {
    if (!popular || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    const target = popular.querySelector('h2') || popular;
    target.tabIndex = -1;
    target.focus({preventScroll:true});
    close();
    placeNearTop(target);
  });
  input.addEventListener('click',()=>{if (box.hidden) update();});
  input.addEventListener('keydown', (event) => {
    if (event.isComposing) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (box.hidden) { if (!norm(input.value)) return; update(); event.preventDefault(); if (event.key==='ArrowUp' && choices.length) setActive(choices.length-1,true); return; }
      if (!choices.length) return;
      event.preventDefault();
      setActive((selected+(event.key==='ArrowDown' ? 1 : -1)+choices.length)%choices.length,true);
    } else if (event.key === 'Enter' && !box.hidden && choices[selected]) {
      event.preventDefault();
      choices[selected].click();
    }
  });
  widget.addEventListener('keydown',(event) => {
    if (event.isComposing || event.key !== 'Escape' || box.hidden) return;
    event.preventDefault();
    if (document.activeElement !== input) input.focus({preventScroll:true});
    close();
  });
  clear.addEventListener('click',()=>{input.value='';update();input.focus();});
  document.addEventListener('pointerdown',(event)=>{if (!widget.contains(event.target)) close();});
  widget.addEventListener('focusout',(event)=>{if (!widget.contains(event.relatedTarget)) close();});
  widget.hidden = false;
})();
