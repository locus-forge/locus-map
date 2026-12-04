import { execFile } from 'node:child_process';
import { constants, promises as fs } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

export async function findZed() {
  for (const directory of (process.env.PATH ?? '').split(path.delimiter).filter(path.isAbsolute)) {
    const executable = path.join(directory, process.platform === 'win32' ? 'zed.exe' : 'zed');
    try {
      await fs.access(executable, constants.X_OK);
      if ((await fs.stat(executable)).isFile()) return executable;
    } catch { /* Try the next executable directory. */ }
  }
}

export function openInZed(editor, paths) {
  return run(editor, ['--', ...paths], { timeout: 10000 });
}
