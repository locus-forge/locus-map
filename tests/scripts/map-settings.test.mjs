import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { link, mkdir, mkdtemp, readdir, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import {
  DEFAULT_INSPECTOR_SETTINGS,
  parseMapSettings,
  resolveInspectorSettings,
  resolveInspectorSettingsForSource,
  settingsCommand,
  toPortableInspectorPolicy,
} from '../../scripts/lib/map-settings.mjs';

const execFileAsync = promisify(execFile);
const CLI = fileURLToPath(new URL('../../scripts/locus-map.mjs', import.meta.url));

async function withTemp(fn) {
  const raw = await mkdtemp(path.join(os.tmpdir(), 'locus-map-settings-'));
  const dir = await realpath(raw);
  try {
    await fn(dir, raw);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function runCli(args, { cwd, env = {} }) {
  try {
    const { stdout, stderr } = await execFileAsync(process.execPath, [CLI, ...args], {
      cwd,
      env: { ...process.env, ...env },
      encoding: 'utf8',
    });
    return { code: 0, stdout, stderr };
  } catch (error) {
    return {
      code: typeof error.code === 'number' ? error.code : 1,
      stdout: error.stdout ?? '',
      stderr: error.stderr ?? '',
    };
  }
}

test('parseMapSettings accepts empty input, empty [inspector], canonical mode values, and deprecated aliases', () => {
  assert.deepEqual(DEFAULT_INSPECTOR_SETTINGS, { mode: 'either', markdown_dir: 'materials' });
  assert.deepEqual(parseMapSettings(''), { version: 1, inspector: {} });
  assert.deepEqual(parseMapSettings('version = 1\n[inspector]\n'), { version: 1, inspector: {} });
  for (const mode of ['either', 'note', 'document', 'dedicated']) {
    assert.deepEqual(parseMapSettings(`version = 1\n[inspector]\nmode = "${mode}"\n`), {
      version: 1,
      inspector: { mode },
    });
  }
  assert.deepEqual(
    parseMapSettings('version = 1\n[inspector]\nmode = "dedicated"\nmarkdown_dir = "materials/components/core"\n'),
    {
      version: 1,
      inspector: { mode: 'dedicated', markdown_dir: 'materials/components/core' },
    },
  );
  assert.deepEqual(
    parseMapSettings('version = 1\n[inspector]\nallow_note = false\nmarkdown = "dedicated"\nmarkdown_dir = "materials/components/core"\n'),
    {
      version: 1,
      inspector: { allow_note: false, markdown: 'dedicated', markdown_dir: 'materials/components/core' },
    },
  );
  assert.deepEqual(parseMapSettings('[inspector]\nmarkdown_dir = "."\n'), {
    version: 1,
    inspector: { markdown_dir: '.' },
  });
  assert.deepEqual(parseMapSettings('[inspector]\nmarkdown_dir = "notes/experiments"\n'), {
    version: 1,
    inspector: { markdown_dir: 'notes/experiments' },
  });
  assert.deepEqual(parseMapSettings('[inspector]\nmarkdown_dir = "data/notes"\n'), {
    version: 1,
    inspector: { markdown_dir: 'data/notes' },
  });
  assert.deepEqual(parseMapSettings('[inspector]\nallow_note = false\n'), {
    version: 1,
    inspector: { allow_note: false },
  });
});

test('parseMapSettings rejects invalid TOML, versions, keys, types, enums, mixed mode+legacy keys, and unsafe markdown_dir', () => {
  const invalidCases = [
    ['version = 2\n', 'bad version'],
    ['version = "1"\n', 'string version'],
    ['unknown = true\n', 'unknown root key'],
    ['[other]\nfoo = 1\n', 'unknown root table'],
    ['[inspector\n', 'broken toml'],
    ['inspector = "nope"\n', 'non-table inspector'],
    ['[inspector]\nextra = 1\n', 'unknown inspector key'],
    ['[inspector]\nmode = "always"\n', 'bad mode enum'],
    ['[inspector]\nmode = true\n', 'non-string mode'],
    ['[inspector]\nmode = "either"\nallow_note = false\n', 'mixing mode and deprecated allow_note'],
    ['[inspector]\nmode = "document"\nmarkdown = "required"\n', 'mixing mode and deprecated markdown'],
    ['[inspector]\nallow_note = "false"\n', 'non-bool allow_note'],
    ['[inspector]\nmarkdown = "always"\n', 'bad markdown enum'],
    ['[inspector]\nmarkdown_dir = ""\n', 'empty markdown_dir'],
    ['[inspector]\nmarkdown_dir = "artifacts"\n', 'reserved artifacts folder'],
    ['[inspector]\nmarkdown_dir = "artifacts/sub"\n', 'reserved artifacts subpath'],
    ['[inspector]\nmarkdown_dir = "builds"\n', 'reserved builds folder'],
    ['[inspector]\nmarkdown_dir = "build-1"\n', 'reserved legacy build-N folder'],
    ['[inspector]\nmarkdown_dir = "archive"\n', 'reserved archive folder'],
    ['[inspector]\nmarkdown_dir = "drafts"\n', 'reserved drafts folder'],
    ['[inspector]\nmarkdown_dir = "helpers"\n', 'reserved helpers folder'],
    ['[inspector]\nmarkdown_dir = "source"\n', 'reserved source folder'],
    ['[inspector]\nmarkdown_dir = "preflight"\n', 'reserved preflight folder'],
    ['[inspector]\nmarkdown_dir = "viewer-check"\n', 'reserved viewer-check folder'],
    ['[inspector]\nmarkdown_dir = "__pycache__"\n', 'reserved __pycache__ folder'],
    ['[inspector]\nmarkdown_dir = "node_modules"\n', 'reserved node_modules folder'],
    ['[inspector]\nmarkdown_dir = "alpha/node_modules"\n', 'nested reserved node_modules folder'],
    ['[inspector]\nmarkdown_dir = "alpha/__pycache__"\n', 'nested reserved __pycache__ folder'],
    ['[inspector]\nmarkdown_dir = "materials/drafts"\n', 'nested reserved drafts folder'],
    ['[inspector]\nmarkdown_dir = "subtopic/artifacts"\n', 'nested reserved artifacts folder'],
    ['[inspector]\nmarkdown_dir = "subtopic/build-2"\n', 'nested reserved build-N folder'],
    ['[inspector]\nmarkdown_dir = "./notes"\n', 'leading dot segment'],
    ['[inspector]\nmarkdown_dir = "notes/./sub"\n', 'nested dot segment'],
    ['[inspector]\nmarkdown_dir = "materials/"\n', 'trailing slash'],
    ['[inspector]\nmarkdown_dir = "/materials"\n', 'leading slash'],
    ['[inspector]\nmarkdown_dir = "materials/../docs"\n', 'parent traversal'],
    ['[inspector]\nmarkdown_dir = "materials/.hidden"\n', 'dot segment'],
    ['[inspector]\nmarkdown_dir = "materials//sub"\n', 'empty segment'],
    ['[inspector]\nmarkdown_dir = "materials/a/b/c/d/e/f"\n', 'depth > 6'],
    [`[inspector]\nmarkdown_dir = "materials/${'a'.repeat(125)}"\n`, 'length > 128'],
  ];
  for (const [text, label] of invalidCases) {
    assert.throws(
      () => parseMapSettings(text, { filePath: 'test/settings.toml' }),
      error => error.code === 'INVALID_SETTINGS' && error.message.includes('test/settings.toml'),
      label,
    );
  }
});

test('two-tier merge across inspector.mode, deprecated alias translation, and portable policy', async () => {
  await withTemp(async (root, rawRoot) => {
    const home = path.join(root, 'home');
    const userDir = path.join(home, '.locus-map');
    const repo = path.join(root, 'repo');
    const lib = path.join(repo, '.locus-map');
    await mkdir(userDir, { recursive: true });
    await mkdir(lib, { recursive: true });

    // Canonical mode merge: library mode overrides user mode; user markdown_dir survives.
    await writeFile(path.join(userDir, 'settings.toml'), 'version = 1\n[inspector]\nmode = "dedicated"\nmarkdown_dir = "materials/user"\n');
    await writeFile(path.join(lib, 'settings.toml'), 'version = 1\n[inspector]\nmode = "note"\n');
    const canonical = await resolveInspectorSettings({ cwd: repo, homedir: home, env: {} });
    assert.equal(canonical.schemaVersion, 1);
    assert.equal(canonical.resolution, 'conventional');
    assert.equal(canonical.inspector.mode.value, 'note');
    assert.equal(canonical.inspector.mode.source, 'library');
    assert.equal(canonical.inspector.markdown_dir.value, 'materials/user');
    assert.equal(canonical.inspector.markdown_dir.source, 'user');
    assert.equal(canonical.deprecatedAliasesUsed, undefined);

    // Deprecated alias translation across tiers: allow_note = false upgrades optional -> document.
    await writeFile(path.join(userDir, 'settings.toml'), 'version = 1\n[inspector]\nallow_note = true\nmarkdown = "optional"\nmarkdown_dir = "materials/user"\n');
    await writeFile(path.join(lib, 'settings.toml'), 'version = 1\n[inspector]\nallow_note = false\n');
    const resolved = await resolveInspectorSettings({ cwd: repo, homedir: home, env: {} });
    assert.equal(resolved.inspector.mode.value, 'document');
    assert.equal(resolved.inspector.mode.source, 'library');
    assert.equal(resolved.inspector.markdown_dir.value, 'materials/user');
    assert.equal(resolved.inspector.markdown_dir.source, 'user');
    assert.equal(resolved.deprecatedAliasesUsed, true);

    // Library canonical mode cleanly overrides user deprecated aliases without marking deprecatedAliasesUsed.
    await writeFile(path.join(userDir, 'settings.toml'), 'version = 1\n[inspector]\nallow_note = false\nmarkdown = "dedicated"\n');
    await writeFile(path.join(lib, 'settings.toml'), 'version = 1\n[inspector]\nmode = "either"\n');
    const overridden = await resolveInspectorSettings({ cwd: repo, homedir: home, env: {} });
    assert.equal(overridden.inspector.mode.value, 'either');
    assert.equal(overridden.inspector.mode.source, 'library');
    assert.equal(overridden.deprecatedAliasesUsed, undefined);

    const portable = toPortableInspectorPolicy(overridden);
    assert.deepEqual(portable, {
      mode: 'either',
      markdown_dir: 'materials',
      sources: { mode: 'library', markdown_dir: 'defaults' },
    });
    assert.ok(!JSON.stringify(portable).includes(root));

    // Also verify macOS /var -> /private/var raw tmpdir path works seamlessly.
    const viaRaw = await resolveInspectorSettings({ cwd: path.join(rawRoot, 'repo'), homedir: path.join(rawRoot, 'home'), env: {} });
    assert.equal(viaRaw.inspector.mode.value, 'either');

    // LOCUS_MAP_USER_SETTINGS=0 disables user tier while keeping library tier (or defaults when library empty).
    await writeFile(path.join(lib, 'settings.toml'), 'version = 1\n[inspector]\n');
    const isolated = await resolveInspectorSettings({ cwd: repo, homedir: home, env: { LOCUS_MAP_USER_SETTINGS: '0' } });
    assert.equal(isolated.profiles.user.path, null);
    assert.equal(isolated.profiles.user.exists, false);
    assert.equal(isolated.inspector.mode.value, DEFAULT_INSPECTOR_SETTINGS.mode);
    assert.equal(isolated.inspector.mode.source, 'defaults');

    // LOCUS_MAP_USER_SETTINGS_FILE overrides user tier path (including deprecated markdown = "required" -> mode = "document").
    const customUser = path.join(root, 'custom-user.toml');
    await writeFile(customUser, '[inspector]\nmarkdown = "required"\n');
    const withOverride = await resolveInspectorSettings({
      cwd: repo,
      homedir: home,
      env: { LOCUS_MAP_USER_SETTINGS_FILE: customUser },
    });
    assert.equal(withOverride.inspector.mode.value, 'document');
    assert.equal(withOverride.inspector.mode.source, 'user');
    assert.equal(withOverride.deprecatedAliasesUsed, true);
  });
});

test('symlinked and hardlinked settings.toml files are rejected on both tiers', async () => {
  await withTemp(async root => {
    const home = path.join(root, 'home');
    const userDir = path.join(home, '.locus-map');
    const repo = path.join(root, 'repo');
    const lib = path.join(repo, '.locus-map');
    const target = path.join(root, 'real-settings.toml');
    await mkdir(userDir, { recursive: true });
    await mkdir(lib, { recursive: true });
    await writeFile(target, 'version = 1\n[inspector]\nallow_note = false\n');

    // Symlink in library tier
    const libSettings = path.join(lib, 'settings.toml');
    await symlink(target, libSettings);
    await assert.rejects(
      () => resolveInspectorSettings({ cwd: repo, homedir: home, env: {} }),
      error => error.code === 'INVALID_SETTINGS',
    );
    await rm(libSettings);

    // Hardlink in library tier
    await link(target, libSettings);
    await assert.rejects(
      () => resolveInspectorSettings({ cwd: repo, homedir: home, env: {} }),
      error => error.code === 'INVALID_SETTINGS',
    );
    await rm(libSettings);

    // Symlink in user tier
    const userSettings = path.join(userDir, 'settings.toml');
    await symlink(target, userSettings);
    await assert.rejects(
      () => resolveInspectorSettings({ cwd: repo, homedir: home, env: {} }),
      error => error.code === 'INVALID_SETTINGS',
    );
    await rm(userSettings);

    // Hardlink in user tier
    await link(target, userSettings);
    await assert.rejects(
      () => resolveInspectorSettings({ cwd: repo, homedir: home, env: {} }),
      error => error.code === 'INVALID_SETTINGS',
    );
    await rm(userSettings);

    // Symlink passed via --dir
    const linkDir = path.join(root, 'link-dir');
    await symlink(lib, linkDir);
    await assert.rejects(
      () => resolveInspectorSettings({ cwd: root, dir: linkDir, homedir: home, env: {} }),
      error => error.code === 'INVALID_SETTINGS',
    );

    // Symlinked settings.toml in a standalone directory (no .locus-map/ or locus-map.toml)
    const standalone = path.join(root, 'standalone');
    await mkdir(standalone, { recursive: true });
    await symlink(target, path.join(standalone, 'settings.toml'));
    await assert.rejects(
      () => resolveInspectorSettings({ cwd: standalone, homedir: home, env: {} }),
      error => error.code === 'INVALID_SETTINGS',
    );
    await assert.rejects(
      () => resolveInspectorSettings({ cwd: root, dir: standalone, homedir: home, env: {} }),
      error => error.code === 'INVALID_SETTINGS',
    );

    // CR-001: Live symlinked ~/.locus-map, ~/.locus-map/maps, and projects.toml folder are rejected.
    const symlinkTargetDir = path.join(root, 'real-dir');
    await mkdir(symlinkTargetDir, { recursive: true });
    await writeFile(path.join(symlinkTargetDir, 'settings.toml'), 'version = 1\n[inspector]\nallow_note = false\n');

    const symUserHome = path.join(root, 'sym-user-home');
    await mkdir(symUserHome, { recursive: true });
    await symlink(symlinkTargetDir, path.join(symUserHome, '.locus-map'));
    await assert.rejects(
      () => resolveInspectorSettings({ cwd: repo, homedir: symUserHome, env: {} }),
      error => error.code === 'INVALID_SETTINGS',
    );

    const symPersonalHome = path.join(root, 'sym-personal-home');
    await mkdir(path.join(symlinkTargetDir, 'sub'), { recursive: true });
    await mkdir(path.join(symPersonalHome, '.locus-map'), { recursive: true });
    await symlink(symlinkTargetDir, path.join(symPersonalHome, '.locus-map', 'maps'));
    await assert.rejects(
      () => resolveInspectorSettings({ cwd: path.join(symPersonalHome, '.locus-map', 'maps', 'sub'), homedir: symPersonalHome, env: { LOCUS_MAP_USER_SETTINGS: '0' } }),
      error => error.code === 'INVALID_SETTINGS',
    );
    await assert.rejects(
      () => resolveInspectorSettingsForSource(path.join(symPersonalHome, '.locus-map', 'maps', 'sub', 'a.mjs'), { homedir: symPersonalHome, env: { LOCUS_MAP_USER_SETTINGS: '0' } }),
      error => error.code === 'INVALID_SETTINGS',
    );

    const symProjectLink = path.join(root, 'sym-project-folder');
    await symlink(symlinkTargetDir, symProjectLink);
    const symProjectsFile = path.join(root, 'sym-projects.toml');
    await writeFile(symProjectsFile, `[[projects]]\nname = "Sym"\nfolder = "${symProjectLink}"\n`);
    await assert.rejects(
      () => resolveInspectorSettings({ cwd: path.join(symProjectLink, 'sub'), homedir: home, projectsFile: symProjectsFile, env: { LOCUS_MAP_USER_SETTINGS: '0' } }),
      error => error.code === 'INVALID_SETTINGS',
    );
    await assert.rejects(
      () => resolveInspectorSettingsForSource(path.join(symProjectLink, 'sub', 'a.mjs'), { homedir: home, projectsFile: symProjectsFile, env: { LOCUS_MAP_USER_SETTINGS: '0' } }),
      error => error.code === 'INVALID_SETTINGS',
    );
  });
});

test('PR2-001: $HOME/.locus-map user config root is never selected as a project library', async () => {
  await withTemp(async root => {
    const home = path.join(root, 'home');
    const userConfigRoot = path.join(home, '.locus-map');
    const personalMaps = path.join(userConfigRoot, 'maps');
    const topicDir = path.join(personalMaps, 'demo');
    const unconfiguredRepo = path.join(home, 'unconfigured-repo');
    await mkdir(topicDir, { recursive: true });
    await mkdir(unconfiguredRepo, { recursive: true });
    await writeFile(path.join(userConfigRoot, 'settings.toml'), 'version = 1\n[inspector]\nallow_note = false\nmarkdown = "dedicated"\n');
    const personalSource = path.join(topicDir, 'demo.mjs');
    const unconfiguredSource = path.join(unconfiguredRepo, 'a.mjs');
    await writeFile(personalSource, 'export default {};\n');
    await writeFile(unconfiguredSource, 'export default {};\n');

    for (const cwd of [home, userConfigRoot, unconfiguredRepo]) {
      const normal = await resolveInspectorSettings({ cwd, homedir: home, env: {} });
      assert.equal(normal.library, null, `cwd=${cwd}`);
      assert.equal(normal.profiles.library.exists, false, `cwd=${cwd}`);
      assert.equal(normal.inspector.mode.value, 'dedicated', `cwd=${cwd}`);
      assert.equal(normal.inspector.mode.source, 'user', `cwd=${cwd}`);

      const isolated = await resolveInspectorSettings({ cwd, homedir: home, env: { LOCUS_MAP_USER_SETTINGS: '0' } });
      assert.equal(isolated.library, null, `isolated cwd=${cwd}`);
      assert.equal(isolated.inspector.mode.value, 'either', `isolated cwd=${cwd}`);
      assert.equal(isolated.inspector.mode.source, 'defaults', `isolated cwd=${cwd}`);
    }

    // Build-time source resolution on unconfigured repo under $HOME never treats ~/.locus-map as library.
    const unconfiguredBuild = await resolveInspectorSettingsForSource(unconfiguredSource, { homedir: home, env: { LOCUS_MAP_USER_SETTINGS: '0' } });
    assert.equal(unconfiguredBuild.library, null);
    assert.equal(unconfiguredBuild.inspector.mode.value, 'either');
    assert.equal(unconfiguredBuild.inspector.mode.source, 'defaults');

    // Personal topic resolves ~/.locus-map/maps (NOT ~/.locus-map) as its library.
    const personalBuild = await resolveInspectorSettingsForSource(personalSource, { homedir: home, env: { LOCUS_MAP_USER_SETTINGS: '0' } });
    assert.equal(personalBuild.resolution, 'personal');
    assert.equal(personalBuild.library, '~/.locus-map/maps');
    assert.equal(personalBuild.inspector.mode.value, 'either');
    assert.equal(personalBuild.inspector.mode.source, 'defaults');

    // When Personal has its own settings.toml, it overrides defaults.
    await writeFile(path.join(personalMaps, 'settings.toml'), 'version = 1\n[inspector]\nmode = "document"\n');
    const personalWithSettings = await resolveInspectorSettingsForSource(personalSource, { homedir: home, env: { LOCUS_MAP_USER_SETTINGS: '0' } });
    assert.equal(personalWithSettings.library, '~/.locus-map/maps');
    assert.equal(personalWithSettings.inspector.mode.value, 'document');
    assert.equal(personalWithSettings.inspector.mode.source, 'library');

    // CLI subprocess check with HOME=<temp>
    const cliOut = await runCli(['settings', '--json'], { cwd: unconfiguredRepo, env: { HOME: home, LOCUS_MAP_USER_SETTINGS: '0' } });
    assert.equal(cliOut.code, 0, cliOut.stderr);
    const parsed = JSON.parse(cliOut.stdout);
    assert.equal(parsed.library, null);
    assert.equal(parsed.inspector.mode.source, 'defaults');
  });
});

test('registry folder/source_root matching, ambiguity exit 2, and malformed projects.toml behavior', async () => {
  await withTemp(async root => {
    const home = path.join(root, 'home');
    const userDir = path.join(home, '.locus-map');
    const libA = path.join(root, 'ext-lib-a');
    const libB = path.join(root, 'ext-lib-b');
    const sharedSrc = path.join(root, 'shared-src');
    const nestedSrc = path.join(sharedSrc, 'sub');
    await mkdir(userDir, { recursive: true });
    await mkdir(libA, { recursive: true });
    await mkdir(libB, { recursive: true });
    await mkdir(nestedSrc, { recursive: true });
    await writeFile(path.join(libA, 'settings.toml'), '[inspector]\nmode = "document"\n');
    await writeFile(path.join(libB, 'settings.toml'), '[inspector]\nmode = "dedicated"\n');

    const projectsFile = path.join(userDir, 'projects.toml');
    await writeFile(projectsFile, [
      '[[projects]]',
      'name = "A"',
      `folder = "${libA}"`,
      `source_root = "${sharedSrc}"`,
      '[[projects]]',
      'name = "B"',
      `folder = "${libB}"`,
      `source_root = "${nestedSrc}"`,
    ].join('\n'));

    // Unambiguous registry folder match from inside a subdirectory of libA
    const libASub = path.join(libA, 'sub-topic');
    await mkdir(libASub, { recursive: true });
    const byFolder = await resolveInspectorSettings({ cwd: libASub, homedir: home, projectsFile, env: {} });
    assert.equal(byFolder.resolution, 'registry');
    assert.equal(byFolder.inspector.mode.value, 'document');

    // Deepest unambiguous source_root match
    const byNestedSource = await resolveInspectorSettings({ cwd: nestedSrc, homedir: home, projectsFile, env: {} });
    assert.equal(byNestedSource.resolution, 'registry');
    assert.equal(byNestedSource.inspector.mode.value, 'dedicated');

    // Ambiguous tied source_root -> exit 2 / AMBIGUOUS_LIBRARY
    await writeFile(projectsFile, [
      '[[projects]]',
      'name = "A"',
      `folder = "${libA}"`,
      `source_root = "${sharedSrc}"`,
      '[[projects]]',
      'name = "B"',
      `folder = "${libB}"`,
      `source_root = "${sharedSrc}"`,
    ].join('\n'));
    await assert.rejects(
      () => resolveInspectorSettings({ cwd: sharedSrc, homedir: home, projectsFile, env: {} }),
      error => error.code === 'AMBIGUOUS_LIBRARY',
    );
    const ambCli = await runCli(['settings'], { cwd: sharedSrc, env: { HOME: home, LOCUS_MAP_PROJECTS_FILE: projectsFile } });
    assert.equal(ambCli.code, 2);
    assert.match(ambCli.stderr, /--dir/);

    // Malformed projects.toml: strict CLI exits 2; build-time resolver tolerates it (matching check-npm-package.mjs).
    await writeFile(projectsFile, '[[projects]\n');
    const badCli = await runCli(['settings'], { cwd: root, env: { HOME: home, LOCUS_MAP_PROJECTS_FILE: projectsFile } });
    assert.equal(badCli.code, 2);
    const buildOk = await resolveInspectorSettingsForSource(path.join(sharedSrc, 'a.mjs'), { homedir: home, projectsFile, env: { LOCUS_MAP_USER_SETTINGS: '0' } });
    assert.equal(buildOk.library, null);
    assert.equal(buildOk.inspector.mode.value, 'either');
  });
});

test('settings CLI flags, help, plain table, --dir modes, and read-only guarantee', async () => {
  await withTemp(async root => {
    const home = path.join(root, 'home');
    const repo = path.join(root, 'repo');
    await mkdir(path.join(repo, '.locus-map'), { recursive: true });
    await writeFile(path.join(repo, '.locus-map', 'settings.toml'), '[inspector]\nallow_note = false\n');
    const beforeRepo = await readdir(repo);

    const help = await runCli(['settings', '--help'], { cwd: repo, env: { HOME: home } });
    assert.equal(help.code, 0);
    assert.match(help.stdout, /locus-map settings/);

    const shortHelp = await runCli(['settings', '-h'], { cwd: repo, env: { HOME: home } });
    assert.equal(shortHelp.code, 0);

    const badFlag = await runCli(['settings', '--bogus'], { cwd: repo, env: { HOME: home } });
    assert.equal(badFlag.code, 2);

    const positional = await runCli(['settings', 'extra'], { cwd: repo, env: { HOME: home } });
    assert.equal(positional.code, 2);

    const missingDir = await runCli(['settings', '--dir', path.join(root, 'missing')], { cwd: repo, env: { HOME: home } });
    assert.equal(missingDir.code, 2);

    const table = await settingsCommand(['--dir', repo], { cwd: root, homedir: home, env: { LOCUS_MAP_USER_SETTINGS: '0' } });
    assert.match(table, /mode\s+document\s+library/);
    assert.match(table, /Deprecated alias: translated allow_note\/markdown to inspector\.mode = "document"/);

    // Passing <repo>/.locus-map directly also resolves the same file.
    const direct = JSON.parse(await settingsCommand(['--dir', path.join(repo, '.locus-map'), '--json'], { cwd: root, homedir: home, env: { LOCUS_MAP_USER_SETTINGS: '0' } }));
    assert.equal(direct.inspector.mode.value, 'document');
    assert.equal(direct.deprecatedAliasesUsed, true);

    // Read-only: neither repo nor home was created or mutated.
    assert.deepEqual(await readdir(repo), beforeRepo);
    await assert.rejects(() => readFile(path.join(home, '.locus-map', 'settings.toml'), 'utf8'));
  });
});
