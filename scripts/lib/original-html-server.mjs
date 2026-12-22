import http from 'node:http';
import path from 'node:path';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { isPortablePath } from '../../src/contract/safety.js';

const TOKEN_QUERY = /^t=([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]{43})$/u;
const SLUG_SEGMENT = /^[a-z0-9][a-z0-9_-]*$/u;
const ENCODED_TRAVERSAL = /%(?:2f|5c|2e|25)/i;
const LOOPBACK_HOST = /^(?:127\.0\.0\.1|localhost):\d{1,5}$/u;
const HTML_ENTRY_KINDS = new Set(['file', 'source', 'evidence']);
const TITLE_SEARCH_LIMIT = 65_536;
const TITLE_OPEN_TAG = /<title(?:\s[^<>]{0,256})?>/iu;
const TITLE_CLOSE_TAG = /<\/title\s*>/iu;
const BASIC_ENTITIES = new Map([
  ['amp', '&'],
  ['lt', '<'],
  ['gt', '>'],
  ['quot', '"'],
  ['apos', "'"],
  ['#39', "'"],
  ['#x27', "'"],
]);

export const ORIGINAL_HTML_PREFIX = '/html';
export const ORIGINAL_HTML_FRAME_PREFIX = '/html-frame';

export function originalHtmlCsp(frameAncestors = "'self'") {
  if (frameAncestors !== "'self'" && frameAncestors !== "'none'") {
    throw new Error('frameAncestors must be "\'self\'" or "\'none\'".');
  }
  return `sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; worker-src blob:; connect-src 'none'; media-src 'none'; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors ${frameAncestors}`;
}

export function originalHtmlShellCsp(frameOrigin) {
  return `default-src 'none'; style-src 'unsafe-inline'; frame-src ${frameOrigin}${ORIGINAL_HTML_FRAME_PREFIX}/; base-uri 'none'; form-action 'none'; object-src 'none'; frame-ancestors 'none'`;
}

export const ORIGINAL_HTML_CSP = originalHtmlCsp("'self'");

export function projectSlug(name) {
  const normalized = typeof name === 'string'
    ? name.normalize('NFKD').toLowerCase().replace(/[^a-z0-9_-]+/gu, '-').replace(/^[^a-z0-9]+|[-_]+$/gu, '').slice(0, 64)
    : '';
  return normalized || 'project';
}

function encodeSourcePath(sourcePath) {
  return sourcePath.split('/').map(encodeURIComponent).join('/');
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/gu, '&amp;')
    .replace(/</gu, '&lt;')
    .replace(/>/gu, '&gt;')
    .replace(/"/gu, '&quot;')
    .replace(/'/gu, '&#39;');
}

function extractDocumentTitle(html, sourcePath) {
  const fallback = path.posix.basename(sourcePath) || 'HTML document';
  const head = html.slice(0, TITLE_SEARCH_LIMIT);
  const open = TITLE_OPEN_TAG.exec(head);
  if (!open) return fallback;
  const start = open.index + open[0].length;
  const windowText = head.slice(start, start + 512);
  const close = TITLE_CLOSE_TAG.exec(windowText);
  if (!close) return fallback;
  const decoded = windowText.slice(0, close.index)
    .replace(/&([a-zA-Z]+|#\d+|#x[0-9a-fA-F]+);/gu, (raw, name) => BASIC_ENTITIES.get(name.toLowerCase()) ?? raw)
    .replace(/[\u0000-\u001f\u007f]+/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim()
    .slice(0, 200);
  return decoded || fallback;
}

function renderShellHtml(title, frameUrl) {
  const safeTitle = escapeHtml(title);
  const safeSrc = escapeHtml(frameUrl);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${safeTitle}</title><style>html,body,iframe{margin:0;padding:0;width:100%;height:100%;border:0;display:block;overflow:hidden;background:#fff}</style></head><body><iframe src="${safeSrc}" sandbox="allow-scripts" referrerpolicy="no-referrer" title="${safeTitle}"></iframe></body></html>`;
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

// Each assigned HTML original has two distinct HMAC-signed routes:
// - /html/<slug>/<path>?t=...       zero-JS wrapper shell for standalone browser tabs (sets frame-src)
// - /html-frame/<slug>/<path>?t=... raw HTML inside opaque sandbox (sandbox allow-scripts, iframe-only)
export function createOriginalHtmlHandler(readOriginal, { frameAncestors = "'self'" } = {}) {
  const frameCsp = originalHtmlCsp(frameAncestors);
  const frameXfo = frameAncestors === "'self'" ? 'SAMEORIGIN' : 'DENY';
  // Sign the assigned tuple and canonical pathname so tokens cannot be replayed
  // across routes, paths, or project tabs, and overlapping descriptions cannot revoke a newer URL.
  const secret = randomBytes(32);
  const sign = (contextB64, canonicalPathname) =>
    createHmac('sha256', secret).update(`${contextB64}\0${canonicalPathname}`).digest('base64url');

  const buildLinks = (prefix, map, files, project, slugSource) => {
    const slug = projectSlug(slugSource ?? project);
    const entries = [];
    for (const [kind, id, sourcePath] of files) {
      if (!HTML_ENTRY_KINDS.has(kind) || typeof id !== 'string' || !id || !isPortablePath(sourcePath)) continue;
      const canonicalPathname = `${prefix}/${slug}/${encodeSourcePath(sourcePath)}`;
      if (ENCODED_TRAVERSAL.test(canonicalPathname)) continue;
      const contextB64 = Buffer.from(JSON.stringify([project ?? null, map ?? null, kind, id, sourcePath])).toString('base64url');
      entries.push([`${kind}:${id}`, `${canonicalPathname}?t=${contextB64}.${sign(contextB64, canonicalPathname)}`]);
    }
    return Object.fromEntries(entries);
  };

  const notFound = response => {
    if (response.destroyed) return;
    response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    response.end('This original HTML file is no longer available.');
  };

  return {
    csp: frameCsp,
    matchesPath(rawPath) {
      return typeof rawPath === 'string'
        && (rawPath.startsWith(`${ORIGINAL_HTML_PREFIX}/`) || rawPath.startsWith(`${ORIGINAL_HTML_FRAME_PREFIX}/`));
    },
    links(map, files, project, slugSource) {
      return buildLinks(ORIGINAL_HTML_PREFIX, map, files, project, slugSource);
    },
    frameLinks(map, files, project, slugSource) {
      return buildLinks(ORIGINAL_HTML_FRAME_PREFIX, map, files, project, slugSource);
    },
    async handle(request, response, { allowedHosts } = {}) {
      if (response.destroyed) return;
      const rawUrl = typeof request.url === 'string' ? request.url : '';
      const queryIndex = rawUrl.indexOf('?');
      const rawPath = queryIndex > 0 ? rawUrl.slice(0, queryIndex) : rawUrl;
      const isFrameRoute = rawPath.startsWith(`${ORIGINAL_HTML_FRAME_PREFIX}/`);
      const isShellRoute = !isFrameRoute && rawPath.startsWith(`${ORIGINAL_HTML_PREFIX}/`);
      const prefix = isFrameRoute ? ORIGINAL_HTML_FRAME_PREFIX : ORIGINAL_HTML_PREFIX;

      const requestHost = typeof request.headers.host === 'string' ? request.headers.host.toLowerCase() : '';
      const hostAllowed = allowedHosts ? allowedHosts.has(requestHost) : LOOPBACK_HOST.test(requestHost);
      const expectedOrigin = hostAllowed && requestHost ? `http://${requestHost}` : '';

      response.setHeader('Cache-Control', 'no-store');
      response.setHeader('Referrer-Policy', 'no-referrer');
      response.setHeader('X-Content-Type-Options', 'nosniff');
      response.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
      response.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
      if (isFrameRoute) {
        response.setHeader('X-Frame-Options', frameXfo);
        response.setHeader('Content-Security-Policy', frameCsp);
      } else {
        response.setHeader('X-Frame-Options', 'DENY');
        response.setHeader(
          'Content-Security-Policy',
          hostAllowed && expectedOrigin
            ? originalHtmlShellCsp(expectedOrigin)
            : "default-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'; object-src 'none'; frame-ancestors 'none'",
        );
      }

      if (request.method !== 'GET' || !hostAllowed || (!isFrameRoute && !isShellRoute) || queryIndex <= 0) {
        notFound(response);
        return;
      }

      const rawOrigin = typeof request.headers.origin === 'string' ? request.headers.origin.toLowerCase() : '';
      const secFetchSite = typeof request.headers['sec-fetch-site'] === 'string'
        ? request.headers['sec-fetch-site'].toLowerCase()
        : '';
      const secFetchDest = typeof request.headers['sec-fetch-dest'] === 'string'
        ? request.headers['sec-fetch-dest'].toLowerCase()
        : '';

      if (isFrameRoute) {
        // Sandboxed iframe payload must only load into an iframe from this viewer origin (or wrapper shell).
        if (secFetchDest !== 'iframe' || secFetchSite !== 'same-origin') {
          notFound(response);
          return;
        }
        if (rawOrigin && rawOrigin !== expectedOrigin && rawOrigin !== 'null') {
          notFound(response);
          return;
        }
      } else {
        // Standalone browser tab wrapper shell: top-level document navigation from this viewer or direct tab reload.
        if (secFetchDest && secFetchDest !== 'document') {
          notFound(response);
          return;
        }
        if (secFetchSite && secFetchSite !== 'same-origin' && secFetchSite !== 'none') {
          notFound(response);
          return;
        }
        if (rawOrigin && rawOrigin !== expectedOrigin) {
          notFound(response);
          return;
        }
      }

      const rawQuery = rawUrl.slice(queryIndex + 1);
      const tokenMatch = TOKEN_QUERY.exec(rawQuery);
      if (!tokenMatch || ENCODED_TRAVERSAL.test(rawPath) || rawPath.includes('\\') || rawPath.includes('//')) {
        notFound(response);
        return;
      }
      const rawSegments = rawPath.slice(prefix.length + 1).split('/');
      if (rawSegments.length < 2 || !SLUG_SEGMENT.test(rawSegments[0])
        || rawSegments.some(segment => !segment || segment === '.' || segment === '..')) {
        notFound(response);
        return;
      }
      let parsedUrl;
      try { parsedUrl = new URL(rawUrl, 'http://127.0.0.1'); }
      catch { notFound(response); return; }
      if (parsedUrl.origin !== 'http://127.0.0.1' || parsedUrl.pathname !== rawPath
        || parsedUrl.searchParams.size !== 1
        || parsedUrl.searchParams.getAll('t').length !== 1 || parsedUrl.search !== `?${rawQuery}`) {
        notFound(response);
        return;
      }

      const [, contextB64, mac] = tokenMatch;
      const expectedBuf = Buffer.from(sign(contextB64, rawPath));
      const receivedBuf = Buffer.from(mac);
      if (expectedBuf.length !== receivedBuf.length || !timingSafeEqual(expectedBuf, receivedBuf)) {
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
        const encodedRelPath = encodeSourcePath(sourcePath);
        const canonicalPathname = `${prefix}/${rawSegments[0]}/${encodedRelPath}`;
        if (rawPath !== canonicalPathname) {
          notFound(response);
          return;
        }
        const html = await readOriginal(map, kind, entryId, sourcePath, projectId);
        if (typeof html !== 'string') { notFound(response); return; }
        if (response.destroyed) return;
        if (isFrameRoute) {
          response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          response.end(html);
          return;
        }
        const framePathname = `${ORIGINAL_HTML_FRAME_PREFIX}/${rawSegments[0]}/${encodedRelPath}`;
        const frameUrl = `${framePathname}?t=${contextB64}.${sign(contextB64, framePathname)}`;
        const shell = renderShellHtml(extractDocumentTitle(html, sourcePath), frameUrl);
        response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        response.end(shell);
      } catch {
        notFound(response);
      }
    },
  };
}

// Standalone listener retained for direct tests and callers outside the single-port viewer.
export async function startOriginalHtmlServer(readOriginal, { port = 0 } = {}) {
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error('HTML port must be an integer from 0 to 65535.');
  }
  const handler = createOriginalHtmlHandler(readOriginal, { frameAncestors: "'self'" });
  let host = '';
  let allowedHosts = new Set();
  const server = http.createServer((request, response) => handler.handle(request, response, { allowedHosts }));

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
  allowedHosts = new Set([host]);
  let closing;
  return {
    port: boundPort,
    host,
    links(map, files, project, slugSource) {
      const relative = handler.links(map, files, project, slugSource);
      return Object.fromEntries(Object.entries(relative).map(([key, href]) => [key, `http://${host}${href}`]));
    },
    frameLinks(map, files, project, slugSource) {
      const relative = handler.frameLinks(map, files, project, slugSource);
      return Object.fromEntries(Object.entries(relative).map(([key, href]) => [key, `http://${host}${href}`]));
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
