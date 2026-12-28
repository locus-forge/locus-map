import test from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, readdir, realpath, rm } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';
import { promisify } from 'node:util';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadChainBundle, saveChainBundle } from '../../src/bundle/chain.js';
import { projectedModel } from '../../src/chain/projection.js';
import { resolveHit } from '../../src/viewer/interaction.js';

import { captionFrame } from '../../src/authoring/staticExport.js';
import { resolveBrowserExecutable } from '../../src/authoring/browserExecutable.mjs';
import { installSuiteStateDir } from '../helpers/local-state.mjs';

await installSuiteStateDir();
const root = fileURLToPath(new URL('../../', import.meta.url));
const drawRoot = dirname(fileURLToPath(import.meta.resolve('@locus-forge/locus-draw/package.json')));
const mapping = element => element.customData?.locusMap;
const labels = scene => scene.elements.filter(element => !element.isDeleted && element.type === 'text'
  && mapping(element)?.kind === 'edge' && mapping(element).role === 'label');

async function checkBuildCaption(filename, provenance, route, { heightPx, fontSizePx }) {
  const { version: map } = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
  const { version: draw } = JSON.parse(await readFile(join(drawRoot, 'package.json'), 'utf8'));
  assert.equal(provenance.route, route);
  assert.deepEqual(provenance.tools, { locusMap: map, locusDraw: draw });
  // Read the delivered pixels. Compare both words and versions against a clean browser rendering.
  const { chromium } = createRequire(join(drawRoot, 'package.json'))('playwright-core');
  const browser = await chromium.launch({ executablePath: (await resolveBrowserExecutable()).path,
    args: ['--disable-gpu', '--use-mock-keychain'] });
  try {
    const page = await browser.newPage();
    const result = await page.evaluate(async ({ data, text, size, height }) => {
      const image = new Image();
      image.src = 'data:image/png;base64,' + data;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = size + 8;
      const context = canvas.getContext('2d');
      const top = image.height - height / 2 - canvas.height / 2;
      context.drawImage(image, 0, -Math.floor(top));
      const pixels = () => context.getImageData(0, 0, canvas.width, canvas.height).data;
      const actual = pixels();
      context.fillStyle = 'white';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.font = `500 ${size}px Arial, sans-serif`;
      context.textAlign = 'right';
      context.textBaseline = 'middle';
      context.fillStyle = '#46566b';
      context.fillText(text, canvas.width - 12, image.height - height / 2 - Math.floor(top));
      const expected = pixels();
      let ink = 0, matching = 0;
      for (let i = 0; i < actual.length; i += 4) {
        if (expected[i] >= 160) continue;
        ink++;
        if (actual[i] < 175) matching++;
      }
      return { ink, matching };
    }, { data: await readFile(filename, 'base64'), text: `Locus Map ${map} · Locus Draw ${draw}`, size: fontSizePx, height: heightPx });
    assert.ok(result.ink > 100 && result.matching / result.ink > 0.95, JSON.stringify(result));
  } finally { await browser.close(); }
}

test('a prepared decision keeps its diagonal, guard and hit targets through export and official restore', {
  skip: process.env.LOCUS_MAP_BROWSER_TESTS !== '1' ? 'Set LOCUS_MAP_BROWSER_TESTS=1 in a Chromium-capable environment.' : false,
  timeout: 240_000,
}, async t => {
  const directory = await mkdtemp(join(await realpath(tmpdir()), 'map-branch-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const input = join(directory, 'input'), output = join(directory, 'output');
  const run = args => promisify(execFile)(process.execPath, args, { cwd: root, timeout: 210_000 });
  await run(['skills/locus-map-research/assets/examples/prepare.mjs', 'decision', input]);
  await run(['scripts/build-map.mjs', '--single-diagram', '--author', join(input, 'author.mjs'),
    '--research', join(input, 'packet.json'), '--source-bindings', join(input, 'bindings.json'), '--out-dir', output]);
  const { model, chain, provenance } = await loadChainBundle(await readFile(join(output, 'library-decision.locus-map.json'), 'utf8'));
  const view = projectedModel(model, chain.views[0]);
  assert.equal(view.presentationProfile, 'compact-b-scenario-candidate-v1');
  const positions = view.layout.positions;
  const spine = ['request', 'member', 'check', 'reservation', 'limit', 'pickup'];
  for (const [i, id] of spine.entries()) {
    assert.equal(positions[id].x, positions.request.x);
    if (i) assert.ok(positions[id].y > positions[spine[i - 1]].y);
  }
  assert.equal(positions.desk.y, positions.locker.y);
  assert.ok(positions.desk.y > positions.pickup.y);
  const { views: [report] } = JSON.parse(await readFile(join(output, 'metrics.json'), 'utf8'));
  await checkBuildCaption(join(output, 'images/decision.png'), provenance, 'research', report.staticDelivery.caption);
  for (const metric of ['zigzags', 'cardOverlaps', 'crossingPairs', 'edgeForeignCard', 'labelOnCard', 'labelOnForeignEdge', 'labelNoSlot']) {
    assert.equal(report.metrics[metric], 0, metric);
  }
  for (const folder of ['export-scenes', 'restored-scenes']) {
    const scene = JSON.parse(await readFile(join(output, folder, 'decision.excalidraw'), 'utf8'));
    for (const [id, side] of Object.entries({ expired: -1, missing: 1, held: -1, full: 1, staffed: -1, self: 1 })) {
      const edge = view.edges.find(e => e.id === id);
      const arrow = scene.elements.find(e => e.type === 'arrow' && mapping(e)?.semanticId === id);
      const label = labels(scene).find(e => e.containerId === arrow.id);
      assert.ok(label.text.replace(/\s+/g, ' ').includes(edge.condition));
      assert.equal(arrow.startBinding.elementId, `lm:node:${edge.from}:shape`);
      assert.equal(arrow.endBinding.elementId, `lm:node:${edge.to}:shape`);
      const [dx, dy] = arrow.points.at(-1);
      assert.ok(Math.sign(dx) === side && dy > 0);
      assert.ok(arrow.points.every(([x, y]) => Math.abs(x * dy - y * dx) < 1e-6));
      // Only the reopened document handles clicks. The static export includes the reading guide.
      if (folder === 'restored-scenes') {
        for (const point of [{ x: arrow.x + dx / 4, y: arrow.y + dy / 4 },
          { x: label.x + label.width / 4, y: label.y + label.height / 2 }]) {
          assert.deepEqual(resolveHit(view, scene.elements, point).focus, { kind: 'edge', id });
        }
      }
    }
  }
});

for (const name of ['minimal', 'c4', 'library-flow', 'library-c4', 'curved']) test(`PlantUML source fixture ${name} builds through the source CLI and fresh official restore`, {
  skip: process.env.LOCUS_MAP_BROWSER_TESTS !== '1' ? 'Set LOCUS_MAP_BROWSER_TESTS=1 in a Chromium-capable environment.' : false,
  timeout: 240_000,
}, async t => {
  await resolveBrowserExecutable();
  const directory = await mkdtemp(join(tmpdir(), `map-skill-${name}-`));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const output = join(directory, 'output');
  const source = name.startsWith('library-')
    ? join(root, 'tests/fixtures/authoring/plantuml', `${name}.puml`)
    : fileURLToPath(new URL(`assets/examples/${name}.puml`, import.meta.resolve('@locus-forge/locus-draw-legacy/skill')));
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
  if (name === 'minimal') await checkBuildCaption(join(output, check.outputs.png), loaded.provenance, 'source', { heightPx: 44, fontSizePx: 16 });
  const saved = await saveChainBundle({ model: loaded.model, chain: loaded.chain,
    scenes: loaded.scenes, baselineScenes: loaded.scenes, provenance: loaded.provenance });
  const reopened = await loadChainBundle(saved);
  assert.deepEqual(reopened.provenance, loaded.provenance);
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
  for (const code of ['FIT_ZOOM_MIN', 'FIT_ZOOM_WARNING', 'RENDERED_TEXT_MIN']) {
    assert.equal(interactiveCheck.checks.find(row => row.code === code), undefined);
  }
  assert.equal(typeof interactiveCheck.fit.zoom, 'number');
  assert.ok(interactiveCheck.fit.zoom > 0 && interactiveCheck.fit.zoom < 0.55);
  assert.deepEqual(interactiveCheck.fit.minTextPxByRole, {});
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
  await promisify(execFile)(process.execPath, ['scripts/build-map.mjs', '--source', source, '--multi-screen', '--reading-png', '--out-dir', compatibilityOut], {
    cwd: root, timeout: 210_000, maxBuffer: 8 * 1024 * 1024,
  });
  const compatibility = JSON.parse(await readFile(join(compatibilityOut, 'check.json'), 'utf8'));
  assert.equal(compatibility.readingMode, interactiveCheck.readingMode);
  assert.equal(compatibility.readingZoom, interactiveCheck.readingZoom);
  assert.deepEqual(compatibility.fit, interactiveCheck.fit);
  assert.deepEqual(compatibility.checks, interactiveCheck.checks);
  const readingPath = join(compatibilityOut, compatibility.outputs.readingPng);
  const png = await readFile(readingPath);
  const { footerHeight, fontSize } = captionFrame(png.readUInt32BE(16), 0);
  await checkBuildCaption(readingPath, loaded.provenance, 'source', { heightPx: footerHeight, fontSizePx: fontSize });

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
  assert.equal(singleCheck.readingZoom, undefined);
  assert.deepEqual(singleCheck.fit, interactiveCheck.fit);
  assert.equal(singleCheck.checks.find(row => row.code === 'FIT_ZOOM_MIN').severity, 'error');
  assert.equal(singleCheck.checks.find(row => row.code === 'FIT_ZOOM_MIN').passed, false);
  assert.equal(singleCheck.checks.find(row => row.code === 'FIT_ZOOM_WARNING').severity, 'warning');
  assert.equal(singleCheck.checks.find(row => row.code === 'FIT_ZOOM_WARNING').passed, false);
  assert.equal(singleCheck.checks.find(row => row.code === 'RENDERED_TEXT_MIN').severity, 'error');
  assert.equal(singleCheck.checks.find(row => row.code === 'TEXT_AT_100_PERCENT_MIN'), undefined);
});
