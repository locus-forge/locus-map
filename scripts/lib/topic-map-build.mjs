import { randomUUID } from 'node:crypto';
import { link, lstat, mkdir, mkdtemp, open, readFile, realpath, rename, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { buildDiagram } from '../../src/authoring/buildDiagram.mjs';
import { runTopicGenerator } from '../../src/authoring/canvasSource.mjs';
import { containsPath, publishOutput } from '../../src/authoring/buildDelivery.mjs';
import { acquireDocumentLock, DocumentError } from '../../src/bundle/localDocument.mjs';
import { BUNDLE_LIMITS } from '../../src/bundle/safety.js';
import { identity, stamp } from '../../src/bundle/stableDocumentFile.mjs';
import { readLocalBytes } from '../../src/freshness/local.js';
import { cleanupPublication, installPreparedFile } from './file-publication.mjs';
import { directoryIdentity } from './library-directory.mjs';
import {
  buildProjectCatalogSnapshot,
  inferLibraryContext,
  RESERVED_MAIN_DOC_ID,
  RESERVED_MAIN_SOURCE_PATH,
} from './project-catalog.mjs';
import { primaryNames, unconfirmedBuild } from './unbuilt-topic.mjs';
import { recordMainCatalogSnapshot } from './project-map-inputs.mjs';
import { resolveInspectorSettingsForSource, toPortableInspectorPolicy } from './map-settings.mjs';

const generatedHeader = 'locus-map.topic-generated.v1';
const generatedHeaderLimit = 128;

export function isNamesakeMjsTopic(sourcePath) {
  if (typeof sourcePath !== 'string') return false;
  const resolved = resolve(sourcePath);
  if (extname(resolved).toLowerCase() !== '.mjs') return false;
  const stem = basename(resolved, extname(resolved));
  return Boolean(stem) && basename(dirname(resolved)) === stem;
}

async function inspectFile(filePath) {
  const stat = await lstat(filePath).catch(error => {
    if (error.code !== 'ENOENT') throw error;
    return null;
  });
  if (!stat) return { version: null };
  if (!stat.isFile() || stat.nlink !== 1) {
    throw new DocumentError('UNSAFE_LOCAL_PATH', 'A topic map and its generated baseline must be single-link regular files.');
  }
  return { version: stamp(stat), identity: identity(stat) };
}

async function mapSnapshot(filePath, maxBytes = BUNDLE_LIMITS.bundleBytes) {
  const file = await inspectFile(filePath);
  if (file.version === null) return file;
  let observed;
  const bytes = await readLocalBytes(dirname(filePath), basename(filePath), maxBytes, {
    singleLink: true,
    onStat: stat => { observed = stamp(stat); },
  }).catch(error => {
    if (error.code !== 'SOURCE_SIZE_LIMIT' && error.code !== 'LOCAL_FILE_UNAVAILABLE') throw error;
  });
  if ((observed !== undefined && observed !== file.version) || (await inspectFile(filePath)).version !== file.version) {
    throw new DocumentError('DOCUMENT_CHANGED', 'The topic map changed while being read. Retry the build.');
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

async function writePreparedFile(filePath, bytes) {
  const handle = await open(filePath, 'wx', 0o600);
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
  await rm(from, { force: true }).catch(() => {});
  return true;
}

/**
 * Build a namesake module (also PlantUML for viewer creation) and publish `<topic>/<topic>.locus-map.json`
 * beside it without silently overwriting manual Viewer Save edits.
 */
export async function buildTopicModule({ sourcePath, outputDir, sourceRoot, unbuilt, ...options },
  { build = buildDiagram, ...dependencies } = {}) {
  if (options.readingPng && outputDir === undefined) {
    throw new DocumentError('INVALID_INVOCATION', 'A reading PNG requires a retained output directory.');
  }
  const authorPath = await realpath(resolve(sourcePath)).catch(error => {
    throw new DocumentError('SOURCE_UNREADABLE', error.message);
  });
  if (unbuilt && authorPath !== sourcePath) {
    throw new DocumentError('INVALID_PATH', 'The source must not pass through links.');
  }
  const viewerPlantUml = unbuilt && basename(authorPath) === basename(dirname(authorPath)) + '.puml';
  if (!viewerPlantUml && !isNamesakeMjsTopic(authorPath)) {
    throw new DocumentError('INVALID_INVOCATION', 'Expected a namesake <topic>/<topic>.mjs source path.');
  }
  const topicDir = dirname(authorPath);
  const stem = basename(authorPath, extname(authorPath));
  const dest = join(topicDir, `${stem}.locus-map.json`);
  const generatedPath = join(topicDir, '.' + basename(dest) + '.generated');

  if (outputDir !== undefined) {
    const out = resolve(outputDir);
    const parentReal = await realpath(dirname(out)).catch(() => dirname(out));
    outputDir = join(parentReal, basename(out));
    if (outputDir === topicDir || containsPath(outputDir, topicDir)) {
      throw new DocumentError('INVALID_INVOCATION', 'Build output must be a new dedicated directory (such as <topic>/artifacts/build-1), not the topic directory itself.');
    }
  }

  const readAuthor = async () => {
    let observed;
    const bytes = await readLocalBytes(topicDir, basename(authorPath), BUNDLE_LIMITS.bundleBytes, {
      singleLink: true, onStat: stat => { observed = stamp(stat); },
    });
    if (unbuilt && observed !== unbuilt.version) {
      throw new DocumentError('DOCUMENT_CHANGED', 'The source changed. Refresh the library.');
    }
    return bytes;
  };
  const moduleBytes = await readAuthor();
  if (!moduleBytes) throw new DocumentError('SOURCE_UNREADABLE', 'The topic source is missing or not a single-link regular file.');

  const parentId = await directoryIdentity(topicDir);
  async function checkParent() {
    if (unbuilt) await unbuilt.check();
    if (await realpath(topicDir) !== topicDir || await directoryIdentity(topicDir) !== parentId) {
      throw new DocumentError('DOCUMENT_CHANGED', 'The topic directory changed during the build.');
    }
  }
  async function checkInputs(installed = false) {
    if (unbuilt) {
      const names = primaryNames(stem);
      for (const name of Object.values(names)) {
        if (name === basename(authorPath) || (installed && name === names.mapName)) continue;
        const present = await lstat(join(topicDir, name)).catch(error => {
          if (error.code !== 'ENOENT') throw error;
        });
        if (present) throw new DocumentError('DOCUMENT_CHANGED', 'A competing topic file appeared.');
      }
    }
    const latest = await readAuthor();
    if (!latest?.equals(moduleBytes)) {
      throw new DocumentError('DOCUMENT_CHANGED', 'The topic source changed during the build. Rebuild the map.');
    }
  }

  const lock = await acquireDocumentLock(dest, { checkParents: checkParent, role: 'build' });
  let scratch, result, delivery, failure, installedVersion;
  // Cleanup may throw after linking the file but before we can confirm its version.
  let mayHavePublished = false;
  try {
    const current = await mapSnapshot(dest);
    if (unbuilt && current.version !== null) throw new DocumentError('DOCUMENT_CHANGED', 'A map already exists.');
    if (unbuilt?.generator) {
      await lock.check();
      await checkInputs();
      try {
        await runTopicGenerator(authorPath, moduleBytes, sourceRoot ?? topicDir);
      } catch (cause) {
        throw new DocumentError('TOPIC_SCRIPT_FAILED', cause.timedOut
          ? 'The script timed out. Check its output files before retrying.'
          : 'The script failed. Check its imports, dependencies and output files before retrying.', 'unknown', { cause });
      }
      try {
        await lock.check();
        await checkInputs();
      } catch (cause) {
        throw new DocumentError('BUILD_UNCONFIRMED',
          'The script finished, but the topic changed. Refresh the library and check its files before retrying.',
          'unknown', { cause });
      }
      delivery = { publication: 'script' };
      return delivery;
    }
    const generated = await mapSnapshot(generatedPath, BUNDLE_LIMITS.bundleBytes + generatedHeaderLimit);
    const { preserved, document } = readGeneratedCopy(generated.bytes);
    // An identical candidate cannot grant replacement permission for a file preserved after manual edits.
    const canPublish = current.version === null
      || (current.identity !== preserved && current.bytes && document?.equals(current.bytes));

    async function publishTopicDocument(stage, out, { last, bundleName }) {
      await lock.check();
      const temp = await mkdtemp(join(topicDir, '.locus-map-topic-build-'));
      try {
        const prepared = join(temp, 'document');
        const bytes = await readFile(join(stage, bundleName));
        if (canPublish || !outputDir) await writePreparedFile(prepared, bytes);
        await checkInputs();
        await publishOutput(stage, out, { last, prepareCommit: async () => {
          await checkInputs();
          await lock.check();
          if ((await inspectFile(generatedPath)).version !== generated.version) {
            throw new DocumentError('DOCUMENT_CHANGED', 'The generated topic map baseline changed during the build.');
          }
          const latest = canPublish && await mapSnapshot(dest);
          const unchanged = latest && latest.version === current.version
            && (current.version === null || latest.bytes?.equals(current.bytes));
          await lock.check();
          return async () => {
            let published = false;
            const preparedId = unbuilt && identity(await lstat(prepared));
            if (unbuilt) {
              await lock.check();
              await checkInputs();
            }
            if (unchanged && (await inspectFile(dest)).version === current.version) {
              try {
                published = await installPreparedFile(prepared, dest, bytes, current.version);
                mayHavePublished = published;
              } catch (error) {
                mayHavePublished = error.outcome === 'unknown';
                throw error;
              }
              if (published && current.version === null) await rm(prepared, { force: true }).catch(() => {});
            }
            if (unbuilt) {
              if (!published) throw new DocumentError('DOCUMENT_CHANGED', 'Another map appeared during the build.');
              await lock.check();
              await checkInputs(true);
              const installed = await mapSnapshot(dest);
              if (installed.identity !== preparedId || !installed.bytes?.equals(bytes)) throw unconfirmedBuild();
              installedVersion = installed.version;
            }
            let bundlePath = outputDir ? join(out, bundleName) : dest;
            if (!published && !outputDir) {
              const artifactsDir = join(topicDir, 'artifacts');
              const existingArtifacts = await lstat(artifactsDir).catch(error => {
                if (error.code === 'ENOENT') return null;
                throw error;
              });
              if (!existingArtifacts) await mkdir(artifactsDir, { mode: 0o700 });
              else if (!existingArtifacts.isDirectory()) {
                throw new DocumentError('UNSAFE_LOCAL_PATH', 'The topic artifacts path must be a regular directory.');
              }
              await checkParent();
              if (await realpath(artifactsDir) !== artifactsDir) {
                throw new DocumentError('UNSAFE_LOCAL_PATH', 'The topic artifacts path must not traverse symbolic links.');
              }
              bundlePath = join(artifactsDir, `${stem}-candidate-${randomUUID()}.locus-map.json`);
              if (!await installPreparedFile(prepared, bundlePath, bytes)) {
                throw new Error('The new topic-map candidate path already exists.');
              }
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
                throw new DocumentError('DOCUMENT_CHANGED', 'The generated topic map baseline changed during publication.');
              }
              if (generated.version === null) {
                if (!await linkNewFile(baseline, generatedPath)) {
                  throw new DocumentError('DOCUMENT_CHANGED', 'The generated topic map baseline appeared during publication.');
                }
              } else await rename(baseline, generatedPath);
            } catch (error) {
              delivery.publicationWarning = 'Could not record the generated topic map baseline (' + (error.code ?? 'write failed') + ').';
            }
          };
        } });
      } catch (error) { failure = error; throw error; }
      finally {
        await cleanupPublication(delivery ?? failure, `Could not remove topic publication temporary files in ${temp}`, async () => {
          await checkParent();
          await rm(temp, { recursive: true, force: true });
        });
      }
    }

    const libraryContext = unbuilt ? {
      libraryRoot: unbuilt.library.path, name: unbuilt.library.name, folder: unbuilt.library.folder,
      repositoryRoot: sourceRoot, isReservedMain: authorPath === join(unbuilt.library.path, RESERVED_MAIN_SOURCE_PATH),
    } : await inferLibraryContext(authorPath);
    const projectSnapshot = libraryContext
      ? await buildProjectCatalogSnapshot(libraryContext.libraryRoot, {
        name: libraryContext.name,
        folder: libraryContext.folder,
      })
      : undefined;
    const inspectorPolicy = (!unbuilt && options.inspectorPolicy === undefined)
      ? toPortableInspectorPolicy(await resolveInspectorSettingsForSource(authorPath))
      : options.inspectorPolicy;

    if (outputDir === undefined) scratch = await mkdtemp(join(tmpdir(), 'locus-topic-build-'));
    if (unbuilt) {
      await lock.check();
      await checkInputs();
    }
    result = await build({
      ...options,
      sourcePath: authorPath,
      sourceRoot,
      ...(projectSnapshot !== undefined && { project: projectSnapshot }),
      ...(inspectorPolicy !== undefined && { inspectorPolicy }),
      outputDir: outputDir ?? join(scratch, 'build'),
    }, {
      ...dependencies,
      // A registered alias may have lost its original spelling during discovery.
      // Never infer from its canonical target if the registry denied inference.
      requestedSourcePath: unbuilt?.allowOriginalsInference === false ? null : resolve(sourcePath),
      ...(unbuilt && { admittedSource: moduleBytes }),
      publishVerified: publishTopicDocument,
    });
    if (libraryContext?.isReservedMain && delivery?.publication === 'published' && projectSnapshot) {
      try {
        const extraBoundaryPaths = sourceRoot ? [resolve(sourceRoot)] : [];
        await recordMainCatalogSnapshot({
          libraryPath: libraryContext.libraryRoot,
          repositoryPath: libraryContext.repositoryRoot ?? (sourceRoot ? resolve(sourceRoot) : undefined),
          extraBoundaryPaths,
          document: RESERVED_MAIN_DOC_ID,
          sourcePath: RESERVED_MAIN_SOURCE_PATH,
          topics: projectSnapshot.topics,
        });
      } catch (error) {
        delivery.publicationWarning = [
          delivery.publicationWarning,
          'Could not record the main-page project catalog snapshot (' + (error.code ?? error.message ?? 'write failed') + ').',
        ].filter(Boolean).join(' ');
      }
    }
  } catch (error) {
    failure = unbuilt && mayHavePublished ? unconfirmedBuild(error) : error;
    throw failure;
  } finally {
    if (scratch) await cleanupPublication(delivery ?? failure, 'Could not remove the temporary topic build',
      () => rm(scratch, { recursive: true, force: true }));
    await cleanupPublication(delivery ?? failure, 'Could not release the topic build lock', () => lock.release());
  }

  if (outputDir !== undefined) return { ...result, ...delivery };
  const { status, claims, render, browser, diagnostics, citationChecks } = result;
  return { ...delivery, ...(unbuilt && { installedVersion }), status, claims, render, browser, diagnostics, citationChecks };
}
