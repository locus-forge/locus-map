import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { parse as parseToml } from 'smol-toml';
import { DocumentError, openStableDocumentFile } from '../../src/bundle/stableDocumentFile.mjs';
import { isPortablePath } from '../../src/contract/safety.js';
import { INSPECTOR_MODES, isDisallowedMarkdownSegment, legacyKeysToInspectorMode } from '../../src/authoring/inspectorPolicy.js';
import { directoryIdentity } from './library-directory.mjs';

export const SETTINGS_SCHEMA_VERSION = 1;
export const SETTINGS_FILE_NAME = 'settings.toml';
export const DEFAULT_INSPECTOR_SETTINGS = Object.freeze({
  mode: 'either',
  markdown_dir: 'materials',
});

const ALLOWED_ROOT_KEYS = new Set(['version', 'inspector']);
const ALLOWED_INSPECTOR_KEYS = new Set(['mode', 'markdown_dir', 'allow_note', 'markdown']);
const ALLOWED_INSPECTOR_MODES = new Set(INSPECTOR_MODES);
const ALLOWED_LEGACY_MARKDOWN_MODES = new Set(['optional', 'required', 'dedicated']);
const DARWIN_SYSTEM_LINKS = new Set(['/var', '/tmp', '/etc']);
const MAX_SETTINGS_BYTES = 65_536;
const MAX_MARKDOWN_DIR_LENGTH = 128;
const MAX_MARKDOWN_DIR_DEPTH = 6;
const MAX_ANCESTOR_DEPTH = 32;

const SETTINGS_HELP = `Usage:
  locus-map settings [--dir DIR] [--json]

Inspect effective Inspector description settings across personal
(~/.locus-map/settings.toml) and library (<library>/settings.toml) tiers.
Read-only: never creates or modifies files.`;

function invalidSettings(message, filePath) {
  const prefix = filePath ? `${filePath}: ` : '';
  return new DocumentError('INVALID_SETTINGS', `${prefix}${message}`);
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function validateMarkdownDir(value, filePath) {
  if (typeof value !== 'string') {
    throw invalidSettings('inspector.markdown_dir must be a string.', filePath);
  }
  if (!value || value.length > MAX_MARKDOWN_DIR_LENGTH) {
    throw invalidSettings(`inspector.markdown_dir must be 1-${MAX_MARKDOWN_DIR_LENGTH} characters.`, filePath);
  }
  if (value === '.') return '.';
  if (value.startsWith('/') || value.endsWith('/') || value.includes('\\') || value.includes('\0') || value.includes('//')) {
    throw invalidSettings(`inspector.markdown_dir "${value}" must be "." or a clean topic-relative folder path.`, filePath);
  }
  const segments = value.split('/');
  if (segments.length > MAX_MARKDOWN_DIR_DEPTH) {
    throw invalidSettings(`inspector.markdown_dir "${value}" exceeds max depth ${MAX_MARKDOWN_DIR_DEPTH}.`, filePath);
  }
  if (segments.some(segment => !segment || segment.startsWith('.'))) {
    throw invalidSettings(`inspector.markdown_dir "${value}" must not contain empty or dot-prefixed segments.`, filePath);
  }
  const disallowed = segments.find(isDisallowedMarkdownSegment);
  if (disallowed) {
    throw invalidSettings(`inspector.markdown_dir "${value}" cannot use reserved lifecycle folder "${disallowed}".`, filePath);
  }
  if (!isPortablePath(value)) {
    throw invalidSettings(`inspector.markdown_dir "${value}" is not a portable path.`, filePath);
  }
  return value;
}

/**
 * Parse and strictly validate a standalone Locus Map `settings.toml` file.
 * Preserves only explicitly configured keys so per-key tier merging works cleanly.
 */
export function parseMapSettings(text, { filePath = SETTINGS_FILE_NAME } = {}) {
  if (typeof text !== 'string') {
    throw invalidSettings('Settings content must be text.', filePath);
  }
  let parsed;
  try {
    parsed = parseToml(text);
  } catch (error) {
    throw invalidSettings(`Invalid TOML syntax (${error.message}).`, filePath);
  }
  if (!isPlainObject(parsed)) {
    throw invalidSettings('Expected a TOML table at document root.', filePath);
  }
  for (const key of Object.keys(parsed)) {
    if (!ALLOWED_ROOT_KEYS.has(key)) {
      throw invalidSettings(`Unknown root key "${key}". Allowed keys: version, inspector.`, filePath);
    }
  }
  let version = SETTINGS_SCHEMA_VERSION;
  if (Object.hasOwn(parsed, 'version')) {
    if (typeof parsed.version !== 'number' || !Number.isInteger(parsed.version) || parsed.version !== SETTINGS_SCHEMA_VERSION) {
      throw invalidSettings(`Unsupported version ${JSON.stringify(parsed.version)}. Expected integer ${SETTINGS_SCHEMA_VERSION}.`, filePath);
    }
    version = parsed.version;
  }

  const inspector = {};
  if (Object.hasOwn(parsed, 'inspector')) {
    if (!isPlainObject(parsed.inspector)) {
      throw invalidSettings('Table [inspector] must be a TOML table.', filePath);
    }
    for (const key of Object.keys(parsed.inspector)) {
      if (!ALLOWED_INSPECTOR_KEYS.has(key)) {
        throw invalidSettings(`Unknown key "inspector.${key}". Allowed keys: mode, markdown_dir (or deprecated aliases allow_note, markdown).`, filePath);
      }
    }
    if (Object.hasOwn(parsed.inspector, 'mode')) {
      const mode = parsed.inspector.mode;
      if (typeof mode !== 'string' || !ALLOWED_INSPECTOR_MODES.has(mode)) {
        throw invalidSettings(`inspector.mode must be one of: ${[...ALLOWED_INSPECTOR_MODES].join(', ')}.`, filePath);
      }
      inspector.mode = mode;
    }
    if (Object.hasOwn(parsed.inspector, 'allow_note')) {
      if (typeof parsed.inspector.allow_note !== 'boolean') {
        throw invalidSettings('inspector.allow_note must be a boolean (true or false).', filePath);
      }
      inspector.allow_note = parsed.inspector.allow_note;
    }
    if (Object.hasOwn(parsed.inspector, 'markdown')) {
      const mode = parsed.inspector.markdown;
      if (typeof mode !== 'string' || !ALLOWED_LEGACY_MARKDOWN_MODES.has(mode)) {
        throw invalidSettings(`inspector.markdown must be one of: ${[...ALLOWED_LEGACY_MARKDOWN_MODES].join(', ')}.`, filePath);
      }
      inspector.markdown = mode;
    }
    if (Object.hasOwn(inspector, 'mode') && (Object.hasOwn(inspector, 'allow_note') || Object.hasOwn(inspector, 'markdown'))) {
      throw invalidSettings('Cannot combine inspector.mode with deprecated inspector.allow_note or inspector.markdown in the same settings.toml.', filePath);
    }
    if (Object.hasOwn(parsed.inspector, 'markdown_dir')) {
      inspector.markdown_dir = validateMarkdownDir(parsed.inspector.markdown_dir, filePath);
    }
  }
  return { version, inspector };
}

async function assertNoSymlinkAncestors(dirPath, { label = 'Directory', allowMissing = false } = {}) {
  const abs = path.resolve(dirPath);
  let targetStat;
  try {
    targetStat = await fs.lstat(abs);
  } catch (error) {
    if (error.code === 'ENOENT' && allowMissing) return { exists: false };
    if (error.code === 'ENOENT') throw invalidSettings(`${label} "${abs}" does not exist.`);
    throw invalidSettings(`Cannot inspect ${label.toLowerCase()} "${abs}" (${error.message}).`);
  }
  if (targetStat.isSymbolicLink() || !targetStat.isDirectory()) {
    throw invalidSettings(`${label} "${abs}" must be a regular directory without symbolic links.`);
  }
  for (let current = path.dirname(abs); ; current = path.dirname(current)) {
    const stat = await fs.lstat(current);
    if (stat.isSymbolicLink()) {
      if (process.platform === 'darwin' && DARWIN_SYSTEM_LINKS.has(current)) {
        if (current === path.dirname(current)) break;
        continue;
      }
      throw invalidSettings(`${label} "${abs}" must not traverse symbolic links.`);
    }
    if (!stat.isDirectory()) {
      throw invalidSettings(`${label} "${abs}" must be a regular directory without symbolic links.`);
    }
    if (current === path.dirname(current)) break;
  }
  return { exists: true };
}

async function readSafeSettingsFile(dirPath, basename = SETTINGS_FILE_NAME) {
  const checked = await assertNoSymlinkAncestors(dirPath, { label: 'Settings directory', allowMissing: true });
  if (!checked.exists) return { exists: false, path: path.join(path.resolve(dirPath), basename), data: null };
  const realDir = await fs.realpath(path.resolve(dirPath));
  const identity = await directoryIdentity(realDir);
  if (!identity) {
    throw invalidSettings(`Cannot inspect settings directory "${realDir}".`);
  }
  const projectRoot = { path: realDir, identity };
  const filePath = path.join(projectRoot.path, basename);
  let linkStat;
  try {
    linkStat = await fs.lstat(filePath);
  } catch (error) {
    if (error.code === 'ENOENT') return { exists: false, path: filePath, data: null };
    throw invalidSettings(`Cannot inspect "${filePath}" (${error.message}).`, filePath);
  }
  if (linkStat.isSymbolicLink() || !linkStat.isFile()) {
    throw invalidSettings('Settings file must be a regular file, not a link or directory.', filePath);
  }
  let text;
  try {
    const handle = await openStableDocumentFile({ filePath, projectRoot, maxBytes: MAX_SETTINGS_BYTES });
    ({ text } = await handle.read());
  } catch (error) {
    if (error instanceof DocumentError && error.code === 'INVALID_SETTINGS') throw error;
    throw invalidSettings(error.message, filePath);
  }
  return { exists: true, path: filePath, data: parseMapSettings(text, { filePath }) };
}

async function canonicalize(target) {
  const abs = path.resolve(target);
  return fs.realpath(abs).catch(() => abs);
}

function isInsideDir(target, rootDir) {
  if (!target || !rootDir) return false;
  const relative = path.relative(rootDir, target);
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}

function pathDepth(dir) {
  return path.resolve(dir).split(path.sep).filter(Boolean).length;
}

async function regularFileExists(filePath) {
  const stat = await fs.lstat(filePath).catch(() => null);
  return Boolean(stat?.isFile() && !stat.isSymbolicLink());
}

async function settingsEntryExists(filePath) {
  const stat = await fs.lstat(filePath).catch(() => null);
  return Boolean(stat && !stat.isDirectory());
}

async function regularDirExists(dirPath) {
  const stat = await fs.lstat(dirPath).catch(() => null);
  return Boolean(stat?.isDirectory() && !stat.isSymbolicLink());
}

function formatDisplayPath(absPath, { cwd, realHome }) {
  if (!absPath) return null;
  if (cwd) {
    const rel = path.relative(cwd, absPath);
    if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) {
      return rel.split(path.sep).join('/');
    }
    if (rel === '') return '.';
  }
  if (realHome && isInsideDir(absPath, realHome)) {
    const rel = path.relative(realHome, absPath).split(path.sep).join('/');
    return rel ? `~/${rel}` : '~';
  }
  return absPath;
}

async function readProjectsFile(projectsFilePath, realHome, { strict }) {
  let text;
  try {
    text = await fs.readFile(projectsFilePath, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    if (!strict) return [];
    throw invalidSettings(`Cannot read registry "${projectsFilePath}" (${error.message}).`, projectsFilePath);
  }
  let config;
  try {
    config = parseToml(text);
  } catch (error) {
    if (!strict) return [];
    throw invalidSettings(`Malformed projects registry (${error.message}).`, projectsFilePath);
  }
  if (strict) {
    if (!isPlainObject(config)) throw invalidSettings('Expected a TOML table in projects registry.', projectsFilePath);
    for (const key of Object.keys(config)) {
      if (!['port', 'html_port', 'projects'].includes(key)) {
        throw invalidSettings(`Unexpected key "${key}" in projects registry.`, projectsFilePath);
      }
    }
    if (config.projects !== undefined && !Array.isArray(config.projects)) {
      throw invalidSettings('Expected [[projects]] array in projects registry.', projectsFilePath);
    }
  } else if (!Array.isArray(config?.projects)) {
    return [];
  }
  const baseDir = path.dirname(projectsFilePath);
  const resolveEntryDir = (raw, key, label) => {
    if (typeof raw !== 'string' || !raw.trim() || raw.includes('\0')) {
      if (strict) throw invalidSettings(`Invalid ${key} for "${label}" in projects registry.`, projectsFilePath);
      return null;
    }
    return raw.startsWith('~/') ? path.resolve(realHome, raw.slice(2)) : path.resolve(baseDir, raw);
  };
  const entries = [];
  for (let index = 0; index < (config.projects ?? []).length; index += 1) {
    const item = config.projects[index];
    const label = typeof item?.name === 'string' && item.name.trim() ? item.name.trim() : `entry ${index + 1}`;
    const rawFolder = resolveEntryDir(item?.folder, 'folder', label);
    if (!rawFolder) continue;
    const folder = await canonicalize(rawFolder);
    const hasSourceRoot = Object.hasOwn(item ?? {}, 'source_root');
    const rawSourceRoot = hasSourceRoot ? resolveEntryDir(item.source_root, 'source_root', label) : null;
    const sourceRoot = rawSourceRoot ? await canonicalize(rawSourceRoot) : null;
    entries.push({ name: label, rawFolder, folder, sourceRoot });
  }
  return entries;
}

async function resolveUserContext({ env, cwd, homedir }) {
  const rawHome = path.resolve(homedir ?? os.homedir());
  const realHome = await canonicalize(rawHome);
  const rawUserConfigRoot = path.join(rawHome, '.locus-map');
  const userConfigRoot = await canonicalize(rawUserConfigRoot);
  const rawPersonalMapsRoot = path.join(rawUserConfigRoot, 'maps');
  const personalMapsRoot = await canonicalize(rawPersonalMapsRoot);
  const disabled = env.LOCUS_MAP_USER_SETTINGS === '0';
  const override = env.LOCUS_MAP_USER_SETTINGS_FILE;
  const userSettingsPath = disabled
    ? null
    : override
      ? path.resolve(cwd, override)
      : path.join(rawUserConfigRoot, SETTINGS_FILE_NAME);
  const isUserConfigRoot = async candidate => (await canonicalize(candidate)) === userConfigRoot;
  return {
    realHome,
    rawUserConfigRoot,
    userConfigRoot,
    rawPersonalMapsRoot,
    personalMapsRoot,
    disabled,
    userSettingsPath,
    isUserConfigRoot,
  };
}

async function resolveExplicitLibrary(dirArg, cwd) {
  const abs = path.resolve(cwd, dirArg);
  await assertNoSymlinkAncestors(abs, { label: 'Target directory' });
  const realDir = await fs.realpath(abs);
  if (await settingsEntryExists(path.join(realDir, SETTINGS_FILE_NAME))
    || await regularFileExists(path.join(realDir, 'locus-map.toml'))) {
    return { libraryRoot: realDir, rawLibraryRoot: abs, resolution: 'explicit' };
  }
  const nested = path.join(realDir, '.locus-map');
  const nestedStat = await fs.lstat(nested).catch(() => null);
  if (nestedStat) {
    if (nestedStat.isSymbolicLink() || !nestedStat.isDirectory()) {
      throw invalidSettings(`Library directory "${nested}" must be a regular directory without symbolic links.`);
    }
    return { libraryRoot: await fs.realpath(nested), rawLibraryRoot: path.join(abs, '.locus-map'), resolution: 'explicit' };
  }
  return { libraryRoot: realDir, rawLibraryRoot: abs, resolution: 'explicit' };
}

async function resolveLibraryFromCwd({ cwd, userCtx, env, projectsFile }) {
  const realCwd = await canonicalize(cwd);
  // (a) <cwd>/settings.toml or <cwd>/locus-map.toml (never the user config root ~/.locus-map)
  if (!(await userCtx.isUserConfigRoot(realCwd))
    && (await settingsEntryExists(path.join(realCwd, SETTINGS_FILE_NAME))
      || await regularFileExists(path.join(realCwd, 'locus-map.toml')))) {
    return { libraryRoot: realCwd, rawLibraryRoot: realCwd, resolution: 'conventional' };
  }
  // (b) <cwd>/.locus-map/ (never the user config root ~/.locus-map)
  const localLib = path.join(realCwd, '.locus-map');
  if (!(await userCtx.isUserConfigRoot(localLib)) && await regularDirExists(localLib)) {
    return { libraryRoot: await canonicalize(localLib), rawLibraryRoot: localLib, resolution: 'conventional' };
  }
  // (c) Personal (~/.locus-map/maps)
  if (isInsideDir(realCwd, userCtx.personalMapsRoot)) {
    return { libraryRoot: userCtx.personalMapsRoot, rawLibraryRoot: userCtx.rawPersonalMapsRoot, resolution: 'personal' };
  }
  // (d) Registered [[projects]] in projects.toml (strict parsing; folder first, then unambiguous source_root)
  const registryPath = projectsFile
    ? path.resolve(cwd, projectsFile)
    : env.LOCUS_MAP_PROJECTS_FILE
      ? path.resolve(cwd, env.LOCUS_MAP_PROJECTS_FILE)
      : path.join(userCtx.rawUserConfigRoot, 'projects.toml');
  const entries = await readProjectsFile(registryPath, userCtx.realHome, { strict: true });
  let bestFolder = null;
  for (const entry of entries) {
    if (!isInsideDir(realCwd, entry.folder)) continue;
    if (!bestFolder || pathDepth(entry.folder) > pathDepth(bestFolder.folder)) bestFolder = entry;
  }
  if (bestFolder) return { libraryRoot: bestFolder.folder, rawLibraryRoot: bestFolder.rawFolder, resolution: 'registry' };

  const sourceMatches = entries.filter(entry => entry.sourceRoot && isInsideDir(realCwd, entry.sourceRoot));
  if (sourceMatches.length) {
    const maxDepth = Math.max(...sourceMatches.map(entry => pathDepth(entry.sourceRoot)));
    const tied = sourceMatches.filter(entry => pathDepth(entry.sourceRoot) === maxDepth);
    const uniqueFolders = new Set(tied.map(entry => entry.folder));
    if (uniqueFolders.size > 1) {
      throw new DocumentError(
        'AMBIGUOUS_LIBRARY',
        `Multiple libraries share source_root for "${realCwd}" (${tied.map(entry => entry.name).join(', ')}). Pass --dir DIR.`,
      );
    }
    return { libraryRoot: tied[0].folder, rawLibraryRoot: tied[0].rawFolder, resolution: 'registry' };
  }

  // (e) Walk ancestors for .locus-map/, locus-map.toml, or settings.toml (skipping user config root)
  let cursor = path.dirname(realCwd);
  for (let depth = 0; depth < MAX_ANCESTOR_DEPTH; depth += 1) {
    const parent = path.dirname(cursor);
    if (!(await userCtx.isUserConfigRoot(cursor))
      && (await settingsEntryExists(path.join(cursor, SETTINGS_FILE_NAME))
        || await regularFileExists(path.join(cursor, 'locus-map.toml')))) {
      return { libraryRoot: cursor, rawLibraryRoot: cursor, resolution: 'ancestor' };
    }
    const ancestorLib = path.join(cursor, '.locus-map');
    if (!(await userCtx.isUserConfigRoot(ancestorLib)) && await regularDirExists(ancestorLib)) {
      return { libraryRoot: await canonicalize(ancestorLib), rawLibraryRoot: ancestorLib, resolution: 'ancestor' };
    }
    if (parent === cursor) break;
    cursor = parent;
  }
  return { libraryRoot: null, rawLibraryRoot: null, resolution: 'none' };
}

async function resolveLibraryForSource({ sourceFilePath, userCtx, env, projectsFile }) {
  const resolved = await canonicalize(sourceFilePath);
  const candidates = [];
  // Check Personal (~/.locus-map/maps) before registered folders and ancestor walks
  // (matching scripts/lib/project-catalog.mjs:743-765).
  if (isInsideDir(resolved, userCtx.personalMapsRoot)) {
    candidates.push({ folder: userCtx.personalMapsRoot, rawFolder: userCtx.rawPersonalMapsRoot, explicit: false, resolution: 'personal' });
  }
  const registryPath = projectsFile
    ? path.resolve(projectsFile)
    : env.LOCUS_MAP_PROJECTS_FILE
      ? path.resolve(env.LOCUS_MAP_PROJECTS_FILE)
      : path.join(userCtx.rawUserConfigRoot, 'projects.toml');
  const entries = await readProjectsFile(registryPath, userCtx.realHome, { strict: false });
  for (const entry of entries) {
    if (!isInsideDir(resolved, entry.folder)) continue;
    candidates.push({ folder: entry.folder, rawFolder: entry.rawFolder, explicit: true, resolution: 'registry' });
  }
  let best = null;
  for (const candidate of candidates) {
    if (!best) {
      best = candidate;
      continue;
    }
    const candDepth = pathDepth(candidate.folder);
    const bestDepth = pathDepth(best.folder);
    if (candDepth > bestDepth || (candDepth === bestDepth && candidate.explicit && !best.explicit)) {
      best = candidate;
    }
  }
  if (best) return { libraryRoot: best.folder, rawLibraryRoot: best.rawFolder, resolution: best.resolution };

  // Walk upward to find an enclosing `.locus-map` directory (never ~/.locus-map user config root).
  let cursor = path.dirname(resolved);
  for (let depth = 0; depth < MAX_ANCESTOR_DEPTH; depth += 1) {
    const parent = path.dirname(cursor);
    if (path.basename(cursor) === '.locus-map' && parent !== cursor && !(await userCtx.isUserConfigRoot(cursor))) {
      return { libraryRoot: cursor, rawLibraryRoot: cursor, resolution: 'ancestor' };
    }
    if (parent === cursor) break;
    cursor = parent;
  }

  // Otherwise check enclosing ancestors for regular locus-map.toml or settings.toml (skipping ~/.locus-map).
  cursor = path.dirname(resolved);
  for (let depth = 0; depth < MAX_ANCESTOR_DEPTH; depth += 1) {
    if (!(await userCtx.isUserConfigRoot(cursor))
      && (await regularFileExists(path.join(cursor, 'locus-map.toml'))
        || await settingsEntryExists(path.join(cursor, SETTINGS_FILE_NAME)))) {
      return { libraryRoot: cursor, rawLibraryRoot: cursor, resolution: 'ancestor' };
    }
    const parent = path.dirname(cursor);
    if (parent === cursor) break;
    cursor = parent;
  }
  return { libraryRoot: null, rawLibraryRoot: null, resolution: 'none' };
}

function modeToLegacyPair(mode) {
  if (mode === 'dedicated') return { allowNote: false, markdown: 'dedicated' };
  if (mode === 'document') return { allowNote: false, markdown: 'required' };
  return { allowNote: true, markdown: 'optional' };
}

function hasLegacyModeKeys(section) {
  return Object.hasOwn(section, 'allow_note') || Object.hasOwn(section, 'markdown');
}

function mergeResolvedSettings({ libraryRoot, resolution, userResult, libraryResult, userCtx, displayCwd }) {
  const userInspector = userResult?.data?.inspector ?? {};
  const libraryInspector = libraryResult?.data?.inspector ?? {};
  const userDisplayPath = userResult ? formatDisplayPath(userResult.path, { cwd: displayCwd, realHome: userCtx.realHome }) : null;
  const libraryDisplayPath = libraryResult ? formatDisplayPath(libraryResult.path, { cwd: displayCwd, realHome: userCtx.realHome }) : null;
  const inspector = {};
  let deprecatedAliasesUsed = false;

  if (Object.hasOwn(libraryInspector, 'mode')) {
    inspector.mode = { value: libraryInspector.mode, source: 'library', path: libraryDisplayPath };
  } else if (hasLegacyModeKeys(libraryInspector)) {
    const base = Object.hasOwn(userInspector, 'mode')
      ? modeToLegacyPair(userInspector.mode)
      : { allowNote: userInspector.allow_note ?? true, markdown: userInspector.markdown ?? 'optional' };
    const value = legacyKeysToInspectorMode({
      allowNote: libraryInspector.allow_note ?? base.allowNote,
      markdown: libraryInspector.markdown ?? base.markdown,
    });
    inspector.mode = { value, source: 'library', path: libraryDisplayPath };
    deprecatedAliasesUsed = true;
  } else if (Object.hasOwn(userInspector, 'mode')) {
    inspector.mode = { value: userInspector.mode, source: 'user', path: userDisplayPath };
  } else if (hasLegacyModeKeys(userInspector)) {
    const value = legacyKeysToInspectorMode({
      allowNote: userInspector.allow_note ?? true,
      markdown: userInspector.markdown ?? 'optional',
    });
    inspector.mode = { value, source: 'user', path: userDisplayPath };
    deprecatedAliasesUsed = true;
  } else {
    inspector.mode = { value: DEFAULT_INSPECTOR_SETTINGS.mode, source: 'defaults', path: null };
  }

  if (Object.hasOwn(libraryInspector, 'markdown_dir')) {
    inspector.markdown_dir = { value: libraryInspector.markdown_dir, source: 'library', path: libraryDisplayPath };
  } else if (Object.hasOwn(userInspector, 'markdown_dir')) {
    inspector.markdown_dir = { value: userInspector.markdown_dir, source: 'user', path: userDisplayPath };
  } else {
    inspector.markdown_dir = { value: DEFAULT_INSPECTOR_SETTINGS.markdown_dir, source: 'defaults', path: null };
  }

  return {
    schemaVersion: SETTINGS_SCHEMA_VERSION,
    library: libraryRoot ? formatDisplayPath(libraryRoot, { cwd: displayCwd, realHome: userCtx.realHome }) : null,
    resolution,
    profiles: {
      user: {
        path: userDisplayPath,
        exists: Boolean(userResult?.exists),
      },
      library: {
        path: libraryDisplayPath,
        exists: Boolean(libraryResult?.exists),
      },
    },
    inspector,
    ...(deprecatedAliasesUsed ? { deprecatedAliasesUsed: true } : {}),
  };
}

async function loadTierResults({ userCtx, rawLibraryRoot }) {
  const userResult = userCtx.disabled
    ? null
    : await readSafeSettingsFile(path.dirname(userCtx.userSettingsPath), path.basename(userCtx.userSettingsPath));
  const libraryResult = rawLibraryRoot
    ? await readSafeSettingsFile(rawLibraryRoot, SETTINGS_FILE_NAME)
    : null;
  return { userResult, libraryResult };
}

/** Resolve effective Inspector settings for the strict read-only `locus-map settings` CLI. */
export async function resolveInspectorSettings({ cwd = process.cwd(), dir, env = process.env, projectsFile, homedir } = {}) {
  const displayCwd = await canonicalize(cwd);
  const userCtx = await resolveUserContext({ env, cwd, homedir });
  const { libraryRoot, rawLibraryRoot, resolution } = dir !== undefined
    ? await resolveExplicitLibrary(dir, cwd)
    : await resolveLibraryFromCwd({ cwd, userCtx, env, projectsFile });
  const { userResult, libraryResult } = await loadTierResults({ userCtx, rawLibraryRoot });
  return mergeResolvedSettings({ libraryRoot, resolution, userResult, libraryResult, userCtx, displayCwd });
}

/**
 * Resolve effective Inspector settings for CLI builds (`build-map.mjs` / `topic-map-build.mjs`).
 * Tolerates malformed `projects.toml` and never fails on `source_root` ambiguity; active
 * `settings.toml` syntax, schema, or symlink/hardlink violations still fail loudly.
 */
export async function resolveInspectorSettingsForSource(sourceFilePath, { env = process.env, projectsFile, homedir } = {}) {
  const userCtx = await resolveUserContext({ env, cwd: process.cwd(), homedir });
  const { libraryRoot, rawLibraryRoot, resolution } = await resolveLibraryForSource({ sourceFilePath, userCtx, env, projectsFile });
  const { userResult, libraryResult } = await loadTierResults({ userCtx, rawLibraryRoot });
  return mergeResolvedSettings({ libraryRoot, resolution, userResult, libraryResult, userCtx, displayCwd: null });
}

/** Strip host absolute paths so `check.json` carries only portable policy provenance. */
export function toPortableInspectorPolicy(resolved) {
  return {
    mode: resolved.inspector.mode.value,
    markdown_dir: resolved.inspector.markdown_dir.value,
    sources: {
      mode: resolved.inspector.mode.source,
      markdown_dir: resolved.inspector.markdown_dir.source,
    },
  };
}

function formatSettingsTable(resolved) {
  const lines = [
    `Library: ${resolved.library ?? 'none'} (${resolved.resolution})`,
    `User profile: ${resolved.profiles.user.path ?? 'disabled'} (${resolved.profiles.user.exists ? 'present' : 'absent'})`,
    `Library profile: ${resolved.profiles.library.path ?? 'none'} (${resolved.profiles.library.exists ? 'present' : 'absent'})`,
    '',
    'Key             Value                   Source',
    '--------------  ----------------------  --------',
  ];
  for (const key of ['mode', 'markdown_dir']) {
    const entry = resolved.inspector[key];
    lines.push(`${key.padEnd(14)}  ${String(entry.value).padEnd(22)}  ${entry.source}`);
  }
  if (resolved.deprecatedAliasesUsed) {
    lines.push('', `Deprecated alias: translated allow_note/markdown to inspector.mode = "${resolved.inspector.mode.value}"`);
  }
  return lines.join('\n');
}

export async function settingsCommand(args, { cwd = process.cwd(), env = process.env, homedir } = {}) {
  let parsed;
  try {
    parsed = parseArgs({
      args,
      options: {
        dir: { type: 'string' },
        json: { type: 'boolean', default: false },
        help: { type: 'boolean', short: 'h', default: false },
      },
      strict: true,
      allowPositionals: false,
    });
  } catch (error) {
    throw new DocumentError('INVALID_INVOCATION', `${error.message}\n\n${SETTINGS_HELP}`);
  }
  if (parsed.values.help) return SETTINGS_HELP;
  if (parsed.values.dir !== undefined && !parsed.values.dir.trim()) {
    throw new DocumentError('INVALID_INVOCATION', `--dir requires a directory path.\n\n${SETTINGS_HELP}`);
  }
  const resolved = await resolveInspectorSettings({
    cwd,
    dir: parsed.values.dir,
    env,
    homedir,
  });
  return parsed.values.json ? JSON.stringify(resolved, null, 2) : formatSettingsTable(resolved);
}
