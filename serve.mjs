import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';

const root = new URL('./', import.meta.url);
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webm': 'video/webm',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.json': 'application/json; charset=utf-8'
};
const port = Number(process.argv[2] || 8080);
// Stage 1.35: missing pages get the branded 404 page, like the live site.
const notFound = async response => {
  try {
    const page = await readFile(new URL('404.html', root));
    response.writeHead(404, { 'Content-Type': types['.html'], 'X-Content-Type-Options': 'nosniff' }).end(page);
  } catch { response.writeHead(404).end(); }
};

createServer(async (request, response) => {
  try {
    const path = decodeURIComponent(request.url.split('?')[0]);
    const localPath = path === '/' ? 'index.html' : path.slice(1);
    if (!/^(?:[a-z0-9_-]+\/)*[a-z0-9_.-]+$/i.test(localPath) ||
        localPath.split('/').some(part => part.startsWith('.'))) {
      await notFound(response);
      return;
    }
    const data = await readFile(new URL(localPath, root));
    response.writeHead(200, {
      'Content-Type': types[extname(localPath)] || 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff'
    }).end(data);
  } catch {
    await notFound(response);
  }
}).listen(port, '127.0.0.1', () => console.log('QdotPDF.com is available at http://127.0.0.1:' + port));
