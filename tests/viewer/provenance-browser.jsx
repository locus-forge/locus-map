import React from 'react';
import { createRoot } from 'react-dom/client';
import { CaptureUpdateAction, newElementWith, sceneCoordsToViewportCoords } from '@excalidraw/excalidraw';
import { compileDiagramSource } from '../../src/authoring/diagramSource.js';
import { createBuildProvenance } from '../../src/contract/provenance.js';
import { saveChainBundle } from '../../src/bundle/chain.js';
import { generateInstallation } from '../../src/viewer/chainInstallation.js';
import { ProjectViewChainViewer } from '../../src/viewer/ProjectViewChainViewer.jsx';
import { readLaunch } from '../../src/viewer/launch.js';
import { LOCUS_MAP_VERSION } from '../../src/viewer/version.js';
import '../../src/viewer/theme.css';
import '../../src/viewer/viewChain.css';
import '../../src/viewer/viewer.css';
import '../../src/viewer/diagramControls.css';
import '../../src/viewer/diagramGuide.css';
import '../../src/viewer/details/details.css';

const SKETCH_DRAWING = {
  type: 'excalidraw',
  version: 2,
  elements: [{
    id: 'sketch-rect',
    type: 'rectangle',
    x: 40,
    y: 40,
    width: 140,
    height: 80,
    version: 1,
    versionNonce: 101,
    updated: 1000,
  }],
  files: {},
  appState: { gridSize: 20 },
};

async function makeBundle({ id, title, nodeLabel = title, route = 'source', tools = null, provenanceOptions = undefined, canvases = null, extraView = null }) {
  const { model: baseModel, chain: baseChain } = compileDiagramSource({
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
  const chain = extraView
    ? {
      ...baseChain,
      views: [
        ...baseChain.views,
        {
          ...baseChain.views[0],
          id: extraView.id,
          title: extraView.title,
        },
      ],
      links: [{ fromViewId: baseChain.rootViewId, trigger: 'svc', toViewId: extraView.id }],
    }
    : baseChain;
  const model = canvases
    ? {
      ...baseModel,
      reading: {
        files: {
          childProv: {
            kind: 'canvas',
            name: 'child-prov.locus-map.json',
            canvasId: 'child-prov',
            format: 'locus-map',
            title: 'Child Built',
          },
          childLegacy: {
            kind: 'canvas',
            name: 'child-legacy.locus-map.json',
            canvasId: 'child-legacy',
            format: 'locus-map',
            title: 'Child Legacy',
          },
          childSketch: {
            kind: 'canvas',
            name: 'child-sketch.excalidraw',
            canvasId: 'child-sketch',
            format: 'excalidraw',
            title: 'Child Sketch',
          },
        },
        items: { svc: ['childProv', 'childLegacy', 'childSketch'] },
      },
    }
    : baseModel;
  const provenance = tools ? createBuildProvenance(route, tools, chain, provenanceOptions) : undefined;
  const installation = await generateInstallation(model, chain, {}, canvases ?? undefined, { provenance });
  const text = await saveChainBundle({
    model,
    chain,
    scenes: Object.fromEntries(installation.scenes),
    assets: installation.assets,
    ...(canvases ? { canvases } : {}),
    ...(provenance ? { provenance } : {}),
  });
  installation.dispose();
  return {
    text,
    rootViewId: chain.rootViewId,
    modelId: model.id,
    views: chain.views.map((view, index) => ({ id: view.id, title: view.title, family: view.family, depth: index })),
  };
}

const root = createRoot(document.getElementById('root'));
let apiRef = null;
let mountCounter = 0;
let bundlesByMap = new Map();
let revisionsByMap = new Map();
let unsupportedBundleText = '';
let catalog = null;
let client = null;

async function init() {
  const childProv = await makeBundle({
    id: 'child-prov',
    title: 'Child Built',
    route: 'research',
    tools: { locusMap: '0.7.6', locusDraw: '0.9.5' },
  });
  const childLegacy = await makeBundle({
    id: 'child-legacy',
    title: 'Child Legacy',
  });
  const attached = new Map([
    ['child-prov', { bundle: childProv.text }],
    ['child-legacy', { bundle: childLegacy.text }],
    ['child-sketch', { drawing: SKETCH_DRAWING }],
  ]);

  const mapA = await makeBundle({
    id: 'map-a',
    title: 'Map Alpha',
    route: 'source',
    tools: { locusMap: '0.7.5', locusDraw: '0.9.4' },
    canvases: attached,
  });
  const mapB = await makeBundle({
    id: 'map-b',
    title: 'Map Beta',
    route: 'research',
    tools: { locusMap: '0.7.8-dev.20261220.g1a2b3c4', locusDraw: '0.9.7' },
  });
  const mapC = await makeBundle({
    id: 'map-c',
    title: 'Map Gamma',
    route: 'source',
    tools: { locusMap: '0.7.9', locusDraw: '0.13.0' },
    extraView: { id: 'map-c-detail', title: 'Map Gamma Detail' },
    provenanceOptions: {
      views: {
        'map-c': {
          diagramType: 'c4-context',
          requestedProfile: 'c4-alias-v1',
          style: 'handwritten',
          handwrittenCardFill: 'hachure',
        },
      },
    },
  });
  const mapLegacy = await makeBundle({
    id: 'map-legacy',
    title: 'Map Legacy',
  });

  const rebuildSource = await makeBundle({
    id: 'map-rebuild',
    title: 'Map Rebuild',
    route: 'source',
    tools: { locusMap: '0.7.4', locusDraw: '0.9.3' },
    canvases: attached,
  });
  const unsupported = JSON.parse(rebuildSource.text);
  unsupported.manifest.semanticMappingVersion = 99;
  unsupportedBundleText = JSON.stringify(unsupported);

  bundlesByMap = new Map([
    ['map-a/map-a.locus-map.json', mapA],
    ['map-b/map-b.locus-map.json', mapB],
    ['map-c/map-c.locus-map.json', mapC],
    ['map-legacy/map-legacy.locus-map.json', mapLegacy],
  ]);
  revisionsByMap = new Map([
    ['map-a/map-a.locus-map.json', 1],
    ['map-b/map-b.locus-map.json', 1],
    ['map-c/map-c.locus-map.json', 1],
    ['map-legacy/map-legacy.locus-map.json', 1],
  ]);

  const docRow = (map, title) => {
    const entry = bundlesByMap.get(map);
    return {
      id: map,
      relativePath: map,
      modelId: entry.modelId,
      status: 'available',
      title,
      views: entry.views,
    };
  };

  catalog = {
    project: 'prov-demo',
    library: { name: 'prov-demo', tab: 'prov-demo', folder: '.locus-map', path: '/fixture/.locus-map', sketches: false, zedAvailable: false },
    workspace: { sourceDeclared: false, name: 'prov-demo', projectPath: '/fixture', projectAvailable: true, zedAvailable: false },
    entry: { map: 'map-a/map-a.locus-map.json', view: mapA.rootViewId },
    documents: [
      docRow('map-a/map-a.locus-map.json', 'Map Alpha'),
      docRow('map-b/map-b.locus-map.json', 'Map Beta'),
      docRow('map-c/map-c.locus-map.json', 'Map Gamma'),
      docRow('map-legacy/map-legacy.locus-map.json', 'Map Legacy'),
      {
        id: 'unbuilt/unbuilt.locus-map.json',
        relativePath: 'unbuilt/unbuilt.locus-map.json',
        sourcePath: 'unbuilt/unbuilt.mjs',
        status: 'unbuilt',
        title: 'Unbuilt Topic',
        views: [],
        diagnostic: {
          code: 'TOPIC_UNBUILT',
          message: 'Topic source has not been built yet.',
        },
      },
    ],
    links: [],
    diagnostics: [],
  };

  client = {
    id: 'prov-demo',
    canWrite: true,
    async readCatalog() {
      return structuredClone(catalog);
    },
    async openInEditor() {},
    document(map) {
      return {
        canWrite: true,
        async read() {
          const entry = bundlesByMap.get(map);
          if (!entry) throw Object.assign(new Error('Not found'), { code: 'PROJECT_ADDRESS_NOT_FOUND' });
          const rev = revisionsByMap.get(map) ?? 1;
          return {
            path: map,
            documentPath: `/fixture/.locus-map/${map}`,
            revision: `rev-${rev}`,
            readOnly: false,
            bundle: entry.text,
          };
        },
        async save({ text }) {
          const entry = bundlesByMap.get(map);
          const nextRev = (revisionsByMap.get(map) ?? 1) + 1;
          revisionsByMap.set(map, nextRev);
          bundlesByMap.set(map, { ...entry, text });
          return { revision: `rev-${nextRev}` };
        },
      };
    },
  };

  return { runningVersion: LOCUS_MAP_VERSION };
}

function mount(initialMap = 'map-a/map-a.locus-map.json', { linked = false } = {}) {
  const url = new URL(window.location.href);
  url.search = `?project=prov-demo&map=${encodeURIComponent(initialMap)}`;
  if (linked) {
    url.searchParams.set('node', 'svc');
    url.searchParams.set('view', catalog.entry.view);
  }
  url.hash = '';
  window.history.replaceState(null, '', url.href);
  apiRef = null;
  mountCounter += 1;
  root.render(
    <ProjectViewChainViewer
      key={mountCounter}
      projectClient={client}
      workspace={linked ? {
        client: () => client,
        list: async () => [
          { id: client.id, name: 'An intentionally long name for the current project', taskSources: [{ id: 'work' }] },
          ...['Research', 'Personal', 'Engineering'].map(name => ({ id: name, name })),
        ],
      } : undefined}
      initialUrl={url.href}
      onReady={api => { apiRef = api; }}
    />,
  );
}

function nudgeActiveScene() {
  if (!apiRef) return false;
  const elements = apiRef.getSceneElements();
  const target = elements.find(el => el.customData?.locusMap?.kind === 'node' && el.customData?.locusMap?.semanticId === 'svc');
  if (!target) return false;
  const groupId = target.groupIds?.[0];
  const updated = elements.map(el => (
    el.id === target.id || (groupId && el.groupIds?.includes(groupId))
      ? newElementWith(el, { x: el.x + 16 })
      : el
  ));
  apiRef.updateScene({ elements: updated, captureUpdate: CaptureUpdateAction.IMMEDIATELY });
  return true;
}

function activeSceneNodeLabels() {
  if (!apiRef) return [];
  return apiRef.getSceneElements()
    .filter(el => el.type === 'text' && !el.isDeleted)
    .map(el => el.text);
}

function savedText(map) {
  return bundlesByMap.get(map)?.text ?? null;
}

function checkPrivateWriteUrl() {
  let replacedUrl = null;
  const fakeHistory = {
    state: null,
    replaceState(_state, _title, next) {
      replacedUrl = String(next);
    },
  };
  const result = readLaunch({
    location: new URL('http://127.0.0.1:4180/?project=prov-demo&map=map-a%2Fmap-a.locus-map.json#write=secret-token&workspace=ws-token'),
    history: fakeHistory,
    performance: { getEntriesByType: () => [] },
    fetcher: async () => ({ ok: true, json: async () => ({ projects: [] }) }),
  });
  return {
    strippedUrl: replacedUrl,
    hasHash: Boolean(replacedUrl && replacedUrl.includes('#')),
    leaksWrite: Boolean(replacedUrl && replacedUrl.includes('secret-token')),
    leaksWorkspace: Boolean(replacedUrl && replacedUrl.includes('ws-token')),
    canWrite: Boolean(result.projectClient?.canWrite),
  };
}

function cardCenter(semanticId) {
  if (!apiRef) return null;
  const el = apiRef.getSceneElements().find(
    item => item.type === 'rectangle' && item.customData?.locusMap?.semanticId === semanticId,
  );
  if (!el) return null;
  return sceneCoordsToViewportCoords(
    { sceneX: el.x + el.width / 2, sceneY: el.y + el.height / 2 },
    apiRef.getAppState(),
  );
}

window.provenanceFixture = {
  init,
  mount,
  nudgeActiveScene,
  activeSceneNodeLabels,
  cardCenter,
  savedText,
  unsupportedBundleJson: () => unsupportedBundleText,
  checkPrivateWriteUrl,
  isReady: () => Boolean(apiRef),
};
