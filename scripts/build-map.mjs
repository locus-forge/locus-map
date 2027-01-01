#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkInstalledDraw } from '../src/authoring/runtimeIdentity.mjs';

const HELP = `Usage:
  locus-map build --source .locus-map/<topic>/<topic>.mjs [--source-root DIR] [--overview] [--single-screen] [--multi-screen] [--reading-png] [--citation-bindings FILE] [--out-dir NEW-DIRECTORY] [--chromium PATH] [--timeout-ms N]
  locus-map build --tasks-dir DIR [--root DIR] [--map map.mjs] [--include-archived] [--out-dir NEW-DIRECTORY] [--chromium PATH] [--timeout-ms N]
  node scripts/build-map.mjs --source diagram.map.json [--overview] [--single-screen] [--multi-screen] [--reading-png] [--citation-bindings FILE] [--details-files FILE] --out-dir NEW-DIRECTORY [--chromium PATH] [--timeout-ms N]
  node scripts/build-map.mjs --source diagram.puml [--overview] [--single-screen] [--multi-screen] [--reading-png] [--citation-bindings FILE] [--details-files FILE] --out-dir NEW-DIRECTORY [--chromium PATH] [--timeout-ms N]
  node scripts/build-map.mjs --single-diagram --author map.mjs --research accepted-packet.json --source-bindings bindings.json --out-dir NEW-DIRECTORY [--previous-document /absolute/previous.locus-map.json] [--chromium PATH] [--timeout-ms N]

--record-for LIBRARY-DOCUMENT records the declared inputs of a successful ordinary build for its local project viewer.
The packet-free --source path accepts native namesake <topic>/<topic>.mjs modules (with inline materials), schema-v1 JSON, or the documented C4-PlantUML subset.
By default --source checks detail/process maps at 100% zoom (ADR-008). Library overview entry/parent pages (main/main.mjs and locus-map.toml entry/parent targets), sources declaring overview: true, and --overview builds also require Fit readability in a 1280x800 desktop Viewer with Contents open (996x718 canvas) while keeping the 1:1 scene PNG.
The PNG follows the scene at 100% unless raster limits require a smaller preview.
Add --reading-png with --out-dir to require 100% and retain a matching <id>.reading.png.
Use --single-screen to require readability at 1600x1000 Fit in a fixed slide PNG. Use --multi-screen (or overview: false in the source) to explicitly select 100%-scale scrollable reading for an intentionally large index or detail map.
Native <topic>/<topic>.mjs builds publish <topic>/<topic>.locus-map.json beside the source while protecting manual Viewer Save edits (retaining a candidate instead of overwriting); --out-dir is optional for namesake .mjs topics.
PlantUML input and .puml attachments require PlantUML support (check locus-map doctor).
Import never evaluates includes and writes source.map.json beside the result.
Task-source mode builds the selected trusted project module and publishes its verified sibling .locus-map.json.
Supply --out-dir outside the task directory to retain the generated source, PNG and checks.
Source, task-source and research modes are exclusive. All accept --style default|handwritten. Omission follows the Draw project/user preference. For handwritten cards use --handwritten-card-fill solid|hachure.
Chrome, Chromium or Edge is discovered on macOS/Linux. Optional --chromium PATH takes precedence over CHROMIUM_PATH.
Overrides must name executable files (relative paths start at the current directory); an invalid override is not replaced.
The build never downloads a browser. check.json/build.json and API/stdout include its source, product, version and portable location.
Result file paths in stdout JSON (outputDir, bundlePath, pngPath, checkPath, sourcePath and similar) are relative to the
current working directory; API paths are absolute. Pass an absolute path, e.g. "$PWD/<bundlePath>", to open-map --document
and --previous-document. Import diagnostics may still carry the absolute source path.
The separate research Pi workflow still requires chromiumPath.
Native .mjs sources declare materials inline on nodes, relations, or top-level materials (with automatic sourcePath relative to --source-root or the enclosing repository above .locus-map/).
Open an original in your preferred editor by starting the viewer with --source-root DIR.
--citation-bindings is only for --source: exact citation keys map to local source scopes.
API/stdout and check.json include citationChecks; omitted bindings are unbound. Valid ranges never verify meaning.
The ordinary path uses --single-diagram: exactly one view without links is checked before the author and geometry run.
Without the flag the low-level multi-view API is kept. The .mjs file is trusted local code; the result directory must be new.
The semantic check and R7 run before --begin-build and placement. The official Chromium builds the scene without disabling the sandbox;
measurement, save, and official restore of exactly the built scene are checked (receipt3, saved-vs-built.json).
When the accepted packet requests static-images, the PNG is exported from a separate verified reading-guide snapshot;
the bundle and interactive scene remain unchanged.
With --previous-document the previous snapshot and a meaning/presentation comparison are also saved. Geometry is not carried over,
the previous file is not replaced. Keep the stdout/stderr of each attempt. On failure only its own staging and the
incomplete publication are cleaned up; existing directories of others are kept.
Besides the result directory, each browser run writes only its own temporary directory (Chromium profile, Vite cache,
local fonts and layout assets) and removes it. The build needs loopback and Chromium, not the internet.`

function formatDiagnostic(item) {
  return item.sourcePath === undefined ? '  ' + item.code + ' ' + item.path + ': ' + item.message
    : item.sourcePath + ':' + item.line + ':' + item.column + ' ' + item.code + ': ' + item.message;
}

function printResult(result) {
  const output = { ...result };
  for (const key of ['outputDir', 'bundlePath', 'publishedBundlePath', 'currentBundlePath', 'candidateBundlePath', 'pngPath', 'readingPngPath', 'checkPath', 'sourcePath', 'comparisonPath', 'previousSnapshotPath']) {
    if (output[key] !== undefined) output[key] = relative(process.cwd(), output[key]).split(sep).join('/') || '.';
  }
  console.log(JSON.stringify(output, null, 2));
}

async function main() {
  const { values } = parseArgs({ options: {
    'record-for': { type: 'string' }, 'tasks-dir': { type: 'string' }, root: { type: 'string' }, map: { type: 'string' }, 'include-archived': { type: 'boolean' },
    'source-root': { type: 'string' },
    style: { type: 'string' }, 'handwritten-card-fill': { type: 'string' }, source: { type: 'string' }, overview: { type: 'boolean' }, 'single-screen': { type: 'boolean' }, 'multi-screen': { type: 'boolean' }, 'reading-png': { type: 'boolean' }, author: { type: 'string' }, research: { type: 'string' }, 'source-bindings': { type: 'string' }, 'citation-bindings': { type: 'string' }, 'details-files': { type: 'string' }, 'out-dir': { type: 'string' },
    'previous-document': { type: 'string' }, 'single-diagram': { type: 'boolean' }, chromium: { type: 'string' }, 'timeout-ms': { type: 'string' }, help: { type: 'boolean' },
  } });
  if (values.help) { console.log(HELP); return 0; }
  const installation = await checkInstalledDraw(fileURLToPath(new URL('../', import.meta.url)), {
    localDraw: process.env.LOCUS_MAP_LOCAL_DRAW === '1',
  });
  const installed = installation.installedRevision ?? installation.installedVersion;
  console.error(`build-map: ${installation.claimLevel}: ${installation.status}; declared ${installation.declaredRevision ?? installation.declaredVersion}${installed ? `; installed ${installed}` : ''}.`);
  const [{ buildMap }, { buildDiagram }, { readCitationBindings }] = await Promise.all([
    import('../src/authoring/buildMap.mjs'), import('../src/authoring/buildDiagram.mjs'), import('../src/authoring/citationChecks.mjs'),
  ]);
  const { resolveBuildStyle } = await import('@locus-forge/locus-draw/settings');
  const style = await resolveBuildStyle(values.style);
  const handwrittenCardFill = values['handwritten-card-fill'];
  if (handwrittenCardFill !== undefined && (style !== 'handwritten' || !['solid', 'hachure'].includes(handwrittenCardFill))) {
    throw Object.assign(new Error('--handwritten-card-fill requires handwritten style and solid or hachure.'), { code: 'INVALID_INVOCATION' });
  }
  const sourceMode = values.source !== undefined;
  const taskMode = values['tasks-dir'] !== undefined;
  if (taskMode && ['record-for', 'source', 'source-root', 'overview', 'single-screen', 'multi-screen', 'reading-png', 'author', 'research', 'source-bindings', 'details-files', 'citation-bindings', 'previous-document', 'single-diagram'].some(key => values[key] !== undefined)) {
    throw Object.assign(new Error('--tasks-dir cannot be combined with source or research options.'), { code: 'INVALID_INVOCATION' });
  }
  if (!taskMode && ['root', 'map', 'include-archived'].some(key => values[key] !== undefined)) {
    throw Object.assign(new Error('--root, --map and --include-archived require --tasks-dir.'), { code: 'INVALID_INVOCATION' });
  }
  const timeoutMs = values['timeout-ms'] === undefined ? (sourceMode || taskMode ? 90000 : 20000) : Number(values['timeout-ms']);
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 300000) throw Object.assign(new Error('--timeout-ms must be an integer from 1000 to 300000.'), { code: 'INVALID_INVOCATION' });
  const diagramOptions = { style, handwrittenCardFill, outputDir: values['out-dir'], chromiumPath: values.chromium, chromiumSource: 'flag', timeoutMs };
  const diagnostics = { onDiagnostic: item => console.error(formatDiagnostic(item)) };
  if (taskMode) {
    const { buildTaskDocument } = await import('./lib/task-map-build.mjs');
    printResult(await buildTaskDocument({ ...diagramOptions, root: values.root, tasksDir: values['tasks-dir'],
      map: values.map, includeArchived: values['include-archived'] }, diagnostics));
    return 0;
  }
  if (!sourceMode && values['details-files'] !== undefined) throw Object.assign(new Error('--details-files requires --source.'), { code: 'INVALID_INVOCATION' });
  if (!sourceMode && values['source-root'] !== undefined) throw Object.assign(new Error('--source-root requires --source.'), { code: 'INVALID_INVOCATION' });
  if (!sourceMode && values.overview) throw Object.assign(new Error('--overview requires --source.'), { code: 'INVALID_INVOCATION' });
  if (!sourceMode && values['single-screen']) throw Object.assign(new Error('--single-screen requires --source.'), { code: 'INVALID_INVOCATION' });
  if (!sourceMode && values['multi-screen']) throw Object.assign(new Error('--multi-screen requires --source.'), { code: 'INVALID_INVOCATION' });
  if (values['single-screen'] && values['multi-screen']) throw Object.assign(new Error('--single-screen cannot be combined with --multi-screen.'), { code: 'INVALID_INVOCATION' });
  if (values.overview && (values['single-screen'] || values['multi-screen'])) {
    throw Object.assign(new Error('--overview cannot be combined with --single-screen or --multi-screen.'), { code: 'INVALID_INVOCATION' });
  }
  if (values['reading-png'] && (!sourceMode || !values['out-dir'] || values['single-screen'])) {
    throw Object.assign(new Error('--reading-png requires interactive --source and an explicit --out-dir.'), { code: 'INVALID_INVOCATION' });
  }
  if (!sourceMode && values['citation-bindings'] !== undefined) throw Object.assign(new Error('--citation-bindings requires --source.'), { code: 'INVALID_INVOCATION' });
  if (sourceMode && [values.author, values.research, values['source-bindings'], values['previous-document']].some(value => value !== undefined)) {
    throw Object.assign(new Error('--source is exclusive with --author, --research, --source-bindings, and --previous-document.'), { code: 'INVALID_INVOCATION' });
  }
  if (sourceMode && values['single-diagram']) throw Object.assign(new Error('--single-diagram belongs to the research route and cannot be combined with --source.'), { code: 'INVALID_INVOCATION' });
  const { buildTopicModule, isNamesakeMjsTopic } = await import('./lib/topic-map-build.mjs');
  const nativeTopicMjs = sourceMode && isNamesakeMjsTopic(values.source);
  if (!values['out-dir'] && !nativeTopicMjs) throw Object.assign(new Error('--out-dir is required.'), { code: 'INVALID_INVOCATION' });
  if (values['record-for'] !== undefined && !values['out-dir']) {
    throw Object.assign(new Error('--out-dir is required with --record-for.'), { code: 'INVALID_INVOCATION' });
  }
  if (!sourceMode && (!values.author || !values.research || !values['source-bindings'])) throw Object.assign(new Error('--author, --research, --source-bindings, and --out-dir are required.'), { code: 'INVALID_INVOCATION' });
  let recordBuild;
  if (values['record-for'] !== undefined) {
    const { prepareBuildInputRecord } = await import('./lib/project-map-inputs.mjs');
    recordBuild = await prepareBuildInputRecord({
      cwd: process.cwd(),
      document: values['record-for'],
      options: values,
    });
    diagnostics.checkRecordedInputs = recordBuild.checkInputs;
  }
  const citationBindings = values['citation-bindings'] === undefined ? undefined : await readCitationBindings(values['citation-bindings']);
  let inspectorPolicy;
  if (sourceMode) {
    const { resolveInspectorSettingsForSource, toPortableInspectorPolicy } = await import('./lib/map-settings.mjs');
    inspectorPolicy = toPortableInspectorPolicy(await resolveInspectorSettingsForSource(values.source));
  }
  const sourceOptions = {
    ...diagramOptions,
    ...(values.overview ? { overview: true } : {}),
    ...(values['single-screen'] ? { singleScreen: true } : {}),
    ...(values['multi-screen'] ? { multiScreen: true } : {}),
    ...(values['reading-png'] ? { readingPng: true } : {}),
    sourcePath: values.source,
    sourceRoot: values['source-root'],
    detailsFilesPath: values['details-files'],
    citationBindings,
    ...(inspectorPolicy ? { inspectorPolicy } : {}),
  };
  const result = nativeTopicMjs
    ? await buildTopicModule(sourceOptions, diagnostics)
    : sourceMode
      ? await buildDiagram(sourceOptions, diagnostics)
      : await buildMap({
        authorPath: values.author, style, handwrittenCardFill, researchPath: values.research, bindingsPath: values['source-bindings'],
        outputDir: values['out-dir'], previousDocumentPath: values['previous-document'], singleDiagram: values['single-diagram'] ?? false,
        chromiumPath: values.chromium, chromiumSource: 'flag', timeoutMs,
      });
  if (recordBuild) {
    try { await recordBuild(result.bundlePath); }
    catch (error) { throw new Error('The build produced a candidate at ' + result.bundlePath + ', but its input record was not updated: ' + error.message); }
  }
  printResult(result);
  return 0;
}

try { process.exitCode = await main(); }
catch (error) {
  console.error(`build-map: ${error.code ?? 'BUILD_FAILED'}${error.outcome ? ' (' + error.outcome + ')' : ''}: ${error.message}`);
  for (const warning of error.cleanupWarnings ?? []) console.error(warning);
  for (const item of error.diagnostics ?? []) {
    if (item.path !== '/runtimeIdentity' || item.message !== error.message) console.error(formatDiagnostic(item));
  }
  process.exitCode = 2;
}
