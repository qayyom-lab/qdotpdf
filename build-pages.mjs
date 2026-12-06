// Update SEO URLs without replacing the tested HTML or changing tool entry points.
// Usage: node build-pages.mjs https://your-domain.com
import { readFile, writeFile } from 'node:fs/promises';

const current = new URL(process.argv[2] || 'https://qayyom-lab.github.io/qdotpdf');
if (!['http:', 'https:'].includes(current.protocol) || current.username || current.password ||
    current.search || current.hash || /[&"'<>]/.test(current.href)) {
  throw new Error('Enter an HTTP or HTTPS base URL without credentials, a query, or a fragment.');
}
const domain = current.href.replace(/\/+$/, '');
const fileUrl = file => new URL('./' + file, import.meta.url);
const home = await readFile(fileUrl('index.html'), 'utf8');
const files = [...new Set([...home.matchAll(/<a class="tool-card [^"]*" href="([a-z0-9-]+\.html)"/g)].map(match => match[1]))].sort();
if (!files.includes('split-pdf.html') || !files.includes('edit-pdf.html') || !files.includes('merge-pdf.html')) {
  throw new Error('Could not locate the homepage tool links. No files changed.');
}
const pages = await Promise.all(files.map(async file => {
  const html = await readFile(fileUrl(file), 'utf8');
  const url = domain + '/' + file;
  const updated = html
    .replace(/(<link rel="canonical" href=")[^"]+(")/g, (_, start, end) => start + url + end)
    .replace(/(<meta property="og:url" content=")[^"]+(")/g, (_, start, end) => start + url + end)
    .replace(/("url"\s*:\s*)"https?:\/\/[^"]+"/g, (_, start) => start + JSON.stringify(url));
  return { file, html, updated };
}));
for (const { file, html, updated } of pages) if (html !== updated) await writeFile(fileUrl(file), updated);
const extraPages = ['guides.html', 'how-to-merge-pdf-files.html', 'how-to-split-a-pdf.html', 'how-to-edit-text-in-a-pdf.html',
  'how-to-delete-pages-from-a-pdf.html',
  'merge-pdf-without-uploading.html', 'sign-pdf-without-uploading.html', 'redact-bank-statement-pdf.html', 'are-online-pdf-tools-safe.html', 'free-pdf-tools-no-limits.html', 'qdotpdf-vs-ilovepdf.html', 'qdotpdf-vs-sejda.html',
  'about.html', 'privacy.html', 'terms.html', 'contact.html'];
const locations = [domain + '/', ...files.map(file => domain + '/' + file), ...extraPages.map(file => domain + '/' + file)];
await writeFile(fileUrl('sitemap.xml'), '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
  + locations.map(url => '  <url><loc>' + url + '</loc></url>').join('\n') + '\n</urlset>\n');
await writeFile(fileUrl('robots.txt'), 'User-agent: *\nAllow: /\n\nSitemap: ' + domain + '/sitemap.xml\n');
console.log('Updated metadata for ' + files.length + ' tool pages at ' + domain);
