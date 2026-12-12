import { opendir, realpath } from 'node:fs/promises';
import path from 'node:path';
import { BUNDLE_LIMITS } from '../../src/bundle/safety.js';
import { DocumentError, stamp } from '../../src/bundle/stableDocumentFile.mjs';
import { isPortablePath } from '../../src/contract/safety.js';
import { localFileVersion, readLocalBytes } from '../../src/freshness/local.js';

export function primaryNames(stem) {
  return {
    mapName: stem + '.locus-map.json', sketchName: stem + '.excalidraw',
    mjsName: stem + '.mjs', pumlName: stem + '.puml',
  };
}

const sourceExports = new Set(['default', 'diagram', 'source']);
const isSourceExport = node => sourceExports.has(node?.name ?? node?.value);

function bindsDiagram(pattern) {
  switch (pattern.type) {
    case 'Identifier': return sourceExports.has(pattern.name);
    case 'AssignmentPattern': return bindsDiagram(pattern.left);
    case 'RestElement': return bindsDiagram(pattern.argument);
    case 'ArrayPattern': return pattern.elements.some(item => item && bindsDiagram(item));
    case 'ObjectPattern': return pattern.properties.some(item => bindsDiagram(item.value ?? item));
    default: return false;
  }
}

function exportsDiagram(statement) {
  if (statement.type === 'ExportDefaultDeclaration') return true;
  if (statement.type === 'ExportAllDeclaration') return isSourceExport(statement.exported);
  if (statement.type !== 'ExportNamedDeclaration') return false;
  const { declaration, specifiers } = statement;
  return specifiers.some(({ exported }) => isSourceExport(exported))
    || sourceExports.has(declaration?.id?.name)
    || declaration?.declarations?.some(({ id }) => bindsDiagram(id));
}

// Match canvas-source-worker's entry points without importing the module or its dependencies.
// An export is only a reason to offer the build. The builder validates its actual result.
export async function inspectUnbuiltSource(root, source) {
  try {
    if (source.endsWith('.puml')) {
      const version = await localFileVersion(root, source, BUNDLE_LIMITS.bundleBytes);
      if (version) return { version };
    } else {
      let version;
      const bytes = await readLocalBytes(root, source, 1024 * 1024, {
        singleLink: true, onStat: stat => { version = stamp(stat); },
      });
      if (bytes) {
        const { parseAstAsync } = await import('vite');
        const module = await parseAstAsync(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
        if (module.body.some(exportsDiagram)) return { version };
        return { message: 'No map export found. This script may create other files. Check its instructions before running it.' };
      }
    }
  } catch (error) {
    if (error.code === 'SOURCE_SIZE_LIMIT') {
      const limit = source.endsWith('.puml') ? BUNDLE_LIMITS.bundleBytes / (1024 * 1024) : 1;
      return { message: `This source exceeds the ${limit} MiB viewer limit.` };
    }
    if (error.code === 'PARSE_ERROR') return { message: 'Cannot parse this module. Check its JavaScript syntax and refresh the library.' };
  }
  return { message: 'Cannot inspect this source. Check that it is a readable file without links, then refresh the library.' };
}

// Materials are not library members. Offer local file locations only, never HTML URLs.
export async function existingTopicOutputs(root, source) {
  const relative = path.posix.join(path.posix.dirname(source), 'materials');
  const directory = path.join(root, relative);
  const files = [];
  try {
    if (await realpath(directory) !== directory) return files;
    let scanned = 0;
    for await (const entry of await opendir(directory)) {
      if (++scanned > 256 || files.length === 12) break;
      if (!entry.isFile() || entry.name.startsWith('.') || !/\.(?:html|excalidraw)$/iu.test(entry.name)) continue;
      const file = relative + '/' + entry.name;
      if (isPortablePath(file) && await localFileVersion(root, file).catch(() => null)) files.push(file);
    }
  } catch { /* Optional materials may be absent or inaccessible. */ }
  return files.sort();
}

export function unconfirmedBuild(cause) {
  return new DocumentError('BUILD_UNCONFIRMED',
    'A map may have been created, but the result could not be confirmed. Refresh the library and check the file before retrying.',
    'unknown', { cause });
}
