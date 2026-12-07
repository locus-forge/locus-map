import { randomUUID } from 'node:crypto';
import { cleanupPublication, installPreparedFile } from './file-publication.mjs';
import { link, lstat, mkdtemp, open, readFile, realpath, rename, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { execFileBounded } from '../../src/authoring/boundedProcess.mjs';
import { buildDiagram } from '../../src/authoring/buildDiagram.mjs';
import { containsPath, publishOutput } from '../../src/authoring/buildDelivery.mjs';
import { acquireDocumentLock, DocumentError } from '../../src/bundle/localDocument.mjs';
import { BUNDLE_LIMITS } from '../../src/bundle/safety.js';
import { identity, stamp } from '../../src/bundle/stableDocumentFile.mjs';
import { directoryIdentity } from './library-directory.mjs';
import { bindTaskIndex } from '../../src/tasks/taskIndex.js';
import { captureLocalTasks, exportTaskFacts } from '../../src/tasks/locus.mjs';
import { readLocalBytes } from '../../src/freshness/local.js';
import { parseTaskSources, builtMapPath, MAP_BYTES } from './project-tasks.mjs';

const help = 'Usage: locus-map tasks export [--root DIR] [--dir .tasks] [--map map.mjs] [--include-archived]';
const generatedHeader = 'locus-map.task-generated.v1';
const generatedHeaderLimit = 128;

async function inspectFile(path) {
  const stat = await lstat(path).catch(error => {
    if (error.code !== 'ENOENT') throw error;
    return null;
  });
  if (!stat) return { version: null };
  if (!stat.isFile() || stat.nlink !== 1) {
    throw new DocumentError('UNSAFE_LOCAL_PATH', 'A task map and its generated copy must be single-link regular files.');
  }
  return { version: stamp(stat), identity: identity(stat) };
}

async function mapSnapshot(path, maxBytes = BUNDLE_LIMITS.bundleBytes) {
  const file = await inspectFile(path);
  if (file.version === null) return file;
  let observed;
  const bytes = await readLocalBytes(dirname(path), basename(path), maxBytes, {
    singleLink: true, onStat: stat => { observed = stamp(stat); },
  }).catch(error => {
    if (error.code !== 'SOURCE_SIZE_LIMIT' && error.code !== 'LOCAL_FILE_UNAVAILABLE') throw error;
  });
  if ((observed !== undefined && observed !== file.version) || (await inspectFile(path)).version !== file.version) {
    throw new DocumentError('DOCUMENT_CHANGED', 'The task map changed while being read. Retry the build.');
  }
  return { ...file, bytes };
}

function readGeneratedCopy(bytes) {
  const end = bytes?.indexOf(10);
  if (!(end > 0 && end < generatedHeaderLimit)) return {};
  const [schema, preserved, extra] = bytes.toString('utf8', 0, end).split(' ');
  if (schema !== generatedHeader || extra !== undefined || !/^(?:-|\d+:\d+)$/u.test(preserved)) return {};
  return { preserved, document: bytes.subarray(end + 1) };
}

async function writePreparedFile(path, bytes) {
  const handle = await open(path, 'wx', 0o600);
  try {
    await handle.writeFile(bytes);
    await handle.sync();
  } finally { await handle.close(); }
}

async function linkNewFile(from, to) {
  try { await link(from, to); }
  catch (error) {
    if (error.code !== 'EEXIST') throw error;
    return false;
  }
  // Drop the staging name now so readers see a single-link file. Final cleanup retries on failure.
  await rm(from, { force: true }).catch(() => {});
  return true;
}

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
  const generatedPath = join(dirname(dest), '.' + basename(dest) + '.generated');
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
  let scratch, result, delivery, failure;
  try {
    const current = await mapSnapshot(dest);
    const generated = await mapSnapshot(generatedPath, BUNDLE_LIMITS.bundleBytes + generatedHeaderLimit);
    const { preserved, document } = readGeneratedCopy(generated.bytes);
    // An identical candidate cannot grant replacement permission for the file we preserved.
    const canPublish = current.version === null
      || (current.identity !== preserved && current.bytes && document?.equals(current.bytes));

    async function publishTaskDocument(stage, out, { last, bundleName }) {
      await lock.check();
      const temp = await mkdtemp(join(parent, '.locus-map-task-build-'));
      try {
        const prepared = join(temp, 'document');
        const bytes = await readFile(join(stage, bundleName));
        if (canPublish || !outputDir) await writePreparedFile(prepared, bytes);
        await checkInputs();
        await publishOutput(stage, out, { last, prepareCommit: async () => {
          await checkInputs();
          await lock.check();
          if ((await inspectFile(generatedPath)).version !== generated.version) {
            throw new DocumentError('DOCUMENT_CHANGED', 'The generated task map copy changed during the build.');
          }
          const latest = canPublish && await mapSnapshot(dest);
          const unchanged = latest && latest.version === current.version
            && (current.version === null || latest.bytes?.equals(current.bytes));
          await lock.check();
          return async () => {
            let published = false;
            if (unchanged && (await inspectFile(dest)).version === current.version) {
              published = await installPreparedFile(prepared, dest, bytes, current.version);
              if (published && current.version === null) await rm(prepared, { force: true }).catch(() => {});
            }
            let bundlePath = outputDir ? join(out, bundleName) : dest;
            if (!published && !outputDir) {
              bundlePath = join(parent, 'map-candidate-' + randomUUID() + '.locus-map.json');
              if (!await installPreparedFile(prepared, bundlePath, bytes)) throw new Error('The new task-map candidate path already exists.');
              await rm(prepared, { force: true }).catch(() => {});
            }
            delivery = {
              bundlePath,
              publication: published ? 'published' : 'candidate',
              currentBundlePath: dest,
              ...(published ? { publishedBundlePath: dest } : { candidateBundlePath: bundlePath }),
            };
            try {
              await lock.check();
              const baseline = join(temp, 'generated');
              const preservedIdentity = published ? '-' : (await inspectFile(dest)).identity ?? current.identity ?? '-';
              await writePreparedFile(baseline, Buffer.concat([Buffer.from(generatedHeader + ' ' + preservedIdentity + '\n'), bytes]));
              if ((await inspectFile(generatedPath)).version !== generated.version) {
                throw new DocumentError('DOCUMENT_CHANGED', 'The generated task map copy changed during publication.');
              }
              if (generated.version === null) {
                if (!await linkNewFile(baseline, generatedPath)) {
                  throw new DocumentError('DOCUMENT_CHANGED', 'The generated task map copy appeared during publication.');
                }
              } else await rename(baseline, generatedPath);
            } catch (error) {
              // Keep the completed delivery if only its baseline update failed.
              delivery.publicationWarning = 'Could not record the generated task map copy (' + (error.code ?? 'write failed') + ').';
            }
          };
        } });
      } catch (error) { failure = error; throw error; }
      finally {
        await cleanupPublication(delivery ?? failure, `Could not remove task publication temporary files in ${temp}`, async () => {
          await checkParent();
          await rm(temp, { recursive: true, force: true });
        });
      }
    }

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
  } catch (error) { failure = error; throw error; }
  finally {
    if (scratch) await cleanupPublication(delivery ?? failure, 'Could not remove the temporary task build',
      () => rm(scratch, { recursive: true, force: true }));
    await cleanupPublication(delivery ?? failure, 'Could not release the task build lock', () => lock.release());
  }

  if (outputDir !== undefined) return { ...result, ...delivery };
  const { status, claims, render, browser, diagnostics, citationChecks } = result;
  return { ...delivery, status, claims, render, browser, diagnostics, citationChecks };
}
