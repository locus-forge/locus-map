// Real semantic compiler, bundle codec and metrics; synthetic browser/native proof only.
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { runAuthorModule } from '../../src/authoring/moduleRunner.mjs';
import { materializeSourceEvidence } from '../../src/authoring/sourceEvidence.mjs';
import { sourceBindings } from '../../scripts/lib/workflow/source-bindings.mjs';
import { projectView } from '../../src/adapter/chain.js';
import { normalizeSavedAuthoredText } from '../../src/adapter/semanticAdmission.js';
import { saveChainBundle, loadChainBundle } from '../../src/bundle/chain.js';
import { sanitizeChainScene } from '../../src/bundle/scene.js';
import { inspectBuiltOutput } from '../../scripts/traceability/built-scene.mjs';
import { sceneFor } from '../adapter/helpers.js';
import { contract } from './fixtures.mjs';
import { createStaticDeliveryScene, STATIC_DELIVERY_PROFILES } from '../../src/adapter/staticDelivery.js';
import { sceneCardTemplate } from '../../src/adapter/cards/template.js';
import { convertElements, pngFixture, pngFixtureForScene, withoutGuide } from '../adapter/static-delivery-helpers.js';

export async function outputFixture(input, state, { authorText } = {}) {
  const directory = resolve(state.build.buildPath, '..');
  await mkdir(resolve(input.artifactRoot, 'author'), { recursive: true });
  await writeFile(resolve(input.artifactRoot, 'author/map.mjs'), authorText ?? `import {overviewAuthor} from ${JSON.stringify(new URL('../research/fixtures.mjs', import.meta.url).href)};\nexport default overviewAuthor;\n`);
  const evidence = await materializeSourceEvidence(state.packet.sources, sourceBindings(input));
  const compiled = await runAuthorModule(resolve(input.artifactRoot, 'author/map.mjs'), 'semantic', { packet: state.packet, contract, evidence });
  const staticRequired = state.packet.request.delivery.surfaces.includes('static-images');
  const scenes = Object.fromEntries(compiled.chain.views.map(view => {
    const projected = projectView(compiled.model, compiled.chain, view.id);
    let scene = normalizeSavedAuthoredText(projected, sanitizeChainScene(sceneFor(projected)));
    if (staticRequired && STATIC_DELIVERY_PROFILES.includes(sceneCardTemplate(scene).id)) scene = withoutGuide(projected, scene);
    return [view.id, scene];
  }));
  for (const name of ['private', 'images', 'scenes', 'restored-scenes', ...(staticRequired ? ['export-scenes'] : [])]) await mkdir(resolve(directory, name), { recursive: true });
  await writeFile(resolve(directory, 'private/research-packet.json'), JSON.stringify(state.packet));
  const bundleText = await saveChainBundle({ ...compiled, scenes });
  await writeFile(state.build.bundlePath, bundleText);
  const bundle = await loadChainBundle(bundleText);
  const ids = compiled.chain.views.map(view => view.id);
  const exportScenes = staticRequired ? Object.fromEntries(await Promise.all(compiled.chain.views.map(async view => {
    const projected = projectView(compiled.model, compiled.chain, view.id);
    return [view.id, await createStaticDeliveryScene(projected, scenes[view.id], { sourceDescription: compiled.model.description, convertElements })];
  }))) : undefined;
  const images = Object.fromEntries(ids.map(id => [id, staticRequired ? pngFixtureForScene(exportScenes[id]) : pngFixture()]));
  for (const id of ids) {
    await writeFile(resolve(directory, 'images', `${id}.png`), images[id]);
    for (const name of ['scenes', 'restored-scenes']) await writeFile(resolve(directory, name, `${id}.excalidraw`), JSON.stringify(scenes[id]));
    if (staticRequired) await writeFile(resolve(directory, 'export-scenes', `${id}.excalidraw`), JSON.stringify(exportScenes[id]));
  }
  const proofInput = { ...compiled, scenes, viewport: state.packet.request.delivery.viewport,
    layoutDiagnostics: ids.map(viewId => ({ viewId, diagnostics: [] })),
    assets: [], readerTasks: { schemaVersion: 1, tasks: state.packet.projection.readerTasks }, thresholds: state.packet.projection.thresholds,
    ...(staticRequired ? { staticDelivery: { exportScenes, images } } : {}) };
  for (const [name, value] of Object.entries({ 'model.json': compiled.model, 'chain.json': compiled.chain,
    'layout-diagnostics.json': proofInput.layoutDiagnostics, 'reader-tasks.json': proofInput.readerTasks,
    'thresholds.json': proofInput.thresholds, 'built-assets.json': proofInput.assets })) await writeFile(resolve(directory, name), JSON.stringify(value));
  const { measurement, comparison } = inspectBuiltOutput(proofInput, bundle, scenes);
  const journal = { firstBuildAt: '2026-10-23T00:00:00.000Z', orderViolations: [] };
  await writeFile(resolve(directory, 'handoff.jsonl'), JSON.stringify({ event: 'build', via: 'begin-build', at: journal.firstBuildAt }) + '\n');
  await writeFile(resolve(directory, 'metrics.json'), JSON.stringify({ ...measurement, journal }));
  await writeFile(resolve(directory, 'saved-vs-built.json'), JSON.stringify({ ...comparison, journal }));
  const report = { schemaVersion: 3, measurementBasis: 'built-official-scene', methodVersion: contract.methodVersion,
    delivery: state.packet.request.delivery, viewport: proofInput.viewport, documentOrigins: [], status: 'verified',
    outputs: { model: 'model.json', chain: 'chain.json', bundle: state.build.bundlePath.split('/').at(-1),
      scenes: ids.map(id => `scenes/${id}.excalidraw`), images: ids.map(id => `images/${id}.png`),
      ...(staticRequired ? { exportScenes: ids.map(id => `export-scenes/${id}.excalidraw`) } : {}),
      restoredScenes: ids.map(id => `restored-scenes/${id}.excalidraw`), layoutDiagnostics: 'layout-diagnostics.json',
      builtAssets: 'built-assets.json', measurement: 'metrics.json', comparison: 'saved-vs-built.json' },
    checks: { researchAdmission: true, sourceIdentities: true, beginBuild: true, freshMeasure: true, officialBrowser: true,
      bundleReopen: true, officialFileRestore: true, savedMatchesBuilt: true,
      browserChecks: ids.map(viewId => ({ viewId, officialScene: true, officialRestore: true, pngBytes: images[viewId].length,
        ...(staticRequired ? { officialStaticDelivery: true } : {}) })),
      restoreChecks: ids.map(viewId => ({ viewId, officialRestore: true })) } };
  if (staticRequired) report.staticDelivery = { guideLanguage: 'en', exportScale: 1, exportPadding: 10,
    exportScenes: ids.map(id => `export-scenes/${id}.excalidraw`), images: ids.map(id => `images/${id}.png`) };
  await writeFile(state.build.buildPath, JSON.stringify(report));
  return { compiled, report, comparison, directory, png: images[ids[0]] };
}
