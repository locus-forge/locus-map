import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { measureElements, CANVASES } from '../../scripts/traceability/view.mjs';
import { sceneFor } from '../adapter/helpers.js';
import { saveBundle } from '../../src/bundle/index.js';
const model = JSON.parse(await readFile(new URL('../fixtures/layouts/semantic.json', import.meta.url), 'utf8'));
const scene = sceneFor(model);
test('an explicit viewport changes Fit for the same graph and preserves the standalone default', () => {
  const run = viewport => measureElements(model, scene.elements, { source: 'scene', viewport, shortestPaths: false });
  const narrow = run({ width: 512, height: 384 }), wide = run({ width: 1440, height: 900 });
  assert.ok(narrow.fit.fitApplication < wide.fit.fitApplication);
  assert.deepEqual(narrow.edges, wide.edges, 'The viewport must preserve the geometry and meaning of the map');
  assert.equal(run().fit.fitApplication, run(CANVASES.application).fit.fitApplication);
  for (const viewport of [{ width: 0, height: 10 }, { width: 10, height: Infinity }, { width: 10, height: 10, extra: true }]) {
    assert.throws(() => run(viewport), error => error.diagnostics.some(row => row.code === 'INVALID_VIEWPORT'));
  }
});
test('the CLI passes the viewport to the measurement step and records it in the report', async t => {
  const directory = await mkdtemp(resolve(tmpdir(), 'map-measure-viewport-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const file = resolve(directory, 'scene.json');
  await writeFile(file, await saveBundle({ model, scene }));
  const script = new URL('../../scripts/measure-traceability.mjs', import.meta.url).pathname;
  const { stdout } = await promisify(execFile)(process.execPath, [script, '--scene', file, '--viewport', '1024x768', '--no-shortest-paths']);
  assert.deepEqual(JSON.parse(stdout).input.viewport, { width: 1024, height: 768 });
  await assert.rejects(promisify(execFile)(process.execPath, [script, '--scene', file, '--viewport', 'zero']), error => error.code === 2 && error.stderr.includes('INVALID_VIEWPORT'));
});
