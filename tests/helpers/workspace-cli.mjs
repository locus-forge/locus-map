import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../../scripts/locus-map.mjs', import.meta.url));

export async function launchWorkspace({ cwd, home, args = ['--port', '0'], override }) {
  const child = spawn(process.execPath, [cli, 'view', ...args], { cwd, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, HOME: home, LOCUS_MAP_PROJECTS_FILE: override ?? '' } });
  const exited = once(child, 'exit');
  let stderr = '';
  child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
  let stdout = '';
  const address = new Promise(resolve => child.stdout.setEncoding('utf8').on('data', chunk => {
    stdout += chunk;
    if (stdout.includes('\n')) resolve(new URL(stdout.trim()));
  }));
  const close = async () => {
    if (child.exitCode !== null || child.signalCode) return;
    child.kill('SIGTERM');
    await exited;
  };
  const timeout = AbortSignal.timeout(15000);
  try {
    const url = await Promise.race([
      address, exited.then(([code]) => { throw new Error(`Viewer exited (${code}): ${stderr}`); }),
      new Promise((_, reject) => timeout.addEventListener('abort', () => reject(new Error('Viewer startup timed out.')), { once: true })),
    ]);
    return { url, stderr, close };
  } catch (error) { await close(); throw error; }
}
