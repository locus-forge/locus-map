import { execFileSync, spawn } from 'node:child_process';
import {
  accessSync, chmodSync, constants, copyFileSync, lstatSync, mkdirSync, mkdtempSync,
  readFileSync, readlinkSync, realpathSync, readdirSync, renameSync, rmdirSync,
  rmSync, statSync, symlinkSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { parseArgs } from 'node:util';
import { withoutRepositoryEnv } from './pre-push.mjs';

const usage = 'Usage: ./install.sh [--home ABSOLUTE_DIRECTORY] [--codex] [--claude]';
const currentSchemaVersion = 4;
const skillNames = ['locus-map', 'locus-map-research'];
const v2SkillNames = [...skillNames, 'locus-map-primitives'];
const v3SkillNames = [...v2SkillNames, 'locus-map-draft'];
const skillNamesBySchema = {
  1: skillNames,
  2: v2SkillNames,
  3: v3SkillNames,
  4: skillNames,
};
const sourcePaths = [
  '.npmrc', 'package.json', 'package-lock.json', 'index.html', 'vite.config.js',
  'README.md', 'CONTRIBUTING.md', 'SECURITY.md', 'LICENSE', 'THIRD_PARTY_NOTICES.md',
  'src/', 'scripts/', 'skills/README.md', ...skillNames.map(name => `skills/${name}/`), 'docs/', 'licenses/',
  '.locus-pi/workflows/locus-map-compact/locus-map-compact.workflow.mjs',
];
const commandPath = '.local/bin/locus-map';
const hostPaths = { codex: '.agents/skills', claude: '.claude/skills' };

function pathState(path) {
  try { return lstatSync(path); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
}

function checkDirectory(home, path) {
  let current = home;
  for (const segment of relative(home, path).split(sep).filter(Boolean)) {
    current = join(current, segment);
    const status = pathState(current);
    if (status && !status.isDirectory()) throw new Error(`Installation directory is occupied or linked: ${current}`);
  }
}

function readLink(path) {
  return pathState(path)?.isSymbolicLink() ? readlinkSync(path) : undefined;
}

function targets(hosts, names = skillNames) {
  const links = new Map([[commandPath, 'scripts/locus-map.mjs']]);
  for (const host of hosts) {
    for (const skill of names) links.set(join(hostPaths[host], skill), `skills/${skill}`);
  }
  return links;
}

function linkTarget(home, current, name, target) {
  return relative(dirname(join(home, name)), join(current, target));
}

function readActive(home, store, active) {
  const generation = readLink(active);
  if (!generation) {
    if (readdirSync(store).some(entry => entry !== '.install-lock')) {
      throw new Error(`Installation directory contains unowned files: ${store}`);
    }
    return { generation: undefined, hosts: [], links: {} };
  }
  const manifest = join(store, generation, 'installation.json');
  if (!/^release-[A-Za-z0-9]+$/u.test(generation)
    || !pathState(join(store, generation))?.isDirectory() || !pathState(manifest)?.isFile()) {
    throw new Error(`Active Map installation is not owned by this installer: ${active}`);
  }
  const record = JSON.parse(readFileSync(manifest, 'utf8'));
  if (!Number.isInteger(record?.schemaVersion) || !Object.hasOwn(skillNamesBySchema, record.schemaVersion)
    || record.generation !== generation || !Array.isArray(record.hosts)
    || !record.hosts.length || new Set(record.hosts).size !== record.hosts.length
    || record.hosts.some(host => !Object.hasOwn(hostPaths, host))
    || !record.links || typeof record.links !== 'object' || Array.isArray(record.links)) {
    throw new Error(`Installation record is invalid: ${manifest}`);
  }
  // Each generation owns exactly the links its installer could have created.
  const expected = targets(record.hosts, skillNamesBySchema[record.schemaVersion]);
  if (Object.keys(record.links).length !== expected.size
    || [...expected.entries()].some(([name, target]) => !Object.hasOwn(record.links, name)
      || record.links[name] !== linkTarget(home, active, name, target))) {
    throw new Error(`Installation record is invalid: ${manifest}`);
  }
  return record;
}

function verifyTargets(home, active, links, prior) {
  for (const [name, target] of links) {
    const destination = join(home, name);
    const expected = linkTarget(home, active, name, target);
    checkDirectory(home, dirname(destination));
    if (Object.hasOwn(prior.links, name)) {
      if (prior.links[name] !== expected || readLink(destination) !== expected) {
        throw new Error(`An owned installation link has changed: ${destination}`);
      }
    } else if (pathState(destination)) {
      throw new Error(`Installation will not replace an existing path: ${destination}`);
    }
  }

  const command = join(home, commandPath);
  for (const entry of (process.env.PATH ?? '').split(':')) {
    const found = resolve(entry, 'locus-map');
    try {
      accessSync(found, constants.X_OK);
      if (!statSync(found).isFile()) continue;
      if (join(realpathSync(dirname(found)), 'locus-map') === command) continue;
    } catch (error) {
      if (['ENOENT', 'EACCES', 'ENOTDIR'].includes(error.code)) continue;
      throw error;
    }
    throw new Error(`Another locus-map command is already on PATH: ${found}`);
  }
}

function removeObsoleteLinks(home, obsolete) {
  const removed = [];
  const preserved = [];
  const failed = [];
  for (const [name, expected] of obsolete) {
    const destination = join(home, name);
    try {
      checkDirectory(home, dirname(destination));
      const state = pathState(destination);
      if (!state) continue;
      // Only remove symlinks that still match the prior managed installation target.
      if (!state.isSymbolicLink() || readlinkSync(destination) !== expected) {
        preserved.push(destination);
        continue;
      }
      unlinkSync(destination);
      removed.push(destination);
    } catch {
      failed.push(destination);
    }
  }
  return { removed, preserved, failed };
}

function runPreparation(command, args, options, signal) {
  signal.throwIfAborted();
  return new Promise((done, reject) => {
    const child = spawn(command, args, { ...options, detached: true });
    const interrupt = () => {
      if (!child.pid) return;
      try { process.kill(-child.pid, signal.reason.signal); }
      catch (error) { if (error.code !== 'ESRCH') reject(error); }
    };
    signal.addEventListener('abort', interrupt, { once: true });
    child.once('error', error => {
      signal.removeEventListener('abort', interrupt);
      reject(error);
    });
    child.once('close', (code, childSignal) => {
      signal.removeEventListener('abort', interrupt);
      if (signal.aborted) reject(signal.reason);
      else if (code !== 0) reject(new Error(`${command} ${args.join(' ')} failed (${childSignal ?? code}).`));
      else done();
    });
  });
}

async function prepare(source, destination, env, signal) {
  const files = execFileSync('git', ['ls-files', '--cached', '-z', '--', ...sourcePaths], {
    cwd: source, env, encoding: 'utf8',
  }).split('\0').filter(Boolean);
  for (const name of new Set(files)) {
    const from = join(source, name);
    if (!lstatSync(from).isFile() || realpathSync(from) !== from) {
      throw new Error(`Product input is not an ordinary checkout file: ${name}`);
    }
    const to = join(destination, name);
    mkdirSync(dirname(to), { recursive: true });
    copyFileSync(from, to);
  }
  chmodSync(join(destination, 'scripts/locus-map.mjs'), 0o755);

  const cache = join(destination, '.npm-cache');
  const options = { cwd: destination, env, stdio: 'inherit' };
  for (const [command, args] of [
    ['npm', ['--cache', cache, '--logs-dir', join(cache, 'logs'), 'ci', '--include=dev', '--no-audit', '--no-fund']],
    [process.execPath, ['scripts/check-installed-draw.mjs']],
    ['npm', ['--cache', cache, '--logs-dir', join(cache, 'logs'), 'run', 'build']],
  ]) {
    await runPreparation(command, args, options, signal);
  }
  rmSync(cache, { recursive: true, force: true });
}

async function install(home, requestedHosts) {
  const source = realpathSync(resolve(import.meta.dirname, '..'));
  const store = join(home, '.local/share/locus-map');
  const active = join(store, 'current');
  const lock = join(store, '.install-lock');
  for (const name of targets(requestedHosts).keys()) checkDirectory(home, dirname(join(home, name)));
  checkDirectory(home, store);
  mkdirSync(store, { recursive: true });
  try { mkdirSync(lock); }
  catch (error) {
    if (error.code === 'EEXIST') throw new Error(`Another installation owns the lock: ${lock}`);
    throw error;
  }

  let staging;
  const created = [];
  const cancellation = new AbortController();
  const interrupt = signal => cancellation.abort(Object.assign(new Error(`Installation interrupted by ${signal}.`), { signal }));
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, interrupt);
  try {
    const prior = readActive(home, store, active);
    const hosts = [...new Set([...prior.hosts, ...requestedHosts])];
    const links = targets(hosts);
    const obsolete = new Map(Object.entries(prior.links).filter(([name]) => !links.has(name)));
    verifyTargets(home, active, links, prior);

    const env = withoutRepositoryEnv();
    delete env.LOCUS_MAP_LOCAL_DRAW;
    staging = mkdtempSync(join(store, 'release-'));
    await prepare(source, staging, env, cancellation.signal);
    cancellation.signal.throwIfAborted();
    const generation = basename(staging);
    const record = { schemaVersion: currentSchemaVersion, generation, hosts, links: {} };
    verifyTargets(home, active, links, prior);
    if (readLink(active) !== prior.generation || (!prior.generation && pathState(active))) {
      throw new Error(`Active installation changed while preparing: ${active}`);
    }

    for (const [name, target] of links) {
      const destination = join(home, name);
      const expected = linkTarget(home, active, name, target);
      record.links[name] = expected;
      if (Object.hasOwn(prior.links, name)) continue;
      mkdirSync(dirname(destination), { recursive: true });
      symlinkSync(expected, destination);
      created.push([destination, expected]);
    }
    writeFileSync(join(staging, 'installation.json'), JSON.stringify(record, null, 2) + '\n', { flag: 'wx' });
    const activationLink = join(staging, 'activate');
    symlinkSync(generation, activationLink);
    renameSync(activationLink, active);
    staging = undefined;

    const cleanup = removeObsoleteLinks(home, obsolete);
    console.log(`Installed Locus Map: ${join(home, commandPath)}`);
    console.log(`Installed skills for: ${hosts.join(', ')}. Add ${dirname(join(home, commandPath))} to PATH.`);
    if (prior.generation) console.log(`Previous installation kept at ${join(store, prior.generation)}.`);
    if (cleanup.removed.length) console.log(`Removed retired skill links: ${cleanup.removed.join(', ')}.`);
    if (cleanup.preserved.length) console.log(`Preserved non-managed paths: ${cleanup.preserved.join(', ')}.`);
    if (cleanup.failed.length) console.error(`Could not remove retired skill links: ${cleanup.failed.join(', ')}.`);
  } catch (error) {
    const recovery = [];
    for (const [destination, expected] of created.reverse()) {
      try {
        if (readLink(destination) === expected) unlinkSync(destination);
        else if (pathState(destination)) recovery.push(destination);
      } catch { recovery.push(destination); }
    }
    if (staging) {
      try { rmSync(staging, { recursive: true, force: true }); }
      catch { recovery.push(staging); }
    }
    if (recovery.length) console.error(`Installation cleanup could not restore: ${recovery.join(', ')}.`);
    throw error;
  } finally {
    for (const signal of ['SIGINT', 'SIGTERM']) process.off(signal, interrupt);
    rmdirSync(lock);
  }
}

try {
  const { values } = parseArgs({ options: {
    help: { type: 'boolean', short: 'h' }, home: { type: 'string' },
    codex: { type: 'boolean' }, claude: { type: 'boolean' },
  } });
  if (values.help) console.log(usage);
  else {
    const destination = values.home ?? homedir();
    if (!isAbsolute(destination) || !pathState(destination)?.isDirectory()) {
      throw new Error('--home must name an existing absolute directory.');
    }
    const selected = Object.keys(hostPaths).filter(host => values[host]);
    await install(realpathSync(destination), selected.length ? selected : Object.keys(hostPaths));
  }
} catch (error) {
  console.error(`locus-map install: ${error.message}`);
  process.exitCode = 2;
}
