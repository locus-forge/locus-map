import os from 'node:os';
import path from 'node:path';
import { isPortablePath } from '../../src/contract/safety.js';

const fileKeys = ['source', 'author', 'research', 'source-bindings', 'citation-bindings', 'details-files', 'previous-document'];
const switches = ['single-diagram', 'overview', 'multi-screen', 'single-screen', 'reading-png'];
const scalarKeys = ['style', 'handwritten-card-fill', 'timeout-ms'];
const sourceOnlyKeys = ['overview', 'single-screen', 'multi-screen', 'reading-png', 'citation-bindings', 'details-files', 'source-root'];
const authorOnlyKeys = ['research', 'source-bindings', 'previous-document', 'single-diagram'];
const keys = new Set([...fileKeys, ...switches, ...scalarKeys, 'source-root']);

function isConsistentRecipe(recipe) {
  if (Boolean(recipe.source) === Boolean(recipe.author)) return false;
  if (recipe.author && !(recipe.research && recipe['source-bindings'])) return false;
  if (recipe['single-screen'] && (recipe['multi-screen'] || recipe['reading-png'])) return false;
  if (recipe.overview && (recipe['single-screen'] || recipe['multi-screen'])) return false;
  if (recipe.source && authorOnlyKeys.some(key => Object.hasOwn(recipe, key))) return false;
  if (recipe.author && sourceOnlyKeys.some(key => Object.hasOwn(recipe, key))) return false;
  return true;
}

// Reconstruct a printable invocation only from the supported public CLI options.
export function recordedInvocation(values, repository, inputs, documentPath) {
  const recipe = {};
  for (const key of fileKeys) {
    if (values[key] === undefined) continue;
    const file = path.resolve(values[key]);
    if (key === 'previous-document' && file === documentPath) { recipe[key] = true; continue; }
    const relative = path.relative(repository, file).split(path.sep).join('/');
    if (!inputs.includes(relative)) throw new Error('Declare all explicit build inputs in the mapSources entry.');
    recipe[key] = relative;
  }
  for (const key of switches) if (values[key]) recipe[key] = true;
  for (const key of scalarKeys) if (values[key] !== undefined) recipe[key] = String(values[key]);
  if (values['source-root'] !== undefined) {
    if (path.resolve(values['source-root']) !== repository) return null;
    recipe['source-root'] = true;
  }
  if (!isConsistentRecipe(recipe)) throw new Error('Invalid build invocation options for the recorded recipe.');
  // Per-run executable overrides are intentionally absent from local records.
  return values.chromium === undefined ? recipe : null;
}

const shellArg = value => /^[a-zA-Z0-9_./:=-]+$/.test(value) ? value : "'" + value.replaceAll("'", "'\"'\"'") + "'";

export function rebuildCommand({ recipe, inputs, document }, repository, documentPath, out, registryFile, workingDirectory) {
  if (!recipe || typeof recipe !== 'object' || Array.isArray(recipe) || Object.keys(recipe).some(key => !keys.has(key))
    || !isConsistentRecipe(recipe)) return null;
  const args = [];
  for (const [key, value] of Object.entries(recipe)) {
    if (key === 'source-root') {
      if (value !== true || workingDirectory !== repository) return null;
      args.push('--source-root=.');
      continue;
    }
    if (switches.includes(key)) {
      if (value !== true) return null;
      args.push('--' + key);
      continue;
    }
    let argument = value;
    if (fileKeys.includes(key)) {
      if (key === 'previous-document' && value === true) argument = documentPath;
      else {
        if (!isPortablePath(value) || !inputs.includes(value)) return null;
        argument = path.relative(workingDirectory, path.join(repository, value));
      }
    } else if (typeof value !== 'string' || !/^[a-zA-Z0-9-]{1,32}$/.test(value)) return null;
    args.push('--' + key + '=' + argument);
  }
  args.push('--out-dir=' + out, '--record-for=' + document);
  const defaultRegistry = path.join(os.homedir(), '.locus-map', 'projects.toml');
  const envPrefix = registryFile && path.resolve(registryFile) !== path.resolve(defaultRegistry)
    ? 'LOCUS_MAP_PROJECTS_FILE=' + shellArg(registryFile) + ' ' : '';
  return 'cd ' + shellArg(workingDirectory) + ' && ' + envPrefix + 'locus-map build ' + args.map(shellArg).join(' ');
}
