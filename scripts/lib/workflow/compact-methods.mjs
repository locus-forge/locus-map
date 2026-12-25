import { open, realpath } from 'node:fs/promises';
import { constants } from 'node:fs';
import { resolve } from 'node:path';
import { TextDecoder, isDeepStrictEqual as equal } from 'node:util';
import { readMapPolicy } from './source-bodies.mjs';
import { currentCompactInstructions } from './compact-instructions.mjs';

const { limits } = await readMapPolicy();
const fail = (code, message, details) => {
  throw Object.assign(new Error(message), { code, details });
};
export const methodDuties = ['research', 'units', 'synthesis', 'sourceReviewer', 'authorBuild', 'assessor'];
const researchMethods = new Set([
  'src/research/admission-body.js',
  'skills/locus-map-research/references/stages.json',
  'skills/locus-map-research/references/explanation-design.md',
  'docs/DIAGRAM-COMMUNICATION.md',
  'skills/locus-map-research/SKILL.md',
  'docs/MODEL-CONTRACT.md',
  'docs/VIEW-CHAIN.md',
  'docs/compact-component-cards.md',
]);
const exact = (value, fields) =>
  value &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  Object.keys(value).length === fields.length &&
  fields.every((field) => Object.hasOwn(value, field));

export function compactInstructionPaths(input) {
  return [
    'src/research/admission-body.js',
    'skills/locus-map-research/references/stages.json',
    'skills/locus-map-research/references/explanation-design.md',
    'docs/DIAGRAM-COMMUNICATION.md',
    'src/authoring/mapAuthoring.js',
    'src/chain/validation.js',
    'skills/locus-map-research/SKILL.md',
    'docs/MODEL-CONTRACT.md',
    'docs/DSL-AUTHORING.md',
    'docs/VIEW-CHAIN.md',
    'docs/SCENE-ADAPTER.md',
    'docs/BUNDLE-FORMAT.md',
    'docs/FRESHNESS.md',
    'docs/LOCAL-DOCUMENT.md',
    'docs/PI-WORKFLOW.md',
    'docs/compact-component-cards.md',
  ].map((path) => resolve(input.productRoot, path));
}
const currentAuthoringRelativePaths = [
  'skills/locus-map-research/references/build-and-reading.md',
  'src/authoring/excalidrawDsl.js',
  'src/authoring/viewTree.js',
];
// Historical v4 and pre-isolation v5 string paths only; never opened on disk during history replay.
const historicalAuthoringRelativePaths = [
  'skills/locus-map/SKILL.md',
  'skills/locus-map/references/authoring-order.md',
  'src/authoring/excalidrawDsl.js',
  'src/authoring/viewTree.js',
];
function resolveRelativePaths(input, relativePaths) {
  return relativePaths.map((path) => resolve(input.productRoot, path));
}
function productMethodCatalog(input, authoringRelativePaths) {
  return [
    ...compactInstructionPaths(input).map((path) => ({
      path,
      duties: researchMethods.has(path.slice(input.productRoot.length + 1))
        ? ['research', 'units', 'synthesis', 'sourceReviewer', 'authorBuild']
        : ['authorBuild'],
    })),
    ...resolveRelativePaths(input, authoringRelativePaths).map((path) => ({
      path,
      duties: ['authorBuild'],
    })),
  ].map((row) => ({
    id: 'product:' + row.path.slice(input.productRoot.length + 1).replaceAll('/', ':'),
    ...row,
  }));
}
function matchesSavedProductCatalog(methods, catalog) {
  const productRows = methods.filter((row) => typeof row?.id === 'string' && row.id.startsWith('product:'));
  return (
    productRows.length === catalog.length &&
    catalog.every((target) =>
      productRows.some(
        (row) => row.id === target.id && row.path === target.path && equal(row.duties, target.duties),
      ),
    )
  );
}
export function authoringInstructionPaths(input) {
  if (input?.schemaVersion === 4) return resolveRelativePaths(input, historicalAuthoringRelativePaths);
  if (input?.schemaVersion === 5 && Array.isArray(input.methods)) {
    if (matchesSavedProductCatalog(input.methods, productMethodCatalog(input, currentAuthoringRelativePaths)))
      return resolveRelativePaths(input, currentAuthoringRelativePaths);
    if (matchesSavedProductCatalog(input.methods, productMethodCatalog(input, historicalAuthoringRelativePaths)))
      return resolveRelativePaths(input, historicalAuthoringRelativePaths);
  }
  return resolveRelativePaths(input, currentAuthoringRelativePaths);
}

export function compactMethodDeclarations(input) {
  return productMethodCatalog(input, currentAuthoringRelativePaths);
}

function checkDeclaration(row, custom) {
  if (
    !exact(row, ['id', 'path', 'duties']) ||
    typeof row.id !== 'string' ||
    !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u.test(row.id) ||
    (custom && row.id.startsWith('product:')) ||
    typeof row.path !== 'string' ||
    row.path.length > 4096 ||
    !row.path.startsWith('/') ||
    row.path !== resolve(row.path) ||
    row.path.includes('\u0000') ||
    !Array.isArray(row.duties) ||
    !row.duties.length ||
    new Set(row.duties).size !== row.duties.length ||
    row.duties.some((duty) => !methodDuties.includes(duty))
  )
    fail(
      'METHOD_DECLARATION',
      'A closed method with a stable ID, an absolute path, and assigned duties is required; reader is excluded.',
    );
}

async function readMethod(path) {
  if ((await realpath(path)) !== path)
    fail('METHOD_PATH', 'A method must point to a real file without symbolic links: ' + path);
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > limits.maxMethodBytes)
      fail('METHOD_FILE', 'A regular method file of at most 1 MiB is required: ' + path);
    const buffer = Buffer.alloc(limits.maxMethodBytes + 1);
    let length = 0;
    while (length < buffer.length) {
      const { bytesRead } = await handle.read(buffer, length, buffer.length - length, null);
      if (!bytesRead) break;
      length += bytesRead;
    }
    if (length > limits.maxMethodBytes) fail('METHOD_FILE', 'The method grew beyond the 1 MiB limit: ' + path);
    let text;
    try {
      text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(buffer.subarray(0, length));
    } catch {
      fail('METHOD_ENCODING', 'A method must contain valid UTF-8: ' + path);
    }
    if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(text))
      fail('METHOD_ENCODING', 'Binary control characters in a method are forbidden: ' + path);
    return text;
  } finally {
    await handle.close();
  }
}

export async function captureCompactMethods(input, extra = []) {
  if (!Array.isArray(extra)) fail('METHOD_DECLARATION', 'Additional methods must be an explicit list.');
  const declarations = compactMethodDeclarations(input);
  for (const row of extra) checkDeclaration(row, true);
  declarations.push(...extra);
  if (declarations.length > limits.maxMethodFiles)
    fail('METHOD_LIMIT', 'Too many method files: ' + declarations.length);
  if (
    new Set(declarations.map((row) => row.id)).size !== declarations.length ||
    new Set(declarations.map((row) => row.path)).size !== declarations.length
  )
    fail('METHOD_DUPLICATE', 'Method file IDs and paths must be unique.');
  const methods = [];
  let bytes = 0;
  for (const declaration of declarations) {
    checkDeclaration(declaration, false);
    const method = {
      ...declaration,
      duties: [...declaration.duties],
      text: await readMethod(declaration.path),
    };
    bytes += Buffer.byteLength(JSON.stringify(method));
    methods.push(method);
    if (bytes > limits.maxPreparedInputBytes)
      fail('METHOD_INPUT_SIZE', 'The methods exceed the total limit of typed input.', {
        bytes,
        files: methods.map((row) => ({
          id: row.id,
          bytes: Buffer.byteLength(row.text),
        })),
      });
  }
  return { methods, instructions: currentCompactInstructions() };
}

export function compactMethodPaths(input, duty) {
  if (duty === 'reader') return [];
  if (input.schemaVersion === 5)
    return input.methods.filter((row) => row.duties.includes(duty)).map((row) => row.path);
  return duty === 'assessor'
    ? []
    : compactInstructionPaths(input).concat(duty === 'authorBuild' ? authoringInstructionPaths(input) : []);
}

/** The observed capsule proves cwd; this resolves one reference, never grants a directory. */
export function compactMethodForRead(input, duty, path) {
  if (input.schemaVersion !== 5 || duty === 'reader' || typeof path !== 'string' || path.includes('\u0000'))
    return null;
  // Dot/empty segments can follow a symlink before '..' at the OS boundary.
  const parts = path.startsWith('/') ? path.slice(1).split('/') : path.split('/');
  if (parts.some((part) => !part || part === '.' || part === '..') || path.includes('\\')) return null;
  const absolute = resolve(input.projectRoot, path);
  return input.methods.find((row) => row.path === absolute && row.duties.includes(duty)) ?? null;
}
export async function assertCompactMethodsCurrent(input) {
  if (input.schemaVersion !== 5) return;
  if (!equal(input.instructions, currentCompactInstructions()))
    fail('METHOD_CHANGED', 'The role instructions changed after preparation; a new run is required.');
  const expected = compactMethodDeclarations(input);
  if (
    expected.some(
      (row) =>
        !input.methods.some(
          (method) => method.id === row.id && method.path === row.path && equal(method.duties, row.duties),
        ),
    )
  )
    fail('METHOD_CATALOG', 'The prepared catalog does not contain the required product methods.');
  for (const method of input.methods) {
    const { text, ...declaration } = method;
    checkDeclaration(declaration, !expected.some((row) => row.id === declaration.id));
    if ((await readMethod(method.path)) !== text)
      fail('METHOD_CHANGED', 'The method changed after preparation: ' + method.path);
  }
}
