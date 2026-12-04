import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { promisify } from 'node:util';
import { projectView } from '../../src/adapter/index.js';
import { saveBundle, saveChainBundle } from '../../src/bundle/index.js';
import { sceneFor } from '../adapter/helpers.js';
import { inputFor } from '../bundle/helpers.js';

const execFileAsync = promisify(execFile);

test('cold fresh component/sequence geometry and all saved profiles need no engines or WASM', async () => {
  const root = fileURLToPath(new URL('../..', import.meta.url));
  const loader = fileURLToPath(new URL('../bundle/fixtures/block-layout-engines-loader.mjs', import.meta.url));
  const verifier = fileURLToPath(new URL('../adapter/fixtures/cold-family-layout.mjs', import.meta.url));
  const { stdout } = await execFileAsync(process.execPath,
    ['--experimental-loader', loader, verifier], { cwd: root, timeout: 30000, maxBuffer: 1024 * 1024 });
  const results = JSON.parse(stdout);
  assert.equal(results.length, 6);
  assert.deepEqual(results.map(({ family, presentation }) => `${family}:${presentation}`),
    ['component:pre-E2', 'component:e2', 'component:c4-2b', 'sequence:pre-E2', 'sequence:e2', 'sequence:c4-2b']);
});

test('cold saved-scene admission opens v1/v3 and exports without importing layout engines', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'locus-map-engine-boundary-'));
  try {
    const legacyPath = join(directory, 'legacy.json');
    const chainPath = join(directory, 'chain.json');
    await writeFile(legacyPath, await saveBundle(await inputFor('semantic')));

    const [model, chain] = await Promise.all([
      readFile(new URL('../../tests/fixtures/chain/model.json', import.meta.url), 'utf8').then(JSON.parse),
      readFile(new URL('../../tests/fixtures/chain/chain.json', import.meta.url), 'utf8').then(JSON.parse),
    ]);
    const scenes = Object.fromEntries(chain.views.map(view => {
      const projected = projectView(model, chain, view.id);
      return [view.id, sceneFor(projected)];
    }));
    await writeFile(chainPath, await saveChainBundle({ model, chain, scenes }));

    const loader = fileURLToPath(new URL('../bundle/fixtures/block-layout-engines-loader.mjs', import.meta.url));
    const child = fileURLToPath(new URL('../bundle/fixtures/cold-saved-scene-admission.mjs', import.meta.url));
    await assert.doesNotReject(execFileAsync(process.execPath,
      ['--experimental-loader', loader, child, legacyPath, chainPath], {
        cwd: fileURLToPath(new URL('../..', import.meta.url)),
        maxBuffer: 1024 * 1024,
      }));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
