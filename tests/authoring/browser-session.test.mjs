import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { runBrowserUntilResult } from '../../src/authoring/browserSession.mjs';

async function browser(t, body = 'setInterval(() => {}, 1000);') {
  const directory = await mkdtemp(join(tmpdir(), 'browser-session-test-'));
  t.after(() => rm(directory, {recursive:true, force:true}));
  const executable = join(directory, 'browser'), receipt = join(directory, 'receipt.json');
  await writeFile(executable, `#!${process.execPath}\nrequire('node:fs').writeFileSync(${JSON.stringify(receipt)}, JSON.stringify({pid:process.pid,args:process.argv.slice(2)}));\n${body}\n`, {mode:0o700});
  return {executable, receipt, options:{executable, profile:directory, viewport:{width:1600,height:1000},
    timeoutMs:10000, maxBuffer:1024, url:'http://127.0.0.1:1234/test.html'}};
}
// Starting a fresh Node process can take over a second while the full suite runs in parallel.
// Wait by wall clock, well inside the session timeout, instead of a fixed poll count.
async function started(receipt, waitMs = 5000) {
  const deadline = Date.now() + waitMs;
  for (;;) {
    try { return JSON.parse(await readFile(receipt, 'utf8')); } catch {}
    if (Date.now() >= deadline) throw new Error('Browser did not start.');
    await new Promise(resolve => setTimeout(resolve, 5));
  }
}
async function stopped(pid) {
  for (let i = 0; i < 200; i++) {
    try { process.kill(pid, 0); } catch (error) { assert.equal(error.code, 'ESRCH'); return; }
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  assert.fail('Browser survived cleanup.');
}

test('browser session waits for the explicit asynchronous result and cleans up Chromium', async t => {
  const {receipt, options} = await browser(t);
  let accept;
  const completed = new Promise(resolve => {accept = resolve;});
  let settled = false;
  const running = runBrowserUntilResult({...options, completed}).finally(() => {settled = true;});
  const info = await started(receipt);
  assert.equal(settled, false);
  assert.ok(info.args.includes('--remote-debugging-port=0'));
  assert.ok(info.args.includes('--remote-debugging-address=127.0.0.1'));
  assert.ok(info.args.includes('--window-size=1600,1000'));
  assert.ok(info.args.includes('--screen-info={1600x1000}'));
  assert.ok(info.args.includes('--start-fullscreen'));
  assert.ok(info.args.includes('--use-mock-keychain'));
  assert.ok(info.args.includes('--password-store=basic'));
  assert.ok(!info.args.includes('--dump-dom'));
  const expected = {ok:true, saveReload:true};
  accept(expected);
  assert.deepEqual(await running, expected);
  await stopped(info.pid);
});
test('browser session bounds pending pages by wall clock', async t => {
  const {receipt, options} = await browser(t);
  await assert.rejects(runBrowserUntilResult({...options, timeoutMs:4000, completed:new Promise(() => {})}),
    error => error.diagnostics[0].code === 'BROWSER_TIMEOUT');
  await stopped((await started(receipt)).pid);
});
test('browser session reports early exit with process diagnostics', async t => {
  const {options} = await browser(t, "process.stderr.write('early browser exit'); process.exit(0);");
  await assert.rejects(runBrowserUntilResult({...options, completed:new Promise(() => {})}), error => {
    assert.equal(error.diagnostics[0].code, 'BROWSER_EARLY_EXIT');
    assert.match(error.message, /early browser exit/);
    return true;
  });
});
test('browser session preserves result rejection and stops Chromium', async t => {
  const {receipt, options} = await browser(t);
  let refuse;
  const completed = new Promise((resolve, reject) => {refuse = reject;});
  const running = runBrowserUntilResult({...options, completed});
  const info = await started(receipt), failure = new Error('Malformed page result');
  refuse(failure);
  await assert.rejects(running, error => error === failure);
  await stopped(info.pid);
});
