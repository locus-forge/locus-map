import React from 'react';
import { createRoot } from 'react-dom/client';
import { CaptureUpdateAction } from '@excalidraw/excalidraw';
import { createProjectClient } from '../../src/bundle/projectClient.js';
import { ProjectViewChainViewer } from '../../src/viewer/ProjectViewChainViewer.jsx';

const assert = (condition, message) => { if (!condition) throw new Error(message); };

async function until(predicate, message) {
  const deadline = Date.now() + 9000;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  throw new Error(message);
}

export async function checkWriteLockRetry({ catalog, bundle }) {
  const { map, view } = catalog.entry;
  const search = new URLSearchParams({ project: catalog.project, map, view });
  const host = document.getElementById('root');
  const active = selector => host.querySelector(`.lm-project-active > article ${selector}`);
  const save = () => active('[aria-label="Save chain file"]');
  const banner = () => active('.lm-save-status');
  const retry = () => [...(banner()?.querySelectorAll('button') ?? [])].find(button => button.textContent === 'Retry write access');
  const prompt = () => host.querySelector('[aria-label="Unsaved changes"]');
  const choose = label => [...prompt().querySelectorAll('button')].find(button => button.textContent === label).click();
  const idle = () => !host.querySelector('.lm-project-pending, .lm-project-staged') && !prompt();
  let locked = true, stale = false, revision = '1', api, routeRequests = [];
  let ownerPid = 51854, replaceOwnerAfterRead = false;
  const fetcher = async (url, options) => {
    const address = new URL(url);
    if (!address.searchParams.has('map')) return Response.json(catalog);
    routeRequests.push([address.pathname, options.method ?? 'GET']);
    const readOnly = locked || address.pathname !== '/api/project/open';
    const response = Response.json({ project: catalog.project, map, relativePath: catalog.documents.find(item => item.id === map).relativePath,
      revision, bundle, readOnly, ...(locked && { readOnlyReason: {
        code: 'DOCUMENT_LOCKED', message: 'The document is open for writing in another viewer.',
        lock: { pid: ownerPid, role: 'build', createdAt: '2026-12-06T20:17:00.000Z', stale },
      } }),
    });
    if (replaceOwnerAfterRead) {
      ownerPid = 51855;
      stale = false;
      replaceOwnerAfterRead = false;
    }
    return response;
  };

  async function launch(hash, check) {
    history.replaceState(null, '', `?${search}${hash}`);
    const client = createProjectClient({ url: location.href, fetcher });
    const root = createRoot(host);
    root.render(<ProjectViewChainViewer projectClient={client} onReady={next => { api = next; }} />);
    try {
      await until(() => save()?.disabled && banner()?.textContent.includes('PID 51854') && idle(), 'the locked document did not open read-only');
      await check();
    } finally { root.unmount(); }
  }

  await launch('', () => {
    assert(!retry(), 'a read-only launch showed Retry write access');
    assert(routeRequests.every(([path, method]) => path === '/api/project/document' && method === 'GET'), 'read-only launch tried to open a writer');
  });
  routeRequests = [];
  await launch('#write=fixture', async () => {
    const visits = history.length;
    assert(banner().textContent.includes('build') && banner().textContent.includes('since'), 'the banner omitted the lock role or time');
    stale = true;
    retry().click();
    await until(() => idle() && banner()?.textContent.includes('is no longer running'), 'retry did not refresh stale lock details');
    assert(save().disabled && retry(), 'the stale lock stopped blocking retry or Save');

    replaceOwnerAfterRead = true;
    retry().click();
    await until(() => idle() && banner()?.textContent.includes('PID 51855'), 'a new lock owner did not replace the stale diagnostic');
    assert(!banner().textContent.includes('is no longer running'), 'the banner described the new owner as stale');

    api.updateScene({ appState: { viewBackgroundColor: '#fafafb' }, captureUpdate: CaptureUpdateAction.IMMEDIATELY });
    await until(() => banner()?.textContent.includes('несохранённые'), 'the read-only draft did not become dirty');
    locked = false;
    revision = '2';
    retry().click();
    await until(prompt, 'reopening a new revision bypassed the dirty draft');
    choose('Stay');
    await until(idle, 'Stay did not cancel retry');
    assert(api.getAppState().viewBackgroundColor === '#fafafb' && save().disabled, 'Stay lost the draft or replaced the Save binding');

    retry().click();
    await until(prompt, 'retry did not protect the retained draft');
    choose('Discard and open');
    await until(() => idle() && save() && !save().disabled, 'retry did not restore write access');
    assert(!retry() && history.length === visits && location.search === `?${search}`, 'retry changed the current visit or kept the banner action');
    assert(routeRequests.length > 2 && routeRequests.every(([path, method]) => path === '/api/project/open' && method === 'POST'),
      'the writable viewer did not reopen through POST /api/project/open');
  });
}
