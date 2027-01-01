import assert from 'node:assert/strict';
import test from 'node:test';
import { copyFile, mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Scene } from '@locus-forge/locus-draw';
import { compileDiagramSource, parseDiagramSourceText, validateDiagramSource } from '../../src/authoring/diagramSource.js';
import { compileDrawSceneSource, prepareDrawSceneExport, validateDrawSceneSource } from '../../src/authoring/drawSceneSource.js';
import { bindPlantumlScene } from '../../src/authoring/plantumlBindings.js';
import { evaluateInspectorPolicy } from '../../src/authoring/inspectorPolicy.js';
import { buildDiagram } from '../../src/authoring/buildDiagram.mjs';
import { applyReadingMaterialsToModel, packageNodeAdrFiles } from '../../src/authoring/readDetailsFiles.mjs';
import { validateAuthorNodeAdrs } from '../../src/authoring/nodeAdrs.js';
import { parseLibraryManifest } from '../../scripts/lib/library-manifest.mjs';
import { prepareBuildInputRecord } from '../../scripts/lib/project-map-inputs.mjs';
import { originalMaterials } from '../../scripts/lib/original-materials.mjs';
import { loadChainBundle, saveChainBundle } from '../../src/bundle/chain.js';
import { isolateStateDir } from '../helpers/local-state.mjs';

const pngFixture = new URL('../fixtures/contract/assets/request-flow.png', import.meta.url);

test('schema-v1 parse/validate/compile supports node coverage and ADRs while preserving security and retired-profile checks', () => {
  const raw = {
    schemaVersion: 1,
    id: 'billing-c4',
    title: 'Billing Architecture',
    question: 'Which decisions govern billing?',
    profile: 'c4-reference-v1',
    layout: { mode: 'auto' },
    nodes: [
      {
        id: 'api',
        label: 'Billing API',
        kind: 'component',
        body: 'Accepts charge requests.',
        coverage: ['Charge intake', 'Idempotency checks'],
        adrs: [
          {
            id: 'ADR-014',
            title: 'Store idempotency keys in PostgreSQL',
            status: 'accepted',
            summary: 'Keep retry keys transactional with charge rows.',
            covers: 'POST /charges deduplication',
            sourcePath: 'docs/adr/ADR-014.md#decision',
          },
        ],
      },
    ],
    relations: [],
  };

  const parsed = parseDiagramSourceText(JSON.stringify(raw));
  assert.deepEqual(parsed.nodes[0].coverage, ['Charge intake', 'Idempotency checks']);
  assert.equal(parsed.nodes[0].adrs[0].sourcePath, 'docs/adr/ADR-014.md#decision');
  assert.equal(Object.isFrozen(parsed.nodes[0].adrs), true);

  const validated = validateDiagramSource(raw);
  assert.deepEqual(validated.nodes[0].adrs, parsed.nodes[0].adrs);

  const compiled = compileDiagramSource(validated);
  const node = compiled.model.nodes[0];
  assert.deepEqual(node.coverage, ['Charge intake', 'Idempotency checks']);
  assert.deepEqual(node.adrs, [{
    id: 'ADR-014',
    title: 'Store idempotency keys in PostgreSQL',
    status: 'accepted',
    summary: 'Keep retry keys transactional with charge rows.',
    covers: 'POST /charges deduplication',
    sourcePath: 'docs/adr/ADR-014.md',
    fragment: 'decision',
  }]);

  // Getter on adrs/coverage is rejected without invoking it.
  let invoked = false;
  const getterSource = structuredClone(raw);
  Object.defineProperty(getterSource.nodes[0], 'adrs', {
    enumerable: true,
    get() { invoked = true; return []; },
  });
  assert.throws(() => validateDiagramSource(getterSource), err => err.diagnostics?.some(d => d.code === 'JSON_VALUE_REQUIRED'));
  assert.equal(invoked, false);

  // Duplicate JSON key diagnostic is preserved.
  const dupJson = '{"schemaVersion":1,"id":"a","id":"b","title":"T","profile":"c4-reference-v1","layout":{"mode":"auto"},"nodes":[{"id":"api","label":"API","coverage":"Scope"}],"relations":[]}';
  assert.throws(() => parseDiagramSourceText(dupJson), err => err.diagnostics?.some(d => /DUPLICATE/u.test(d.code)));

  // Retired profile diagnostic is preserved.
  const retired = { ...structuredClone(raw), profile: 'editorial-v4' };
  assert.throws(() => validateDiagramSource(retired), err => err.diagnostics?.some(d => d.code === 'PROFILE_RETIRED'));

  // Non-.md sourcePath and forged fileId are refused.
  const nonMd = structuredClone(raw);
  nonMd.nodes[0].adrs[0].sourcePath = 'docs/adr/ADR-014.txt';
  assert.throws(() => validateDiagramSource(nonMd), err => err.diagnostics?.some(d => d.code === 'INVALID_VALUE'));

  const forged = structuredClone(raw);
  forged.nodes[0].adrs[0].fileId = 'adr-1';
  assert.throws(() => validateDiagramSource(forged), err => err.diagnostics?.some(d => d.code === 'UNKNOWN_FIELD'));

  // Named properties on nodes[] are rejected even when a node carries coverage or adrs.
  const extendedNodes = structuredClone(raw);
  extendedNodes.nodes.extra = 1;
  assert.throws(
    () => validateDiagramSource(extendedNodes),
    err => err.diagnostics?.some(d => d.code === 'JSON_VALUE_REQUIRED' && d.path === '/nodes'),
  );
  assert.throws(
    () => compileDiagramSource(extendedNodes),
    err => err.diagnostics?.some(d => d.code === 'JSON_VALUE_REQUIRED' && d.path === '/nodes'),
  );

  // Direct validateAuthorNodeAdrs rejects sparse/extended arrays before mapping.
  const extendedAdrs = [{ id: 'ADR-014', title: 'Decision', status: 'accepted' }];
  extendedAdrs.extra = 1;
  assert.equal(validateAuthorNodeAdrs(extendedAdrs, '/nodes/0/adrs')[0].code, 'INVALID_TYPE');
  const balancedAdrs = [];
  balancedAdrs[1] = { id: 'ADR-014', title: 'Decision', status: 'accepted' };
  balancedAdrs.extra = 1;
  assert.equal(validateAuthorNodeAdrs(balancedAdrs, '/nodes/0/adrs')[0].code, 'INVALID_TYPE');
});

test('draw-scene-v1 validates and compiles node coverage and ADRs with #fragment splitting', () => {
  const scene = new Scene({ style: 'default', seed: 3 });
  const box = scene.rect(40, 40, 240, 110);
  const label = scene.text(60, 72, 'Billing API', { width: 200, size: 18, family: 2 });
  scene.group([box, label]);

  const raw = {
    profile: 'draw-scene-v1',
    id: 'draw-adr',
    title: 'Draw ADR Map',
    scene,
    nodes: [
      {
        id: 'api',
        label: 'Billing API',
        elements: [box, label],
        details: 'Owns charge ingestion.',
        coverage: 'Charge ingestion boundary',
        adrs: [
          {
            id: 'ADR-001',
            title: 'Prefer PostgreSQL',
            status: 'accepted',
            sourcePath: 'docs/adr/ADR-001.md#rationale',
          },
        ],
      },
    ],
    relations: [],
  };

  const { source, drawBindings } = prepareDrawSceneExport(raw);
  const validated = validateDrawSceneSource(source, drawBindings);
  const compiled = compileDrawSceneSource(validated, drawBindings, { validated: true });
  assert.equal(compiled.model.nodes[0].coverage, 'Charge ingestion boundary');
  assert.deepEqual(compiled.model.nodes[0].adrs, [{
    id: 'ADR-001',
    title: 'Prefer PostgreSQL',
    status: 'accepted',
    sourcePath: 'docs/adr/ADR-001.md',
    fragment: 'rationale',
  }]);
});

test('plantumlBindings forwards coverage and adrs onto generated draw-scene-v1 nodes', () => {
  const rawScene = {
    type: 'excalidraw',
    version: 2,
    elements: [
      {
        id: 'rect-1',
        type: 'rectangle',
        x: 20,
        y: 20,
        width: 180,
        height: 80,
        groupIds: ['g1'],
        customData: { plantuml: { kind: 'entity', name: 'BillingApi', part: 'shape' } },
      },
      {
        id: 'text-1',
        type: 'text',
        x: 40,
        y: 45,
        width: 140,
        height: 24,
        text: 'Billing API',
        groupIds: ['g1'],
        customData: { plantuml: { kind: 'entity', name: 'BillingApi', part: 'label' } },
      },
    ],
    appState: {},
    files: {},
  };
  const lines = ['@startuml', 'Component(BillingApi, "Billing API")', '@enduml'];
  const bound = bindPlantumlScene({
    plantuml: 'diagram.puml',
    id: 'puml-adr',
    title: 'PlantUML ADRs',
    objects: {
      BillingApi: {
        details: 'Handles charges.',
        coverage: ['Charge intake'],
        adrs: [{ id: 'ADR-002', title: 'Webhook signing', status: 'proposed', sourcePath: 'docs/adr/ADR-002.md#signing' }],
      },
    },
  }, rawScene, lines);

  assert.deepEqual(bound.source.nodes[0].coverage, ['Charge intake']);
  assert.equal(bound.source.nodes[0].adrs[0].id, 'ADR-002');
  const compiled = compileDrawSceneSource(bound.source, bound.drawBindings);
  assert.equal(compiled.model.nodes[0].adrs[0].sourcePath, 'docs/adr/ADR-002.md');
  assert.equal(compiled.model.nodes[0].adrs[0].fragment, 'signing');
});

test('library-manifest parses valid [[adrs]] tables and rejects invalid entries', () => {
  const manifest = parseLibraryManifest(`
version = 1
title = "Architecture"

[[adrs]]
id = "ADR-014"
title = "Store idempotency keys in PostgreSQL"
status = "accepted"
summary = "Use transactional key storage."
covers = "Default scope"
sourcePath = "docs/adr/ADR-014.md#decision"

[[adrs.targets]]
node = "billing_api"
topic = "billing"
covers = ["Charge intake", "24h deduplication"]

[[adrs.targets]]
node = "worker"
map = "billing/billing.locus-map.json"
`);
  assert.equal(manifest.adrs.length, 1);
  assert.equal(manifest.adrs[0].sourcePath, 'docs/adr/ADR-014.md');
  assert.equal(manifest.adrs[0].fragment, 'decision');
  assert.equal(manifest.adrs[0].targets.length, 2);
  assert.deepEqual(manifest.adrs[0].targets[0].covers, ['Charge intake', '24h deduplication']);

  assert.throws(() => parseLibraryManifest(`
[[adrs]]
id = "ADR-001"
title = "No targets"
status = "accepted"
targets = []
`), /targets/);

  assert.throws(() => parseLibraryManifest(`
[[adrs]]
id = "ADR-001"
title = "One"
status = "accepted"
targets = [{ node = "a" }]

[[adrs]]
id = "ADR-001"
title = "Duplicate"
status = "proposed"
targets = [{ node = "b" }]
`), /Duplicate library ADR/);

  assert.throws(() => parseLibraryManifest(`
[[adrs]]
id = "ADR-001"
title = "Bad ext"
status = "accepted"
sourcePath = "docs/adr/ADR-001.pdf"
targets = [{ node = "a" }]
`), /\.md/);
});

test('packageNodeAdrFiles deduplicates ADR Markdown + images, keeps reading.items empty, passes inspectorPolicy, and exposes originalMaterials actions', async t => {
  const repo = await realpath(await mkdtemp(join(tmpdir(), 'map-adr-pkg-')));
  t.after(() => rm(repo, { recursive: true, force: true }));
  await mkdir(join(repo, 'docs/adr/img'), { recursive: true });
  await mkdir(join(repo, '.locus-map/billing/materials'), { recursive: true });
  await copyFile(pngFixture, join(repo, 'docs/adr/img/flow.png'));
  await writeFile(join(repo, 'docs/adr/ADR-014.md'), '# ADR-014\n\n## Decision\n\nUse Postgres.\n\n![Flow](img/flow.png)\n');
  await writeFile(join(repo, '.locus-map/billing/materials/topic-adr.md'), '# ADR-020\n\nLocal decision.\n');

  const scene = new Scene({ style: 'default', seed: 11 });
  const aBox = scene.rect(40, 40, 220, 100);
  const aText = scene.text(60, 72, 'Billing API', { width: 180, size: 18, family: 2 });
  scene.group([aBox, aText]);
  const bBox = scene.rect(320, 40, 220, 100);
  const bText = scene.text(340, 72, 'Billing Worker', { width: 180, size: 18, family: 2 });
  scene.group([bBox, bText]);
  const { source, drawBindings } = prepareDrawSceneExport({
    profile: 'draw-scene-v1',
    id: 'billing',
    title: 'Billing',
    scene,
    nodes: [
      {
        id: 'api',
        label: 'Billing API',
        elements: [aBox, aText],
        details: 'Accepts requests.',
        adrs: [
          { id: 'ADR-014', title: 'Use Postgres', status: 'accepted', sourcePath: 'docs/adr/ADR-014.md#decision' },
          { id: 'ADR-020', title: 'Topic ADR', status: 'proposed', sourcePath: 'materials/topic-adr.md' },
        ],
      },
      {
        id: 'worker',
        label: 'Billing Worker',
        elements: [bBox, bText],
        details: 'Processes settlements.',
        adrs: [
          { id: 'ADR-014', title: 'Use Postgres', status: 'accepted', sourcePath: 'docs/adr/ADR-014.md#decision' },
        ],
      },
    ],
    relations: [],
  });
  const compiled = compileDrawSceneSource(source, drawBindings);
  const packaged = await packageNodeAdrFiles({
    model: compiled.model,
    baseDir: join(repo, '.locus-map/billing'),
    sourceRoot: repo,
    explicitSourceRoot: true,
  });
  const boundModel = applyReadingMaterialsToModel(compiled.model, packaged);
  const apiAdrs = boundModel.nodes.find(n => n.id === 'api').adrs;
  const workerAdrs = boundModel.nodes.find(n => n.id === 'worker').adrs;
  assert.equal(apiAdrs[0].fileId, workerAdrs[0].fileId, 'Shared ADR Markdown path deduplicates to one fileId');
  assert.equal(apiAdrs[1].sourcePath, '.locus-map/billing/materials/topic-adr.md');
  assert.deepEqual(boundModel.reading.items, {});
  assert.equal(packaged.assets.size, 1);

  const saved = await saveChainBundle({
    model: boundModel,
    chain: compiled.chain,
    scenes: { [compiled.chain.rootViewId]: compiled.scene },
    assets: packaged.assets,
  });
  const loaded = await loadChainBundle(saved);
  assert.match(loaded.model.reading.files[apiAdrs[0].fileId].text, /Use Postgres/);
  assert.equal(loaded.assets.size, 1);

  const noteModeChecks = evaluateInspectorPolicy({
    model: loaded.model,
    authoredNoteNodeIds: new Set(['api', 'worker']),
    inspectorPolicy: { mode: 'note' },
  });
  assert.equal(noteModeChecks.find(c => c.code === 'INSPECTOR_MARKDOWN_DISALLOWED').passed, true);

  const hostApps = {
    choices: [{ id: 'zed', name: 'Zed', available: true }],
    editor: id => (id === 'zed' ? { id: 'zed', name: 'Zed' } : null),
    fileManager: { name: 'Finder' },
  };
  const om = await originalMaterials(repo, undefined, hostApps);
  const described = await om.describe({ bundle: { model: loaded.model }, map: 'billing/billing.locus-map.json' });
  assert.equal(described.originals[apiAdrs[0].fileId], 'available');
  assert.equal(described.originalReveals[apiAdrs[0].fileId], 'available');
  assert.equal(described.sourceFiles['docs/adr/ADR-014.md'].editor, 'available');

  // Missing file with explicit sourceRoot or symlink fails closed with INVALID_ADR_FILE.
  const missingModel = structuredClone(compiled.model);
  missingModel.nodes[0].adrs = [{ id: 'ADR-404', title: 'Missing', status: 'proposed', sourcePath: 'docs/adr/missing.md' }];
  await assert.rejects(
    packageNodeAdrFiles({ model: missingModel, baseDir: join(repo, '.locus-map/billing'), sourceRoot: repo, explicitSourceRoot: true }),
    err => err.diagnostics?.some(d => d.code === 'INVALID_ADR_FILE'),
  );

  await writeFile(join(repo, 'outside.md'), '# Outside\n');
  await symlink(join(repo, 'outside.md'), join(repo, 'docs/adr/symlink.md'));
  const symlinkModel = structuredClone(compiled.model);
  symlinkModel.nodes[0].adrs = [{ id: 'ADR-403', title: 'Symlink', status: 'proposed', sourcePath: 'docs/adr/symlink.md' }];
  await assert.rejects(
    packageNodeAdrFiles({ model: symlinkModel, baseDir: join(repo, '.locus-map/billing'), sourceRoot: repo, explicitSourceRoot: false }),
    err => err.diagnostics?.some(d => d.code === 'INVALID_ADR_FILE'),
  );

  // Ad-hoc build without sourceRoot preserves sourcePath + fragment without fileId.
  const adhocPackaged = await packageNodeAdrFiles({
    model: missingModel,
    baseDir: join(repo, '.locus-map/billing'),
    sourceRoot: undefined,
    explicitSourceRoot: false,
  });
  assert.equal(adhocPackaged, null);
});

test('recorded PlantUML builds only observe locus-map.toml when library [[adrs]] actually merge onto the map', async t => {
  const repo = await realpath(await mkdtemp(join(tmpdir(), 'map-puml-record-adr-')));
  t.after(() => rm(repo, { recursive: true, force: true }));
  await isolateStateDir(t);

  const fakeCli = join(repo, 'fake-puml-cli.mjs');
  await writeFile(fakeCli, [
    "import { mkdir, writeFile } from 'node:fs/promises';",
    "import { basename, join } from 'node:path';",
    'const args = process.argv.slice(2);',
    "const source = args[args.indexOf('--source') + 1];",
    "const outDir = args[args.indexOf('--out-dir') + 1];",
    "const sceneName = basename(source, '.puml') + '.excalidraw';",
    'await mkdir(outDir, { recursive: true });',
    'const scene = {',
    "  type: 'excalidraw', version: 2, source: 'test', appState: {}, files: {},",
    '  elements: [',
    "    { id: 'box1', type: 'rectangle', x: 40, y: 40, width: 200, height: 80, groupIds: ['g1'], isDeleted: false, customData: { plantuml: { kind: 'entity', name: 'api', part: 'shape' } } },",
    "    { id: 'txt1', type: 'text', x: 60, y: 65, width: 160, height: 24, text: 'Order API', originalText: 'Order API', groupIds: ['g1'], isDeleted: false, customData: { plantuml: { kind: 'entity', name: 'api', part: 'label' } } },",
    '  ],',
    '};',
    'await writeFile(join(outDir, sceneName), JSON.stringify(scene));',
    "process.stdout.write(JSON.stringify({ mode: 'transfer', pages: [{ page: 1, scene: sceneName }], diagnostics: [] }));",
  ].join('\n'));

  const prevCli = process.env.LOCUS_PUML_CLI;
  process.env.LOCUS_PUML_CLI = fakeCli;
  t.after(() => {
    if (prevCli === undefined) delete process.env.LOCUS_PUML_CLI;
    else process.env.LOCUS_PUML_CLI = prevCli;
  });

  await mkdir(join(repo, '.locus-map/orders/source'), { recursive: true });
  await mkdir(join(repo, '.locus-map/orders/artifacts'), { recursive: true });
  await mkdir(join(repo, 'docs/adr'), { recursive: true });
  await writeFile(join(repo, 'projects.toml'), '[[projects]]\nname = "Orders"\nfolder = ".locus-map"\nsource_root = "."\n');
  await writeFile(join(repo, 'docs/adr/ADR-014.md'), '# ADR-014: Idempotency\n\nUse Postgres keys.\n');
  await writeFile(join(repo, '.locus-map/orders/source/orders.puml'), [
    '@startuml',
    'Component(api, "Order API")',
    '@enduml',
  ].join('\n'));
  const companionPath = join(repo, '.locus-map/orders/orders.notes.json');
  await writeFile(companionPath, JSON.stringify({
    id: 'orders',
    title: 'Orders',
    plantuml: 'source/orders.puml',
    objects: {
      api: { details: 'Accepts customer orders.' },
    },
  }));

  const outDir = join(repo, '.locus-map/orders/artifacts/one');
  const runRecordedCheck = async () => {
    const recorder = await prepareBuildInputRecord({
      cwd: repo,
      document: 'orders/orders.locus-map.json',
      options: { source: companionPath, 'source-root': repo, 'out-dir': outDir },
      registryFile: join(repo, 'projects.toml'),
    });
    let checked = false;
    await assert.rejects(
      buildDiagram(
        { sourcePath: companionPath, sourceRoot: repo, outputDir: outDir },
        {
          checkRecordedInputs: async (files, originals, root) => {
            await recorder.checkInputs(files, originals, root);
            checked = true;
          },
          validateView: () => { throw new Error('STOP_AFTER_INPUT_CHECK'); },
        },
      ),
      /STOP_AFTER_INPUT_CHECK/,
    );
    assert.equal(checked, true);
  };

  // 1. Manifest without [[adrs]] does not require .locus-map/locus-map.toml in mapSources.inputs.
  await writeFile(join(repo, '.locus-map/locus-map.toml'), [
    'version = 1',
    '[[mapSources]]',
    'document = "orders/orders.locus-map.json"',
    'inputs = [".locus-map/orders/orders.notes.json", ".locus-map/orders/source/orders.puml"]',
  ].join('\n'));
  await runRecordedCheck();

  // 2. Manifest with [[adrs]] targeting only another topic also leaves orders unaffected.
  await writeFile(join(repo, '.locus-map/locus-map.toml'), [
    'version = 1',
    '[[mapSources]]',
    'document = "orders/orders.locus-map.json"',
    'inputs = [".locus-map/orders/orders.notes.json", ".locus-map/orders/source/orders.puml"]',
    '[[adrs]]',
    'id = "ADR-014"',
    'title = "Idempotency"',
    'status = "accepted"',
    'sourcePath = "docs/adr/ADR-014.md"',
    'targets = [{ node = "api", topic = "other" }]',
  ].join('\n'));
  await runRecordedCheck();

  // 3. Matching [[adrs]] observes both .locus-map/locus-map.toml and packaged ADR Markdown.
  await writeFile(join(repo, '.locus-map/locus-map.toml'), [
    'version = 1',
    '[[mapSources]]',
    'document = "orders/orders.locus-map.json"',
    'inputs = [".locus-map/orders/orders.notes.json", ".locus-map/orders/source/orders.puml"]',
    '[[adrs]]',
    'id = "ADR-014"',
    'title = "Idempotency"',
    'status = "accepted"',
    'sourcePath = "docs/adr/ADR-014.md"',
    'targets = [{ node = "api", topic = "orders" }]',
  ].join('\n'));
  await assert.rejects(
    runRecordedCheck(),
    err => /Declare these PlantUML inputs in mapSources: .*\.locus-map\/locus-map\.toml/u.test(err.message)
      && /docs\/adr\/ADR-014\.md/u.test(err.message),
  );

  await writeFile(join(repo, '.locus-map/locus-map.toml'), [
    'version = 1',
    '[[mapSources]]',
    'document = "orders/orders.locus-map.json"',
    'inputs = [".locus-map/orders/orders.notes.json", ".locus-map/orders/source/orders.puml", ".locus-map/locus-map.toml", "docs/adr/ADR-014.md"]',
    '[[adrs]]',
    'id = "ADR-014"',
    'title = "Idempotency"',
    'status = "accepted"',
    'sourcePath = "docs/adr/ADR-014.md"',
    'targets = [{ node = "api", topic = "orders" }]',
  ].join('\n'));
  await runRecordedCheck();
});

test('real Chromium buildDiagram merges locus-map.toml [[adrs]], overrides by inline ID, packages Markdown + images offline, and supports child .mjs canvas ADRs', {
  skip: process.env.LOCUS_MAP_BROWSER_TESTS !== '1' && 'Set LOCUS_MAP_BROWSER_TESTS=1.',
  timeout: 120_000,
}, async t => {
  const repo = await realpath(await mkdtemp(join(tmpdir(), 'map-adr-build-')));
  t.after(() => rm(repo, { recursive: true, force: true }));

  await mkdir(join(repo, 'docs/adr/img'), { recursive: true });
  await mkdir(join(repo, '.locus-map/billing/materials'), { recursive: true });
  await copyFile(pngFixture, join(repo, 'docs/adr/img/flow.png'));
  await writeFile(join(repo, 'docs/adr/ADR-014.md'), [
    '# ADR-014: Idempotency Keys',
    '',
    '## Decision',
    '',
    'Store keys in PostgreSQL.',
    '',
    '![Flow](img/flow.png)',
    '',
  ].join('\n'));
  await writeFile(join(repo, 'docs/adr/ADR-015.md'), '# ADR-015: Inline Override\n\nUse strict HMAC.\n');
  await writeFile(join(repo, '.locus-map/billing/materials/topic-adr.md'), '# ADR-020: Topic Local\n\nLocal detail.\n');
  await writeFile(join(repo, '.locus-map/locus-map.toml'), `
version = 1
title = "Billing Maps"

[[adrs]]
id = "ADR-014"
title = "Store idempotency keys in PostgreSQL"
status = "accepted"
summary = "Keep keys transactional."
covers = "Shared default"
sourcePath = "docs/adr/ADR-014.md#decision"

[[adrs.targets]]
node = "api"
topic = "billing"
covers = ["Charge submission", "Retry deduplication"]

[[adrs.targets]]
node = "worker"

[[adrs]]
id = "ADR-015"
title = "Library default title"
status = "proposed"
sourcePath = "docs/adr/ADR-014.md"
targets = [{ node = "api", topic = "billing" }]

[[adrs]]
id = "ADR-099"
title = "Other topic only"
status = "deprecated"
sourcePath = "docs/adr/ADR-014.md"
targets = [{ node = "api", topic = "other" }]
`);

  await writeFile(join(repo, '.locus-map/billing/materials/child.mjs'), `
import { Scene } from '@locus-forge/locus-draw';
const scene = new Scene({ style: 'default', seed: 1 });
const card = scene.rect(20, 20, 220, 100);
const txt = scene.text(40, 50, 'Child Worker', { width: 180, size: 16, family: 2 });
scene.group([card, txt]);
export default {
  profile: 'draw-scene-v1',
  id: 'child-worker',
  title: 'Child Worker Detail',
  scene,
  nodes: [{
    id: 'child_node',
    label: 'Child Worker',
    elements: [card, txt],
    details: 'Child worker detail.',
    adrs: [{
      id: 'ADR-014',
      title: 'Child ADR',
      status: 'accepted',
      sourcePath: 'docs/adr/ADR-014.md#decision',
    }],
  }],
  relations: [],
};
`);

  const sourceFile = join(repo, '.locus-map/billing/billing.mjs');
  await writeFile(sourceFile, `
import { Scene } from '@locus-forge/locus-draw';
const scene = new Scene({ style: 'default', seed: 2 });
const apiBox = scene.rect(40, 40, 240, 110);
const apiText = scene.text(60, 72, 'Billing API', { width: 200, size: 18, family: 2 });
scene.group([apiBox, apiText]);
const workerBox = scene.rect(360, 40, 240, 110);
const workerText = scene.text(380, 72, 'Billing Worker', { width: 200, size: 18, family: 2 });
scene.group([workerBox, workerText]);
export default {
  profile: 'draw-scene-v1',
  id: 'billing',
  title: 'Billing',
  scene,
  nodes: [
    {
      id: 'api',
      label: 'Billing API',
      elements: [apiBox, apiText],
      details: 'Handles external billing requests.',
      coverage: ['Charge intake', 'Webhook signature verification'],
      materials: ['materials/child.mjs'],
      adrs: [
        {
          id: 'ADR-015',
          title: 'Inline HMAC override',
          status: 'accepted',
          sourcePath: 'docs/adr/ADR-015.md',
        },
        {
          id: 'ADR-020',
          title: 'Topic-local ADR',
          status: 'proposed',
          sourcePath: 'materials/topic-adr.md',
        },
      ],
    },
    {
      id: 'worker',
      label: 'Billing Worker',
      elements: [workerBox, workerText],
      details: 'Processes queued settlements.',
    },
  ],
  relations: [],
};
`);

  const outDir = join(repo, 'out');
  const result = await buildDiagram({ sourcePath: sourceFile, outputDir: outDir });
  const saved = await readFile(result.bundlePath, 'utf8');
  const loaded = await loadChainBundle(saved);
  const apiNode = loaded.model.nodes.find(n => n.id === 'api');
  const workerNode = loaded.model.nodes.find(n => n.id === 'worker');

  assert.deepEqual(apiNode.adrs.map(a => a.id), ['ADR-015', 'ADR-020', 'ADR-014']);
  assert.equal(apiNode.adrs[0].title, 'Inline HMAC override');
  assert.equal(apiNode.adrs[1].sourcePath, '.locus-map/billing/materials/topic-adr.md');
  assert.deepEqual(apiNode.adrs[2].covers, ['Charge submission', 'Retry deduplication']);
  assert.equal(apiNode.adrs[2].fragment, 'decision');

  assert.equal(workerNode.adrs.length, 1);
  assert.equal(workerNode.adrs[0].id, 'ADR-014');
  assert.equal(workerNode.adrs[0].covers, 'Shared default');
  assert.equal(workerNode.adrs[0].fileId, apiNode.adrs[2].fileId);

  const adr14File = loaded.model.reading.files[workerNode.adrs[0].fileId];
  assert.equal(adr14File.kind, 'markdown');
  assert.match(adr14File.text, /Store keys in PostgreSQL/);
  assert.equal(Object.keys(adr14File.images).length, 1);
  assert.equal(loaded.assets.size, 1);
  assert.equal(loaded.model.reading.items.worker, undefined);
  assert.equal(loaded.model.reading.items.api.length, 1);

  const childCanvas = [...loaded.canvases.values()][0];
  const childAdr = childCanvas.loaded.model.nodes[0].adrs[0];
  assert.ok(childAdr.fileId);
  assert.match(childCanvas.loaded.model.reading.files[childAdr.fileId].text, /Store keys in PostgreSQL/);
});
