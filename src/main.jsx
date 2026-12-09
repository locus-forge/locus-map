import React from 'react';
import { createRoot } from 'react-dom/client';
import { ViewChainViewer } from './viewer/ViewChainViewer.jsx';
import { ProjectViewChainViewer } from './viewer/ProjectViewChainViewer.jsx';
import { createProjectClient } from './bundle/projectClient.js';
import { createLocalDocumentClient } from './bundle/localDocumentClient.js';
import './app.css';

function App({ launch: { documentClient, projectClient, workspace, initialUrl, initialError } }) {
  return <div className="lm-app">
    <main className="lm-stage">
      {projectClient ? <ProjectViewChainViewer projectClient={projectClient} workspace={workspace} initialUrl={initialUrl} />
        : <ViewChainViewer documentClient={documentClient} initialError={initialError} />}
    </main>
  </div>;
}

function readLaunch() {
  const address = new URL(window.location.href);
  const parameters = address.searchParams;
  let documentClient;
  let projectClient;
  let initialError;
  let workspace;
  try {
    if (parameters.has('example')) throw new Error('Demo addresses have been removed. Open a saved result file.');
    if (parameters.has('project')) {
      if (parameters.has('document')) throw new Error('Open a project or an individual document.');
      projectClient = createProjectClient({ url: address.href });
    } else if (parameters.has('document')) documentClient = createLocalDocumentClient({ url: address.href });
    else if (!address.search && window.history.state?.locusMapVisit?.project) {
      // A detached import has no portable URL. Keep its public project history usable on reload.
      const publicAddress = new URL('/', address.origin);
      publicAddress.searchParams.set('project', window.history.state.locusMapVisit.project);
      projectClient = createProjectClient({ url: publicAddress.href });
    }
    if (projectClient) {
      const fragment = new URLSearchParams(address.hash.slice(1));
      const navigation = performance.getEntriesByType('navigation')[0]?.type;
      const restored = navigation === 'reload' || navigation === 'back_forward';
      const credential = fragment.get('workspace') ?? (restored && window.history.state?.locusMapVisit?.workspace);
      if (credential) {
        const clients = new Map([[projectClient.id, projectClient]]);
        const write = fragment.get('write');
        workspace = {
          credential,
          initialTasks: fragment.has('workspace') ? fragment.get('section') === 'tasks'
            : restored && window.history.state?.locusMapVisit?.section === 'tasks',
          async list() {
            const response = await fetch('/api/projects', { headers: { 'X-Locus-Workspace': credential }, redirect: 'error' });
            if (!response.ok) throw new Error('The project list is unavailable. Reopen the viewer launch address.');
            return (await response.json()).projects;
          },
          async readMapInputs(project, map, signal) {
            const response = await fetch('/api/project/map-inputs?' + new URLSearchParams({ project, map }),
              { headers: { 'X-Locus-Workspace': credential }, cache: 'no-store', redirect: 'error', signal });
            if (!response.ok) throw new Error('The configured map inputs are unavailable.');
            return response.json();
          },
          async readTasks(project, selection, signal) {
            const query = new URLSearchParams({ project, ...selection });
            const reply = await fetch('/api/project/tasks?' + query, { headers: { 'X-Locus-Workspace': credential },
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
              clients.set(id, createProjectClient({ url: target.href }));
            }
            return clients.get(id);
          },
        };
      }
    }
  } catch (error) { initialError = error; }
  if (parameters.has('project') && address.hash) {
    address.hash = '';
    window.history.replaceState(window.history.state, '', address);
  }
  return { documentClient, projectClient, workspace, initialUrl: address.href, initialError };
}

async function boot() {
  const root = createRoot(document.getElementById('root'));
  const launch = readLaunch();
  const params = new URLSearchParams(window.location.search);
  const paramKeys = [...params.keys()];
  const directMapParams = new Set(['map', 'view', 'node']);
  const canBootstrapProject = !window.location.search
    || (params.has('map') && paramKeys.every(key => directMapParams.has(key) && params.getAll(key).length === 1));
  if (!launch.projectClient && !launch.documentClient && !launch.initialError && canBootstrapProject) {
    try {
      const response = await fetch('/api/entry', { cache: 'no-store', redirect: 'error' });
      if (response.ok) {
        const entry = await response.json();
        if (typeof entry?.project === 'string' && entry.project) {
          const target = new URL('/', window.location.origin);
          target.searchParams.set('project', entry.project);
          for (const key of ['map', 'view', 'node']) {
            const value = params.get(key);
            if (value !== null) target.searchParams.set(key, value);
          }
          if (typeof entry.workspace === 'string' && entry.workspace) {
            target.hash = new URLSearchParams({ workspace: entry.workspace }).toString();
          }
          window.history.replaceState(window.history.state, '', target);
          root.render(<App launch={readLaunch()} />);
          return;
        }
      }
    } catch { /* No entry endpoint; fall back to standalone file opener. */ }
  }
  root.render(<App launch={launch} />);
}

boot();
