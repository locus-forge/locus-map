import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { parseAndValidateChain, validateChain } from '../../src/chain/index.js';
import { projectView } from '../../src/adapter/index.js';
import { syntheticChain, syntheticModel } from './fixtures.js';

const clone = value => structuredClone(value);
const hasCode = code => result => result.valid === false && result.diagnostics.some(item => item.code === code);

test('three-view component/sequence contract validates', () => {
  assert.deepEqual(validateChain(syntheticChain(), syntheticModel()), { valid: true, diagnostics: [] });
});

test('legacy chain versions retain required questions', () => {
  for (const version of [1, 2]) for (const root of [true, false]) {
    const chain = syntheticChain(); chain.schemaVersion = version;
    if (version === 2) for (const view of chain.views) view.maxNodes = view.nodeIds.length;
    if (root) delete chain.question;
    else delete chain.views[0].question;
    const result = validateChain(chain, syntheticModel());
    assert.equal(result.valid, false);
    assert.ok(result.diagnostics.some(row => row.code === 'REQUIRED_FIELD' && row.path === (root ? '/question' : '/views/0/question')));
  }
});

test('root and view questions retain long plain text without a field length limit', () => {
  const question = 'How does the system work?\n'.repeat(1_000);
  const chain = syntheticChain(), model = syntheticModel();
  chain.question = question;
  chain.views[0].question = question;
  const accepted = parseAndValidateChain(chain, model);
  assert.equal(accepted.question, question);
  assert.equal(projectView(model, accepted, accepted.views[0].id).description, question);
  for (const invalid of ['', '   ', null, 42, '<b>question</b>', 'question\u0000']) {
    for (const target of ['root', 'view']) {
      const changed = clone(chain);
      if (target === 'root') changed.question = invalid;
      else changed.views[0].question = invalid;
      assert.ok(hasCode('INVALID_TEXT')(validateChain(changed, model)));
    }
  }
});

test('a paged view keeps the page question bound and reports it on the view question', () => {
  const chain = syntheticChain(), model = syntheticModel();
  chain.views[0].page = { version: 1 };
  chain.views[0].question = 'Q'.repeat(4_096);
  assert.deepEqual(validateChain(chain, model), { valid: true, diagnostics: [] });
  chain.views[0].question = 'Q'.repeat(4_097);
  const result = validateChain(chain, model);
  assert.deepEqual(result.diagnostics.map(row => [row.code, row.path]), [['INVALID_TEXT', '/views/0/question']]);
});

test('chain view hints report their own fail-closed paths and family diagnostics', () => {
  const unknown = syntheticChain();
  unknown.views[0].layout = { hints: [{ node: 'missing', place: 'top' }] };
  const unknownResult = validateChain(unknown, syntheticModel());
  assert.ok(unknownResult.diagnostics.some(item => item.code === 'UNKNOWN_HINT_NODE'
    && item.path === '/views/0/layout/hints/0/node'));

  const unsupported = syntheticChain();
  unsupported.views[1].layout = { hints: [{ row: ['api', 'store'] }] };
  const unsupportedResult = validateChain(unsupported, syntheticModel());
  assert.ok(unsupportedResult.diagnostics.some(item => item.code === 'HINT_UNSUPPORTED_FOR_FAMILY'
    && item.path === '/views/1/layout/hints'));
});

test('unknown and duplicate semantic IDs fail closed', () => {
  const unknownNode = syntheticChain();
  unknownNode.views[0].nodeIds.push('absent-node');
  assert.ok(hasCode('UNKNOWN_ID')(validateChain(unknownNode, syntheticModel())));

  const unknownEdge = syntheticChain();
  unknownEdge.views[0].edgeIds.push('absent-edge');
  assert.ok(hasCode('UNKNOWN_ID')(validateChain(unknownEdge, syntheticModel())));

  const duplicateNode = syntheticChain();
  duplicateNode.views[0].nodeIds.push('actor');
  assert.ok(hasCode('DUPLICATE_ID')(validateChain(duplicateNode, syntheticModel())));

  const duplicateEdge = syntheticChain();
  duplicateEdge.views[0].edgeIds.push('message-api');
  assert.ok(hasCode('DUPLICATE_ID')(validateChain(duplicateEdge, syntheticModel())));

  const duplicateView = syntheticChain();
  duplicateView.views[1].id = duplicateView.views[0].id;
  assert.ok(hasCode('DUPLICATE_ID')(validateChain(duplicateView, syntheticModel())));
});

test('view IDs cannot collide with canonical node or edge IDs', () => {
  for (const id of ['actor', 'message-api']) {
    const chain = syntheticChain();
    chain.views[1].id = id;
    assert.ok(hasCode('ID_COLLISION')(validateChain(chain, syntheticModel())), id);
  }
});

test('rootViewId must name a declared view', () => {
  const chain = syntheticChain();
  chain.rootViewId = 'missing-root';
  assert.ok(hasCode('MISSING_ROOT')(validateChain(chain, syntheticModel())));
});

test('links require known source and target views and a trigger in the source view', () => {
  const unknownSource = syntheticChain();
  unknownSource.links[0].fromViewId = 'missing-source';
  assert.ok(hasCode('UNKNOWN_VIEW')(validateChain(unknownSource, syntheticModel())));

  const unknownTarget = syntheticChain();
  unknownTarget.links[0].toViewId = 'missing-target';
  assert.ok(hasCode('UNKNOWN_VIEW')(validateChain(unknownTarget, syntheticModel())));

  const missingTrigger = syntheticChain();
  missingTrigger.links[0].trigger = 'actor';
  missingTrigger.views[0].nodeIds = missingTrigger.views[0].nodeIds.filter(id => id !== 'actor');
  missingTrigger.views[0].edgeIds = missingTrigger.views[0].edgeIds.filter(id => id !== 'message-api');
  assert.ok(hasCode('UNKNOWN_TRIGGER')(validateChain(missingTrigger, syntheticModel())));
});

test('one trigger in a source view cannot route to multiple targets', () => {
  const chain = syntheticChain();
  chain.links.push({ fromViewId: 'support-map', trigger: 'system', toViewId: 'request-sequence' });
  const result = validateChain(chain, syntheticModel());
  assert.ok(hasCode('DUPLICATE_TRIGGER')(result));
  assert.ok(result.diagnostics.some(item => item.code === 'DUPLICATE_TRIGGER'
    && item.path === '/links/2/trigger'
    && item.message.includes('each source-view trigger must have exactly one target')));
});

test('a selected edge cannot leave its view', () => {
  const chain = syntheticChain();
  chain.views[2].nodeIds = chain.views[2].nodeIds.filter(id => id !== 'store');
  assert.ok(hasCode('EDGE_OUTSIDE_VIEW')(validateChain(chain, syntheticModel())));
});

test('each projected view must satisfy its selected family contract', () => {
  const chain = syntheticChain();
  chain.views[2].nodeIds.push('system');
  chain.views[2].edgeIds.push('contains-api');
  const result = validateChain(chain, syntheticModel());
  assert.ok(hasCode('INVALID_VIEW_MODEL')(result));
  assert.ok(result.diagnostics.some(item => item.message.includes('INVALID_SEQUENCE')));
});

test('every conditioned canonical edge must appear in at least one view', () => {
  const model = syntheticModel();
  model.edges.find(edge => edge.id === 'message-store').condition = 'the request is accepted';
  const chain = syntheticChain();
  for (const view of chain.views) view.edgeIds = view.edgeIds.filter(id => id !== 'message-store');
  assert.ok(hasCode('UNREACHABLE_CONDITION')(validateChain(chain, model)));
});

test('every view must be reachable from the root and link cycles are refused', () => {
  const unreachable = syntheticChain();
  unreachable.links = unreachable.links.filter(link => link.toViewId !== 'support-components');
  assert.ok(hasCode('UNREACHABLE_VIEW')(validateChain(unreachable, syntheticModel())));

  const cyclic = syntheticChain();
  cyclic.links.push({ fromViewId: 'request-sequence', trigger: 'actor', toViewId: 'support-map' });
  assert.ok(hasCode('LINK_CYCLE')(validateChain(cyclic, syntheticModel())));
});

test('chain schema is closed and bounded to one through four views', () => {
  const extra = syntheticChain();
  extra.unexpected = true;
  assert.ok(hasCode('UNKNOWN_FIELD')(validateChain(extra, syntheticModel())));
  const oneView = syntheticChain();
  oneView.views = oneView.views.slice(0, 1);
  oneView.links = [];
  assert.equal(hasCode('OUT_OF_RANGE')(validateChain(oneView, syntheticModel())), false);
  oneView.views = [];
  assert.ok(hasCode('OUT_OF_RANGE')(validateChain(oneView, syntheticModel())));
});

test('view layout is presentation-only, closed and validated by the projected model contract', () => {
  const unknown = syntheticChain();
  unknown.views[0].layout = { family: 'semantic' };
  assert.ok(hasCode('UNKNOWN_FIELD')(validateChain(unknown, syntheticModel())));

  const dangling = syntheticChain();
  dangling.views[0].layout = { positions: { absent: { x: 0, y: 0 } } };
  assert.ok(hasCode('INVALID_VIEW_MODEL')(validateChain(dangling, syntheticModel())));

  const unsupported = syntheticChain();
  unsupported.views[2].layout = { positions: { actor: { x: 0, y: 0 } } };
  const result = validateChain(unsupported, syntheticModel());
  assert.ok(hasCode('INVALID_VIEW_MODEL')(result));
  assert.ok(result.diagnostics.some(item => item.message.includes('UNSUPPORTED_LAYOUT')));
});
