import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { parseMapSources } from '../../scripts/lib/project-map-inputs.mjs';
import { readProjectRegistry } from '../../scripts/lib/project-registry.mjs';

test('declared map inputs keep their recorded versions across viewer restarts and document saves', async t => {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'map-inputs-')));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const library = path.join(root, '.locus-map'), map = 'diagram/diagram.locus-map.json';
  const published = path.join(library, map), output = path.join(library, 'diagram/artifacts/builds/1');
  await fs.mkdir(output, { recursive: true });
  const candidate = path.join(output, 'diagram.locus-map.json');
  const source = path.join(root, 'example.mjs'), dependency = path.join(root, 'data.mjs');
  await fs.writeFile(source, 'throw new Error("Observation must never execute this module")');
  await fs.writeFile(dependency, 'export default 1');
  await fs.writeFile(published, 'old saved document');
  await fs.writeFile(path.join(library, 'locus-map.toml'), `[[mapSources]]
document = ${JSON.stringify(map)}
inputs = ["example.mjs", "data.mjs"]
`);
  const file = path.join(root, 'registry.toml');
  await fs.writeFile(file, `[[projects]]
name = "Work"
folder = ".locus-map"
source_root = "."
`);
  const open = () => readProjectRegistry(root, file);
  const registry = await open();
  t.after(() => registry.close());
  const read = (r = registry) => r.readMapInputs(r.entry, map);
  assert.deepEqual(registry.list[0].inputMaps, [map]);
  assert.equal((await read()).status, 'unchanged-since-open');
  await fs.writeFile(dependency, 'export default 2');
  assert.deepEqual(await read(), { status: 'changed', inputs: ['data.mjs'], sinceBuild: false });
  const begin = () => registry.startMapInputRecord(map, { source, 'out-dir': output });
  await assert.rejects(registry.startMapInputRecord(map, { source: file, 'out-dir': output }), /Declare all/);
  const first = await begin(), racing = await begin();
  await fs.writeFile(candidate, 'verified build output');
  await first(candidate);
  await assert.rejects(racing(candidate), /Another build/);
  assert.deepEqual(await read(), { status: 'different-from-build', artifact: 'diagram/artifacts/builds/1/diagram.locus-map.json' });
  await fs.copyFile(candidate, published);
  assert.equal((await read()).status, 'unchanged-since-build');
  await fs.writeFile(source, 'export default 3');
  await fs.writeFile(published, 'layout saved later');
  const restarted = await open();
  t.after(() => restarted.close());
  const observed = await read(restarted);
  assert.deepEqual(observed.inputs, ['example.mjs']);
  assert.equal(observed.sinceBuild, true);
  assert.match(observed.command, /locus-map build --source=example.mjs/);
  const superseded = await begin();
  await fs.unlink(dependency);
  await assert.rejects(superseded(candidate), /changed during/);
  assert.deepEqual((await read()).inputs, ['example.mjs', 'data.mjs']);
  await fs.symlink(source, dependency);
  assert.equal((await read()).status, 'unknown');
});

test('map inputs are bounded, distinct portable names inside the configured repository', () => {
  const map = { document: 'view.locus-map.json', inputs: ['view.mjs'] };
  for (const invalid of [[map, map], [{ ...map, command: 'node view.mjs' }], [{ ...map, inputs: ['../outside'] }],
    [{ ...map, inputs: ['x', 'x'] }], [{ ...map, document: '../out.locus-map.json' }]]) {
    assert.throws(() => parseMapSources(invalid));
  }
});

test('ordinary CLI records a verified source build and an open registry sees the source change after Save', {
  skip: process.env.LOCUS_MAP_BROWSER_TESTS !== '1', timeout: 180_000,
}, async t => {
  const { execFile } = await import('node:child_process');
  const { promisify } = await import('node:util');
  const { fileURLToPath } = await import('node:url');
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "map author's build-")));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const map = 'demo/demo.locus-map.json', library = path.join(root, '.locus-map');
  const builds = path.join(library, 'demo/artifacts/builds');
  await fs.mkdir(builds, { recursive: true });
  const source = 'example.map.json', input = 'example.mjs';
  await fs.copyFile(new URL('../fixtures/authoring/diagram-source-a.map.json', import.meta.url), path.join(root, source));
  await fs.writeFile(path.join(root, input), 'throw new Error("Tracked input was executed")');
  await fs.writeFile(path.join(library, 'locus-map.toml'), `[[mapSources]]
document = ${JSON.stringify(map)}
inputs = [${JSON.stringify(source)}, ${JSON.stringify(input)}]
`);
  const config = path.join(root, 'registry.toml');
  await fs.writeFile(config, `[[projects]]
name = "Demo"
folder = ".locus-map"
source_root = "."
`);
  const registry = await readProjectRegistry(root, config);
  t.after(() => registry.close());
  const { stdout } = await promisify(execFile)(process.execPath, [
    fileURLToPath(new URL('../../scripts/locus-map.mjs', import.meta.url)), 'build', '--source', source, '--record-for', map,
    '--out-dir', path.join(builds, '1'),
  ], { cwd: root, env: { ...process.env, LOCUS_MAP_PROJECTS_FILE: config } });
  const result = JSON.parse(stdout);
  await fs.copyFile(path.resolve(root, result.bundlePath), path.join(library, map));
  assert.equal((await registry.readMapInputs(registry.entry, map)).status, 'unchanged-since-build');
  await fs.appendFile(path.join(root, input), '\n// Edit after build');
  const { openLocalDocument } = await import('../../src/bundle/localDocument.mjs');
  const writer = await openLocalDocument({ filePath: path.join(library, map) });
  try {
    const { revision, bundle } = await writer.read();
    assert.equal((await writer.save({ revision, text: JSON.stringify(bundle) })).outcome, 'confirmed');
  } finally { await writer.close(); }
  const changed = await registry.readMapInputs(registry.entry, map);
  assert.deepEqual(changed.inputs, [input]);
  assert.equal(changed.sinceBuild, true);
  assert.match(changed.command, /--record-for=demo\/demo.locus-map.json/);
  const binDir = path.join(root, 'bin');
  await fs.mkdir(binDir);
  await fs.symlink(fileURLToPath(new URL('../../scripts/locus-map.mjs', import.meta.url)), path.join(binDir, 'locus-map'));
  const replay = await promisify(execFile)('/bin/sh', ['-c', changed.command], { cwd: os.tmpdir(),
    env: { ...process.env, PATH: binDir + path.delimiter + process.env.PATH } });
  const rebuilt = JSON.parse(replay.stdout);
  assert.notEqual(rebuilt.outputDir, result.outputDir);
  const saved = await fs.readFile(path.join(library, map));
  const newer = await fs.readFile(path.resolve(root, rebuilt.bundlePath));
  assert.equal((await registry.readMapInputs(registry.entry, map)).status,
    saved.equals(newer) ? 'unchanged-since-build' : 'different-from-build');
});
