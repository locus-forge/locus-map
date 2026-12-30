import test from 'node:test';
import { presentationLabels } from '../../src/adapter/cards/labels.js';
import { cyrillicName } from '../fixtures/unicode.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSceneSkeleton as createSceneSkeletonRaw, inspectSemanticDrift as inspectSemanticDriftRaw, semanticElementId } from '../../src/adapter/index.js';
import { isGuideElement } from '../../src/adapter/presentation.js';
import { saveBundle, loadBundle } from '../../src/bundle/index.js';
import { sceneFor } from './helpers.js';
import { layoutEngines } from '../setup.mjs';

const createSceneSkeleton = input => createSceneSkeletonRaw(input, layoutEngines);
const inspectSemanticDrift = (model, scene) => inspectSemanticDriftRaw(model, scene, layoutEngines);
const fixture = family => JSON.parse(readFileSync(new URL(`../fixtures/layouts/${family}.json`, import.meta.url)));

test('layout fixtures use explained-v4 tiered nodes and a model-backed guide', () => {
  for (const family of ['semantic', 'component', 'sequence', 'decision']) {
    const model = fixture(family), skeleton = createSceneSkeleton(model);
    assert.ok(model.nodes.every(node => node.technical?.presentation === 'explained-v4'));
    assert.ok(skeleton.some(element => isGuideElement(model, element)));
    for (const node of model.nodes) {
      const shape = skeleton.find(element => element.id === semanticElementId('node', node.id));
      const name = skeleton.find(element => element.id === semanticElementId('node', node.id, 'name'));
      assert.equal(shape.label, undefined);
      assert.equal(name.originalText, node.label);
    }
  }
});

test('layout fixtures retain canonical names and semantic drift protection', async () => {
  for (const family of ['semantic', 'component', 'sequence', 'decision']) {
    const model = fixture(family), before = structuredClone(model);
    const skeleton = createSceneSkeleton(model);
    assert.deepEqual(model, before);
    for (const node of model.nodes) {
      const name = skeleton.find(element => element.id === semanticElementId('node', node.id, 'name'));
      assert.equal(name.originalText, node.label);
    }
    const scene = sceneFor(model);
    assert.deepEqual(inspectSemanticDrift(model, scene), { valid: true, diagnostics: [] });
    const reopened = await loadBundle(await saveBundle({ model, scene }));
    assert.deepEqual(inspectSemanticDrift(model, reopened.scene), { valid: true, diagnostics: [] });
  }
});

test('missing explained-v4 markers are refused before adapter output', () => {
  const model = fixture('semantic');
  model.nodes.forEach(node => { delete node.technical.presentation; });
  assert.throws(() => createSceneSkeleton(model), error => error.diagnostics?.some(item => item.code === 'PRESENTATION_REQUIRED'
    && item.path === '/nodes' && item.message.includes('explained-v4')));
});

test('v4 rejects unsupported presentation languages', () => {
  const model = fixture('semantic');
  model.nodes[0].technical.language = 'fr';
  assert.throws(() => createSceneSkeleton(model), error => error.diagnostics.some(item => item.code === 'PRESENTATION_LANGUAGE'));
});

test('explicit Russian presentation retains canonical roles and full text through save and reopen', async () => {
  const model = fixture('semantic');
  const labels = presentationLabels('ru');
  assert.match(labels.types.Person, /\p{Script=Cyrillic}/u);
  model.title = `Support in ${cyrillicName}`;
  model.description = 'Full diagram description.';
  for (const node of model.nodes) {
    node.label = `Participant ${node.id}`;
    node.body = 'The complete participant description stays intact.';
    node.technical.language = 'ru';
    node.technical.responsibility = 'Accepts a request and stores the validated result.';
  }
  model.nodes[0].status = 'proposed';
  const before = structuredClone(model), skeleton = createSceneSkeleton(model);
  const text = skeleton.filter(element => element.type === 'text').map(element => element.originalText).join('\n');
  assert.ok(text.includes(labels.statuses.proposed));
  assert.ok(text.includes(labels.freshness));
  assert.ok(text.includes(labels.types.Person));
  for (const node of model.nodes) assert.ok(text.includes(node.technical.responsibility));
  const scene = sceneFor(model);
  const reopened = await loadBundle(await saveBundle({ model, scene }));
  assert.deepEqual(reopened.model, before);
  assert.deepEqual(inspectSemanticDrift(model, reopened.scene), { valid: true, diagnostics: [] });
});

test('v4 hard-row edges use facing ports with label-sized horizontal gaps', () => {
  const model = fixture('semantic');
  model.layout.hints = [{ row: model.nodes.map(node => node.id) }];
  const skeleton = createSceneSkeleton(model);
  const shape = id => skeleton.find(element => element.id === semanticElementId('node', id));
  for (const edge of model.edges) {
    const arrow = skeleton.find(element => element.id === semanticElementId('edge', edge.id));
    const from = shape(edge.from), to = shape(edge.to);
    assert.equal(arrow.x, from.x + from.width);
    assert.equal(arrow.x + arrow.points.at(-1)[0], to.x);
    assert.ok(to.x - from.x - from.width >= 120 - 1e-9, edge.id);
  }
});

test('v4 reciprocal arrows retain wrapped action/guard text and exclusive endpoints', () => {
  const model = fixture('semantic'), first = model.edges[0];
  first.condition = 'an explicit condition whose authored words must remain visible';
  model.edges.push({ ...first, id: 'reverse-edge', from: first.to, to: first.from, label: 'returns the checked result' });
  model.layout.positions = {
    [first.from]: { x: 0, y: 0 },
    [first.to]: { x: 1000, y: 0 },
  };
  const skeleton = createSceneSkeleton(model);
  const shape = id => skeleton.find(element => element.id === semanticElementId('node', id));
  const arrows = [first, model.edges.at(-1)].map(edge => ({
    edge,
    element: skeleton.find(element => element.id === semanticElementId('edge', edge.id)),
  }));
  const forward = arrows[0].element;
  assert.equal(forward.label.text.replace(/\s/gu, ''), `${first.label} [${first.condition}]`.replace(/\s/gu, ''));
  assert.ok(forward.label.text.split('\n').every(line => [...line].length <= 28));
  const absolute = element => element.points.map(([x, y]) => [element.x + x, element.y + y]);
  assert.notDeepEqual(absolute(arrows[0].element)[0], absolute(arrows[1].element).at(-1));
  assert.notDeepEqual(absolute(arrows[0].element).at(-1), absolute(arrows[1].element)[0]);
  for (const { element } of arrows) assert.ok(element.points.length <= 17);
  const midpoint = arrow => [arrow.x + arrow.points.at(-1)[0] / 2, arrow.y + arrow.points.at(-1)[1] / 2];
  assert.notDeepEqual(midpoint(arrows[0].element), midpoint(arrows[1].element));
});
