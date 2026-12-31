#!/usr/bin/env node
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { copyFile, cp, mkdir, mkdtemp, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs, promisify } from 'node:util';
import { resolveBrowserExecutable } from '../src/authoring/browserExecutable.mjs';
import { inspectDrawSkill } from './lib/draw-skill.mjs';

const exec = promisify(execFile);
const usage = 'Usage: node scripts/check-npm-package.mjs --map-tarball FILE --draw-tarball FILE --out-dir NEW_DIRECTORY [--chromium FILE]';

async function viewer(bin, args, options) {
  const child = spawn(bin, ['view', ...args], { ...options, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '', errors = '';
  child.stderr.on('data', part => { errors += part; });
  const url = await new Promise((done, reject) => {
    const timer = setTimeout(() => reject(new Error('Installed viewer startup timed out.')), 20000);
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('exit', code => { clearTimeout(timer); reject(new Error(`Installed viewer exited (${code}): ${errors}`)); });
    child.stdout.on('data', part => {
      output += part;
      if (!output.includes('\n')) return;
      const value = output.slice(0, output.indexOf('\n'));
      if (!value.startsWith('http://127.0.0.1:')) return;
      clearTimeout(timer); done(value);
    });
  }).catch(error => { child.kill('SIGTERM'); throw error; });
  return { url, close: async () => {
    if (child.exitCode !== null) return;
    const exited = new Promise(done => child.once('exit', done));
    child.kill('SIGTERM');
    await Promise.race([exited, new Promise((_, reject) => setTimeout(() => reject(new Error('Installed viewer did not close.')), 5000).unref())]);
  } };
}

async function checkViewer({ bin, document, executable, options, mapRoot, drawRoot, out }) {
  const { chromium } = createRequire(pathToFileURL(join(drawRoot, 'package.json')))('playwright-core');
  const before = JSON.parse(await readFile(document, 'utf8'));
  let browser, server, page;
  const errors = [], saves = [];
  try {
    browser = await chromium.launch({ executablePath: executable, headless: true, chromiumSandbox: true,
      args: ['--use-mock-keychain', '--password-store=basic'] });
    page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
    page.on('pageerror', error => errors.push(error.message));
    page.on('response', async response => {
      if (new URL(response.url()).pathname !== '/api/document' || response.request().method() !== 'POST') return;
      const item = { status: response.status() };
      if (response.status() >= 400) {
        const result = await response.json().catch(() => ({}));
        item.code = result.code; item.message = result.message;
      }
      saves.push(item);
    });
    server = await viewer(bin, [document], options);
    let origin = new URL(server.url).origin;
    await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    await page.goto(server.url);
    await page.locator('.lm-viewer[data-mode="view"] canvas').last().waitFor();
    const dirty = page.locator('.lm-save-status').filter({ hasText: 'Unsaved changes' });
    assert.equal(await dirty.count(), 0, 'Cold open must leave the document clean.');
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await page.locator('.lm-viewer[data-mode="edit"] canvas').last().waitFor();
    assert.equal(await dirty.count(), 0, 'Entering Edit must preserve the clean scene.');
    await page.getByRole('button', { name: 'Fit', exact: true }).click();
    const { ZOOM_STEP, fitCamera } = await import(pathToFileURL(join(mapRoot, 'src/viewer/camera.js')).href);
    const { isGuideElement } = await import(pathToFileURL(join(mapRoot, 'src/adapter/index.js')).href);
    const graph = before.scenes[before.chain.rootViewId].elements.filter(element => !isGuideElement(before.model, element));
    const shape = graph.find(element => element.customData?.locusMap?.kind === 'node' && element.customData.locusMap.role === 'shape');
    assert(shape, 'The packaged example must contain a card.');
    const viewport = await page.locator('.excalidraw').boundingBox();
    const camera = fitCamera(graph, viewport, { zoomMargin: ZOOM_STEP });
    const point = { x: viewport.x + (shape.x + shape.width * 0.6 + camera.scrollX) * camera.zoom.value,
      y: viewport.y + (shape.y + shape.height * 0.7 + camera.scrollY) * camera.zoom.value };
    // Drag one whole native card group; selecting arrows as well can deliberately change bindings.
    await page.mouse.move(point.x, point.y);
    await page.mouse.down();
    await page.mouse.move(point.x + 30, point.y, { steps: 12 });
    await page.mouse.up();
    await page.getByRole('button', { name: 'Save chain file', exact: true }).click();
    await page.locator('.lm-save-status').filter({ hasText: 'Saved to file' }).waitFor();
    const saved = JSON.parse(await readFile(document, 'utf8'));
    assert.deepEqual(saved.model, before.model, 'Native presentation editing must preserve the semantic model.');
    const viewId = before.chain.rootViewId;
    const original = before.scenes[viewId].elements.filter(element => !element.isDeleted);
    const current = new Map(saved.scenes[viewId].elements.map(element => [element.id, element]));
    const groups = new Map();
    for (const element of original) {
      const identity = element.customData?.locusMap;
      if (identity?.kind === 'node') groups.set(identity.semanticId, [...(groups.get(identity.semanticId) ?? []), element]);
    }
    const moved = [...groups.values()].some(elements => elements.length >= 2 && elements.some(e => e.type === 'rectangle')
      && elements.every(e => current.has(e.id) && current.get(e.id).x > e.x));
    assert(moved, 'At least one complete card group must move and survive Save.');
    await page.screenshot({ path: join(out, 'viewer-saved.png') });
    await server.close(); server = undefined;
    server = await viewer(bin, [document, '--read-only'], options);
    origin = new URL(server.url).origin;
    await page.goto(server.url);
    await page.locator('.lm-viewer[data-mode="view"] canvas').last().waitFor();
    assert.equal(await dirty.count(), 0, 'Read-only cold reopen must be clean.');
    assert(await page.getByRole('button', { name: 'Save chain file', exact: true }).isDisabled(), 'Read-only reopen must disable Save.');
    await page.screenshot({ path: join(out, 'viewer-reopened.png') });
    assert.deepEqual(JSON.parse(await readFile(document, 'utf8')), saved, 'Reopening must retain the saved document.');
    assert.deepEqual(errors, [], 'The packaged viewer must load without JavaScript errors.');
    return { saved: true, reopenedReadOnly: true, completeGroupMoved: true, modelPreserved: true };
  } catch (error) {
    if (page) {
      await page.screenshot({ path: join(out, 'viewer-failure.png') }).catch(() => {});
      await writeFile(join(out, 'viewer-failure.json'), JSON.stringify({ errors, saves,
        body: (await page.locator('body').innerText().catch(() => '')).slice(0, 12000) }, null, 2));
    }
    throw error;
  } finally {
    await browser?.close();
    await server?.close();
  }
}

// Build linked native .mjs topics with Draw catalog icons and inline materials;
// verify wire icon references, cold icon hydration, and cold card return navigation.
async function checkLinkedJsTopics({ bin, options, drawRoot, executable, out }) {
  const iconId = 'data_data_quality_check_02-11';
  const project = join(options.cwd, 'linked-demo');
  const libraryDir = join(project, '.locus-map');
  await mkdir(join(libraryDir, 'intake/materials'), { recursive: true });
  await mkdir(join(libraryDir, 'rules'), { recursive: true });
  await writeFile(join(libraryDir, 'intake/materials/notes.md'), '# Validation notes\n\nRows need an ID and sample date.\n');
  await writeFile(join(libraryDir, 'intake/intake.mjs'), `export default {
  schemaVersion: 1,
  id: 'intake',
  title: 'Batch intake',
  question: 'Which rows reach storage?',
  profile: 'editorial-v5',
  accent: 'check',
  nodes: [
    { id: 'receive', kind: 'person', label: 'Incoming batch', details: 'Submits four rows.' },
    { id: 'check', kind: 'component', label: 'Validate batch', iconId: '${iconId}',
      details: 'Skips rows without a date.', materials: ['materials/notes.md'] },
    { id: 'store', kind: 'component', label: 'Store unique rows', iconId: '${iconId}',
      details: 'Appends the first dated row per ID.' },
  ],
  relations: [
    { id: 'receive-check', from: 'receive', to: 'check', label: 'submits rows', details: 'Passes all rows.' },
    { id: 'accept', from: 'check', to: 'store', label: 'accepted rows', details: 'First dated row per ID.' },
  ],
  mainPath: ['receive', 'check', 'store'],
  layout: { mode: 'auto', direction: 'LR' },
};\n`);
  await writeFile(join(libraryDir, 'rules/rules.mjs'), `export default {
  schemaVersion: 1,
  id: 'rules',
  title: 'Validation rules',
  question: 'How is eligibility decided?',
  profile: 'c4-reference-v1',
  nodes: [
    { id: 'context', kind: 'component', label: 'Checks used by batch intake', details: 'Returns to Batch intake.' },
    { id: 'keys', kind: 'component', label: 'Identity checks', details: 'Tracks accepted IDs.' },
    { id: 'unique', kind: 'component', label: 'First eligible row per ID', details: 'First dated row wins.' },
  ],
  relations: [
    { id: 'check-keys', from: 'context', to: 'keys', label: 'requires', details: 'Checks ID presence.' },
    { id: 'unique-key', from: 'keys', to: 'unique', label: 'retains', details: 'Keeps first match.' },
  ],
  layout: { mode: 'auto', direction: 'LR' },
};\n`);
  await writeFile(join(libraryDir, 'locus-map.toml'), [
    'title = "Batch library"',
    'entry = { map = "intake/intake.locus-map.json", view = "intake" }',
    'order = ["intake", "rules"]',
    '',
    '[[links]]',
    'from = { map = "intake/intake.locus-map.json", view = "intake", trigger = "check" }',
    'to = { map = "rules/rules.locus-map.json", view = "rules", node = "context" }',
    '',
    '[[links]]',
    'from = { map = "intake/intake.locus-map.json", view = "intake", trigger = "store" }',
    'to = { map = "rules/rules.locus-map.json", view = "rules", node = "unique" }',
    '',
    '[[links]]',
    'from = { map = "rules/rules.locus-map.json", view = "rules", trigger = "context" }',
    'to = { map = "intake/intake.locus-map.json", view = "intake", node = "check" }',
    '',
  ].join('\n'));

  await exec(bin, ['build', '--source', join(libraryDir, 'intake/intake.mjs'), '--out-dir', join(out, 'linked-intake')], options);
  await exec(bin, ['build', '--source', join(libraryDir, 'rules/rules.mjs'), '--out-dir', join(out, 'linked-rules')], options);

  const wire = JSON.parse(await readFile(join(libraryDir, 'intake/intake.locus-map.json'), 'utf8'));
  assert.equal(wire.manifest.version, 4);
  const scene = wire.scenes[wire.chain.rootViewId];
  assert.deepEqual(scene.files, {});
  assert.deepEqual(
    scene.elements.filter(part => part.type === 'image').map(part => part.fileId),
    Array(2).fill(`draw-icon:v1:${iconId}`),
  );

  const server = await viewer(bin, [libraryDir, '--read-only'], options);
  let browser;
  try {
    const { chromium } = createRequire(pathToFileURL(join(drawRoot, 'package.json')))('playwright-core');
    browser = await chromium.launch({ executablePath: executable, headless: true, chromiumSandbox: true,
      args: ['--use-mock-keychain', '--password-store=basic'] });
    const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
    await page.goto(server.url);
    await page.locator('.lm-viewer[data-mode="view"] canvas').last().waitFor();
    const dirty = page.locator('.lm-save-status').filter({ hasText: 'Unsaved changes' });
    assert.equal(await dirty.count(), 0, 'Cold icon hydration must leave the document clean.');

    const detail = new URL(server.url);
    const projectId = detail.searchParams.get('project');
    detail.hash = '';
    detail.search = new URLSearchParams({ project: projectId, map: 'rules/rules.locus-map.json', view: 'rules', node: 'unique' }).toString();
    for (const [action, node] of [[/Return to .*Store unique rows/, 'store'], [/Open diagram:.*Batch intake.*Validate batch/, 'check']]) {
      await page.goto(detail.href);
      await page.getByRole('button', { name: action }).first().click({ timeout: 15000 });
      await page.waitForURL(url => url.searchParams.get('map') === 'intake/intake.locus-map.json' && url.searchParams.get('node') === node);
    }
    const home = page.getByRole('link', { name: 'Locus Map home', exact: true });
    await home.waitFor({ state: 'visible' });
    const mark = home.locator('img');
    await mark.evaluate(image => image.decode());
    assert.equal(await mark.evaluate(image => image.currentSrc),
      await page.locator('link[rel="icon"]').evaluate(icon => icon.href),
      'The installed viewer must load the same icon in the header and browser tab.');
  } finally {
    try { await browser?.close(); } finally { await server.close(); }
  }
}

async function checkPlantuml({ bin, options, mapRoot, fromMap, doctor, out }) {
  const provider = dirname(fromMap.resolve('@locus-forge/locus-draw-legacy/package.json'));
  const metadata = JSON.parse(await readFile(join(provider, 'package.json'), 'utf8'));
  assert.equal(metadata.name, '@locus-forge/locus-draw');
  assert.equal(metadata.version, '0.9.12');
  assert.equal(doctor.plantumlAvailable, true);
  assert.equal(fileURLToPath(doctor.plantumlSkillPath), fromMap.resolve('@locus-forge/locus-draw-legacy/skill'));
  const example = new URL('assets/examples/minimal.puml', doctor.plantumlSkillPath);
  const original = join(options.cwd, 'original.puml');
  await copyFile(example, original);
  const convert = (input, output) => exec(process.execPath, [
    join(mapRoot, 'scripts/convert-map-source.mjs'), '--source', input, '--out', output,
  ], options);
  const json = join(options.cwd, 'converted.map.json'), printed = join(options.cwd, 'printed.puml');
  await convert(original, json);
  await convert(json, printed);
  const build = async (source, name) => {
    const dir = join(out, name);
    await exec(bin, ['build', '--source', source, '--out-dir', dir], options);
    const check = JSON.parse(await readFile(join(dir, 'check.json'), 'utf8'));
    assert.equal(check.render, 'passed');
    const bundle = JSON.parse(await readFile(join(dir, check.outputs.bundle), 'utf8'));
    assert.equal(bundle.manifest.provenance.tools.locusDraw, doctor.draw.installedVersion);
    return bundle;
  };
  const textMap = await build(printed, 'plantuml');
  assert.deepEqual(textMap.model.nodes.map(node => node.id), ['customer', 'shop']);
  const invalid = join(options.cwd, 'invalid.puml');
  await writeFile(invalid, '@startuml test\n!include unsupported.puml\n@enduml\n');
  await assert.rejects(convert(invalid, join(options.cwd, 'invalid.map.json')), error =>
    error.code === 2 && /invalid\.puml:2:1 PREPROCESSOR_UNSUPPORTED/u.test(error.stderr));

  // A broken compatibility installation must leave the current engine usable.
  await rename(provider, provider + '.unavailable');
  try {
    const partial = JSON.parse((await exec(bin, ['doctor', '--json'], options)).stdout);
    assert(partial.buildReady && partial.viewReady && !partial.plantumlAvailable);
    const jsonMap = await build(json, 'converted-json');
    assert.deepEqual(jsonMap.model, textMap.model);
    assert.deepEqual(jsonMap.chain, textMap.chain);
    await assert.rejects(convert(original, join(options.cwd, 'refused.map.json')), error =>
      error.code === 2 && error.stderr.includes('PLANTUML_UNAVAILABLE'));
  } finally {
    await rename(provider + '.unavailable', provider);
  }
}

async function main() {
  const { values } = parseArgs({ options: {
    'map-tarball': { type: 'string' }, 'draw-tarball': { type: 'string' },
    'out-dir': { type: 'string' }, chromium: { type: 'string' }, help: { type: 'boolean' },
  } });
  if (values.help) { console.log(usage); return; }
  if (!values['map-tarball'] || !values['draw-tarball'] || !values['out-dir']) throw new Error(usage);
  const archives = await Promise.all([values['draw-tarball'], values['map-tarball']].map(path => realpath(resolve(path))));
  const executable = (await resolveBrowserExecutable({ chromiumPath: values.chromium, source: 'flag' })).path;
  const out = resolve(values['out-dir']);
  await mkdir(dirname(out), { recursive: true }); await mkdir(out);
  const temporary = await realpath(await mkdtemp(join(tmpdir(), 'locus-map-consumer-')));
  try {
    const project = join(temporary, 'project'), cwd = join(temporary, 'elsewhere'), home = join(temporary, 'home');
    for (const path of [project, cwd, home, join(temporary, 'bin')]) await mkdir(path);
    await writeFile(join(temporary, 'bin/git'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
    await writeFile(join(project, 'package.json'), JSON.stringify({ name: 'map-archive-check', version: '1.0.0', private: true, type: 'module' }));
    // No operator npm/Git configuration or credentials reach this clean consumer.
    const env = Object.fromEntries(['PATH', 'SystemRoot', 'COMSPEC', 'PATHEXT', 'LANG', 'LC_ALL', 'TZ', 'TMPDIR', 'TEMP', 'TMP']
      .filter(name => process.env[name] !== undefined).map(name => [name, process.env[name]]));
    Object.assign(env, { HOME: home, PATH: join(temporary, 'bin') + ':' + env.PATH, CHROMIUM_PATH: executable,
      npm_config_userconfig: join(home, '.npmrc'), npm_config_cache: join(temporary, 'cache'),
      npm_config_registry: 'https://registry.npmjs.org', GIT_CONFIG_GLOBAL: join(home, '.gitconfig'), GIT_TERMINAL_PROMPT: '0' });
    await exec('npm', ['install', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund', ...archives], { cwd: project, env, timeout: 240000, maxBuffer: 4 * 1024 * 1024 });
    const require = createRequire(pathToFileURL(join(project, 'package.json')));
    const mapRoot = dirname(require.resolve('@locus-forge/locus-map/package.json'));
    const fromMap = createRequire(pathToFileURL(join(mapRoot, 'package.json')));
    const drawRoot = dirname(fromMap.resolve('@locus-forge/locus-draw/package.json'));
    const renderer = fromMap.resolve('@excalidraw/excalidraw');
    assert(relative(mapRoot, drawRoot).startsWith('..'), 'Draw must actually be hoisted above Map.');
    assert(relative(mapRoot, renderer).startsWith('..'), 'Excalidraw must actually be hoisted above Map.');
    const metadata = JSON.parse(await readFile(join(mapRoot, 'package.json'), 'utf8'));
    const drawMetadata = JSON.parse(await readFile(join(drawRoot, 'package.json'), 'utf8'));
    const { drawDependencyRangeForVersion, parseExactSemver } = await import(pathToFileURL(join(mapRoot, 'src/authoring/runtimeIdentity.mjs')).href);
    assert(metadata.dependencies.vite && !metadata.devDependencies?.vite, 'Map must directly declare its production Vite.');
    assert.equal(metadata.dependencies['@locus-forge/locus-draw'], drawDependencyRangeForVersion(drawMetadata.version),
      'Packed Map archive must declare a patch-compatible Draw range (~X.Y.Z) for stable Draw versions.');
    assert.equal(metadata.private, false);
    assert.equal(metadata.scripts?.prepare, undefined);
    const bin = join(project, 'node_modules/.bin/locus-map'), options = { cwd, env, timeout: 180000, maxBuffer: 8 * 1024 * 1024 };
    assert.match((await exec(bin, ['--help'], options)).stdout, /view --help/);
    const guide = join(mapRoot, 'docs/VIEWER-LAUNCH.md');
    assert((await exec(bin, ['view', '--help'], options)).stdout.includes(guide));
    assert((await readFile(guide, 'utf8')).includes('~/.locus-map/projects.toml'));

    const doctor = JSON.parse((await exec(bin, ['doctor', '--json'], options)).stdout);
    assert(doctor.buildReady && doctor.viewReady, 'Installed doctor must admit build and the included viewer.');
    assert.equal(doctor.draw.status, 'npm-version');
    assert.equal(doctor.draw.installedVersion, drawMetadata.version);
    assert.equal(await realpath(join(project, 'node_modules/.bin/locus-draw')), join(drawRoot, drawMetadata.bin['locus-draw']));
    assert.equal(metadata.dependencies['@locus-forge/locus-draw-legacy'], 'npm:@locus-forge/locus-draw@0.9.12');
    await checkPlantuml({ bin, options, mapRoot, fromMap, doctor, out });
    assert.equal(doctor.mapSkillPath, fromMap.resolve('@locus-forge/locus-map/skill'));
    assert.equal(doctor.researchSkillPath, fromMap.resolve('@locus-forge/locus-map/research-skill'));
    assert.equal(doctor.riskStormingSkillPath, require.resolve('@locus-forge/locus-map/risk-storming-skill'));
    const riskSkill = await readFile(doctor.riskStormingSkillPath, 'utf8');
    assert.match(riskSkill, /^name: risk-storming$/m);
    await exec(bin, ['link-skills', '--skill', 'risk-storming'], options);
    for (const host of ['.agents', '.claude']) {
      const linked = join(cwd, host, 'skills/risk-storming/SKILL.md');
      assert.equal(await realpath(linked), doctor.riskStormingSkillPath);
    }
    for (const resource of ['assets/register.md', 'references/recovery.md']) {
      assert.ok(riskSkill.includes(`(${resource})`));
      assert.ok((await readFile(join(dirname(doctor.riskStormingSkillPath), resource), 'utf8')).trim());
    }
    assert.equal(Object.hasOwn(doctor, 'draftSkillPath'), false);
    assert.equal(Object.hasOwn(doctor, 'primitivesSkillPath'), false);
    assert.throws(() => fromMap.resolve('@locus-forge/locus-map/draft-skill'));
    assert.throws(() => fromMap.resolve('@locus-forge/locus-map/primitives-skill'));
    for (const removed of ['skills/locus-map-draft', 'skills/locus-map-primitives']) {
      await assert.rejects(stat(join(mapRoot, removed)), { code: 'ENOENT' });
    }
    const skillRefs = ['draft-variants.md', 'scene-and-profiles.md', 'inspector-and-materials.md', 'library-and-series.md', 'notation-and-review.md']
      .map(name => join(dirname(doctor.mapSkillPath), 'references', name));
    await readFile(join(doctor.productRoot, 'docs/PLANTUML-BINDINGS.md'), 'utf8');
    for (const path of [doctor.mapSkillPath, ...skillRefs, doctor.researchSkillPath, fileURLToPath(doctor.drawSkillPath)]) {
      await readFile(path, 'utf8');
    }

    await checkLinkedJsTopics({ bin, options, drawRoot, executable, out });
    const registryDir = join(home, '.locus-map');
    await mkdir(registryDir, { recursive: true });
    await writeFile(join(registryDir, 'projects.toml'), [
      '[[projects]]',
      'name = "Workspace"',
      `folder = ${JSON.stringify(join(project, '.locus-map'))}`,
      `source_root = ${JSON.stringify(project)}`,
      '',
      '[[projects]]',
      'name = "Diagrams"',
      `folder = ${JSON.stringify(join(cwd, '.locus-map'))}`,
      `source_root = ${JSON.stringify(cwd)}`,
      '',
    ].join('\n'));
    const registered = await viewer(bin, ['--read-only', '--port', '0'], options);
    try {
      const address = new URL(registered.url);
      const response = await fetch(new URL('/api/projects', address), { headers: {
        'X-Locus-Workspace': new URLSearchParams(address.hash.slice(1)).get('workspace'),
      } });
      assert.deepEqual((await response.json()).projects.map(item => item.name), ['Workspace', 'Diagrams']);
      await assert.rejects(exec(bin, ['view', '--read-only', '--port', address.port], options), /in use/);
    } finally { await registered.close(); }
    await writeFile(join(registryDir, 'projects.toml'), '[[projects]\n');
    await assert.rejects(exec(bin, ['view'], options), /view --local/);
    const isolated = await viewer(bin, ['--local', '--read-only'], options);
    try {
      const address = new URL(isolated.url);
      const hashParams = new URLSearchParams(address.hash.slice(1));
      assert.equal(hashParams.has('write'), false);
      const workspaceToken = hashParams.get('workspace');
      assert.ok(workspaceToken, 'Read-only --local launch must issue an operator workspace token without write access.');
      const catalogUrl = new URL('/api/project', address);
      catalogUrl.search = address.search;
      const sharedCatalog = await (await fetch(catalogUrl)).json();
      assert.equal(sharedCatalog.workspace.shared, true);
      assert.equal(sharedCatalog.workspace.projectPath, undefined);
      const operatorCatalog = await (await fetch(catalogUrl, { headers: { 'X-Locus-Workspace': workspaceToken } })).json();
      assert.equal(operatorCatalog.workspace.projectPath, cwd);
    } finally { await isolated.close(); }

    await exec(process.execPath, [join(mapRoot, 'src/research/cli.mjs'), '--init', join(cwd, 'packet.json')], options);
    const research = join(cwd, 'research-input');
    await exec(process.execPath, [join(mapRoot, 'skills/locus-map-research/assets/examples/prepare.mjs'), 'component', research], options);
    await exec(bin, ['build', '--single-diagram', '--author', join(research, 'author.mjs'),
      '--research', join(research, 'packet.json'), '--source-bindings', join(research, 'bindings.json'),
      '--out-dir', join(out, 'constructed-research')], options);
    const researched = JSON.parse(await readFile(join(out, 'constructed-research/build.json'), 'utf8'));
    assert.equal(researched.status, 'verified', 'The prepared research example must use the official renderer and restore.');
    assert.equal(researched.measurementBasis, 'built-official-scene');

    const { entry: drawEntry, index: drawIndex, jsGuide } = await inspectDrawSkill(doctor.drawSkillPath);
    for (const resource of [drawEntry, drawIndex, jsGuide]) {
      assert((await readFile(resource, 'utf8')).trim().length > 0);
    }

    const jsExampleDir = join(cwd, 'c4-role-zoned');
    await cp(join(mapRoot, 'skills/locus-map/assets/examples/c4-role-zoned'), jsExampleDir, { recursive: true });
    await exec(bin, ['build', '--source', join(jsExampleDir, 'c4-role-zoned.mjs'), '--out-dir', join(out, 'build')], options);
    const check = JSON.parse(await readFile(join(out, 'build/check.json'), 'utf8'));
    assert.equal(check.render, 'passed');
    assert(!check.checks.some(row => row.severity === 'error' && !row.passed));
    const document = join(out, 'editable.locus-map.json');
    await copyFile(join(out, 'build/c4-role-zoned.locus-map.json'), document);
    const jsMap = JSON.parse(await readFile(document, 'utf8'));
    assert.equal(jsMap.manifest.provenance.tools.locusDraw, drawMetadata.version);
    const viewing = await checkViewer({ bin, document, executable, options, mapRoot, drawRoot, out });

    const packagePath = join(drawRoot, 'package.json'), original = await readFile(packagePath, 'utf8');
    try {
      const parsedDraw = parseExactSemver(drawMetadata.version);
      if (parsedDraw && parsedDraw.prerelease === null && parsedDraw.build === null) {
        const nextPatch = `${parsedDraw.major}.${parsedDraw.minor}.${parsedDraw.patch + 1}`;
        await writeFile(packagePath, JSON.stringify({ ...JSON.parse(original), version: nextPatch }));
        const patchedDoctor = JSON.parse((await exec(bin, ['doctor', '--json'], options)).stdout);
        assert(patchedDoctor.buildReady && patchedDoctor.viewReady, `Doctor must accept newer Draw patch ${nextPatch}.`);
        assert.equal(patchedDoctor.draw.status, 'npm-version');
        assert.equal(patchedDoctor.draw.installedVersion, nextPatch);
      }
      await writeFile(packagePath, JSON.stringify({ ...JSON.parse(original), version: '0.0.0' }));
      await assert.rejects(exec(bin, ['doctor', '--json'], options), error => {
        if (error.code !== 2) return false;
        const parsed = JSON.parse(error.stdout);
        return !parsed.buildReady && parsed.reasons.some(reason => reason.includes('does not match') && reason.includes('0.0.0'));
      });
    } finally { await writeFile(packagePath, original); }
    for (const subpath of ['assets/browser', 'scene/browser', 'graph-layout/prepare-assets', 'graph-layout/engines', 'geometry', 'markdown']) {
      const entry = fromMap.resolve('@locus-forge/locus-draw/' + subpath);
      await rename(entry, entry + '.unavailable');
      try { await assert.rejects(exec(bin, ['doctor', '--json'], options), error => error.code === 2 && error.stdout.includes('output is incomplete')); }
      finally { await rename(entry + '.unavailable', entry); }
    }
    await rename(join(drawRoot, 'dist'), join(drawRoot, 'dist-unavailable'));
    try { await assert.rejects(exec(bin, ['doctor', '--json'], options), error => error.code === 2 && error.stdout.includes('no built dist')); }
    finally { await rename(join(drawRoot, 'dist-unavailable'), join(drawRoot, 'dist')); }
    for (const resource of [drawEntry, drawIndex, jsGuide]) {
      const file = fileURLToPath(resource);
      await rename(file, file + '.unavailable');
      try {
        await assert.rejects(exec(bin, ['doctor', '--json'], options), error => {
          if (error.code !== 2) return false;
          const parsed = JSON.parse(error.stdout);
          return !parsed.buildReady && parsed.drawSkillPath === null && parsed.reasons.some(reason => reason.includes(file));
        });
      } finally { await rename(file + '.unavailable', file); }
    }
    const report = { status: 'passed', node: process.version, productionOnly: true, installScripts: false, gitAvailable: false,
      hoisted: { draw: relative(mapRoot, drawRoot), renderer: relative(mapRoot, renderer) }, draw: doctor.draw,
      plantumlRoundTrip: true, jsonWithoutPlantuml: true,
      installedSkillsReadable: true, primitiveDirectReturns: true, catalogIconHydration: true,
      researchInit: true, constructedResearchBuild: true,
      liveResearchAndReader: 'unverified', sourceExample: 'c4-role-zoned', ...viewing,
      wrongDrawVersionRefused: true, incompleteDrawRefused: true, partialDrawEntriesRefused: true,
      missingDrawSkillRefused: true };
    await writeFile(join(out, 'package-check.json'), JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify(report, null, 2));
  } finally { await rm(temporary, { recursive: true, force: true }); }
}

try { await main(); }
catch (error) { console.error(`check-npm: ${error.message.replace(/#(write|workspace)=[^\s"']+/gu, '#$1=[redacted]')}`); process.exitCode = 1; }
