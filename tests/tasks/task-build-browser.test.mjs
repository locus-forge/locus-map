import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { installSuiteStateDir } from '../helpers/local-state.mjs';

await installSuiteStateDir();

const cli = fileURLToPath(new URL('../../scripts/locus-map.mjs', import.meta.url));
const starter = new URL('../../skills/locus-map/assets/task-map.mjs', import.meta.url);
const run = promisify(execFile);

for (const count of [65, 500]) test(`public build exports a vertical map of ${count} tasks`, {
  skip: process.env.LOCUS_MAP_BROWSER_TESTS !== '1', timeout: 240_000,
}, async t => {
  const root = await mkdtemp(join(tmpdir(), 'task-build-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const dir = join(root, 'items');
  await mkdir(dir);
  await copyFile(starter, join(dir, 'map.mjs'));
  for (let i = 1; i <= count; i++) {
    const task = join(dir, 'W-' + i);
    await mkdir(task);
    const dependency = i === 2 ? 'depends_on: W-1\n' : '';
    await writeFile(join(task, 'task.md'), `---\nschema: task.v3\nid: W-${i}\ntitle: Step ${i}\nstatus: doing\n${dependency}---\n`);
  }
  const { stdout } = await run(process.execPath, [cli, 'build', '--tasks-dir', 'items', '--out-dir', 'result'], { cwd: root });
  const result = JSON.parse(stdout);
  assert.equal(result.render, 'passed');
  assert.deepEqual((await readdir(dir)).filter(name => name.endsWith('.generated')), []);
  const portable = await readFile(join(root, result.bundlePath));
  assert.deepEqual(await readFile(join(root, result.publishedBundlePath)), portable);
  const bundle = JSON.parse(portable);
  assert.equal(bundle.model.nodes.length, count);
  assert.deepEqual(bundle.model.edges.map(edge => [edge.from, edge.to]), [['task:W-1', 'task:W-2']]);
  const positions = Object.values(bundle.scenes)[0].elements.filter(el => el.customData?.locusMap?.kind === 'node').map(el => el.y);
  const span = Math.max(...positions) - Math.min(...positions);
  assert(span > 8192);
  const { fit, png: size } = JSON.parse(await readFile(join(root, result.checkPath)));
  assert(span * fit.zoom > 900 && span * fit.zoom < 1000, 'The reference camera sees both ends of the saved column');
  const png = await readFile(join(root, result.pngPath));
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [size.width, size.height]);
  assert.ok(size.height > size.width && size.scale < 1 && span * size.scale < size.height);
});
