import assert from 'node:assert/strict';
import fs, { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { buildDiagram } from '../../src/authoring/buildDiagram.mjs';
import { compileDiagramSource } from '../../src/authoring/diagramSource.js';
import { extractInlineMaterials, inferSourceRootForFile, readInlineMaterials } from '../../src/authoring/readDetailsFiles.mjs';
import { runMjsDiagramSource } from '../../src/authoring/canvasSource.mjs';
import { buildTopicModule, isNamesakeMjsTopic } from '../../scripts/lib/topic-map-build.mjs';
import { startMapViewer } from '../../scripts/lib/map-viewer-server.mjs';
import { projectView } from '../../src/adapter/chain.js';
import { createChainBundle, loadChainBundle, saveChainBundle } from '../../src/bundle/chain.js';
import { openLocalDocument } from '../../src/bundle/localDocument.mjs';
import { createProjectClient } from '../../src/bundle/projectClient.js';
import { localFileVersion } from '../../src/freshness/local.js';
import { sceneFor } from '../adapter/helpers.js';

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

test('native <topic>/<topic>.mjs builds inline materials with auto sourcePath, serves 2nd-port HTML, and protects Viewer Save edits', async t => {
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

  // Verify the built map serves its inline HTML materials on the 2nd-port HTML server with readable URLs.
  const viewer = await startMapViewer({ libraryRoot: repo, sourceRoot: repo, distDir, readOnly: true });
  t.after(() => viewer.close({ force: true }));
  const client = createProjectClient({ url: viewer.url });
  const catalog = await client.readCatalog();
  const mapId = 'prediction-strategy/prediction-strategy.locus-map.json';
  const row = catalog.documents.find(doc => doc.id === mapId);
  assert.equal(row.status, 'available');
  assert.equal(row.sourcePath, 'prediction-strategy/prediction-strategy.mjs');

  const docPacket = await client.document(mapId).read();
  const reportId = Object.entries(loaded.model.reading.files).find(([, f]) => f.kind === 'report')[0];
  const origId = Object.entries(loaded.model.reading.files).find(([, f]) => f.kind === 'original')[0];
  const reportUrl = new URL(docPacket.originalHtmlUrls[`file:${reportId}`]);
  const origUrl = new URL(docPacket.originalHtmlUrls[`file:${origId}`]);
  assert.equal(reportUrl.pathname, `/${repo.split('/').at(-1).toLowerCase().replace(/[^a-z0-9_-]+/g, '-')}/.locus-map/prediction-strategy/materials/plan-h1-exec-5d.html`);
  assert.equal(await (await fetch(reportUrl)).text(), htmlReport);
  assert.equal(await (await fetch(origUrl)).text(), rawHtml);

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
