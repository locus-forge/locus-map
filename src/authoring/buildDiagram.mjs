import { isDeepStrictEqual } from 'node:util';
import { readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, posix, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isPortablePath, parseAndValidate } from '../contract/index.js';
import {
  applyReadingMaterialsToModel,
  checkOriginalMaterials,
  extractInlineMaterials,
  inferSourceRootForFile,
  packageNodeAdrFiles,
  readDetailsFiles,
  readInlineMaterials,
} from './readDetailsFiles.mjs';
import { runMjsDiagramSource } from './canvasSource.mjs';
import { loadChainBundle, saveChainBundle } from '../bundle/chain.js';
import { BUNDLE_LIMITS } from '../bundle/safety.js';
import { createBuildProvenance } from '../contract/provenance.js';
import { resolveToolVersions } from './runtimeIdentity.mjs';
import { projectedModel } from '../chain/projection.js';
import { compareBuiltScenes } from '../../scripts/traceability/built-scene.mjs';
import { MapAuthoringError } from './mapAuthoring.js';
import { duplicateJsonKeys } from '@locus-forge/locus-draw/source';
import { compileDiagramSource, parseDiagramSourceText } from './diagramSource.js';
import { compileDrawSceneSource, isDrawSceneSource, validateDrawSceneSource } from './drawSceneSource.js';
import { compileSequenceSource, isSequenceSource, validateSequenceSource } from './sequenceSource.js';
import { parsePlantumlSource } from './plantumlSource.js';
import { locatePlantumlDiagnostics, plantumlRouteDiagnostic } from './plantumlSyntax.js';
import { DIAGRAM_READABILITY, diagramCheckReport, evaluateDiagramChecks, resolveReadingMode } from './diagramChecks.js';
import { captureAuthoredNoteNodeIds, inspectorPolicyWarnings } from './inspectorPolicy.js';
import { checkCitationRanges } from './citationChecks.mjs';
import { legendStyleDiagnostics } from '../adapter/page.js';
import { runBrowserBuild, runBrowserRestore } from './browserBuild.mjs';
import { browserEvidence } from './browserExecutable.mjs';
import {
  admitBuiltDelivery, admitRestoredDelivery, createOutputStage, prepareOutput, publishOutput,
} from './buildDelivery.mjs';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const json = value => `${JSON.stringify(value, null, 2)}\n`;
const withoutProtectedGeometry = chain => {
  const copy = structuredClone(chain);
  for (const view of copy.views ?? []) if (view.page) delete view.page.geometry;
  return copy;
};

function diagnosticsOf(error) {
  if (Array.isArray(error?.diagnostics) && error.diagnostics.length) return error.diagnostics.map(row => ({
    code: String(row.code ?? error.code ?? 'BUILD_FAILED'),
    path: String(row.path ?? '/'),
    message: String(row.message ?? error.message),
    ...(row.severity === undefined ? {} : { severity: row.severity }),
    ...(row.viewId === undefined ? {} : { viewId: row.viewId }),
    ...(row.ids === undefined ? {} : { ids: row.ids }),
    ...(row.sourcePath === undefined ? {} : { sourcePath: row.sourcePath, line: row.line, column: row.column }),
  }));
  return [{ code: String(error?.code ?? 'BUILD_FAILED'), path: '/', message: String(error?.message ?? 'Build failed.') }];
}

function attributeChildFailure(error, name) {
  const prefix = `/canvases/${name}`;
  const diagnostics = diagnosticsOf(error).map(({ viewId, ...row }) => {
    if (row.path === prefix || row.path.startsWith(`${prefix}/`)) return { ...row, severity: row.severity ?? 'error' };
    const suffix = row.path !== '/' ? (row.path.startsWith('/') ? row.path : `/${row.path}`) : '';
    const label = viewId ? `${name} · ${viewId}` : name;
    return {
      ...row,
      severity: row.severity ?? 'error',
      path: `${prefix}${viewId ? `/views/${viewId}` : ''}${suffix}`,
      message: row.message.startsWith(`[${name}`) ? row.message : `[${label}] ${row.message}`,
    };
  });
  return new MapAuthoringError(diagnostics);
}

const diagnosticCheck = diagnostic => ({
  ...diagnostic, severity: diagnostic.severity ?? 'error', passed: false,
  ids: diagnostic.ids ?? [diagnostic.path], value: diagnostic.ids?.length ?? 1, limit: 0,
});

const failedCheck = diagnostics => ({
  code: 'BUILD_FAILURE', severity: 'error', passed: false,
  ids: diagnostics.map(row => row.code), value: diagnostics.length, limit: 0,
});

/** Packet-free diagram build. Claim state remains unverified regardless of render success. */
/** A failing MAIN_PATH_MISSING row is also reported as a build warning, on success and on failure. */
const mainPathMissing = checks => checks.some(row => row.code === 'MAIN_PATH_MISSING' && !row.passed) ? [{
  code: 'MAIN_PATH_MISSING', severity: 'warning', path: '/mainPath',
  message: 'No LM_MainPath is declared: automatic layout has no reading path to place and the main-path checks did not run. '
    + 'Declare LM_MainPath("entry ... result"), or record "Main path and roles: none — <reason>" in handoff.md for a view without one flow.',
}] : [];

const DETOUR_RULES = {
  EDGE_ROUTE_DETOUR: {
    defaultLimit: 4,
    describe: (ratio, maxRatio, ids) => `Relation detour exceeds ${ratio}× direct distance `
      + `(max ${maxRatio}×; relations: ${ids}). `
      + 'Inspect the rendered route for an unnecessary outer detour or obstructing header text before publishing.',
  },
  ADJACENT_EDGE_DETOUR: {
    defaultLimit: 2.5,
    describe: (ratio, maxRatio, ids) => `Adjacent relation detour exceeds ${ratio}× card gap or abandoned facing sides `
      + `(max ${maxRatio}×; relations: ${ids}). `
      + 'Inspect ports and intervening headers/obstacles before publishing.',
  },
};

/** Surface excessive or adjacent route detours in diagnostics and stderr alongside MAIN_PATH_MISSING. */
export const routeDetours = checks => checks
  .filter(row => Object.hasOwn(DETOUR_RULES, row.code) && !row.passed)
  .map(row => {
    const rule = DETOUR_RULES[row.code];
    const ratio = row.limit?.maxRatio ?? rule.defaultLimit;
    const maxRatio = row.value?.maxRatio ?? 'unknown';
    const ids = row.ids?.length ? row.ids.join(', ') : 'unknown';
    return {
      code: row.code,
      severity: 'warning',
      path: row.ids?.length === 1 ? `/relations/${row.ids[0]}` : '/relations',
      ids: row.ids ?? [],
      message: rule.describe(ratio, maxRatio, ids),
    };
  });

/** Surface visual-calm and slot-overload warnings in diagnostics and stderr. */
export const presentationWarnings = checks => checks
  .filter(row => ['TONE_SATURATION_WARNING', 'CARD_SLOT_OVERLOAD_WARNING'].includes(row.code) && !row.passed)
  .map(row => {
    const ids = row.ids?.length ? row.ids.join(', ') : 'unknown';
    if (row.code === 'TONE_SATURATION_WARNING') {
      const value = row.value ?? {};
      return {
        code: row.code,
        severity: 'warning',
        path: '/layout/presentation/nodeTones',
        ids: row.ids ?? [],
        message: `Editorial canvas is saturated with colored tones (${value.colored ?? 0}/${value.total ?? 0} colored; `
          + `${value.negative ?? 0} negative, ${value.caution ?? 0} caution; cards: ${ids}). `
          + 'Keep cards neutral by default, reserve color for 1–2 genuine highlights, and leave closed/negative research outcomes neutral.',
      };
    }
    return {
      code: row.code,
      severity: 'warning',
      path: row.ids?.length === 1 ? `/nodes/${row.ids[0]}` : '/nodes',
      ids: row.ids ?? [],
      message: `Overloaded card slots detected on ${ids}. `
        + 'Keep a minimalist 3-slot anatomy (label, one concise metadata line, short body), avoid long ALL-CAPS tags, and move extra detail to Inspector.',
    };
  });

/** Surface borderline desktop Viewer Fit warnings on passing overview builds. */
export const overviewFitWarnings = checks => checks
  .filter(row => row.code === 'VIEWER_FIT_ZOOM_WARNING' && !row.passed)
  .map(row => ({
    code: row.code,
    severity: 'warning',
    path: '/check/VIEWER_FIT_ZOOM_WARNING',
    ids: row.ids ?? [],
    message: `Overview Fit zoom (${row.value ?? 'unknown'}) is below ${row.limit?.min ?? DIAGRAM_READABILITY.fit.warnBelow} `
      + `in a 1280x800 desktop Viewer with Contents open (${DIAGRAM_READABILITY.desktopViewer.canvas.width}x${DIAGRAM_READABILITY.desktopViewer.canvas.height} canvas). `
      + 'Consider decomposing growing subsystems into child views or maps before text drops below readable thresholds.',
  }));

const hasDiagnostic = (list, code, ids, path) => list.some(item =>
  item.code === code
  && (ids === undefined || isDeepStrictEqual(item.ids, ids))
  && (path === undefined || item.path === path));

async function relativeTopicPrefix(baseDir, sourceRootPath) {
  if (!sourceRootPath) return undefined;
  const [realBase, realRoot] = await Promise.all([
    realpath(resolve(baseDir)).catch(() => null),
    realpath(resolve(sourceRootPath)).catch(() => null),
  ]);
  if (!realBase || !realRoot) return undefined;
  const rel = relative(realRoot, realBase).split(sep).join('/');
  if (rel === '') return '';
  return isPortablePath(rel) ? rel : undefined;
}

function targetSpecificity(target) {
  return (target.map !== undefined ? 2 : 0) + (target.topic !== undefined ? 1 : 0);
}

async function mergeLibraryManifestAdrs({ model, sourceId, sourceFile, requestedSourcePath, inputs }) {
  const { inferLibraryContext } = await import('../../scripts/lib/project-catalog.mjs');
  const { captureDirectory } = await import('../../scripts/lib/library-directory.mjs');
  const { readLibraryManifest } = await import('../../scripts/lib/library-manifest.mjs');
  const context = await inferLibraryContext(requestedSourcePath ?? sourceFile)
    ?? (requestedSourcePath && requestedSourcePath !== sourceFile ? await inferLibraryContext(sourceFile) : null);
  if (!context?.libraryRoot) return { model, manifestAdrKeys: new Set(), inferredOverview: false };
  let inferredOverview = context.isReservedMain === true;
  const library = await captureDirectory(context.libraryRoot, false);
  const { exists, manifest, error, bytes } = await readLibraryManifest(library);
  if (!exists) return { model, manifestAdrKeys: new Set(), inferredOverview };
  if (error) {
    throw new MapAuthoringError([{
      code: error.code ?? 'INVALID_PROJECT',
      path: '/locus-map.toml',
      message: error.message,
    }]);
  }

  const realTopicDir = await realpath(dirname(sourceFile)).catch(() => dirname(sourceFile));
  const topicRel = relative(library.path, realTopicDir).split(sep).join('/');
  const mapRel = topicRel ? `${topicRel}/${sourceId}.locus-map.json` : `${sourceId}.locus-map.json`;
  const stem = basename(sourceFile, extname(sourceFile));
  const isNamesakeTopic = extname(sourceFile).toLowerCase() === '.mjs'
    && Boolean(stem)
    && basename(realTopicDir) === stem
    && isPortablePath(topicRel)
    && !topicRel.split('/').includes('drafts');
  const candidateMapRels = new Set([
    mapRel,
    ...(isNamesakeTopic ? [`${topicRel}/${stem}.locus-map.json`] : []),
  ]);
  let manifestOverviewMatched = false;
  if (isNamesakeTopic && manifest) {
    if (manifest.entry?.map && candidateMapRels.has(manifest.entry.map)) {
      manifestOverviewMatched = true;
    }
    for (const [folder, section] of manifest.topics ?? []) {
      if (section.entry?.map && candidateMapRels.has(posix.join(folder, section.entry.map))) {
        manifestOverviewMatched = true;
      }
      if (section.parent === topicRel) {
        manifestOverviewMatched = true;
      }
    }
  }
  if (manifestOverviewMatched) {
    inferredOverview = true;
    if (inputs?.observe && bytes) inputs.observe(library.path, 'locus-map.toml', bytes);
  }
  if (!manifest?.adrs?.length) return { model, manifestAdrKeys: new Set(), inferredOverview };
  const nodeIds = new Set(model.nodes.map(node => node.id));
  const matchedByNode = new Map();
  const manifestAdrKeys = new Set();

  for (const adr of manifest.adrs) {
    const bestTargetByNode = new Map();
    for (const target of adr.targets) {
      if (!nodeIds.has(target.node)) continue;
      if (target.topic !== undefined && target.topic !== topicRel) continue;
      if (target.map !== undefined && target.map !== mapRel) continue;
      const prev = bestTargetByNode.get(target.node);
      if (!prev || targetSpecificity(target) > targetSpecificity(prev)) {
        bestTargetByNode.set(target.node, target);
      }
    }
    for (const [nodeId, target] of bestTargetByNode) {
      const mergedEntry = {
        id: adr.id,
        title: adr.title,
        status: adr.status,
        ...(adr.supersededBy !== undefined ? { supersededBy: adr.supersededBy } : {}),
        ...(adr.summary !== undefined ? { summary: adr.summary } : {}),
        ...(target.covers !== undefined
          ? { covers: target.covers }
          : (adr.covers !== undefined ? { covers: adr.covers } : {})),
        ...(adr.sourcePath !== undefined ? { sourcePath: adr.sourcePath } : {}),
        ...(adr.fragment !== undefined ? { fragment: adr.fragment } : {}),
      };
      const list = matchedByNode.get(nodeId) ?? [];
      list.push(mergedEntry);
      matchedByNode.set(nodeId, list);
    }
  }

  if (!matchedByNode.size) return { model, manifestAdrKeys, inferredOverview };

  const nodes = model.nodes.map(node => {
    const extras = matchedByNode.get(node.id);
    if (!extras?.length) return node;
    const inline = Array.isArray(node.adrs) ? node.adrs : [];
    const inlineIds = new Set(inline.map(entry => entry.id));
    const appended = [];
    for (const entry of extras) {
      if (inlineIds.has(entry.id)) continue;
      manifestAdrKeys.add(`${node.id}:${entry.id}`);
      appended.push(entry);
    }
    if (!appended.length) return node;
    return { ...node, adrs: [...inline, ...appended] };
  });

  if (!manifestAdrKeys.size) return { model, manifestAdrKeys, inferredOverview };

  try {
    const mergedModel = parseAndValidate({ ...model, nodes });
    if (inputs?.observe && bytes) inputs.observe(library.path, 'locus-map.toml', bytes);
    return { model: mergedModel, manifestAdrKeys, inferredOverview };
  } catch (validationError) {
    if (validationError.diagnostics) throw new MapAuthoringError(validationError.diagnostics);
    throw validationError;
  }
}

// A project generator can supply its emitted JSON in memory while sourcePath still identifies the input.
export async function buildDiagram({ sourcePath, sourceText: emittedSource, outputDir, style, handwrittenCardFill, multiScreen, singleScreen, overview, readingPng = false, citationBindings, detailsFilesPath, sourceRoot, project, inspectorPolicy, chromiumPath, chromiumSource = 'api', timeoutMs = 90_000 }, {
  admittedSource,
  requestedSourcePath = sourcePath,
  browserBuilder = runBrowserBuild,
  browserRestorer = runBrowserRestore,
  browserResolver = browserBuilder.resolveExecutable,
  profileResolver,
  validateView,
  publishVerified = publishOutput,
  checkRecordedInputs,
  allowExternalPlantuml = true,
  onDiagnostic = () => {},
} = {}) {
  let strictSingleScreen;
  try {
    strictSingleScreen = resolveReadingMode({ singleScreen, multiScreen, overview }) === 'single-screen';
  } catch (error) {
    throw new MapAuthoringError([{
      code: 'INVALID_INVOCATION',
      path: overview !== undefined ? '/overview' : '/singleScreen',
      message: error.message,
    }]);
  }
  if (typeof readingPng !== 'boolean' || (readingPng && (strictSingleScreen || !outputDir))) {
    throw new MapAuthoringError([{
      code: 'INVALID_INVOCATION', path: '/readingPng',
      message: 'readingPng must be a boolean and requires interactive mode with an output directory when enabled.',
    }]);
  }
  const sourceFile = resolve(sourcePath);
  const isMjsSource = emittedSource === undefined && extname(sourceFile).toLowerCase() === '.mjs';
  if (isMjsSource && detailsFilesPath !== undefined) {
    throw new MapAuthoringError([{
      code: 'INVALID_INVOCATION',
      path: '/detailsFiles',
      message: 'Native .mjs topic sources declare materials inline instead of using --details-files.',
    }]);
  }
  let imported = null;
  let source;
  let inlineMaterials = null;
  let drawBindings = null;
  let transferDiagnostics, inputs;
  if (isMjsSource) {
    const sourceBytes = admittedSource ?? await readFile(sourceFile).catch(error => {
      throw new MapAuthoringError([{ code: 'SOURCE_UNREADABLE', path: '/source', message: error.message }]);
    });
    let effectiveProject = project;
    if (effectiveProject === undefined) {
      const { buildProjectCatalogSnapshot, inferLibraryContext } = await import('../../scripts/lib/project-catalog.mjs');
      const context = await inferLibraryContext(sourceFile);
      if (context) {
        effectiveProject = await buildProjectCatalogSnapshot(context.libraryRoot, {
          name: context.name,
          folder: context.folder,
        });
      }
    }
    const executed = await runMjsDiagramSource({
      filePath: sourceFile,
      bytes: sourceBytes,
      extractMaterials: extractInlineMaterials,
      transferOptions: { sourceRoot: allowExternalPlantuml ? sourceRoot : undefined, chromiumPath, timeoutMs },
      ...(effectiveProject !== undefined && { project: effectiveProject }),
    });
    source = executed.source;
    inlineMaterials = executed.materials;
    drawBindings = executed.drawBindings ?? null;
    transferDiagnostics = executed.diagnostics;
    inputs = executed.inputs;
  } else {
    const isJsonSource = emittedSource === undefined && extname(sourceFile).toLowerCase() === '.json';
    let sourceText;
    if (isJsonSource) {
      const sourceBytes = admittedSource ?? await readFile(sourceFile).catch(error => {
        throw new MapAuthoringError([{ code: 'SOURCE_UNREADABLE', path: '/source', message: error.message }]);
      });
      if (sourceBytes.byteLength > BUNDLE_LIMITS.bundleBytes) {
        throw new MapAuthoringError([{ code: 'SOURCE_SIZE_LIMIT', path: sourceFile, message: 'Diagram source exceeds the size limit.' }]);
      }
      try {
        sourceText = new TextDecoder('utf-8', { fatal: true }).decode(sourceBytes);
      } catch {
        throw new MapAuthoringError([{ code: 'INVALID_UTF8', path: sourceFile, message: 'Diagram source JSON must be valid UTF-8.' }]);
      }
    } else {
      sourceText = emittedSource ?? admittedSource?.toString('utf8') ?? await readFile(sourceFile, 'utf8').catch(error => {
        throw new MapAuthoringError([{ code: 'SOURCE_UNREADABLE', path: '/source', message: error.message }]);
      });
    }
    imported = emittedSource === undefined && extname(sourceFile).toLowerCase() === '.puml'
      ? parsePlantumlSource(sourceText, { sourcePath: sourceFile }) : null;
    if (imported) {
      source = imported.source;
    } else {
      if (isJsonSource && duplicateJsonKeys(sourceText).length) {
        throw new MapAuthoringError([{ code: 'DUPLICATE_JSON_KEY', path: sourceFile, message: 'Diagram source JSON contains duplicate keys.' }]);
      }
      let rawParsed;
      try { rawParsed = JSON.parse(sourceText); } catch { rawParsed = null; }
      if (isJsonSource && rawParsed && typeof rawParsed === 'object' && !Array.isArray(rawParsed) && Object.hasOwn(rawParsed, 'plantuml')) {
        if (detailsFilesPath !== undefined) {
          throw new MapAuthoringError([{
            code: 'INVALID_INVOCATION',
            path: '/detailsFiles',
            message: 'PlantUML companion JSON sources declare materials inline instead of using --details-files.',
          }]);
        }
        const { transferPlantuml } = await import('./plantumlTransfer.mjs');
        const transfer = await transferPlantuml(rawParsed, {
          sourceRoot: allowExternalPlantuml ? sourceRoot : undefined,
          chromiumPath,
          timeoutMs,
          filePath: sourceFile,
        });
        const extracted = extractInlineMaterials(transfer.source);
        drawBindings = transfer.drawBindings ?? null;
        source = validateDrawSceneSource(extracted.source, drawBindings);
        inlineMaterials = extracted.materials;
        transferDiagnostics = transfer.diagnostics;
        inputs = transfer.inputs;
      } else if (isDrawSceneSource(rawParsed)) {
        if (!isJsonSource && duplicateJsonKeys(sourceText).length) {
          throw new MapAuthoringError([{ code: 'DUPLICATE_JSON_KEY', path: sourceFile, message: 'Diagram source JSON contains duplicate keys.' }]);
        }
        source = validateDrawSceneSource(rawParsed);
      } else if (isSequenceSource(rawParsed)) {
        if (!isJsonSource && duplicateJsonKeys(sourceText).length) {
          throw new MapAuthoringError([{ code: 'DUPLICATE_JSON_KEY', path: sourceFile, message: 'Diagram source JSON contains duplicate keys.' }]);
        }
        const extracted = extractInlineMaterials(rawParsed);
        if (extracted.materials && detailsFilesPath !== undefined) {
          throw new MapAuthoringError([{
            code: 'INVALID_INVOCATION',
            path: '/detailsFiles',
            message: 'Sequence sources with inline materials cannot also use --details-files.',
          }]);
        }
        inlineMaterials = extracted.materials;
        source = validateSequenceSource(extracted.source);
      } else {
        source = parseDiagramSourceText(sourceText);
      }
    }
  }
  const isDrawScene = isDrawSceneSource(source);
  const isSequence = isSequenceSource(source);
  const emitSource = !isDrawScene && !isSequence && (Boolean(imported) || isMjsSource || emittedSource !== undefined);
  const sourceDiagnostics = transferDiagnostics ?? imported?.diagnostics ?? [];
  for (const diagnostic of sourceDiagnostics) onDiagnostic(diagnostic);
  const effectiveStyle = style ?? (isSequence ? source.style : undefined);
  let compiled;
  try {
    compiled = isDrawScene
      ? compileDrawSceneSource(source, drawBindings, { validated: true })
      : isSequence
        ? compileSequenceSource(source, { validated: true, style: effectiveStyle })
        : compileDiagramSource(source, { profileResolver });
  } catch (error) {
    if (imported && error.diagnostics) throw new MapAuthoringError(locatePlantumlDiagnostics(error.diagnostics, imported.locations, sourceFile));
    throw error;
  }
  let { model, chain } = compiled;
  const { diagramType, requestedProfile } = compiled;
  const mergedLibraryAdrs = await mergeLibraryManifestAdrs({
    model,
    sourceId: source.id,
    sourceFile,
    requestedSourcePath,
    inputs,
  });
  model = mergedLibraryAdrs.model;
  const manifestAdrKeys = mergedLibraryAdrs.manifestAdrKeys;
  const inferredOverview = mergedLibraryAdrs.inferredOverview === true;
  const readingModeOptions = {
    singleScreen,
    multiScreen,
    overview,
    sourceOverview: source.overview,
    inferredOverview,
  };
  resolveReadingMode(readingModeOptions);
  const authoredNoteNodeIds = captureAuthoredNoteNodeIds(source, { isDrawScene: isDrawScene || isSequence });
  const authoredScene = compiled.scene ?? null;
  const tools = await resolveToolVersions(projectRoot);
  const sourceProvenance = ({ chain: targetChain, diagramType: targetDiagramType, requestedProfile: targetRequestedProfile }) => {
    const viewMeta = {
      ...(targetDiagramType !== undefined ? { diagramType: targetDiagramType } : {}),
      ...(targetRequestedProfile !== undefined ? { requestedProfile: targetRequestedProfile } : {}),
    };
    const options = {
      ...(Object.keys(viewMeta).length ? { views: { [targetChain.rootViewId]: viewMeta } } : {}),
      ...(effectiveStyle !== undefined ? { style: effectiveStyle } : {}),
      ...(effectiveStyle === 'handwritten' && handwrittenCardFill !== undefined ? { handwrittenCardFill } : {}),
    };
    return createBuildProvenance('source', tools, targetChain, options);
  };
  const rootProvenance = sourceProvenance({ chain, diagramType, requestedProfile });
  let browserResolution, selectedBrowser;
  const ensureBrowser = () => browserResolution ??= Promise.resolve().then(async () => {
    selectedBrowser = await browserResolver?.({ chromiumPath, source: chromiumSource });
    return selectedBrowser;
  });
  const pngFrame = strictSingleScreen ? 'slide' : readingPng ? 'exact' : 'scene';
  const viewport = DIAGRAM_READABILITY.viewport;
  const buildInBrowser = async ({ model, chain, scene, sourceFormat, diagramType: targetDiagramType, requestedProfile: targetRequestedProfile, provenance }, frame = 'scene') => {
    try {
      return await browserBuilder({
        pngFrame: frame,
        projectRoot, model, chain,
        provenance: provenance ?? sourceProvenance({ chain, diagramType: targetDiagramType, requestedProfile: targetRequestedProfile }),
        ...(scene ? { scenes: { [chain.rootViewId]: scene } } : {}), staticDelivery: false, style: effectiveStyle, handwrittenCardFill,
        browser: await ensureBrowser(), chromiumPath, viewport, timeoutMs,
      });
    } catch (error) {
      if (sourceFormat === 'puml' && Array.isArray(error?.diagnostics)) {
        const diagnostics = error.diagnostics.map(plantumlRouteDiagnostic);
        if (diagnostics.every((row, i) => row === error.diagnostics[i])) throw error;
        if (error instanceof MapAuthoringError) throw new MapAuthoringError(diagnostics);
        error.diagnostics = diagnostics;
      }
      throw error;
    }
  };
  const buildCanvas = async canvas => {
    const { name, chain } = canvas;
    try {
      const child = await buildInBrowser(canvas);
      admitBuiltDelivery(child, chain.views.map(view => view.id), { pngFrame: 'scene' });
      const errors = child.layoutDiagnostics.flatMap(row => row.diagnostics
        .filter(item => item.code !== 'LABEL_NO_SLOT' && item.severity !== 'warning')
        .map(item => ({ ...item, viewId: item.viewId ?? row.viewId, severity: item.severity ?? 'error' })));
      if (errors.length) throw new MapAuthoringError(errors);
      const childAdrMaterials = await packageNodeAdrFiles({
        model: canvas.model,
        baseDir: canvas.filePath ? dirname(canvas.filePath) : dirname(sourceFile),
        sourceRoot: effectiveSourceRoot,
        explicitSourceRoot: sourceRoot !== undefined,
        existingMaterials: null,
        observe: inputs?.observe,
      });
      if (!childAdrMaterials) return { bundle: child.bundle };
      const originalChild = await loadChainBundle(child.bundle);
      const childModel = applyReadingMaterialsToModel(originalChild.model, childAdrMaterials);
      const bundle = await saveChainBundle({
        model: childModel,
        chain: originalChild.chain,
        scenes: originalChild.scenes,
        provenance: originalChild.provenance,
        assets: new Map([...originalChild.assets, ...childAdrMaterials.assets]),
      });
      return { bundle };
    } catch (error) {
      throw attributeChildFailure(error, name);
    }
  };
  const hasNodeAdrSourcePaths = model.nodes.some(node =>
    Array.isArray(node.adrs) && node.adrs.some(adr => typeof adr?.sourcePath === 'string'));
  let effectiveSourceRoot;
  if (inlineMaterials || detailsFilesPath !== undefined || hasNodeAdrSourcePaths) {
    effectiveSourceRoot = sourceRoot !== undefined
      ? resolve(sourceRoot)
      : await inferSourceRootForFile(requestedSourcePath);
  }
  let materials = null;
  if (inlineMaterials) {
    materials = await readInlineMaterials(inlineMaterials, {
      baseDir: dirname(sourceFile),
      observe: inputs?.observe,
      sourceRoot: effectiveSourceRoot,
      model,
      deferCanvasBuilds: true,
    });
  } else if (detailsFilesPath !== undefined) {
    materials = await readDetailsFiles(detailsFilesPath, model, { deferCanvasBuilds: true });
  }
  materials = await packageNodeAdrFiles({
    model,
    baseDir: dirname(sourceFile),
    sourceRoot: effectiveSourceRoot,
    explicitSourceRoot: sourceRoot !== undefined,
    manifestAdrKeys,
    existingMaterials: materials,
    observe: inputs?.observe,
  });
  const topicSourcePrefix = await relativeTopicPrefix(dirname(sourceFile), effectiveSourceRoot);
  if (inputs && checkRecordedInputs) {
    const originals = Object.values(materials?.reading.files ?? {}).map(file => file.sourcePath).filter(Boolean);
    await checkRecordedInputs(inputs.paths(), originals, effectiveSourceRoot ?? sourceRoot);
  }
  const withReadingFiles = candidate => applyReadingMaterialsToModel(candidate, materials);
  const packagedModel = withReadingFiles(model);
  const originalMaterialDiagnostics = materials && effectiveSourceRoot
    ? await checkOriginalMaterials(materials.reading, effectiveSourceRoot, packagedModel)
    : [];
  const viewId = chain.rootViewId;
  const viewModel = projectedModel(packagedModel, chain.views.find(view => view.id === viewId));
  validateView?.(viewModel);
  const out = await prepareOutput(outputDir, detailsFilesPath !== undefined ? [sourceFile, resolve(detailsFilesPath)] : [sourceFile]);
  const citationChecks = await checkCitationRanges(
    [...(source.nodes ?? source.participants ?? []), ...(source.relations ?? source.messages ?? [])].flatMap(item => item.sources ?? []),
    citationBindings,
  );
  const stage = await createOutputStage(out);

  const readingName = `${source.id}.reading.png`;
  const pngName = `${source.id}.png`, bundleName = `${source.id}.locus-map.json`;
  let browser, imageBuffer, fit, viewerFit, published = false, publishing = false, checkRows = [];

  const publishFailure = async (error, existingChecks = []) => {
    if (published) return;
    await rm(resolve(stage, bundleName), { force: true });
    if (readingPng) await rm(resolve(stage, readingName), { force: true });
    const diagnostics = diagnosticsOf(error);
    if (!Array.isArray(error?.diagnostics)) {
      // Plain startup errors have no diagnostic list for the CLI to print.
      for (const warning of originalMaterialDiagnostics) {
        if (hasDiagnostic(sourceDiagnostics, warning.code, warning.ids, warning.path)) continue;
        diagnostics.push(warning);
        onDiagnostic(warning);
      }
    }
    const checks = [...(existingChecks.length ? existingChecks : checkRows)];
    for (const diagnostic of diagnostics) if (diagnostic.ids && !checks.some(row =>
      row.code === diagnostic.code
      && isDeepStrictEqual(row.ids, diagnostic.ids)
      && (row.path === undefined || diagnostic.path === undefined || row.path === diagnostic.path))) {
      checks.push(diagnosticCheck(diagnostic));
    }
    if (!checks.some(row => row.severity === 'error' && row.passed === false)) checks.push(failedCheck(diagnostics));
    if (imageBuffer) await writeFile(resolve(stage, pngName), imageBuffer);
    await writeFile(resolve(stage, 'check.json'), json({ ...diagramCheckReport({
      ...readingModeOptions,
      ...(imageBuffer && { png: browser.diagramMeasurements[viewId].png }),
      fit,
      viewerFit,
      status: 'failed',
      render: browser ? 'failed' : 'unavailable',
      checks,
      outputs: imageBuffer ? { png: pngName } : {},
      diagnostics: [...sourceDiagnostics, ...diagnostics],
      citationChecks,
      provenance: rootProvenance,
      ...(inspectorPolicy ? { inspectorPolicy } : {}),
    }), ...(selectedBrowser ? { browser: browserEvidence(selectedBrowser) } : {}) }));
    await publishOutput(stage, out, { last: 'check.json' });
    published = true;
  };

  try {
    if (emitSource) await writeFile(resolve(stage, 'source.map.json'), json(source));
    if (materials?.pendingCanvases.length) await materials.buildPendingCanvases(buildCanvas);
    browser = structuredClone(await buildInBrowser({
      model, chain, scene: authoredScene, sourceFormat: imported ? 'puml' : undefined, provenance: rootProvenance,
    }, pngFrame));
    const delivery = admitBuiltDelivery(browser, [viewId], { pngFrame });
    imageBuffer = delivery.imageBuffers[viewId];
    const officialBrowser = delivery.reportedOfficial && browserBuilder === runBrowserBuild && browserRestorer === runBrowserRestore;
    const row = browser.layoutDiagnostics.find(item => item.viewId === viewId);
    const evaluation = evaluateDiagramChecks({
      ...readingModeOptions,
      model: viewModel,
      mainPath: source.mainPath,
      scene: browser.scenes[viewId],
      browserMeasurement: browser.diagramMeasurements[viewId],
      layoutDiagnostics: row.diagnostics,
      officialBrowser,
      authoredNoteNodeIds,
      inspectorPolicy,
      topicSourcePrefix,
    });
    fit = evaluation.fit;
    viewerFit = evaluation.viewerFit;
    const legendDiagnostics = legendStyleDiagnostics(viewModel);
    evaluation.checks.push(...legendDiagnostics.map(diagnosticCheck));
    evaluation.checks.push(...originalMaterialDiagnostics.map(diagnosticCheck));
    const unexpectedLayout = row.diagnostics.filter(item => item.code !== 'LABEL_NO_SLOT' && item.severity !== 'warning');
    evaluation.checks.push({
      code: 'LAYOUT_DIAGNOSTICS', severity: 'error', passed: unexpectedLayout.length === 0,
      ids: unexpectedLayout.map(item => item.path), value: unexpectedLayout.length, limit: 0,
    });
    evaluation.passed = evaluation.checks.filter(item => item.severity === 'error').every(item => item.passed);
    checkRows = evaluation.checks;
    if (!evaluation.passed) {
      throw new MapAuthoringError([
        { code: 'DIAGRAM_CHECK_FAILED', path: '/check', message: 'Reader-facing diagram checks failed.' },
        ...evaluation.checks.filter(item => item.severity === 'error' && !item.passed).map(item => ({
          code: item.code, path: item.path ?? `/check/${item.code}`, ids: item.ids, severity: item.severity,
          message: item.message ?? `Reader-facing check ${item.code} failed for ${item.ids.length ? item.ids.join(', ') : 'the diagram'}: ${JSON.stringify(item.value)} (limit ${JSON.stringify(item.limit)}).`,
        })),
      ]);
    }

    const postCheckDiagnostics = [
      ...legendDiagnostics,
      ...mainPathMissing(evaluation.checks),
      ...routeDetours(evaluation.checks),
      ...presentationWarnings(evaluation.checks),
      ...overviewFitWarnings(evaluation.checks),
      ...inspectorPolicyWarnings(evaluation.checks),
      ...originalMaterialDiagnostics,
    ];

    if (materials) {
      const original = await loadChainBundle(browser.bundle);
      if (!isDeepStrictEqual(original.model, model)) throw new MapAuthoringError([{
        code: 'BUNDLE_READBACK_CHANGED', path: '/model', message: 'The built model differs from the source.',
      }]);
      model = withReadingFiles(model);
      browser.bundle = await saveChainBundle({
        model, chain: original.chain, scenes: original.scenes, provenance: original.provenance,
        assets: new Map([...original.assets, ...materials.assets]),
        ...(materials.canvases.size && { canvases: materials.canvases }),
      });
    }
    const stagedBundlePath = resolve(stage, bundleName);
    await writeFile(stagedBundlePath, `${browser.bundle}\n`);
    const savedBundle = await readFile(stagedBundlePath, 'utf8');
    const loaded = await loadChainBundle(savedBundle);
    if (officialBrowser && !isDeepStrictEqual(loaded.provenance, rootProvenance)) {
      throw new MapAuthoringError([{ code: 'PROVENANCE_MISMATCH', path: '/manifest/provenance',
        message: 'The saved document must identify the same tools as the rendered build.' }]);
    }
    if (!isDeepStrictEqual({ model: loaded.model, chain: withoutProtectedGeometry(loaded.chain) },
      { model, chain: withoutProtectedGeometry(chain) })) throw new MapAuthoringError([{
      code: 'BUNDLE_READBACK_CHANGED', path: '/bundle', message: 'Bundle readback changed the compiled model or chain.',
    }]);
    const restored = structuredClone(await browserRestorer({
      projectRoot,
      bundle: savedBundle,
      browser: selectedBrowser,
      chromiumPath,
      viewport,
      timeoutMs,
    }));
    admitRestoredDelivery(restored, [viewId], viewport);
    const comparison = compareBuiltScenes(model, chain, browser.scenes, restored.scenes, { boundary: 'official-restore' });
    if (!comparison.matches) throw new MapAuthoringError([{
      code: 'BROWSER_RESTORE_CHANGED', path: '/browser/restore', message: JSON.stringify(comparison.views.filter(item => !item.matches)),
    }]);

    // Defer warning emission until post-check restore succeeds so failures report each warning once via catch.
    for (const diagnostic of postCheckDiagnostics) {
      sourceDiagnostics.push(diagnostic);
      onDiagnostic(diagnostic);
    }

    evaluation.checks.push(
      { code: 'SEMANTIC_ADMISSION', severity: 'error', passed: true, ids: [viewId], value: true, limit: true },
      { code: 'BUNDLE_READBACK', severity: 'error', passed: true, ids: [viewId], value: true, limit: true },
      { code: 'OFFICIAL_RESTORE', severity: 'error', passed: true, ids: [viewId], value: true, limit: true },
    );
    await writeFile(resolve(stage, pngName), imageBuffer);
    if (readingPng) await writeFile(resolve(stage, readingName), imageBuffer);
    await writeFile(resolve(stage, 'check.json'), json({ ...diagramCheckReport({
      ...readingModeOptions,
      png: browser.diagramMeasurements[viewId].png,
      status: 'draft',
      render: 'passed',
      fit,
      viewerFit,
      checks: evaluation.checks,
      outputs: { bundle: bundleName, png: pngName, ...(readingPng && { readingPng: readingName }), ...(emitSource ? { source: 'source.map.json' } : {}) },
      diagnostics: sourceDiagnostics,
      citationChecks,
      provenance: rootProvenance,
      ...(inspectorPolicy ? { inspectorPolicy } : {}),
    }), ...(selectedBrowser ? { browser: browserEvidence(selectedBrowser) } : {}) }));
    await inputs?.verify();
    publishing = true;
    await publishVerified(stage, out, { last: 'check.json', bundleName, ...(inputs && { checkInputs: inputs.verify }) });
    published = true;
    return {
      outputDir: out,
      bundlePath: resolve(out, bundleName),
      pngPath: resolve(out, pngName),
      ...(readingPng && { readingPngPath: resolve(out, readingName) }),
      checkPath: resolve(out, 'check.json'),
      ...(emitSource ? { sourcePath: resolve(out, 'source.map.json') } : {}),
      status: 'draft',
      claims: 'unverified',
      render: 'passed',
      ...(selectedBrowser ? { browser: browserEvidence(selectedBrowser) } : {}),
      diagnostics: sourceDiagnostics,
      citationChecks,
    };
  } catch (error) {
    // Once at the final boundary: routing attempts may each fail, but the missing path is one fact.
    const missing = mainPathMissing(checkRows);
    if (!published && missing.length && Array.isArray(error?.diagnostics)
      && !hasDiagnostic(sourceDiagnostics, 'MAIN_PATH_MISSING')
      && !hasDiagnostic(error.diagnostics, 'MAIN_PATH_MISSING')) error.diagnostics.push(...missing);
    for (const warning of [...routeDetours(checkRows), ...presentationWarnings(checkRows), ...overviewFitWarnings(checkRows), ...inspectorPolicyWarnings(checkRows), ...originalMaterialDiagnostics]) {
      if (!published && Array.isArray(error?.diagnostics)
        && !hasDiagnostic(sourceDiagnostics, warning.code, warning.ids, warning.path)
        && !hasDiagnostic(error.diagnostics, warning.code, warning.ids, warning.path)) {
        error.diagnostics.push(warning);
      }
    }
    if (!publishing && !published) await publishFailure(error);
    throw error;
  } finally {
    if (!published) await rm(stage, { recursive: true, force: true });
  }
}
