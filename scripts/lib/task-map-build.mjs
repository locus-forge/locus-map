import { randomUUID } from 'node:crypto';
import { mkdtemp, open, readFile, realpath, rename, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { execFileBounded } from '../../src/authoring/boundedProcess.mjs';
import { buildDiagram } from '../../src/authoring/buildDiagram.mjs';
import { containsPath, publishOutput } from '../../src/authoring/buildDelivery.mjs';
import { acquireDocumentLock } from '../../src/bundle/localDocument.mjs';
import { directoryIdentity } from './library-directory.mjs';
import { bindTaskIndex } from '../../src/tasks/taskIndex.js';
import { captureLocalTasks, exportTaskFacts } from '../../src/tasks/locus.mjs';
import { readLocalBytes } from '../../src/freshness/local.js';
import { parseTaskSources, builtMapPath, MAP_BYTES } from './project-tasks.mjs';

const help = 'Usage: locus-map tasks export [--root DIR] [--dir .tasks] [--map map.mjs] [--include-archived]';

export async function taskMapCommand([action, ...args]) {
  if (action === '--help') { console.log(help); return; }
  if (action !== 'export') throw new Error(help);
  const { values } = parseArgs({ args, options: { root: { type: 'string', default: '.' },
    dir: { type: 'string', default: '.tasks' }, map: { type: 'string' }, 'include-archived': { type: 'boolean' }, help: { type: 'boolean' } } });
  if (values.help) { console.log(help); return; }
  const root = await realpath(resolve(values.root));
  const [source] = parseTaskSources([{ path: values.dir, name: 'Tasks', map: values.map, includeArchived: values['include-archived'] }]);
  console.log(JSON.stringify(exportTaskFacts(await captureLocalTasks(root, source)), null, 2));
}

export async function buildTaskDocument({ root = '.', tasksDir, map, includeArchived, outputDir, ...options },
  { build = buildDiagram, ...dependencies } = {}) {
  root = await realpath(resolve(root));
  const [source] = parseTaskSources([{ name: 'Tasks', path: tasksDir, map, includeArchived }]);
  const snapshot = await captureLocalTasks(root, source);
  const facts = exportTaskFacts(snapshot);
  if (!facts.tasks.length) throw new Error('The selected directory has no task records to build.');
  const directory = join(root, source.path), authorPath = join(directory, source.map);
  const dest = join(directory, builtMapPath(source.map));
  if (outputDir !== undefined) {
    const out = resolve(outputDir);
    outputDir = join(await realpath(dirname(out)), basename(out));
    if (containsPath(directory, outputDir) || containsPath(outputDir, directory)) {
      throw new Error('Build output must be a new dedicated directory outside the task source.');
    }
  }
  const readAuthor = () => readLocalBytes(directory, source.map, MAP_BYTES, { singleLink: true });
  const moduleBytes = await readAuthor();
  if (!moduleBytes) throw new Error('The configured project .mjs is missing.');
  const parent = dirname(dest);
  const parentId = await directoryIdentity(parent);
  async function checkParent() {
    if (await realpath(parent) !== parent || await directoryIdentity(parent) !== parentId) {
      throw new Error('The project map directory changed.');
    }
  }
  async function checkInputs() {
    const latest = await captureLocalTasks(root, source);
    if (!(await readAuthor())?.equals(moduleBytes) || !isDeepStrictEqual(exportTaskFacts(latest), facts)) {
      throw new Error('Task facts or the project author module changed during the build. Rebuild the map.');
    }
  }
  const lock = await acquireDocumentLock(dest, { checkParents: checkParent, role: 'task-build' });
  async function publishTaskDocument(stage, out, { last, bundleName }) {
    await lock.check();
    const temp = join(parent, '.locus-map-' + randomUUID() + '.tmp');
    const handle = await open(temp, 'wx', 0o600);
    try {
      try {
        await handle.writeFile(await readFile(join(stage, bundleName)));
        await handle.sync();
      } finally { await handle.close(); }
      await checkInputs();
      await publishOutput(stage, out, { last, prepareCommit: async () => {
        await checkInputs();
        await lock.check();
        return () => rename(temp, dest);
      } });
    } finally {
      await checkParent();
      await rm(temp, { force: true });
    }
  }

  let scratch, result;
  try {
    const worker = fileURLToPath(new URL('./task-map-worker.mjs', import.meta.url));
    const { stdout } = await execFileBounded(process.execPath, [worker, authorPath], {
      cwd: root, input: JSON.stringify({ facts, source: moduleBytes.toString('utf8') }), maxBuffer: MAP_BYTES, timeoutMs: 20000,
    }).catch(error => { throw new Error(error.stderr?.trim() || error.message); });
    if (outputDir === undefined) scratch = await mkdtemp(join(tmpdir(), 'locus-task-build-'));
    result = await build({
      ...options, sourcePath: authorPath, sourceText: stdout, outputDir: outputDir ?? join(scratch, 'build'), multiScreen: true,
    }, {
      ...dependencies,
      publishVerified: publishTaskDocument,
      validateView(model) {
        if (bindTaskIndex(model, snapshot).status !== 'ready') {
          throw new Error('Authored task IDs, original paths, task-card statuses and task relationship directions must match the exported facts.');
        }
      },
    });
  } finally {
    try { if (scratch) await rm(scratch, { recursive: true, force: true }); }
    finally { await lock.release(); }
  }

  if (outputDir !== undefined) return { ...result, publishedBundlePath: dest };
  const { status, claims, render, browser, diagnostics, citationChecks } = result;
  return { bundlePath: dest, status, claims, render, browser, diagnostics, citationChecks };
}
