// One accessible, delayed progress surface for local PDF work.
// Jobs set real counts; uncancellable stages never display a cosmetic Cancel button.
const DELAY = 500;
let current, panel, label, bar, cancel, serial = 0;
const sheet = `
.stage-progress[position=fixed]{position:fixed;z-index:45;inset:auto clamp(12px,3vw,28px) clamp(16px,4vh,34px) auto;width:min(350px,calc(100vw - 24px));padding:12px 14px;border:1px solid var(--line,#cbd5e1);border-radius:12px;box-shadow:0 5px 22px #0a1c3433;background:var(--surface,#fff);color:var(--ink,#152437);box-sizing:border-box}
.stage-progress[hidden],.stage-progress button[hidden]{display:none!important}
.stage-progress-head{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:6px}
.stage-progress-head strong{font-size:.83rem}
.stage-progress-head button{padding:5px 10px;font-size:.78rem;min-height:30px}
.stage-progress [role=status]{margin:0;font-size:.84rem;color:var(--ink-2,var(--ink,#152437));overflow-wrap:anywhere}
.stage-progress progress{display:block;accent-color:var(--accent,#008489);width:100%;height:8px;margin:8px 0 0}
@media (max-width:600px){.stage-progress[position=fixed]{bottom:54px}}
`;
function ensurePanel() {
  if (panel) return;
  const styles = document.createElement('style');
  styles.textContent = sheet;
  document.head.append(styles);
  panel = document.createElement('section');
  panel.className = 'stage-progress';
  panel.setAttribute('position','fixed');
  panel.setAttribute('aria-label', 'PDF processing progress');
  panel.hidden = true;
  const title = document.createElement('strong');
  title.textContent = 'Processing on your device';
  const head = document.createElement('div');
  head.className = 'stage-progress-head';
  cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.className = 'btn btn-secondary';
  cancel.textContent = 'Cancel';
  cancel.onclick = () => {
    const job = current;
    if (!job?.cancelAction || job.controller.signal.aborted) return;
    const stop = job.cancelAction;
    job.cancelAction = null;
    job.controller.abort(new DOMException('Canceled.', 'AbortError'));
    job.set('Canceling…');
    try { stop(); } catch (err) { /* cancellation remains requested */ }
  };
  head.append(title, cancel);
  label = document.createElement('p');
  label.setAttribute('role','status');
  label.setAttribute('aria-live','polite');
  label.setAttribute('aria-atomic','true');
  bar = document.createElement('progress');
  bar.setAttribute('aria-label','Progress');
  panel.append(head, label, bar);
  document.body.append(panel);
}
function paintStage(job, force = false) {
  if (current !== job || !job.active || !job.visible) return;
  ensurePanel();
  panel.hidden = false;
  cancel.hidden = !job.cancelAction || job.signal.aborted;
  if (Number.isFinite(job.total) && job.total > 0) {
    bar.max = job.total;
    bar.value = Math.min(job.total, Math.max(0, job.done ?? 0));
  } else bar.removeAttribute('value');
  const now = performance.now();
  if ((force || now - job.lastSpoken >= 450) && label.textContent !== job.message) {
    label.textContent = job.message;
    job.lastSpoken = now;
  }
}

/** Start an explicit job. Reuse the returned handle across phases and end it in finally. */
export function beginStageProgress(message, { cancelAction, legacy = false, background = false } = {}) {
  if ((background && current) || (legacy && current && !current.legacy)) return null;
  const inheritVisible = !!current?.visible;
  current?.end();
  const controller = new AbortController();
  const job = {
    id: ++serial, active: true, legacy, visible: inheritVisible, controller, signal: controller.signal,
    message, cancelAction, lastSpoken: -Infinity,
    set(text, done, total) {
      if (!job.active) return;
      job.message = text;
      job.done = done;
      job.total = total;
      paintStage(job);
    },
    cancelWith(fn) {
      job.cancelAction = fn;
      paintStage(job, true);
    },
    end() {
      if (!job.active) return;
      job.active = false;
      clearTimeout(job.timeout);
      if (current !== job) return;
      current = null;
      if (panel) {
        panel.hidden = true;
        label.textContent = '';
        bar.removeAttribute('value');
      }
    }
  };
  current = job;
  if (job.visible) paintStage(job, true);
  else job.timeout = setTimeout(() => { job.visible = true; paintStage(job, true); }, DELAY);
  return job;
}

export const stageYield = () => globalThis.scheduler?.yield ? globalThis.scheduler.yield() : new Promise(resolve => setTimeout(resolve, 0));
export function checkStageCancel(job) {
  if (job?.signal.aborted) throw job.signal.reason || new DOMException('Canceled.', 'AbortError');
}

// Existing tools already report progress or terminal messages in these channels.
// Mirror only in-progress messages, never errors, instructional or completion text.
const phase = /^(opening|loading original pages|working|saving|updating preview|splitting|comparing|preparing|rendering|reading|checking|extracting|converting|adding image|permanently cropping|compressing|creating|encoding|sanitizing|optimizing|optimising|writing)\b/i;
const terminal = /\b(preview unavailable|could not|failed|error|canceled|cancelled|finished|ready to|success)\b/i;
const selectors = '#finish-status, #sp-status, #compare-summary, .compare-file-name, .live-preview-status, #redact-preview-status, #finish-done .fnote[role="status"]';
let legacyStage, legacyMessage, legacyPriority = 0;
const statusState = new WeakMap();
function readStatus(node) {
  const value = node.textContent.trim();
  const active = !!value && phase.test(value) && !terminal.test(value) &&
    !node.classList.contains('error') && node.dataset.level !== 'error' &&
    !node.closest('[hidden]') && !value.endsWith('unavailable.');
  const main = node.matches('#finish-status, #sp-status, #compare-summary');
  return { active, value, main, time: performance.now() };
}
function refreshStatus(nodes) {
  if (current && !current.legacy) return;
  const all = [...document.querySelectorAll(selectors)];
  const changed = new Set(nodes);
  for (const node of all) {
    if (!statusState.has(node) || changed.has(node)) statusState.set(node, readStatus(node));
  }
  const active = all.map(node => statusState.get(node))
    .filter(s => s?.active)
    .sort((a, b) => Number(b.main) - Number(a.main) || b.time - a.time)[0];
  if (!active) {
    legacyStage?.end(); legacyStage = null; legacyMessage = ''; legacyPriority = 0;
    return;
  }
  if (!legacyStage?.active) legacyStage = beginStageProgress(active.value, { legacy: true });
  if (!legacyStage) return;
  const match = active.value.match(/\b(\d+)\s*(?:of|\/)\s*(\d+)\b/i);
  if (active.value !== legacyMessage || Number(active.main) !== legacyPriority) {
    legacyMessage = active.value;
    legacyPriority = Number(active.main);
    legacyStage.set(active.value, match ? Number(match[1])-1 : undefined, match ? Number(match[2]) : undefined);
  }
  const cancelOriginal = document.getElementById('redact-cancel-export');
  const canCancel = cancelOriginal && !cancelOriginal.hidden && !cancelOriginal.disabled;
  if (canCancel !== !!legacyStage.cancelAction && !legacyStage.signal.aborted) {
    legacyStage.cancelWith(canCancel ? () => cancelOriginal.click() : null);
  }
}
function installLegacyStatus() {
  // OCR's own panel offers per-page timings, Cancel and a partial download.
  if (document.body.dataset.finish === 'ocr' || document.getElementById('ocr-progress-panel')) return;
  if (document.body.dataset.mode === 'home' || !document.querySelector('main')) return;
  const observer = new MutationObserver(records => {
    const changed = new Set();
    for (const record of records) {
      const target = record.target.nodeType === 1 ? record.target : record.target.parentElement;
      if (!target || target.closest('.stage-progress')) continue;
      const status = target.closest(selectors);
      if (status) changed.add(status);
      else if (record.type === 'childList') {
        for (const node of record.addedNodes) if (node.nodeType === 1) {
          if (node.matches(selectors)) changed.add(node);
          for (const nested of node.querySelectorAll(selectors)) changed.add(nested);
        }
      } else if (record.attributeName === 'hidden' && target.closest('main')) {
        for (const nested of target.querySelectorAll(selectors)) changed.add(nested);
        if (target.id === 'redact-cancel-export') changed.add(target);
      }
    }
    if (changed.size) refreshStatus(changed);
  });
  observer.observe(document.querySelector('main'), {
    subtree: true, characterData: true, childList: true, attributes: true,
    attributeFilter: ['class', 'hidden', 'data-level']
  });
  refreshStatus([]);
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', installLegacyStatus, { once: true });
else installLegacyStatus();
