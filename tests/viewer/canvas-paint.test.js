import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectCanvasPaint } from './canvas-paint.js';

function fixture(theme = 'light', pixel = [232, 241, 252, 255]) {
  const canvas = { className: 'excalidraw__canvas static', classList: { contains: key => key === 'static' }, width: 1440, height: 770,
    getBoundingClientRect: () => ({ x: 0, y: 130, width: 1440, height: 770 }),
    getContext: () => ({ getImageData: () => ({ data: pixel }) }) };
  const editor = { className: `excalidraw${theme === 'dark' ? ' theme--dark' : ''}`,
    classList: { contains: key => key === 'theme--dark' && theme === 'dark' }, querySelectorAll: () => [canvas] };
  const style = { filter: theme === 'dark' ? 'invert(0.93) hue-rotate(180deg)' : 'none', display: 'block', visibility: 'visible', opacity: '1' };
  return { editor, canvas, style, getStyle: item => item === editor ? { getPropertyValue: () => style.filter } : style };
}

test('native canvas paint gate requires real non-white bitmap samples and the matching theme filter', () => {
  for (const theme of ['light', 'dark']) {
    const input = fixture(theme), proof = inspectCanvasPaint(input.editor, theme, input.getStyle);
    assert.equal(proof.valid, true); assert.equal(proof.sampleBased, true); assert.equal(proof.visualGateRequired, true);
    assert.equal(proof.canvases[0].nonWhiteSamples, 96);
    for (const pixel of [[255, 255, 255, 255], [0, 0, 0, 0]]) {
      const blank = fixture(theme, pixel);
      assert.equal(inspectCanvasPaint(blank.editor, theme, blank.getStyle).valid, false);
    }
    input.style.filter = theme === 'dark' ? 'none' : 'invert(0.93) hue-rotate(180deg)';
    assert.equal(inspectCanvasPaint(input.editor, theme, input.getStyle).valid, false, 'a theme flag cannot replace the actual filter');
  }
});

test('paint gate refuses hidden/zero-sized/non-static canvases, wrong theme classes and unknown themes', () => {
  for (const mutate of [
    input => { input.style.display = 'none'; }, input => { input.style.visibility = 'hidden'; },
    input => { input.style.opacity = '0'; }, input => { input.canvas.width = 0; },
    input => { input.canvas.getBoundingClientRect = () => ({ x: 0, y: 0, width: 0, height: 770 }); },
    input => { input.canvas.classList.contains = () => false; }, input => { input.editor.classList.contains = () => false; },
  ]) {
    const input = fixture('dark'); mutate(input);
    assert.equal(inspectCanvasPaint(input.editor, 'dark', input.getStyle).valid, false);
  }
  assert.equal(inspectCanvasPaint(undefined, 'dark', () => undefined).valid, false);
  const input = fixture();
  assert.throws(() => inspectCanvasPaint(input.editor, 'other', input.getStyle), /light\/dark/);
});
