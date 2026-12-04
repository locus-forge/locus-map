/** Test-only hold between opening a state file and completing its write in the real worker. */
import fs from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';

const config = JSON.parse(process.argv[3]);
const state = await fs.readFile(config.recordPath + '.hold-state', 'utf8');
const originalWrite = fs.writeFile, originalOpen = fs.open;
process.once('SIGTERM', () => { void fs.mkdir(config.recordPath + '.signal-seen'); });
let held = false;
async function controlled(data, truncate, write) {
  let value;
  try { value = JSON.parse(String(data)); } catch {}
  if (held || value?.runId !== config.runId || value?.callId !== config.callId || value.state !== state)
    return write(false);
  held = true;
  await truncate();
  await fs.mkdir(config.recordPath + '.held');
  const deadline = Date.now() + 5000;
  for (;;) {
    try { await fs.access(config.recordPath + '.release'); break; }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (Date.now() >= deadline) throw new Error('Controlled reader publication was not released.');
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  const result = await write(true);
  await fs.mkdir(config.recordPath + '.complete');
  return result;
}
fs.writeFile = (path, data, options) => controlled(data,
  () => originalWrite(path, '', options),
  truncated => originalWrite(path, data, truncated ? { ...options, flag: 'w' } : options));
fs.open = async (...args) => {
  const file = await originalOpen(...args), write = file.writeFile.bind(file);
  file.writeFile = (data, options) => controlled(data, () => file.truncate(0), () => write(data, options));
  return file;
};
syncBuiltinESMExports();
