/* QdotPDF Stage 1.24: privacy-first Google Analytics 4.
   - Google's script loads at most once per page, only with analytics permission.
   - Revocation disables the Google tag on the current page and clears analytics cookies.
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
  const STATIC_PAGES = ['index', 'about', 'contact', 'privacy', 'terms', 'guides', '404'];
  const isToolPage = !STATIC_PAGES.includes(file) && !file.startsWith('how-to-');
  const toolName = isToolPage ? file : null;
  const cleanLocation = location.origin + location.pathname;

  // Default off, even before queued consent commands reach the Google tag.
  const disableKey = 'ga-disable-' + MEASUREMENT_ID;
  window[disableKey] = true;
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

  let allowed = false;
  let initialized = false;
  function start() {
    if (allowed) return;
    allowed = true;
    window[disableKey] = false;
    gtag('consent', 'update', { analytics_storage: 'granted' });
    // Re-allowing resumes measurement but does not repeat the initial page view.
    if (initialized) return;
    initialized = true;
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
    // Flip the hard stop before updating consent; a loaded tag can otherwise
    // send cookieless events even when analytics_storage is denied.
    window[disableKey] = true;
    if (allowed) {
      allowed = false;
      gtag('consent', 'update', { analytics_storage: 'denied' });
    }
    // Remove Google Analytics cookies that were set on this domain.
    document.cookie.split(';').map(c => c.split('=')[0].trim()).filter(n => /^_ga/.test(n)).forEach(name => {
      const host = location.hostname;
      [host, '.' + host, '.' + host.replace(/^www\./, '')].forEach(domain => {
        document.cookie = name + '=; Max-Age=0; path=/; domain=' + domain;
      });
      document.cookie = name + '=; Max-Age=0; path=/';
    });
  }

  // Only the tool name is ever attached to an event.
  const lastSent = {};
  function track(name) {
    if (!toolName) return;
    syncFromStorage();
    if (!allowed) return;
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

  // Cookie notice. Stage 1.48: Qayyom's chosen card (narrow, no heading, no emoji), "Got it" filled
  // + "No thanks" outlined on one row, "More details" link on the right. Analytics stays off until
  // "Got it". On phones it is a bar along the bottom edge with the same row. When reopened from
  // "Cookie settings" it says which choice is saved now.
  const CSS = '.qd-consent{position:fixed;left:16px;bottom:16px;z-index:1300;width:330px;max-width:calc(100vw - 32px);box-sizing:border-box;padding:14px 16px 12px;border:1px solid var(--line,#dbe5e9);border-left:5px solid var(--brand-pop,#e58b1e);border-radius:14px;background:var(--surface,#fff);color:var(--ink,#102b3d);box-shadow:0 12px 34px var(--shadow,#102b3d2e);font:14px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}'
    + '.qd-consent p{margin:0 0 12px;color:var(--ink,#102b3d)}.qd-consent a{color:var(--accent-ink,#087c79);text-decoration:underline;text-underline-offset:2px}'
    + '.qd-consent .qd-now{margin:-4px 0 10px;font-size:12.5px;font-weight:600;color:var(--muted,#51697a)}.qd-consent .qd-now[hidden]{display:none}'
    + '.qd-consent .qd-row{display:flex;align-items:center;gap:8px}.qd-consent .qd-row button{height:30px;padding:0 12px;white-space:nowrap;border-radius:8px;font:700 13px system-ui,-apple-system,"Segoe UI",sans-serif;cursor:pointer}'
    + '.qd-consent .qd-allow{border:1.5px solid var(--accent,#0c8584);background:var(--accent,#0c8584);color:var(--on-brand,#fff)}.qd-consent .qd-allow:hover{background:var(--accent-hover,#075f63);border-color:var(--accent-hover,#075f63)}.qd-consent .qd-decline{border:1.5px solid var(--accent,#0c8584);background:transparent;color:var(--ink,#102b3d)}.qd-consent .qd-decline:hover{background:var(--hover,#eaf3f4)}'
    + '.qd-consent .qd-row .qd-manage{margin-left:auto;height:auto;padding:4px 2px;border:0;background:none;color:var(--accent-ink,#087c79);font:600 13px system-ui,-apple-system,"Segoe UI",sans-serif}.qd-consent .qd-manage:hover{text-decoration:underline}'
    + '.qd-consent .qd-on{box-shadow:0 0 0 2px var(--surface,#fff),0 0 0 4px var(--brand-pop,#e58b1e)}'
    + '.qd-consent .qd-prefs{margin:10px 0 0;padding-top:10px;border-top:1px solid var(--line,#dbe5e9)}.qd-consent .qd-prefs[hidden]{display:none}.qd-consent .qd-prefs p{margin:0;font-size:13px}'
    + '.qd-consent button:focus-visible{outline:3px solid var(--brand-pop,#e58b1e);outline-offset:2px}'
    + '@media(pointer:coarse){.qd-consent .qd-row button{height:38px}}@media(max-width:520px){.qd-consent{left:0;right:0;bottom:0;width:auto;max-width:none;padding:10px 14px calc(10px + env(safe-area-inset-bottom,0px));border:0;border-top:3px solid var(--brand-pop,#e58b1e);border-radius:14px 14px 0 0;font-size:13px;line-height:1.4;box-shadow:0 -6px 22px var(--shadow,#102b3d2e)}.qd-consent p{margin:0 0 8px}.qd-consent .qd-prefs p{margin:0;font-size:12.5px}html.qd-consent-open body{padding-bottom:120px}}@media print{.qd-consent{display:none}}';

  let banner = null;
  function showBanner(fromSettings) {
    if (!document.getElementById('qd-consent-css')) {
      const style = document.createElement('style');
      style.id = 'qd-consent-css';
      style.textContent = CSS;
      document.head.appendChild(style);
    }
    if (!banner) {
      banner = document.createElement('section');
      banner.className = 'qd-consent';
      banner.setAttribute('role', 'region');
      banner.setAttribute('aria-label', 'Cookie notice');
      banner.innerHTML = '<p>Your files never leave your device. We\u2019d like to use one analytics cookie to see which tools people use, and that\u2019s all.</p>'
        + '<p class="qd-now" hidden></p>'
        + '<div class="qd-row"><button type="button" class="qd-allow">Got it</button><button type="button" class="qd-decline">No thanks</button>'
        + '<button type="button" class="qd-manage" aria-expanded="false" aria-controls="qd-consent-details">More details</button></div>'
        + '<div class="qd-prefs" id="qd-consent-details" hidden><p>The cookie is Google Analytics. It only counts which tools are opened and used, never your files, their names or what is in them. Nothing is measured until you press Got it, and you can turn it off anytime in <a href="/privacy.html#cookies" data-cookie-settings>Cookie settings</a> at the bottom of every page. <a href="/privacy.html#cookies">Privacy Policy</a></p></div>';
      banner.querySelector('.qd-allow').addEventListener('click', () => choose('granted'));
      banner.querySelector('.qd-decline').addEventListener('click', () => choose('denied'));
      const manage = banner.querySelector('.qd-manage'), prefs = banner.querySelector('.qd-prefs');
      manage.addEventListener('click', () => {
        const open = prefs.hidden;
        prefs.hidden = !open;
        manage.setAttribute('aria-expanded', String(open));
        manage.textContent = open ? 'Hide details' : 'More details';
      });
      document.body.appendChild(banner);
      document.documentElement.classList.add('qd-consent-open');
    }
    // Show the saved choice (Cookie settings), so people can see what is on now.
    const saved = readChoice(), now = banner.querySelector('.qd-now');
    const yes = banner.querySelector('.qd-allow'), no = banner.querySelector('.qd-decline');
    yes.classList.toggle('qd-on', saved === 'granted'); no.classList.toggle('qd-on', saved === 'denied');
    yes.setAttribute('aria-pressed', String(saved === 'granted')); no.setAttribute('aria-pressed', String(saved === 'denied'));
    if (saved) {
      now.textContent = saved === 'granted' ? 'Your choice now: analytics on (Got it).' : 'Your choice now: analytics off (No thanks).';
      now.hidden = false;
    } else now.hidden = true;
    if (fromSettings) (saved === 'denied' ? no : yes).focus();
  }
  function hideBanner() { if (banner) { banner.remove(); banner = null; } document.documentElement.classList.remove('qd-consent-open'); }

  function addSettingsLink() {
    const nav = document.querySelector('footer nav[aria-label="About QdotPDF"]');
    if (nav && !nav.querySelector('[data-cookie-settings]')) {
      const a = document.createElement('a');
      a.href = '/privacy.html#cookies';
      a.textContent = 'Cookie settings';
      a.setAttribute('data-cookie-settings', '');
      nav.appendChild(a);
    }
    document.addEventListener('click', e => {
      const link = e.target && e.target.closest ? e.target.closest('[data-cookie-settings]') : null;
      if (link) { e.preventDefault(); showBanner(true); }
    });
  }

  // Apply a choice made on this page and save it, so other open tabs follow it too.
  function choose(value) {
    saveChoice(value);
    lastSaved = value;
    hideBanner();
    if (value === 'granted') start(); else stop();
  }

  // Follow the saved choice. Other tabs of this site change it through localStorage;
  // the "storage" event tells this tab at once, and the checks below catch tabs that
  // were asleep or restored from the back/forward cache. No reload is needed, and the
  // tool on this page (and any open PDF job) is not touched.
  let lastSaved = readChoice();
  function syncFromStorage() {
    const saved = readChoice();
    if (saved === lastSaved) return;
    lastSaved = saved;
    if (saved) hideBanner();
    if (saved === 'granted') start(); else stop();
  }
  window.addEventListener('storage', e => { if (e.key === STORE_KEY || e.key === null) syncFromStorage(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') syncFromStorage(); });
  window.addEventListener('pageshow', e => { if (e.persisted) syncFromStorage(); });
  window.addEventListener('focus', syncFromStorage);

  const choice = readChoice();
  if (choice === 'granted') start();
  const ready = () => { addSettingsLink(); if (!readChoice()) showBanner(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready); else ready();
})();
