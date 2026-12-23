// Contact page. The topic links are plain email links and work without this file.
// It adds the visitor's browser and device to the bug email (they see it before sending) and runs "Copy address".
const ADDRESS = 'feedback@qdotpdf.com';

const browserAndDevice = () => {
  const ua = navigator.userAgent;
  const browser = /Edg(e|A|iOS)?\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /SamsungBrowser/.test(ua) ? 'Samsung Internet'
    : /Firefox|FxiOS/.test(ua) ? 'Firefox' : /Chrome|CriOS/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : '';
  // An iPad reports itself as a Mac, so touch support tells them apart.
  const device = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) ? 'iPad'
    : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Macintosh/.test(ua) ? 'Mac' : /CrOS/.test(ua) ? 'Chromebook' : /Linux/.test(ua) ? 'Linux' : '';
  return browser && device ? `${browser} on ${device}` : browser || device;
};

const bug = document.querySelector('[data-bug]');
const found = browserAndDevice();
if (bug && found) {
  const label = encodeURIComponent('Your browser and device:');
  bug.href = bug.getAttribute('href').replace(label, () => label + encodeURIComponent(' ' + found));
}

const copyText = async text => {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* older browsers: fall back below */ }
  const box = document.createElement('textarea');
  box.value = text; box.style.cssText = 'position:fixed;opacity:0';
  document.body.append(box); box.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { /* reported as not copied */ }
  box.remove();
  return ok;
};

const button = document.querySelector('[data-copy]');
const label = button?.querySelector('span');
let timer;
button?.addEventListener('click', async () => {
  const ok = await copyText(ADDRESS);
  button.focus();
  label.textContent = ok ? 'Copied' : 'Copy failed';
  clearTimeout(timer);
  timer = setTimeout(() => { label.textContent = 'Copy address'; }, 2500);
});
