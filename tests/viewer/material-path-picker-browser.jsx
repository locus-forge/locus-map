import React, { useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import rawModel from '../fixtures/contract/component.json';
import { indexModel } from '../../src/contract/index.js';
import { readingLimits } from '../../src/contract/readingMaterials.js';
import '../../src/viewer/theme.css';
import '../../src/viewer/viewer.css';
import { Inspector } from '../../src/viewer/Inspector.jsx';

const model = structuredClone(rawModel);
const apiNode = model.nodes.find(node => node.id === 'api');
apiNode.label = 'Check the scoring service';
apiNode.body = 'Shared card note stays visible across all attached materials.';

const singleNode = model.nodes.find(node => node.id === 'worker');
singleNode.label = 'Single file worker';
singleNode.body = 'Worker note for a single attached file.';

const emptyNode = model.nodes.find(node => node.id === 'service');
emptyNode.label = 'No files service';
emptyNode.body = 'Service note without attachments.';

const longParagraph = 'Verify every input before publishing the model package to the active runtime profile. '.repeat(14);
const docs = {
  runbook: [
    '# Publish the scoring service',
    '',
    '## Prepare inputs',
    longParagraph,
    '## Assemble delivery',
    longParagraph,
    '## Hand off to the operator',
    longParagraph,
  ].join('\n'),
  reference: [
    '# Rollout policy delivery',
    '',
    '## Active model admission',
    longParagraph,
    '## Archived release checks',
    longParagraph,
  ].join('\n'),
  comparison: [
    '# Release checks for the scoring service',
    '',
    '## 0. Methodology amendments',
    longParagraph,
    '### 0.1. First revision',
    longParagraph,
    '## 1. Hypothesis and candidates',
    longParagraph,
  ].join('\n'),
  singleDoc: '# Worker single guide\n\n## Runtime checks\n\nVerify queue depth.',
};

const htmlToken = 'Y29udGV4dA.' + 'a'.repeat(43);
const htmlHref = `/html/demo/reports/release-summary.html?t=${htmlToken}`;
const htmlFrameHref = `/html-frame/demo/reports/release-summary.html?t=${htmlToken}`;

model.reading = {
  files: {
    runbook: { kind: 'original', sourcePath: 'docs/ops/runbooks/publish-score-service.md' },
    reference: { kind: 'original', sourcePath: 'docs/reference/rollout-policy-delivery-guide.md' },
    comparison: { kind: 'original', sourcePath: 'experiments/v5-models/20261211-run9-v5-gates-comparison.md' },
    noPath: { kind: 'markdown', name: 'embedded-checklist.md', text: '# Embedded checklist\n\n## Checks\n\nVerify counts.', images: {} },
    htmlReport: { kind: 'original', sourcePath: 'reports/release-summary.html' },
    singleFile: { kind: 'original', sourcePath: 'docs/workers/single-file-worker-runbook.md' },
  },
  items: {
    api: ['runbook', 'reference', 'comparison', 'noPath', 'htmlReport'],
    worker: ['singleFile'],
  },
  fragments: {
    api: { comparison: '1-hypothesis-and-candidates' },
  },
};

model.nodes.push({ ...apiNode, id: 'many', label: 'Compare results' });
model.reading.items.many = Array.from({ length: readingLimits.perItem }, (_, index) => {
  const id = 'report-' + index;
  model.reading.files[id] = { kind: 'markdown', name: id + '.md',
    sourcePath: 'experiments/run-' + index + '/' + (index === 0 ? 'previous-releases/'.repeat(8) : '')
      + 'checks/compare-results-for-window-2026-12-16.md',
    text: '# Report ' + index, images: {} };
  return id;
});

const indexes = indexModel(model);
const calls = { copy: [], zed: [], reveal: [], previewHtml: [] };

Object.defineProperty(navigator, 'clipboard', {
  configurable: true,
  value: {
    async writeText(text) {
      calls.copy.push(text);
    },
  },
});

const localBinding = {
  fileManagerName: 'Finder',
  originals: {
    runbook: 'available',
    reference: 'available',
    comparison: 'available',
    htmlReport: 'Zed unavailable for HTML.',
    singleFile: 'available',
  },
  originalReveals: {
    runbook: 'available',
    reference: 'available',
    comparison: 'available',
    htmlReport: 'Folder unavailable for HTML.',
    singleFile: 'available',
  },
  originalHtmlUrls: {
    'file:htmlReport': htmlHref,
  },
  originalHtmlFrameUrls: {
    'file:htmlReport': htmlFrameHref,
  },
  originalHtmlMeta: {
    'file:htmlReport': { size: 59392 },
  },
  client: {
    async readOriginalMarkdown(id) {
      if (id === 'runbook') return docs.runbook;
      if (id === 'reference') return docs.reference;
      if (id === 'comparison') return docs.comparison;
      if (id === 'singleFile') return docs.singleDoc;
      throw new Error('Unexpected file ' + id);
    },
    async openOriginal(id, sourcePath, line) {
      calls.zed.push({ id, sourcePath, line: line ?? null });
    },
    async revealOriginal(id, sourcePath) {
      calls.reveal.push({ id, sourcePath });
    },
  },
};

const sharedBinding = {
  shared: true,
  originalHtmlUrls: {
    'file:htmlReport': htmlHref,
  },
  originalHtmlFrameUrls: {
    'file:htmlReport': htmlFrameHref,
  },
  originalHtmlMeta: {
    'file:htmlReport': { size: 59392 },
  },
  client: {
    readOriginalMarkdown: localBinding.client.readOriginalMarkdown,
    openOriginal: localBinding.client.openOriginal,
    revealOriginal: localBinding.client.revealOriginal,
  },
};

function Harness() {
  const [entries, setEntries] = useState([{ focus: { kind: 'node', id: 'api' }, initialMaterialId: undefined }]);
  const [mode, setMode] = useState('local');
  const captureStateRef = useRef(null);
  const current = entries.at(-1);
  const focus = current.focus;

  window.pickerFixture = {
    calls,
    setMode,
    inspect(id, initialMaterialId) {
      setEntries([{ focus: { kind: 'node', id }, initialMaterialId }]);
    },
    navigate(next) {
      const state = captureStateRef.current?.();
      setEntries(prev => [...prev.slice(0, -1), { ...prev.at(-1), restoreState: state }, { focus: next }]);
    },
  };

  return <div className="lm-viewer" style={{ height: '760px' }}>
    <div className="lm-viewer-stage" tabIndex={0}>
      <Inspector
        model={model}
        indexes={indexes}
        focus={focus}
        initialMaterialId={current.initialMaterialId}
        originalBinding={mode === 'shared' ? sharedBinding : localBinding}
        historyLength={entries.length - 1}
        restoreState={current.restoreState}
        captureStateRef={captureStateRef}
        onSaveTemplate={() => 'added'}
        onToggleBranch={id => { calls.branch = id; }}
        branchExpanded
        onPreviewHtml={(file, frameHref, href) => calls.previewHtml.push({ sourcePath: file.sourcePath, frameHref, href })}
        onBack={() => setEntries(prev => prev.length > 1 ? prev.slice(0, -1) : prev)}
      />
    </div>
  </div>;
}

createRoot(document.querySelector('#root')).render(<Harness />);
