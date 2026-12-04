import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';

const dist = new URL('../dist/', import.meta.url);
const assets = new URL('assets/', dist);
const assetNames = await readdir(assets);
const javascriptNames = assetNames.filter(name => name.endsWith('.js'));
const chunks = await Promise.all(javascriptNames.map(async name => ({
  name,
  source: await readFile(new URL(name, assets), 'utf8'),
})));

const wasmPath = 'layout-runtime/libavoid.wasm';
const bytes = await readFile(new URL(wasmPath, dist));
assert.deepEqual([...bytes.subarray(0, 4)], [0, 97, 115, 109], `${wasmPath} is not a WebAssembly binary`);
await WebAssembly.compile(bytes);

const html = await readFile(new URL('index.html', dist), 'utf8');
const entryName = html.match(/src="\/assets\/([^"?]+\.js)"/)?.[1];
assert.ok(entryName, 'Could not resolve the application entry chunk from dist/index.html');
const entry = await readFile(new URL(entryName, assets), 'utf8');
assert.ok(chunks.some(({ source }) => source.includes('layout-runtime/libavoid.wasm')),
  'The browser build must refer to the prepared deployment asset');
assert.ok(chunks.some(({ source }) => source.includes('createObjectURL') && source.includes('WebAssembly.compile')),
  'The browser runtime must validate the fetched bytes before calling the engine');
assert.ok(!entry.includes('wasm-instantiate'), 'The main entry must not eagerly contain the libavoid runtime');
assert.ok(chunks.every(({ source }) => !/node:(?:fs|path|module)|__vite-browser-external/.test(source)),
  'Layout browser imports must not pull in Node-only preparation or runtime code');

const shippedLicenses = [
  ['licenses/locus-draw-MIT.txt', 'MIT License'],
  ['licenses/libavoid-js-LGPL-2.1.txt', 'GNU LESSER GENERAL PUBLIC LICENSE'],
  ['licenses/wasm-graphviz-Apache-2.0.txt', 'Apache License'],
  ['licenses/commonmark-BSD-2-Clause.txt', 'John MacFarlane'],
  ['licenses/entities-BSD-2-Clause.txt', 'Felix Böhm'],
  ['licenses/markdown-reading-notices.txt', 'markdown-it'],
  ['licenses/mdurl-MIT.txt', 'Permission is hereby granted'],
  ['layout-runtime/libavoid-js-LICENSE.txt', 'GNU LESSER GENERAL PUBLIC LICENSE'],
  ['layout-runtime/wasm-graphviz-LICENSE.txt', 'Apache License'],
];
for (const [path, heading] of shippedLicenses) {
  const source = await readFile(new URL(path, dist), 'utf8');
  assert.match(source, new RegExp(heading), `Missing expected licence text in dist/${path}`);
}

const unusedEmittedWasm = assetNames.filter(name => name.endsWith('.wasm'));
console.log(`Verified prepared layout WASM (${bytes.length} bytes), browser-safe lazy chunks and ${shippedLicenses.length} licence texts; ${unusedEmittedWasm.length} upstream emitted WASM asset(s) retained`);
