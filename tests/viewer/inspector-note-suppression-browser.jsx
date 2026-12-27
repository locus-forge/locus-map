import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { compileDiagramSource } from '../../src/authoring/diagramSource.js';
import { indexModel } from '../../src/contract/index.js';
import '../../src/viewer/theme.css';
import '../../src/viewer/viewer.css';
import { Inspector } from '../../src/viewer/Inspector.jsx';
import { CanvasPreview } from '../../src/viewer/details/CanvasPreview.jsx';

const { model: compiledCard } = compileDiagramSource({
  schemaVersion: 1,
  id: 'note-suppression-card',
  title: 'Note suppression card',
  profile: 'editorial-v5',
  layout: { mode: 'auto' },
  nodes: [
    { id: 'pkg-md', label: 'Packaged MD', kind: 'component', body: 'Validates rows' },
    { id: 'pkg-report', label: 'Packaged Report', kind: 'component', body: 'Validates rows' },
    { id: 'live-linked', label: 'Live Linked MD', kind: 'component', body: 'Validates rows' },
    { id: 'multi-mat', label: 'Multi Material', kind: 'component', body: 'Validates rows' },
    { id: 'multi-linked', label: 'Multi Linked MD', kind: 'component', body: 'Validates rows' },
    { id: 'distinct-multi', label: 'Distinct Multi', kind: 'component', body: 'Validates rows', details: 'Primary-only authored note' },
    { id: 'distinct', label: 'Distinct Details', kind: 'component', body: 'Validates rows', details: 'Extra note' },
    { id: 'cm', label: 'CommonMark Equal', kind: 'component', body: 'Validates rows', details: 'Validates rows', detailsFormat: 'commonmark-v1' },
    { id: 'none', label: 'No Materials', kind: 'component', body: 'Validates rows' },
  ],
  relations: [
    { id: 'rel', from: 'pkg-md', to: 'pkg-report', label: 'calls', details: 'Relation note' },
  ],
});

const cardModel = {
  ...compiledCard,
  reading: {
    files: {
      md: { kind: 'markdown', name: 'materials/pkg.md', text: '# Packaged MD\n\nSummary bullet.', images: {} },
      rep: { kind: 'report', name: 'materials/report.html', content: [{ tag: 'p', children: ['Static HTML report.'] }] },
      canvas: { kind: 'canvas', canvasId: 'child-1', format: 'locus-map', title: 'Child Map', name: 'child.mjs' },
      linkedOk: { kind: 'original', sourcePath: 'docs/live.md' },
      linkedFail: { kind: 'original', sourcePath: 'docs/broken.md' },
      linkedSecondFail: { kind: 'original', sourcePath: 'docs/broken-2.md' },
    },
    items: {
      'pkg-md': ['md'],
      'pkg-report': ['rep'],
      'live-linked': ['linkedOk'],
      'multi-mat': ['md', 'canvas'],
      'multi-linked': ['linkedFail', 'linkedSecondFail'],
      'distinct-multi': ['md', 'linkedFail'],
      distinct: ['md'],
      cm: ['md'],
      rel: ['md'],
    },
  },
};

const sceneModel = {
  schemaVersion: 2,
  id: 'note-suppression-scene',
  title: 'Note suppression scene',
  presentationProfile: 'draw-scene-v1',
  nodes: [
    {
      id: 'pkg-md',
      label: 'Scene MD',
      kind: 'component',
      status: 'current',
      body: 'Validates rows',
      evidence: [],
      technical: { responsibility: 'Validates rows' },
    },
  ],
  edges: [],
  layout: { family: 'semantic' },
  evidence: {},
  assets: {},
  reading: {
    files: { md: cardModel.reading.files.md },
    items: { 'pkg-md': ['md'] },
  },
};

const emptyAttachment = {
  viewId: 'child-1',
  model: { schemaVersion: 2, id: 'child-1', title: 'Child', nodes: [], edges: [], evidence: {}, assets: {} },
  scene: { type: 'excalidraw', version: 2, elements: [], appState: {}, files: {} },
};

const liveBinding = {
  client: {
    readOriginalMarkdown: async (_id, sourcePath) => {
      if (sourcePath === 'docs/live.md') return '# Live linked doc\n\nLoaded cleanly.';
      throw new Error(`Missing ${sourcePath}`);
    },
  },
  linkedMarkdownAvailable: true,
};

const offlineBinding = {
  client: {
    readOriginalMarkdown: async () => { throw new Error('offline'); },
  },
  linkedMarkdownAvailable: false,
};

const bindings = {
  live: liveBinding,
  offline: offlineBinding,
  none: undefined,
};

const root = createRoot(document.getElementById('root'));

function Harness({ surface, modelKey, focus, bindingKey }) {
  const model = modelKey === 'scene' ? sceneModel : cardModel;
  const indexes = indexModel(model);
  const originalBinding = bindings[bindingKey];
  const item = focus.kind === 'edge'
    ? model.edges.find(e => e.id === focus.id)
    : model.nodes.find(n => n.id === focus.id);
  const [, setClosed] = useState(false);

  if (surface === 'preview') {
    return <CanvasPreview
      title={item.label}
      item={item}
      kind={focus.kind}
      model={model}
      originalBinding={originalBinding}
      attachment={emptyAttachment}
      onClose={() => setClosed(true)}
    />;
  }
  return <Inspector
    model={model}
    indexes={indexes}
    focus={focus}
    originalBinding={originalBinding}
    assetUrls={{}}
    getPlacement={() => ({ width: 760, height: 680, x: 16, y: 16 })}
    positions={new Map()}
    historyLength={0}
    onPreview={() => {}}
    onClose={() => setClosed(true)}
    onBack={() => {}}
  />;
}

let renderSeq = 0;
window.noteSuppressionFixture = {
  mount(options) {
    renderSeq += 1;
    root.render(<Harness key={renderSeq} {...options} />);
  },
};
