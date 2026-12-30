import assert from 'node:assert/strict';
import test from 'node:test';
import { editorCandidates, fileManagerName, openInEditor, openInFileManager } from '../../scripts/lib/host-apps.mjs';

test('Windows finds native editor launchers and keeps file names in one argument', async () => {
  const env = {
    PATH: 'relative;C:\\Tools\\bin',
    LOCALAPPDATA: 'C:\\Users\\Alice\\AppData\\Local',
    ProgramFiles: 'C:\\Program Files',
    LOCUS_MAP_EDITOR: 'C:\\Editors\\My Editor.exe',
  };
  const candidates = await editorCandidates('win32', env);
  assert.deepEqual(candidates.custom, [env.LOCUS_MAP_EDITOR]);
  assert.ok(candidates.zed.includes('C:\\Tools\\bin\\zed.exe'));
  assert.ok(candidates.vscode.includes(env.LOCALAPPDATA + '\\Programs\\Microsoft VS Code\\Code.exe'));
  assert.ok(candidates.vscode.includes(env.ProgramFiles + '\\Microsoft VS Code\\Code.exe'));
  assert.equal(candidates.pycharm[0], 'C:\\Tools\\bin\\pycharm64.exe');
  for (const command of ['code.cmd', 'C:\\Tools\\code.cmd', 'edit', 'edit.exe --wait']) {
    assert.equal((await editorCandidates('win32', { LOCUS_MAP_EDITOR: command })).custom, undefined);
  }
  assert.equal(fileManagerName('win32'), 'File Explorer');
  assert.equal(fileManagerName('darwin'), 'Finder');
  assert.equal(fileManagerName('linux'), 'File Manager');
  const file = 'C:\\work\\Q1, Q2 & Q3\\Plan Δ %TEMP%.md';
  for (const [id, args] of [
    ['vscode', ['--goto', file + ':8']],
    ['pycharm', ['--line', '8', file]],
    ['custom', [file]],
  ]) {
    const command = candidates[id][0];
    const runner = (exe, argv) => {
      assert.equal(exe, command);
      return argv;
    };
    const options = { platform: 'win32', runner };
    assert.deepEqual(await openInEditor({ id, command }, [file], { ...options, line: 8 }), args);
    assert.deepEqual(await openInEditor({ id, command }, [file], options), [file]);
    assert.throws(() => openInEditor({ id, command }, [file], { ...options, line: -1 }), /Invalid/);
  }
});

test('openInEditor attaches a positive line to one absolute path as a single argument', async () => {
  const calls = [];
  const runner = async (command, args) => { calls.push([command, ...args]); };
  const options = { runner, platform: 'win32', line: 8 };
  const file = 'C:\\work\\field notes.md';
  await openInEditor({ id: 'zed', command: 'zed' }, [file], options);
  await openInEditor({ id: 'zed', command: 'zed' }, [file], { runner, platform: 'win32' });
  for (const line of [0, -1, 1.5, '8', '8:2', null, NaN, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => openInEditor({ id: 'zed', command: 'zed' }, [file], { ...options, line }), /Invalid/);
  }
  assert.throws(() => openInEditor({ id: 'zed', command: 'zed' }, [file, file], options), /Invalid/);
  assert.throws(() => openInEditor({ id: 'zed', command: 'zed' }, ['relative.md'], options), /Invalid/);
  assert.deepEqual(calls, [['zed', '--', file + ':8'], ['zed', '--', file]]);
});

test('openInFileManager formats platform arguments safely and avoids launching macOS package bundles', async () => {
  const calls = [];
  const runner = async (command, args, options) => {
    calls.push({ command, args, options });
    return { stdout: '', stderr: '' };
  };

  // macOS: file uses -R, plain/dotfile directories target Finder, package/dotted directories fall back to -R.
  const darwin = { command: '/usr/bin/open', name: 'Finder', platform: 'darwin' };
  await openInFileManager(darwin, '/repo/docs/guide.md', { kind: 'file', runner });
  await openInFileManager(darwin, '/repo/docs', { kind: 'directory', runner });
  await openInFileManager(darwin, '/repo/.locus-map', { kind: 'directory', runner });
  await openInFileManager(darwin, '/repo/Demo.app', { kind: 'directory', runner });
  await openInFileManager(darwin, '/repo/Project.xcodeproj', { kind: 'directory', runner });
  await openInFileManager(darwin, '/repo/Album.photoslibrary', { kind: 'directory', runner });

  // Windows: normalizes separators, quotes paths, uses windowsVerbatimArguments, handles commas/spaces.
  const win32 = { command: 'C:\\Windows\\explorer.exe', name: 'File Explorer', platform: 'win32' };
  await openInFileManager(win32, 'C:/Users/Alice/Q1, Q2/map.locus-map.json', { kind: 'file', runner });
  await openInFileManager(win32, 'C:\\Users\\Alice\\Q1, Q2', { kind: 'directory', runner });

  // Linux: reveals containing directory for files, opens target directly for directories.
  const linux = { command: '/usr/bin/xdg-open', name: 'File Manager', platform: 'linux' };
  await openInFileManager(linux, '/repo/docs/guide.md', { kind: 'file', runner });
  await openInFileManager(linux, '/repo/docs', { kind: 'directory', runner });

  assert.deepEqual(calls, [
    { command: '/usr/bin/open', args: ['-R', '/repo/docs/guide.md'], options: { timeout: 10000 } },
    { command: '/usr/bin/open', args: ['-a', 'Finder', '/repo/docs'], options: { timeout: 10000 } },
    { command: '/usr/bin/open', args: ['-a', 'Finder', '/repo/.locus-map'], options: { timeout: 10000 } },
    { command: '/usr/bin/open', args: ['-R', '/repo/Demo.app'], options: { timeout: 10000 } },
    { command: '/usr/bin/open', args: ['-R', '/repo/Project.xcodeproj'], options: { timeout: 10000 } },
    { command: '/usr/bin/open', args: ['-R', '/repo/Album.photoslibrary'], options: { timeout: 10000 } },
    {
      command: 'C:\\Windows\\explorer.exe',
      args: ['/select,"C:\\Users\\Alice\\Q1, Q2\\map.locus-map.json"'],
      options: { timeout: 10000, windowsVerbatimArguments: true },
    },
    {
      command: 'C:\\Windows\\explorer.exe',
      args: ['"C:\\Users\\Alice\\Q1, Q2"'],
      options: { timeout: 10000, windowsVerbatimArguments: true },
    },
    { command: '/usr/bin/xdg-open', args: ['/repo/docs'], options: { timeout: 10000 } },
    { command: '/usr/bin/xdg-open', args: ['/repo/docs'], options: { timeout: 10000 } },
  ]);

  // Windows Explorer exit status 1 is tolerated when not killed; other errors propagate.
  const exitOneRunner = async () => { throw Object.assign(new Error('exit 1'), { code: 1, killed: false }); };
  await openInFileManager(win32, 'C:\\repo\\map.json', { kind: 'file', runner: exitOneRunner });
  const killedRunner = async () => { throw Object.assign(new Error('killed'), { code: 1, killed: true }); };
  await assert.rejects(openInFileManager(win32, 'C:\\repo\\map.json', { kind: 'file', runner: killedRunner }), /killed/);
});

test('openInFileManager and openInEditor reject invalid, relative, flag-like, NUL, and quoted paths', async () => {
  const runner = async () => { throw new Error('runner must not be invoked'); };
  const darwin = { command: '/usr/bin/open', name: 'Finder', platform: 'darwin' };
  const win32 = { command: 'C:\\Windows\\explorer.exe', name: 'File Explorer', platform: 'win32' };

  for (const bad of ['', 'relative/path.md', '-a', '--help', '/bad/\0path.md', null, undefined]) {
    await assert.rejects(openInFileManager(darwin, bad, { runner }), /Invalid/);
    assert.throws(() => openInEditor({ id: 'zed', command: '/usr/local/bin/zed' }, [bad], { platform: 'darwin', runner }), /Invalid/);
  }
  for (const badWin of ['relative\\path.md', 'C:\\bad"quote\\file.md', 'C:\\bad\0file.md']) {
    await assert.rejects(openInFileManager(win32, badWin, { runner }), /Invalid/);
    assert.throws(() => openInEditor({ id: 'zed', command: 'C:\\zed.exe' }, [badWin], { platform: 'win32', runner }), /Invalid/);
  }
  assert.throws(() => openInEditor({ id: 'zed', command: '/usr/local/bin/zed' }, [], { platform: 'darwin', runner }), /No file paths/);
});
