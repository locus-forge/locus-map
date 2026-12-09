import React from 'react';
import { createRoot } from 'react-dom/client';
import { ViewChainViewer } from './viewer/ViewChainViewer.jsx';
import { ProjectViewChainViewer } from './viewer/ProjectViewChainViewer.jsx';
import { readLaunch } from './viewer/launch.js';
import './app.css';

function App({ launch: { documentClient, projectClient, workspace, initialUrl, initialError } }) {
  return <div className="lm-app">
    <main className="lm-stage">
      {projectClient ? <ProjectViewChainViewer projectClient={projectClient} workspace={workspace} initialUrl={initialUrl} />
        : <ViewChainViewer documentClient={documentClient} initialError={initialError} />}
    </main>
  </div>;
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
