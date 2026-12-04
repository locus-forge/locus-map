import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { chmod, copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runBrowserBuild } from '../../src/authoring/browserBuild.mjs';
import { resolveBrowserExecutable } from '../../src/authoring/browserExecutable.mjs';

// Excalidraw keeps a CDN fallback for its fonts. The build page policy must refuse it, so a missing
// local asset fails the build instead of quietly reaching the network. The probe records the
// policy's own violation events; a recording proxy observes every request the browser still tries
// to send to another host (loopback bypasses it by default).
const PROBE_HOST = 'esm.sh';
const probeClient = `import { settledViewport } from './viewportSettle.js';
const input = await (await fetch('/__locus-map-build-input.json')).json();
const viewport = await settledViewport(input.viewport);
const violations = [];
document.addEventListener('securitypolicyviolation', event => violations.push({ directive: event.effectiveDirective, blocked: event.blockedURI }));
const outcomes = {};
for (const [name, attempt] of [
  ['fetch', () => fetch('https://${PROBE_HOST}/locus-map-network-probe.txt')],
  ['font', () => new FontFace('LocusMapNetworkProbe', 'url(https://${PROBE_HOST}/locus-map-network-probe.woff2)').load()],
  ['image', () => new Promise((resolve, reject) => { const image = new Image(); image.onload = resolve; image.onerror = reject; image.src = 'https://${PROBE_HOST}/locus-map-network-probe.png'; })],
]) {
  try { await attempt(); outcomes[name] = 'loaded'; } catch { outcomes[name] = 'refused'; }
}
// Violation events are dispatched as separate tasks after the refused request.
await new Promise(resolve => setTimeout(resolve, 100));
const result = { ok: true, mode: 'build', staticDelivery: false, layoutDiagnostics: [], viewport,
  scenes: { probe: { outcomes, violations } }, images: {}, checks: [] };
let binary = '';
for (const byte of new TextEncoder().encode(JSON.stringify(result))) binary += String.fromCharCode(byte);
await fetch('/__locus-map-build-result/' + new URL(location.href).searchParams.get('build'), { method: 'POST', body: btoa(binary) });
`;

// Regular Chrome contacts Google services on its own (network time, component updates, sign-in),
// and the page policy does not govern that. Any other host is a request from the page. Edge's own
// service hosts have not been measured, so an enabled run with Edge may report them here.
const BROWSER_VENDOR_DOMAINS = ['google.com', 'googleapis.com', 'gstatic.com', 'gvt1.com'];
const requestHost = line => {
  const target = line.split(' ')[1] ?? '';
  return (target.startsWith('http://') ? new URL(target).hostname : target.replace(/:\d+$/, '')).toLowerCase();
};
const vendorService = host => BROWSER_VENDOR_DOMAINS.some(domain => host === domain || host.endsWith(`.${domain}`));

test('the build page refuses requests to other hosts', { skip: process.env.LOCUS_MAP_BROWSER_TESTS !== '1' ? 'Set LOCUS_MAP_BROWSER_TESTS=1 in a Chromium-capable environment.' : false, timeout: 120000 }, async t => {
  const directory = await mkdtemp(join(tmpdir(), 'map-build-page-network-'));
  const requests = [];
  // The browser may reset a refused connection; the request line is already recorded by then.
  const proxy = createServer(socket => socket.on('error', () => {}).once('data', chunk => {
    requests.push(chunk.toString('latin1').split('\r\n')[0]);
    socket.end('HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n');
  }));
  t.after(async () => {
    await new Promise(resolve => proxy.close(resolve));
    await rm(directory, { recursive: true, force: true });
  });
  await new Promise((resolve, reject) => proxy.once('error', reject).listen(0, '127.0.0.1', resolve));
  const project = join(directory, 'project');
  await mkdir(join(project, 'src/authoring'), { recursive: true });
  await writeFile(join(project, 'src/authoring/browserBuildClient.js'), probeClient);
  await copyFile(fileURLToPath(new URL('../../src/authoring/viewportSettle.js', import.meta.url)), join(project, 'src/authoring/viewportSettle.js'));
  const browser = (await resolveBrowserExecutable()).path;
  const chromium = join(directory, 'chromium-through-proxy.sh');
  await writeFile(chromium, `#!/bin/sh\nexec ${JSON.stringify(browser)} --proxy-server=http://127.0.0.1:${proxy.address().port} "$@"\n`);
  await chmod(chromium, 0o755);
  const result = await runBrowserBuild({ projectRoot: project, model: {}, chromiumPath: chromium, timeoutMs: 60000 });
  assert(!vendorService(PROBE_HOST), 'The probe host must not be filtered out as a browser service');
  const { outcomes, violations } = result.scenes.probe;
  assert.deepEqual(outcomes, { fetch: 'refused', font: 'refused', image: 'refused' });
  assert.deepEqual(violations.map(row => row.directive).sort(), ['connect-src', 'font-src', 'img-src'], JSON.stringify(violations));
  for (const row of violations) assert.equal(new URL(row.blocked).hostname, PROBE_HOST, JSON.stringify(row));
  assert.deepEqual(requests.filter(line => !vendorService(requestHost(line))), [], 'No request left the page for another host');
});
