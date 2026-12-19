import test from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadChainBundle, saveChainBundle } from '../../src/bundle/chain.js';

import { resolveBrowserExecutable } from '../../src/authoring/browserExecutable.mjs';
const root = fileURLToPath(new URL('../../', import.meta.url));
const drawRoot = dirname(fileURLToPath(import.meta.resolve('@locus-forge/locus-draw/package.json')));
const mapping = element => element.customData?.locusMap;
const labels = scene => scene.elements.filter(element => !element.isDeleted && element.type === 'text'
  && mapping(element)?.kind === 'edge' && mapping(element).role === 'label');

for (const name of ['minimal', 'c4', 'library-flow', 'curved']) test(`shipped ${name} skill example builds through the source CLI and fresh official restore`, {
  skip: process.env.LOCUS_MAP_BROWSER_TESTS !== '1' ? 'Set LOCUS_MAP_BROWSER_TESTS=1 in a Chromium-capable environment.' : false,
  timeout: 240_000,
}, async t => {
  await resolveBrowserExecutable();
  const directory = await mkdtemp(join(tmpdir(), `map-skill-${name}-`));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const output = join(directory, 'output');
  const source = name === 'library-flow'
    ? join(root, 'skills/locus-map/assets/examples/library-flow.puml')
    : join(drawRoot, 'skills/locus-draw/assets/examples', `${name}.puml`);
  await promisify(execFile)(process.execPath, ['scripts/build-map.mjs',
    '--source', source,
    '--out-dir', output], { cwd: root, timeout: 210_000, maxBuffer: 8 * 1024 * 1024 });
  const check = JSON.parse(await readFile(join(output, 'check.json'), 'utf8'));
  assert.equal(check.status, 'draft', JSON.stringify(check));
  assert.equal(check.render, 'passed', JSON.stringify(check));
  assert.equal(check.checks.some(row => row.severity === 'error' && !row.passed), false);
  const files = await readdir(output), bundleName = files.find(file => file.endsWith('.locus-map.json'));
  assert(bundleName, 'The official readback must deliver a document.');
  const loaded = await loadChainBundle(await readFile(join(output, bundleName), 'utf8'));
  const saved = await saveChainBundle({ model: loaded.model, chain: loaded.chain,
    scenes: loaded.scenes, baselineScenes: loaded.scenes });
  const reopened = await loadChainBundle(saved);
  assert.deepEqual(reopened.scenes, loaded.scenes);
  if (name === 'library-flow') {
    assert.equal(loaded.model.presentationProfile, 'editorial-v5');
    const sceneLabels = labels(loaded.scenes[loaded.chain.rootViewId]);
    for (const value of ['book\nrequest', 'recorded\nloan']) {
      const label = sceneLabels.find(element => element.originalText === value);
      assert(label, `Missing shipped ${value} label.`);
      assert.equal(label.text, value);
      assert.equal(label.fontFamily, 2);
      assert.equal(label.autoResize, false);
    }
  }
});

test('shipped role-zoned C4 draw-scene-v1 example builds in default interactive mode and fails FIT_ZOOM_MIN under --single-screen', {
  skip: process.env.LOCUS_MAP_BROWSER_TESTS !== '1' ? 'Set LOCUS_MAP_BROWSER_TESTS=1 in a Chromium-capable environment.' : false,
  timeout: 240_000,
}, async t => {
  await resolveBrowserExecutable();
  const directory = await mkdtemp(join(tmpdir(), 'map-skill-c4-role-zoned-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const topicCopy = join(directory, 'c4-role-zoned');
  await cp(join(root, 'skills/locus-map/assets/examples/c4-role-zoned'), topicCopy, { recursive: true });
  const source = join(topicCopy, 'c4-role-zoned.mjs');

  const interactiveOut = join(directory, 'output-interactive');
  await promisify(execFile)(process.execPath, ['scripts/build-map.mjs', '--source', source, '--out-dir', interactiveOut], {
    cwd: root, timeout: 210_000, maxBuffer: 8 * 1024 * 1024,
  });
  const interactiveCheck = JSON.parse(await readFile(join(interactiveOut, 'check.json'), 'utf8'));
  assert.equal(interactiveCheck.status, 'draft');
  assert.equal(interactiveCheck.render, 'passed');
  assert.equal(interactiveCheck.readingMode, 'interactive');
  assert.equal(interactiveCheck.readingZoom, 1);
  assert.equal(interactiveCheck.checks.some(row => row.severity === 'error' && !row.passed), false);
  const fitRow = interactiveCheck.checks.find(row => row.code === 'FIT_ZOOM_MIN');
  assert.equal(fitRow.severity, 'warning');
  assert.equal(fitRow.passed, false);
  const loaded = await loadChainBundle(await readFile(join(interactiveOut, 'c4-role-zoned.locus-map.json'), 'utf8'));
  const saved = await saveChainBundle({ model: loaded.model, chain: loaded.chain, scenes: loaded.scenes, baselineScenes: loaded.scenes });
  assert.deepEqual((await loadChainBundle(saved)).scenes, loaded.scenes);

  const singleOut = join(directory, 'output-single');
  await assert.rejects(
    promisify(execFile)(process.execPath, ['scripts/build-map.mjs', '--source', source, '--single-screen', '--out-dir', singleOut], {
      cwd: root, timeout: 210_000, maxBuffer: 8 * 1024 * 1024,
    }),
    error => error.code === 2 && /FIT_ZOOM_MIN/.test(error.stderr),
  );
  const singleCheck = JSON.parse(await readFile(join(singleOut, 'check.json'), 'utf8'));
  assert.equal(singleCheck.status, 'failed');
  assert.equal(singleCheck.readingMode, 'single-screen');
  assert.equal(singleCheck.checks.find(row => row.code === 'FIT_ZOOM_MIN').severity, 'error');
});
