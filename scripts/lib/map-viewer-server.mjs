import http from 'node:http';
import { readFileSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { openLocalDocument, openLocalDocumentForComparison, DocumentError } from '../../src/bundle/localDocument.mjs';
import { loadChainBundle } from '../../src/bundle/chain.js';
import { compareMapDocuments } from '../../src/authoring/sceneComparison.mjs';
import { BUNDLE_LIMITS } from '../../src/bundle/safety.js';
import { validProjectRouteMap } from '../../src/bundle/projectClient.js';
import { isReservedKey } from '../../src/contract/safety.js';
import { openProjectLibrary, projectDiagnostic, RESERVED_MAIN_DOC_ID } from './project-catalog.mjs';
import { serveWorkspaceResume } from './workspace-resume.mjs';
import { createOriginalHtmlHandler, ORIGINAL_HTML_FRAME_PREFIX } from './original-html-server.mjs';
import { originalMaterials } from './original-materials.mjs';
import { findHostApps, openInEditor, openInFileManager } from './host-apps.mjs';

const defaultDist = fileURLToPath(new URL('../../dist/', import.meta.url));
const appVersion = (() => {
  try {
    const parsed = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
    return typeof parsed?.version === 'string' && parsed.version.trim() ? parsed.version.trim() : null;
  } catch {
    return null;
  }
})();
const mimeTypes = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.woff': 'font/woff',
  '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8',
};

async function staticFiles(root) {
  const files = new Map();
  const directory = await fs.realpath(root);
  async function visit(relative = '') {
    for (const entry of await fs.readdir(path.join(directory, relative), { withFileTypes: true })) {
      if (entry.name.startsWith('.') || entry.isSymbolicLink()) continue;
      const child = path.posix.join(relative, entry.name);
      if (entry.isDirectory()) await visit(child);
      else if (entry.isFile() && mimeTypes[path.extname(child)]) {
        // Compiled assets are captured at startup; a later substitution of the
        // path does not open another file of the source working copy over HTTP.
        files.set(`/${child.split('/').map(encodeURIComponent).join('/')}`, {
          bytes: await fs.readFile(path.join(directory, child)), type: mimeTypes[path.extname(child)],
        });
      }
    }
  }
  await visit();
  if (!files.has('/index.html')) throw new Error('No built application. Run npm run build.');
  files.set('/', files.get('/index.html'));
  return files;
}

function authenticated(value, capability) {
  const received = typeof value === 'string' ? Buffer.from(value) : Buffer.alloc(0);
  const expected = Buffer.from(capability);
  return received.length === expected.length && timingSafeEqual(received, expected);
}

async function bodyText(request) {
  if (Number(request.headers['content-length']) > BUNDLE_LIMITS.bundleBytes) {
    throw new DocumentError('BODY_LIMIT', 'Document size exceeded.');
  }
  let length = 0;
  const chunks = [];
  for await (const chunk of request) {
    length += chunk.length;
    if (length > BUNDLE_LIMITS.bundleBytes) throw new DocumentError('BODY_LIMIT', 'Document size exceeded.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function jsonBody(request) {
  if (!/^application\/json(?:;\s*charset=utf-8)?$/i.test(request.headers['content-type'] ?? '')) {
    throw new DocumentError('CONTENT_TYPE', 'A JSON document is expected.');
  }
  return bodyText(request);
}

async function saveInput(request) {
  const revision = request.headers['x-locus-revision'];
  if (typeof revision !== 'string' || revision.length > 64) throw new DocumentError('DOCUMENT_CHANGED', 'The revision of the open document is not specified.');
  return { revision, text: await jsonBody(request) };
}

/** Serves the assigned file, topic folder, or workspace registry alongside compiled assets. */
export async function startMapViewer({ filePath, topicPath, libraryRoot, registry, previousDocumentPath, sourceRoot, sourceRootAuthorized = Boolean(sourceRoot), readOnly = false, port = 0, htmlPort, distDir = defaultDist }) {
  if ([filePath, topicPath, libraryRoot, registry].filter(Boolean).length !== 1 || (!filePath && previousDocumentPath !== undefined)) {
    throw new DocumentError('INVALID_PATH', 'Choose one document, topic directory, or project library.');
  }
  if (htmlPort !== undefined && (!Number.isInteger(htmlPort) || htmlPort < 0 || htmlPort > 65535)) {
    throw new DocumentError('INVALID_PATH', 'HTML port must be an integer from 0 to 65535.');
  }
  const apps = await (registry?.hostApps?.() ?? findHostApps());
  const singleOriginals = await originalMaterials(sourceRoot, undefined, apps);
  let closeResume;
  const assets = await staticFiles(distDir);
  const singleProject = libraryRoot ? await openProjectLibrary({ directory: libraryRoot, sourceRoot, sourceRootAuthorized, sketches: true })
    : topicPath ? await openProjectLibrary({ libraryDirectory: topicPath, sourceRoot, sourceRootAuthorized, sketches: true, scoped: true }) : null;
  const { fileManager } = apps;
  const previous = previousDocumentPath === undefined ? null : await openLocalDocumentForComparison({ filePath: previousDocumentPath });
  let document;
  try {
    if (filePath) document = await openLocalDocument({ filePath, readOnly });
    if (previous) {
      const stat = await fs.lstat(document.path);
      if (previous.path === document.path || previous.identity === `${stat.dev}:${stat.ino}`) {
        throw new DocumentError('SAME_COMPARISON_DOCUMENT', 'The previous version and the candidate must be different files.');
      }
    }
  } catch (error) { await document?.close(); await previous?.close(); throw error; }
  const htmlHandler = (singleOriginals || registry?.hasOriginals)
    ? createOriginalHtmlHandler(async (map, kind, id, sourcePath, projectId) => {
      if (registry) {
        if (!projectId || !map) return null;
        const { project, originals } = await registry.get(projectId);
        if (!originals || !project.includes(map)) return null;
        const snapshot = await project.read(map);
        return originals.readHtml(snapshot, kind, id, sourcePath);
      }
      if (singleProject) {
        if (projectId !== singleProject.id || !map || !singleProject.includes(map)) return null;
        const snapshot = await singleProject.read(map);
        return singleOriginals.readHtml(snapshot, kind, id, sourcePath);
      }
      if (projectId !== null || map !== null) return null;
      const snapshot = await document.read();
      return singleOriginals.readHtml(snapshot, kind, id, sourcePath);
    })
    : null;
  const previousRevision = randomBytes(16).toString('hex');
  const capability = randomBytes(32).toString('hex');
  const hasSingleOperatorSources = Boolean(singleProject?.mapInputs || singleProject?.readTasks || singleProject?.hasMainSource?.());
  const hasHostActions = Boolean(registry || singleProject || singleOriginals);
  const discovery = hasHostActions ? randomBytes(32).toString('hex') : null;
  const readOnlyProjectLocation = (entryId, route) => {
    const params = new URLSearchParams({ project: entryId });
    if (route === null) params.set('invalidRoute', '1');
    if (route?.map) params.set('map', route.map);
    if (route?.view) params.set('view', route.view);
    if (route?.node) params.set('node', route.node);
    return `/?${params.toString()}`;
  };
  const singleProjectName = singleProject?.library?.name ?? (sourceRoot ? path.basename(sourceRoot) : 'local');
  const singleContext = { project: singleProject, originals: singleOriginals, name: singleProjectName };
  const projectMode = Boolean(singleProject || registry);
  const sanitizeHostSnapshot = (snapshot, includeHostActions) => {
    if (includeHostActions || !snapshot || typeof snapshot !== 'object') return snapshot;
    const { documentPath: _documentPath, ...publicSnapshot } = snapshot;
    return publicSnapshot;
  };
  const sanitizePublicDiagnostic = (item, hostPaths) => {
    if (!item || typeof item !== 'object') return item;
    if (item.code === 'TOPIC_UNBUILT') {
      return { code: 'TOPIC_UNBUILT', message: 'Topic source has not been built yet.' };
    }
    if (typeof item.message !== 'string') return item;
    let message = item.message;
    for (const hostPath of hostPaths) {
      if (hostPath && message.includes(hostPath)) {
        message = message.split(hostPath).join('<library>');
      }
    }
    return message === item.message ? item : { ...item, message };
  };
  const describe = async (snapshot, originals, projectName, { includeHostActions = false } = {}) => {
    const baseSnapshot = sanitizeHostSnapshot(snapshot, includeHostActions);
    const described = originals && baseSnapshot.kind !== 'sketch'
      ? await originals.describe(baseSnapshot, htmlHandler, projectName, { includeHostActions })
      : baseSnapshot;
    const withLinkedMarkdownFlag = !originals && baseSnapshot.kind !== 'sketch'
      ? { ...described, linkedMarkdownAvailable: false }
      : described;
    return !includeHostActions && hasHostActions
      ? { ...withLinkedMarkdownFlag, shared: true }
      : withLinkedMarkdownFlag;
  };
  let origin;
  let boundPort = port;
  let allowedHosts;
  const canWrite = request => !readOnly && authenticated(request.headers['x-locus-write'], capability);
  const isWorkspaceOperator = request => Boolean(discovery && authenticated(request.headers['x-locus-workspace'], discovery));
  // A link selects a page in this viewer. Only its own fetches need local path
  // controls. Opening a file still requires an explicit same-origin action POST.
  const hasHostActionAccess = request => isWorkspaceOperator(request)
    || (request.headers['sec-fetch-site'] === 'same-origin' && request.headers['sec-fetch-dest'] === 'empty');

  // Accept the previous Zed action on its original routes. Only local launchers can be selected.
  function requestedEditor(headers) {
    if (headers['x-locus-action'] === 'open-in-zed') return apps.editor('zed');
    if (headers['x-locus-action'] === 'open-in-editor') return apps.editor(headers['x-locus-editor']);
  }

  function hostCapabilities(access) {
    return {
      ...(access && { editors: apps.choices }),
      zedAvailable: access && Boolean(apps.editor('zed')),
      fileManagerAvailable: access && Boolean(fileManager),
      fileManagerName: access ? (fileManager?.name ?? null) : null,
    };
  }

  async function buildRuntimeInfo(request) {
    const base = {
      version: 1,
      launchMode: registry ? 'workspace'
        : singleProject ? (singleProject.library?.scoped ? 'topic' : 'local-library') : 'single-document',
      ...(appVersion ? { appVersion } : {}),
      host: '127.0.0.1',
      port: boundPort,
      htmlPort: htmlHandler ? boundPort : null,
      requestedPort: port,
      pid: process.pid,
      serverReadOnly: readOnly,
      sessionWritable: canWrite(request),
      ...hostCapabilities(hasHostActions && hasHostActionAccess(request)),
    };
    if (hasHostActions && !hasHostActionAccess(request)) {
      return {
        ...base,
        ...(registry && { workspaceRecovery: closeResume ? 'available' : 'unavailable' }),
        config: null,
        target: null,
        sourceRoot: null,
        projects: [],
      };
    }
    if (registry) {
      return {
        ...base,
        config: {
          source: registry.configSource,
          path: registry.configPath,
          exists: registry.configExists,
        },
        target: null,
        sourceRoot: null,
        projects: await registry.runtimeProjects(),
      };
    }
    return {
      ...base,
      config: {
        source: 'cli-target',
        path: null,
        exists: false,
      },
      target: singleProject?.library?.path ?? document?.path ?? null,
      sourceRoot: sourceRoot ?? null,
      projects: [],
    };
  }

  // A comparison failure never changes the confirmation of the main read/save.
  async function withComparison(saved, requestOrigin = origin) {
    if (!previous) return saved;
    let comparison;
    try {
      const snapshot = await previous.read();
      comparison = {
        status: 'available', scope: 'saved-documents',
        previous: { path: previous.path, url: snapshot.loaded.scenes ? `${requestOrigin}/?document=${encodeURIComponent(previous.path)}` : null },
        report: compareMapDocuments({ previous: snapshot.loaded, candidate: await loadChainBundle(JSON.stringify(saved.bundle)) }),
      };
    } catch (error) {
      comparison = {
        status: 'unavailable', scope: 'saved-documents', code: error.code ?? 'COMPARISON_ERROR',
        message: 'Comparison unavailable; open it again. ' + error.message, previous: { path: previous.path, url: null },
      };
    }
    return { ...saved, comparison };
  }
  const server = http.createServer(async (request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('X-Frame-Options', 'SAMEORIGIN');
    response.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    const json = (status, value) => {
      if (response.destroyed) return;
      response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      response.end(JSON.stringify(value));
    };
    try {
      const requestHost = typeof request.headers.host === 'string' ? request.headers.host.toLowerCase() : '';
      const requestOrigin = `http://${requestHost}`;
      if (!allowedHosts.has(requestHost)) {
        return json(403, { code: 'ORIGIN_REFUSED', message: 'The request must come from this local viewer.', outcome: 'rejected' });
      }
      const rawPath = typeof request.url === 'string' ? request.url.split('?')[0] : '';
      if (htmlHandler?.matchesPath(rawPath)) {
        await htmlHandler.handle(request, response, { allowedHosts });
        return;
      }
      if (request.headers.origin && request.headers.origin !== requestOrigin) {
        return json(403, { code: 'ORIGIN_REFUSED', message: 'The request must come from this local viewer.', outcome: 'rejected' });
      }
      const url = new URL(request.url, requestOrigin);
      if (!rawPath.startsWith('/') || rawPath !== url.pathname || /%(?:2f|5c|2e|25)/i.test(rawPath) || rawPath.includes('\\')) {
        return json(404, { code: 'PATH_REFUSED', message: 'Unknown asset path.', outcome: 'rejected' });
      }
      if (url.pathname === '/api/runtime') {
        if (request.method !== 'GET') return json(405, { code: 'METHOD_REFUSED', message: 'Method not supported.' });
        if (request.headers['sec-fetch-site'] === 'cross-site') {
          return json(403, { code: 'ORIGIN_REFUSED', message: 'The request must come from this local viewer.', outcome: 'rejected' });
        }
        return json(200, await buildRuntimeInfo(request));
      }
      if (['/api/runtime/editor', '/api/runtime/zed', '/api/runtime/reveal'].includes(url.pathname)) {
        const reveal = url.pathname === '/api/runtime/reveal';
        const legacy = url.pathname === '/api/runtime/zed';
        const expectedAction = reveal ? 'open-in-file-manager' : legacy ? 'open-in-zed' : 'open-in-editor';
        if (request.method !== 'POST' || request.headers.origin !== requestOrigin || request.headers['x-locus-action'] !== expectedAction) {
          return json(403, { message: reveal ? 'Open the file manager from this local viewer.' : 'Open the editor from this local viewer.' });
        }
        if (!hasHostActionAccess(request)) {
          return json(403, { code: 'WORKSPACE_REFUSED', message: 'Open the operator launch address to access configuration.' });
        }
        const query = url.searchParams;
        const directory = query.size > 0;
        const assigned = directory
          ? query.size === 2 && query.has('project') && query.has('target')
            && await registry?.runtimeDirectory(query.get('project'), query.get('target'))
          : registry?.configExists && registry.file;
        if (!assigned) {
          return json(404, { message: directory ? 'The registered folder is unavailable or has changed.' : 'No configuration file exists on disk for this launch.' });
        }
        const editor = requestedEditor(request.headers);
        if (reveal ? !fileManager : !editor) {
          return json(409, { message: reveal ? 'The file manager command is unavailable on the viewer host.' : 'The requested editor is unavailable on the viewer host.' });
        }
        try {
          if (reveal) await openInFileManager(fileManager, assigned, { kind: directory ? 'directory' : 'file' });
          else await openInEditor(editor, [assigned]);
        } catch {
          return json(409, { message: `${reveal ? fileManager.name : editor.name} could not open the requested location.` });
        }
        return json(200, { opened: true });
      }
      if ((registry || singleProject) && url.pathname === '/api/entry') {
        if (request.method !== 'GET') return json(405, { code: 'METHOD_REFUSED', message: 'Method not supported.' });
        if (request.headers['sec-fetch-site'] === 'cross-site') {
          return json(403, { code: 'ORIGIN_REFUSED', message: 'The request must come from this local viewer.', outcome: 'rejected' });
        }
        return json(200, { project: registry ? registry.entry : singleProject.id });
      }
      if ((registry || singleProject) && url.pathname === '/api/projects') {
        if (request.method !== 'GET') return json(405, { code: 'METHOD_REFUSED', message: 'Method not supported.' });
        if (request.headers['sec-fetch-site'] === 'cross-site') {
          return json(403, { code: 'ORIGIN_REFUSED', message: 'The request must come from this local viewer.' });
        }
        const projects = registry ? registry.list : [{
          id: singleProject.id,
          name: singleProject.library.name,
          ...(singleProject.inputMaps?.length && { inputMaps: singleProject.inputMaps }),
          ...(singleProject.taskSources?.length && { taskSources: singleProject.taskSources }),
          available: true,
        }];
        return json(200, { projects: isWorkspaceOperator(request) ? projects
          : projects.map(({ id, name, available }) => ({ id, name, available })) });
      }
      if ((registry || hasSingleOperatorSources) && url.pathname === '/api/project/map-inputs') {
        if (request.method !== 'GET' || !isWorkspaceOperator(request)) {
          return json(403, { message: 'Open the project from its operator launch address.' });
        }
        const query = url.searchParams;
        if (query.size !== 2 || !query.has('project') || !query.has('map')) return json(400, { message: 'Invalid map selection.' });
        if (registry) return json(200, await registry.readMapInputs(query.get('project'), query.get('map')));
        if (query.get('project') !== singleProject.id) {
          return json(404, { code: 'PROJECT_ADDRESS_NOT_FOUND', message: 'Unknown project for this launch.' });
        }
        const docId = query.get('map');
        let result = singleProject.mapInputs ? await singleProject.mapInputs.inspect(docId) : { status: 'unconfigured' };
        if (result.status === 'unchanged-since-build') {
          const observed = await singleProject.observedVersion(docId);
          if (observed?.stamp) {
            if (result.diskVersion === observed.stamp) {
              result = { ...result, admittedRevision: observed.revision };
            } else {
              const identity = stamp => stamp.split(':', 2).join(':');
              result = { status: identity(result.diskVersion) === identity(observed.stamp) ? 'published' : 'reconnect' };
            }
          }
        }
        if (docId === RESERVED_MAIN_DOC_ID) {
          let mainFreshness;
          try {
            mainFreshness = await singleProject.inspectMainFreshness();
          } catch {
            mainFreshness = { status: 'unknown' };
          }
          if (result.status === 'unconfigured') return json(200, mainFreshness);
          if (mainFreshness.status === 'project-changed' || mainFreshness.status === 'unknown') {
            return json(200, { ...result, mainFreshness });
          }
        }
        return json(200, result);
      }
      if ((registry || singleProject?.readTasks) && url.pathname === '/api/project/tasks') {
        if (request.method !== 'GET' || !isWorkspaceOperator(request)) {
          return json(403, { message: 'Open Tasks from the operator launch address.' });
        }
        const query = url.searchParams;
        const allowed = ['project', 'source', 'task'];
        if (!query.has('project') || !query.has('source') || [...query.keys()].some(key => !allowed.includes(key) || query.getAll(key).length !== 1)) {
          return json(400, { message: 'Invalid project task selection.' });
        }
        if (registry) return json(200, await registry.readTasks(query.get('project'), { source: query.get('source'), task: query.get('task') }));
        if (query.get('project') !== singleProject.id) {
          return json(404, { code: 'PROJECT_ADDRESS_NOT_FOUND', message: 'Unknown project for this launch.' });
        }
        return json(200, await singleProject.readTasks({ source: query.get('source'), task: query.get('task') }));
      }
      const context = () => registry ? registry.get(url.searchParams.get('project')) : singleContext;
      if (['/api/original', '/api/original/source', '/api/original/markdown'].includes(url.pathname)) {
        const markdown = url.pathname === '/api/original/markdown';
        const action = request.headers['x-locus-action'];
        const reveal = action === 'open-in-file-manager';
        const secFetchSite = request.headers['sec-fetch-site'];
        if (markdown ? request.method !== 'GET' || (secFetchSite && secFetchSite !== 'same-origin')
          : request.method !== 'POST' || request.headers.origin !== requestOrigin || (!reveal && !['open-in-zed', 'open-in-editor'].includes(action))) {
          return json(403, { message: 'Open the source from its local viewer.' });
        }
        // Check host access before resolving any original file.
        // Read-only linked Markdown follows the same loopback content boundary as sandboxed HTML originals.
        if (!markdown && !hasHostActionAccess(request)) {
          return json(403, { code: 'WORKSPACE_REFUSED', message: 'Open the operator launch address to open host files.' });
        }
        const mode = reveal ? 'reveal' : requestedEditor(request.headers)?.id;
        if (!markdown && !mode) return json(409, { message: 'The requested editor is unavailable on the viewer host.' });
        const sourceOnly = url.pathname === '/api/original/source';
        const query = url.searchParams;
        const names = sourceOnly
          ? (projectMode ? ['project', 'map', 'source'] : ['document', 'source'])
          : (projectMode ? ['project', 'map', 'file', 'source'] : ['document', 'file', 'source']);
        let line;
        if (!markdown && !sourceOnly && !reveal && query.has('line')) {
          const value = query.get('line');
          line = Number(value);
          if (!Number.isSafeInteger(line) || line < 1 || String(line) !== value || query.getAll('line').length !== 1) {
            return json(400, { message: 'Invalid Markdown line.' });
          }
          names.push('line');
        }
        if (names.length !== query.size || !names.every(name => query.getAll(name).length === 1)) {
          return json(404, { message: 'This document is not assigned to this viewer.' });
        }
        const { project, originals } = await context();
        if (project ? query.get('project') !== project.id || !project.includes(query.get('map')) : query.get('document') !== document?.path) {
          return json(404, { message: 'This document is not assigned to this viewer.' });
        }
        if (!originals) {
          return json(409, {
            message: markdown
              ? 'Configure source_root for this library (or start the viewer with --source-root) to read linked Markdown.'
              : 'Start the viewer with --source-root to open original files.',
          });
        }
        const saved = project ? await project.read(query.get('map')) : await document.read();
        if (saved.kind === 'sketch') return json(404, { message: 'Drawings have no registered original materials.' });
        if (markdown) {
          const result = await originals.readMarkdown(saved, query.get('file'), query.get('source'));
          return result.reason
            ? json(409, { ...(result.code && { code: result.code }), message: result.reason })
            : json(200, result);
        }
        const result = sourceOnly
          ? await originals.openSource(saved, query.get('source'), { mode })
          : await originals.open(saved, query.get('file'), query.get('source'), { mode, line });
        return result.opened
          ? json(200, result)
          : json(409, { ...(result.code && { code: result.code }), message: result.reason });
      }
      if ((registry || singleProject?.editorPaths) && ['/api/project/editor', '/api/project/zed', '/api/project/reveal'].includes(url.pathname)) {
        const reveal = url.pathname === '/api/project/reveal';
        const legacy = url.pathname === '/api/project/zed';
        const expectedAction = reveal ? 'open-in-file-manager' : legacy ? 'open-in-zed' : 'open-in-editor';
        if (request.method !== 'POST' || request.headers.origin !== requestOrigin || request.headers['x-locus-action'] !== expectedAction) {
          return json(403, { message: reveal ? 'Open the file manager from this local project viewer.' : 'Open the editor from this local project viewer.' });
        }
        if (!hasHostActionAccess(request)) {
          return json(403, { code: 'WORKSPACE_REFUSED', message: 'Open the operator launch address to open project files.' });
        }
        const query = url.searchParams;
        const map = query.get('map');
        const target = query.get('target') ?? 'document';
        const allowedKeys = new Set(['project', ...(map !== null ? ['map'] : []), ...(query.has('target') ? ['target'] : [])]);
        if (!query.has('project') || !['document', 'source'].includes(target)
          || (target === 'source' && map === null)
          || [...query.keys()].some(key => !allowedKeys.has(key) || query.getAll(key).length !== 1)) {
          return json(404, { message: 'This address is not assigned to this viewer project.' });
        }
        const { project } = await context();
        const assigned = map === null
          || (target === 'source' ? (project.hasSource?.(map) ?? project.includes(map)) : project.includes(map));
        if (query.get('project') !== project.id || !assigned) {
          return json(404, { message: 'This address is not assigned to this viewer project.' });
        }
        const editor = requestedEditor(request.headers);
        if (reveal ? !fileManager : !editor) {
          return json(409, { message: reveal ? 'The file manager command is unavailable on the viewer host.' : 'The requested editor is unavailable on the viewer host.' });
        }
        const paths = await project.editorPaths(map, target);
        try {
          if (reveal) await openInFileManager(fileManager, paths[0], { kind: map === null ? 'directory' : 'file' });
          else await openInEditor(editor, paths);
        } catch {
          return json(409, { message: reveal ? `${fileManager.name} could not open the requested location.` : `${editor.name} could not open the requested project or map.` });
        }
        return json(200, { opened: true });
      }
      if (url.pathname === '/api/project/build') {
        if (request.method !== 'POST' || request.headers.origin !== requestOrigin
          || request.headers['x-locus-action'] !== 'build-topic'
          || !registry || !isWorkspaceOperator(request) || !canWrite(request)) {
          return json(403, { code: 'BUILD_REFUSED', message: 'Building requires a writable operator session in a registered workspace.' });
        }
        const query = url.searchParams;
        const map = query.get('map');
        const version = request.headers['x-locus-source-version'];
        if (query.size !== 2 || !query.get('project') || !map || !version || version.length > 128
          || request.headers['transfer-encoding'] !== undefined || Number(request.headers['content-length'] ?? 0) !== 0) {
          return json(400, { code: 'INVALID_BUILD', message: 'Select one unbuilt topic and refresh the library.' });
        }
        const { project, registered } = await context();
        if (!registered || project.id !== query.get('project')) {
          return json(403, { code: 'BUILD_REFUSED', message: 'Register the library in projects.toml before building here.' });
        }
        return json(201, await project.buildTopic(map, version));
      }
      if ((registry || singleProject?.library?.sketches) && url.pathname === '/api/project/sketch') {
        if (request.method !== 'POST') return json(405, { code: 'METHOD_REFUSED', message: 'Method not supported.' });
        if (request.headers.origin !== requestOrigin || !canWrite(request)) {
          return json(403, { code: 'READ_ONLY', message: 'No permission to create a drawing.', outcome: 'rejected' });
        }
        const query = url.searchParams;
        if (query.size !== 2 || !query.has('project') || !query.has('name')) {
          return json(404, { code: 'PROJECT_ADDRESS_NOT_FOUND', message: 'Select a library and name for the drawing.' });
        }
        const { project } = await context();
        return json(201, sanitizeHostSnapshot(await project.create(query.get('name'), await jsonBody(request)), hasHostActionAccess(request)));
      }
      if (projectMode && ['/api/project', '/api/project/document', '/api/project/open'].includes(url.pathname)) {
        const catalogRequest = url.pathname === '/api/project';
        const openRequest = url.pathname === '/api/project/open';
        const map = url.searchParams.get('map');
        const refresh = catalogRequest && url.searchParams.get('refresh') === '1';
        if (url.searchParams.size !== (catalogRequest && !refresh ? 1 : 2) || !url.searchParams.has('project') || (!catalogRequest && !map)) {
          return json(404, { code: 'PROJECT_ADDRESS_NOT_FOUND', message: 'This address is not assigned to the viewer project.', outcome: 'rejected' });
        }
        const reading = request.method === 'GET' && !openRequest;
        if (!reading && (request.method !== 'POST' || catalogRequest)) {
          return json(405, { code: 'METHOD_REFUSED', message: 'Method not supported.', outcome: 'rejected' });
        }
        if (!reading && (request.headers.origin !== requestOrigin || !canWrite(request))) {
          return json(403, { code: 'READ_ONLY', message: 'No permission to write this document.', outcome: 'rejected' });
        }
        const { project, originals, name: projectName, registered } = await context();
        const saveRequest = !reading && !openRequest;
        if (url.searchParams.get('project') !== project.id || (!catalogRequest && !project.includes(map) && !(saveRequest && project.hasHeldWriter?.(map)))) {
          return json(404, { code: 'PROJECT_ADDRESS_NOT_FOUND', message: 'This address is not assigned to the viewer project.', outcome: 'rejected' });
        }
        const hostAccess = hasHostActionAccess(request);
        if (reading) {
          if (!catalogRequest) {
            return json(200, await describe(await project.read(map, canWrite(request)), originals, projectName, { includeHostActions: hostAccess }));
          }
          const operator = isWorkspaceOperator(request);
          const buildAvailable = Boolean(registered && operator && canWrite(request));
          const catalog = await project.catalog(refresh, { buildAvailable, includeOutputs: operator });
          const hostCaps = hostCapabilities(hostAccess);
          let libraryInfo;
          if (project.library) {
            const standaloneFlag = singleProject && !registry ? { standalone: true } : {};
            const { taskSources, inputMaps, path: libraryPath, ...library } = project.library;
            libraryInfo = { ...library, ...hostCaps, ...standaloneFlag,
              ...(hostAccess && { path: libraryPath }),
              ...(operator && { taskSources, inputMaps }),
            };
          }
          if (registry && libraryInfo) {
            libraryInfo.tab = registry.resolveTab(libraryInfo.name, { exact: true }) === project.id ? libraryInfo.name : null;
          }
          let workspaceInfo;
          if (catalog.workspace) {
            if (hostAccess) {
              workspaceInfo = { ...catalog.workspace, ...hostCaps, buildAvailable };
            } else {
              const { projectPath: _projectPath, ...publicWorkspace } = catalog.workspace;
              workspaceInfo = { ...publicWorkspace, ...hostCaps, shared: true };
            }
          }
          const { mainFreshness, ...baseCatalog } = catalog;
          let publicCatalog = baseCatalog;
          if (!hostAccess) {
            const hostPaths = [project.library?.path, catalog.workspace?.projectPath].filter(Boolean);
            publicCatalog = {
              ...baseCatalog,
              documents: baseCatalog.documents.map(doc => doc.diagnostic
                ? { ...doc, diagnostic: sanitizePublicDiagnostic(doc.diagnostic, hostPaths) }
                : doc),
              ...(Array.isArray(baseCatalog.diagnostics) && {
                diagnostics: baseCatalog.diagnostics.map(item => sanitizePublicDiagnostic(item, hostPaths)),
              }),
            };
          }
          return json(200, {
            ...publicCatalog,
            ...(operator && (registry || hasSingleOperatorSources) && mainFreshness && { mainFreshness }),
            ...(libraryInfo && { library: libraryInfo }),
            ...(workspaceInfo && { workspace: workspaceInfo }),
          });
        }
        return json(200, openRequest
          ? await describe(await project.open(map, request.headers['x-locus-build-version']), originals, projectName, { includeHostActions: hostAccess })
          : sanitizeHostSnapshot(await project.save(map, await saveInput(request)), hostAccess));
      }
      if (document && url.pathname === '/api/document') {
        const requested = url.searchParams.get('document');
        if ([...url.searchParams.keys()].length !== 1 || (requested !== document.path && requested !== previous?.path)) {
          return json(404, { code: 'DOCUMENT_NOT_FOUND', message: 'This file is not assigned to the viewer.', outcome: 'rejected' });
        }
        if (previous && requested === previous.path) {
          if (request.method !== 'GET') return json(403, { code: 'READ_ONLY', message: 'The previous version is read-only.', outcome: 'rejected' });
          const snapshot = await previous.read();
          if (!snapshot.loaded.scenes) throw new DocumentError('UNSUPPORTED_MAPPING_VERSION', 'The presentation of the previous version is not supported; only a limited mapping is available.');
          return json(200, { path: previous.path, revision: previousRevision, readOnly: true, bundle: snapshot.loaded.bundle });
        }
        if (request.method === 'GET') {
          return json(200, await describe(
            await withComparison(await document.read(), requestOrigin),
            singleOriginals,
            singleProjectName,
            { includeHostActions: hasHostActionAccess(request) },
          ));
        }
        if (request.method !== 'POST') return json(405, { code: 'METHOD_REFUSED', message: 'Method not supported.', outcome: 'rejected' });
        if (request.headers.origin !== requestOrigin || !canWrite(request)) {
          return json(403, { code: 'READ_ONLY', message: 'No permission to write this document.', outcome: 'rejected' });
        }
        const confirmed = await document.save(await saveInput(request));
        return json(200, await withComparison(confirmed, requestOrigin));
      }
      if (!['GET', 'HEAD'].includes(request.method)) return json(405, { code: 'METHOD_REFUSED', message: 'Method not supported.' });
      const validRouteId = value => typeof value === 'string' && value.length <= 128
        && /^[A-Za-z0-9][A-Za-z0-9._:-]*$/u.test(value) && !isReservedKey(value);
      const preservedDeepLinkRoute = (requestedMap, requestedView, requestedNode) => {
        if (!validProjectRouteMap(requestedMap)) return null;
        if (requestedView !== null && !validRouteId(requestedView)) return null;
        if (requestedNode !== null && !validRouteId(requestedNode)) return null;
        return {
          map: requestedMap,
          ...(requestedView && { view: requestedView }),
          ...(requestedNode && { node: requestedNode }),
        };
      };
      const resolveDeepLinkRoute = async (project, requestedMap, requestedView, requestedNode) => {
        const fallback = preservedDeepLinkRoute(requestedMap, requestedView, requestedNode);
        if (!fallback) return null;
        try {
          const refreshedInitial = !project.includes(requestedMap) || requestedView === 'unbuilt';
          let catalog = await project.catalog(refreshedInitial);
          let member = catalog.documents.find(doc => doc.id === requestedMap);
          if (!refreshedInitial && (!member || member.status === 'unavailable')) {
            catalog = await project.catalog(true);
            member = catalog.documents.find(doc => doc.id === requestedMap);
          }
          if (member?.views?.length) {
            const view = requestedView ?? member.views[0].id;
            if (member.views.some(item => item.id === view)) {
              return { map: requestedMap, view, ...(requestedNode && { node: requestedNode }) };
            }
            if (view === 'unbuilt' && !requestedNode) {
              return { map: requestedMap, view: member.views[0].id };
            }
          } else if (member?.status === 'unbuilt' && !requestedNode && (!requestedView || requestedView === 'unbuilt')) {
            return { map: requestedMap, view: 'unbuilt' };
          }
        } catch { /* Preserve the validated requested address so the viewer reports unavailability visibly. */ }
        return fallback;
      };
      if (registry && url.pathname === '/' && url.search !== '') {
        const keys = [...url.searchParams.keys()];
        const hasSelector = keys.includes('cwd') || keys.includes('tab');
        const allowedKeys = new Set(['cwd', 'tab', 'map', 'view', 'node']);
        const exact = url.searchParams.get('exact') === '1' && keys.includes('tab') && !keys.includes('cwd');
        if (exact) allowedKeys.add('exact');
        const validSelector = hasSelector && keys.every(key => allowedKeys.has(key) && url.searchParams.getAll(key).length === 1);
        if (validSelector) {
          const explicitTab = url.searchParams.has('tab');
          const matchedTabId = explicitTab ? registry.resolveTab?.(url.searchParams.get('tab'), { exact }) : null;
          if (!explicitTab || matchedTabId) {
            const targetId = matchedTabId ?? await registry.resolveEntry({ cwd: url.searchParams.get('cwd'), tab: url.searchParams.get('tab') });
            let route;
            if (keys.some(key => ['map', 'view', 'node'].includes(key))) {
              try {
                const { project } = await registry.get(targetId);
                route = await resolveDeepLinkRoute(
                  project,
                  url.searchParams.get('map'),
                  url.searchParams.get('view'),
                  url.searchParams.get('node'),
                );
              } catch {
                route = preservedDeepLinkRoute(
                  url.searchParams.get('map'),
                  url.searchParams.get('view'),
                  url.searchParams.get('node'),
                );
              }
            }
            response.writeHead(302, { Location: readOnlyProjectLocation(targetId, route) });
            response.end();
            return;
          }
          // Explicit unmatched `tab`: fall through to serve index.html (200) without redirecting
          // to another project or leaking any operator/write credentials.
        }
      }
      if (singleProject && url.pathname === '/' && url.search !== '') {
        const keys = [...url.searchParams.keys()];
        const allowedKeys = new Set(['map', 'view', 'node']);
        const validDirectRoute = keys.length > 0 && keys.every(key => allowedKeys.has(key) && url.searchParams.getAll(key).length === 1);
        if (validDirectRoute) {
          const route = await resolveDeepLinkRoute(
            singleProject,
            url.searchParams.get('map'),
            url.searchParams.get('view'),
            url.searchParams.get('node'),
          );
          response.writeHead(302, { Location: readOnlyProjectLocation(singleProject.id, route) });
          response.end();
          return;
        }
      }
      const asset = assets.get(url.pathname);
      if (!asset && url.pathname === '/favicon.ico') {
        response.writeHead(204);
        response.end();
        return;
      }
      if (!asset) return json(404, { code: 'NOT_FOUND', message: 'The asset is not assigned to the viewer.' });
      const headers = { 'Content-Type': asset.type, 'Content-Length': asset.bytes.length };
      if (asset.type.startsWith('text/html')) {
        headers['Content-Security-Policy'] = htmlHandler
          ? `frame-src ${requestOrigin}${ORIGINAL_HTML_FRAME_PREFIX}/;`
          : "frame-src 'none';";
      }
      response.writeHead(200, headers);
      response.end(request.method === 'HEAD' ? undefined : asset.bytes);
    } catch (error) {
      const problem = (singleProject || registry) ? projectDiagnostic(error) : { code: error.code ?? 'DOCUMENT_ERROR', message: error.message };
      const status = {
        BUILD_IN_PROGRESS: 409, TOPIC_NOT_BUILDABLE: 409, BUILD_UNCONFIRMED: 409, BUILD_FAILED: 422,
        BODY_LIMIT: 413, CONTENT_TYPE: 415, DOCUMENT_CHANGED: 409, NAME_CONFLICT: 409, SKETCH_CREATE_UNCONFIRMED: 409,
        ...((singleProject || registry) && { DOCUMENT_MISSING: 404, PROJECT_UNAVAILABLE: 409, PROJECT_ADDRESS_NOT_FOUND: 404, READ_ONLY: 403 }),
      };
      json(status[problem.code] ?? 400, { ...problem, outcome: error.outcome ?? 'rejected' });
    }
  });
  const sockets = new Set();
  let closing;
  let serverClosed = false;
  server.on('connection', socket => {
    if (closing) { socket.destroy(); return; }
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
  });
  server.requestTimeout = 30000;
  server.headersTimeout = 10000;
  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, '127.0.0.1', resolve);
    });
    boundPort = server.address().port;
    origin = `http://127.0.0.1:${boundPort}`;
    allowedHosts = new Set([`127.0.0.1:${boundPort}`, `localhost:${boundPort}`]);
  } catch (error) {
    if (server.listening) await new Promise(resolve => server.close(() => resolve()));
    await document?.close(); await previous?.close(); await singleProject?.close(); await registry?.close();
    throw error;
  }
  if (registry && typeof process.getuid === 'function') {
    // A host without a private socket can still use the original launch address.
    closeResume = await serveWorkspaceResume(boundPort, registry, discovery).catch(() => null);
  }
  const launch = new URL('/', origin);
  if (registry) launch.searchParams.set('project', registry.entry);
  else if (singleProject) launch.search = new URLSearchParams({ project: singleProject.id, ...singleProject.entry });
  else launch.search = 'document=' + encodeURIComponent(document.path);
  const fragment = new URLSearchParams();
  if (!readOnly) fragment.set('write', capability);
  if (discovery) fragment.set('workspace', discovery);
  launch.hash = fragment.toString();
  const url = launch.href;
  const destroyConnections = () => {
    server.closeAllConnections?.();
    for (const socket of sockets) socket.destroy();
  };
  return {
    url,
    htmlPort: htmlHandler ? boundPort : null,
    documentPath: document?.path,
    previousDocumentPath: previous?.path,
    close: ({ force = false } = {}) => {
      if (!closing) {
        closing = (async () => {
          const closed = new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
          server.closeIdleConnections?.();
          for (const socket of sockets) if (socket.bytesRead === 0 && !socket._httpMessage) socket.destroy();
          if (force) destroyConnections();
          try { await Promise.all([closed, closeResume?.()]); }
          finally {
            serverClosed = true;
            if (registry) await registry.close();
            else if (singleProject) await singleProject.close();
            else try { await document.close(); } finally { await previous?.close(); }
          }
        })();
      } else if (force && !serverClosed) {
        destroyConnections();
      }
      return closing;
    },
  };
}
