import assert from 'node:assert/strict';
import { chmod, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';

export const root = new URL('../../', import.meta.url).pathname;
export const has = code => error => error.diagnostics?.some(row => row.code === code);
export const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
export const result = { ok: true, mode: 'build', staticDelivery: false, layoutDiagnostics: [], viewport: { width: 1440, height: 900 }, scenes: {}, images: {}, checks: [] }; // Synthetic transport only. No renderer runs here.

export async function fakeBrowser(t, behavior) {
  const directory = await mkdtemp(resolve(tmpdir(), 'map-browser-transport-'));
  const receipt = resolve(directory, 'process.json'), executable = resolve(directory, 'browser.mjs');
  t.after(async () => {
    try { const info = JSON.parse(await readFile(receipt, 'utf8')); for (const pid of [info.pid, info.childPid]) if (alive(pid)) process.kill(pid, 'SIGKILL'); } catch {}
    await rm(directory, { recursive: true, force: true });
  });
  await writeFile(executable, `#!${process.execPath}
import { spawn } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import http from 'node:http';
const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 10000)'], { stdio: 'ignore' });
const url = new URL(process.argv.at(-1));
const endpoint = new URL('/__locus-map-build-result/' + url.searchParams.get('build'), url);
await writeFile(${JSON.stringify(receipt)}, JSON.stringify({ pid: process.pid, childPid: child.pid, url: String(url), profile: process.argv.find(value => value.startsWith('--user-data-dir=')).split('=').slice(1).join('=') }));
const payload = Buffer.from(${JSON.stringify(JSON.stringify(result))}).toString('base64');
${behavior}
setInterval(() => {}, 10000);
`);
  await chmod(executable, 0o755);
  return { executable, receipt };
}

export async function cleaned(receipt) {
  const info = JSON.parse(await readFile(receipt, 'utf8'));
  for (let attempt = 0; attempt < 40 && (alive(info.pid) || alive(info.childPid)); attempt++) await new Promise(resolve => setTimeout(resolve, 25));
  assert.equal(alive(info.pid), false, 'The owner stopped the browser');
  assert.equal(alive(info.childPid), false, 'The owner stopped the child process');
  await assert.rejects(stat(info.profile), { code: 'ENOENT' });
  await assert.rejects(fetch(info.url), 'The local server is closed');
}
