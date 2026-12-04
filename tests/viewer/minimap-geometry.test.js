import assert from 'node:assert/strict';
import test from 'node:test';
import { minimapFrame, minimapRect } from '../../src/viewer/minimapGeometry.js';

test('zooming beyond Fit scales the drawing within the full visible window', () => {
  const scene = [-100, -40, 200, 80];
  const sizes = [1, 2, 4].map(factor => {
    const camera = { x: 50 - 150 * factor, y: 20 - 100 * factor, width: 300 * factor, height: 200 * factor };
    const frame = minimapFrame(scene, camera);
    const drawing = minimapRect(scene, frame);
    const window = minimapRect([camera.x, camera.y, camera.x + camera.width, camera.y + camera.height], frame);
    assert(parseFloat(window.left) > 0 && parseFloat(window.top) > 0);
    assert(parseFloat(window.width) + parseFloat(window.left) < 100);
    return parseFloat(drawing.width);
  });
  assert.equal(sizes[0], 2 * sizes[1]);
  assert.equal(sizes[1], 2 * sizes[2]);
});

test('off-scene panning includes both the empty viewport and a distant drawing', () => {
  const drawing = [300, 120, 600, 200], camera = { x: -1800, y: -1000, width: 400, height: 280 };
  const frame = minimapFrame(drawing, camera);
  assert(frame.left <= camera.x && frame.top <= camera.y);
  assert(frame.left + frame.width >= drawing[2] && frame.top + frame.height >= drawing[3]);
  const smallCamera = { x: 375, y: 150, width: 60, height: 30 };
  assert.deepEqual(minimapFrame(drawing, smallCamera), minimapFrame(drawing, { ...smallCamera, x: 400 }));
});
