/* QdotPDF Stage 1.24: privacy-first Google Analytics 4.
   - Google's script is loaded only after the visitor presses Accept on the cookie notice.
   - Consent Mode defaults are "denied"; Accept grants analytics_storage only. Ads storage,
     ad user data and ad personalisation stay denied, and Google signals are off.
   - Events carry only the tool name (taken from the page address). File names, page text,
     file sizes and file contents are never read or sent. Page addresses are sent without
     any ?query or #hash part.
   - On any host other than qdotpdf.com (for example the offline test copy on localhost)
     nothing is sent to Google: events are written to the browser console instead. */
(() => {
  'use strict';
  const MEASUREMENT_ID = 'G-JWNT6KJ2NK';
  const STORE_KEY = 'qdotpdf-consent';
  const LIVE_HOSTS = ['qdotpdf.com', 'www.qdotpdf.com'];
  const live = LIVE_HOSTS.includes(location.hostname);

  const file = (location.pathname.split('/').pop() || 'index.html').replace(/\.html$/, '') || 'index';
  const STATIC_PAGES = ['index', 'about', 'contact', 'privacy', 'terms', 'guides'];
  const isToolPage = !STATIC_PAGES.includes(file) && !file.startsWith('how-to-');
  const toolName = isToolPage ? file : null;
  const cleanLocation = location.origin + location.pathname;

  window.dataLayer = window.dataLayer || [];
  function gtag() { window.dataLayer.push(arguments); }
  gtag('consent', 'default', {
    analytics_storage: 'denied',
    ad_storage: 'denied',
    ad_user_data: 'denied',
    ad_personalization: 'denied',
    functionality_storage: 'granted',
    security_storage: 'granted'
  });

  function readChoice() {
    try { const v = localStorage.getItem(STORE_KEY); return v === 'granted' || v === 'denied' ? v : null; }
    catch { return null; }
  }
  function saveChoice(value) { try { localStorage.setItem(STORE_KEY, value); } catch {} }

  let started = false;
  function start() {
    if (started) return;
    started = true;
    gtag('consent', 'update', { analytics_storage: 'granted' });
    gtag('js', new Date());
    gtag('config', MEASUREMENT_ID, {
      page_location: cleanLocation,
      page_referrer: document.referrer ? document.referrer.split(/[?#]/)[0] : undefined,
      allow_google_signals: false,
      allow_ad_personalization_signals: false
    });
    if (live) {
      const s = document.createElement('script');
      s.async = true;
      s.src = 'https://www.googletagmanager.com/gtag/js?id=' + MEASUREMENT_ID;
      document.head.appendChild(s);
    } else {
      console.info('[QdotPDF analytics] Test copy: consent given. Nothing is sent to Google from ' + location.host + '.');
    }
    if (toolName) track('tool_open');
  }

  function stop() {
    if (!started) return;
    gtag('consent', 'update', { analytics_storage: 'denied' });
    // Remove Google Analytics cookies that were set on this domain.
    document.cookie.split(';').map(c => c.split('=')[0].trim()).filter(n => /^_ga/.test(n)).forEach(name => {
      const host = location.hostname;
      [host, '.' + host, '.' + host.replace(/^www\./, '')].forEach(domain => {
        document.cookie = name + '=; Max-Age=0; path=/; domain=' + domain;
      });
      document.cookie = name + '=; Max-Age=0; path=/';
    });
    started = false;
  }

  // Only the tool name is ever attached to an event.
  const lastSent = {};
  function track(name) {
    if (!started || !toolName) return;
    const now = Date.now();
    if (lastSent[name] && now - lastSent[name] < 1500) return;
    lastSent[name] = now;
    if (live) gtag('event', name, { tool_name: toolName });
    else console.info('[QdotPDF analytics] would send:', name, { tool_name: toolName });
  }

  // File chosen or dropped: we only note that it happened, never what the file is.
  document.addEventListener('change', e => {
    const t = e.target;
    if (t && t.matches && t.matches('input[type="file"]') && t.files && t.files.length) track('tool_file_added');
  }, true);
  document.addEventListener('drop', e => {
    if (e.dataTransfer && e.dataTransfer.types && Array.from(e.dataTransfer.types).includes('Files')) track('tool_file_added');
  }, true);

  // A finished job shows a download link that points at a file made on this device (blob: or data:).
  const isResultLink = a => a && a.tagName === 'A' && a.hasAttribute('download') && /^(blob|data):/.test(a.getAttribute('href') || '');
  const seenResults = new WeakMap();
  function noteResult(a) {
    if (!isResultLink(a)) return;
    const href = a.getAttribute('href');
    if (seenResults.get(a) === href) return;
    seenResults.set(a, href);
    track('tool_job_done');
  }
  function scan(node) {
    if (!node || node.nodeType !== 1) return;
    if (node.tagName === 'A') noteResult(node);
    if (node.querySelectorAll) node.querySelectorAll('a[download]').forEach(noteResult);
  }
  if (toolName) {
    const watch = () => new MutationObserver(list => {
      for (const m of list) {
        if (m.type === 'attributes') noteResult(m.target);
        else m.addedNodes.forEach(scan);
      }
    }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['href', 'download'] });
    if (document.body) watch(); else document.addEventListener('DOMContentLoaded', watch);
  }

  // Download pressed (link on the page, or a link the tool clicks for you).
  document.addEventListener('click', e => {
    const a = e.target && e.target.closest ? e.target.closest('a[download]') : null;
    if (a) { noteResult(a); track('tool_download'); }
  }, true);
  const nativeClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (!this.isConnected && this.hasAttribute('download')) { noteResult(this); track('tool_download'); }
    return nativeClick.apply(this, arguments);
  };

  // Cookie notice.
  const CSS = '.qd-consent{position:fixed;left:16px;bottom:16px;z-index:1300;max-width:400px;padding:16px 18px;border:1px solid var(--line,#dbe5e9);border-left:4px solid var(--brand-pop,#e58b1e);border-radius:14px;background:var(--surface,#fff);color:var(--ink,#102b3d);box-shadow:0 10px 30px var(--shadow,#102b3d33);font:14px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif}'
    + '.qd-consent h2{margin:0 0 6px;font-size:15px;font-weight:700}.qd-consent p{margin:0 0 12px;color:var(--ink-2,#51636f)}.qd-consent a{color:var(--accent-ink,#087c79)}'
    + '.qd-consent .qd-consent-actions{display:flex;gap:8px;flex-wrap:wrap}.qd-consent button{min-height:38px;padding:0 16px;border-radius:999px;font:600 14px system-ui,-apple-system,"Segoe UI",sans-serif;cursor:pointer}'
    + '.qd-consent .qd-accept{border:0;background:var(--accent,#0c8584);color:var(--on-brand,#fff)}.qd-consent .qd-accept:hover{background:var(--accent-hover,#075f63)}'
    + '.qd-consent .qd-decline{border:1px solid var(--line-2,#c6d6db);background:transparent;color:var(--ink,#102b3d)}.qd-consent .qd-decline:hover{background:var(--hover,#eaf3f4)}'
    + '.qd-consent button:focus-visible{outline:3px solid var(--brand-pop,#e58b1e);outline-offset:2px}'
    + '@media(max-width:520px){.qd-consent{left:8px;right:8px;bottom:8px;max-width:none}}@media print{.qd-consent{display:none}}';

  let banner = null;
  function showBanner() {
    if (banner) { banner.querySelector('.qd-accept').focus(); return; }
    if (!document.getElementById('qd-consent-css')) {
      const style = document.createElement('style');
      style.id = 'qd-consent-css';
      style.textContent = CSS;
      document.head.appendChild(style);
    }
    banner = document.createElement('section');
    banner.className = 'qd-consent';
    banner.setAttribute('role', 'region');
    banner.setAttribute('aria-label', 'Cookie choice');
    banner.innerHTML = '<h2>Help us improve QdotPDF</h2>'
      + '<p>May we use Google Analytics cookies to count visits and see which tools are used? '
      + 'Your files stay on your device and are never part of this. '
      + '<a href="privacy.html#cookies">Privacy</a></p>'
      + '<div class="qd-consent-actions"><button type="button" class="qd-accept">Accept</button>'
      + '<button type="button" class="qd-decline">Decline</button></div>';
    banner.querySelector('.qd-accept').addEventListener('click', () => { saveChoice('granted'); hideBanner(); start(); });
    banner.querySelector('.qd-decline').addEventListener('click', () => { saveChoice('denied'); hideBanner(); stop(); });
    document.body.appendChild(banner);
  }
  function hideBanner() { if (banner) { banner.remove(); banner = null; } }

  function addSettingsLink() {
    const nav = document.querySelector('footer nav[aria-label="About QdotPDF"]');
    if (nav && !nav.querySelector('[data-cookie-settings]')) {
      const a = document.createElement('a');
      a.href = 'privacy.html#cookies';
      a.textContent = 'Cookie settings';
      a.setAttribute('data-cookie-settings', '');
      nav.appendChild(a);
    }
    document.addEventListener('click', e => {
      const link = e.target && e.target.closest ? e.target.closest('[data-cookie-settings]') : null;
      if (link) { e.preventDefault(); showBanner(); }
    });
  }

  const choice = readChoice();
  if (choice === 'granted') start();
  const ready = () => { addSettingsLink(); if (!choice) showBanner(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready); else ready();
})();
