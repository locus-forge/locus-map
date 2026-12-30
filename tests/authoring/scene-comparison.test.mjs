import test from 'node:test';
import assert from 'node:assert/strict';
import { documentInput } from '../fixtures/document.mjs';
import { sceneFor } from '../adapter/helpers.js';
import { projectView } from '../../src/adapter/chain.js';
import { saveChainBundle, loadChainBundle, loadChainBundleForRebuild } from '../../src/bundle/chain.js';
import { compareMapDocuments } from '../../src/authoring/sceneComparison.mjs';

const admitted = async (input) => loadChainBundle(await saveChainBundle(input));
function redraw(input) {
  input.scenes = Object.fromEntries(
    input.chain.views.map((view) => [view.id, sceneFor(projectView(input.model, input.chain, view.id))]),
  );
  return input;
}

test('saved style, geometry, routes and annotations are separate from semantic changes', async () => {
  const original = documentInput();
  const previous = structuredClone(original);
  for (const element of previous.scenes.overview.elements) {
    element.x += 40;
    element.y += 30;
    if (element.type === 'rectangle') element.strokeColor = '#ff0000';
    if (element.type === 'arrow' && element.customData?.locusMap?.kind === 'edge')
      element.points = element.points.map(([x, y], index) => [x, y + (index ? 10 : 0)]);
  }
  previous.scenes.overview.elements.push({
    id: 'old-note',
    type: 'line',
    x: 20,
    y: 20,
    width: 50,
    height: 0,
    points: [
      [0, 0],
      [50, 0],
    ],
  });
  const report = compareMapDocuments({
    previous: await admitted(previous),
    candidate: await admitted(original),
  });
  assert.equal(report.semantic.equal, true);
  assert.equal(report.presentation.equal, false);
  const rows = report.presentation.views.changed[0].elements;
  assert.ok(rows.changed.some((row) => row.fields.some((field) => field.field === 'strokeColor')));
  assert.ok(rows.changed.some((row) => row.fields.some((field) => field.field === 'points')));
  assert.ok(rows.removed.includes('unmapped:old-note'));
  assert.ok(report.untransferred.elements[0].unmappedElementIds.includes('old-note'));
  assert.equal(report.automaticTransfer, false);
  assert.equal(report.origin, 'unknown');
});

test('seed is a drawing parameter while revision counters alone are ignored', async () => {
  const before = documentInput(),
    after = structuredClone(before);
  for (const element of after.scenes.overview.elements) {
    element.version = (element.version ?? 0) + 1;
    element.versionNonce = 42;
    element.updated = 123;
  }
  assert.equal(
    compareMapDocuments({ previous: await admitted(before), candidate: await admitted(after) }).presentation
      .equal,
    true,
  );
  const shape = before.scenes.overview.elements.find((element) => element.type === 'rectangle');
  const next = after.scenes.overview.elements.find((element) => element.id === shape.id);
  shape.roughness = next.roughness = 2;
  shape.seed = 101;
  next.seed = 202;
  const result = compareMapDocuments({ previous: await admitted(before), candidate: await admitted(after) });
  assert.equal(result.semantic.equal, true);
  assert.equal(result.presentation.equal, false);
  assert.ok(
    result.presentation.views.changed[0].elements.changed.some((row) =>
      row.fields.some((field) => field.field === 'seed'),
    ),
  );
});

test('condition and new canonical entity are semantic changes, not coordinate repairs', async () => {
  const previous = documentInput(),
    candidate = structuredClone(previous);
  candidate.model.edges[0].condition = 'Different material condition';
  candidate.model.nodes.push({ ...structuredClone(candidate.model.nodes[0]), id: 'additional' });
  candidate.chain.views[0].nodeIds.push('additional');
  candidate.chain.views[0].maxNodes++;
  const result = compareMapDocuments({
    previous: await admitted(previous),
    candidate: await admitted(redraw(candidate)),
  });
  assert.equal(result.semantic.equal, false);
  assert.deepEqual(result.semantic.model.nodes.added, ['additional']);
  assert.ok(result.semantic.model.edges.changed[0].fields.some((field) => field.field === 'condition'));
  assert.ok(result.semantic.chain.views.changed.length);
});

test('all navigation triggers survive identity comparison and membership order alone is equal', async () => {
  const before = documentInput();
  before.chain.views.push({ ...structuredClone(before.chain.views[0]), id: 'detail' });
  before.chain.links = before.model.nodes
    .slice(0, 2)
    .map((node) => ({ fromViewId: 'overview', trigger: node.id, toViewId: 'detail' }));
  redraw(before);
  const after = structuredClone(before);
  after.chain.links = after.chain.links.slice(0, 1);
  const result = compareMapDocuments({ previous: await admitted(before), candidate: await admitted(after) });
  assert.equal(result.semantic.chain.links.removed.length, 1);
  const reordered = documentInput();
  reordered.chain.views[0].nodeIds.reverse();
  reordered.chain.views[0].edgeIds.reverse();
  assert.equal(
    compareMapDocuments({ previous: await admitted(documentInput()), candidate: await admitted(reordered) })
      .semantic.equal,
    true,
  );
});

test('visible element order and view removal remain observable', async () => {
  const before = documentInput();
  before.chain.views.push({ ...structuredClone(before.chain.views[0]), id: 'detail' });
  before.chain.links = [{ fromViewId: 'overview', trigger: before.model.nodes[0].id, toViewId: 'detail' }];
  redraw(before);
  const after = documentInput();
  after.scenes.overview.elements.reverse();
  const result = compareMapDocuments({ previous: await admitted(before), candidate: await admitted(after) });
  assert.deepEqual(result.presentation.views.removed, ['detail']);
  assert.ok(result.presentation.views.changed[0].order);
});

test('unsupported mapping and changed model identity never invent scene correspondence', async () => {
  const previous = JSON.parse(await saveChainBundle(documentInput()));
  previous.manifest.semanticMappingVersion = 42;
  const result = compareMapDocuments({
    previous: await loadChainBundleForRebuild(JSON.stringify(previous)),
    candidate: await admitted(documentInput()),
  });
  assert.equal(result.semantic.equal, true);
  assert.equal(result.presentation.status, 'unverified');
  assert.equal(result.untransferred.elements, null);
  const other = documentInput();
  other.model.id = 'different-document';
  assert.equal(
    compareMapDocuments({ previous: await admitted(documentInput()), candidate: await admitted(other) })
      .presentation.reason,
    'different-model-identity',
  );
});
