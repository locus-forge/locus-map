import React from 'react';
import { createRoot } from 'react-dom/client';
import { createProjectClient } from './bundle/projectClient.js';
import { installUnloadToPagehideCompat } from './viewer/compatUnload.js';
import { MissingProjectScreen } from './viewer/MissingMapScreen.jsx';
import { ViewChainViewer } from './viewer/ViewChainViewer.jsx';
import { ProjectViewChainViewer } from './viewer/ProjectViewChainViewer.jsx';
import { readLaunch } from './viewer/launch.js';
import './app.css';

installUnloadToPagehideCompat();

function App({ launch: { documentClient, projectClient, workspace, missingProject, initialUrl, initialError }, defaultProject, onOpenProject }) {
  return <div className="lm-app">
    <main className="lm-stage">
      {projectClient ? <ProjectViewChainViewer projectClient={projectClient} workspace={workspace} initialUrl={initialUrl} />
        : missingProject ? <MissingProjectScreen missingProject={missingProject} defaultProject={defaultProject} onOpenProject={onOpenProject} />
          : <ViewChainViewer documentClient={documentClient} initialError={initialError} />}
    </main>
  </div>;
}

async function boot() {
  const root = createRoot(document.getElementById('root'));
  const launch = readLaunch();
  if (launch.missingProject) {
    let defaultProject = null;
    try {
      const response = await fetch('/api/entry', { cache: 'no-store', redirect: 'error' });
      if (response.ok) {
        const entry = await response.json();
        if (typeof entry?.project === 'string' && entry.project) {
          let name = null;
          if (!launch.missingProject.conflicting) {
            try {
              const target = new URL('/', window.location.origin);
              target.searchParams.set('project', entry.project);
              const catalog = await createProjectClient({ url: target.href }).readCatalog();
              name = catalog?.library?.name ?? null;
            } catch { /* Unavailable default catalog still allows opening the entry project URL. */ }
          }
          defaultProject = { id: entry.project, name };
        }
      }
    } catch { /* No entry endpoint; render missing-project message without alternatives. */ }
    const openProject = projectId => {
      const target = new URL('/', window.location.origin);
      target.searchParams.set('project', projectId);
      window.location.assign(target.href);
    };
    root.render(<App launch={launch} defaultProject={defaultProject} onOpenProject={openProject} />);
    return;
  }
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
