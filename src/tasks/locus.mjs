import { lstat, readdir, realpath } from 'node:fs/promises';
import { join, posix } from 'node:path';
import { parse } from 'yaml';
import { isPortablePath } from '../contract/safety.js';
import { readLocalBytes } from '../freshness/local.js';

const taskDirectory = /^(?:[A-Z]{1,4}-[1-9]\d*|[A-Z]{1,4}\d{2,4})(?=$|-)/;
const validId = /^[A-Za-z0-9][A-Za-z0-9._-]{0,94}$/;
const limitError = message => Object.assign(new Error(message), { code: 'TASK_CAPTURE_LIMIT' });
const nonempty = value => typeof value === 'string' && Boolean(value.trim());
function refs(value) {
  if (value == null) return [];
  const list = Array.isArray(value) ? value : [value];
  if (!list.every(nonempty)) throw new Error('Expected task references.');
  return list;
}

function dependencyKey(value) {
  const match = /^([A-Z]{1,4})(?:-)?(\d+)(?:[/-]([A-Za-z0-9_-]+))?$/.exec(value);
  return match ? `${match[1]}:${BigInt(match[2])}:${match[3] ?? ''}` : null;
}

// Locus accepts native IDs, compact aliases, parent/child names and document paths.
function dependencyIndex(tasks, root) {
  const exact = new Map(), aliases = new Map();
  function add(map, name, task) {
    if (!name) return;
    if (!map.has(name)) map.set(name, new Set());
    map.get(name).add(task);
  }
  for (const task of tasks) {
    const dir = posix.dirname(task.document);
    for (const name of [task.id, task.container && task.container + '/' + posix.basename(dir),
      dir, task.document, task.locator, join(root, dir), join(root, task.document)]) {
      add(exact, name, task);
      if (name) add(aliases, dependencyKey(name), task);
    }
  }
  return value => {
    const matched = aliases.get(dependencyKey(value)) ?? exact.get(value);
    if (!matched) return;
    const active = [...matched].filter(task => !task.archived);
    const candidates = active.length ? active : [...matched];
    return candidates.length === 1 ? candidates[0] : undefined;
  };
}

export async function captureLocalTasks(root, { path, includeArchived }) {
  if (!isPortablePath(path)) throw new Error('Expected a repository-relative task directory.');
  const taskRoot = join(root, path), tasks = [], ids = new Set();
  let entriesSeen = 0, bytesRead = 0, modified = 0;
  async function entries(relative, optional = false) {
    const directory = join(taskRoot, relative);
    try {
      if (await realpath(directory) !== directory || !(await lstat(directory)).isDirectory()) throw new Error('Unsafe task directory.');
      const result = await readdir(directory, { withFileTypes: true });
      entriesSeen += result.length;
      if (entriesSeen > 20000) throw limitError('Task source exceeds the 20,000-entry directory scan limit.');
      return result;
    } catch (error) {
      if (optional && error.code === 'ENOENT') return [];
      throw error;
    }
  }

  async function visit(directory, container, archived) {
    const document = posix.join(directory, 'task.md'), locator = posix.join(path, document);
    if (!isPortablePath(locator)) throw new Error('Invalid task path.');
    const bytes = await readLocalBytes(taskRoot, document, 512 * 1024, { singleLink: true, onStat: stat => { modified = Math.max(modified, stat.mtimeMs); } });
    if (!bytes) return;
    bytesRead += bytes.length;
    if (tasks.length >= 2000 || bytesRead > 32 * 1024 * 1024) throw limitError('Task source exceeds the capture limit of 2,000 records or 32 MiB of text.');
    const raw = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    const block = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(raw);
    const meta = block && parse(block[1], { maxAliasCount: 0 });
    if (meta?.schema !== 'task.v3' || typeof meta.id !== 'string' || !validId.test(meta.id) || ids.has(meta.id)
      || !nonempty(meta.title) || !nonempty(meta.status)) throw new Error('Invalid or duplicate task record.');
    ids.add(meta.id);
    const task = { id: meta.id, title: meta.title, status: meta.status, document, locator, raw,
      ...(nonempty(meta.description) && { description: meta.description }),
      body: raw.slice(block[0].length), archived, container, parents: refs(meta.parent),
      dependencies: refs(meta.depends_on), unresolved: [] };
    tasks.push(task);
    const childRoot = posix.join(directory, 'subtasks');
    for (const child of await entries(childRoot, true)) {
      if (child.isSymbolicLink()) throw new Error('Linked subtask directory.');
      if (child.isDirectory()) await visit(posix.join(childRoot, child.name), task.id, archived);
    }
  }

  for (const base of ['', ...(includeArchived ? ['_archive'] : [])]) {
    for (const entry of await entries(base, Boolean(base))) {
      if (!taskDirectory.test(entry.name)) continue;
      if (entry.isSymbolicLink()) throw new Error('Linked task directory.');
      if (entry.isDirectory()) await visit(posix.join(base, entry.name), null, Boolean(base));
    }
  }
  tasks.sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }));
  const resolve = dependencyIndex(tasks, taskRoot), relations = [];
  for (const task of tasks) {
    for (const [type, names] of [['blocks', task.dependencies], ['parent', task.parents]]) {
      const targets = new Set(type === 'parent' && task.container ? [task.container] : []);
      for (const name of names) {
        if (type === 'parent' && name === task.container) continue;
        const target = resolve(name);
        if (target && target.id !== task.id) targets.add(target.id);
        else task.unresolved.push(`${type === 'blocks' ? 'Prerequisite' : 'Parent'}: ${isPortablePath(name) ? name : '[unresolved reference]'}`);
      }
      for (const from of targets) relations.push({ type, from, to: task.id });
    }
  }
  return { tasks, relations, modified };
}

// JSON input for local author modules. Full Markdown stays at the original locator.
export function exportTaskFacts({ tasks, relations }) {
  return { tasks: tasks.map(({ id, title, status, archived, locator, description, unresolved }) =>
    ({ id, title, status, archived, locator, ...(description && { description }), unresolved })), relations };
}
