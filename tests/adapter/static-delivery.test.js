import test from 'node:test';
import { cyrillicName } from '../fixtures/unicode.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseAndValidate } from '../../src/contract/index.js';
import { projectedModel } from '../../src/chain/projection.js';
import { compactFixture, candidateModel } from '../fixtures/profiles.mjs';
import { sceneFor } from './helpers.js';
import { isGuideElement } from '../../src/adapter/presentation.js';
import { convertElements, withoutGuide } from './static-delivery-helpers.js';
import {
  createStaticDeliveryScene,
  inspectStaticDeliveryScene,
  StaticDeliveryError,
} from '../../src/adapter/staticDelivery.js';

const fixture = family => parseAndValidate(JSON.parse(readFileSync(new URL(`../fixtures/layouts/${family}.json`, import.meta.url))));
const compact = () => {
  const model = parseAndValidate(compactFixture('model'));
  return projectedModel(model, compactFixture('chain').views[0]);
};

async function composed(model) {
  const source = withoutGuide(model, sceneFor(model));
  const before = structuredClone(source);
  const delivery = await createStaticDeliveryScene(model, source, { convertElements });
  assert.deepEqual(source, before, 'composition must not mutate S');
  assert.equal(inspectStaticDeliveryScene(model, source, delivery).valid, true);
  assert.deepEqual(
    delivery.elements.filter(element => !isGuideElement(model, element)),
    source.elements,
    'P must preserve every graph element and its order',
  );
  return { source, delivery };
}

test('static composition covers all three profiles and all four C4 view families', async () => {
  for (const family of ['semantic', 'component', 'sequence', 'decision']) {
    const { delivery } = await composed(fixture(family));
    assert(delivery.elements.some(element => isGuideElement(fixture(family), element)), family);
  }
  for (const model of [compact(), parseAndValidate(candidateModel())]) {
    const { delivery } = await composed(model);
    assert(delivery.elements.some(element => isGuideElement(model, element)));
  }
});

test('static guide keeps authored Russian copy verbatim and uses English service text for present roles and relations', async () => {
  const model = structuredClone(compact());
  for (const node of model.nodes) node.technical.language = 'ru';
  model.title = `System — <${cyrillicName}>`;
  model.description = `How does a long question with Unicode, & and <${cyrillicName}> survive without clipping? `.repeat(4).trim();
  const { delivery } = await composed(model);
  const guide = delivery.elements.filter(element => isGuideElement(model, element));
  const title = guide.find(element => element.id.endsWith(':title'));
  const question = guide.find(element => element.id.endsWith(':scope'));
  assert.equal(title.originalText, model.title);
  assert.equal(question.originalText, model.description);
  assert.equal(question.text.replaceAll('\n', ' '), model.description);
  const service = guide.filter(element => element.type === 'text' && ![title, question].includes(element))
    .map(element => element.originalText).join('\n');
  assert.match(service, /Component/);
  assert.match(service, /Call \/ dependency \/ flow/);
  assert.doesNotMatch(service, /\p{Script=Cyrillic}/u);
  assert.doesNotMatch(service, /Data transfer/, 'absent data relations must not be invented');

  const decision = structuredClone(fixture('decision'));
  decision.nodes.forEach(node => { node.technical.language = 'ru'; });
  const { delivery: decisionDelivery } = await composed(decision);
  const decisionService = decisionDelivery.elements.filter(element => isGuideElement(decision, element) && element.type === 'text')
    .map(element => element.originalText).join('\n');
  assert.match(decisionService, /Decision/);
  assert.doesNotMatch(decisionService, /\p{Script=Cyrillic}/u);
});

test('existing complete guide is unchanged, while partial guides and graph substitutions fail closed', async () => {
  const model = fixture('semantic');
  const complete = sceneFor(model);
  const retained = await createStaticDeliveryScene(model, complete, { convertElements });
  assert.deepEqual(retained, complete);

  const partial = structuredClone(complete);
  partial.elements.splice(partial.elements.findIndex(element => isGuideElement(model, element)), 1);
  await assert.rejects(
    createStaticDeliveryScene(model, partial, { convertElements }),
    error => error instanceof StaticDeliveryError && error.diagnostics.some(row => row.code === 'MISSING_GUIDE_ELEMENT'),
  );

  const source = withoutGuide(model, complete);
  const delivery = await createStaticDeliveryScene(model, source, { convertElements });
  const movedId = delivery.elements.find(element => element.customData?.locusMap?.role === 'shape').customData.locusMap.semanticId;
  for (const element of delivery.elements.filter(element => element.customData?.locusMap?.semanticId === movedId)) element.x += 1;
  assert.throws(
    () => inspectStaticDeliveryScene(model, source, delivery),
    error => error instanceof StaticDeliveryError && error.diagnostics[0].code === 'STATIC_GRAPH_CHANGED',
  );
});

test('static admission rejects invisible, rotated, or overlapping guide content', async () => {
  const model = compact();
  const { source, delivery } = await composed(model);
  const invisible = structuredClone(delivery);
  for (const element of invisible.elements.filter(element => isGuideElement(model, element))) element.opacity = 0;
  assert.throws(
    () => inspectStaticDeliveryScene(model, source, invisible),
    error => error instanceof StaticDeliveryError && error.diagnostics[0].code === 'STATIC_GUIDE_APPEARANCE',
  );

  const overlapping = structuredClone(delivery);
  const title = overlapping.elements.find(element => element.id.endsWith(':title'));
  const question = overlapping.elements.find(element => element.id.endsWith(':scope'));
  title.y = question.y;
  assert.throws(
    () => inspectStaticDeliveryScene(model, source, overlapping),
    error => error instanceof StaticDeliveryError && error.diagnostics[0].code === 'STATIC_GUIDE_ORDER',
  );

  const rotated = structuredClone(delivery);
  rotated.elements.find(element => element.id.endsWith(':title')).angle = Math.PI / 2;
  assert.throws(
    () => inspectStaticDeliveryScene(model, source, rotated),
    error => error instanceof StaticDeliveryError && error.diagnostics[0].code === 'STATIC_GUIDE_ANGLE',
  );

  const legendOverlap = structuredClone(delivery);
  const groupIds = [...new Set(legendOverlap.elements.filter(element => isGuideElement(model, element))
    .flatMap(element => element.groupIds ?? []).filter(id => id.endsWith(':group')))];
  assert(groupIds.length >= 2);
  const firstLabel = legendOverlap.elements.find(element => element.id === `${groupIds[0].slice(0, -':group'.length)}:label`);
  const secondLabel = legendOverlap.elements.find(element => element.id === `${groupIds[1].slice(0, -':group'.length)}:label`);
  const dx = firstLabel.x - secondLabel.x, dy = firstLabel.y - secondLabel.y;
  for (const element of legendOverlap.elements.filter(element => element.groupIds?.includes(groupIds[1]))) {
    element.x += dx;
    element.y += dy;
  }
  assert.throws(
    () => inspectStaticDeliveryScene(model, source, legendOverlap),
    error => error instanceof StaticDeliveryError && error.diagnostics[0].code === 'STATIC_GUIDE_OVERLAP',
  );
});
