import { once } from 'node:events';
import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { readProjectRoute } from '../../src/viewer/projectNavigation.js';

const unavailable = 'Cannot resume this workspace. Open the original private launch address or restart your own viewer.';
const socketDirectory = (port, pid) => path.join(os.tmpdir(), `lm-${process.getuid()}-${pid}-${port}`);

const sameFile = (current, original) => current?.dev === original.dev && current.ino === original.ino;

async function privateSocket(directory, expected) {
  const stat = await fs.lstat(directory);
  const socket = path.join(directory, 'resume');
  if (!stat.isDirectory() || stat.uid !== process.getuid() || (stat.mode & 0o077) || Buffer.byteLength(socket) >= 104) {
    throw new Error(unavailable);
  }
  if (expected && !sameFile(stat, expected)) throw new Error(unavailable);
  return { socket, stat };
}

// Only the viewer's OS user can traverse this directory. No credentials are written to disk.
export async function serveWorkspaceResume(port, registry, workspace) {
  const directory = socketDirectory(port, process.pid);
  const parent = await fs.stat(path.dirname(directory));
  if (![0, process.getuid()].includes(parent.uid) || ((parent.mode & 0o022) && !(parent.mode & 0o1000))) {
    throw new Error(unavailable);
  }
  await fs.mkdir(directory, { mode: 0o700 });
  let binding, endpoint, staging;
  const server = net.createServer(socket => {
    socket.on('error', () => socket.destroy());
    privateSocket(directory, binding.stat).then(() => {
      socket.end(JSON.stringify({
        port, pid: process.pid, workspace, entry: registry.entry, projects: registry.list.map(item => item.id),
        configPath: registry.configPath, bindings: registry.resumeBindings,
      }));
      socket.destroySoon();
    }).catch(() => socket.destroy());
  });
  const close = async () => {
    if (server.listening) await new Promise(resolve => server.close(resolve));
    if (staging) await fs.rmdir(staging).catch(() => {});
    const current = await fs.lstat(directory).catch(() => null);
    if (!current || (binding && !sameFile(current, binding.stat))) return;
    if (endpoint) {
      const published = await fs.lstat(binding.socket).catch(() => null);
      if (published && !sameFile(published, endpoint)) return;
      if (published) await fs.unlink(binding.socket);
    }
    await fs.rmdir(directory).catch(error => {
      if (error.code !== 'ENOTEMPTY' && error.code !== 'ENOENT') throw error;
    });
  };
  try {
    binding = await privateSocket(directory);
    // Node unlinks its listen path on close, even if another file replaced it.
    // Bind privately, then publish a separate name exclusively and remove it by identity.
    staging = await fs.mkdtemp(path.join(os.tmpdir(), 'lm-bind-'));
    const temporary = path.join(staging, 'socket');
    server.listen(temporary);
    await once(server, 'listening');
    await fs.chmod(temporary, 0o600);
    endpoint = await fs.lstat(temporary);
    await privateSocket(directory, binding.stat);
    await fs.link(temporary, binding.socket);
    await fs.unlink(temporary);
    await fs.rmdir(staging);
    staging = null;
    return close;
  } catch (error) {
    await close();
    throw error;
  }
}

// A busy port may belong to an unrelated listener. Bound both discovery and IPC reads.
async function readReply(stream) {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of stream) {
    bytes += chunk.byteLength;
    if (bytes > 1024 * 1024) throw new Error(unavailable);
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

export async function resumeWorkspace(address, registry) {
  const url = URL.parse(address);
  const port = Number(url?.port || 80);
  if (!url || url.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(url.hostname)
      || !port || url.username || url.password || url.pathname !== '/' || url.hash
      || [...url.searchParams.keys()].some(key => !['project', 'map', 'view', 'node'].includes(key))) {
    throw new Error('Use the local URL from All projects, without any launch credentials.');
  }
  const selected = url.searchParams.get('project');
  const route = url.search ? readProjectRoute(url.href, selected, null, { allowMissingView: true }) : null;
  const target = new URL(`http://127.0.0.1:${port}/`);
  try {
    // The public endpoint identifies the process only. Never send the supplied URL or the private reply to it.
    const signal = AbortSignal.timeout(2000);
    const response = await fetch(new URL('/api/runtime', target), { redirect: 'error', signal });
    const runtime = await readReply(response.body);
    if (!response.ok || runtime.workspaceRecovery !== 'available' || runtime.port !== port
        || !Number.isSafeInteger(runtime.pid) || runtime.pid < 1) throw new Error(unavailable);
    const binding = await privateSocket(socketDirectory(port, runtime.pid));
    const socket = net.createConnection({ path: binding.socket, signal });
    const session = await readReply(socket);
    if (session.pid !== runtime.pid || session.port !== port || typeof session.workspace !== 'string'
        || !/^[a-f0-9]{64}$/u.test(session.workspace) || typeof session.entry !== 'string'
        || !Array.isArray(session.projects) || !session.projects.includes(selected ?? session.entry)) throw new Error(unavailable);
    let project = selected ?? session.entry;
    if (registry) {
      // A plain second launch may select another project, but must never silently switch registries.
      if (session.configPath !== registry.configPath || !isDeepStrictEqual(session.bindings, registry.resumeBindings)) {
        throw new Error(unavailable);
      }
      project = session.projects[registry.list.findIndex(item => item.id === registry.entry)];
      if (typeof project !== 'string' || !project) throw new Error(unavailable);
    }
    target.search = new URLSearchParams({ project, ...route });
    // A fragment alone would leave the shared document running in the same tab.
    // Force a fresh launch. Only the fragment carries the workspace credential.
    target.searchParams.set('resume', '1');
    target.hash = new URLSearchParams({ workspace: session.workspace });
    return target.href;
  } catch {
    throw new Error(unavailable);
  }
}
