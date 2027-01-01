/** Real semantic compiler/codec, synthetic browser proof; never native E2E evidence. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rename, rm, realpath, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { accepted, inputFixture } from './fixtures.mjs';
import { outputFixture } from './output-fixture.mjs';
import { compactAttemptDirectory } from '../../scripts/lib/workflow/compact-route.mjs';
import { verifyMapOutput } from '../../scripts/lib/workflow/native-output.mjs';
import { createBuildProvenance } from '../../src/contract/provenance.js';
import { researchStageInputs } from '../../src/research/contract.js';

for (const version of [3, 4, 5])
  test('output verifier uses the assigned author path for launch v' + version, async (t) => {
    const root = await realpath(await mkdtemp(resolve(tmpdir(), 'map-output-version-')));
    t.after(() => rm(root, { recursive: true, force: true }));
    const productRoot = fileURLToPath(new URL('../../', import.meta.url)).replace(/\/$/u, '');
    const input = {
      ...inputFixture(),
      schemaVersion: version,
      artifactRoot: root,
      productRoot,
      projectRoot: productRoot,
    };
    input.sources[0].root = productRoot;
    const route = { revision: 1, outputCorrections: 1 },
      compact = version !== 3;
    const attempt = compact ? compactAttemptDirectory(input, route) : root,
      buildDir = resolve(attempt, 'build');
    const authorPath = resolve(attempt, 'author/map.mjs');
    const state = {
      route,
      packet: structuredClone(accepted),
      author: { authorPath },
      build: {
        buildPath: resolve(buildDir, 'build.json'),
        bundlePath: resolve(buildDir, 'map.locus-map.json'),
      },
    };
    await outputFixture(input, state);
    if (compact) {
      await mkdir(dirname(authorPath), { recursive: true });
      await rename(resolve(root, 'author/map.mjs'), authorPath);
    }
    const result = await verifyMapOutput(input, state);
    assert.ok(result);
    if (compact) {
      const wrong = { ...state, author: { authorPath: resolve(root, 'r1-o0/author/map.mjs') } };
      await assert.rejects(verifyMapOutput(input, wrong), { code: 'AUTHOR_PATH' });
    }
    const receipt = JSON.parse(await readFile(state.build.buildPath, 'utf8'));
    if (version === 5) {
      const bundle = JSON.parse(await readFile(state.build.bundlePath, 'utf8'));
      receipt.runtimeIdentity = { map: { version: '0.7.7' }, library: { version: '0.9.6' } };
      await writeFile(state.build.buildPath, JSON.stringify(receipt));
      await assert.rejects(verifyMapOutput(input, state), { code: 'PROVENANCE_MISMATCH' });
      bundle.manifest.provenance = createBuildProvenance('research', { locusMap: '0.7.7', locusDraw: '0.9.6' }, bundle.chain, {
        style: 'handwritten',
        handwrittenCardFill: 'hachure',
        views: { [bundle.chain.views[0].id]: { diagramType: 'dataflow' } },
      });
      await writeFile(state.build.bundlePath, JSON.stringify(bundle));
      // Historical receipt without receipt.provenance remains compatible.
      assert.ok(await verifyMapOutput(input, state));
      // Receipt with matching provenance passes; receipt/bundle provenance drift fails.
      receipt.provenance = structuredClone(bundle.manifest.provenance);
      await writeFile(state.build.buildPath, JSON.stringify(receipt));
      assert.ok(await verifyMapOutput(input, state));
      receipt.provenance.views[0].diagramType = 'sequence';
      await writeFile(state.build.buildPath, JSON.stringify(receipt));
      await assert.rejects(verifyMapOutput(input, state), { code: 'PROVENANCE_MISMATCH' });
      receipt.provenance = structuredClone(bundle.manifest.provenance);
      receipt.runtimeIdentity.library.version = '0.9.5';
      await writeFile(state.build.buildPath, JSON.stringify(receipt));
      await assert.rejects(verifyMapOutput(input, state), { code: 'PROVENANCE_MISMATCH' });
      receipt.runtimeIdentity.library.version = '0.9.6';
      delete receipt.provenance;
    }
    receipt.regeneration = {
      schemaVersion: 1,
      previousSnapshot: '../private/key.json',
      report: 'regeneration/comparison.json',
    };
    await writeFile(state.build.buildPath, JSON.stringify(receipt));
    await assert.rejects(verifyMapOutput(input, state), { code: 'COMPARISON_METADATA' });
  });

test('output verifier requires and recomputes static delivery evidence', async t => {
  const root = await realpath(await mkdtemp(resolve(tmpdir(), 'map-output-static-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const productRoot = fileURLToPath(new URL('../../', import.meta.url)).replace(/\/$/u, '');
  const input = { ...inputFixture(), schemaVersion: 3, artifactRoot: root, productRoot, projectRoot: productRoot };
  input.sources[0].root = productRoot;
  input.delivery.surfaces = ['interactive-bundle', 'static-images'];
  const buildDir = resolve(root, 'build');
  const state = {
    route: { revision: 1, outputCorrections: 1 },
    packet: structuredClone(accepted),
    author: { authorPath: resolve(root, 'author/map.mjs') },
    build: { buildPath: resolve(buildDir, 'build.json'), bundlePath: resolve(buildDir, 'map.locus-map.json') },
  };
  state.packet.request.delivery.surfaces = ['interactive-bundle', 'static-images'];
  const reviewedInputs = researchStageInputs(state.packet, 'R7');
  state.packet.review.inputs = reviewedInputs;
  state.packet.attempts.find(row => row.stageId === 'R7').inputs = reviewedInputs;
  await outputFixture(input, state);
  const result = await verifyMapOutput(input, state);
  assert.equal(result.staticDelivery, true);
  const receipt = JSON.parse(await readFile(state.build.buildPath, 'utf8'));
  assert.deepEqual(receipt.outputs.exportScenes, receipt.staticDelivery.exportScenes);
  const metricsPath = resolve(buildDir, 'metrics.json');
  const metrics = JSON.parse(await readFile(metricsPath, 'utf8'));
  assert(metrics.views.every(view => view.staticDelivery?.basis === 'export-scene-and-png'));

  delete receipt.staticDelivery;
  await writeFile(state.build.buildPath, JSON.stringify(receipt));
  await assert.rejects(verifyMapOutput(input, state), { code: 'STATIC_DELIVERY_PROOF' });
  receipt.staticDelivery = { guideLanguage: 'en', exportScale: 1, exportPadding: 10,
    exportScenes: receipt.outputs.exportScenes, images: receipt.outputs.images };
  await writeFile(state.build.buildPath, JSON.stringify(receipt));

  const stale = structuredClone(metrics);
  stale.views[0].staticDelivery.image.widthPx += 1;
  await writeFile(metricsPath, JSON.stringify(stale));
  await assert.rejects(verifyMapOutput(input, state), { code: 'BUILT_MEASUREMENT_CHANGED' });
  await writeFile(metricsPath, JSON.stringify(metrics));

  const exportPath = resolve(buildDir, receipt.outputs.exportScenes[0]);
  const exported = JSON.parse(await readFile(exportPath, 'utf8'));
  const original = structuredClone(exported);
  const nodeId = exported.elements.find(row => row.customData?.locusMap?.role === 'shape').customData.locusMap.semanticId;
  for (const element of exported.elements.filter(row => row.customData?.locusMap?.semanticId === nodeId)) element.x += 1;
  await writeFile(exportPath, JSON.stringify(exported));
  await assert.rejects(verifyMapOutput(input, state), error => error.diagnostics?.some(row => row.code === 'STATIC_GRAPH_CHANGED'));
  await writeFile(exportPath, JSON.stringify(original));

  const imagePath = resolve(buildDir, receipt.outputs.images[0]);
  const image = await readFile(imagePath), changedImage = Buffer.from(image);
  changedImage.writeUInt32BE(changedImage.readUInt32BE(16) + 1, 16);
  await writeFile(imagePath, changedImage);
  await assert.rejects(verifyMapOutput(input, state), { code: 'STATIC_PNG_EXPORT_GEOMETRY' });
});
