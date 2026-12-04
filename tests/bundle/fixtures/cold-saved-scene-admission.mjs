import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createSceneSkeleton } from '../../../src/adapter/index.js';
import { loadBundle, loadChainBundle } from '../../../src/bundle/index.js';
import { exportSceneBlob } from '../../../src/bundle/browser.js';

const [v1Path, v3Path] = process.argv.slice(2);
const legacy = await loadBundle(await readFile(v1Path, 'utf8'));
const chain = await loadChainBundle(await readFile(v3Path, 'utf8'));
assert.equal(legacy.bundle.manifest.version, 1);
assert.equal(chain.bundle.manifest.version, 3);

const exported = await exportSceneBlob(legacy);
assert.equal(exported.type, 'application/json');
assert.ok(exported.size > 0);

assert.throws(() => createSceneSkeleton(legacy.model), error => error.code === 'LAYOUT_ENGINES_REQUIRED');
