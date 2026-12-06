import React from 'react';
import { createRoot } from 'react-dom/client';
import { CaptureUpdateAction, newElementWith } from '@excalidraw/excalidraw';
import { loadChainBundle, saveChainBundle } from '../../src/bundle/index.js';
import { jsonHash, sha256 } from '../../src/bundle/safety.js';
import { ViewChainViewer } from '../../src/viewer/ViewChainViewer.jsx';

const output = document.querySelector('#result');
const host = document.querySelector('#root');
const sleep = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));
const assert = (condition, message) => { if (!condition) throw new Error(message); };
const errors = [];
const originalConsoleError = console.error;
console.error = (...args) => { errors.push(args.map(String).join(' ')); originalConsoleError(...args); };
window.addEventListener('error', event => errors.push(event.error?.stack || event.message));
window.addEventListener('unhandledrejection', event => errors.push(event.reason?.stack || String(event.reason)));

const originalCreateObjectURL = URL.createObjectURL.bind(URL);
const originalRevokeObjectURL = URL.revokeObjectURL.bind(URL);
const objectUrls = [];
const revoked = [];
URL.createObjectURL = blob => {
  const url = originalCreateObjectURL(blob);
  objectUrls.push({ url, blob, type: blob.type });
  return url;
};
URL.revokeObjectURL = url => { revoked.push(url); originalRevokeObjectURL(url); };
const downloads = [];
const originalAnchorClick = HTMLAnchorElement.prototype.click;
HTMLAnchorElement.prototype.click = function captureDownload() { downloads.push(this.href); };

let api = null;
let readyCount = 0;
let root;

async function until(predicate, message, timeout = 15_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await sleep(40);
  }
  throw new Error(message);
}

function camera() {
  const state = api.getAppState();
  return { scrollX: state.scrollX, scrollY: state.scrollY, zoom: state.zoom.value };
}

function semantic(kind, id, role) {
  return api.getSceneElements().find(element => {
    const mapping = element.customData?.locusMap;
    return mapping?.kind === kind && mapping.semanticId === id && mapping.role === role;
  });
}

async function waitForReady(after = readyCount) {
  await until(() => readyCount > after && api && document.querySelector('.lm-viewer-toolbar button:not(:disabled)'), 'viewer did not finish installing');
}

async function feedFileValue(file) {
  const input = document.querySelector('input[aria-label="Choose a chain file"]');
  Object.defineProperty(input, 'files', { configurable: true, value: [file] });
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

async function feedFile(contents, name = 'chain.locus-map.json') {
  await feedFileValue(new File([contents], name, { type: 'application/json' }));
}

function render(model, chain) {
  root = createRoot(host);
  root.render(<ViewChainViewer model={model} chain={chain} onReady={value => { api = value; readyCount++; }} />);
}

try {
  await document.fonts.ready;
  const [model, chain] = await Promise.all([
    fetch('/tests/fixtures/chain/model.json').then(response => response.json()),
    fetch('/tests/fixtures/chain/chain.json').then(response => response.json()),
  ]);
  // The shipped app starts without any model. Invalid input and Cancel must
  // leave its opener usable rather than synthesizing or restoring a demo.
  render();
  await until(() => document.querySelector('.lm-chain-startup button:not(:disabled)'), 'empty opener unavailable');
  assert(host.textContent.includes('Откройте сохранённую карту проекта.'), 'empty instruction missing');
  assert(!document.querySelector('.lm-view-chain'), 'empty app installed a demo');
  await feedFileValue(undefined);
  assert(!document.querySelector('.lm-view-chain'), 'cancel installed a diagram');
  await feedFile('{broken');
  await until(() => document.querySelector('[role="alert"]'), 'invalid file was not reported');
  [...document.querySelectorAll('button')].find(button => button.textContent === 'Dismiss').click();
  await until(() => !document.querySelector('[role="alert"]'), 'error did not dismiss');
  root.unmount();
  render(model, chain);
  await waitForReady(0);

  const nodeId = 'api';
  const original = semantic('node', nodeId, 'shape');
  assert(original, 'editable canonical node was not rendered');
  const saveButton = [...document.querySelectorAll('button')].find(button => button.getAttribute('aria-label') === 'Download a copy');
  assert(saveButton && !saveButton.disabled, 'Download a copy control is unavailable');

  const icon = semantic('node', nodeId, 'icon-body');
  assert(icon, 'editable canonical role glyph was not rendered');
  const refusedDownloads = downloads.length;
  api.updateScene({
    elements: api.getSceneElementsIncludingDeleted().map(element => element.id === icon.id
      ? newElementWith(element, { x: element.x + 20 })
      : element),
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
  await until(() => semantic('node', nodeId, 'icon-body')?.x === icon.x + 20, 'official editor did not apply icon-only drift');
  await sleep(100);
  saveButton.click();
  await until(() => document.querySelector('.lm-chain-file-message[role="alert"]'), 'live drift save did not show a readable error');
  assert(downloads.length === refusedDownloads, 'live drift unexpectedly created a chain-file download');
  api.updateScene({
    elements: api.getSceneElementsIncludingDeleted().map(element => element.id === icon.id
      ? newElementWith(element, { x: icon.x })
      : element),
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
  await until(() => semantic('node', nodeId, 'icon-body')?.x === icon.x, 'official editor did not restore the admitted icon position');
  const dismissButton = () => [...document.querySelectorAll('.lm-chain-file-message button')]
    .find(item => (item.getAttribute('aria-label') || item.textContent.trim()) === 'Dismiss');
  dismissButton()?.click();
  await until(() => !document.querySelector('.lm-chain-file-message[role="alert"]'), 'live drift error did not dismiss');

  const editedX = original.x + 77;
  api.updateScene({
    elements: api.getSceneElementsIncludingDeleted().map(element => {
      const mapping = element.customData?.locusMap;
      return mapping?.kind === 'node' && mapping.semanticId === nodeId
        ? newElementWith(element, { x: element.x + 77 })
        : element;
    }),
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
  await until(() => semantic('node', nodeId, 'shape')?.x === editedX, 'official editor did not apply the node move');
  await sleep(100);

  const downloadCount = downloads.length;
  saveButton.click();
  await until(() => downloads.length > downloadCount, 'save did not produce chain-file bytes');
  const savedUrl = downloads.at(-1);
  const savedBlob = objectUrls.find(entry => entry.url === savedUrl)?.blob;
  assert(savedBlob?.type === 'application/json', 'save did not produce a JSON Blob');
  const savedText = await savedBlob.text();
  const decoded = await loadChainBundle(savedText);
  const decodedNode = decoded.scenes[chain.rootViewId].elements.find(element => element.customData?.locusMap?.semanticId === nodeId && element.customData.locusMap.role === 'shape');
  assert(decodedNode?.x === editedX, 'saved bytes did not retain the official editor move');

  root.unmount();
  host.replaceChildren();
  api = null;
  const beforeFresh = readyCount;
  render(model, chain);
  await waitForReady(beforeFresh);
  const beforeOpen = readyCount;
  await feedFile(savedText);
  await waitForReady(beforeOpen);
  assert(semantic('node', nodeId, 'shape')?.x === editedX, 'fresh viewer did not install the saved node position');

  const retired = JSON.parse(savedText);
  retired.model.nodes.forEach(node => { node.technical.presentation = 'explained-v3'; });
  retired.manifest.model.sha256 = await jsonHash(retired.model);
  const beforeRetired = readyCount;
  await feedFile(JSON.stringify(retired), 'retired-v3-chain.locus-map.json');
  await until(() => document.querySelector('.lm-chain-file-message[role="alert"]'), 'retired v3 file did not show a readable error');
  assert(document.querySelector('.lm-chain-file-message').textContent.includes('explained-v3 is retired; re-author the model with explained-v4'),
    'retired v3 file did not explain the required v4 re-authoring path');
  assert(readyCount === beforeRetired, 'retired v3 file replaced the installed viewer');
  assert(document.querySelector('.lm-chain-file-path code')?.textContent === 'retired-v3-chain.locus-map.json',
    'retired v3 error did not include the target file name');
  const copyButton = document.querySelector('.lm-chain-copy-path[aria-label="Copy file path"]');
  assert(copyButton, 'retired v3 error lacked a Copy file path button');
  const clipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  const copiedTexts = [];
  let clipboardHandler = async text => { copiedTexts.push(text); };
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: {
      writeText: text => clipboardHandler(text),
    },
  });
  try {
    copyButton.click();
    await until(() => copyButton.textContent.trim() === 'Copied' && copiedTexts.at(-1) === 'retired-v3-chain.locus-map.json',
      'Copy file path did not write the filename to clipboard and confirm Copied');
    clipboardHandler = async () => { throw new Error('Clipboard blocked'); };
    copyButton.click();
    await until(() => document.querySelector('.lm-chain-copy-status[role="status"]')?.textContent === 'Select path to copy'
      && copyButton.textContent.trim() === 'Copy',
    'rejected clipboard write did not show fallback copy guidance');
    // Overlapping clicks: an older slow rejection must not overwrite a newer success.
    let rejectFirst;
    let calls = 0;
    clipboardHandler = text => {
      calls++;
      if (calls === 1) return new Promise((_, reject) => { rejectFirst = reject; });
      copiedTexts.push(text);
      return Promise.resolve();
    };
    copyButton.click();
    copyButton.click();
    await until(() => copyButton.textContent.trim() === 'Copied', 'newer Copy click did not report Copied');
    rejectFirst(new Error('Stale clipboard failure'));
    await sleep(60);
    assert(copyButton.textContent.trim() === 'Copied' && !document.querySelector('.lm-chain-copy-status'),
      'stale clipboard rejection overwrote newer Copied state');
  } finally {
    if (clipboardDescriptor) Object.defineProperty(navigator, 'clipboard', clipboardDescriptor);
    else delete navigator.clipboard;
  }
  dismissButton()?.click();
  await until(() => !document.querySelector('.lm-chain-file-message[role="alert"]'), 'retired v3 error did not dismiss');

  const picker = document.querySelector('[aria-label="Inspect a diagram item"]');
  picker.value = `node:${nodeId}`;
  picker.dispatchEvent(new Event('change', { bubbles: true }));
  await until(() => document.querySelector(`.lm-inspector[data-semantic-id="${nodeId}"]`), 'cards did not open after chain-file install');
  document.querySelector('.lm-inspector button[aria-label="Close details"]')?.click();

  const pixel = new Uint8Array(await (await fetch('/tests/fixtures/contract/assets/request-flow.png')).arrayBuffer());
  const assetModel = structuredClone(decoded.model);
  assetModel.assets = { 'harness-pixel': {
    path: 'assets/harness-pixel.png', mimeType: 'image/png', alt: 'Harness pixel',
    byteLength: pixel.length, width: 1, height: 1, contentHash: await sha256(pixel),
  } };
  assetModel.nodes[0].imageRef = 'harness-pixel';
  const assetText = await saveChainBundle({ model: assetModel, chain: decoded.chain, scenes: decoded.scenes, assets: { 'harness-pixel': pixel } });
  const beforeAsset = readyCount;
  await feedFile(assetText, 'asset-chain.locus-map.json');
  await waitForReady(beforeAsset);
  const assetUrl = objectUrls.find(entry => entry.type === 'image/png' && !revoked.includes(entry.url))?.url;
  assert(assetUrl, 'asset-bearing chain did not allocate an object URL');

  const stableCamera = camera();
  const stableX = semantic('node', nodeId, 'shape').x;
  const tampered = JSON.parse(assetText);
  const label = tampered.scenes[chain.rootViewId].elements.find(element => element.customData?.locusMap?.semanticId === nodeId && element.customData.locusMap.role === 'name');
  label.text = label.originalText = 'Tampered browser editor';
  tampered.manifest.scenes.find(entry => entry.viewId === chain.rootViewId).sha256 = await jsonHash(tampered.scenes[chain.rootViewId]);
  const beforeTamper = readyCount;
  await feedFile(JSON.stringify(tampered), 'tampered-chain.locus-map.json');
  await until(() => document.querySelector('.lm-chain-file-message[role="alert"]'), 'tampered file did not show a readable error');
  assert(readyCount === beforeTamper, 'tampered file replaced the installed viewer');
  assert(semantic('node', nodeId, 'shape')?.x === stableX, 'tampered file changed the installed scene');
  assert(JSON.stringify(camera()) === JSON.stringify(stableCamera), 'tampered file changed the installed camera');
  assert(!revoked.includes(assetUrl), 'failed open revoked the active asset lease');

  const beforeReplacement = readyCount;
  await feedFile(savedText, 'replacement-chain.locus-map.json');
  await waitForReady(beforeReplacement);
  await until(() => revoked.includes(assetUrl), 'successful replacement did not revoke the prior asset URL');
  assert(!document.querySelector('.lm-chain-file-message[role="alert"]'), 'successful replacement left the old error visible');

  const readyBeforeUnmount = readyCount;
  const pendingUrlStart = objectUrls.length;
  let releasePendingBytes;
  const pendingBytes = new Promise(resolve => { releasePendingBytes = resolve; });
  await feedFileValue({ name: 'pending-asset-chain.locus-map.json', arrayBuffer: () => pendingBytes });
  assert(typeof releasePendingBytes === 'function', 'pending chain-file read did not start');
  root.unmount();
  host.replaceChildren();
  releasePendingBytes(new TextEncoder().encode(assetText).buffer);
  await until(() => objectUrls.length > pendingUrlStart
    && objectUrls.slice(pendingUrlStart).every(entry => revoked.includes(entry.url)),
  'abandoned chain-file open leaked its staged object URL');
  await sleep(100);
  assert(readyCount === readyBeforeUnmount, 'abandoned chain-file open installed after viewer unmount');
  assert(host.childElementCount === 0, 'abandoned chain-file open repopulated the unmounted host');
  assert(errors.length === 0, `console/runtime errors: ${errors.join('\n')}`);

  output.textContent = JSON.stringify({
    ok: true,
    savedBytes: new Blob([savedText]).size,
    editSurvived: true,
    liveDriftSaveRefused: true,
    cardsOpen: true,
    rollbackPreservedSceneAndCamera: true,
    errorVisible: true,
    retiredV3MessageVisible: true,
    assetUrlRevokedOnReplacement: true,
    unfinishedOpenAbandonedOnUnmount: true,
    unfinishedOpenUrlsRevoked: true,
    consoleErrors: errors.length,
  });
} catch (error) {
  output.textContent = JSON.stringify({ ok: false, error: error.stack, consoleErrors: errors });
} finally {
  HTMLAnchorElement.prototype.click = originalAnchorClick;
  URL.createObjectURL = originalCreateObjectURL;
  URL.revokeObjectURL = originalRevokeObjectURL;
}

// Opt-in loopback receipt for native-browser verification; never product data.
if (new URLSearchParams(location.search).has('receipt')) fetch('http://127.0.0.1:4190/file', { method:'POST', headers:{'Content-Type':'application/json'}, body:output.textContent }).catch(() => {});
