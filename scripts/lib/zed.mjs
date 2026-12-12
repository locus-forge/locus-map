import { execFile } from 'node:child_process';
import { constants, promises as fs } from 'node:fs';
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

async function findExecutable(name, fallbacks = []) {
  const directories = (process.env.PATH ?? '').split(path.delimiter).filter(path.isAbsolute);
  const candidates = [...directories.map(directory => path.join(directory, name)), ...fallbacks];
  for (const executable of candidates) {
    try {
      await fs.access(executable, constants.X_OK);
      if ((await fs.stat(executable)).isFile()) return executable;
    } catch { /* Try the next executable candidate. */ }
  }
}

export async function findZed() {
  return findExecutable(process.platform === 'win32' ? 'zed.exe' : 'zed');
}

export function openInZed(editor, paths, { line, platform = process.platform, runner = run } = {}) {
  if (!Array.isArray(paths) || paths.length === 0) {
    throw new Error('No file paths provided.');
  }
  const safePaths = paths.map(item => assertSafeAbsolutePath(item, platform));
  if (line !== undefined) {
    if (safePaths.length !== 1 || !Number.isSafeInteger(line) || line < 1) throw new Error('Invalid Zed line target.');
    safePaths[0] += ':' + line;
  }
  return runner(editor, ['--', ...safePaths], { timeout: 10000 });
}

export function fileManagerName(platform = process.platform) {
  if (platform === 'darwin') return 'Finder';
  if (platform === 'win32') return 'Explorer';
  return 'File Manager';
}

export async function findFileManager(platform = process.platform) {
  const name = fileManagerName(platform);
  if (platform === 'darwin') {
    const command = await findExecutable('open', ['/usr/bin/open']);
    return command ? { command, name, platform } : null;
  }
  if (platform === 'win32') {
    const systemRoot = process.env.SystemRoot || process.env.windir || 'C:\\Windows';
    const command = await findExecutable('explorer.exe', [path.join(systemRoot, 'explorer.exe')]);
    return command ? { command, name, platform } : null;
  }
  const command = await findExecutable('xdg-open');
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
