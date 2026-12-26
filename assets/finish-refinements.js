import { beginStageProgress, stageYield } from './stage-progress.js?v=141';
// Shared UI for the fixed-order finishing tools; all document rendering is local.
export function pageGallery({ pdf, strip, h, output = false, jump }) {
  strip.replaceChildren();
  strip.tabIndex = 0;
  strip.setAttribute('role', 'region');
  strip.setAttribute('aria-label', output ? 'Finished PDF pages. Scroll horizontally to see every page.' : 'Original PDF pages. Scroll horizontally to see every page.');
  const cards = [];
  let disposed = false;
  let modal;
  let modalCleanup;
  const render = async (number, container, maxWidth, maxHeight, alive) => {
    const page = await pdf.getPage(number);
    if (!alive()) return;
    const unit = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: Math.min(maxWidth / unit.width, maxHeight / unit.height) });
    const canvas = h('canvas', { 'aria-label': 'Page ' + number });
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    await page.render({ canvasContext: canvas.getContext('2d'), viewport, background: '#fff' }).promise;
    if (alive()) container.replaceChildren(canvas);
  };
  const open = (number, trigger) => {
    if (disposed || modal) return;
    const heading = h('h2', { text: 'Page ' + number + ' of ' + pdf.numPages });
    const stage = h('div', { class: 'finish-gallery-full-stage', role: 'status', text: 'Loading page…' });
    const dialog = h('dialog', { class: 'finish-gallery-dialog', 'aria-label': 'Full-page preview' });
    const close = h('button', { type: 'button', class: 'btn btn-secondary', onclick: () => dialog.close(), text: 'Close preview' });
    const clean = () => {
      if (modal !== dialog) return;
      modal = null;
      modalCleanup = null;
      dialog.remove();
      if (trigger.isConnected) trigger.focus({ preventScroll: true });
    };
    modal = dialog;
    modalCleanup = clean;
    dialog.append(h('div', { class: 'finish-gallery-dialog-top' }, heading, close), stage);
    dialog.addEventListener('close', clean, { once: true });
    document.body.append(dialog);
    dialog.showModal();
    render(number, stage, 1400, 1700, () => !disposed && modal === dialog).catch(() => {
      if (modal === dialog) stage.textContent = 'Page preview unavailable.';
    });
  };
  const choose = number => {
    cards.forEach(({ button }, index) => {
      if (jump) button.setAttribute('aria-current', index === number - 1 ? 'page' : 'false');
    });
    // Bring the chosen page into view inside the list, without moving the window.
    const figure = jump && cards[number - 1]?.figure;
    if (!figure) return;
    const list = strip.getBoundingClientRect(), tile = figure.getBoundingClientRect(), gap = 8;
    strip.scrollTop += Math.min(0, tile.top - list.top - gap) + Math.max(0, tile.bottom - list.bottom + gap);
    strip.scrollLeft += Math.min(0, tile.left - list.left - gap) + Math.max(0, tile.right - list.right + gap);
  };
  const queue = new Set();
  const pageLimit = output ? 340 : 208;
  let active = 0, galleryJob, galleryDone = 0;
  const tick = () => {
    if (disposed) return;
    if (!active && !queue.size) { galleryJob?.end(); galleryJob = undefined; galleryDone = 0; return; }
    if (!galleryJob?.active) galleryJob = beginStageProgress('Rendering page previews…', { background: true });
    const total = galleryDone + active + queue.size;
    galleryJob?.set('Rendering page previews…', galleryDone, total);
  };
  const shape = (stage, w, h) => { // the ratio as a number too: Safari does not work out the width from the height by itself
    if (stage.style.aspectRatio) return;
    stage.style.aspectRatio = w + ' / ' + h; stage.style.setProperty('--wide', (w / h).toFixed(4));
  };
  const drain = () => {
    while (queue.size && active < 3 && !disposed) {
      const card = queue.values().next().value; queue.delete(card);
      if (!card.near || card.rendered || card.rendering) continue;
      card.rendering = true; active++;
      const alive = () => !disposed && card.near;
      stageYield().then(() => render(card.number, card.stage, pageLimit, output ? 460 : 292, alive))
        .then(() => { if (alive()) card.rendered = true; })
        .catch(() => {
          if (!alive()) return;
          card.stage.textContent = 'Preview unavailable';
          card.rendered = true;
        })
        .finally(() => { card.rendering = false; active--; galleryDone++; drain(); });
    }
    tick();
  };
  for (let number = 1; number <= pdf.numPages; number++) {
    const stage = h('span', { class: 'finish-gallery-stage', 'aria-hidden': 'true' });
    const button = h('button', { type: 'button', class: 'finish-gallery-page',
      'aria-label': jump ? 'Jump to page ' + number : 'Preview page ' + number },
    stage, h('span', { text: 'Page ' + number }));
    button.onclick = () => { if (jump) jump(number); else open(number, button); };
    button.ondblclick = () => { if (jump) open(number, button); };
    const preview = jump ? h('button', {
      type: 'button', class: 'finish-gallery-expand', 'aria-label': 'Preview original page ' + number,
      title: 'Preview original page ' + number, text: '⌕', onclick: event => open(number, event.currentTarget)
    }) : null;
    const figure = h('figure', { 'data-page': number }, button, preview);
    strip.append(figure);
    cards.push({ figure, number, stage, button });
  }
  const observer = 'IntersectionObserver' in window ? new IntersectionObserver(entries => {
    for (const entry of entries) {
      const card = cards[Number(entry.target.dataset.page) - 1];
      card.near = entry.isIntersecting;
      if (entry.isIntersecting) queue.add(card);
      else {
        queue.delete(card);
        const shown = card.stage.querySelector('canvas');
        if (shown?.width) shape(card.stage, shown.width, shown.height);
        card.stage.replaceChildren();
        card.rendered = false;
      }
    }
    drain();
  }, { root: strip, rootMargin: '260px' }) : null;
  cards.forEach(card => observer ? observer.observe(card.figure) : (card.near = true, queue.add(card)));
  // read every page's shape up front, so tiles keep a steady size while pictures load and unload
  (async () => {
    for (const card of cards) {
      if (disposed) return;
      try {
        const base = (await pdf.getPage(card.number)).getViewport({ scale: 1 });
        shape(card.stage, base.width, base.height);
      } catch { return; }
    }
  })();
  drain();
  choose(1);
  return {
    choose,
    destroy() {
      disposed = true;
      galleryJob?.end(); galleryJob = undefined;
      queue.clear();
      observer?.disconnect();
      if (modal?.open) modal.close();
      modalCleanup?.();
      strip.replaceChildren();
    }
  };
}
