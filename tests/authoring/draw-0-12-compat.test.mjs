import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { Scene, SCENE_EPOCH, inspectSceneQuality } from '@locus-forge/locus-draw';
import { DRAW_SCENE_PROFILE } from '../../src/contract/presentationProfile.js';
import { createChainBundle, loadChainBundle } from '../../src/bundle/chain.js';
import { findSemanticElement, inspectSavedSemanticScene } from '../../src/adapter/index.js';
import { resolveHit } from '../../src/viewer/interaction.js';
import { runMjsDiagramSource } from '../../src/authoring/canvasSource.mjs';
import { compileDrawSceneSource, prepareDrawSceneExport } from '../../src/authoring/drawSceneSource.js';
import { extractInlineMaterials } from '../../src/authoring/readDetailsFiles.mjs';

test('draw-scene-v1 builds classic sequence.interaction with async messages into a valid Map bundle', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'locus-draw-0-12-seq-'));
  try {
    const filePath = join(dir, 'classic-sequence.mjs');
    const sourceText = `import { buildDiagramSpec } from '@locus-forge/locus-draw';

export default () => {
  const built = buildDiagramSpec({
    template: 'sequence.interaction',
    presentation: 'classic',
    title: 'Async order dispatch',
    participants: [
      { id: 'client', name: 'Client' },
      { id: 'gateway', name: 'Gateway' },
      { id: 'worker', name: 'Worker' },
    ],
    messages: [
      { id: 'submit', from: 'client', to: 'gateway', label: 'POST /orders', kind: 'call' },
      { id: 'enqueue', from: 'gateway', to: 'worker', label: 'order.queued', kind: 'async' },
      { id: 'ack', from: 'gateway', to: 'client', label: '202 Accepted', kind: 'return' },
    ],
  });
  if (!built.ok) {
    throw new Error('Failed to build classic sequence spec: ' + JSON.stringify(built.diagnostics));
  }
  const byId = new Map(built.scene.elements.map(el => [el.id, el]));
  return {
    schemaVersion: 1,
    id: 'async-order-dispatch',
    title: 'Async order dispatch',
    question: 'How does the gateway dispatch asynchronous order work?',
    scene: built.scene,
    nodes: built.metadata.participants.map(participant => ({
      id: participant.id,
      label: participant.name,
      elements: participant.elementIds.map(id => byId.get(id)).filter(Boolean),
      details: \`Participant \${participant.name} in the classic sequence.\`,
    })),
    relations: built.metadata.messages.map(message => ({
      id: message.id,
      from: message.from,
      to: message.to,
      label: message.label,
      elements: message.elementIds.map(id => byId.get(id)).filter(Boolean),
      details: \`\${message.kind}: \${message.label}\`,
    })),
  };
};
`;
    await writeFile(filePath, sourceText, 'utf8');

    const executed = await runMjsDiagramSource({
      filePath,
      bytes: Buffer.from(sourceText, 'utf8'),
      extractMaterials: extractInlineMaterials,
    });
    const { model, chain, scene } = compileDrawSceneSource(executed.source, executed.drawBindings, { validated: true });

    assert.equal(model.presentationProfile, DRAW_SCENE_PROFILE);
    assert.deepEqual(model.nodes.map(node => node.id), ['client', 'gateway', 'worker']);
    assert.deepEqual(model.edges.map(edge => edge.id), ['submit', 'enqueue', 'ack']);

    const bundle = await createChainBundle({ model, chain, scenes: { [model.id]: scene } });
    assert.equal(bundle.manifest.version, 4);
    assert.equal(bundle.manifest.semanticMappingVersion, 2);

    const loaded = await loadChainBundle(JSON.stringify(bundle));
    const loadedScene = loaded.scenes[loaded.model.id];
    assert.equal(inspectSavedSemanticScene(loaded.model, loadedScene, { baselineScene: loadedScene }).valid, true);

    const callArrow = findSemanticElement(loadedScene.elements, 'edge', 'submit', 'arrow');
    const asyncArrow = findSemanticElement(loadedScene.elements, 'edge', 'enqueue', 'arrow');
    const returnArrow = findSemanticElement(loadedScene.elements, 'edge', 'ack', 'arrow');
    assert.equal(callArrow?.strokeStyle, 'solid');
    assert.equal(callArrow?.endArrowhead, 'triangle');
    assert.equal(asyncArrow?.strokeStyle, 'solid');
    assert.equal(asyncArrow?.endArrowhead, 'arrow');
    assert.equal(returnArrow?.strokeStyle, 'dashed');

    const keyText = loadedScene.elements.find(el => el.type === 'text' && el.text.includes('Vertical dashes = lifeline'));
    assert.ok(keyText, 'Classic sequence presentation must include the lifeline key.');

    const gatewayBox = findSemanticElement(loadedScene.elements, 'node', 'gateway');
    assert.ok(gatewayBox);
    const hit = resolveHit(loaded.model, loadedScene.elements, {
      x: gatewayBox.x + gatewayBox.width / 2,
      y: gatewayBox.y + gatewayBox.height / 2,
    });
    assert.equal(hit.valid, true);
    assert.deepEqual(hit.focus, { kind: 'node', id: 'gateway' });

    const quality = inspectSceneQuality(loadedScene);
    assert.ok(quality.metrics.width > 0 && quality.metrics.height > 0);
    assert.deepEqual(quality.findings.filter(f => f.code === 'LABEL_WORD_BUDGET'), []);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('inspectSceneQuality emits zero LABEL_WORD_BUDGET findings for off-card Key, classic sequence key, and ACRONYM glossaries', async () => {
  const scene = new Scene({ style: 'default', seed: 17, now: SCENE_EPOCH, background: '#ffffff' });
  const box = scene.rect(24, 24, 220, 84, { color: '#1f4f6b', backgroundColor: '#edf4f9', roughness: 0 });
  const label = scene.text(44, 54, 'Order Gateway', { size: 16, family: 2, color: '#0f2738' });

  // Each off-card legend/key/glossary exceeds 8 words and would falsely fail LABEL_WORD_BUDGET without Draw 0.12.0 exclusions.
  scene.text(24, 136, 'Key · Blue = sync API call · Dashed = async event · Amber = retry queue', { size: 14, family: 2 });
  scene.text(
    24,
    176,
    'Solid, filled tip = call\nDashed arrow = return\nSolid, open tip = asynchronous send\nVertical dashes = lifeline',
    { size: 14, family: 2 },
  );
  scene.text(
    24,
    276,
    'API = Application Programming Interface · SLA = Service Level Agreement · DLQ = Dead Letter Queue',
    { size: 14, family: 2 },
  );

  const prepared = prepareDrawSceneExport({
    id: 'legend-quality-check',
    title: 'Legend quality check',
    scene,
    nodes: [{ id: 'gateway', label: 'Order Gateway', elements: [box, label], details: 'Routes order requests.' }],
  });
  const { model, chain, scene: compiledScene } = compileDrawSceneSource(prepared.source, prepared.drawBindings);
  const bundle = await createChainBundle({ model, chain, scenes: { [model.id]: compiledScene } });
  const loaded = await loadChainBundle(JSON.stringify(bundle));
  const loadedScene = loaded.scenes[loaded.model.id];

  for (const target of [scene, loadedScene]) {
    const report = inspectSceneQuality(target);
    assert.ok(report.metrics.width > 0 && report.metrics.height > 0);
    assert.equal(report.metrics.maxLabelWords, 2);
    assert.deepEqual(report.findings.filter(f => f.code === 'LABEL_WORD_BUDGET'), []);
  }

  // Positive control: a genuinely wordy off-card non-legend label still triggers LABEL_WORD_BUDGET.
  scene.text(24, 324, 'This deliberately verbose off-card non-legend label clearly exceeds eight plain words', { size: 14, family: 2 });
  const withVerbose = inspectSceneQuality(scene);
  assert.ok(withVerbose.findings.some(f => f.code === 'LABEL_WORD_BUDGET'));
});

test('committed system-architecture.mjs wraps pre-placed Build pipeline and Browser viewer columns under Draw 0.12.0', async () => {
  const filePath = fileURLToPath(
    new URL('../../.locus-map/architecture/system-architecture/system-architecture.mjs', import.meta.url),
  );
  const bytes = await readFile(filePath);
  const executed = await runMjsDiagramSource({
    filePath,
    bytes,
    extractMaterials: extractInlineMaterials,
  });
  const buildTitle = executed.source.scene.elements.find(el => el.type === 'text' && el.text === 'Build pipeline');
  const viewerTitle = executed.source.scene.elements.find(el => el.type === 'text' && el.text === 'Browser viewer');
  assert.ok(buildTitle && viewerTitle);
  assert.ok(buildTitle.x > 100 && buildTitle.y > 300, `Expected Build pipeline header around its column, got (${buildTitle.x}, ${buildTitle.y})`);
  assert.ok(viewerTitle.x > 1000 && viewerTitle.y > 300, `Expected Browser viewer header around its column, got (${viewerTitle.x}, ${viewerTitle.y})`);
});

test('packaged Draw 0.14.0 skill exposes recorded-workflow-routes.md beside drawSkillPath', async () => {
  const drawSkillPath = new URL(import.meta.resolve('@locus-forge/locus-draw/skill'));
  const recordedWorkflowGuide = new URL('references/diagrams-js/recorded-workflow-routes.md', drawSkillPath);
  const resolvedPath = fileURLToPath(recordedWorkflowGuide).replaceAll('\\', '/');
  assert.ok(
    resolvedPath.endsWith('skills/locus-draw/references/diagrams-js/recorded-workflow-routes.md'),
    `Expected recorded-workflow-routes.md under skills/locus-draw, got ${resolvedPath}`,
  );
  const text = await readFile(recordedWorkflowGuide, 'utf8');
  assert.match(text, /# Show recorded workflow steps, decisions and retries/);
  assert.match(text, /WORKFLOW_GRAPH/);
});

test('packaged Draw 0.15.0 skill exposes grouped-sums-and-set-overlap.md beside drawSkillPath', async () => {
  const drawSkillPath = new URL(import.meta.resolve('@locus-forge/locus-draw/skill'));
  const groupedSumsGuide = new URL('references/diagrams-js/grouped-sums-and-set-overlap.md', drawSkillPath);
  const resolvedPath = fileURLToPath(groupedSumsGuide).replaceAll('\\', '/');
  assert.ok(
    resolvedPath.endsWith('skills/locus-draw/references/diagrams-js/grouped-sums-and-set-overlap.md'),
    `Expected grouped-sums-and-set-overlap.md under skills/locus-draw, got ${resolvedPath}`,
  );
  const text = await readFile(groupedSumsGuide, 'utf8');
  assert.match(text, /# Trace grouped sums and compare overlapping sets/);
  assert.match(text, /GROUP BY/);
});
