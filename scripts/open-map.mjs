#!/usr/bin/env node
import { realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readWorkspaceRegistry } from './lib/project-registry.mjs';
import { startMapViewer } from './lib/map-viewer-server.mjs';
import { resumeWorkspace } from './lib/workspace-resume.mjs';

export const DEFAULT_SHUTDOWN_GRACE_MS = 1500;

export async function runOpenMap(args = process.argv.slice(2), { distDir, shutdownGraceMs = DEFAULT_SHUTDOWN_GRACE_MS } = {}) {
  let filePath;
  let topicPath;
  let libraryRoot;
  let registryRoot;
  let previousDocumentPath;
  let sourceRoot;
  let inferredSourceRoot;
  let readOnly = false;
  let port;
  let htmlPort;
  const usage = `Usage:
  node scripts/open-map.mjs --document /full/path/map.locus-map.json [--previous-document /full/path/previous.locus-map.json] [--source-root DIR] [--read-only] [--port 4181] [--html-port 4182]
  node scripts/open-map.mjs --topic /full/path/topic-dir [--source-root DIR] [--read-only] [--port 4181] [--html-port 4182]
  node scripts/open-map.mjs --library /full/path/project [--source-root DIR] [--read-only] [--port 4181] [--html-port 4182]
  node scripts/open-map.mjs --user-projects /full/path/cwd [--read-only] [--port 8181] [--html-port 8182]`;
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
    else if (option === '--topic') topicPath = value;
    else if (option === '--user-projects') registryRoot = value;
    else if (option === '--library') libraryRoot = value;
    else if (option === '--previous-document') previousDocumentPath = value;
    else if (option === '--source-root') sourceRoot = path.resolve(value);
    else if (option === '--inferred-source-root') inferredSourceRoot = path.resolve(value);
    else if (option === '--port' && /^[0-9]+$/.test(value)) port = Number(value);
    else if (option === '--html-port' && /^[0-9]+$/.test(value)) htmlPort = Number(value);
    else throw new Error(usage);
  }
  if ([filePath, topicPath, libraryRoot, registryRoot].filter(Boolean).length !== 1 || (!filePath && previousDocumentPath)
    || (sourceRoot !== undefined && inferredSourceRoot !== undefined)
    || [filePath, topicPath, libraryRoot, registryRoot, previousDocumentPath].some(value => value !== undefined && !path.isAbsolute(value))
    || (port !== undefined && (!Number.isInteger(port) || port < 0 || port > 65535))
    || (htmlPort !== undefined && (!Number.isInteger(htmlPort) || htmlPort < 0 || htmlPort > 65535))) {
    throw new Error(usage);
  }
  let viewer, registry, resumed;
  try {
    registry = registryRoot && await readWorkspaceRegistry(registryRoot);
    port ??= registry ? registry.port ?? 8181 : 0;
    const effectiveSourceRoot = sourceRoot ?? inferredSourceRoot;
    const sourceRootAuthorized = sourceRoot !== undefined;
    viewer = await startMapViewer({ filePath, topicPath, libraryRoot, registry, previousDocumentPath, sourceRoot: effectiveSourceRoot, sourceRootAuthorized, readOnly, port, htmlPort, ...(distDir ? { distDir } : {}) });
  } catch (error) {
    // Only a plain workspace launch can reuse the running server. Explicit options must be honored.
    if (error.code === 'EADDRINUSE' && registry && args.length === 2 && typeof process.getuid === 'function') {
      resumed = await resumeWorkspace(`http://127.0.0.1:${port}/`, registry).catch(() => null);
    }
    if (!resumed) {
      console.error(error.code === 'EADDRINUSE'
        ? `Port ${port} is in use. ${registryRoot ? `For your running workspace, use "locus-map view --resume http://127.0.0.1:${port}/" or open the original launch address. ` : ''}Otherwise choose another --port.`
        : error.message);
      process.exit(1);
    }
  }
  if (registry?.file) console.error(`Using project registry ${registry.file}`);
  if (registry?.unregisteredHint) {
    const { name, folder, sourceRoot: src } = registry.unregisteredHint;
    console.error(
      `Current checkout is not registered in ${registry.configPath}. Opening the first project. Add this stanza and restart the viewer, or run "locus-map view --local":\n`
      + `[[projects]]\nname = ${JSON.stringify(name)}\nfolder = ${JSON.stringify(folder)}\nsource_root = ${JSON.stringify(src)}`,
    );
  }
  if (resumed) {
    console.error(`Reusing workspace on port ${port}. Open the private address below for project tabs and file actions. Use the original launch address to save.`);
    process.stdout.write(`${resumed}\n`);
    return;
  }
  process.stdout.write(`${viewer.url}\n`);
  const rawClose = viewer.close.bind(viewer);
  const detachSignals = () => {
    process.off('SIGINT', onSignal);
    process.off('SIGTERM', onSignal);
  };
  let closePromise;
  const close = options => {
    const promise = rawClose(options);
    if (!closePromise) closePromise = promise.finally(detachSignals);
    return closePromise;
  };
  let closing = false;
  async function onSignal() {
    if (closing) {
      close({ force: true }).catch(() => {});
      return;
    }
    closing = true;
    const forceTimer = setTimeout(() => {
      close({ force: true }).catch(() => {});
    }, shutdownGraceMs);
    forceTimer.unref();
    try { await close(); process.exitCode = 0; }
    catch (error) { process.stderr.write(`${error.message}\n`); process.exitCode = 1; }
    finally { clearTimeout(forceTimer); }
  }
  process.on('SIGINT', onSignal);
  process.on('SIGTERM', onSignal);
  return { ...viewer, close };
}

function isMainModule() {
  if (!process.argv[1]) return false;
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); }
  catch { return false; }
}

if (isMainModule()) await runOpenMap();
