/* Stage 1.40: the finish page "happy ending", shared by every tool.
   No fake wait: the job is already done when this plays, and Download works at once.
   The orange ring closes (~0.6s), becomes the QdotPDF Q mark, and a tick draws in the middle.
   Reduce motion shows the finished mark and tick straight away.
   It also gives the result a clear heading for what was made and puts the size on the Download button. */
(() => {
  'use strict';
  const C = 2 * Math.PI * 105.25;
  const MARK = 'assets/brand/qdotpdf-mark-3x.png';
  const css = `
.qd-fin>.tick{display:none!important}
.qd-fin>h2::before{display:none!important;content:none!important}
.qd-ring{display:block;width:88px;height:88px;margin:0 auto 10px;overflow:visible}
.qd-ring .trk{stroke:#e6eef1;animation:qdr-fade .3s ease .62s forwards}
.qd-ring .arc{stroke:#ff9100;stroke-dasharray:${C};stroke-dashoffset:${C};animation:qdr-fill .6s cubic-bezier(.4,0,.2,1) forwards,qdr-fade .3s ease .62s forwards}
.qd-ring .logo{opacity:0;transform-origin:141.5px 134.5px;transform:scale(.94);animation:qdr-show .45s cubic-bezier(.3,1.5,.5,1) .6s forwards}
.qd-ring .tk{stroke:#0a979f;stroke-dasharray:120;stroke-dashoffset:120;animation:qdr-draw .42s ease-out .9s forwards}
[data-theme=dark] .qd-ring .trk{stroke:#1d3a4e}[data-theme=dark] .qd-ring .tk{stroke:#4fd0cc}
@keyframes qdr-fill{to{stroke-dashoffset:0}}@keyframes qdr-fade{to{opacity:0}}
@keyframes qdr-show{to{opacity:1;transform:scale(1)}}@keyframes qdr-draw{to{stroke-dashoffset:0}}
@media (prefers-reduced-motion:reduce){.qd-ring *{animation:none!important}.qd-ring .trk,.qd-ring .arc{opacity:0}.qd-ring .logo{opacity:1;transform:none}.qd-ring .tk{stroke-dashoffset:0}}
@media (max-width:600px){.qd-ring{width:72px;height:72px}}`;
  const style = document.createElement('style');
  style.textContent = css;
  document.head.append(style);

  const ring = () => {
    const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    s.setAttribute('class', 'qd-ring');
    s.setAttribute('viewBox', '0 0 288 288');
    s.setAttribute('aria-hidden', 'true');
    s.setAttribute('focusable', 'false');
    s.innerHTML = '<circle class="trk" cx="141.5" cy="134.5" r="105.25" fill="none" stroke-width="42.5"/>'
      + '<circle class="arc" cx="141.5" cy="134.5" r="105.25" fill="none" stroke-width="42.5" transform="rotate(-90 141.5 134.5)"/>'
      + '<image class="logo" href="' + MARK + '" width="288" height="288"/>'
      + '<path class="tk" d="M104 137 L131 164 L181 108" fill="none" stroke-width="20" stroke-linecap="round" stroke-linejoin="round"/>';
    return s;
  };

  const page = location.pathname.split('/').pop() || '';
  const imagePage = /^pdf-to-(jpg|png|webp)\.html$/.test(page);
  const extOf = (name) => ((name || '').match(/\.([a-z0-9]+)$/i) || [])[1]?.toLowerCase() || '';
  const isImg = (e) => /^(jpe?g|png|webp)$/.test(e);
  const links = (box) => [...box.querySelectorAll('a[download]')].filter((a) => !a.closest('.sp-result-head'));

  const headingFor = (box, original) => {
    if (!/(!|ready)\s*$/i.test(original) || /partial|^no /i.test(original)) return null;
    if (/searchable/i.test(original)) return 'Done. Your searchable PDF is ready';
    if (/redacted/i.test(original)) return 'Done. Your redacted PDF is ready';
    if (/filled/i.test(original)) return 'Done. Your filled PDF is ready';
    const all = [...box.querySelectorAll('a[download]')].map((a) => extOf(a.getAttribute('download')));
    const mine = links(box).map((a) => extOf(a.getAttribute('download')));
    const exts = mine.length ? mine : all;
    if (/\d+\s+PDFs/i.test(original) || all.length > 1 && all.every((e) => e === 'pdf')) return 'Done. Your files are ready';
    if (!exts.length) return /PDF/.test(original) ? 'Done. Your PDF is ready' : null;
    if (exts.length > 1) return exts.every(isImg) ? 'Done. Your images are ready' : 'Done. Your files are ready';
    const e = exts[0];
    if (e === 'pdf') return 'Done. Your PDF is ready';
    if (e === 'txt') return 'Done. Your text file is ready';
    if (isImg(e)) return 'Done. Your image is ready';
    if (e === 'zip') return imagePage ? 'Done. Your images are ready' : 'Done. Your files are ready';
    return null;
  };

  const sizeText = (n) => n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
  const sized = new WeakMap();
  const labelDownloads = (box) => {
    for (const a of links(box)) {
      if (!a.closest('.finish-downloads, #downloads')) continue;
      if (a.closest('.qd-file-row')) continue;
      const href = a.getAttribute('href') || '';
      if (!href.startsWith('blob:') || /·/.test(a.textContent) || sized.get(a) === href) continue;
      sized.set(a, href);
      fetch(href).then((r) => r.blob()).then((b) => {
        if (a.getAttribute('href') !== href || /·/.test(a.textContent) || a.closest('.qd-file-row')) return;
        const e = extOf(a.getAttribute('download')).toUpperCase();
        const t = a.textContent.trim();
        a.textContent = (/^Download( (PDF|JPG|JPEG|PNG|WEBP|TXT|ZIP))?$/i.test(t) && e ? 'Download ' + e : t) + ' · ' + sizeText(b.size);
      }).catch(() => {});
    }
  };

  const visible = (el) => !el.hidden && el.getClientRects().length > 0;
  const scan = () => {
    for (const tick of document.querySelectorAll('.tick')) {
      const box = tick.parentElement;
      if (!box) continue;
      const h2 = tick.nextElementSibling && tick.nextElementSibling.tagName === 'H2' ? tick.nextElementSibling : box.querySelector('h2');
      if (!visible(box)) { box.querySelector(':scope > .qd-ring')?.remove(); continue; }
      if (!box.classList.contains('qd-fin')) box.classList.add('qd-fin');
      if (!box.querySelector(':scope > .qd-ring')) (h2 || tick).before(ring());
      if (h2) {
        const now = h2.textContent.trim();
        if (now !== h2.dataset.qdDone) {
          const next = headingFor(box, now);
          if (next && next !== now) { h2.dataset.qdDone = next; h2.textContent = next; }
        }
      }
      labelDownloads(box);
    }
  };
  let queued = false;
  const later = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; scan(); }); } };
  new MutationObserver(later).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['hidden', 'class', 'style', 'href', 'data-mode'] });
  scan();
})();
