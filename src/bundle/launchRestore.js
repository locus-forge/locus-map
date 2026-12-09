import { createProjectClient } from './projectClient.js';
import { createLocalDocumentClient } from './localDocumentClient.js';

export function resolveLaunchState({
  href,
  historyState = null,
  navigationType = 'navigate',
  fetcher = globalThis.fetch,
}) {
  const address = new URL(href);
  const parameters = address.searchParams;
  const fragment = new URLSearchParams(address.hash.slice(1));
  const restored = navigationType === 'reload' || navigationType === 'back_forward';
  const [workspaceFromHash, ...otherHashWorkspaces] = fragment.getAll('workspace');
  const hashWorkspace = otherHashWorkspaces.length ? null : workspaceFromHash;
  const restoredWorkspace = hashWorkspace
    ?? (restored && typeof historyState?.locusMapVisit?.workspace === 'string' && historyState.locusMapVisit.workspace
      ? historyState.locusMapVisit.workspace
      : null);

  let documentClient;
  let projectClient;
  let initialError;
  let workspace;

  const withWorkspaceHash = target => {
    const next = new URL(target.href);
    const hash = new URLSearchParams(next.hash.slice(1));
    if (restoredWorkspace && !hash.has('workspace')) {
      hash.set('workspace', restoredWorkspace);
      next.hash = hash.toString();
    }
    return next;
  };

  try {
    if (parameters.has('example')) throw new Error('Demo addresses have been removed. Open a saved result file.');
    if (parameters.has('project')) {
      if (parameters.has('document')) throw new Error('Open a project or an individual document.');
      projectClient = createProjectClient({ url: withWorkspaceHash(address).href, fetcher });
    } else if (parameters.has('document')) {
      documentClient = createLocalDocumentClient({ url: withWorkspaceHash(address).href, fetcher });
    } else if (!address.search && historyState?.locusMapVisit?.project) {
      // A detached import has no portable URL. Keep its public project history and restored operator credential usable on reload.
      const publicAddress = new URL('/', address.origin);
      publicAddress.searchParams.set('project', historyState.locusMapVisit.project);
      projectClient = createProjectClient({ url: withWorkspaceHash(publicAddress).href, fetcher });
    }
    if (projectClient && restoredWorkspace) {
      const clients = new Map([[projectClient.id, projectClient]]);
      const [writeToken, ...otherWrites] = fragment.getAll('write');
      const write = otherWrites.length ? null : writeToken;
      workspace = {
        credential: restoredWorkspace,
        initialTasks: fragment.has('workspace') ? fragment.get('section') === 'tasks'
          : restored && historyState?.locusMapVisit?.section === 'tasks',
        async list() {
          const response = await fetcher('/api/projects', { headers: { 'X-Locus-Workspace': restoredWorkspace }, redirect: 'error' });
          if (!response.ok) throw new Error('The project list is unavailable. Reopen the viewer launch address.');
          return (await response.json()).projects;
        },
        async readMapInputs(project, map, signal) {
          const response = await fetcher('/api/project/map-inputs?' + new URLSearchParams({ project, map }),
            { headers: { 'X-Locus-Workspace': restoredWorkspace }, cache: 'no-store', redirect: 'error', signal });
          if (!response.ok) throw new Error('The configured map inputs are unavailable.');
          return response.json();
        },
        async readTasks(project, selection, signal) {
          const query = new URLSearchParams({ project, ...selection });
          const reply = await fetcher('/api/project/tasks?' + query, { headers: { 'X-Locus-Workspace': restoredWorkspace },
            cache: 'no-store', redirect: 'error', signal });
          const result = await reply.json();
          if (!reply.ok) throw new Error(result.message || 'Cannot read project tasks.');
          return result;
        },
        client(id) {
          if (!clients.has(id)) {
            const target = new URL('/', address.origin);
            target.searchParams.set('project', id);
            const hash = new URLSearchParams();
            if (write) hash.set('write', write);
            if (restoredWorkspace) hash.set('workspace', restoredWorkspace);
            if (hash.size) target.hash = hash.toString();
            clients.set(id, createProjectClient({ url: target.href, fetcher }));
          }
          return clients.get(id);
        },
      };
    }
  } catch (error) { initialError = error; }

  const publicUrl = new URL(address.href);
  if (parameters.has('project') && publicUrl.hash) publicUrl.hash = '';
  return {
    documentClient,
    projectClient,
    workspace,
    initialUrl: publicUrl.href,
    initialError,
    shouldStripHash: parameters.has('project') && Boolean(address.hash),
  };
}
