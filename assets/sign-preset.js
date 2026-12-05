// Sign PDF landing page: once a file is open, start with the Signature tool selected.
(() => {
  const select = () => {
    const t = document.getElementById('tool');
    if (!t || t.value === 'signature' || !document.body.classList.contains('has-files')) return;
    if (![...t.options].some(o => o.value === 'signature')) return;
    t.value = 'signature';
    t.dispatchEvent(new Event('change', { bubbles: true }));
  };
  new MutationObserver(select).observe(document.body, { attributes: true, attributeFilter: ['class'] });
})();
