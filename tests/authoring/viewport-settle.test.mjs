import test from 'node:test';
import assert from 'node:assert/strict';
import { settledViewport } from '../../src/authoring/viewportSettle.js';

const clock = () => { let t = 0; return { now: () => t, sleep: async ms => { t += ms; } }; };

test('settledViewport waits for an asynchronously applied window size', async () => {
  const sizes = [{ width: 1440, height: 813 }, { width: 1440, height: 813 }, { width: 1440, height: 900 }];
  const { now, sleep } = clock();
  let reads = 0;
  const observed = await settledViewport({ width: 1440, height: 900 }, { read: () => sizes[Math.min(reads++, sizes.length - 1)], now, sleep });
  assert.deepEqual(observed, { width: 1440, height: 900 });
  assert.equal(reads, 3);
});

test('settledViewport returns the last observed size after its bounded wait, so the caller still refuses it', async () => {
  const { now, sleep } = clock();
  let reads = 0;
  const observed = await settledViewport({ width: 1440, height: 900 }, { read: () => { reads++; return { width: 1440, height: 813 }; }, now, sleep, timeoutMs: 100, intervalMs: 25 });
  assert.deepEqual(observed, { width: 1440, height: 813 });
  assert.equal(reads, 5);
});
