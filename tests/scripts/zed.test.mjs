import assert from 'node:assert/strict';
import test from 'node:test';
import { openInFileManager, openInZed } from '../../scripts/lib/zed.mjs';

test('openInZed attaches a positive line to one absolute path as a single argument', async () => {
  const calls = [];
  const runner = async (command, args) => { calls.push([command, ...args]); };
  const options = { runner, platform: 'win32', line: 8 };
  const file = 'C:\\work\\field notes.md';
  await openInZed('zed', [file], options);
  await openInZed('zed', [file], { runner, platform: 'win32' });
  for (const line of [0, -1, 1.5, '8', '8:2', null, NaN, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => openInZed('zed', [file], { ...options, line }), /Invalid/);
  }
  assert.throws(() => openInZed('zed', [file, file], options), /Invalid/);
  assert.throws(() => openInZed('zed', ['relative.md'], options), /Invalid/);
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
  const win32 = { command: 'C:\\Windows\\explorer.exe', name: 'Explorer', platform: 'win32' };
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

test('openInFileManager and openInZed reject invalid, relative, flag-like, NUL, and quoted paths', async () => {
  const runner = async () => { throw new Error('runner must not be invoked'); };
  const darwin = { command: '/usr/bin/open', name: 'Finder', platform: 'darwin' };
  const win32 = { command: 'C:\\Windows\\explorer.exe', name: 'Explorer', platform: 'win32' };

  for (const bad of ['', 'relative/path.md', '-a', '--help', '/bad/\0path.md', null, undefined]) {
    await assert.rejects(openInFileManager(darwin, bad, { runner }), /Invalid/);
    assert.throws(() => openInZed('/usr/local/bin/zed', [bad], { platform: 'darwin', runner }), /Invalid/);
  }
  for (const badWin of ['relative\\path.md', 'C:\\bad"quote\\file.md', 'C:\\bad\0file.md']) {
    await assert.rejects(openInFileManager(win32, badWin, { runner }), /Invalid/);
    assert.throws(() => openInZed('C:\\zed.exe', [badWin], { platform: 'win32', runner }), /Invalid/);
  }
  assert.throws(() => openInZed('/usr/local/bin/zed', [], { platform: 'darwin', runner }), /No file paths/);
});
