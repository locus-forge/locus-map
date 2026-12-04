import { execFileSync, spawn } from 'node:child_process';

function descendantsOf(rootPid) {
  if (process.platform === 'win32') return [];
  let rows;
  try { rows = execFileSync('ps', ['-axo', 'pid=,ppid='], { encoding: 'utf8', timeout: 500 }); }
  catch { return []; }
  const children = new Map();
  for (const line of rows.trim().split('\n')) {
    const [pid, parent] = line.trim().split(/\s+/u).map(Number);
    if (!Number.isInteger(pid) || !Number.isInteger(parent)) continue;
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent).push(pid);
  }
  const found = [], pending = [rootPid];
  while (pending.length) {
    const next = pending.pop();
    for (const child of children.get(next) ?? []) { found.push(child); pending.push(child); }
  }
  return found;
}

function killTree(child, grouped) {
  if (!Number.isInteger(child.pid)) return;
  for (const pid of descendantsOf(child.pid).reverse()) {
    try { process.kill(pid, 'SIGKILL'); } catch {}
  }
  try {
    if (grouped) process.kill(-child.pid, 'SIGKILL');
    else child.kill('SIGKILL');
  } catch {
    try { child.kill('SIGKILL'); } catch {}
  }
}

function processError(message, fields) {
  return Object.assign(new Error(message), fields);
}

/** Execute one local tool with bounded pipes and a hard wall-clock limit.
 * `spawn(..., detached:true)` owns a POSIX process group, so an orphan that
 * retains stdout cannot keep this promise open after the deadline. */
export function execFileBounded(file, args, { input, timeoutMs, maxBuffer = 1024 * 1024, signal, ownProcessGroup = true, ...options }) {
  return new Promise((resolve, reject) => {
    const grouped = process.platform !== 'win32' && ownProcessGroup;
    const child = spawn(file, args, { ...options, detached: grouped, stdio: ['pipe', 'pipe', 'pipe'] });
    const stdout = [], stderr = [];
    let stdoutBytes = 0, stderrBytes = 0, settled = false;

    const output = chunks => Buffer.concat(chunks).toString('utf8');
    const finish = error => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      const values = { stdout: output(stdout), stderr: output(stderr) };
      if (error) reject(Object.assign(error, values));
      else resolve(values);
    };
    const stop = error => {
      killTree(child, grouped);
      child.stdout.destroy();
      child.stderr.destroy();
      child.stdin.destroy();
      finish(error);
    };
    const collect = (chunks, streamName) => chunk => {
      chunks.push(chunk);
      if (streamName === 'stdout') stdoutBytes += chunk.length;
      else stderrBytes += chunk.length;
      if (stdoutBytes > maxBuffer || stderrBytes > maxBuffer) stop(processError(`Child process ${streamName} exceeded ${maxBuffer} bytes.`, { code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' }));
    };

    child.stdout.on('data', collect(stdout, 'stdout'));
    child.stderr.on('data', collect(stderr, 'stderr'));
    child.on('error', error => { killTree(child, grouped); finish(error); });
    child.on('close', (code, signal) => {
      // An early parent exit does not hand its remaining descendants over to other owners.
      killTree(child, grouped);
      if (code === 0) finish();
      else finish(processError(`Command failed with exit code ${String(code)}${signal ? ` and signal ${signal}` : ''}.`, { code, signal }));
    });
    child.stdin.on('error', () => {});
    if (input === undefined) child.stdin.end();
    else child.stdin.end(input);

    const timer = setTimeout(() => stop(processError(`Child process exceeded ${timeoutMs} ms.`, { timedOut: true, signal: 'SIGKILL' })), timeoutMs);
    const abort = () => stop(processError('Child process cancelled by its owner.', { code: 'ABORT_ERR', signal: 'SIGKILL' }));
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) abort();
  });
}
