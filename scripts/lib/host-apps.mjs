import { execFile, spawn } from 'node:child_process';
import { constants, promises as fs } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

function assertSafeAbsolutePath(targetPath, platform) {
  if (typeof targetPath !== 'string' || !targetPath || targetPath.includes('\0')) {
    throw new Error('Invalid file path.');
  }
  if (platform === 'win32') {
    if (targetPath.includes('"') || !path.win32.isAbsolute(targetPath)) {
      throw new Error('Invalid Windows file path.');
    }
    return path.win32.resolve(targetPath);
  }
  if (!path.posix.isAbsolute(targetPath)) {
    throw new Error('Invalid POSIX file path.');
  }
  return targetPath;
}

async function findExecutable(candidates) {
  for (const executable of candidates) {
    try {
      await fs.access(executable, constants.X_OK);
      if ((await fs.stat(executable)).isFile()) return executable;
    } catch { /* Try the next executable candidate. */ }
  }
}

function onPath(name, platform, env) {
  const paths = platform === 'win32' ? path.win32 : path.posix;
  return (env.PATH ?? '').split(paths.delimiter).filter(paths.isAbsolute).map(dir => paths.join(dir, name));
}

async function windowsEditors(env) {
  const { join, isAbsolute } = path.win32;
  const user = env.LOCALAPPDATA && isAbsolute(env.LOCALAPPDATA) && join(env.LOCALAPPDATA, 'Programs');
  const system = env.ProgramFiles && isAbsolute(env.ProgramFiles) && env.ProgramFiles;
  const roots = [user, system].filter(Boolean);
  const pycharm = onPath('pycharm64.exe', 'win32', env);
  for (const dir of [user, system && join(system, 'JetBrains')].filter(Boolean)) {
    const names = await fs.readdir(dir).catch(() => []);
    for (const name of names.sort().reverse()) {
      if (/^PyCharm(?: |$)/iu.test(name)) pycharm.push(join(dir, name, 'bin', 'pycharm64.exe'));
    }
  }
  return {
    zed: [...onPath('zed.exe', 'win32', env), ...roots.map(dir => join(dir, 'Zed', 'zed.exe'))],
    vscode: [...onPath('Code.exe', 'win32', env), ...roots.map(dir => join(dir, 'Microsoft VS Code', 'Code.exe'))],
    pycharm,
  };
}

export async function editorCandidates(platform, env) {
  const candidates = platform === 'win32' ? await windowsEditors(env) : {
    zed: onPath('zed', platform, env),
    vscode: onPath('code', platform, env),
    pycharm: [...onPath('pycharm', platform, env), ...onPath('pycharm.sh', platform, env)],
  };
  if (platform === 'darwin') {
    for (const dir of ['/Applications', path.join(homedir(), 'Applications')]) {
      candidates.zed.push(path.join(dir, 'Zed.app/Contents/MacOS/cli'));
      candidates.vscode.push(path.join(dir, 'Visual Studio Code.app/Contents/Resources/app/bin/code'));
      candidates.pycharm.push(path.join(dir, 'PyCharm.app/Contents/MacOS/pycharm'));
    }
  }
  const custom = env.LOCUS_MAP_EDITOR;
  const paths = platform === 'win32' ? path.win32 : path.posix;
  if (custom && paths.isAbsolute(custom) && (platform !== 'win32' || (paths.parse(custom).root.length > 1 && /\.exe$/iu.test(custom)))) {
    candidates.custom = [custom];
  }
  return candidates;
}

export async function findEditors() {
  const candidates = await editorCandidates(process.platform, process.env);
  const names = { zed: 'Zed', vscode: 'VS Code', pycharm: 'PyCharm' };
  if (candidates.custom) names.custom = path.parse(candidates.custom[0]).name || 'Custom editor';
  return Promise.all(Object.entries(candidates).map(async ([id, files]) => ({
    id, name: names[id], command: await findExecutable(files),
  })));
}

// A native GUI can own its process for as long as its window stays open.
function launchApplication(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: 'ignore', detached: true });
    child.once('error', reject);
    child.once('spawn', () => {
      child.unref();
      resolve();
    });
  });
}

export function openInEditor(editor, paths, { line, platform = process.platform, runner } = {}) {
  if (!Array.isArray(paths) || paths.length === 0) throw new Error('No file paths provided.');
  const args = paths.map(item => assertSafeAbsolutePath(item, platform));
  if (line !== undefined) {
    if (args.length !== 1 || !Number.isSafeInteger(line) || line < 1) throw new Error('Invalid editor line target.');
    if (editor.id === 'pycharm') args.unshift('--line', String(line));
    if (editor.id === 'vscode') {
      args[0] += ':' + line;
      args.unshift('--goto');
    }
    if (editor.id === 'zed') args[0] += ':' + line;
  }
  if (editor.id === 'zed') args.unshift('--');
  const cli = platform !== 'win32' && (editor.id === 'zed' || editor.id === 'vscode');
  if (runner) return runner(editor.command, args);
  return cli ? run(editor.command, args, { timeout: 10000 }) : launchApplication(editor.command, args);
}

export function fileManagerName(platform = process.platform) {
  if (platform === 'darwin') return 'Finder';
  if (platform === 'win32') return 'File Explorer';
  return 'File Manager';
}

export async function findFileManager(platform = process.platform) {
  const name = fileManagerName(platform);
  if (platform === 'darwin') {
    const command = await findExecutable([...onPath('open', platform, process.env), '/usr/bin/open']);
    return command ? { command, name, platform } : null;
  }
  if (platform === 'win32') {
    const systemRoot = process.env.SystemRoot || process.env.windir || 'C:\\Windows';
    const command = await findExecutable([path.win32.join(systemRoot, 'explorer.exe'), ...onPath('explorer.exe', platform, process.env)]);
    return command ? { command, name, platform } : null;
  }
  const command = await findExecutable(onPath('xdg-open', platform, process.env));
  return command ? { command, name, platform } : null;
}

export async function openInFileManager(manager, targetPath, { kind = 'file', runner = run } = {}) {
  const platform = manager.platform ?? process.platform;
  const safePath = assertSafeAbsolutePath(targetPath, platform);
  if (platform === 'darwin') {
    const baseName = path.posix.basename(safePath);
    const hasExtension = kind === 'directory' && baseName.indexOf('.', 1) !== -1;
    const args = kind === 'directory' && !hasExtension ? ['-a', 'Finder', safePath] : ['-R', safePath];
    return runner(manager.command, args, { timeout: 10000 });
  }
  if (platform === 'win32') {
    const args = kind === 'directory' ? [`"${safePath}"`] : [`/select,"${safePath}"`];
    try {
      return await runner(manager.command, args, { timeout: 10000, windowsVerbatimArguments: true });
    } catch (error) {
      // Windows Explorer routinely exits with status 1 after opening a window.
      if (error?.code === 1 && !error.killed) return { stdout: error.stdout ?? '', stderr: error.stderr ?? '' };
      throw error;
    }
  }
  const folder = kind === 'directory' ? safePath : path.posix.dirname(safePath);
  return runner(manager.command, [folder], { timeout: 10000 });
}

export async function findHostApps() {
  const [editors, fileManager] = await Promise.all([findEditors(), findFileManager()]);
  return {
    fileManager,
    choices: editors.map(({ id, name, command }) => ({ id, name, available: Boolean(command) })),
    editor: id => editors.find(item => item.id === id && item.command),
  };
}
