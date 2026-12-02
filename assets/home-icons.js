(() => {
  const line = '#087f7b';
  const orange = '#e58b1e';
  const yellow = '#ffc83d';
  const svg = (body) => `<svg viewBox="0 0 48 48" aria-hidden="true" focusable="false" fill="none" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
  const page = (x, y, w, h, color = line) => `<path d="M${x+2} ${y+1}h${w-8}l6 6v${h-9}q0 2-2 2h-${w-4}q-2 0-2-2V${y+3}q0-2 2-2z" stroke="${color}" stroke-width="2.3"/><path d="M${x+w-6} ${y+1}v5h5" stroke="${color}" stroke-width="2.1"/>`;
  const icons = {
    merge: svg(`<path d="M13 5h12l6 6v27H13q-2 0-2-2V7q0-2 2-2Z" stroke="${orange}" stroke-width="2.6"/><path d="M25 5v7h6" stroke="${orange}" stroke-width="2.4"/><path d="M7 14h14l6 6v20H7q-2 0-2-2V16q0-2 2-2Z" fill="#fff" stroke="${line}" stroke-width="2.8"/><path d="M21 14v7h6" stroke="${line}" stroke-width="2.5"/>`),
    split: svg(`<path d="M8 8h11v32H8q-2 0-2-2V10q0-2 2-2ZM29 8h11q2 0 2 2v28q0 2-2 2H29V8Z" stroke="${line}" stroke-width="2.8"/><path d="M24 6v36" stroke="${orange}" stroke-width="2.5" stroke-dasharray="3 3"/><path d="M12 13v22M36 13v22" stroke="#94d4ce" stroke-width="2"/>`),
    edit: svg(`<path d="m10 34 3-9L32 6a3 3 0 0 1 4 0l4 4a3 3 0 0 1 0 4L21 33l-9 3-2-2Z" stroke="${line}" stroke-width="2.8"/><path d="m29 9 9 9M13 25l9 9" stroke="${orange}" stroke-width="2.8"/><path d="m10 34 3-9 9 9-9 3-3-3Z" fill="#fff3dc" stroke="${orange}" stroke-width="2.3"/>`),
    compress: svg(`<path d="M12 6v12m0 0-5-5m5 5 5-5M36 42V30m0 0-5 5m5-5 5 5" stroke="${orange}" stroke-width="3"/><path d="M9 22h30M13 27h22M17 32h14" stroke="${line}" stroke-width="2.8"/>`),
    rotate: svg(`<path d="M38 20a15 15 0 0 0-27-7L7 17" stroke="${line}" stroke-width="3"/><path d="M7 9v8h8" stroke="${orange}" stroke-width="3"/><path d="M10 28a15 15 0 0 0 27 7l4-4" stroke="${line}" stroke-width="3"/><path d="M41 39v-8h-8" stroke="${orange}" stroke-width="3"/>`),
    extract: svg(`<path d="M15 5h15l6 6v27q0 2-2 2H15q-2 0-2-2V7q0-2 2-2Z" stroke="${orange}" stroke-width="2.5"/><path d="M30 5v7h6" stroke="${orange}" stroke-width="2.3"/><path d="M10 10h15l6 6v25H10q-2 0-2-2V12q0-2 2-2Z" fill="#fff" stroke="${line}" stroke-width="2.8"/><path d="M25 10v7h6" stroke="${line}" stroke-width="2.4"/>`),
    imagesToPdf: svg(`<rect x="4" y="9" width="16" height="17" rx="2" stroke="${line}" stroke-width="2.5"/><circle cx="9" cy="14" r="2" fill="${yellow}" stroke="${orange}" stroke-width="1.5"/><path d="m6 23 5-5 3 3 3-3 3 4" stroke="${line}" stroke-width="2"/><path d="M22 18h9m-4-4 4 4-4 4" stroke="${orange}" stroke-width="2.8"/><path d="M34 8h8v31H31V11q0-3 3-3Z" stroke="${line}" stroke-width="2.7"/><path d="M37 9v6h5" stroke="${orange}" stroke-width="2.3"/>`),
    pdfToImages: svg(`<path d="M7 6h15l6 6v29H7q-2 0-2-2V8q0-2 2-2Z" stroke="${line}" stroke-width="2.7"/><path d="M22 6v7h6" stroke="${orange}" stroke-width="2.4"/><path d="M22 22h8m-4-4 4 4-4 4" stroke="${orange}" stroke-width="2.8"/><rect x="31" y="19" width="13" height="15" rx="2" stroke="${line}" stroke-width="2.5"/><circle cx="35" cy="23" r="1.7" fill="${yellow}" stroke="${orange}" stroke-width="1.2"/><path d="m33 31 4-4 2 2 3-3 2 4" stroke="${line}" stroke-width="1.8"/>`),
    organize: svg(`<path d="M13 6h18l5 5v30H13q-2 0-2-2V8q0-2 2-2Z" stroke="${orange}" stroke-width="2.3"/><path d="M31 6v6h5" stroke="${orange}" stroke-width="2.2"/><rect x="5" y="11" width="23" height="30" rx="2" fill="#fff" stroke="${line}" stroke-width="2.8"/><path d="M11 18h11M11 24h11M11 30h7" stroke="${line}" stroke-width="2"/>`),
    delete: svg(`${page(12,5,25,35,line)}<path d="M8 15h32M15 15l2 23h14l2-23M19 12V8h10v4M21 20v12M27 20v12" stroke="${orange}" stroke-width="2.5"/>`),
    blank: svg(`${page(10,5,25,35,line)}<path d="M22 20v12m-6-6h12" stroke="${orange}" stroke-width="3"/>`),
    crop: svg(`<path d="M11 5v26a5 5 0 0 0 5 5h26M5 11h26a5 5 0 0 1 5 5v27" stroke="${line}" stroke-width="2.8"/><path d="M11 5h7M5 11v7M42 36v7h-7" stroke="${orange}" stroke-width="3"/>`),
    resize: svg(`<path d="M11 7h25q2 0 2 2v30q0 2-2 2H11q-2 0-2-2V9q0-2 2-2Z" stroke="${line}" stroke-width="2.6"/><path d="M15 14h17v20H15z" stroke="${orange}" stroke-width="2.2" stroke-dasharray="3 2"/><path d="M17 17l-4-4m0 0v4m0-4h4M31 31l4 4m0 0v-4m0 4h-4" stroke="${line}" stroke-width="2.4"/>`),
    pageNumbers: svg(`${page(10,5,27,37,line)}<path d="M16 16h14M16 21h10M16 27h5" stroke="${line}" stroke-width="2"/><circle cx="32" cy="33" r="7" fill="#fff3dc" stroke="${orange}" stroke-width="2.4"/><path d="M30 33h4m-2-2v5" stroke="${orange}" stroke-width="1.7"/>`),
    watermark: svg(`${page(10,5,27,37,line)}<path d="M16 16h14M16 21h14M16 27h7M15 34l18-7" stroke="${orange}" stroke-width="2.2"/><path d="M15 37h17" stroke="${line}" stroke-width="1.8"/>`),
    protect: svg(`<path d="M24 5 39 11v11c0 10-6 16-15 21C15 38 9 32 9 22V11l15-6Z" stroke="${line}" stroke-width="2.8"/><rect x="18" y="21" width="12" height="10" rx="2" stroke="${orange}" stroke-width="2.5"/><path d="M21 21v-3a3 3 0 0 1 6 0v3" stroke="${orange}" stroke-width="2.5"/>`),
    unlock: svg(`<path d="M24 5 39 11v11c0 10-6 16-15 21C15 38 9 32 9 22V11l15-6Z" stroke="${line}" stroke-width="2.8"/><rect x="18" y="21" width="12" height="10" rx="2" stroke="${orange}" stroke-width="2.5"/><path d="M21 21v-3a3 3 0 0 1 5-2" stroke="${orange}" stroke-width="2.5"/>`),
    pdfToPng: svg(`<path d="M7 6h15l6 6v29H7q-2 0-2-2V8q0-2 2-2Z" stroke="${line}" stroke-width="2.6"/><path d="M22 6v7h6" stroke="${line}" stroke-width="2.2"/><path d="M21 21h8m-4-4 4 4-4 4" stroke="${orange}" stroke-width="2.6"/><rect x="30" y="19" width="13" height="15" rx="2" stroke="${line}" stroke-width="2.3"/><path d="M33 29l3-4 2 2 2-3 2 5" stroke="${orange}" stroke-width="1.8"/>`),
    pdfToWebp: svg(`<path d="M7 6h15l6 6v29H7q-2 0-2-2V8q0-2 2-2Z" stroke="${line}" stroke-width="2.6"/><path d="M22 6v7h6" stroke="${line}" stroke-width="2.2"/><path d="M21 21h8m-4-4 4 4-4 4" stroke="${orange}" stroke-width="2.6"/><rect x="30" y="19" width="13" height="15" rx="2" stroke="${line}" stroke-width="2.3"/><path d="M33 29c2-6 4-6 6 0 1-3 2-4 4-4" stroke="${orange}" stroke-width="1.8"/>`),
    pdfToText: svg(`<path d="M8 5h16l6 6v32H8q-2 0-2-2V7q0-2 2-2Z" stroke="${line}" stroke-width="2.6"/><path d="M24 5v7h6" stroke="${line}" stroke-width="2.2"/><path d="M13 18h12M13 23h16M13 28h15M13 33h11" stroke="${orange}" stroke-width="2.1"/>`),
    textToPdf: svg(`<path d="M7 8h17l6 6v28H7q-2 0-2-2V10q0-2 2-2Z" stroke="${line}" stroke-width="2.6"/><path d="M24 8v7h6" stroke="${orange}" stroke-width="2.2"/><path d="M12 21h13M12 26h16M12 31h11" stroke="${line}" stroke-width="2.1"/><path d="M17 5v-2m-4 2h8" stroke="${orange}" stroke-width="2.2"/>`)
  };
  window.qdotHomeIcon = (key) => icons[key] || '';
  document.querySelectorAll('[data-home-icon]').forEach((node) => {
    const markup = icons[node.dataset.homeIcon];
    if (markup) node.innerHTML = markup;
  });
})();
