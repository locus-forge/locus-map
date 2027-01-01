import { isDeepStrictEqual } from 'node:util';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, basename, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadChainBundle } from '../bundle/chain.js';
import { createBuildProvenance } from '../contract/provenance.js';
import { openLocalDocumentForComparison } from '../bundle/localDocument.mjs';
import { writeRegenerationArtifacts } from './regenerationArtifacts.mjs';
import { MapAuthoringError, assertSingleDiagram } from './mapAuthoring.js';
import { validateAcceptedResearchPacket, projectionSourceIds } from '../research/contract.js';
import { materializeSourceEvidence, observeDocumentOrigins } from './sourceEvidence.mjs';
import { runAuthorModule } from './moduleRunner.mjs';
import { runBrowserBuild, runBrowserRestore } from './browserBuild.mjs';
import { browserEvidence } from './browserExecutable.mjs';
import { execFileBounded } from './boundedProcess.mjs';
import { assertRuntimeIdentityUnchanged, captureRuntimeIdentity } from './runtimeIdentity.mjs';
import { STATIC_EXPORT } from '../adapter/staticDelivery.js';
import {
  admitBuiltDelivery, admitRestoredDelivery, containsPath, createOutputStage, prepareOutput, publishOutput,
} from './buildDelivery.mjs';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const measureScript = resolve(projectRoot, 'scripts/measure-traceability.mjs');
const builtMeasureScript = resolve(projectRoot, 'scripts/traceability/built-scene.mjs');
const json = value => `${JSON.stringify(value, null, 2)}\n`;

async function runMeasure(args, cwd = projectRoot, viewport) {
  try { return await execFileBounded(process.execPath, [measureScript, ...args, ...(viewport ? ['--viewport', `${viewport.width}x${viewport.height}`] : [])], {
    cwd, timeoutMs: 120000, maxBuffer: 32 * 1024 * 1024,
  }); }
  catch (error) {
    throw new MapAuthoringError([{ code: 'TRACEABILITY_FAILED', path: '/traceability', message: `${String(error.stderr || error.stdout || error.message).trim()}` }]);
  }
}

async function runBuiltCheck(phase, stage, viewport, argument) {
  try {
    const { stdout } = await execFileBounded(process.execPath, [builtMeasureScript, phase, '.', JSON.stringify(viewport), ...(argument ? [argument] : [])], {
      cwd: stage, timeoutMs: 120000, maxBuffer: 32 * 1024 * 1024,
    });
    return JSON.parse(stdout);
  } catch (error) {
    let details;
    try {
      const report = JSON.parse(error.stdout);
      details = phase === 'measure' ? { stage: phase, failed: report.thresholds?.failed, orderViolations: report.journal?.orderViolations }
        : { stage: phase, file: report.file?.comparison.views.filter(row => !row.matches),
          restored: report.restored?.comparison.views.filter(row => !row.matches),
          metrics: [report.file?.metricComparison, report.restored?.metricComparison].filter(row => row?.matches === false),
          orderViolations: report.journal?.orderViolations };
    } catch { details = { stage: phase, error: String(error.stderr || error.message).trim() }; }
    throw new MapAuthoringError([{ code: phase === 'measure' ? 'BUILT_MEASUREMENT_FAILED' : 'BUILT_PRESERVATION_FAILED',
      path: '/built-scene', message: JSON.stringify(details) }]);
  }
}

function portableInputLabel(path) {
  return (containsPath(projectRoot, path) ? relative(projectRoot, path) : basename(path)).split(sep).join('/');
}

export async function buildMap({ authorPath, researchPath, bindingsPath, outputDir, previousDocumentPath, style, handwrittenCardFill, chromiumPath, chromiumSource = 'api', singleDiagram = false, timeoutMs = 20000 }, { browserBuilder = runBrowserBuild, browserRestorer = runBrowserRestore, authorRunner = runAuthorModule, browserResolver = browserBuilder.resolveExecutable } = {}) {
  const paths = [authorPath, researchPath, bindingsPath].map(path => resolve(path));
  const contractPath = resolve(projectRoot, 'skills/locus-map-research/references/stages.json');
  const out = await prepareOutput(outputDir, [...paths, contractPath, ...(previousDocumentPath === undefined ? [] : [previousDocumentPath])]);
  const previousOwner = previousDocumentPath === undefined ? null : await openLocalDocumentForComparison({ filePath: previousDocumentPath });
  let stage, delivered = false;
  try {
    const runtimeIdentity = await captureRuntimeIdentity(projectRoot);
    stage = await createOutputStage(out);
    const [packet, bindings, contract] = await Promise.all([
      readFile(paths[1], 'utf8').then(JSON.parse), readFile(paths[2], 'utf8').then(JSON.parse), readFile(contractPath, 'utf8').then(JSON.parse),
    ]);
    const admission = validateAcceptedResearchPacket(contract, packet);
    if (!admission.valid) throw new MapAuthoringError(admission.diagnostics);
    if (singleDiagram) assertSingleDiagram(packet.projection);
    const sourceIds = projectionSourceIds(packet);
    const selectedSources = packet.sources.filter(source => sourceIds.includes(source.id));
    const evidence = await materializeSourceEvidence(selectedSources, bindings);
    const documentOrigins = await observeDocumentOrigins(selectedSources, bindings);
    const projection = packet.projection, viewport = packet.request.delivery.viewport;
    const staticDelivery = packet.request.delivery.surfaces.includes('static-images');
    const semantic = await authorRunner(paths[0], 'semantic', { packet, contract, evidence }, { timeoutMs });
    await mkdir(resolve(stage, 'private'));
    await mkdir(resolve(stage, 'scenes'));
    await mkdir(resolve(stage, 'images'));
    if (staticDelivery) await mkdir(resolve(stage, 'export-scenes'));
    await mkdir(resolve(stage, 'restored-scenes'));
    const modelPath = resolve(stage, 'model.json'), chainPath = resolve(stage, 'chain.json');
    const tasksPath = resolve(stage, 'reader-tasks.json'), thresholdsPath = resolve(stage, 'thresholds.json');
    const journalPath = resolve(stage, 'handoff.jsonl');
    await Promise.all([
      writeFile(modelPath, json(semantic.model)), writeFile(chainPath, json(semantic.chain)),
      writeFile(tasksPath, json({ schemaVersion: 1, tasks: projection.readerTasks })), writeFile(thresholdsPath, json(projection.thresholds)),
      writeFile(resolve(stage, 'private/answer-key.json'), json({ schemaVersion: 1, answerKey: projection.answerKey })),
      writeFile(resolve(stage, 'private/research-packet.json'), json(packet)),
    ]);
    await runMeasure(['--begin-build', '--model', 'model.json', '--chain', 'chain.json', '--tasks', 'reader-tasks.json', '--thresholds', 'thresholds.json', '--journal', 'handoff.jsonl'], stage, viewport);
    const laidOut = await authorRunner(paths[0], 'layout', { packet, contract, evidence, expectedDefinition: semantic.definition }, { timeoutMs });
    await writeFile(chainPath, json(laidOut.chain));
    if (laidOut.layoutSelections?.length) await writeFile(resolve(stage, 'layout-selection.json'), json({ schemaVersion: 1, views: laidOut.layoutSelections }));
    const selectedBrowser = await browserResolver?.({ chromiumPath, source: chromiumSource });
    const viewMeta = Object.fromEntries(
      packet.projection.views
        .filter(view => view.diagramType !== undefined)
        .map(view => [view.id, { diagramType: view.diagramType }]),
    );
    const provenanceOptions = {
      ...(Object.keys(viewMeta).length ? { views: viewMeta } : {}),
      ...(style !== undefined ? { style } : {}),
      ...(style === 'handwritten' && handwrittenCardFill !== undefined ? { handwrittenCardFill } : {}),
    };
    const provenance = createBuildProvenance('research', {
      locusMap: runtimeIdentity.map.version, locusDraw: runtimeIdentity.library.version,
    }, laidOut.chain, provenanceOptions);
    const browser = structuredClone(await browserBuilder({ projectRoot, model: laidOut.model, chain: laidOut.chain, provenance,
      staticDelivery, style, handwrittenCardFill, browser: selectedBrowser, chromiumPath, viewport, timeoutMs: Math.max(timeoutMs, 90000) }));
    if (browser?.viewport?.width !== viewport.width || browser?.viewport?.height !== viewport.height) throw new MapAuthoringError([{ code: 'BROWSER_VIEWPORT_MISMATCH', path: '/browser/viewport', message: 'Browser receipt does not match the admitted CSS viewport.' }]);
    const viewIds = laidOut.chain.views.map(view => view.id);
    const { imageBuffers, reportedOfficial, explicitTestDouble } = admitBuiltDelivery(browser, viewIds, { staticDelivery });
    // An injected handler does not prove its own provenance through its own flags.
    const officialBrowser = reportedOfficial && browserBuilder === runBrowserBuild
      && browserRestorer === runBrowserRestore && authorRunner === runAuthorModule;
    // Snapshots are separated from the response before file effects; baseline is not read from bundle.
    const builtScenes = structuredClone(browser.scenes), exportScenes = staticDelivery ? structuredClone(browser.exportScenes) : undefined;
    const layoutDiagnostics = structuredClone(browser.layoutDiagnostics);
    const initialBundle = await loadChainBundle(browser.bundle);
    if (officialBrowser && !isDeepStrictEqual(initialBundle.provenance, provenance)) {
      throw new MapAuthoringError([{ code: 'PROVENANCE_MISMATCH', path: '/manifest/provenance',
        message: 'The saved document must identify the same tools as the rendered build.' }]);
    }
    for (const id of viewIds) {
      await writeFile(resolve(stage, 'scenes', `${id}.excalidraw`), json(builtScenes[id]));
      if (staticDelivery) await writeFile(resolve(stage, 'export-scenes', `${id}.excalidraw`), json(exportScenes[id]));
      await writeFile(resolve(stage, 'images', `${id}.png`), imageBuffers[id]);
    }
    await writeFile(resolve(stage, 'layout-diagnostics.json'), json(layoutDiagnostics));
    await writeFile(resolve(stage, 'built-assets.json'), json(initialBundle.bundle.assets));
    const measurement = await runBuiltCheck('measure', stage, viewport, staticDelivery && initialBundle.provenance ? '--captioned' : undefined);
    await writeFile(resolve(stage, 'metrics.json'), json(measurement));
    const bundlePath = resolve(stage, `${laidOut.model.id}.locus-map.json`);
    await writeFile(bundlePath, `${browser.bundle}\n`);
    // Here it is the file after writeFile that is read, not the prior response string.
    const savedText = await readFile(bundlePath, 'utf8');
    const reopened = await loadChainBundle(savedText);
    const restored = explicitTestDouble
      ? { ok: true, viewport, scenes: structuredClone(reopened.scenes), checks: viewIds.map(viewId => ({ viewId, testDouble: true })) }
      : structuredClone(await browserRestorer({ projectRoot, bundle: savedText, browser: selectedBrowser, chromiumPath, viewport, timeoutMs: Math.max(timeoutMs, 90000) }));
    admitRestoredDelivery(restored, viewIds, viewport, { explicitTestDouble });
    for (const id of viewIds) await writeFile(resolve(stage, 'restored-scenes', `${id}.excalidraw`), json(restored.scenes[id]));
    const comparison = await runBuiltCheck('compare', stage, viewport, basename(bundlePath));
    await writeFile(resolve(stage, 'saved-vs-built.json'), json(comparison));
    const regeneration = previousOwner ? await writeRegenerationArtifacts({ directory: stage, previous: await previousOwner.read(), candidate: reopened }) : null;
    const finalRuntimeIdentity = await captureRuntimeIdentity(projectRoot);
    assertRuntimeIdentityUnchanged(runtimeIdentity, finalRuntimeIdentity);
    await writeFile(resolve(stage, 'build.json'), json({
      schemaVersion: 3, ...(selectedBrowser ? { browser: browserEvidence(selectedBrowser) } : {}), runtimeIdentity: finalRuntimeIdentity, provenance, methodVersion: contract.methodVersion, delivery: packet.request.delivery, viewport: browser.viewport, documentOrigins,
      status: officialBrowser ? 'verified' : 'test-double', measurementBasis: 'built-official-scene',
      author: portableInputLabel(paths[0]), research: portableInputLabel(paths[1]),
      outputs: { model: 'model.json', chain: 'chain.json', bundle: `${laidOut.model.id}.locus-map.json`,
        scenes: viewIds.map(id => `scenes/${id}.excalidraw`), images: viewIds.map(id => `images/${id}.png`),
        ...(staticDelivery ? { exportScenes: viewIds.map(id => `export-scenes/${id}.excalidraw`) } : {}),
        restoredScenes: viewIds.map(id => `restored-scenes/${id}.excalidraw`), layoutDiagnostics: 'layout-diagnostics.json',
        builtAssets: 'built-assets.json', measurement: 'metrics.json', comparison: 'saved-vs-built.json' },
      ...(staticDelivery ? { staticDelivery: { guideLanguage: STATIC_EXPORT.guideLanguage,
        exportScale: STATIC_EXPORT.scale, exportPadding: STATIC_EXPORT.padding,
        exportScenes: viewIds.map(id => `export-scenes/${id}.excalidraw`), images: viewIds.map(id => `images/${id}.png`) } } : {}),
      checks: { researchAdmission: true, sourceIdentities: true, beginBuild: true, freshMeasure: true, officialBrowser,
        browserChecks: browser.checks, bundleReopen: true, officialFileRestore: officialBrowser,
        restoreChecks: restored.checks, savedMatchesBuilt: true },
      ...(laidOut.layoutSelections?.length ? { layoutSelection: 'layout-selection.json' } : {}),
      privateReaderAnswerKey: 'private/answer-key.json',
      ...(regeneration ? { regeneration } : {}),
    }));
    if (previousOwner) await previousOwner.read();
    await publishOutput(stage, out, { last: 'build.json' });
    delivered = true;
    return { outputDir: out, bundlePath: resolve(out, `${laidOut.model.id}.locus-map.json`), viewIds, viewport: browser.viewport, documentOrigins, acceptance: 'candidate', status: officialBrowser ? 'verified' : 'test-double',
      ...(selectedBrowser ? { browser: browserEvidence(selectedBrowser) } : {}),
      ...(regeneration ? { comparisonPath: resolve(out, regeneration.report), previousSnapshotPath: resolve(out, regeneration.previousSnapshot) } : {}) };
  } finally {
    try { if (!delivered && stage) await rm(stage, { recursive: true, force: true }); }
    finally { await previousOwner?.close(); }
  }
}
