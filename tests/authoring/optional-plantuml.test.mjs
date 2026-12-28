import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const preload = new URL('../helpers/draw-without-plantuml.mjs', import.meta.url);
const run = (...args) => promisify(execFile)(process.execPath, ['--import', preload.href, ...args]);
const fixtures = fileURLToPath(new URL('../fixtures/authoring/', import.meta.url));
const puml = join(fixtures, 'plantuml/c4.puml');
const json = join(fixtures, 'diagram-source-c4.map.json');

test('without PlantUML the canvas compiler accepts JSON and refuses only .puml with a safe viewer message', async () => {
  await import(preload);
  const { compileCanvasSourceFile } = await import('../../src/authoring/canvasSource.mjs');
  const { projectDiagnostic } = await import('../../scripts/lib/project-catalog.mjs');
  const { inspectUnbuiltSource } = await import('../../scripts/lib/unbuilt-topic.mjs');
  const compile = async (filePath, sourceFormat) => compileCanvasSourceFile({ filePath, sourceFormat, bytes: await readFile(filePath) });
  const { model } = await compile(json, 'map-json');
  assert.equal(model.presentationProfile, 'c4-reference-v1');
  assert.equal(model.nodes.length, 12);

  const topic = await inspectUnbuiltSource(fixtures, 'plantuml/c4.puml');
  assert.equal(topic.version, undefined);
  assert.match(topic.message, /PlantUML.*\.locus-map\.json.*\.map\.json/u);
  await assert.rejects(compile(puml, 'puml'), error => {
    assert.equal(error.code, 'MAP_AUTHORING_FAILED');
    assert.equal(error.diagnostics[0].code, 'PLANTUML_UNAVAILABLE');
    assert.deepEqual(projectDiagnostic(error), { code: 'BUILD_FAILED', message: topic.message });
    return true;
  });
});

test('doctor reports optional PlantUML separately and the CLI refuses builds and both conversions before writing', async t => {
  const out = await mkdtemp(join(tmpdir(), 'map-no-plantuml-'));
  t.after(() => rm(out, { recursive: true, force: true }));
  // A checkout may lack a built viewer or browser.
  const doctor = await run('scripts/locus-map.mjs', 'doctor', '--json').catch(error => {
    assert.equal(error.code, 2);
    return error;
  });
  const report = JSON.parse(doctor.stdout);
  assert.equal(report.drawSkillPath, import.meta.resolve('@locus-forge/locus-draw/skill'));
  assert.equal(report.plantumlAvailable, false);
  assert.equal(report.plantumlSkillPath, null);
  assert.equal(report.buildReady, Boolean(report.browser));
  assert.ok(report.reasons.every(reason => !reason.includes('PlantUML')));
  for (const args of [
    ['scripts/build-map.mjs', '--source', puml, '--out-dir', join(out, 'build')],
    ['scripts/convert-map-source.mjs', '--source', puml, '--out', join(out, 'new.map.json')],
    ['scripts/convert-map-source.mjs', '--source', json, '--out', join(out, 'new.puml')],
  ]) {
    await assert.rejects(run(...args), error => {
      assert.equal(error.code, 2);
      assert.match(error.stderr, /PLANTUML_UNAVAILABLE.*\.locus-map\.json.*\.map\.json/u);
      return true;
    });
  }
  assert.deepEqual(await readdir(out), []);
});

test('a converter that fails to load leaves doctor, project browsing and JSON compilation usable', async () => {
  const args = ['--import', preload.href + '?broken'];
  const doctor = await promisify(execFile)(process.execPath, [...args, 'scripts/locus-map.mjs', 'doctor', '--json'])
    .catch(error => { assert.equal(error.code, 2); return error; });
  const report = JSON.parse(doctor.stdout);
  assert.equal(report.plantumlAvailable, false);
  assert.equal(report.plantumlError, 'Damaged converter');
  assert.equal(report.drawSkillPath, import.meta.resolve('@locus-forge/locus-draw/skill'));
  assert.equal(report.buildReady, Boolean(report.browser));
  const result = await promisify(execFile)(process.execPath, [...args, '--input-type=module', '-e', `
    import './scripts/lib/project-catalog.mjs';
    import { readFile } from 'node:fs/promises';
    import { compileCanvasSourceFile } from './src/authoring/canvasSource.mjs';
    const filePath = process.argv[1];
    const { model } = await compileCanvasSourceFile({ filePath, sourceFormat: 'map-json', bytes: await readFile(filePath) });
    console.log(model.nodes.length);
  `, json]);
  assert.equal(result.stdout.trim(), '12');
});
