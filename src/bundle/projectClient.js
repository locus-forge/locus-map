import { isPortablePath, isReservedKey } from '../contract/safety.js';
import { loadSketch, isSketchPath, sketchNameError, sketchTopicPath, sketchView } from './sketch.js';
import { canonicalJson } from './safety.js';
import { confirmDocumentSave, editorHeaders, failure, originalMarkdownReader, originalMaterialOpener, originalSourceOpener, validRevision } from './localDocumentClient.js';

const validId = value => typeof value === 'string' && value.length <= 128
  && /^[A-Za-z0-9][A-Za-z0-9._:-]*$/u.test(value) && !isReservedKey(value);
// File observations are opaque HTTP header values. A timestamp can predate the Unix epoch.
const validBuildVersion = value => typeof value === 'string' && /^[!-~]{1,128}$/u.test(value);
const validPath = path => isPortablePath(path) && path.endsWith('.locus-map.json');
export const validProjectMapId = value => validId(value) || validPath(value);
export const validProjectDocumentId = value => validProjectMapId(value) || isSketchPath(value);
// A URL can name a folder for the missing-page chooser. It is never a document binding.
export const validProjectRouteMap = value => validProjectDocumentId(value)
  || (typeof value === 'string' && !isReservedKey(value) && isPortablePath(value.replace(/\/$/u, '')));
const validAddress = (address, mapId = validProjectMapId) => mapId(address?.map) && validId(address?.view) && (address.node === undefined || validId(address.node));
const invalid = () => failure('INVALID_RESPONSE', 'Could not confirm the project viewer response.');

/** The launch capability is captured in memory; the viewer owns browser history. */
export function createProjectClient({ url, fetcher = globalThis.fetch }) {
  const address = new URL(url);
  const [id, ...otherIds] = address.searchParams.getAll('project');
  if (!validId(id) || otherIds.length) throw failure('INVALID_PROJECT', 'The address does not specify one project.', 'rejected');
  const hashParams = new URLSearchParams(address.hash.slice(1));
  const [token, ...otherTokens] = hashParams.getAll('write');
  const capability = otherTokens.length ? null : token;
  const [workspaceToken, ...otherWorkspaceTokens] = hashParams.getAll('workspace');
  const workspaceCapability = otherWorkspaceTokens.length ? null : workspaceToken;
  const bindings = new Map();
  let catalogRequest = 0;
  const endpoint = (suffix = '', map, extra) => {
    const search = new URLSearchParams({ project: id });
    if (map !== undefined) search.set('map', map);
    if (extra) for (const [key, value] of Object.entries(extra)) if (value !== undefined) search.set(key, value);
    return `${address.origin}/api/project${suffix}?${search}`;
  };
  const request = (url, options) => fetcher(url, { cache: 'no-store', redirect: 'error', ...options });
  const auth = capability ? { 'X-Locus-Write': capability } : {};
  const workspaceAuth = workspaceCapability ? { 'X-Locus-Workspace': workspaceCapability } : {};

  async function readResponse(response, write = false) {
    const body = await response.json();
    if (!response.ok) throw failure(body.code ?? 'OPEN_FAILED', body.message ?? 'Could not read the project document.',
      body.outcome === 'unknown' || (write && body.outcome !== 'rejected') ? 'unknown' : 'rejected');
    return body;
  }

  const lockRoles = new Set(['writer', 'viewer', 'build', 'task-build', 'sketch-create']);
  const isoTimestamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/u;
  const sanitizeReadOnlyReason = (reason, readOnly) => {
    if (reason === undefined) return undefined;
    if (!readOnly) throw invalid();
    if (typeof reason === 'string' && reason.trim()) return { message: reason };
    if (!reason || typeof reason !== 'object' || Array.isArray(reason)
      || typeof reason.code !== 'string' || !reason.code.trim()
      || typeof reason.message !== 'string' || !reason.message.trim()) throw invalid();
    let lock;
    if (reason.lock && typeof reason.lock === 'object' && !Array.isArray(reason.lock)) {
      const pid = Number.isInteger(reason.lock.pid) && reason.lock.pid > 0 && reason.lock.pid <= 0x7fffffff ? reason.lock.pid : undefined;
      const role = lockRoles.has(reason.lock.role) ? reason.lock.role : undefined;
      const createdAt = typeof reason.lock.createdAt === 'string' && isoTimestamp.test(reason.lock.createdAt)
        && Number.isFinite(Date.parse(reason.lock.createdAt)) ? reason.lock.createdAt : undefined;
      const stale = typeof reason.lock.stale === 'boolean' ? reason.lock.stale : undefined;
      if (pid !== undefined || role !== undefined || createdAt !== undefined || stale !== undefined) {
        lock = { ...(pid !== undefined && { pid }), ...(role !== undefined && { role }),
          ...(createdAt !== undefined && { createdAt }), ...(stale !== undefined && { stale }) };
      }
    }
    return { code: reason.code, message: reason.message, ...(lock && { lock }) };
  };

  const validateSketch = (value, map, { requireReadOnly = false } = {}) => {
    if (value?.project !== id || value.map !== map || !isSketchPath(map) || value.relativePath !== map
      || value.kind !== 'sketch' || !validRevision(value.revision) || typeof value.readOnly !== 'boolean'
      || ((requireReadOnly || !capability) && value.readOnly !== true)) throw invalid();
    const readOnlyReason = sanitizeReadOnlyReason(value.readOnlyReason, value.readOnly);
    try {
      return {
        ...value,
        ...(readOnlyReason !== undefined ? { readOnlyReason } : {}),
        path: map,
        bundle: loadSketch(canonicalJson(value.bundle)),
      };
    } catch { throw invalid(); }
  };

  function validateResponse(value, map, bound, { requireReadOnly = false } = {}) {
    const modelId = value?.bundle?.model?.id;
    if (value?.kind === 'sketch' || value?.project !== id || value.map !== map || !validPath(value.relativePath)
      || (bound?.path && value.relativePath !== bound.path) || !validRevision(value.revision)
      || typeof value.readOnly !== 'boolean' || ((requireReadOnly || !capability) && value.readOnly !== true)
      || !validId(modelId) || (bound?.modelId && modelId !== bound.modelId)) throw invalid();
    const readOnlyReason = sanitizeReadOnlyReason(value.readOnlyReason, value.readOnly);
    return { ...value, ...(readOnlyReason !== undefined ? { readOnlyReason } : {}), path: value.relativePath };
  }

  const unconfirmedCreate = () => failure('SKETCH_CREATE_UNCONFIRMED',
    'The drawing may have been created. Check the saved drawing before retrying. Your edits are still open.');
  async function readSketch(map) {
    return validateSketch(await readResponse(await request(capability ? endpoint('/open', map) : endpoint('/document', map),
      capability
        ? { method: 'POST', headers: { ...auth, ...workspaceAuth } }
        : (workspaceCapability ? { headers: workspaceAuth } : undefined))), map);
  }

  return {
    id, canWrite: Boolean(capability), workspaceCredential: workspaceCapability,
    async readCatalog({ refresh = false, signal } = {}) {
      const current = ++catalogRequest;
      const catalog = await readResponse(await request(endpoint() + (refresh ? '&refresh=1' : ''), {
        ...(workspaceCapability && { headers: { ...workspaceAuth, ...auth } }),
        signal,
      }));
      signal?.throwIfAborted();
      const library = catalog?.library;
      if (catalog?.project !== id || !(validAddress(catalog.entry, library?.sketches === true ? validProjectDocumentId : validProjectMapId)
        || (library && catalog.entry === null))
        || !Array.isArray(catalog.documents) || !Array.isArray(catalog.links)
        || (library !== undefined && (typeof library?.name !== 'string' || typeof library.zedAvailable !== 'boolean'))) throw invalid();
      const documents = new Map();
      for (const item of catalog.documents) {
        const sketch = library?.sketches === true && item?.kind === 'sketch';
        const validMemberPath = sketch ? isSketchPath : validPath;
        const mapIdValid = library ? validMemberPath(item?.id) && item.id === item.relativePath : validId(item?.id);
        const modelIdValid = sketch ? item?.modelId === undefined
          : validId(item?.modelId) || (library && ['unavailable', 'unbuilt'].includes(item?.status) && item.modelId === undefined);
        if (sketch && Array.isArray(item?.views) && (item.views.length > 1 || item.views.some(view => view?.id !== sketchView))) throw invalid();
        if (!mapIdValid || !modelIdValid || documents.has(item.id)
          || (item.relativePath !== undefined && !validMemberPath(item.relativePath))
          || (item.sourcePath !== undefined && !isPortablePath(item.sourcePath))
          || typeof item.title !== 'string' || !['available', 'unavailable', 'unbuilt'].includes(item.status)
          || !Array.isArray(item.views) || item.views.some(view => !validId(view?.id) || typeof view.title !== 'string'
            || typeof view.family !== 'string' || !Number.isInteger(view.depth) || view.depth < 0)) throw invalid();
        if (item.buildVersion !== undefined && (!capability || !workspaceCapability || catalog.workspace?.buildAvailable !== true
          || !item.sourcePath || item.status !== 'unbuilt' || !validBuildVersion(item.buildVersion))) throw invalid();
        if (item.existingOutputs !== undefined && (!workspaceCapability || !Array.isArray(item.existingOutputs)
          || item.existingOutputs.some(file => !isPortablePath(file)))) throw invalid();
        const bound = bindings.get(item.id);
        if (bound && ((!library && bound.modelId && bound.modelId !== item.modelId)
          || (bound.path && item.relativePath && bound.path !== item.relativePath))) throw invalid();
        documents.set(item.id, { modelId: item.modelId, buildVersion: item.buildVersion, generator: item.diagnostic?.code === 'TOPIC_GENERATOR',
          path: item.relativePath ?? bound?.path, kind: sketch ? 'sketch' : 'map' });
      }
      const validLinkTarget = to => validAddress(
        to,
        library?.sketches === true && to?.node === undefined ? validProjectDocumentId : validProjectMapId,
      );
      if (catalog.links.some(link => !validAddress(link?.from) || !validId(link.from.trigger) || !validLinkTarget(link.to)
        || (link.inferred !== undefined && typeof link.inferred !== 'boolean')
        || [link.sourceNodeLabel, link.targetNodeLabel].some(label => label !== undefined && typeof label !== 'string'))) throw invalid();
      if (catalog.mainFreshness !== undefined) {
        const mf = catalog.mainFreshness;
        const stringArray = value => value === undefined || (Array.isArray(value) && value.every(item => typeof item === 'string'));
        if (!mf || typeof mf !== 'object' || Array.isArray(mf)
          || !['unchanged', 'unchanged-since-open', 'unchanged-since-build', 'project-changed', 'unknown'].includes(mf.status)
          || (mf.sinceBuild !== undefined && typeof mf.sinceBuild !== 'boolean')
          || (mf.command !== undefined && typeof mf.command !== 'string')
          || !stringArray(mf.added) || !stringArray(mf.removed) || !stringArray(mf.changed)) throw invalid();
      }
      if (current === catalogRequest) {
        bindings.clear();
        for (const [map, binding] of documents) bindings.set(map, binding);
      }
      return catalog;
    },
    async previewDocument(map, { signal } = {}) {
      if (!validProjectDocumentId(map)) throw invalid();
      const bound = bindings.get(map);
      const value = await readResponse(await request(endpoint('/document', map), {
        method: 'GET',
        ...(workspaceCapability && { headers: workspaceAuth }),
        ...(signal && { signal }),
      }));
      const sketch = bound?.kind ? bound.kind === 'sketch' : value?.kind === 'sketch';
      return sketch ? validateSketch(value, map, { requireReadOnly: true })
        : validateResponse(value, map, bound, { requireReadOnly: true });
    },
    async buildTopic(map, version = bindings.get(map)?.buildVersion) {
      if (!version || version !== bindings.get(map)?.buildVersion) {
        throw failure('TOPIC_NOT_BUILDABLE', 'Refresh the library and select a supported unbuilt topic.', 'rejected');
      }
      const generator = bindings.get(map).generator;
      const response = await request(endpoint('/build', map), {
        method: 'POST',
        headers: { ...workspaceAuth, ...auth, 'X-Locus-Action': 'build-topic', 'X-Locus-Source-Version': version },
      });
      const result = await readResponse(response);
      if (response.status !== 201 || result?.project !== id || result.map !== map || typeof result.warning !== 'boolean') throw invalid();
      if (generator) {
        if (result.kind !== 'script' || result.version !== version || result.view !== undefined) throw invalid();
      } else if (result.kind !== undefined || !validId(result.view) || !validBuildVersion(result.version)) throw invalid();
      return result;
    },
    async openInEditor(map, target, editor = 'zed') {
      const response = await readResponse(await request(endpoint('/editor', map, target && target !== 'document' ? { target } : undefined), {
        method: 'POST', headers: { ...workspaceAuth, ...editorHeaders(editor) },
      }));
      if (response?.opened !== true) throw invalid();
    },
    async revealInFileManager(map, target) {
      const response = await readResponse(await request(endpoint('/reveal', map, target && target !== 'document' ? { target } : undefined), {
        method: 'POST', headers: { ...workspaceAuth, 'X-Locus-Action': 'open-in-file-manager' },
      }));
      if (response?.opened !== true) throw invalid();
    },
    async createSketch(name, text) {
      const map = sketchTopicPath(name);
      if (!map) throw failure('INVALID_DOCUMENT', sketchNameError, 'rejected');
      const expected = canonicalJson(JSON.parse(text));
      const url = endpoint('/sketch') + '&' + new URLSearchParams({ name });
      try {
        const response = await request(url, { method: 'POST', headers: { ...auth, ...workspaceAuth, 'Content-Type': 'application/json' }, body: text });
        const result = await readResponse(response, true);
        const confirmed = validateSketch(result, map);
        if (response.status !== 201 || confirmed.readOnly || confirmed.outcome !== 'confirmed'
          || canonicalJson(confirmed.bundle) !== expected) throw invalid();
        return confirmed;
      } catch (error) {
        if (error.outcome === 'rejected') throw error;
        throw unconfirmedCreate();
      }
    },
    async recoverSketch(name, text) {
      const map = sketchTopicPath(name);
      if (!map) throw failure('INVALID_DOCUMENT', sketchNameError, 'rejected');
      try {
        await this.readCatalog({ refresh: true });
        const actual = await readSketch(map);
        if (actual.readOnly || canonicalJson(actual.bundle) !== canonicalJson(JSON.parse(text))) throw invalid();
        return actual;
      } catch {
        throw failure('SKETCH_CREATE_UNCONFIRMED',
          'A writable drawing with the same contents could not be confirmed. Your edits are still open.');
      }
    },
    sketch(map) {
      if (!isSketchPath(map)) throw invalid();
      const documentEndpoint = endpoint('/document', map);
      return {
        read: () => readSketch(map),
        save: ({ revision, text }) => confirmDocumentSave({
          text, read: () => readSketch(map), validateResponse: value => validateSketch(value, map),
          send: () => request(documentEndpoint, { method: 'POST', headers: {
            ...auth, ...workspaceAuth, 'Content-Type': 'application/json', 'X-Locus-Revision': revision,
          }, body: text }),
        }),
      };
    },
    document(map) {
      if (!validProjectMapId(map)) throw failure('INVALID_PROJECT', 'The address does not specify a valid project document ID.', 'rejected');
      const documentEndpoint = endpoint('/document', map);
      const registered = bindings.get(map);
      let bound = registered;
      async function readWith(options, url = documentEndpoint) {
        const result = validateResponse(await readResponse(await request(url, options)), map, bound);
        bound = { modelId: result.bundle.model.id, path: result.path, kind: 'map' };
        if (bindings.get(map) === registered) bindings.set(map, bound);
        return result;
      }
      return {
        readOriginalMarkdown: originalMarkdownReader(documentEndpoint, fetcher, workspaceAuth),
        openOriginal: originalMaterialOpener(documentEndpoint, fetcher, { headers: workspaceAuth }),
        revealOriginal: originalMaterialOpener(documentEndpoint, fetcher, {
          action: 'open-in-file-manager',
          errorMessage: 'Could not open the file folder in the file manager.',
          headers: workspaceAuth,
        }),
        openSourceFile: originalSourceOpener(documentEndpoint, fetcher, { headers: workspaceAuth }),
        revealSourceFile: originalSourceOpener(documentEndpoint, fetcher, {
          action: 'open-in-file-manager',
          errorMessage: 'Could not open the source file folder in the file manager.',
          headers: workspaceAuth,
        }),
        read: options => capability
          ? readWith({ method: 'POST', headers: {
            ...auth, ...workspaceAuth, ...(options?.builtVersion && { 'X-Locus-Build-Version': options.builtVersion }),
          } }, endpoint('/open', map))
          : readWith(workspaceCapability ? { headers: workspaceAuth } : undefined),
        save({ revision, text }) {
          return confirmDocumentSave({
            text, validateResponse: value => validateResponse(value, map, bound),
            read: () => readWith({ headers: { ...auth, ...workspaceAuth } }),
            send: () => request(documentEndpoint, { method: 'POST', headers: {
              ...auth, ...workspaceAuth, 'Content-Type': 'application/json', 'X-Locus-Revision': revision,
            }, body: text }),
          });
        },
      };
    },
  };
}
