/* QdotPDF Stage 1.34/1.35: share buttons.
   Plain share links only: no third-party scripts, widgets or trackers.
   Shares a QdotPDF page link, never the user's file. */
(() => {
  'use strict';
  if (window.__qdotShare) return;
  window.__qdotShare = true;

  const ICON = {
    whatsapp: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.8a9.2 9.2 0 0 0-7.9 13.9L3 21.2l4.6-1.2A9.2 9.2 0 1 0 12 2.8z" fill="#25D366"/><path d="M9.1 7.6c-.2-.5-.5-.5-.7-.5h-.6c-.2 0-.6.1-.9.4-.3.3-1.2 1.1-1.2 2.7s1.2 3.1 1.3 3.3c.2.2 2.3 3.6 5.6 4.9 2.8 1.1 3.3.9 3.9.8.6-.1 1.9-.8 2.2-1.5.3-.7.3-1.4.2-1.5-.1-.1-.3-.2-.7-.4l-2.2-1.1c-.3-.1-.5-.2-.7.2l-1 1.2c-.2.2-.4.2-.7.1-.3-.2-1.4-.5-2.6-1.6-1-.9-1.6-1.9-1.8-2.2-.2-.3 0-.5.1-.7l.5-.6.3-.5c.1-.2 0-.4 0-.5l-1-2.5z" fill="#fff"/></svg>',
    linkedin: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="2.5" width="19" height="19" rx="3.5" fill="#0A66C2"/><rect x="6" y="10" width="2.6" height="8" fill="#fff"/><circle cx="7.3" cy="7" r="1.6" fill="#fff"/><path d="M10.6 10h2.5v1.2c.5-.8 1.4-1.4 2.7-1.4 2.2 0 2.9 1.4 2.9 3.6V18h-2.6v-4.1c0-1-.2-1.9-1.4-1.9s-1.5.9-1.5 1.9V18h-2.6z" fill="#fff"/></svg>',
    x: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="2.5" width="19" height="19" rx="4" fill="#111"/><path d="M7 6.5h3l7 11h-3z" fill="#fff"/><path d="M16.4 6.5h1.3l-5 5.6-.7-1zM7.1 17.5l5-5.6.7 1-4.4 4.6z" fill="#fff"/></svg>',
    facebook: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9.5" fill="#1877F2"/><path d="M13.2 21.4v-6.9h2.3l.4-2.7h-2.7v-1.7c0-.8.3-1.3 1.4-1.3H16V6.4c-.3 0-1.1-.1-2-.1-2 0-3.4 1.2-3.4 3.5v2H8.3v2.7h2.3v6.9z" fill="#fff"/></svg>',
    email: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="5" width="19" height="14" rx="2.5" fill="#5b6770"/><path d="M4 7l8 6 8-6" fill="none" stroke="#fff" stroke-width="1.8" stroke-linejoin="round"/></svg>',
    copy: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="#0a979f" stroke-width="2.2" stroke-linecap="round"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/></svg>',
    star: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="#ff9100" stroke-width="2" stroke-linejoin="round"><path d="M12 3.5l2.6 5.3 5.9.9-4.2 4.1 1 5.8L12 16.9l-5.3 2.7 1-5.8-4.2-4.1 5.9-.9z"/></svg>',
    share: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2"><circle cx="18" cy="5.5" r="2.8"/><circle cx="6" cy="12" r="2.8"/><circle cx="18" cy="18.5" r="2.8"/><path d="M8.5 10.7l7-3.9M8.5 13.3l7 3.9"/></svg>'
  };
  const NAMES = [['whatsapp', 'WhatsApp'], ['linkedin', 'LinkedIn'], ['x', 'X'], ['facebook', 'Facebook'], ['email', 'Email'], ['copy', 'Copy link']];
  const SITE = 'https://qdotpdf.com/';
  const BLURB = 'Free PDF tools that work in your browser. No sign-up, and files never leave your device.';

  // The page's public address (from its canonical link), so shares from an offline copy still point to qdotpdf.com.
  const pageUrl = () => {
    // A page can name the link to share (the 404 page shares the home page, not the broken address).
    const own = document.body && document.body.getAttribute('data-share-url');
    if (own && /^https:\/\/qdotpdf\.com\//.test(own)) return own;
    const c = document.querySelector('link[rel="canonical"]');
    const href = c && c.getAttribute('href');
    if (href && /^https:\/\//.test(href)) return href;
    const file = (location.pathname.split('/').pop() || '').replace(/[^a-z0-9.-]/gi, '');
    return file && file !== 'index.html' ? SITE + file : SITE;
  };
  // Stage 1.48: Edge visitors get the Edge add-ons link; everyone else keeps the Chrome Web Store.
  const CHROME_EXT = 'https://chromewebstore.google.com/detail/khocebllejnejpnfncaofpbekfhhpffi';
  const EDGE_EXT = 'https://microsoftedge.microsoft.com/addons/detail/qdotpdf-free-pdf-editor-/dcbljjblnodefdaieiekbkcgdednlmgb';
  const isEdge = (() => {
    const brands = navigator.userAgentData && navigator.userAgentData.brands;
    if (brands && brands.some(b => /Microsoft Edge/i.test(b.brand))) return true;
    return /\bEdg(e|A|iOS)?\//.test(navigator.userAgent || '');
  })();
  const EXT = isEdge ? { href: EDGE_EXT, label: 'Get the Edge extension' } : { href: CHROME_EXT, label: 'Get the Chrome extension' };
  // Stage 1.52: Safari, Firefox and iPhone/iPad browsers can't use either extension, so they don't see the link.
  const agent = navigator.userAgent || '';
  const canExtend = /\bChrome\/|\bChromium\//.test(agent) && !/Firefox|FxiOS|CriOS|EdgiOS/.test(agent);
  const fixExtLinks = () => {
    if (!canExtend) { document.querySelectorAll('a.sf-ext').forEach(a => a.remove()); return; }
    if (!isEdge) return;
    document.querySelectorAll('a.sf-ext').forEach(a => {
      a.href = EDGE_EXT;
      const img = a.querySelector('img');
      a.textContent = EXT.label;
      if (img) a.prepend(img);
    });
  };
  const pageTitle = () => (document.title || 'QdotPDF').trim();

  const shareLink = (kind, url, text) => {
    const u = encodeURIComponent(url), t = encodeURIComponent(text);
    switch (kind) {
      case 'whatsapp': return 'https://wa.me/?text=' + encodeURIComponent(text + ' ' + url);
      case 'linkedin': return 'https://www.linkedin.com/sharing/share-offsite/?url=' + u;
      case 'x': return 'https://x.com/intent/tweet?text=' + t + '&url=' + u;
      case 'facebook': return 'https://www.facebook.com/sharer/sharer.php?u=' + u;
      case 'email': return 'mailto:?subject=' + encodeURIComponent('Have a look at QdotPDF') + '&body=' + encodeURIComponent(text + '\n\n' + url);
      default: return url;
    }
  };

  // Phones and tablets: one button that opens the device's own share menu.
  const nativeShare = () => typeof navigator.share === 'function' && matchMedia('(pointer: coarse)').matches;

  let toastTimer = 0;
  const toast = msg => {
    let el = document.querySelector('.qs-toast');
    if (!el) { el = document.createElement('div'); el.className = 'qs-toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
    el.textContent = msg; el.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.hidden = true; }, 2200);
  };
  const copyText = async value => {
    try { await navigator.clipboard.writeText(value); return true; } catch (e) { /* fall back below */ }
    const ta = document.createElement('textarea');
    ta.value = value; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;left:-9999px;top:0';
    document.body.appendChild(ta); ta.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    ta.remove(); return ok;
  };
  const doCopy = async (url, btn) => {
    const ok = await copyText(url);
    toast(ok ? 'Link copied' : 'Could not copy. The link is ' + url);
    if (ok && btn && (btn.classList.contains('qs-btn') || btn.classList.contains('qs-menu-item'))) {
      const label = btn.querySelector('.qs-label');
      if (label) { label.textContent = 'Copied'; btn.classList.add('qs-done'); setTimeout(() => { label.textContent = 'Copy link'; btn.classList.remove('qs-done'); }, 2000); }
    }
  };
  const openNative = async (url, text, title) => {
    try { await navigator.share({ title, text, url }); } catch (e) { /* user closed the menu */ }
  };

  const el = (tag, attrs, html) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) n.setAttribute(k, v);
    if (html) n.innerHTML = html;
    return n;
  };
  // Build the six buttons. style: 'pill' (icon + name), 'icon' (round icon), 'mini' (small grey icon).
  const buttons = (style, getUrl, text) => NAMES.map(([kind, name]) => {
    const cls = style === 'pill' ? 'qs-btn' : style === 'icon' ? 'qs-icon' : '';
    const inner = ICON[kind] + (style === 'pill' ? '<span class="qs-label">' + name + '</span>' : '');
    let n;
    if (kind === 'copy') {
      n = el('button', { type: 'button', class: cls, 'aria-label': 'Copy link', title: 'Copy link' }, inner);
      n.addEventListener('click', () => doCopy(getUrl(), n));
    } else {
      n = el('a', { class: cls, href: shareLink(kind, getUrl(), text), target: kind === 'email' ? '_self' : '_blank', rel: 'noopener noreferrer', 'aria-label': 'Share on ' + name, title: name }, inner);
      if (kind === 'email') n.setAttribute('aria-label', 'Share by email');
    }
    if (!cls) n.removeAttribute('class');
    return n;
  });

  /* A + D: finish (download) page card. */
  const RESULT = '#done, #finish-done, #sp-done';
  const addFinishCard = section => {
    if (section.hidden || section.querySelector(':scope > .qs-card')) return;
    if (!section.querySelector('a[download], a.download, .done-note')) return;
    const url = pageUrl(), text = 'QdotPDF: ' + BLURB;
    const card = el('div', { class: 'qs-card', 'data-qdot-share': 'finish' });
    card.appendChild(el('h3', {}, 'Saved you time? Share '
      + '<img class="qs-logo qs-logo-light" src="assets/brand/qdotpdf-logo-full.svg?v=2" alt="QdotPDF" width="91" height="26">'
      + '<img class="qs-logo qs-logo-dark" src="assets/brand/qdotpdf-logo-full-dark.svg?v=2" alt="QdotPDF" aria-hidden="true" width="91" height="26">'
      + ' with a friend'));
    card.appendChild(el('p', {}, 'Free, no sign-up, and files never leave the device.'));
    if (nativeShare()) {
      const b = el('button', { type: 'button', class: 'qs-phone' }, ICON.share + '<span>Share QdotPDF with a friend</span>');
      b.addEventListener('click', () => openNative(url, text, 'QdotPDF'));
      card.appendChild(b);
    } else {
      const row = el('div', { class: 'qs-row' });
      buttons('pill', () => url, text).forEach(b => row.appendChild(b));
      card.appendChild(row);
    }
    card.appendChild(el('p', { class: 'qs-fine' }, 'We share the QdotPDF link only. Your PDF is never shared.'));
    section.appendChild(card);
  };
  const scanResults = () => document.querySelectorAll(RESULT).forEach(addFinishCard);

  /* B: guide and article pages. */
  const addGuide = () => {
    const main = document.querySelector('main.guide-main');
    if (!main || main.querySelector('.qs-end')) return;
    const isGuide = /how-to-/.test(location.pathname);
    const url = pageUrl(), text = pageTitle();
    // Stage 1.35: no share row at the top of guides (the header Share pill covers it); keep the box at the end.

    const end = el('div', { class: 'qs-end', 'data-qdot-share': 'guide-end' });
    end.appendChild(el('strong', {}, isGuide ? 'Found this guide useful? Send it to a colleague.' : 'Found this useful? Send it to a colleague.'));
    const endRow = el('div', { class: 'qs-row' });
    if (nativeShare()) {
      const b = el('button', { type: 'button', class: 'qs-phone' }, ICON.share + '<span>Share this page</span>');
      b.addEventListener('click', () => openNative(url, text, text));
      endRow.appendChild(b);
    } else buttons('pill', () => url, text).forEach(b => endRow.appendChild(b));
    end.appendChild(endRow);
    const meta = main.querySelector('.static-meta');
    if (meta) meta.before(end); else main.appendChild(end);
  };

  /* C: quiet footer line on every page. */
  const addFooter = () => {
    const brand = document.querySelector('[data-site-footer] .sf-brand');
    if (!brand || brand.querySelector('.qs-foot')) return;
    const text = 'QdotPDF: ' + BLURB;
    const wrap = el('div', { class: 'qs-foot', 'data-qdot-share': 'footer' });
    // Stage 1.35: icons only, without the "Share QdotPDF" words.
    const mini = el('span', { class: 'qs-mini', role: 'group', 'aria-label': 'Share QdotPDF' });
    buttons('mini', () => SITE, text).forEach(b => mini.appendChild(b));
    wrap.appendChild(el('span', { class: 'qs-foot-say' }, 'Tell a friend:'));
    wrap.appendChild(mini);
    brand.appendChild(wrap);
  };

  /* E/F: "Share" pill next to the header theme switch (Edit PDF: start screen only). */
  const addHeaderPill = () => {
    const existing = document.querySelector('.qs-pill-wrap');
    if (existing) {
      // The theme switch is added after page load; keep the pill on its right.
      const later = document.querySelector('header .theme-switch');
      if (later && existing.previousElementSibling !== later) { existing.classList.remove('qs-pill-solo'); later.after(existing); existing.after(...document.querySelectorAll('.qs-guides')); }
      return;
    }
    // Stage 1.44: Edit PDF shows the pill on its start screen only (CSS hides it once a file is open).
    if (!document.body.hasAttribute('data-edit-refined') && /(?:^|\/)(?:edit|workspace)\.html$/.test(location.pathname)) return;
    const sw = document.querySelector('header .theme-switch');
    const header = document.querySelector('body > header, header.home-header');
    // Pages without a theme switch (guides, About, Privacy) get the pill on its own at the right.
    if (!sw && (!header || document.readyState === 'loading')) return;
    const url = pageUrl(), text = pageTitle();
    const wrap = el('div', { class: 'qs-pill-wrap' });
    const pill = el('button', { type: 'button', class: 'qs-pill', 'aria-haspopup': 'true', 'aria-expanded': 'false', title: 'Share this page' }, ICON.share + '<span>Share</span>');
    const menu = el('div', { class: 'qs-menu', role: 'menu', hidden: '' });
    menu.appendChild(el('div', { class: 'qs-menu-title' }, 'Share QdotPDF'));
    buttons('pill', () => url, text).forEach(b => { b.className = 'qs-menu-item'; b.setAttribute('role', 'menuitem'); menu.appendChild(b); });
    // Stage 1.40: bookmark tip + Chrome extension, under a thin divider.
    menu.appendChild(el('div', { class: 'qs-menu-sep', role: 'separator' }));
    const bm = el('button', { type: 'button', class: 'qs-menu-item', role: 'menuitem' }, ICON.star + '<span class="qs-label">Bookmark QdotPDF</span>');
    bm.addEventListener('click', () => {
      const mac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
      toast(matchMedia('(pointer: coarse)').matches ? 'Use your browser menu (⋮ or Share) and choose Add bookmark.' : 'Press ' + (mac ? '⌘ + D' : 'Ctrl + D') + ' to bookmark QdotPDF.');
    });
    menu.appendChild(bm);
    const ext = el('a', { class: 'qs-menu-item qs-menu-ext', role: 'menuitem', href: EXT.href, target: '_blank', rel: 'noopener' }, '<img src="/assets/brand/qdotpdf-mark-2x.png" alt="" width="22" height="22"><span class="qs-label">' + EXT.label + '</span>');
    if (canExtend) menu.appendChild(ext);
    menu.appendChild(el('div', { class: 'qs-menu-note' }, 'Shares this page\'s link only, never your files.'));
    const close = () => { menu.hidden = true; pill.setAttribute('aria-expanded', 'false'); pill.classList.remove('qs-on'); };
    pill.addEventListener('click', e => {
      e.stopPropagation();
      if (nativeShare()) { openNative(url, text, text); return; }
      const open = menu.hidden;
      menu.hidden = !open; pill.setAttribute('aria-expanded', String(open)); pill.classList.toggle('qs-on', open);
      if (open) { const first = menu.querySelector('.qs-menu-item'); if (first) first.focus({ preventScroll: true }); }
    });
    menu.addEventListener('click', e => { if (e.target.closest('.qs-menu-item')) setTimeout(close, 150); });
    document.addEventListener('click', e => { if (!wrap.contains(e.target)) close(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && !menu.hidden) { close(); pill.focus(); } });
    wrap.appendChild(pill); wrap.appendChild(menu);
    if (sw) sw.after(wrap); else { wrap.classList.add('qs-pill-solo'); header.appendChild(wrap); }
    // Stage 1.44: round Guides button next to Share on phones and tablets (the header menu is hidden there).
    if (document.querySelector('.qd-nav-guides')) {
      const g = el('a', { class: 'qs-guides', href: '/guides.html', title: 'Guides', 'aria-label': 'Guides' }, '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 6.5C10 5 7 4.5 3.5 5v13c3.5-.5 6.5 0 8.5 1.5 2-1.5 5-2 8.5-1.5V5C17 4.5 14 5 12 6.5z"/><path d="M12 6.5v13"/></svg>');
      // Stage 1.59: "All tools" button before it, for the same screens.
      const t = el('a', { class: 'qs-guides qs-tools', href: '/#tools', title: 'All tools', 'aria-label': 'All tools' }, '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5"/></svg>');
      wrap.after(t, g);
    }
  };

  /* Stage 1.59: Convert menu in the header: close on Escape, a click elsewhere, a chosen link, or when the focus leaves it. */
  const addConvertMenu = () => {
    const menu = document.querySelector('.qd-cv');
    if (!menu) return;
    const close = () => { menu.open = false; };
    document.addEventListener('click', e => { if (!menu.contains(e.target) || e.target.closest('.qd-cv a')) close(); }, true);
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && menu.open) { close(); menu.querySelector('summary').focus(); } });
    menu.addEventListener('focusout', e => { if (e.relatedTarget && !menu.contains(e.relatedTarget)) close(); });
  };

  const start = () => {
    fixExtLinks();
    addHeaderPill();
    addConvertMenu();
    addFooter();
    addGuide();
    scanResults();
    // Result screens are drawn (and redrawn) after a job finishes, so watch for them.
    let queued = false;
    new MutationObserver(() => {
      if (queued) return; queued = true;
      requestAnimationFrame(() => { queued = false; scanResults(); addHeaderPill(); });
    }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
