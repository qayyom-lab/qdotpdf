import { spawn } from 'node:child_process';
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

const server = createServer(async (request, response) => {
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
      'Cache-Control': 'no-store', // a test copy never shows files of an older one
      'Content-Type': types[extname(localPath)] || 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff'
    }).end(data);
  } catch {
    await notFound(response);
  }
});
// An older copy may still use this address: then the next free one is taken, so that the new copy opens and not the old one.
let at = Number(port), tries = 0;
server.on('error', error => { if (error.code === 'EADDRINUSE' && tries++ < 30) server.listen(++at, '127.0.0.1'); else { console.error('QdotPDF could not start: ' + error.message); process.exit(1); } });
server.on('listening', () => {
  const address = 'http://127.0.0.1:' + at + '/'; console.log('QdotPDF is running at ' + address + ' Keep this window open while using QdotPDF.');
  if (process.argv.includes('open')) spawn('cmd', ['/c', 'start', '', address], { stdio: 'ignore', windowsHide: true }).on('error', () => {});
});
server.listen(at, '127.0.0.1');
