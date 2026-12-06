import assert from 'node:assert/strict';
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { compileCanvasSourceFile } from '../../src/authoring/canvasSource.mjs';
import { buildDiagram } from '../../src/authoring/buildDiagram.mjs';
import { readDetailsFiles } from '../../src/authoring/readDetailsFiles.mjs';
import { sceneFor } from '../adapter/helpers.js';
import { projectView } from '../../src/adapter/chain.js';
import { projectedModel } from '../../src/chain/projection.js';
import { readingCanvasEntries, readingLimits } from '../../src/contract/readingMaterials.js';
import { parseAndValidate, validateModel } from '../../src/contract/index.js';
import { createChainBundle, saveChainBundle } from '../../src/bundle/chain.js';
import { documentInput } from '../fixtures/document.mjs';
import { MapAuthoringError } from '../../src/authoring/mapAuthoring.js';

const drawing = { type: 'excalidraw', version: 2, elements: [], files: {}, appState: { zoom: 3, gridSize: 20 } };
async function setup(t) {
  const root = await mkdtemp(join(tmpdir(), 'reading-canvas-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const input = documentInput();
  const index = join(root, 'details.json');
  const assign = (items, sourcePaths) => writeFile(index, JSON.stringify({ version: 1, items, sourcePaths }));
  const nodes = input.model.nodes.map(node => node.id);
  return { root, index, input, nodes, assign };
}

test('CLI canvas executes the admitted bytes exactly once with its source path as argv[1]', async t => {
  const { root } = await setup(t);
  const filePath = join(root, 'cli.mjs');
  const source = await readFile(new URL('../fixtures/authoring/diagram-source-a.map.json', import.meta.url), 'utf8');
  const bytes = Buffer.from(`
    import { appendFileSync } from 'node:fs';
    import { pathToFileURL } from 'node:url';
    appendFileSync(new URL('./calls', import.meta.url), '1');
    if (import.meta.url === pathToFileURL(process.argv[1]).href) {
      process.stdout.write(${JSON.stringify(source)}, 'utf8', () => {});
    }
  `);
  await writeFile(filePath, 'throw Error("disk content executed")');
  const result = await compileCanvasSourceFile({ filePath, bytes, sourceFormat: 'mjs' });
  assert.equal(result.model.id, JSON.parse(source).id);
  assert.equal(await readFile(join(root, 'calls'), 'utf8'), '1');
});

test('CLI canvas preserves stdout when exiting early with status 0 and fails cleanly on empty or non-zero exit', async t => {
  const { root } = await setup(t);
  const filePath = join(root, 'cli-exit.mjs');
  const source = await readFile(new URL('../fixtures/authoring/diagram-source-a.map.json', import.meta.url), 'utf8');
  for (const statement of ['process.exit(0);', 'process.exit("0");', 'process.exit(null);', 'process.exitCode = "0"; process.exit();']) {
    const exitBytes = Buffer.from(`
      process.stdout.write(${JSON.stringify(source)});
      ${statement}
      throw new Error('must not run after process.exit');
    `);
    const result = await compileCanvasSourceFile({ filePath, bytes: exitBytes, sourceFormat: 'mjs' });
    assert.equal(result.model.id, JSON.parse(source).id);
  }
  await assert.rejects(
    compileCanvasSourceFile({ filePath, bytes: Buffer.from(`process.stdout.write(${JSON.stringify(source)}); process.exit("1");`), sourceFormat: 'mjs' }),
    error => error instanceof MapAuthoringError && error.diagnostics[0].code === 'INVALID_DETAILS_FILE',
  );
  await assert.rejects(
    compileCanvasSourceFile({ filePath, bytes: Buffer.from('process.exit(0);'), sourceFormat: 'mjs' }),
    error => error instanceof MapAuthoringError && error.diagnostics[0].code === 'INVALID_DETAILS_FILE'
      && !error.diagnostics[0].message.includes('Unexpected end of JSON input'),
  );
  await assert.rejects(
    compileCanvasSourceFile({ filePath, bytes: Buffer.from('process.stdout.write(Buffer.from([0xff, 0xfe])); process.exit("0");'), sourceFormat: 'mjs' }),
    error => error instanceof MapAuthoringError && error.diagnostics[0].code === 'INVALID_DETAILS_FILE',
  );
  const delayed = Buffer.from(`
    setTimeout(() => { process.stdout.write(${JSON.stringify(source)}); }, 10);
  `);
  assert.equal((await compileCanvasSourceFile({ filePath, bytes: delayed, sourceFormat: 'mjs' })).model.id, JSON.parse(source).id);
  const split = Buffer.from(`
    const text = ${JSON.stringify(source)};
    const mid = Math.floor(text.length / 2);
    process.stdout.write(text.slice(0, mid));
    setTimeout(() => { process.stdout.write(text.slice(mid)); }, 10);
  `);
  assert.equal((await compileCanvasSourceFile({ filePath, bytes: split, sourceFormat: 'mjs' })).model.id, JSON.parse(source).id);
  const noisyExport = Buffer.from(`
    console.log('module eval noise');
    setTimeout(() => { console.log('delayed noise'); }, 5);
    export default ${source};
  `);
  assert.equal((await compileCanvasSourceFile({ filePath, bytes: noisyExport, sourceFormat: 'mjs' })).model.id, JSON.parse(source).id);
  for (const exitSuffix of ['', 'process.exit("0");']) {
    const exitWriter = Buffer.from(`
      process.on('exit', () => { process.stdout.write(${JSON.stringify(source)}); });
      ${exitSuffix}
    `);
    assert.equal((await compileCanvasSourceFile({ filePath, bytes: exitWriter, sourceFormat: 'mjs' })).model.id, JSON.parse(source).id);
  }
  const splitExit = Buffer.from(`
    const text = ${JSON.stringify(source)};
    const mid = Math.floor(text.length / 2);
    process.stdout.write(text.slice(0, mid));
    process.on('exit', () => { process.stdout.write(text.slice(mid)); });
  `);
  assert.equal((await compileCanvasSourceFile({ filePath, bytes: splitExit, sourceFormat: 'mjs' })).model.id, JSON.parse(source).id);
  await assert.rejects(
    compileCanvasSourceFile({ filePath, bytes: Buffer.from(`process.on('exit', () => { process.stdout.write(${JSON.stringify(source)}); process.exitCode = 1; });`), sourceFormat: 'mjs' }),
    error => error instanceof MapAuthoringError && error.diagnostics[0].code === 'INVALID_DETAILS_FILE',
  );
});

test('authoring compiles local sources, admits ready canvases, and projects portable references', async t => {
  const { root, index, input, nodes, assign } = await setup(t);
  await mkdir(join(root, 'other'));
  const names = ['author.mjs', 'other/author.mjs', 'example.puml', 'example.map.json', 'saved.locus-map.json', 'idea.excalidraw'];
  const sourcePaths = { 'author.mjs': 'examples/author.mjs' };
  await assign({ [nodes[0]]: names, [nodes[1]]: [names[1]] }, sourcePaths);
  await writeFile(join(root, names[0]), "import source from './example.map.json' with { type: 'json' }; export default p => { if (!p) throw Error(); return source; };");
  await copyFile(new URL('../../examples/compact-tree/map.mjs', import.meta.url), join(root, names[1]));
  await copyFile(new URL('../fixtures/authoring/plantuml/a.puml', import.meta.url), join(root, names[2]));
  await copyFile(new URL('../fixtures/authoring/diagram-source-a.map.json', import.meta.url), join(root, names[3]));
  await writeFile(join(root, names[4]), await saveChainBundle(input));
  await writeFile(join(root, names[5]), JSON.stringify(drawing));
  const builds = [];
  const result = await readDetailsFiles(index, input.model, { buildCanvas: async entry => {
    builds.push(entry);
    assert.equal(entry.model.title, entry.source.title);
    assert.equal(entry.chain.rootViewId, entry.source.id);
    const viewId = entry.chain.rootViewId;
    return { model: entry.model, chain: entry.chain, scenes: {
      [viewId]: sceneFor(projectView(entry.model, entry.chain, viewId), { sourceDescription: entry.model.description }),
    } };
  } });
  await result.buildPendingCanvases(() => assert.fail('Canvas already built'));
  assert.deepEqual(builds.map(e => e.name), names.slice(0, 4));
  assert.equal(builds[1].model.id, 'garden-plan');
  const model = parseAndValidate({ ...input.model, reading: result.reading });
  const entries = readingCanvasEntries(model);
  assert.deepEqual(entries.map(e => e.sourceFormat), ['mjs', 'mjs', 'puml', 'map-json', 'locus-map', 'excalidraw']);
  assert.equal(entries[0].sourcePath, sourcePaths['author.mjs']);
  assert.equal(entries[4].title, input.model.title);
  assert.equal(entries[5].title, 'idea');
  assert.deepEqual(result.canvases.get(entries[5].canvasId).drawing.appState, { gridSize: 20 });
  assert.equal(result.canvases.size, 6);
  const projected = projectedModel(model, { nodeIds: [nodes[1]], edgeIds: [] });
  assert.deepEqual(Object.values(projected.reading.files), [model.reading.files[entries[1].id]]);
  assert.deepEqual(projected.assets, {});
});

test('every source and assignment is checked before starting a child build', async t => {
  const { root, index, nodes, input, assign } = await setup(t);
  await copyFile(new URL('../fixtures/authoring/diagram-source-a.map.json', import.meta.url), join(root, 'ok.map.json'));
  await writeFile(join(root, 'bad.map.json'), '{');
  let builds = 0;
  for (const invalid of ['bad.map.json', 'unknown.zip', '../outside.mjs']) {
    await assign({ [nodes[0]]: ['ok.map.json', invalid] });
    await assert.rejects(readDetailsFiles(index, input.model, { buildCanvas: () => builds++ }), MapAuthoringError);
  }
  assert.equal(builds, 0);
  await assign({ [nodes[0]]: ['ok.map.json'] });
  await assert.rejects(readDetailsFiles(index, input.model), error => error.diagnostics[0].code === 'INVALID_DETAILS_FILE');
});

test('canvas counts, identities, allowed fields and nesting are bounded', async t => {
  const { root, index, nodes, assign, input } = await setup(t);
  const names = Array.from({ length: readingLimits.canvases + 1 }, (_, i) => i + '.excalidraw');
  for (const name of names) await writeFile(join(root, name), JSON.stringify(drawing));
  const items = { [nodes[0]]: names.slice(0, 10), [nodes[1]]: names.slice(10) };
  await assign(items);
  await assert.rejects(readDetailsFiles(index, input.model), /Too many canvas/);
  items[nodes[1]].pop();
  await assign(items);
  const materials = await readDetailsFiles(index, input.model);
  input.model.reading = materials.reading;
  const first = Object.values(materials.reading.files)[0];
  for (const bad of [{ canvasId: 'canvas-2' }, { canvasId: '__proto__' }, { format: 'raw' }, { sourcePath: '../a' },
    { sourceFormat: 'js' }, { title: '<script>' }, { title: ' ' }, { extra: 1 }]) {
    const model = structuredClone(input.model);
    Object.assign(Object.values(model.reading.files)[0], bad);
    assert.equal(validateModel(model).valid, false);
  }
  assert.equal(first.canvasId, 'canvas-1');
  const nested = await createChainBundle({ ...input, canvases: materials.canvases });
  await writeFile(join(root, 'deep.locus-map.json'), JSON.stringify(nested));
  await assign({ [nodes[0]]: ['deep.locus-map.json'] });
  await assert.rejects(readDetailsFiles(index, input.model), /cannot contain canvas attachments/);
});

async function prepareBuild(t, childDiagnostics = []) {
  const { root, index, assign } = await setup(t);
  const sourcePath = fileURLToPath(new URL('../fixtures/authoring/diagram-source-a.map.json', import.meta.url));
  const outputDir = join(root, 'output');
  const childPath = join(root, 'child.map.json');
  await assign({ entry: ['child.map.json'] });
  let resolutions = 0;
  const builds = [];
  const browser = { path: '/test/browser', source: 'api' };
  const options = {
    browserResolver() { resolutions++; return browser; },
    async browserBuilder(args) {
      assert.equal(args.browser, browser);
      builds.push(args);
      if (builds.length === 2) throw new Error('Reached parent build.');
      const { model, chain } = args;
      const viewId = chain.rootViewId;
      const scenes = { [viewId]: sceneFor(projectView(model, chain, viewId), { sourceDescription: model.description }) };
      return { ok: true, mode: 'build', staticDelivery: false, scenes, diagramMeasurements: { [viewId]: {} },
        images: { [viewId]: '' }, layoutDiagnostics: [{ viewId, diagnostics: childDiagnostics }], checks: [{ viewId, testDouble: true }],
        bundle: await saveChainBundle({ model, chain, scenes }) };
    },
  };
  await copyFile(sourcePath, childPath);
  return {
    build: (input, dependencies) => buildDiagram({ sourcePath, outputDir, detailsFilesPath: index, ...input }, { ...options, ...dependencies }),
    resolutions: () => resolutions, builds, root, outputDir, childPath, sourcePath,
  };
}

test('parent preflight and source admission precede browser resolution and child layout', async t => {
  const { build, root, childPath, sourcePath, resolutions, builds } = await prepareBuild(t);
  await writeFile(childPath, 'bad');
  await assert.rejects(build(), MapAuthoringError);
  assert.equal(resolutions(), 0);
  await copyFile(sourcePath, childPath);
  await assert.rejects(build({}, { validateView: () => { throw Error('Invalid parent view'); } }), /Invalid parent view/);
  await assert.rejects(build({ citationBindings: [] }), /Citation bindings/);
  await assert.rejects(build({ outputDir: root }), /new dedicated directory/);
  assert.equal(resolutions(), 0);
  assert.deepEqual(builds, []);
});

test('an unclassified child layout error publishes a failed parent report naming the attachment and view', async t => {
  const { build, builds, outputDir } = await prepareBuild(t, [
    { code: 'LAYOUT_FAILED', path: '/layout', message: 'Child layout failed.' },
  ]);
  await assert.rejects(build(), /Child layout failed/);
  const report = JSON.parse(await readFile(join(outputDir, 'check.json'), 'utf8'));
  assert.equal(report.status, 'failed');
  const childViewId = builds[0].chain.rootViewId;
  assert.deepEqual(report.diagnostics.find(item => item.code === 'LAYOUT_FAILED'), {
    code: 'LAYOUT_FAILED', path: `/canvases/child.map.json/views/${childViewId}/layout`,
    message: `[child.map.json · ${childViewId}] Child layout failed.`, severity: 'error',
  });
  assert.equal((await readdir(outputDir)).some(name => name.endsWith('.locus-map.json')), false);
  assert.equal(builds.length, 1);
});

test('the child builds before the parent with a single browser resolution', async t => {
  const { build, builds, resolutions } = await prepareBuild(t);
  await assert.rejects(build(), /Reached parent build/);
  assert.equal(resolutions(), 1);
  assert.equal(builds.length, 2);
});

test('thrown child build errors and delivery refusals attribute the attachment in check.json', async t => {
  const thrown = await prepareBuild(t);
  await assert.rejects(thrown.build({}, {
    async browserBuilder() { throw Object.assign(new Error('Child browser crashed.'), { code: 'BROWSER_FAILED' }); },
  }), error => error instanceof MapAuthoringError && error.diagnostics[0].path === '/canvases/child.map.json');
  const thrownReport = JSON.parse(await readFile(join(thrown.outputDir, 'check.json'), 'utf8'));
  assert.equal(thrownReport.status, 'failed');
  assert.deepEqual(thrownReport.diagnostics.find(item => item.code === 'BROWSER_FAILED'), {
    code: 'BROWSER_FAILED', path: '/canvases/child.map.json',
    message: '[child.map.json] Child browser crashed.', severity: 'error',
  });

  const refused = await prepareBuild(t);
  await assert.rejects(refused.build({}, {
    async browserBuilder() { return { ok: false }; },
  }), error => error instanceof MapAuthoringError && error.diagnostics[0].path.startsWith('/canvases/child.map.json'));
  const refusedReport = JSON.parse(await readFile(join(refused.outputDir, 'check.json'), 'utf8'));
  assert.equal(refusedReport.status, 'failed');
  assert(refusedReport.diagnostics.some(item =>
    item.path.startsWith('/canvases/child.map.json') && item.message.startsWith('[child.map.json]')),
  );
});
