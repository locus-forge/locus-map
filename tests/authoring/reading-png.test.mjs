import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { recordedInvocation, rebuildCommand } from '../../scripts/lib/map-build-invocation.mjs';
import { buildTopicModule } from '../../scripts/lib/topic-map-build.mjs';
import { buildDiagram } from '../../src/authoring/buildDiagram.mjs';
import { runMjsDiagramSource } from '../../src/authoring/canvasSource.mjs';
import { captionFrame } from '../../src/authoring/staticExport.js';
import { loadChainBundle } from '../../src/bundle/chain.js';
import { installSuiteStateDir } from '../helpers/local-state.mjs';

await installSuiteStateDir();

const cli = args => promisify(execFile)(process.execPath, ['scripts/locus-map.mjs', 'build', ...args]);
const browser = { skip: process.env.LOCUS_MAP_BROWSER_TESTS !== '1', timeout: 180_000 };
const invalid = error => error.code === 'INVALID_INVOCATION' || error.diagnostics?.[0].code === 'INVALID_INVOCATION';
const json = async file => JSON.parse(await readFile(file, 'utf8'));

test('reading PNG needs a retained interactive source build, including in replay', async () => {
  const source = 'topic/topic.mjs', document = 'topic/topic.locus-map.json', repo = process.cwd();
  const request = { source, 'reading-png': true, 'multi-screen': true };
  const record = options => recordedInvocation(options, repo, [source], resolve(document));
  const replay = recipe => rebuildCommand({ recipe, inputs: [source], document }, repo, resolve(document), 'out', null, repo);
  assert.deepEqual(record(request), request);
  assert.match(replay(record(request)), /--reading-png\b/);
  for (const bad of [{ source, 'reading-png': true, 'single-screen': true },
    { author: source, research: source, 'source-bindings': source, 'reading-png': true }]) {
    assert.throws(() => record(bad), /Invalid build invocation/);
    assert.equal(replay(bad), null);
  }
  for (const args of [['--source', source], ['--source', source, '--single-screen', '--out-dir', 'out'],
    ['--tasks-dir', 'tasks', '--out-dir', 'out'], ['--author', source, '--research', source, '--source-bindings', source, '--out-dir', 'out']]) {
    await assert.rejects(cli([...args, '--reading-png']), error => error.code === 2 && /INVALID_INVOCATION/.test(error.stderr));
  }
  await assert.rejects(buildTopicModule({ sourcePath: source, readingPng: true }), invalid);
  for (const options of [{ readingPng: 1 }, { readingPng: true, multiScreen: false }, { readingPng: true, singleScreen: true }]) {
    await assert.rejects(buildDiagram({ sourcePath: source, outputDir: 'out', ...options }), invalid);
  }
});

async function createLibrary(t) {
  const root = await mkdtemp(join(await realpath(tmpdir()), 'reading-png-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const library = join(root, '.locus-map'), topic = join(library, 'review'), run = join(topic, 'batch');
  await mkdir(join(library, 'helpers'), { recursive: true });
  await mkdir(join(run, 'data'), { recursive: true });
  const state = join(run, 'data/state.json'), template = join(topic, 'review.mjs'), instance = join(run, 'batch.mjs');
  await writeFile(join(library, 'helpers/review-spec.mjs'), `
export const steps = Array.from({ length: 20 }, (_, i) => ({
  id: 'item-' + i, title: 'Review item ' + (i + 1),
  bullets: i % 2 ? ['Read the request.', 'Compare the signed copy with the submitted version.'] : ['Check the date.'],
}));`);
  await writeFile(join(library, 'helpers/review-renderer.mjs'), `
import { Scene, nodeCard } from '@locus-forge/locus-draw';
import { steps } from './review-spec.mjs';
export function render(id, state = {}) {
  const scene = new Scene({ style: 'default', seed: 7 });
  let y = 0;
  const nodes = steps.map(step => {
    const card = nodeCard(scene, { ...step, width: 365, y, badge: state[step.id] });
    y += card.bounds.height + 40;
    return { id: step.id, label: step.title, block: card.block, details: state[step.id] ?? 'Checklist item' };
  });
  return { id, title: 'Document review', scene, nodes };
}`);
  await writeFile(template, `import { render } from '../helpers/review-renderer.mjs';
export default () => render('review');`);
  await writeFile(instance, `import { render } from '../../helpers/review-renderer.mjs';
import state from './data/state.json' with { type: 'json' };
export default () => render('batch', state);`);
  await writeFile(state, JSON.stringify({ 'item-0': 'Pending' }));
  return { root, state, template, instance };
}

test('one renderer serves a neutral template and reloads only the instance data on the next build', async t => {
  const { template, instance, state } = await createLibrary(t);
  const load = async filePath => (await runMjsDiagramSource({ filePath, bytes: await readFile(filePath) })).source.nodes;
  const base = await load(template), first = await load(instance);
  assert.equal(base[0].details, 'Checklist item');
  assert.equal(first[0].details, 'Pending');
  await writeFile(state, JSON.stringify({ 'item-0': 'Approved' }));
  const updated = await load(instance);
  assert.equal(updated[0].details, 'Approved');
  assert.deepEqual(updated.map(node => node.id), base.map(node => node.id));
  assert.deepEqual(await load(template), base);
});

test('the CLI keeps portrait dimensions and writes the exact reading copy without a slide frame', browser, async t => {
  const { root, instance } = await createLibrary(t);
  const out = join(root, 'out');
  const { stdout } = await cli(['--source', instance, '--reading-png', '--out-dir', out]);
  const result = JSON.parse(stdout);
  assert.equal(isAbsolute(result.readingPngPath), false);
  assert.equal(resolve(result.readingPngPath), join(out, 'batch.reading.png'));
  const report = await json(result.checkPath);
  assert.equal(report.outputs.readingPng, 'batch.reading.png');
  assert.equal(report.outputs.png, 'batch.png');
  assert.ok(report.fit.zoom > 0 && report.fit.zoom < 0.55);
  assert.ok(!report.checks.some(row => ['FIT_ZOOM_MIN', 'FIT_ZOOM_WARNING', 'RENDERED_TEXT_MIN'].includes(row.code)));
  assert.ok(report.checks.find(row => row.code === 'TEXT_AT_100_PERCENT_MIN').passed);
  const loaded = await loadChainBundle(await readFile(result.bundlePath, 'utf8'));
  const { elements } = loaded.scenes[loaded.chain.rootViewId];
  assert.ok(elements.some(element => element.text === 'Pending'));
  const boxes = elements.filter(element => element.type === 'rectangle' && element.width === 365);
  assert.equal(boxes.length, 20);
  assert.ok(new Set(boxes.map(box => box.height)).size > 1);
  const height = Math.max(...boxes.map(box => box.y + box.height)) - Math.min(...boxes.map(box => box.y));
  const { widthPx, heightPx } = captionFrame(365 + 32, Math.ceil(height + 32));
  const dimensions = async file => {
    const bytes = await readFile(file);
    return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
  };
  assert.deepEqual(await dimensions(result.pngPath), [widthPx, heightPx]);
  assert.deepEqual(report.png, { width: widthPx, height: heightPx, scale: 1 });
  assert.deepEqual(await readFile(result.pngPath), await readFile(result.readingPngPath));
  const normal = await buildDiagram({ sourcePath: instance, outputDir: join(root, 'normal') });
  assert.deepEqual(await dimensions(normal.pngPath), [widthPx, heightPx]);
  assert.deepEqual(await dimensions(result.readingPngPath), [widthPx, heightPx]);
});

test('a scene beyond the raster limit still builds by default and never publishes a scaled reading PNG', browser, async t => {
  const { root } = await createLibrary(t);
  const sourcePath = join(root, 'tall.mjs');
  await writeFile(sourcePath, `import { Scene } from '@locus-forge/locus-draw';
const scene = new Scene({ style: 'default' });
const nodes = [0, 8300].map((y, i) => ({
  id: 'box-' + i, label: 'Box ' + i, elements: [scene.rect(0, y, 240, 60)],
}));
export default { id: 'tall', title: 'Tall canvas', scene, nodes };`);
  const normal = await buildDiagram({ sourcePath, outputDir: join(root, 'overview') });
  const { png } = await json(normal.checkPath);
  assert.ok(png.height > png.width && png.scale < 1 && png.scale > 0);
  assert.ok(!('readingPngPath' in normal));
  assert.ok(!('readingPng' in (await json(normal.checkPath)).outputs));
  const outputDir = join(root, 'full');
  await assert.rejects(buildDiagram({ sourcePath, outputDir, readingPng: true }),
    error => error.diagnostics.some(row => row.code === 'RASTER_LIMIT'));
  assert.ok(!(await readdir(outputDir)).some(name => /\.(reading\.png|locus-map\.json)$/.test(name)));
  assert.ok(!('readingPng' in (await json(join(outputDir, 'check.json'))).outputs));
});


test('wide exports grow with content and only a requested slide uses the reference frame', browser, async t => {
  const { root } = await createLibrary(t);
  const sourcePath = join(root, 'wide.mjs');
  await writeFile(sourcePath, `import { Scene } from '@locus-forge/locus-draw';
const scene = new Scene({ style: 'default' });
const nodes = [0, 1800].map((x, i) => ({
  id: 'card-' + i, label: 'Card ' + i, elements: [scene.rect(x, 0, 200, 60)],
}));
export default { id: 'wide', title: 'Parallel cases', scene, nodes };`);
  for (const singleScreen of [false, true]) {
    const build = await buildDiagram({ sourcePath, outputDir: join(root, String(singleScreen)), singleScreen });
    const report = await json(build.checkPath);
    const image = await readFile(build.pngPath);
    const frame = captionFrame(2032, 92);
    const size = singleScreen ? [1600, 1000] : [frame.widthPx, frame.heightPx];
    assert.deepEqual([image.readUInt32BE(16), image.readUInt32BE(20)], size);
    assert.deepEqual([report.png.width, report.png.height], size);
    assert.equal(report.checks.some(row => row.code === 'PNG_VIEWPORT'), singleScreen);
    assert.equal(report.checks.some(row => row.code === 'PNG_DIMENSIONS'), !singleScreen);
  }
});
