import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { openDatabase } from './database.js';

const files = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/shell.css', ['shell.css', 'text/css; charset=utf-8']],
]);
const database = openDatabase();
const server = createServer((request, response) => {
  if (!['GET', 'HEAD'].includes(request.method)) {
    response.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }

  const path = request.url.split('?')[0];
  const asset = files.get(path);
  if (!asset) {
    response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Page unavailable');
    return;
  }

  try {
    const [filename, contentType] = asset;
    const content = readFileSync(new URL('./shell/' + filename, import.meta.url));
    response.writeHead(200, {
      'Content-Type': contentType,
      'Content-Length': content.byteLength,
      'Content-Security-Policy': "default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'",
      'X-Content-Type-Options': 'nosniff',
    }).end(request.method === 'HEAD' ? undefined : content);
  } catch (error) {
    console.error(error.message);
    response.writeHead(500).end('Could not load the application shell');
  }
});

const port = 4177;
server.on('error', (error) => {
  console.error(error.message);
  database.close();
  process.exitCode = 1;
});
server.listen(port, '127.0.0.1', () => {
  console.log('Fillings Cafe is available at http://127.0.0.1:' + port);
});
function stop() {
  server.close(() => database.close());
}
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
