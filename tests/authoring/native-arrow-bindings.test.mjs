import assert from 'node:assert/strict';
import test from 'node:test';
import { Scene, SCENE_EPOCH, assertNativeBindings, layout, nodeCard, validateNativeBindings } from '@locus-forge/locus-draw';
import { drawArrowPoint } from '../../src/adapter/drawArrow.js';
import { inspectSavedSemanticScene } from '../../src/adapter/index.js';
import { compileDrawSceneSource, prepareDrawSceneExport } from '../../src/authoring/drawSceneSource.js';
import { createChainBundle, loadChainBundle } from '../../src/bundle/chain.js';
import { sanitizeScene } from '../../src/bundle/scene.js';

function baseSceneWithArrow(bindingOverrides) {
  const scene = new Scene({ style: 'default', seed: 101, now: SCENE_EPOCH });
  const a = scene.rect(20, 20, 160, 80);
  const b = scene.rect(280, 20, 160, 80);
  const arrow = scene.arrow([[180, 60], [280, 60]]);
  Object.assign(arrow, bindingOverrides);
  return {
    type: 'excalidraw',
    version: 2,
    source: 'locus-map',
    elements: [a, b, arrow],
    appState: { viewBackgroundColor: '#ffffff' },
    files: {},
  };
}

test('drawArrowPoint computes Draw 0.9.7 normalized inside fixedPoints across bounds, gaps, and rotation', () => {
  const card = { x: 20, y: 20, width: 180, height: 80, angle: 0 };

  // Exact right-center and left-center ports normalize 0.5 -> 0.5001.
  const horizontal = { x: 200, y: 60, points: [[0, 0], [120, 0]], angle: 0 };
  assert.deepEqual(drawArrowPoint(horizontal, 'startBinding', card), [1, 0.5001]);

  const target = { x: 320, y: 20, width: 180, height: 80, angle: 0 };
  assert.deepEqual(drawArrowPoint(horizontal, 'endBinding', target), [0, 0.5001]);

  // Small visual gaps outside the card clamp cleanly onto the nearest border port.
  const gapped = { x: 203, y: 60, points: [[0, 0], [114, 0]], angle: 0 };
  assert.deepEqual(drawArrowPoint(gapped, 'startBinding', card), [1, 0.5001]);
  assert.deepEqual(drawArrowPoint(gapped, 'endBinding', target), [0, 0.5001]);

  // Exact far edge with fractional origin does not drift past 1; midpoint epsilon matches Draw 0.9.7.
  const fractionalCard = { x: 0.1, y: 0.2, width: 0.3, height: 100, angle: 0 };
  const farEdgeArrow = { x: fractionalCard.x + fractionalCard.width, y: 50.195, points: [[0, 0], [50, 0]], angle: 0 };
  assert.deepEqual(drawArrowPoint(farEdgeArrow, 'startBinding', fractionalCard), [1, 0.5001]);

  // 0.4998 stays outside the midpoint deadzone; 0.4999 (|0.4999 - 0.5| < 1e-4 in IEEE-754) normalizes to 0.5001; -0 is avoided.
  const unitCard = { x: 0, y: 0, width: 10000, height: 10000, angle: 0 };
  assert.deepEqual(drawArrowPoint({ x: 4998, y: 0, points: [[0, 0], [10, 0]] }, 'startBinding', unitCard), [0.4998, 0]);
  assert.deepEqual(drawArrowPoint({ x: 4999, y: 0, points: [[0, 0], [10, 0]] }, 'startBinding', unitCard), [0.5001, 0]);
  assert.deepEqual(drawArrowPoint({ x: 4999.5, y: 0, points: [[0, 0], [10, 0]] }, 'startBinding', unitCard), [0.5001, 0]);
  const [rx, ry] = drawArrowPoint({ x: -5, y: -5, points: [[0, 0], [10, 0]] }, 'startBinding', unitCard);
  assert.equal(Object.is(rx, 0), true);
  assert.equal(Object.is(ry, 0), true);

  // Rotated card (90 deg clockwise): local right-center (rx=1, ry=0.5) sits at world (100, 150).
  const rotatedCard = { x: 50, y: 75, width: 100, height: 50, angle: Math.PI / 2 };
  const toRotatedRight = { x: 100, y: 153, points: [[0, 0], [0, 40]], angle: 0 };
  assert.deepEqual(drawArrowPoint(toRotatedRight, 'startBinding', rotatedCard), [1, 0.5001]);

  // Arbitrary card rotation: round-trip world point back to normalized local ratio.
  const tiltedCard = { x: 100, y: 60, width: 200, height: 80, angle: Math.PI / 6 };
  const localRatio = [0.25, 0.75];
  const cardCx = tiltedCard.x + tiltedCard.width / 2;
  const cardCy = tiltedCard.y + tiltedCard.height / 2;
  const dx0 = tiltedCard.width * (localRatio[0] - 0.5);
  const dy0 = tiltedCard.height * (localRatio[1] - 0.5);
  const wx = cardCx + dx0 * Math.cos(tiltedCard.angle) - dy0 * Math.sin(tiltedCard.angle);
  const wy = cardCy + dx0 * Math.sin(tiltedCard.angle) + dy0 * Math.cos(tiltedCard.angle);
  const [tiltedX, tiltedY] = drawArrowPoint({ x: wx, y: wy, points: [[0, 0], [20, 20]], angle: 0 }, 'startBinding', tiltedCard);
  assert.ok(Math.abs(tiltedX - 0.25) < 1e-12);
  assert.ok(Math.abs(tiltedY - 0.75) < 1e-12);

  // Rotated multi-point arrow rotates around its point-bounds center.
  // points [[0,0],[100,0],[100,40]] -> center (50, 20), world pivot (150, 120).
  // Rotated +90 deg: start [0,0] (-50,-20) -> (+20,-50) => world (170, 70);
  // end [100,40] (+50,+20) -> (-20,+50) => world (130, 170).
  const rotatedArrow = { x: 100, y: 100, points: [[0, 0], [100, 0], [100, 40]], angle: Math.PI / 2 };
  const topCard = { x: 150, y: 30, width: 80, height: 40, angle: 0 };
  const bottomCard = { x: 90, y: 170, width: 80, height: 40, angle: 0 };
  const [rotStartX, rotStartY] = drawArrowPoint(rotatedArrow, 'startBinding', topCard);
  const [rotEndX, rotEndY] = drawArrowPoint(rotatedArrow, 'endBinding', bottomCard);
  assert.ok(Math.abs(rotStartX - 0.25) < 1e-12);
  assert.ok(Math.abs(rotStartY - 1) < 1e-12);
  assert.ok(Math.abs(rotEndX - 0.5001) < 1e-12);
  assert.ok(Math.abs(rotEndY - 0) < 1e-12);

  // Both arrow and card rotated together.
  const [bothX, bothY] = drawArrowPoint(
    { x: 100, y: 100, points: [[0, 0], [100, 0]], angle: Math.PI / 2 }, // start (150, 50), end (150, 150)
    'endBinding',
    { x: 100, y: 175, width: 100, height: 50, angle: Math.PI / 2 }, // center (150, 200), local left edge at world (150, 150)
  );
  assert.ok(Math.abs(bothX - 0) < 1e-12);
  assert.equal(bothY, 0.5001);

  // Uncomputable inputs return null cleanly.
  assert.equal(drawArrowPoint(horizontal, 'other', card), null);
  assert.equal(drawArrowPoint(null, 'startBinding', card), null);
  assert.equal(drawArrowPoint(horizontal, 'startBinding', null), null);
  assert.equal(drawArrowPoint({ ...horizontal, x: Number.NaN }, 'startBinding', card), null);
  assert.equal(drawArrowPoint({ ...horizontal, angle: null }, 'startBinding', card), null);
  assert.equal(drawArrowPoint({ ...horizontal, points: [[0, 0]] }, 'startBinding', card), null);
  assert.equal(drawArrowPoint({ ...horizontal, points: [[0, Number.POSITIVE_INFINITY], [10, 0]] }, 'startBinding', card), null);
  assert.equal(drawArrowPoint({ ...horizontal, points: [[0, 0], [Number.NaN, 0], [10, 0]], angle: 0.5 }, 'startBinding', card), null);
  assert.equal(drawArrowPoint(horizontal, 'startBinding', { ...card, width: 0 }), null);
  assert.equal(drawArrowPoint(horizontal, 'startBinding', { ...card, height: -10 }), null);
  assert.equal(drawArrowPoint(horizontal, 'startBinding', { ...card, angle: null }), null);
});

test('sanitizeScene accepts modern Draw bindings, preserves legacy bindings, and rejects malformed or mixed shapes', () => {
  // Valid modern modes and Draw 0.9.7 normalized finite bounds.
  for (const [mode, fixedPoint] of [
    ['inside', [1, 0.5001]],
    ['orbit', [0.4998, 0]],
    ['skip', [-10, 10]],
  ]) {
    const binding = { elementId: 'card-a', fixedPoint, mode };
    const sanitized = sanitizeScene(baseSceneWithArrow({ startBinding: binding, endBinding: null }));
    assert.deepEqual(sanitized.elements[2].startBinding, binding);
  }

  // Verify Draw 0.9.7 rejects 0.4999 inside the IEEE-754 midpoint deadzone just as sanitizeScene does.
  const deadzoneScene = baseSceneWithArrow({
    startBinding: { elementId: 'card-a', fixedPoint: [0.4999, 0], mode: 'inside' },
    endBinding: null,
  });
  assert.equal(validateNativeBindings(deadzoneScene.elements).issues.some(i => i.code === 'invalid-fixed-point'), true);

  // Valid legacy focus/gap with omitted, null, or tuple fixedPoint (including unclamped focus).
  for (const legacy of [
    { elementId: 'card-a', focus: 0, gap: 3 },
    { elementId: 'card-a', focus: 0.2, gap: 3, fixedPoint: null },
    { elementId: 'card-a', focus: 1.0000000000000007, gap: 1, fixedPoint: [0.5, 1] },
  ]) {
    const sanitized = sanitizeScene(baseSceneWithArrow({ startBinding: legacy, endBinding: null }));
    assert.deepEqual(sanitized.elements[2].startBinding, legacy);
  }

  // Malformed modern bindings, mixed modern+legacy shapes, and incomplete legacy bindings fail safely.
  const invalidBindings = [
    // Unnormalized midpoints or out-of-range fixedPoints.
    { elementId: 'card-a', fixedPoint: [0.5, 0], mode: 'inside' },
    { elementId: 'card-a', fixedPoint: [0.4999, 0], mode: 'inside' },
    { elementId: 'card-a', fixedPoint: [0.50005, 0], mode: 'inside' },
    { elementId: 'card-a', fixedPoint: [0.49995, 0], mode: 'inside' },
    { elementId: 'card-a', fixedPoint: [10.0001, 0], mode: 'inside' },
    { elementId: 'card-a', fixedPoint: [-10.0001, 0], mode: 'inside' },
    { elementId: 'card-a', fixedPoint: null, mode: 'inside' },
    { elementId: 'card-a', fixedPoint: [1], mode: 'inside' },
    { elementId: 'card-a', fixedPoint: [1, 0, 0], mode: 'inside' },
    // Missing or invalid modern fields.
    { elementId: 'card-a', mode: 'inside' },
    { fixedPoint: [1, 0.5001], mode: 'inside' },
    { elementId: '', fixedPoint: [1, 0.5001], mode: 'inside' },
    { elementId: 'card-a', fixedPoint: [1, 0.5001], mode: 'outside' },
    { elementId: 'card-a', fixedPoint: [1, 0.5001], mode: null },
    { elementId: 'card-a', fixedPoint: [1, 0.5001] },
    // Mixed legacy + modern shapes.
    { elementId: 'card-a', focus: 0, gap: 3, mode: 'inside', fixedPoint: [1, 0.5001] },
    { elementId: 'card-a', focus: 0, mode: 'inside', fixedPoint: [1, 0.5001] },
    { elementId: 'card-a', gap: 3, mode: 'inside', fixedPoint: [1, 0.5001] },
    { elementId: 'card-a', focus: 0, gap: 3, mode: null },
    // Incomplete or negative-gap legacy shapes.
    { elementId: 'card-a', focus: 0 },
    { elementId: 'card-a', gap: 3 },
    { elementId: 'card-a', focus: 0, gap: -1 },
  ];
  for (const invalid of invalidBindings) {
    assert.throws(
      () => sanitizeScene(baseSceneWithArrow({ startBinding: invalid, endBinding: null })),
      error => error?.name === 'BundleError' && error.code === 'INVALID_SCENE',
      `expected INVALID_SCENE for ${JSON.stringify(invalid)}`,
    );
  }

  for (const nonFinite of [
    { elementId: 'card-a', fixedPoint: [Number.NaN, 0], mode: 'inside' },
    { elementId: 'card-a', fixedPoint: [Number.POSITIVE_INFINITY, 0], mode: 'inside' },
  ]) {
    assert.throws(
      () => sanitizeScene(baseSceneWithArrow({ startBinding: nonFinite, endBinding: null })),
      error => error?.name === 'BundleError' && error.code === 'INVALID_JSON',
    );
  }
});

test('real layout.connectRouted({ bindings: true }) compiles, sanitizes, validates with assertNativeBindings, and round-trips safely', async () => {
  const workflow = (await import('../fixtures/authoring/native-arrow-workflow.mjs')).default;
  assertNativeBindings(workflow.scene.elements);
  const original = structuredClone(workflow.scene.elements.filter(el => el.type === 'arrow'));
  const prepared = prepareDrawSceneExport(workflow);
  const { model, chain, scene } = compileDrawSceneSource(prepared.source, prepared.drawBindings);
  assertNativeBindings(scene.elements);
  assertNativeBindings(sanitizeScene(scene).elements);
  const bundle = await createChainBundle({ model, chain, scenes: { [model.id]: scene } });
  const reopened = (await loadChainBundle(JSON.stringify(bundle))).scenes[model.id];
  assertNativeBindings(reopened.elements);
  for (const arrow of original) {
    const saved = reopened.elements.find(el => el.id === arrow.id);
    assert.deepEqual(saved.startBinding, arrow.startBinding);
    assert.deepEqual(saved.endBinding, arrow.endBinding);
  }
  for (const changedEnd of [null, original[0].startBinding]) {
    const edit = structuredClone(reopened);
    edit.elements.find(el => el.id === original[0].id).endBinding = changedEnd;
    assert.equal(inspectSavedSemanticScene(model, edit, { baselineScene: reopened }).valid, false);
  }
});

test('bindDrawArrows synthesizes modern inside bindings when omitted, handles self-loops, and preserves author port choices', async () => {
  const scene = new Scene({ style: 'default', seed: 73, now: SCENE_EPOCH });
  const source = nodeCard(scene, { id: 'source', title: 'Source', x: 40, y: 80 }).block;
  const target = nodeCard(scene, { id: 'target', title: 'Target', x: 420, y: 80 }).block;

  // 1. Omitted bindings from connectRouted({ bindings: false }) synthesize valid modern inside bindings.
  const unboundRouted = layout.connectRouted(scene, source, target, { label: 'stream' });
  assert.equal(unboundRouted.arrow.startBinding, null);
  assert.equal(unboundRouted.arrow.endBinding, null);

  // 2. Explicit modern port choice (orbit) is preserved intact while omitted endBinding is synthesized.
  const customPortArrow = scene.arrow([
    [source.bounds.left + source.bounds.width * 0.25, source.bounds.bottom],
    [source.bounds.left + source.bounds.width * 0.25, source.bounds.bottom + 60],
    [target.bounds.left + target.bounds.width * 0.75, target.bounds.bottom + 60],
    [target.bounds.left + target.bounds.width * 0.75, target.bounds.bottom + 2],
  ]);
  const explicitStart = { elementId: source.bindingTarget.id, fixedPoint: [0.25, 1], mode: 'orbit' };
  customPortArrow.startBinding = structuredClone(explicitStart);

  // 3. Self-loop with omitted bindings synthesizes distinct fixedPoints and one reciprocal entry.
  const selfLoop = scene.arrow([
    [target.bounds.right, target.bounds.top + 16],
    [target.bounds.right + 40, target.bounds.top + 16],
    [target.bounds.right + 40, target.bounds.bottom - 16],
    [target.bounds.right, target.bounds.bottom - 16],
  ]);

  const prepared = prepareDrawSceneExport({
    id: 'synthesized-modern-bindings',
    title: 'Synthesized Modern Bindings',
    scene,
    nodes: [
      { id: 'source', label: 'Source', block: source },
      { id: 'target', label: 'Target', block: target },
    ],
    relations: [
      { id: 'stream', from: 'source', to: 'target', label: 'stream', elements: [unboundRouted.arrow, unboundRouted.label] },
      { id: 'custom-port', from: 'source', to: 'target', label: 'custom', elements: [customPortArrow] },
      { id: 'retry', from: 'target', to: 'target', label: 'retry', elements: [selfLoop] },
    ],
  });

  const { model, chain, scene: compiled } = compileDrawSceneSource(prepared.source, prepared.drawBindings);
  assertNativeBindings(compiled.elements);

  const bundle = await createChainBundle({ model, chain, scenes: { [model.id]: compiled } });
  const loaded = await loadChainBundle(JSON.stringify(bundle));
  const reopened = loaded.scenes[model.id];
  assertNativeBindings(reopened.elements);

  const find = id => reopened.elements.find(el => el.id === id);
  const streamArrow = find(unboundRouted.arrow.id);
  assert.deepEqual(streamArrow.startBinding, {
    elementId: source.bindingTarget.id,
    fixedPoint: [1, 0.5001],
    mode: 'inside',
  });
  assert.deepEqual(streamArrow.endBinding, {
    elementId: target.bindingTarget.id,
    fixedPoint: [0, 0.5001],
    mode: 'inside',
  });

  const customArrow = find(customPortArrow.id);
  assert.deepEqual(customArrow.startBinding, explicitStart);
  assert.deepEqual(customArrow.endBinding, {
    elementId: target.bindingTarget.id,
    fixedPoint: [0.75, 1],
    mode: 'inside',
  });

  const loopArrow = find(selfLoop.id);
  assert.equal(loopArrow.startBinding.elementId, target.bindingTarget.id);
  assert.equal(loopArrow.endBinding.elementId, target.bindingTarget.id);
  assert.equal(loopArrow.startBinding.mode, 'inside');
  assert.equal(loopArrow.endBinding.mode, 'inside');
  assert.notEqual(loopArrow.startBinding.fixedPoint[1], loopArrow.endBinding.fixedPoint[1]);
  assert.equal(
    find(target.bindingTarget.id).boundElements.filter(ref => ref.type === 'arrow' && ref.id === selfLoop.id).length,
    1,
  );
});

test('bindDrawArrows rejects non-record bindings and uncomputable degenerate target geometry', () => {
  const scene = new Scene({ style: 'default', seed: 89, now: SCENE_EPOCH });
  const a = scene.rect(20, 20, 120, 60);
  const b = scene.rect(220, 20, 120, 60);
  const arrow = scene.arrow([[140, 50], [220, 50]]);
  arrow.startBinding = 'invalid';

  assert.throws(
    () => {
      const prepared = prepareDrawSceneExport({
        id: 'bad-binding',
        title: 'Bad Binding',
        scene,
        nodes: [
          { id: 'a', label: 'A', elements: [a] },
          { id: 'b', label: 'B', elements: [b] },
        ],
        relations: [{ id: 'e1', from: 'a', to: 'b', label: 'calls', elements: [arrow] }],
      });
      compileDrawSceneSource(prepared.source, prepared.drawBindings);
    },
    error => error.diagnostics?.some(d => d.code === 'DRAW_SCENE_INVALID_BINDING'),
  );

  // Zero-width target card cannot produce a computable fixedPoint.
  const degenerateScene = new Scene({ style: 'default', seed: 90, now: SCENE_EPOCH });
  const zeroBox = degenerateScene.rect(20, 20, 0, 60);
  const okBox = degenerateScene.rect(200, 20, 120, 60);
  const degArrow = degenerateScene.arrow([[20, 50], [200, 50]]);

  assert.throws(
    () => {
      const prepared = prepareDrawSceneExport({
        id: 'degenerate-card',
        title: 'Degenerate Card',
        scene: degenerateScene,
        nodes: [
          { id: 'a', label: 'A', elements: [zeroBox] },
          { id: 'b', label: 'B', elements: [okBox] },
        ],
        relations: [{ id: 'e1', from: 'a', to: 'b', label: 'calls', elements: [degArrow] }],
      });
      compileDrawSceneSource(prepared.source, prepared.drawBindings);
    },
    error => error.diagnostics?.some(d => d.code === 'DRAW_SCENE_INVALID_BINDING'),
  );
});
