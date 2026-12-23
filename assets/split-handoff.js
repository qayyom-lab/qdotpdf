// Same-origin, one-use transfer. The PDF is never uploaded.
const dbName = 'qdotpdf-home-handoff';
function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(dbName, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('handoff');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function inStore(run) {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('handoff', 'readwrite');
      const request = run(tx.objectStore('handoff'));
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}
export async function sendToSplit(file) {
  const token = crypto.randomUUID();
  // Stage 1.52: stored as plain bytes, because Safari's Private Browsing can't store File objects.
  const packed = { name: file.name, type: file.type, lastModified: file.lastModified, bytes: await file.arrayBuffer() };
  await inStore(store => store.put(packed, 'split-' + token));
  location.assign('split-pdf.html?transfer=' + token);
}
export async function takeSplitHandoff() {
  const url = new URL(location.href);
  const token = url.searchParams.get('transfer');
  if (!token || !/^[0-9a-f-]{36}$/i.test(token)) return null;
  const file = await inStore(store => {
    const read = store.get('split-' + token);
    read.onsuccess = () => store.delete('split-' + token);
    return read;
  });
  url.searchParams.delete('transfer');
  history.replaceState(null, '', url);
  if (!file) return null;
  return file instanceof File ? file : new File([file.bytes], file.name, { type: file.type, lastModified: file.lastModified });
}
