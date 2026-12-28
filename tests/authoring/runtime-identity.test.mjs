import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { assertRuntimeIdentityUnchanged, captureRuntimeIdentity, checkInstalledDraw } from '../../src/authoring/runtimeIdentity.mjs';
import { writeInstalledDrawRecord } from '../helpers/installed-draw-source.mjs';

const declared = `git+ssh://git@github.com/locus-forge/locus-draw.git#${'a'.repeat(40)}`;
const different = declared.replace(/a{40}$/u, 'b'.repeat(40));

const api = {
  settings: ['resolveBuildStyle'],
  scene: ['buildScene', 'handwrittenElement', 'hasHandwrittenText', 'cardHatchStyles', 'matchesPresentationFont'],
  source: ['parseDiagramSourceText', 'validateDiagramSource', 'toDrawing', 'duplicateJsonKeys', 'cardSizesForProfile', 'supportsCardWidthControl'],
  'scene/browser': ['convertScene', 'loadSceneFonts', 'svgExportFiles'],
  'assets/browser': ['isIconId', 'loadIconFile', 'catalogIconForFile'],
  'graph-layout': ['layoutGraph', 'layoutComponent', 'layoutSequence', 'enumerateSeedLayouts'],
  'graph-layout/engines': ['createLayoutRuntime'],
  'graph-layout/prepare-assets': ['prepareLayoutAssets'],
  geometry: ['measureRoute'], markdown: ['parseCommonMarkBody', 'commonMarkVisibleText'],
  layout: ['Bounds', 'PlacedBlock', 'column', 'group', 'row'],
};
// Isolated installed API fixture, not actual layout execution or browser evidence.
async function usingFixture(run) {
  const directory = await mkdtemp(join(tmpdir(), 'locus-runtime-identity-'));
  try {
    const root = join(directory, 'map'), paired = join(directory, 'library');
    const installed = join(root, 'node_modules/@locus-forge/locus-draw');
    await mkdir(join(paired, 'dist'), { recursive: true });
    await mkdir(join(root, 'node_modules/@locus-forge'), { recursive: true });
    await writeFile(join(root, 'package.json'), JSON.stringify({ name: 'map-fixture', version: '1.0.0', dependencies: { '@locus-forge/locus-draw': declared } }));
    await writeInstalledDrawRecord(root, declared);
    const exports = { './package.json': './package.json' };
    for (const [subpath, functions] of Object.entries(api)) {
      const file = `dist/${subpath.replaceAll('/', '-')}.js`;
      exports[`./${subpath}`] = `./${file}`;
      await writeFile(join(paired, file), functions.map(name => `export function ${name}() {}`).join('\n'));
    }
    await writeFile(join(paired, 'package.json'), JSON.stringify({ name: '@locus-forge/locus-draw', version: '0.1.0', type: 'module', exports }));
    await cp(paired, installed, { recursive: true });
    await run({ directory, root, paired, installed });
  } finally { await rm(directory, { recursive: true, force: true }); }
}

test('installed API and optional source provenance are portable and do not attest source/build equality', async () => usingFixture(async ({ directory, root }) => {
  const before = await captureRuntimeIdentity(root), after = await captureRuntimeIdentity(root);
  assert.deepEqual(before, after);
  assert.equal(before.schemaVersion, 2);
  assert.equal(before.library.name, '@locus-forge/locus-draw');
  assert.equal(before.library.paired.status, 'unverified');
  assert.deepEqual(before.library.installation, { claimLevel: 'npm record of the installed tree', status: 'pinned-revision',
    declaredRevision: 'a'.repeat(40), installedRevision: 'a'.repeat(40) });
  assert.equal(before.library.paired.sourceBuildCorrespondence, 'unverified');
  assert.equal(before.library.installedSourceCorrespondence, 'unverified');
  assert.equal(before.map.revision.status, 'unverified');
  assert.equal(JSON.stringify(before).includes(directory), false);
  assert.equal(JSON.stringify(before).includes('sha256'), false);
  assertRuntimeIdentityUnchanged(before, after);
}));

test('fresh probes detect a missing installed export after a prior successful capture', async () => usingFixture(async ({ root, installed }) => {
  await captureRuntimeIdentity(root);
  const path = join(installed, 'dist/scene.js');
  await writeFile(path, (await readFile(path, 'utf8')).replace('export function buildScene() {}', ''));
  await assert.rejects(captureRuntimeIdentity(root), error => error.code === 'RUNTIME_API_UNAVAILABLE' && /buildScene/u.test(error.message));
}));

test('partial Draw build output refuses before a consumer imports its browser, asset or presentation entry', async () => usingFixture(async ({ root, installed }) => {
  for (const subpath of ['scene/browser', 'graph-layout/prepare-assets', 'graph-layout/engines', 'geometry', 'markdown']) {
    const file = join(installed, 'dist', subpath.replaceAll('/', '-') + '.js');
    await rename(file, file + '.unavailable');
    try {
      await assert.rejects(checkInstalledDraw(root), error => error.code === 'RUNTIME_LIBRARY_UNBUILT' && error.message.includes(subpath));
    } finally { await rename(file + '.unavailable', file); }
  }
}));

test('fresh capability probe requires seed enumeration before the automatic worker can run', async () => usingFixture(async ({ root, installed }) => {
  await captureRuntimeIdentity(root);
  const path = join(installed, 'dist/graph-layout.js');
  await writeFile(path, (await readFile(path, 'utf8')).replace('export function enumerateSeedLayouts() {}', ''));
  await assert.rejects(captureRuntimeIdentity(root), error => error.code === 'RUNTIME_API_UNAVAILABLE' && /enumerateSeedLayouts/u.test(error.message));
}));

test('the installed package is authoritative and capability/version changes interrupt a build', async () => usingFixture(async ({ root, installed }) => {
  const before = await captureRuntimeIdentity(root);
  const path = join(installed, 'package.json'), metadata = JSON.parse(await readFile(path, 'utf8'));
  await writeFile(path, JSON.stringify({ ...metadata, version: '0.2.0' }));
  const after = await captureRuntimeIdentity(root);
  assert.equal(after.library.version, '0.2.0');
  assert.throws(() => assertRuntimeIdentityUnchanged(before, after), error => error.code === 'RUNTIME_CHANGED_DURING_BUILD');
}));

test('missing optional source history does not prevent an installed package from building', async () => usingFixture(async ({ root, paired, installed }) => {
  await rm(paired, { recursive: true });
  assert.equal((await captureRuntimeIdentity(root)).library.paired.status, 'unverified');
  await rm(installed, { recursive: true });
  await assert.rejects(captureRuntimeIdentity(root), error => error.code === 'RUNTIME_LIBRARY_UNBUILT');
}));

test('a different installed Git revision refuses even with the local switch', async () => usingFixture(async ({ root }) => {
  await writeInstalledDrawRecord(root, different);
  // A matching project lockfile cannot replace evidence about the installed tree.
  await writeFile(join(root, 'package-lock.json'), JSON.stringify({ packages: { 'node_modules/@locus-forge/locus-draw': { resolved: declared } } }));
  for (const localDraw of [false, true]) await assert.rejects(captureRuntimeIdentity(root, { localDraw }), error => {
    assert.equal(error.code, 'RUNTIME_LIBRARY_MISMATCH');
    assert.match(error.message, /npm record of the installed tree/u);
    assert.match(error.message, /npm ci --no-audit --no-fund/u);
    return true;
  });
}));

test('an exact npm dependency admits the actual hoisted package without a private installed-tree record', async () => usingFixture(async ({ directory, root, installed }) => {
  const metadata = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
  metadata.dependencies['@locus-forge/locus-draw'] = '0.1.0';
  await writeFile(join(root, 'package.json'), JSON.stringify(metadata));
  await rm(join(root, 'node_modules/.package-lock.json'));
  await mkdir(join(directory, 'node_modules/@locus-forge'), { recursive: true });
  await rename(installed, join(directory, 'node_modules/@locus-forge/locus-draw'));
  const identity = await captureRuntimeIdentity(root);
  assert.deepEqual(identity.library.installation, { claimLevel: 'resolved package metadata', status: 'npm-version',
    declaredVersion: '0.1.0', installedVersion: '0.1.0' });
  assert.equal(identity.library.installedSourceCorrespondence, 'unverified');
  assert.equal(JSON.stringify(identity).includes(directory), false);
}));

test('a patch-compatible tilde Draw range admits newer patches in the same minor and rejects older patches, prereleases, and minor/major jumps', async () => usingFixture(async ({ directory, root, installed }) => {
  const mapPkgPath = join(root, 'package.json');
  const mapPkg = JSON.parse(await readFile(mapPkgPath, 'utf8'));
  mapPkg.dependencies['@locus-forge/locus-draw'] = '~0.9.7';
  await writeFile(mapPkgPath, JSON.stringify(mapPkg));
  await rm(join(root, 'node_modules/.package-lock.json'));
  const hoisted = join(directory, 'node_modules/@locus-forge/locus-draw');
  await mkdir(join(directory, 'node_modules/@locus-forge'), { recursive: true });
  await rename(installed, hoisted);

  const setInstalledVersion = async version => {
    const drawPkgPath = join(hoisted, 'package.json');
    const drawPkg = JSON.parse(await readFile(drawPkgPath, 'utf8'));
    drawPkg.version = version;
    await writeFile(drawPkgPath, JSON.stringify(drawPkg));
  };

  for (const allowed of ['0.9.7', '0.9.8', '0.9.15']) {
    await setInstalledVersion(allowed);
    const identity = await captureRuntimeIdentity(root);
    assert.deepEqual(identity.library.installation, {
      claimLevel: 'resolved package metadata',
      status: 'npm-version',
      declaredVersion: '~0.9.7',
      installedVersion: allowed,
    });
  }

  for (const rejected of ['0.9.6', '0.10.0', '1.0.0', '0.9.8-dev.1']) {
    await setInstalledVersion(rejected);
    await assert.rejects(captureRuntimeIdentity(root, { localDraw: true }), { code: 'RUNTIME_LIBRARY_MISMATCH' });
  }
}));

test('unsupported npm ranges and the wrong resolved version refuse even with the local switch', async () => usingFixture(async ({ root }) => {
  const path = join(root, 'package.json'), metadata = JSON.parse(await readFile(path, 'utf8'));
  for (const [version, code] of [
    ['^0.1.0', 'RUNTIME_INSTALL_RECORD_UNAVAILABLE'],
    ['>=0.1.0', 'RUNTIME_INSTALL_RECORD_UNAVAILABLE'],
    ['~0.1.0-dev.1', 'RUNTIME_INSTALL_RECORD_UNAVAILABLE'],
    ['~01.2.3', 'RUNTIME_INSTALL_RECORD_UNAVAILABLE'],
    ['0.2.0', 'RUNTIME_LIBRARY_MISMATCH'],
  ]) {
    metadata.dependencies['@locus-forge/locus-draw'] = version;
    await writeFile(path, JSON.stringify(metadata));
    await assert.rejects(captureRuntimeIdentity(root, { localDraw: true }), { code });
  }
}));

test('missing, unreadable and incomplete installed records refuse with a distinct code', async () => usingFixture(async ({ root }) => {
  const path = join(root, 'node_modules/.package-lock.json');
  for (const text of [null, '{broken', '{}', JSON.stringify({ packages: { 'node_modules/@locus-forge/locus-draw': { resolved: declared.slice(0, -1) } } })]) {
    if (text === null) await rm(path); else await writeFile(path, text);
    for (const localDraw of [false, true]) await assert.rejects(checkInstalledDraw(root, { localDraw }), { code: 'RUNTIME_INSTALL_RECORD_UNAVAILABLE' });
  }
}));

test('an installed package without dist refuses before resolving its exports', async () => usingFixture(async ({ root, installed }) => {
  await rm(join(installed, 'dist'), { recursive: true });
  await assert.rejects(captureRuntimeIdentity(root), error => error.code === 'RUNTIME_LIBRARY_UNBUILT' && /npm ci/u.test(error.message));
}));

test('only a file source accepts the local switch and marks the portable receipt', async () => usingFixture(async ({ root, directory }) => {
  await writeInstalledDrawRecord(root, 'file:../library');
  await assert.rejects(captureRuntimeIdentity(root, { localDraw: false }), { code: 'RUNTIME_LIBRARY_MISMATCH' });
  const receipt = await captureRuntimeIdentity(root, { localDraw: true });
  assert.equal(receipt.library.paired.status, 'local-override');
  assert.equal(receipt.library.paired.revision.status, 'unverified');
  assert.equal(receipt.library.installation.status, 'local-override');
  assert.equal(receipt.library.installedSourceCorrespondence, 'unverified');
  assert(!JSON.stringify(receipt).includes(directory));
  // A switch from the local copy to the pinned install between two snapshots interrupts the build.
  await writeInstalledDrawRecord(root, declared);
  const pinned = await captureRuntimeIdentity(root, { localDraw: false });
  assert.equal(pinned.library.installation.status, 'pinned-revision');
  assert.throws(() => assertRuntimeIdentityUnchanged(receipt, pinned), { code: 'RUNTIME_CHANGED_DURING_BUILD' });
}));

test('edits to the local Draw source during a build do not count as an installed change', async () => usingFixture(async ({ root }) => {
  await writeInstalledDrawRecord(root, 'file:../library');
  const before = await captureRuntimeIdentity(root, { localDraw: true });
  const after = { ...before, library: { ...before.library, paired: { ...before.library.paired,
    revision: { status: 'available', revision: 'c'.repeat(40), dirty: true } } } };
  assertRuntimeIdentityUnchanged(before, after);
}));

test('an incomplete build output refuses as unbuilt before any import', async () => usingFixture(async ({ root, installed }) => {
  await rm(join(installed, 'dist/scene.js'));
  await assert.rejects(checkInstalledDraw(root), error => error.code === 'RUNTIME_LIBRARY_UNBUILT' && /scene/u.test(error.message));
}));

test('a Draw package resolved outside the recorded entry refuses', async () => usingFixture(async ({ directory, root, installed, paired }) => {
  // The recorded entry keeps dist/ but lost package.json; resolution would reach another Draw above Map.
  await mkdir(join(directory, 'node_modules/@locus-forge'), { recursive: true });
  await cp(paired, join(directory, 'node_modules/@locus-forge/locus-draw'), { recursive: true });
  await rm(join(installed, 'package.json'));
  await assert.rejects(checkInstalledDraw(root), { code: 'RUNTIME_LIBRARY_MISMATCH' });
}));

test('test, validate and build CLI refuse once before any Draw-dependent imports', async () => usingFixture(async ({ root, installed }) => {
  for (const file of ['scripts/check-installed-draw.mjs', 'scripts/build-map.mjs', 'src/authoring/runtimeIdentity.mjs', 'src/authoring/boundedProcess.mjs']) {
    await mkdir(join(root, file, '..'), { recursive: true });
    await cp(new URL('../../' + file, import.meta.url), join(root, file));
  }
  const scripts = JSON.parse(await readFile(new URL('../../package.json', import.meta.url), 'utf8')).scripts;
  const metadata = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
  await writeFile(join(root, 'package.json'), JSON.stringify({ ...metadata, type: 'module', scripts }));
  const refusesOnce = (command, args, env, code) => assert.rejects(promisify(execFile)(command, args, { cwd: root, env: { ...process.env, ...env } }), error => {
    assert.equal(error.code, 2);
    assert.equal((error.stderr.match(/Run npm ci --no-audit --no-fund/gu) ?? []).length, 1);
    assert.match(error.stderr, new RegExp(code, 'u'));
    assert.doesNotMatch(error.stderr, /ERR_MODULE_NOT_FOUND|at file:/u);
    return true;
  });
  const buildMap = [process.execPath, ['scripts/build-map.mjs', '--source', 'missing.puml', '--out-dir', 'output']];
  // validate must reset the switch: a local Draw is refused even when the caller enables it.
  await writeInstalledDrawRecord(root, 'file:../library');
  await refusesOnce('npm', ['run', 'validate'], { LOCUS_MAP_LOCAL_DRAW: '1' }, 'RUNTIME_LIBRARY_MISMATCH');
  // Only the exact value 1 enables the switch.
  await refusesOnce(...buildMap, { LOCUS_MAP_LOCAL_DRAW: 'true' }, 'RUNTIME_LIBRARY_MISMATCH');
  await writeInstalledDrawRecord(root, declared);
  await rm(join(installed, 'dist'), { recursive: true });
  for (const [command, args] of [['npm', ['test']], ['npm', ['run', 'validate']], buildMap]) {
    await refusesOnce(command, args, { LOCUS_MAP_LOCAL_DRAW: '0' }, 'RUNTIME_LIBRARY_UNBUILT');
  }
}));

test('installed doctor reports missing Draw before importing Draw-dependent browser code', async () => usingFixture(async ({ root, installed }) => {
  for (const file of ['scripts/locus-map.mjs', 'src/authoring/runtimeIdentity.mjs', 'src/authoring/boundedProcess.mjs']) {
    await mkdir(join(root, file, '..'), { recursive: true });
    await cp(new URL('../../' + file, import.meta.url), join(root, file));
  }
  await mkdir(join(root, 'dist'));
  await writeFile(join(root, 'dist/index.html'), '<html></html>');
  await rm(join(installed, 'dist'), { recursive: true });
  await assert.rejects(promisify(execFile)(process.execPath, ['scripts/locus-map.mjs', 'doctor', '--json'], { cwd: root }), error => {
    assert.equal(error.code, 2);
    const result = JSON.parse(error.stdout);
    assert.equal(result.buildReady, false);
    assert.equal(result.viewReady, false);
    assert(result.reasons.some(reason => reason.includes('no built dist')));
    assert.doesNotMatch(error.stderr, /ERR_MODULE_NOT_FOUND/u);
    return true;
  });
}));
