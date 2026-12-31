import { mkdir, mkdtemp, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, posix, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BUNDLE_LIMITS } from '../bundle/safety.js';
import { duplicateJsonKeys, isPortablePath } from '../contract/safety.js';
import { localRoot, readLocalBytes } from '../freshness/local.js';
import { execFileBounded } from './boundedProcess.mjs';
import { MapAuthoringError } from './mapAuthoring.js';
import { bindPlantumlScene } from './plantumlBindings.js';

const fail = (code, message, path = '/plantuml') => {
  throw new MapAuthoringError([{ code, path, message }]);
};
const setup = 'Set LOCUS_PUML_CLI to the absolute path of a trusted local locus-draw-puml.js transfer CLI. See docs/PLANTUML-BINDINGS.md.';
const portableRelative = (root, path) => relative(root, path).split(sep).join('/');

async function sourceLocation(source, filePath, sourceRoot) {
  const topic = dirname(filePath);
  const rawSource = source instanceof URL ? source.href : source;
  let path;
  if (typeof rawSource === 'string' && rawSource.startsWith('file:')) {
    try {
      const url = new URL(rawSource);
      if (!url.host && !url.search && !url.hash) path = fileURLToPath(url);
    } catch { /* Diagnose malformed or remote URLs below. */ }
  } else if (typeof rawSource === 'string' && isPortablePath(rawSource.replace(/^\.\//u, ''))) {
    path = resolve(topic, rawSource);
  }
  if (!path || !path.endsWith('.puml')) {
    fail('PLANTUML_PATH', 'Use a topic-relative .puml path or a local file URL relative to import.meta.url.');
  }
  for (const base of [topic, sourceRoot]) {
    if (!base) continue;
    // The module loader may have canonicalized a system directory alias.
    // Resolve the authorized base only. readLocalBytes checks every child.
    const root = await localRoot(base);
    for (const spelling of [resolve(base), root]) {
      const name = portableRelative(spelling, path);
      if (isPortablePath(name)) return { root, name };
    }
  }
  fail('PLANTUML_PATH', 'The .puml file must be inside the topic or the explicitly authorized --source-root.');
}

// Match the transfer's file-local comment boundaries before checking either
// includes or declarations. Keep the original bytes for rendering and updates.
function* statements(text, input) {
  let comment;
  for (const [index, raw] of text.split(/\r\n?|\n/u).entries()) {
    let line = raw.trim();
    const at = input + ':' + (index + 1);
    if (comment) {
      if (/^@(?:start|end)/iu.test(line)) fail('PLANTUML_PAGE', 'Keep page markers outside comments.', at);
      if (line.endsWith("'/")) comment = undefined;
      continue;
    }
    if (line.startsWith("/'")) {
      const end = line.indexOf("'/");
      if (end < 0) { comment = at; continue; }
      line = line.slice(end + 2).trimStart();
    } else if (line.endsWith("'/")) {
      const start = line.lastIndexOf("/'");
      if (start >= 0) line = line.slice(0, start).trimEnd();
    }
    if (!line || line.startsWith("'")) continue;
    // PlantUML can consume two surrounding comments as one, including the
    // statement between them. Do not assign an identity to such a line.
    if (line.includes("/'") || line.endsWith("'/") || line.endsWith('\\')) {
      fail('PLANTUML_UNSUPPORTED', 'Use one statement per line with at most one leading or trailing block comment.', at);
    }
    yield { line, at };
  }
  if (comment) fail('PLANTUML_UNSUPPORTED', 'Close the block comment in the same file.', comment);
}

// Copy only admitted bytes. The transfer process never resolves includes from the
// working tree. Keep the source order separately for checking sequence fragments.
async function stageInputs(location, stage, observe) {
  const { root, name } = location;
  const seen = new Set();
  let remaining = 4 * 1024 * 1024;
  const lines = [];
  async function copy(input, depth) {
    if (seen.has(input) || depth > 32 || seen.size >= 64) {
      fail('PLANTUML_INCLUDE', 'Use up to 64 distinct source files, 32 levels and no repeated or cyclic includes.', input);
    }
    seen.add(input);
    const bytes = await readLocalBytes(root, input, remaining, { singleLink: true })
      .catch(error => fail(error.code, error.message, input));
    if (!bytes) fail('PLANTUML_INPUT_MISSING', 'The diagram or local include is missing. Check its relative path.', input);
    remaining -= bytes.length;
    observe(root, input, bytes);
    let text;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
    catch { fail('INVALID_UTF8', 'Use UTF-8 for PlantUML and local includes.', input); }
    const target = join(stage, input);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, bytes, { flag: 'wx', mode: 0o600 });
    for (const { line, at } of statements(text, input)) {
      if (/^!include\s+<C4\/C4(?:_[A-Za-z]+)?>$/u.test(line)) continue;
      const include = /^!include\s+(.+)$/u.exec(line);
      if (include) {
        const part = include[1].replace(/^\.\//u, '');
        if (!isPortablePath(part) || !/\.(?:i|p)uml$/u.test(part) || /[$!<>%"']/u.test(part)) {
          fail('PLANTUML_INCLUDE', 'Use a literal local .puml or .iuml include below its file, or a bundled <C4/...> library.', at);
        }
        await copy(posix.join(posix.dirname(input), part), depth + 1);
        continue;
      }
      if (/^!|%[a-z_]+\s*\(|<(?:img|image):|^@(?:start(?!uml)|end(?!uml))|^newpage\b/iu.test(line)) {
        fail('PLANTUML_UNSUPPORTED', 'Use one @startuml page with literal local includes. External resources and dynamic preprocessing are unsupported.', at);
      }
      lines.push(line);
    }
  }
  await copy(name, 0);
  if (lines[0] !== '@startuml' || lines.at(-1) !== '@enduml'
    || lines.slice(1, -1).some(line => /^@(?:start|end)/iu.test(line))) {
    fail('PLANTUML_PAGE', 'Use exactly one @startuml … @enduml diagram in a dedicated .puml file.');
  }
  return lines.slice(1, -1);
}

async function runTransfer(cli, source, cwd, { timeoutMs = 90_000, chromiumPath }) {
  const out = join(cwd, 'result');
  const timeout = Math.min(300_000, timeoutMs);
  const args = [cli, 'build', '--mode', 'transfer', '--source', source, '--out-dir', out,
    '--style', 'default', '--timeout', String(timeout)];
  const browser = chromiumPath ?? process.env.CHROMIUM_PATH;
  if (browser) args.push('--chromium', resolve(browser));
  const { stdout } = await execFileBounded(process.execPath, args, {
    cwd, timeoutMs: timeout, maxBuffer: 1024 * 1024, env: { ...process.env, PLANTUML_SECURITY_PROFILE: 'SANDBOX' },
  }).catch(error => {
    const detail = error.stderr?.trim().slice(0, 2048) || error.message;
    fail('PLANTUML_TRANSFER_FAILED', 'Check the local Draw PUML doctor and the source. ' + detail);
  });
  let result;
  try { result = JSON.parse(stdout); }
  catch { fail('PLANTUML_TRANSFER_INVALID', 'Expected a JSON build result from Draw PUML. ' + setup); }
  if (duplicateJsonKeys(stdout).length) fail('PLANTUML_TRANSFER_INVALID', 'Expected a bounded transfer result with unique JSON keys.');
  const name = basename(source, '.puml') + '.excalidraw';
  if (result?.mode !== 'transfer' || !Array.isArray(result.pages) || result.pages.length !== 1
    || result.pages[0]?.page !== 1 || result.pages[0].scene !== name) {
    fail('PLANTUML_PAGE', 'The transfer must produce one namesake Excalidraw page. Split multi-page sources before binding.');
  }
  if (result.diagnostics !== undefined && !Array.isArray(result.diagnostics)) {
    fail('PLANTUML_TRANSFER_INVALID', 'Expected a list of transfer diagnostics.');
  }
  if (await realpath(out).catch(() => null) !== out) fail('PLANTUML_TRANSFER_INVALID', 'Missing or unsafe transfer output directory.');
  const bytes = await readLocalBytes(out, name, BUNDLE_LIMITS.bundleBytes, { singleLink: true })
    .catch(error => fail('PLANTUML_TRANSFER_INVALID', error.message));
  let scene;
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    if (!duplicateJsonKeys(text).length) scene = JSON.parse(text);
  } catch { /* Reject missing, malformed and ambiguous scene files together. */ }
  if (scene?.type !== 'excalidraw' || scene.version !== 2 || !Array.isArray(scene.elements)
    || !scene.elements.length || scene.elements.length > BUNDLE_LIMITS.elements) {
    fail('PLANTUML_TRANSFER_INVALID', 'Draw PUML must produce a valid, bounded Excalidraw v2 scene.');
  }
  const diagnostics = (result.diagnostics ?? []).map(row => {
    if (row?.severity !== 'warning' || typeof row.code !== 'string' || typeof row.message !== 'string') {
      fail('PLANTUML_TRANSFER_FAILED', 'Inspect Draw PUML diagnostics and correct the source before building.');
    }
    return { severity: 'warning', code: row.code, path: '/plantuml', message: row.message };
  });
  return { scene, diagnostics };
}

// Hold the exact admitted bytes until publication, outside the portable map.
// A linked source change must not look like a successful build of the new input.
function transferInputs() {
  const files = new Map();
  const changed = name => fail('DOCUMENT_CHANGED', 'A PlantUML input or material changed during the build. Rebuild the map.', name);
  return {
    observe(root, name, bytes) {
      const path = resolve(root, name);
      if (files.has(path) && !files.get(path).bytes.equals(bytes)) changed(name);
      files.set(path, { root, name, bytes });
    },
    paths: () => [...files.keys()],
    async verify() {
      for (const { root, name, bytes } of files.values()) {
        const now = await readLocalBytes(root, name, bytes.length, { singleLink: true }).catch(() => null);
        if (!now?.equals(bytes)) changed(name);
      }
    },
  };
}

// This entry is reachable only from an explicitly built trusted .mjs export.
// Neither a portable document nor a project configuration chooses an executable.
export async function transferPlantuml(spec, options) {
  const cli = process.env.LOCUS_PUML_CLI;
  if (!cli || !isAbsolute(cli) || !/\.[cm]?js$/u.test(cli) || !await stat(cli).then(s => s.isFile(), () => false)) {
    fail('PLANTUML_TRANSFER_UNAVAILABLE', setup);
  }
  const location = await sourceLocation(spec.plantuml, options.filePath, options.sourceRoot);
  const cwd = await mkdtemp(join(await realpath(tmpdir()), 'locus-map-puml-'));
  try {
    const stage = join(cwd, 'input');
    const inputs = transferInputs();
    const lines = await stageInputs(location, stage, inputs.observe);
    const { scene, diagnostics } = await runTransfer(cli, join(stage, location.name), cwd, options);
    return { ...bindPlantumlScene(spec, scene, lines, { filePath: options.filePath }), diagnostics, inputs };
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}
