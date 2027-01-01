import { readFile, readdir } from 'node:fs/promises';
import { resolve, basename } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { sourceBindings } from './source-bindings.mjs';
import { compactAttemptDirectory } from './compact-route.mjs';
import { verifyRegenerationArtifacts } from '../../../src/authoring/regenerationArtifacts.mjs';
import { projectionSourceIds } from '../../../src/research/contract.js';
import { materializeSourceEvidence, observeDocumentOrigins } from '../../../src/authoring/sourceEvidence.mjs';
import { runAuthorModule } from '../../../src/authoring/moduleRunner.mjs';
import { loadChainBundle } from '../../../src/bundle/chain.js';
import { readBuiltInput, readBuiltScenes, inspectBuiltOutput } from '../../traceability/built-scene.mjs';
import { STATIC_EXPORT } from '../../../src/adapter/staticDelivery.js';
const contract = JSON.parse(
  await readFile(
    new URL('../../../skills/locus-map-research/references/stages.json', import.meta.url),
    'utf8',
  ),
);
const fail = (code, message) => {
  throw Object.assign(new Error(message), { code });
};
async function readJson(path) {
  return JSON.parse(await readFile(path, 'utf8'));
}
export async function verifyMapOutput(input, state) {
  const buildDir = resolve(state.build.buildPath, '..');
  const report = await readJson(state.build.buildPath);
  if (report.schemaVersion === 2)
    fail(
      'LEGACY_BUILD_PROOF',
      'Build receipt2 describes the previous method and is available for manual historical reading; new admission requires receipt3.',
    );
  if (
    report.schemaVersion !== 3 ||
    report.measurementBasis !== 'built-official-scene' ||
    report.methodVersion !== contract.methodVersion ||
    report.status !== 'verified' ||
    report.outputs?.bundle !== basename(state.build.bundlePath) ||
    [
      'researchAdmission',
      'sourceIdentities',
      'beginBuild',
      'freshMeasure',
      'officialBrowser',
      'bundleReopen',
      'officialFileRestore',
      'savedMatchesBuilt',
    ].some((key) => report.checks?.[key] !== true)
  )
    fail('BUILD_PROOF', 'Production build proof is incomplete.');
  const privatePacket = await readJson(resolve(buildDir, 'private/research-packet.json'));
  if (!isDeepStrictEqual(privatePacket, state.packet))
    fail('BUILDER_PACKET_CHANGED', 'Build consumed a different packet than native typed results.');
  const viewport = state.packet.request.delivery.viewport;
  if (
    !isDeepStrictEqual(report.delivery, state.packet.request.delivery) ||
    !isDeepStrictEqual(report.viewport, viewport)
  )
    fail('BUILD_VIEWPORT', 'Build receipt belongs to another delivery/window.');
  const measurement = await readJson(resolve(buildDir, 'metrics.json'));
  if (
    measurement.tool !== 'measure-traceability' ||
    measurement.schemaVersion !== 2 ||
    measurement.basis !== 'built-official-scene' ||
    measurement.passed === false ||
    !isDeepStrictEqual(measurement.input?.viewport, viewport)
  )
    fail('MEASURE_VIEWPORT', 'Fresh measurement did not use the admitted viewport.');
  const sourceIds = projectionSourceIds(state.packet);
  const selectedSources = state.packet.sources.filter((source) => sourceIds.includes(source.id));
  const evidence = await materializeSourceEvidence(selectedSources, sourceBindings(input));
  const documentOrigins = await observeDocumentOrigins(selectedSources, sourceBindings(input));
  const authorPath = [4, 5].includes(input.schemaVersion)
    ? compactAttemptDirectory(input, state.route) + '/author/map.mjs'
    : resolve(input.artifactRoot, 'author/map.mjs');
  if ([4, 5].includes(input.schemaVersion) && state.author?.authorPath !== authorPath)
    fail('AUTHOR_PATH', 'The author module belongs to another attempt.');
  const compiled = await runAuthorModule(
    authorPath,
    'semantic',
    { packet: state.packet, contract, evidence },
    { timeoutMs: 120000 },
  );
  const bundle = await loadChainBundle(await readFile(state.build.bundlePath, 'utf8'));
  // A historical proof can lack both records. New builds must agree on the producing packages.
  if (report.runtimeIdentity !== undefined || bundle.provenance !== undefined) {
    const versions = {
      locusMap: report.runtimeIdentity?.map?.version,
      locusDraw: report.runtimeIdentity?.library?.version,
    };
    if (bundle.provenance?.route !== 'research' || !isDeepStrictEqual(bundle.provenance.tools, versions))
      fail('PROVENANCE_MISMATCH', 'The saved map must identify the research build and its producing versions.');
  }
  if (report.provenance !== undefined && !isDeepStrictEqual(report.provenance, bundle.provenance))
    fail('PROVENANCE_MISMATCH', 'The build receipt and saved bundle must carry identical provenance.');
  if (report.regeneration !== undefined) await verifyRegenerationArtifacts({ directory: buildDir, metadata: report.regeneration, candidate: bundle });
  if (!isDeepStrictEqual(compiled.model, bundle.model))
    fail(
      'SEMANTIC_MODEL_CHANGED',
      'The final author module and saved bundle have different canonical semantics.',
    );
  const chainProjection = (chain) => ({ ...chain, views: chain.views.map(({ layout, ...view }) => view) });
  if (!isDeepStrictEqual(chainProjection(compiled.chain), chainProjection(bundle.chain)))
    fail(
      'SEMANTIC_CHAIN_CHANGED',
      'View membership, identities or navigation differs from semantic compilation.',
    );
  const ids = bundle.chain.views.map((view) => view.id);
  const staticRequired = state.packet.request.delivery.surfaces.includes('static-images');
  const expectedStaticDelivery = {
    guideLanguage: STATIC_EXPORT.guideLanguage, exportScale: STATIC_EXPORT.scale, exportPadding: STATIC_EXPORT.padding,
    exportScenes: ids.map((id) => `export-scenes/${id}.excalidraw`),
    images: ids.map((id) => `images/${id}.png`),
  };
  if (staticRequired ? !isDeepStrictEqual(report.staticDelivery, expectedStaticDelivery) : report.staticDelivery !== undefined)
    fail('STATIC_DELIVERY_PROOF', 'Build receipt does not describe the requested static-delivery evidence.');
  const expectedOutputs = {
    model: 'model.json',
    chain: 'chain.json',
    bundle: basename(state.build.bundlePath),
    scenes: ids.map((id) => `scenes/${id}.excalidraw`),
    images: ids.map((id) => `images/${id}.png`),
    ...(staticRequired ? { exportScenes: ids.map((id) => `export-scenes/${id}.excalidraw`) } : {}),
    restoredScenes: ids.map((id) => `restored-scenes/${id}.excalidraw`),
    layoutDiagnostics: 'layout-diagnostics.json',
    builtAssets: 'built-assets.json',
    measurement: 'metrics.json',
    comparison: 'saved-vs-built.json',
  };
  if (!isDeepStrictEqual(report.outputs, expectedOutputs))
    fail('BUILD_OUTPUT_SET', 'Production outputs do not cover the exact view set and fixed proof paths.');
  for (const [key, required] of [
    ['browserChecks', ['officialScene', 'officialRestore', ...(staticRequired ? ['officialStaticDelivery'] : [])]],
    ['restoreChecks', ['officialRestore']],
  ]) {
    const rows = report.checks[key];
    if (
      !Array.isArray(rows) ||
      rows.length !== ids.length ||
      new Set(rows.map((row) => row?.viewId)).size !== ids.length ||
      rows.some(
        (row) =>
          !ids.includes(row?.viewId) ||
          row.testDouble === true ||
          required.some((field) => row[field] !== true),
      )
    )
      fail('BROWSER_VIEW_PROOF', key);
  }
  if (
    !isDeepStrictEqual(
      (await readdir(resolve(buildDir, 'images'))).sort(),
      ids.map((id) => `${id}.png`).sort(),
    )
  )
    fail('BUILD_IMAGE_SET', 'Image files differ from the exact view set.');
  for (const view of bundle.chain.views) {
    const image = await readFile(resolve(buildDir, 'images', view.id + '.png'));
    if (!image.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])))
      fail('OFFICIAL_IMAGE_MISSING', view.id);
    const check = report.checks.browserChecks.find((row) => row.viewId === view.id);
    if (check.pngBytes !== image.length) fail('BROWSER_VIEW_PROOF', view.id);
  }
  const built = await readBuiltInput(buildDir, viewport);
  if (
    !isDeepStrictEqual(built.readerTasks, { schemaVersion: 1, tasks: state.packet.projection.readerTasks }) ||
    !isDeepStrictEqual(built.thresholds, state.packet.projection.thresholds)
  )
    fail('BUILD_CRITERIA_CHANGED', 'Reader tasks or thresholds differ from the accepted projection.');
  const restored = await readBuiltScenes(resolve(buildDir, 'restored-scenes'), ids);
  const recomputed = inspectBuiltOutput(built, bundle, restored);
  const comparison = await readJson(resolve(buildDir, 'saved-vs-built.json'));
  const withoutJournal = ({ journal: _journal, ...value }) => value;
  if (!isDeepStrictEqual(withoutJournal(measurement), recomputed.measurement))
    fail(
      'BUILT_MEASUREMENT_CHANGED',
      'Recorded metrics differ from the actual built scenes/diagnostics/criteria.',
    );
  if (!recomputed.comparison.passed || !isDeepStrictEqual(withoutJournal(comparison), recomputed.comparison))
    fail(
      'SAVED_BUILT_COMPARISON',
      'The saved or restored scenes differ from their built baseline or recorded comparison.',
    );
  const events = (await readFile(resolve(buildDir, 'handoff.jsonl'), 'utf8'))
    .split('\n')
    .filter(Boolean)
    .map(JSON.parse);
  const begin = events.find((row) => row.event === 'build');
  if (
    !begin ||
    begin.via !== 'begin-build' ||
    Number.isNaN(Date.parse(begin.at)) ||
    events.some((row) => row.event === 'order-violation') ||
    [measurement, comparison].some(
      (value) =>
        value.journal?.firstBuildAt !== begin.at ||
        !Array.isArray(value.journal?.orderViolations) ||
        value.journal.orderViolations.length,
    )
  )
    fail(
      'BUILD_ORDER_PROOF',
      'Build order evidence is absent or reports criteria changed after begin-build.',
    );
  return {
    bundlePath: state.build.bundlePath,
    viewIds: ids,
    savedVsBuilt: comparison,
    semanticRecompile: true,
    sourceIdentities: true,
    staticDelivery: staticRequired,
    viewport,
    documentOrigins,
  };
}
