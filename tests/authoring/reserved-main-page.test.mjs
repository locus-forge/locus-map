import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { chmod, link, lstat, mkdir, mkdtemp, open, readdir, readFile, realpath, rm, symlink, unlink, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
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
import { compileDrawSceneSource, isDrawSceneSource } from '../../src/authoring/drawSceneSource.js';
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
  const { source, materials: inlineMaterials, drawBindings } = await runMjsDiagramSource({
    filePath: sourcePath,
    bytes,
    extractMaterials: extractInlineMaterials,
    ...(project !== undefined && { project }),
  });
  let { model, chain, scene: authoredScene } = isDrawSceneSource(source)
    ? compileDrawSceneSource(source, drawBindings)
    : compileDiagramSource(source);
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
  const scene = authoredScene ?? sceneFor(projectView(model, chain, viewId));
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
    profile: 'editorial-v5',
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
  await assert.rejects(initMainPage({ cwd: evil }), /regular directory without symbolic links|traverse symbolic links/);

  // Symlinked intermediate --dir parent is rejected BEFORE creating descendants inside the target.
  const outsideTarget = await realpath(await mkdtemp(path.join(tmpdir(), 'locus-init-outside-')));
  t.after(() => rm(outsideTarget, { recursive: true, force: true }));
  await mkdir(path.join(outsideTarget, 'existing-sub'), { recursive: true });
  const linkParent = path.join(evil, 'link-parent');
  await symlink(outsideTarget, linkParent);
  await assert.rejects(
    initMainPage({ cwd: evil, dir: 'link-parent/new-lib' }),
    /regular directory without symbolic links|traverse symbolic links/,
  );
  await assert.rejects(
    initMainPage({ cwd: evil, dir: path.join(linkParent, 'existing-sub', 'nested-lib') }),
    /regular directory without symbolic links|traverse symbolic links/,
  );
  await assert.rejects(
    readFile(path.join(outsideTarget, 'new-lib', 'main', 'main.mjs')),
    { code: 'ENOENT' },
  );
  await assert.rejects(
    readFile(path.join(outsideTarget, 'existing-sub', 'nested-lib', 'main', 'main.mjs')),
    { code: 'ENOENT' },
  );

  // Forced replacement rejects a hardlinked target file.
  const hardlinkRepo = await realpath(await mkdtemp(path.join(tmpdir(), 'locus-init-hardlink-')));
  t.after(() => rm(hardlinkRepo, { recursive: true, force: true }));
  const hlInit = await initMainPage({ cwd: hardlinkRepo });
  await link(hlInit.path, path.join(hardlinkRepo, 'alias.mjs'));
  await assert.rejects(initMainPage({ cwd: hardlinkRepo, force: true }), /single-link regular file/);

  // Default template compiles cleanly for 0, 1, multi-topic, and reserved-identifier slugs (_main, constructor, prototype).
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
    [
      { slug: '_main', title: 'Underscore Main', question: null, mapPath: '.locus-map/_main/_main.locus-map.json', rootViewId: '_main', kind: 'map', status: 'available', children: [] },
      { slug: 'constructor', title: 'Constructor Topic', question: null, mapPath: '.locus-map/constructor/constructor.locus-map.json', rootViewId: 'constructor', kind: 'map', status: 'available', children: [] },
      { slug: 'prototype', title: 'Prototype Topic', question: null, mapPath: '.locus-map/prototype/prototype.locus-map.json', rootViewId: 'prototype', kind: 'map', status: 'available', children: [] },
      { slug: '__proto__', title: 'Proto Topic', question: null, mapPath: '.locus-map/__proto__/__proto__.locus-map.json', rootViewId: 'proto', kind: 'map', status: 'available', children: [] },
    ],
  ]) {
    const executed = await runMjsDiagramSource({
      filePath: first.path,
      bytes: templateBytes,
      extractMaterials: extractInlineMaterials,
      project: { name: 'Demo', title: 'Demo Architecture', folder: '.locus-map', topics },
    });
    const compiled = compileDrawSceneSource(executed.source, executed.drawBindings);
    assert.equal(compiled.model.presentationProfile, 'draw-scene-v1');
    assert.deepEqual(compiled.model.nodes.flatMap(node => node.sources ?? []), topics.map(topic => topic.mapPath));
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
    profile: 'editorial-v5',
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

  // Registered Personal-like external library with apostrophe in path produces shell-quoted rebuild command.
  const prevProjectsFile = process.env.LOCUS_MAP_PROJECTS_FILE;
  process.env.LOCUS_MAP_PROJECTS_FILE = registryFile;
  try {
    const personalMainMjs = path.join(personalDir, 'main', 'main.mjs');
    await initMainPage({ cwd: base, dir: personalDir });
    await mkdir(path.join(personalDir, 'notes'), { recursive: true });
    await writeFile(path.join(personalDir, 'notes', 'notes.locus-map.json'), await makeMapText({ id: 'notes', title: 'Notes' }));
    const personalBuilt = await buildTopicModule({ sourcePath: personalMainMjs }, { build: deterministicBuild });
    assert.equal(personalBuilt.publication, 'published');
    await mkdir(path.join(personalDir, 'ideas'), { recursive: true });
    await writeFile(path.join(personalDir, 'ideas', 'ideas.locus-map.json'), await makeMapText({ id: 'ideas', title: 'Ideas' }));
    const personalTab = registry.list.find(item => item.name === 'Personal');
    const personalRes = await (await fetch(
      `${new URL(viewer.url).origin}/api/project/map-inputs?project=${encodeURIComponent(personalTab.id)}&map=${encodeURIComponent('main/main.locus-map.json')}`,
      operatorHeaders,
    )).json();
    assert.equal(personalRes.status, 'project-changed');
    assert.deepEqual(personalRes.added, ['ideas']);
    assert.ok(personalRes.command.includes("'"), `expected shell-quoted path with apostrophe, got: ${personalRes.command}`);
  } finally {
    if (prevProjectsFile === undefined) delete process.env.LOCUS_MAP_PROJECTS_FILE;
    else process.env.LOCUS_MAP_PROJECTS_FILE = prevProjectsFile;
  }

  // Standalone --local mode with main/main.mjs (and no mapSources/taskSources):
  // operator receives #workspace= token, mainFreshness on /api/project, and 200 on /api/project/map-inputs;
  // unauthenticated shared link receives no mainFreshness and 403 on /api/project/map-inputs.
  const localViewer = await startMapViewer({ libraryRoot: repo, distDir, readOnly: true });
  t.after(() => localViewer.close({ force: true }));
  const localUrl = new URL(localViewer.url);
  const localToken = new URLSearchParams(localUrl.hash.slice(1)).get('workspace');
  assert.ok(localToken, 'standalone --local launch with main/main.mjs must issue an operator workspace token');
  const localOpCatalog = await createProjectClient({ url: localViewer.url }).readCatalog();
  assert.equal(localOpCatalog.mainFreshness?.status, 'project-changed');
  assert.equal(localOpCatalog.mainFreshness?.command, 'locus-map build --source .locus-map/main/main.mjs');
  const localMapInputsUrl = `${localUrl.origin}/api/project/map-inputs?project=${encodeURIComponent(localOpCatalog.project)}&map=${encodeURIComponent('main/main.locus-map.json')}`;
  const localOpInputsRes = await fetch(localMapInputsUrl, { headers: { 'X-Locus-Workspace': localToken } });
  assert.equal(localOpInputsRes.status, 200);
  assert.equal((await localOpInputsRes.json()).status, 'project-changed');

  const localSharedUrl = `${localUrl.origin}/?project=${encodeURIComponent(localOpCatalog.project)}`;
  const localSharedCatalog = await createProjectClient({ url: localSharedUrl }).readCatalog();
  assert.equal(localSharedCatalog.mainFreshness, undefined, 'standalone --local shared link must never leak mainFreshness');
  assert.equal((await fetch(localMapInputsUrl)).status, 403, 'standalone --local shared link must get 403 on /api/project/map-inputs');
});

test('scoped single-topic launches keep default entry, tasks-only --local serves map-inputs, and checkout boundary holds without source_root', async t => {
  const base = await realpath(await mkdtemp(path.join(tmpdir(), 'locus-main-boundaries-')));
  t.after(() => rm(base, { recursive: true, force: true }));
  await isolateStateDir(t);

  const distDir = path.join(base, 'dist');
  await mkdir(distDir);
  await writeFile(path.join(distDir, 'index.html'), '<!doctype html><title>Viewer</title>');

  // 1. Scoped single-topic launches (built AND unbuilt) resolve catalog.entry cleanly without manifest entry.
  const builtTopicDir = path.join(base, 'repo', '.locus-map', 'billing');
  const unbuiltTopicDir = path.join(base, 'repo', '.locus-map', 'pending');
  await mkdir(builtTopicDir, { recursive: true });
  await mkdir(unbuiltTopicDir, { recursive: true });
  await writeFile(path.join(builtTopicDir, 'billing.locus-map.json'), await makeMapText({ id: 'bill-root', title: 'Billing' }));
  await writeFile(path.join(unbuiltTopicDir, 'pending.mjs'), 'export default {};\n');

  const builtScoped = await startMapViewer({ topicPath: builtTopicDir, distDir, readOnly: true });
  t.after(() => builtScoped.close({ force: true }));
  assert.deepEqual((await createProjectClient({ url: builtScoped.url }).readCatalog()).entry, {
    map: 'billing.locus-map.json',
    view: 'bill-root',
  });

  const unbuiltScoped = await startMapViewer({ topicPath: unbuiltTopicDir, distDir, readOnly: true });
  t.after(() => unbuiltScoped.close({ force: true }));
  assert.deepEqual((await createProjectClient({ url: unbuiltScoped.url }).readCatalog()).entry, {
    map: 'pending.locus-map.json',
    view: 'unbuilt',
  });

  // 2. Tasks-only --local ([[taskSources]] + main/main.mjs, NO [[mapSources]]) serves 200 on /api/project/map-inputs.
  const tasksRepo = path.join(base, 'tasks-only-repo');
  const tasksLib = path.join(tasksRepo, '.locus-map');
  await mkdir(path.join(tasksRepo, '.tasks'), { recursive: true });
  await mkdir(path.join(tasksLib, 'alpha'), { recursive: true });
  await writeFile(path.join(tasksRepo, '.tasks', 'map.mjs'), 'export default {};\n');
  await writeFile(path.join(tasksLib, 'alpha', 'alpha.locus-map.json'), await makeMapText({ id: 'alpha', title: 'Alpha' }));
  await writeFile(
    path.join(tasksLib, 'locus-map.toml'),
    'version = 1\n\n[[taskSources]]\nname = "Tasks"\npath = ".tasks"\nmap = "map.mjs"\n',
  );
  await initMainPage({ cwd: tasksRepo });
  const tasksMainMjs = path.join(tasksLib, 'main', 'main.mjs');
  assert.equal((await buildTopicModule({ sourcePath: tasksMainMjs }, { build: deterministicBuild })).publication, 'published');
  await mkdir(path.join(tasksLib, 'beta'), { recursive: true });
  await writeFile(path.join(tasksLib, 'beta', 'beta.locus-map.json'), await makeMapText({ id: 'beta', title: 'Beta' }));

  const tasksViewer = await startMapViewer({
    libraryRoot: tasksRepo,
    sourceRoot: tasksRepo,
    sourceRootAuthorized: true,
    distDir,
    readOnly: true,
  });
  t.after(() => tasksViewer.close({ force: true }));
  const tasksUrl = new URL(tasksViewer.url);
  const tasksToken = new URLSearchParams(tasksUrl.hash.slice(1)).get('workspace');
  const tasksCatalog = await createProjectClient({ url: tasksViewer.url }).readCatalog();
  const tasksInputsRes = await fetch(
    `${tasksUrl.origin}/api/project/map-inputs?project=${encodeURIComponent(tasksCatalog.project)}&map=${encodeURIComponent('main/main.locus-map.json')}`,
    { headers: { 'X-Locus-Workspace': tasksToken } },
  );
  assert.equal(tasksInputsRes.status, 200, 'tasks-only --local must not return 404 on /api/project/map-inputs');
  assert.equal((await tasksInputsRes.json()).status, 'project-changed');

  // 3. Registry tab pointing at <repo>/.locus-map WITHOUT source_root still rejects LOCUS_MAP_STATE_DIR inside <repo> on read.
  const noSourceRegistryFile = path.join(base, 'no-source-projects.toml');
  await writeFile(noSourceRegistryFile, `[[projects]]\nname = "NoSource"\nfolder = ${JSON.stringify(tasksLib)}\n`);
  const noSourceRegistry = await readProjectRegistry(base, noSourceRegistryFile);
  t.after(() => noSourceRegistry.close());
  const inTasksRepoState = path.join(tasksRepo, '.sneaky-state');
  await mkdir(inTasksRepoState, { recursive: true });
  const savedState = process.env.LOCUS_MAP_STATE_DIR;
  process.env.LOCUS_MAP_STATE_DIR = inTasksRepoState;
  try {
    const blocked = await noSourceRegistry.readMapInputs(noSourceRegistry.entry, 'main/main.locus-map.json');
    assert.deepEqual(blocked, { status: 'unknown' });
    assert.equal(blocked.command, undefined);
  } finally {
    process.env.LOCUS_MAP_STATE_DIR = savedState;
  }

  // 4. Standalone --local launched WITHOUT main/main.mjs fails closed even if main/main.mjs is added after startup.
  const lateRepo = path.join(base, 'late-main-repo');
  const lateLib = path.join(lateRepo, '.locus-map');
  await mkdir(path.join(lateLib, 'alpha'), { recursive: true });
  await writeFile(path.join(lateLib, 'alpha', 'alpha.locus-map.json'), await makeMapText({ id: 'alpha', title: 'Alpha' }));
  const lateViewer = await startMapViewer({ libraryRoot: lateRepo, distDir, readOnly: true });
  t.after(() => lateViewer.close({ force: true }));
  const lateUrl = new URL(lateViewer.url);
  assert.equal(new URLSearchParams(lateUrl.hash.slice(1)).has('workspace'), true, 'standalone launch issues operator workspace token for host actions');
  await initMainPage({ cwd: lateRepo });
  await buildTopicModule({ sourcePath: path.join(lateLib, 'main', 'main.mjs') }, { build: deterministicBuild });
  await mkdir(path.join(lateLib, 'beta'), { recursive: true });
  await writeFile(path.join(lateLib, 'beta', 'beta.locus-map.json'), await makeMapText({ id: 'beta', title: 'Beta' }));
  const lateCatalog = await createProjectClient({ url: lateViewer.url }).readCatalog({ refresh: true });
  assert.equal(lateCatalog.mainFreshness, undefined, 'launch without startup main/main.mjs must fail closed and omit mainFreshness');
  const sharedLateUrl = new URL(lateUrl.href);
  sharedLateUrl.hash = '';
  const sharedLateCatalog = await createProjectClient({ url: sharedLateUrl.href }).readCatalog({ refresh: true });
  assert.equal(sharedLateCatalog.mainFreshness, undefined, 'unauthenticated shared launch must fail closed and omit mainFreshness');
});

test('simultaneous mapSources change and main project-page change are both preserved without masking', async t => {
  const repo = await realpath(await mkdtemp(path.join(tmpdir(), 'locus-main-both-notices-')));
  t.after(() => rm(repo, { recursive: true, force: true }));
  await isolateStateDir(t);

  const distDir = path.join(repo, 'dist');
  await mkdir(distDir);
  await writeFile(path.join(distDir, 'index.html'), '<!doctype html><title>Viewer</title>');

  const lib = path.join(repo, '.locus-map');
  await mkdir(path.join(lib, 'alpha'), { recursive: true });
  await writeFile(path.join(lib, 'alpha', 'alpha.locus-map.json'), await makeMapText({ id: 'alpha', title: 'Alpha' }));
  await writeFile(path.join(repo, 'data.txt'), 'v1\n');
  await writeFile(
    path.join(lib, 'locus-map.toml'),
    'version = 1\n\n[[mapSources]]\ndocument = "main/main.locus-map.json"\ninputs = ["data.txt", ".locus-map/main/main.mjs"]\n',
  );
  await initMainPage({ cwd: repo });
  assert.equal((await buildTopicModule({ sourcePath: path.join(lib, 'main', 'main.mjs') }, { build: deterministicBuild })).publication, 'published');

  const viewer = await startMapViewer({
    libraryRoot: repo,
    sourceRoot: repo,
    sourceRootAuthorized: true,
    distDir,
    readOnly: true,
  });
  t.after(() => viewer.close({ force: true }));
  const url = new URL(viewer.url);
  const token = new URLSearchParams(url.hash.slice(1)).get('workspace');
  const catalog = await createProjectClient({ url: viewer.url }).readCatalog();

  // Trigger BOTH a declared mapSources input edit AND a new project topic!
  await writeFile(path.join(repo, 'data.txt'), 'v2\n');
  await mkdir(path.join(lib, 'beta'), { recursive: true });
  await writeFile(path.join(lib, 'beta', 'beta.locus-map.json'), await makeMapText({ id: 'beta', title: 'Beta' }));

  const res = await fetch(
    `${url.origin}/api/project/map-inputs?project=${encodeURIComponent(catalog.project)}&map=${encodeURIComponent('main/main.locus-map.json')}`,
    { headers: { 'X-Locus-Workspace': token } },
  );
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.status, 'changed');
  assert.deepEqual(body.inputs, ['data.txt']);
  assert.equal(body.mainFreshness?.status, 'project-changed');
  assert.deepEqual(body.mainFreshness?.added, ['beta']);
});

test('buildProjectCatalogSnapshot caches unchanged files by stat stamp and inferLibraryContext resolves registered external libraries without unanchored guesses', async t => {
  const base = await realpath(await mkdtemp(path.join(tmpdir(), 'locus-main-cache-ctx-')));
  t.after(() => rm(base, { recursive: true, force: true }));

  // 1. Stat-keyed snapshot cache avoids rereading/reparsing unchanged files across repeated inspections.
  const extLib = path.join(base, 'external-diagrams');
  await mkdir(path.join(extLib, 'alpha'), { recursive: true });
  await mkdir(path.join(extLib, 'board'), { recursive: true });
  await mkdir(path.join(extLib, 'main'), { recursive: true });
  await mkdir(path.join(extLib, 'a', 'main'), { recursive: true });
  const alphaPath = path.join(extLib, 'alpha', 'alpha.locus-map.json');
  await writeFile(alphaPath, await makeMapText({ id: 'alpha', title: 'Alpha v1' }));
  await writeFile(path.join(extLib, 'board', 'board.excalidraw'), minimalSketch);

  const reads = [];
  const cache = new Map();
  const first = await buildProjectCatalogSnapshot(extLib, { cache, onRead: id => reads.push(id) });
  assert.deepEqual(reads.sort(), ['alpha/alpha.locus-map.json', 'board/board.excalidraw']);
  assert.equal(first.topics.find(t => t.slug === 'alpha').title, 'Alpha v1');

  reads.length = 0;
  const second = await buildProjectCatalogSnapshot(extLib, { cache, onRead: id => reads.push(id) });
  assert.deepEqual(reads, [], 'unchanged files must not be reread or reparsed across repeated polls');
  assert.deepEqual(second, first);

  // Modifying alpha reparses ONLY alpha, leaving board cached.
  await writeFile(alphaPath, await makeMapText({ id: 'alpha', title: 'Alpha v2' }));
  const third = await buildProjectCatalogSnapshot(extLib, { cache, onRead: id => reads.push(id) });
  assert.deepEqual(reads, ['alpha/alpha.locus-map.json']);
  assert.equal(third.topics.find(t => t.slug === 'alpha').title, 'Alpha v2');

  // 2. inferLibraryContext with manifest-free registered external library in projects.toml:
  //    both main/main.mjs and alpha/alpha.mjs receive { project }, while a/main/main.mjs is NOT isReservedMain.
  const registryFile = path.join(base, 'projects.toml');
  await writeFile(registryFile, [
    '[[projects]]',
    'name = "ExternalAtlas"',
    `folder = ${JSON.stringify(extLib)}`,
    '',
  ].join('\n'));
  const extMainMjs = path.join(extLib, 'main', 'main.mjs');
  const extAlphaMjs = path.join(extLib, 'alpha', 'alpha.mjs');
  const extNestedMainMjs = path.join(extLib, 'a', 'main', 'main.mjs');
  await writeFile(extMainMjs, `
export default ({ project }) => ({
  schemaVersion: 1,
  id: 'main',
  title: project.name,
  profile: 'editorial-v5',
  nodes: project.topics.map(t => ({ id: t.slug.replace(/[^a-z0-9-]+/gi, '-'), label: t.title, kind: 'component' })),
  relations: [],
  layout: { mode: 'auto' },
});
`);
  await writeFile(extAlphaMjs, `
export default ({ project }) => ({
  schemaVersion: 1,
  id: 'alpha',
  title: 'Alpha in ' + project.name,
  profile: 'editorial-v5',
  nodes: [{ id: 'n1', label: 'Topics: ' + project.topics.length, kind: 'component' }],
  relations: [],
  layout: { mode: 'auto' },
});
`);
  await writeFile(extNestedMainMjs, 'export default {};\n');

  const mainCtx = await inferLibraryContext(extMainMjs, { projectsFile: registryFile });
  assert.equal(mainCtx.libraryRoot, extLib);
  assert.equal(mainCtx.name, 'ExternalAtlas');
  assert.equal(mainCtx.isReservedMain, true);

  const siblingCtx = await inferLibraryContext(extAlphaMjs, { projectsFile: registryFile });
  assert.equal(siblingCtx.libraryRoot, extLib);
  assert.equal(siblingCtx.name, 'ExternalAtlas');
  assert.equal(siblingCtx.isReservedMain, false);

  const nestedMainCtx = await inferLibraryContext(extNestedMainMjs, { projectsFile: registryFile });
  assert.equal(nestedMainCtx.libraryRoot, extLib);
  assert.equal(nestedMainCtx.isReservedMain, false, 'nested a/main/main.mjs must not be treated as reserved root main');

  // Verify end-to-end buildTopicModule injects { project } into BOTH main/main.mjs and sibling alpha/alpha.mjs.
  await isolateStateDir(t);
  const prevReg = process.env.LOCUS_MAP_PROJECTS_FILE;
  process.env.LOCUS_MAP_PROJECTS_FILE = registryFile;
  try {
    const extMainBuilt = await buildTopicModule({ sourcePath: extMainMjs }, { build: deterministicBuild });
    assert.equal(extMainBuilt.publication, 'published');
    const extMainBundle = await loadChainBundle(await readFile(path.join(extLib, 'main', 'main.locus-map.json'), 'utf8'));
    assert.equal(extMainBundle.model.title, 'ExternalAtlas');

    await rm(alphaPath, { force: true });
    const extAlphaBuilt = await buildTopicModule({ sourcePath: extAlphaMjs }, { build: deterministicBuild });
    assert.equal(extAlphaBuilt.publication, 'published');
    const extAlphaBundle = await loadChainBundle(await readFile(alphaPath, 'utf8'));
    assert.equal(extAlphaBundle.model.title, 'Alpha in ExternalAtlas');
  } finally {
    if (prevReg === undefined) delete process.env.LOCUS_MAP_PROJECTS_FILE;
    else process.env.LOCUS_MAP_PROJECTS_FILE = prevReg;
  }

  // 3. Unanchored standalone <tmp>/main/main.mjs (not registered, not .locus-map, no locus-map.toml) returns null!
  const unanchoredDir = path.join(base, 'unanchored-tmp');
  await mkdir(path.join(unanchoredDir, 'main'), { recursive: true });
  const unanchoredMain = path.join(unanchoredDir, 'main', 'main.mjs');
  await writeFile(unanchoredMain, 'export default {};\n');
  assert.equal(await inferLibraryContext(unanchoredMain, { projectsFile: registryFile }), null);
});

test('checkout boundary rejects LOCUS_MAP_STATE_DIR inside containing repo even with narrow or separate source_root', async t => {
  const base = await realpath(await mkdtemp(path.join(tmpdir(), 'locus-main-narrow-root-')));
  t.after(() => rm(base, { recursive: true, force: true }));

  const repo = path.join(base, 'monorepo');
  const lib = path.join(repo, '.locus-map');
  const narrowRoot = path.join(repo, 'packages', 'app');
  const separateRoot = path.join(base, 'external-src');
  const leakedState = path.join(repo, '.leaked-state');
  const distDir = path.join(base, 'dist');
  await mkdir(path.join(lib, 'alpha'), { recursive: true });
  await mkdir(narrowRoot, { recursive: true });
  await mkdir(separateRoot, { recursive: true });
  await mkdir(leakedState, { recursive: true });
  await mkdir(distDir, { recursive: true });
  await writeFile(path.join(distDir, 'index.html'), '<!doctype html><div id="root"></div>');
  await writeFile(path.join(lib, 'alpha', 'alpha.locus-map.json'), await makeMapText({ id: 'alpha', title: 'Alpha' }));
  await initMainPage({ cwd: repo });

  const prevState = process.env.LOCUS_MAP_STATE_DIR;
  process.env.LOCUS_MAP_STATE_DIR = leakedState;
  t.after(() => {
    if (prevState === undefined) delete process.env.LOCUS_MAP_STATE_DIR;
    else process.env.LOCUS_MAP_STATE_DIR = prevState;
  });

  // 1. Write side: both narrow source_root (packages/app) and separate source_root reject LOCUS_MAP_STATE_DIR inside monorepo.
  const sampleTopics = [{
    slug: 'alpha',
    title: 'Alpha',
    mapPath: '.locus-map/alpha/alpha.locus-map.json',
    kind: 'map',
    status: 'available',
    children: [],
  }];
  await assert.rejects(
    () => recordMainCatalogSnapshot({
      libraryPath: lib,
      repositoryPath: narrowRoot,
      topics: sampleTopics,
    }),
    /outside the repository and diagram library/i,
  );
  await assert.rejects(
    () => recordMainCatalogSnapshot({
      libraryPath: lib,
      repositoryPath: separateRoot,
      topics: sampleTopics,
    }),
    /outside the repository and diagram library/i,
  );

  // 2. Read side: build using an outside state dir, then point LOCUS_MAP_STATE_DIR inside monorepo on registry read with narrow source_root.
  const validState = path.join(base, 'valid-state');
  await mkdir(validState, { recursive: true });
  process.env.LOCUS_MAP_STATE_DIR = validState;
  const built = await buildTopicModule(
    { sourcePath: path.join(lib, 'main', 'main.mjs'), sourceRoot: narrowRoot },
    { build: deterministicBuild },
  );
  assert.equal(built.publication, 'published');

  process.env.LOCUS_MAP_STATE_DIR = leakedState;
  const projectsFile = path.join(base, 'projects.toml');
  await writeFile(projectsFile, [
    '[[projects]]',
    'name = "Monorepo"',
    `folder = ${JSON.stringify(lib)}`,
    `source_root = ${JSON.stringify(narrowRoot)}`,
    '',
  ].join('\n'));
  const registry = await readProjectRegistry(narrowRoot, projectsFile);
  t.after(() => registry.close());
  const projectId = registry.list.find(item => item.name === 'Monorepo').id;
  const freshness = await registry.readMapInputs(projectId, 'main/main.locus-map.json');
  assert.equal(freshness.status, 'unknown', 'narrow source_root must still enforce containing .locus-map checkout boundary on receipt read');

  // 3. Separate --source-root: BOTH containing checkout AND separate source_root reject LOCUS_MAP_STATE_DIR on build write AND standalone read.
  const leakedInSeparate = path.join(separateRoot, '.leaked-state');
  await mkdir(leakedInSeparate, { recursive: true });
  for (const [label, forbiddenState] of [
    ['containing checkout', leakedState],
    ['separate --source-root', leakedInSeparate],
  ]) {
    process.env.LOCUS_MAP_STATE_DIR = forbiddenState;
    const warnedBuild = await buildTopicModule(
      { sourcePath: path.join(lib, 'main', 'main.mjs'), sourceRoot: separateRoot },
      { build: deterministicBuild },
    );
    assert.match(
      warnedBuild.publicationWarning ?? '',
      /outside the repository and diagram library/i,
      `buildTopicModule must reject LOCUS_MAP_STATE_DIR inside ${label}`,
    );
    assert.deepEqual(await readdir(forbiddenState), [], `no receipt may be written inside ${label}`);
  }

  process.env.LOCUS_MAP_STATE_DIR = validState;
  const standalone = await startMapViewer({
    libraryRoot: repo,
    sourceRoot: separateRoot,
    sourceRootAuthorized: true,
    distDir,
    readOnly: true,
  });
  t.after(() => standalone.close({ force: true }));
  const standaloneUrl = new URL(standalone.url);
  const standaloneToken = new URLSearchParams(standaloneUrl.hash.slice(1)).get('workspace');
  const standaloneCatalog = await createProjectClient({ url: standalone.url }).readCatalog();

  for (const [label, forbiddenState] of [
    ['containing checkout', leakedState],
    ['separate --source-root', leakedInSeparate],
  ]) {
    process.env.LOCUS_MAP_STATE_DIR = forbiddenState;
    const res = await fetch(
      `${standaloneUrl.origin}/api/project/map-inputs?project=${encodeURIComponent(standaloneCatalog.project)}&map=${encodeURIComponent('main/main.locus-map.json')}`,
      { headers: { 'X-Locus-Workspace': standaloneToken } },
    );
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'unknown', `standalone viewer with separate --source-root must reject LOCUS_MAP_STATE_DIR inside ${label}`);
  }

  // 4. Symlinked --source-root alias: state dir inside the real source root is rejected on BOTH build write AND standalone read.
  const separateLink = path.join(base, 'separate-src-symlink');
  await symlink(separateRoot, separateLink);
  process.env.LOCUS_MAP_STATE_DIR = leakedInSeparate;
  const warnedAliasBuild = await buildTopicModule(
    { sourcePath: path.join(lib, 'main', 'main.mjs'), sourceRoot: separateLink },
    { build: deterministicBuild },
  );
  assert.match(
    warnedAliasBuild.publicationWarning ?? '',
    /outside the repository and diagram library/i,
    'buildTopicModule must canonicalize symlinked --source-root and reject LOCUS_MAP_STATE_DIR inside the real source dir',
  );
  assert.deepEqual(await readdir(leakedInSeparate), [], 'no receipt may be written inside the real source dir via symlinked --source-root');

  process.env.LOCUS_MAP_STATE_DIR = validState;
  const aliasStandalone = await startMapViewer({
    libraryRoot: repo,
    sourceRoot: separateLink,
    sourceRootAuthorized: true,
    distDir,
    readOnly: true,
  });
  t.after(() => aliasStandalone.close({ force: true }));
  const aliasUrl = new URL(aliasStandalone.url);
  const aliasToken = new URLSearchParams(aliasUrl.hash.slice(1)).get('workspace');
  const aliasCatalog = await createProjectClient({ url: aliasStandalone.url }).readCatalog();

  process.env.LOCUS_MAP_STATE_DIR = leakedInSeparate;
  const aliasRes = await fetch(
    `${aliasUrl.origin}/api/project/map-inputs?project=${encodeURIComponent(aliasCatalog.project)}&map=${encodeURIComponent('main/main.locus-map.json')}`,
    { headers: { 'X-Locus-Workspace': aliasToken } },
  );
  assert.equal(aliasRes.status, 200);
  const aliasBody = await aliasRes.json();
  assert.equal(
    aliasBody.status,
    'unknown',
    'standalone viewer with symlinked --source-root must reject LOCUS_MAP_STATE_DIR inside the real source directory',
  );
});

test('initMainPage stages first creation and --force atomically, checks staged identity, and allows /tmp/<new-dir>', async t => {
  const base = await realpath(await mkdtemp(path.join(tmpdir(), 'locus-init-staged-')));
  t.after(() => rm(base, { recursive: true, force: true }));

  // 1. Write failure during first creation leaves NO partial main.mjs and NO leftover temp files; retry succeeds.
  const repoFail = path.join(base, 'fail-write');
  await mkdir(repoFail, { recursive: true });
  await assert.rejects(
    () => initMainPage({
      cwd: repoFail,
      io: {
        open: async (filePath, flags, mode) => {
          const handle = await open(filePath, flags, mode);
          return {
            writeFile: async () => { throw new Error('injected disk write failure'); },
            sync: () => handle.sync(),
            stat: () => handle.stat(),
            close: () => handle.close(),
          };
        },
      },
    }),
    /injected disk write failure/,
  );
  const mainDirFail = path.join(repoFail, '.locus-map', 'main');
  assert.deepEqual(await readdir(mainDirFail), [], 'failed staged first creation must leave neither main.mjs nor .tmp files');
  const retried = await initMainPage({ cwd: repoFail });
  assert.equal((await lstat(retried.path)).nlink, 1);

  // 2. Concurrent creation before link() does not clobber existing main.mjs and cleans up temp.
  const repoRace = path.join(base, 'concurrent-create');
  await mkdir(repoRace, { recursive: true });
  const targetRace = path.join(repoRace, '.locus-map', 'main', 'main.mjs');
  await assert.rejects(
    () => initMainPage({
      cwd: repoRace,
      io: {
        link: async (tempPath, destPath) => {
          await writeFile(destPath, '// concurrent author\n');
          return link(tempPath, destPath);
        },
      },
    }),
    /Refusing to overwrite existing/,
  );
  assert.equal(await readFile(targetRace, 'utf8'), '// concurrent author\n');
  assert.deepEqual(await readdir(path.dirname(targetRace)), ['main.mjs']);

  // 3. Staged temp identity / single-link check rejects tampered temp on BOTH first creation and --force,
  //    and finally NEVER unlinks a replacement or multi-link file at the staged path.
  const repoTamper = path.join(base, 'tamper-staged');
  await mkdir(repoTamper, { recursive: true });
  const hijackLink = path.join(base, 'hijack-hardlink');
  let hardlinkedTempPath = null;
  await assert.rejects(
    () => initMainPage({
      cwd: repoTamper,
      io: {
        lstat: async filePath => {
          if (path.basename(filePath).startsWith('.main-init-') && !hardlinkedTempPath) {
            hardlinkedTempPath = filePath;
            await link(filePath, hijackLink);
          }
          return lstat(filePath);
        },
      },
    }),
    /Staged file .* changed before publication/,
  );
  const mainDirTamper = path.join(repoTamper, '.locus-map', 'main');
  assert.ok(!(await readdir(mainDirTamper)).includes('main.mjs'));
  await rm(hardlinkedTempPath, { force: true });
  await rm(hijackLink, { force: true });

  // Replacement file at the staged path must survive rejection intact (finally verifies captured dev:ino before unlink).
  let replacedTempPath = null;
  await assert.rejects(
    () => initMainPage({
      cwd: repoTamper,
      io: {
        lstat: async filePath => {
          if (path.basename(filePath).startsWith('.main-init-') && !replacedTempPath) {
            replacedTempPath = filePath;
            await unlink(filePath);
            await writeFile(filePath, '// unrelated replacement file\n');
          }
          return lstat(filePath);
        },
      },
    }),
    /Staged file .* changed before publication/,
  );
  assert.ok(replacedTempPath, 'expected staged temp path to be observed');
  assert.equal(
    await readFile(replacedTempPath, 'utf8'),
    '// unrelated replacement file\n',
    'replacement file at staged path must survive rejection intact',
  );
  assert.ok(!(await readdir(mainDirTamper)).includes('main.mjs'));
  await rm(replacedTempPath, { force: true });

  const initial = await initMainPage({ cwd: repoTamper });
  await writeFile(initial.path, '// custom before force\n');
  let forceHardlinkedTemp = null;
  await assert.rejects(
    () => initMainPage({
      cwd: repoTamper,
      force: true,
      io: {
        lstat: async filePath => {
          if (path.basename(filePath).startsWith('.main-init-') && !forceHardlinkedTemp) {
            forceHardlinkedTemp = filePath;
            await link(filePath, hijackLink);
          }
          return lstat(filePath);
        },
      },
    }),
    /Staged file .* changed before publication/,
  );
  assert.equal(await readFile(initial.path, 'utf8'), '// custom before force\n', '--force must not replace target when staged file identity fails');
  await rm(forceHardlinkedTemp, { force: true });
  await rm(hijackLink, { force: true });

  // 4. Passing /tmp/<new-dir> works uniformly on macOS (/tmp -> /private/tmp) while rejecting real symlink ancestors.
  const tmpNewDir = path.join('/tmp', `locus-init-tmp-${randomUUID()}`);
  t.after(() => rm(tmpNewDir, { recursive: true, force: true }));
  const createdInTmp = await initMainPage({ cwd: base, dir: tmpNewDir });
  assert.equal((await lstat(createdInTmp.path)).nlink, 1);

  const realUnderTmp = path.join(tmpNewDir, 'real-sub');
  const linkUnderTmp = path.join(tmpNewDir, 'link-sub');
  await mkdir(realUnderTmp, { recursive: true });
  await symlink(realUnderTmp, linkUnderTmp);
  await assert.rejects(
    () => initMainPage({ cwd: base, dir: path.join(linkUnderTmp, 'nested-new') }),
    /symbolic link/i,
  );
});

test('mainFreshness scan failure is caught independently and preserves declared mapInputs in standalone and registry modes', async t => {
  const base = await realpath(await mkdtemp(path.join(tmpdir(), 'locus-main-scan-err-')));
  const repo = path.join(base, 'repo');
  const lib = path.join(repo, '.locus-map');
  const distDir = path.join(base, 'dist');
  const alphaDir = path.join(lib, 'alpha');
  let standalone;
  let registry;
  let failedOpenRegistry;
  t.after(async () => {
    await chmod(alphaDir, 0o755).catch(() => {});
    await standalone?.close({ force: true });
    await registry?.close();
    await failedOpenRegistry?.close();
    await rm(base, { recursive: true, force: true });
  });
  await isolateStateDir(t);

  await mkdir(alphaDir, { recursive: true });
  await mkdir(distDir, { recursive: true });
  await writeFile(path.join(distDir, 'index.html'), '<!doctype html><div id="root"></div>');
  await writeFile(path.join(repo, 'data.txt'), 'v1\n');
  await writeFile(path.join(alphaDir, 'alpha.locus-map.json'), await makeMapText({ id: 'alpha', title: 'Alpha' }));
  await writeFile(
    path.join(lib, 'locus-map.toml'),
    'version = 1\n\n[[mapSources]]\ndocument = "main/main.locus-map.json"\ninputs = ["data.txt", ".locus-map/main/main.mjs"]\n',
  );
  await initMainPage({ cwd: repo });
  assert.equal((await buildTopicModule({ sourcePath: path.join(lib, 'main', 'main.mjs') }, { build: deterministicBuild })).publication, 'published');

  // 1. Standalone --local viewer.
  standalone = await startMapViewer({
    libraryRoot: repo,
    sourceRoot: repo,
    sourceRootAuthorized: true,
    distDir,
    readOnly: true,
  });
  const standaloneUrl = new URL(standalone.url);
  const standaloneToken = new URLSearchParams(standaloneUrl.hash.slice(1)).get('workspace');
  const standaloneCatalog = await createProjectClient({ url: standalone.url }).readCatalog();

  // 2. Registry viewer.
  const projectsFile = path.join(base, 'projects.toml');
  await writeFile(projectsFile, [
    '[[projects]]',
    'name = "Repo"',
    `folder = ${JSON.stringify(lib)}`,
    `source_root = ${JSON.stringify(repo)}`,
    '',
  ].join('\n'));
  registry = await readProjectRegistry(repo, projectsFile);
  const regProjectId = registry.list.find(item => item.name === 'Repo').id;
  // Prime opening so registry has initialized the project context.
  await registry.get(regProjectId);

  // Record a build receipt for declared mapSources so a second registry observes `unchanged-since-build`.
  const artifactBuildDir = path.join(lib, 'main', 'artifacts', 'build-1');
  const artifactBundle = path.join(artifactBuildDir, 'main.locus-map.json');
  await mkdir(artifactBuildDir, { recursive: true });
  await writeFile(artifactBundle, await readFile(path.join(lib, 'main', 'main.locus-map.json')));
  const finishRecord = await registry.startMapInputRecord('main/main.locus-map.json', {
    source: path.join(lib, 'main', 'main.mjs'),
    'out-dir': artifactBuildDir,
  });
  await finishRecord(artifactBundle);

  // 3. Fresh registry whose cached `item.opening` REJECTS while declared inputs are `unchanged-since-build`.
  failedOpenRegistry = await readProjectRegistry(repo, projectsFile);
  const failedRegProjectId = failedOpenRegistry.list.find(item => item.name === 'Repo').id;
  await chmod(alphaDir, 0o000);
  try {
    await assert.rejects(() => failedOpenRegistry.get(failedRegProjectId));
    const unchangedBody = await failedOpenRegistry.readMapInputs(failedRegProjectId, 'main/main.locus-map.json');
    assert.equal(unchangedBody.status, 'unchanged-since-build', 'rejected item.opening must not discard unchanged-since-build');
    assert.equal(typeof unchangedBody.diskVersion, 'string');
    assert.deepEqual(unchangedBody.mainFreshness, { status: 'unknown' });
  } finally {
    await chmod(alphaDir, 0o755).catch(() => {});
  }

  // Modify declared mapSources input AND make alphaDir unreadable so inspectMainFreshness() throws EACCES.
  await writeFile(path.join(repo, 'data.txt'), 'v2\n');
  await chmod(alphaDir, 0o000);
  try {
    const standaloneRes = await fetch(
      `${standaloneUrl.origin}/api/project/map-inputs?project=${encodeURIComponent(standaloneCatalog.project)}&map=${encodeURIComponent('main/main.locus-map.json')}`,
      { headers: { 'X-Locus-Workspace': standaloneToken } },
    );
    assert.equal(standaloneRes.status, 200);
    const standaloneBody = await standaloneRes.json();
    assert.equal(standaloneBody.status, 'changed');
    assert.deepEqual(standaloneBody.inputs, ['data.txt']);
    assert.deepEqual(standaloneBody.mainFreshness, { status: 'unknown' });

    const regBody = await registry.readMapInputs(regProjectId, 'main/main.locus-map.json');
    assert.equal(regBody.status, 'changed');
    assert.deepEqual(regBody.inputs, ['data.txt']);
    assert.deepEqual(regBody.mainFreshness, { status: 'unknown' });
  } finally {
    await chmod(alphaDir, 0o755).catch(() => {});
  }
});

test('inferLibraryContext compares Personal and registered libraries by path depth (explicit wins on tie)', async t => {
  const base = await realpath(await mkdtemp(path.join(tmpdir(), 'locus-main-personal-depth-')));
  t.after(() => rm(base, { recursive: true, force: true }));

  const fakeHome = path.join(base, 'home');
  const personalMaps = path.join(fakeHome, '.locus-map', 'maps');
  const nestedLib = path.join(personalMaps, 'nested-team');
  await mkdir(path.join(personalMaps, 'main'), { recursive: true });
  await mkdir(path.join(nestedLib, 'main'), { recursive: true });
  const personalMain = path.join(personalMaps, 'main', 'main.mjs');
  const nestedMain = path.join(nestedLib, 'main', 'main.mjs');
  await writeFile(personalMain, 'export default {};\n');
  await writeFile(nestedMain, 'export default {};\n');

  const projectsFile = path.join(base, 'projects.toml');
  await writeFile(projectsFile, [
    '[[projects]]',
    'name = "NestedTeam"',
    `folder = ${JSON.stringify(nestedLib)}`,
    '',
  ].join('\n'));

  const prevHome = process.env.HOME;
  process.env.HOME = fakeHome;
  t.after(() => {
    if (prevHome === undefined) delete process.env.HOME;
    else process.env.HOME = prevHome;
  });

  // Registered library nested inside Personal wins by depth and marks its own main/main.mjs as reserved main.
  const nestedCtx = await inferLibraryContext(nestedMain, { projectsFile });
  assert.equal(nestedCtx.libraryRoot, nestedLib);
  assert.equal(nestedCtx.name, 'NestedTeam');
  assert.equal(nestedCtx.isReservedMain, true);

  // Personal's own main/main.mjs still resolves to Personal.
  const personalCtx = await inferLibraryContext(personalMain, { projectsFile });
  assert.equal(personalCtx.libraryRoot, personalMaps);
  assert.equal(personalCtx.name, 'Personal');
  assert.equal(personalCtx.isReservedMain, true);

  // On exact depth tie (Personal folder explicitly registered), explicit registration wins.
  await writeFile(projectsFile, [
    '[[projects]]',
    'name = "ExplicitPersonal"',
    `folder = ${JSON.stringify(personalMaps)}`,
    '',
    '[[projects]]',
    'name = "NestedTeam"',
    `folder = ${JSON.stringify(nestedLib)}`,
    '',
  ].join('\n'));
  const tieCtx = await inferLibraryContext(personalMain, { projectsFile });
  assert.equal(tieCtx.libraryRoot, personalMaps);
  assert.equal(tieCtx.name, 'ExplicitPersonal');
  assert.equal(tieCtx.isReservedMain, true);
});
