import assert from 'node:assert/strict';
import test from 'node:test';
import { followDrawPorts } from '../../src/adapter/editGeometry.js';
import { applyEditorBindings, createPortableBindingMapper } from '../../src/adapter/nativeArrowBindings.js';

const card = { type: 'rectangle', id: 'left', x: 10, y: 10, width: 100, height: 80, angle: 0 };
const arrow = {
  id: 'send', type: 'arrow', x: 110, y: 30, width: 90, height: 0, points: [[0, 0], [90, 0]], angle: 0,
  startBinding: { elementId: 'left', fixedPoint: [1, 0.25], mode: 'inside' },
  endBinding: { elementId: 'right', fixedPoint: [0, 0.25], mode: 'orbit' },
};
const scene = [card, { ...card, id: 'right', x: 200 }, arrow];

test('editor binding fields stay out of portable scenes and undo restores the exact original ports', () => {
  const fromEditor = createPortableBindingMapper(scene);
  const edit = structuredClone(scene);
  applyEditorBindings(edit);
  const edge = edit[2];
  assert.ok(Number.isFinite(edge.startBinding.focus) && Number.isFinite(edge.startBinding.gap));
  assert.deepEqual(fromEditor(edit), scene);
  // A changed endpoint on the same card has a new relative position.
  edge.points[1][1] = 20;
  edge.height = 20;
  const moved = fromEditor(edit)[2];
  assert.deepEqual(moved.startBinding, arrow.startBinding);
  assert.deepEqual(moved.endBinding, { elementId: 'right', mode: 'orbit', fixedPoint: [0, 0.5001] });
  assert.ok(!Object.hasOwn(edge.endBinding, 'mode'), 'taking a snapshot does not change the editor');
  edge.points[1][1] = 0;
  edge.height = 0;
  assert.deepEqual(fromEditor(edit), scene);
  edge.startBinding = null;
  edge.endBinding.elementId = 'different';
  const changed = fromEditor(edit)[2];
  assert.equal(changed.startBinding, null);
  assert.equal(changed.endBinding.elementId, 'different');
});

test('elbows keep their fixed point in the editor and old focus/gap values round-trip unchanged', () => {
  const legacy = { elementId: 'left', focus: -0.25, gap: 7 };
  const source = [scene[0], scene[1], { ...arrow, elbowed: true, startBinding: legacy,
    endBinding: { ...arrow.endBinding, mode: 'skip' } }];
  const copy = structuredClone(source);
  applyEditorBindings(copy);
  assert.deepEqual(copy[2].startBinding, legacy);
  assert.deepEqual(copy[2].endBinding.fixedPoint, arrow.endBinding.fixedPoint);
  assert.deepEqual(createPortableBindingMapper(source)(copy), source);
});

const update = (element, fields) => ({ ...element, ...fields });

test('a drag of either target preserves a fixed opposite port even with a different binding mode', () => {
  for (const endBinding of [
    { ...arrow.endBinding, mode: 'inside' },
    arrow.endBinding,
    { ...arrow.endBinding, mode: 'skip' },
    { elementId: 'right', focus: 0.25, gap: 3 },
  ]) {
    const source = [scene[0], scene[1], { ...arrow, endBinding }];
    const before = structuredClone(source);
    applyEditorBindings(before);
    const [left, right, edge] = before;
    // The editor shifted the stationary tip 10 units up while moving the other card.
    const dragged = [left, { ...right, x: 240, y: 50 }, { ...edge, y: 20, points: [[0, 0], [130, 60]] }];
    const result = followDrawPorts(source, before, dragged, update);
    assert.equal(result[2].x, 110);
    assert.equal(result[2].y, 30);
    assert.equal(result[2].y + result[2].points.at(-1)[1], endBinding.mode === 'inside' ? 70 : 80);
    assert.equal(followDrawPorts(source, before, before, update), before);
  }
});

test('a loop translates both fixed endpoints once without reattaching a missing end', () => {
  const loop = { ...arrow, points: [[0, 0], [40, 0], [40, 40], [0, 40]],
    endBinding: { elementId: 'left', mode: 'inside', fixedPoint: [1, 0.75] } };
  const source = [card, loop];
  const before = structuredClone(source);
  applyEditorBindings(before);
  const moved = [{ ...card, x: 30 }, before[1]];
  const [, result] = followDrawPorts(source, before, moved, update);
  assert.equal(result.x, 130);
  assert.deepEqual(result.points, [[0, 0], [20, 0], [20, 40], [0, 40]]);
  moved[1] = { ...before[1], endBinding: null };
  const [, detached] = followDrawPorts(source, before, moved, update);
  assert.equal(detached.endBinding, null);
});
