// Stage 1.23: hand a finished PDF to another QdotPDF tool without re-uploading.
// Same-origin IndexedDB, read once by home-handoff.js on the next page. The PDF never leaves the device.
export const moreTools = [
  ['compress-pdf.html', 'Compress PDF'], ['sign-pdf.html', 'Sign PDF'], ['protect-pdf.html', 'Protect PDF'],
  ['watermark-pdf.html', 'Add watermark'], ['add-page-numbers-to-pdf.html', 'Add page numbers'],
  ['redact-pdf.html', 'Redact PDF'], ['ocr-pdf.html', 'OCR PDF'], ['crop-pdf.html', 'Crop PDF'],
  ['resize-pdf.html', 'Resize PDF'], ['grayscale-pdf.html', 'Grayscale PDF'], ['flatten-pdf.html', 'Flatten PDF'],
  ['pdf-metadata.html', 'Edit metadata'], ['pdf-to-word.html', 'PDF to Word'], ['pdf-to-excel.html', 'PDF to Excel'], ['pdf-to-powerpoint.html', 'PDF to PowerPoint'], ['pdf-to-jpg.html', 'PDF to JPG'], ['pdf-to-text.html', 'PDF to text']
];
export function sendToTool(file, page, query = '') {
  // Stage 1.37: Edit PDF is also reachable, so other tools open the real Edit PDF page instead of an older built-in copy.
  if (page !== 'edit-pdf.html' && !moreTools.some(([target]) => target === page)) return Promise.reject(Error('Unknown tool.'));
  // Stage 1.52: stored as plain bytes, because Safari's Private Browsing can't store File objects.
  return file.arrayBuffer().then(bytes => new Promise((resolve, reject) => {
    const open = indexedDB.open('qdotpdf-home-handoff', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('handoff');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('handoff', 'readwrite');
      tx.objectStore('handoff').put([{ name: file.name, type: file.type, lastModified: file.lastModified, bytes }], 'files');
      tx.oncomplete = () => { db.close(); location.assign(page + '?from=home' + (query ? '&' + query : '')); resolve(); };
      tx.onerror = () => { db.close(); reject(tx.error); };
    };
  }));
}
