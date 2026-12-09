import { createProjectClient } from '../bundle/projectClient.js';
import { createLocalDocumentClient } from '../bundle/localDocumentClient.js';

export function readLaunch({
  location = window.location,
  history = window.history,
  performance = globalThis.performance,
  fetcher = globalThis.fetch,
} = {}) {
  const address = new URL(location.href);
  const parameters = address.searchParams;
  let documentClient;
  let projectClient;
  let initialError;
  let workspace;
  try {
    if (parameters.has('example')) throw new Error('Demo addresses have been removed. Open a saved result file.');
    const fragment = new URLSearchParams(address.hash.slice(1));
    const navigation = performance?.getEntriesByType?.('navigation')?.[0]?.type;
    const restored = navigation === 'reload' || navigation === 'back_forward';
    const workspaceValues = fragment.getAll('workspace');
    const credential = fragment.has('workspace')
      ? (workspaceValues.length === 1 && workspaceValues[0] ? workspaceValues[0] : null)
      : (restored && typeof history.state?.locusMapVisit?.workspace === 'string' && history.state.locusMapVisit.workspace
        ? history.state.locusMapVisit.workspace : null);

    const withRestoredWorkspace = targetUrl => {
      if (!credential) return targetUrl.href;
      const hydrated = new URL(targetUrl.href);
      const nextHash = new URLSearchParams(hydrated.hash.slice(1));
      if (!nextHash.has('workspace')) {
        nextHash.set('workspace', credential);
        hydrated.hash = nextHash.toString();
      }
      return hydrated.href;
    };

    if (parameters.has('project')) {
      if (parameters.has('document')) throw new Error('Open a project or an individual document.');
      projectClient = createProjectClient({ url: withRestoredWorkspace(address), fetcher });
    } else if (parameters.has('document')) {
      documentClient = createLocalDocumentClient({ url: withRestoredWorkspace(address), fetcher });
    } else if (!address.search && history.state?.locusMapVisit?.project) {
      // A detached import has no portable URL. Keep its public project history usable on reload.
      const publicAddress = new URL('/', address.origin);
      publicAddress.searchParams.set('project', history.state.locusMapVisit.project);
      projectClient = createProjectClient({ url: withRestoredWorkspace(publicAddress), fetcher });
    }

    if (projectClient && credential) {
      const clients = new Map([[projectClient.id, projectClient]]);
      const writeValues = fragment.getAll('write');
      const write = writeValues.length === 1 && writeValues[0] ? writeValues[0] : null;
      workspace = {
        credential,
        initialTasks: fragment.has('workspace') ? fragment.get('section') === 'tasks'
          : restored && history.state?.locusMapVisit?.section === 'tasks',
        async list() {
          const response = await fetcher('/api/projects', { headers: { 'X-Locus-Workspace': credential }, redirect: 'error' });
          if (!response.ok) throw new Error('The project list is unavailable. Reopen the viewer launch address.');
          return (await response.json()).projects;
        },
        async readMapInputs(project, map, signal) {
          const response = await fetcher('/api/project/map-inputs?' + new URLSearchParams({ project, map }),
            { headers: { 'X-Locus-Workspace': credential }, cache: 'no-store', redirect: 'error', signal });
          if (!response.ok) throw new Error('The configured map inputs are unavailable.');
          return response.json();
        },
        async readTasks(project, selection, signal) {
          const query = new URLSearchParams({ project, ...selection });
          const reply = await fetcher('/api/project/tasks?' + query, { headers: { 'X-Locus-Workspace': credential },
            cache: 'no-store', redirect: 'error', signal });
          const result = await reply.json();
          if (!reply.ok) throw new Error(result.message || 'Cannot read project tasks.');
          return result;
        },
        client(id) {
          if (!clients.has(id)) {
            const target = new URL('/', address.origin);
            target.searchParams.set('project', id);
            const nextHash = new URLSearchParams();
            if (write) nextHash.set('write', write);
            if (credential) nextHash.set('workspace', credential);
            if (nextHash.size) target.hash = nextHash.toString();
            clients.set(id, createProjectClient({ url: target.href, fetcher }));
          }
          return clients.get(id);
        },
      };
    }
  } catch (error) { initialError = error; }
  if (parameters.has('project') && address.hash) {
    address.hash = '';
    history.replaceState(history.state, '', address);
  }
  return { documentClient, projectClient, workspace, initialUrl: address.href, initialError };
}
