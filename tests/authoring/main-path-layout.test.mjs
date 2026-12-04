import test from 'node:test';
import assert from 'node:assert/strict';
import { compileDiagramSource, validateDiagramSource } from '../../src/authoring/diagramSource.js';
import { parsePlantumlSource } from '../../src/authoring/plantumlSource.js';
import { projectedModel } from '../../src/chain/projection.js';
import { buildSceneSkeleton } from '../../src/adapter/skeleton.js';
import { loadChainBundle, saveChainBundle } from '../../src/bundle/chain.js';
import { canonicalJson, jsonHash } from '../../src/bundle/safety.js';
import { layoutEngines } from '../setup.mjs';
import { sceneFor } from '../adapter/helpers.js';

// Neutral invented order flow: the declared path is placed, not only checked.
const PATH = ['cart', 'checkout', 'payment', 'warehouse', 'courier', 'customer'];
const puml = ({ path = true, layout = '' } = {}) => `@startuml order-flow
!include <C4/C4_Component>
!include locus-map.puml
title Order flow
LM_Question("How does an order reach the customer?")
${path ? `LM_MainPath("${PATH.join(' ')}")` : ''}
${layout}
${[...PATH, 'ledger', 'survey'].map(id => `Component(${id}, "${id[0].toUpperCase()}${id.slice(1)}", $techn="Service", $descr="Handles one step.")`).join('\n')}
Rel(cart, checkout, "submits the basket")
Rel(checkout, payment, "requests payment")
Rel(payment, warehouse, "releases the order")
Rel(warehouse, courier, "hands over the parcel")
Rel(courier, customer, "delivers")
Rel(payment, ledger, "records")
Rel(customer, survey, "rates the delivery")
@enduml`;
const compile = options => compileDiagramSource(validateDiagramSource(parsePlantumlSource(puml(options)).source));
const centre = box => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });

test('a declared main path becomes the first automatic hint and an LR default; grid and explicit stay unchanged', () => {
  const { chain } = compile();
  assert.equal(chain.views[0].layout.direction, 'LR');
  assert.deepEqual(chain.views[0].layout.hints, [{ mainPath: PATH }]);
  const plain = compile({ path: false }).chain.views[0].layout;
  assert.equal(plain.direction, 'TB');
  assert.equal(plain.hints, undefined);
  const cells = [...PATH, 'ledger', 'survey'].map((id, index) => `LM_Cell(${id}, ${index > 5 ? 1 : 0}, ${index % 6})`).join('\n');
  assert.equal(JSON.stringify(compile({ layout: cells }).chain).includes('mainPath'), false);
});

test('the Map scene places the path in one row with branches beside it and nothing past the result', () => {
  const { model, chain } = compile();
  const boxes = buildSceneSkeleton(projectedModel(model, chain.views[0]), layoutEngines).layout.boxes;
  const path = PATH.map(id => boxes.get(id));
  for (const [index, box] of path.entries()) {
    assert.ok(Math.abs(centre(box).y - centre(path[0]).y) <= 1, `${PATH[index]} leaves the main row`);
    if (index) assert.ok(box.x >= path[index - 1].x + path[index - 1].width);
  }
  for (const [id, anchor] of [['ledger', 'payment'], ['survey', 'customer']]) {
    assert.ok(Math.abs(centre(boxes.get(id)).x - centre(boxes.get(anchor)).x) <= 1, `${id} is not at the ${anchor} column`);
    assert.ok(Math.abs(centre(boxes.get(id)).y - centre(path[0]).y) > path[0].height / 2);
  }
  const last = path.at(-1);
  assert.ok(boxes.get('survey').x + boxes.get('survey').width <= last.x + last.width + 1);
});

test('a document with the hint saves, reopens and projects; an invalid hint is refused on save and open', async () => {
  const { model, chain } = compile();
  const viewId = chain.views[0].id;
  const scene = sceneFor(projectedModel(model, chain.views[0]));
  const saved = await saveChainBundle({ model, chain, scenes: { [viewId]: scene } });
  const reopened = await loadChainBundle(saved);
  assert.deepEqual(reopened.chain.views[0].layout.hints, [{ mainPath: PATH }]);
  assert.equal(projectedModel(reopened.model, reopened.chain.views[0]).layout.hints[0].mainPath.length, PATH.length);
  for (const [hints, direction] of [[[{ mainPath: ['cart'] }]], [[{ mainPath: ['cart', 'missing'] }]],
    [[{ mainPath: ['cart', 'checkout', 'cart'] }]], [[{ mainPath: PATH }, { mainPath: ['ledger', 'survey'] }]],
    [[{ mainPath: PATH }, { column: ['cart', 'checkout'] }]], [[{ mainPath: PATH }, { row: ['cart', 'checkout'] }], 'TB']]) {
    const broken = structuredClone(chain);
    broken.views[0].layout.hints = hints;
    if (direction) broken.views[0].layout.direction = direction;
    await assert.rejects(saveChainBundle({ model, chain: broken, scenes: { [viewId]: scene } }),
      error => error?.diagnostics?.some(item => /HINT/.test(item.code)), JSON.stringify(hints));
    // Keep the bundle self-consistent so opening reaches hint admission, not the integrity check.
    const bundle = JSON.parse(saved);
    bundle.chain.views[0].layout = broken.views[0].layout;
    bundle.manifest.chain.sha256 = await jsonHash(bundle.chain);
    await assert.rejects(loadChainBundle(canonicalJson(bundle)), error => error?.code !== 'INTEGRITY_MISMATCH'
      && error?.diagnostics?.some(item => /HINT/.test(item.code)), JSON.stringify(hints));
  }
});
