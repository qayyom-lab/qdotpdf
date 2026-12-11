/* Stage 1.40 homepage motion: count-up figures in the teal band, cards rise in on scroll.
   Without JS, or with "reduce motion", everything simply shows in its final state. */
(() => {
  'use strict';
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const io = 'IntersectionObserver' in window;

  // 34 tools: counted from the page, so the figure always matches the tool list.
  const tools = document.querySelectorAll('#tools .tool-link').length;
  const toolsFig = document.querySelector('.b4-figs [data-count-tools]');
  if (toolsFig && tools) { toolsFig.dataset.count = tools; toolsFig.textContent = tools; }

  const figs = [...document.querySelectorAll('.b4-figs [data-count], .b4-figs [data-pop]')];
  const run = (el) => {
    if ('pop' in el.dataset) { el.classList.add('qd-pop'); return; }
    const end = Number(el.dataset.count) || 0;
    const suffix = el.dataset.suffix || '';
    if (end === 0) { el.classList.add('qd-pop'); return; }
    const t0 = performance.now(), dur = 1300;
    const tick = (now) => {
      const p = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - p, 3);
      el.textContent = Math.round(end * e) + suffix;
      if (p < 1) requestAnimationFrame(tick);
    };
    el.textContent = '0' + suffix;
    requestAnimationFrame(tick);
  };
  if (!reduce && io && figs.length) {
    const band = document.querySelector('.b4-figs');
    const ob = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      ob.disconnect();
      figs.forEach(run);
    }, { threshold: 0.4 });
    ob.observe(band);
  }

  // Cards rise in as they scroll into view (only items still below the fold).
  if (!reduce && io && !location.hash) {
    const items = [...document.querySelectorAll('#popular .tool-card, #tools .tool-col')];
    const below = items.filter((el) => el.getBoundingClientRect().top > window.innerHeight * 0.9);
    if (!below.length) return;
    document.documentElement.classList.add('qd-reveal');
    items.forEach((el) => { if (!below.includes(el)) el.classList.add('qd-in'); });
    const ob2 = new IntersectionObserver((entries) => {
      let n = 0;
      entries.forEach((e) => {
        if (!e.isIntersecting) return;
        const el = e.target;
        el.style.transitionDelay = (n++ * 70) + 'ms';
        el.classList.add('qd-in');
        ob2.unobserve(el);
        setTimeout(() => { el.style.transitionDelay = ''; }, 900);
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });
    below.forEach((el) => ob2.observe(el));
    // Safety: never leave anything hidden (e.g. when jumping to #tools or printing).
    const showAll = () => items.forEach((el) => el.classList.add('qd-in'));
    window.addEventListener('hashchange', showAll);
    window.addEventListener('beforeprint', showAll);
  }
})();
