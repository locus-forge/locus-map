import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildDiagram } from '../../src/authoring/buildDiagram.mjs';
import { compileDiagramSource } from '../../src/authoring/diagramSource.js';
import { parsePlantumlSource } from '../../src/authoring/plantumlSource.js';
import { projectedModel } from '../../src/chain/projection.js';
import { legendStyleDiagnostics, resolvedLegend } from '../../src/adapter/page.js';

const fixturePath = new URL('../fixtures/authoring/legend-distinct.puml', import.meta.url);
const neutral = async () => parsePlantumlSource(await readFile(fixturePath, 'utf8')).source;
const projection = source => {
  const { model, chain } = compileDiagramSource(source);
  return projectedModel(model, chain.views[0]);
};
async function colliding() {
  const source = await neutral();
  source.page.legend.items.splice(0, 1, ...['third', 'first', 'second'].map(id => ({
    id, label: `Map component ${id}`, sample: { node: id === 'first' ? 'draw' : 'map' },
  })));
  return source;
}
function checkCollision(diagnostic) {
  assert.equal(diagnostic.code, 'LEGEND_SAMPLE_COLLISION');
  assert.equal(diagnostic.severity, 'error');
  assert.equal(diagnostic.path, '/page/legend/items');
  assert.deepEqual(diagnostic.ids, ['third', 'first', 'second']);
  for (const id of diagnostic.ids) assert.ok(diagnostic.message.includes(`Map component ${id}`));
  assert.ok(diagnostic.message.includes('node:map'));
  assert.ok(diagnostic.message.includes('node:draw'));
}
async function workspace(t) {
  const directory = await mkdtemp(join(tmpdir(), 'map-legend-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

test('neutral declared legend has five distinct samples and one category covers Map and Draw', async () => {
  const model = projection(await neutral());
  assert.equal(resolvedLegend(model).items.length, 5);
  assert.deepEqual(legendStyleDiagnostics(model), []);
});

test('declared, automatic, disabled and empty legends keep Draw coverage semantics', async () => {
  const source = await neutral();
  source.page.legend.items = source.page.legend.items.filter(item => item.id !== 'data');
  assert(legendStyleDiagnostics(projection(source)).some(item => item.code === 'LEGEND_STYLE_MISSING' && item.severity === 'warning'));
  source.page.legend = { mode: 'auto' };
  const autoModel = projection(source);
  assert.equal(resolvedLegend(autoModel).items.length, 5);
  assert.deepEqual(legendStyleDiagnostics(autoModel), []);
  source.page.legend = false;
  assert.equal(resolvedLegend(projection(source)), null);
  assert.deepEqual(legendStyleDiagnostics(projection(source)), []);
  source.page.legend = { mode: 'declared', items: [] };
  const empty = legendStyleDiagnostics(projection(source));
  assert.equal(empty.length, 1);
  assert.equal(empty[0].code, 'LEGEND_STYLE_MISSING');
  assert.equal(empty[0].severity, 'warning');
  assert.equal(empty[0].ids.length, 5);
});

test('three identical samples produce one ordered group despite different labels and owners', async () => {
  const diagnostics = legendStyleDiagnostics(projection(await colliding()));
  assert.equal(diagnostics.length, 1);
  checkCollision(diagnostics[0]);
});

test('browser exception normalization keeps the complete legend diagnostic and failed check without a bundle', async t => {
  const directory = await workspace(t), source = await colliding();
  const sourcePath = join(directory, 'source.map.json'), outputDir = join(directory, 'output');
  await writeFile(sourcePath, JSON.stringify(source));
  const diagnostics = legendStyleDiagnostics(projection(source));
  await assert.rejects(buildDiagram({ sourcePath, outputDir }, {
    browserBuilder: async () => { throw Object.assign(new Error(diagnostics[0].message), { diagnostics }); },
    browserRestorer: async () => { assert.fail('A refused legend must not reach restore.'); },
  }), error => { checkCollision(error.diagnostics[0]); return true; });
  const report = JSON.parse(await readFile(join(outputDir, 'check.json'), 'utf8'));
  assert.equal(report.status, 'failed');
  assert.deepEqual(report.diagnostics, diagnostics);
  const check = report.checks.find(item => item.code === 'LEGEND_SAMPLE_COLLISION');
  checkCollision(check);
  assert.equal(check.passed, false);
  assert.deepEqual(report.outputs, {});
  assert.equal((await readdir(outputDir)).some(name => name.endsWith('.locus-map.json')), false);
});

for (const omitLayoutCollision of [false, true]) test(`source CLI refuses the whole group with${omitLayoutCollision ? 'out' : ''} the layout copy`, async t => {
  const directory = await workspace(t), source = await colliding();
  const sourcePath = join(directory, 'source.map.json'), outputDir = join(directory, 'output');
  await writeFile(sourcePath, JSON.stringify(source));
  // Replace transport/raster only; installed Draw, compiler, checks and publication run.
  const moduleSource = `
    import { runBrowserBuild as build, runBrowserRestore } from ${JSON.stringify(new URL('../helpers/default-routing-browser.mjs', import.meta.url).href)};
    export { runBrowserRestore };
    export async function runBrowserBuild(options) {
      const result = await build(options);
      if (${omitLayoutCollision}) for (const row of result.layoutDiagnostics)
        row.diagnostics = row.diagnostics.filter(item => item.code !== 'LEGEND_SAMPLE_COLLISION');
      return result;
    }
  `;
  const moduleUrl = 'data:text/javascript,' + encodeURIComponent(moduleSource);
  const loader = 'data:text/javascript,' + encodeURIComponent(`export async function resolve(specifier, context, next) {
    if (specifier === './browserBuild.mjs' && context.parentURL?.endsWith('/buildDiagram.mjs'))
      return { url: ${JSON.stringify(moduleUrl)}, shortCircuit: true };
    return next(specifier, context);
  }`);
  let stderr;
  await assert.rejects(promisify(execFile)(process.execPath, ['--import', './tests/setup.mjs', '--loader', loader,
    'scripts/build-map.mjs', '--source', sourcePath, '--out-dir', outputDir],
  { cwd: new URL('../../', import.meta.url).pathname, timeout: 15000 }), error => {
    assert.equal(error.code, 2); assert.equal(error.stdout, ''); stderr = error.stderr; return true;
  });
  const report = JSON.parse(await readFile(join(outputDir, 'check.json'), 'utf8'));
  assert.equal(report.status, 'failed');
  const diagnostic = report.diagnostics.find(item => item.code === 'LEGEND_SAMPLE_COLLISION');
  checkCollision(diagnostic);
  checkCollision(report.checks.find(item => item.code === 'LEGEND_SAMPLE_COLLISION'));
  assert.ok(stderr.includes(diagnostic.message));
  assert.ok(stderr.includes('LEGEND_SAMPLE_COLLISION'));
  assert.equal(report.outputs.bundle, undefined);
  assert.equal((await readdir(outputDir)).some(name => name.endsWith('.locus-map.json')), false);
  if (omitLayoutCollision) assert.deepEqual(report.checks.filter(item => item.severity === 'error' && !item.passed)
    .map(item => item.code), ['LEGEND_SAMPLE_COLLISION']);
});
