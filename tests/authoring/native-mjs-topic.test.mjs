import assert from 'node:assert/strict';
import fs, { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { buildDiagram } from '../../src/authoring/buildDiagram.mjs';
import { compileDiagramSource } from '../../src/authoring/diagramSource.js';
import { MapAuthoringError } from '../../src/authoring/mapAuthoring.js';
import { extractInlineMaterials, inferSourceRootForFile, readInlineMaterials } from '../../src/authoring/readDetailsFiles.mjs';
import { readingLimits } from '../../src/contract/readingMaterials.js';
import { runMjsDiagramSource } from '../../src/authoring/canvasSource.mjs';
import { buildTopicModule, isNamesakeMjsTopic } from '../../scripts/lib/topic-map-build.mjs';
import { startMapViewer } from '../../scripts/lib/map-viewer-server.mjs';
import { projectView } from '../../src/adapter/chain.js';
import { createChainBundle, loadChainBundle, saveChainBundle } from '../../src/bundle/chain.js';
import { openLocalDocument } from '../../src/bundle/localDocument.mjs';
import { createProjectClient } from '../../src/bundle/projectClient.js';
import { localFileVersion } from '../../src/freshness/local.js';
import { sceneFor } from '../adapter/helpers.js';
import { installSuiteStateDir } from '../helpers/local-state.mjs';

await installSuiteStateDir();

/** Deterministic browser-free build stand-in that runs real .mjs execution, inline materials packing, and bundle serialization. */
async function deterministicTopicBuild({ sourcePath, sourceRoot, outputDir, detailsFilesPath }, { publishVerified }) {
  if (detailsFilesPath !== undefined) {
    throw Object.assign(new Error('Native .mjs topic sources declare materials inline instead of using --details-files.'), { code: 'INVALID_INVOCATION' });
  }
  const bytes = await readFile(sourcePath);
  const { source, materials: inlineMaterials } = await runMjsDiagramSource({
    filePath: sourcePath,
    bytes,
    extractMaterials: extractInlineMaterials,
  });
  let { model, chain } = compileDiagramSource(source);
  const effectiveSourceRoot = sourceRoot ?? await inferSourceRootForFile(sourcePath);
  let packed;
  if (inlineMaterials) {
    packed = await readInlineMaterials(inlineMaterials, {
      baseDir: join(sourcePath, '..'),
      sourceRoot: effectiveSourceRoot,
      model,
    });
    model = { ...model, assets: { ...model.assets, ...packed.metadata }, reading: packed.reading };
  }
  const viewId = chain.rootViewId;
  const scene = sceneFor(projectView(model, chain, viewId));
  const bundleText = await saveChainBundle({
    model,
    chain,
    scenes: { [viewId]: scene },
    assets: packed?.assets ?? new Map(),
    ...(packed?.canvases?.size ? { canvases: packed.canvases } : {}),
  });
  const stageDir = await mkdtemp(join(tmpdir(), 'native-mjs-stage-'));
  const bundleName = `${source.id}.locus-map.json`;
  await writeFile(join(stageDir, bundleName), `${bundleText}\n`);
  await writeFile(join(stageDir, 'check.json'), JSON.stringify({ status: 'draft', render: 'passed' }) + '\n');
  try {
    await publishVerified(stageDir, outputDir, { last: 'check.json', bundleName });
  } finally {
    await rm(stageDir, { recursive: true, force: true });
  }
  return {
    outputDir,
    bundlePath: join(outputDir, bundleName),
    status: 'draft',
    claims: 'unverified',
    render: 'passed',
    diagnostics: [],
    citationChecks: [],
  };
}

test('viewer builds keep the inspected bytes and refuse late edits or a changed source', async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'viewer-create-only-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const topic = join(root, 'billing');
  await mkdir(topic);
  const sourcePath = join(topic, 'billing.mjs');
  const output = join(topic, 'billing.locus-map.json');
  const source = 'export default { title: "Initial" };';
  await writeFile(sourcePath, source);
  const unbuilt = {
    version: await localFileVersion(root, 'billing/billing.mjs'),
    library: { path: root, name: 'Demo', folder: 'maps' },
    check: async () => {},
  };
  for (const changed of [output, sourcePath]) {
    await assert.rejects(buildTopicModule({ sourcePath, unbuilt }, {
      async build({ outputDir }, { publishVerified, admittedSource }) {
        assert.equal(admittedSource.toString(), source);
        const stage = await mkdtemp(join(root, 'stage-'));
        await writeFile(join(stage, 'verified'), 'builder output');
        await writeFile(changed, 'new edits');
        await publishVerified(stage, outputDir, { bundleName: 'verified' });
      },
    }), { code: 'DOCUMENT_CHANGED' });
    assert.equal(await readFile(changed, 'utf8'), 'new edits');
    await assert.rejects(readFile(join(topic, '.billing.locus-map.json.generated')), { code: 'ENOENT' });
    if (changed === output) await rm(output);
  }
  await assert.rejects(readFile(output), { code: 'ENOENT' });
});

test('source edits at the install boundary preserve the installed file and report an uncertain build', async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'viewer-build-confirm-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const topic = join(root, 'ledger');
  await mkdir(topic);
  const sourcePath = join(topic, 'ledger.mjs');
  const output = join(topic, 'ledger.locus-map.json');
  await writeFile(sourcePath, 'export default {};');
  const unbuilt = {
    version: await localFileVersion(root, 'ledger/ledger.mjs'),
    library: { path: root, name: 'Demo', folder: 'maps' },
    check: async () => {},
  };
  const link = fs.link;
  const remove = fs.rm;
  let scratchOutput, cleanupDenied = false;
  t.mock.method(fs, 'link', async (from, to) => {
    await link(from, to);
    if (to === output) await writeFile(sourcePath, 'new edits');
  });
  t.mock.method(fs, 'rm', async (target, options) => {
    if (target !== scratchOutput) return remove(target, options);
    cleanupDenied = true;
    throw Object.assign(new Error('cleanup denied'), { code: 'EACCES' });
  });
  syncBuiltinESMExports();
  try {
    await assert.rejects(buildTopicModule({ sourcePath, unbuilt }, {
      async build({ outputDir }, { publishVerified }) {
        scratchOutput = outputDir;
        const stage = await mkdtemp(join(root, 'stage-'));
        await writeFile(join(stage, 'verified'), 'builder output');
        await publishVerified(stage, outputDir, { bundleName: 'verified' });
      },
    }), { code: 'BUILD_UNCONFIRMED', outcome: 'unknown', message: /Refresh the library/ });
    assert.ok(cleanupDenied);
  } finally {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  }
  assert.equal(await readFile(sourcePath, 'utf8'), 'new edits');
  assert.equal(await readFile(output, 'utf8'), 'builder output');
  await assert.rejects(readFile(join(topic, '.ledger.locus-map.json.locus-map.lock')), { code: 'ENOENT' });
});

test('native <topic>/<topic>.mjs builds inline materials with auto sourcePath, serves single-port HTML, and protects Viewer Save edits', async t => {
  const repo = await realpath(await mkdtemp(join(tmpdir(), 'locus-native-mjs-')));
  t.after(() => rm(repo, { recursive: true, force: true }));
  const distDir = join(repo, 'dist');
  await mkdir(distDir);
  await writeFile(join(distDir, 'index.html'), '<!doctype html><title>Viewer</title>');

  const topicDir = join(repo, '.locus-map', 'prediction-strategy');
  await mkdir(join(topicDir, 'source'), { recursive: true });
  await mkdir(join(topicDir, 'materials'), { recursive: true });

  await writeFile(join(topicDir, 'source', 'labels.mjs'), 'export const PLAN_LABEL = "H1 Strategy Plan";\n');
  const htmlReport = '<!doctype html><title>H1 Exec</title><main><h1>Plan H1</h1><p>Executive breakdown.</p></main>';
  const rawHtml = '<!doctype html><title>Raw HTML</title><p>Large original</p>';
  await writeFile(join(topicDir, 'materials', 'plan-h1-exec-5d.html'), htmlReport);
  await writeFile(join(topicDir, 'materials', 'raw-original.html'), rawHtml);
  await writeFile(join(topicDir, 'materials', 'notes.md'), '# Protocol\n\nCheck variance.\n');

  const mjsPath = join(topicDir, 'prediction-strategy.mjs');
  const writeTopicMjs = (execLabel = 'Execution') => writeFile(mjsPath, `
import { PLAN_LABEL } from './source/labels.mjs';

export default {
  schemaVersion: 1,
  id: 'prediction-strategy',
  title: 'Prediction Strategy',
  profile: 'editorial-v5',
  layout: { mode: 'auto' },
  nodes: [
    { id: 'plan', label: PLAN_LABEL, kind: 'component', materials: ['materials/plan-h1-exec-5d.html', 'materials/notes.md'] },
    { id: 'exec', label: ${JSON.stringify(execLabel)}, kind: 'component' },
  ],
  relations: [
    { id: 'feeds', from: 'plan', to: 'exec', label: 'drives', materials: [{ original: 'materials/raw-original.html' }] },
  ],
};
`);
  await writeTopicMjs();
  assert.equal(isNamesakeMjsTopic(mjsPath), true);
  assert.equal(isNamesakeMjsTopic(join(topicDir, 'other.mjs')), false);

  // 1. First build publishes <topic>/<topic>.locus-map.json beside <topic>.mjs and forwards reading-mode options.
  let forwardedSingleScreen;
  const first = await buildTopicModule({ sourcePath: mjsPath, singleScreen: true }, {
    build: (args, deps) => {
      forwardedSingleScreen = args.singleScreen;
      return deterministicTopicBuild(args, deps);
    },
  });
  assert.equal(forwardedSingleScreen, true);
  const dest = join(topicDir, 'prediction-strategy.locus-map.json');
  assert.equal(first.publication, 'published');
  assert.equal(first.publishedBundlePath, dest);
  assert.equal(first.bundlePath, dest);

  const loaded = await loadChainBundle(await readFile(dest, 'utf8'));
  const filesByName = Object.values(loaded.model.reading.files);
  const reportEntry = filesByName.find(f => f.kind === 'report');
  const mdEntry = filesByName.find(f => f.kind === 'markdown');
  const origEntry = filesByName.find(f => f.kind === 'original');
  assert.equal(reportEntry.sourcePath, '.locus-map/prediction-strategy/materials/plan-h1-exec-5d.html');
  assert.equal(mdEntry.sourcePath, '.locus-map/prediction-strategy/materials/notes.md');
  assert.equal(origEntry.sourcePath, '.locus-map/prediction-strategy/materials/raw-original.html');

  // Verify the built map serves its inline HTML materials on the single viewer port with readable /html/ URLs.
  const viewer = await startMapViewer({ libraryRoot: repo, sourceRoot: repo, distDir, readOnly: true });
  t.after(() => viewer.close({ force: true }));
  const viewerUrl = new URL(viewer.url);
  assert.equal(viewer.htmlPort, Number(viewerUrl.port));
  const client = createProjectClient({ url: viewer.url });
  const catalog = await client.readCatalog();
  const mapId = 'prediction-strategy/prediction-strategy.locus-map.json';
  const row = catalog.documents.find(doc => doc.id === mapId);
  assert.equal(row.status, 'available');
  assert.equal(row.sourcePath, 'prediction-strategy/prediction-strategy.mjs');

  const docPacket = await client.document(mapId).read();
  const reportId = Object.entries(loaded.model.reading.files).find(([, f]) => f.kind === 'report')[0];
  const origId = Object.entries(loaded.model.reading.files).find(([, f]) => f.kind === 'original')[0];
  const reportHref = docPacket.originalHtmlUrls[`file:${reportId}`];
  const origHref = docPacket.originalHtmlUrls[`file:${origId}`];
  const reportFrameHref = docPacket.originalHtmlFrameUrls[`file:${reportId}`];
  const origFrameHref = docPacket.originalHtmlFrameUrls[`file:${origId}`];
  assert.ok(reportHref.startsWith('/html/'));
  assert.ok(origHref.startsWith('/html/'));
  assert.ok(reportFrameHref.startsWith('/html-frame/'));
  assert.ok(origFrameHref.startsWith('/html-frame/'));
  const reportUrl = new URL(reportHref, viewerUrl.origin);
  const reportFrameUrl = new URL(reportFrameHref, viewerUrl.origin);
  const origFrameUrl = new URL(origFrameHref, viewerUrl.origin);
  assert.equal(reportUrl.pathname, `/html/${repo.split('/').at(-1).toLowerCase().replace(/[^a-z0-9_-]+/g, '-')}/.locus-map/prediction-strategy/materials/plan-h1-exec-5d.html`);
  const frameHeaders = { 'Sec-Fetch-Dest': 'iframe', 'Sec-Fetch-Site': 'same-origin' };
  assert.ok((await (await fetch(reportUrl)).text()).includes(`src="${reportFrameHref}"`));
  assert.equal(await (await fetch(reportFrameUrl, { headers: frameHeaders })).text(), htmlReport);
  assert.equal(await (await fetch(origFrameUrl, { headers: frameHeaders })).text(), rawHtml);

  // 2. Second rebuild (no manual Viewer Save) updates <topic>/<topic>.locus-map.json cleanly and forwards legacy multiScreen.
  await writeTopicMjs('Execution v2');
  let forwardedMultiScreen;
  const second = await buildTopicModule({ sourcePath: mjsPath, multiScreen: true }, {
    build: (args, deps) => {
      forwardedMultiScreen = args.multiScreen;
      return deterministicTopicBuild(args, deps);
    },
  });
  assert.equal(forwardedMultiScreen, true);
  assert.equal(second.publication, 'published');
  assert.equal((await loadChainBundle(await readFile(dest, 'utf8'))).model.nodes.find(n => n.id === 'exec').label, 'Execution v2');

  // 3. Simulate a manual Viewer Save (cosmetic presentation edit) — subsequent rebuild must NOT overwrite it!
  const writer = await openLocalDocument({ filePath: dest });
  try {
    const openState = await writer.read();
    const editedBundle = structuredClone(openState.bundle);
    const viewId = editedBundle.chain.rootViewId;
    const rect = editedBundle.scenes[viewId].elements.find(el => el.type === 'rectangle');
    rect.backgroundColor = '#ffeecc';
    const savedText = await saveChainBundle({
      model: editedBundle.model,
      chain: editedBundle.chain,
      scenes: editedBundle.scenes,
      assets: new Map(Object.entries(editedBundle.assets ?? {}).map(([k, v]) => [k, Buffer.from(v, 'base64')])),
    });
    await writer.save({ revision: openState.revision, text: savedText });
  } finally {
    await writer.close();
  }
  const manuallySaved = await readFile(dest, 'utf8');

  await writeTopicMjs('Execution v3');
  const third = await buildTopicModule({ sourcePath: mjsPath }, { build: deterministicTopicBuild });
  assert.equal(third.publication, 'candidate');
  assert.equal(third.currentBundlePath, dest);
  assert.ok(third.candidateBundlePath.startsWith(join(topicDir, 'artifacts')));
  assert.equal(await readFile(dest, 'utf8'), manuallySaved, 'Viewer Save edits must never be overwritten');
  assert.equal((await loadChainBundle(await readFile(third.candidateBundlePath, 'utf8'))).model.nodes.find(n => n.id === 'exec').label, 'Execution v3');

  // 4. Even an identical subsequent rebuild still preserves the manually edited file.
  const fourth = await buildTopicModule({ sourcePath: mjsPath }, { build: deterministicTopicBuild });
  assert.equal(fourth.publication, 'candidate');
  assert.equal(await readFile(dest, 'utf8'), manuallySaved);
  assert.deepEqual((await fs.readdir(topicDir)).filter(name => name.endsWith('.generated')), []);

  // 5. buildDiagram refuses --details-files when --source is a native .mjs module.
  await assert.rejects(
    buildDiagram({ sourcePath: mjsPath, outputDir: join(repo, 'out-rejected'), detailsFilesPath: join(topicDir, 'materials.json') }),
    error => error.diagnostics?.some(d => d.code === 'INVALID_INVOCATION'),
  );
});

test('runMjsDiagramSource supports export const materials and CLI stdout mode', async t => {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'locus-mjs-modes-')));
  t.after(() => rm(dir, { recursive: true, force: true }));

  const namedExport = join(dir, 'named.mjs');
  const namedSource = `
export default () => ({
  schemaVersion: 1,
  id: 'named',
  title: 'Named Export',
  profile: 'editorial-v5',
  layout: { mode: 'auto' },
  nodes: [{ id: 'a', label: 'Alpha', kind: 'component' }],
  relations: [],
});
export const materials = { a: ['materials/a.md'] };
`;
  const namedResult = await runMjsDiagramSource({
    filePath: namedExport,
    bytes: Buffer.from(namedSource, 'utf8'),
    extractMaterials: extractInlineMaterials,
  });
  assert.equal(namedResult.source.id, 'named');
  assert.deepEqual({ ...namedResult.materials.items }, { a: ['materials/a.md'] });

  const cliStdout = join(dir, 'cli.mjs');
  const cliSource = `
console.log(JSON.stringify({
  schemaVersion: 1,
  id: 'cli-map',
  title: 'CLI Mode',
  profile: 'editorial-v5',
  layout: { mode: 'auto' },
  nodes: [{ id: 'a', label: 'Alpha', kind: 'component', materials: ['materials/a.html'] }],
  relations: [],
}));
`;
  const cliResult = await runMjsDiagramSource({
    filePath: cliStdout,
    bytes: Buffer.from(cliSource, 'utf8'),
    extractMaterials: extractInlineMaterials,
  });
  assert.equal(cliResult.source.id, 'cli-map');
  assert.deepEqual({ ...cliResult.materials.items }, { a: ['materials/a.html'] });
});

// Exercise the real checks up to the point where a non-official render is rejected.
function unverifiedRender() {
  const measurement = {
    fontsAvailable: true,
    overflows: [],
    fitZoom: 1,
    deviceScaleFactor: 1,
    viewport: { width: 1600, height: 1000 },
    png: { width: 1600, height: 1000 },
    text: { name: { minRenderedPx: 14, minSceneUnits: 14 }, body: { minRenderedPx: 11, minSceneUnits: 11 } },
  };
  const fakeBuild = async ({ model, chain }) => {
    const viewId = chain.rootViewId;
    const scene = sceneFor(projectView(model, chain, viewId));
    const bundle = await saveChainBundle({ model, chain, scenes: { [viewId]: scene }, assets: new Map() });
    const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
    return {
      ok: true,
      mode: 'build',
      staticDelivery: false,
      bundle,
      scenes: { [viewId]: scene },
      images: { [viewId]: png.toString('base64') },
      checks: [{ viewId, testDouble: true }],
      layoutDiagnostics: [{ viewId, diagnostics: [] }],
      diagramMeasurements: { [viewId]: measurement },
    };
  };
  const fakeRestore = async ({ bundle }) => {
    const loaded = await loadChainBundle(bundle);
    const viewId = loaded.chain.rootViewId;
    return {
      ok: true,
      mode: 'restore',
      viewport: { width: 1600, height: 1000 },
      scenes: loaded.scenes,
      checks: [{ viewId, officialRestore: true }],
    };
  };
  return {
    browserBuilder: fakeBuild,
    browserRestorer: fakeRestore,
    browserResolver: async () => ({ source: 'test', product: 'test', version: '1' }),
  };
}

test('inspector policy warnings surface on success and failure catch paths, without --out-dir, and skip unbuilt Viewer builds', async t => {
  const repo = await realpath(await mkdtemp(join(tmpdir(), 'locus-policy-topic-')));
  t.after(() => rm(repo, { recursive: true, force: true }));
  const lib = join(repo, '.locus-map');
  const topicDir = join(lib, 'svc');
  await mkdir(join(topicDir, 'materials'), { recursive: true });
  await writeFile(join(lib, 'settings.toml'), 'version = 1\n[inspector]\nallow_note = false\nmarkdown = "dedicated"\nmarkdown_dir = "materials"\n');
  const mjsPath = join(topicDir, 'svc.mjs');
  await writeFile(mjsPath, `
export default {
  schemaVersion: 1,
  id: 'svc',
  title: 'Service',
  profile: 'editorial-v5',
  layout: { mode: 'auto' },
  nodes: [{ id: 'api', label: 'API', kind: 'component', body: 'Serves traffic', details: 'Serves traffic' }],
  relations: [],
};
`);
  const prevUserFlag = process.env.LOCUS_MAP_USER_SETTINGS;
  process.env.LOCUS_MAP_USER_SETTINGS = '0';
  t.after(() => {
    if (prevUserFlag === undefined) delete process.env.LOCUS_MAP_USER_SETTINGS;
    else process.env.LOCUS_MAP_USER_SETTINGS = prevUserFlag;
  });

  // 1. Native topic build WITHOUT --out-dir forwards portable inspectorPolicy (no host paths),
  //    returns policy warnings, and invokes onDiagnostic.
  let forwardedPolicy;
  const emittedSuccess = [];
  const res = await buildTopicModule(
    { sourcePath: mjsPath },
    {
      onDiagnostic: item => emittedSuccess.push(item),
      build: async (args, deps) => {
        forwardedPolicy = args.inspectorPolicy;
        const warnings = [
          { code: 'INSPECTOR_NOTE_DISALLOWED', severity: 'warning', path: '/nodes/api', ids: ['api'], message: 'note disallowed' },
          { code: 'INSPECTOR_MARKDOWN_MISSING', severity: 'warning', path: '/nodes/api', ids: ['api'], message: 'md missing' },
        ];
        warnings.forEach(w => deps.onDiagnostic?.(w));
        const built = await deterministicTopicBuild(args, deps);
        return { ...built, diagnostics: warnings };
      },
    },
  );
  assert.deepEqual(forwardedPolicy, {
    allow_note: false,
    markdown: 'dedicated',
    markdown_dir: 'materials',
    effectiveMarkdown: 'dedicated',
    sources: { allow_note: 'library', markdown: 'library', markdown_dir: 'library' },
  });
  assert.ok(!JSON.stringify(forwardedPolicy).includes(repo));
  assert.deepEqual(res.diagnostics.map(d => d.code).sort(), ['INSPECTOR_MARKDOWN_MISSING', 'INSPECTOR_NOTE_DISALLOWED']);
  assert.ok(res.diagnostics.every(d => d.severity === 'warning'));
  assert.deepEqual(emittedSuccess.map(d => d.code).sort(), ['INSPECTOR_MARKDOWN_MISSING', 'INSPECTOR_NOTE_DISALLOWED']);

  // 2. Failure catch path in buildDiagram promotes policy warnings into error.diagnostics and check.json
  //    (stub browserBuilder is non-official, triggering OFFICIAL_RENDER after evaluateDiagramChecks runs).
  const failDir = join(repo, 'out-fail');
  await assert.rejects(
    () => buildTopicModule(
      { sourcePath: mjsPath, outputDir: failDir },
      { build: (args, deps) => buildDiagram(args, { ...deps, ...unverifiedRender() }) },
    ),
    error => {
      const failCodes = (error.diagnostics ?? []).map(d => d.code);
      return failCodes.includes('INSPECTOR_NOTE_DISALLOWED') && failCodes.includes('INSPECTOR_MARKDOWN_MISSING');
    },
  );
  const failCheck = JSON.parse(await readFile(join(failDir, 'check.json'), 'utf8'));
  assert.deepEqual(failCheck.inspectorPolicy, {
    allow_note: false,
    markdown: 'dedicated',
    markdown_dir: 'materials',
    effectiveMarkdown: 'dedicated',
    sources: { allow_note: 'library', markdown: 'library', markdown_dir: 'library' },
  });
  assert.ok(!JSON.stringify(failCheck.inspectorPolicy).includes(repo));
  assert.ok(failCheck.diagnostics.some(d => d.code === 'INSPECTOR_NOTE_DISALLOWED'));
  assert.ok(failCheck.diagnostics.some(d => d.code === 'INSPECTOR_MARKDOWN_MISSING'));

  // 3. LOCUS_MAP_USER_SETTINGS=0 isolates user settings.toml even when it sets strict rules.
  const customUserSettings = join(repo, 'user-settings.toml');
  await writeFile(customUserSettings, 'version = 1\n[inspector]\nallow_note = false\nmarkdown = "dedicated"\n');
  await writeFile(join(lib, 'settings.toml'), 'version = 1\n[inspector]\n');
  const prevOverride = process.env.LOCUS_MAP_USER_SETTINGS_FILE;
  process.env.LOCUS_MAP_USER_SETTINGS_FILE = customUserSettings;
  t.after(() => {
    if (prevOverride === undefined) delete process.env.LOCUS_MAP_USER_SETTINGS_FILE;
    else process.env.LOCUS_MAP_USER_SETTINGS_FILE = prevOverride;
  });
  let isolatedPolicy;
  await buildTopicModule(
    { sourcePath: mjsPath },
    {
      build: async (args, deps) => {
        isolatedPolicy = args.inspectorPolicy;
        return deterministicTopicBuild(args, deps);
      },
    },
  );
  assert.equal(isolatedPolicy.allow_note, true);
  assert.equal(isolatedPolicy.sources.allow_note, 'defaults');

  // 4. Viewer unbuilt builds skip settings.toml resolution even when settings.toml is broken.
  await writeFile(join(lib, 'settings.toml'), '[broken\n');
  const unbuiltDir = join(lib, 'svc-unbuilt');
  await mkdir(unbuiltDir, { recursive: true });
  const unbuiltSource = join(unbuiltDir, 'svc-unbuilt.mjs');
  await writeFile(unbuiltSource, `
export default {
  schemaVersion: 1,
  id: 'svc-unbuilt',
  title: 'Unbuilt Service',
  profile: 'editorial-v5',
  layout: { mode: 'auto' },
  nodes: [{ id: 'api', label: 'API', kind: 'component' }],
  relations: [],
};
`);
  const unbuilt = {
    version: await localFileVersion(lib, 'svc-unbuilt/svc-unbuilt.mjs'),
    library: { path: lib, name: 'Repo', folder: '.locus-map' },
    check: async () => {},
  };
  let seenPolicy = 'UNSET';
  await buildTopicModule(
    { sourcePath: unbuiltSource, unbuilt },
    {
      build: async (args, deps) => {
        seenPolicy = args.inspectorPolicy;
        return deterministicTopicBuild(args, deps);
      },
    },
  );
  assert.equal(seenPolicy, undefined);
});

test('dedicated markdown_dir = "." accepts colocated domain Markdown (packaged + linked) and warns on missing linked originals or headings', async t => {
  const repo = await realpath(await mkdtemp(join(tmpdir(), 'locus-flexible-materials-')));
  t.after(() => rm(repo, { recursive: true, force: true }));
  const lib = join(repo, '.locus-map');
  const topicDir = join(lib, 'experiment-list');
  await mkdir(join(topicDir, 'alpha', 'w3'), { recursive: true });
  await mkdir(join(topicDir, 'beta'), { recursive: true });
  await writeFile(join(lib, 'settings.toml'), 'version = 1\n[inspector]\nallow_note = false\nmarkdown = "dedicated"\nmarkdown_dir = "."\n');
  await writeFile(join(topicDir, 'alpha', 'w3', 'packaged.md'), '# Packaged W3\n\nResult summary.\n');
  await writeFile(join(topicDir, 'alpha', 'w3', 'linked.md'), '# Linked W3\n\n## Key Findings\n\nMetric improved.\n');
  await writeFile(join(topicDir, 'beta', 'direct.md'), '# Beta Direction\n\nNotes.\n');
  const outsideTarget = join(repo, 'outside.md');
  await writeFile(outsideTarget, '# Outside\n');
  await fs.symlink(outsideTarget, join(topicDir, 'beta', 'sym.md'));

  const mjsPath = join(topicDir, 'experiment-list.mjs');
  await writeFile(mjsPath, `
export default {
  schemaVersion: 1,
  id: 'experiment-list',
  title: 'Experiment List',
  profile: 'editorial-v5',
  layout: { mode: 'auto' },
  nodes: [
    { id: 'pkg', label: 'Packaged', kind: 'component', body: 'Packaged note', materials: ['alpha/w3/packaged.md'] },
    { id: 'orig-ok', label: 'Linked OK', kind: 'component', body: 'Linked note', materials: [{ original: 'alpha/w3/linked.md#key-findings' }] },
    { id: 'orig-bad-heading', label: 'Bad Heading', kind: 'component', body: 'Bad heading', materials: [{ original: 'alpha/w3/linked.md#no-such-section' }] },
    { id: 'orig-missing', label: 'Missing File', kind: 'component', body: 'Missing', materials: [{ original: 'alpha/w3/missing.md' }] },
    { id: 'orig-sym', label: 'Symlink File', kind: 'component', body: 'Symlink', materials: [{ original: 'beta/sym.md' }] },
    { id: 'src-ok', label: 'SourcePath OK', kind: 'component', body: 'Direct sourcePath', materials: [{ sourcePath: '.locus-map/experiment-list/beta/direct.md' }] },
  ],
  relations: [
    { id: 'r1', from: 'pkg', to: 'orig-ok', label: 'feeds', materials: [{ sourcePath: 'reports/missing.html' }] },
  ],
};
`);

  const prevUserFlag = process.env.LOCUS_MAP_USER_SETTINGS;
  process.env.LOCUS_MAP_USER_SETTINGS = '0';
  t.after(() => {
    if (prevUserFlag === undefined) delete process.env.LOCUS_MAP_USER_SETTINGS;
    else process.env.LOCUS_MAP_USER_SETTINGS = prevUserFlag;
  });

  const outDir = join(repo, 'out-flexible');
  await assert.rejects(
    () => buildTopicModule(
      { sourcePath: mjsPath, outputDir: outDir },
      { build: (args, deps) => buildDiagram(args, { ...deps, ...unverifiedRender() }) },
    ),
    error => (error.diagnostics ?? []).some(d => d.code === 'OFFICIAL_RENDER'),
  );

  const report = JSON.parse(await readFile(join(outDir, 'check.json'), 'utf8'));
  assert.equal(report.inspectorPolicy.markdown_dir, '.');
  // Every internal node satisfies dedicated markdown_dir = "." (packaged + topic-local linked).
  const locCheck = report.checks.find(row => row.code === 'INSPECTOR_MARKDOWN_LOCATION');
  assert.equal(locCheck.passed, true);
  assert.deepEqual(locCheck.ids, []);
  assert.equal(report.diagnostics.some(d => d.code === 'INSPECTOR_MARKDOWN_LOCATION'), false);

  // Missing linked files (md, symlink md, html) and missing heading emit non-blocking warnings without host paths.
  const missingWarnings = report.diagnostics.filter(d => d.code === 'ORIGINAL_MATERIAL_MISSING');
  assert.equal(missingWarnings.length, 3);
  assert.ok(missingWarnings.every(w => w.severity === 'warning' && !w.message.includes(repo)));
  assert.ok(missingWarnings.some(w => w.ids.includes('orig-missing') && w.message.includes('alpha/w3/missing.md')));
  assert.ok(missingWarnings.some(w => w.ids.includes('orig-sym') && w.message.includes('beta/sym.md')));
  assert.ok(missingWarnings.some(w => w.ids.includes('r1') && w.message.includes('reports/missing.html')));

  const headingWarnings = report.diagnostics.filter(d => d.code === 'ORIGINAL_MATERIAL_HEADING_MISSING');
  assert.equal(headingWarnings.length, 1);
  assert.equal(headingWarnings[0].severity, 'warning');
  assert.deepEqual(headingWarnings[0].ids, ['orig-bad-heading']);
  assert.match(headingWarnings[0].message, /#no-such-section/);
  assert.ok(!headingWarnings[0].message.includes(repo));
});

const earlyFailureDeps = {
  browserBuilder: async () => {
    throw new MapAuthoringError([{ code: 'BROWSER_BUILD_FAILED', path: '/browser', message: 'Synthetic early browser failure.' }]);
  },
  browserRestorer: async () => { throw new Error('unexpected restore'); },
  browserResolver: async () => ({ source: 'test', product: 'test', version: '1' }),
};

test('Personal ~/.locus-map/maps builds never implicitly grant $HOME for automatic file checks while preserving explicit sourceRoot', async t => {
  const fakeHome = await realpath(await mkdtemp(join(tmpdir(), 'locus-personal-home-')));
  t.after(() => rm(fakeHome, { recursive: true, force: true }));
  const prevHome = process.env.HOME;
  const prevUserFlag = process.env.LOCUS_MAP_USER_SETTINGS;
  process.env.HOME = fakeHome;
  process.env.LOCUS_MAP_USER_SETTINGS = '0';
  t.after(() => {
    if (prevHome === undefined) delete process.env.HOME;
    else process.env.HOME = prevHome;
    if (prevUserFlag === undefined) delete process.env.LOCUS_MAP_USER_SETTINGS;
    else process.env.LOCUS_MAP_USER_SETTINGS = prevUserFlag;
  });

  const topicDir = join(fakeHome, '.locus-map', 'maps', 'personal-demo');
  await mkdir(topicDir, { recursive: true });
  await writeFile(join(fakeHome, 'present.md'), '# Present in HOME\n');
  const mjsPath = join(topicDir, 'personal-demo.mjs');
  await writeFile(mjsPath, `
export default {
  schemaVersion: 1,
  id: 'personal-demo',
  title: 'Personal Demo',
  profile: 'editorial-v5',
  layout: { mode: 'auto' },
  nodes: [
    { id: 'a', label: 'Alpha', kind: 'component', materials: [{ sourcePath: 'present.md' }, { sourcePath: 'missing.md' }] },
  ],
  relations: [],
};
`);

  // Without explicit sourceRoot, Personal ~/.locus-map/maps must not probe $HOME.
  const outImplicit = join(fakeHome, 'out-implicit');
  await assert.rejects(
    () => buildDiagram({ sourcePath: mjsPath, outputDir: outImplicit }, earlyFailureDeps),
    error => (error.diagnostics ?? []).some(d => d.code === 'BROWSER_BUILD_FAILED'),
  );
  const implicitReport = JSON.parse(await readFile(join(outImplicit, 'check.json'), 'utf8'));
  assert.deepEqual(
    implicitReport.diagnostics.filter(d => d.code === 'ORIGINAL_MATERIAL_MISSING'),
    [],
    'automatic checks must not run against $HOME when sourceRoot is omitted',
  );

  // Explicit sourceRoot = fakeHome is preserved and runs checks against the explicitly supplied root.
  const outExplicit = join(fakeHome, 'out-explicit');
  await assert.rejects(
    () => buildDiagram({ sourcePath: mjsPath, outputDir: outExplicit, sourceRoot: fakeHome }, earlyFailureDeps),
    error => (error.diagnostics ?? []).some(d => d.code === 'BROWSER_BUILD_FAILED'),
  );
  const explicitReport = JSON.parse(await readFile(join(outExplicit, 'check.json'), 'utf8'));
  const explicitMissing = explicitReport.diagnostics.filter(d => d.code === 'ORIGINAL_MATERIAL_MISSING');
  assert.equal(explicitMissing.length, 1);
  assert.match(explicitMissing[0].message, /missing\.md/);

  // Relative { original } inside Personal ~/.locus-map/maps must also refuse implicit $HOME inference,
  // while still working when an explicit sourceRoot is passed.
  await writeFile(join(topicDir, 'local.md'), '# Local Personal Note\n');
  const origMjs = join(topicDir, 'personal-orig.mjs');
  await writeFile(origMjs, `
export default {
  schemaVersion: 1,
  id: 'personal-orig',
  title: 'Personal Orig',
  profile: 'editorial-v5',
  layout: { mode: 'auto' },
  nodes: [{ id: 'a', label: 'Alpha', kind: 'component', materials: [{ original: 'local.md' }] }],
  relations: [],
};
`);
  await assert.rejects(
    () => buildDiagram({ sourcePath: origMjs, outputDir: join(fakeHome, 'out-orig-implicit') }, earlyFailureDeps),
    error => (error.diagnostics ?? []).some(d => d.code === 'INVALID_DETAILS_FILE' && /without a source root/.test(d.message)),
  );
  await assert.rejects(
    () => buildDiagram({ sourcePath: origMjs, outputDir: join(fakeHome, 'out-orig-explicit'), sourceRoot: fakeHome }, earlyFailureDeps),
    error => (error.diagnostics ?? []).some(d => d.code === 'BROWSER_BUILD_FAILED'),
  );
});

test('a native build cannot infer an originals root from a symlink named .locus-map', async t => {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'locus-build-alias-')));
  t.after(() => rm(base, { recursive: true, force: true }));
  const library = join(base, 'project', '.locus-map');
  await mkdir(join(library, 'topic'), { recursive: true });
  await fs.symlink(library, join(base, '.locus-map'));
  await writeFile(join(library, 'topic', 'topic.mjs'), `export default {
    schemaVersion: 1, id: 'topic', title: 'Topic', profile: 'editorial-v5', layout: { mode: 'auto' },
    nodes: [{ id: 'card', label: 'Card', kind: 'component', materials: [{ sourcePath: 'missing.md' }] }],
    relations: [],
  };`);
  const build = (dir, output) => buildTopicModule({
    sourcePath: join(dir, 'topic', 'topic.mjs'), outputDir: join(base, output),
  }, earlyFailureDeps);
  const otherLibrary = join(base, 'other', '.locus-map');
  await mkdir(otherLibrary, { recursive: true });
  await fs.symlink(join(library, 'topic'), join(otherLibrary, 'topic'));
  for (const [dir, output, expectedWarnings] of [
    [library, 'direct', 1], [join(base, '.locus-map'), 'alias', 0], [otherLibrary, 'linked-topic', 0],
  ]) {
    await assert.rejects(() => build(dir, output),
      error => error.diagnostics?.some(d => d.code === 'BROWSER_BUILD_FAILED'));
    const report = JSON.parse(await readFile(join(base, output, 'check.json'), 'utf8'));
    assert.equal(report.diagnostics.filter(d => d.code === 'ORIGINAL_MATERIAL_MISSING').length, expectedWarnings);
  }
});

test('early build failure preserves distinct-path original material checks for the same element including invalid UTF-8 and oversized Markdown without fragments', async t => {
  const repo = await realpath(await mkdtemp(join(tmpdir(), 'locus-early-fail-dedupe-')));
  t.after(() => rm(repo, { recursive: true, force: true }));
  const topicDir = join(repo, '.locus-map', 'early-fail');
  await mkdir(join(topicDir, 'notes'), { recursive: true });
  await writeFile(join(topicDir, 'notes', 'bad-utf8.md'), Buffer.from([0x23, 0x20, 0xff, 0xfe]));
  await writeFile(join(topicDir, 'notes', 'oversized.md'), 'x'.repeat(readingLimits.text + 1));
  const mjsPath = join(topicDir, 'early-fail.mjs');
  await writeFile(mjsPath, `
export default {
  schemaVersion: 1,
  id: 'early-fail',
  title: 'Early Fail',
  profile: 'editorial-v5',
  layout: { mode: 'auto' },
  nodes: [
    {
      id: 'api',
      label: 'API',
      kind: 'component',
      materials: [
        { original: 'notes/bad-utf8.md' },
        { original: 'notes/oversized.md' },
      ],
    },
  ],
  relations: [],
};
`);

  const outEarly = join(repo, 'out-early');
  await assert.rejects(
    () => buildDiagram({ sourcePath: mjsPath, outputDir: outEarly }, earlyFailureDeps),
    error => {
      const missing = (error.diagnostics ?? []).filter(d => d.code === 'ORIGINAL_MATERIAL_MISSING');
      return missing.length === 2;
    },
  );
  const earlyReport = JSON.parse(await readFile(join(outEarly, 'check.json'), 'utf8'));
  const earlyDiag = earlyReport.diagnostics.filter(d => d.code === 'ORIGINAL_MATERIAL_MISSING');
  const earlyChecks = earlyReport.checks.filter(row => row.code === 'ORIGINAL_MATERIAL_MISSING');
  assert.equal(earlyDiag.length, 2);
  assert.equal(earlyChecks.length, 2, 'early build failure must preserve both distinct-path checks for the same element');
  assert.equal(new Set(earlyChecks.map(row => row.path)).size, 2);

  const plainOut = join(repo, 'out-plain-error');
  const startupFailure = new Error('Browser startup failed');
  const emitted = [];
  await assert.rejects(
    () => buildDiagram({ sourcePath: mjsPath, outputDir: plainOut }, {
      ...earlyFailureDeps,
      browserResolver: async () => { throw startupFailure; },
      onDiagnostic: item => emitted.push(item),
    }),
    error => error === startupFailure,
  );
  const plainReport = JSON.parse(await readFile(join(plainOut, 'check.json'), 'utf8'));
  const warningPaths = rows => rows.filter(row => row.code === 'ORIGINAL_MATERIAL_MISSING').map(row => row.path);
  assert.deepEqual(warningPaths(plainReport.checks), warningPaths(earlyChecks));
  assert.deepEqual(warningPaths(plainReport.diagnostics), warningPaths(earlyChecks));
  assert.deepEqual(warningPaths(emitted), warningPaths(earlyChecks));

  // Late failure (after evaluateDiagramChecks) must keep both distinct-path checks without duplicating them or policy checks.
  const outLate = join(repo, 'out-late');
  await assert.rejects(
    () => buildDiagram({
      sourcePath: mjsPath,
      outputDir: outLate,
      inspectorPolicy: { allow_note: false, markdown: 'required', markdown_dir: 'materials', effectiveMarkdown: 'required', sources: { allow_note: 'library', markdown: 'library', markdown_dir: 'defaults' } },
    }, unverifiedRender()),
    error => (error.diagnostics ?? []).some(d => d.code === 'OFFICIAL_RENDER'),
  );
  const lateReport = JSON.parse(await readFile(join(outLate, 'check.json'), 'utf8'));
  assert.equal(lateReport.checks.filter(row => row.code === 'ORIGINAL_MATERIAL_MISSING').length, 2);
  assert.equal(lateReport.checks.filter(row => row.code === 'OFFICIAL_RENDER').length, 1);
});
