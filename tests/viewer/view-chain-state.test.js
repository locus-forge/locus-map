import assert from 'node:assert/strict';
import test from 'node:test';
import { cameraFromAppState, createViewChainState } from '../../src/viewer/viewChainState.js';
import { syntheticChain } from '../chain/fixtures.js';

const camera = (scrollX, scrollY, zoom) => ({ scrollX, scrollY, zoom: { value: zoom } });

function deepChain() {
  const chain = syntheticChain();
  chain.links = [
    { fromViewId: 'support-map', trigger: 'system', toViewId: 'support-components' },
    { fromViewId: 'support-components', trigger: 'api', toViewId: 'request-sequence' },
  ];
  return chain;
}

test('navigation pushes a real return stack and pop restores each saved camera', () => {
  const state = createViewChainState(deepChain());
  const rootCamera = camera(10, 20, 0.8), componentCamera = camera(-30, 50, 1.2), sequenceCamera = camera(4, 8, 1.5);
  assert.equal(state.navigate('support-components', rootCamera), true);
  assert.equal(state.navigate('request-sequence', componentCamera), true);
  assert.deepEqual(state.snapshot.stack, ['support-map', 'support-components']);
  assert.equal(state.back(sequenceCamera), true);
  assert.equal(state.currentViewId, 'support-components');
  assert.deepEqual(state.cameraFor('support-components'), componentCamera);
  assert.equal(state.back(componentCamera), true);
  assert.equal(state.currentViewId, 'support-map');
  assert.deepEqual(state.cameraFor('support-map'), rootCamera);
  assert.equal(state.back(rootCamera), false);
});

test('root reset clears the complete stack and retains per-view cameras', () => {
  const state = createViewChainState(deepChain());
  state.navigate('support-components', camera(1, 2, 0.9));
  state.navigate('request-sequence', camera(3, 4, 1.1));
  assert.equal(state.resetToRoot(camera(5, 6, 1.3)), true);
  assert.deepEqual(state.snapshot.stack, []);
  assert.equal(state.currentViewId, 'support-map');
  assert.deepEqual(state.cameraFor('request-sequence'), camera(5, 6, 1.3));
});

test('navigation refuses targets without a data link and camera extraction is strict', () => {
  const state = createViewChainState(deepChain());
  assert.equal(state.navigate('request-sequence', camera(0, 0, 1)), false);
  assert.equal(state.currentViewId, 'support-map');
  assert.deepEqual(cameraFromAppState({ scrollX: 1, scrollY: 2, zoom: { value: 0.7 } }), camera(1, 2, 0.7));
  assert.equal(cameraFromAppState({ scrollX: 1, scrollY: 2, zoom: { value: 0 } }), null);
});

test('sidebar selection reaches an admitted non-child through the same return stack without admitting unknown targets', () => {
  const state = createViewChainState(deepChain()), original = camera(7, -9, .6);
  assert.equal(state.selectView('missing', original), false);
  assert.deepEqual(state.snapshot.stack, []);
  assert.equal(state.selectView('request-sequence', original), true);
  assert.deepEqual(state.breadcrumbViewIds, ['support-map', 'support-components', 'request-sequence']);
  assert.equal(state.selectView('request-sequence', camera(0, 0, 1)), false);
  assert.equal(state.back(camera(-5, 13, 1.1)), true);
  assert.equal(state.currentViewId, 'support-map');
  assert.deepEqual(state.cameraFor('support-map'), original);
  const returned = state.cameraFor('support-map'); returned.scrollX = 999;
  assert.deepEqual(state.cameraFor('support-map'), original);
});


test('breadcrumbs show ancestors even when sidebar navigation skips them, while Back retains the real visit', () => {
  const state = createViewChainState(deepChain());
  const leafCamera = camera(5, 6, .8);
  state.selectView('request-sequence', camera(1, 2, .6));
  assert.deepEqual(state.breadcrumbViewIds, ['support-map', 'support-components', 'request-sequence']);
  // A breadcrumb ancestor need not have been visited in this session.
  assert.equal(state.selectView('support-components', leafCamera), true);
  assert.deepEqual(state.breadcrumbViewIds, ['support-map', 'support-components']);
  assert.deepEqual(state.cameraFor('request-sequence'), leafCamera);
  assert.equal(state.back(camera(7, 8, .9)), true);
  assert.equal(state.currentViewId, 'request-sequence');
  assert.deepEqual(state.cameraFor('request-sequence'), leafCamera);
});

test('repeated sibling selection never accumulates click history in breadcrumbs', () => {
  const chain = syntheticChain(), original = structuredClone(chain);
  const state = createViewChainState(chain);
  for (let index = 0; index < 20; index++) {
    const id = index % 2 ? 'support-components' : 'request-sequence';
    state.selectView(id, camera(index, -index, .6));
    assert.deepEqual(state.breadcrumbViewIds, ['support-map', id]);
  }
  assert.equal(state.snapshot.stack.length, 20);
  state.selectView('support-map', camera(3, 4, .7));
  assert.deepEqual(state.breadcrumbViewIds, ['support-map']);
  assert.deepEqual(chain, original, 'navigation must not rewrite the portable chain');
});

test('shared destinations use the shortest root path, consistently in the tree and breadcrumbs', () => {
  const chain = deepChain();
  // The longer path appears first; a cross-link does not make the root child
  // appear beneath a sibling in either navigation surface.
  chain.links.push({ fromViewId: 'support-map', trigger: 'actor', toViewId: 'request-sequence' });
  const state = createViewChainState(chain);
  assert.deepEqual(state.navigationRows, [
    { viewId: 'support-map', depth: 0 },
    { viewId: 'support-components', depth: 1 },
    { viewId: 'request-sequence', depth: 1 },
  ]);
  state.navigate('support-components');
  state.navigate('request-sequence');
  assert.deepEqual(state.breadcrumbViewIds, ['support-map', 'request-sequence']);
  state.back();
  assert.equal(state.currentViewId, 'support-components');
});

test('equal-length root paths use declared link order without duplicating a shared child', () => {
  const chain = deepChain();
  chain.views.push({ ...chain.views[1], id: 'other-parent' });
  chain.links.unshift({ fromViewId: 'support-map', trigger: 'actor', toViewId: 'other-parent' });
  chain.links.push({ fromViewId: 'other-parent', trigger: 'api', toViewId: 'request-sequence' });
  chain.links.push({ fromViewId: 'other-parent', trigger: 'store', toViewId: 'request-sequence' });
  const state = createViewChainState(chain);
  state.selectView('request-sequence');
  assert.deepEqual(state.breadcrumbViewIds, ['support-map', 'other-parent', 'request-sequence']);
  assert.deepEqual(state.navigationRows, [
    { viewId: 'support-map', depth: 0 },
    { viewId: 'other-parent', depth: 1 },
    { viewId: 'request-sequence', depth: 2 },
    { viewId: 'support-components', depth: 1 },
  ]);
  state.breadcrumbViewIds.pop();
  state.navigationRows[0].depth = 99;
  assert.equal(state.breadcrumbViewIds.length, 3);
  assert.equal(state.navigationRows[0].depth, 0);
});
