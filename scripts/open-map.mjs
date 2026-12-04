#!/usr/bin/env node
import path from 'node:path';
import { readWorkspaceRegistry } from './lib/project-registry.mjs';
import { startMapViewer } from './lib/map-viewer-server.mjs';

const args = process.argv.slice(2);
let filePath;
let projectPath;
let libraryRoot;
let registryRoot;
let previousDocumentPath;
let sourceRoot;
let readOnly = false;
let port;
const usage = `Usage:
  node scripts/open-map.mjs --document /full/path/map.locus-map.json [--previous-document /full/path/previous.locus-map.json] [--source-root DIR] [--read-only] [--port 4181]
  node scripts/open-map.mjs --project /full/path/project.json [--source-root DIR] [--read-only] [--port 4181]
  node scripts/open-map.mjs --library /full/path/project [--source-root DIR] [--read-only] [--port 4181]`;
const seen = new Set();
for (let index = 0; index < args.length; index++) {
  const option = args[index];
  if (seen.has(option)) throw new Error(usage);
  seen.add(option);
  if (option === '--local' && libraryRoot) continue;
  if (option === '--read-only') { readOnly = true; continue; }
  const value = args[++index];
  if (!value || value.startsWith('--')) throw new Error(usage);
  if (option === '--document') filePath = value;
  else if (option === '--project') projectPath = value;
  else if (option === '--user-projects') registryRoot = value;
  else if (option === '--library') libraryRoot = value;
  else if (option === '--previous-document') previousDocumentPath = value;
  else if (option === '--source-root') sourceRoot = path.resolve(value);
  else if (option === '--port' && /^[0-9]+$/.test(value)) port = Number(value);
  else throw new Error(usage);
}
if ([filePath, projectPath, libraryRoot, registryRoot].filter(Boolean).length !== 1 || (!filePath && previousDocumentPath)
  || [filePath, projectPath, libraryRoot, registryRoot, previousDocumentPath].some(value => value !== undefined && !path.isAbsolute(value))
  || (port !== undefined && (!Number.isInteger(port) || port < 0 || port > 65535))) {
  throw new Error(usage);
}
let viewer;
try {
  const registry = registryRoot && await readWorkspaceRegistry(registryRoot);
  port ??= registry ? registry.port ?? 8181 : 0;
  viewer = await startMapViewer({ filePath, projectPath, libraryRoot, registry, previousDocumentPath, sourceRoot, readOnly, port });
  if (registry?.file) console.error(`Using project registry ${registry.file}`);
} catch (error) {
  console.error(error.code === 'EADDRINUSE' ? `Port ${port} is in use. Reuse your running viewer or choose another --port.` : error.message);
  process.exit(1);
}
process.stdout.write(`${viewer.url}\n`);
let closing = false;
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, async () => {
  if (closing) return;
  closing = true;
  try { await viewer.close(); process.exitCode = 0; }
  catch (error) { process.stderr.write(`${error.message}\n`); process.exitCode = 1; }
});
