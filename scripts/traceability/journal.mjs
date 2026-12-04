// Append-only authoring journal (handoff.jsonl). The measure records the first build with
// its time and flags reader tasks or thresholds modified after that build. Evidence is event
// and file times only: no hashes, and nothing here resists deliberate forgery.
import { appendFile, readFile, stat } from 'node:fs/promises';
import { MeasureInputError } from './view.mjs';

const TOOL = 'measure-traceability';

async function readEvents(path) {
  let text;
  try { text = await readFile(path, 'utf8'); } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
  const diagnostics = [], events = [];
  text.split('\n').forEach((line, index) => {
    if (!line.trim()) return;
    let event;
    try { event = JSON.parse(line); } catch { event = null; }
    if (!event || typeof event !== 'object' || Array.isArray(event) || typeof event.at !== 'string' || Number.isNaN(Date.parse(event.at)) || typeof event.event !== 'string') {
      diagnostics.push({ code: 'JOURNAL_INVALID_LINE', path: `${path}:${index + 1}`, message: 'Each journal line must be a JSON object with an ISO time "at" and an "event" name.' });
      return;
    }
    events.push(event);
  });
  if (diagnostics.length) throw new MeasureInputError('The handoff journal is not valid JSON Lines.', diagnostics);
  return events;
}

/** Journal mode does not run without both author files. */
export function requireAuthorFiles(path, { tasks, thresholds }) {
  if (tasks && thresholds) return;
  throw new MeasureInputError('Journal mode needs both the reader tasks file and thresholds.json.', [
    { code: 'JOURNAL_REQUIRES_AUTHOR_FILES', path, message: 'Pass --tasks and --thresholds with --journal; the measure does not run without them.' },
  ]);
}

/**
 * Open the journal for one measure run. Refuses without both author files. Appends the first
 * build event when this run builds and none exists, and one order-violation event for each
 * author file modified after the first build (once per file modification time).
 * @param {string} path handoff.jsonl
 * @param {{tasks?: string, thresholds?: string, builds: boolean, via?: 'measure'|'begin-build', now?: Date}} options
 */
export async function openJournal(path, { tasks, thresholds, builds, via = 'measure', now = new Date() }) {
  requireAuthorFiles(path, { tasks, thresholds });
  const events = await readEvents(path);
  const files = { tasks: { path: tasks, modifiedAt: (await stat(tasks)).mtime.toISOString() }, thresholds: { path: thresholds, modifiedAt: (await stat(thresholds)).mtime.toISOString() } };
  const appended = [];
  const append = async event => {
    const line = { at: now.toISOString(), event: event.event, by: TOOL, ...event };
    await appendFile(path, `${JSON.stringify(line)}\n`);
    events.push(line);
    appended.push(line);
  };
  let firstBuild = events.find(event => event.event === 'build');
  if (!firstBuild && builds) {
    await append({ event: 'build', first: true, via, tasks: files.tasks.path, tasksModifiedAt: files.tasks.modifiedAt, thresholds: files.thresholds.path, thresholdsModifiedAt: files.thresholds.modifiedAt });
    firstBuild = events.at(-1);
  }
  const violations = [];
  if (firstBuild) {
    for (const [file, info] of Object.entries(files)) {
      if (Date.parse(info.modifiedAt) <= Date.parse(firstBuild.at)) continue;
      const violation = { file, path: info.path, modifiedAt: info.modifiedAt, firstBuildAt: firstBuild.at };
      violations.push(violation);
      const recorded = events.some(event => event.event === 'order-violation' && event.file === file && event.modifiedAt === info.modifiedAt);
      if (!recorded) await append({ event: 'order-violation', ...violation, message: `${file} changed after the first build.` });
    }
  }
  return {
    path, firstBuildAt: firstBuild?.at ?? null, violations,
    /** Record the finished measure run. */
    async finish(summary) { await append({ event: 'measure', ...summary }); return appended; },
    appended,
  };
}
