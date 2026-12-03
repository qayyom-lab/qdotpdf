// Present results in the same tab without leaving the settings on screen.
export function openJobResult(result) {
  const heading = result.querySelector('h2');
  result.hidden = false;
  document.body.classList.add('qdot-job-complete');
  result.querySelector('.tick')?.setAttribute('aria-hidden', 'true');
  heading.tabIndex = -1;
  heading.focus({ preventScroll: true });
  window.scrollTo({ top: 0, behavior: 'instant' });
}
export function closeJobResult(result, returnTo) {
  result.hidden = true;
  document.body.classList.remove('qdot-job-complete');
  returnTo?.focus({ preventScroll: true });
  window.scrollTo({ top: 0, behavior: 'instant' });
}
