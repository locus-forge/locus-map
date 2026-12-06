import http from 'node:http';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

// This listener has no viewer assets, document APIs or editor commands.
// Each address names one assigned HTML original and is valid only for this launch.
export async function startOriginalReportServer(readOriginal) {
  // Sign the assigned tuple so overlapping descriptions cannot revoke a newer
  // URL, and a recipient cannot substitute a different document or source path.
  const secret = randomBytes(32);
  const sign = payload => createHmac('sha256', secret).update(payload).digest('base64url');
  const server = http.createServer(async (request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    response.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    response.setHeader('Content-Security-Policy', "sandbox; default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
    const match = /^\/report\/([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]{43})$/u.exec(request.url);
    if (request.headers.host !== host || request.method !== 'GET' || !match
      || !timingSafeEqual(Buffer.from(sign(match[1])), Buffer.from(match[2]))) {
      response.writeHead(404); response.end(); return;
    }
    try {
      const [map, id, sourcePath, project] = JSON.parse(Buffer.from(match[1], 'base64url').toString('utf8'));
      const html = await readOriginal(map, id, sourcePath, project);
      if (typeof html !== 'string') throw new Error('Unavailable report');
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      response.end(html);
    } catch {
      response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end('This original report is no longer available.');
    }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const host = '127.0.0.1:' + server.address().port;
  let closing;
  return {
    links(map, files, project) {
      return Object.fromEntries(files.map(([id, sourcePath]) => {
        const payload = Buffer.from(JSON.stringify([map, id, sourcePath, project])).toString('base64url');
        return [id, `http://${host}/report/${payload}.${sign(payload)}`];
      }));
    },
    close() {
      return closing ??= (() => {
        const closed = new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
        server.closeIdleConnections?.();
        server.closeAllConnections?.();
        return closed;
      })();
    },
  };
}
