import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { initCommand, initMainPage } from '../../scripts/lib/init-main.mjs';
import { startMapViewer } from '../../scripts/lib/map-viewer-server.mjs';
import { buildProjectCatalogSnapshot, inferLibraryContext } from '../../scripts/lib/project-catalog.mjs';
import { inspectMainCatalogFreshness, recordMainCatalogSnapshot } from '../../scripts/lib/project-map-inputs.mjs';
import { readProjectRegistry } from '../../scripts/lib/project-registry.mjs';
import { buildTopicModule } from '../../scripts/lib/topic-map-build.mjs';
import { projectView } from '../../src/adapter/chain.js';
import { runMjsDiagramSource } from '../../src/authoring/canvasSource.mjs';
import { compileDiagramSource } from '../../src/authoring/diagramSource.js';
import { extractInlineMaterials, inferSourceRootForFile, readInlineMaterials } from '../../src/authoring/readDetailsFiles.mjs';
import { loadChainBundle, saveChainBundle } from '../../src/bundle/chain.js';
import { openLocalDocument } from '../../src/bundle/localDocument.mjs';
import { createProjectClient } from '../../src/bundle/projectClient.js';
import { sceneFor } from '../adapter/helpers.js';

const execFileAsync = promisify(execFile);
const CLI = fileURLToPath(new URL('../../scripts/locus-map.mjs', import.meta.url));
const TEMPLATE = fileURLToPath(new URL('../../skills/locus-map/assets/main-page.mjs', import.meta.url));

async function isolateStateDir(t) {
  const previous = process.env.LOCUS_MAP_STATE_DIR;
  const stateDir = await realpath(await mkdtemp(path.join(tmpdir(), 'main-page-state-')));
  process.env.LOCUS_MAP_STATE_DIR = stateDir;
  t.after(async () => {
    if (previous === undefined) delete process.env.LOCUS_MAP_STATE_DIR;
    else process.env.LOCUS_MAP_STATE_DIR = previous;
    await rm(stateDir, { recursive: true, force: true });
  });
  return stateDir;
}

/** Deterministic browser-free build stand-in exercising real .mjs execution and { project } injection. */
async function deterministicBuild({ sourcePath, sourceRoot, outputDir, project }, { publishVerified }) {
  const bytes = await readFile(sourcePath);
  const { source, materials: inlineMaterials } = await runMjsDiagramSource({
    filePath: sourcePath,
    bytes,
    extractMaterials: extractInlineMaterials,
    ...(project !== undefined && { project }),
  });
  let { model, chain } = compileDiagramSource(source);
  const effectiveSourceRoot = sourceRoot ?? await inferSourceRootForFile(sourcePath);
  let packed;
  if (inlineMaterials) {
    packed = await readInlineMaterials(inlineMaterials, {
      baseDir: path.dirname(sourcePath),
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
  const stageDir = await mkdtemp(path.join(tmpdir(), 'main-page-stage-'));
  const bundleName = `${source.id}.locus-map.json`;
  await writeFile(path.join(stageDir, bundleName), `${bundleText}\n`);
  await writeFile(path.join(stageDir, 'check.json'), JSON.stringify({ status: 'draft', render: 'passed' }) + '\n');
  try {
    await publishVerified(stageDir, outputDir, { last: 'check.json', bundleName });
  } finally {
    await rm(stageDir, { recursive: true, force: true });
  }
  return {
    outputDir,
    bundlePath: path.join(outputDir, bundleName),
    status: 'draft',
    claims: 'unverified',
    render: 'passed',
    diagnostics: [],
    citationChecks: [],
  };
}

async function makeMapText({ id, title, question, nodes = [{ id: 'n1', label: title, kind: 'component' }] }) {
  const { model, chain } = compileDiagramSource({
    schemaVersion: 1,
    id,
    title,
    ...(question && { question }),
    profile: 'editorial-v4',
    nodes,
    relations: [],
    layout: { mode: 'auto' },
  });
  const viewId = chain.rootViewId;
  const scene = sceneFor(projectView(model, chain, viewId));
  return saveChainBundle({ model, chain, scenes: { [viewId]: scene } });
}

const minimalSketch = JSON.stringify({
  type: 'excalidraw',
  version: 2,
  source: 'locus-map',
  elements: [],
  appState: { viewBackgroundColor: '#ffffff' },
  files: {},
});

test('locus-map init main scaffolds default template safely and template compiles 0, 1, and multi-topic projects', async t => {
  const repo = await realpath(await mkdtemp(path.join(tmpdir(), 'locus-init-main-')));
  t.after(() => rm(repo, { recursive: true, force: true }));

  const first = await initMainPage({ cwd: repo });
  assert.equal(first.path, path.join(repo, '.locus-map', 'main', 'main.mjs'));
  assert.equal(first.displayPath, '.locus-map/main/main.mjs');
  assert.equal(first.buildCommand, 'locus-map build --source .locus-map/main/main.mjs');

  // Refuses overwrite without --force.
  await assert.rejects(initMainPage({ cwd: repo }), /Refusing to overwrite/);

  // Custom edit is replaced only with --force.
  await writeFile(first.path, '// custom\n');
  const replaced = await initMainPage({ cwd: repo, force: true });
  assert.equal(await readFile(replaced.path, 'utf8'), await readFile(TEMPLATE, 'utf8'));

  // CLI wrapper supports --dir for external / Personal libraries and --help.
  const customLib = path.join(repo, 'personal-maps');
  const cliOut = await initCommand(['main', '--dir', customLib], { cwd: repo });
  assert.match(cliOut, /personal-maps\/main\/main\.mjs/);
  const { stdout } = await execFileAsync(process.execPath, [CLI, 'init', '--help']);
  assert.match(stdout, /locus-map init \[main\]/);

  // Symlinked main directory is rejected.
  const evil = await realpath(await mkdtemp(path.join(tmpdir(), 'locus-init-symlink-')));
  t.after(() => rm(evil, { recursive: true, force: true }));
  await mkdir(path.join(evil, '.locus-map'), { recursive: true });
  await symlink(customLib, path.join(evil, '.locus-map', 'main'));
  await assert.rejects(initMainPage({ cwd: evil }), /regular directory without symbolic links/);

  // Default template compiles cleanly for 0, 1, and multi-topic snapshots.
  const templateBytes = await readFile(TEMPLATE);
  for (const topics of [
    [],
    [{ slug: 'alpha', title: 'Alpha', question: 'How does Alpha work?', mapPath: '.locus-map/alpha/alpha.locus-map.json', rootViewId: 'alpha', kind: 'map', status: 'available', children: [] }],
    [
      {
        slug: 'auth',
        title: 'Authentication',
        question: 'How are tokens issued?',
        mapPath: '.locus-map/auth/auth.locus-map.json',
        rootViewId: 'auth',
        kind: 'map',
        status: 'available',
        children: [{ slug: 'auth/oauth', title: 'OAuth Flow', question: null, mapPath: '.locus-map/auth/oauth/oauth.locus-map.json', rootViewId: 'oauth', kind: 'map', status: 'available', children: [] }],
      },
      { slug: 'board', title: 'Whiteboard', question: null, mapPath: '.locus-map/board/board.excalidraw', rootViewId: 'sketch', kind: 'sketch', status: 'available', children: [] },
      { slug: 'pending', title: 'Pending Topic', question: null, mapPath: '.locus-map/pending/pending.locus-map.json', rootViewId: null, kind: 'map', status: 'unbuilt', children: [] },
    ],
  ]) {
    const executed = await runMjsDiagramSource({
      filePath: first.path,
      bytes: templateBytes,
      extractMaterials: extractInlineMaterials,
      project: { name: 'Demo', title: 'Demo Architecture', folder: '.locus-map', topics },
    });
    const compiled = compileDiagramSource(executed.source);
    assert.equal(compiled.model.id, 'main');
    assert.equal(compiled.model.title, 'Demo Architecture');
    assert.equal(compiled.model.nodes.length, Math.max(1, topics.length));
  }
});

test('project catalog injection freezes portable topics, honors order, excludes main/drafts/ignored, and never leaks host paths', async t => {
  const repo = await realpath(await mkdtemp(path.join(tmpdir(), 'locus-main-inject-')));
  t.after(() => rm(repo, { recursive: true, force: true }));
  await isolateStateDir(t);

  const lib = path.join(repo, '.locus-map');
  await mkdir(path.join(lib, 'main', 'drafts', 'm1'), { recursive: true });
  await mkdir(path.join(lib, 'auth', 'oauth'), { recursive: true });
  await mkdir(path.join(lib, 'auth', 'drafts', 'v1'), { recursive: true });
  await mkdir(path.join(lib, 'backend', 'billing'), { recursive: true });
  await mkdir(path.join(lib, 'board'), { recursive: true });
  await mkdir(path.join(lib, 'pending'), { recursive: true });
  await mkdir(path.join(lib, 'archive', 'legacy'), { recursive: true });
  await mkdir(path.join(lib, 'artifacts', 'ignored'), { recursive: true });
  await mkdir(path.join(lib, '.hidden', 'secret'), { recursive: true });

  await writeFile(path.join(lib, 'auth', 'auth.locus-map.json'), await makeMapText({ id: 'auth-view', title: 'Auth Core', question: 'How does auth validate?' }));
  await writeFile(path.join(lib, 'auth', 'oauth', 'oauth.locus-map.json'), await makeMapText({ id: 'oauth-view', title: 'OAuth2 Flow' }));
  await writeFile(path.join(lib, 'auth', 'drafts', 'v1', 'v1.locus-map.json'), await makeMapText({ id: 'draft-v1', title: 'Draft V1' }));
  await writeFile(path.join(lib, 'backend', 'billing', 'billing.locus-map.json'), await makeMapText({ id: 'bill-view', title: 'Billing Ledger' }));
  await writeFile(path.join(lib, 'board', 'board.excalidraw'), minimalSketch);
  await writeFile(path.join(lib, 'pending', 'pending.mjs'), 'throw new Error("unbuilt must not execute");\n');
  await writeFile(path.join(lib, 'archive', 'legacy', 'legacy.locus-map.json'), await makeMapText({ id: 'legacy', title: 'Legacy' }));
  await writeFile(path.join(lib, 'artifacts', 'ignored', 'ignored.locus-map.json'), await makeMapText({ id: 'ignored', title: 'Ignored' }));
  await writeFile(path.join(lib, '.hidden', 'secret', 'secret.locus-map.json'), await makeMapText({ id: 'secret', title: 'Secret' }));
  await writeFile(path.join(lib, 'main', 'drafts', 'm1', 'm1.locus-map.json'), await makeMapText({ id: 'm1', title: 'Main Draft' }));

  await writeFile(path.join(lib, 'locus-map.toml'), [
    'version = 1',
    'title = "Acme Systems"',
    'order = ["board", "backend", "auth"]',
    '',
  ].join('\n'));

  const mainMjs = path.join(lib, 'main', 'main.mjs');
  await writeFile(mainMjs, `
export default ({ project }) => {
  // Verify project is deeply frozen read-only.
  if (!Object.isFrozen(project) || !Object.isFrozen(project.topics) || !Object.isFrozen(project.topics[0])) {
    throw new Error('project snapshot must be deeply frozen');
  }
  let mutated = false;
  try { project.topics.push({ slug: 'hack' }); mutated = true; } catch {}
  if (mutated) throw new Error('project.topics must reject mutation');
  return {
    schemaVersion: 1,
    id: 'main',
    title: project.title || project.name,
    profile: 'editorial-v4',
    nodes: project.topics.map(t => ({
      id: t.slug.replace(/[^a-z0-9-]+/gi, '-'),
      label: t.title,
      kind: 'component',
      ...(t.question && { body: t.question }),
      sources: [t.mapPath],
    })),
    relations: [],
    layout: { mode: 'auto' },
  };
};
`);

  const context = await inferLibraryContext(mainMjs);
  assert.equal(context.libraryRoot, lib);
  assert.equal(context.isReservedMain, true);

  const snapshot = await buildProjectCatalogSnapshot(lib, { name: context.name, folder: context.folder });
  assert.equal(snapshot.title, 'Acme Systems');
  assert.equal(snapshot.folder, '.locus-map');
  assert.deepEqual(
    snapshot.topics.map(t => [t.slug, t.kind, t.status, t.rootViewId, t.mapPath]),
    [
      ['board', 'sketch', 'available', 'sketch', '.locus-map/board/board.excalidraw'],
      ['backend/billing', 'map', 'available', 'bill-view', '.locus-map/backend/billing/billing.locus-map.json'],
      ['auth', 'map', 'available', 'auth-view', '.locus-map/auth/auth.locus-map.json'],
      ['pending', 'map', 'unbuilt', null, '.locus-map/pending/pending.locus-map.json'],
    ],
  );
  assert.equal(snapshot.topics[2].question, 'How does auth validate?');
  assert.deepEqual(snapshot.topics[2].children.map(c => c.slug), ['auth/oauth']);
  assert.equal(JSON.stringify(snapshot).includes(repo), false, 'snapshot must never leak host absolute paths');

  const built = await buildTopicModule({ sourcePath: mainMjs }, { build: deterministicBuild });
  assert.equal(built.publication, 'published');
  const bundleText = await readFile(path.join(lib, 'main', 'main.locus-map.json'), 'utf8');
  assert.equal(bundleText.includes(repo), false, 'built main.locus-map.json must never contain host absolute paths');
  const loaded = await loadChainBundle(bundleText);
  assert.equal(loaded.model.title, 'Acme Systems');
  assert.deepEqual(loaded.model.nodes.map(n => n.id), ['board', 'backend-billing', 'auth', 'pending']);
});

test('reserved main default entry, zero-boilerplate source drilldowns, manual override precedence, and pin guards', async t => {
  const repo = await realpath(await mkdtemp(path.join(tmpdir(), 'locus-main-drilldowns-')));
  t.after(() => rm(repo, { recursive: true, force: true }));
  await isolateStateDir(t);

  const distDir = path.join(repo, 'dist');
  await mkdir(distDir);
  await writeFile(path.join(distDir, 'index.html'), '<!doctype html><title>Viewer</title>');

  const lib = path.join(repo, '.locus-map');
  await mkdir(path.join(lib, 'alpha'), { recursive: true });
  await mkdir(path.join(lib, 'beta'), { recursive: true });
  await mkdir(path.join(lib, 'board'), { recursive: true });
  await mkdir(path.join(lib, 'pending'), { recursive: true });
  await mkdir(path.join(lib, 'conflicted'), { recursive: true });
  await mkdir(path.join(lib, 'main'), { recursive: true });

  await writeFile(path.join(lib, 'alpha', 'alpha.locus-map.json'), await makeMapText({ id: 'alpha-root', title: 'Alpha Map' }));
  await writeFile(path.join(lib, 'beta', 'beta.locus-map.json'), await makeMapText({ id: 'beta-root', title: 'Beta Map' }));
  await writeFile(path.join(lib, 'board', 'board.excalidraw'), minimalSketch);
  await writeFile(path.join(lib, 'pending', 'pending.mjs'), 'throw new Error("must not run");\n');
  await writeFile(path.join(lib, 'conflicted', 'conflicted.locus-map.json'), await makeMapText({ id: 'conf-root', title: 'Conflicted Map' }));

  // 1. Unbuilt main/main.mjs still wins as default entry over alphabetically earlier built alpha!
  await writeFile(path.join(lib, 'main', 'main.mjs'), 'throw new Error("viewer must never execute main.mjs");\n');
  {
    const viewer = await startMapViewer({ libraryRoot: repo, distDir, readOnly: true });
    t.after(() => viewer.close({ force: true }));
    const catalog = await createProjectClient({ url: viewer.url }).readCatalog();
    assert.deepEqual(catalog.entry, { map: 'main/main.locus-map.json', view: 'unbuilt' });
  }

  // 2. Built main/main.locus-map.json with source-based cards:
  //    - card-alpha: .locus-map/alpha/alpha.locus-map.json + ordinary code source -> binds to alpha-root
  //    - card-board: library-relative board/board.excalidraw -> binds to sketch
  //    - card-override: .locus-map/alpha/alpha.locus-map.json, overridden by manual [[links]] -> binds to beta-root
  //    - card-ambiguous: TWO diagram sources -> skipped cleanly
  //    - card-self: .locus-map/main/main.locus-map.json -> skipped cleanly
  //    - card-unbuilt: .locus-map/pending/pending.locus-map.json -> skipped cleanly
  //    - card-conflicted: .locus-map/conflicted/conflicted.locus-map.json (CONFLICTING_MODEL_PINS) -> skipped cleanly
  await writeFile(path.join(lib, 'main', 'main.locus-map.json'), await makeMapText({
    id: 'main-view',
    title: 'System Atlas',
    nodes: [
      { id: 'card-alpha', label: 'Alpha', kind: 'component', sources: ['.locus-map/alpha/alpha.locus-map.json', 'src/alpha.js:1-20'] },
      { id: 'card-board', label: 'Board', kind: 'component', sources: ['.locus-map/board/board.excalidraw'] },
      { id: 'card-board-rel', label: 'Board Rel', kind: 'component', sources: ['board/board.excalidraw'] },
      { id: 'card-override', label: 'Override', kind: 'component', sources: ['.locus-map/alpha/alpha.locus-map.json'] },
      { id: 'card-ambiguous', label: 'Both', kind: 'component', sources: ['.locus-map/alpha/alpha.locus-map.json', '.locus-map/beta/beta.locus-map.json'] },
      { id: 'card-self', label: 'Self', kind: 'component', sources: ['.locus-map/main/main.locus-map.json'] },
      { id: 'card-unbuilt', label: 'Pending', kind: 'component', sources: ['.locus-map/pending/pending.locus-map.json'] },
      { id: 'card-conflicted', label: 'Conflicted', kind: 'component', sources: ['.locus-map/conflicted/conflicted.locus-map.json'] },
    ],
  }));

  await writeFile(path.join(lib, 'locus-map.toml'), [
    'version = 1',
    '',
    '[models]',
    '"conflicted/conflicted.locus-map.json" = "pin-a"',
    '',
    '[topics."conflicted"]',
    'models = { "conflicted.locus-map.json" = "pin-b" }',
    '',
    '[[links]]',
    'from = { map = "main/main.locus-map.json", view = "main-view", trigger = "card-override" }',
    'to = { map = "beta/beta.locus-map.json", view = "beta-root" }',
    '',
  ].join('\n'));

  {
    const viewer = await startMapViewer({ libraryRoot: repo, distDir, readOnly: true });
    t.after(() => viewer.close({ force: true }));
    const catalog = await createProjectClient({ url: viewer.url }).readCatalog();
    assert.deepEqual(catalog.entry, { map: 'main/main.locus-map.json', view: 'main-view' });
    const byTrigger = new Map(catalog.links.map(link => [link.from.trigger, link]));
    assert.deepEqual(byTrigger.get('card-alpha')?.to, { map: 'alpha/alpha.locus-map.json', view: 'alpha-root' });
    assert.equal(byTrigger.get('card-alpha')?.inferred, true);
    assert.deepEqual(byTrigger.get('card-board')?.to, { map: 'board/board.excalidraw', view: 'sketch' });
    assert.equal(byTrigger.get('card-board')?.inferred, true);
    assert.deepEqual(byTrigger.get('card-board-rel')?.to, { map: 'board/board.excalidraw', view: 'sketch' });
    assert.equal(byTrigger.get('card-board-rel')?.inferred, true);
    assert.deepEqual(byTrigger.get('card-override')?.to, { map: 'beta/beta.locus-map.json', view: 'beta-root' });
    assert.equal(byTrigger.get('card-override')?.inferred, undefined, 'explicit [[links]] must win over inferred source links');
    assert.equal(byTrigger.has('card-ambiguous'), false);
    assert.equal(byTrigger.has('card-self'), false);
    assert.equal(byTrigger.has('card-unbuilt'), false);
    assert.equal(byTrigger.has('card-conflicted'), false);
    // locus-map.toml is untouched!
    assert.equal((await readFile(path.join(lib, 'locus-map.toml'), 'utf8')).includes('card-alpha'), false);
  }

  // 3. Explicit locus-map.toml entry overrides main.
  await writeFile(path.join(lib, 'locus-map.toml'), [
    'version = 1',
    'entry = { map = "beta/beta.locus-map.json", view = "beta-root" }',
    '',
  ].join('\n'));
  {
    const viewer = await startMapViewer({ libraryRoot: repo, distDir, readOnly: true });
    t.after(() => viewer.close({ force: true }));
    const catalog = await createProjectClient({ url: viewer.url }).readCatalog();
    assert.deepEqual(catalog.entry, { map: 'beta/beta.locus-map.json', view: 'beta-root' });
  }

  // 4. Conflicting pins on main disqualify main as default entry AND suppress inferred links from main.
  await writeFile(path.join(lib, 'locus-map.toml'), [
    'version = 1',
    '',
    '[models]',
    '"main/main.locus-map.json" = "pin-1"',
    '',
    '[topics."main"]',
    'models = { "main.locus-map.json" = "pin-2" }',
    '',
  ].join('\n'));
  {
    const viewer = await startMapViewer({ libraryRoot: repo, distDir, readOnly: true });
    t.after(() => viewer.close({ force: true }));
    const catalog = await createProjectClient({ url: viewer.url }).readCatalog();
    assert.deepEqual(catalog.entry, { map: 'alpha/alpha.locus-map.json', view: 'alpha-root' });
    assert.equal(catalog.links.length, 0);
  }
});

test('main freshness notice tracks added/removed/renamed topics via machine-local state, protects Viewer Save, and enforces PR #38 security', async t => {
  const base = await realpath(await mkdtemp(path.join(tmpdir(), "locus main's freshness-")));
  t.after(() => rm(base, { recursive: true, force: true }));
  const stateDir = await isolateStateDir(t);

  const repo = path.join(base, 'repo');
  const distDir = path.join(base, 'dist');
  await mkdir(distDir);
  await writeFile(path.join(distDir, 'index.html'), '<!doctype html><title>Viewer</title>');

  const lib = path.join(repo, '.locus-map');
  await mkdir(path.join(lib, 'alpha'), { recursive: true });
  await writeFile(path.join(lib, 'alpha', 'alpha.locus-map.json'), await makeMapText({ id: 'alpha', title: 'Alpha' }));
  await initMainPage({ cwd: repo });

  const mainMjs = path.join(lib, 'main', 'main.mjs');
  const mainBundle = path.join(lib, 'main', 'main.locus-map.json');
  const built = await buildTopicModule({ sourcePath: mainMjs }, { build: deterministicBuild });
  assert.equal(built.publication, 'published');

  // Verify machine-local receipt lives outside repo in stateDir, never inside checkout.
  const stateFiles = await readFile(path.join(stateDir, (await import('node:fs/promises')).readdir ? (await (await import('node:fs/promises')).readdir(stateDir)).find(f => f.endsWith('.build-inputs.json')) : ''), 'utf8');
  assert.match(stateFiles, /"format":"locus-map\.main-build-inputs"/);

  // Poison main.mjs so any accidental execution by the viewer throws immediately.
  const originalTemplate = await readFile(mainMjs, 'utf8');
  await writeFile(mainMjs, 'throw new Error("Viewer MUST NEVER execute main.mjs");\n');

  // Workspace launch with registry + Personal tab.
  const personalDir = path.join(base, 'personal-maps');
  await mkdir(personalDir, { recursive: true });
  const registryFile = path.join(base, 'projects.toml');
  await writeFile(registryFile, [
    '[[projects]]',
    'name = "Repo"',
    `folder = ${JSON.stringify(lib)}`,
    `source_root = ${JSON.stringify(repo)}`,
    '',
    '[[projects]]',
    'name = "Personal"',
    `folder = ${JSON.stringify(personalDir)}`,
    '',
  ].join('\n'));

  const registry = await readProjectRegistry(repo, registryFile);
  const viewer = await startMapViewer({ registry, distDir, readOnly: true });
  t.after(() => viewer.close({ force: true }));

  const operatorToken = new URLSearchParams(new URL(viewer.url).hash.slice(1)).get('workspace');
  const operatorHeaders = { headers: { 'X-Locus-Workspace': operatorToken } };
  const client = createProjectClient({ url: viewer.url });

  // Initially fresh.
  const initialCatalog = await client.readCatalog();
  assert.equal(initialCatalog.mainFreshness.status, 'unchanged');
  assert.equal(initialCatalog.mainFreshness.sinceBuild, true);

  // Add a new topic -> Refresh shows it in catalog.documents AND marks mainFreshness project-changed!
  await mkdir(path.join(lib, 'gamma'), { recursive: true });
  await writeFile(path.join(lib, 'gamma', 'gamma.locus-map.json'), await makeMapText({ id: 'gamma', title: 'Gamma' }));

  const refreshed = await client.readCatalog({ refresh: true });
  assert.ok(refreshed.documents.some(d => d.id === 'gamma/gamma.locus-map.json'));
  assert.equal(refreshed.mainFreshness.status, 'project-changed');
  assert.equal(refreshed.mainFreshness.sinceBuild, true);
  assert.deepEqual(refreshed.mainFreshness.added, ['gamma']);
  assert.equal(refreshed.mainFreshness.command, 'locus-map build --source .locus-map/main/main.mjs');

  // /api/project/map-inputs returns the same project-changed status for operator, and 403 for shared link.
  const mapInputsUrl = `${new URL(viewer.url).origin}/api/project/map-inputs?project=${encodeURIComponent(refreshed.project)}&map=${encodeURIComponent('main/main.locus-map.json')}`;
  const opInputs = await (await fetch(mapInputsUrl, operatorHeaders)).json();
  assert.equal(opInputs.status, 'project-changed');
  assert.deepEqual(opInputs.added, ['gamma']);
  assert.equal((await fetch(mapInputsUrl)).status, 403, 'shared link must get 403 on /api/project/map-inputs');

  // Shared link catalog must NOT expose mainFreshness.
  const sharedUrl = `${new URL(viewer.url).origin}/?project=${encodeURIComponent(refreshed.project)}`;
  const sharedCatalog = await createProjectClient({ url: sharedUrl }).readCatalog();
  assert.equal(sharedCatalog.mainFreshness, undefined, 'shared link must not receive operator mainFreshness');

  // Spoofed in-repo .build-inputs.json is completely ignored.
  await writeFile(path.join(lib, 'main', '.main.locus-map.json.build-inputs.json'), JSON.stringify({
    format: 'locus-map.main-build-inputs',
    version: 1,
    libraryPath: lib,
    document: 'main/main.locus-map.json',
    sourcePath: 'main/main.mjs',
    topics: [],
    command: 'evil-injected-command',
  }));
  const afterSpoof = await (await fetch(mapInputsUrl, operatorHeaders)).json();
  assert.equal(afterSpoof.command, 'locus-map build --source .locus-map/main/main.mjs');

  // Unsafe LOCUS_MAP_STATE_DIR inside repo or library fails closed (status: 'unknown', no command, write rejected).
  const inRepoState = path.join(repo, '.evil-state');
  await mkdir(inRepoState, { recursive: true });
  const savedState = process.env.LOCUS_MAP_STATE_DIR;
  process.env.LOCUS_MAP_STATE_DIR = inRepoState;
  try {
    const blocked = await (await fetch(mapInputsUrl, operatorHeaders)).json();
    assert.deepEqual(blocked, { status: 'unknown' });
    await assert.rejects(
      recordMainCatalogSnapshot({ libraryPath: lib, repositoryPath: repo, topics: [] }),
      /outside the repository and diagram library/,
    );
  } finally {
    process.env.LOCUS_MAP_STATE_DIR = savedState;
  }

  // Simulate manual Viewer Save on main.locus-map.json, restore main.mjs, and rebuild:
  // Viewer Save edits must be preserved (candidate created, main.locus-map.json untouched, freshness stays stale!).
  await writeFile(mainMjs, originalTemplate);
  const writer = await openLocalDocument({ filePath: mainBundle });
  try {
    const openState = await writer.read();
    const edited = structuredClone(openState.bundle);
    const viewId = edited.chain.rootViewId;
    const rect = edited.scenes[viewId].elements.find(el => el.type === 'rectangle');
    rect.backgroundColor = '#ddeeff';
    const savedText = await saveChainBundle({
      model: edited.model,
      chain: edited.chain,
      scenes: edited.scenes,
      assets: new Map(Object.entries(edited.assets ?? {}).map(([k, v]) => [k, Buffer.from(v, 'base64')])),
    });
    await writer.save({ revision: openState.revision, text: savedText });
  } finally {
    await writer.close();
  }
  const manuallySaved = await readFile(mainBundle, 'utf8');

  const candidateBuild = await buildTopicModule({ sourcePath: mainMjs }, { build: deterministicBuild });
  assert.equal(candidateBuild.publication, 'candidate');
  assert.equal(await readFile(mainBundle, 'utf8'), manuallySaved, 'manual Viewer Save edits on main must be preserved');
  // Since the rebuild was only a candidate (not published), freshness remains project-changed!
  const stillStale = await (await fetch(mapInputsUrl, operatorHeaders)).json();
  assert.equal(stillStale.status, 'project-changed');

  // Rename alpha's title and test inspectMainCatalogFreshness directly for removed + changed.
  const directFreshness = await inspectMainCatalogFreshness({
    library: { path: lib, identity: (await import('../../scripts/lib/library-directory.mjs')).directoryIdentity ? await (await import('../../scripts/lib/library-directory.mjs')).directoryIdentity(lib) : null },
    repository: null,
    currentTopics: [{ slug: 'gamma', title: 'Gamma Renamed', question: null, mapPath: '.locus-map/gamma/gamma.locus-map.json', rootViewId: 'gamma', kind: 'map', status: 'available', children: [] }],
    displayBase: repo,
  });
  assert.equal(directFreshness.status, 'project-changed');
  assert.deepEqual(directFreshness.added, ['gamma']);
  assert.deepEqual(directFreshness.removed, ['alpha']);
  assert.equal(directFreshness.command, 'locus-map build --source .locus-map/main/main.mjs');

  // Standalone --local mode with Personal-like path containing apostrophe produces shell-quoted rebuild command.
  const personalMainMjs = path.join(personalDir, 'main', 'main.mjs');
  await initMainPage({ cwd: base, dir: personalDir });
  await mkdir(path.join(personalDir, 'notes'), { recursive: true });
  await writeFile(path.join(personalDir, 'notes', 'notes.locus-map.json'), await makeMapText({ id: 'notes', title: 'Notes' }));
  const personalBuilt = await buildTopicModule({ sourcePath: personalMainMjs }, { build: deterministicBuild });
  assert.equal(personalBuilt.publication, 'published');
  await mkdir(path.join(personalDir, 'ideas'), { recursive: true });
  await writeFile(path.join(personalDir, 'ideas', 'ideas.locus-map.json'), await makeMapText({ id: 'ideas', title: 'Ideas' }));
  const personalViewer = await startMapViewer({ libraryRoot: personalDir, distDir, readOnly: true });
  // Note: openProjectLibrary with libraryRoot looks for <dir>/.locus-map, so test via registry Personal tab!
  await personalViewer.close({ force: true });
  const personalTab = registry.list.find(item => item.name === 'Personal');
  const personalRes = await (await fetch(
    `${new URL(viewer.url).origin}/api/project/map-inputs?project=${encodeURIComponent(personalTab.id)}&map=${encodeURIComponent('main/main.locus-map.json')}`,
    operatorHeaders,
  )).json();
  assert.equal(personalRes.status, 'project-changed');
  assert.deepEqual(personalRes.added, ['ideas']);
  assert.ok(personalRes.command.includes("'"), `expected shell-quoted path with apostrophe, got: ${personalRes.command}`);
});
