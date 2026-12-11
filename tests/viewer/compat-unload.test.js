import assert from 'node:assert/strict';
import test from 'node:test';
import { installUnloadToPagehideCompat } from '../../src/viewer/compatUnload.js';

test('redirects window unload listeners to pagehide symmetrically and idempotently', () => {
  const calls = [];
  const target = {
    addEventListener(type, listener, options) {
      calls.push(['add', this === target, type, listener, options]);
    },
    removeEventListener(type, listener, options) {
      calls.push(['remove', this === target, type, listener, options]);
    },
  };

  assert.equal(installUnloadToPagehideCompat(target), true);
  assert.equal(installUnloadToPagehideCompat(target), false);

  const onUnload = () => {};
  const onBlur = () => {};
  target.addEventListener('unload', onUnload, false);
  target.addEventListener('blur', onBlur, { passive: true });
  target.removeEventListener('unload', onUnload, false);
  target.removeEventListener('blur', onBlur, { passive: true });

  assert.deepEqual(calls, [
    ['add', true, 'pagehide', onUnload, false],
    ['add', true, 'blur', onBlur, { passive: true }],
    ['remove', true, 'pagehide', onUnload, false],
    ['remove', true, 'blur', onBlur, { passive: true }],
  ]);
});

test('dispatches pagehide to unload listeners on a real EventTarget and preserves beforeunload', () => {
  const target = new EventTarget();
  assert.equal(installUnloadToPagehideCompat(target), true);
  let unloadCalls = 0;
  let beforeUnloadCalls = 0;
  const onUnload = () => { unloadCalls++; };
  const onBeforeUnload = () => { beforeUnloadCalls++; };
  target.addEventListener('unload', onUnload);
  target.addEventListener('beforeunload', onBeforeUnload);
  target.dispatchEvent(new Event('pagehide'));
  target.dispatchEvent(new Event('beforeunload'));
  assert.equal(unloadCalls, 1);
  assert.equal(beforeUnloadCalls, 1);
  target.removeEventListener('unload', onUnload);
  target.dispatchEvent(new Event('pagehide'));
  assert.equal(unloadCalls, 1);
});

test('ignores missing or non-EventTarget inputs safely', () => {
  assert.equal(installUnloadToPagehideCompat(null), false);
  assert.equal(installUnloadToPagehideCompat({}), false);
});
