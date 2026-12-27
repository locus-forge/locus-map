import { canonicalJson } from './safety.js';

export function failure(code, message, outcome = 'unknown') {
  return Object.assign(new Error(message), { code, outcome });
}

// This token is returned in an HTTP header.
export const validRevision = value => typeof value === 'string' && /^[\x21-\x7e]{1,64}$/u.test(value);

export async function confirmDocumentSave({ text, send, read, validateResponse }) {
  const desired = canonicalJson(JSON.parse(text));
  try {
    const response = await send();
    const body = await response.json();
    if (!response.ok) throw failure(body.code ?? 'SAVE_FAILED', body.message ?? 'Write not confirmed.', body.outcome === 'rejected' ? 'rejected' : 'unknown');
    const confirmed = validateResponse(body);
    if (body.outcome !== 'confirmed' || confirmed.readOnly !== false
      || canonicalJson(confirmed.bundle) !== desired) throw failure('SAVE_UNCONFIRMED', 'The response does not confirm the sent snapshot.');
    return confirmed;
  } catch (error) {
    if (error.outcome === 'rejected') throw error;
    // After a possible effect, only a read is performed. Repeating the POST could overwrite a newer edit.
    let actual;
    try { actual = await read(); }
    catch (readError) {
      const unconfirmed = failure('SAVE_UNCONFIRMED', 'The write outcome is unknown. Edits are preserved in the window; reopen the file to reconcile.');
      unconfirmed.cause = readError ?? error;
      throw unconfirmed;
    }
    if (actual.readOnly !== false) throw failure('SAVE_UNCONFIRMED', 'Write permission changed. Edits are preserved in the window; reopen the file to reconcile.');
    if (canonicalJson(actual.bundle) !== desired) throw failure('SAVE_CONFLICT', 'The file content differs from the sent snapshot. Edits are preserved in the window; open the file again.');
    return { ...actual, outcome: 'confirmed', reconciled: true };
  }
}

export function editorHeaders(id) {
  return { 'X-Locus-Action': 'open-in-editor', 'X-Locus-Editor': id };
}

async function openHostFile(url, fetcher, headers, action, editor, errorMessage) {
  const request = action === 'open-in-editor' ? editorHeaders(editor) : { 'X-Locus-Action': action };
  const response = await fetcher(url.href, {
    method: 'POST', redirect: 'error', headers: { ...headers, ...request },
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || result?.opened !== true) {
    throw Object.assign(new Error(result?.message || errorMessage), {
      ...(result?.code ? { code: result.code } : {}),
      status: response.status,
    });
  }
}

export function originalMaterialOpener(documentEndpoint, fetcher, { action = 'open-in-editor', errorMessage = 'Could not open the original in the editor.', headers = {} } = {}) {
  return async (id, sourcePath, line, editor = 'zed') => {
    const url = new URL(documentEndpoint);
    url.pathname = '/api/original';
    url.searchParams.set('file', id);
    url.searchParams.set('source', sourcePath);
    if (line !== undefined && action === 'open-in-editor') {
      if (!Number.isSafeInteger(line) || line < 1) throw new Error('Invalid Markdown line.');
      url.searchParams.set('line', String(line));
    }
    return openHostFile(url, fetcher, headers, action, editor, errorMessage);
  };
}

export function originalMarkdownReader(documentEndpoint, fetcher, headers) {
  return async (id, sourcePath, signal) => {
    const url = new URL(documentEndpoint);
    url.pathname = '/api/original/markdown';
    url.searchParams.set('file', id);
    url.searchParams.set('source', sourcePath);
    const response = await fetcher(url.href, { cache: 'no-store', redirect: 'error', headers, signal });
    const result = await response.json().catch(() => null);
    if (!response.ok || typeof result?.text !== 'string') {
      throw Object.assign(new Error(typeof result?.message === 'string' ? result.message : 'Could not read the original Markdown.'), {
        ...(result?.code ? { code: result.code } : {}),
        status: response.status,
      });
    }
    return result.text;
  };
}

export function originalSourceOpener(documentEndpoint, fetcher, { action = 'open-in-editor', errorMessage = 'Could not open the source file.', headers = {} } = {}) {
  return async (sourcePath, editor = 'zed') => {
    const url = new URL(documentEndpoint);
    url.pathname = '/api/original/source';
    url.searchParams.set('source', sourcePath);
    return openHostFile(url, fetcher, headers, action, editor, errorMessage);
  };
}

const isAbsoluteDocumentPath = value => typeof value === 'string' && value.length > 0 && !value.includes('\0')
  && (value.startsWith('/') || /^[A-Za-z]:[\\/]/u.test(value) || /^\\\\[^\\/?*<>|"]+[\\/][^\\/?*<>|"]+/u.test(value));

/** The binding lives only in the viewer client, not in the portable document. */
export function createLocalDocumentClient({ url, fetcher = globalThis.fetch }) {
  const address = new URL(url);
  const documentPath = address.searchParams.get('document');
  if (!isAbsoluteDocumentPath(documentPath) || address.searchParams.getAll('document').length !== 1) {
    throw failure('INVALID_PATH', 'The address does not specify a single absolute document path.', 'rejected');
  }
  const [viewId, ...otherViews] = address.searchParams.getAll('view');
  if (otherViews.length || viewId === '') throw failure('INVALID_VIEW', 'The address must identify one saved view.', 'rejected');
  const hashParams = new URLSearchParams(address.hash.slice(1));
  const [writeToken, ...otherWriteTokens] = hashParams.getAll('write');
  const capability = otherWriteTokens.length ? null : writeToken;
  const [workspaceToken, ...otherWorkspaceTokens] = hashParams.getAll('workspace');
  const workspaceCapability = otherWorkspaceTokens.length ? null : workspaceToken;
  const workspaceAuth = workspaceCapability ? { 'X-Locus-Workspace': workspaceCapability } : {};
  const endpoint = `${address.origin}/api/document?document=${encodeURIComponent(documentPath)}`;
  function comparisonMetadata(value) {
    const unavailable = () => ({ status: 'unavailable', scope: 'saved-documents',
      code: 'INVALID_COMPARISON', message: 'Comparison unavailable: the response does not confirm its format.' });
    // A corrupted comparison does not invalidate a usable write confirmation.
    if (!value || value.scope !== 'saved-documents' || !['available', 'unavailable'].includes(value.status)
      || !isAbsoluteDocumentPath(value.previous?.path)) return unavailable();
    if (value.previous.url !== null) {
      try {
        const previous = new URL(value.previous.url);
        if (previous.origin !== address.origin || previous.hash || previous.pathname !== '/'
          || [...previous.searchParams.keys()].length !== 1 || previous.searchParams.get('document') !== value.previous.path) return unavailable();
      } catch { return unavailable(); }
    }
    if (value.status === 'available') {
      const report = value.report;
      const fieldRows = rows => Array.isArray(rows) && rows.every(row => row && typeof row.field === 'string');
      const changeRows = row => row && Array.isArray(row.added) && row.added.every(id => typeof id === 'string')
        && Array.isArray(row.removed) && row.removed.every(id => typeof id === 'string')
        && Array.isArray(row.changed) && row.changed.every(value => value && typeof value.id === 'string' && fieldRows(value.fields));
      const collections = [report?.semantic?.model?.nodes, report?.semantic?.model?.edges,
        report?.semantic?.chain?.views, report?.semantic?.chain?.links, report?.semantic?.assets];
      if (report?.schemaVersion !== 1 || report.kind !== 'map-regeneration-comparison'
        || report.scope !== 'saved-documents' || report.origin !== 'unknown' || report.automaticTransfer !== false
        || typeof report.semantic?.equal !== 'boolean' || !['compared', 'unverified'].includes(report.presentation?.status)
        || collections.some(row => !changeRows(row)) || !fieldRows(report.semantic.model.fields) || !fieldRows(report.semantic.model.catalogueOrder)
        || !fieldRows(report.semantic.chain.fields) || !report.untransferred || !Array.isArray(report.untransferred.viewIds)
        || (report.untransferred.elements !== null && (!Array.isArray(report.untransferred.elements) || report.untransferred.elements.some(row => !row || typeof row.viewId !== 'string' || !Array.isArray(row.elementIds) || !Array.isArray(row.unmappedElementIds))))
        || (report.presentation.status === 'compared' && (!changeRows(report.presentation.views)
          || typeof report.presentation.equal !== 'boolean' || report.presentation.views.changed.some(row => !fieldRows(row.layout) || !changeRows(row.elements))))) return unavailable();
    }
    return value;
  }
  function validateResponse(value) {
    if (!value || value.path !== documentPath || !validRevision(value.revision)
      || typeof value.readOnly !== 'boolean' || !value.bundle) throw failure('INVALID_RESPONSE', 'Could not confirm the file viewer response.');
    return value.comparison === undefined ? value : { ...value, comparison: comparisonMetadata(value.comparison) };
  }
  async function read() {
    const response = await fetcher(endpoint, {
      cache: 'no-store',
      ...(workspaceCapability && { headers: workspaceAuth }),
    });
    const body = await response.json();
    if (!response.ok) throw failure(body.code ?? 'OPEN_FAILED', body.message ?? 'Could not read the document.', 'rejected');
    return validateResponse(body);
  }
  return {
    path: documentPath,
    workspaceCredential: workspaceCapability,
    readOriginalMarkdown: originalMarkdownReader(endpoint, fetcher, workspaceAuth),
    openOriginal: originalMaterialOpener(endpoint, fetcher, { headers: workspaceAuth }),
    revealOriginal: originalMaterialOpener(endpoint, fetcher, {
      action: 'open-in-file-manager',
      errorMessage: 'Could not open the file folder in the file manager.',
      headers: workspaceAuth,
    }),
    openSourceFile: originalSourceOpener(endpoint, fetcher, { headers: workspaceAuth }),
    revealSourceFile: originalSourceOpener(endpoint, fetcher, {
      action: 'open-in-file-manager',
      errorMessage: 'Could not open the source file folder in the file manager.',
      headers: workspaceAuth,
    }),
    viewId,
    canWrite: Boolean(capability),
    read,
    save({ revision, text }) {
      return confirmDocumentSave({
        text, read, validateResponse,
        send: () => fetcher(endpoint, {
          method: 'POST', headers: {
            ...workspaceAuth, 'Content-Type': 'application/json', 'X-Locus-Revision': revision, 'X-Locus-Write': capability ?? '',
          }, body: text,
        }),
      });
    },
  };
}
