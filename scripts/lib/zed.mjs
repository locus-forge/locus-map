import { execFile } from 'node:child_process';
import { constants, promises as fs } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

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

export function openInZed(editor, paths) {
  return run(editor, ['--', ...paths], { timeout: 10000 });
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

export async function openInFileManager(manager, targetPath, { kind = 'file' } = {}) {
  const platform = manager.platform ?? process.platform;
  if (platform === 'darwin') {
    const args = kind === 'directory' ? [targetPath] : ['-R', targetPath];
    return run(manager.command, args, { timeout: 10000 });
  }
  if (platform === 'win32') {
    const args = kind === 'directory' ? [targetPath] : [`/select,${targetPath}`];
    try {
      return await run(manager.command, args, { timeout: 10000 });
    } catch (error) {
      // Windows Explorer routinely exits with status 1 after opening a window.
      if (error?.code === 1 && !error.killed) return { stdout: error.stdout ?? '', stderr: error.stderr ?? '' };
      throw error;
    }
  }
  const folder = kind === 'directory' ? targetPath : path.dirname(targetPath);
  return run(manager.command, [folder], { timeout: 10000 });
}
