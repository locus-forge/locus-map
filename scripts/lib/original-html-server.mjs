import http from 'node:http';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { isPortablePath } from '../../src/contract/safety.js';

const TOKEN_QUERY = /^t=([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]{43})$/u;
const SLUG_SEGMENT = /^[a-z0-9][a-z0-9_-]*$/u;
const ENCODED_TRAVERSAL = /%(?:2f|5c|2e|25)/i;
const HTML_ENTRY_KINDS = new Set(['file', 'source', 'evidence']);

export function projectSlug(name) {
  const normalized = typeof name === 'string'
    ? name.normalize('NFKD').toLowerCase().replace(/[^a-z0-9_-]+/gu, '-').replace(/^[^a-z0-9]+|[-_]+$/gu, '').slice(0, 64)
    : '';
  return normalized || 'project';
}

function encodeSourcePath(sourcePath) {
  return sourcePath.split('/').map(encodeURIComponent).join('/');
}

function listenOn(server, port) {
  return new Promise((resolve, reject) => {
    const onError = error => {
      server.off('listening', onListening);
      reject(error);
    };
    const onListening = () => {
      server.off('error', onError);
      resolve();
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, '127.0.0.1');
  });
}

// This listener has no viewer assets, document APIs or editor commands.
// Each address names one assigned HTML original and is valid only for this launch.
export async function startOriginalHtmlServer(readOriginal, { port = 0 } = {}) {
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error('HTML port must be an integer from 0 to 65535.');
  }
  // Sign the assigned tuple and canonical pathname so tokens cannot be replayed
  // across paths or project tabs, and overlapping descriptions cannot revoke a newer URL.
  const secret = randomBytes(32);
  const sign = (contextB64, canonicalPathname) =>
    createHmac('sha256', secret).update(`${contextB64}\0${canonicalPathname}`).digest('base64url');

  const notFound = response => {
    response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    response.end('This original HTML file is no longer available.');
  };

  let host = '';
  const server = http.createServer(async (request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    response.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    response.setHeader('Content-Security-Policy', "sandbox; default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");

    if (request.method !== 'GET' || request.headers.host !== host || typeof request.url !== 'string') {
      notFound(response);
      return;
    }
    const queryIndex = request.url.indexOf('?');
    if (queryIndex <= 0) {
      notFound(response);
      return;
    }
    const rawPath = request.url.slice(0, queryIndex);
    const rawQuery = request.url.slice(queryIndex + 1);
    const tokenMatch = TOKEN_QUERY.exec(rawQuery);
    if (!tokenMatch || !rawPath.startsWith('/') || ENCODED_TRAVERSAL.test(rawPath) || rawPath.includes('\\') || rawPath.includes('//')) {
      notFound(response);
      return;
    }
    const rawSegments = rawPath.slice(1).split('/');
    if (rawSegments.length < 2 || !SLUG_SEGMENT.test(rawSegments[0])
      || rawSegments.some(segment => !segment || segment === '.' || segment === '..')) {
      notFound(response);
      return;
    }
    let parsedUrl;
    try { parsedUrl = new URL(request.url, `http://${host}`); }
    catch { notFound(response); return; }
    if (parsedUrl.pathname !== rawPath || parsedUrl.searchParams.size !== 1
      || parsedUrl.searchParams.getAll('t').length !== 1 || parsedUrl.search !== `?${rawQuery}`) {
      notFound(response);
      return;
    }

    const [, contextB64, mac] = tokenMatch;
    const expectedMac = sign(contextB64, rawPath);
    if (!timingSafeEqual(Buffer.from(expectedMac), Buffer.from(mac))) {
      notFound(response);
      return;
    }

    try {
      const tuple = JSON.parse(Buffer.from(contextB64, 'base64url').toString('utf8'));
      if (!Array.isArray(tuple) || tuple.length !== 5) { notFound(response); return; }
      const [projectId, map, kind, entryId, sourcePath] = tuple;
      if ((projectId !== null && typeof projectId !== 'string')
        || (map !== null && typeof map !== 'string')
        || typeof kind !== 'string' || !HTML_ENTRY_KINDS.has(kind)
        || typeof entryId !== 'string' || !entryId
        || typeof sourcePath !== 'string' || !isPortablePath(sourcePath)) {
        notFound(response);
        return;
      }
      const canonicalPathname = `/${rawSegments[0]}/${encodeSourcePath(sourcePath)}`;
      if (rawPath !== canonicalPathname) {
        notFound(response);
        return;
      }
      const html = await readOriginal(map, kind, entryId, sourcePath, projectId);
      if (typeof html !== 'string') { notFound(response); return; }
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      response.end(html);
    } catch {
      notFound(response);
    }
  });

  try {
    await listenOn(server, port);
  } catch (error) {
    if (port !== 0 && error.code === 'EADDRINUSE') {
      await listenOn(server, 0);
    } else {
      throw error;
    }
  }
  const boundPort = server.address().port;
  host = `127.0.0.1:${boundPort}`;
  let closing;
  return {
    port: boundPort,
    host,
    links(map, files, project, slugSource) {
      const slug = projectSlug(slugSource ?? project);
      const entries = [];
      for (const [kind, id, sourcePath] of files) {
        if (!HTML_ENTRY_KINDS.has(kind) || typeof id !== 'string' || !id || !isPortablePath(sourcePath)) continue;
        const canonicalPathname = `/${slug}/${encodeSourcePath(sourcePath)}`;
        if (ENCODED_TRAVERSAL.test(canonicalPathname)) continue;
        const contextB64 = Buffer.from(JSON.stringify([project ?? null, map ?? null, kind, id, sourcePath])).toString('base64url');
        entries.push([`${kind}:${id}`, `http://${host}${canonicalPathname}?t=${contextB64}.${sign(contextB64, canonicalPathname)}`]);
      }
      return Object.fromEntries(entries);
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
