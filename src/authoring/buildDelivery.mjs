import { access, lstat, mkdir, mkdtemp, readdir, rename, rm, rmdir } from 'node:fs/promises';
import { basename, dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { MapAuthoringError } from './mapAuthoring.js';
import { requireLayoutDiagnostics, requireViewSet } from '../../scripts/traceability/built-scene.mjs';

const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export async function pathExists(path) {
  try { await lstat(path); return true; }
  catch (error) { if (error.code === 'ENOENT') return false; throw error; }
}

export function containsPath(parent, child) {
  const path = relative(parent, child);
  return path === '' || (!path.startsWith(`..${sep}`) && path !== '..' && !isAbsolute(path));
}

/** Validate the output boundary before any staging or browser effects. */
export async function prepareOutput(outputDir, inputPaths) {
  const out = resolve(outputDir);
  if (await pathExists(out)) throw new MapAuthoringError([{
    code: 'OUTPUT_EXISTS', path: '/outDir', message: 'Build output must be a new dedicated directory.',
  }]);
  for (const input of inputPaths.map(path => resolve(path))) if (containsPath(out, input)) throw new MapAuthoringError([{
    code: 'OUTPUT_OVERLAPS_INPUT', path: '/outDir',
    message: 'The new output directory cannot contain a source, author, research packet, source binding, contract input, or previous document.',
  }]);
  await access(dirname(out));
  return out;
}

export async function createOutputStage(out) {
  return mkdtemp(resolve(dirname(out), `.${basename(out)}.staging-`));
}

/** Publish into a directory whose identity remains owned by this operation. */
export async function publishOutput(stage, out, { last, prepareCommit } = {}) {
  try { await mkdir(out, { mode: 0o700 }); }
  catch (error) {
    if (error.code === 'EEXIST') throw new MapAuthoringError([{
      code: 'OUTPUT_EXISTS', path: '/outDir',
      message: 'Another owner created the result directory during the build; it has been preserved.',
    }]);
    throw error;
  }
  const owner = await lstat(out);
  const stillOwned = async () => {
    try {
      const current = await lstat(out);
      return current.isDirectory() && current.dev === owner.dev && current.ino === owner.ino;
    } catch (error) {
      if (error.code === 'ENOENT') return false;
      throw error;
    }
  };
  const requireOwnership = async () => {
    if (!await stillOwned()) throw new MapAuthoringError([{
      code: 'OUTPUT_OWNERSHIP_CHANGED', path: '/outDir',
      message: 'Ownership of the result directory changed; the foreign directory has been preserved.',
    }]);
  };
  try {
    const names = await readdir(stage);
    const ordered = last && names.includes(last) ? [...names.filter(name => name !== last), last] : names;
    for (const name of ordered) {
      await requireOwnership();
      await rename(resolve(stage, name), resolve(out, name));
    }
    await rmdir(stage);
    const commit = await prepareCommit?.();
    await requireOwnership();
    await commit?.();
  } catch (error) {
    if (await stillOwned()) await rm(out, { recursive: true, force: true });
    throw error;
  }
}

/** Validate the closed official-build response shared by both public build routes. */
export function admitBuiltDelivery(browser, viewIds, { staticDelivery = false, pngFrame } = {}) {
  if (!browser?.ok || browser.mode !== 'build' || browser.staticDelivery !== staticDelivery
      || (pngFrame && (staticDelivery || !['scene', 'exact', 'slide'].includes(pngFrame)))
      || !viewIds.every(id => browser.scenes?.[id] && typeof browser.images?.[id] === 'string'
        && (!staticDelivery || browser.exportScenes?.[id]))) throw new MapAuthoringError([{
    code: 'BROWSER_OUTPUT_INCOMPLETE', path: '/browser',
    message: 'Official browser output must include the requested source/export scenes and one PNG for every view.',
  }]);
  requireViewSet(browser.scenes, viewIds, '/browser/scenes');
  requireViewSet(browser.images, viewIds, '/browser/images');
  if (staticDelivery) requireViewSet(browser.exportScenes, viewIds, '/browser/exportScenes');
  if (pngFrame) requireViewSet(browser.diagramMeasurements, viewIds, '/browser/diagramMeasurements');
  requireLayoutDiagnostics(browser.layoutDiagnostics, viewIds);
  if (!Array.isArray(browser.checks) || browser.checks.length !== viewIds.length
      || new Set(browser.checks.map(row => row.viewId)).size !== viewIds.length
      || browser.checks.some(row => !viewIds.includes(row.viewId))) throw new MapAuthoringError([{
    code: 'BROWSER_PROOF_INCOMPLETE', path: '/browser/checks',
    message: 'Checks must name every declared view exactly once.',
  }]);
  const decodeImages = images => Object.fromEntries(viewIds.map(id => [id, Buffer.from(images[id], 'base64')]));
  const imageBuffers = decodeImages(browser.images);
  const matchesPng = (bytes, size) => bytes.length === size && bytes.subarray(0, pngSignature.length).equals(pngSignature);
  const hasTestDouble = browser.checks.some(check => check.testDouble === true);
  const explicitTestDouble = browser.checks.length === viewIds.length && browser.checks.every(check => check.testDouble === true);
  const reportedOfficial = !hasTestDouble && viewIds.every(id => {
    const check = browser.checks.find(item => item.viewId === id), bytes = imageBuffers[id];
    if (pngFrame) {
      const png = browser.diagramMeasurements[id]?.png;
      if (check?.pngFrame !== pngFrame || !png || bytes.length < 24
          || bytes.readUInt32BE(8) !== 13 || bytes.toString('latin1', 12, 16) !== 'IHDR'
          || bytes.readUInt32BE(16) !== png.width || bytes.readUInt32BE(20) !== png.height
          || !Number.isFinite(png.scale) || png.scale <= 0
          || (pngFrame === 'exact' && png.scale !== 1) || (pngFrame === 'scene' && png.scale > 1)) return false;
    }
    return check?.officialScene === true && check?.officialRestore === true && matchesPng(bytes, check.pngBytes)
      && (!staticDelivery || check.officialStaticDelivery === true);
  });
  if (!reportedOfficial && !explicitTestDouble) throw new MapAuthoringError([{
    code: 'BROWSER_PROOF_INCOMPLETE', path: '/browser/checks',
    message: 'Browser evidence must be complete official scene/restore/PNG proof or an explicitly labelled test double.',
  }]);
  return { imageBuffers, reportedOfficial, explicitTestDouble };
}

export function admitRestoredDelivery(restored, viewIds, viewport, { explicitTestDouble = false } = {}) {
  requireViewSet(restored.scenes, viewIds, '/browser/restoredScenes');
  if (!restored.ok || (!explicitTestDouble && restored.mode !== 'restore')
      || restored.viewport?.width !== viewport.width || restored.viewport?.height !== viewport.height
      || !Array.isArray(restored.checks) || restored.checks.length !== viewIds.length
      || new Set(restored.checks.map(row => row.viewId)).size !== viewIds.length
      || restored.checks.some(row => !viewIds.includes(row.viewId)
        || (!explicitTestDouble && row.officialRestore !== true))) throw new MapAuthoringError([{
    code: 'BROWSER_RESTORE_PROOF', path: '/browser/restore',
    message: 'Readback restore must cover every view at the admitted viewport.',
  }]);
  return restored;
}
