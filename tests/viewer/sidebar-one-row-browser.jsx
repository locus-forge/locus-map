import React from 'react';
import { createRoot } from 'react-dom/client';
import { compileDiagramSource } from '../../src/authoring/diagramSource.js';
import { saveChainBundle } from '../../src/bundle/chain.js';
import { generateInstallation } from '../../src/viewer/chainInstallation.js';
import { ProjectViewChainViewer } from '../../src/viewer/ProjectViewChainViewer.jsx';
import '../../src/viewer/theme.css';
import '../../src/viewer/viewChain.css';
import '../../src/viewer/viewer.css';
import '../../src/viewer/diagramControls.css';
import '../../src/viewer/diagramGuide.css';
import '../../src/viewer/details/details.css';

async function makeBundle(id, title, nodeLabel = title) {
  const { model, chain } = compileDiagramSource({
    schemaVersion: 1,
    id,
    title,
    question: `What does ${title} cover?`,
    profile: 'c4-reference-v1',
    nodes: [
      { id: 'svc', label: `${nodeLabel} Service`, technology: 'Node', body: 'Primary service.' },
      { id: 'db', label: `${nodeLabel} Store`, technology: 'SQLite', body: 'Primary store.' },
    ],
    relations: [
      { id: 'r1', from: 'svc', to: 'db', label: 'reads' },
    ],
    layout: { mode: 'grid', routing: 'orthogonal', cells: { svc: [0, 0], db: [0, 1] }, gap: [120, 96] },
    page: { legend: false },
  });
  const installation = await generateInstallation(model, chain, {});
  const text = await saveChainBundle({
    model,
    chain,
    scenes: Object.fromEntries(installation.scenes),
    assets: installation.assets,
  });
  const bundle = JSON.parse(text);
  installation.dispose();
  return { bundle, rootViewId: chain.rootViewId, modelId: model.id };
}

const root = createRoot(document.getElementById('root'));
const zedCalls = [];
let catalogState = null;
let bundlesByMap = new Map();
let apiRef = null;

async function initFixture() {
  const apiA = await makeBundle('api-a', 'API');
  const apiB = await makeBundle('api-b', 'API');
  const draftV1 = await makeBundle('draft-v1', 'V1');
  const sub = await makeBundle('sub-a', 'Subtopic');
  const nestedDraft = await makeBundle('nested-d1', 'Nested Draft');
  const intro = await makeBundle('intro-0', 'Intro');
  const pendingBuilt = await makeBundle('pending-built', 'Pending Built');

  const maps = {
    'a/api/api.locus-map.json': apiA,
    'b/api/api.locus-map.json': apiB,
    'a/api/drafts/v1/v1.locus-map.json': draftV1,
    'a/api/sub/sub.locus-map.json': sub,
    'a/api/sub/drafts/d1/d1.locus-map.json': nestedDraft,
    '0-intro/0-intro.locus-map.json': intro,
    'pending/pending.locus-map.json': pendingBuilt,
  };
  bundlesByMap = new Map(Object.entries(maps));

  const docRow = (map, title) => ({
    id: map,
    relativePath: map,
    modelId: maps[map].modelId,
    status: 'available',
    title,
    views: [{ id: maps[map].rootViewId, title, family: 'component', depth: 0 }],
  });

  const baseCatalog = {
    project: 'demo',
    library: { name: 'demo', folder: '.locus-map', path: '/fixture/.locus-map', sketches: false, zedAvailable: true },
    workspace: { sourceDeclared: false, name: 'demo', projectPath: '/fixture', projectAvailable: true, zedAvailable: true },
    entry: { map: 'a/api/api.locus-map.json', view: apiA.rootViewId },
    documents: [
      { ...docRow('a/api/api.locus-map.json', 'API'), sourcePath: 'a/api/api.mjs' },
      docRow('b/api/api.locus-map.json', 'API'),
      docRow('a/api/drafts/v1/v1.locus-map.json', 'V1'),
      { ...docRow('a/api/sub/sub.locus-map.json', 'Subtopic'), sourcePath: 'a/api/sub/sub.puml' },
      docRow('a/api/sub/drafts/d1/d1.locus-map.json', 'Nested Draft'),
      {
        id: 'pending/pending.locus-map.json',
        relativePath: 'pending/pending.locus-map.json',
        sourcePath: 'pending/pending.mjs',
        status: 'unbuilt',
        title: 'pending',
        views: [],
        diagnostic: {
          code: 'TOPIC_UNBUILT',
          message: 'Topic source has not been built yet. Run: locus-map build --source .locus-map/pending/pending.mjs',
        },
      },
      {
        id: 'conflict/conflict.locus-map.json',
        relativePath: 'conflict/conflict.locus-map.json',
        status: 'unavailable',
        title: 'conflict',
        views: [],
        diagnostic: {
          code: 'COMPETING_PRIMARY_FILES',
          message: 'Competing primary files in "conflict": conflict.locus-map.json, conflict.excalidraw.',
        },
      },
    ],
    links: [],
    diagnostics: [
      {
        code: 'COMPETING_PRIMARY_FILES',
        folder: 'conflict',
        message: 'Competing primary files in "conflict": conflict.locus-map.json, conflict.excalidraw.',
      },
    ],
  };

  const makeClient = (getCatalog, id = 'demo') => ({
    id,
    canWrite: true,
    async readCatalog() {
      return structuredClone(getCatalog());
    },
    async openInEditor(map, target) {
      zedCalls.push({ map, target: target ?? 'document' });
    },
    document(map) {
      return {
        async read() {
          const entry = bundlesByMap.get(map);
          if (!entry) throw Object.assign(new Error('Not found'), { code: 'PROJECT_ADDRESS_NOT_FOUND' });
          return {
            path: map,
            documentPath: `/fixture/.locus-map/${map}`,
            revision: 'rev-1',
            readOnly: false,
            bundle: structuredClone(entry.bundle),
          };
        },
        async save() {
          return { outcome: 'confirmed', revision: 'rev-2' };
        },
      };
    },
  });

  window.sidebarFixture = {
    rootViewId: apiA.rootViewId,
    nestedDraftViewId: nestedDraft.rootViewId,
    pendingBuiltViewId: pendingBuilt.rootViewId,
    zedCalls,
    mountControl(initialSearch = `?project=demo&map=${encodeURIComponent('a/api/api.locus-map.json')}&view=${apiA.rootViewId}`, { builtPending = false, tab = false } = {}) {
      zedCalls.length = 0;
      apiRef = null;
      catalogState = structuredClone(baseCatalog);
      if (tab) catalogState.library.tab = 'Demo';
      if (builtPending) {
        catalogState.documents = catalogState.documents.map(doc => (
          doc.id === 'pending/pending.locus-map.json' ? docRow('pending/pending.locus-map.json', 'Pending Built') : doc
        ));
      }
      window.sessionStorage.clear();
      history.replaceState(null, '', initialSearch);
      root.render(<ProjectViewChainViewer
        key={Math.random()}
        projectClient={makeClient(() => catalogState)}
        initialUrl={window.location.href}
        onReady={api => { apiRef = api; }}
      />);
    },
    markPendingBuilt() {
      catalogState = {
        ...catalogState,
        documents: catalogState.documents.map(doc => (
          doc.id === 'pending/pending.locus-map.json' ? docRow('pending/pending.locus-map.json', 'Pending Built') : doc
        )),
      };
    },
    prependIntroForRefresh() {
      catalogState = {
        ...catalogState,
        documents: [docRow('0-intro/0-intro.locus-map.json', 'Intro'), ...catalogState.documents],
      };
    },
    changeBackground(color) {
      const previous = apiRef.getAppState().viewBackgroundColor;
      apiRef.updateScene({ appState: { viewBackgroundColor: color } });
      return previous;
    },
    markDirty() {
      if (!apiRef) throw new Error('No editor API');
      const elements = apiRef.getSceneElements().map(el => (
        el.id === 'lm:node:svc:shape' ? { ...el, x: el.x + 24 } : el
      ));
      apiRef.updateScene({ elements });
    },
    mountEmptyWithRootDiagnostics() {
      zedCalls.length = 0;
      apiRef = null;
      const emptyCatalog = {
        project: 'demo',
        library: { name: 'empty', folder: '.locus-map', path: '/fixture/.locus-map', sketches: false, zedAvailable: true },
        workspace: { sourceDeclared: false, name: 'empty', projectPath: '/fixture', projectAvailable: true, zedAvailable: true },
        entry: null,
        documents: [],
        links: [],
        diagnostics: [
          { code: 'SOURCE_ROOT_REQUIRED', folder: '', message: 'taskSources require a locally authorized source_root.' },
          { code: 'FOLDER_CATALOG_UNAVAILABLE', folder: '', message: 'Could not parse locus-map.toml.' },
          { code: 'FOLDER_CONTENTS_INCOMPLETE', folder: 'ghost-topic', message: 'Declared topic folder is missing.' },
        ],
      };
      window.sessionStorage.clear();
      history.replaceState(null, '', '?project=demo');
      root.render(<ProjectViewChainViewer
        key={Math.random()}
        projectClient={makeClient(() => emptyCatalog)}
        initialUrl={window.location.href}
      />);
    },
    mountWorkspaceWithWarnings() {
      zedCalls.length = 0;
      apiRef = null;
      const extraWarnings = Array.from({ length: 9 }, (_, index) => ({
        code: 'FOLDER_CONTENTS_INCOMPLETE',
        folder: `extra-topic-${index + 1}`,
        message: `Declared topic folder "extra-topic-${index + 1}" is missing from the library.`,
      }));
      const projects = [
        { id: 'alpha', name: 'Alpha' },
        { id: 'beta', name: 'Beta' },
        { id: 'clean', name: 'Clean' },
      ];
      function catalog(project, page, diagnostics, extraDocuments = []) {
        const { name } = projects.find(item => item.id === project);
        return {
          project, library: { ...baseCatalog.library, name, tab: name },
          workspace: { ...baseCatalog.workspace, name },
          entry: { map: page.id, view: page.views[0].id },
          documents: [page, ...extraDocuments], links: [], diagnostics,
        };
      }
      const catalogs = {
        alpha: catalog('alpha', docRow('a/api/api.locus-map.json', 'API'), [
          { code: 'SOURCE_ROOT_REQUIRED', folder: '', message: 'taskSources require a locally authorized source_root.' },
          ...baseCatalog.diagnostics,
          ...extraWarnings,
        ], [{
          id: 'broken/broken.locus-map.json', relativePath: 'broken/broken.locus-map.json',
          status: 'unavailable', title: 'Broken Map', views: [],
          diagnostic: { code: 'INVALID_JSON', message: 'Could not parse map JSON at line 4.' },
        }]),
        beta: catalog('beta', docRow('b/api/api.locus-map.json', 'API'), [
          { code: 'FOLDER_CONTENTS_INCOMPLETE', folder: 'beta-only', message: 'Beta-only warning message.' },
        ]),
        clean: catalog('clean', docRow('0-intro/0-intro.locus-map.json', 'Intro'), []),
      };
      const clients = new Map(projects.map(({ id }) => [id, makeClient(() => catalogs[id], id)]));
      projects[0].inputMaps = [catalogs.alpha.entry.map];
      const inputs = Promise.withResolvers();
      this.showInputNotice = () => inputs.resolve({ status: 'changed', inputs: ['source.mjs'], command: 'locus-map build --source source.mjs' });
      const workspace = {
        list: async () => projects, client: id => clients.get(id),
        readMapInputs: () => inputs.promise,
      };
      window.sessionStorage.clear();
      history.replaceState(null, '', `?project=alpha&map=${encodeURIComponent('a/api/api.locus-map.json')}&view=${apiA.rootViewId}`);
      root.render(<ProjectViewChainViewer
        key={Math.random()}
        projectClient={clients.get('alpha')}
        workspace={workspace}
        initialUrl={window.location.href}
        onReady={api => { apiRef = api; }}
      />);
    },
    async mountTopics(grouped) {
      const project = grouped ? 'tree' : 'flat';
      const specs = [
        ['platform', 'Platform Architecture Overview for Distributed Workspaces'],
        ['gateway', 'Gateway Routing and Authentication Pipeline Specification'],
        ['tokens', 'Token Verification and Refresh Lifecycle Boundary'],
        ['storage', 'Storage Replication and Snapshot Consistency Model'],
        ['operations', 'Operations Runbook and Incident Escalation Overview'],
      ];
      const documents = [];
      const folders = { gateway: 'platform/gateway', tokens: 'platform/gateway/tokens', storage: 'platform/storage' };
      for (const [name, title] of specs) {
        const dir = grouped ? folders[name] ?? name : name;
        const map = `${dir}/${name}.locus-map.json`;
        maps[map] = await makeBundle(name, title, name);
        bundlesByMap.set(map, maps[map]);
        documents.push({ ...docRow(map, title), sourcePath: `${dir}/${name}.mjs` });
      }
      const entry = { map: documents[0].id, view: documents[0].views[0].id };
      const sections = grouped ? [
        { folder: 'platform/gateway/tokens', parent: 'platform/gateway' },
      ] : [{ folder: 'gateway', parent: 'platform' }];
      catalogState = {
        project, library: baseCatalog.library, workspace: baseCatalog.workspace, entry, documents,
        sections: [{ folder: '', order: ['platform', 'operations'] }, ...sections],
        links: [], diagnostics: [],
      };
      window.sessionStorage.clear();
      history.replaceState(null, '', '?' + new URLSearchParams({ project, ...entry }));
      root.render(<ProjectViewChainViewer key={project} projectClient={makeClient(() => catalogState, project)}
        initialUrl={window.location.href} />);
    },
  };
}

initFixture();
