import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateDiagramChecks } from '../../src/authoring/diagramChecks.js';
import { compileDiagramSource } from '../../src/authoring/diagramSource.js';
import { compileDrawSceneSource, validateDrawSceneSource } from '../../src/authoring/drawSceneSource.js';
import {
  captureAuthoredNoteNodeIds,
  evaluateInspectorPolicy,
  inspectorPolicyWarnings,
  resolveInspectorPolicyMode,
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

test('evaluateInspectorPolicy enforces mode = either | note | document | dedicated, non-Markdown note exception, legacy aliases, anchors, and exclusions', () => {
  const source = {
    nodes: [
      { id: 'note-same', label: 'Same', kind: 'component', body: 'Own text', details: 'Own text' },
      { id: 'note-only', label: 'Note Only', kind: 'component', body: 'Summary', details: 'Inline-only explanation' },
      { id: 'note-html', label: 'Note With HTML', kind: 'component', body: 'Summary', details: 'Context for HTML report' },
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
      'note-html': ['html'],
      'fallback-ok': ['pkgOk'],
      'html-first': ['html', 'pkgOk'],
      'linked-only': ['linked'],
      'outside-dir': ['pkgWrong'],
      'grouped-anchor': ['pkgGrouped'],
      ext: ['pkgOk'],
      r1: ['pkgOk'],
    },
    fragments: {
      'grouped-anchor': { pkgGrouped: 'child' },
    },
  };
  const model = cardModel({ ...source, reading });
  const authoredNoteNodeIds = captureAuthoredNoteNodeIds(source, { isDrawScene: false });

  // mode = "either" (default): flags nodes mixing explicit details + Markdown material,
  // while permitting note-only, document-only, and details + non-Markdown-only (note-html).
  const eitherChecks = evaluateInspectorPolicy({
    model,
    authoredNoteNodeIds,
    inspectorPolicy: { mode: 'either', markdown_dir: 'materials/components' },
  });
  assert.equal(eitherChecks.length, 1);
  assert.equal(eitherChecks[0].code, 'INSPECTOR_MIXED_DESCRIPTION');
  assert.deepEqual(eitherChecks[0].ids, ['note-same']);
  assert.match(inspectorPolicyWarnings(eitherChecks)[0].message, /Keep one text owner per element/);

  // mode = "note": flags internal nodes that attach Markdown materials; allows note-only and note-html.
  const noteModeChecks = evaluateInspectorPolicy({
    model,
    authoredNoteNodeIds,
    inspectorPolicy: { mode: 'note', markdown_dir: 'materials' },
  });
  assert.equal(noteModeChecks.length, 1);
  assert.equal(noteModeChecks[0].code, 'INSPECTOR_MARKDOWN_DISALLOWED');
  assert.deepEqual(noteModeChecks[0].ids.sort(), ['fallback-ok', 'grouped-anchor', 'html-first', 'linked-only', 'note-same', 'outside-dir']);

  // mode = "document" (and legacy allow_note = false + optional): disallows details on nodes and requires materials[0] Markdown.
  assert.equal(resolveInspectorPolicyMode({ allow_note: false, markdown: 'optional' }), 'document');
  const reqChecks = evaluateInspectorPolicy({
    model,
    authoredNoteNodeIds,
    inspectorPolicy: { mode: 'document', markdown_dir: 'materials/components' },
  });
  const noteRow = reqChecks.find(row => row.code === 'INSPECTOR_NOTE_DISALLOWED');
  assert.equal(noteRow.severity, 'warning');
  assert.deepEqual(noteRow.ids.sort(), ['note-html', 'note-only', 'note-same']);
  const missRow = reqChecks.find(row => row.code === 'INSPECTOR_MARKDOWN_MISSING');
  assert.equal(missRow.severity, 'warning');
  assert.deepEqual(missRow.ids.sort(), ['html-first', 'note-html', 'note-only']);
  assert.equal(reqChecks.some(row => row.code === 'INSPECTOR_MARKDOWN_LOCATION'), false);

  // mode = "dedicated": checks packaged topic-local location under markdown_dir, skips missing nodes, allows anchors.
  const dedChecks = evaluateInspectorPolicy({
    model,
    authoredNoteNodeIds,
    inspectorPolicy: { mode: 'dedicated', markdown_dir: 'materials/components' },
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
    inspectorPolicy: { mode: 'dedicated', markdown_dir: 'materials' },
  }), []);

  // Object.prototype node identifiers (toString, valueOf, hasOwnProperty) without reading assignments never throw,
  // including when a prototype-named node has no distinct details (triggering hasInspectorReadingMaterial + DETAILS_MISSING).
  const protoSource = {
    nodes: [
      { id: 'toString', label: 'Formatter', kind: 'component', body: 'Formats output', details: 'Explicit note on toString' },
      { id: 'valueOf', label: 'Evaluator', kind: 'component', body: 'Evaluates value' },
      { id: 'hasOwnProperty', label: 'Guard', kind: 'component', body: 'Checks key' },
    ],
    relations: [],
  };
  const protoModel = cardModel({
    ...protoSource,
    reading: {
      files: { md: { kind: 'markdown', name: 'materials/value.md', text: '# Value\n', images: {} } },
      items: { valueOf: ['md'] },
    },
  });
  const protoAuthored = captureAuthoredNoteNodeIds(protoSource, { isDrawScene: false });
  for (const mode of ['either', 'note', 'document', 'dedicated']) {
    const protoEval = evaluateDiagramChecks({
      model: protoModel,
      scene: emptyScene(),
      browserMeasurement: baseMeasurement(),
      officialBrowser: true,
      authoredNoteNodeIds: protoAuthored,
      inspectorPolicy: { mode, markdown_dir: 'materials' },
    });
    assert.ok(Array.isArray(protoEval.checks), `mode=${mode} must not crash on Object.prototype node IDs`);
    const detailsMissing = protoEval.checks.find(row => row.code === 'DETAILS_MISSING');
    assert.equal(detailsMissing.passed, false, `mode=${mode} must flag DETAILS_MISSING for unassigned prototype node without details`);
    assert.deepEqual(detailsMissing.ids, ['hasOwnProperty']);
  }
  assert.equal(
    evaluateInspectorPolicy({ model: protoModel, authoredNoteNodeIds: protoAuthored, inspectorPolicy: { mode: 'either' } })[0].passed,
    true,
  );
});

test('evaluateInspectorPolicy supports markdown_dir = "." and topic-local linked { original } / { sourcePath } in dedicated mode', () => {
  const source = {
    nodes: [
      { id: 'pkg-root', label: 'Pkg Root', kind: 'component', body: 'Summary' },
      { id: 'pkg-domain', label: 'Pkg Domain', kind: 'component', body: 'Summary' },
      { id: 'pkg-materials', label: 'Pkg Materials', kind: 'component', body: 'Summary' },
      { id: 'pkg-leaf-reserved-name', label: 'Leaf Name', kind: 'component', body: 'Summary' },
      { id: 'pkg-drafts', label: 'Pkg Drafts', kind: 'component', body: 'Summary' },
      { id: 'pkg-nested-drafts', label: 'Pkg Nested Drafts', kind: 'component', body: 'Summary' },
      { id: 'pkg-nested-node-modules', label: 'Pkg Nested Node Modules', kind: 'component', body: 'Summary' },
      { id: 'pkg-materials-drafts', label: 'Pkg Materials Drafts', kind: 'component', body: 'Summary' },
      { id: 'pkg-artifacts', label: 'Pkg Artifacts', kind: 'component', body: 'Summary' },
      { id: 'linked-domain', label: 'Linked Domain', kind: 'component', body: 'Summary' },
      { id: 'linked-materials', label: 'Linked Materials', kind: 'component', body: 'Summary' },
      { id: 'linked-drafts', label: 'Linked Drafts', kind: 'component', body: 'Summary' },
      { id: 'linked-nested-pycache', label: 'Linked Nested Pycache', kind: 'component', body: 'Summary' },
      { id: 'linked-outside', label: 'Linked Outside', kind: 'component', body: 'Summary' },
      { id: 'linked-sibling-topic', label: 'Linked Sibling', kind: 'component', body: 'Summary' },
    ],
    relations: [],
  };
  const reading = {
    files: {
      pkgRoot: { kind: 'markdown', name: 'overview.md', text: '# Overview\n', images: {} },
      pkgDomain: { kind: 'markdown', name: 'direction-a/w3/exp.md', text: '# W3\n', images: {} },
      pkgMaterials: { kind: 'markdown', name: 'materials/legacy.md', text: '# Legacy\n', images: {} },
      pkgLeafReservedName: { kind: 'markdown', name: 'direction-a/source.md', text: '# Source overview\n', images: {} },
      pkgDrafts: { kind: 'markdown', name: 'drafts/v1/wip.md', text: '# WIP\n', images: {} },
      pkgNestedDrafts: { kind: 'markdown', name: 'direction-a/drafts/v1/wip.md', text: '# Nested WIP\n', images: {} },
      pkgNestedNodeModules: { kind: 'markdown', name: 'direction-a/node_modules/pkg/readme.md', text: '# Pkg\n', images: {} },
      pkgMaterialsDrafts: { kind: 'markdown', name: 'materials/drafts/wip.md', text: '# Materials WIP\n', images: {} },
      pkgArtifacts: { kind: 'markdown', name: 'artifacts/build.md', text: '# Build\n', images: {} },
      linkedDomain: { kind: 'original', sourcePath: '.locus-map/experiment-list/direction-a/w3/live.md' },
      linkedMaterials: { kind: 'original', sourcePath: '.locus-map/experiment-list/materials/live.md' },
      linkedDrafts: { kind: 'original', sourcePath: '.locus-map/experiment-list/drafts/v1/live.md' },
      linkedNestedPycache: { kind: 'original', sourcePath: '.locus-map/experiment-list/direction-a/__pycache__/note.md' },
      linkedOutside: { kind: 'original', sourcePath: 'docs/guide.md' },
      linkedSibling: { kind: 'original', sourcePath: '.locus-map/experiment-list-2/direction-a/live.md' },
    },
    items: {
      'pkg-root': ['pkgRoot'],
      'pkg-domain': ['pkgDomain'],
      'pkg-materials': ['pkgMaterials'],
      'pkg-leaf-reserved-name': ['pkgLeafReservedName'],
      'pkg-drafts': ['pkgDrafts'],
      'pkg-nested-drafts': ['pkgNestedDrafts'],
      'pkg-nested-node-modules': ['pkgNestedNodeModules'],
      'pkg-materials-drafts': ['pkgMaterialsDrafts'],
      'pkg-artifacts': ['pkgArtifacts'],
      'linked-domain': ['linkedDomain'],
      'linked-materials': ['linkedMaterials'],
      'linked-drafts': ['linkedDrafts'],
      'linked-nested-pycache': ['linkedNestedPycache'],
      'linked-outside': ['linkedOutside'],
      'linked-sibling-topic': ['linkedSibling'],
    },
  };
  const model = cardModel({ ...source, reading });
  const topicSourcePrefix = '.locus-map/experiment-list';

  // markdown_dir = "." allows topic-root, semantic domain subfolders, and materials/ (packaged or topic-local linked),
  // while rejecting lifecycle folders (drafts/, artifacts/) and linked files outside the topic.
  const dotChecks = evaluateInspectorPolicy({
    model,
    inspectorPolicy: { allow_note: true, markdown: 'dedicated', markdown_dir: '.' },
    topicSourcePrefix,
  });
  const dotLoc = dotChecks.find(row => row.code === 'INSPECTOR_MARKDOWN_LOCATION');
  assert.equal(dotLoc.passed, false);
  assert.deepEqual(dotLoc.ids.sort(), [
    'linked-drafts', 'linked-nested-pycache', 'linked-outside', 'linked-sibling-topic',
    'pkg-artifacts', 'pkg-drafts', 'pkg-materials-drafts', 'pkg-nested-drafts', 'pkg-nested-node-modules',
  ]);
  const dotWarning = inspectorPolicyWarnings(dotChecks).find(w => w.code === 'INSPECTOR_MARKDOWN_LOCATION');
  assert.match(dotWarning.message, /inside this topic folder \(outside reserved lifecycle folders\)/);

  // Specific markdown_dir = "materials" accepts both packaged and topic-local linked files under materials/,
  // while still rejecting nested reserved lifecycle directories such as materials/drafts/.
  const matChecks = evaluateInspectorPolicy({
    model,
    inspectorPolicy: { allow_note: true, markdown: 'dedicated', markdown_dir: 'materials' },
    topicSourcePrefix,
  });
  const matLoc = matChecks.find(row => row.code === 'INSPECTOR_MARKDOWN_LOCATION');
  assert.ok(!matLoc.ids.includes('pkg-materials'));
  assert.ok(!matLoc.ids.includes('linked-materials'));
  assert.ok(matLoc.ids.includes('pkg-materials-drafts'));
  assert.ok(matLoc.ids.includes('pkg-domain'));
  assert.ok(matLoc.ids.includes('linked-domain'));

  // topicSourcePrefix = "" (topic directory equals source root) still enforces subfolder and lifecycle checks.
  const rootPrefixModel = cardModel({
    nodes: [
      { id: 'ok', label: 'OK', kind: 'component', body: 'Summary' },
      { id: 'bad', label: 'Bad', kind: 'component', body: 'Summary' },
    ],
    reading: {
      files: {
        ok: { kind: 'original', sourcePath: 'direction-a/note.md' },
        bad: { kind: 'original', sourcePath: 'source/helper.md' },
      },
      items: { ok: ['ok'], bad: ['bad'] },
    },
  });
  const rootChecks = evaluateInspectorPolicy({
    model: rootPrefixModel,
    inspectorPolicy: { allow_note: true, markdown: 'dedicated', markdown_dir: '.' },
    topicSourcePrefix: '',
  });
  assert.deepEqual(rootChecks.find(row => row.code === 'INSPECTOR_MARKDOWN_LOCATION').ids, ['bad']);
});
