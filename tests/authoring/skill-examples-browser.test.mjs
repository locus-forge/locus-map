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

for (const name of ['minimal', 'c4', 'library-flow', 'library-c4', 'curved']) test(`shipped ${name} skill example builds through the source CLI and fresh official restore`, {
  skip: process.env.LOCUS_MAP_BROWSER_TESTS !== '1' ? 'Set LOCUS_MAP_BROWSER_TESTS=1 in a Chromium-capable environment.' : false,
  timeout: 240_000,
}, async t => {
  await resolveBrowserExecutable();
  const directory = await mkdtemp(join(tmpdir(), `map-skill-${name}-`));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const output = join(directory, 'output');
  const source = name.startsWith('library-')
    ? join(root, 'skills/locus-map/assets/examples', `${name}.puml`)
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
  if (name === 'library-c4') {
    assert.ok(!check.checks.some(row => row.code === 'MAIN_PATH_MISSING'));
    const scene = reopened.scenes[reopened.chain.rootViewId];
    assert.ok(scene.elements.some(element => !element.isDeleted && element.text === reopened.model.title));
    const card = scene.elements.filter(element => !element.isDeleted && element.type === 'text'
      && mapping(element)?.semanticId === 'intake').sort((a, b) => a.y - b.y);
    assert.deepEqual(card.map(element => [mapping(element).role, element.text.replace(/\s+/g, ' ')]), [
      ['tag', '«component»'],
      ['name', 'LoanIntake'],
      ['technology', '[JavaScript]'],
      ['responsibility', 'Checks reader and copy IDs to register a loan'],
    ]);
    for (let i = 1; i < card.length; i++) assert.ok(card[i - 1].y + card[i - 1].height <= card[i].y);
  }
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

const citeSlice = (lines, citation, expectedFile) => {
  const match = /^([^:]+):(\d+)(?:-(\d+))?$/.exec(citation);
  assert.ok(match, `Expected file:line citation, got ${citation}`);
  assert.equal(match[1], expectedFile);
  const start = Number(match[2]);
  const end = Number(match[3] ?? match[2]);
  assert.ok(start >= 1 && end >= start && end <= lines.length, `Citation out of range: ${citation}`);
  return lines.slice(start - 1, end).join('\n');
};

test('shipped role-zoned C4 draw-scene-v1 example builds in default interactive mode, matches its contract, and fails FIT_ZOOM_MIN under --single-screen', {
  skip: process.env.LOCUS_MAP_BROWSER_TESTS !== '1' ? 'Set LOCUS_MAP_BROWSER_TESTS=1 in a Chromium-capable environment.' : false,
  timeout: 240_000,
}, async t => {
  await resolveBrowserExecutable();
  const directory = await mkdtemp(join(tmpdir(), 'map-skill-c4-role-zoned-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const topicCopy = join(directory, 'c4-role-zoned');
  await cp(join(root, 'skills/locus-map/assets/examples/c4-role-zoned'), topicCopy, { recursive: true });
  const source = join(topicCopy, 'c4-role-zoned.mjs');
  const contractName = 'forecast-runner-contract.json';
  const contractText = await readFile(join(topicCopy, contractName), 'utf8');
  const contractLines = contractText.split('\n');
  const contract = JSON.parse(contractText);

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
  const reopened = await loadChainBundle(saved);
  assert.deepEqual(reopened.scenes, loaded.scenes);

  const scene = reopened.scenes[reopened.chain.rootViewId];
  assert.ok(scene.elements.some(element => !element.isDeleted && element.text === reopened.model.title));

  const expectedNodes = new Map([
    [contract.actor.id, { type: '«person»', ...contract.actor }],
    ...Object.entries(contract.components).map(([id, entry]) => [id, { type: '«component»', ...entry }]),
    ['signal_service', { type: '«external system»', ...contract.externals.signal_service }],
    ['serving_gw', { type: '«external system»', ...contract.externals.serving_gw }],
    ...Object.entries(contract.stores).map(([id, entry]) => [id, { type: '«data store»', ...entry }]),
  ]);
  assert.deepEqual(reopened.model.nodes.map(node => node.id).sort(), [...expectedNodes.keys()].sort());

  for (const node of reopened.model.nodes) {
    const expected = expectedNodes.get(node.id);
    assert.equal(node.label, expected.name, `${node.id} label must match contract`);
    assert.ok(node.body && node.body !== expected.responsibility, `${node.id} needs substantive Inspector details`);
    const rows = scene.elements
      .filter(element => !element.isDeleted && element.type === 'text'
        && mapping(element)?.kind === 'node' && mapping(element)?.semanticId === node.id)
      .sort((a, b) => a.y - b.y);
    assert.deepEqual(rows.map(element => element.text.replace(/\s+/g, ' ').trim()), [
      expected.type,
      expected.name,
      `[${expected.technology}]`,
      expected.responsibility,
    ], `${node.id} card rows must follow C4 type/name/technology/responsibility order`);
    assert.ok(!rows[0].text.includes('·'), `${node.id} type row must keep only the element type`);
    for (let i = 1; i < rows.length; i++) {
      assert.ok(rows[i - 1].y + rows[i - 1].height <= rows[i].y, `${node.id} card text rows overlap`);
    }
    assert.ok(Array.isArray(node.sources) && node.sources.length > 0, `${node.id} requires contract sources`);
    const cited = node.sources.map(citation => citeSlice(contractLines, citation, contractName)).join('\n');
    assert.ok(cited.includes(expected.name), `${node.id} citation must back its name`);
    assert.ok(cited.includes(expected.technology), `${node.id} citation must back its technology`);
  }

  assert.equal(reopened.model.edges.length, 14);
  for (const edge of reopened.model.edges) {
    assert.ok(edge.body?.trim(), `${edge.id} requires Inspector details`);
    assert.ok(Array.isArray(edge.sources) && edge.sources.length > 0, `${edge.id} requires contract sources`);
    const cited = edge.sources.map(citation => citeSlice(contractLines, citation, contractName)).join('\n');
    const sender = expectedNodes.get(edge.from);
    const action = Object.values(sender).find(value => value?.action === edge.label);
    assert.ok(action, `${edge.from} must own the operation ${edge.label}`);
    assert.ok([edge.to, expectedNodes.get(edge.to).name].includes(action.target), edge.id);
    assert.ok(cited.includes(edge.label), `${edge.id} citation must back "${edge.label}"`);
  }

  const compatibilityOut = join(directory, 'output-multi');
  await promisify(execFile)(process.execPath, ['scripts/build-map.mjs', '--source', source, '--multi-screen', '--out-dir', compatibilityOut], {
    cwd: root, timeout: 210_000, maxBuffer: 8 * 1024 * 1024,
  });
  const compatibility = JSON.parse(await readFile(join(compatibilityOut, 'check.json'), 'utf8'));
  assert.equal(compatibility.readingMode, interactiveCheck.readingMode);
  assert.equal(compatibility.readingZoom, interactiveCheck.readingZoom);
  assert.deepEqual(compatibility.checks, interactiveCheck.checks);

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
