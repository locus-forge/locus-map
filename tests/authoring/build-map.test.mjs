import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile, rename, symlink, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { projectView } from '../../src/adapter/chain.js';
import { buildMap } from '../../src/authoring/buildMap.mjs';
import { MapAuthoringError } from '../../src/authoring/mapAuthoring.js';
import { runAuthorModule } from '../../src/authoring/moduleRunner.mjs';
import { checkInstalledDraw } from '../../src/authoring/runtimeIdentity.mjs';
import { decodeBrowserResult, runBrowserBuild } from '../../src/authoring/browserBuild.mjs';
import { saveChainBundle, loadChainBundle } from '../../src/bundle/chain.js';
import { sanitizeChainScene } from '../../src/bundle/scene.js';
import { verifyRegenerationArtifacts, REGENERATION_ARTIFACTS } from '../../src/authoring/regenerationArtifacts.mjs';
import { layoutModel } from '../../src/adapter/layout.js';
import { sceneFor } from '../adapter/helpers.js';
import { layoutEngines } from '../setup.mjs';
import { buildAcceptedPacket, researchPayload, fixtureRevision } from '../research/fixtures.mjs';
import { createResearchPacket, admitResearchStage, researchStageInputs } from '../../src/research/contract.js';
import { createStaticDeliveryScene, STATIC_DELIVERY_PROFILES } from '../../src/adapter/staticDelivery.js';
import { sceneCardTemplate } from '../../src/adapter/cards/template.js';
import { convertElements, pngFixtureForScene, withoutGuide } from '../adapter/static-delivery-helpers.js';
import { sufficientPayloads, admitSufficient, sufficientAuthorSource } from '../fixtures/authoring/sufficient.mjs';

const contract = JSON.parse(await readFile(new URL('../../skills/locus-map-research/references/stages.json', import.meta.url), 'utf8'));
const revision = fixtureRevision;
const productRoot = new URL('../../', import.meta.url).pathname;
const authorPath = new URL('../fixtures/authoring/map.mjs', import.meta.url).pathname;

test('browser result transport round-trips nonbreaking spaces and HTML metacharacters', () => {
  const value = { ok: true, text: 'Unicode\u00a0text Δ & <guard>' };
  const encoded = Buffer.from(JSON.stringify(value), 'utf8').toString('base64');
  assert.deepEqual(decodeBrowserResult(`<pre id="result">${encoded}</pre>`), value);
});

async function fixtureInputs(directory, packet = buildAcceptedPacket(contract, revision)) {
  const researchPath = join(directory, 'research.json'), bindingsPath = join(directory, 'bindings.json');
  await writeFile(researchPath, JSON.stringify(packet));
  await writeFile(bindingsPath, JSON.stringify({ repositories: { 'https://github.com/locus-forge/locus-map': { root: productRoot } }, documents: {} }));
  return { researchPath, bindingsPath };
}

test('author semantic and layout refusals precede browser discovery', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'author-before-browser-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const inputs = await fixtureInputs(directory);
  for (const phase of ['semantic', 'layout']) {
    let resolutions = 0;
    const refusal = new MapAuthoringError([{ code: 'AUTHOR_REFUSAL', path: '/author', message: `${phase} refused.` }]);
    await assert.rejects(buildMap({ authorPath, ...inputs, outputDir: join(directory, phase) }, {
      authorRunner: async (...args) => {
        if (args[1] === phase) throw refusal;
        return runAuthorModule(...args);
      },
      browserResolver: async () => {
        resolutions++;
        throw new MapAuthoringError([{ code: 'BROWSER_REQUIRED', path: '/browser', message: 'No browser.' }]);
      },
    }), error => error === refusal);
    assert.equal(resolutions, 0);
  }
});

async function browserDouble({ model, chain, provenance, viewport, staticDelivery = false }) {
  const scenes = Object.fromEntries(chain.views.map(view => {
    const projected = projectView(model, chain, view.id);
    const scene = sceneFor(projected);
    const routes = layoutModel(projected, layoutEngines).edgeRoutes ?? new Map();
    for (const element of scene.elements) {
      const mapping = element.customData?.locusMap;
      const box = mapping?.kind === 'edge' && element.type === 'text' && routes.get(mapping.semanticId)?.labelBox;
      if (box) Object.assign(element, { x: box.left, y: box.top, width: box.right - box.left, height: box.bottom - box.top });
    }
    const normalized = sanitizeChainScene(scene);
    return [view.id, staticDelivery && STATIC_DELIVERY_PROFILES.includes(sceneCardTemplate(normalized).id)
      ? withoutGuide(projected, normalized) : normalized];
  }));
  const exportScenes = staticDelivery ? Object.fromEntries(await Promise.all(chain.views.map(async view => {
    const projected = projectView(model, chain, view.id);
    return [view.id, await createStaticDeliveryScene(projected, scenes[view.id], { sourceDescription: model.description, convertElements })];
  }))) : undefined;
  const images = Object.fromEntries(chain.views.map(view => {
    const png = staticDelivery ? pngFixtureForScene(exportScenes[view.id]) : Buffer.from(`PNG test double ${view.id}`);
    return [view.id, png.toString('base64')];
  }));
  return {
    ok: true, mode: 'build', staticDelivery, viewport, scenes, layoutDiagnostics: chain.views.map(view => ({ viewId: view.id, diagnostics: [] })), bundle: await saveChainBundle({ model, chain, scenes, ...(provenance && !staticDelivery ? { provenance } : {}) }),
    ...(staticDelivery ? { exportScenes } : {}),
    images,
    checks: chain.views.map(view => ({ viewId: view.id, testDouble: true })),
  };
}

function packetForDelivery(surfaces) {
  const staticOnly = surfaces.length === 1 && surfaces[0] === 'static-images';
  if (staticOnly) {
    const payloads = sufficientPayloads();
    Object.assign(payloads.R0.request.delivery, { surfaces, cards: false, navigation: false });
    return admitSufficient(payloads);
  }
  const original = buildAcceptedPacket(contract, revision, { singleDiagram: staticOnly });
  Object.assign(original.request.delivery, {
    surfaces,
    ...(staticOnly ? { cards: false, navigation: false } : {}),
  });
  let packet = createResearchPacket(contract);
  for (const { id: stageId } of contract.stages) {
    const payload = researchPayload(original, stageId);
    const result = admitResearchStage(contract, packet, { schemaVersion: 2, contractVersion: 2, stageId, attempt: 1,
      inputs: researchStageInputs(packet, stageId), status: 'accepted', payload, gaps: [] });
    assert.equal(result.accepted, true, JSON.stringify(result.diagnostics));
    packet = result.packet;
  }
  return packet;
}

test('build-map derives static composition only from static and mixed delivery surfaces', { timeout: 30000 }, async t => {
  const directory = await mkdtemp(join(tmpdir(), 'lm79-delivery-modes-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  for (const [name, surfaces, expected] of [
    ['interactive', ['interactive-bundle'], false],
    ['static', ['static-images'], true],
    ['mixed', ['interactive-bundle', 'static-images'], true],
  ]) {
    const packet = packetForDelivery(surfaces);
    const inputs = await fixtureInputs(directory, packet);
    const outputDir = join(directory, `output-${name}`);
    const selectedAuthorPath = name === 'static' ? join(directory, 'static-map.mjs') : authorPath;
    if (name === 'static') await writeFile(selectedAuthorPath, sufficientAuthorSource(packet));
    let observed;
    const result = await buildMap({ authorPath: selectedAuthorPath, ...inputs, outputDir, timeoutMs: 20000 }, {
      browserBuilder: async options => { observed = options.staticDelivery; return browserDouble(options); },
    });
    assert.equal(observed, expected);
    const receipt = JSON.parse(await readFile(join(outputDir, 'build.json'), 'utf8'));
    assert.equal(Object.hasOwn(receipt, 'staticDelivery'), expected);
    assert.equal(Object.hasOwn(receipt.outputs, 'exportScenes'), expected);
    if (expected) for (const path of receipt.outputs.exportScenes) assert.equal((await stat(join(outputDir, path))).isFile(), true);
    assert.equal(result.viewIds.length, expected && name === 'static' ? 1 : 2);
  }

  const packet = packetForDelivery(['interactive-bundle', 'static-images']);
  const inputs = await fixtureInputs(directory, packet);
  await assert.rejects(buildMap({ authorPath, ...inputs, outputDir: join(directory, 'output-missing-export'), timeoutMs: 20000 }, {
    browserBuilder: async options => {
      const result = await browserDouble(options);
      delete result.exportScenes[options.chain.views[0].id];
      return result;
    },
  }), error => error.diagnostics?.some(row => row.code === 'BROWSER_OUTPUT_INCOMPLETE'));
});

test('a fresh directory build derives model, chain, scenes and bundle from one .mjs source', { timeout: 30000 }, async () => {
  const directory = await mkdtemp(join(tmpdir(), 'lm47-build-map-'));
  try {
    const inputs = await fixtureInputs(directory), outputDir = join(directory, 'output');
    const result = await buildMap({ authorPath, ...inputs, outputDir, timeoutMs: 20000 }, { browserBuilder: browserDouble });
    const receipt = JSON.parse(await readFile(join(outputDir, 'build.json'), 'utf8'));
    assert.equal(result.viewIds.length, 2);
    assert.equal(receipt.runtimeIdentity.library.name, '@locus-forge/locus-draw');
    // Joint development may run the suite against a local Draw with LOCUS_MAP_LOCAL_DRAW=1.
    const expectedInstallation = await checkInstalledDraw(productRoot, { localDraw: process.env.LOCUS_MAP_LOCAL_DRAW === '1' });
    assert.equal(receipt.runtimeIdentity.library.installation.claimLevel, expectedInstallation.claimLevel);
    assert.equal(receipt.runtimeIdentity.library.installation.status, expectedInstallation.status);
    assert.equal(receipt.runtimeIdentity.library.installedSourceCorrespondence, 'unverified');
    assert.equal(receipt.status, 'test-double');
    assert.equal(receipt.author, 'tests/fixtures/authoring/map.mjs');
    assert.equal(receipt.research, 'research.json');
    assert.equal(receipt.checks.officialBrowser, false);
    assert.equal(result.status, 'test-double');
    assert.equal(receipt.outputs.bundle, 'staged-map-authoring.locus-map.json');
    assert.equal(JSON.parse(await readFile(join(outputDir, 'model.json'), 'utf8')).nodes.length, 4);
    assert.equal(JSON.parse(await readFile(join(outputDir, 'chain.json'), 'utf8')).views.every(view => view.layout.positions), true);
    const privatePacket = JSON.parse(await readFile(join(outputDir, 'private/research-packet.json'), 'utf8'));
    await assert.rejects(() => readFile(join(outputDir, 'research-packet.json')));
    assert.ok(privatePacket.answerKey[0].answer);
    for (const path of ['reader-tasks.json', 'thresholds.json', 'model.json', 'chain.json', 'build.json', 'staged-map-authoring.locus-map.json', 'scenes/authoring-path.excalidraw', 'scenes/admission-detail.excalidraw']) {
      assert.equal((await readFile(join(outputDir, path), 'utf8')).includes(privatePacket.answerKey[0].answer), false);
    }
    const handoff = await readFile(join(outputDir, 'handoff.jsonl'), 'utf8');
    assert.ok(handoff.includes('"via":"begin-build"'));
    assert.equal(JSON.parse(await readFile(join(outputDir, 'saved-vs-built.json'), 'utf8')).file.comparison.matches, true);
    for (const path of ['build.json', 'handoff.jsonl', 'metrics.json', 'saved-vs-built.json']) {
      const text = await readFile(join(outputDir, path), 'utf8');
      assert.equal(text.includes(directory), false, `${path} must not persist its staging or external input root`);
      assert.equal(text.includes('.staging-'), false, `${path} must not persist a staging path`);
    }
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('build-map records begin-build before invoking any layout callback', { timeout: 30000 }, async () => {
  const directory = await mkdtemp(join(tmpdir(), 'lm47-build-order-'));
  try {
    const inputs = await fixtureInputs(directory), outputDir = join(directory, 'output');
    let layoutObservedAfterBegin = false;
    const authorRunner = async (...args) => {
      if (args[1] === 'layout') {
        const stageName = (await readdir(directory)).find(name => name.startsWith('.output.staging-'));
        assert.ok(stageName, 'layout started without a staging directory');
        const journal = await readFile(join(directory, stageName, 'handoff.jsonl'), 'utf8');
        layoutObservedAfterBegin = journal.includes('"via":"begin-build"');
        assert.equal(layoutObservedAfterBegin, true, 'layout started before begin-build was recorded');
      }
      return runAuthorModule(...args);
    };
    await buildMap({ authorPath, ...inputs, outputDir, timeoutMs: 20000 }, { browserBuilder: browserDouble, authorRunner });
    assert.equal(layoutObservedAfterBegin, true);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('missing Chromium and a browser save failure are explicit and publish no output directory', async () => {
  await assert.rejects(() => runBrowserBuild({ projectRoot: productRoot, model: {}, chain: {}, chromiumPath: '' }), error => error.diagnostics?.[0]?.code === 'BROWSER_REQUIRED');
  const directory = await mkdtemp(join(tmpdir(), 'lm47-build-map-fail-'));
  try {
    const inputs = await fixtureInputs(directory), outputDir = join(directory, 'output');
    await assert.rejects(() => buildMap({ authorPath, ...inputs, outputDir }, { browserBuilder: async () => { throw new Error('save failed'); } }), /save failed/u);
    await assert.rejects(() => readFile(join(outputDir, 'staged-map-authoring.locus-map.json')));
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('official browser flags cannot disguise invalid PNG bytes and publish no output', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'lm47-build-browser-proof-'));
  try {
    const inputs = await fixtureInputs(directory), outputDir = join(directory, 'output');
    await assert.rejects(() => buildMap({ authorPath, ...inputs, outputDir }, { browserBuilder: async args => {
      const result = await browserDouble(args);
      result.checks = args.chain.views.map(view => ({
        viewId: view.id, officialScene: true, officialRestore: true,
        pngBytes: Buffer.from(result.images[view.id], 'base64').length,
      }));
      return result;
    } }), error => error.diagnostics?.[0]?.code === 'BROWSER_PROOF_INCOMPLETE');
    await assert.rejects(() => readFile(join(outputDir, 'build.json')));
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('an explicitly labelled browser double cannot claim verified status with official flags and valid PNG bytes', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'lm47-build-browser-double-'));
  try {
    const inputs = await fixtureInputs(directory), outputDir = join(directory, 'output');
    const result = await buildMap({ authorPath, ...inputs, outputDir }, { browserBuilder: async args => {
      const response = await browserDouble(args);
      const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      response.images = Object.fromEntries(args.chain.views.map(view => [view.id, png.toString('base64')]));
      response.checks = args.chain.views.map(view => ({
        viewId: view.id, testDouble: true, officialScene: true, officialRestore: true, pngBytes: png.length,
      }));
      return response;
    } });
    const receipt = JSON.parse(await readFile(join(outputDir, 'build.json'), 'utf8'));
    assert.equal(result.status, 'test-double');
    assert.equal(receipt.status, 'test-double');
    assert.equal(receipt.checks.officialBrowser, false);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('mixed official and test-double browser checks are refused without publishing output', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'lm47-build-browser-mixed-'));
  try {
    const inputs = await fixtureInputs(directory), outputDir = join(directory, 'output');
    await assert.rejects(() => buildMap({ authorPath, ...inputs, outputDir }, { browserBuilder: async args => {
      const response = await browserDouble(args);
      const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      response.images = Object.fromEntries(args.chain.views.map(view => [view.id, png.toString('base64')]));
      response.checks = args.chain.views.map((view, index) => ({
        viewId: view.id, testDouble: index === 0, officialScene: true, officialRestore: true, pngBytes: png.length,
      }));
      return response;
    } }), error => error.diagnostics?.[0]?.code === 'BROWSER_PROOF_INCOMPLETE');
    await assert.rejects(() => readFile(join(outputDir, 'build.json')));
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('an output directory cannot contain an author or packet input', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'lm47-build-overlap-'));
  try {
    const nested = join(directory, 'output'), researchPath = join(nested, 'research.json'), bindingsPath = join(directory, 'bindings.json');
    await assert.rejects(() => buildMap({ authorPath, researchPath, bindingsPath, outputDir: nested }), error => error.diagnostics?.[0]?.code === 'OUTPUT_OVERLAPS_INPUT');
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('an existing output directory is refused before any build work starts', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'lm47-build-existing-'));
  try {
    const inputs = await fixtureInputs(directory), outputDir = join(directory, 'output');
    await mkdir(outputDir);
    await assert.rejects(() => buildMap({ authorPath, ...inputs, outputDir }), error => error.diagnostics?.[0]?.code === 'OUTPUT_EXISTS');
  } finally { await rm(directory, { recursive: true, force: true }); }
});

// A required fact and the displayed node can cite different sources.
test('the builder resolves essential fact evidence before running any author or geometry', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'v2-fact-only-evidence-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const original = buildAcceptedPacket(contract, revision);
  const source = { id: 'fact-only', type: 'document', revision: 'sha256:' + 'a'.repeat(64), path: 'private/fact.md', lines: { start: 1, end: 1 } };
  original.sources.push(source); original.request.sourceScope.push({ type: 'document', identity: source.path, revision: source.revision, path: '' });
  original.facts[0].sourceIds = [source.id]; original.review.checkedSourceIds.push(source.id);
  let packet = createResearchPacket(contract);
  for (const { id } of contract.stages) {
    const admitted = admitResearchStage(contract, packet, { schemaVersion: 2, contractVersion: 2, stageId: id, attempt: 1, inputs: researchStageInputs(packet, id), status: 'accepted', payload: researchPayload(original, id), gaps: [] });
    assert.equal(admitted.accepted, true, JSON.stringify(admitted.diagnostics)); packet = admitted.packet;
  }
  const researchPath = join(directory, 'research.json'), bindingsPath = join(directory, 'bindings.json');
  await writeFile(researchPath, JSON.stringify(packet));
  await writeFile(bindingsPath, JSON.stringify({ repositories: { 'https://github.com/locus-forge/locus-map': { root: productRoot } }, documents: {} }));
  let authorCalled = false;
  await assert.rejects(buildMap({ authorPath, researchPath, bindingsPath, outputDir: join(directory, 'output') }, { authorRunner: async () => { authorCalled = true; throw new Error('Author must not start'); } }), error => error.diagnostics?.some(row => row.code === 'DOCUMENT_BINDING_REQUIRED'));
  assert.equal(authorCalled, false);
  assert.equal((await readdir(directory)).some(name => name.includes('staging') || name === 'output'), false);
});

test('a real measurement failure returns the view, value and limit without leaving a successful build directory', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'built-threshold-refusal-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const inputs = await fixtureInputs(directory), outputDir = join(directory, 'output');
  const source = buildAcceptedPacket(contract, revision);
  source.projection.thresholds.views['authoring-path'].crossingPairs = -1;
  let packet = createResearchPacket(contract);
  for (const { id } of contract.stages) {
    const result = admitResearchStage(contract, packet, { schemaVersion: 2, contractVersion: 2, stageId: id, attempt: 1,
      inputs: researchStageInputs(packet, id), status: 'accepted', payload: researchPayload(source, id), gaps: [] });
    assert(result.accepted, JSON.stringify(result.diagnostics)); packet = result.packet;
  }
  await writeFile(inputs.researchPath, JSON.stringify(packet));
  await assert.rejects(buildMap({ authorPath, ...inputs, outputDir }, { browserBuilder: browserDouble }), error => {
    assert.equal(error.diagnostics[0].code, 'BUILT_MEASUREMENT_FAILED');
    const details = JSON.parse(error.diagnostics[0].message);
    assert.equal(details.stage, 'measure');
    assert(details.failed.some(row => row.view === 'authoring-path' && row.metric === 'crossingPairs' && row.limit === -1 && row.value >= 0));
    return true;
  });
  assert(!(await readdir(directory)).some(name => name === 'output' || name.includes('.staging-')));
});

test('flags and unchanged counts cannot conceal a changed restored scene', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'built-restore-refusal-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const inputs = await fixtureInputs(directory), outputDir = join(directory, 'output');
  let restoreCalled = false;
  // This negative case uses protocol doubles. A separate test exercises Chromium.
  // The simulated response cannot produce a successful build.
  const browserBuilder = async args => {
    const result = await browserDouble(args), png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
    result.images = Object.fromEntries(args.chain.views.map(view => [view.id, png.toString('base64')]));
    result.checks = args.chain.views.map(view => ({ viewId: view.id, officialScene: true, officialRestore: true, pngBytes: png.length }));
    return result;
  };
  const browserRestorer = async ({ bundle, viewport }) => {
    restoreCalled = true;
    const { loadChainBundle } = await import('../../src/bundle/chain.js');
    const loaded = await loadChainBundle(bundle), scenes = structuredClone(loaded.scenes);
    scenes['authoring-path'].elements.find(row => row.customData?.locusMap?.kind === 'node' && row.customData.locusMap.role === 'shape').strokeColor = '#ff0000';
    return { ok: true, mode: 'restore', viewport, scenes, checks: loaded.chain.views.map(view => ({ viewId: view.id, officialRestore: true })) };
  };
  await assert.rejects(buildMap({ authorPath, ...inputs, outputDir }, { browserBuilder, browserRestorer }), error => {
    assert.equal(error.diagnostics[0].code, 'BUILT_PRESERVATION_FAILED');
    const details = JSON.parse(error.diagnostics[0].message);
    assert.equal(details.stage, 'compare'); assert.equal(details.file.length, 0);
    assert(details.restored.some(row => row.view === 'authoring-path' && row.different[0].field.endsWith('/strokeColor')));
    return true;
  });
  assert(restoreCalled);
  assert(!(await readdir(directory)).some(name => name === 'output' || name.includes('.staging-')));
});

test('unmarked test doubles cannot earn verified status with matching scenes and official flags', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'unlabelled-browser-double-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const inputs = await fixtureInputs(directory), outputDir = join(directory, 'output');
  const browserBuilder = async args => {
    const result = await browserDouble(args), png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
    result.images = Object.fromEntries(args.chain.views.map(view => [view.id, png.toString('base64')]));
    result.checks = args.chain.views.map(view => ({ viewId: view.id, officialScene: true, officialRestore: true, pngBytes: png.length }));
    return result;
  };
  const browserRestorer = async ({ bundle, viewport }) => {
    const { loadChainBundle } = await import('../../src/bundle/chain.js');
    const loaded = await loadChainBundle(bundle);
    return { ok: true, mode: 'restore', viewport, scenes: loaded.scenes,
      checks: loaded.chain.views.map(view => ({ viewId: view.id, officialRestore: true })) };
  };
  const result = await buildMap({ authorPath, ...inputs, outputDir }, { browserBuilder, browserRestorer });
  assert.equal(result.status, 'test-double');
  const receipt = JSON.parse(await readFile(join(outputDir, 'build.json'), 'utf8'));
  assert.equal(receipt.status, 'test-double');
  assert.equal(receipt.checks.officialBrowser, false);
  assert.equal(receipt.checks.officialFileRestore, false);
  const { verifyMapOutput } = await import('../../scripts/verify-locus-map-workflow-run.mjs');
  await assert.rejects(verifyMapOutput({}, { build: { buildPath: join(outputDir, 'build.json'), bundlePath: result.bundlePath } }), { code: 'BUILD_PROOF' });
});

test('an unrelated empty directory created during the build survives without replacement', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'concurrent-output-owner-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const inputs = await fixtureInputs(directory), outputDir = join(directory, 'output');
  let foreign;
  const browserBuilder = async args => {
    assert(!(await readdir(directory)).includes('output'));
    await mkdir(outputDir); foreign = await stat(outputDir);
    return browserDouble(args);
  };
  await assert.rejects(buildMap({ authorPath, ...inputs, outputDir }, { browserBuilder }), error => error.diagnostics?.[0]?.code === 'OUTPUT_EXISTS');
  const after = await stat(outputDir);
  assert.equal(after.dev, foreign.dev); assert.equal(after.ino, foreign.ino);
  assert.deepEqual(await readdir(outputDir), []);
  assert(!(await readdir(directory)).some(name => name.includes('.staging-')));
});


test('regeneration publishes a separate candidate, old snapshot and recomputable comparison', { timeout: 30000 }, async t => {
  const directory = await mkdtemp(join(tmpdir(), 'map-regeneration-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const inputs = await fixtureInputs(directory);
  const previous = await buildMap({ authorPath, ...inputs, outputDir: join(directory, 'old') }, { browserBuilder: browserDouble });
  const old = await loadChainBundle(await readFile(previous.bundlePath, 'utf8'));
  const scenes = structuredClone(old.scenes);
  const shape = scenes[old.chain.rootViewId].elements.find(element => element.type === 'rectangle');
  shape.strokeColor = '#ff0000';
  const oldText = await saveChainBundle({ model: old.model, chain: old.chain, assets: old.assets, scenes });
  await writeFile(previous.bundlePath, oldText);
  const result = await buildMap({ authorPath, ...inputs, previousDocumentPath: previous.bundlePath, outputDir: join(directory, 'candidate') }, { browserBuilder: browserDouble });
  assert.equal(result.status, 'test-double', 'Synthetic fixture is never official browser proof.');
  assert.equal(await readFile(previous.bundlePath, 'utf8'), oldText);
  assert.equal(await readFile(result.previousSnapshotPath, 'utf8'), oldText);
  const receipt = JSON.parse(await readFile(join(result.outputDir, 'build.json'), 'utf8'));
  assert.deepEqual(receipt.regeneration, REGENERATION_ARTIFACTS);
  const candidate = await loadChainBundle(await readFile(result.bundlePath, 'utf8'));
  const report = await verifyRegenerationArtifacts({ directory: result.outputDir, metadata: receipt.regeneration, candidate });
  assert.equal(report.semantic.equal, true);
  assert.equal(report.presentation.equal, false);
  assert.equal(candidate.scenes[candidate.chain.rootViewId].elements.find(element => element.id === shape.id).strokeColor === '#ff0000', false);
  await assert.rejects(verifyRegenerationArtifacts({ directory: result.outputDir, metadata: { ...receipt.regeneration, report: '../private/answer-key.json' }, candidate }), { code: 'COMPARISON_METADATA' });
  await writeFile(result.comparisonPath, JSON.stringify({ ...report, automaticTransfer: true }));
  await assert.rejects(verifyRegenerationArtifacts({ directory: result.outputDir, metadata: receipt.regeneration, candidate }), { code: 'COMPARISON_MISMATCH' });
  await writeFile(result.comparisonPath, JSON.stringify(report));
  const regenerationDir = join(result.outputDir, 'regeneration'), retainedDir = join(result.outputDir, 'retained-regeneration');
  await rename(regenerationDir, retainedDir);
  await symlink(retainedDir, regenerationDir, 'dir');
  await assert.rejects(verifyRegenerationArtifacts({ directory: result.outputDir, metadata: receipt.regeneration, candidate }), { code: 'COMPARISON_METADATA' });
  await unlink(regenerationDir);
  await rename(retainedDir, regenerationDir);
  await writeFile(result.previousSnapshotPath, await readFile(result.bundlePath, 'utf8'));
  await assert.rejects(verifyRegenerationArtifacts({ directory: result.outputDir, metadata: receipt.regeneration, candidate }), { code: 'COMPARISON_MISMATCH' });
  assert.equal(await readFile(previous.bundlePath, 'utf8'), oldText);
});

test('regeneration failure keeps the previous file and foreign output directory', { timeout: 30000 }, async t => {
  const directory = await mkdtemp(join(tmpdir(), 'map-regeneration-failure-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const inputs = await fixtureInputs(directory);
  const previous = await buildMap({ authorPath, ...inputs, outputDir: join(directory, 'old') }, { browserBuilder: browserDouble });
  const oldText = await readFile(previous.bundlePath, 'utf8');
  const outputDir = join(directory, 'candidate');
  await assert.rejects(buildMap({ authorPath, ...inputs, previousDocumentPath: previous.bundlePath, outputDir }, { browserBuilder: async () => { throw new Error('intentional browser refusal'); } }), /intentional browser refusal/u);
  assert.equal(await readFile(previous.bundlePath, 'utf8'), oldText);
  await assert.rejects(stat(outputDir), { code: 'ENOENT' });
  await mkdir(outputDir);
  await writeFile(join(outputDir, 'foreign.txt'), 'keep');
  await assert.rejects(buildMap({ authorPath, ...inputs, previousDocumentPath: previous.bundlePath, outputDir }), error => error.diagnostics?.[0]?.code === 'OUTPUT_EXISTS');
  assert.equal(await readFile(join(outputDir, 'foreign.txt'), 'utf8'), 'keep');
  assert.equal(await readFile(previous.bundlePath, 'utf8'), oldText);
});

test('single-diagram build refuses a multiview packet before author/browser and leaves existing data intact', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'map-single-refusal-'));
  try {
    const inputs = await fixtureInputs(directory), outputDir = join(directory, 'output');
    const marker = join(directory, 'previous.locus-map.json');
    await writeFile(marker, 'user-edited-previous-document');
    let calls = 0;
    await assert.rejects(buildMap({ authorPath, ...inputs, outputDir, singleDiagram: true }, {
      authorRunner: async () => { calls++; throw new Error('must not execute author'); },
      browserBuilder: async () => { calls++; throw new Error('must not start browser'); },
    }), error => error.diagnostics?.some(row => row.code === 'SINGLE_DIAGRAM_REQUIRED'));
    assert.equal(calls, 0);
    assert.equal(await readFile(marker, 'utf8'), 'user-edited-previous-document');
    assert.equal((await readdir(directory)).some(name => name.includes('staging') || name === 'output'), false);
    const { execFile } = await import('node:child_process');
    const { promisify } = await import('node:util');
    await assert.rejects(promisify(execFile)(process.execPath, ['scripts/build-map.mjs', '--single-diagram',
      '--author', authorPath, '--research', inputs.researchPath, '--source-bindings', inputs.bindingsPath, '--out-dir', outputDir],
      { cwd: productRoot }), error => error.code === 2 && error.stderr.includes('SINGLE_DIAGRAM_REQUIRED'));
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('single-diagram build saves and reopens the one accepted scene with no invented links', { timeout: 30000 }, async () => {
  const directory = await mkdtemp(join(tmpdir(), 'map-single-build-'));
  try {
    const inputs = await fixtureInputs(directory), outputDir = join(directory, 'output');
    await writeFile(inputs.researchPath, JSON.stringify(buildAcceptedPacket(contract, revision, { singleDiagram: true })));
    const singleAuthor = join(directory, 'single.mjs');
    await writeFile(singleAuthor, `import { overviewAuthor } from ${JSON.stringify(new URL('../research/fixtures.mjs', import.meta.url).href)};\nexport default map => overviewAuthor(map, {singleDiagram:true});\n`);
    const result = await buildMap({ authorPath: singleAuthor, ...inputs, outputDir, singleDiagram: true }, { browserBuilder: browserDouble });
    assert.deepEqual(result.viewIds, ['authoring-path']);
    const saved = await loadChainBundle(await readFile(result.bundlePath, 'utf8'));
    assert.equal(saved.chain.views.length, 1);
    assert.deepEqual(saved.chain.links, []);
    assert.deepEqual(Object.keys(saved.scenes), ['authoring-path']);
    assert.equal(JSON.parse(await readFile(join(outputDir, 'saved-vs-built.json'), 'utf8')).file.comparison.matches, true);
    assert.equal(result.status, 'test-double'); // Actual Chromium and reader checks are separate.
  } finally { await rm(directory, { recursive: true, force: true }); }
});

for (const exitCode of [0, 31]) test(`actual build-map CLI preserves synthetic browser exit ${exitCode} stderr and cleans staging`, { timeout: 30000 }, async t => {
  const directory = await mkdtemp(join(tmpdir(), 'map-cli-diagnostic-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const inputs = await fixtureInputs(directory), outputDir = join(directory, 'output');
  const previous = join(directory, 'previous-document.txt');
  await writeFile(previous, 'KEEP_PREVIOUS_DOCUMENT');
  const executable = join(directory, 'fake-browser.mjs'), processReceipt = join(directory, 'process.json');
  await writeFile(executable, `#!${process.execPath}
import {writeFile,readFile} from 'node:fs/promises';
const url=new URL(process.argv.at(-1));
const profile=process.argv.find(arg=>arg.startsWith('--user-data-dir=')).slice('--user-data-dir='.length);
await writeFile(${JSON.stringify(processReceipt)},JSON.stringify({pid:process.pid,profile,url:String(url)}));
const owner=JSON.parse(await readFile(profile+'/.locus-map-owner.json','utf8')).ownerToken;
process.stdout.write('CLI_STDOUT_PACKET_SENTINEL');
process.stderr.write('CLI_CHILD_STDERR_SENTINEL '+owner+' '+url.searchParams.get('build')+' '+String(url),()=>process.exit(${exitCode}));
`);
  await chmod(executable, 0o755);
  const {execFile} = await import('node:child_process');
  const {promisify} = await import('node:util');
  await assert.rejects(promisify(execFile)(process.execPath, ['scripts/build-map.mjs',
    '--author', authorPath, '--research', inputs.researchPath, '--source-bindings', inputs.bindingsPath,
    '--out-dir', outputDir, '--chromium', executable, '--timeout-ms', '10000'],
  { cwd: productRoot, env: { ...process.env, DIAGNOSTIC_PRIVATE_SENTINEL: 'CLI_ENV_SENTINEL' }, timeout: 20000 }), error => {
    assert.equal(error.code, 2);
    assert.match(error.stderr, new RegExp('role=chromium operation=run code='+exitCode+' signal=null'));
    assert.match(error.stderr, new RegExp(exitCode === 0 ? 'BROWSER_EARLY_EXIT' : 'BROWSER_BUILD_FAILED'));
    assert.match(error.stderr, /CLI_CHILD_STDERR_SENTINEL/);
    for (const secret of ['CLI_STDOUT_PACKET_SENTINEL', 'CLI_ENV_SENTINEL', '/__locus-map-build', 'KEEP_PREVIOUS_DOCUMENT']) assert(!error.stderr.includes(secret));
    assert(!/[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}/u.test(error.stderr));
    return true;
  });
  const info=JSON.parse(await readFile(processReceipt,'utf8'));
  assert.throws(()=>process.kill(info.pid,0), {code:'ESRCH'});
  await assert.rejects(stat(info.profile),{code:'ENOENT'});
  await assert.rejects(fetch(info.url));
  assert.equal(await readFile(previous,'utf8'),'KEEP_PREVIOUS_DOCUMENT');
  assert(!(await readdir(directory)).some(name=>name === 'output' || name.includes('.staging-')));
  await assert.rejects(stat(join(outputDir,'build.json')),{code:'ENOENT'});
});

test('fresh automatic author runs through both worker phases and publishes a view-bound selection report', { timeout: 30000 }, async t => {
  const directory = await mkdtemp(join(tmpdir(), 'map-fresh-selection-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  for (const singleDiagram of [true, false]) {
    const packet = buildAcceptedPacket(contract, revision, { singleDiagram });
    const inputs = await fixtureInputs(directory, packet), customAuthor = join(directory, 'fresh-author.mjs');
    await writeFile(customAuthor, `
      import { overviewAuthor } from ${JSON.stringify(new URL('../research/fixtures.mjs', import.meta.url).href)};
      import { automaticLayout } from ${JSON.stringify(new URL('../../src/authoring/automaticLayout.js', import.meta.url).href)};
      export default map => overviewAuthor({ ...map, view: view => map.view({ ...view,
        arrange: automaticLayout({seed: ({nodes,layout}) => layout.row(nodes,{gap:240}), movableIds: view.id === 'authoring-path' ? ['bundle'] : ['author']})
      }) }, {singleDiagram:${singleDiagram}});
    `);
    const outputDir = join(directory, `output-${singleDiagram}`);
    await buildMap({ authorPath: customAuthor, ...inputs, outputDir }, { browserBuilder: browserDouble });
    const receipt = JSON.parse(await readFile(join(outputDir, 'build.json'), 'utf8'));
    assert.equal(receipt.status, 'test-double');
    assert.equal(receipt.layoutSelection, 'layout-selection.json');
    assert.equal(receipt.measurementBasis, 'built-official-scene');
    const selection = JSON.parse(await readFile(join(outputDir, receipt.layoutSelection), 'utf8'));
    assert.equal(selection.views.length, packet.projection.views.length);
    assert.deepEqual(selection.views.map(row=>row.viewId), packet.projection.views.map(row=>row.id));
    const report = selection.views[0];
    assert.equal(report.viewId, 'authoring-path');
    assert.equal(report.measurementBasis, 'draw-scene-skeleton');
    assert.deepEqual(report.acceptedThresholds, {...packet.projection.thresholds, views: {'authoring-path':packet.projection.thresholds.views['authoring-path']}});
    if (!singleDiagram) assert.deepEqual(selection.views[1].acceptedThresholds.views, {'admission-detail':packet.projection.thresholds.views['admission-detail']});
    assert.ok(report.selected); assert.ok(report.attempted <= 8);
    assert.ok(report.selectionReason);
    assert.deepEqual(report.candidates.map(row => row.id), report.candidateOrder);
    const selected = report.candidates.find(row => row.id === report.selected);
    assert.ok(selected.metrics.fit >= report.seedMetrics.fit);
    assert.ok(selected.metrics.area <= report.seedMetrics.area);
    assert.ok((await stat(join(outputDir, 'saved-vs-built.json'))).isFile());
  }
});

test('fresh selection exhaustion returns its bounded worker report and publishes no result', { timeout: 30000 }, async t => {
  const directory = await mkdtemp(join(tmpdir(), 'map-fresh-exhaustion-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const packet = buildAcceptedPacket(contract, revision, { singleDiagram: true });
  const inputs = await fixtureInputs(directory, packet), customAuthor = join(directory, 'fresh-author.mjs');
  await writeFile(customAuthor, `
    import { overviewAuthor } from ${JSON.stringify(new URL('../research/fixtures.mjs', import.meta.url).href)};
    import { automaticLayout } from ${JSON.stringify(new URL('../../src/authoring/automaticLayout.js', import.meta.url).href)};
    export default map => overviewAuthor({ ...map, view: view => map.view({ ...view,
      arrange: automaticLayout({seed: ({nodes,layout}) => layout.row(nodes,{gap:24}), movableIds:['bundle']})
    }) }, {singleDiagram:true});
  `);
  const outputDir = join(directory, 'output');
  await assert.rejects(buildMap({ authorPath: customAuthor, ...inputs, outputDir }, { browserBuilder: browserDouble }), error => {
    assert.ok(error.diagnostics.some(row => row.code === 'AUTOMATIC_LAYOUT_EXHAUSTED'));
    assert.equal(error.selectionReport.viewId, 'authoring-path');
    assert.equal(error.selectionReport.selected, null);
    assert.ok(error.selectionReport.attempted <= 8);
    assert.ok(error.selectionReport.candidates.every(row => row.status === 'rejected'));
    return true;
  });
  await assert.rejects(stat(outputDir), error => error.code === 'ENOENT');
});

test('buildMap records per-view diagramType, explicit style, and matching provenance in build.json and bundle', { timeout: 30000 }, async t => {
  const directory = await mkdtemp(join(tmpdir(), 'map-build-provenance-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const basePacket = buildAcceptedPacket(contract, revision);
  basePacket.projection.views[0].diagramType = 'dataflow';
  let packet = createResearchPacket(contract);
  for (const { id: stageId } of contract.stages) {
    const payload = researchPayload(basePacket, stageId);
    const admitted = admitResearchStage(contract, packet, {
      schemaVersion: 2, contractVersion: 2, stageId, attempt: 1,
      inputs: researchStageInputs(packet, stageId), status: 'accepted', payload, gaps: [],
    });
    assert.equal(admitted.accepted, true, JSON.stringify(admitted.diagnostics));
    packet = admitted.packet;
  }
  const inputs = await fixtureInputs(directory, packet);
  const outputDir = join(directory, 'output');
  const built = await buildMap(
    { authorPath, ...inputs, outputDir, style: 'handwritten', handwrittenCardFill: 'hachure' },
    { browserBuilder: browserDouble },
  );
  const receipt = JSON.parse(await readFile(join(outputDir, 'build.json'), 'utf8'));
  const loaded = await loadChainBundle(await readFile(built.bundlePath, 'utf8'));
  assert.deepEqual(receipt.provenance, loaded.provenance);
  assert.equal(receipt.provenance.route, 'research');
  assert.deepEqual(receipt.provenance.tools, {
    locusMap: receipt.runtimeIdentity.map.version,
    locusDraw: receipt.runtimeIdentity.library.version,
  });
  assert.deepEqual(receipt.provenance.views, [
    {
      viewId: packet.projection.views[0].id,
      diagramType: 'dataflow',
      style: 'handwritten',
      handwrittenCardFill: 'hachure',
    },
    {
      viewId: packet.projection.views[1].id,
      style: 'handwritten',
      handwrittenCardFill: 'hachure',
    },
  ]);
});
