import { execFile } from 'node:child_process';
import { readFile, realpath, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { execFileBounded } from './boundedProcess.mjs';

const exec = promisify(execFile);
const libraryName = '@locus-forge/locus-draw';
const installedEntry = 'node_modules/@locus-forge/locus-draw';
const claimLevel = 'npm record of the installed tree';
const installHint = 'Run npm ci --no-audit --no-fund in the Map checkout (with Draw repository read access and install scripts enabled).';
const gitRevision = value => typeof value === 'string' ? /^git\+[^#]+#([a-f0-9]{40})$/iu.exec(value)?.[1].toLowerCase() : undefined;
const strictSemverRe = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/u;
const patchRangeRe = /^~(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/u;

export function parseExactSemver(value) {
  if (typeof value !== 'string') return null;
  const match = strictSemverRe.exec(value);
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ?? null,
    build: match[5] ?? null,
  };
}

export function isPatchRange(value) {
  return typeof value === 'string' && patchRangeRe.test(value);
}

export function isSupportedDrawSpec(value) {
  return Boolean(parseExactSemver(value)) || isPatchRange(value);
}

export function drawDependencyRangeForVersion(version) {
  const parsed = parseExactSemver(version);
  if (!parsed) throw new Error(`Expected exact SemVer version, got: ${version}`);
  return parsed.prerelease === null && parsed.build === null ? `~${version}` : version;
}

export function satisfiesDeclaredDrawVersion(declaredSpec, installedVersion) {
  if (typeof installedVersion !== 'string') return false;
  if (parseExactSemver(declaredSpec)) return installedVersion === declaredSpec;
  if (!isPatchRange(declaredSpec)) return false;
  const floor = parseExactSemver(declaredSpec.slice(1));
  const actual = parseExactSemver(installedVersion);
  if (!floor || !actual || actual.prerelease !== null) return false;
  return actual.major === floor.major && actual.minor === floor.minor && actual.patch >= floor.patch;
}
const requiredApi = {
  settings: ['resolveBuildStyle'],
  scene: ['buildScene', 'handwrittenElement', 'hasHandwrittenText', 'cardHatchStyles', 'matchesPresentationFont'],
  'scene/browser': ['convertScene', 'loadSceneFonts', 'svgExportFiles'],
  'assets/browser': ['loadIconFile', 'isIconId', 'catalogIconForFile'],
  source: ['parseDiagramSourceText', 'validateDiagramSource', 'toDrawing', 'duplicateJsonKeys', 'cardSizesForProfile', 'supportsCardWidthControl'],
  'graph-layout': ['layoutGraph', 'layoutComponent', 'layoutSequence', 'enumerateSeedLayouts'],
  'graph-layout/engines': ['createLayoutRuntime'],
  'graph-layout/prepare-assets': ['prepareLayoutAssets'],
  geometry: ['measureRoute'],
  markdown: ['parseCommonMarkBody', 'commonMarkVisibleText'],
  layout: ['Bounds', 'PlacedBlock', 'column', 'group', 'row'],
};
const fail = (code, message) => Object.assign(new Error(message), {
  code, diagnostics: [{ code, path: '/runtimeIdentity', message }],
});

async function sourceRevision(root) {
  try {
    const options = { cwd: root, timeout: 5000, maxBuffer: 1024 * 1024 };
    const top = (await exec('git', ['rev-parse', '--show-toplevel'], options)).stdout.trim();
    if (await realpath(top) !== await realpath(root)) throw new Error('Not this repository.');
    const revision = (await exec('git', ['rev-parse', '--verify', 'HEAD'], options)).stdout.trim();
    const dirty = (await exec('git', ['status', '--porcelain', '--untracked-files=normal'], options)).stdout.length > 0;
    return { status: 'available', revision, dirty };
  } catch {
    return { status: 'unverified', reason: 'Git revision and working state unavailable.' };
  }
}

/** Check npm's installed-tree record, not source/build correspondence or the project lockfile. */
export async function checkInstalledDraw(projectRoot, { localDraw = false } = {}) {
  const recordFailure = reason => fail('RUNTIME_INSTALL_RECORD_UNAVAILABLE', `${claimLevel}: ${reason} ${installHint}`);
  let declared, installed, declaredVersion, installedVersion;
  try {
    const metadata = JSON.parse(await readFile(resolve(projectRoot, 'package.json'), 'utf8'));
    const dependency = metadata.dependencies?.[libraryName];
    declared = gitRevision(dependency);
    if (isSupportedDrawSpec(dependency)) declaredVersion = dependency;
    if (declared) {
      const tree = JSON.parse(await readFile(resolve(projectRoot, 'node_modules/.package-lock.json'), 'utf8'));
      installed = tree.packages?.[installedEntry]?.resolved;
    }
  } catch { throw recordFailure('cannot read the declared revision or node_modules/.package-lock.json entry.'); }
  if (!declared && !declaredVersion) throw recordFailure('Map must declare a full Git commit SHA, an exact npm version, or a patch range (~X.Y.Z).');
  const hint = declaredVersion ? 'Reinstall the npm Map package with a compatible declared Draw dependency.' : installHint;
  const revision = gitRevision(installed);
  const local = typeof installed === 'string' && installed.startsWith('file:') && installed.length > 5;
  if (declared && !revision && !local) throw recordFailure('Draw entry is missing or has no full Git commit SHA or file: source.');
  if (declared && !(local && localDraw) && revision !== declared) {
    throw fail('RUNTIME_LIBRARY_MISMATCH', `${claimLevel}: expected Draw ${declared}, found ${local ? 'a local file: installation (requires LOCUS_MAP_LOCAL_DRAW=1)' : revision}. ${installHint}`);
  }
  const require = createRequire(pathToFileURL(resolve(projectRoot, 'package.json')));
  let entryRoot;
  try {
    entryRoot = declaredVersion
      ? dirname(await realpath(require.resolve(`${libraryName}/package.json`)))
      : await realpath(resolve(projectRoot, installedEntry));
  } catch { throw fail('RUNTIME_LIBRARY_UNBUILT', `Installed Draw is unavailable. ${hint}`); }
  try {
    if (!(await stat(resolve(entryRoot, 'dist'))).isDirectory()) throw new Error('Not a directory.');
  } catch { throw fail('RUNTIME_LIBRARY_UNBUILT', `Installed Draw has no built dist/. ${hint}`); }
  // Keep every resolved build file inside the admitted package root.
  try {
    if (dirname(await realpath(require.resolve(`${libraryName}/package.json`))) !== entryRoot) throw new Error('Another package.');
    if (declaredVersion) {
      const metadata = JSON.parse(await readFile(resolve(entryRoot, 'package.json'), 'utf8'));
      installedVersion = metadata.version;
      if (metadata.name !== libraryName || !satisfiesDeclaredDrawVersion(declaredVersion, installedVersion)) throw new Error('Another version.');
    }
  } catch {
    if (declaredVersion) throw fail('RUNTIME_LIBRARY_MISMATCH', `Expected Draw ${declaredVersion}; resolved ${installedVersion ?? 'package'} does not match. Reinstall Map with a compatible Draw version.`);
    throw fail('RUNTIME_LIBRARY_MISMATCH', `${claimLevel}: Map loads a Draw package that the ${installedEntry} entry does not describe. ${installHint}`);
  }
  for (const subpath of Object.keys(requiredApi)) {
    try {
      const local = relative(entryRoot, await realpath(require.resolve(`${libraryName}/${subpath}`)));
      if (local === '..' || local.startsWith(`..${sep}`)) throw new Error('Entry outside installed package.');
    } catch { throw fail('RUNTIME_LIBRARY_UNBUILT', `Installed Draw build output is incomplete: ${subpath} is missing. ${hint}`); }
  }
  if (declaredVersion) return {
    claimLevel: 'resolved package metadata', status: 'npm-version', declaredVersion, installedVersion,
    paired: { status: 'unverified', sourceBuildCorrespondence: 'unverified' },
  };
  return {
    claimLevel, status: local ? 'local-override' : 'pinned-revision', declaredRevision: declared,
    ...(local ? {} : { installedRevision: revision }),
    paired: local ? { status: 'local-override', revision: await sourceRevision(resolve(projectRoot, installed.slice(5))),
      sourceBuildCorrespondence: 'unverified' } : { status: 'unverified', sourceBuildCorrespondence: 'unverified' },
  };
}

async function resolveBuildPackages(root) {
  const mapPackage = JSON.parse(await readFile(resolve(root, 'package.json'), 'utf8'));
  const require = createRequire(pathToFileURL(resolve(root, 'package.json')));
  let installedRoot, installedPackage;
  try {
    installedRoot = dirname(await realpath(require.resolve(`${libraryName}/package.json`)));
    installedPackage = JSON.parse(await readFile(resolve(installedRoot, 'package.json'), 'utf8'));
    if (installedPackage.name !== libraryName) throw new Error('Wrong package.');
  } catch {
    throw fail('RUNTIME_LIBRARY_UNAVAILABLE', `The installed Draw package is unavailable. ${installHint}`);
  }
  return { mapPackage, installedPackage, installedRoot, require };
}

/** The source and research builders must resolve Draw relative to the same Map installation. */
export async function resolveToolVersions(projectRoot) {
  const { mapPackage, installedPackage } = await resolveBuildPackages(await realpath(projectRoot));
  return { locusMap: mapPackage.version, locusDraw: installedPackage.version };
}

/** Observe the package actually resolved by Map; capability checks do not attest source/build correspondence. */
export async function captureRuntimeIdentity(projectRoot, { localDraw = process.env.LOCUS_MAP_LOCAL_DRAW === '1' } = {}) {
  const root = await realpath(projectRoot);
  const { paired, ...installation } = await checkInstalledDraw(root, { localDraw });
  const { mapPackage, installedPackage, installedRoot, require } = await resolveBuildPackages(root);
  const entries = [], probes = [];
  for (const [subpath, functions] of Object.entries(requiredApi)) {
    let path;
    try {
      path = await realpath(require.resolve(`${libraryName}/${subpath}`));
      const local = relative(installedRoot, path);
      if (local === '..' || local.startsWith(`..${sep}`)) throw new Error('Entry outside installed package.');
    } catch { throw fail('RUNTIME_API_UNAVAILABLE', `The installed Draw library cannot resolve ${subpath}.`); }
    entries.push({ subpath, path: relative(installedRoot, path).split(sep).join('/'), functions });
    probes.push({ url: pathToFileURL(path).href, functions });
  }
  // Probe in a fresh bounded process so cached imports cannot hide a missing installed API.
  const script = `
    const chunks = [];
    for await (const chunk of process.stdin) chunks.push(chunk);
    const results = [];
    for (const probe of JSON.parse(Buffer.concat(chunks).toString('utf8'))) {
      try { const module = await import(probe.url); results.push(probe.functions.filter(name => typeof module[name] !== 'function')); }
      catch { results.push(null); }
    }
    process.stdout.write(JSON.stringify(results));
  `;
  let results;
  try {
    const { stdout } = await execFileBounded(process.execPath, ['--input-type=module', '--eval', script], {
      input: JSON.stringify(probes), timeoutMs: 10000, maxBuffer: 128 * 1024,
    });
    results = JSON.parse(stdout);
    if (!Array.isArray(results) || results.length !== entries.length) throw new Error('Invalid probe.');
  } catch { throw fail('RUNTIME_API_UNAVAILABLE', 'The installed Draw library did not complete its bounded API probe.'); }
  for (const [index, missing] of results.entries()) {
    if (missing === null || missing.length) throw fail('RUNTIME_API_UNAVAILABLE', `The installed Draw library is missing ${entries[index].subpath} API${missing ? ': ' + missing.join(', ') : ''}.`);
  }
  return {
    schemaVersion: 2, node: process.version,
    map: { name: mapPackage.name, version: mapPackage.version, execution: 'source-vite', revision: await sourceRevision(root) },
    library: { name: installedPackage.name, version: installedPackage.version, requiredApi: entries, paired, installation,
      installedSourceCorrespondence: 'unverified' },
  };
}

export function assertRuntimeIdentityUnchanged(before, after) {
  const comparable = identity => ({ node: identity.node,
    map: { name: identity.map.name, version: identity.map.version },
    // The local source revision may legitimately change while a build runs; the installed package may not.
    library: { name: identity.library.name, version: identity.library.version, requiredApi: identity.library.requiredApi,
      installation: identity.library.installation, paired: identity.library.paired?.status } });
  if (JSON.stringify(comparable(before)) !== JSON.stringify(comparable(after)))
    throw fail('RUNTIME_CHANGED_DURING_BUILD', 'Map or installed Draw metadata/capabilities changed during the build.');
}
