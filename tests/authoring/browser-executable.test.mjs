import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { browserCandidates, browserEvidence, resolveBrowserExecutable } from '../../src/authoring/browserExecutable.mjs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const has = code => error => error.diagnostics?.some(row => row.code === code);
function fixture({ available = ['/fake/chrome'], links = {}, directories = [], inaccessible = [], version = 'Google Chrome 157.0.8103.39\n' } = {}) {
  const observed = [], probes = [];
  return { observed, probes, options: {
    env: {}, platform: 'darwin', home: '/test-home', cwd: '/project',
    candidates: available.map(path => ({ path, location: 'test installation' })),
    files: {
      async realpath(path) { observed.push(path); if (!available.includes(path) && !Object.hasOwn(links, path)) throw new Error('ENOENT'); return links[path] ?? path; },
      async stat(path) { return { isFile: () => !directories.includes(path) }; },
      async access(path, mode) { assert.equal(mode, 1); if (inaccessible.includes(path)) throw new Error('EACCES'); },
    },
    async probe(path, args, limits) { probes.push({ path, args, limits }); return { stdout: version }; },
  } };
}

test('macOS candidates search Chrome, Chromium and Edge in system then user Applications', () => {
  const candidates = browserCandidates({ platform: 'darwin', env: {}, home: '/test-home' });
  assert.deepEqual(candidates.map(row => row.path), ['/Applications', '/test-home/Applications'].flatMap(root => [
    `${root}/Google Chrome.app/Contents/MacOS/Google Chrome`, `${root}/Chromium.app/Contents/MacOS/Chromium`, `${root}/Microsoft Edge.app/Contents/MacOS/Microsoft Edge`,
  ]));
  assert(!JSON.stringify(candidates).includes('Firefox'));
});
test('Linux candidates follow PATH directory and product order, excluding snap, then /opt', () => {
  const candidates = browserCandidates({ platform: 'linux', env: { PATH: '/first:/snap/bin:/second' }, home: '/test-home' });
  const names = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge', 'microsoft-edge-stable'];
  assert.deepEqual(candidates.map(row => row.path), [...['/first', '/second'].flatMap(root => names.map(name => `${root}/${name}`)), '/opt/google/chrome/chrome', '/opt/microsoft/msedge/msedge']);
  assert.equal(candidates[6].location, 'Linux PATH entry 3');
  assert.equal(browserCandidates({ platform: 'linux', env: { PATH: ':/snap/bin:/third' } })[0].location, 'Linux PATH entry 3');
});
for (const source of ['flag', 'api']) test(`explicit ${source} wins over invalid environment and resolves relative paths and symlinks`, async () => {
  const f = fixture({ links: { '/project/bin/chrome': '/real/chrome' } });
  const browser = await resolveBrowserExecutable({ ...f.options, chromiumPath: 'bin/chrome', source, env: { CHROMIUM_PATH: '/missing' } });
  assert.equal(browser.path, '/real/chrome'); assert.equal(browser.source, source);
  assert.deepEqual(f.observed, ['/project/bin/chrome']);
  assert.deepEqual(f.probes[0].args, ['--version']);
  assert(f.probes[0].limits.timeoutMs > 0); assert(f.probes[0].limits.maxBuffer < 10000);
  assert.deepEqual(browserEvidence(browser), { source, product: 'Google Chrome', version: '157.0.8103.39', location: 'explicit override' });
});
test('environment override precedes candidates; empty environment falls through to discovery', async () => {
  const f = fixture({ available: ['/fake/chrome', '/env/chrome'] });
  assert.equal((await resolveBrowserExecutable({ ...f.options, env: { CHROMIUM_PATH: '/env/chrome' } })).source, 'env');
  for (const value of ['', '  ']) assert.equal((await resolveBrowserExecutable({ ...f.options, env: { CHROMIUM_PATH: value } })).source, 'discovered');
});
for (const value of ['', ' ', null, '/missing', '/fake/Chrome.app', '/fake/blocked', '/snap/bin/chromium']) test(`invalid override ${JSON.stringify(value)} is refused without fallback`, async () => {
  const f = fixture({ available: ['/fake/chrome', '/fake/Chrome.app', '/fake/blocked', '/snap/bin/chromium'], directories: ['/fake/Chrome.app'], inaccessible: ['/fake/blocked'] });
  await assert.rejects(resolveBrowserExecutable({ ...f.options, chromiumPath: value }), has('BROWSER_REQUIRED'));
  assert.equal(f.probes.length, 0);
});
test('invalid environment is refused without discovery', async () => {
  const f = fixture();
  await assert.rejects(resolveBrowserExecutable({ ...f.options, env: { CHROMIUM_PATH: '/missing' } }), /CHROMIUM_PATH names an unavailable/);
  assert.deepEqual(f.observed, ['/missing']);
});
test('invalid overrides name their kind without disclosing their value', async () => {
  const f = fixture(), privatePath = '/Users/private/browser';
  for (const [options, kind] of [
    [{ chromiumPath: privatePath, source: 'flag' }, '--chromium'],
    [{ chromiumPath: privatePath }, 'API chromiumPath'],
    [{ env: { CHROMIUM_PATH: privatePath } }, 'CHROMIUM_PATH'],
  ]) await assert.rejects(resolveBrowserExecutable({ ...f.options, ...options }), error => {
    assert(error.message.includes(kind)); assert(!error.message.includes(privatePath)); return true;
  });
});
test('discovery excludes a link whose realpath is the snap launcher', async () => {
  const f = fixture({ links: { '/fake/chromium': '/usr/bin/snap' } });
  const browser = await resolveBrowserExecutable({ ...f.options,
    candidates: ['/fake/chromium', '/fake/chrome'].map(path => ({ path, location: 'test installation' })) });
  assert.equal(browser.path, '/fake/chrome');
  assert.deepEqual(f.probes.map(row => row.path), ['/fake/chrome']);
});
test('discovery skips nonfiles and nonexecutables and canonicalizes the selected link', async () => {
  const f = fixture({ available: ['/fake/Chrome.app', '/fake/blocked'], directories: ['/fake/Chrome.app'], inaccessible: ['/fake/blocked'], links: { '/fake/link': '/real/chrome' } });
  const browser = await resolveBrowserExecutable({ ...f.options, candidates: ['/fake/Chrome.app', '/fake/blocked', '/fake/link'].map(path => ({ path, location: 'test installation' })) });
  assert.equal(browser.path, '/real/chrome'); assert.equal(browser.source, 'discovered');
});
test('no browser reports searched locations and the override without looking in caches or Firefox', async () => {
  const f = fixture({ available: [] });
  const candidates = browserCandidates(f.options);
  await assert.rejects(resolveBrowserExecutable({ ...f.options, candidates }), error => {
    assert(has('BROWSER_REQUIRED')(error));
    assert.match(error.message, /macOS \/Applications: Google Chrome\.app, Chromium\.app, Microsoft Edge\.app/);
    assert.match(error.message, /macOS ~\/Applications: Google Chrome\.app, Chromium\.app, Microsoft Edge\.app/);
    assert(!error.message.includes('/test-home'));
    assert.match(error.message, /Pass --chromium PATH or set CHROMIUM_PATH/);
    return true;
  });
  assert.deepEqual(f.observed, candidates.map(row => row.path));
  await assert.rejects(resolveBrowserExecutable({ ...f.options, candidates: [] }), error =>
    error.code === 'BROWSER_REQUIRED' && /Searched: \(no candidates\)/u.test(error.message));
});
test('missing Linux browser lists portable PATH positions without user directories', async () => {
  const f = fixture({ available: [] });
  const env = { PATH: '/home/private/bin:/snap/bin:/Users/private/bin' };
  await assert.rejects(resolveBrowserExecutable({ ...f.options, platform: 'linux', env,
    candidates: browserCandidates({ platform: 'linux', env }) }), error => {
    assert.match(error.message, /Linux PATH entry 1: google-chrome, google-chrome-stable, chromium, chromium-browser, microsoft-edge, microsoft-edge-stable/);
    assert.match(error.message, /Linux PATH entry 3:/);
    assert.match(error.message, /Linux \/opt\/google\/chrome: chrome/);
    assert(!error.message.includes('/home/private')); assert(!error.message.includes('/Users/private')); return true;
  });
});
test('failed version probe is nonfatal and does not switch browser; evidence excludes paths', async () => {
  const f = fixture();
  const browser = await resolveBrowserExecutable({ ...f.options, probe: async () => { throw new Error('version failed'); } });
  assert.equal(browser.path, '/fake/chrome');
  assert.deepEqual(browserEvidence(browser), { source: 'discovered', product: 'unknown', version: 'unknown', location: 'test installation' });
});
for (const version of ['/Users/private/browser 157.1', 'Firefox 157.1']) test('unexpected version output cannot leak into portable evidence: ' + version, async () => {
  const f = fixture({ version });
  const evidence = browserEvidence(await resolveBrowserExecutable(f.options));
  assert.equal(evidence.product, 'unknown'); assert.equal(evidence.version, 'unknown');
});
test('buildDiagram resolves once, shares the descriptor and returns portable browser evidence in CLI stdout', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'browser-resolver-build-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const descriptor = await resolveBrowserExecutable(fixture().options);
  const receipt = join(directory, 'operations.json');
  const moduleSource = `
    import { writeFile } from 'node:fs/promises';
    import { runBrowserBuild as build, runBrowserRestore as restore } from ${JSON.stringify(new URL('../helpers/default-routing-browser.mjs', import.meta.url).href)};
    const browser = ${JSON.stringify(descriptor)}, operations = [];
    runBrowserBuild.resolveExecutable = async () => { operations.push('resolve'); return browser; };
    function observe(options, operation) {
      if (options.browser !== browser || options.browser.path !== browser.path || options.chromiumPath !== undefined) throw new Error('Browser selection changed.');
      operations.push(operation);
    }
    export async function runBrowserBuild(options) { observe(options, 'build'); return build(options); }
    export async function runBrowserRestore(options) {
      observe(options, 'restore'); await writeFile(${JSON.stringify(receipt)}, JSON.stringify(operations)); return restore(options);
    }
  `;
  const moduleUrl = 'data:text/javascript,' + encodeURIComponent(moduleSource);
  const loader = 'data:text/javascript,' + encodeURIComponent(`export async function resolve(specifier, context, next) {
    if (specifier === './browserBuild.mjs' && context.parentURL?.endsWith('/buildDiagram.mjs'))
      return { url: ${JSON.stringify(moduleUrl)}, shortCircuit: true };
    return next(specifier, context);
  }`);
  const output = join(directory, 'output');
  const { stdout } = await promisify(execFile)(process.execPath, ['--import', './tests/setup.mjs', '--loader', loader,
    'scripts/build-map.mjs', '--source', 'tests/fixtures/authoring/diagram-source-a.map.json', '--out-dir', output],
  { cwd: new URL('../../', import.meta.url).pathname, timeout: 15000 });
  assert.deepEqual(JSON.parse(await readFile(receipt, 'utf8')), ['resolve', 'build', 'restore']);
  const check = JSON.parse(await readFile(join(output, 'check.json'), 'utf8'));
  assert.deepEqual(check.browser, browserEvidence(descriptor));
  assert(!JSON.stringify(check.browser).includes(descriptor.path));
  const result = JSON.parse(stdout);
  assert.deepEqual(result.browser, check.browser);
  for (const [key, filename] of Object.entries({ outputDir: '', bundlePath: 'slice-a-draft.locus-map.json', pngPath: 'slice-a-draft.png', checkPath: 'check.json' })) {
    assert(!isAbsolute(result[key])); assert.equal(resolve(result[key]), join(output, filename));
  }
  assert(!stdout.includes(`"${directory}`)); assert(!stdout.includes(descriptor.path));
});

// Both stubs exit before requesting a page. Start Vite in the fixture directory
// so repository asset preparation cannot consume the launch diagnostic budget.
// browser-transport.test.mjs exercises the real project configuration and assets.
test('a discovered executable that exits immediately names the selection and never falls back', async t => {
  const { writeFile } = await import('node:fs/promises');
  const { runBrowserBuild } = await import('../../src/authoring/browserBuild.mjs');
  const directory = await mkdtemp(join(tmpdir(), 'browser-discovered-exit-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const executable = join(directory, 'browser');
  await writeFile(executable, `#!${process.execPath}\nprocess.exit(0);\n`, { mode: 0o700 });
  const f = fixture({ available: [executable, '/never-launched'] });
  const browser = await resolveBrowserExecutable(f.options);
  await assert.rejects(runBrowserBuild({ projectRoot: directory, model: {}, browser, timeoutMs: 5000 }), error => {
    assert(has('BROWSER_EARLY_EXIT')(error));
    assert.match(error.message, /Selected browser Google Chrome 157\.0\.8103\.39/);
    assert.match(error.message, /source=discovered, location=test installation/); assert(!error.message.includes(executable));
    assert.match(error.message, /Pass --chromium PATH or set CHROMIUM_PATH/);
    assert(!/environment denied|MachPortRendezvousServer|sandbox_parameters_mac|listen EPERM/u.test(error.message));
    return true;
  });
  assert.deepEqual(f.observed, [executable]);
});

test('a browser launch denied by the environment is reported as a denial, not as a reason to switch browsers', async t => {
  const { writeFile } = await import('node:fs/promises');
  const { runBrowserBuild } = await import('../../src/authoring/browserBuild.mjs');
  const directory = await mkdtemp(join(tmpdir(), 'browser-denied-exit-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const executable = join(directory, 'browser');
  await writeFile(executable, `#!${process.execPath}\nprocess.stderr.write('MachPortRendezvousServer: bootstrap_check_in: Permission denied (1100)\\n');\nprocess.exit(1);\n`, { mode: 0o700 });
  const f = fixture({ available: [executable] });
  const browser = await resolveBrowserExecutable(f.options);
  await assert.rejects(runBrowserBuild({ projectRoot: directory, model: {}, browser, timeoutMs: 5000 }), error => {
    assert.match(error.message, /Selected browser Google Chrome 157\.0\.8103\.39/);
    assert.match(error.message, /The environment denied the browser launch; another browser does not help/);
    assert.match(error.message, /MachPortRendezvousServer/);
    assert(!error.message.includes('Pass --chromium PATH'));
    return true;
  });
});

test('fresh component measurement resolves once per document or matrix and reuses the descriptor across views', async t => {
  const { familyContract, familyPacket, declareFamily } = await import('../fixtures/authoring/families.mjs');
  const { collectMapAuthoring, compileMapSemantics, applyMapLayouts } = await import('../../src/authoring/mapAuthoring.js');
  const { materializeSourceEvidence } = await import('../../src/authoring/sourceEvidence.mjs');
  const { projectedModel } = await import('../../src/chain/projection.js');
  const { sceneFor } = await import('../adapter/helpers.js');
  const { measureMatrix, measureViews } = await import('../../scripts/traceability/run.mjs');
  const root = new URL('../../', import.meta.url).pathname, packet = familyPacket('component');
  const evidence = await materializeSourceEvidence(packet.sources, { repositories: { 'https://github.com/locus-forge/locus-map': { root } } });
  const definition = collectMapAuthoring(map => declareFamily(map, 'component'));
  const compiled = compileMapSemantics(definition, packet, familyContract, evidence);
  const chain = applyMapLayouts(definition, compiled.model, compiled.chain);
  const browser = await resolveBrowserExecutable(fixture().options);
  let resolutions = 0, builds = 0;
  const options = {
    browserResolver: async () => { resolutions++; return browser; },
    browserBuilder: async options => {
      builds++; assert.equal(options.browser, browser); assert.equal(options.chromiumPath, undefined);
      return { scenes: { [options.model.id]: sceneFor(options.model) } };
    },
  };
  const result = await measureViews({ kind: 'fresh', model: compiled.model, chain,
    views: new Map(chain.views.map(view => [view.id, projectedModel(compiled.model, view)])) }, options);
  assert.equal(resolutions, 1); assert.equal(builds, chain.views.length); assert.equal(result.length, chain.views.length);
  const directory = await mkdtemp(join(tmpdir(), 'browser-resolver-matrix-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await writeFile(join(directory, 'model.json'), JSON.stringify(compiled.model));
  const variants = ['variant-a.json', 'variant-b.json'].map(name => join(directory, name));
  for (const path of variants) await writeFile(path, JSON.stringify(chain));
  resolutions = 0; builds = 0;
  await measureMatrix({ model: join(directory, 'model.json'), variants }, options);
  assert.equal(resolutions, 1); assert.equal(builds, chain.views.length * variants.length);
});

test('buildMap shares one browser between build and file restore and records portable schema-v3 evidence', async t => {
  const { writeFile } = await import('node:fs/promises');
  const { buildAcceptedPacket, fixtureRevision } = await import('../research/fixtures.mjs');
  const directory = await mkdtemp(join(tmpdir(), 'browser-resolver-map-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const root = new URL('../../', import.meta.url), descriptor = await resolveBrowserExecutable(fixture().options);
  const contract = JSON.parse(await readFile(new URL('skills/locus-map-research/references/stages.json', root), 'utf8'));
  const research = join(directory, 'research.json'), bindings = join(directory, 'bindings.json'), receipt = join(directory, 'operations.json');
  await writeFile(research, JSON.stringify(buildAcceptedPacket(contract, fixtureRevision)));
  await writeFile(bindings, JSON.stringify({ repositories: { 'https://github.com/locus-forge/locus-map': { root: root.pathname } }, documents: {} }));
  const moduleSource = `
    import { writeFile } from 'node:fs/promises';
    import { sceneFor } from ${JSON.stringify(new URL('../adapter/helpers.js', import.meta.url).href)};
    import { projectedModel } from ${JSON.stringify(new URL('src/chain/projection.js', root).href)};
    import { layoutModel } from ${JSON.stringify(new URL('src/adapter/layout.js', root).href)};
    import { layoutEngines } from ${JSON.stringify(new URL('../setup.mjs', import.meta.url).href)};
    import { saveChainBundle, loadChainBundle } from ${JSON.stringify(new URL('src/bundle/chain.js', root).href)};
    const browser = ${JSON.stringify(descriptor)}, operations = [];
    runBrowserBuild.resolveExecutable = async () => { operations.push('resolve'); return browser; };
    function observe(options, operation) {
      if (options.browser !== browser || options.browser.path !== browser.path || options.chromiumPath !== undefined) throw new Error('Browser selection changed.');
      operations.push(operation);
    }
    export async function runBrowserBuild(options) {
      observe(options, 'build');
      const { model, chain, viewport } = options;
      const scenes = Object.fromEntries(chain.views.map(view => {
        const projection = projectedModel(model, view), scene = sceneFor(projection);
        const routes = layoutModel(projection, layoutEngines).edgeRoutes ?? new Map();
        for (const element of scene.elements) {
          const mapping = element.customData?.locusMap;
          const box = mapping?.kind === 'edge' && element.type === 'text' && routes.get(mapping.semanticId)?.labelBox;
          if (box) Object.assign(element, { x: box.left, y: box.top, width: box.right-box.left, height: box.bottom-box.top });
        }
        return [view.id, scene];
      }));
      const png = Buffer.from([137,80,78,71,13,10,26,10]);
      return { ok: true, mode: 'build', staticDelivery: false, viewport, scenes,
        bundle: await saveChainBundle({ model, chain, scenes, provenance: options.provenance }),
        images: Object.fromEntries(chain.views.map(view => [view.id, png.toString('base64')])),
        layoutDiagnostics: chain.views.map(view => ({ viewId: view.id, diagnostics: [] })),
        checks: chain.views.map(view => ({ viewId: view.id, officialScene: true, officialRestore: true, pngBytes: png.length })) };
    }
    export async function runBrowserRestore(options) {
      observe(options, 'restore'); await writeFile(${JSON.stringify(receipt)}, JSON.stringify(operations));
      const loaded = await loadChainBundle(options.bundle);
      return { ok: true, mode: 'restore', viewport: options.viewport, scenes: loaded.scenes,
        checks: loaded.chain.views.map(view => ({ viewId: view.id, officialRestore: true })) };
    }
  `;
  const moduleUrl = 'data:text/javascript,' + encodeURIComponent(moduleSource);
  const loader = 'data:text/javascript,' + encodeURIComponent(`export async function resolve(specifier, context, next) {
    if (specifier === './browserBuild.mjs' && context.parentURL?.endsWith('/buildMap.mjs'))
      return { url: ${JSON.stringify(moduleUrl)}, shortCircuit: true };
    return next(specifier, context);
  }`);
  const output = join(directory, 'output');
  const { stdout } = await promisify(execFile)(process.execPath, ['--import', './tests/setup.mjs', '--loader', loader,
    'scripts/build-map.mjs', '--author', 'tests/fixtures/authoring/map.mjs', '--research', research,
    '--source-bindings', bindings, '--out-dir', output], { cwd: root.pathname, timeout: 20000 });
  assert.deepEqual(JSON.parse(await readFile(receipt, 'utf8')), ['resolve', 'build', 'restore']);
  const build = JSON.parse(await readFile(join(output, 'build.json'), 'utf8'));
  assert.equal(build.schemaVersion, 3); assert.deepEqual(build.browser, browserEvidence(descriptor));
  assert(!JSON.stringify(build.browser).includes(descriptor.path));
  const result = JSON.parse(stdout);
  assert.deepEqual(result.browser, build.browser);
  assert(!isAbsolute(result.outputDir)); assert.equal(resolve(result.outputDir), output);
  assert(!stdout.includes(`"${directory}`)); assert(!stdout.includes(descriptor.path));
});
