import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateDiagramChecks } from '../../src/authoring/diagramChecks.js';
import { compileDiagramSource } from '../../src/authoring/diagramSource.js';
import { compileDrawSceneSource, validateDrawSceneSource } from '../../src/authoring/drawSceneSource.js';
import {
  captureAuthoredNoteNodeIds,
  evaluateInspectorPolicy,
  inspectorPolicyWarnings,
} from '../../src/authoring/inspectorPolicy.js';
import { parseAndValidate } from '../../src/contract/index.js';
import { TASK_CARD_PROFILE } from '../../src/contract/diagramPresentation.js';

function baseMeasurement() {
  return {
    fontsAvailable: true,
    overflows: [],
    fitZoom: 1,
    viewport: { width: 1600, height: 1000 },
    text: {
      name: { minRenderedPx: 14, minSceneUnits: 14 },
      body: { minRenderedPx: 11, minSceneUnits: 11 },
    },
  };
}

function emptyScene() {
  return { type: 'excalidraw', version: 2, elements: [], appState: {}, files: {} };
}

function cardModel({ nodes, relations = [], reading }) {
  const { model } = compileDiagramSource({
    schemaVersion: 1,
    id: 'policy-test',
    title: 'Policy Test',
    profile: 'editorial-v5',
    layout: { mode: 'auto' },
    nodes,
    relations,
  });
  return reading ? parseAndValidate({ ...model, reading }) : model;
}

function drawSceneModel({ nodes, relations = [], reading }) {
  const elements = [
    ...nodes.map((node, index) => ({
      id: `el-${node.id}`,
      type: 'rectangle',
      x: index * 200,
      y: 0,
      width: 140,
      height: 60,
      angle: 0,
      strokeColor: '#1e1e1e',
      backgroundColor: 'transparent',
      fillStyle: 'solid',
      strokeWidth: 1,
      strokeStyle: 'solid',
      roughness: 0,
      opacity: 100,
      groupIds: [],
      frameId: null,
      roundness: null,
      seed: index + 1,
      version: 1,
      versionNonce: 1,
      isDeleted: false,
      boundElements: null,
      updated: 1,
      link: null,
      locked: false,
      customData: { locusSemanticId: node.id },
    })),
    ...relations.map((rel, index) => ({
      id: `el-${rel.id}`,
      type: 'arrow',
      x: 0,
      y: 100 + index * 20,
      width: 100,
      height: 0,
      points: [[0, 0], [100, 0]],
      angle: 0,
      strokeColor: '#1e1e1e',
      backgroundColor: 'transparent',
      fillStyle: 'solid',
      strokeWidth: 1,
      strokeStyle: 'solid',
      roughness: 0,
      opacity: 100,
      groupIds: [],
      frameId: null,
      roundness: null,
      seed: 100 + index,
      version: 1,
      versionNonce: 1,
      isDeleted: false,
      boundElements: null,
      updated: 1,
      link: null,
      locked: false,
    })),
  ];
  const source = validateDrawSceneSource({
    schemaVersion: 1,
    id: 'scene-policy-test',
    title: 'Scene Policy Test',
    profile: 'draw-scene-v1',
    scene: { ...emptyScene(), elements },
    nodes,
    relations: relations.map(rel => ({ ...rel, elementIds: [`el-${rel.id}`] })),
  });
  const { model } = compileDrawSceneSource(source, null, { validated: true });
  return { source, model: reading ? parseAndValidate({ ...model, reading }) : model };
}

test('DETAILS_MISSING accepts linked .md/.markdown originals and still flags .html originals and empty elements (card + draw-scene-v1)', () => {
  const card = cardModel({
    nodes: [
      { id: 'n-md', label: 'MD Node', kind: 'component', body: 'Short responsibility' },
      { id: 'n-markdown', label: 'Markdown Node', kind: 'component', body: 'Short responsibility' },
      { id: 'n-html', label: 'HTML Node', kind: 'component', body: 'Short responsibility' },
      { id: 'n-empty', label: 'Empty Node', kind: 'component', body: 'Short responsibility' },
      { id: 'n-ext', label: 'External', kind: 'system', external: true },
    ],
    relations: [
      { id: 'r-md', from: 'n-md', to: 'n-markdown', label: 'feeds' },
      { id: 'r-html', from: 'n-html', to: 'n-empty', label: 'calls' },
    ],
    reading: {
      files: {
        f1: { kind: 'original', sourcePath: 'docs/a.md' },
        f2: { kind: 'original', sourcePath: 'docs/b.markdown' },
        f3: { kind: 'original', sourcePath: 'docs/c.html' },
      },
      items: {
        'n-md': ['f1'],
        'n-markdown': ['f2'],
        'n-html': ['f3'],
        'r-md': ['f1'],
        'r-html': ['f3'],
      },
    },
  });
  const cardEval = evaluateDiagramChecks({
    model: card,
    scene: emptyScene(),
    browserMeasurement: baseMeasurement(),
    officialBrowser: true,
  });
  const cardDetails = cardEval.checks.find(row => row.code === 'DETAILS_MISSING');
  assert.equal(cardDetails.passed, false);
  assert.deepEqual(cardDetails.ids.sort(), ['n-empty', 'n-html', 'r-html']);

  const { model: sceneModel } = drawSceneModel({
    nodes: [
      { id: 's-md', label: 'Linked MD' },
      { id: 's-html', label: 'Linked HTML' },
      { id: 's-empty', label: 'Empty' },
    ],
    relations: [
      { id: 'sr-md', from: 's-md', to: 's-html', label: 'sends' },
      { id: 'sr-empty', from: 's-html', to: 's-empty', label: 'drops' },
    ],
    reading: {
      files: {
        f1: { kind: 'original', sourcePath: 'docs/guide.md' },
        f2: { kind: 'original', sourcePath: 'docs/raw.html' },
      },
      items: {
        's-md': ['f1'],
        's-html': ['f2'],
        'sr-md': ['f1'],
      },
    },
  });
  const sceneEval = evaluateDiagramChecks({
    model: sceneModel,
    scene: emptyScene(),
    browserMeasurement: baseMeasurement(),
    officialBrowser: true,
  });
  const sceneDetails = sceneEval.checks.find(row => row.code === 'DETAILS_MISSING');
  assert.equal(sceneDetails.passed, false);
  assert.deepEqual(sceneDetails.ids.sort(), ['s-empty', 's-html', 'sr-empty']);
});

test('captureAuthoredNoteNodeIds distinguishes explicit details (even when equal to body) from fallback card body', () => {
  const cardIds = captureAuthoredNoteNodeIds({
    nodes: [
      { id: 'fallback-only', body: 'Same text' },
      { id: 'explicit-same', body: 'Same text', details: 'Same text' },
      { id: 'explicit-blank', body: 'Same text', details: '   ' },
      { id: 'explicit-diff', body: 'Short', details: 'Detailed note' },
    ],
  }, { isDrawScene: false });
  assert.deepEqual([...cardIds].sort(), ['explicit-diff', 'explicit-same']);

  const sceneIds = captureAuthoredNoteNodeIds({
    nodes: [
      { id: 'body-note', body: 'Inline body' },
      { id: 'details-note', details: 'Inline details' },
      { id: 'empty' },
    ],
  }, { isDrawScene: true });
  assert.deepEqual([...sceneIds].sort(), ['body-note', 'details-note']);
});

test('evaluateInspectorPolicy enforces allow_note, required materials[0], dedicated markdown_dir, anchors, and exclusions', () => {
  const source = {
    nodes: [
      { id: 'note-same', label: 'Same', kind: 'component', body: 'Own text', details: 'Own text' },
      { id: 'fallback-ok', label: 'Fallback', kind: 'component', body: 'Card summary' },
      { id: 'html-first', label: 'HTML First', kind: 'component', body: 'Summary' },
      { id: 'linked-only', label: 'Linked', kind: 'component', body: 'Summary' },
      { id: 'outside-dir', label: 'Outside', kind: 'component', body: 'Summary' },
      { id: 'grouped-anchor', label: 'Grouped', kind: 'component', body: 'Summary' },
      { id: 'ext', label: 'External', kind: 'system', external: true, details: 'External note' },
    ],
    relations: [
      { id: 'r1', from: 'note-same', to: 'fallback-ok', label: 'links', details: 'Edge note' },
    ],
  };
  const reading = {
    files: {
      html: { kind: 'report', name: 'report.html', content: ['HTML summary'] },
      pkgOk: { kind: 'markdown', name: 'materials/components/api.md', text: '# API\n', images: {} },
      pkgGrouped: { kind: 'markdown', name: 'materials/components/suite.md', text: '# Suite\n\n## Child\n', images: {} },
      pkgWrong: { kind: 'markdown', name: 'materials/other/wrong.md', text: '# Wrong\n', images: {} },
      linked: { kind: 'original', sourcePath: 'docs/doc.md' },
    },
    items: {
      'note-same': ['pkgOk'],
      'fallback-ok': ['pkgOk'],
      'html-first': ['html', 'pkgOk'],
      'linked-only': ['linked'],
      'outside-dir': ['pkgWrong'],
      'grouped-anchor': ['pkgGrouped'],
    },
    fragments: {
      'grouped-anchor': { pkgGrouped: 'child' },
    },
  };
  const model = cardModel({ ...source, reading });
  const authoredNoteNodeIds = captureAuthoredNoteNodeIds(source, { isDrawScene: false });

  // allow_note = false + optional => effectiveMarkdown = required
  const reqChecks = evaluateInspectorPolicy({
    model,
    authoredNoteNodeIds,
    inspectorPolicy: { allow_note: false, markdown: 'optional', markdown_dir: 'materials/components' },
  });
  const noteRow = reqChecks.find(row => row.code === 'INSPECTOR_NOTE_DISALLOWED');
  assert.equal(noteRow.severity, 'warning');
  assert.deepEqual(noteRow.ids, ['note-same']);
  const missRow = reqChecks.find(row => row.code === 'INSPECTOR_MARKDOWN_MISSING');
  assert.equal(missRow.severity, 'warning');
  assert.deepEqual(missRow.ids, ['html-first']);
  assert.equal(reqChecks.some(row => row.code === 'INSPECTOR_MARKDOWN_LOCATION'), false);

  // dedicated mode checks packaged topic-local location under markdown_dir, skips missing nodes, allows anchors.
  const dedChecks = evaluateInspectorPolicy({
    model,
    authoredNoteNodeIds,
    inspectorPolicy: { allow_note: false, markdown: 'dedicated', markdown_dir: 'materials/components' },
  });
  const locRow = dedChecks.find(row => row.code === 'INSPECTOR_MARKDOWN_LOCATION');
  assert.equal(locRow.severity, 'warning');
  assert.deepEqual(locRow.ids.sort(), ['linked-only', 'outside-dir']);
  assert.ok(!locRow.ids.includes('html-first'));
  assert.ok(!locRow.ids.includes('grouped-anchor'));

  const warnings = inspectorPolicyWarnings(dedChecks);
  assert.equal(warnings.length, 3);
  assert.ok(warnings.every(w => w.severity === 'warning'));
  assert.match(warnings.find(w => w.code === 'INSPECTOR_MARKDOWN_LOCATION').message, /materials\/components\//);

  // TASK_CARD_PROFILE is excluded.
  const taskModel = { ...model, presentationProfile: TASK_CARD_PROFILE };
  assert.deepEqual(evaluateInspectorPolicy({
    model: taskModel,
    authoredNoteNodeIds,
    inspectorPolicy: { allow_note: false, markdown: 'dedicated', markdown_dir: 'materials' },
  }), []);
});
