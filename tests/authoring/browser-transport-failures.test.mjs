import test from 'node:test';
import assert from 'node:assert/strict';
import { runBrowserBuild } from '../../src/authoring/browserBuild.mjs';
import { root, has, fakeBrowser, cleaned } from '../helpers/fake-browser-transport.mjs';

for (const [name, behavior, code] of [
  ['page error', "await fetch(endpoint, { method: 'POST', body: Buffer.from(JSON.stringify({ok:false,message:'Failure',code:'PAGE_FAILURE',diagnostics:[]})).toString('base64') });", 'PAGE_FAILURE'],
  ['unknown response shape', "await fetch(endpoint, { method: 'POST', body: 'not-base64-result' });", 'BROWSER_RESULT_SHAPE'],
  ['wrong identity', "endpoint.pathname += '-foreign'; await fetch(endpoint, { method: 'POST', body: payload });", 'BROWSER_TIMEOUT'],
  ['truncated body', "const request = http.request(endpoint, {method:'POST', headers:{'Content-Length':10000}}); request.on('error',()=>{}); request.write('partial');", 'BROWSER_TIMEOUT'],
  ['oversized response', "const request = http.request(endpoint, {method:'POST', headers:{'Content-Length':67108865}}); request.on('error',()=>{}); request.write('partial');", 'BROWSER_RESULT_LIMIT'],
  ['worker terminated early', "process.kill(process.ppid, 'SIGKILL');", 'BROWSER_BUILD_FAILED'],
  ['wrong window', "await fetch(endpoint, {method:'POST',body:Buffer.from(JSON.stringify({...JSON.parse(Buffer.from(payload,'base64').toString()),viewport:{width:800,height:600}})).toString('base64')});", 'BROWSER_VIEWPORT_MISMATCH'],
  ['early exit', "process.exit(0);", 'BROWSER_EARLY_EXIT'],
]) test(`waiting rejects ${name} and cleans up the processes`, async t => {
  const x = await fakeBrowser(t, behavior);
  const timeoutMs = code === 'BROWSER_TIMEOUT' ? 8000 : 15000;
  await assert.rejects(runBrowserBuild({ projectRoot: root, model: {}, chromiumPath: x.executable, timeoutMs }), error => {
    assert(has(code)(error), error.message);
    if (['PAGE_FAILURE', 'BROWSER_RESULT_SHAPE', 'BROWSER_RESULT_LIMIT', 'BROWSER_VIEWPORT_MISMATCH'].includes(code)) assert(!error.message.includes('role=chromium'));
    return true;
  });
  await cleaned(x.receipt);
});
