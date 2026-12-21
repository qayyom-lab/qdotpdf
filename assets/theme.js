import './stage-progress.js?v=141';
import { icon } from './icons.js?v=stage-1-48';
import { clearSession } from './session.js';
for (const node of document.querySelectorAll('[data-icon]')) node.innerHTML = icon(node.dataset.icon, Number(node.dataset.size) || 24);

const clearData = document.getElementById('clear-data');
if (clearData) clearData.onclick = () => {
  if (!confirm('Remove your recent images, signatures and stamps and any unsaved work from this browser? Your PDF files are not affected.')) return;
  try { for (const key of Object.keys(localStorage).filter(name => name.startsWith('qpdf-'))) localStorage.removeItem(key); } catch { /* storage blocked */ }
  clearSession();
  clearData.textContent = 'Saved data cleared';
};
